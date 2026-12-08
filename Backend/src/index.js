// Actual process entry point — connects to the real database and starts
// listening. Kept separate from app.js (the configured Express app itself)
// so tests can import that directly without either side effect.
const app = require("./app");
const { connectDB } = require("./db");
const { checkSecretsOrExit } = require("./utils/startupChecks");
const { startSnapshotCleanup } = require("./utils/proctorRetention");
const { storageStatus } = require("./utils/proctorStorage");
const { careersStartup } = require("./utils/careersFirstRun");
const { switchServicesOnce } = require("./utils/servicesSwitch");
const { openTracksOnce } = require("./utils/tracksOpenOnce");
const { cleanProgramSlugsOnce } = require("./utils/programSlugsOnce");
const { bcaSpecialOnce } = require("./utils/bcaSpecialOnce");
const { removeAndroidRedirectOnce } = require("./utils/androidRedirectOnce");
const { startBotDigest } = require("./utils/botDigest");
const { startKeepAwake } = require("./utils/keepAwake");

// A guessable JWT_SECRET would let anyone forge an admin login: stop here in production.
checkSecretsOrExit();

const PORT = process.env.PORT || 5000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A few quick tries, so a database that is a moment late (waking up, mid-restart)
// doesn't stop the server from starting.
async function connectWithRetry(attempts = 4, delayMs = 3000) {
  for (let i = 1; ; i++) {
    try {
      await connectDB();
      return true;
    } catch (err) {
      console.error(`MySQL not reachable (attempt ${i}/${attempts}): ${err.message.split("\n").filter(Boolean).pop()}`);
      if (i >= attempts) return false;
      await sleep(delayMs);
    }
  }
}

function listen() {
  const server = app.listen(PORT, () => console.log(`Crix Technology API listening on port ${PORT}`));
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `Port ${PORT} is already in use — another backend instance is probably still running.\n` +
        `Stop it first, or start this one with a different PORT (e.g. PORT=5001 npm run dev).`
      );
      process.exit(1);
    }
    throw err;
  });
}

// The server starts even if the database can't be reached. It used to exit, so
// while the database was down the whole API vanished (the host answered every
// request with a slow gateway timeout). Started anyway, each request that needs
// the database gets a fast, clear 503 (see app.js) and starts working again by
// itself the moment the database returns — Prisma reconnects on the next query.
connectWithRetry().then((connected) => {
  if (!connected) console.error("Starting anyway: requests that need the database will answer 503 until it is back.");
  listen();
  // Where aptitude-test webcam photos go — a missing setting shows in the host's logs.
  console.log(storageStatus().message);
  // Deletes aptitude-test webcam photos past their retention period.
  startSnapshotCleanup();
  // The weekly email of questions the help agent couldn't answer (utils/botDigest.js).
  startBotDigest();
  // Pings our own /api/health every 14 minutes so Render's free plan never puts the API to sleep (utils/keepAwake.js).
  startKeepAwake();
  // The starter job roles and question bank, the first time only, then the
  // free-internship role banks, once (utils/careersFirstRun.js).
  if (connected) careersStartup().catch((e) => console.error("[careers] first-run setup failed (will retry on next start):", e.message));
  // The switch to the new IT services list, once (utils/servicesSwitch.js).
  if (connected) switchServicesOnce().catch((e) => console.error("[services] switch to the new list failed (will retry on next start):", e.message));
  // Opens every existing track once, now that status is the applications switch (utils/tracksOpenOnce.js).
  if (connected) openTracksOnce().catch((e) => console.error("[tracks] opening existing tracks failed (will retry on next start):", e.message));
  // Clean "/programs/<domain>-<length>" addresses for existing programs, once; old ones redirect.
  // Then BCA Special (120 hours) takes over from the 1- and 2-month tracks, once (utils/bcaSpecialOnce.js).
  if (connected) {
    cleanProgramSlugsOnce()
      .catch((e) => console.error("[programs] cleaning program addresses failed (will retry on next start):", e.message))
      .then(() => bcaSpecialOnce())
      .catch((e) => console.error("[programs] moving 1- and 2-month tracks to BCA Special failed (will retry on next start):", e.message))
      // The old Android address stops pointing at Data Science, once (utils/androidRedirectOnce.js).
      .then(() => removeAndroidRedirectOnce())
      .catch((e) => console.error("[programs] removing the old Android address link failed (will retry on next start):", e.message));
  }
});
