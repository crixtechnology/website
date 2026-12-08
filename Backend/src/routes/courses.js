const express = require("express");
const { prisma } = require("../db");
const { requireAdmin } = require("../middleware/requireAdmin");
const { serialize } = require("../utils/serialize");
const { isProgram, PROGRAM_WHERE, COURSES_DROPPED, programSlugBase, freeSlug, findProgramBySlug } = require("../utils/programs");
const { WITH_SEATS, withSeats, parseTiers } = require("../utils/tiers");
const { parseCourseContent, stipendMonthsError } = require("../utils/courseContent");
const { accessStartFor, computeEndDate } = require("../utils/enrollmentAccess");

const router = express.Router();

// Blank / null means "no fixed duration" (lifetime access); anything else must
// be a positive whole number of days — a stray string would otherwise reach the
// database and come back as a 500.
// The admin form sends a start DATE ("2026-11-01"); it means the start of that
// day in India. A full ISO timestamp is taken as-is. "" / null clears it.
// Returns { ok, value } — value is a Date or null, or undefined if not sent.
function parseStartsAt(raw) {
  if (raw === undefined) return { ok: true, value: undefined };
  if (raw === null || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: "startsAt must be a date" };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00+05:30`) : new Date(raw);
  if (Number.isNaN(date.getTime())) return { ok: false, error: "startsAt must be a valid date" };
  return { ok: true, value: date };
}

const { INTERNSHIP_DURATION_DAYS, RETIRED_DURATION_DAYS, INTERNSHIP_DURATION_ERROR } = require("../utils/internshipDurations");

function validDuration(value) {
  if (value === undefined || value === null || value === "" || value === 0) return true;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 36500;
}

// Only Training + Internship tracks are listed, whatever ?type= asks for
// (courses were dropped — utils/programs.js).
function typeFilter() {
  return PROGRAM_WHERE;
}

// ---------- public ----------
// Training + Internship tracks only (courses were dropped), and none of a
// length that's no longer offered (1 month — replaced by BCA Special). A
// track with no length set stays listed (a plain NOT would drop those too:
// NULL never compares). Its own page still opens for students who bought it.
const LISTED_LENGTH = { OR: [{ durationDays: null }, { durationDays: { notIn: RETIRED_DURATION_DAYS } }] };
router.get("/courses", async (req, res, next) => {
  try {
    const courses = await prisma.course.findMany({ where: { ...typeFilter(req), ...LISTED_LENGTH }, orderBy: { createdAt: "asc" }, include: WITH_SEATS });
    res.json({ ok: true, courses: serialize(courses.map(withSeats)) });
  } catch (e) {
    next(e);
  }
});

// Every old program address and where it lives now, for the website's build
// (Frontend/scripts/prerender-meta.js), which turns them into permanent (301)
// redirects. Without them the static host answered an old address with a 404
// before the app moved the visitor on, so search engines dropped it as "not
// found". An old address whose program is no longer listed goes to the
// Training + Internship page. Must stay above /courses/:slug.
router.get("/courses/slug-redirects", async (req, res, next) => {
  try {
    const rows = await prisma.courseSlugRedirect.findMany({
      orderBy: { oldSlug: "asc" },
      include: { course: { select: { slug: true, type: true, durationDays: true } } },
    });
    const listed = (c) => isProgram(c) && !RETIRED_DURATION_DAYS.includes(Number(c.durationDays));
    const redirects = rows
      .filter((r) => r.oldSlug !== (r.course && r.course.slug))
      .map((r) => ({ from: `/programs/${r.oldSlug}`, to: listed(r.course) ? `/programs/${r.course.slug}` : "/training-internship" }));
    res.set("Cache-Control", "public, max-age=300");
    res.json({ ok: true, redirects });
  } catch (e) {
    next(e);
  }
});

router.get("/courses/:slug", async (req, res, next) => {
  try {
    // An old address of a program still finds it; the page then moves to `course.slug`.
    const found = await findProgramBySlug(req.params.slug, WITH_SEATS);
    const course = isProgram(found) ? found : null;
    if (!course) return res.status(404).json({ ok: false, error: "Program not found" });
    res.json({ ok: true, course: serialize(withSeats(course)) });
  } catch (e) {
    next(e);
  }
});

// ---------- admin ----------
router.get("/admin/courses", requireAdmin, async (req, res, next) => {
  try {
    const courses = await prisma.course.findMany({ where: typeFilter(req), orderBy: { createdAt: "asc" }, include: WITH_SEATS });
    res.json({ ok: true, courses: serialize(courses.map(withSeats)) });
  } catch (e) {
    next(e);
  }
});

// The text fields must be text (a number/object/array made Prisma throw — a 500) and stay a
// sensible length. Returns an error message, or "" when they're fine.
function courseTextError({ title, tag, desc, points }) {
  const text = (v, max) => v === undefined || (typeof v === "string" && v.length <= max);
  if (!text(title, 150)) return "title must be text (up to 150 characters)";
  if (!text(tag, 80)) return "tag must be text (up to 80 characters)";
  if (!text(desc, 3000)) return "desc must be text (up to 3000 characters)";
  if (points !== undefined && (!Array.isArray(points) || points.length > 30 || points.some((p) => typeof p !== "string" || p.length > 300))) {
    return "points must be a list of up to 30 short texts";
  }
  return "";
}

router.post("/admin/courses", requireAdmin, async (req, res, next) => {
  try {
    const { type, title, tag, desc, points, tiers, durationDays, status } = req.body || {};
    if (type !== undefined && type !== "internship") return res.status(400).json({ ok: false, error: COURSES_DROPPED });
    const entryType = "internship";
    const start = parseStartsAt((req.body || {}).startsAt);
    if (!start.ok) return res.status(400).json({ ok: false, error: start.error });
    if (!title || !String(title).trim()) {
      return res.status(400).json({ ok: false, error: "title is required" });
    }
    const textError = courseTextError({ title, tag, desc, points });
    if (textError) return res.status(400).json({ ok: false, error: textError });
    const content = parseCourseContent(req.body);
    if (!content.ok) return res.status(400).json({ ok: false, error: content.error });
    if (!validDuration(durationDays)) {
      return res.status(400).json({ ok: false, error: "durationDays must be a positive whole number of days" });
    }
    if (entryType === "internship" && durationDays && !INTERNSHIP_DURATION_DAYS.includes(Number(durationDays))) {
      return res.status(400).json({ ok: false, error: INTERNSHIP_DURATION_ERROR });
    }
    const stipendError = stipendMonthsError(content.data.stipendTrainingMonths, durationDays);
    if (stipendError) return res.status(400).json({ ok: false, error: stipendError });
    const parsed = parseTiers(tiers === undefined ? [] : tiers);
    if (!parsed.ok) return res.status(400).json({ ok: false, error: parsed.error });
    // Its address names the domain and length ("mern-stack-developer-3-months"),
    // and never changes afterwards, so shared links keep working.
    const slug = await freeSlug(programSlugBase({ title, group: content.data.group, durationDays }));
    let course;
    try {
      course = await prisma.course.create({
        data: {
          type: entryType,
          title,
          slug,
          tag: tag || "",
          desc: desc || "",
          points: Array.isArray(points) ? points : [],
          // The richer page's lists; whichever weren't sent start empty (and stay hidden).
          outcomes: [], audience: [], prerequisites: [], faqs: [],
          skills: [], responsibilities: [], eligibility: [],
          ...content.data,
          // A course/internship offers up to three plans (Basic/Plus/Pro).
          // Internships are apply-only when they have none (shows Request to
          // apply, no online purchase) but MAY carry plans too — some slots
          // are sold, some are free/discounted promos decided case-by-case.
          tiers: { create: parsed.tiers },
          durationDays: durationDays ? Number(durationDays) : null,
          startsAt: start.value || null,
          // Whether the track takes applications — Admin's Open/Closed switch.
          // A priced, open track is bought online (Razorpay); one with no price is apply-only.
          status: status === "closed" ? "closed" : "open",
        },
        include: WITH_SEATS,
      });
    } catch (createErr) {
      // The while-loop's uniqueness check above isn't atomic with this
      // create() — two concurrent POSTs for the same title (e.g. an admin
      // double-clicking "Create" on a slow connection) can both compute the
      // same free slug and both reach here; Course.slug's unique index
      // (prisma/schema.prisma) then lets only one create() actually succeed.
      // Same class of race as auth.js's signup, same fix: a clean, specific
      // error instead of a raw 500 leaking the SQL error string.
      if (createErr && createErr.code === "P2002") {
        return res.status(409).json({ ok: false, error: "A program with that title already exists — try a different title." });
      }
      throw createErr;
    }
    res.status(201).json({ ok: true, course: serialize(withSeats(course)) });
  } catch (e) {
    next(e);
  }
});

router.put("/admin/courses/:id", requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.course.findUnique({ where: { id: req.params.id } });
    if (!isProgram(existing)) return res.status(404).json({ ok: false, error: "Program not found" });

    const { type, title, tag, desc, points, tiers, durationDays, status } = req.body || {};
    if (type !== undefined && type !== "internship") return res.status(400).json({ ok: false, error: COURSES_DROPPED });
    const effectiveType = "internship";
    const textError = courseTextError({ title, tag, desc, points });
    if (textError) return res.status(400).json({ ok: false, error: textError });
    const content = parseCourseContent(req.body);
    if (!content.ok) return res.status(400).json({ ok: false, error: content.error });

    const start = parseStartsAt((req.body || {}).startsAt);
    if (!start.ok) return res.status(400).json({ ok: false, error: start.error });

    const update = { type: effectiveType, ...content.data };
    if (start.value !== undefined) update.startsAt = start.value;
    if (title !== undefined) {
      if (!String(title).trim()) return res.status(400).json({ ok: false, error: "title can't be empty" });
      update.title = title;
    }
    if (tag !== undefined) update.tag = tag;
    if (desc !== undefined) update.desc = desc;
    if (points !== undefined) update.points = Array.isArray(points) ? points : [];
    if (durationDays !== undefined) {
      if (!validDuration(durationDays)) {
        return res.status(400).json({ ok: false, error: "durationDays must be a positive whole number of days" });
      }
      // An internship older than this rule may still carry another length (say 45 days):
      // saving it unchanged is fine, but a NEW length has to be one of the four.
      if (effectiveType === "internship" && durationDays && !INTERNSHIP_DURATION_DAYS.includes(Number(durationDays))
        && Number(durationDays) !== existing.durationDays) {
        return res.status(400).json({ ok: false, error: INTERNSHIP_DURATION_ERROR });
      }
      update.durationDays = durationDays ? Number(durationDays) : null;
    }
    if (status !== undefined) update.status = status === "closed" ? "closed" : "open";
    const stipendError = stipendMonthsError(
      update.stipendTrainingMonths ?? existing.stipendTrainingMonths,
      update.durationDays !== undefined ? update.durationDays : existing.durationDays,
    );
    if (stipendError) return res.status(400).json({ ok: false, error: stipendError });

    // `tiers`, when sent, is the COMPLETE set of plans this item offers: any
    // existing plan missing from it is removed, so the admin form can just post
    // all three rows and leave the ones it doesn't sell blank. Omitted entirely
    // (e.g. the Open/Closed toggle's plain { status } request) leaves the plans
    // alone. An internship may have plans or stay apply-only, per entry.
    let parsed = null;
    if (tiers !== undefined) {
      parsed = parseTiers(tiers);
      if (!parsed.ok) return res.status(400).json({ ok: false, error: parsed.error });
    }

    // status is whether the track takes applications (Admin's Open/Closed
    // switch). It no longer depends on the plans: tracks are joined by
    // applying, and an apply-only track (no plans) can be open. Online
    // checkout still refuses a track with no plans (payments.js).

    // One transaction so a failure part-way can't leave the plan set and the
    // course row disagreeing (e.g. plans removed but the status still open).
    // The course update runs last and re-reads the plans it includes.
    const ops = [];
    if (parsed) {
      ops.push(prisma.courseTier.deleteMany({
        where: { courseId: existing.id, tier: { notIn: parsed.tiers.map((t) => t.tier) } },
      }));
      for (const t of parsed.tiers) {
        ops.push(prisma.courseTier.upsert({
          where: { courseId_tier: { courseId: existing.id, tier: t.tier } },
          create: { courseId: existing.id, ...t },
          update: { price: t.price, originalPrice: t.originalPrice, discountPercent: t.discountPercent, features: t.features },
        }));
      }
    }
    ops.push(prisma.course.update({ where: { id: existing.id }, data: update, include: WITH_SEATS }));

    // Start date moved (postponed, brought forward or cleared): students who
    // bought it and are still waiting for it to begin move with it, so their
    // access period still counts from the day it actually starts. Anyone whose
    // access has already begun is left alone.
    const startChanged = start.value !== undefined &&
      (start.value ? start.value.getTime() : null) !== (existing.startsAt ? existing.startsAt.getTime() : null);
    if (startChanged) {
      const newStart = accessStartFor({ startsAt: start.value });
      const days = update.durationDays !== undefined ? update.durationDays : existing.durationDays;
      ops.push(prisma.enrollment.updateMany({
        where: { courseId: existing.id, status: "active", startDate: { gt: new Date() } },
        data: { startDate: newStart, endDate: computeEndDate(newStart, days) },
      }));
    }
    const results = await prisma.$transaction(ops);
    const course = results[startChanged ? results.length - 2 : results.length - 1];

    res.json({ ok: true, course: serialize(withSeats(course)) });
  } catch (e) {
    next(e);
  }
});

router.delete("/admin/courses/:id", requireAdmin, async (req, res, next) => {
  try {
    const course = await prisma.course.findUnique({ where: { id: req.params.id } });
    if (!course) return res.status(404).json({ ok: false, error: "Program not found" });

    // A purchase is a record of what a student paid for — never wiped as a
    // side effect of tidying up the catalogue. (This used to fall through a
    // blanket .catch() and answer "Course not found" for any course that
    // still had students, lectures or videos, which was simply wrong.)
    const enrolled = await prisma.enrollment.count({ where: { courseId: course.id } });
    if (enrolled > 0) {
      return res.status(409).json({
        ok: false,
        error: `${enrolled} student${enrolled === 1 ? " is" : "s are"} enrolled in this. Remove their subscriptions first (Students page), or just set it to Closed.`,
      });
    }

    // Schedule and video rows only exist for this course, so they go with it;
    // its plans cascade, and past applications/payments keep their history
    // (the link to the course is simply cleared).
    await prisma.$transaction([
      prisma.lecture.deleteMany({ where: { courseId: course.id } }),
      prisma.video.deleteMany({ where: { courseId: course.id } }),
      prisma.course.delete({ where: { id: course.id } }),
    ]);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
