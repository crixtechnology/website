const express = require("express");
const { requireAuth } = require("../middleware/requireAuth");
const { requireAdmin } = require("../middleware/requireAdmin");
const { publicWriteLimiter } = require("../utils/rateLimit");
const {
  getReferralSummary, checkReferralCode, requestPayout,
  listPayouts, settlePayout, listEarnings, cancelEarning,
} = require("../utils/referralEarnings");

// Refer & Earn (utils/referralEarnings.js has the rules).
const router = express.Router();

// ---------- student ----------
// My code (only once I've bought a program), what I've earned, and my withdrawals.
router.get("/me/referrals", requireAuth, async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, referrals: await getReferralSummary(req.user.sub) });
  } catch (e) {
    next(e);
  }
});

// Checkout: is this referral code one I can use? Body: { code }.
// Rate limited so codes can't be guessed in bulk.
router.post("/referrals/check", publicWriteLimiter, requireAuth, async (req, res, next) => {
  try {
    const result = await checkReferralCode((req.body || {}).code, req.user.sub);
    if (!result.ok) return res.status(400).json({ ok: false, error: result.error });
    res.json({ ok: true, code: result.code, referrerName: result.referrer.name });
  } catch (e) {
    next(e);
  }
});

// Withdraw everything available to a UPI ID. Body: { upiId, upiName }.
router.post("/me/referrals/payouts", publicWriteLimiter, requireAuth, async (req, res, next) => {
  try {
    const result = await requestPayout(req.user.sub, req.body || {});
    if (!result.ok) return res.status(result.status).json({ ok: false, error: result.error });
    res.status(201).json({ ok: true, payout: result.payout, referrals: await getReferralSummary(req.user.sub) });
  } catch (e) {
    next(e);
  }
});

// ---------- admin ----------
// ?status=requested|paid|rejected (default: all, waiting ones first, soonest due first).
router.get("/admin/referral-payouts", requireAdmin, async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await listPayouts({ status: req.query.status })) });
  } catch (e) {
    next(e);
  }
});

// Body: { action: "paid", reference } or { action: "rejected", note }.
router.post("/admin/referral-payouts/:id", requireAdmin, async (req, res, next) => {
  try {
    const result = await settlePayout(req.params.id, req.body || {}, req.admin.sub);
    if (!result.ok) return res.status(result.status).json({ ok: false, error: result.error });
    res.json({ ok: true, payout: result.payout });
  } catch (e) {
    next(e);
  }
});

router.get("/admin/referral-earnings", requireAdmin, async (req, res, next) => {
  try {
    res.json({ ok: true, earnings: await listEarnings() });
  } catch (e) {
    next(e);
  }
});

// Body: { reason }. Only while the earning is still in its hold.
router.post("/admin/referral-earnings/:id/cancel", requireAdmin, async (req, res, next) => {
  try {
    const result = await cancelEarning(req.params.id, (req.body || {}).reason, req.admin.sub);
    if (!result.ok) return res.status(result.status).json({ ok: false, error: result.error });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
