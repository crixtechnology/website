const request = require("supertest");

// Sign-up from the login form takes the emailed 6-digit code (routes/auth.js
// createFromLogin): step 1 starts the account and emails a code, step 2 sends
// the code and logs in. Tests can't read the email, so this does step 1 the
// way the server does (a waiting account with this password) and swaps in a
// code it knows (utils/otp.js issueOtp), then finishes through the real
// endpoint. Step 1 itself — its checks, the email, the rate limit — is
// covered in emailVerification.test.js; doing it here directly keeps files
// that make many students inside the per-IP login allowance. Anything that
// step 1 would refuse (no age box, a short password) still goes to it.
async function signUp(app, { email, password, ageConfirmed = true }) {
  const normalized = String(email || "").toLowerCase().trim();
  if (ageConfirmed !== true || typeof password !== "string" || password.length < 8 || password.length > 72) {
    return request(app).post("/api/auth/login").send({ email, password, createAccount: true, ageConfirmed });
  }
  const bcrypt = require("bcryptjs");
  const { prisma } = require("../../src/db");
  const { issueOtp, PURPOSES } = require("../../src/utils/otp");
  const { nameFromEmail } = require("../../src/utils/accounts");
  const passwordHash = await bcrypt.hash(password, 4);
  const existing = await prisma.user.findUnique({ where: { email: normalized } });
  if (existing && !existing.signupPending) {
    return request(app).post("/api/auth/login").send({ email, password, createAccount: true, ageConfirmed });
  }
  const user = existing
    ? await prisma.user.update({ where: { id: existing.id }, data: { passwordHash } })
    : await prisma.user.create({
      data: { name: nameFromEmail(normalized), email: normalized, phone: "", passwordHash, role: "student", ageConfirmedAt: new Date(), profilePending: true, signupPending: true },
    });
  await prisma.emailOtp.deleteMany({ where: { userId: user.id, purpose: PURPOSES.VERIFY_EMAIL } });
  const { code } = await issueOtp(user.id, PURPOSES.VERIFY_EMAIL);
  return request(app).post("/api/auth/login").send({ email, password, createAccount: true, ageConfirmed, code });
}

// Creates a student the way the site does: the login form with a new email
// (createAccount + the age box + the emailed code), then Profile saves the
// name and phone. Returns { status, body: { ok, token, user } }.
async function newStudent(app, { name = "Student", email, phone = "", password = "a-real-password" } = {}) {
  const created = await signUp(app, { email, password });
  if (created.status !== 201 || !name) return created;
  const saved = await request(app).patch("/api/auth/me").set("Authorization", `Bearer ${created.body.token}`)
    .send({ name, ...(phone ? { phone } : {}), confirmName: true });
  return { status: created.status, body: { ...created.body, user: saved.body.user || created.body.user } };
}

module.exports = { newStudent, signUp };
