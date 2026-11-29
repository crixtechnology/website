const request = require("supertest");
const mockVerifyIdToken = jest.fn();
jest.mock("google-auth-library", () => ({ OAuth2Client: jest.fn(() => ({ verifyIdToken: mockVerifyIdToken })) }));
const { setupTestDb, teardownTestDb } = require("./testDb");
const { signUp } = require("./helpers/newStudent");

// (Its own file so these logins have their own per-IP allowance.)
// Sign-up from the login form needs the 6-digit code emailed to the address
// (routes/auth.js createFromLogin), so nobody can hold an account in an email
// they can't read; Google sign-in links only to an account whose email was
// proved (routes/auth.js /google).
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "test-google-client";
let app;
let prisma;
let issueOtp;
let PURPOSES;

beforeAll(async () => {
  app = await setupTestDb();
  ({ prisma } = require("../src/db"));
  ({ issueOtp, PURPOSES } = require("../src/utils/otp"));
}, 60000);
afterAll(async () => { await teardownTestDb(); });

const login = (body) => request(app).post("/api/auth/login").send(body);
const google = (email, sub, extra = {}) => {
  mockVerifyIdToken.mockResolvedValue({ getPayload: () => ({ email, email_verified: true, sub, name: "G User" }) });
  return request(app).post("/api/auth/google").send({ credential: "tok", ...extra });
};
// Step 1 of a sign-up, with email counted as sent (it isn't configured in tests).
async function start(email, password) {
  process.env.MAIL_DEV_LOG = "true";
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try {
    return await login({ email, password, createAccount: true, ageConfirmed: true });
  } finally {
    log.mockRestore();
    process.env.MAIL_DEV_LOG = "";
  }
}
async function freshCode(email) {
  const user = await prisma.user.findUnique({ where: { email } });
  await prisma.emailOtp.deleteMany({ where: { userId: user.id, purpose: PURPOSES.VERIFY_EMAIL } });
  return (await issueOtp(user.id, PURPOSES.VERIFY_EMAIL)).code;
}

describe("Google sign-in and email accounts", () => {
  it("links Google to a confirmed account and keeps its password", async () => {
    const made = await signUp(app, { email: "confirmed@example.com", password: "my-own-password" });
    await prisma.user.update({ where: { id: made.body.user.id }, data: { activeSessionId: null, activeSessionLastSeenAt: null } });
    const res = await google("confirmed@example.com", "g-confirmed");
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ isGoogleAccount: true, hasDefaultPassword: false });
    await prisma.user.update({ where: { id: made.body.user.id }, data: { activeSessionId: null, activeSessionLastSeenAt: null } });
    expect((await login({ email: "confirmed@example.com", password: "my-own-password" })).status).toBe(200);
  });

  it("won't link Google to an older unconfirmed account until its email is confirmed", async () => {
    const bcrypt = require("bcryptjs");
    const legacy = await prisma.user.create({
      data: { name: "Old", email: "legacy-form@example.com", passwordHash: await bcrypt.hash("old-password", 10), role: "student" },
    });
    const blocked = await google("legacy-form@example.com", "g-legacy");
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("CONFIRM_EMAIL_FIRST");
    expect((await prisma.user.findUnique({ where: { id: legacy.id } })).googleId).toBeNull();

    // The owner logs in with the password and confirms the email from Profile.
    const session = await login({ email: "legacy-form@example.com", password: "old-password" });
    const auth = { Authorization: `Bearer ${session.body.token}` };
    expect(session.body.user.emailVerified).toBe(false);
    const code = await freshCode("legacy-form@example.com");
    expect((await request(app).post("/api/auth/verify-email").set(auth).send({ otp: code === "000000" ? "111111" : "000000" })).status).toBe(400);
    const ok = await request(app).post("/api/auth/verify-email").set(auth).send({ otp: await freshCode("legacy-form@example.com") });
    expect(ok.status).toBe(200);
    expect(ok.body.user.emailVerified).toBe(true);

    await request(app).post("/api/auth/logout").set(auth);
    expect((await google("legacy-form@example.com", "g-legacy")).status).toBe(200);
  });

  it("finishes a waiting sign-up with Google, replacing the typed password", async () => {
    await start("half-done@example.com", "typed-by-someone");
    const res = await google("half-done@example.com", "g-half", { ageConfirmed: true });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ emailVerified: true, isGoogleAccount: true, hasDefaultPassword: true });
    const row = await prisma.user.findUnique({ where: { email: "half-done@example.com" } });
    expect(row.signupPending).toBe(false);
    await prisma.user.update({ where: { id: row.id }, data: { activeSessionId: null, activeSessionLastSeenAt: null } });
    expect((await login({ email: "half-done@example.com", password: "typed-by-someone" })).status).toBe(401);
  });

  it("makes a brand-new Google account confirmed from the start", async () => {
    const res = await google("brand-new-g@example.com", "g-new", { ageConfirmed: true });
    expect(res.status).toBe(200);
    expect(res.body.user.emailVerified).toBe(true);
  });
});
