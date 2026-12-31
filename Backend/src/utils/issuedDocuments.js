// Offer letters and completion certificates (Admin → Letters & certificates).
//
// Each document is issued once, here, and stored with the exact PDF that was
// made (prisma/schema.prisma IssuedDocument). How a copy is checked, and how a
// fake or an edited copy is caught:
//
//   Reference no.   CRIX/INT/<yyyy>/<mm>/<serial> (offer letter) or
//                   CRIX/CERT/<yyyy>/<mm>/<serial> (certificate) or
//                   CRIX/LOR/<yyyy>/<mm>/<serial> (Letter of Recommendation): one running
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
const templates = require("./documentTemplates");

const TYPES = ["offer_letter", "certificate", "lor"];
const TYPE_LABELS = { offer_letter: "Offer Letter", certificate: "Certificate of Completion", lor: "Letter of Recommendation" };
const TYPE_CODES = { offer_letter: "INT", certificate: "CERT", lor: "LOR" };
// In file names and the zip's folders.
const KIND_FILE = { offer_letter: "Offer Letter", certificate: "Certificate", lor: "Letter of Recommendation" };
// Printed only when the admin chooses one; "" = the document doesn't mention it.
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
const modeWord = (mode) => (!mode ? "" : /^offline/i.test(mode) ? "on-site" : /^hybrid/i.test(mode) ? "hybrid" : "online");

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
    // The issued wording; left out for documents issued before templates existed.
    ...(d.content ? [d.templateName || "", d.content] : []),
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
// The copy without signature and stamp is signed on its own (it can be made after the record).
const signPlain = (contentHash, plainSha256) => crypto.createHmac("sha256", signingKey()).update(`plain:${contentHash}:${plainSha256}`).digest("hex");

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
function plainIntact(row) {
  return !!row.plainSha256 && recordIntact(row) && safeEqualHex(signPlain(row.contentHash, row.plainSha256), row.plainSignature);
}

// ---------------------------------------------------------------------------
// The PDF.
// A4, laid out to print safely: printers can't print the outer ~5 mm of a
// sheet and "fit to page" scaling shrinks the edges further, so nothing here
// comes closer than 12 mm to any edge (the border), text keeps 24 mm, and the
// verification box at the foot of each page ends 18 mm above the bottom edge.
// The text is spaced for reading, not squeezed onto one page: when it runs
// over, it continues on a second page with its own header and footer, and a
// heading, a list item, the start of a paragraph or the signature is never
// left split across the break.
const PAGE_W = 210;
const PAGE_H = 297;
const EDGE = 12; // outer border, from the paper's edge
const M = 24; // text margin
const W = PAGE_W - M * 2;
const FOOT_H = 22; // the verification box
const FOOT_TOP = PAGE_H - 18 - FOOT_H; // its top edge
const BOTTOM = FOOT_TOP - 7; // text stops here
const CONT_TOP = 36; // where text starts on a continuation page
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
  constructor(doc, assets, details) {
    this.doc = doc;
    this.assets = assets;
    this.details = details;
    this.y = 0;
  }
  color(c) { this.doc.setTextColor(c[0], c[1], c[2]); }
  font(style = "normal", size = S.body) { this.doc.setFont("helvetica", style); this.doc.setFontSize(size); }
  lineH(size = S.body) { return size * 0.3528 * S.lf; }
  // Starts a new page unless `h` mm still fit above the footer.
  ensure(h) {
    if (this.y + h <= BOTTOM) return;
    this.doc.addPage();
    this.frame();
    this.continuationHeader();
    this.y = CONT_TOP;
  }
  frame() {
    const d = this.doc;
    d.setDrawColor(...C.navy);
    d.setLineWidth(0.6);
    d.rect(EDGE, EDGE, PAGE_W - EDGE * 2, PAGE_H - EDGE * 2);
    d.setDrawColor(...C.teal);
    d.setLineWidth(0.2);
    d.rect(EDGE + 2, EDGE + 2, PAGE_W - (EDGE + 2) * 2, PAGE_H - (EDGE + 2) * 2);
  }
  // Page 2 onwards: who it is from and which document, so a loose page is still identifiable.
  continuationHeader() {
    const d = this.doc;
    this.font("bold", 9);
    this.color(C.navy);
    d.text("CRIX Technology Pvt. Ltd.", M, 24);
    this.font("normal", 9);
    this.color(C.muted);
    d.text(pdfText(`${TYPE_LABELS[this.details.type]}  |  ${this.details.refNo}  |  continued`), PAGE_W - M, 24, { align: "right" });
    d.setDrawColor(...C.rule);
    d.setLineWidth(0.3);
    d.line(M, 27, PAGE_W - M, 27);
  }
  // One line of mixed regular/bold text as ONE PDF text object: the font is
  // switched inside it and the viewer (or printer) advances past each piece
  // with its own glyph widths. Placing each bold piece at a width measured
  // here instead goes wrong in real viewers — Chrome and Acrobat draw bold
  // Helvetica ~2% wider than jsPDF's tables, which swallowed the space after a
  // long bold name.
  writeRuns(runs, x, y, size, color) {
    const d = this.doc;
    const k = d.internal.scaleFactor;
    const id = (bold) => d.internal.getFont("helvetica", bold ? "bold" : "normal").id;
    const esc = (t) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
    const ops = ["BT", `${(color[0] / 255).toFixed(3)} ${(color[1] / 255).toFixed(3)} ${(color[2] / 255).toFixed(3)} rg`,
      `${(x * k).toFixed(2)} ${((PAGE_H - y) * k).toFixed(2)} Td`];
    for (const r of runs) ops.push(`/${id(r.bold)} ${size} Tf`, `(${esc(r.text)}) Tj`);
    ops.push("ET");
    d.internal.write(ops.join(" "));
  }
  // segments: [{ text, bold }] -> lines of words. A segment that doesn't start
  // with a space continues the previous word ("Development" + ", commencing").
  layout(segments, size, width) {
    const d = this.doc;
    const words = [];
    let joinNext = false;
    for (const seg of segments) {
      for (const p of pdfText(seg.text).split(/(\s+)/)) {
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
      if (line.length && lineW + spaceW + ww > width) { lines.push(line); line = []; lineW = 0; }
      lineW += (line.length ? spaceW : 0) + ww;
      line.push(w);
    }
    if (line.length) lines.push(line);
    return lines;
  }
  // Height a block of text will take (for keeping things together).
  measure(segments, { size = S.body, width = W } = {}) {
    return this.layout(segments, size, width * 0.97).length * this.lineH(size);
  }
  // Left-aligned. A paragraph of up to 3 lines stays
  // whole; a longer one never leaves a single line behind or carries one over.
  // keepWith: mm that must follow on the same page (a closing paragraph keeps the signature).
  rich(segments, { size = S.body, gap = S.gap, x = M, width = W, keepWith = 0 } = {}) {
    const d = this.doc;
    // Wrapped 3% short of the width: bold may come out a little wider than measured.
    const lines = this.layout(segments, size, width * 0.97);
    const lh = this.lineH(size);
    if (keepWith) this.ensure(lines.length * lh + gap + keepWith);
    this.ensure(lines.length <= 3 ? lines.length * lh : 2 * lh);
    lines.forEach((ln, i) => {
      const left = lines.length - i;
      if (left === 2 && this.y + 2 * lh > BOTTOM) this.ensure(2 * lh); // no lone last line
      else this.ensure(lh);
      const runs = [];
      ln.forEach((w, wi) => {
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
      this.writeRuns(runs, x, this.y, size, C.text);
      this.y += lh;
    });
    this.y += gap;
  }
  // A section heading, kept on the same page as at least the first `keep` mm after it.
  heading(text, { size = S.body + 0.5, keep = 0 } = {}) {
    const lh = this.lineH(size);
    this.ensure(lh + Math.max(keep, this.lineH() * 2));
    this.font("bold", size);
    this.color(C.navy);
    this.doc.text(pdfText(text), M, this.y);
    this.y += lh + 0.6;
  }
}

function letterhead(w) {
  const d = w.doc;
  w.frame();
  const logo = w.assets.logo;
  if (logo) d.addImage(logo.data, logo.format, (PAGE_W - 46) / 2, 20, 46, 16.7, "logo", "FAST");
  w.font("italic", 10.5);
  w.color(C.teal);
  d.text("Empowering Future Innovators", PAGE_W / 2, 42, { align: "center" });
  w.font("normal", 8.5);
  w.color(C.muted);
  const site = siteUrl().replace(/^https?:\/\//, "");
  d.text(pdfText(`${site}  |  ${COMPANY.email}  |  ${COMPANY.phone}  |  CIN: ${COMPANY.cin}`), PAGE_W / 2, 47.5, { align: "center" });
  d.setDrawColor(...C.rule);
  d.setLineWidth(0.5);
  d.line(M, 51, PAGE_W - M, 51);
  w.y = 60;
}

// The largest size an uploaded image can have inside a box without being stretched.
function fitImage(doc, image, boxW, boxH) {
  const { width, height } = doc.getImageProperties(image.data);
  const scale = Math.min(boxW / width, boxH / height);
  return { w: width * scale, h: height * scale };
}

// Kept whole: "Sincerely", signature, stamp, name, title, company.
const SIGNATURE_H = 44;
function signatureBlock(w, details) {
  const d = w.doc;
  w.ensure(SIGNATURE_H);
  w.font("normal", S.body);
  w.color(C.text);
  d.text("Sincerely,", M, w.y);
  const top = w.y + 2;
  const { signature, stamp } = w.assets;
  if (signature) {
    const s = fitImage(d, signature, 38, 14.4);
    d.addImage(signature.data, signature.format, M, top + 14.4 - s.h, s.w, s.h, "signature", "FAST"); // stands on the line
  }
  if (stamp) {
    const s = fitImage(d, stamp, 26, 26);
    d.addImage(stamp.data, stamp.format, M + 56 + (26 - s.w) / 2, top - 3 + (26 - s.h) / 2, s.w, s.h, "stamp", "FAST");
  }
  w.y = top + 18;
  d.setDrawColor(...C.muted);
  d.setLineWidth(0.2);
  d.line(M, w.y - 1.5, M + 52, w.y - 1.5);
  w.font("bold", S.body);
  w.color(C.navy);
  d.text(pdfText(details.signatoryName), M, w.y + 3.5);
  w.font("italic", 10);
  w.color(C.muted);
  d.text(pdfText(details.signatoryTitle), M, w.y + 8.5);
  w.font("normal", 10);
  w.color(C.text);
  d.text("CRIX Technology Pvt. Ltd.", M, w.y + 13.5);
  w.y += 18;
}

// QR + reference no. + code + where to check, at the foot of every page,
// inside the print-safe area.
function verificationFooter(doc, details, qrDataUrl) {
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    const top = FOOT_TOP;
    doc.setFillColor(...C.soft);
    doc.setDrawColor(...C.teal);
    doc.setLineWidth(0.2);
    doc.roundedRect(M - 4, top, W + 8, FOOT_H, 2, 2, "FD");
    doc.addImage(qrDataUrl, "PNG", M - 2, top + 2, 18, 18, "qr", "FAST");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...C.navy);
    doc.text(pdfText(`Ref. No.: ${details.refNo}     Verification code: ${displayCode(details.verifyCode)}`), M + 19, top + 6.5);
    if (pages > 1) {
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...C.muted);
      doc.text(`Page ${p} of ${pages}`, PAGE_W - M, top + 6.5, { align: "right" });
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...C.muted);
    doc.text(pdfText(`Scan the QR code or visit ${siteUrl().replace(/^https?:\/\//, "")}/verify and enter the code to check this document is genuine.`), M + 19, top + 11.5, { maxWidth: W - 21 });
    doc.text(pdfText("Any document whose details differ from what that page shows has been altered and is not valid."), M + 19, top + 16, { maxWidth: W - 21 });
  }
}

// The body of a document, from its filled-in template (utils/documentTemplates.js):
//   "## x" heading · "> x" larger paragraph · "- x" / "• x" bullet · "1. x"
//   numbered · "" space · anything else a line; "**x**" bold inside a line.
const toSegments = (text) => String(text).split("**").map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((s) => s.text);

function parseBody(body) {
  const blocks = [];
  for (const raw of String(body || "").split("\n")) {
    const line = raw.trim();
    let m;
    if (!line) { if (blocks.length && blocks[blocks.length - 1].kind !== "gap") blocks.push({ kind: "gap" }); continue; }
    if ((m = /^##\s*(.*)$/.exec(line))) blocks.push({ kind: "heading", text: m[1] });
    else if ((m = /^>\s*(.*)$/.exec(line))) blocks.push({ kind: "lead", text: m[1] });
    else if ((m = /^[-•]\s+(.*)$/.exec(line))) blocks.push({ kind: "bullet", text: m[1] });
    else if ((m = /^(\d{1,2})[.)]\s+(.*)$/.exec(line))) blocks.push({ kind: "num", n: m[1], text: m[2] });
    else blocks.push({ kind: "line", text: line });
  }
  while (blocks.length && blocks[blocks.length - 1].kind === "gap") blocks.pop();
  return blocks;
}

// How much must fit on the page for the block after a heading to start there:
// all of a short one (rich() and the lists never split those), two lines of a
// longer paragraph, and the signature when it is the last. Otherwise the
// heading would be left alone at the foot of the page.
function startHeight(w, blocks, from) {
  const at = blocks.findIndex((b, i) => i >= from && b.kind !== "gap");
  if (at < 0) return 0;
  const b = blocks[at];
  const item = b.kind === "bullet" || b.kind === "num";
  const size = b.kind === "lead" ? S.lead : S.body;
  const full = w.measure(toSegments(b.text), { size, width: item ? W - 9 : W });
  const last = at === blocks.length - 1;
  const need = item || last || full <= 3.01 * w.lineH(size) ? full : 2 * w.lineH(size);
  return need + S.gap + (last ? SIGNATURE_H : 0);
}

function renderBody(w, body) {
  const blocks = parseBody(body);
  const lastText = blocks.length - 1;
  blocks.forEach((b, i) => {
    const prev = blocks[i - 1];
    // The last block keeps the signature on its page.
    const keepWith = i === lastText ? SIGNATURE_H : 0;
    if (b.kind === "gap") { w.y += S.gap; return; }
    if (b.kind === "heading") {
      if (prev && prev.kind !== "gap") w.y += S.gap * 0.5;
      w.heading(b.text.replace(/\*\*/g, ""), { keep: startHeight(w, blocks, i + 1) });
      return;
    }
    if (b.kind === "lead") { w.rich(toSegments(b.text), { size: S.lead, gap: 0.8, keepWith }); return; }
    if (b.kind === "bullet" || b.kind === "num") {
      const segs = toSegments(b.text);
      const h = w.measure(segs, { width: W - 9 });
      w.ensure(h + (keepWith ? keepWith + S.gap : 0));
      w.font("normal", S.body);
      w.color(C.text);
      w.doc.text(b.kind === "num" ? `${b.n}.` : "•", M + 2, w.y);
      w.rich(segs, { gap: 0.6, x: M + 9, width: W - 9 });
      return;
    }
    w.rich(toSegments(b.text), { gap: 0.6, keepWith });
  });
}

// Fixed parts around the body: the reference no. and date (and, for a
// certificate, its title), then the body, then the signature block.
function writeDocument(w, d, content) {
  const doc = w.doc;
  const title = content.title || (d.type === "certificate" ? "CERTIFICATE OF COMPLETION" : d.type === "lor" ? "LETTER OF RECOMMENDATION" : "");
  if (title) {
    const size = d.type === "certificate" ? 22 : 16;
    w.y += 4;
    w.font("bold", size);
    w.color(C.navy);
    doc.text(pdfText(title), PAGE_W / 2, w.y + 4, { align: "center", maxWidth: W });
    doc.setDrawColor(...C.teal);
    doc.setLineWidth(0.8);
    doc.line(PAGE_W / 2 - 30, w.y + 8, PAGE_W / 2 + 30, w.y + 8);
    w.y += d.type === "certificate" ? 20 : 17;
  }
  const certificate = d.type === "certificate";
  w.font(certificate ? "normal" : "bold", S.body);
  w.color(C.text);
  doc.text(pdfText(`${certificate ? "Certificate No." : "Ref. No."}: ${d.refNo}`), M, w.y);
  doc.text(pdfText(`Date: ${fmtDate(d.issueDate)}`), PAGE_W - M, w.y, { align: "right" });
  w.y += S.gap * 2.8;
  renderBody(w, content.body);
  w.y += S.gap * 1.6;
  signatureBlock(w, d);
}

// For template previews: across every page, so a preview can't pass as a document.
function previewMark(doc) {
  for (let p = 1; p <= doc.getNumberOfPages(); p++) {
    doc.setPage(p);
    // See-through, so the text underneath stays readable.
    doc.setGState(new doc.GState({ opacity: 0.18 }));
    doc.setFont("helvetica", "bold");
    doc.setFontSize(44);
    doc.setTextColor(192, 57, 43);
    doc.text("PREVIEW - NOT VALID", PAGE_W / 2, PAGE_H / 2 + 20, { align: "center", angle: 35 });
    doc.setGState(new doc.GState({ opacity: 1 }));
  }
}

// Spacing levels, most comfortable first. A document uses the first level that
// gives it its fewest pages: a letter that only just spills onto a second page
// is set a little tighter to fit on one; one that needs two (or more) pages
// anyway keeps the comfortable spacing. Never smaller than 9.6 pt.
const STYLES = [
  { body: 10.5, lead: 12, lf: 1.5, gap: 3.6 },
  { body: 10.2, lead: 11.6, lf: 1.44, gap: 3.1 },
  { body: 9.9, lead: 11.2, lf: 1.38, gap: 2.6 },
  { body: 9.6, lead: 10.8, lf: 1.32, gap: 2.2 },
];
// The level being laid out. Set and used only inside renderOnce(), which runs
// start to finish without awaiting, so two documents can't mix levels.
let S = STYLES[0];

// `draft`: only to count pages — no images, QR, metadata or encryption, which
// don't move any text but make up most of the time.
function renderOnce(details, settings, content, qr, style, { preview = false, draft = false } = {}) {
  S = style;
  if (draft) {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const w = new Writer(doc, { logo: null, signature: null, stamp: null }, details);
    letterhead(w);
    writeDocument(w, details, content);
    return { pages: doc.getNumberOfPages() };
  }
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
  const assets = { logo: bundledImage("logo.png", "PNG"), signature: settings.signature, stamp: settings.stamp };
  const w = new Writer(doc, assets, details);
  letterhead(w);
  writeDocument(w, details, content);
  verificationFooter(doc, details, qr);
  if (preview) previewMark(doc);
  return { doc, pages: doc.getNumberOfPages() };
}

// details.content: the filled-in template, { title, body } (or its JSON).
async function buildPdf(details, settings, options = {}) {
  const content = typeof details.content === "string" ? JSON.parse(details.content) : details.content;
  const qr = await QRCode.toDataURL(verifyUrl(details.verifyCode), { errorCorrectionLevel: "M", margin: 1, width: 240 });
  // Count the pages at each level with quick drafts, then draw the real PDF once.
  let best = null;
  for (const style of STYLES) {
    const r = renderOnce(details, settings, content, qr, style, { draft: true });
    if (!best || r.pages < best.pages) best = { style, pages: r.pages };
    if (r.pages === 1) break;
  }
  const { doc } = renderOnce(details, settings, content, qr, best.style, options);
  S = STYLES[0];
  return Buffer.from(doc.output("arraybuffer"));
}

// ---------------------------------------------------------------------------
// Checking what an admin entered (one form or one Excel row).
const LIMITS = { recipientName: 120, recipientEmail: 191, college: 150, enrollmentNumber: 60, domain: 120, position: 150, durationLabel: 40, stipend: 80, keyAreas: 2000 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateInput(input = {}) {
  const errors = [];
  const type = String(input.type || "");
  if (!TYPES.includes(type)) errors.push("Choose offer letter, certificate or Letter of Recommendation.");
  const v = {
    type,
    recipientName: normName(input.recipientName ?? input.name),
    recipientEmail: String(input.recipientEmail ?? input.email ?? "").trim().toLowerCase(),
    college: normName(input.college),
    enrollmentNumber: normName(input.enrollmentNumber),
    domain: normName(input.domain),
    position: normName(input.position),
    mode: normName(input.mode), // never assumed: empty = not mentioned
    stipend: normName(input.stipend),
    keyAreas: String(input.keyAreas || "").trim(),
  };
  if (!v.recipientName) errors.push("Name is missing.");
  else if (!/[A-Za-z]/.test(v.recipientName)) errors.push("Name doesn't look like a name.");
  if (!v.recipientEmail) errors.push("Email is missing.");
  else if (!EMAIL_RE.test(v.recipientEmail)) errors.push("Email isn't valid.");
  // Excel turns a long number into 2.3022E+11 and loses its last digits for good.
  if (/^\d(\.\d+)?E\+?\d+$/i.test(v.enrollmentNumber)) errors.push(`Enrollment no. was shortened by Excel to ${v.enrollmentNumber}: format that column as Text and type the number again.`);
  if (!v.domain) errors.push("Domain is missing.");
  if (!v.position && v.domain) v.position = `${v.domain} Intern`;
  if (v.mode && !MODES.includes(v.mode)) errors.push(`Mode must be one of: ${MODES.join(", ")}.`);
  v.startDate = parseDate(input.startDate);
  // An offer letter has no end date; one in an Excel sheet is ignored.
  v.endDate = type === "offer_letter" ? null : parseDate(input.endDate);
  v.issueDate = input.issueDate ? parseDate(input.issueDate) : todayIst();
  if (!v.startDate) errors.push("Start date is missing or not a date.");
  if (!v.endDate && type !== "offer_letter") errors.push("End date is missing or not a date.");
  if (input.issueDate && !v.issueDate) errors.push("Issue date is not a date.");
  if (v.startDate && v.endDate && v.endDate < v.startDate) errors.push("End date is before the start date.");
  v.durationLabel = normName(input.durationLabel) || suggestDuration(v.startDate, v.endDate);
  for (const [k, max] of Object.entries(LIMITS)) {
    if (v[k] && v[k].length > max) errors.push(`${k === "recipientName" ? "Name" : k} is too long (up to ${max} characters).`);
  }
  if (type === "offer_letter") v.keyAreas = "";
  if (type !== "offer_letter") v.stipend = "";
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
// The {placeholder} values of utils/documentTemplates.js for one document.
function placeholderValues(v) {
  const adj = durationAdjective(v.durationLabel);
  const aDuration = adj ? `${/^[aeiou8]|^11-|^18-/i.test(adj) ? "an" : "a"} ${adj}` : "";
  const mode = modeWord(v.mode);
  return {
    name: normName(v.recipientName),
    college: v.college || "",
    enrollment_no: v.enrollmentNumber || "",
    domain: v.domain,
    position: v.position,
    mode: v.mode,
    mode_word: mode,
    duration: v.durationLabel,
    a_duration: aDuration,
    an_internship: [aDuration || (/^[aeiou]/.test(mode || "internship") ? "an" : "a"), mode, "internship"].filter(Boolean).join(" "),
    start_date: fmtDate(v.startDate),
    end_date: fmtDate(v.endDate),
    issue_date: fmtDate(v.issueDate),
    stipend: v.type === "offer_letter" ? v.stipend || "" : "",
    company_email: COMPANY.email,
  };
}

// A template filled in for one document: { content } or { error }. Duration and
// mode are optional: refuse rather than silently lose a sentence of the admin's
// own wording that needs one.
function fillFor(template, v, keyAreas) {
  const values = placeholderValues(v);
  const lost = [];
  const content = templates.fillTemplate(templates.withMode(template, values), values, keyAreas, (line, names) => {
    const what = names.some((n) => n === "duration" || n === "a_duration") ? "duration" : names.some((n) => n === "mode" || n === "mode_word") ? "mode" : "";
    if (what) lost.push({ what, line: line.trim() });
  });
  if (!lost.length) return { content };
  const [{ what, line }] = lost;
  return { error: `The template${template.name ? ` "${template.name}"` : ""} needs a ${what} in: "${line.slice(0, 90)}…". ${what === "mode" ? "Choose a mode" : "Enter the duration"}, or put that part of the template in [${what}: …] so it can be left out.` };
}

// Emails documents to their student — in ONE email when several were issued
// together (a certificate and its Letter of Recommendation) — with the PDFs
// that have the signature and stamp (never the unsigned copies), and records
// how it went on each. Never throws: an email problem must not undo issuing.
// Returns { sent, error }.
async function emailDocuments(ids) {
  const found = await prisma.issuedDocument.findMany({ where: { id: { in: ids } } });
  const rows = ids.map((id) => found.find((r) => r.id === id)).filter(Boolean);
  if (!rows.length) return { sent: false, error: "Document not found." };
  if (rows.some((r) => r.status !== "valid")) return { sent: false, error: "A revoked document isn't emailed." };
  let result;
  try {
    const { sendIssuedDocumentEmail } = require("./mailer");
    result = await sendIssuedDocumentEmail({
      docs: rows.map((row) => ({
        type: row.type,
        recipientName: row.recipientName,
        recipientEmail: row.recipientEmail,
        refNo: row.refNo,
        verifyCode: displayCode(row.verifyCode),
        verifyUrl: verifyUrl(row.verifyCode),
        domain: row.domain,
        position: row.position,
        period: row.endDate ? `${fmtDate(row.startDate)} to ${fmtDate(row.endDate)}` : `From ${fmtDate(row.startDate)}`,
        issueDate: fmtDate(row.issueDate),
      })),
      verifyPageUrl: `${siteUrl()}/verify`,
      files: rows.map((row) => ({ fileName: studentFileName(row), pdfBuffer: Buffer.from(row.pdf) })),
    });
  } catch (e) {
    result = { sent: false, reason: e.message || "The email could not be sent." };
  }
  const error = result && result.sent ? "" : String((result && result.reason) || "The email could not be sent.").slice(0, 255);
  await prisma.issuedDocument.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: error ? { emailError: error } : { emailedAt: new Date(), emailError: "" } });
  if (error) console.error(`[documents] ${rows.map((r) => r.refNo).join(", ")} not emailed: ${error}`);
  return { sent: !error, error };
}
const emailDocument = (id) => emailDocuments([id]);

// sendEmail (default on): email it to the student once issued.
// withLor (certificates, default on): also issue the student's Letter of
// Recommendation, with the same details, and email the two together.
// Returns { document, lor?, lorError? } or { error, status, duplicate }.
async function issueDocument(input, options = {}) {
  const { sendEmail = true, withLor = true } = options;
  const alsoLor = withLor && input.type === "certificate";
  const main = await issueOne(input, { ...options, sendEmail: sendEmail && !alsoLor });
  if (main.error || !alsoLor) return main;
  const lorInput = { ...input, type: "lor", templateId: input.lorTemplateId || "" };
  const lor = await issueOne(lorInput, { admin: options.admin, sendEmail: false });
  const ids = [main.document.id, ...(lor.document ? [lor.document.id] : [])];
  if (sendEmail) await emailDocuments(ids);
  const reread = (id) => prisma.issuedDocument.findUnique({ where: { id }, select: ADMIN_SELECT });
  return {
    document: await reread(main.document.id),
    ...(lor.document ? { lor: await reread(lor.document.id) } : { lorError: lor.error }),
  };
}

async function issueOne(input, { admin, offerLetterId = null, sendEmail = true } = {}) {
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
  const picked = await templates.pickTemplate(v.type, v.domain, input.templateId);
  if (picked.error) return { error: picked.error, status: 400 };
  // An LOR without key areas of its own, whose template isn't one written for
  // this domain, uses the key areas of the domain's certificate template.
  let keyAreas = v.keyAreas;
  if (v.type === "lor" && !keyAreas && !(picked.template.id && picked.template.domains)) {
    const certTpl = (await templates.pickTemplate("certificate", v.domain, "")).template;
    if (certTpl && certTpl.id && certTpl.keyAreas) keyAreas = certTpl.keyAreas;
  }
  const filled = fillFor(picked.template, v, keyAreas);
  if (filled.error) return { error: filled.error, status: 400 };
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
          templateName: picked.template.name,
          content: JSON.stringify(filled.content),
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
      // The copy without signature and stamp, made now so downloads are instant.
      // If it fails it is simply made on the first download instead.
      try {
        await ensurePlainPdf(created.id);
      } catch (e) {
        console.error("[documents] could not make the unsigned copy of", created.refNo, e.message);
      }
      if (sendEmail) {
        await emailDocument(created.id);
        return { document: await prisma.issuedDocument.findUnique({ where: { id: created.id }, select: ADMIN_SELECT }) };
      }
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

// The document without the signature and stamp images — for printing and
// signing by hand. Made from the record's own details and frozen wording (the
// built-in wording for documents issued before templates), stored once, so
// every download is the same file and /verify recognises it. Returns the bytes.
async function ensurePlainPdf(id) {
  const row = await prisma.issuedDocument.findUnique({ where: { id } });
  if (!row) return null;
  if (isOld(row)) return null; // only the original file exists; never redrawn
  if (row.pdfPlain) return Buffer.from(row.pdfPlain);
  const settings = { signature: null, stamp: null };
  const content = row.content
    ? JSON.parse(row.content)
    // (Their mode was stored without being asked for, so it isn't printed.)
    : templates.fillTemplate(templates.BUILT_IN[row.type], placeholderValues({ ...row, mode: "" }), row.keyAreas);
  const pdf = await buildPdf({ ...row, content }, settings);
  const plainSha256 = sha256(pdf);
  // Only the first of two simultaneous requests stores its copy.
  await prisma.issuedDocument.updateMany({
    where: { id, pdfPlain: null },
    data: { pdfPlain: pdf, plainSha256, plainSignature: signPlain(row.contentHash, plainSha256) },
  });
  const saved = await prisma.issuedDocument.findUnique({ where: { id }, select: { pdfPlain: true } });
  return Buffer.from(saved.pdfPlain);
}

// A template (saved or being edited) filled in with sample details, as a PDF
// marked "PREVIEW - NOT VALID". `sample`: optional overrides of the details.
async function previewPdf(templateInput, sample = {}) {
  const t = templates.validateTemplate(templateInput, { requireName: false });
  if (t.error) return { error: t.error };
  const { value: v, errors } = validateInput({
    type: t.value.type,
    recipientName: "Riya Sharma",
    recipientEmail: "riya@example.com",
    college: "ABC Institute of Technology",
    enrollmentNumber: "220090107001",
    domain: "Web Development",
    startDate: "2027-01-01",
    endDate: "2027-03-31",
    durationLabel: "3 Months",
    stipend: "",
    ...Object.fromEntries(Object.entries(sample || {}).filter(([, x]) => typeof x === "string")),
  });
  if (errors.length) return { error: errors.join(" ") };
  const filled = fillFor(t.value, v, v.keyAreas);
  if (filled.error) return { error: filled.error };
  const settings = await getDocumentSettings();
  const details = {
    ...v,
    refNo: formatRefNo(v.type, 0, v.issueDate).replace(/0+$/, "PREVIEW"),
    verifyCode: "0000000000",
    signatoryName: settings.signatoryName,
    signatoryTitle: settings.signatoryTitle,
    content: filled.content,
  };
  return { pdf: await buildPdf(details, settings, { preview: true }) };
}

// ---------------------------------------------------------------------------
// Documents issued before this registry (made with the old Word tool), loaded
// by scripts/importOldDocuments.js. Their reference no. has four digits and no
// verification code, QR code or email address is printed on them, so they are
// checked by reference no. + name, or by uploading the PDF. serial 0 marks
// them: it keeps them out of the new numbering (catchUpCounter).
const OLD_REF = { offer_letter: /^CRIX\/INT\/\d{4}\/\d{2}\/\d{4}$/, certificate: /^CRIX\/CERT\/\d{4}\/\d{2}\/\d{4}$/ };
const isOld = (row) => row.serial === 0;

// item: the details as printed; pdf: the file that was handed out, kept as it is.
// Returns { created } | { existing } | { error }. Without commit nothing is saved.
async function registerOldDocument(item, pdf, { commit = false } = {}) {
  if (!OLD_REF[item.type] || !OLD_REF[item.type].test(String(item.refNo || ""))) return { error: "not an old offer letter or certificate number" };
  if (!Buffer.isBuffer(pdf) || pdf.slice(0, 5).toString("latin1") !== "%PDF-") return { error: "not a PDF" };
  const d = {
    type: item.type,
    refNo: item.refNo,
    recipientName: normName(item.recipientName),
    recipientEmail: "",
    college: normName(item.college),
    enrollmentNumber: normName(item.enrollmentNumber),
    domain: normName(item.domain),
    position: normName(item.position),
    mode: normName(item.mode),
    startDate: parseDate(item.startDate),
    endDate: parseDate(item.endDate),
    durationLabel: normName(item.durationLabel),
    issueDate: parseDate(item.issueDate),
    stipend: "",
    keyAreas: (item.keyAreas || []).map(normName).join("\n"),
    signatoryName: normName(item.signatoryName),
    signatoryTitle: normName(item.signatoryTitle),
  };
  const missing = ["recipientName", "domain", "position", "mode", "startDate", "endDate", "durationLabel", "issueDate", "signatoryName", "signatoryTitle"].filter((k) => !d[k]);
  if (missing.length) return { error: `missing ${missing.join(", ")}` };
  const pdfSha256 = sha256(pdf);
  const existing = await prisma.issuedDocument.findFirst({ where: { OR: [{ refNo: d.refNo }, { pdfSha256 }] }, select: { refNo: true, pdfSha256: true } });
  if (existing) {
    return existing.refNo === d.refNo && existing.pdfSha256 === pdfSha256
      ? { existing: true }
      : { error: `already registered differently (${existing.refNo})` };
  }
  if (!commit) return { created: false };
  // The code isn't on the paper: it only gives the record an address of its own.
  const details = { ...d, verifyCode: generateVerifyCode() };
  const contentHash = sha256(canonicalContent(details));
  await prisma.issuedDocument.create({
    data: {
      ...details, serial: 0, templateName: "Issued before the registry",
      contentHash, pdfSha256, signature: signRecord(contentHash, pdfSha256), pdf,
      createdAt: d.issueDate, // listed by when it was issued, not loaded
    },
    select: { id: true },
  });
  return { created: true };
}

// By reference no. AND the name on the document: numbers run in order, so a
// number alone would let anyone read out every student. The words of the name
// may come in any order or case. null for a wrong number and a wrong name alike.
const nameKey = (s) => normKey(s).split(/[^\p{L}\p{M}\d]+/u).filter(Boolean).sort().join(" ");
async function findByRefAndName(refNo, name) {
  const ref = String(refNo || "").toUpperCase().replace(/\s+/g, "");
  if (!/^CRIX\/(INT|CERT|LOR)\/\d{4}\/\d{2}\/\d{4,9}$/.test(ref) || !nameKey(name)) return null;
  const row = await prisma.issuedDocument.findUnique({ where: { refNo: ref }, select: ADMIN_SELECT });
  return row && nameKey(row.recipientName) === nameKey(name) ? row : null;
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
  offerLetterId: true, templateName: true, content: true, contentHash: true, pdfSha256: true, signature: true,
  plainSha256: true, plainSignature: true, status: true, revokedAt: true, revokeReason: true,
  issuedByEmail: true, emailedAt: true, emailError: true, verifyCount: true, lastVerifiedAt: true, createdAt: true,
};

function adminView(row) {
  return {
    _id: row.id,
    type: row.type,
    typeLabel: TYPE_LABELS[row.type],
    refNo: row.refNo,
    old: isOld(row), // issued before the registry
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
    templateName: row.templateName,
    pdfSha256: row.pdfSha256,
    intact: recordIntact(row),
    status: row.status,
    revokedAt: row.revokedAt,
    revokeReason: row.revokeReason,
    issuedByEmail: row.issuedByEmail,
    emailedAt: row.emailedAt,
    emailError: row.emailError || "",
    verifyCount: row.verifyCount,
    lastVerifiedAt: row.lastVerifiedAt,
    createdAt: row.createdAt,
  };
}

// The QR / code check: what Crix issued, so a reader can compare it with the paper.
// No email, and the enrollment number only partly.
const maskId = (s) => (!s ? "" : s.length <= 4 ? "••••" : `${"•".repeat(Math.min(6, s.length - 4))}${s.slice(-4)}`);
// variant "unsigned": the PDF checked was the copy without signature and stamp.
function verifyView(row, { variant = "" } = {}) {
  // The wording need not print the mode and duration; the reader compares this
  // with the paper, so only show them when the paper has them.
  const body = row.content ? JSON.parse(row.content).body.toLowerCase() : null;
  const printed = (...forms) => body === null || forms.some((f) => f && body.includes(f.toLowerCase()));
  const intact = variant === "unsigned" ? plainIntact(row) : recordIntact(row);
  return {
    result: !intact ? "tampered" : row.status === "revoked" ? "revoked" : "genuine",
    type: row.type,
    typeLabel: TYPE_LABELS[row.type],
    refNo: row.refNo,
    // Not shown for an old document: its paper carries no code to compare with.
    verifyCode: isOld(row) ? "" : displayCode(row.verifyCode),
    recipientName: row.recipientName,
    college: row.college,
    enrollmentNumber: maskId(row.enrollmentNumber),
    domain: row.domain,
    position: row.position,
    mode: printed(row.mode, modeWord(row.mode)) ? row.mode : "",
    startDate: isoDate(row.startDate),
    endDate: isoDate(row.endDate),
    durationLabel: printed(row.durationLabel, durationAdjective(row.durationLabel)) ? row.durationLabel : "",
    issueDate: isoDate(row.issueDate),
    signatoryName: row.signatoryName,
    signatoryTitle: row.signatoryTitle,
    issuer: COMPANY.legalName,
    revokedAt: row.status === "revoked" ? row.revokedAt : null,
    ...(variant ? { variant } : {}),
  };
}

// "Riya Sharma - Offer Letter - CRIX-INT-2026-12-00001.pdf": by the student's name first.
const studentFileName = (row) => `${normName(row.recipientName).replace(/[^A-Za-z0-9 .-]/g, "").trim() || "Student"} - ${KIND_FILE[row.type]} - ${row.refNo.replace(/\//g, "-")}.pdf`;
const fileName = (row) => `${KIND_FILE[row.type]} - ${normName(row.recipientName).replace(/[^A-Za-z0-9 .-]/g, "")} - ${row.refNo.replace(/\//g, "-")}.pdf`;

module.exports = {
  TYPES, TYPE_LABELS, MODES, DEFAULT_KEY_AREAS: templates.DEFAULT_KEY_AREAS, previewPdf, placeholderValues,
  ADMIN_SELECT,
  siteUrl, verifyUrl,
  getDocumentSettings, saveSignatory, saveImage, resetImage, parseImage,
  parseDate, fmtDate, isoDate, suggestDuration, durationAdjective,
  generateVerifyCode, normalizeCode, displayCode, formatRefNo, dedupeKey,
  canonicalContent, sha256, signRecord, recordIntact,
  buildPdf, validateInput, findDuplicate, issueDocument, catchUpCounter,
  adminView, verifyView, fileName, studentFileName, ensurePlainPdf, plainIntact, emailDocument, emailDocuments, KIND_FILE,
  isOld, registerOldDocument, findByRefAndName,
  _test: { Writer, fitImage },
};
