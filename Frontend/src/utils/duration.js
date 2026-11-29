// How long a program runs, as people say it. Programs store a number of days; the
// common lengths read better as months. A "month" is a 30-day block (that is how the
// access end date is worked out on the server), so 90 / 180 days are 3 / 6 months.
//
// BCA Special is a short program for BCA students measured in hours, not months:
// 120 hours of training. It is stored as a 60-day access window (about two hours a
// day), and that number of days always reads as "BCA Special (120 hours)". The 1- and
// 2-month lengths it replaced are no longer offered; an old 30-day track still reads
// "1 month". Mirrors Backend/src/utils/internshipDurations.js.
export const BCA_SPECIAL_DAYS = 60;
export const BCA_SPECIAL_HOURS = 120;
export const BCA_SPECIAL_LABEL = `BCA Special (${BCA_SPECIAL_HOURS} hours)`;
export const isBcaSpecial = (days) => Number(days) === BCA_SPECIAL_DAYS;

const NAMED = { 15: "15 days", 30: "1 month", [BCA_SPECIAL_DAYS]: BCA_SPECIAL_LABEL, 90: "3 months", 180: "6 months" };

export function formatDuration(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return "";
  return NAMED[n] || `${n} ${n === 1 ? "day" : "days"}`;
}

// The short form for a duration pill: "BCA Special · 120 hrs", else as above.
export function formatDurationShort(days) {
  return isBcaSpecial(days) ? `BCA Special · ${BCA_SPECIAL_HOURS} hrs` : formatDuration(days);
}

// A program's length in whole months, for its stipend schedule — 0 when it has
// no length or is BCA Special (counted in hours, so no month-by-month schedule).
export function durationMonths(days) {
  if (isBcaSpecial(days)) return 0;
  return Math.round(Number(days) / 30) || 0;
}

// The lengths a Training + Internship program is offered in, in the order the
// duration pills show them: 3 months, 6 months, then BCA Special.
export const PROGRAM_DURATIONS = [90, 180, BCA_SPECIAL_DAYS];

// schema.org courseWorkload (ISO 8601): "PT120H" for BCA Special, else the
// access period in days ("P90D"); "" with no length. scripts/prerender-meta.js
// writes the same.
export function courseWorkload(days) {
  const n = Number(days);
  if (!Number.isFinite(n) || n <= 0) return "";
  return isBcaSpecial(n) ? `PT${BCA_SPECIAL_HOURS}H` : `P${n}D`;
}
