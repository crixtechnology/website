// The lengths a Training + Internship program can run for, in days: 3 months,
// 6 months or BCA Special. A "month" here is a 30-day block, which is how the
// access end date is worked out (utils/enrollmentAccess.js adds this many days
// to the start date).
//
// BCA Special is a short program for BCA students counted in hours — 120 hours
// of training — stored as a 60-day access window (about two hours a day). It
// replaced the 1- and 2-month lengths, which are no longer offered: a track
// still on 30 days is hidden from the public list (RETIRED_DURATION_DAYS).
// Mirrors Frontend/src/utils/duration.js and Admin/src/utils/duration.js.
const BCA_SPECIAL_DAYS = 60;
const BCA_SPECIAL_HOURS = 120;
const BCA_SPECIAL_LABEL = `BCA Special (${BCA_SPECIAL_HOURS} hours)`;
const isBcaSpecial = (days) => Number(days) === BCA_SPECIAL_DAYS;

const INTERNSHIP_DURATION_DAYS = [90, 180, BCA_SPECIAL_DAYS];
const RETIRED_DURATION_DAYS = [30];
const INTERNSHIP_DURATION_ERROR = "A program's duration must be 3 months, 6 months or BCA Special (120 hours).";

// A length in whole months, for the stipend schedule: 0 for no length or BCA
// Special (counted in hours, so it has no month-by-month schedule).
function durationMonths(days) {
  if (isBcaSpecial(days)) return 0;
  return Math.round(Number(days) / 30) || 0;
}

module.exports = {
  INTERNSHIP_DURATION_DAYS, RETIRED_DURATION_DAYS, INTERNSHIP_DURATION_ERROR,
  BCA_SPECIAL_DAYS, BCA_SPECIAL_HOURS, BCA_SPECIAL_LABEL, isBcaSpecial, durationMonths,
};
