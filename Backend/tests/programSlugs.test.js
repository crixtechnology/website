const request = require("supertest");
const { setupTestDb, teardownTestDb } = require("./testDb");

// Clean program addresses ("<domain>-<length>"), moved once for existing
// programs (utils/programSlugsOnce.js), with every old address still working.
let prisma;
let app;
let cleanProgramSlugsOnce;
let FLAG;
let programSlugBase;

beforeAll(async () => {
  await setupTestDb();
  ({ prisma } = require("../src/db"));
  app = require("../src/app");
  ({ cleanProgramSlugsOnce, FLAG } = require("../src/utils/programSlugsOnce"));
  ({ programSlugBase } = require("../src/utils/programs"));
}, 180000);
afterAll(async () => { await teardownTestDb(); });

it("builds the address from the domain and the length", () => {
  expect(programSlugBase({ title: "MERN Stack Developer", group: "MERN Stack", durationDays: 90 })).toBe("mern-stack-3-months");
  expect(programSlugBase({ title: "Data Science / Analytics", durationDays: 30 })).toBe("data-science-analytics-1-month");
  expect(programSlugBase({ title: "Web Basics", group: "Web", durationDays: 60 })).toBe("web-bca-special");
  expect(programSlugBase({ title: "Cyber Security", durationDays: 45 })).toBe("cyber-security-45-days");
  expect(programSlugBase({ title: "Open Track" })).toBe("open-track");
});

it("moves existing programs once, and old addresses still open them", async () => {
  const tag = Date.now();
  const a = await prisma.course.create({ data: { type: "internship", title: `Data Science ${tag}`, desc: "", slug: `android-development-${tag}`, durationDays: 90 } });
  const b = await prisma.course.create({ data: { type: "internship", title: `Web ${tag}`, group: `Web ${tag}`, desc: "", slug: `web-${tag}-2`, durationDays: 180 } });

  const first = await cleanProgramSlugsOnce();
  expect(first.ran).toBe(true);
  const after = await prisma.course.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { createdAt: "asc" } });
  expect(after.map((c) => c.slug)).toEqual([`data-science-${tag}-3-months`, `web-${tag}-6-months`]);

  // The old address answers with the program under its new one.
  const res = await request(app).get(`/api/courses/android-development-${tag}`);
  expect(res.status).toBe(200);
  expect(res.body.course.slug).toBe(`data-science-${tag}-3-months`);

  // Once only: a later start changes nothing, even after a rename.
  await prisma.course.update({ where: { id: a.id }, data: { title: "Renamed" } });
  expect(await cleanProgramSlugsOnce()).toEqual({ ran: false, reason: "already done" });
  expect((await prisma.course.findUnique({ where: { id: a.id } })).slug).toBe(`data-science-${tag}-3-months`);
  expect(await prisma.setting.findUnique({ where: { key: FLAG } })).not.toBeNull();
});

it("lists every old address with where it lives now, for the website's 301 redirects", async () => {
  const tag = `r${Date.now()}`;
  const live = await prisma.course.create({ data: { type: "internship", title: `Live ${tag}`, desc: "", slug: `live-${tag}-3-months`, durationDays: 90 } });
  const retired = await prisma.course.create({ data: { type: "internship", title: `Old ${tag}`, desc: "", slug: `old-${tag}-1-month`, durationDays: 30 } });
  await prisma.courseSlugRedirect.createMany({ data: [
    { oldSlug: `live-${tag}`, courseId: live.id },
    { oldSlug: `old-${tag}`, courseId: retired.id },
  ] });

  const res = await request(app).get("/api/courses/slug-redirects");
  expect(res.status).toBe(200);
  expect(res.body.redirects).toEqual(expect.arrayContaining([
    { from: `/programs/live-${tag}`, to: `/programs/live-${tag}-3-months` },
    // A program no longer on sale sends its old address to the list page.
    { from: `/programs/old-${tag}`, to: "/training-internship" },
  ]));
  // Not mistaken for a program called "slug-redirects".
  expect(res.body.course).toBeUndefined();
});

it("removes the old Android address's link to Data Science once, and leaves other old addresses alone", async () => {
  const { removeAndroidRedirectOnce } = require("../src/utils/androidRedirectOnce");
  const tag = `a${Date.now()}`;
  const ds = await prisma.course.create({ data: { type: "internship", title: `Data ${tag}`, desc: "", slug: `data-${tag}-3-months`, durationDays: 90 } });
  await prisma.courseSlugRedirect.createMany({ data: [
    { oldSlug: "android-development", courseId: ds.id },
    { oldSlug: `data-${tag}`, courseId: ds.id },
  ] });

  expect(await removeAndroidRedirectOnce()).toEqual({ ran: true, removed: 1 });
  const list = (await request(app).get("/api/courses/slug-redirects")).body.redirects.map((r) => r.from);
  expect(list).not.toContain("/programs/android-development");
  expect(list).toContain(`/programs/data-${tag}`);
  // The old address no longer opens Data Science.
  expect((await request(app).get("/api/courses/android-development")).status).toBe(404);

  // Once only: a link made again later is kept.
  await prisma.courseSlugRedirect.create({ data: { oldSlug: "android-development", courseId: ds.id } });
  expect(await removeAndroidRedirectOnce()).toEqual({ ran: false, reason: "already done" });
  expect(await prisma.courseSlugRedirect.count({ where: { oldSlug: "android-development" } })).toBe(1);
});
