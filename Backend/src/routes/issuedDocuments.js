// Offer letters, certificates and Letters of Recommendation: issued from Admin, checked by anyone.
// The rules (numbering, codes, signature, duplicates, the PDF itself) live in
// utils/issuedDocuments.js.
//
// Admin (requireAdmin):
//   GET    /admin/documents                    list + search (no PDFs)
//   POST   /admin/documents                    issue one
//   POST   /admin/documents/bulk               Excel/CSV: check (commit=false) or issue rows
//   POST   /admin/documents/:id/certificate    certificate (+ LOR) for an offer letter's intern
//   POST   /admin/documents/:id/lor            the LOR for a certificate issued without one
//   POST   /admin/documents/:id/revoke|restore
//   POST   /admin/documents/:id/email          (re)send it to the student, with signature and stamp
//   GET    /admin/documents/:id/pdf            the issued file, exactly as issued
//   POST   /admin/documents/zip                all (or the ticked / filtered) documents in one
//                                              .zip, with and without signature and stamp
//   GET/PUT /admin/documents/settings          signatory, signature and stamp
//   GET/POST /admin/documents/templates, PUT/DELETE …/:id   the wording, per domain
//   POST   /admin/documents/templates/preview  a template filled with sample details
//   PUT/DELETE /admin/documents/settings/:which, POST …/:which/reset
//
// Public (no login, rate limited):
//   GET  /documents/verify/:code      what Crix issued under that code (QR target)
//   POST /documents/verify-ref        the same, by reference no. + the name on it
//   POST /documents/verify-file       is this PDF byte-for-byte an issued file?
const express = require("express");
const rateLimit = require("express-rate-limit");
const { prisma } = require("../db");
const { requireAdmin } = require("../middleware/requireAdmin");
const { readSpreadsheet } = require("../utils/spreadsheet");
const docs = require("../utils/issuedDocuments");
const templates = require("../utils/documentTemplates");

const router = express.Router();

const MAX_SHEET_BYTES = 4 * 1024 * 1024;
const MAX_SHEET_ROWS = 1000;
const MAX_VERIFY_FILE_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_FILES = 3000;
const LIST_LIMIT = 500;

const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: "Too many checks. Please try again in a few minutes." },
});

const text = (v) => (typeof v === "string" ? v : v == null ? "" : String(v)).trim();

// ============================== Admin ==============================

// The list's search box and filters, as a database query (also used by the zip).
function listWhere({ q: rawQ, type, status } = {}) {
  const q = text(rawQ).slice(0, 100);
  const where = {};
  if (docs.TYPES.includes(type)) where.type = type;
  if (["valid", "revoked"].includes(status)) where.status = status;
  if (q) {
    where.OR = [
      { recipientName: { contains: q } },
      { recipientEmail: { contains: q.toLowerCase() } },
      { refNo: { contains: q.toUpperCase() } },
      { domain: { contains: q } },
      { college: { contains: q } },
    ];
    const code = docs.normalizeCode(q);
    if (code) where.OR.push({ verifyCode: code });
  }
  return where;
}

router.get("/admin/documents", requireAdmin, async (req, res, next) => {
  try {
    const where = listWhere(req.query);
    const [rows, counts] = await Promise.all([
      prisma.issuedDocument.findMany({ where, select: docs.ADMIN_SELECT, orderBy: { createdAt: "desc" }, take: LIST_LIMIT }),
      prisma.issuedDocument.groupBy({ by: ["type", "status"], _count: { _all: true } }),
    ]);
    const summary = { offer_letter: 0, certificate: 0, lor: 0, revoked: 0 };
    for (const c of counts) {
      if (c.status === "revoked") summary.revoked += c._count._all;
      else summary[c.type] += c._count._all;
    }
    res.json({ ok: true, documents: rows.map(docs.adminView), summary, limited: rows.length === LIST_LIMIT });
  } catch (e) {
    next(e);
  }
});

// ---- settings: signatory, signature and stamp ----
const imageView = (img) => (img ? `data:image/${img.format === "JPEG" ? "jpeg" : "png"};base64,${img.data}` : null);

async function settingsView() {
  const s = await docs.getDocumentSettings();
  const stored = await prisma.setting.findMany({ where: { key: { in: ["documents.signature", "documents.stamp"] } }, select: { key: true } });
  const custom = new Set(stored.map((r) => r.key));
  return {
    signatoryName: s.signatoryName,
    signatoryTitle: s.signatoryTitle,
    signature: imageView(s.signature),
    stamp: imageView(s.stamp),
    signatureIsOriginal: !custom.has("documents.signature"),
    stampIsOriginal: !custom.has("documents.stamp"),
  };
}

router.get("/admin/documents/settings", requireAdmin, async (req, res, next) => {
  try {
    res.json({ ok: true, settings: await settingsView(), modes: docs.MODES, defaultKeyAreas: docs.DEFAULT_KEY_AREAS });
  } catch (e) {
    next(e);
  }
});

router.put("/admin/documents/settings", requireAdmin, async (req, res, next) => {
  try {
    const r = await docs.saveSignatory(req.body || {});
    if (r.error) return res.status(400).json({ ok: false, error: r.error });
    res.json({ ok: true, settings: await settingsView() });
  } catch (e) {
    next(e);
  }
});

// (app.js gives this path a 1 MB JSON limit: the image is a data URL.)
router.put("/admin/documents/settings/:which", requireAdmin, async (req, res, next) => {
  try {
    const r = await docs.saveImage(req.params.which, (req.body || {}).image);
    if (r.error) return res.status(400).json({ ok: false, error: r.error });
    res.json({ ok: true, settings: await settingsView() });
  } catch (e) {
    next(e);
  }
});

// Remove: new documents are issued without it.
router.delete("/admin/documents/settings/:which", requireAdmin, async (req, res, next) => {
  try {
    const r = await docs.saveImage(req.params.which, null);
    if (r.error) return res.status(400).json({ ok: false, error: r.error });
    res.json({ ok: true, settings: await settingsView() });
  } catch (e) {
    next(e);
  }
});

// Back to the original image that came with the site.
router.post("/admin/documents/settings/:which/reset", requireAdmin, async (req, res, next) => {
  try {
    const r = await docs.resetImage(req.params.which);
    if (r.error) return res.status(400).json({ ok: false, error: r.error });
    res.json({ ok: true, settings: await settingsView() });
  } catch (e) {
    next(e);
  }
});

// ---- templates: the wording of offer letters and certificates ----
router.get("/admin/documents/templates", requireAdmin, async (req, res, next) => {
  try {
    res.json({
      ok: true,
      templates: await templates.listTemplates(),
      builtIn: docs.TYPES.map(templates.builtInView),
      placeholders: templates.PLACEHOLDERS,
    });
  } catch (e) {
    next(e);
  }
});

router.post("/admin/documents/templates/preview", requireAdmin, async (req, res, next) => {
  try {
    const b = req.body || {};
    const r = await docs.previewPdf(b, b.sample);
    if (r.error) return res.status(400).json({ ok: false, error: r.error });
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="Template preview.pdf"', "Cache-Control": "no-store" });
    res.send(r.pdf);
  } catch (e) {
    next(e);
  }
});

router.post("/admin/documents/templates", requireAdmin, async (req, res, next) => {
  try {
    const r = await templates.saveTemplate(req.body || {});
    if (r.error) return res.status(r.status || 400).json({ ok: false, error: r.error });
    res.status(201).json({ ok: true, template: r.template });
  } catch (e) {
    next(e);
  }
});

router.put("/admin/documents/templates/:id", requireAdmin, async (req, res, next) => {
  try {
    const r = await templates.saveTemplate(req.body || {}, req.params.id);
    if (r.error) return res.status(r.status || 400).json({ ok: false, error: r.error });
    res.json({ ok: true, template: r.template });
  } catch (e) {
    next(e);
  }
});

// Documents already issued keep their wording; only new ones are affected.
router.delete("/admin/documents/templates/:id", requireAdmin, async (req, res, next) => {
  try {
    const r = await templates.deleteTemplate(req.params.id);
    if (r.error) return res.status(r.status || 400).json({ ok: false, error: r.error });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

// ---- issue one ----
const FORM_FIELDS = ["type", "templateId", "lorTemplateId", "recipientName", "recipientEmail", "college", "enrollmentNumber", "domain", "position", "mode", "startDate", "endDate", "durationLabel", "issueDate", "stipend", "keyAreas"];
const pick = (body) => Object.fromEntries(FORM_FIELDS.map((k) => [k, typeof body[k] === "string" ? body[k] : ""]));

function sendIssueResult(res, r) {
  if (r.error) {
    return res.status(r.status || 400).json({ ok: false, error: r.error, duplicate: r.duplicate ? { _id: r.duplicate.id, refNo: r.duplicate.refNo } : undefined });
  }
  res.status(201).json({
    ok: true,
    document: docs.adminView(r.document),
    // A certificate's Letter of Recommendation, issued with it (or why it wasn't).
    ...(r.lor ? { lor: docs.adminView(r.lor) } : {}),
    ...(r.lorError ? { lorError: r.lorError } : {}),
  });
}
// withLor: false to issue a certificate without its Letter of Recommendation.
const issueOptions = (req, b, extra = {}) => ({ admin: req.admin, sendEmail: b.sendEmail !== false, withLor: b.withLor !== false, ...extra });

router.post("/admin/documents", requireAdmin, async (req, res, next) => {
  try {
    // sendEmail: false to issue without emailing it (default: emailed).
    sendIssueResult(res, await docs.issueDocument(pick(req.body || {}), issueOptions(req, req.body || {})));
  } catch (e) {
    next(e);
  }
});

// A certificate for the intern of an offer letter: their details are copied,
// the admin can adjust the end date, issue date and key areas. The mode is not
// copied: it is printed only when chosen for this document.
router.post("/admin/documents/:id/certificate", requireAdmin, async (req, res, next) => {
  try {
    const offer = await prisma.issuedDocument.findUnique({ where: { id: req.params.id }, select: docs.ADMIN_SELECT });
    if (!offer || offer.type !== "offer_letter") return res.status(404).json({ ok: false, error: "Offer letter not found." });
    if (offer.status !== "valid") return res.status(409).json({ ok: false, error: "That offer letter is revoked." });
    const b = req.body || {};
    const input = {
      type: "certificate",
      recipientName: offer.recipientName,
      recipientEmail: offer.recipientEmail,
      college: offer.college,
      enrollmentNumber: offer.enrollmentNumber,
      domain: offer.domain,
      position: offer.position,
      mode: text(b.mode),
      startDate: docs.isoDate(offer.startDate),
      endDate: text(b.endDate) || docs.isoDate(offer.endDate),
      durationLabel: text(b.durationLabel) || (text(b.endDate) ? "" : offer.durationLabel),
      issueDate: text(b.issueDate),
      keyAreas: text(b.keyAreas),
      templateId: text(b.templateId),
      lorTemplateId: text(b.lorTemplateId),
    };
    sendIssueResult(res, await docs.issueDocument(input, issueOptions(req, b, { offerLetterId: offer.id })));
  } catch (e) {
    next(e);
  }
});

// The Letter of Recommendation for a certificate that was issued without one.
router.post("/admin/documents/:id/lor", requireAdmin, async (req, res, next) => {
  try {
    const cert = await prisma.issuedDocument.findUnique({ where: { id: req.params.id }, select: docs.ADMIN_SELECT });
    if (!cert || cert.type !== "certificate") return res.status(404).json({ ok: false, error: "Certificate not found." });
    if (cert.status !== "valid") return res.status(409).json({ ok: false, error: "That certificate is revoked." });
    const b = req.body || {};
    const input = {
      type: "lor",
      recipientName: cert.recipientName,
      recipientEmail: cert.recipientEmail,
      college: cert.college,
      enrollmentNumber: cert.enrollmentNumber,
      domain: cert.domain,
      position: cert.position,
      mode: text(b.mode), // not copied from the certificate, as above
      startDate: docs.isoDate(cert.startDate),
      endDate: docs.isoDate(cert.endDate),
      durationLabel: cert.durationLabel,
      issueDate: text(b.issueDate),
      keyAreas: text(b.keyAreas) || cert.keyAreas,
      templateId: text(b.templateId),
    };
    sendIssueResult(res, await docs.issueDocument(input, issueOptions(req, b)));
  } catch (e) {
    next(e);
  }
});

// (Re)send a valid document to its student, with signature and stamp.
router.post("/admin/documents/:id/email", requireAdmin, async (req, res, next) => {
  try {
    const r = await docs.emailDocument(req.params.id);
    const row = await prisma.issuedDocument.findUnique({ where: { id: req.params.id }, select: docs.ADMIN_SELECT });
    if (!row) return res.status(404).json({ ok: false, error: "Document not found." });
    if (!r.sent) return res.status(r.error === "A revoked document isn't emailed." ? 409 : 502).json({ ok: false, error: r.error, document: docs.adminView(row) });
    res.json({ ok: true, document: docs.adminView(row) });
  } catch (e) {
    next(e);
  }
});

router.post("/admin/documents/:id/revoke", requireAdmin, async (req, res, next) => {
  try {
    const reason = text((req.body || {}).reason).slice(0, 255);
    if (!reason) return res.status(400).json({ ok: false, error: "Say why it is being revoked (shown to admins only)." });
    const row = await prisma.issuedDocument.findUnique({ where: { id: req.params.id }, select: { id: true, status: true } });
    if (!row) return res.status(404).json({ ok: false, error: "Document not found." });
    if (row.status === "revoked") return res.status(409).json({ ok: false, error: "It is already revoked." });
    const updated = await prisma.issuedDocument.update({
      where: { id: row.id },
      // Frees the duplicate check, so a corrected one can be issued.
      data: { status: "revoked", revokedAt: new Date(), revokeReason: reason, dedupeKey: null },
      select: docs.ADMIN_SELECT,
    });
    res.json({ ok: true, document: docs.adminView(updated) });
  } catch (e) {
    next(e);
  }
});

router.post("/admin/documents/:id/restore", requireAdmin, async (req, res, next) => {
  try {
    const row = await prisma.issuedDocument.findUnique({ where: { id: req.params.id }, select: docs.ADMIN_SELECT });
    if (!row) return res.status(404).json({ ok: false, error: "Document not found." });
    if (row.status === "valid") return res.status(409).json({ ok: false, error: "It is not revoked." });
    // An old document has no email, which the key is made from: checked by name instead.
    const key = docs.isOld(row) ? null : docs.dedupeKey(row);
    const clash = key
      ? await prisma.issuedDocument.findUnique({ where: { dedupeKey: key }, select: { refNo: true } })
      : await docs.findDuplicate(row);
    if (clash) return res.status(409).json({ ok: false, error: `${clash.refNo} has been issued in its place — revoke that one first.` });
    const updated = await prisma.issuedDocument.update({
      where: { id: row.id },
      data: { status: "valid", revokedAt: null, revokeReason: "", dedupeKey: key },
      select: docs.ADMIN_SELECT,
    });
    res.json({ ok: true, document: docs.adminView(updated) });
  } catch (e) {
    next(e);
  }
});

router.get("/admin/documents/:id/pdf", requireAdmin, async (req, res, next) => {
  try {
    // ?variant=unsigned: the copy without signature and stamp.
    const unsigned = req.query.variant === "unsigned";
    const row = await prisma.issuedDocument.findUnique({ where: { id: req.params.id }, select: { id: true, pdf: !unsigned, type: true, recipientName: true, refNo: true } });
    if (!row) return res.status(404).json({ ok: false, error: "Document not found." });
    const pdf = unsigned ? await docs.ensurePlainPdf(row.id) : Buffer.from(row.pdf);
    if (!pdf) return res.status(409).json({ ok: false, error: "This was issued before the registry: only its original PDF exists." });
    const name = docs.studentFileName(row).replace(/\.pdf$/, unsigned ? " (without signature and stamp).pdf" : ".pdf");
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name.replace(/"/g, "")}"`,
      "Cache-Control": "no-store",
    });
    res.send(pdf);
  } catch (e) {
    next(e);
  }
});

// Every document in one .zip, in both versions, named by the student:
//   With signature and stamp/Offer Letters/Riya Sharma - Offer Letter - CRIX-INT-….pdf
//   Without signature and stamp/Certificates/…
// Body: { ids } for the ones ticked, else { q, type, status } as in the list
// (no filters = all). Revoked documents are left out unless the status filter
// asks for them. Streamed: the files are read from the database a few at a
// time and written straight into the download.
const ZIP_BATCH = 20;
const ZIP_FOLDERS = { signed: "With signature and stamp", unsigned: "Without signature and stamp" };
const typeFolder = (type) => ({ offer_letter: "Offer Letters", certificate: "Certificates", lor: "Letters of Recommendation" }[type]);

router.post("/admin/documents/zip", requireAdmin, async (req, res, next) => {
  let archive;
  try {
    const b = req.body || {};
    const ids = Array.isArray(b.ids) ? b.ids.filter((x) => typeof x === "string").slice(0, MAX_ZIP_FILES) : [];
    const where = ids.length ? { id: { in: ids } } : listWhere(b);
    if (!ids.length && where.status !== "revoked") where.status = "valid";
    const list = await prisma.issuedDocument.findMany({
      where, select: { id: true }, orderBy: [{ recipientName: "asc" }, { type: "asc" }, { refNo: "asc" }] /* offer letter, certificate, LOR */, take: MAX_ZIP_FILES,
    });
    if (!list.length) return res.status(400).json({ ok: false, error: "There are no documents to download." });

    const archiver = require("archiver");
    archive = archiver("zip", { store: true }); // PDFs are already compressed
    const day = new Date().toISOString().slice(0, 10);
    res.set({
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="Crix-letters-and-certificates-${day}.zip"`,
      "Cache-Control": "no-store",
      "X-Document-Count": String(list.length),
    });
    archive.on("error", (e) => { console.error("[documents] zip failed:", e.message); res.destroy(e); });
    archive.pipe(res);
    for (let i = 0; i < list.length; i += ZIP_BATCH) {
      const batch = list.slice(i, i + ZIP_BATCH).map((r) => r.id);
      const found = await prisma.issuedDocument.findMany({
        where: { id: { in: batch } },
        select: { id: true, pdf: true, pdfPlain: true, type: true, recipientName: true, refNo: true },
      });
      // In the list's order (by student name), not the database's.
      const byId = new Map(found.map((r) => [r.id, r]));
      for (const row of batch.map((id) => byId.get(id)).filter(Boolean)) {
        const name = docs.studentFileName(row);
        archive.append(Buffer.from(row.pdf), { name: `${ZIP_FOLDERS.signed}/${typeFolder(row.type)}/${name}` });
        const plain = row.pdfPlain ? Buffer.from(row.pdfPlain) : await docs.ensurePlainPdf(row.id);
        if (plain) archive.append(plain, { name: `${ZIP_FOLDERS.unsigned}/${typeFolder(row.type)}/${name}` });
      }
    }
    await archive.finalize();
  } catch (e) {
    // Once the download has started there is no way to send an error message.
    if (res.headersSent) { console.error("[documents] zip failed:", e.message); res.destroy(e); return; }
    next(e);
  }
});

// ---- bulk from Excel / CSV ----
// Body: the file. Query: options = JSON { type, commit, issueDate, mode, from, to }.
// Columns (any order, header names matched loosely): Name, Email, College,
// Enrollment No., Domain, Position, Start Date, End Date, Duration, Mode,
// Stipend, Key Areas. options.mode: "" = don't mention it (a Mode column is
// ignored), one of docs.MODES for every row, or "sheet" = each row's Mode column.
const COLUMNS = {
  recipientName: ["name", "fullname", "studentname", "candidatename", "internname"],
  recipientEmail: ["email", "emailid", "emailaddress", "mail", "mailid"],
  college: ["college", "collegename", "institute", "institution", "university"],
  enrollmentNumber: ["enrollmentnumber", "enrollmentno", "enrolmentnumber", "enrolmentno", "enrollment", "enrolment", "rollno", "rollnumber", "prn"],
  domain: ["domain", "internshipdomain", "selecteddomain", "track", "stream"],
  position: ["position", "role", "designation"],
  startDate: ["startdate", "internshipstartdate", "from", "fromdate", "start"],
  endDate: ["enddate", "internshipenddate", "to", "todate", "end"],
  durationLabel: ["duration", "internshipduration"],
  mode: ["mode", "internshipmode"],
  stipend: ["stipend", "stipendamount"],
  keyAreas: ["keyareas", "keyareascovered", "areascovered", "skills"],
};
const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const FUZZY = {
  recipientEmail: (h) => h.includes("email"),
  recipientName: (h) => /^(full|student|candidate|your|intern)?name/.test(h),
  college: (h) => /college|institute|university/.test(h),
  enrollmentNumber: (h) => /enrol+ment|rollno/.test(h),
  domain: (h) => h.includes("domain"),
  startDate: (h) => h.includes("start"),
  endDate: (h) => h.includes("end") && !h.includes("enrol"),
};
function columnsOf(header) {
  const h = header.map(norm);
  const cols = {};
  const used = new Set();
  for (const [field, names] of Object.entries(COLUMNS)) {
    const at = h.findIndex((name) => names.includes(name));
    if (at >= 0) { cols[field] = at; used.add(at); }
  }
  for (const [field, looksLike] of Object.entries(FUZZY)) {
    if (cols[field] !== undefined) continue;
    const at = h.findIndex((name, i) => !used.has(i) && looksLike(name));
    if (at >= 0) { cols[field] = at; used.add(at); }
  }
  return cols;
}

const MODE_FROM_SHEET = "sheet";
function parseBulkOptions(raw) {
  let o = {};
  try { o = raw ? JSON.parse(raw) : {}; } catch (e) { return { error: "Bad options." }; }
  if (!docs.TYPES.includes(o.type)) return { error: "Choose offer letters, certificates or Letters of Recommendation." };
  const mode = text(o.mode);
  if (mode && mode !== MODE_FROM_SHEET && !docs.MODES.includes(mode)) return { error: `Mode must be one of: ${docs.MODES.join(", ")}.` };
  const from = Number.isInteger(o.from) && o.from >= 0 ? o.from : 0;
  const to = Number.isInteger(o.to) && o.to > from ? o.to : MAX_SHEET_ROWS;
  return { type: o.type, commit: o.commit === true, issueDate: text(o.issueDate), mode, templateId: text(o.templateId), sendEmail: o.sendEmail !== false, withLor: o.withLor !== false, lorTemplateId: text(o.lorTemplateId), from, to };
}

router.post(
  "/admin/documents/bulk",
  requireAdmin,
  express.raw({ type: () => true, limit: MAX_SHEET_BYTES }),
  async (req, res, next) => {
    try {
      const opts = parseBulkOptions(req.query.options);
      if (opts.error) return res.status(400).json({ ok: false, error: opts.error });
      if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ ok: false, error: "Choose an Excel (.xlsx) or CSV file to upload." });
      let rows;
      try {
        rows = await readSpreadsheet(req.body);
      } catch (e) {
        return res.status(400).json({ ok: false, error: "That file couldn't be read. Upload an Excel (.xlsx) or CSV file." });
      }
      if (rows.length < 2) return res.status(400).json({ ok: false, error: "The sheet needs a header row and at least one student." });
      if (rows.length - 1 > MAX_SHEET_ROWS) return res.status(400).json({ ok: false, error: `Up to ${MAX_SHEET_ROWS} rows at a time.` });
      const cols = columnsOf(rows[0]);
      const needed = ["recipientName", "recipientEmail", "domain", "startDate", ...(opts.type === "offer_letter" ? [] : ["endDate"])];
      const missing = needed.filter((f) => cols[f] === undefined);
      if (missing.length) {
        const names = { recipientName: "Name", recipientEmail: "Email", domain: "Domain", startDate: "Start Date", endDate: "End Date" };
        return res.status(400).json({ ok: false, error: `The sheet has no ${missing.map((m) => names[m]).join(", ")} column.` });
      }

      if (opts.mode !== MODE_FROM_SHEET) delete cols.mode;
      else if (cols.mode === undefined) return res.status(400).json({ ok: false, error: "The sheet has no Mode column. Add one, or choose a mode for everyone." });

      const seen = new Map();
      const checked = [];
      for (const cells of rows.slice(1)) {
        const input = { type: opts.type, issueDate: opts.issueDate, mode: opts.mode === MODE_FROM_SHEET ? "" : opts.mode, templateId: opts.templateId, lorTemplateId: opts.lorTemplateId };
        for (const [field, at] of Object.entries(cols)) {
          const v = cells[at] || "";
          if (v) input[field] = v;
        }
        const { value, errors } = docs.validateInput(input);
        const problems = [...errors];
        if (!errors.length) {
          const key = docs.dedupeKey(value);
          if (seen.has(key)) problems.push(`Same person, domain and start date as row ${seen.get(key)}.`);
          else seen.set(key, cells.line);
          const dup = await docs.findDuplicate(value);
          if (dup) problems.push(`Already issued: ${dup.refNo}.`);
        }
        checked.push({
          line: cells.line,
          input,
          problems,
          preview: {
            name: value.recipientName, email: value.recipientEmail, college: value.college, domain: value.domain,
            startDate: docs.isoDate(value.startDate), endDate: docs.isoDate(value.endDate), durationLabel: value.durationLabel, mode: value.mode,
          },
        });
      }

      if (!opts.commit) {
        return res.json({
          ok: true,
          total: checked.length,
          ready: checked.filter((r) => !r.problems.length).length,
          rows: checked.map(({ line, problems, preview }) => ({ line, problems, ...preview })),
        });
      }

      // Issue this slice's rows that have no problem.
      const results = [];
      for (const r of checked.slice(opts.from, opts.to)) {
        if (r.problems.length) { results.push({ line: r.line, ok: false, error: r.problems.join(" ") }); continue; }
        const out = await docs.issueDocument(r.input, { admin: req.admin, sendEmail: opts.sendEmail, withLor: opts.withLor });
        if (out.error) results.push({ line: r.line, ok: false, error: out.error });
        else results.push({ line: r.line, ok: true, document: docs.adminView(out.document), ...(out.lor ? { lor: docs.adminView(out.lor) } : {}), ...(out.lorError ? { lorError: out.lorError } : {}) });
      }
      res.json({ ok: true, total: checked.length, results });
    } catch (e) {
      next(e);
    }
  },
);

// ============================== Public ==============================

router.get("/documents/verify/:code", verifyLimiter, async (req, res, next) => {
  try {
    const code = docs.normalizeCode(req.params.code);
    if (!code) return res.status(400).json({ ok: false, error: "That isn't a valid verification code. It has 10 letters and digits, like ABCDE-23456." });
    const row = await prisma.issuedDocument.findUnique({ where: { verifyCode: code }, select: docs.ADMIN_SELECT });
    if (!row) return res.status(404).json({ ok: false, result: "not_found", error: "No document was issued with this code. A document carrying it is not genuine." });
    prisma.issuedDocument.update({ where: { id: row.id }, data: { verifyCount: { increment: 1 }, lastVerifiedAt: new Date() } }).catch(() => {});
    res.json({ ok: true, document: docs.verifyView(row) });
  } catch (e) {
    next(e);
  }
});

// By reference no. and the name on it: for documents issued before verification
// codes. POST, so neither ends up in a URL or an access log.
router.post("/documents/verify-ref", verifyLimiter, async (req, res, next) => {
  try {
    const b = req.body || {};
    if (!text(b.refNo) || !text(b.name)) return res.status(400).json({ ok: false, error: "Enter the reference no. and the full name, as printed on the document." });
    const row = await docs.findByRefAndName(text(b.refNo).slice(0, 60), text(b.name).slice(0, 120));
    if (!row) return res.status(404).json({ ok: false, result: "not_found", error: "No document was issued with this reference no. and name. Check that both are typed exactly as printed — if they are, the document is not genuine." });
    prisma.issuedDocument.update({ where: { id: row.id }, data: { verifyCount: { increment: 1 }, lastVerifiedAt: new Date() } }).catch(() => {});
    res.json({ ok: true, document: docs.verifyView(row) });
  } catch (e) {
    next(e);
  }
});

router.post(
  "/documents/verify-file",
  verifyLimiter,
  express.raw({ type: () => true, limit: MAX_VERIFY_FILE_BYTES }),
  async (req, res, next) => {
    try {
      const body = req.body;
      if (!Buffer.isBuffer(body) || !body.length) return res.status(400).json({ ok: false, error: "Choose the PDF to check." });
      if (body.slice(0, 5).toString("latin1") !== "%PDF-") return res.status(400).json({ ok: false, error: "That isn't a PDF file." });
      const hash = docs.sha256(body);
      let row = await prisma.issuedDocument.findUnique({ where: { pdfSha256: hash }, select: docs.ADMIN_SELECT });
      let variant = "";
      if (!row) {
        row = await prisma.issuedDocument.findUnique({ where: { plainSha256: hash }, select: docs.ADMIN_SELECT });
        if (row) variant = "unsigned";
      }
      if (!row) {
        return res.json({
          ok: true,
          match: false,
          message: "This file is not an original issued by Crix Technology. It may have been edited, re-saved or made elsewhere. Check the document with its verification code or QR code instead, or with its reference no. and name.",
        });
      }
      prisma.issuedDocument.update({ where: { id: row.id }, data: { verifyCount: { increment: 1 }, lastVerifiedAt: new Date() } }).catch(() => {});
      res.json({ ok: true, match: true, document: docs.verifyView(row, { variant }) });
    } catch (e) {
      next(e);
    }
  },
);

module.exports = router;
