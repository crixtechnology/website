const request = require("supertest");
const { setupTestDb, teardownTestDb } = require("./testDb");

// 1- and 2-month tracks give way to BCA Special (120 hours, stored as 60
// days), once on startup (utils/bcaSpecialOnce.js).
let prisma;
let app;
let bcaSpecialOnce;
let bcaTitle;
let FLAG;

beforeAll(async () => {
  await setupTestDb();
  ({ prisma } = require("../src/db"));
  app = require("../src/app");
  ({ bcaSpecialOnce, bcaTitle, FLAG } = require("../src/utils/bcaSpecialOnce"));
}, 180000);
afterAll(async () => { await teardownTestDb(); });

it("renames the length in a title, and leaves other titles alone", () => {
  expect(bcaTitle("Web Development — 2 Months", 2)).toBe("Web Development — BCA Special (120 Hours)");
  expect(bcaTitle("Web 1-month track", 1)).toBe("Web BCA Special (120 Hours) track");
  expect(bcaTitle("Android Basics", 1)).toBe("Android Basics");
  expect(bcaTitle("Web — 12 Months", 2)).toBe("Web — 12 Months");
});

it("moves 2-month and lone 1-month tracks to BCA Special, closes a 1-month one that has a twin, once", async () => {
  const tag = Date.now();
  const make = (data) => prisma.course.create({ data: { type: "internship", desc: "", status: "open", ...data } });
  const web2 = await make({ title: "Web — 2 Months", group: `Web ${tag}`, slug: `web-${tag}-2-months`, durationDays: 60, stipend: "₹2,000/month", stipendTrainingMonths: 1 });
  const web1 = await make({ title: "Web — 1 Month", group: `Web ${tag}`, slug: `web-${tag}-1-month`, durationDays: 30 });
  const data1 = await make({ title: "Data — 1 Month", group: `Data ${tag}`, slug: `data-${tag}-1-month`, durationDays: 30 });
  const solo1 = await make({ title: `Solo ${tag}`, slug: `solo-${tag}-1-month`, durationDays: 30 });
  const web3 = await make({ title: "Web — 3 Months", group: `Web ${tag}`, slug: `web-${tag}-3-months`, durationDays: 90 });

  const first = await bcaSpecialOnce();
  expect(first.ran).toBe(true);
  const get = (c) => prisma.course.findUnique({ where: { id: c.id } });

  expect(await get(web2)).toMatchObject({ durationDays: 60, title: "Web — BCA Special (120 Hours)", slug: `web-${tag}-bca-special`, stipendTrainingMonths: 0, status: "open" });
  // Its domain already has BCA Special: closed and left on 30 days (hidden from the list).
  expect(await get(web1)).toMatchObject({ durationDays: 30, status: "closed", slug: `web-${tag}-1-month` });
  expect(await get(data1)).toMatchObject({ durationDays: 60, title: "Data — BCA Special (120 Hours)", slug: `data-${tag}-bca-special`, status: "open" });
  expect(await get(solo1)).toMatchObject({ durationDays: 60, title: `Solo ${tag}`, slug: `solo-${tag}-bca-special` });
  expect(await get(web3)).toMatchObject({ durationDays: 90, slug: `web-${tag}-3-months` });

  // Old addresses still open the track, under its new address.
  const res = await request(app).get(`/api/courses/web-${tag}-2-months`);
  expect(res.status).toBe(200);
  expect(res.body.course.slug).toBe(`web-${tag}-bca-special`);
  const listed = (await request(app).get("/api/courses")).body.courses.map((c) => c.slug);
  expect(listed).not.toContain(`web-${tag}-1-month`);
  expect(listed).toContain(`data-${tag}-bca-special`);

  // Once only.
  await prisma.course.update({ where: { id: web3.id }, data: { durationDays: 60 } });
  expect(await bcaSpecialOnce()).toEqual({ ran: false, reason: "already done" });
  expect((await get(web3)).slug).toBe(`web-${tag}-3-months`);
  expect(await prisma.setting.findUnique({ where: { key: FLAG } })).not.toBeNull();
});
