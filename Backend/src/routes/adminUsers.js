const express = require("express");
const { prisma } = require("../db");
const { requireAdmin } = require("../middleware/requireAdmin");
const { deleteAccount } = require("../utils/accountDeletion");
const { serializeEnrollment } = require("../utils/enrollmentAccess");
const { serialize } = require("../utils/serialize");
const bcrypt = require("bcryptjs");
const { generateDefaultPassword } = require("../utils/passwordVault");
const { clearOtps } = require("../utils/otp");
const { getWallet, adjustCredit, MAX_ADJUSTMENT_RUPEES } = require("../utils/wallet");

const { queryText } = require("../utils/validators");
const router = express.Router();

const SAFE_FIELDS = {
  id: true, name: true, email: true, phone: true, role: true, profilePending: true, createdAt: true,
  college: true, course: true, department: true, semester: true, passingYear: true,
  internshipDomain: true, importedAt: true,
};

// ---------- admin: user directory, search + full CRUD ----------
// This is the "user data" section of the admin panel's search — separate
// from /admin/enrollments (subscriptions), which is where granting/editing/
// revoking course access actually happens (see routes/enrollments.js). This
// file just manages the accounts themselves.
router.get("/admin/users", requireAdmin, async (req, res, next) => {
  try {
    const q = queryText(req.query.q);
    // A sign-up still waiting for its emailed code isn't an account yet.
    const where = q
      ? { signupPending: false, OR: [{ name: { contains: q } }, { email: { contains: q } }, { phone: { contains: q } }] }
      : { signupPending: false };
    const users = await prisma.user.findMany({ where, select: SAFE_FIELDS, orderBy: { createdAt: "desc" } });
    res.json({ ok: true, users: serialize(users) });
  } catch (e) {
    next(e);
  }
});

// Detail view: the account plus its subscriptions and applications, so the
// admin can grant/edit/revoke access right from a user's page too.
router.get("/admin/users/:id", requireAdmin, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: SAFE_FIELDS });
    if (!user) return res.status(404).json({ ok: false, error: "User not found" });

    const [wallet, enrollments, applications] = await Promise.all([
      getWallet(user.id, 20),
      prisma.enrollment.findMany({
        where: { userId: user.id, status: "active" },
        include: { course: { select: { id: true, title: true, slug: true, type: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.application.findMany({
        where: { userId: user.id },
        select: { id: true, type: true, refTitle: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    res.json({
      ok: true,
      user: serialize(user),
      wallet,
      enrollments: enrollments.map((e) => serializeEnrollment(e)),
      applications: serialize(applications),
    });
  } catch (e) {
    next(e);
  }
});

router.patch("/admin/users/:id", requireAdmin, async (req, res, next) => {
  try {
    const { name, phone, role } = req.body || {};
    const update = {};

    if (name !== undefined) {
      const n = String(name).trim();
      if (!n) return res.status(400).json({ ok: false, error: "Name can't be empty." });
      update.name = n;
      update.profilePending = false; // a name an admin saved is a real one
    }
    if (phone !== undefined) update.phone = String(phone).trim();
    if (role !== undefined) {
      if (!["admin", "student"].includes(role)) {
        return res.status(400).json({ ok: false, error: "role must be admin or student" });
      }
      // Don't let an admin strip their own admin access by mistake through
      // this generic form — same self-protection as the delete route below.
      if (String(req.admin.sub) === String(req.params.id) && role !== "admin") {
        return res.status(400).json({ ok: false, error: "You can't change your own role." });
      }
      update.role = role;
    }

    const user = await prisma.user
      .update({ where: { id: req.params.id }, data: update, select: SAFE_FIELDS })
      .catch(() => null);
    if (!user) return res.status(404).json({ ok: false, error: "User not found" });
    res.json({ ok: true, user: serialize(user) });
  } catch (e) {
    next(e);
  }
});

// ---------- admin: reset a student's password ----------
// For when "Forgot password" can't help (the reset email never arrives): the
// admin confirms who they're talking to, resets here, and passes on the
// temporary password this returns — shown once, never stored in readable form.
// The account is logged out everywhere and asked to choose its own password at
// the next login. Not for admin accounts (use scripts/resetAdminPassword.js).
router.post("/admin/users/:id/reset-password", requireAdmin, async (req, res, next) => {
  try {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ ok: false, error: "User not found" });
    if (target.role === "admin") {
      return res.status(400).json({ ok: false, error: "Admin passwords can't be reset here." });
    }

    const tempPassword = generateDefaultPassword();
    await prisma.user.update({
      where: { id: target.id },
      data: {
        passwordHash: await bcrypt.hash(tempPassword, 10),
        defaultPasswordEnc: null,
        mustChangePassword: true,
        activeSessionId: null,
        activeSessionLastSeenAt: null,
      },
    });
    await clearOtps(target.id);
    console.log(`[admin] ${req.admin.sub} reset the password of user ${target.id}`);

    res.set("Cache-Control", "no-store");
    res.json({ ok: true, tempPassword });
  } catch (e) {
    next(e);
  }
});

// Many student accounts at once, each erased exactly as above. Admin accounts
// (and your own) are left out: delete those one at a time. An account that
// can't be erased just now (a withdrawal being paid, storage unreachable) is
// skipped with the reason; the others still go. Nobody is emailed.
// Body: { ids: [...] } (up to 25; the page sends longer lists in slices).
// Answers { done: [{ _id }], skipped: [{ _id, reason }] }.
const MAX_BULK_DELETE = 25;
router.post("/admin/users/bulk-delete", requireAdmin, async (req, res, next) => {
  try {
    const rawIds = (req.body || {}).ids;
    const ids = Array.isArray(rawIds) ? [...new Set(rawIds.filter((x) => typeof x === "string" && x))] : [];
    if (!ids.length) return res.status(400).json({ ok: false, error: "Choose at least one account." });
    if (ids.length > MAX_BULK_DELETE) return res.status(400).json({ ok: false, error: `Up to ${MAX_BULK_DELETE} accounts at a time.` });
    const done = [];
    const skipped = [];
    for (const id of ids) {
      if (id === String(req.admin.sub)) { skipped.push({ _id: id, reason: "your own account" }); continue; }
      const target = await prisma.user.findUnique({ where: { id } });
      if (!target) { skipped.push({ _id: id, reason: "not found" }); continue; }
      if (target.role === "admin") { skipped.push({ _id: id, reason: "admin account" }); continue; }
      const result = await deleteAccount(target, { requestedBy: "admin", adminId: String(req.admin.sub) });
      if (result.ok) done.push({ _id: id });
      else skipped.push({ _id: id, reason: result.status === 409 ? "withdrawal being paid" : "storage" });
    }
    if (done.length) console.log(`[admin] ${req.admin.sub} deleted ${done.length} user(s): ${done.map((d) => d._id).join(", ")}`);
    res.json({ ok: true, done, skipped });
  } catch (e) {
    next(e);
  }
});

// Adds the same wallet credit to many students at once — each through
// adjustCredit, as from one student's wallet panel, so each is emailed about it.
// Admin accounts have no wallet to use and are skipped.
// Body: { ids: [...], rupees: whole number > 0, note? }. Answers like bulk-delete.
router.post("/admin/users/bulk-credit", requireAdmin, async (req, res, next) => {
  try {
    const { ids: rawIds, rupees, note } = req.body || {};
    const ids = Array.isArray(rawIds) ? [...new Set(rawIds.filter((x) => typeof x === "string" && x))] : [];
    if (!ids.length) return res.status(400).json({ ok: false, error: "Choose at least one student." });
    if (ids.length > MAX_BULK_DELETE) return res.status(400).json({ ok: false, error: `Up to ${MAX_BULK_DELETE} students at a time.` });
    if (!Number.isInteger(rupees) || rupees <= 0 || rupees > MAX_ADJUSTMENT_RUPEES) {
      return res.status(400).json({ ok: false, error: `Enter a whole number of rupees, up to ₹${MAX_ADJUSTMENT_RUPEES.toLocaleString("en-IN")}.` });
    }
    const done = [];
    const skipped = [];
    for (const id of ids) {
      const target = await prisma.user.findUnique({ where: { id }, select: { role: true } });
      if (!target) { skipped.push({ _id: id, reason: "not found" }); continue; }
      if (target.role === "admin") { skipped.push({ _id: id, reason: "admin account" }); continue; }
      const result = await adjustCredit({ userId: id, rupees, note: typeof note === "string" && note.trim() ? note : "Bonus from Crix", adminId: req.admin.sub });
      if (result.ok) done.push({ _id: id, balance: result.balance });
      else skipped.push({ _id: id, reason: result.error });
    }
    res.json({ ok: true, done, skipped });
  } catch (e) {
    next(e);
  }
});

router.delete("/admin/users/:id", requireAdmin, async (req, res, next) => {
  try {
    if (String(req.admin.sub) === String(req.params.id)) {
      return res.status(400).json({ ok: false, error: "You can't delete your own account." });
    }
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) return res.status(404).json({ ok: false, error: "User not found" });

    if (target.role === "admin") {
      const otherAdmins = await prisma.user.count({ where: { role: "admin", id: { not: target.id } } });
      if (otherAdmins === 0) {
        return res.status(400).json({ ok: false, error: "Can't delete the only remaining admin account." });
      }
    }

    // Same erasure as a student's own request (utils/accountDeletion.js).
    const result = await deleteAccount(target, { requestedBy: "admin", adminId: String(req.admin.sub) });
    if (!result.ok) return res.status(result.status).json({ ok: false, error: result.error });
    console.log(`[admin] ${req.admin.sub} deleted user ${target.id}`);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
