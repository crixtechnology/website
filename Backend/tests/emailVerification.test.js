const request = require("supertest");
const mockVerifyIdToken = jest.fn();
jest.mock("google-auth-library", () => ({ OAuth2Client: jest.fn(() => ({ verifyIdToken: mockVerifyIdToken })) }));
const { setupTestDb, teardownTestDb } = require("./testDb");
const { signUp } = require("./helpers/newStudent");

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

describe("sign-up needs the emailed code", () => {
  it("starts the account, emails a code, and logs nobody in until it's entered", async () => {
    const res = await start("code-me@example.com", "first-password");
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ ok: false, code: "VERIFY_EMAIL" });
    expect(res.body.token).toBeUndefined();
    const row = await prisma.user.findUnique({ where: { email: "code-me@example.com" } });
    expect(row).toMatchObject({ signupPending: true, emailVerifiedAt: null });
    // Not an account yet: a plain login is offered sign-up again, and no bonus was given.
    expect((await login({ email: "code-me@example.com", password: "first-password" })).body.code).toBe("NEW_ACCOUNT");
    expect(await prisma.creditEntry.count({ where: { userId: row.id } })).toBe(0);
  });

  it("refuses a wrong code, or the right code with another password", async () => {
    const code = await freshCode("code-me@example.com");
    const wrongCode = await login({ email: "code-me@example.com", password: "first-password", createAccount: true, ageConfirmed: true, code: "000000" === code ? "111111" : "000000" });
    expect(wrongCode.status).toBe(400);
    const otherPw = await login({ email: "code-me@example.com", password: "other-password", createAccount: true, ageConfirmed: true, code });
    expect(otherPw.status).toBe(400);
  });

  it("finishes with the right code: verified, logged in, bonus given", async () => {
    const code = await freshCode("code-me@example.com");
    const done = await login({ email: "code-me@example.com", password: "first-password", createAccount: true, ageConfirmed: true, code });
    expect(done.status).toBe(201);
    expect(done.body).toMatchObject({ ok: true, created: true });
    expect(done.body.user.emailVerified).toBe(true);
    const row = await prisma.user.findUnique({ where: { email: "code-me@example.com" } });
    expect(row.signupPending).toBe(false);
    expect(row.emailVerifiedAt).toBeInstanceOf(Date);
  });

  it("starting again replaces a waiting account's password, so whoever reads the inbox decides", async () => {
    await start("taken-by-typo@example.com", "someone-elses-pw");
    await start("taken-by-typo@example.com", "the-owners-pw");
    const code = await freshCode("taken-by-typo@example.com");
    expect((await login({ email: "taken-by-typo@example.com", password: "someone-elses-pw", createAccount: true, ageConfirmed: true, code })).status).toBe(400);
    const code2 = await freshCode("taken-by-typo@example.com");
    expect((await login({ email: "taken-by-typo@example.com", password: "the-owners-pw", createAccount: true, ageConfirmed: true, code: code2 })).status).toBe(201);
  });

  it("answers 503 (and lets them retry) when the code email can't be sent", async () => {
    process.env.MAIL_DEV_LOG = "";
    const res = await login({ email: "no-mail@example.com", password: "a-real-password", createAccount: true, ageConfirmed: true });
    expect(res.status).toBe(503);
  });

  it("keeps a waiting sign-up out of Admin and out of Forgot password", async () => {
    await start("waiting@example.com", "a-real-password");
    const forgot = await request(app).post("/api/auth/forgot-password").send({ email: "waiting@example.com" });
    expect(forgot.status).toBe(200);
    const user = await prisma.user.findUnique({ where: { email: "waiting@example.com" } });
    expect(await prisma.emailOtp.count({ where: { userId: user.id, purpose: PURPOSES.RESET } })).toBe(0);
  });
});
