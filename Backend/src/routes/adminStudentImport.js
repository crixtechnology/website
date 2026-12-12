// Admin → Import students: an admin uploads an Excel (or CSV) sheet of
// students — name, email, mobile, password, the internship domain they chose
// and, optionally, their education — and each row becomes a student account
// that logs in with that email and password.
//
// Each domain in the sheet is matched to a career role (JobOpening): the role
// holds the domain's aptitude test (its own technical question bank, length
// and cut-off). The student gets a test entry for that one role only, shown on
// their dashboard under My Applications, so a "MERN Stack" student sees only
// the MERN Stack test. A role can stay "closed" so it is never listed on the
// public careers page and is only reached this way.
//
// The admin stays in control of who gets which test:
//   - the upload is checked first (commit=false) and nothing is written: the
//     admin sees each row's problems and how every domain was matched, and can
//     change the match (or choose "no test") before importing;
//   - they choose whether test access starts now or waits for them to give it
//     from Job applicants, where it can also be taken back or given again.
//
// An email that already has an account is never overwritten: its password and
// details stay as they are; only its domain and test are added.
//
// Students can also log in with their mobile number (routes/auth.js), so a new
// account's number must be its own: one already on another account, or used
// twice in the sheet, is reported as a problem.
const express = require("express");
const bcrypt = require("bcryptjs");
const { prisma } = require("../db");
const { requireAdmin } = require("../middleware/requireAdmin");
const { readSpreadsheet } = require("../utils/spreadsheet");
const { isValidEmail, isValidPhone, isValidName } = require("../utils/validators");
const { isDisposableEmail } = require("../utils/disposableEmail");
const { educationData } = require("../utils/accounts");
const { grantTestAccess, STATUS_LABELS } = require("../utils/careers");
const { phoneKey } = require("../utils/phone");

const router = express.Router();

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
// Every new account costs a bcrypt hash (~70 ms), so one upload stays well
// inside a request's time limit.
const MAX_IMPORT_ROWS = 500;
const MAX_DOMAIN_LENGTH = 100;
// A student's application for a role that ended without an offer; a new one can be started.
const CLOSED_STATUSES = ["not_shortlisted", "rejected"];

// The header names each field is recognised by, after lower-casing and
// dropping everything but letters and digits ("Mobile No." -> "mobileno").
const COLUMNS = {
  name: ["name", "fullname", "studentname", "candidatename"],
  email: ["email", "emailid", "emailaddress", "mail", "mailid"],
  phone: ["mobile", "mobileno", "mobilenumber", "phone", "phoneno", "phonenumber", "contact", "contactno", "contactnumber", "whatsapp", "whatsappno", "whatsappnumber"],
  password: ["password", "pass", "pwd"],
  domain: ["domain", "internshipdomain", "selecteddomain", "domainselected", "internship", "track", "stream"],
  college: ["college", "collegename", "institute", "institution", "university"],
  course: ["course", "degree"],
  department: ["department", "branch", "dept"],
  semester: ["semester", "sem"],
  passingYear: ["passingyear", "yearofpassing", "passoutyear", "passout", "graduationyear"],
};

const norm = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function columnsOf(header) {
  const h = header.map(norm);
  const cols = {};
  for (const [field, names] of Object.entries(COLUMNS)) {
    const at = h.findIndex((name) => names.includes(name));
    if (at >= 0) cols[field] = at;
  }
  return cols;
}

// "9876543210", "+91 98765 43210", "919876543210", "+1 (555) 123-4567"... ->
// the site's one format, "<+code> <national digits>" (Admin utils/phone.js).
// A bare 10-digit number is Indian: programs are for India only.
function normalizePhone(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const digits = text.replace(/\D/g, "");
  if (!text.startsWith("+")) {
    if (digits.length === 10) return `+91 ${digits}`;
    if (digits.length === 11 && digits.startsWith("0")) return `+91 ${digits.slice(1)}`;
    if (digits.length === 12 && digits.startsWith("91")) return `+91 ${digits.slice(2)}`;
    return text;
  }
  const spaced = text.match(/^\+(\d{1,4})[\s-]+(.*)$/);
  if (spaced) return `+${spaced[1]} ${spaced[2].replace(/\D/g, "")}`;
  if (digits.startsWith("91") && digits.length === 12) return `+91 ${digits.slice(2)}`;
  return `+${digits}`;
}

// "5", "5th", "Sem 5", "V"? -> "5"; "Graduated", "Passed out" -> "graduated".
function normalizeSemester(raw) {
  const text = String(raw || "").trim().toLowerCase();
  if (!text) return "";
  if (/grad|pass|complete|alumni/.test(text)) return "graduated";
  const n = text.match(/\d+/);
  return n ? String(Number(n[0])) : text;
}

// Which role a domain from the sheet points at: the one whose title, address
// (slug) or group is that domain, or failing that the one role whose title or
// group contains it ("MERN" -> "MERN Stack Aptitude"). Ambiguous: no match,
// the admin picks.
function matchOpening(key, openings) {
  if (!key) return null;
  const exact = openings.filter((o) => norm(o.title) === key || norm(o.slug) === key || (o.group && norm(o.group) === key));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = openings.filter((o) => norm(o.title).includes(key) || (o.group && norm(o.group).includes(key)));
  return partial.length === 1 ? partial[0] : null;
}

function parseOptions(raw) {
  let o = {};
  if (typeof raw === "string" && raw) {
    try {
      o = JSON.parse(raw);
    } catch (e) {
      return { error: "The import settings couldn't be read. Reload the page and try again." };
    }
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { error: "The import settings couldn't be read." };
  const domains = o.domains && typeof o.domains === "object" && !Array.isArray(o.domains) ? o.domains : {};
  for (const v of Object.values(domains)) {
    if (typeof v !== "string") return { error: "Each domain must be matched to a role, or to no test." };
  }
  return {
    commit: o.commit === true,
    // Both default on: access starts at once, and a password someone else typed into a sheet gets replaced.
    grantNow: o.grantNow !== false,
    mustChangePassword: o.mustChangePassword !== false,
    domains,
  };
}

// Checks every row against the sheet itself and the database. Nothing is
// written. Returns { error } for a sheet that can't be used at all.
async function analyse(rows, options) {
  if (rows.length < 2) return { error: "The file needs a header row and at least one student." };
  if (rows.length - 1 > MAX_IMPORT_ROWS) return { error: `Upload at most ${MAX_IMPORT_ROWS} students at a time — split the sheet into smaller files.` };
  const cols = columnsOf(rows[0]);
  if (cols.email === undefined) return { error: "The header row needs an email column (and name, password, mobile and domain)." };

  const cell = (r, field) => (cols[field] === undefined ? "" : String(r[cols[field]] ?? "").trim());
  const emails = rows.slice(1).map((r) => cell(r, "email").toLowerCase()).filter(Boolean);
  const [accounts, openings] = await Promise.all([
    prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true, email: true, role: true, signupPending: true, name: true } }),
    prisma.jobOpening.findMany({ select: { id: true, title: true, slug: true, group: true, status: true, audience: true, techCategory: true }, orderBy: [{ status: "asc" }, { order: "asc" }, { title: "asc" }] }),
  ]);
  const accountByEmail = new Map(accounts.map((a) => [a.email, a]));
  // Who already holds each mobile number (finished accounts only).
  const phoneOwners = new Map();
  for (const u of await prisma.user.findMany({ where: { signupPending: false, phone: { not: "" } }, select: { email: true, phone: true } })) {
    const key = phoneKey(u.phone);
    if (key && !phoneOwners.has(key)) phoneOwners.set(key, u.email);
  }
  const phonesSeen = new Map();
  const openingById = new Map(openings.map((o) => [o.id, o]));

  // The admin's choice for a domain must still be a role that exists.
  for (const id of Object.values(options.domains)) {
    if (id && !openingById.has(id)) return { error: "One of the chosen roles no longer exists. Reload the page and check the domains again." };
  }

  const seen = new Map();
  const domains = new Map();
  const students = rows.slice(1).map((r) => {
    const s = {
      row: r.line,
      name: cell(r, "name").replace(/\s+/g, " "),
      email: cell(r, "email").toLowerCase(),
      phone: normalizePhone(cell(r, "phone")),
      password: cols.password === undefined ? "" : String(r[cols.password] ?? ""),
      domain: cell(r, "domain").replace(/\s+/g, " "),
      problems: [],
    };
    s.domainKey = norm(s.domain);
    const fail = (msg) => s.problems.push(msg);

    if (!s.email) fail("Email is empty");
    else if (!isValidEmail(s.email) || s.email.length > 254) fail("Email isn't a valid address");
    else if (seen.has(s.email)) fail(`Same email as row ${seen.get(s.email)}`);
    else seen.set(s.email, s.row);

    if (s.domain.length > MAX_DOMAIN_LENGTH) fail(`Domain is longer than ${MAX_DOMAIN_LENGTH} characters`);

    const account = accountByEmail.get(s.email);
    if (account && account.role === "admin") fail("This email belongs to an admin account");
    // A sign-up never finished (its emailed code never entered) isn't an
    // account yet: the import sets it up like a new one.
    s.existing = !!(account && !account.signupPending);
    s.accountId = account ? account.id : null;

    if (!s.existing) {
      if (!s.name) fail("Name is empty");
      else if (!isValidName(s.name)) fail("Name should be 2–60 letters (spaces, dots, hyphens and apostrophes are fine)");
      if (s.email && isDisposableEmail(s.email)) fail("Temporary/disposable email addresses aren't allowed");
      if (s.phone && !isValidPhone(s.phone)) fail("Mobile number isn't valid");
      else if (s.phone) {
        const key = phoneKey(s.phone);
        const owner = phoneOwners.get(key);
        if (owner && owner !== s.email) fail(`Mobile number is already on another account (${owner})`);
        else if (phonesSeen.has(key)) fail(`Same mobile number as row ${phonesSeen.get(key)}`);
        else phonesSeen.set(key, s.row);
      }
      if (!s.password) fail("Password is empty");
      else if (s.password.length < 8) fail("Password must be at least 8 characters");
      else if (s.password.length > 72) fail("Password must be at most 72 characters");
      const edu = educationData({
        ...(cols.college !== undefined ? { college: cell(r, "college") } : {}),
        ...(cols.course !== undefined ? { course: cell(r, "course") } : {}),
        ...(cols.department !== undefined ? { department: cell(r, "department") } : {}),
        ...(cols.semester !== undefined ? { semester: normalizeSemester(cell(r, "semester")) } : {}),
        ...(cols.passingYear !== undefined && cell(r, "passingYear") ? { passingYear: cell(r, "passingYear").replace(/\D/g, "") } : {}),
      });
      if (edu.error) fail(edu.error.replace(/^Choose your semester\.$/, "Semester should be 1–10 or Graduated").replace(/^Enter the year of passing/, "Year of passing should be a year"));
      else s.education = edu.data;
    }

    if (s.domainKey && !s.problems.length) {
      if (!domains.has(s.domainKey)) domains.set(s.domainKey, { key: s.domainKey, label: s.domain, count: 0 });
      domains.get(s.domainKey).count += 1;
    }
    return s;
  });

  // Each domain's role: the admin's choice when they made one, else the best match.
  for (const d of domains.values()) {
    const chosen = Object.prototype.hasOwnProperty.call(options.domains, d.key);
    const opening = chosen ? (options.domains[d.key] ? openingById.get(options.domains[d.key]) : null) : matchOpening(d.key, openings);
    d.openingId = opening ? opening.id : "";
    d.openingTitle = opening ? opening.title : "";
    d.auto = !chosen;
  }
  for (const s of students) {
    const d = s.domainKey ? domains.get(s.domainKey) : null;
    s.openingId = d ? d.openingId : "";
  }
  return { students, domains: [...domains.values()], openings, openingById };
}

// What goes back to the admin's browser for one row — never the password.
function rowView(s, extra = {}) {
  return {
    row: s.row,
    name: s.name,
    email: s.email,
    phone: s.phone,
    domain: s.domain,
    account: s.existing ? "existing" : "new",
    errors: s.problems,
    ...extra,
  };
}

// Gives the student the role's test: their open application for it, or a new
// one, with access given now (grantNow) or left waiting for an admin.
async function attachTest(userId, openingId, grantNow, adminId) {
  let application = await prisma.jobApplication.findFirst({
    where: { userId, openingId, status: { notIn: CLOSED_STATUSES } },
    select: { id: true, status: true },
  });
  if (!application) application = await prisma.jobApplication.create({ data: { userId, openingId }, select: { id: true, status: true } });
  if (application.status === "awaiting_access") {
    if (!grantNow) return "waiting";
    return (await grantTestAccess(application.id, adminId)) ? "granted" : "waiting";
  }
  if (application.status === "test_pending") return "granted";
  return `already ${String(STATUS_LABELS[application.status] || application.status).toLowerCase()}`;
}

// Writes one checked row. Returns its result for the report.
async function importStudent(s, options, adminId, now) {
  let userId = s.accountId;
  if (!s.existing) {
    const passwordHash = await bcrypt.hash(s.password, 10);
    const data = {
      name: s.name,
      phone: s.phone,
      passwordHash,
      role: "student",
      mustChangePassword: options.mustChangePassword,
      profilePending: false,
      signupPending: false,
      internshipDomain: s.domain,
      importedAt: now,
      ...(s.education || {}),
    };
    if (userId) {
      // A sign-up left waiting for its code: whatever password was typed there
      // is replaced, and its waiting code goes.
      await prisma.user.update({ where: { id: userId }, data: { ...data, defaultPasswordEnc: null, activeSessionId: null, activeSessionLastSeenAt: null } });
      await prisma.emailOtp.deleteMany({ where: { userId } });
    } else {
      userId = (await prisma.user.create({ data: { ...data, email: s.email }, select: { id: true } })).id;
    }
  } else if (s.domain) {
    await prisma.user.update({ where: { id: userId }, data: { internshipDomain: s.domain, importedAt: now } });
  }
  const test = s.openingId ? await attachTest(userId, s.openingId, options.grantNow, adminId) : "none";
  return { action: s.existing ? "updated" : "created", test };
}

// Body: the file itself (application/octet-stream).
// Query: options = JSON { commit, grantNow, mustChangePassword, domains: { <domain key>: <role id> | "" } }.
// commit false (the default) only checks; commit true imports every row that
// has no problem and reports the rest.
router.post(
  "/admin/students/import",
  requireAdmin,
  express.raw({ type: () => true, limit: MAX_IMPORT_BYTES }),
  async (req, res, next) => {
    try {
      const options = parseOptions(req.query.options);
      if (options.error) return res.status(400).json({ ok: false, error: options.error });
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) return res.status(400).json({ ok: false, error: "Choose an Excel (.xlsx) or CSV file to upload." });

      let rows;
      try {
        rows = await readSpreadsheet(body);
      } catch (parseErr) {
        return res.status(400).json({ ok: false, error: "That file couldn't be read. Upload an Excel (.xlsx) or CSV file." });
      }
      const checked = await analyse(rows, options);
      if (checked.error) return res.status(400).json({ ok: false, error: checked.error });
      const { students, domains, openings, openingById } = checked;

      const results = [];
      if (options.commit) {
        const now = new Date();
        for (const s of students) {
          if (s.problems.length) { results.push(rowView(s, { status: "skipped" })); continue; }
          try {
            const done = await importStudent(s, options, req.admin.sub, now);
            results.push(rowView(s, { status: done.action, test: done.test }));
          } catch (e) {
            // Made by someone else between the check and this write.
            if (e && e.code === "P2002") results.push(rowView({ ...s, problems: ["An account with this email was created meanwhile — upload again to add its test"] }, { status: "skipped" }));
            else {
              console.error(`[admin] student import row ${s.row} failed:`, e.message);
              results.push(rowView({ ...s, problems: ["Couldn't be saved — try this row again"] }, { status: "skipped" }));
            }
          }
        }
        const created = results.filter((r) => r.status === "created").length;
        const updated = results.filter((r) => r.status === "updated").length;
        console.log(`[admin] ${req.admin.sub} imported students: ${created} created, ${updated} existing updated, ${results.length - created - updated} skipped`);
      } else {
        for (const s of students) results.push(rowView(s));
      }

      const ready = students.filter((s) => !s.problems.length);
      res.json({
        ok: true,
        committed: options.commit,
        summary: {
          rows: students.length,
          ready: ready.length,
          withProblems: students.length - ready.length,
          newAccounts: ready.filter((s) => !s.existing).length,
          existingAccounts: ready.filter((s) => s.existing).length,
          withTest: ready.filter((s) => s.openingId).length,
          ...(options.commit
            ? {
                created: results.filter((r) => r.status === "created").length,
                updated: results.filter((r) => r.status === "updated").length,
                skipped: results.filter((r) => r.status === "skipped").length,
                testsGiven: results.filter((r) => r.test === "granted").length,
                testsWaiting: results.filter((r) => r.test === "waiting").length,
              }
            : {}),
        },
        domains: domains.map((d) => ({ ...d, openingStatus: d.openingId ? openingById.get(d.openingId).status : "" })),
        openings: openings.map((o) => ({ _id: o.id, title: o.title, status: o.status, audience: o.audience, techCategory: o.techCategory })),
        rows: results,
      });
    } catch (e) {
      next(e);
    }
  }
);

module.exports = router;
module.exports._test = { normalizePhone, normalizeSemester, matchOpening, columnsOf };
