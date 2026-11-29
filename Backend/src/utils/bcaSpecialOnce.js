const { prisma } = require("../db");
const { PROGRAM_WHERE, programSlugBase, freeSlug } = require("./programs");
const { BCA_SPECIAL_DAYS, BCA_SPECIAL_HOURS } = require("./internshipDurations");

// The 1- and 2-month lengths were replaced by one BCA Special length: 120
// hours of training, stored as a 60-day access window (utils/internshipDurations.js).
// On its first start after that change, the server moves the existing tracks
// over, once:
//
//   - a 2-month track IS the BCA Special one now (same 60 days): its title's
//     "2 Months" becomes "BCA Special (120 Hours)" and it gets a
//     "<domain>-bca-special" address;
//   - a 1-month track becomes its domain's BCA Special track the same way
//     (60 days) — unless the domain already has one (a 2-month track), when
//     it is closed and left as it is: the public list hides that length, and
//     students who bought it keep their access and its page;
//   - BCA Special has no month-by-month stipend schedule, so "training months
//     without stipend" is reset to 0 on those tracks.
//
// Fees are left as they were — the admin reviews them in Admin. Every old
// address is kept in course_slug_redirects, so shared links still open the
// track. Render has no shell, so this is a startup step; "once" is
// remembered in the settings table.
const FLAG = "bca_special_replaces_1_2_months";

const domainOf = (p) => String(p.group || "").trim().toLowerCase();

// "Web Development — 2 Months" -> "Web Development — BCA Special (120 Hours)".
function bcaTitle(title, months) {
  const re = new RegExp(`\\b${months}[\\s-]*months?\\b`, "i");
  return re.test(title) ? title.replace(re, `BCA Special (${BCA_SPECIAL_HOURS} Hours)`) : title;
}

async function moveToBcaSpecial(p, months) {
  const next = { ...p, durationDays: BCA_SPECIAL_DAYS };
  const base = programSlugBase(next);
  const slug = p.slug === base ? p.slug : await freeSlug(base, { exceptCourseId: p.id });
  const ops = [];
  if (slug !== p.slug) {
    ops.push(prisma.courseSlugRedirect.upsert({
      where: { oldSlug: p.slug },
      create: { oldSlug: p.slug, courseId: p.id },
      update: { courseId: p.id },
    }));
  }
  ops.push(prisma.course.update({
    where: { id: p.id },
    data: { durationDays: BCA_SPECIAL_DAYS, title: bcaTitle(p.title, months), stipendTrainingMonths: 0, slug },
  }));
  await prisma.$transaction(ops);
  return { id: p.id, from: p.slug, to: slug };
}

async function bcaSpecialOnce() {
  const done = await prisma.setting.findUnique({ where: { key: FLAG } });
  if (done) return { ran: false, reason: "already done" };

  const programs = await prisma.course.findMany({
    where: { ...PROGRAM_WHERE, durationDays: { in: [30, BCA_SPECIAL_DAYS] } },
    orderBy: { createdAt: "asc" },
    select: { id: true, slug: true, title: true, group: true, durationDays: true, status: true },
  });
  const moved = [];
  const closed = [];
  // Domains that already have their BCA Special track (an ungrouped track is its own domain).
  const hasBca = new Set();
  for (const p of programs.filter((x) => x.durationDays === BCA_SPECIAL_DAYS)) {
    moved.push(await moveToBcaSpecial(p, 2));
    if (domainOf(p)) hasBca.add(domainOf(p));
  }
  for (const p of programs.filter((x) => x.durationDays === 30)) {
    const domain = domainOf(p);
    if (domain && hasBca.has(domain)) {
      if (p.status !== "closed") await prisma.course.update({ where: { id: p.id }, data: { status: "closed" } });
      closed.push(p.slug);
      continue;
    }
    moved.push(await moveToBcaSpecial(p, 1));
    if (domain) hasBca.add(domain);
  }
  if (moved.length || closed.length) {
    console.log(`[programs] BCA Special replaces 1 and 2 months: ${moved.length} track(s) moved` +
      `${moved.length ? ` (${moved.map((m) => (m.from === m.to ? m.to : `${m.from} -> ${m.to}`)).join(", ")})` : ""}` +
      `${closed.length ? `, ${closed.length} 1-month track(s) closed (${closed.join(", ")})` : ""}.`);
  }
  // Recorded after the work, so a run that failed half-way tries again next start.
  await prisma.setting.upsert({
    where: { key: FLAG },
    create: { key: FLAG, value: { at: new Date().toISOString(), moved, closed } },
    update: {},
  });
  return { ran: true, moved, closed };
}

module.exports = { bcaSpecialOnce, bcaTitle, FLAG };
