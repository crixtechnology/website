// Offer letters and completion certificates (Admin → Letters & certificates).
//
// Each document is issued once, here, and stored with the exact PDF that was
// made (prisma/schema.prisma IssuedDocument). How a copy is checked, and how a
// fake or an edited copy is caught:
//
//   Reference no.   CRIX/INT/<yyyy>/<mm>/<serial> (offer letter) or
//                   CRIX/CERT/<yyyy>/<mm>/<serial> (certificate): one running
//                   series per kind, never reset, unique in the database.
//                   Five digits, so they never clash with the four-digit
//                   numbers on letters made with the old Word tool.
//   Verification    a random 10-character code printed on the document and
//   code + QR       inside its QR code (<site>/verify/<code>). The page shows
//                   what Crix actually issued: if the paper says something
//                   else, the paper was changed.
//   File check      the SHA-256 of the issued PDF. Upload a PDF on /verify and
//                   it is only "original" if it is byte-for-byte that file.
//   Signature       an HMAC (server secret) over the printed details and the
//                   file's fingerprint, so a record edited directly in the
//                   database no longer verifies either.
//   No duplicates   one live document per kind + email + domain + start date
//                   (dedupeKey, UNIQUE). Fixing a mistake = revoke, then issue
//                   again; revoking frees the key.
//   PDF lock        the PDF is encrypted with a random owner password nobody
//                   keeps: readers allow viewing and printing, not editing.
//                   Title, author, subject and keywords (reference no. and
//                   code) are set as metadata. Anyone determined can still
//                   rebuild a PDF from scratch — which is exactly what the QR
//                   and the file check catch.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { jsPDF } = require("jspdf");
const QRCode = require("qrcode");
const { prisma } = require("../db");
const { COMPANY } = require("./companyInfo");

const TYPES = ["offer_letter", "certificate"];
const TYPE_LABELS = { offer_letter: "Offer Letter", certificate: "Certificate of Completion" };
const TYPE_CODES = { offer_letter: "INT", certificate: "CERT" };
const MODES = ["Online (Remote)", "Offline (On-site)", "Hybrid"];
const counterName = (type) => `document_${TYPE_CODES[type]}`;

// ---------------------------------------------------------------------------
// Public site address (the QR code and the printed "verify at" line). Not the
// API's CLIENT_ORIGIN: a QR must never point at localhost on a real letter.
function siteUrl() {
  return (process.env.PUBLIC_SITE_URL || "https://www.crixtechnology.com").replace(/\/+$/, "");
}
const verifyUrl = (code) => `${siteUrl()}/verify/${code}`;

// ---------------------------------------------------------------------------
// Settings: who signs, and the signature / stamp images (Admin can change or
// remove each). Stored in the Setting table; with no row yet, the bundled
// images are used. Changing them affects documents issued from then on only —
// an issued PDF never changes.
const SETTINGS_KEY = "documents";
const SIGNATURE_KEY = "documents.signature";
const STAMP_KEY = "documents.stamp";
const DEFAULT_SIGNATORY = { signatoryName: "Shanlin Dudhiya", signatoryTitle: "Project Manager / Director" };
const ASSETS = path.join(__dirname, "..", "assets", "documents");
const MAX_IMAGE_BYTES = 400 * 1024;

function bundledImage(file, format) {
  try {
    return { data: fs.readFileSync(path.join(ASSETS, file)).toString("base64"), format };
  } catch (e) {
    return null;
  }
}

// Accepts a data URL or raw bytes of a PNG / JPEG; returns { data, format } or { error }.
function parseImage(input) {
  let buf;
  if (Buffer.isBuffer(input)) buf = input;
  else if (typeof input === "string") {
    const m = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i.exec(input.trim());
    if (!m) return { error: "Upload a PNG or JPG image." };
    buf = Buffer.from(m[2], "base64");
  } else return { error: "Upload a PNG or JPG image." };
  if (!buf.length) return { error: "That image is empty." };
  if (buf.length > MAX_IMAGE_BYTES) return { error: "That image is too large — keep it under 400 KB." };
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!isPng && !isJpg) return { error: "Upload a PNG or JPG image." };
  const image = { data: buf.toString("base64"), format: isPng ? "PNG" : "JPEG" };
  // Must be one jsPDF can actually draw, or every document issued after it would fail.
  try {
    new jsPDF({ unit: "mm", format: "a4" }).addImage(image.data, image.format, 0, 0, 10, 10);
  } catch (e) {
    return { error: "That image couldn't be read. Save it again as a PNG or JPG and upload that." };
  }
  return image;
}

async function readImageSetting(key, fallbackFile, fallbackFormat, db) {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return bundledImage(fallbackFile, fallbackFormat);
  const v = row.value || {};
  if (v.removed || !v.data) return null;
  return { data: v.data, format: v.format === "JPEG" ? "JPEG" : "PNG" };
}

async function getDocumentSettings(db = prisma) {
  const row = await db.setting.findUnique({ where: { key: SETTINGS_KEY } });
  const stored = (row && row.value) || {};
  return {
    signatoryName: String(stored.signatoryName || DEFAULT_SIGNATORY.signatoryName),
    signatoryTitle: String(stored.signatoryTitle || DEFAULT_SIGNATORY.signatoryTitle),
    signature: await readImageSetting(SIGNATURE_KEY, "signature.jpg", "JPEG", db),
    stamp: await readImageSetting(STAMP_KEY, "seal.png", "PNG", db),
  };
}

async function saveSignatory({ signatoryName, signatoryTitle }) {
  const name = String(signatoryName || "").trim();
  const title = String(signatoryTitle || "").trim();
  if (!name || name.length > 80) return { error: "Enter the signatory's name (up to 80 characters)." };
  if (!title || title.length > 80) return { error: "Enter the signatory's title (up to 80 characters)." };
  const value = { signatoryName: name, signatoryTitle: title };
  await prisma.setting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value }, update: { value } });
  return { ok: true };
}

// which: "signature" | "stamp". image: data URL to set, or null to remove.
async function saveImage(which, image) {
  const key = which === "signature" ? SIGNATURE_KEY : which === "stamp" ? STAMP_KEY : null;
  if (!key) return { error: "Unknown image." };
  let value;
  if (image === null) value = { removed: true };
  else {
    const parsed = parseImage(image);
    if (parsed.error) return parsed;
    value = { data: parsed.data, format: parsed.format };
  }
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return { ok: true };
}

// "Use the original" — drop the stored row, so the bundled image is used again.
async function resetImage(which) {
  const key = which === "signature" ? SIGNATURE_KEY : which === "stamp" ? STAMP_KEY : null;
  if (!key) return { error: "Unknown image." };
  await prisma.setting.deleteMany({ where: { key } });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Dates. Stored as DATE columns (UTC midnight); input and display are calendar
// dates, so nothing here may shift them through a time zone.
function parseDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const s = String(value || "").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  let y, mo, d;
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else {
    // "03 July 2026", "July 3, 2026" — as Excel or a person may write them.
    const t = Date.parse(`${s} UTC`);
    if (Number.isNaN(t)) return null;
    const dt = new Date(t);
    [y, mo, d] = [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
  }
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  if (y < 2020 || y > 2100) return null;
  return date;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const fmtDate = (d) => (d ? `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : "");
const isoDate = (d) => (d ? d.toISOString().slice(0, 10) : "");
function todayIst() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parseDate(parts);
}

// "3 Months" when the dates are whole months apart (end = start + n months - 1 day
// or + n months), otherwise the inclusive number of days: "15 Days".
function suggestDuration(start, end) {
  if (!start || !end || end < start) return "";
  for (let n = 1; n <= 24; n++) {
    const plus = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + n, start.getUTCDate()));
    const diff = Math.round((plus - end) / 86400000);
    if (diff === 0 || diff === 1) return `${n} Month${n === 1 ? "" : "s"}`;
  }
  const days = Math.round((end - start) / 86400000) + 1;
  return `${days} Day${days === 1 ? "" : "s"}`;
}
// "3 Months" -> "3-month", "15 Days" -> "15-day" (for "a 3-month online internship").
function durationAdjective(label) {
  const m = /^(\d+)\s*(day|week|month|year)s?$/i.exec(String(label).trim());
  return m ? `${m[1]}-${m[2].toLowerCase()}` : String(label).trim().toLowerCase();
}
const modeWord = (mode) => (/^offline/i.test(mode) ? "on-site" : /^hybrid/i.test(mode) ? "hybrid" : "online");

// ---------------------------------------------------------------------------
// Codes, keys and the signature.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O, 1/I/L
function generateVerifyCode() {
  let out = "";
  const bytes = crypto.randomBytes(10);
  for (let i = 0; i < 10; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}
// What people type or scan: any case, with or without the dash or the whole URL.
function normalizeCode(input) {
  const s = String(input || "").trim().toUpperCase();
  const tail = s.split("/").filter(Boolean).pop() || "";
  const code = tail.replace(/[^A-Z0-9]/g, "");
  return /^[2-9A-HJKMNP-Z]{10}$/.test(code) ? code : "";
}
const displayCode = (code) => `${code.slice(0, 5)}-${code.slice(5)}`;

function formatRefNo(type, serial, issueDate) {
  const y = issueDate.getUTCFullYear();
  const m = String(issueDate.getUTCMonth() + 1).padStart(2, "0");
  return `CRIX/${TYPE_CODES[type]}/${y}/${m}/${String(serial).padStart(5, "0")}`;
}

const normName = (s) => String(s || "").trim().replace(/\s+/g, " ");
const normKey = (s) => normName(s).toLowerCase();
function dedupeKey({ type, recipientEmail, domain, startDate }) {
  return crypto.createHash("sha256").update([type, normKey(recipientEmail), normKey(domain), isoDate(startDate)].join("|")).digest("hex");
}

// Everything printed on the document, in a fixed order.
function canonicalContent(d) {
  return JSON.stringify([
    d.type, d.refNo, d.verifyCode, normName(d.recipientName), normKey(d.recipientEmail), d.college || "", d.enrollmentNumber || "",
    d.domain, d.position, d.mode, isoDate(d.startDate), isoDate(d.endDate), d.durationLabel, isoDate(d.issueDate),
    d.stipend || "", d.keyAreas || "", d.signatoryName, d.signatoryTitle,
  ]);
}
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

// DOCUMENT_SIGNING_SECRET if set; otherwise derived from JWT_SECRET. Whichever
// is used must not change once documents exist, or they all stop verifying.
function signingKey() {
  const own = process.env.DOCUMENT_SIGNING_SECRET;
  if (own) return own;
  return crypto.createHmac("sha256", process.env.JWT_SECRET || "").update("crix-issued-documents-v1").digest();
}
const signRecord = (contentHash, pdfSha256) => crypto.createHmac("sha256", signingKey()).update(`${contentHash}:${pdfSha256}`).digest("hex");

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ""), "hex");
  const y = Buffer.from(String(b || ""), "hex");
  return x.length === 32 && x.length === y.length && crypto.timingSafeEqual(x, y);
}
// True when the stored row still matches what was signed at issue.
function recordIntact(row) {
  const contentHash = sha256(canonicalContent(row));
  return safeEqualHex(contentHash, row.contentHash) && safeEqualHex(signRecord(row.contentHash, row.pdfSha256), row.signature);
}

// ---------------------------------------------------------------------------
// The PDF.
const PAGE_W = 210;
const PAGE_H = 297;
const M = 22; // text margin
const W = PAGE_W - M * 2;
const BOTTOM = PAGE_H - 35; // above the verification footer
const BODY = 9.8; // body text size (pt)
const C = { navy: [15, 31, 61], teal: [15, 148, 136], text: [30, 41, 59], muted: [100, 116, 139], rule: [15, 31, 61], soft: [240, 249, 248] };

// jsPDF's Helvetica knows Windows-1252 only.
function pdfText(s) {
  return String(s || "")
    .replace(/₹/g, "Rs. ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
}

class Writer {
  constructor(doc, assets) {
    this.doc = doc;
    this.assets = assets;
    this.y = 0;
  }
  color(c) { this.doc.setTextColor(c[0], c[1], c[2]); }
  font(style = "normal", size = BODY) { this.doc.setFont("helvetica", style); this.doc.setFontSize(size); }
  lineH(size = BODY) { return size * 0.3528 * 1.3; }
  ensure(h) {
    if (this.y + h <= BOTTOM) return;
    this.doc.addPage();
    this.frame();
    this.y = 26;
  }
  frame() {
    const d = this.doc;
    d.setDrawColor(...C.navy);
    d.setLineWidth(0.6);
    d.rect(10, 10, PAGE_W - 20, PAGE_H - 20);
    d.setDrawColor(...C.teal);
    d.setLineWidth(0.2);
    d.rect(12, 12, PAGE_W - 24, PAGE_H - 24);
  }
  // segments: [{ text, bold }] — wrapped across segments.
  // A segment that doesn't start with a space continues the previous word
  // ("Development" + ", commencing" keeps the comma against the word).
  rich(segments, { size = BODY, gap = 2.4, x = M, width = W } = {}) {
    const d = this.doc;
    const words = []; // each word: { pieces: [{ text, bold }], space }
    let joinNext = false;
    for (const seg of segments) {
      const parts = pdfText(seg.text).split(/(\s+)/);
      for (const p of parts) {
        if (!p) continue;
        if (/^\s+$/.test(p)) { joinNext = false; continue; }
        const piece = { text: p, bold: !!seg.bold };
        if (joinNext && words.length) words[words.length - 1].pieces.push(piece);
        else words.push({ pieces: [piece] });
        joinNext = true;
      }
    }
    const pieceW = (pc) => { this.font(pc.bold ? "bold" : "normal", size); return d.getTextWidth(pc.text); };
    this.font("normal", size);
    const spaceW = d.getTextWidth(" ");
    const lines = [];
    let line = [];
    let lineW = 0;
    for (const w of words) {
      const ww = w.pieces.reduce((t, pc) => t + pieceW(pc), 0);
      const add = (line.length ? spaceW : 0) + ww;
      if (line.length && lineW + add > width) { lines.push({ words: line, width: lineW }); line = []; lineW = 0; }
      lineW += (line.length ? spaceW : 0) + ww;
      line.push({ ...w, w: ww });
    }
    if (line.length) lines.push({ words: line, width: lineW, last: true });
    const lh = this.lineH(size);
    this.color(C.text);
    // Each line is drawn as a few runs of same-style text (one text call per
    // run), so PDF viewers lay the spaces out themselves; only the start of a
    // run is placed by measurement. Left-aligned: justifying would mean placing
    // every word by hand, which viewers with other font metrics render unevenly.
    lines.forEach((ln) => {
      this.ensure(lh);
      const runs = [];
      ln.words.forEach((w, wi) => {
        w.pieces.forEach((pc, pi) => {
          const last = runs[runs.length - 1];
          const space = wi > 0 && pi === 0 ? " " : "";
          if (last && last.bold === pc.bold) last.text += space + pc.text;
          else {
            if (last) last.text += space;
            runs.push({ bold: pc.bold, text: last ? pc.text : space + pc.text });
          }
        });
      });
      let cx = x;
      for (const r of runs) {
        this.font(r.bold ? "bold" : "normal", size);
        d.text(r.text, cx, this.y);
        cx += d.getTextWidth(r.text);
      }
      this.y += lh;
    });
    this.y += gap;
  }
  heading(text, size = BODY) {
    this.ensure(this.lineH(size) * 2);
    this.font("bold", size);
    this.color(C.navy);
    this.doc.text(pdfText(text), M, this.y);
    this.y += this.lineH(size) + 0.3;
  }
  labelValue(label, value, size = BODY) {
    this.rich([{ text: `${label}: `, bold: true }, { text: value }], { size, gap: 0.2 });
  }
  list(items, { numbered = false, size = BODY } = {}) {
    items.forEach((item, i) => {
      const lh = this.lineH(size);
      this.ensure(lh);
      this.font("normal", size);
      this.color(C.text);
      this.doc.text(numbered ? `${i + 1}.` : "•", M + 2, this.y);
      this.rich([{ text: item }], { size, gap: 0.2, x: M + 8, width: W - 8 });
    });
    this.y += 1.6;
  }
}

function letterhead(w) {
  const d = w.doc;
  w.frame();
  const logo = w.assets.logo;
  if (logo) d.addImage(logo.data, logo.format, (PAGE_W - 40) / 2, 16, 40, 14.5, "logo", "FAST");
  w.font("italic", 10);
  w.color(C.teal);
  d.text("Empowering Future Innovators", PAGE_W / 2, 34.5, { align: "center" });
  w.font("normal", 8.5);
  w.color(C.muted);
  const site = siteUrl().replace(/^https?:\/\//, "");
  d.text(pdfText(`${site}  |  ${COMPANY.email}  |  ${COMPANY.phone}  |  CIN: ${COMPANY.cin}`), PAGE_W / 2, 39, { align: "center" });
  d.setDrawColor(...C.rule);
  d.setLineWidth(0.5);
  d.line(M, 42, PAGE_W - M, 42);
  w.y = 49;
}

function signatureBlock(w, details) {
  const d = w.doc;
  w.ensure(31);
  w.font("normal", BODY);
  w.color(C.text);
  d.text("Sincerely,", M, w.y);
  const top = w.y + 1;
  const { signature, stamp } = w.assets;
  if (signature) d.addImage(signature.data, signature.format, M, top, 34, 12.9, "signature", "FAST");
  if (stamp) d.addImage(stamp.data, stamp.format, M + 52, top - 3, 24, 24, "stamp", "FAST");
  w.y = top + 15;
  d.setDrawColor(...C.muted);
  d.setLineWidth(0.2);
  d.line(M, w.y - 2, M + 48, w.y - 2);
  w.font("bold", BODY);
  w.color(C.navy);
  d.text(pdfText(details.signatoryName), M, w.y + 2.5);
  w.font("italic", 9.5);
  w.color(C.muted);
  d.text(pdfText(details.signatoryTitle), M, w.y + 7);
  w.font("normal", 9.5);
  w.color(C.text);
  d.text("CRIX Technology Pvt. Ltd.", M, w.y + 11.5);
  w.y += 14;
}

// QR + reference no. + code + where to check, at the foot of every page.
function verificationFooter(doc, details, qrDataUrl) {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    const top = PAGE_H - 33;
    doc.setFillColor(...C.soft);
    doc.setDrawColor(...C.teal);
    doc.setLineWidth(0.2);
    doc.roundedRect(M - 4, top, W + 8, 20, 2, 2, "FD");
    doc.addImage(qrDataUrl, "PNG", M - 2, top + 1.5, 17, 17, "qr", "FAST");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...C.navy);
    doc.text(pdfText(`Ref. No.: ${details.refNo}     Verification code: ${displayCode(details.verifyCode)}`), M + 18, top + 6);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...C.muted);
    doc.text(pdfText(`Scan the QR code or visit ${siteUrl().replace(/^https?:\/\//, "")}/verify and enter the code to check this document is genuine.`), M + 18, top + 10.5, { maxWidth: W - 20 });
    doc.text(pdfText("Any document whose details differ from what that page shows has been altered and is not valid."), M + 18, top + 15, { maxWidth: W - 20 });
    if (pages > 1) {
      doc.text(`Page ${p} of ${pages}`, PAGE_W - M, top - 2, { align: "right" });
    }
  }
}

function writeOfferLetter(w, d) {
  const adj = durationAdjective(d.durationLabel);
  const mw = modeWord(d.mode);
  w.font("bold", BODY);
  w.color(C.text);
  w.doc.text(pdfText(`Ref. No.: ${d.refNo}`), M, w.y);
  w.doc.text(pdfText(`Date: ${fmtDate(d.issueDate)}`), PAGE_W - M, w.y, { align: "right" });
  w.y += 7;
  w.heading(`Dear ${normName(d.recipientName)},`);
  w.rich([
    { text: `We are delighted to offer you ${/^[aeiou8]|^11-|^18-/i.test(adj) ? "an" : "a"} ${adj} ${mw} internship at CRIX Technology in the domain of ` },
    { text: d.domain, bold: true },
    { text: ", commencing on " }, { text: fmtDate(d.startDate), bold: true },
    { text: " and concluding on " }, { text: fmtDate(d.endDate), bold: true },
    { text: ". Your application stood out to us, and we are confident that your skills, curiosity, and enthusiasm will make a meaningful contribution to our team." },
  ]);
  w.heading("Internship Details:");
  if (d.college) w.labelValue("College", d.college);
  if (d.enrollmentNumber) w.labelValue("Enrollment No.", d.enrollmentNumber);
  w.labelValue("Position", d.position);
  w.labelValue("Duration", d.durationLabel);
  w.labelValue("Period", `${fmtDate(d.startDate)} to ${fmtDate(d.endDate)}`);
  w.labelValue("Mode", d.mode);
  w.y += 2;
  w.heading("Internship Overview:");
  w.rich([{ text: `${mw === "online" ? "Conducted entirely online, this" : "This"} internship gives you the opportunity to work closely with our experienced mentors on real-world projects. You will apply your knowledge to practical, hands-on tasks while building industry-relevant skills and the professional confidence to take into your career.` }]);
  w.heading("Internship Objectives:");
  w.list([
    "Gain hands-on experience in your assigned domain using relevant tools and frameworks.",
    "Work on real projects and tasks under the guidance of our mentors.",
    "Collaborate with the team to strengthen your problem-solving and technical skills.",
    "Attend training sessions and workshops on industry best practices.",
  ], { numbered: true });
  w.heading("Expectations:");
  w.list([
    "Participate actively and sincerely in all sessions and assigned tasks.",
    "Adhere to the program guidelines, schedules, and code of conduct.",
    "Maintain professionalism, discipline, and a willingness to learn.",
  ]);
  w.heading("Compensation:");
  if (d.stipend) {
    w.rich([{ text: "This internship carries a stipend of " }, { text: d.stipend, bold: true }, { text: ", paid as per company policy. It also offers hands-on experience, exposure to live projects, mentorship from practitioners in your assigned domain, and a Certificate of Completion awarded upon successful completion of the program." }]);
  } else {
    w.rich([{ text: "While this internship is unpaid, it offers significant professional value - hands-on experience, exposure to live projects, mentorship from practitioners in your assigned domain, and a Certificate of Completion awarded upon successful completion of the program." }]);
  }
  w.heading("Confirmation of Acceptance:");
  w.rich([{ text: "To confirm your acceptance, please reply with a signed soft copy of this letter " }, { text: "within 7 days of receipt", bold: true }, { text: ", along with proof of enrolment in an educational institution (if applicable)." }]);
  w.rich([{ text: `We look forward to welcoming you to our team. For any questions, contact us at ${COMPANY.email}.` }], { gap: 4 });
  signatureBlock(w, d);
}

const DEFAULT_KEY_AREAS = [
  "Hands-on work in the assigned domain using industry-standard tools and frameworks.",
  "Building and testing practical projects under the guidance of mentors.",
  "Problem-solving, debugging and following professional development practices.",
  "Collaboration, communication and version control with Git/GitHub.",
];
const keyAreaList = (text) => String(text || "").split(/\r?\n/).map((s) => s.replace(/^[\s•\-*\d.)]+/, "").trim()).filter(Boolean);

function writeCertificate(w, d) {
  const doc = w.doc;
  w.y += 2;
  w.font("bold", 22);
  w.color(C.navy);
  doc.text("CERTIFICATE OF COMPLETION", PAGE_W / 2, w.y + 4, { align: "center" });
  doc.setDrawColor(...C.teal);
  doc.setLineWidth(0.8);
  doc.line(PAGE_W / 2 - 30, w.y + 8, PAGE_W / 2 + 30, w.y + 8);
  w.y += 18;
  w.font("normal", BODY);
  w.color(C.text);
  doc.text(pdfText(`Certificate No.: ${d.refNo}`), M, w.y);
  doc.text(pdfText(`Date: ${fmtDate(d.issueDate)}`), PAGE_W - M, w.y, { align: "right" });
  w.y += 10;
  const adj = durationAdjective(d.durationLabel);
  const segs = [{ text: "This is to certify that " }, { text: normName(d.recipientName), bold: true }];
  if (d.college) segs.push({ text: ", a student of " }, { text: d.college, bold: true });
  if (d.enrollmentNumber) segs.push({ text: ", bearing Enrollment No. " }, { text: d.enrollmentNumber, bold: true });
  segs.push(
    { text: `, has successfully completed ${/^[aeiou8]|^11-|^18-/i.test(adj) ? "an" : "a"} ${adj} ${modeWord(d.mode)} internship at CRIX Technology in the domain of ` },
    { text: d.domain, bold: true }, { text: ", from " }, { text: fmtDate(d.startDate), bold: true }, { text: " to " }, { text: fmtDate(d.endDate), bold: true }, { text: "." },
  );
  w.rich(segs, { size: 11.5, gap: 4 });
  w.heading("Internship Details:");
  w.labelValue("Position", d.position);
  w.labelValue("Duration", d.durationLabel);
  w.labelValue("Mode", d.mode);
  w.labelValue("Period", `${fmtDate(d.startDate)} to ${fmtDate(d.endDate)}`);
  w.y += 3;
  w.heading("Key Areas Covered:");
  const areas = keyAreaList(d.keyAreas);
  w.list(areas.length ? areas : DEFAULT_KEY_AREAS);
  w.rich([{ text: "During the internship, they demonstrated strong dedication, professionalism, discipline, and a keen willingness to learn, consistently meeting program expectations and contributing meaningfully to assigned projects." }]);
  w.rich([{ text: "We congratulate them on this achievement and wish them continued success in their future endeavors." }], { gap: 6 });
  signatureBlock(w, d);
}

async function buildPdf(details, settings) {
  const ownerPassword = crypto.randomBytes(24).toString("base64");
  const doc = new jsPDF({
    unit: "mm",
    format: "a4",
    compress: true,
    encryption: { userPassword: "", ownerPassword, userPermissions: ["print"] },
  });
  const label = TYPE_LABELS[details.type];
  doc.setDocumentProperties({
    title: pdfText(`${label} - ${normName(details.recipientName)} - ${details.refNo}`),
    subject: pdfText(`${label} issued by ${COMPANY.legalName}. Verify at ${verifyUrl(details.verifyCode)}`),
    author: pdfText(COMPANY.legalName),
    keywords: pdfText(`${details.refNo}; ${displayCode(details.verifyCode)}; ${verifyUrl(details.verifyCode)}`),
    creator: "Crix Technology document registry",
  });
  doc.setCreationDate(new Date());
  const assets = {
    logo: bundledImage("logo.png", "PNG"),
    signature: settings.signature,
    stamp: settings.stamp,
  };
  const w = new Writer(doc, assets);
  letterhead(w);
  if (details.type === "offer_letter") writeOfferLetter(w, details);
  else writeCertificate(w, details);
  const qr = await QRCode.toDataURL(verifyUrl(details.verifyCode), { errorCorrectionLevel: "M", margin: 1, width: 240 });
  verificationFooter(doc, details, qr);
  return Buffer.from(doc.output("arraybuffer"));
}

// ---------------------------------------------------------------------------
// Checking what an admin entered (one form or one Excel row).
const LIMITS = { recipientName: 120, recipientEmail: 191, college: 150, enrollmentNumber: 60, domain: 120, position: 150, durationLabel: 40, stipend: 80, keyAreas: 2000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateInput(input = {}) {
  const errors = [];
  const type = String(input.type || "");
  if (!TYPES.includes(type)) errors.push("Choose offer letter or certificate.");
  const v = {
    type,
    recipientName: normName(input.recipientName ?? input.name),
    recipientEmail: String(input.recipientEmail ?? input.email ?? "").trim().toLowerCase(),
    college: normName(input.college),
    enrollmentNumber: normName(input.enrollmentNumber),
    domain: normName(input.domain),
    position: normName(input.position),
    mode: normName(input.mode) || MODES[0],
    stipend: normName(input.stipend),
    keyAreas: String(input.keyAreas || "").trim(),
  };
  if (!v.recipientName) errors.push("Name is missing.");
  else if (!/[A-Za-z]/.test(v.recipientName)) errors.push("Name doesn't look like a name.");
  if (!v.recipientEmail) errors.push("Email is missing.");
  else if (!EMAIL_RE.test(v.recipientEmail)) errors.push("Email isn't valid.");
  if (!v.domain) errors.push("Domain is missing.");
  if (!v.position && v.domain) v.position = `${v.domain} Intern`;
  if (!MODES.includes(v.mode)) errors.push(`Mode must be one of: ${MODES.join(", ")}.`);
  v.startDate = parseDate(input.startDate);
  v.endDate = parseDate(input.endDate);
  v.issueDate = input.issueDate ? parseDate(input.issueDate) : todayIst();
  if (!v.startDate) errors.push("Start date is missing or not a date.");
  if (!v.endDate) errors.push("End date is missing or not a date.");
  if (input.issueDate && !v.issueDate) errors.push("Issue date is not a date.");
  if (v.startDate && v.endDate && v.endDate < v.startDate) errors.push("End date is before the start date.");
  v.durationLabel = normName(input.durationLabel) || suggestDuration(v.startDate, v.endDate);
  for (const [k, max] of Object.entries(LIMITS)) {
    if (v[k] && v[k].length > max) errors.push(`${k === "recipientName" ? "Name" : k} is too long (up to ${max} characters).`);
  }
  if (type === "offer_letter") v.keyAreas = "";
  if (type === "certificate") v.stipend = "";
  return { value: v, errors };
}

// A live document of the same kind for the same person, domain and start date —
// by email (the dedupe key), or by the same name (a second email for one person).
async function findDuplicate(v, db = prisma) {
  const key = dedupeKey(v);
  const byKey = await db.issuedDocument.findUnique({ where: { dedupeKey: key }, select: { id: true, refNo: true, recipientName: true, recipientEmail: true } });
  if (byKey) return byKey;
  const sameDay = await db.issuedDocument.findMany({
    where: { type: v.type, status: "valid", startDate: v.startDate },
    select: { id: true, refNo: true, recipientName: true, recipientEmail: true, domain: true },
  });
  return sameDay.find((r) => normKey(r.recipientName) === normKey(v.recipientName) && normKey(r.domain) === normKey(v.domain)) || null;
}

// Issues one document: number, code, PDF, signature, row — all or nothing.
// Returns { document } or { error, status, duplicate }.
async function issueDocument(input, { admin, offerLetterId = null } = {}) {
  const { value: v, errors } = validateInput(input);
  if (errors.length) return { error: errors.join(" "), status: 400 };
  const dup = await findDuplicate(v);
  if (dup) {
    return {
      status: 409,
      duplicate: dup,
      error: `Already issued: ${dup.refNo} to ${dup.recipientName} (${dup.recipientEmail}). Revoke that one first if it needs replacing.`,
    };
  }
  const settings = await getDocumentSettings();
  const user = await prisma.user.findUnique({ where: { email: v.recipientEmail }, select: { id: true } });
  const name = counterName(v.type);
  // Outside the transaction: creating the row inside one would deadlock two
  // documents numbered at the same moment (see utils/receiptNumber.js).
  await prisma.$executeRaw`INSERT IGNORE INTO counters (name, seq) VALUES (${name}, 0)`;

  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const [counter] = await tx.$queryRaw`SELECT seq FROM counters WHERE name = ${name} FOR UPDATE`;
        const serial = Number(counter.seq) + 1;
        await tx.$executeRaw`UPDATE counters SET seq = ${serial} WHERE name = ${name}`;
        const details = {
          ...v,
          serial,
          refNo: formatRefNo(v.type, serial, v.issueDate),
          verifyCode: generateVerifyCode(),
          signatoryName: settings.signatoryName,
          signatoryTitle: settings.signatoryTitle,
        };
        const pdf = await buildPdf(details, settings);
        const pdfSha256 = sha256(pdf);
        const contentHash = sha256(canonicalContent(details));
        return tx.issuedDocument.create({
          data: {
            ...details,
            userId: user ? user.id : null,
            offerLetterId,
            dedupeKey: dedupeKey(details),
            contentHash,
            pdfSha256,
            signature: signRecord(contentHash, pdfSha256),
            pdf,
            issuedById: admin ? admin.sub : null,
            issuedByEmail: admin ? String(admin.email || "") : "",
          },
          select: ADMIN_SELECT,
        });
      }, { timeout: 30000 });
      return { document: created };
    } catch (e) {
      if (e && e.code === "P2002") {
        const target = String((e.meta && e.meta.target) || "");
        if (/dedupeKey/.test(target)) {
          const again = await findDuplicate(v);
          return { status: 409, duplicate: again, error: again ? `Already issued: ${again.refNo}.` : "That document was just issued." };
        }
        // refNo (counter behind) or the one-in-a-trillion code clash: move on and retry.
        if (/refNo/.test(target)) await catchUpCounter(v.type);
        continue;
      }
      if (e && (e.code === "P2034" || /1213|Deadlock/i.test(String(e.message)))) continue;
      throw e;
    }
  }
  return { error: "Could not number the document — please try again.", status: 503 };
}

async function catchUpCounter(type) {
  const [row] = await prisma.$queryRaw`SELECT COALESCE(MAX(serial), 0) AS top FROM issued_documents WHERE type = ${type}`;
  await prisma.$executeRaw`UPDATE counters SET seq = GREATEST(seq, ${Number(row.top) || 0}) WHERE name = ${counterName(type)}`;
}

// ---------------------------------------------------------------------------
// What each audience sees.
const ADMIN_SELECT = {
  id: true, type: true, refNo: true, serial: true, verifyCode: true, recipientName: true, recipientEmail: true, userId: true,
  college: true, enrollmentNumber: true, domain: true, position: true, mode: true, startDate: true, endDate: true,
  durationLabel: true, issueDate: true, stipend: true, keyAreas: true, signatoryName: true, signatoryTitle: true,
  offerLetterId: true, contentHash: true, pdfSha256: true, signature: true, status: true, revokedAt: true, revokeReason: true,
  issuedByEmail: true, emailedAt: true, verifyCount: true, lastVerifiedAt: true, createdAt: true,
};

function adminView(row) {
  return {
    _id: row.id,
    type: row.type,
    typeLabel: TYPE_LABELS[row.type],
    refNo: row.refNo,
    verifyCode: displayCode(row.verifyCode),
    verifyUrl: verifyUrl(row.verifyCode),
    recipientName: row.recipientName,
    recipientEmail: row.recipientEmail,
    hasAccount: !!row.userId,
    college: row.college,
    enrollmentNumber: row.enrollmentNumber,
    domain: row.domain,
    position: row.position,
    mode: row.mode,
    startDate: isoDate(row.startDate),
    endDate: isoDate(row.endDate),
    durationLabel: row.durationLabel,
    issueDate: isoDate(row.issueDate),
    stipend: row.stipend,
    keyAreas: row.keyAreas,
    signatoryName: row.signatoryName,
    signatoryTitle: row.signatoryTitle,
    offerLetterId: row.offerLetterId,
    pdfSha256: row.pdfSha256,
    intact: recordIntact(row),
    status: row.status,
    revokedAt: row.revokedAt,
    revokeReason: row.revokeReason,
    issuedByEmail: row.issuedByEmail,
    emailedAt: row.emailedAt,
    verifyCount: row.verifyCount,
    lastVerifiedAt: row.lastVerifiedAt,
    createdAt: row.createdAt,
  };
}

// The QR / code check: what Crix issued, so a reader can compare it with the paper.
// No email, and the enrollment number only partly.
const maskId = (s) => (!s ? "" : s.length <= 4 ? "••••" : `${"•".repeat(Math.min(6, s.length - 4))}${s.slice(-4)}`);
function verifyView(row) {
  const intact = recordIntact(row);
  return {
    result: !intact ? "tampered" : row.status === "revoked" ? "revoked" : "genuine",
    type: row.type,
    typeLabel: TYPE_LABELS[row.type],
    refNo: row.refNo,
    verifyCode: displayCode(row.verifyCode),
    recipientName: row.recipientName,
    college: row.college,
    enrollmentNumber: maskId(row.enrollmentNumber),
    domain: row.domain,
    position: row.position,
    mode: row.mode,
    startDate: isoDate(row.startDate),
    endDate: isoDate(row.endDate),
    durationLabel: row.durationLabel,
    issueDate: isoDate(row.issueDate),
    signatoryName: row.signatoryName,
    signatoryTitle: row.signatoryTitle,
    issuer: COMPANY.legalName,
    revokedAt: row.status === "revoked" ? row.revokedAt : null,
  };
}

// "My documents" (no login): only name, kind, issue date, reference no.,
// domain and whether it is genuine.
function summaryView(row) {
  const intact = recordIntact(row);
  return {
    type: row.type,
    typeLabel: TYPE_LABELS[row.type],
    recipientName: row.recipientName,
    issueDate: isoDate(row.issueDate),
    refNo: row.refNo,
    domain: row.domain,
    result: !intact ? "tampered" : row.status === "revoked" ? "revoked" : "genuine",
  };
}

const fileName = (row) => `${row.type === "offer_letter" ? "Offer Letter" : "Certificate"} - ${normName(row.recipientName).replace(/[^A-Za-z0-9 .-]/g, "")} - ${row.refNo.replace(/\//g, "-")}.pdf`;

module.exports = {
  TYPES, TYPE_LABELS, MODES, DEFAULT_KEY_AREAS,
  ADMIN_SELECT,
  siteUrl, verifyUrl,
  getDocumentSettings, saveSignatory, saveImage, resetImage, parseImage,
  parseDate, fmtDate, isoDate, suggestDuration, durationAdjective,
  generateVerifyCode, normalizeCode, displayCode, formatRefNo, dedupeKey,
  canonicalContent, sha256, signRecord, recordIntact,
  buildPdf, validateInput, findDuplicate, issueDocument, catchUpCounter,
  adminView, verifyView, summaryView, fileName,
};
