// Mobile numbers as a login name. Phones are stored as typed through the
// site's phone field, "<+code> <national digits>" (e.g. "+91 9876543210"), but
// older rows and imports may differ ("98765 43210", "+919876543210"), so two
// numbers are compared by their key: every digit, with the country code. A
// bare 10-digit number (or one with a leading 0) is Indian: programs are for
// India only.
const { prisma } = require("../db");

function phoneKey(raw) {
  const text = String(raw || "").trim();
  const digits = text.replace(/\D/g, "");
  if (!digits) return "";
  if (text.startsWith("+")) return digits;
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

// What the login box holds is a phone number rather than an email: no "@",
// only digits and the usual separators, 7-15 digits.
function looksLikePhone(raw) {
  const text = String(raw || "").trim();
  if (!text || text.includes("@") || !/^\+?[\d\s().-]+$/.test(text)) return false;
  const n = text.replace(/\D/g, "").length;
  return n >= 7 && n <= 15;
}

// Accounts (finished sign-ups only) whose phone is this number. `contains` on
// the last four digits narrows the rows; the key comparison decides.
async function usersWithPhone(raw, select) {
  const key = phoneKey(raw);
  if (!key) return [];
  const rows = await prisma.user.findMany({
    where: { signupPending: false, phone: { contains: key.slice(-4) } },
    select: { ...select, phone: true },
    take: 200,
  });
  return rows.filter((u) => phoneKey(u.phone) === key);
}

module.exports = { phoneKey, looksLikePhone, usersWithPhone };
