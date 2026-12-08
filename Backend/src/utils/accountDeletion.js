const crypto = require("crypto");
const { prisma } = require("../db");
const { purgeUserSnapshots, purgeUserCvs } = require("./proctorRetention");

// Deleting an account — the one path both a student's own request (Profile →
// Delete my account, routes/account.js) and Admin → Users take, so the two can
// never erase different things.
//
// What goes (Digital Personal Data Protection Act 2023, s.12 — erasure):
//   - the account itself: name, email, phone, password, Google link, sessions
//   - enrolments and course access, wallet credit, old referral records,
//     the referral code and referral earnings not yet paid out
//   - careers applications, aptitude tests, answers, violations, and the
//     webcam photos in storage (deleted first: if storage can't be reached,
//     nothing is deleted, so no photo is ever left behind without its record)
//   - dashboard notifications, payment requests, one-time codes
//   - messages sent through the contact form from the same email address
// What stays, with no link back to the account:
//   - payments and their receipts (buyer name, email and phone as printed on
//     the receipt) — Indian tax and accounting law requires them to be kept
//   - referral withdrawals already paid to a UPI ID (the money paid out)
//   - the course/internship application a payment was made for, with the
//     applicant's details blanked out (the receipt already has what the law needs)
// A row in account_deletions records that the request was carried out.

const { referralTotals } = require("./referralEarnings");

const RETAINED_PAYMENTS_NOTE = "payment records and receipts, kept as Indian tax and accounting law requires";

// The same address always hashes the same, so "did you delete my data?" can be
// answered later without keeping the address itself.
const emailHash = (email) => crypto.createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex");

// What deleting this account would remove and keep — shown to the student
// before they confirm.
async function deletionSummary(userId) {
  const now = new Date();
  const [activeCourses, credit, applications, payments, referral, withdrawing] = await Promise.all([
    prisma.enrollment.count({ where: { userId, status: "active", OR: [{ endDate: null }, { endDate: { gt: now } }] } }),
    prisma.creditEntry.aggregate({ where: { userId }, _sum: { amount: true } }),
    prisma.jobApplication.count({ where: { userId } }),
    prisma.payment.count({ where: { userId, status: "paid" } }),
    referralTotals(userId),
    prisma.referralPayout.count({ where: { userId, status: "requested" } }),
  ]);
  return {
    // Referral earnings not yet paid out (on hold or ready to withdraw), in rupees.
    referralEarnings: Math.round(referral.held + referral.available) / 100,
    // A withdrawal still being paid: the account can't be deleted until it is.
    referralWithdrawalPending: withdrawing > 0,
    activeCourses,
    walletCredits: Math.max(0, Math.round((credit._sum.amount || 0) / 100)),
    jobApplications: applications,
    paymentsKept: payments,
  };
}

// Returns { ok: true, paymentsKept } or { ok: false, status, error }.
async function deleteAccount(target, { requestedBy, adminId = null }) {
  // Money on its way to the student's UPI ID: pay it (or reject it) first, so
  // nobody is left owed money by an account that no longer exists.
  if (await prisma.referralPayout.count({ where: { userId: target.id, status: "requested" } })) {
    return {
      ok: false,
      status: 409,
      error: "A referral withdrawal is still being paid to this account's UPI ID. The account can be deleted once it has been paid (within 48 hours).",
    };
  }

  // The files first: if storage is unreachable, stop before anything else goes.
  const photos = await purgeUserSnapshots(target.id);
  const cvs = photos.failed ? { failed: 0 } : await purgeUserCvs(target.id);
  if (photos.failed || cvs.failed) {
    return {
      ok: false,
      status: 502,
      error: "Couldn't delete the aptitude-test photos or CVs from storage right now. Nothing was deleted — please try again in a few minutes.",
    };
  }

  const paymentsKept = await prisma.payment.count({ where: { userId: target.id } });
  const email = String(target.email || "").trim().toLowerCase();
  await prisma.$transaction([
    prisma.application.updateMany({
      where: { OR: [{ userId: target.id }, ...(email ? [{ email }] : [])] },
      data: { name: "Deleted user", email: "", phone: "", college: "" },
    }),
    ...(email ? [prisma.contact.deleteMany({ where: { email } })] : []),
    prisma.enrollment.deleteMany({ where: { userId: target.id } }),
    prisma.creditEntry.deleteMany({ where: { userId: target.id } }),
    prisma.referral.deleteMany({ where: { OR: [{ referrerId: target.id }, { refereeId: target.id }] } }),
    // Unpaid referral earnings go; paid withdrawals stay, unlinked (onDelete: SetNull).
    prisma.referralEarning.deleteMany({ where: { referrerId: target.id } }),
    prisma.accountDeletion.create({
      data: {
        formerUserId: target.id,
        emailHash: emailHash(target.email),
        requestedBy,
        adminId,
        retainedNote: paymentsKept ? `${paymentsKept} ${RETAINED_PAYMENTS_NOTE}` : "",
      },
    }),
    // Job applications (and their tests), payment requests, notifications and
    // one-time codes go with the user (onDelete: Cascade); payments and
    // applications are kept with their link to the user cleared.
    prisma.user.delete({ where: { id: target.id } }),
  ]);
  return { ok: true, paymentsKept };
}

module.exports = { deleteAccount, deletionSummary, emailHash };
