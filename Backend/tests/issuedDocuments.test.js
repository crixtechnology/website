const request = require("supertest");
const { setupTestDb, teardownTestDb } = require("./testDb");
const { signToken } = require("../src/utils/jwt");

// Offer letters & certificates (routes/issuedDocuments.js, utils/issuedDocuments.js):
// issued from Admin with a reference no., a verification code + QR and the exact
// PDF; checked by anyone; duplicates refused; a changed file or record caught.
// The document email is checked here without sending anything.
jest.mock("../src/utils/mailer", () => ({
  ...jest.requireActual("../src/utils/mailer"),
  sendIssuedDocumentEmail: jest.fn(async () => ({ sent: true, id: "test" })),
}));
const mailer = require("../src/utils/mailer");

let app, prisma, docs, adminToken, studentToken;
// Every document issued here is drawn as two locked PDFs (with and without
// signature and stamp): slow work for a loaded test machine.
jest.setTimeout(90000);

const asAdmin = (req) => req.set("Authorization", `Bearer ${adminToken}`);
const issue = (body) => asAdmin(request(app).post("/api/admin/documents")).send(body);
const offer = (over = {}) => ({
  type: "offer_letter", recipientName: "Jay  Shah", recipientEmail: "Jay@Example.com", college: "ABC Institute",
  enrollmentNumber: "220090107001", domain: "Web Development", startDate: "2026-12-15", endDate: "2027-03-14", issueDate: "2026-12-16", ...over,
});
const year = 2026;

beforeAll(async () => {
  app = await setupTestDb();
  ({ prisma } = require("../src/db"));
  docs = require("../src/utils/issuedDocuments");
  const admin = await prisma.user.create({ data: { name: "Admin", email: "admin@test.com", passwordHash: "x", role: "admin" } });
  adminToken = signToken({ sub: admin.id, role: "admin", email: admin.email }, { expiresIn: "1h" });
  const s = await prisma.user.create({ data: { name: "Jay", email: "jay@example.com", passwordHash: "x", role: "student" } });
  studentToken = signToken({ sub: s.id, role: "student", email: s.email }, { expiresIn: "1h" });
}, 60000);
afterAll(async () => { await teardownTestDb(); });

describe("issuing", () => {
  let first;
  it("issues an offer letter with a reference no., a code and a locked PDF", async () => {
    const res = await issue(offer());
    expect(res.status).toBe(201);
    first = res.body.document;
    expect(first.refNo).toBe(`CRIX/INT/${year}/12/00001`);
    expect(first.verifyCode).toMatch(/^[2-9A-HJKMNP-Z]{5}-[2-9A-HJKMNP-Z]{5}$/);
    expect(first.recipientName).toBe("Jay Shah");
    expect(first.recipientEmail).toBe("jay@example.com");
    expect(first.hasAccount).toBe(true);
    expect(first.endDate).toBe(""); // offer letters have none
    expect(first.intact).toBe(true);
    const pdf = await asAdmin(request(app).get(`/api/admin/documents/${first._id}/pdf`)).buffer(true).parse((r, cb) => {
      const chunks = []; r.on("data", (c) => chunks.push(c)); r.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers["content-type"]).toMatch(/application\/pdf/);
    const bytes = pdf.body;
    expect(bytes.slice(0, 5).toString()).toBe("%PDF-");
    expect(bytes.toString("latin1")).toMatch(/\/Encrypt/);
    expect(docs.sha256(bytes)).toBe(first.pdfSha256);
  });

  it("numbers each kind in its own consecutive series", async () => {
    const second = await issue(offer({ recipientEmail: "b@example.com", recipientName: "Bina Rao" }));
    expect(second.body.document.refNo).toBe(`CRIX/INT/${year}/12/00002`);
    const cert = await issue({ ...offer({ recipientEmail: "c@example.com", recipientName: "Chirag" }), type: "certificate", keyAreas: "React\nNode.js" });
    expect(cert.body.document.refNo).toBe(`CRIX/CERT/${year}/12/00001`);
  });

  it("refuses the same document twice — by email, or by the same name with another email", async () => {
    const again = await issue(offer());
    expect(again.status).toBe(409);
    expect(again.body.duplicate.refNo).toBe(first.refNo);
    const otherEmail = await issue(offer({ recipientEmail: "jay.other@example.com", recipientName: "jay shah" }));
    expect(otherEmail.status).toBe(409);
    // Different domain is a different internship.
    expect((await issue(offer({ domain: "Data Science" }))).status).toBe(201);
  });

  it("checks what it's given", async () => {
    const bad = await issue(offer({ recipientEmail: "nope", endDate: "2026-12-01", type: "letter" }));
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/offer letter, certificate or Letter of Recommendation/);
    expect(bad.body.error).toMatch(/Email isn't valid/);
    expect(bad.body.error).toMatch(/before the start date/);
  });

  it("refuses an enrollment number Excel has shortened, instead of printing it", async () => {
    expect((await issue(offer({ recipientEmail: "e11@example.com", enrollmentNumber: "2.3022E+11" }))).body.error).toMatch(/shortened by Excel to 2\.3022E\+11/);
    for (const enrollmentNumber of ["230220107001", "E11", "12E45678", ""]) expect(docs.validateInput(offer({ enrollmentNumber })).errors).toEqual([]);
  });

  it("is admin-only", async () => {
    const res = await request(app).post("/api/admin/documents").set("Authorization", `Bearer ${studentToken}`).send(offer({ recipientEmail: "x@example.com" }));
    expect(res.status).toBe(403);
    expect((await request(app).get("/api/admin/documents")).status).toBe(401);
  });

  it("issues the certificate for an offer letter, copying its details, once", async () => {
    const res = await asAdmin(request(app).post(`/api/admin/documents/${first._id}/certificate`)).send({ keyAreas: "HTML\nCSS", issueDate: "2027-03-14", endDate: "2027-03-14" });
    expect(res.status).toBe(201);
    expect(res.body.document.type).toBe("certificate");
    expect(res.body.document.recipientName).toBe("Jay Shah");
    expect(res.body.document.offerLetterId).toBe(first._id);
    expect(res.body.document.refNo).toBe(`CRIX/CERT/${year}/03/00002`.replace(`${year}/03`, "2027/03"));
    const twice = await asAdmin(request(app).post(`/api/admin/documents/${first._id}/certificate`)).send({ endDate: "2027-03-14" });
    expect(twice.status).toBe(409);
  });
});

describe("verifying", () => {
  let doc, row;
  beforeAll(async () => {
    doc = (await issue(offer({ recipientEmail: "v@example.com", recipientName: "Veer Patel" }))).body.document;
    row = await prisma.issuedDocument.findUnique({ where: { id: doc._id } });
  });

  it("shows what was issued for a code — in any case, with or without the dash or the whole URL", async () => {
    for (const code of [doc.verifyCode, doc.verifyCode.toLowerCase(), doc.verifyCode.replace("-", ""), `https://www.crixtechnology.com/verify/${doc.verifyCode}`]) {
      const res = await request(app).get(`/api/documents/verify/${encodeURIComponent(code)}`);
      expect(res.status).toBe(200);
      expect(res.body.document.result).toBe("genuine");
      expect(res.body.document.recipientName).toBe("Veer Patel");
      expect(res.body.document.refNo).toBe(doc.refNo);
      expect(res.body.document.recipientEmail).toBeUndefined();
      expect(res.body.document.enrollmentNumber).toBe("••••••7001");
    }
    expect((await request(app).get("/api/documents/verify/ABCDE-23456")).status).toBe(404);
    expect((await request(app).get("/api/documents/verify/hello")).status).toBe(400);
  });

  it("recognises the original file, and nothing else", async () => {
    const good = await request(app).post("/api/documents/verify-file").set("Content-Type", "application/pdf").send(Buffer.from(row.pdf));
    expect(good.body.match).toBe(true);
    expect(good.body.document.refNo).toBe(doc.refNo);
    const changed = Buffer.from(row.pdf);
    changed[changed.length - 20] ^= 1;
    const bad = await request(app).post("/api/documents/verify-file").set("Content-Type", "application/pdf").send(changed);
    expect(bad.body.match).toBe(false);
    const notPdf = await request(app).post("/api/documents/verify-file").set("Content-Type", "application/pdf").send(Buffer.from("hello"));
    expect(notPdf.status).toBe(400);
  });

  it("catches a record edited directly in the database", async () => {
    await prisma.$executeRaw`UPDATE issued_documents SET recipientName = 'Someone Else' WHERE id = ${doc._id}`;
    const res = await request(app).get(`/api/documents/verify/${doc.verifyCode}`);
    expect(res.body.document.result).toBe("tampered");
    await prisma.$executeRaw`UPDATE issued_documents SET recipientName = 'Veer Patel' WHERE id = ${doc._id}`;
    expect((await request(app).get(`/api/documents/verify/${doc.verifyCode}`)).body.document.result).toBe("genuine");
  });

  it("shows a revoked document as revoked, and lets a corrected one be issued", async () => {
    expect((await asAdmin(request(app).post(`/api/admin/documents/${doc._id}/revoke`)).send({})).status).toBe(400);
    const r = await asAdmin(request(app).post(`/api/admin/documents/${doc._id}/revoke`)).send({ reason: "Wrong college" });
    expect(r.body.document.status).toBe("revoked");
    expect((await request(app).get(`/api/documents/verify/${doc.verifyCode}`)).body.document.result).toBe("revoked");
    const fixed = await issue(offer({ recipientEmail: "v@example.com", recipientName: "Veer Patel", college: "XYZ College" }));
    expect(fixed.status).toBe(201);
    // The old one can't come back while its replacement is live.
    expect((await asAdmin(request(app).post(`/api/admin/documents/${doc._id}/restore`))).status).toBe(409);
  });
});

describe("bulk from a sheet", () => {
  const upload = (lines, options) =>
    asAdmin(request(app).post(`/api/admin/documents/bulk?options=${encodeURIComponent(JSON.stringify(options))}`))
      .set("Content-Type", "application/octet-stream")
      .send(Buffer.from(lines.join("\r\n")));
  const sheet = [
    "Full Name,Email Address,College Name,Enrollment No.,Internship Domain,Start Date,End Date",
    "Riya Shah,riya@example.com,LD College,123,Python,01/01/2027,31/03/2027",
    "Om Joshi,om@example.com,LD College,124,Python,01/01/2027,15/01/2027",
    "Om Joshi,om@example.com,LD College,124,Python,01/01/2027,15/01/2027",
    "No Email,,LD College,125,Python,01/01/2027,15/01/2027",
  ];

  it("checks first, writing nothing", async () => {
    const res = await upload(sheet, { type: "offer_letter" });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(4);
    expect(res.body.ready).toBe(2);
    expect(res.body.rows.map((r) => r.endDate)).toEqual(["", "", "", ""]); // the sheet's End Date is ignored for offer letters
    expect(res.body.rows[2].problems.join(" ")).toMatch(/Same person/);
    expect(res.body.rows[3].problems.join(" ")).toMatch(/Email is missing/);
    expect(await prisma.issuedDocument.count({ where: { recipientEmail: "riya@example.com" } })).toBe(0);
  });

  it("issues the rows without problems", async () => {
    const res = await upload(sheet, { type: "offer_letter", commit: true, issueDate: "2027-01-01" });
    const ok = res.body.results.filter((r) => r.ok);
    expect(ok).toHaveLength(2);
    expect(ok[0].document.refNo).toMatch(/^CRIX\/INT\/2027\/01\/\d{5}$/);
    // Run again: all already issued.
    const again = await upload(sheet, { type: "offer_letter" });
    expect(again.body.ready).toBe(0);
  });
});

describe("signature and stamp", () => {
  it("can be removed, changed and reset; issued PDFs stay as they were", async () => {
    let s = (await asAdmin(request(app).get("/api/admin/documents/settings"))).body.settings;
    expect(s.signature).toMatch(/^data:image\/jpeg;base64,/);
    expect(s.stamp).toMatch(/^data:image\/png;base64,/);
    s = (await asAdmin(request(app).delete("/api/admin/documents/settings/stamp"))).body.settings;
    expect(s.stamp).toBeNull();
    const png = await require("qrcode").toBuffer("signature", { width: 60 });
    const broken = Buffer.concat([png.slice(0, 40), Buffer.alloc(40)]);
    expect((await asAdmin(request(app).put("/api/admin/documents/settings/signature")).send({ image: `data:image/png;base64,${broken.toString("base64")}` })).status).toBe(400);
    const put = await asAdmin(request(app).put("/api/admin/documents/settings/signature")).send({ image: `data:image/png;base64,${png.toString("base64")}` });
    expect(put.status).toBe(200);
    expect(put.body.settings.signature).toMatch(/^data:image\/png/);
    expect((await asAdmin(request(app).put("/api/admin/documents/settings/signature")).send({ image: "data:image/gif;base64,R0lG" })).status).toBe(400);
    const named = await asAdmin(request(app).put("/api/admin/documents/settings")).send({ signatoryName: "Saurabh Ladva", signatoryTitle: "Director" });
    expect(named.body.settings.signatoryName).toBe("Saurabh Ladva");
    const d = (await issue(offer({ recipientEmail: "s@example.com", recipientName: "Sign Test" }))).body.document;
    expect(d.signatoryName).toBe("Saurabh Ladva");
    expect(d.intact).toBe(true);
    s = (await asAdmin(request(app).post("/api/admin/documents/settings/stamp/reset"))).body.settings;
    expect(s.stamp).toMatch(/^data:image\/png/);
    expect(s.stampIsOriginal).toBe(true);
  });
});

const binary = (req) => req.buffer(true).parse((r, cb) => { const c = []; r.on("data", (x) => c.push(x)); r.on("end", () => cb(null, Buffer.concat(c))); });

describe("downloads: with and without signature and stamp", () => {
  it("makes and keeps the copy without signature and stamp, which /verify also recognises", async () => {
    const doc = (await issue(offer({ recipientEmail: "u1@example.com", recipientName: "Uma Rao", domain: "Cloud" }))).body.document;
    const row = await prisma.issuedDocument.findUnique({ where: { id: doc._id } });
    expect(row.pdfPlain).toBeTruthy(); // made when it was issued
    expect(row.plainSha256).not.toBe(row.pdfSha256);
    const unsigned = await binary(asAdmin(request(app).get(`/api/admin/documents/${doc._id}/pdf?variant=unsigned`)));
    expect(unsigned.status).toBe(200);
    expect(unsigned.headers["content-disposition"]).toMatch(/Uma Rao - Offer Letter - CRIX-INT-.*\(without signature and stamp\)\.pdf/);
    expect(docs.sha256(unsigned.body)).toBe(row.plainSha256);
    // The same file every time.
    const again = await binary(asAdmin(request(app).get(`/api/admin/documents/${doc._id}/pdf?variant=unsigned`)));
    expect(docs.sha256(again.body)).toBe(row.plainSha256);
    const check = await request(app).post("/api/documents/verify-file").set("Content-Type", "application/pdf").send(unsigned.body);
    expect(check.body.match).toBe(true);
    expect(check.body.document.variant).toBe("unsigned");
    expect(check.body.document.result).toBe("genuine");
    // A forged fingerprint in the database doesn't pass.
    await prisma.issuedDocument.update({ where: { id: doc._id }, data: { plainSignature: "0".repeat(64) } });
    const forged = await request(app).post("/api/documents/verify-file").set("Content-Type", "application/pdf").send(unsigned.body);
    expect(forged.body.document.result).toBe("tampered");
  });

  it("makes the unsigned copy on first download for a document that has none", async () => {
    const doc = (await issue(offer({ recipientEmail: "u2@example.com", recipientName: "Ved Joshi", domain: "Cloud" }))).body.document;
    await prisma.issuedDocument.update({ where: { id: doc._id }, data: { pdfPlain: null, plainSha256: null, plainSignature: null } });
    const res = await binary(asAdmin(request(app).get(`/api/admin/documents/${doc._id}/pdf?variant=unsigned`)));
    expect(res.status).toBe(200);
    expect(res.body.slice(0, 5).toString()).toBe("%PDF-");
    const row = await prisma.issuedDocument.findUnique({ where: { id: doc._id } });
    expect(docs.sha256(res.body)).toBe(row.plainSha256);
  });

  it("downloads every valid document in one zip, both versions, named by the student", async () => {
    const res = await binary(asAdmin(request(app).post("/api/admin/documents/zip")).send({}));
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/zip/);
    const JSZip = require("jszip");
    const zip = await JSZip.loadAsync(res.body);
    const names = Object.keys(zip.files).filter((n) => n.endsWith(".pdf"));
    const valid = await prisma.issuedDocument.count({ where: { status: "valid" } });
    expect(names).toHaveLength(valid * 2);
    expect(names.filter((n) => n.startsWith("With signature and stamp/"))).toHaveLength(valid);
    expect(names.filter((n) => n.startsWith("Without signature and stamp/"))).toHaveLength(valid);
    expect(names).toContainEqual(expect.stringMatching(/^With signature and stamp\/Offer Letters\/Uma Rao - Offer Letter - CRIX-INT-/));
    // Alphabetical by student name.
    const students = names.filter((n) => n.startsWith("With signature")).map((n) => n.split("/").pop().split(" - ")[0]);
    expect(students).toEqual([...students].sort((x, y) => x.localeCompare(y, "en", { sensitivity: "base" })));
    expect(names.some((n) => /^Without signature and stamp\/Certificates\/.* - Certificate - CRIX-CERT-/.test(n))).toBe(true);
    // Revoked ones are left out; each file is the stored one.
    const revoked = await prisma.issuedDocument.findFirst({ where: { status: "revoked" } });
    expect(names.some((n) => n.includes(revoked.refNo.replace(/\//g, "-")))).toBe(false);
    const uma = await prisma.issuedDocument.findFirst({ where: { recipientName: "Uma Rao" } });
    const umaName = names.find((n) => n.startsWith("With signature") && n.includes("Uma Rao"));
    expect(docs.sha256(await zip.file(umaName).async("nodebuffer"))).toBe(uma.pdfSha256);
  });

  it("follows the list's filters, or the ticked documents", async () => {
    const JSZip = require("jszip");
    const certs = await binary(asAdmin(request(app).post("/api/admin/documents/zip")).send({ type: "certificate" }));
    const certNames = Object.keys((await JSZip.loadAsync(certs.body)).files).filter((n) => n.endsWith(".pdf"));
    expect(certNames.every((n) => n.includes("/Certificates/"))).toBe(true);
    const one = await prisma.issuedDocument.findFirst({ where: { recipientName: "Uma Rao" } });
    const picked = await binary(asAdmin(request(app).post("/api/admin/documents/zip")).send({ ids: [one.id] }));
    expect(Object.keys((await JSZip.loadAsync(picked.body)).files).filter((n) => n.endsWith(".pdf"))).toHaveLength(2);
    const none = await asAdmin(request(app).post("/api/admin/documents/zip")).send({ q: "nobody-matches-this" });
    expect(none.status).toBe(400);
    expect((await request(app).post("/api/admin/documents/zip").send({})).status).toBe(401);
  });
});

describe("templates: each domain's own wording", () => {
  const save = (body) => asAdmin(request(app).post("/api/admin/documents/templates")).send(body);
  const rowOf = (id) => prisma.issuedDocument.findUnique({ where: { id } });
  let ai;

  it("rejects typos in placeholders and misplaced {key_areas}", async () => {
    const typo = await save({ type: "offer_letter", name: "Bad", body: "Dear {nmae}," });
    expect(typo.status).toBe(400);
    expect(typo.body.error).toMatch(/\{nmae\}/);
    const keys = await save({ type: "certificate", name: "Bad", body: "Areas: {key_areas}" });
    expect(keys.status).toBe(400);
    expect((await save({ type: "offer_letter", name: "", body: "x" })).status).toBe(400);
    const braces = await save({ type: "offer_letter", name: "Bad", body: "Team{college: from {college}}." });
    expect(braces.status).toBe(400);
    expect(braces.body.error).toMatch(/\[name: text\]/);
  });

  it("uses the template listing the document's domain, filled in and frozen into the document", async () => {
    const res = await save({
      type: "offer_letter", name: "AI internships", domains: "AI / ML, Data Science",
      body: "## Welcome {name}\nYou join our **{domain}** team on {start_date}.\n**College:** {college}\n[stipend] Stipend: {stipend}\n[no stipend] This internship is unpaid.\nTeam[college: from {college}].",
    });
    expect(res.status).toBe(201);
    ai = res.body.template;
    const doc = (await issue(offer({ recipientEmail: "t1@example.com", recipientName: "Tara", domain: "ai / ml", college: "" }))).body.document;
    expect(doc.templateName).toBe("AI internships");
    const row = await rowOf(doc._id);
    const content = JSON.parse(row.content);
    expect(content.body).toBe("## Welcome Tara\nYou join our **ai / ml** team on 15 December 2026.\nThis internship is unpaid.\nTeam.");
    expect(doc.intact).toBe(true);
    // Another domain falls back to the built-in wording.
    const other = (await issue(offer({ recipientEmail: "t2@example.com", recipientName: "Om", domain: "Cloud" }))).body.document;
    expect(other.templateName).toBe("Built-in offer letter");
  });

  it("can't give one domain to two templates of a kind", async () => {
    const clash = await save({ type: "offer_letter", name: "Data", domains: "data science", body: "Hi {name}" });
    expect(clash.status).toBe(409);
  });

  it("a default template catches the other domains; a chosen template wins", async () => {
    const def = await save({ type: "offer_letter", name: "General", body: "Hello {name}.", isDefault: true });
    expect(def.status).toBe(201);
    const d1 = (await issue(offer({ recipientEmail: "t3@example.com", recipientName: "Kiran", domain: "Cloud" }))).body.document;
    expect(d1.templateName).toBe("General");
    const d2 = (await issue({ ...offer({ recipientEmail: "t4@example.com", recipientName: "Ravi", domain: "Cloud" }), templateId: ai._id })).body.document;
    expect(d2.templateName).toBe("AI internships");
    const wrongKind = await issue({ ...offer({ recipientEmail: "t5@example.com", recipientName: "Ved", domain: "Cloud" }), type: "certificate", templateId: ai._id });
    expect(wrongKind.status).toBe(400);
  });

  it("editing or deleting a template never changes an issued document; the wording is signed", async () => {
    const doc = (await issue(offer({ recipientEmail: "t6@example.com", recipientName: "Neel", domain: "Data Science" }))).body.document;
    const before = (await rowOf(doc._id)).content;
    await asAdmin(request(app).put(`/api/admin/documents/templates/${ai._id}`)).send({ type: "offer_letter", name: "AI internships", domains: "AI / ML, Data Science", body: "Changed {name}" });
    await asAdmin(request(app).delete(`/api/admin/documents/templates/${ai._id}`));
    const row = await rowOf(doc._id);
    expect(row.content).toBe(before);
    expect((await request(app).get(`/api/documents/verify/${doc.verifyCode}`)).body.document.result).toBe("genuine");
    // Editing the stored wording in the database breaks the signature.
    await prisma.issuedDocument.update({ where: { id: doc._id }, data: { content: before.replace("Neel", "Someone") } });
    expect((await request(app).get(`/api/documents/verify/${doc.verifyCode}`)).body.document.result).toBe("tampered");
  });

  it("certificates use the template's own key areas unless the document gives some", async () => {
    await save({ type: "certificate", name: "Web cert", domains: "Web Development", title: "Internship Certificate", keyAreas: "HTML\nCSS", body: "> This certifies {name}.\n## Key Areas Covered:\n{key_areas}" });
    const a = (await issue({ ...offer({ recipientEmail: "c1@example.com", recipientName: "Asha" }), type: "certificate" })).body.document;
    expect(JSON.parse((await rowOf(a._id)).content)).toEqual({ title: "Internship Certificate", body: "> This certifies Asha.\n## Key Areas Covered:\n- HTML\n- CSS" });
    const b = (await issue({ ...offer({ recipientEmail: "c2@example.com", recipientName: "Bela" }), type: "certificate", keyAreas: "React" })).body.document;
    expect(JSON.parse((await rowOf(b._id)).content).body).toMatch(/- React$/);
  });

  it("previews a template as a PDF marked not valid, without issuing anything", async () => {
    const count = await prisma.issuedDocument.count();
    const res = await asAdmin(request(app).post("/api/admin/documents/templates/preview"))
      .send({ type: "certificate", body: "> Certified {name} in {domain}.", sample: { domain: "AI / ML" } })
      .buffer(true).parse((r, cb) => { const c = []; r.on("data", (x) => c.push(x)); r.on("end", () => cb(null, Buffer.concat(c))); });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/pdf/);
    expect(res.body.slice(0, 5).toString()).toBe("%PDF-");
    expect(await prisma.issuedDocument.count()).toBe(count);
    expect((await asAdmin(request(app).post("/api/admin/documents/templates/preview")).send({ type: "certificate", body: "{oops}" })).status).toBe(400);
  });

  it("lists templates with the built-in ones and the placeholders", async () => {
    const res = await asAdmin(request(app).get("/api/admin/documents/templates"));
    expect(res.body.templates.map((t) => t.name)).toEqual(expect.arrayContaining(["General", "Web cert"]));
    expect(res.body.builtIn.map((t) => t.type)).toEqual(["offer_letter", "certificate", "lor"]);
    expect(Object.keys(res.body.placeholders)).toContain("a_duration");
  });
});

describe("emailed to the student when issued", () => {
  const send = mailer.sendIssuedDocumentEmail;
  beforeEach(() => { send.mockClear(); send.mockImplementation(async () => ({ sent: true, id: "test" })); });

  it("emails the PDF with signature and stamp — not the unsigned copy — and records it", async () => {
    const doc = (await issue(offer({ recipientEmail: "Mail1@Example.com", recipientName: "Meera Iyer", domain: "Cloud" }))).body.document;
    expect(send).toHaveBeenCalledTimes(1);
    const { docs: [d], files: [{ pdfBuffer, fileName }] } = send.mock.calls[0][0];
    const row = await prisma.issuedDocument.findUnique({ where: { id: doc._id } });
    expect(d.recipientEmail).toBe("mail1@example.com");
    expect(d.refNo).toBe(row.refNo);
    expect(d.verifyUrl).toMatch(/\/verify\/[2-9A-HJKMNP-Z]{10}$/);
    expect(docs.sha256(pdfBuffer)).toBe(row.pdfSha256);
    expect(docs.sha256(pdfBuffer)).not.toBe(row.plainSha256);
    expect(fileName).toMatch(/^Meera Iyer - Offer Letter - CRIX-INT-/);
    expect(doc.emailedAt).toBeTruthy();
    expect(doc.emailError).toBe("");
  });

  it("can be issued without emailing", async () => {
    const doc = (await issue({ ...offer({ recipientEmail: "mail2@example.com", recipientName: "No Mail", domain: "Cloud" }), sendEmail: false })).body.document;
    expect(send).not.toHaveBeenCalled();
    expect(doc.emailedAt).toBeNull();
  });

  it("a failed email doesn't undo issuing: it is recorded, and can be resent", async () => {
    send.mockImplementationOnce(async () => ({ sent: false, reason: "Email not configured" }));
    const res = await issue(offer({ recipientEmail: "mail3@example.com", recipientName: "Retry Me", domain: "Cloud" }));
    expect(res.status).toBe(201);
    expect(res.body.document.emailedAt).toBeNull();
    expect(res.body.document.emailError).toBe("Email not configured");
    const again = await asAdmin(request(app).post(`/api/admin/documents/${res.body.document._id}/email`));
    expect(again.status).toBe(200);
    expect(again.body.document.emailedAt).toBeTruthy();
    expect(again.body.document.emailError).toBe("");
    // A thrown error is caught the same way.
    send.mockImplementationOnce(async () => { throw new Error("Brevo said no"); });
    const thrown = await asAdmin(request(app).post(`/api/admin/documents/${res.body.document._id}/email`));
    expect(thrown.status).toBe(502);
    expect(thrown.body.document.emailError).toBe("Brevo said no");
  });

  it("doesn't email a revoked document", async () => {
    const doc = (await issue(offer({ recipientEmail: "mail4@example.com", recipientName: "Gone Away", domain: "Cloud" }))).body.document;
    await asAdmin(request(app).post(`/api/admin/documents/${doc._id}/revoke`)).send({ reason: "test" });
    send.mockClear();
    const res = await asAdmin(request(app).post(`/api/admin/documents/${doc._id}/email`));
    expect(res.status).toBe(409);
    expect(send).not.toHaveBeenCalled();
  });

  it("emails each one issued from a sheet, unless turned off", async () => {
    const up = (options) => asAdmin(request(app).post(`/api/admin/documents/bulk?options=${encodeURIComponent(JSON.stringify(options))}`))
      .set("Content-Type", "application/octet-stream")
      .send(Buffer.from(["Name,Email,Domain,Start Date,End Date", "Sheet One,s1@example.com,Cloud,01/02/2027,30/04/2027", "Sheet Two,s2@example.com,Cloud,01/02/2027,30/04/2027"].join("\r\n")));
    await up({ type: "offer_letter", commit: true });
    expect(send).toHaveBeenCalledTimes(2);
    send.mockClear();
    await up({ type: "certificate", commit: true, sendEmail: false });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Letters of Recommendation", () => {
  const send = mailer.sendIssuedDocumentEmail;
  beforeEach(() => { send.mockClear(); send.mockImplementation(async () => ({ sent: true, id: "test" })); });

  it("a certificate comes with its LOR, and the two are emailed together in one email", async () => {
    const res = await issue({ ...offer({ recipientEmail: "lor1@example.com", recipientName: "Lata Mehta", domain: "Cloud" }), type: "certificate", keyAreas: "AWS\nDocker" });
    expect(res.status).toBe(201);
    const { document: cert, lor } = res.body;
    expect(cert.type).toBe("certificate");
    expect(lor.type).toBe("lor");
    expect(lor.refNo).toMatch(/^CRIX\/LOR\/2026\/12\/\d{5}$/);
    expect(lor.typeLabel).toBe("Letter of Recommendation");
    expect(lor.recipientName).toBe("Lata Mehta");
    expect(lor.keyAreas).toBe("AWS\nDocker");
    expect(lor.verifyCode).not.toBe(cert.verifyCode);
    expect(send).toHaveBeenCalledTimes(1);
    const { docs: sent, files } = send.mock.calls[0][0];
    expect(sent.map((d) => d.type)).toEqual(["certificate", "lor"]);
    expect(files.map((f) => f.fileName)).toEqual([
      expect.stringMatching(/^Lata Mehta - Certificate - CRIX-CERT-/),
      expect.stringMatching(/^Lata Mehta - Letter of Recommendation - CRIX-LOR-/),
    ]);
    const rows = await prisma.issuedDocument.findMany({ where: { id: { in: [cert._id, lor._id] } } });
    expect(rows.every((r) => r.emailedAt)).toBe(true);
    expect(files.map((f) => docs.sha256(f.pdfBuffer)).sort()).toEqual(rows.map((r) => r.pdfSha256).sort());
    // It verifies like the others.
    const v = await request(app).get(`/api/documents/verify/${lor.verifyCode}`);
    expect(v.body.document.result).toBe("genuine");
    expect(v.body.document.typeLabel).toBe("Letter of Recommendation");
    const body = JSON.parse((await prisma.issuedDocument.findUnique({ where: { id: lor._id } })).content).body;
    expect(body).toMatch(/To Whom It May Concern/);
    expect(body).toMatch(/- AWS\n- Docker/);
  });

  it("an LOR uses the key areas of its domain's certificate template when it has none of its own", async () => {
    await asAdmin(request(app).post("/api/admin/documents/templates")).send({ type: "certificate", name: "Cloud cert", domains: "Cloud Computing", keyAreas: "Kubernetes\nTerraform", body: "> Certified {name}.\n{key_areas}" });
    const res = await issue({ ...offer({ recipientEmail: "lor3@example.com", recipientName: "Kavya Nair", domain: "Cloud Computing" }), type: "certificate" });
    const body = JSON.parse((await prisma.issuedDocument.findUnique({ where: { id: res.body.lor._id } })).content).body;
    expect(body).toMatch(/- Kubernetes\n- Terraform/);
  });

  it("can be left out, and issued later for that certificate — once", async () => {
    const res = await issue({ ...offer({ recipientEmail: "lor2@example.com", recipientName: "Nikhil Rao", domain: "Cloud" }), type: "certificate", withLor: false });
    expect(res.body.lor).toBeUndefined();
    const later = await asAdmin(request(app).post(`/api/admin/documents/${res.body.document._id}/lor`)).send({});
    expect(later.status).toBe(201);
    expect(later.body.document.type).toBe("lor");
    expect(later.body.document.recipientName).toBe("Nikhil Rao");
    expect((await asAdmin(request(app).post(`/api/admin/documents/${res.body.document._id}/lor`)).send({})).status).toBe(409);
  });

  it("is issued with each certificate from a sheet, and has its own zip folder", async () => {
    await asAdmin(request(app).post(`/api/admin/documents/bulk?options=${encodeURIComponent(JSON.stringify({ type: "certificate", commit: true }))}`))
      .set("Content-Type", "application/octet-stream")
      .send(Buffer.from(["Name,Email,Domain,Start Date,End Date", "Bulk Lor,bl@example.com,Cloud,01/02/2027,30/04/2027"].join("\r\n")));
    expect(await prisma.issuedDocument.count({ where: { recipientEmail: "bl@example.com", type: "lor" } })).toBe(1);
    const zip = await require("jszip").loadAsync((await binary(asAdmin(request(app).post("/api/admin/documents/zip")).send({ q: "Bulk Lor" }))).body);
    const names = Object.keys(zip.files).filter((n) => n.endsWith(".pdf"));
    expect(names).toContainEqual(expect.stringMatching(/^With signature and stamp\/Letters of Recommendation\/Bulk Lor - Letter of Recommendation - CRIX-LOR-/));
    expect(names).toHaveLength(4);
  });
});

describe("documents issued before the registry", () => {
  const item = (over = {}) => ({
    type: "certificate", refNo: "CRIX/CERT/2026/07/9001", recipientName: "Sample Testname", college: "Old College", enrollmentNumber: "990000001234",
    domain: "Fullstack", position: "Fullstack Intern", mode: "Online (Remote)", startDate: "2026-07-03", endDate: "2026-07-18", durationLabel: "15 Days",
    issueDate: "2026-07-18", keyAreas: ["React", "Node.js"], signatoryName: "A Person", signatoryTitle: "Director", ...over,
  });
  const file = (n) => Buffer.from(`%PDF-1.7 old document ${n}`);
  const byRef = (refNo, name) => request(app).post("/api/documents/verify-ref").send({ refNo, name });
  const row = () => prisma.issuedDocument.findUnique({ where: { refNo: "CRIX/CERT/2026/07/9001" } });

  it("is saved only when asked to, once, and never over another document", async () => {
    expect(await docs.registerOldDocument(item(), file(1))).toEqual({ created: false });
    expect(await row()).toBeNull();
    expect(await docs.registerOldDocument(item(), file(1), { commit: true })).toEqual({ created: true });
    expect(await docs.registerOldDocument(item(), file(1), { commit: true })).toEqual({ existing: true });
    expect((await docs.registerOldDocument(item(), file(2), { commit: true })).error).toMatch(/registered differently/);
    expect((await docs.registerOldDocument(item({ refNo: "CRIX/CERT/2026/07/00001" }), file(3), { commit: true })).error).toBeTruthy();
    expect((await docs.registerOldDocument(item({ refNo: "CRIX/CERT/2026/07/9002", endDate: "" }), file(3), { commit: true })).error).toMatch(/endDate/);
  });

  it("is verified by reference no. and name, in any order or case — a wrong name tells nothing", async () => {
    for (const name of ["Sample Testname", "testname  SAMPLE"]) {
      const ok = await byRef(" crix/cert/2026/07/9001 ", name);
      expect(ok.status).toBe(200);
      expect(ok.body.document).toMatchObject({ result: "genuine", refNo: "CRIX/CERT/2026/07/9001", recipientName: "Sample Testname", verifyCode: "", enrollmentNumber: "••••••1234" });
    }
    const wrongName = await byRef("CRIX/CERT/2026/07/9001", "Sample");
    const noSuch = await byRef("CRIX/CERT/2026/07/9998", "Sample Testname");
    expect(wrongName.status).toBe(404);
    expect(wrongName.body).toEqual(noSuch.body);
    expect((await byRef("CRIX/CERT/2026/07/9001", "")).status).toBe(400);
    expect((await byRef({ a: 1 }, ["x"])).status).toBe(404);
  });

  it("is recognised as the original file, and caught when its record is edited", async () => {
    const send = (b) => request(app).post("/api/documents/verify-file").set("Content-Type", "application/pdf").send(b);
    expect((await send(file(1))).body.document.result).toBe("genuine");
    expect((await send(file(9))).body.match).toBe(false);
    await prisma.issuedDocument.update({ where: { refNo: "CRIX/CERT/2026/07/9001" }, data: { college: "Other" } });
    expect((await byRef("CRIX/CERT/2026/07/9001", "Sample Testname")).body.document.result).toBe("tampered");
    await prisma.issuedDocument.update({ where: { refNo: "CRIX/CERT/2026/07/9001" }, data: { college: "Old College" } });
  });

  it("keeps only its original PDF, and stays out of the new numbering", async () => {
    const { id } = await row();
    expect((await asAdmin(request(app).get(`/api/admin/documents/${id}/pdf?variant=unsigned`))).status).toBe(409);
    const zip = await require("jszip").loadAsync((await binary(asAdmin(request(app).post("/api/admin/documents/zip")).send({ ids: [id] }))).body);
    expect(Object.keys(zip.files).filter((n) => n.endsWith(".pdf"))).toEqual(["With signature and stamp/Certificates/Sample Testname - Certificate - CRIX-CERT-2026-07-9001.pdf"]);
    expect((await row()).pdfPlain).toBeNull();
    const seq = async () => (await prisma.counter.findUnique({ where: { name: "document_CERT" } })).seq;
    const before = await seq();
    await docs.catchUpCounter("certificate");
    expect(await seq()).toBe(before);
  });

  it("can be revoked and restored, also next to another one for the same internship", async () => {
    await docs.registerOldDocument(item({ refNo: "CRIX/CERT/2026/07/9002", recipientName: "Other Student" }), file(4), { commit: true });
    for (const refNo of ["CRIX/CERT/2026/07/9001", "CRIX/CERT/2026/07/9002"]) {
      const { id } = await prisma.issuedDocument.findUnique({ where: { refNo } });
      await asAdmin(request(app).post(`/api/admin/documents/${id}/revoke`)).send({ reason: "test" });
      expect((await asAdmin(request(app).post(`/api/admin/documents/${id}/restore`))).status).toBe(200);
    }
  });
});

describe("offer letters have no end date", () => {
  beforeAll(() => prisma.documentTemplate.deleteMany()); // the built-in wording, not a template left by a test above
  const open = (over = {}) => offer({ domain: "Open Ended", ...over }); // offer() sends an end date: it must be ignored
  const bodyOf = async (id) => JSON.parse((await prisma.issuedDocument.findUnique({ where: { id } })).content).body;

  it("gives only the start date, even when an end date is sent, and still verifies", async () => {
    const res = await issue(open({ recipientEmail: "open1@example.com", recipientName: "Open One" }));
    expect(res.status).toBe(201);
    expect(res.body.document).toMatchObject({ endDate: "", durationLabel: "", intact: true });
    const body = await bodyOf(res.body.document._id);
    expect(body).toContain("**Start Date:** 15 December 2026");
    expect(body).not.toMatch(/2027|concluding|Period:|Duration:/);
    const seen = (await request(app).get(`/api/documents/verify/${res.body.document.verifyCode}`)).body.document;
    expect(seen).toMatchObject({ result: "genuine", startDate: "2026-12-15", endDate: "" });
    expect(mailer.sendIssuedDocumentEmail.mock.calls.pop()[0].docs[0].period).toBe("From 15 December 2026");
  });

  it("says who was selected for which position and from when — no duration or pay, even when entered, and no mode unless chosen", async () => {
    const res = await issue(open({ recipientEmail: "open2@example.com", recipientName: "Open Two", position: "AI/ML Intern", durationLabel: "3 Months", stipend: "INR 5,000 per month" }));
    const { title, body } = JSON.parse((await prisma.issuedDocument.findUnique({ where: { id: res.body.document._id } })).content);
    expect(title).toBe("OFFER LETTER");
    expect(body).toContain("you have been selected for the position of **AI/ML Intern** at CRIX Technology, starting from **15 December 2026**. This offer is extended to **Open Two**, a student of **ABC Institute** (Enrollment No. **220090107001**). We");
    expect(body).not.toMatch(/month|hybrid|online|remote|duration|mode:|paid|stipend|compensation|5,000/i);
    expect(body).toContain("## Terms & Conditions:");
    expect(body).toContain("www.crixtechnology.com/terms-of-service");
    // The reader compares the verify page with the paper: it must not show more.
    const seen = async (d) => (await request(app).get(`/api/documents/verify/${d.verifyCode}`)).body.document;
    expect(await seen(res.body.document)).toMatchObject({ result: "genuine", position: "AI/ML Intern", mode: "", durationLabel: "" });
    // A letter whose wording has them (an earlier one, or the admin's own) still shows them.
    await asAdmin(request(app).post("/api/admin/documents/templates")).send({ type: "offer_letter", name: "With details", domains: "Detailed", body: "Dear {name}, {an_internship}." });
    const full = await issue(open({ recipientEmail: "open8@example.com", recipientName: "Open Eight", domain: "Detailed", durationLabel: "3 Months", mode: "Hybrid" }));
    expect(await seen(full.body.document)).toMatchObject({ result: "genuine", mode: "Hybrid", durationLabel: "3 Months" });
  });

  it("without a college or enrollment number the sentence still reads right", async () => {
    const res = await issue(open({ recipientEmail: "open7@example.com", recipientName: "Open Seven", college: "", enrollmentNumber: "" }));
    expect(await bodyOf(res.body.document._id)).toContain("This offer is extended to **Open Seven**. We are confident");
  });

  it("certificates and LORs give the position and dates, also without mode or duration", async () => {
    const res = await issue(open({ type: "certificate", recipientEmail: "open9@example.com", recipientName: "Open Nine", position: "AI/ML Intern" }));
    const cert = await bodyOf(res.body.document._id);
    expect(cert).toContain("has successfully completed an internship as **AI/ML Intern** at CRIX Technology, from **15 December 2026** to **14 March 2027**.");
    expect(cert).toContain("**Period:** 15 December 2026 to 14 March 2027");
    const lor = await bodyOf(res.body.lor._id);
    expect(lor).toContain("who completed an internship as **AI/ML Intern** at CRIX Technology, from **15 December 2026** to **14 March 2027**.");
    for (const body of [cert, lor]) expect(body).not.toMatch(/month|hybrid|online|duration|mode:/i);
    for (const d of [res.body.document, res.body.lor]) {
      const seen = (await request(app).get(`/api/documents/verify/${d.verifyCode}`)).body.document;
      expect(seen).toMatchObject({ result: "genuine", mode: "", durationLabel: "", endDate: "2027-03-14" });
    }
  });

  it("certificates and LORs still need one, also when made from an offer letter", async () => {
    for (const type of ["certificate", "lor"]) expect((await issue(open({ recipientEmail: "open4@example.com", type, endDate: "" }))).body.error).toMatch(/End date/);
    const o = (await issue(open({ recipientEmail: "open5@example.com", recipientName: "Open Five" }))).body.document;
    const cert = (body) => asAdmin(request(app).post(`/api/admin/documents/${o._id}/certificate`)).send({ withLor: false, ...body });
    expect((await cert({})).body.error).toMatch(/End date/);
    expect((await cert({ endDate: "2027-03-14" })).body.document).toMatchObject({ endDate: "2027-03-14", durationLabel: "3 Months" });
  });

  it("an offer letter template can't use {end_date}, and one that needs a duration says so instead of losing a sentence", async () => {
    const save = (b) => asAdmin(request(app).post("/api/admin/documents/templates")).send({ type: "offer_letter", name: "Own wording", domains: "Own Domain", ...b });
    expect((await save({ body: "Until {end_date}." })).body.error).toMatch(/no end date/);
    const t = (await save({ body: "Dear {name}, you join us for {duration}.\n**Duration:** {duration}" })).body.template;
    const own = (over) => issue(open({ recipientEmail: "open6@example.com", recipientName: "Open Six", domain: "Own Domain", ...over }));
    const refused = await own();
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/"Own wording" needs a duration/);
    await asAdmin(request(app).put(`/api/admin/documents/templates/${t._id}`)).send({ type: "offer_letter", name: "Own wording", domains: "Own Domain", body: "Dear {name}, you join us[duration: for {duration}].\n**Duration:** {duration}" });
    expect(await bodyOf((await own()).body.document._id)).toBe("Dear Open Six, you join us.");
  });

  it("a sheet of offer letters needs no End Date column; certificates do", async () => {
    const up = (type) => asAdmin(request(app).post(`/api/admin/documents/bulk?options=${encodeURIComponent(JSON.stringify({ type }))}`))
      .set("Content-Type", "application/octet-stream").send(Buffer.from("Name,Email,Domain,Start Date\r\nSheet Open,so@example.com,Open Ended,15/12/2026"));
    expect((await up("offer_letter")).body).toMatchObject({ ok: true, ready: 1 });
    expect((await up("certificate")).body.error).toMatch(/End Date/);
  });
});

describe("mode: only when the admin chooses one", () => {
  beforeAll(() => prisma.documentTemplate.deleteMany());
  const MODES = ["Online (Remote)", "Offline (On-site)", "Hybrid"];
  const d = (over = {}) => offer({ domain: "Cloud Ops", sendEmail: false, ...over });
  const stored = (id) => prisma.issuedDocument.findUnique({ where: { id } });
  const bodyOf = async (id) => JSON.parse((await stored(id)).content).body;
  const seen = async (doc) => (await request(app).get(`/api/documents/verify/${doc.verifyCode}`)).body.document;
  // The text drawn in a PDF: the issued ones are encrypted, so the same details are drawn without the lock.
  const drawn = async (id) => {
    const { Writer } = docs._test;
    const lines = [];
    const spy = jest.spyOn(Writer.prototype, "writeRuns").mockImplementation((runs) => { lines.push(runs.map((x) => x.text).join("")); });
    try { await docs.buildPdf(await stored(id), { signature: null, stamp: null }); } finally { spy.mockRestore(); }
    return lines.join(" ");
  };
  const n = (() => { let i = 0; return () => { i += 1; return { recipientEmail: `mode${i}@example.com`, recipientName: `Test Person ${"abcdefghijklmnopqrstuvwxyz"[i]}` }; }; })();

  it.each([["offer_letter", MODES[0]], ["certificate", MODES[1]], ["lor", MODES[2]]])("%s: not chosen = not mentioned anywhere; chosen = printed, stored and shown on /verify", async (type, mode) => {
    const none = (await issue(d({ ...n(), type, withLor: false }))).body.document;
    expect(none).toMatchObject({ mode: "", intact: true });
    expect(await bodyOf(none._id)).not.toMatch(/\bmode\b|online|remote|on-site|hybrid/i);
    expect(await drawn(none._id)).not.toMatch(/\bmode\b|online|remote|on-site|hybrid/i);
    expect(await seen(none)).toMatchObject({ result: "genuine", mode: "" });

    const doc = (await issue(d({ ...n(), type, mode, withLor: false }))).body.document;
    expect(doc).toMatchObject({ mode, intact: true });
    const line = type === "lor" ? `The mode of the internship was **${mode}**.` : `**Mode:** ${mode}`;
    expect((await bodyOf(doc._id)).split(line)).toHaveLength(2); // once
    expect(await drawn(doc._id)).toContain(line.replace(/\*\*/g, ""));
    expect(await seen(doc)).toMatchObject({ result: "genuine", mode, durationLabel: "" });
  });

  it("without a mode the wording is what it was before; with one, only the mode is added", async () => {
    const { BUILT_IN, fillTemplate } = require("../src/utils/documentTemplates");
    for (const type of ["offer_letter", "certificate", "lor"]) {
      const { value } = docs.validateInput(d({ type }));
      const old = { ...BUILT_IN[type], body: BUILT_IN[type].body.replace("**Mode:** {mode}\n", "").replace(/\[mode:[^\]]*\]/, "") };
      expect(old.body).not.toMatch(/\{mode/);
      const before = fillTemplate(old, docs.placeholderValues(value)).body;
      expect(fillTemplate(BUILT_IN[type], docs.placeholderValues(value)).body).toBe(before);
      for (const mode of MODES) {
        const after = fillTemplate(BUILT_IN[type], docs.placeholderValues({ ...value, mode })).body;
        expect(after).not.toBe(before);
        expect(after.replace(`**Mode:** ${mode}\n`, "").replace(` The mode of the internship was **${mode}**.`, "")).toBe(before);
      }
    }
  });

  it("refuses a mode that isn't on the list", async () => {
    const res = await issue(d({ ...n(), mode: "Work from moon" }));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Mode must be one of/);
  });

  it("isn't copied from an offer letter or certificate: chosen again for each document", async () => {
    const o = (await issue(d({ ...n(), mode: "Hybrid" }))).body.document;
    const post = (id, what, body) => asAdmin(request(app).post(`/api/admin/documents/${id}/${what}`)).send({ sendEmail: false, ...body });
    const c1 = (await post(o._id, "certificate", { endDate: "2027-03-14" })).body;
    expect([c1.document.mode, c1.lor.mode]).toEqual(["", ""]);
    await asAdmin(request(app).post(`/api/admin/documents/${c1.lor._id}/revoke`)).send({ reason: "test" });
    const lor = (await post(c1.document._id, "lor", { mode: "Offline (On-site)" })).body.document;
    expect(await bodyOf(lor._id)).toContain("**Offline (On-site)**");
    // A certificate and the LOR issued with it both carry the mode chosen for them.
    const both = (await issue(d({ ...n(), type: "certificate", mode: "Hybrid" }))).body;
    expect([both.document.mode, both.lor.mode]).toEqual(["Hybrid", "Hybrid"]);
    expect(await bodyOf(both.lor._id)).toContain("The mode of the internship was **Hybrid**.");
  });

  it("is added to an own template that doesn't mention it; one that needs it says so", async () => {
    const save = (domains, body, type = "offer_letter") => asAdmin(request(app).post("/api/admin/documents/templates")).send({ type, name: domains, domains, body });
    const bodyFor = async (domain, over) => bodyOf((await issue(d({ ...n(), domain, withLor: false, ...over }))).body.document._id);
    await save("Labels", "Hi {domain}.\n## Details\n- **Position:** {position}\n- **Start:** {start_date}\n1. **Conduct:** Be kind.");
    expect(await bodyFor("Labels", { mode: "Hybrid" })).toBe("Hi Labels.\n## Details\n- **Position:** Labels Intern\n- **Start:** 15 December 2026\n- **Mode:** Hybrid\n1. **Conduct:** Be kind.");
    expect(await bodyFor("Labels", {})).not.toMatch(/mode/i);
    await save("Prose", "> You join {domain} on {start_date}.\nBye.");
    expect(await bodyFor("Prose", { mode: "Hybrid" })).toBe("> You join Prose on 15 December 2026. The mode of the internship is **Hybrid**.\nBye.");
    await save("Bare", "Welcome!", "certificate");
    expect(await bodyFor("Bare", { mode: "Hybrid", type: "certificate" })).toBe("Welcome!\n\nThe mode of the internship was **Hybrid**.");
    // Mentioned by the template itself: not added twice, and no gap left without one.
    await save("Own", "For {an_internship}.");
    expect(await bodyFor("Own", { mode: "Hybrid" })).toBe("For a hybrid internship.");
    expect(await bodyFor("Own", {})).toBe("For an internship.");
    await save("Needs", "It is held {mode_word}.");
    const refused = await issue(d({ ...n(), domain: "Needs" }));
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatch(/"Needs" needs a mode/);
  });

  it("the preview follows the chosen mode, and checks it", async () => {
    const { Writer } = docs._test;
    const preview = async (mode) => {
      const lines = [];
      const spy = jest.spyOn(Writer.prototype, "writeRuns").mockImplementation((runs) => { lines.push(runs.map((x) => x.text).join("")); });
      const res = await asAdmin(request(app).post("/api/admin/documents/templates/preview")).send({ type: "offer_letter", body: "You start on {start_date}.", sample: { mode } });
      spy.mockRestore();
      return { status: res.status, text: lines.join(" ") };
    };
    expect((await preview("")).text).not.toMatch(/mode/i);
    expect((await preview("Hybrid")).text).toContain("The mode of the internship is Hybrid.");
    expect((await preview("Elsewhere")).status).toBe(400);
  });

  it("a sheet: its Mode column counts only when chosen, or one mode is used for every row", async () => {
    const up = (lines, options) => asAdmin(request(app).post(`/api/admin/documents/bulk?options=${encodeURIComponent(JSON.stringify({ type: "offer_letter", sendEmail: false, ...options }))}`))
      .set("Content-Type", "application/octet-stream").send(Buffer.from(lines.join("\r\n")));
    const sheet = ["Name,Email,Domain,Start Date,Mode", "Sheet Ma,ma@example.com,Cloud Ops,01/02/2027,Hybrid", "Sheet Mb,mb@example.com,Cloud Ops,01/02/2027,"];
    const modes = async (options) => (await up(sheet, options)).body.rows.map((r) => r.mode);
    expect(await modes({})).toEqual(["", ""]);
    expect(await modes({ mode: "Online (Remote)" })).toEqual(["Online (Remote)", "Online (Remote)"]);
    expect(await modes({ mode: "sheet" })).toEqual(["Hybrid", ""]);
    expect((await up(sheet, { mode: "Nope" })).status).toBe(400);
    expect((await up(sheet.map((l) => l.split(",").slice(0, 4).join(",")), { mode: "sheet" })).body.error).toMatch(/no Mode column/);
    const out = (await up(sheet, { mode: "sheet", commit: true })).body.results;
    expect(await bodyOf(out[0].document._id)).toContain("**Mode:** Hybrid");
    expect(await bodyOf(out[1].document._id)).not.toMatch(/\bmode\b/i);
  });

  it("a document issued earlier, with a mode it never printed, stays as it was", async () => {
    const v = docs.validateInput(d({ ...n(), mode: "Online (Remote)" })).value;
    const { BUILT_IN, fillTemplate } = require("../src/utils/documentTemplates");
    const details = {
      ...v, serial: 90001, refNo: "CRIX/INT/2026/12/90001", verifyCode: docs.generateVerifyCode(), signatoryName: "A", signatoryTitle: "B", templateName: "Built-in offer letter",
      content: JSON.stringify(fillTemplate(BUILT_IN.offer_letter, docs.placeholderValues({ ...v, mode: "" }))),
    };
    const pdf = Buffer.from("%PDF-1.7 earlier");
    const contentHash = docs.sha256(docs.canonicalContent(details));
    const row = await prisma.issuedDocument.create({ data: { ...details, pdf, contentHash, pdfSha256: docs.sha256(pdf), signature: docs.signRecord(contentHash, docs.sha256(pdf)) } });
    expect(await seen(row)).toMatchObject({ result: "genuine", mode: "" });
    expect(await drawn(row.id)).not.toMatch(/\bmode\b/i);
  });
});

describe("signature and stamp images", () => {
  it("keep their own shape: fitted into the space, never stretched", async () => {
    const { jsPDF } = require("jspdf");
    const doc = new jsPDF();
    const { signature, stamp } = await docs.getDocumentSettings();
    for (const [image, w, h] of [[signature, 38, 14.4], [stamp, 26, 26], [stamp, 38, 14.4], [signature, 10, 100]]) {
      const real = doc.getImageProperties(image.data);
      const fit = docs._test.fitImage(doc, image, w, h);
      expect(fit.w / fit.h).toBeCloseTo(real.width / real.height, 5);
      expect(fit.w).toBeLessThanOrEqual(w + 1e-9);
      expect(fit.h).toBeLessThanOrEqual(h + 1e-9);
      expect(Math.max(fit.w / w, fit.h / h)).toBeCloseTo(1, 5); // as large as it can be
    }
  });
});

describe("page breaks", () => {
  it("never leaves a heading alone at the foot of a page, however long the text before it", async () => {
    const { Writer } = docs._test;
    const page = (w) => w.doc.getCurrentPageInfo().pageNumber;
    const { heading, rich } = Writer.prototype;
    let headingPage = 0;
    let checked = 0;
    const apart = [];
    const spies = [
      jest.spyOn(Writer.prototype, "heading").mockImplementation(function (...a) { heading.apply(this, a); headingPage = page(this); }),
      // Short paragraphs never split, so the page after drawing one is the page it starts on.
      jest.spyOn(Writer.prototype, "rich").mockImplementation(function (...a) {
        rich.apply(this, a);
        if (headingPage) { checked += 1; if (page(this) !== headingPage) apart.push(a[0][0].text.slice(0, 30)); headingPage = 0; }
      }),
    ];
    try {
      const { value } = docs.validateInput(offer({ recipientName: "Page Break" }));
      const text = "A paragraph that takes up three lines of the letter, so that it is kept whole and has to move to the next page together with its heading. ".repeat(2);
      const settings = { signature: null, stamp: null };
      for (let filler = 0; filler < 16; filler++) {
        const body = `${"Filler line.\n".repeat(filler)}${Array.from({ length: 12 }, (_, i) => `\n## Heading ${i}\n${text}\n`).join("")}\n## Last\nThe end.`;
        await docs.buildPdf({ ...value, refNo: "CRIX/INT/2026/12/00000", verifyCode: "0000000000", signatoryName: "A", signatoryTitle: "B", content: { title: "", body } }, settings);
      }
    } finally {
      spies.forEach((x) => x.mockRestore());
    }
    expect(checked).toBeGreaterThan(500);
    expect(apart).toEqual([]);
  });
});
