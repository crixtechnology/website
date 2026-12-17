// Reads an uploaded spreadsheet — Excel (.xlsx, first sheet) or CSV — into
// rows of trimmed strings, dropping blank rows. Used by the admin's bulk
// uploads: the question bank (routes/adminCareers.js) and student import
// (routes/adminStudentImport.js).
// A small RFC 4180 reader: quoted fields, "" for a quote, commas and line
// breaks inside quotes. Returns rows of strings.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

async function parseXlsx(buffer) {
  const ExcelJS = require("exceljs"); // lazily: only the uploads and the export need it
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const rows = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells = [];
    for (let c = 1; c <= row.cellCount; c++) {
      const cell = row.getCell(c);
      // A real date cell comes out as YYYY-MM-DD, not as its display text: that
      // text follows the sheet's number format (7/1/2026 — July or January?).
      if (cell.value instanceof Date && !Number.isNaN(cell.value.getTime())) cells.push(cell.value.toISOString().slice(0, 10));
      else cells.push(String(cell.text ?? "").trim());
    }
    cells.line = rowNumber;
    rows.push(cells);
  });
  return rows;
}

// An .xlsx file is a zip archive, which starts with "PK"; anything else is read as CSV.
// Each returned row also carries `line`: its row number in the sheet as the
// admin sees it, so a problem can be reported against the right row even
// when blank rows were skipped.
async function readSpreadsheet(buffer) {
  const rows = buffer[0] === 0x50 && buffer[1] === 0x4b ? await parseXlsx(buffer) : parseCsv(buffer.toString("utf8"));
  const out = [];
  rows.forEach((r, i) => {
    const cells = r.map((c) => String(c ?? "").trim());
    cells.line = r.line || i + 1;
    if (cells.some(Boolean)) out.push(cells);
  });
  return out;
}

module.exports = { parseCsv, parseXlsx, readSpreadsheet };
