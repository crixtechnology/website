// The wording of offer letters, certificates and Letters of Recommendation (Admin → Letters &
// certificates → Templates). Each domain can have its own template; a document
// uses the template whose domains include its domain, else the kind's default,
// else the built-in wording below. When a document is issued, the template is
// filled in with that person's details and the result is frozen into the
// document (IssuedDocument.content), so editing a template later never changes
// an issued document or its verification.
//
// The letterhead, the reference no. / date line, the signature block and the
// verification footer are fixed; a template is everything in between.
//
// Template language (one line at a time):
//   ## Heading               a section heading
//   > Text                   a paragraph in larger type (the certificate's opening)
//   - Item   or   • Item     a bullet point
//   1. Item                  a numbered point
//   any other line           a line of text (a long one wraps)
//   (empty line)             space between blocks
//   **bold**                 bold text, anywhere in a line
//   {placeholder}            the document's details — see PLACEHOLDERS. A line
//                            with a placeholder that is empty for this document
//                            (e.g. no college) is left out.
//   [stipend] Text…          the line only when the document has a stipend;
//   [no stipend] Text…       …only when it has none. Any placeholder name works.
//   [college: text]          inline: "text" only when the college is filled in
//   {key_areas}              alone on a line: the key areas as bullet points
const { prisma } = require("../db");
const { COMPANY } = require("./companyInfo");

const MAX_BODY = 20000;

const PLACEHOLDERS = {
  name: "Full name",
  college: "College (empty if not given)",
  enrollment_no: "Enrollment number (empty if not given)",
  domain: "Domain, e.g. Web Development",
  position: "Position, e.g. Web Development Intern",
  mode: "Online (Remote) / Offline (On-site) / Hybrid (empty unless a mode is chosen when issuing)",
  mode_word: "online / on-site / hybrid (empty unless a mode is chosen when issuing)",
  duration: "e.g. 3 Months, 15 Days",
  a_duration: "e.g. a 3-month, an 8-week (empty without a duration)",
  an_internship: "e.g. a 3-month online internship; without a duration or mode, those words are left out",
  start_date: "e.g. 15 December 2026",
  end_date: "Certificates and LORs only, e.g. 14 March 2027",
  issue_date: "The document's date",
  stipend: "Offer letters: the stipend, if one was entered",
  key_areas: "Certificates and LORs, alone on a line: the key areas as bullets",
  company_email: COMPANY.email,
};
const NAMES = Object.keys(PLACEHOLDERS);

const DEFAULT_KEY_AREAS = [
  "Hands-on work in the assigned domain using industry-standard tools and frameworks.",
  "Building and testing practical projects under the guidance of mentors.",
  "Problem-solving, debugging and following professional development practices.",
  "Collaboration, communication and version control with Git/GitHub.",
];

const KINDS = ["offer_letter", "certificate", "lor"];
const KIND_NAMES = { offer_letter: "offer letter", certificate: "certificate", lor: "Letter of Recommendation" };

const BUILT_IN = {
  // The built-in wording gives the position and the dates — on purpose no
  // duration or stipend (an offer letter: no end date either). The mode is
  // there only when the admin chose one for this document.
  // The offer letter's terms are a short form of the website's Terms of Service
  // (Frontend/src/data/content.js, sections 4, 5, 11-15): keep the two in step.
  offer_letter: {
    name: "Built-in offer letter",
    title: "OFFER LETTER",
    keyAreas: "",
    body: `Dear **{name}**,
We are delighted to inform you that you have been selected for the position of **{position}** at CRIX Technology, starting from **{start_date}**. This offer is extended to **{name}**[college:, a student of **{college}**][enrollment_no: (Enrollment No. **{enrollment_no}**)]. We are confident your skills and enthusiasm will add real value to our team.

## Internship Details:
**Position:** {position}
**Start Date:** {start_date}
**Mode:** {mode}

## Internship Overview:
This internship lets you work with our mentors on real projects, applying your knowledge to practical tasks, while gaining hands-on, industry-relevant experience.

## Internship Objectives:
1. Gain hands-on experience in your domain using relevant tools and frameworks.
2. Work on real projects and tasks under the guidance of our mentors.
3. Collaborate with the team, and learn problem-solving and professional best practices.

## Expectations:
- Participate actively in all sessions and assigned tasks.
- Follow program guidelines, schedules, and code of conduct.
- Maintain professionalism and a willingness to learn.

## What You Will Gain:
- Practical experience on real projects that you can add to your portfolio.
- Regular guidance and feedback from experienced mentors.
- Teamwork, communication and professional skills that prepare you for your career.
- A Certificate of Completion and a Letter of Recommendation on successful completion of the program.

## Terms & Conditions:
1. **Conduct:** Be disciplined, punctual and respectful. Harassment, discrimination, cheating or disruptive behaviour may lead to a warning, suspension or termination of the internship.
2. **Original work:** Complete your tasks honestly and on time, and submit only your own work. Plagiarism results in disqualification.
3. **Confidentiality:** Do not share task materials, login details or access links with others, and do not record or distribute sessions or materials without written permission.
4. **Certificate:** The Certificate of Completion and Letter of Recommendation are issued only on satisfactory completion of all assigned tasks.
5. **Your work:** Projects you create on your own remain yours. CRIX Technology may display them for promotional and educational purposes, unless you opt out in writing.
6. **Employment:** This internship does not guarantee a job or any employment outcome.
7. **This letter:** It may be revoked if it was issued by mistake or these terms are broken. Altering or forging it is prohibited.
8. **Privacy:** Your personal data is handled under our Privacy Policy and the Digital Personal Data Protection Act, 2023.

By accepting this offer, you agree to these terms and to our full Terms of Service (www.crixtechnology.com/terms-of-service) and Privacy Policy (www.crixtechnology.com/privacy-policy).

## Confirmation of Acceptance:
To confirm your acceptance, please reply with a signed soft copy of this letter **within 7 days of receipt**, along with proof of enrolment in an educational institution (if applicable).

We look forward to welcoming you to our team and wish you a successful learning journey with us. For any questions, contact us at {company_email}. Thank you for considering this opportunity at CRIX Technology.`,
  },
  certificate: {
    name: "Built-in certificate",
    title: "CERTIFICATE OF COMPLETION",
    keyAreas: DEFAULT_KEY_AREAS.join("\n"),
    body: `> This is to certify that **{name}**[college:, a student of **{college}**][enrollment_no:, bearing Enrollment No. **{enrollment_no}**], has successfully completed an internship as **{position}** at CRIX Technology, from **{start_date}** to **{end_date}**.

## Internship Details:
**Position:** {position}
**Period:** {start_date} to {end_date}
**Mode:** {mode}

## Key Areas Covered:
{key_areas}

During the internship, they demonstrated strong dedication, professionalism, discipline, and a keen willingness to learn, consistently meeting program expectations and contributing meaningfully to assigned projects.

We congratulate them on this achievement and wish them continued success in their future endeavors.`,
  },
  lor: {
    name: "Built-in Letter of Recommendation",
    title: "LETTER OF RECOMMENDATION",
    keyAreas: DEFAULT_KEY_AREAS.join("\n"),
    body: `**To Whom It May Concern,**

It is my pleasure to recommend **{name}**[college:, a student of **{college}**], who completed an internship as **{position}** at CRIX Technology, from **{start_date}** to **{end_date}**.[mode: The mode of the internship was **{mode}**.]

During the internship, {name} worked on real-world projects in **{domain}** under the guidance of our mentors, and consistently delivered work of a good standard.

## Key Areas of Work:
{key_areas}

{name} showed sincerity, discipline, good communication and a keen willingness to learn, and worked well both independently and as part of a team. These qualities, along with the practical skills gained during the internship, will be an asset to any organisation or programme {name} joins.

I recommend {name} without reservation and wish them every success. For any further information, please contact us at {company_email}.`,
  },
};

// ---------------------------------------------------------------------------
// Checking a template.
const LINE_COND = /^\[(no\s+)?([a-z_]+)\]\s*/i;
const INLINE_COND = /\[(no\s+)?([a-z_]+):([^\]]*)\]/gi;
const PLACEHOLDER = /\{([a-z_]+)\}/gi;

const keyOf = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
const splitDomains = (s) => [...new Set(String(s || "").split(/[,\n]/).map((d) => d.trim().replace(/\s+/g, " ")).filter(Boolean))];

// Returns { value } (cleaned) or { error }.
function validateTemplate(input = {}, { requireName = true } = {}) {
  const type = String(input.type || "");
  if (!KINDS.includes(type)) return { error: "Choose offer letter, certificate or Letter of Recommendation." };
  const name = String(input.name || "").trim().replace(/\s+/g, " ");
  if (requireName && (!name || name.length > 80)) return { error: "Give the template a name (up to 80 characters)." };
  const body = String(input.body || "").replace(/\r\n?/g, "\n").replace(/\t/g, "  ").trim();
  if (!body) return { error: "The template text is empty." };
  if (body.length > MAX_BODY) return { error: `The template text is too long (up to ${MAX_BODY} characters).` };
  const title = String(input.title || "").trim().replace(/\s+/g, " ");
  if (title.length > 80) return { error: "The title is too long (up to 80 characters)." };
  const domains = splitDomains(input.domains);
  const domainsText = domains.join(", ");
  if (domainsText.length > 1000) return { error: "Too many domains (up to 1000 characters)." };
  const keyAreas = String(input.keyAreas || "").replace(/\r\n?/g, "\n").trim();
  if (keyAreas.length > 2000) return { error: "The key areas are too long (up to 2000 characters)." };

  // Every name used must be a known one — a typo would silently drop a line.
  const unknown = new Set();
  const check = (n) => { if (!NAMES.includes(n.toLowerCase())) unknown.add(n); };
  for (const line of body.split("\n")) {
    const c = LINE_COND.exec(line.trim());
    if (c) check(c[2]);
    for (const m of line.matchAll(INLINE_COND)) check(m[2]);
    for (const m of line.matchAll(PLACEHOLDER)) {
      check(m[1]);
      if (m[1].toLowerCase() === "key_areas" && line.replace(LINE_COND, "").trim() !== "{key_areas}") {
        return { error: "{key_areas} must be on a line of its own." };
      }
    }
    // A brace that isn't part of a {placeholder} — e.g. "{college: from …}" instead of "[college: from …]".
    if (/[{}]/.test(line.replace(PLACEHOLDER, ""))) {
      return { error: `Check the braces in: "${line.trim().slice(0, 80)}". Use {name} for a detail, and [name: text] for text shown only when that detail is filled in.` };
    }
  }
  if (unknown.size) {
    return { error: `Unknown name${unknown.size === 1 ? "" : "s"}: ${[...unknown].map((n) => `{${n}}`).join(", ")}. Use one of: ${NAMES.map((n) => `{${n}}`).join(", ")}.` };
  }
  if (type === "offer_letter" && /\{key_areas\}/i.test(body)) return { error: "{key_areas} is for certificates and Letters of Recommendation only." };
  if (type === "offer_letter" && /\bend_date\b/i.test(body)) return { error: "An offer letter has no end date: take {end_date} out of the text." };
  const titled = type !== "offer_letter";
  return { value: { type, name, title: titled ? title : BUILT_IN.offer_letter.title, domains: domainsText, body, keyAreas: titled ? keyAreas : "", isDefault: input.isDefault === true } };
}

// ---------------------------------------------------------------------------
// Filling a template in.
// `values`: the placeholder values for this document (all strings; "" = not given).
const clean = (v) => String(v == null ? "" : v).replace(/\*\*/g, "").replace(/[\r\n]+/g, " ").trim();

// onLost(line, names): told about a line left out because those details are
// empty — except a "**Label:** {detail}" line, which is meant to go with them.
function fillTemplate(template, values, docKeyAreas = "", onLost = null) {
  const val = (n) => clean(values[n.toLowerCase()]);
  const truthy = (n) => !!val(n);
  const out = [];
  for (const raw of String(template.body || "").split("\n")) {
    let line = raw.replace(/\s+$/, "");
    const c = LINE_COND.exec(line.trim());
    if (c) {
      const want = !c[1];
      if (truthy(c[2]) !== want) continue;
      line = line.trim().replace(LINE_COND, "");
    }
    line = line.replace(INLINE_COND, (m, no, n, text) => ((truthy(n) === !no) ? text : ""));
    if (line.trim().toLowerCase() === "{key_areas}") {
      const items = keyAreaList(docKeyAreas).length ? keyAreaList(docKeyAreas) : keyAreaList(template.keyAreas).length ? keyAreaList(template.keyAreas) : DEFAULT_KEY_AREAS;
      for (const item of items) out.push(`- ${clean(item)}`);
      continue;
    }
    const missing = [];
    const before = line;
    line = line.replace(PLACEHOLDER, (m, n) => {
      const v = val(n);
      if (!v) missing.push(n.toLowerCase());
      return v;
    });
    if (missing.length) {
      if (onLost && !/^\s*\*\*[^*]+:\*\*/.test(before)) onLost(before, missing);
      continue;
    }
    out.push(line);
  }
  // No runs of empty lines, none at either end.
  const body = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { title: clean(template.title), body };
}

// Whether this document's text will say the mode (by any of the names that carry it).
const MODE_NAMES = ["mode", "mode_word", "an_internship"];
const MARK = "\u0001";
function printsMode(template, values) {
  const marked = { ...values, ...Object.fromEntries(MODE_NAMES.map((n) => [n, MARK])) };
  return fillTemplate(template, marked).body.includes(MARK);
}

// A mode chosen when issuing is always printed. A template that doesn't mention
// it gets it added: under its "**Position:** {position}" lines, else as a
// sentence after the first paragraph that gives the details, else at the end.
// Without a mode the template is returned as it is.
function withMode(template, values) {
  if (!clean(values.mode) || printsMode(template, values)) return template;
  const lines = String(template.body || "").split("\n");
  const sentence = `The mode of the internship ${template.type === "offer_letter" ? "is" : "was"} **{mode}**.`;
  const options = [];
  const label = /^\s*((?:[-•]\s+)?)\*\*[^*]+:\*\*.*\{[a-z_]+\}/i;
  let at = lines.findIndex((l) => label.test(l));
  if (at >= 0) {
    while (at + 1 < lines.length && label.test(lines[at + 1])) at += 1;
    options.push([...lines.slice(0, at + 1), `${label.exec(lines[at])[1]}**Mode:** {mode}`, ...lines.slice(at + 1)]);
  }
  const para = lines.findIndex((l) => !/^\s*(##|[-•]\s|\d{1,2}[.)]\s|\[(no\s+)?[a-z_]+\])/i.test(l) && /\{(position|domain|start_date)\}/i.test(l) && /[.!]\s*$/.test(l));
  if (para >= 0) options.push(lines.map((l, i) => (i === para ? `${l.trimEnd()} ${sentence}` : l)));
  options.push([...lines, "", sentence]);
  // (A line can be left out when another of its details is empty.)
  return options.map((o) => ({ ...template, body: o.join("\n") })).find((t) => printsMode(t, values));
}

const keyAreaList = (text) => String(text || "").split(/\r?\n/).map((s) => s.replace(/^[\s•\-*\d.)]+/, "").trim()).filter(Boolean);

// ---------------------------------------------------------------------------
// Stored templates.
const view = (t) => ({
  _id: t.id, type: t.type, name: t.name, domains: t.domains, title: t.title, body: t.body, keyAreas: t.keyAreas,
  isDefault: t.isDefault, builtIn: false, updatedAt: t.updatedAt,
});
const builtInView = (type) => ({ _id: `builtin-${type}`, type, ...BUILT_IN[type], domains: "", isDefault: false, builtIn: true });

async function listTemplates() {
  const rows = await prisma.documentTemplate.findMany({ orderBy: [{ type: "asc" }, { isDefault: "desc" }, { name: "asc" }] });
  return rows.map(view);
}

// The template a document uses: the one asked for, else the one listing its
// domain, else the kind's default, else the built-in one.
async function pickTemplate(type, domain, templateId) {
  if (templateId && !String(templateId).startsWith("builtin-")) {
    const t = await prisma.documentTemplate.findUnique({ where: { id: String(templateId) } });
    if (!t || t.type !== type) return { error: "That template wasn't found for this kind of document." };
    return { template: t };
  }
  if (templateId) return { template: { ...BUILT_IN[type], type } };
  const rows = await prisma.documentTemplate.findMany({ where: { type } });
  const key = keyOf(domain);
  const byDomain = rows.find((t) => splitDomains(t.domains).some((d) => keyOf(d) === key));
  if (byDomain) return { template: byDomain };
  const def = rows.find((t) => t.isDefault);
  return { template: def || { ...BUILT_IN[type], type } };
}

// Two templates of a kind can't both claim one domain: which would a document use?
async function domainClash(value, exceptId = null) {
  const mine = splitDomains(value.domains).map(keyOf);
  if (!mine.length) return null;
  const rows = await prisma.documentTemplate.findMany({ where: { type: value.type, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  for (const t of rows) {
    const hit = splitDomains(t.domains).find((d) => mine.includes(keyOf(d)));
    if (hit) return `"${hit}" is already in the template "${t.name}".`;
  }
  return null;
}

async function saveTemplate(input, id = null) {
  const { value, error } = validateTemplate(input);
  if (error) return { error, status: 400 };
  const clash = await domainClash(value, id);
  if (clash) return { error: clash, status: 409 };
  try {
    const saved = await prisma.$transaction(async (tx) => {
      // One default per kind.
      if (value.isDefault) await tx.documentTemplate.updateMany({ where: { type: value.type, isDefault: true, ...(id ? { id: { not: id } } : {}) }, data: { isDefault: false } });
      if (id) {
        const existing = await tx.documentTemplate.findUnique({ where: { id } });
        if (!existing) return null;
        return tx.documentTemplate.update({ where: { id }, data: value });
      }
      return tx.documentTemplate.create({ data: value });
    });
    if (!saved) return { error: "Template not found.", status: 404 };
    return { template: view(saved) };
  } catch (e) {
    if (e && e.code === "P2002") return { error: `There is already a ${KIND_NAMES[value.type]} template called "${value.name}".`, status: 409 };
    throw e;
  }
}

async function deleteTemplate(id) {
  const r = await prisma.documentTemplate.deleteMany({ where: { id } });
  return r.count ? { ok: true } : { error: "Template not found.", status: 404 };
}

module.exports = {
  KINDS, KIND_NAMES, PLACEHOLDERS, BUILT_IN, DEFAULT_KEY_AREAS, MAX_BODY,
  validateTemplate, fillTemplate, withMode, keyAreaList, splitDomains,
  listTemplates, builtInView, pickTemplate, saveTemplate, deleteTemplate,
};
