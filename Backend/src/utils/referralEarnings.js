const crypto = require("crypto");
const { prisma } = require("../db");
const { lockUser } = require("./wallet");
const { addNotification, sendCareerEmail } = require("./notifications");

// Refer & Earn.
//
// - A student gets a referral code only after they have bought a program
//   (hasPurchased). Without a purchase there is no code to share, and an old
//   code from the retired referral programme isn't accepted either.
// - A friend enters the code at checkout. It is checked there (checkReferralCode)
//   and again when the order is made, then saved on the Payment.
// - When that payment lands, the referrer earns REFERRAL_PERCENT of what the
//   friend paid (recordReferralEarning). Wallet credit the friend spent isn't
//   money paid, so it doesn't count; a purchase paid wholly from the wallet earns
//   nothing. Plan upgrades and admin payment requests don't take a code.
// - The earning is held for HOLD_DAYS after the purchase, then it can be
//   withdrawn: the student gives a UPI ID (requestPayout) and Crix pays it by
//   hand within PAYOUT_HOURS, marking it paid in Admin.
//
// This is real money, kept apart from wallet credit (utils/wallet.js), which
// can only be spent on the site. All amounts here are in PAISE unless a name
// says "Rupees".

const REFERRAL_PERCENT = 5;
const HOLD_DAYS = 10;
const PAYOUT_HOURS = 48;
const DAY_MS = 24 * 60 * 60 * 1000;

// No 0/O or 1/I, so a code read out loud or copied by hand still works.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_PREFIX = "CRIX";

// What people type: any case, with spaces or dashes.
const normalizeCode = (code) => (typeof code === "string" ? code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 32) : "");

// A UPI ID looks like name@bank: letters, digits, dots, dashes and underscores,
// then an @ and the handle's letters.
const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;
const normalizeUpi = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, "") : "");
const isValidUpi = (v) => UPI_RE.test(v) && v.length <= 100;

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "A friend";

// The payments that make a student a buyer: any paid program purchase of theirs
// (online or from the wallet) or a paid admin payment request — not an old
// aptitude-test fee, and not an upgrade on its own (an upgrade follows a purchase anyway).
const purchaseWhere = (userId) => ({
  status: "paid",
  jobApplicationId: null,
  fromTier: null,
  OR: [{ application: { userId } }, { userId }],
});

async function hasPurchased(userId, db = prisma) {
  if (!userId) return false;
  return (await db.payment.count({ where: purchaseWhere(userId) })) > 0;
}

function randomCode() {
  let out = CODE_PREFIX;
  const bytes = crypto.randomBytes(6);
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

// The student's code, made the first time it is asked for. Only call it for a
// student who has bought (hasPurchased) — that's the rule for having one.
async function ensureReferralCode(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
  if (!user) return null;
  if (user.referralCode) return user.referralCode;
  for (let i = 0; i < 8; i += 1) {
    const code = randomCode();
    try {
      // Only fills an empty code, so two requests racing keep the same one.
      const res = await prisma.user.updateMany({ where: { id: userId, referralCode: null }, data: { referralCode: code } });
      if (res.count) return code;
      const again = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
      return again && again.referralCode;
    } catch (e) {
      if (!(e && e.code === "P2002")) throw e; // that code is taken: draw another
    }
  }
  throw new Error("Could not create a referral code");
}

// Is `code` one this buyer may use? Returns { ok: true, referrer: { id, name }, code }
// or { ok: false, error }. The same answer whether a code doesn't exist or belongs
// to someone who hasn't bought yet, so codes can't be probed for accounts.
async function checkReferralCode(rawCode, buyerId) {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, error: "Enter a referral code." };
  const referrer = await prisma.user.findUnique({ where: { referralCode: code }, select: { id: true, name: true, role: true } });
  if (referrer && referrer.id === buyerId) return { ok: false, error: "You can't use your own referral code." };
  if (!referrer || referrer.role !== "student" || !(await hasPurchased(referrer.id))) {
    return { ok: false, error: "That referral code isn't valid. Check it with the friend who shared it." };
  }
  return { ok: true, code, referrer: { id: referrer.id, name: firstName(referrer.name) } };
}

// The referral fields for a new Payment, from what the buyer sent at checkout.
// No code: {}. A bad code: { error } (the order is refused, so the buyer isn't
// surprised later that it didn't count).
async function referralForOrder(rawCode, buyerId) {
  if (rawCode === undefined || rawCode === null || rawCode === "") return { data: {} };
  if (typeof rawCode !== "string") return { error: "The referral code must be text." };
  const checked = await checkReferralCode(rawCode, buyerId);
  if (!checked.ok) return { error: checked.error };
  return { data: { referrerId: checked.referrer.id, referrerCode: checked.code } };
}

// Called when a program payment has been confirmed (routes/payments.js
// grantAccessForPayment, from /verify, the webhook or a wallet purchase).
// Idempotent: paymentId is unique, so a second call changes nothing.
async function recordReferralEarning(payment, application, itemTitle = "") {
  if (!payment || payment.status !== "paid" || !payment.referrerId || payment.fromTier) return null;
  const buyerId = application && application.userId;
  if (!buyerId || buyerId === payment.referrerId) return null;
  const purchaseAmount = payment.amount || 0; // money paid through Razorpay, net of wallet credit
  const amount = Math.floor((purchaseAmount * REFERRAL_PERCENT) / 100);
  if (amount <= 0) return null;

  const now = new Date();
  let earning;
  try {
    earning = await prisma.referralEarning.create({
      data: {
        referrerId: payment.referrerId,
        buyerId,
        buyerName: firstName(application.name),
        paymentId: payment.id,
        itemTitle: String(itemTitle || application.refTitle || "").slice(0, 190),
        purchaseAmount,
        percent: REFERRAL_PERCENT,
        amount,
        availableAt: new Date(now.getTime() + HOLD_DAYS * DAY_MS),
      },
    });
  } catch (e) {
    if (e && e.code === "P2002") return null; // already recorded
    if (e && e.code === "P2003") return null; // the referrer's account is gone
    throw e;
  }
  await addNotification(payment.referrerId, {
    title: `You earned ${rupees(amount)} from a referral`,
    body: `${earning.buyerName} bought a training program with your referral code. You can withdraw it to your UPI ID from ${dateText(earning.availableAt)}.`,
    link: "/dashboard?tab=refer",
  });
  return earning;
}

const rupees = (paise) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const dateText = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

// The money side, in paise. `db` may be a transaction client.
async function referralTotals(userId, db = prisma, now = new Date()) {
  const [earned, ready, requested, paid] = await Promise.all([
    db.referralEarning.aggregate({ where: { referrerId: userId, cancelledAt: null }, _sum: { amount: true } }),
    db.referralEarning.aggregate({ where: { referrerId: userId, cancelledAt: null, availableAt: { lte: now } }, _sum: { amount: true } }),
    db.referralPayout.aggregate({ where: { userId, status: "requested" }, _sum: { amount: true } }),
    db.referralPayout.aggregate({ where: { userId, status: "paid" }, _sum: { amount: true } }),
  ]);
  const e = earned._sum.amount || 0;
  const r = ready._sum.amount || 0;
  const req = requested._sum.amount || 0;
  const p = paid._sum.amount || 0;
  return {
    earned: e,
    held: e - r, // still inside the 10-day hold
    available: Math.max(0, r - req - p),
    requested: req,
    paidOut: p,
  };
}

const toRupees = (paise) => Math.round(paise) / 100;

// Everything My Dashboard → Refer & Earn shows.
async function getReferralSummary(userId) {
  const eligible = await hasPurchased(userId);
  const base = { eligible, percent: REFERRAL_PERCENT, holdDays: HOLD_DAYS, payoutHours: PAYOUT_HOURS };
  const [code, totals, earnings, payouts] = await Promise.all([
    eligible ? ensureReferralCode(userId) : null,
    referralTotals(userId),
    prisma.referralEarning.findMany({ where: { referrerId: userId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.referralPayout.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const now = Date.now();
  return {
    ...base,
    code: code || null,
    totals: {
      earned: toRupees(totals.earned),
      held: toRupees(totals.held),
      available: toRupees(totals.available),
      requested: toRupees(totals.requested),
      paidOut: toRupees(totals.paidOut),
    },
    // Filled in for the next request: the UPI details used last time.
    lastUpi: payouts.length ? { upiId: payouts[0].upiId, upiName: payouts[0].upiName } : null,
    earnings: earnings.map((e) => ({
      id: e.id,
      buyerName: e.buyerName,
      itemTitle: e.itemTitle,
      purchaseAmount: toRupees(e.purchaseAmount),
      percent: e.percent,
      amount: toRupees(e.amount),
      createdAt: e.createdAt,
      availableAt: e.availableAt,
      status: e.cancelledAt ? "cancelled" : e.availableAt.getTime() <= now ? "available" : "held",
      cancelReason: e.cancelledAt ? e.cancelReason : "",
    })),
    payouts: payouts.map(serializePayout),
  };
}

function serializePayout(p) {
  return {
    id: p.id,
    amount: toRupees(p.amount),
    upiId: p.upiId,
    upiName: p.upiName,
    status: p.status,
    dueBy: p.dueBy,
    paidAt: p.paidAt,
    reference: p.reference,
    adminNote: p.adminNote,
    createdAt: p.createdAt,
  };
}

// The student asks for everything available to be sent to their UPI ID.
// Returns { ok: true, payout } or { ok: false, status, error }.
async function requestPayout(userId, { upiId, upiName } = {}) {
  const upi = normalizeUpi(upiId);
  if (!isValidUpi(upi)) return { ok: false, status: 400, error: "Enter a valid UPI ID, like name@okhdfcbank." };
  if (upiName !== undefined && typeof upiName !== "string") return { ok: false, status: 400, error: "The account holder's name must be text." };
  const name = String(upiName || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 100) return { ok: false, status: 400, error: "Enter the name on your UPI account." };

  const result = await prisma.$transaction(async (tx) => {
    // Lock before reading, so a double click can't request the same money twice.
    await lockUser(tx, userId);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
    if (!user || user.role !== "student") return { ok: false, status: 404, error: "Account not found." };
    const open = await tx.referralPayout.count({ where: { userId, status: "requested" } });
    if (open) return { ok: false, status: 400, error: "You already have a withdrawal being processed. You can ask for the next one once it has been paid." };
    const totals = await referralTotals(userId, tx);
    if (totals.available < 100) {
      return { ok: false, status: 400, error: totals.held > 0
        ? `Nothing is ready to withdraw yet. Earnings can be withdrawn ${HOLD_DAYS} days after your friend's purchase.`
        : "You have no referral earnings to withdraw yet." };
    }
    // Whole paise are fine for UPI, but keep it to whole rupees + paise as earned.
    const payout = await tx.referralPayout.create({
      data: { userId, amount: totals.available, upiId: upi, upiName: name, dueBy: new Date(Date.now() + PAYOUT_HOURS * 60 * 60 * 1000) },
    });
    return { ok: true, payout };
  });

  if (result.ok) {
    sendCareerEmail("sendReferralPayoutRequestedEmail", { amount: result.payout.amount / 100 });
    await addNotification(userId, {
      title: `Withdrawal of ${rupees(result.payout.amount)} requested`,
      body: `We'll send it to ${upi} within ${PAYOUT_HOURS} hours.`,
      link: "/dashboard?tab=refer",
    });
    return { ok: true, payout: serializePayout(result.payout) };
  }
  return result;
}

// ---------- admin ----------
const PAYOUT_INCLUDE = { user: { select: { id: true, name: true, email: true, phone: true } } };

function serializeAdminPayout(p, now = Date.now()) {
  return {
    ...serializePayout(p),
    user: p.user ? { _id: p.user.id, name: p.user.name, email: p.user.email, phone: p.user.phone } : null,
    overdue: p.status === "requested" && p.dueBy.getTime() < now,
  };
}

async function listPayouts({ status } = {}) {
  const where = ["requested", "paid", "rejected"].includes(status) ? { status } : {};
  const [rows, counts] = await Promise.all([
    prisma.referralPayout.findMany({ where, include: PAYOUT_INCLUDE, orderBy: [{ status: "asc" }, { dueBy: "asc" }], take: 300 }),
    prisma.referralPayout.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
  ]);
  const now = Date.now();
  const summary = { requested: 0, requestedAmount: 0, paid: 0, paidAmount: 0, rejected: 0, overdue: 0 };
  for (const c of counts) {
    summary[c.status] = c._count._all;
    if (c.status === "requested") summary.requestedAmount = toRupees(c._sum.amount || 0);
    if (c.status === "paid") summary.paidAmount = toRupees(c._sum.amount || 0);
  }
  summary.overdue = await prisma.referralPayout.count({ where: { status: "requested", dueBy: { lt: new Date(now) } } });
  return { payouts: rows.map((p) => serializeAdminPayout(p, now)), summary };
}

// action "paid" needs the UPI reference; "rejected" needs a reason the student sees.
async function settlePayout(id, { action, reference, note }, adminId) {
  if (!["paid", "rejected"].includes(action)) return { ok: false, status: 400, error: "Unknown action." };
  if ((reference !== undefined && typeof reference !== "string") || (note !== undefined && typeof note !== "string")) {
    return { ok: false, status: 400, error: "The reference and note must be text." };
  }
  const ref = String(reference || "").trim().slice(0, 100);
  const cleanNote = String(note || "").trim().slice(0, 200);
  if (action === "paid" && ref.length < 4) return { ok: false, status: 400, error: "Enter the UPI transaction reference (UTR) of the payment you made." };
  if (action === "rejected" && cleanNote.length < 3) return { ok: false, status: 400, error: "Say why it was rejected — the student sees this." };

  // Only a request still waiting can be settled, and only once.
  const res = await prisma.referralPayout.updateMany({
    where: { id, status: "requested" },
    data: action === "paid"
      ? { status: "paid", paidAt: new Date(), reference: ref, adminNote: cleanNote, handledBy: adminId }
      : { status: "rejected", adminNote: cleanNote, handledBy: adminId },
  });
  const payout = await prisma.referralPayout.findUnique({ where: { id }, include: PAYOUT_INCLUDE });
  if (!payout) return { ok: false, status: 404, error: "Withdrawal request not found." };
  if (!res.count) return { ok: false, status: 400, error: `This request was already marked ${payout.status}.` };

  console.log(`[admin] ${adminId} marked referral payout ${id} ${action}`);
  if (payout.user) {
    if (action === "paid") {
      await addNotification(payout.userId, {
        title: `${rupees(payout.amount)} sent to your UPI ID`,
        body: `Your referral earnings were paid to ${payout.upiId}. UPI reference: ${ref}.`,
        link: "/dashboard?tab=refer",
      });
      sendCareerEmail("sendReferralPayoutPaidEmail", { to: payout.user.email, name: payout.user.name, amount: payout.amount / 100, upiId: payout.upiId, reference: ref });
    } else {
      await addNotification(payout.userId, {
        title: "Your withdrawal request wasn't paid",
        body: `${cleanNote} The ${rupees(payout.amount)} is back in your available referral earnings — check your UPI details and ask again.`,
        link: "/dashboard?tab=refer",
      });
    }
  }
  return { ok: true, payout: serializeAdminPayout(payout) };
}

async function listEarnings() {
  const rows = await prisma.referralEarning.findMany({
    include: { referrer: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const now = Date.now();
  return rows.map((e) => ({
    id: e.id,
    referrer: e.referrer ? { _id: e.referrer.id, name: e.referrer.name, email: e.referrer.email } : null,
    buyerName: e.buyerName,
    itemTitle: e.itemTitle,
    purchaseAmount: toRupees(e.purchaseAmount),
    amount: toRupees(e.amount),
    createdAt: e.createdAt,
    availableAt: e.availableAt,
    status: e.cancelledAt ? "cancelled" : e.availableAt.getTime() <= now ? "available" : "held",
    cancelReason: e.cancelReason,
  }));
}

// An earning can be cancelled only while it is still held (e.g. the friend's
// purchase was refunded): after that it may already have been withdrawn.
async function cancelEarning(id, reason, adminId) {
  if (reason !== undefined && typeof reason !== "string") return { ok: false, status: 400, error: "The reason must be text." };
  const why = String(reason || "").trim().slice(0, 190);
  if (why.length < 3) return { ok: false, status: 400, error: "Say why it is cancelled — the student sees this." };
  const res = await prisma.referralEarning.updateMany({
    where: { id, cancelledAt: null, availableAt: { gt: new Date() } },
    data: { cancelledAt: new Date(), cancelReason: why },
  });
  const earning = await prisma.referralEarning.findUnique({ where: { id } });
  if (!earning) return { ok: false, status: 404, error: "Earning not found." };
  if (!res.count) {
    return { ok: false, status: 400, error: earning.cancelledAt ? "It is already cancelled." : "Its hold has ended, so it can no longer be cancelled." };
  }
  console.log(`[admin] ${adminId} cancelled referral earning ${id}`);
  await addNotification(earning.referrerId, {
    title: `A referral earning of ${rupees(earning.amount)} was cancelled`,
    body: why,
    link: "/dashboard?tab=refer",
  });
  return { ok: true };
}

module.exports = {
  REFERRAL_PERCENT,
  HOLD_DAYS,
  PAYOUT_HOURS,
  normalizeCode,
  isValidUpi,
  hasPurchased,
  ensureReferralCode,
  checkReferralCode,
  referralForOrder,
  recordReferralEarning,
  referralTotals,
  getReferralSummary,
  requestPayout,
  listPayouts,
  settlePayout,
  listEarnings,
  cancelEarning,
};
