const request = require("supertest");
const crypto = require("crypto");
const { setupTestDb, teardownTestDb } = require("./testDb");
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "test-key-secret";
const { newStudent } = require("./helpers/newStudent");
const { signToken } = require("../src/utils/jwt");

jest.mock("../src/utils/rateLimit", () => ({ publicWriteLimiter: (req, res, next) => next() }));
jest.mock("../src/utils/mailer", () => ({
  sendApplicationEmail: jest.fn(async () => ({})),
  sendWelcomeEmail: jest.fn(async () => ({})),
  sendReceiptEmail: jest.fn(async () => ({})),
  sendWalletCreditEmail: jest.fn(async () => ({})),
  sendOtpEmail: jest.fn(async () => ({ sent: true })),
  sendReferralPayoutRequestedEmail: jest.fn(async () => ({})),
  sendReferralPayoutPaidEmail: jest.fn(async () => ({})),
}));
jest.mock("../src/utils/receiptPdf", () => ({ buildReceiptPdfBuffer: jest.fn(() => Buffer.from("fake-pdf")) }));
jest.mock("../src/utils/razorpay", () => ({
  isLiveBlocked: false,
  razorpay: { orders: {
    create: jest.fn(async () => ({ id: `order_r_${Math.random().toString(36).slice(2)}`, currency: "INR" })),
    fetch: jest.fn(async (id) => ({ id, status: "attempted" })),
  } },
}));
jest.mock("../src/utils/proctorStorage", () => ({
  PENDING_PREFIX: "pending:",
  saveSnapshot: jest.fn(async () => "local:x/y.jpg"),
  readSnapshot: jest.fn(async () => Buffer.from([])),
  deleteSnapshot: jest.fn(async () => {}),
}));
const mailer = require("../src/utils/mailer");

let app, prisma, adminToken;

beforeAll(async () => {
  app = await setupTestDb();
  ({ prisma } = require("../src/db"));
  const admin = await prisma.user.create({ data: { name: "Admin", email: "admin@test.com", passwordHash: "x", role: "admin" } });
  adminToken = signToken({ sub: admin.id, role: "admin", email: admin.email }, { expiresIn: "1h" });
}, 60000);
afterAll(async () => { await teardownTestDb(); });

const authed = (req, token) => req.set("Authorization", `Bearer ${token}`);
let seq = 0;

async function signup(label) {
  const email = `${label}${++seq}@example.com`;
  const res = await newStudent(app, { name: `${label} Person`, email, phone: "9876500000", password: "a-real-password" });
  expect(res.status).toBe(201);
  return { id: res.body.user.id, email, token: res.body.token };
}

async function openCourse(price = 10000) {
  const create = await authed(request(app).post("/api/admin/courses"), adminToken).send({
    type: "internship", title: `Referral Course ${Date.now()}-${Math.random()}`, tiers: [{ tier: "basic", price }],
  });
  const open = await authed(request(app).put(`/api/admin/courses/${create.body.course._id}`), adminToken).send({ status: "open" });
  return open.body.course;
}

async function startOrder(student, course, extra = {}) {
  const app1 = await authed(request(app).post("/api/applications"), student.token).send({
    type: "internship", refTitle: course.title, courseSlug: course.slug, tier: "basic",
    name: "Student Person", email: student.email, phone: "9876500000",
  });
  return authed(request(app).post("/api/payments/create-order"), student.token)
    .send({ acceptTerms: true, applicationId: app1.body.application._id, courseSlug: course.slug, tier: "basic", ...extra });
}

const verify = (orderId, paymentId = `pay_${Math.random().toString(36).slice(2)}`) => request(app).post("/api/payments/verify").send({
  razorpay_order_id: orderId, razorpay_payment_id: paymentId,
  razorpay_signature: crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex"),
});

async function buy(student, course, extra) {
  const order = await startOrder(student, course, extra);
  expect(order.status).toBe(201);
  const paid = await verify(order.body.orderId);
  expect(paid.status).toBe(200);
  return order.body.orderId;
}

const summary = async (student) => (await authed(request(app).get("/api/me/referrals"), student.token)).body.referrals;
const check = (student, code) => authed(request(app).post("/api/referrals/check"), student.token).send({ code });
const withdraw = (student, body) => authed(request(app).post("/api/me/referrals/payouts"), student.token).send(body);
// Moves every earning past its 10-day hold.
const endHolds = () => prisma.referralEarning.updateMany({ data: { availableAt: new Date(Date.now() - 1000) } });

describe("Refer & Earn", () => {
  it("gives no code until the student has bought a program", async () => {
    const course = await openCourse();
    const student = await signup("nocode");
    expect(await summary(student)).toMatchObject({ eligible: false, code: null, percent: 5, holdDays: 10, payoutHours: 48 });

    await buy(student, course);
    const after = await summary(student);
    expect(after.eligible).toBe(true);
    expect(after.code).toMatch(/^CRIX[A-Z2-9]{6}$/);
    // The same code every time.
    expect((await summary(student)).code).toBe(after.code);
  });

  it("checks a code at checkout: real buyer's code ok, own code and unknown codes refused", async () => {
    const course = await openCourse();
    const referrer = await signup("ref");
    await buy(referrer, course);
    const { code } = await summary(referrer);
    const friend = await signup("friend");

    const ok = await check(friend, code.toLowerCase().replace(/^crix/, "crix-"));
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true, code, referrerName: "ref" });

    expect((await check(referrer, code)).body.error).toMatch(/own referral code/);
    expect((await check(friend, "CRIXZZZZZZ")).status).toBe(400);
    expect((await check(friend, "")).status).toBe(400);

    // A code left over from the old programme, on an account that never bought, isn't accepted.
    const nonBuyer = await signup("old");
    await prisma.user.update({ where: { id: nonBuyer.id }, data: { referralCode: "CRIXOLD234" } });
    expect((await check(friend, "CRIXOLD234")).status).toBe(400);

    // A bad code stops the order instead of being dropped silently.
    const bad = await startOrder(friend, course, { referralCode: "CRIXZZZZZZ" });
    expect(bad.status).toBe(400);
  });

  it("pays the referrer 5% of what the friend paid, once, held for 10 days, then withdrawable to UPI", async () => {
    const course = await openCourse(10000);
    const referrer = await signup("earner");
    await buy(referrer, course);
    const { code } = await summary(referrer);

    const friend = await signup("buyer");
    const orderId = await buy(friend, await openCourse(10000), { referralCode: code });
    // The webhook-style second confirmation records nothing new.
    await verify(orderId);

    let s = await summary(referrer);
    expect(s.earnings).toHaveLength(1);
    expect(s.earnings[0]).toMatchObject({ amount: 500, purchaseAmount: 10000, percent: 5, status: "held", buyerName: "Student" });
    expect(s.totals).toMatchObject({ earned: 500, held: 500, available: 0 });
    const holdDays = (new Date(s.earnings[0].availableAt) - new Date(s.earnings[0].createdAt)) / 86400000;
    expect(Math.round(holdDays)).toBe(10);

    // Still held: nothing to withdraw.
    const early = await withdraw(referrer, { upiId: "earner@okhdfcbank", upiName: "Earner Person" });
    expect(early.status).toBe(400);
    expect(early.body.error).toMatch(/10 days/);

    await endHolds();
    expect((await summary(referrer)).totals).toMatchObject({ held: 0, available: 500 });

    expect((await withdraw(referrer, { upiId: "not a upi", upiName: "Earner" })).status).toBe(400);
    expect((await withdraw(referrer, { upiId: "earner@okhdfcbank", upiName: "" })).status).toBe(400);

    // Two clicks at once ask once.
    const both = await Promise.all([
      withdraw(referrer, { upiId: "earner@okhdfcbank", upiName: "Earner Person" }),
      withdraw(referrer, { upiId: "earner@okhdfcbank", upiName: "Earner Person" }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    const made = both.find((r) => r.status === 201).body;
    expect(made.payout).toMatchObject({ amount: 500, status: "requested", upiId: "earner@okhdfcbank" });
    expect((new Date(made.payout.dueBy) - new Date(made.payout.createdAt)) / 3600000).toBeCloseTo(48, 0);
    expect(made.referrals.totals).toMatchObject({ available: 0, requested: 500 });
    expect(mailer.sendReferralPayoutRequestedEmail).toHaveBeenCalled();

    // Admin sees it and marks it paid with the UPI reference.
    const list = await authed(request(app).get("/api/admin/referral-payouts?status=requested"), adminToken);
    expect(list.body.payouts).toHaveLength(1);
    expect(list.body.summary).toMatchObject({ requested: 1, requestedAmount: 500 });
    const id = list.body.payouts[0].id;
    expect((await authed(request(app).post(`/api/admin/referral-payouts/${id}`), referrer.token).send({ action: "paid", reference: "UTR12345" })).status).toBe(403);
    expect((await authed(request(app).post(`/api/admin/referral-payouts/${id}`), adminToken).send({ action: "paid" })).status).toBe(400);
    const paid = await authed(request(app).post(`/api/admin/referral-payouts/${id}`), adminToken).send({ action: "paid", reference: "UTR12345" });
    expect(paid.status).toBe(200);
    expect(paid.body.payout).toMatchObject({ status: "paid", reference: "UTR12345" });
    expect((await authed(request(app).post(`/api/admin/referral-payouts/${id}`), adminToken).send({ action: "rejected", note: "oops" })).status).toBe(400);
    expect(mailer.sendReferralPayoutPaidEmail).toHaveBeenCalledWith(expect.objectContaining({ amount: 500, reference: "UTR12345" }));

    s = await summary(referrer);
    expect(s.totals).toMatchObject({ earned: 500, available: 0, requested: 0, paidOut: 500 });
    expect(s.lastUpi).toEqual({ upiId: "earner@okhdfcbank", upiName: "Earner Person" });
  });

  it("returns a rejected withdrawal to the available balance", async () => {
    const course = await openCourse(2000);
    const referrer = await signup("rej");
    await buy(referrer, course);
    const { code } = await summary(referrer);
    await buy(await signup("rejfriend"), await openCourse(2000), { referralCode: code });
    await endHolds();
    const req1 = await withdraw(referrer, { upiId: "rej@ybl", upiName: "Rej Person" });
    expect(req1.status).toBe(201);
    const res = await authed(request(app).post(`/api/admin/referral-payouts/${req1.body.payout.id}`), adminToken)
      .send({ action: "rejected", note: "The UPI ID doesn't exist." });
    expect(res.status).toBe(200);
    expect((await summary(referrer)).totals).toMatchObject({ available: 100, requested: 0, paidOut: 0 });
  });

  it("earns nothing on wallet credit, and an admin can cancel an earning only while it is held", async () => {
    const course = await openCourse(1000);
    const referrer = await signup("partial");
    await buy(referrer, course);
    const { code } = await summary(referrer);

    // The friend has ₹400 of wallet credit: they pay ₹600 online, which is what earns.
    const friend = await signup("credit");
    await authed(request(app).post(`/api/admin/users/${friend.id}/wallet`), adminToken).send({ rupees: 400 });
    await buy(friend, await openCourse(1000), { referralCode: code });
    const s = await summary(referrer);
    expect(s.earnings[0]).toMatchObject({ purchaseAmount: 600, amount: 30 });

    const earnings = await authed(request(app).get("/api/admin/referral-earnings"), adminToken);
    const id = earnings.body.earnings.find((e) => e.referrer._id === referrer.id).id;
    expect((await authed(request(app).post(`/api/admin/referral-earnings/${id}/cancel`), adminToken).send({})).status).toBe(400);
    expect((await authed(request(app).post(`/api/admin/referral-earnings/${id}/cancel`), adminToken).send({ reason: "Refunded" })).status).toBe(200);
    expect((await summary(referrer)).totals).toMatchObject({ earned: 0, held: 0, available: 0 });
    expect((await summary(referrer)).earnings[0]).toMatchObject({ status: "cancelled", cancelReason: "Refunded" });

    // Past the hold it can't be cancelled any more.
    await buy(await signup("credit2"), await openCourse(1000), { referralCode: code });
    await endHolds();
    const second = (await authed(request(app).get("/api/admin/referral-earnings"), adminToken)).body.earnings.find((e) => e.status === "available" && e.referrer._id === referrer.id);
    expect((await authed(request(app).post(`/api/admin/referral-earnings/${second.id}/cancel`), adminToken).send({ reason: "Late" })).status).toBe(400);
  });

  it("won't delete an account while a withdrawal is being paid, and keeps paid withdrawals after deletion", async () => {
    const course = await openCourse(2000);
    const referrer = await signup("leaver");
    await buy(referrer, course);
    const { code } = await summary(referrer);
    await buy(await signup("leaverfriend"), await openCourse(2000), { referralCode: code });
    await endHolds();
    const made = await withdraw(referrer, { upiId: "leaver@ybl", upiName: "Leaver Person" });
    expect(made.status).toBe(201);

    const blocked = await authed(request(app).delete(`/api/admin/users/${referrer.id}`), adminToken);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/withdrawal/);

    await authed(request(app).post(`/api/admin/referral-payouts/${made.body.payout.id}`), adminToken).send({ action: "paid", reference: "UTR999" });
    expect((await authed(request(app).delete(`/api/admin/users/${referrer.id}`), adminToken)).status).toBe(200);
    const kept = await prisma.referralPayout.findUnique({ where: { id: made.body.payout.id } });
    expect(kept).toMatchObject({ userId: null, status: "paid", amount: 10000 });
    expect(await prisma.referralEarning.count({ where: { referrerId: referrer.id } })).toBe(0);
  });
});
