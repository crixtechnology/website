const request = require("supertest");
const bcrypt = require("bcryptjs");
const { setupTestDb, teardownTestDb } = require("./testDb");
const { signToken } = require("../src/utils/jwt");

// Admin → Import students (routes/adminStudentImport.js): an Excel/CSV sheet of
// students becomes accounts that log in with the sheet's email and password,
// each with the aptitude test of the role their domain is matched to — and only
// that one. Plus taking test access back (routes/adminCareers.js revoke-test).
jest.mock("../src/utils/rateLimit", () => ({ publicWriteLimiter: (req, res, next) => next() }));
jest.mock("../src/utils/testRateLimit", () => ({ testApiLimiter: (req, res, next) => next() }));
jest.mock("../src/utils/disposableEmail", () => ({
  isDisposableEmail: (email) => /@mailinator\.com$/i.test(String(email)),
  refreshLiveList: async () => {},
}));
jest.mock("../src/utils/mailer", () => ({
  sendTestAccessEmail: jest.fn(async () => ({})),
  sendWelcomeEmail: jest.fn(async () => ({})),
  sendOtpEmail: jest.fn(async () => ({ sent: true })),
}));
const mailer = require("../src/utils/mailer");

let app, prisma, adminToken, studentToken, mern, dataScience;
// Required lazily: the route loads ../src/db, which must wait for setupTestDb().
const helpers = () => require("../src/routes/adminStudentImport")._test;

const asAdmin = (req) => req.set("Authorization", `Bearer ${adminToken}`);
const csv = (lines) => Buffer.from(lines.join("\r\n"));
const upload = (file, options = {}, token = adminToken) =>
  request(app)
    .post(`/api/admin/students/import?options=${encodeURIComponent(JSON.stringify(options))}`)
    .set("Authorization", `Bearer ${token}`)
    .set("Content-Type", "application/octet-stream")
    .send(file);

const HEADER = "Name,Email ID,Mobile No.,Password,Internship Domain,College,Semester,Passing Year";

async function role(title, techCategory, status = "closed") {
  const res = await asAdmin(request(app).post("/api/admin/job-openings")).send({
    title, summary: "Domain aptitude test", techCategory, status,
    durationMinutes: 30, questionCounts: { quantitative: 1, logical: 1, verbal: 1, technical: 2 }, marksPerQuestion: 1, cutoffScore: 2,
  });
  expect(res.status).toBe(201);
  return res.body.opening;
}

beforeAll(async () => {
  app = await setupTestDb();
  ({ prisma } = require("../src/db"));
  const admin = await prisma.user.create({ data: { name: "Admin", email: "admin@test.com", passwordHash: "x", role: "admin" } });
  adminToken = signToken({ sub: admin.id, role: "admin", email: admin.email }, { expiresIn: "1h" });
  const s = await prisma.user.create({ data: { name: "Just A Student", email: "plain@example.com", passwordHash: "x", role: "student" } });
  studentToken = signToken({ sub: s.id, role: "student", email: s.email }, { expiresIn: "1h" });
  mern = await role("MERN Stack Aptitude", "fullstack");
  dataScience = await role("Data Science", "datascience");
  const rows = [];
  for (const category of ["quantitative", "logical", "verbal", "fullstack", "datascience"]) {
    for (let n = 1; n <= 5; n++) rows.push({ category, text: `${category} q${n}`, options: ["right", "wrong"], correctIndex: 0 });
  }
  await prisma.testQuestion.createMany({ data: rows });
}, 180000);
afterAll(async () => { await teardownTestDb(); });

describe("helpers", () => {
  it("normalises mobile numbers to the site's format", () => {
    const { normalizePhone } = helpers();
    expect(normalizePhone("9876543210")).toBe("+91 9876543210");
    expect(normalizePhone("09876543210")).toBe("+91 9876543210");
    expect(normalizePhone("919876543210")).toBe("+91 9876543210");
    expect(normalizePhone("+91 98765 43210")).toBe("+91 9876543210");
    expect(normalizePhone("+919876543210")).toBe("+91 9876543210");
    expect(normalizePhone("")).toBe("");
  });
  it("matches the form's domains to the free-internship roles by their words", () => {
    const { matchOpening } = helpers();
    const role = (title, extra = {}) => ({ id: title, title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), group: "", ...extra });
    const roles = ["Frontend Developer Intern (React.js)", "Python Developer Intern", "MERN Stack Developer Intern", "AI/ML Developer Intern", "Data Scientist / Data Analyst Intern"].map((t) => role(t));
    const pick = (label, list = roles) => (matchOpening(label, list) || {}).title;
    expect(pick("AI/ML Developer")).toBe("AI/ML Developer Intern");
    expect(pick("Python Developer")).toBe("Python Developer Intern");
    expect(pick("MERN Stack Developer")).toBe("MERN Stack Developer Intern");
    expect(pick("Frontend Developer (React.js)")).toBe("Frontend Developer Intern (React.js)");
    expect(pick("Data Scientist / Analyst")).toBe("Data Scientist / Data Analyst Intern");
    // Too vague, or nothing like it: no guess — the admin picks.
    expect(pick("Developer")).toBeUndefined();
    expect(pick("Cloud Computing")).toBeUndefined();
    // An exact title still beats a looser word match.
    expect(pick("Python Developer", [...roles, role("Python Developer")])).toBe("Python Developer");
    // A current role beats an old free-internship role of the same name.
    expect(matchOpening("Python Developer", [role("Python Developer Intern", { id: "old", audience: "free" }), role("Python Developer Intern", { id: "new", audience: "general" })]).id).toBe("new");
    // The same role in two durations is ambiguous.
    expect(pick("Python Developer", [...roles, role("Python Developer Intern (6 months)")])).toBeUndefined();
  });

  it("reads semesters loosely", () => {
    const { normalizeSemester } = helpers();
    expect(normalizeSemester("6th")).toBe("6");
    expect(normalizeSemester("Sem 4")).toBe("4");
    expect(normalizeSemester("Graduated")).toBe("graduated");
  });
});

describe("POST /api/admin/students/import", () => {
  it("is for admins only", async () => {
    const file = csv([HEADER, "Riya Sharma,riya@example.com,9876543210,Riya@2026,MERN Stack,,,"]);
    expect((await request(app).post("/api/admin/students/import").set("Content-Type", "application/octet-stream").send(file)).status).toBe(401);
    expect((await upload(file, {}, studentToken)).status).toBe(403);
  });

  it("rejects a sheet without an email column or with no rows", async () => {
    expect((await upload(csv(["Name,Password", "A,b"]))).status).toBe(400);
    expect((await upload(csv([HEADER]))).status).toBe(400);
  });

  it("checks without saving: lists each row's problems and matches domains to roles", async () => {
    const res = await upload(csv([
      HEADER,
      "Riya Sharma,Riya.Check@example.com,9876543210,Riya@2026,MERN Stack,ABC College,6,2027",
      "Bad Row,not-an-email,123,short,MERN Stack,,,",
      "Copy Cat,riya.check@example.com,,Riya@2026,MERN Stack,,,",
      "Dee Ess,dee.check@example.com,,DeePass99,data science,,,",
      "Noma Tch,noma.check@example.com,,NomaPass9,Cloud Computing,,,",
      "Temp User,temp@mailinator.com,,TempPass9,MERN Stack,,,",
      "Admin Clash,admin@test.com,,Whatever99,MERN Stack,,,",
      "Typo Mail,typo.check@gmai.com,,TypoPass9,MERN Stack,,,",
    ]));
    expect(res.status).toBe(200);
    expect(res.body.committed).toBe(false);
    expect(res.body.summary).toMatchObject({ rows: 8, ready: 3, withProblems: 5, newAccounts: 3, existingAccounts: 0 });
    const byRow = Object.fromEntries(res.body.rows.map((r) => [r.row, r]));
    expect(byRow[3].errors.join(" ")).toMatch(/Email isn't a valid address/);
    expect(byRow[3].errors.join(" ")).toMatch(/at least 8 characters/);
    expect(byRow[4].errors).toEqual(["Same email as row 2"]);
    expect(byRow[7].errors.join(" ")).toMatch(/disposable/);
    expect(byRow[8].errors).toEqual(["This email belongs to an admin account"]);
    expect(byRow[9].errors).toEqual(["Email looks like a typo — did you mean typo.check@gmail.com?"]);
    // No password ever goes back to the browser.
    expect(JSON.stringify(res.body)).not.toMatch(/Riya@2026/);

    const domains = Object.fromEntries(res.body.domains.map((d) => [d.label, d]));
    expect(domains["MERN Stack"]).toMatchObject({ openingId: mern._id, count: 1, auto: true });
    expect(domains["data science"]).toMatchObject({ openingId: dataScience._id, count: 1 });
    expect(domains["Cloud Computing"]).toMatchObject({ openingId: "", count: 1 });

    expect(await prisma.user.count({ where: { email: { endsWith: ".check@example.com" } } })).toBe(0);
  });

  it("imports: accounts log in with the sheet's password and get only their domain's test", async () => {
    mailer.sendTestAccessEmail.mockClear();
    const res = await upload(csv([
      HEADER,
      "Riya Sharma,riya@example.com,9876543210,Riya@2026,MERN Stack,ABC College,6th,2027",
      "Aman Verma,aman@example.com,+91 91234 56780,Aman#Pass1,Data Science,,,",
      "Neha Gupta,neha@example.com,,NehaPass99,Cloud Computing,,,",
      "Bad Row,bad,,x,MERN Stack,,,",
    ]), { commit: true });
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ created: 3, updated: 0, skipped: 1, testsGiven: 2, testsWaiting: 0 });

    const riya = await prisma.user.findUnique({ where: { email: "riya@example.com" } });
    expect(riya).toMatchObject({
      name: "Riya Sharma", phone: "+91 9876543210", role: "student", internshipDomain: "MERN Stack",
      college: "ABC College", semester: "6", passingYear: 2027, mustChangePassword: true, profilePending: false, signupPending: false,
    });
    expect(riya.importedAt).toBeTruthy();
    expect(await bcrypt.compare("Riya@2026", riya.passwordHash)).toBe(true);

    // Logs in with the email and password from the sheet.
    const login = await request(app).post("/api/auth/login").send({ email: "riya@example.com", password: "Riya@2026" });
    expect(login.status).toBe(200);
    expect(login.body.user.mustChangePassword).toBe(true);

    // Their dashboard has exactly one test: MERN Stack, ready to start.
    const mine = await request(app).get("/api/me/job-applications").set("Authorization", `Bearer ${login.body.token}`);
    expect(mine.body.applications).toHaveLength(1);
    expect(mine.body.applications[0]).toMatchObject({ status: "test_pending", opening: { _id: mern._id } });
    const start = await request(app).post(`/api/me/job-applications/${mine.body.applications[0]._id}/test/start`)
      .set("Authorization", `Bearer ${login.body.token}`).send({ consent: true, adult: true });
    expect(start.status).toBe(200);
    expect(start.body.questions.length).toBe(5);

    const aman = await prisma.user.findUnique({ where: { email: "aman@example.com" }, include: { jobApplications: true } });
    expect(aman.jobApplications.map((a) => a.openingId)).toEqual([dataScience._id]);
    // A domain with no role: an account, but no test.
    const neha = await prisma.user.findUnique({ where: { email: "neha@example.com" }, include: { jobApplications: true } });
    expect(neha.jobApplications).toHaveLength(0);
    expect(mailer.sendTestAccessEmail).toHaveBeenCalledTimes(2);
  });

  it("gives an existing account its test when name, email and mobile match — no new account or password", async () => {
    await prisma.user.create({ data: { name: "Devendra Vinod Patil", email: "existing@example.com", phone: "+91 9033000000", passwordHash: await bcrypt.hash("TheirOwnPass", 4), role: "student" } });
    const before = await prisma.user.count();
    const res = await upload(csv([
      HEADER,
      // Case, spaces, word order and the number's format don't matter.
      '"PATIL  devendra Vinod ",EXISTING@example.com,90330 00000,SheetPass1,"MERN Stack, Data Science",New College,5,2027',
      // Riya, already holding the MERN test: nothing is added twice.
      "Riya Sharma,riya@example.com,9876543210,Hijack123,MERN Stack,,,",
    ]), { commit: true });
    expect(res.body.summary).toMatchObject({ created: 0, updated: 2, skipped: 0 });
    expect(await prisma.user.count()).toBe(before);

    const existing = await prisma.user.findUnique({ where: { email: "existing@example.com" }, include: { jobApplications: true } });
    // The account itself is untouched: same password, name, phone, education.
    expect(await bcrypt.compare("TheirOwnPass", existing.passwordHash)).toBe(true);
    expect(existing).toMatchObject({ name: "Devendra Vinod Patil", phone: "+91 9033000000", college: "", mustChangePassword: false, internshipDomain: "MERN Stack" });
    // Two domains ticked: only the first one's test.
    expect(existing.jobApplications.map((a) => a.openingId)).toEqual([mern._id]);
    expect(existing.jobApplications.every((a) => a.status === "test_pending")).toBe(true);

    const riya = await prisma.user.findUnique({ where: { email: "riya@example.com" }, include: { jobApplications: true } });
    expect(await bcrypt.compare("Riya@2026", riya.passwordHash)).toBe(true);
    expect(riya.jobApplications).toHaveLength(1);
  });

  it("gives an existing account its test by email even when its name or mobile differ — the account is left as it is", async () => {
    // Made from the login form: a placeholder name and no mobile saved.
    await prisma.user.create({ data: { name: "Rushabhsolanki", email: "rushabh@example.com", phone: "", passwordHash: await bcrypt.hash("HisOwnPass", 4), role: "student", profilePending: true } });
    await prisma.user.create({ data: { name: "Asha Mehta", email: "asha@example.com", phone: "+91 9000022222", passwordHash: await bcrypt.hash("HerOwnPass", 4), role: "student" } });
    const before = await prisma.user.count();
    const res = await upload(csv([
      HEADER,
      'Rushabh Solanki,rushabh@example.com,7984487674,SheetPass1,"Data Science, MERN Stack",,,',
      "Someone Else,asha@example.com,9000099999,SheetPass2,Data Science,,,",
    ]), { commit: true });
    expect(res.body.summary).toMatchObject({ created: 0, updated: 2, skipped: 0, testsGiven: 2, existingAccounts: 2, existingWithDifferentDetails: 2 });
    expect(await prisma.user.count()).toBe(before);

    const notes = Object.fromEntries(res.body.rows.map((r) => [r.email, r.note]));
    expect(notes["rushabh@example.com"]).toBe('Existing account — test given; account left as it is. Its name (sheet: "Rushabh Solanki", account: "Rushabhsolanki") and mobile (sheet: +91 7984487674, account: none saved) differ from the sheet.');
    expect(notes["asha@example.com"]).toMatch(/Its name \(sheet: "Someone Else", account: "Asha Mehta"\) and mobile \(sheet: \+91 9000099999, account: \+91 9000022222\) differ/);
    expect(res.body.rows.every((r) => r.errors.length === 0)).toBe(true);

    // The accounts themselves are unchanged; each gets only its first domain's test.
    const rushabh = await prisma.user.findUnique({ where: { email: "rushabh@example.com" }, include: { jobApplications: true } });
    expect(rushabh).toMatchObject({ name: "Rushabhsolanki", phone: "", mustChangePassword: false });
    expect(await bcrypt.compare("HisOwnPass", rushabh.passwordHash)).toBe(true);
    expect(rushabh.jobApplications.map((a) => [a.openingId, a.status])).toEqual([[dataScience._id, "test_pending"]]);
    const asha = await prisma.user.findUnique({ where: { email: "asha@example.com" }, include: { jobApplications: true } });
    expect(asha).toMatchObject({ name: "Asha Mehta", phone: "+91 9000022222" });
    expect(await bcrypt.compare("HerOwnPass", asha.passwordHash)).toBe(true);
    expect(asha.jobApplications.map((a) => a.openingId)).toEqual([dataScience._id]);

    // An existing account whose details match carries no note.
    const same = await upload(csv([HEADER, "Asha Mehta,asha@example.com,90000 22222,x,Data Science,,,"]));
    expect(same.body.rows[0].note).toBe("");
  });

  it("follows the admin's choice of role per domain, and can leave tests locked", async () => {
    const res = await upload(csv([
      HEADER,
      "Kiran Rao,kiran@example.com,,KiranPass1,MERN Stack,,,",
      "Lata Iyer,lata@example.com,,LataPass11,Cloud Computing,,,",
    ]), { commit: true, grantNow: false, mustChangePassword: false, domains: { mernstack: "", cloudcomputing: dataScience._id } });
    expect(res.body.summary).toMatchObject({ created: 2, testsGiven: 0, testsWaiting: 1 });
    const kiran = await prisma.user.findUnique({ where: { email: "kiran@example.com" }, include: { jobApplications: true } });
    expect(kiran.mustChangePassword).toBe(false);
    expect(kiran.jobApplications).toHaveLength(0);
    const lata = await prisma.user.findUnique({ where: { email: "lata@example.com" }, include: { jobApplications: true } });
    expect(lata.jobApplications.map((a) => [a.openingId, a.status])).toEqual([[dataScience._id, "awaiting_access"]]);

    // A role id that doesn't exist is refused before anything is written.
    const bad = await upload(csv([HEADER, "Mona Das,mona@example.com,,MonaPass1,MERN Stack,,,"]), { commit: true, domains: { mernstack: "nope" } });
    expect(bad.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { email: "mona@example.com" } })).toBeNull();
  });

  it("finishes a sign-up left waiting for its code with the sheet's password", async () => {
    await prisma.user.create({ data: { name: "Placeholder", email: "pending@example.com", passwordHash: await bcrypt.hash("someone-elses", 4), role: "student", signupPending: true, profilePending: true } });
    const res = await upload(csv([HEADER, "Pia Nair,pending@example.com,9876543211,PiaPass123,Data Science,,,"]), { commit: true });
    expect(res.body.summary).toMatchObject({ created: 1 });
    const pia = await prisma.user.findUnique({ where: { email: "pending@example.com" } });
    expect(pia).toMatchObject({ name: "Pia Nair", signupPending: false, profilePending: false });
    expect(await bcrypt.compare("PiaPass123", pia.passwordHash)).toBe(true);
  });

  it("reads Excel (.xlsx) files and reports the sheet's own row numbers", async () => {
    const ExcelJS = require("exceljs");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Students");
    ws.addRow(["Full Name", "Email", "Mobile", "Password", "Domain"]);
    ws.addRow(["Omar Khan", "omar@example.com", 9876543212, "OmarPass1", "MERN Stack"]);
    ws.addRow([]);
    ws.addRow(["Short Pass", "short@example.com", 9876543213, "abc", "MERN Stack"]);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const res = await upload(buffer, { commit: true });
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ created: 1, skipped: 1, testsGiven: 1 });
    expect(res.body.rows.find((r) => r.status === "skipped").row).toBe(4);
    const omar = await prisma.user.findUnique({ where: { email: "omar@example.com" } });
    expect(omar.phone).toBe("+91 9876543212");
    expect(await bcrypt.compare("OmarPass1", omar.passwordHash)).toBe(true);
  }, 90000); // loading exceljs into jest's module registry is slow the first time
});

describe("Google Form exports", () => {
  const FORM = "Timestamp,Score,Full Name,Mobile Number,Email Address,College Name,City / State,Course / Stream,Current Semester,Internship Domain(s) you are applying for,1. Logical: Find the next number,Join our WhatsApp Community,Password";
  const formRow = (name, email, phone, domains, sem, password) =>
    `Mon Nov 30 2026,12,${name},${phone},${email},Some College,Ahmedabad,BCA,${sem},"${domains}",42,I have joined,${password}`;

  it("finds the form's columns and gives each student the test of the first domain they chose, in slices", async () => {
    const file = csv([
      FORM,
      formRow("Form One", "form1@example.com", "9300000001", "MERN Stack, Data Science", "Semester 6", "FormOne@01"),
      formRow("Form Two", "form2@example.com", "9300000002", "Data Science", "7th sem", "FormTwo@02"),
      // The first domain has no role, so no test — the second isn't used instead.
      formRow("Form Three", "form3@example.com", "9300000003", "Cloud Computing, MERN Stack", "2nd year", "FormThree@3"),
    ]);
    const checked = await upload(file);
    expect(checked.status).toBe(200);
    expect(checked.body.summary).toMatchObject({ rows: 3, ready: 3, withTest: 2, tests: 2, moreThanOneDomain: 2 });
    expect(Object.fromEntries(checked.body.domains.map((d) => [d.label, d.count]))).toEqual({ "MERN Stack": 1, "Data Science": 1, "Cloud Computing": 1 });
    expect(checked.body.rows[0]).toMatchObject({ domain: "MERN Stack", domains: ["MERN Stack"], otherDomains: ["Data Science"] });

    const first = await upload(file, { commit: true, from: 0, to: 2 });
    expect(first.body.rows.map((r) => r.email)).toEqual(["form1@example.com", "form2@example.com"]);
    expect(first.body.summary).toMatchObject({ created: 2, testsGiven: 2 });
    expect(first.body.rows[0].tests.map((t) => t.role)).toEqual(["MERN Stack Aptitude"]);
    const second = await upload(file, { commit: true, from: 2, to: 4 });
    expect(second.body.rows.map((r) => r.email)).toEqual(["form3@example.com"]);
    expect(second.body.summary).toMatchObject({ created: 1, testsGiven: 0 });

    const one = await prisma.user.findUnique({ where: { email: "form1@example.com" }, include: { jobApplications: true } });
    expect(one).toMatchObject({ name: "Form One", phone: "+91 9300000001", course: "BCA", semester: "6", internshipDomain: "MERN Stack" });
    expect(one.jobApplications.map((a) => a.openingId)).toEqual([mern._id]);
    const three = await prisma.user.findUnique({ where: { email: "form3@example.com" }, include: { jobApplications: true } });
    expect(three.semester).toBe(""); // "2nd year" isn't a semester
    expect(three.internshipDomain).toBe("Cloud Computing");
    expect(three.jobApplications).toHaveLength(0);

    // Uploading the same file again adds nothing twice.
    const again = await upload(file, { commit: true });
    expect(again.body.summary).toMatchObject({ created: 0, updated: 3, testsGiven: 2 });
    expect(await prisma.jobApplication.count({ where: { user: { email: { startsWith: "form" } } } })).toBe(2);
  });
});

describe("mobile numbers", () => {
  it("won't give a new account a number another account or row already has", async () => {
    const res = await upload(csv([
      HEADER,
      "Twin One,twin1@example.com,+91 98765 43210,TwinPass11,MERN Stack,,,", // Riya's number
      "Twin Two,twin2@example.com,9000011111,TwinPass22,MERN Stack,,,",
      "Twin Three,twin3@example.com,09000011111,TwinPass33,MERN Stack,,,",
    ]));
    const byRow = Object.fromEntries(res.body.rows.map((r) => [r.row, r]));
    expect(byRow[2].errors).toEqual(["Mobile number is already on another account (riya@example.com)"]);
    expect(byRow[3].errors).toEqual([]);
    expect(byRow[4].errors).toEqual(["Same mobile number as row 3"]);
  });

  it("logs a student in with their mobile number, in any common format", async () => {
    await prisma.user.update({ where: { email: "riya@example.com" }, data: { activeSessionId: null, activeSessionLastSeenAt: null } });
    for (const typed of ["9876543210", "+91 98765 43210", "+919876543210", "098765-43210"]) {
      const res = await request(app).post("/api/auth/login").send({ email: typed, password: "Riya@2026" });
      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe("riya@example.com");
      // One session at a time: end it so the next format can log in.
      await prisma.user.update({ where: { email: "riya@example.com" }, data: { activeSessionId: null, activeSessionLastSeenAt: null } });
    }
    expect((await request(app).post("/api/auth/login").send({ email: "9876543210", password: "wrong-pass" })).status).toBe(401);
    // A number nobody has never starts a sign-up.
    const unknown = await request(app).post("/api/auth/login").send({ email: "9111111111", password: "Whatever99" });
    expect(unknown.status).toBe(401);
    expect(unknown.body.code).toBeUndefined();
  });

  it("picks the account by password when a number is shared, and asks for the email if that can't decide", async () => {
    const hash = (p) => bcrypt.hash(p, 4);
    await prisma.user.create({ data: { name: "Sib One", email: "sib1@example.com", phone: "+91 9555500000", passwordHash: await hash("SibOnePass"), role: "student" } });
    await prisma.user.create({ data: { name: "Sib Two", email: "sib2@example.com", phone: "9555500000", passwordHash: await hash("SibTwoPass"), role: "student" } });
    const two = await request(app).post("/api/auth/login").send({ email: "9555500000", password: "SibTwoPass" });
    expect(two.status).toBe(200);
    expect(two.body.user.email).toBe("sib2@example.com");
    await prisma.user.create({ data: { name: "Sib Three", email: "sib3@example.com", phone: "95555 00000", passwordHash: await hash("SibOnePass"), role: "student" } });
    const clash = await request(app).post("/api/auth/login").send({ email: "9555500000", password: "SibOnePass" });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe("PHONE_SHARED");
  });
});

describe("POST /api/admin/job-applications/:id/revoke-test", () => {
  it("locks a test not started yet, and access can be given again", async () => {
    const aman = await prisma.user.findUnique({ where: { email: "aman@example.com" }, include: { jobApplications: true } });
    const id = aman.jobApplications[0].id;
    const revoked = await asAdmin(request(app).post(`/api/admin/job-applications/${id}/revoke-test`)).send({});
    expect(revoked.status).toBe(200);
    expect(revoked.body.application.status).toBe("awaiting_access");
    expect((await asAdmin(request(app).post(`/api/admin/job-applications/${id}/revoke-test`)).send({})).status).toBe(400);
    const regranted = await asAdmin(request(app).post(`/api/admin/job-applications/${id}/grant-test`)).send({});
    expect(regranted.body.application.status).toBe("test_pending");
  });

  it("can't take back a test already started", async () => {
    const riya = await prisma.user.findUnique({ where: { email: "riya@example.com" }, include: { jobApplications: true } });
    const res = await asAdmin(request(app).post(`/api/admin/job-applications/${riya.jobApplications[0].id}/revoke-test`)).send({});
    expect(res.status).toBe(400);
  });
});

describe("test window (when a role's test can be started)", () => {
  const H = 60 * 60 * 1000;
  let windowed;
  const setWindow = (opensAt, closesAt) =>
    asAdmin(request(app).put(`/api/admin/job-openings/${windowed._id}`)).send({ testOpensAt: opensAt, testClosesAt: closesAt });
  const loginAs = async (email, password) => {
    await prisma.user.update({ where: { email }, data: { activeSessionId: null, activeSessionLastSeenAt: null } });
    return (await request(app).post("/api/auth/login").send({ email, password })).body.token;
  };

  beforeAll(async () => { windowed = await role("Windowed Role", "fullstack"); });

  it("is validated and shown with the role", async () => {
    expect((await setWindow("not a date", null)).status).toBe(400);
    expect((await setWindow("2026-12-17T00:00:00+05:30", "2026-12-15T00:00:00+05:30")).body.error).toBe("The test must close after it opens.");
    const ok = await setWindow("2026-12-15T00:00:00+05:30", "2026-12-17T00:00:00+05:30");
    expect(ok.status).toBe(200);
    expect(ok.body.opening.test).toMatchObject({ opensAt: "2026-12-14T18:30:00.000Z", closesAt: "2026-12-16T18:30:00.000Z" });
  });

  it("shows the test before it opens but only lets it start inside the window", async () => {
    const opens = new Date(Date.now() + 2 * H);
    const closes = new Date(Date.now() + 50 * H);
    await setWindow(opens.toISOString(), closes.toISOString());
    mailer.sendTestAccessEmail.mockClear();
    await upload(csv([HEADER, "Win Dow,window1@example.com,,WindowPass1,Windowed Role,,,"]), { commit: true });
    // The email and the dashboard notice say when it can be started.
    expect(mailer.sendTestAccessEmail.mock.calls[0][0].window).toMatch(/^between .+ IST and .+ IST$/);
    const user = await prisma.user.findUnique({ where: { email: "window1@example.com" }, include: { notifications: true, jobApplications: true } });
    expect(user.notifications[0].body).toMatch(/aptitude test between .+ IST and .+ IST, from My Applications/);
    const token = await loginAs("window1@example.com", "WindowPass1");
    const id = user.jobApplications[0].id;

    // On the dashboard, with its window.
    const mine = await request(app).get("/api/me/job-applications").set("Authorization", `Bearer ${token}`);
    expect(mine.body.applications[0]).toMatchObject({ status: "test_pending", opening: { test: { opensAt: opens.toISOString(), closesAt: closes.toISOString() } } });
    const info = await request(app).get(`/api/me/job-applications/${id}/test`).set("Authorization", `Bearer ${token}`);
    expect(info.body).toMatchObject({ state: "ready", rules: { window: "not_yet" } });

    // Too early.
    const early = await request(app).post(`/api/me/job-applications/${id}/test/start`).set("Authorization", `Bearer ${token}`).send({ consent: true, adult: true });
    expect(early.status).toBe(400);
    expect(early.body.code).toBe("TEST_NOT_OPEN");
    expect(early.body.error).toMatch(/^This test opens at .+ IST\./);
    expect(await prisma.testAttempt.count({ where: { applicationId: id } })).toBe(0);

    // Open now: it starts — and keeps going after the window closes.
    await setWindow(new Date(Date.now() - H).toISOString(), closes.toISOString());
    const started = await request(app).post(`/api/me/job-applications/${id}/test/start`).set("Authorization", `Bearer ${token}`).send({ consent: true, adult: true });
    expect(started.status).toBe(200);
    await setWindow(new Date(Date.now() - 3 * H).toISOString(), new Date(Date.now() - H).toISOString());
    const resumed = await request(app).post(`/api/me/job-applications/${id}/test/start`).set("Authorization", `Bearer ${token}`).send({ sessionId: started.body.sessionId });
    expect(resumed.status).toBe(200);
    expect(resumed.body.attempt._id).toBe(started.body.attempt._id);
  });

  it("can't be started once the window has closed", async () => {
    await setWindow(new Date(Date.now() - 50 * H).toISOString(), new Date(Date.now() - H).toISOString());
    await upload(csv([HEADER, "Late Comer,window2@example.com,,WindowPass2,Windowed Role,,,"]), { commit: true });
    const token = await loginAs("window2@example.com", "WindowPass2");
    const app2 = await prisma.jobApplication.findFirst({ where: { user: { email: "window2@example.com" } } });
    const late = await request(app).post(`/api/me/job-applications/${app2.id}/test/start`).set("Authorization", `Bearer ${token}`).send({ consent: true, adult: true });
    expect(late.status).toBe(400);
    expect(late.body.code).toBe("TEST_CLOSED");
    // Clearing the window opens it again (any time).
    await setWindow(null, null);
    const now = await request(app).post(`/api/me/job-applications/${app2.id}/test/start`).set("Authorization", `Bearer ${token}`).send({ consent: true, adult: true });
    expect(now.status).toBe(200);
  });
});
