const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");
const { OAuth2Client } = require("google-auth-library");
const { prisma } = require("../db");
const { requireAuth } = require("../middleware/requireAuth");
const { isDisposableEmail } = require("../utils/disposableEmail");
const { isValidEmail, isValidPhone } = require("../utils/validators");
const { emailDomainError } = require("../utils/emailDomain");
const { signToken: signJwt } = require("../utils/jwt");
const { hasLiveSession } = require("../utils/sessionPolicy");
const { sendWelcomeEmail, sendOtpEmail } = require("../utils/mailer");
const { issueOtp, verifyOtp, PURPOSES, OTP_TTL_MS } = require("../utils/otp");
const { getCareerSettings } = require("../utils/careerSettings");
const { respondNoEarlierThan } = require("../utils/authTiming");
const { publicUser, ensureDefaultPassword, secureOnGoogleLink, nameFromEmail, educationData } = require("../utils/accounts");
const { grantSignupBonus, claimSignupBonus } = require("../utils/wallet");
const { looksLikePhone, usersWithPhone } = require("../utils/phone");

const router = express.Router();
const googleClient = process.env.GOOGLE_CLIENT_ID ? new OAuth2Client(process.env.GOOGLE_CLIENT_ID) : null;

// Precomputed once at startup — /login compares against this whenever there's
// no real passwordHash to check (no such user, or a Google-only account), so
// a failed login always pays the same bcrypt cost no matter *why* it failed.
// Without this, "no such user"/"Google-only account" return near-instantly
// while a real wrong-password check takes ~250-300ms (bcrypt is deliberately
// slow) — an attacker can tell a valid password-based email from everything
// else purely by response time, even with an identical response body.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("not-a-real-account-timing-safety-only", 10);

// Throttles the credential-guessing surface — /login (password brute-force),
// /signup (mass account creation) and /google (token-verification spam) all
// cost a bcrypt hash or a network round-trip per attempt, so a stuck client
// or a script hammering any of them is worth capping well before it becomes
// abuse. Keyed by IP (the default), which is what actually limits a single
// attacker's guess rate; a shared office/NAT IP just gets a generous budget,
// not blocked outright. 429's body deliberately says nothing about *why* a
// given request was the one that tipped the limit — same "don't help an
// attacker calibrate" reasoning as the generic "Invalid credentials" below.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  // A login that worked (200/201) doesn't use up the budget, so a family or
  // a college lab sharing one IP isn't locked out by its own successful
  // logins. Failures still count, and so does every sign-up code sent (202),
  // so neither password guessing nor code-email spam gets more room.
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode === 200 || res.statusCode === 201,
  message: { ok: false, error: "Too many attempts. Please try again in a few minutes." },
});

function signToken(user, sessionId) {
  const payload = { sub: user.id, email: user.email, role: user.role, name: user.name };
  if (sessionId) payload.sid = sessionId;
  // Admin tokens aren't tied to a device session the server can end, so they
  // get a short life: a copied admin token stops working within the day.
  return signJwt(payload, { expiresIn: user.role === "admin" ? "12h" : "7d" });
}

// Single-device-login enforcement is student-only (see requireAuth.js) — an
// admin token is never given a `sid`, so it's never checked against
// activeSessionId and admins can stay logged in on as many devices as they
// like. A student who's already logged in on a still-live (not idle)
// session elsewhere is blocked below, before this ever runs — this only
// runs once that check has cleared, so it's safe to always overwrite here:
// either there was no session, or the previous one had already gone idle
// and is being replaced.
async function startSession(user) {
  if (user.role !== "student") return null;
  const sessionId = crypto.randomBytes(24).toString("hex");
  await prisma.user.update({
    where: { id: user.id },
    data: { activeSessionId: sessionId, activeSessionLastSeenAt: new Date() },
  });
  return sessionId;
}

// Called by /login and /google (not /signup — a brand-new account can't
// already have a session) right before startSession. A student already
// live on another device gets a plain 409 here instead of the silent
// takeover startSession used to do — no override, no way around it from
// this endpoint; that device has to go idle (IDLE_TIMEOUT_MS) or log itself
// out (POST /auth/logout, which clears activeSessionId immediately) first.
function rejectIfAlreadyLoggedInElsewhere(res, user) {
  if (!hasLiveSession(user)) return false;
  res.status(409).json({ ok: false, error: "This account is already logged in on another device." });
  return true;
}

// The age-confirmation error, shared by account creation from the login form and Google.
const AGE_CODE = "AGE_CONFIRMATION_REQUIRED";
const AGE_ERROR = "Please confirm you're 18 or older, or that your parent or guardian has agreed to you using Crix Technology (you must be at least 16).";

// ---------- retired: the old sign-up form ----------
// Accounts are created from the login form now (see /login below). A page
// still open from before that change gets this message, which its form shows.
router.post("/signup", (req, res) => {
  res.status(410).json({
    ok: false,
    code: "SIGNUP_MOVED",
    error: "Sign-up has moved: just log in with your email and a password — a new email gets an account straight away. Please refresh the page.",
  });
});

// A new account's welcome email. Never blocks or fails the login.
function welcome(user) {
  getCareerSettings()
    .then((settings) => sendWelcomeEmail({
      to: user.email,
      name: user.profilePending ? "" : user.name,
      profileIncomplete: !!user.profilePending || !String(user.phone || "").trim(),
      bonusCredits: user.signupBonusPending ? settings.signupBonusCredits : 0,
    }))
    .catch((e) => console.error("[auth] welcome email failed:", e.message));
}

// ---------- unified login — works for both students and admins ----------
// `email` may also be a mobile number (see the phone branch below).
// Also the only way a student account is made from the site's form: an email
// with no account gets NEW_ACCOUNT back, and the form asks the person to
// confirm (and tick the age box) before sending the same email and password
// again with createAccount: true. The new account starts with a placeholder
// name (from the email) and no phone, flagged profilePending — Profile is
// where they add the rest, and every payment waits until they have.
router.post("/login", authLimiter, async (req, res, next) => {
  try {
    const { email, password, createAccount, ageConfirmed, code } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ ok: false, error: "Email and password are required" });
    }
    // Text only: a number or object here made bcrypt throw (a 500), and a
    // huge password is just work for the server.
    if (typeof email !== "string" || typeof password !== "string" || email.length > 254 || password.length > 1024) {
      return res.status(400).json({ ok: false, error: "Email and password are required" });
    }
    // Deliberately NOT rejecting long passwords here the way signup does —
    // the 72-char cap above is a going-forward rule for accounts created
    // after it existed. Signup had no upper bound before this change, so an
    // account from before it could have a real, correct password longer
    // than 72 characters; bcryptjs truncates consistently on both hash and
    // compare, so bcrypt.compare below still resolves it correctly. Rate
    // limiting (authLimiter above) is what actually bounds abuse here.
    const workStartedAt = Date.now();
    let user;
    let match;
    if (looksLikePhone(email)) {
      // A mobile number instead of an email: log in to the account with that
      // number whose password this is. Numbers aren't unique (a student
      // imported by an admin has theirs to themselves, but older accounts may
      // share one), so the password picks the account; a number never starts
      // a new account — that needs an email.
      const holders = (await usersWithPhone(email, { id: true, passwordHash: true })).filter((u) => u.passwordHash).slice(0, 5);
      const matching = [];
      for (const h of holders) if (await bcrypt.compare(password, h.passwordHash)) matching.push(h);
      if (!holders.length) await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      if (matching.length > 1) {
        return respondNoEarlierThan(workStartedAt, () => res.status(409).json({ ok: false, code: "PHONE_SHARED", error: "More than one account uses this mobile number. Please log in with your email instead." }));
      }
      user = matching.length ? await prisma.user.findUnique({ where: { id: matching[0].id } }) : null;
      match = !!user;
    } else {
      const normalizedEmail = String(email).toLowerCase().trim();
      user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      // No account, or one still waiting for its sign-up code: the sign-up flow.
      if (!user || user.signupPending) {
        return createFromLogin(req, res, { email: normalizedEmail, password, createAccount, ageConfirmed, code, pending: user, workStartedAt });
      }
      // Always runs, against DUMMY_PASSWORD_HASH when there's no real one to
      // check (no such user, or a Google-only account) — see that constant's
      // own comment. Every failure path below (no user, Google-only, wrong
      // password) now takes the same time and returns the exact same message;
      // the old distinct "This account uses Google Sign-In..." text was itself
      // a second leak (confirmed both that the email existed AND its type).
      match = await bcrypt.compare(password, (user && user.passwordHash) || DUMMY_PASSWORD_HASH);
    }
    if (!user || !user.passwordHash || !match) {
      return respondNoEarlierThan(workStartedAt, () => res.status(401).json({ ok: false, error: "Invalid credentials" }));
    }

    if (rejectIfAlreadyLoggedInElsewhere(res, user)) return;

    // An account from when email sign-ups had to confirm their address first
    // gets its waiting bonus now (no code needed any more).
    if (user.signupBonusPending) await claimSignupBonus(user.id).catch((e) => console.error("[auth] signup bonus release failed:", e.message));

    const sessionId = await startSession(user);
    const token = signToken(user, sessionId);
    respondNoEarlierThan(workStartedAt, () => res.json({ ok: true, token, user: publicUser(user) }));
  } catch (e) {
    next(e);
  }
});

// The "no account for this email yet" half of /login. Creating an account
// takes two requests after the "I agree":
//   1. createAccount: true (no code) — the account is started (signupPending)
//      with this password, and a 6-digit code is emailed to the address;
//   2. the same email + password + code — the account is finished, gets its
//      signup bonus and is logged in.
// Until then it can't log in, so nobody can hold an account in an email they
// can't read. Starting again with the same email (a typo in the password, a
// lost code, or someone else) replaces the waiting account's password and
// sends a new code — only whoever reads that inbox can finish it.
const BAD_SIGNUP_CODE = "That code is invalid or has expired. Request a new one.";
const SIGNUP_CODE_MINUTES = Math.round(OTP_TTL_MS / 60000);

async function createFromLogin(req, res, { email, password, createAccount, ageConfirmed, code, pending, workStartedAt }) {
  if (!isValidEmail(email)) {
    return res.status(400).json({ ok: false, error: "Enter a valid email address." });
  }
  // First ask: tell the form this is a new email, so a mistyped address of an
  // existing account never silently becomes a second account.
  if (createAccount !== true) {
    return respondNoEarlierThan(workStartedAt, () => res.status(400).json({
      ok: false,
      code: "NEW_ACCOUNT",
      error: "There's no account with this email yet. Confirm below to create one with this password.",
    }));
  }
  // Users must be 16+; anyone under 18 needs a parent's or guardian's permission (DPDP Act 2023).
  if (ageConfirmed !== true) {
    return res.status(400).json({ ok: false, code: AGE_CODE, error: AGE_ERROR });
  }
  if (password.length < 8) {
    return res.status(400).json({ ok: false, error: "Password must be at least 8 characters" });
  }
  if (password.length > 72) {
    return res.status(400).json({ ok: false, error: "Password must be at most 72 characters" });
  }

  // Step 2: the emailed code.
  if (code !== undefined && code !== null && code !== "") {
    const passwordMatches = pending && pending.passwordHash ? await bcrypt.compare(password, pending.passwordHash) : false;
    const valid = passwordMatches && typeof code === "string" ? await verifyOtp(pending.id, PURPOSES.VERIFY_EMAIL, code) : false;
    if (!valid) {
      return respondNoEarlierThan(workStartedAt, () => res.status(400).json({ ok: false, code: "BAD_SIGNUP_CODE", error: BAD_SIGNUP_CODE }));
    }
    const finished = await prisma.user.updateMany({
      where: { id: pending.id, signupPending: true },
      data: { signupPending: false, emailVerifiedAt: new Date(), ageConfirmedAt: new Date() },
    });
    if (finished.count === 0) {
      return res.status(409).json({ ok: false, error: "This account is already set up — please log in." });
    }
    const user = await prisma.user.findUnique({ where: { id: pending.id } });
    // Every new account gets the welcome credit (utils/wallet.js), whether it
    // signed up with an email and password or with Google.
    await grantSignupBonus(user).catch((e) => console.error("[auth] signup bonus failed:", e.message));
    welcome(user);
    const sessionId = await startSession(user);
    const token = signToken(user, sessionId);
    return respondNoEarlierThan(workStartedAt, () => res.status(201).json({ ok: true, created: true, token, user: publicUser(user) }));
  }

  // Step 1: start the account and email the code.
  if (isDisposableEmail(email)) {
    return res.status(400).json({ ok: false, error: "Temporary/disposable email addresses aren't allowed — please use a permanent email." });
  }
  // An account at a domain that takes no mail could never get its code.
  const domainProblem = await emailDomainError(email);
  if (domainProblem) {
    return res.status(400).json({ ok: false, error: domainProblem });
  }
  const passwordHash = await bcrypt.hash(password, 10);
  let user = pending;
  if (user) {
    user = await prisma.user.update({ where: { id: user.id }, data: { passwordHash } });
  } else {
    try {
      user = await prisma.user.create({
        data: { name: nameFromEmail(email), email, phone: "", passwordHash, role: "student", ageConfirmedAt: new Date(), profilePending: true, signupPending: true },
      });
    } catch (createErr) {
      // Started a moment ago by another request (double click).
      if (createErr && createErr.code === "P2002") {
        const existing = await prisma.user.findUnique({ where: { email } });
        if (!existing || !existing.signupPending) {
          return res.status(409).json({ ok: false, error: "This account was just created — please log in again." });
        }
        user = await prisma.user.update({ where: { id: existing.id }, data: { passwordHash } });
      } else {
        throw createErr;
      }
    }
  }
  const issued = await issueOtp(user.id, PURPOSES.VERIFY_EMAIL);
  if (issued.code) {
    let sent;
    try {
      sent = await sendOtpEmail({ to: email, name: "", code: issued.code, purpose: PURPOSES.VERIFY_EMAIL, ttlMinutes: SIGNUP_CODE_MINUTES });
    } catch (mailErr) {
      console.error("[auth] sign-up code email failed:", mailErr.message);
      sent = { sent: false };
    }
    if (!sent.sent && !sent.dev) {
      // Let them ask again straight away rather than wait out the cooldown.
      await prisma.emailOtp.deleteMany({ where: { userId: user.id, purpose: PURPOSES.VERIFY_EMAIL } });
      return res.status(503).json({ ok: false, error: "We couldn't send the code email right now. Please try again in a bit." });
    }
  }
  return respondNoEarlierThan(workStartedAt, () => res.status(202).json({
    ok: false,
    code: "VERIFY_EMAIL",
    resendIn: issued.code ? 60 : issued.wait,
    error: issued.code
      ? `We've emailed a 6-digit code to ${email}. Enter it to finish creating your account — it expires in ${SIGNUP_CODE_MINUTES} minutes.`
      : `We emailed a code to ${email} a moment ago — enter it below, or ask for a new one in ${issued.wait}s.`,
  }));
}

// ---------- Google Sign-In (student popup only — see Frontend AuthModal) ----------
// Body is { credential }: the ID token Google's Identity Services button
// hands back client-side. Verified server-side against GOOGLE_CLIENT_ID —
// the client is never trusted for who the user actually is.
router.post("/google", authLimiter, async (req, res, next) => {
  try {
    if (!googleClient) {
      return res.status(503).json({ ok: false, error: "Google Sign-In isn't configured yet." });
    }
    const { credential, ageConfirmed } = req.body || {};
    if (!credential) return res.status(400).json({ ok: false, error: "Missing Google credential" });

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: process.env.GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch (e) {
      return res.status(401).json({ ok: false, error: "Could not verify Google sign-in" });
    }
    if (!payload || !payload.email_verified) {
      return res.status(401).json({ ok: false, error: "Google account email is not verified" });
    }

    const email = String(payload.email).toLowerCase().trim();
    let user = await prisma.user.findFirst({ where: { OR: [{ googleId: payload.sub }, { email }] } });

    // Admin accounts log in with their email and password only — Google
    // sign-in would skip the password entirely (and would link the Google
    // account to the admin by email alone).
    if (user && user.role === "admin") {
      return res.status(403).json({ ok: false, error: "Admin accounts sign in with email and password." });
    }

    if (!user || user.signupPending) {
      // A brand-new account needs the same age confirmation as the sign-up form;
      // someone who already has an account just logs in.
      if (ageConfirmed !== true) {
        return res.status(400).json({ ok: false, code: AGE_CODE, error: AGE_ERROR });
      }
      if (user) {
        // A sign-up from the login form was waiting for its emailed code.
        // Google proves the address, so it's finished here — with a fresh
        // starter password, since whoever typed the waiting one may not be
        // the owner (utils/accounts.js).
        user = await secureOnGoogleLink(user, payload.sub);
        user = await prisma.user.update({ where: { id: user.id }, data: { signupPending: false, ageConfirmedAt: new Date() } });
      } else {
        user = await prisma.user.create({
          data: { name: payload.name || email.split("@")[0], email, phone: "", googleId: payload.sub, role: "student", ageConfirmedAt: new Date(), emailVerifiedAt: new Date() },
        });
      }
      await grantSignupBonus(user).catch((e) => console.error("[auth] signup bonus failed:", e.message));
      welcome(user);
    } else if (!user.googleId) {
      // An email/password account signing in with Google for the first time.
      // Linking is safe only once the owner has proved the email is theirs
      // (the sign-up code, a password reset, or "Confirm your email" in
      // Profile): before that, the password could belong to someone who
      // typed another person's email, and linking would let them keep it.
      if (!user.emailVerifiedAt) {
        return res.status(409).json({
          ok: false,
          code: "CONFIRM_EMAIL_FIRST",
          error: "This email already has an account with a password. Log in with your email and password (or use Forgot password), then confirm your email in Profile to use Google sign-in.",
        });
      }
      user = await prisma.user.update({ where: { id: user.id }, data: { googleId: payload.sub } });
      // Google has verified this email, so a bonus held for verification is released.
      await claimSignupBonus(user.id).catch((e) => console.error("[auth] signup bonus release failed:", e.message));
    }

    if (rejectIfAlreadyLoggedInElsewhere(res, user)) return;

    // New Google accounts (and older Google-only ones with no password yet)
    // get a starter password so email+password login and "Change password"
    // work for them too.
    user = await ensureDefaultPassword(user);

    const sessionId = await startSession(user);
    const token = signToken(user, sessionId);
    res.json({ ok: true, token, user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

// ---------- logout — frees this account's device slot immediately instead
// of waiting for it to go idle (see IDLE_TIMEOUT_MS) ----------
router.post("/logout", requireAuth, async (req, res, next) => {
  try {
    if (req.user.role === "student" && req.user.sid) {
      // Only clears the slot if it's still THIS session's — a token from a
      // device that's already been superseded elsewhere can't accidentally
      // free up a newer, different session.
      await prisma.user.updateMany({
        where: { id: req.user.sub, activeSessionId: req.user.sid },
        data: { activeSessionId: null, activeSessionLastSeenAt: null },
      });
    }
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// ---------- current user (used to restore a session on page load) ----------
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.sub } });
    if (!user) return res.status(404).json({ ok: false, error: "User not found" });
    res.json({ ok: true, user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

// ---------- update your own profile (name + phone) ----------
// Email is deliberately NOT editable here — it's the login identifier and,
// for Google accounts, the link key. Changing it is a separate verified
// flow, not a plain profile field.
router.patch("/me", requireAuth, async (req, res, next) => {
  try {
    const existing = await prisma.user.findUnique({ where: { id: req.user.sub } });
    if (!existing) return res.status(404).json({ ok: false, error: "User not found" });

    const { name, phone } = req.body || {};
    const update = {};

    if (name !== undefined) {
      const n = String(name).trim();
      if (!n) return res.status(400).json({ ok: false, error: "Name can't be empty." });
      if (n.length > 80) return res.status(400).json({ ok: false, error: "Name is too long." });
      update.name = n;
      // The login form's placeholder name stops counting as missing only when the
      // owner confirms a name from Profile (confirmName), or types a different one.
      if (existing.profilePending && (req.body.confirmName === true || n !== existing.name)) update.profilePending = false;
    }

    if (phone !== undefined) {
      const p = String(phone).trim();
      if (p && !isValidPhone(p)) {
        return res.status(400).json({ ok: false, error: "Enter a valid phone number." });
      }
      update.phone = p;
    }

    const education = educationData(req.body || {});
    if (education.error) return res.status(400).json({ ok: false, error: education.error });
    Object.assign(update, education.data);

    const user = await prisma.user.update({ where: { id: req.user.sub }, data: update });
    res.json({ ok: true, user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
