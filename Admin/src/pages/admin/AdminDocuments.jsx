import { Children, cloneElement, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { UserContext } from "../../context/UserContext.jsx";
import { usePageMeta } from "../../hooks/usePageMeta.js";
import {
  getAdminToken,
  adminGetDocuments, adminIssueDocument, adminIssueCertificateFor, adminIssueLorFor, adminRevokeDocument, adminRestoreDocument,
  adminBulkDocuments, adminGetDocumentSettings, adminSaveSignatory, adminSetDocumentImage, adminRemoveDocumentImage,
  adminResetDocumentImage, adminGetDocumentPdf, adminGetDocumentsZip,
  adminGetDocTemplates, adminEmailDocument, adminSaveDocTemplate, adminDeleteDocTemplate, adminPreviewDocTemplate,
} from "../../services/api.js";

// Admin → Letters & certificates. Every offer letter and completion certificate
// is issued here: the server numbers it (CRIX/INT/… or CRIX/CERT/…), gives it a
// verification code and QR code, makes the locked PDF and keeps that exact
// file. Students and employers check a document on the website's /verify page;
// the same person, domain and start date can't be issued twice.

const TYPE_LABEL = { offer_letter: "Offer letter", certificate: "Certificate", lor: "LOR" };
const KIND_NAME = { offer_letter: "offer letter", certificate: "certificate", lor: "Letter of Recommendation" };
// "Issued X" + its Letter of Recommendation, when one came with it.
const lorNote = (res) => (res.lor ? ` with Letter of Recommendation ${res.lor.refNo}` : res.lorError ? ` (its Letter of Recommendation wasn't issued: ${res.lorError})` : "");
const BLANK = {
  type: "offer_letter", templateId: "", recipientName: "", recipientEmail: "", college: "", enrollmentNumber: "", domain: "", position: "",
  mode: "", startDate: "", endDate: "", durationLabel: "", issueDate: "", stipend: "", keyAreas: "",
};
// Rows issued per request — each one is drawn twice and emailed, so keep it short.
const BATCH_ROWS = 10;
const TEMPLATE = [
  "Name,Email,College,Enrollment No.,Domain,Start Date,End Date,Duration,Position,Stipend,Key Areas",
  "Riya Sharma,riya.sharma@example.com,ABC Institute of Technology,220090107001,Web Development,15/12/2026,14/03/2027,3 Months,,,",
  "Aman Verma,aman.verma@example.com,XYZ College,220090107002,Data Science,15/12/2026,29/12/2026,15 Days,,,",
].join("\r\n");

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
// "and emailed it to x" / "— the email didn't go: reason" after issuing.
const emailNote = (d) => (d.emailedAt ? ` and emailed it to ${d.recipientEmail}` : d.emailError ? ` — but the email didn't go (${d.emailError}); use "Resend email" on it` : "");
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const fmt = (iso) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
};

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// "15 Dec 2026 – 14 Mar 2027 (3 Months)", or "from 15 Dec 2026" for an offer letter, which has no end date.
const period = (d) => `${d.endDate ? `${fmt(d.startDate)} – ${fmt(d.endDate)}` : `from ${fmt(d.startDate)}`}${d.durationLabel ? ` (${d.durationLabel})` : ""}`;

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

// A labelled form field; the label is tied to its input for screen readers and clicks.
function Field({ label, children, hint }) {
  const id = useId();
  const only = Children.only(children);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {isValidElement(only) ? cloneElement(only, { id }) : only}
      {hint && <p className="form-note" style={{ margin: "6px 0 0" }}>{hint}</p>}
    </div>
  );
}

// Never preselected: a document mentions the mode only when one is chosen here.
function ModePicker({ modes, value, onChange, label = "Mode", hint = "Printed on the document only if you choose one.", children }) {
  return (
    <Field label={label} hint={hint}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Don't mention mode</option>
        {modes.map((m) => <option key={m} value={m}>{m}</option>)}
        {children}
      </select>
    </Field>
  );
}

export default function AdminDocuments() {
  usePageMeta({ title: "Letters & Certificates | Crix Technology" });
  const navigate = useNavigate();
  const { logout } = useContext(UserContext);

  const [list, setList] = useState({ documents: [], summary: { offer_letter: 0, certificate: 0, lor: 0, revoked: 0 } });
  const [filters, setFilters] = useState({ q: "", type: "", status: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [settings, setSettings] = useState(null);
  const [modes, setModes] = useState(["Online (Remote)", "Offline (On-site)", "Hybrid"]);
  const [panel, setPanel] = useState(""); // "" | "issue" | "bulk" | "templates" | "settings"
  const [tpl, setTpl] = useState(null); // { templates, builtIn, placeholders }
  const loadTemplates = useCallback(async () => {
    const res = await adminGetDocTemplates();
    if (res.ok) setTpl(res);
  }, []);
  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  const failed = useCallback((res) => {
    setError(res.error || "Something went wrong.");
    if (!getAdminToken()) { logout(); navigate("/admin", { replace: true }); }
  }, [logout, navigate]);

  const load = useCallback(async (f) => {
    setLoading(true);
    const res = await adminGetDocuments(f);
    setLoading(false);
    if (!res.ok) { failed(res); return; }
    setList(res);
    setSelected(new Set());
  }, [failed]);

  useEffect(() => {
    const t = setTimeout(() => load(filters), filters.q ? 300 : 0);
    return () => clearTimeout(t);
  }, [filters, load]);

  useEffect(() => {
    (async () => {
      const res = await adminGetDocumentSettings();
      if (res.ok) { setSettings(res.settings); if (res.modes) setModes(res.modes); }
    })();
  }, []);

  const flash = (msg) => { setNotice(msg); setError(""); };
  const reload = () => load(filters);

  const download = async (doc, options) => {
    const res = await adminGetDocumentPdf(doc._id, options);
    if (!res.ok) { failed(res); return; }
    saveBlob(res.blob, res.filename || `${doc.refNo.replace(/\//g, "-")}.pdf`);
  };
  // Every document (as filtered) or the ticked ones, in one .zip: each in both
  // versions — with and without signature and stamp — named by student.
  const [zipping, setZipping] = useState("");
  const downloadZip = async (which, key) => {
    if (zipping) return;
    setZipping(key);
    setError("");
    const res = await adminGetDocumentsZip(which);
    setZipping("");
    if (!res.ok) { failed(res); return; }
    saveBlob(res.blob, res.filename);
  };
  const downloadSelected = (ids) => (ids.length ? downloadZip(ids, "selected") : undefined);
  const filtered = !!(filters.q || filters.type || filters.status);
  const allCount = filters.status === "revoked" ? list.documents.length : list.documents.filter((d) => d.status === "valid").length;

  const { summary } = list;
  return (
    <section className="section" style={{ paddingTop: 140 }}>
      <div className="wrap">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Admin</span>
            <h1 className="title-lg" style={{ margin: "14px 0 0" }}>Letters &amp; certificates</h1>
            <p style={{ color: "var(--muted)", margin: "6px 0 0", maxWidth: 760 }}>
              Issue offer letters, completion certificates and Letters of Recommendation (LOR). Each gets a reference no., a verification code and a QR code, and the PDF is
              locked against editing. Anyone can check one on the website's <b>/verify</b> page; a changed or made-up copy won't match.
            </p>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate("/admin")}>← Dashboard</button>
        </div>

        <div className="ref-stats ref-stats--admin" style={{ marginBottom: 20 }}>
          <div className="ref-stat"><b>{summary.offer_letter}</b><span>offer letters</span></div>
          <div className="ref-stat"><b>{summary.certificate}</b><span>certificates</span></div>
          <div className="ref-stat"><b>{summary.lor || 0}</b><span>LORs</span></div>
          <div className="ref-stat"><b>{summary.revoked}</b><span>revoked</span></div>
        </div>

        <div className="admin-actions" style={{ marginBottom: 20 }}>
          <button className={`btn ${panel === "issue" ? "btn-solid" : "btn-ghost"}`} onClick={() => setPanel(panel === "issue" ? "" : "issue")}>Issue one</button>
          <button className={`btn ${panel === "bulk" ? "btn-solid" : "btn-ghost"}`} onClick={() => setPanel(panel === "bulk" ? "" : "bulk")}>Issue from Excel</button>
          <button className={`btn ${panel === "templates" ? "btn-solid" : "btn-ghost"}`} onClick={() => setPanel(panel === "templates" ? "" : "templates")}>Templates</button>
          <button className={`btn ${panel === "settings" ? "btn-solid" : "btn-ghost"}`} onClick={() => setPanel(panel === "settings" ? "" : "settings")}>Signature &amp; stamp</button>
        </div>

        {notice && <p className="form-note" role="status" style={{ color: "var(--cyan)" }}>{notice}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}

        {panel === "issue" && (
          <IssueForm modes={modes} templates={tpl && tpl.templates} onIssued={(res) => { flash(`Issued ${res.document.refNo}${lorNote(res)} to ${res.document.recipientName}${emailNote(res.document)}.`); reload(); download(res.document); if (res.lor) download(res.lor); }} onError={failed} />
        )}
        {panel === "bulk" && (
          <BulkIssue modes={modes} templates={tpl && tpl.templates} onDone={(ids, count) => { flash(`Issued ${count} document${count === 1 ? "" : "s"}.`); reload(); }} onError={failed} onZip={downloadSelected} />
        )}
        {panel === "templates" && tpl && (
          <TemplatesPanel data={tpl} modes={modes} onError={failed} onSaved={(msg) => { flash(msg); loadTemplates(); }} />
        )}
        {panel === "settings" && settings && (
          <SettingsPanel settings={settings} onChange={setSettings} onError={failed} onSaved={flash} />
        )}

        <div className="admin-form" style={{ marginTop: 24 }}>
          <div className="admin-filters" style={{ marginBottom: 14 }}>
            <input className="admin-search" placeholder="Search name, email, ref no., code, domain, college" value={filters.q}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))} aria-label="Search documents" />
            <select className="admin-select" value={filters.type} onChange={(e) => setFilters((f) => ({ ...f, type: e.target.value }))} aria-label="Kind">
              <option value="">All kinds</option>
              <option value="offer_letter">Offer letters</option>
              <option value="certificate">Certificates</option>
              <option value="lor">Letters of Recommendation</option>
            </select>
            <select className="admin-select" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} aria-label="Status">
              <option value="">Valid and revoked</option>
              <option value="valid">Valid</option>
              <option value="revoked">Revoked</option>
            </select>
          </div>
          <div className="admin-actions" style={{ marginBottom: 12, alignItems: "center" }}>
            <button className="btn btn-solid" disabled={!!zipping || !allCount} onClick={() => downloadZip(filters, "all")}
              title="Each document twice: with signature and stamp, and without — in two folders, named by student"
              aria-label={`Download ${filtered ? "these" : "all"} ${allCount} documents as a zip, with and without signature and stamp`}>
              {zipping === "all" ? "Preparing the zip…" : `Download ${filtered ? "these" : "all"} ${allCount}${list.limited ? "+" : ""} (.zip)`}
            </button>
            {selected.size > 0 && (
              <>
                <button className="btn btn-ghost" disabled={!!zipping} onClick={() => downloadSelected([...selected])}>
                  {zipping === "selected" ? "Preparing the zip…" : `Download ${selected.size} selected (.zip)`}
                </button>
                <button className="btn btn-ghost" onClick={() => setSelected(new Set())}>Clear selection</button>
              </>
            )}
          </div>
          <p className="form-note" style={{ margin: "-4px 0 14px" }}>
            The zip has two folders — <b>With signature and stamp</b> and <b>Without signature and stamp</b> — each with Offer Letters, Certificates and Letters of Recommendation,
            files named by student. Revoked documents are left out unless you filter for them.
          </p>
          {loading ? (
            <p style={{ color: "var(--muted)" }}>Loading...</p>
          ) : list.documents.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No documents{filters.q || filters.type || filters.status ? " match" : " issued yet"}.</p>
          ) : (
            <>
              <label className="check-row" style={{ marginBottom: 10 }}>
                <input type="checkbox" checked={selected.size === list.documents.length}
                  onChange={(e) => setSelected(e.target.checked ? new Set(list.documents.map((d) => d._id)) : new Set())} />
                <span>Select all {list.documents.length}{list.limited ? " (the newest 500 — search to narrow)" : ""}</span>
              </label>
              <div className="admin-list">
                {list.documents.map((d) => (
                  <DocumentRow key={d._id} doc={d} checked={selected.has(d._id)} modes={modes} templates={tpl && tpl.templates}
                    hasCertificate={d.type === "offer_letter" && list.documents.some((x) => x.offerLetterId === d._id && x.status === "valid")}
                    hasLor={d.type === "certificate" && list.documents.some((x) => x.type === "lor" && x.status === "valid" && x.recipientEmail === d.recipientEmail && x.domain.toLowerCase() === d.domain.toLowerCase() && x.startDate === d.startDate)}
                    onCheck={(on) => setSelected((s) => { const n = new Set(s); if (on) n.add(d._id); else n.delete(d._id); return n; })}
                    onDownload={(options) => download(d, options)} onReload={reload} onChanged={(msg) => { flash(msg); reload(); }} onError={failed} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function DocumentRow({ doc, checked, hasCertificate, hasLor, modes, templates, onCheck, onDownload, onReload, onChanged, onError }) {
  const [open, setOpen] = useState(""); // "" | "certificate" | "lor" | "revoke"
  const [busy, setBusy] = useState(false);
  // Issue date: the internship's end date once it has passed, otherwise today.
  const [cert, setCert] = useState({ templateId: "", withLor: true, lorTemplateId: "", sendEmail: true, keyAreas: "", mode: "", issueDate: doc.endDate && doc.endDate < todayIso() ? doc.endDate : todayIso(), endDate: doc.endDate });
  const [reason, setReason] = useState("");
  const [copied, setCopied] = useState(false);

  // Opens or closes a form; the mode starts unselected every time.
  const toggle = (form) => { setCert((c) => ({ ...c, mode: "" })); setOpen(open === form ? "" : form); };
  const setMode = (mode) => setCert((c) => ({ ...c, mode }));

  const issueCert = async () => {
    setBusy(true);
    const res = await adminIssueCertificateFor(doc._id, cert);
    setBusy(false);
    if (!res.ok) { onError(res); return; }
    setOpen("");
    onChanged(`Issued certificate ${res.document.refNo}${lorNote(res)} to ${res.document.recipientName}${emailNote(res.document)}.`);
  };
  const issueLor = async () => {
    setBusy(true);
    const res = await adminIssueLorFor(doc._id, { issueDate: cert.issueDate, templateId: cert.lorTemplateId, keyAreas: cert.keyAreas, mode: cert.mode, sendEmail: cert.sendEmail });
    setBusy(false);
    if (!res.ok) { onError(res); return; }
    setOpen("");
    onChanged(`Issued Letter of Recommendation ${res.document.refNo} to ${res.document.recipientName}${emailNote(res.document)}.`);
  };
  const sendEmail = async () => {
    if (doc.emailedAt && !window.confirm(`Email ${doc.refNo} to ${doc.recipientEmail} again?`)) return;
    setBusy("email");
    const res = await adminEmailDocument(doc._id);
    setBusy(false);
    // Keeps the error showing, and refreshes the row's "not emailed: …".
    if (!res.ok) { onError(res); onReload(); return; }
    onChanged(`Emailed ${doc.refNo} to ${doc.recipientEmail}.`);
  };
  const revoke = async () => {
    setBusy(true);
    const res = await adminRevokeDocument(doc._id, reason);
    setBusy(false);
    if (!res.ok) { onError(res); return; }
    setOpen("");
    onChanged(`${doc.refNo} is revoked. The verify page now shows it as not valid.`);
  };
  const restore = async () => {
    if (!window.confirm(`Make ${doc.refNo} valid again?`)) return;
    const res = await adminRestoreDocument(doc._id);
    if (!res.ok) { onError(res); return; }
    onChanged(`${doc.refNo} is valid again.`);
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(doc.verifyUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (e) { /* clipboard blocked */ }
  };

  return (
    <div className="admin-row" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
      <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${doc.refNo}`} style={{ marginTop: 4 }} />
      <div className="admin-row-main" style={{ flex: "1 1 320px" }}>
        <b>
          {doc.recipientName}{" "}
          <span className={`admin-pill ${doc.status === "revoked" ? "expired" : "read"}`}>{TYPE_LABEL[doc.type]}{doc.status === "revoked" ? " · revoked" : ""}</span>
          {!doc.intact && <span className="admin-pill expired" title="This record no longer matches what was signed when it was issued">record changed!</span>}
        </b>
        <span className="admin-row-meta">{doc.refNo} · {doc.old ? "issued before the registry — verified by ref no. + name, or the PDF" : `code ${doc.verifyCode} · ${doc.recipientEmail}${doc.hasAccount ? "" : " (no account)"}`}</span>
        <span className="admin-row-meta">
          {doc.domain} · {period(doc)}{doc.mode ? ` · ${doc.mode}` : ""}{doc.college ? ` · ${doc.college}` : ""}
        </span>
        <span className="admin-row-meta">
          Issued {fmt(doc.issueDate)}{doc.issuedByEmail ? ` by ${doc.issuedByEmail}` : ""}{doc.templateName ? ` · template: ${doc.templateName}` : ""} · checked {doc.verifyCount} time{doc.verifyCount === 1 ? "" : "s"}
          {" · "}
          {doc.old ? "original PDF" : doc.emailedAt
            ? `emailed ${fmtTime(doc.emailedAt)}`
            : doc.emailError ? <span style={{ color: "var(--danger)" }}>not emailed: {doc.emailError}</span> : "not emailed"}
          {doc.status === "revoked" && doc.revokeReason ? ` · revoked: ${doc.revokeReason}` : ""}
        </span>
      </div>
      <div className="admin-row-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn btn-ghost" onClick={() => onDownload()} title="With signature and stamp" aria-label={`PDF of ${doc.refNo}, with signature and stamp`}>PDF</button>
        {!doc.old && <button className="btn btn-ghost" onClick={() => onDownload({ unsigned: true })} title="To print and sign by hand" aria-label={`PDF of ${doc.refNo} without signature and stamp`}>PDF without sign &amp; stamp</button>}
        <button className="btn btn-ghost" onClick={copyLink}>{copied ? "Copied" : "Copy verify link"}</button>
        {doc.status === "valid" && !doc.old && (
          <button className="btn btn-ghost" disabled={busy} onClick={sendEmail} title={`Sends it to ${doc.recipientEmail}, with signature and stamp`}
            aria-label={`${doc.emailedAt ? "Resend email" : "Email"} ${doc.refNo} to ${doc.recipientEmail}`}>
            {busy === "email" ? "Sending…" : doc.emailedAt ? "Resend email" : "Email to student"}
          </button>
        )}
        {doc.type === "offer_letter" && doc.status === "valid" && !doc.old && !hasCertificate && (
          <button className="btn btn-ghost" onClick={() => toggle("certificate")}>Issue certificate</button>
        )}
        {doc.type === "certificate" && doc.status === "valid" && !doc.old && !hasLor && (
          <button className="btn btn-ghost" onClick={() => toggle("lor")}>Issue LOR</button>
        )}
        {doc.status === "valid"
          ? <button className="btn btn-ghost admin-danger" onClick={() => setOpen(open === "revoke" ? "" : "revoke")}>Revoke</button>
          : <button className="btn btn-ghost" onClick={restore}>Restore</button>}
      </div>

      {open === "certificate" && (
        <div style={{ flex: "1 1 100%", marginTop: 12 }}>
          <div className="admin-form-grid admin-form-grid--2">
            <Field label="End date (on the certificate) *"><input type="date" value={cert.endDate} onChange={(e) => setCert((c) => ({ ...c, endDate: e.target.value }))} /></Field>
            <Field label="Issue date"><input type="date" value={cert.issueDate} onChange={(e) => setCert((c) => ({ ...c, issueDate: e.target.value }))} /></Field>
          </div>
          <div className="admin-form-grid admin-form-grid--2">
            <TemplatePicker type="certificate" templates={templates} value={cert.templateId} onChange={(v) => setCert((c) => ({ ...c, templateId: v }))} />
            <ModePicker modes={modes} value={cert.mode} onChange={setMode} hint={cert.withLor ? "Printed on the certificate and LOR only if you choose one." : undefined} />
          </div>
          <Field label="Key areas covered (one per line)" hint="Leave empty to use the template's key areas.">
            <textarea rows={4} value={cert.keyAreas} onChange={(e) => setCert((c) => ({ ...c, keyAreas: e.target.value }))} />
          </Field>
          <label className="check-row" style={{ margin: "0 0 10px" }}>
            <input type="checkbox" checked={cert.withLor} onChange={(e) => setCert((c) => ({ ...c, withLor: e.target.checked }))} />
            <span>Also issue the Letter of Recommendation (LOR)</span>
          </label>
          {cert.withLor && <TemplatePicker type="lor" label="LOR template" templates={templates} value={cert.lorTemplateId} onChange={(v) => setCert((c) => ({ ...c, lorTemplateId: v }))} />}
          <div className="admin-actions">
            <label className="check-row" style={{ margin: "0 0 12px" }}>
              <input type="checkbox" checked={cert.sendEmail} onChange={(e) => setCert((c) => ({ ...c, sendEmail: e.target.checked }))} />
              <span>Email {cert.withLor ? "them together" : "it"} to {doc.recipientEmail} (with signature and stamp)</span>
            </label>
            <button className="btn btn-solid" disabled={busy} onClick={issueCert}>{busy ? "Issuing…" : `Issue certificate to ${doc.recipientName}`}</button>
            <button className="btn btn-ghost" onClick={() => setOpen("")}>Cancel</button>
          </div>
        </div>
      )}
      {open === "lor" && (
        <div style={{ flex: "1 1 100%", marginTop: 12 }}>
          <p className="form-note" style={{ margin: "0 0 10px" }}>A Letter of Recommendation for {doc.recipientName}, with this certificate's details.</p>
          <div className="admin-form-grid admin-form-grid--2">
            <Field label="Issue date"><input type="date" value={cert.issueDate} onChange={(e) => setCert((c) => ({ ...c, issueDate: e.target.value }))} /></Field>
            <TemplatePicker type="lor" templates={templates} value={cert.lorTemplateId} onChange={(v) => setCert((c) => ({ ...c, lorTemplateId: v }))} />
            <ModePicker modes={modes} value={cert.mode} onChange={setMode} />
          </div>
          <Field label="Key areas of work (one per line)" hint="Leave empty to use the certificate's key areas, else the template's.">
            <textarea rows={3} value={cert.keyAreas} onChange={(e) => setCert((c) => ({ ...c, keyAreas: e.target.value }))} />
          </Field>
          <div className="admin-actions">
            <label className="check-row" style={{ margin: "0 0 12px" }}>
              <input type="checkbox" checked={cert.sendEmail} onChange={(e) => setCert((c) => ({ ...c, sendEmail: e.target.checked }))} />
              <span>Email it to {doc.recipientEmail} (with signature and stamp)</span>
            </label>
            <button className="btn btn-solid" disabled={busy} onClick={issueLor}>{busy ? "Issuing…" : `Issue LOR to ${doc.recipientName}`}</button>
            <button className="btn btn-ghost" onClick={() => setOpen("")}>Cancel</button>
          </div>
        </div>
      )}
      {open === "revoke" && (
        <div style={{ flex: "1 1 100%", marginTop: 12 }}>
          <Field label="Why is it being revoked?" hint="Admins see this. The verify page only shows that it is no longer valid. To correct a mistake, revoke it and issue a new one.">
            <input value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Wrong college name — reissued" />
          </Field>
          <div className="admin-actions">
            <button className="btn btn-solid admin-danger" disabled={busy || !reason.trim()} onClick={revoke}>{busy ? "Revoking…" : `Revoke ${doc.refNo}`}</button>
            <button className="btn btn-ghost" onClick={() => setOpen("")}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

function IssueForm({ modes, templates, onIssued, onError }) {
  const [form, setForm] = useState({ ...BLANK, issueDate: todayIso(), sendEmail: true, withLor: true, lorTemplateId: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => { setErr(""); setForm((f) => ({ ...f, [k]: e.target.value })); };

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    const res = await adminIssueDocument(form);
    setBusy(false);
    if (!res.ok) { setErr(res.error || "Could not issue it."); if (!getAdminToken()) onError(res); return; }
    onIssued(res);
    // Kept for the next student — except the mode, which is chosen for each document.
    setForm((f) => ({ ...BLANK, type: f.type, templateId: f.templateId, sendEmail: f.sendEmail, withLor: f.withLor, lorTemplateId: f.lorTemplateId, issueDate: f.issueDate, domain: f.domain, startDate: f.startDate, endDate: f.endDate }));
  };

  const isOffer = form.type === "offer_letter";
  return (
    <form className="admin-form" onSubmit={submit}>
      <h3 style={{ margin: "0 0 14px" }}>Issue one</h3>
      <div className="admin-form-grid">
        <Field label="Kind">
          <select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value, templateId: "" }))}>
            <option value="offer_letter">Offer letter</option>
            <option value="certificate">Certificate of completion</option>
            <option value="lor">Letter of Recommendation (LOR)</option>
          </select>
        </Field>
        <TemplatePicker type={form.type} templates={templates} value={form.templateId} onChange={(v) => setForm((f) => ({ ...f, templateId: v }))} />
        <Field label="Full name *"><input required maxLength={120} value={form.recipientName} onChange={set("recipientName")} /></Field>
        <Field label="Email *"><input required type="email" maxLength={191} value={form.recipientEmail} onChange={set("recipientEmail")} /></Field>
        <Field label="College"><input maxLength={150} value={form.college} onChange={set("college")} /></Field>
        <Field label="Enrollment no."><input maxLength={60} value={form.enrollmentNumber} onChange={set("enrollmentNumber")} /></Field>
        <Field label="Domain *"><input required maxLength={120} value={form.domain} onChange={set("domain")} placeholder="e.g. Web Development" /></Field>
        <Field label="Position"><input maxLength={150} value={form.position} onChange={set("position")} placeholder={form.domain ? `${form.domain} Intern` : "Domain + Intern"} /></Field>
        <ModePicker modes={modes} value={form.mode} onChange={(mode) => { setErr(""); setForm((f) => ({ ...f, mode })); }}
          hint={form.type === "certificate" && form.withLor ? "Printed on the certificate and LOR only if you choose one." : undefined} />
        <Field label="Start date *"><input required type="date" value={form.startDate} onChange={set("startDate")} /></Field>
        {!isOffer && <Field label="End date *"><input required type="date" value={form.endDate} onChange={set("endDate")} /></Field>}
        <Field label="Duration" hint="Printed only by a template of yours that uses it."><input maxLength={40} value={form.durationLabel} onChange={set("durationLabel")} placeholder={isOffer ? "e.g. 3 Months (optional)" : "Worked out from the dates"} /></Field>
        <Field label="Issue date"><input type="date" value={form.issueDate} onChange={set("issueDate")} /></Field>
        {isOffer && <Field label="Stipend" hint="Printed only by a template of yours that uses it."><input maxLength={80} value={form.stipend} onChange={set("stipend")} placeholder="Empty = not mentioned" /></Field>}
      </div>
      {!isOffer && (
        <Field label="Key areas covered (one per line)" hint="Leave empty to use the template's key areas.">
          <textarea rows={4} maxLength={2000} value={form.keyAreas} onChange={set("keyAreas")} />
        </Field>
      )}
      {form.type === "certificate" && (
        <>
          <label className="check-row" style={{ margin: "0 0 10px" }}>
            <input type="checkbox" checked={form.withLor} onChange={(e) => setForm((f) => ({ ...f, withLor: e.target.checked }))} />
            <span>Also issue the Letter of Recommendation (LOR) with the same details</span>
          </label>
          {form.withLor && <TemplatePicker type="lor" label="LOR template" templates={templates} value={form.lorTemplateId} onChange={(v) => setForm((f) => ({ ...f, lorTemplateId: v }))} />}
        </>
      )}
      <label className="check-row" style={{ margin: "0 0 12px" }}>
        <input type="checkbox" checked={form.sendEmail} onChange={(e) => setForm((f) => ({ ...f, sendEmail: e.target.checked }))} />
        <span>Email {form.type === "certificate" && form.withLor ? "the certificate and LOR together" : "it"} to the student (the PDF{form.type === "certificate" && form.withLor ? "s" : ""} with signature and stamp)</span>
      </label>
      {err && <p className="form-error">{err}</p>}
      <div className="admin-actions">
        <button className="btn btn-solid" disabled={busy}>{busy ? "Issuing…" : `Issue ${form.type === "certificate" && form.withLor ? "certificate + LOR" : KIND_NAME[form.type]} & download PDF`}</button>
      </div>
    </form>
  );
}

function BulkIssue({ modes, templates, onDone, onError, onZip }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [opts, setOpts] = useState({ type: "offer_letter", templateId: "", issueDate: todayIso(), mode: "", sendEmail: true, withLor: true, lorTemplateId: "" });
  const [check, setCheck] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null);
  const [err, setErr] = useState("");

  const runCheck = async (f, o) => {
    if (!f) return;
    setBusy("check");
    setErr("");
    setResult(null);
    const res = await adminBulkDocuments(f, { ...o, commit: false });
    setBusy("");
    if (!res.ok) { setErr(res.error); setCheck(null); if (!getAdminToken()) onError(res); return; }
    setCheck(res);
  };
  const onFile = (e) => {
    const chosen = e.target.files && e.target.files[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!chosen) return;
    setFile(chosen);
    runCheck(chosen, opts);
  };
  const setOpt = (k) => (e) => {
    const next = { ...opts, [k]: e.target.value };
    setOpts(next);
    if (file) runCheck(file, next);
  };

  const issueAll = async () => {
    if (!check || !check.ready || busy) return;
    if (!window.confirm(`Issue ${check.ready} ${KIND_NAME[opts.type]}${check.ready === 1 ? "" : "s"}${opts.type === "certificate" && opts.withLor ? ", each with its Letter of Recommendation" : ""}${opts.mode === "sheet" ? ", with the mode from each row's Mode column" : opts.mode ? `, with the mode "${opts.mode}"` : ""}? Each gets the next reference no. — this can't be undone, only revoked.`)) return;
    setBusy("issue");
    const all = [];
    let stopped = "";
    for (let from = 0; from < check.total; from += BATCH_ROWS) {
      setProgress({ done: from, total: check.total });
      const res = await adminBulkDocuments(file, { ...opts, commit: true, from, to: from + BATCH_ROWS });
      if (!res.ok) { stopped = `${res.error} Stopped before row ${from + 2}; what was issued is saved. Upload the same file again to finish — rows already issued are skipped.`; break; }
      all.push(...res.results);
    }
    setProgress(null);
    setBusy("");
    // Chosen again for the next sheet — unless this one still has to be finished.
    if (!stopped) setOpts((o) => ({ ...o, mode: "" }));
    setErr(stopped);
    setCheck(null);
    setResult(all);
    const ids = all.filter((r) => r.ok).flatMap((r) => [r.document._id, ...(r.lor ? [r.lor._id] : [])]);
    onDone(ids, ids.length);
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob(["﻿" + TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "crix-documents-template.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const issuedIds = result ? result.filter((r) => r.ok).flatMap((r) => [r.document._id, ...(r.lor ? [r.lor._id] : [])]) : [];
  return (
    <div className="admin-form">
      <h3 style={{ margin: "0 0 10px" }}>Issue from Excel</h3>
      <p className="form-note" style={{ margin: "0 0 12px" }}>
        Columns: <b>Name, Email, Domain, Start Date</b> and, for certificates and LORs, <b>End Date</b> (needed); College, Enrollment No., Position, Duration, Mode, Stipend, Key Areas (optional). The standard wording doesn't print Duration or Stipend; a Mode column is used only if you choose that under Mode.
        Dates as Excel dates or DD/MM/YYYY. The file is checked first; nothing is issued until you confirm. Rows already issued are skipped, so the same file can be uploaded again.
      </p>
      <div className="admin-form-grid">
        <Field label="Kind">
          <select value={opts.type} onChange={(e) => { const next = { ...opts, type: e.target.value, templateId: "" }; setOpts(next); if (file) runCheck(file, next); }}>
            <option value="offer_letter">Offer letters</option>
            <option value="certificate">Certificates</option>
            <option value="lor">Letters of Recommendation</option>
          </select>
        </Field>
        <TemplatePicker type={opts.type} templates={templates} value={opts.templateId} onChange={(v) => setOpts((o) => ({ ...o, templateId: v }))} />
        <Field label="Issue date"><input type="date" value={opts.issueDate} onChange={setOpt("issueDate")} /></Field>
        <ModePicker modes={modes} value={opts.mode} onChange={(mode) => setOpt("mode")({ target: { value: mode } })} hint="Printed on every document of the sheet only if you choose one.">
          <option value="sheet">As in the sheet's Mode column</option>
        </ModePicker>
      </div>
      {opts.type === "certificate" && (
        <>
          <label className="check-row" style={{ margin: "0 0 10px" }}>
            <input type="checkbox" checked={opts.withLor} onChange={(e) => setOpts((o) => ({ ...o, withLor: e.target.checked }))} />
            <span>Also issue each student's Letter of Recommendation (LOR), emailed with the certificate</span>
          </label>
          {opts.withLor && <TemplatePicker type="lor" label="LOR template" templates={templates} value={opts.lorTemplateId} onChange={(v) => setOpts((o) => ({ ...o, lorTemplateId: v }))} />}
        </>
      )}
      <label className="check-row" style={{ margin: "0 0 12px" }}>
        <input type="checkbox" checked={opts.sendEmail} onChange={(e) => setOpts((o) => ({ ...o, sendEmail: e.target.checked }))} />
        <span>Email each one to its student as it is issued (the PDF with signature and stamp)</span>
      </label>
      <div className="admin-actions">
        <label className="btn btn-solid" style={{ cursor: busy ? "wait" : "pointer" }}>
          {busy === "check" ? "Checking…" : file ? "Choose a different file" : "Choose a file (.xlsx or .csv)"}
          <input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onFile} disabled={!!busy} style={{ display: "none" }} />
        </label>
        <button type="button" className="btn btn-ghost" onClick={downloadTemplate}>Download a template</button>
      </div>
      {file && <p className="form-note" style={{ margin: "10px 0 0" }}>File: <b>{file.name}</b></p>}
      {err && <p className="form-error">{err}</p>}

      {check && (
        <div style={{ marginTop: 18 }}>
          <div className="ref-stats ref-stats--admin" style={{ marginBottom: 10 }}>
            <div className="ref-stat"><b>{check.total}</b><span>rows</span></div>
            <div className="ref-stat"><b>{check.ready}</b><span>ready to issue</span></div>
            <div className="ref-stat"><b>{check.total - check.ready}</b><span>with problems (skipped)</span></div>
          </div>
          <div className="admin-list" style={{ maxHeight: 420, overflow: "auto" }}>
            {check.rows.map((r) => (
              <div className="admin-row" key={r.line}>
                <div className="admin-row-main">
                  <b>Row {r.line}: {r.name || "(no name)"}</b>
                  <span className="admin-row-meta">{r.email} · {r.domain} · {period(r)}{r.mode ? ` · ${r.mode}` : ""}{r.college ? ` · ${r.college}` : ""}</span>
                  {r.problems.length > 0 && <span className="form-error" style={{ margin: 0 }}>{r.problems.join(" ")}</span>}
                </div>
              </div>
            ))}
          </div>
          <div className="admin-actions" style={{ marginTop: 14 }}>
            <button className="btn btn-solid" disabled={!!busy || !check.ready} onClick={issueAll}>
              {busy === "issue" ? `Issuing… ${progress ? `${progress.done} of ${progress.total}` : ""}` : check.ready ? `Issue ${check.ready}` : "Nothing to issue"}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div style={{ marginTop: 18 }}>
          <p className="form-note">
            <b>{issuedIds.length}</b> issued{result.length - issuedIds.length ? `, ${result.length - issuedIds.length} skipped` : ""}.
            {opts.sendEmail && issuedIds.length > 0 && ` ${result.filter((r) => r.ok && r.document.emailedAt).length} emailed to the students.`}
          </p>
          {result.some((r) => r.ok && !r.document.emailedAt && r.document.emailError) && (
            <p className="form-error">
              Not emailed: {result.filter((r) => r.ok && r.document.emailError).map((r) => `${r.document.recipientName} (${r.document.emailError})`).join(", ")}.
              Use “Resend email” on them in the list below.
            </p>
          )}
          <ul className="dash-list">
            {result.filter((r) => !r.ok).map((r) => <li key={r.line}>Row {r.line}: {r.error}</li>)}
          </ul>
          {issuedIds.length > 0 && <button className="btn btn-solid" onClick={() => onZip(issuedIds)}>Download the {issuedIds.length} PDF{issuedIds.length === 1 ? "" : "s"} (.zip)</button>}
        </div>
      )}
    </div>
  );
}

function SettingsPanel({ settings, onChange, onError, onSaved }) {
  const [names, setNames] = useState({ signatoryName: settings.signatoryName, signatoryTitle: settings.signatoryTitle });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const run = async (key, fn, msg) => {
    setBusy(key);
    setErr("");
    const res = await fn();
    setBusy("");
    if (!res.ok) { setErr(res.error); if (!getAdminToken()) onError(res); return; }
    onChange(res.settings);
    onSaved(msg);
  };
  const upload = (which) => async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 400 * 1024) { setErr("That image is too large — keep it under 400 KB."); return; }
    const dataUrl = await readAsDataUrl(f);
    run(which, () => adminSetDocumentImage(which, dataUrl), `New ${which} saved. Documents issued from now on use it.`);
  };

  const imageBox = (which, label) => {
    const src = settings[which];
    const original = settings[`${which}IsOriginal`];
    return (
      <div className="card" style={{ padding: 18 }}>
        <b style={{ display: "block", marginBottom: 10 }}>{label}</b>
        <div style={{ height: 110, display: "flex", alignItems: "center", justifyContent: "center", background: "#fff", borderRadius: 10, marginBottom: 12 }}>
          {src ? <img src={src} alt={label} style={{ maxHeight: 100, maxWidth: "90%" }} /> : <span style={{ color: "#64748b" }}>None — not printed</span>}
        </div>
        <div className="admin-actions">
          <label className="btn btn-ghost" style={{ cursor: "pointer" }}>
            {busy === which ? "Saving…" : "Change"}
            <input type="file" accept="image/png,image/jpeg" onChange={upload(which)} style={{ display: "none" }} />
          </label>
          {src && <button className="btn btn-ghost admin-danger" disabled={!!busy} onClick={() => window.confirm(`Remove the ${which}? Documents issued from now on won't have one.`) && run(which, () => adminRemoveDocumentImage(which), `The ${which} is removed from new documents.`)}>Remove</button>}
          {!original && <button className="btn btn-ghost" disabled={!!busy} onClick={() => run(which, () => adminResetDocumentImage(which), `The original ${which} is back.`)}>Use the original</button>}
        </div>
      </div>
    );
  };

  return (
    <div className="admin-form">
      <h3 style={{ margin: "0 0 6px" }}>Signature &amp; stamp</h3>
      <p className="form-note" style={{ margin: "0 0 14px" }}>
        Used on documents issued from now on. Documents already issued keep exactly what they were issued with. PNG (transparent background works best) or JPG, up to 400 KB.
      </p>
      <div className="grid3" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", marginTop: 0, marginBottom: 16 }}>
        {imageBox("signature", "Signature")}
        {imageBox("stamp", "Company stamp")}
      </div>
      <div className="admin-form-grid admin-form-grid--2">
        <Field label="Signed by"><input maxLength={80} value={names.signatoryName} onChange={(e) => setNames((n) => ({ ...n, signatoryName: e.target.value }))} /></Field>
        <Field label="Title"><input maxLength={80} value={names.signatoryTitle} onChange={(e) => setNames((n) => ({ ...n, signatoryTitle: e.target.value }))} /></Field>
      </div>
      {err && <p className="form-error">{err}</p>}
      <div className="admin-actions">
        <button className="btn btn-solid" disabled={!!busy} onClick={() => run("names", () => adminSaveSignatory(names), "Signatory saved.")}>{busy === "names" ? "Saving…" : "Save signatory"}</button>
      </div>
    </div>
  );
}

// ---------- Templates: the wording, per domain ----------
const KIND_LABEL = { offer_letter: "Offer letter", certificate: "Certificate", lor: "Letter of Recommendation" };
const SYNTAX = [
  ["## Heading", "a section heading"],
  ["> Text", "a paragraph in larger type (a certificate's opening)"],
  ["- Item", "a bullet point"],
  ["1. Item", "a numbered point"],
  ["**bold**", "bold text inside a line"],
  ["{name}", "a detail of the document (list below) — a line whose detail is empty is left out"],
  ["[stipend] Text", "the line only when there is a stipend; [no stipend] Text: only when there is none"],
  ["[college: text]", "inside a line: the text only when the college is filled in"],
  ["{key_areas}", "certificates and LORs, alone on a line: the key areas as bullets"],
  ["(empty line)", "space between blocks"],
];

// The template a document will use, for the "Template" pickers: "" = automatic.
function TemplatePicker({ type, value, onChange, templates, label = "Template" }) {
  const mine = (templates || []).filter((t) => t.type === type);
  return (
    <Field label={label} hint="Automatic: the template listing the domain, else the default, else the built-in wording.">
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Automatic (by domain)</option>
        {mine.map((t) => <option key={t._id} value={t._id}>{t.name}{t.isDefault ? " (default)" : ""}{t.domains ? ` — ${t.domains}` : ""}</option>)}
        <option value={`builtin-${type}`}>Built-in wording</option>
      </select>
    </Field>
  );
}

function TemplatesPanel({ data, modes, onSaved, onError }) {
  const [editing, setEditing] = useState(null); // the form, or null
  const [previewMode, setPreviewMode] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const bodyRef = useRef(null);
  const { templates = [], builtIn = [], placeholders = {} } = data || {};

  const startNew = (from) => {
    setErr("");
    setPreviewMode("");
    setEditing({
      id: null, type: from.type, name: from.builtIn ? "" : `${from.name} (copy)`, domains: "", title: from.title || "",
      body: from.body, keyAreas: from.keyAreas || "", isDefault: false,
    });
  };
  const startEdit = (t) => { setErr(""); setPreviewMode(""); setEditing({ id: t._id, type: t.type, name: t.name, domains: t.domains, title: t.title, body: t.body, keyAreas: t.keyAreas, isDefault: t.isDefault }); };
  const set = (k) => (e) => { setErr(""); const v = e.target.type === "checkbox" ? e.target.checked : e.target.value; setEditing((f) => ({ ...f, [k]: v })); };

  const insert = (token) => {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart ?? editing.body.length;
    const end = el.selectionEnd ?? start;
    const body = editing.body.slice(0, start) + token + editing.body.slice(end);
    setEditing((f) => ({ ...f, body }));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  };

  const preview = async () => {
    setBusy("preview");
    setErr("");
    const res = await adminPreviewDocTemplate({ type: editing.type, title: editing.title, body: editing.body, keyAreas: editing.keyAreas, sample: { mode: previewMode } });
    setBusy("");
    if (!res.ok) { setErr(res.error); if (!getAdminToken()) onError(res); return; }
    const url = URL.createObjectURL(res.blob);
    // ("noopener" would make window.open return null even when it opened.)
    const win = window.open(url, "_blank");
    if (win) win.opener = null;
    else saveBlob(res.blob, "Template preview.pdf"); // pop-up blocked
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const save = async () => {
    setBusy("save");
    setErr("");
    const { id, ...payload } = editing;
    const res = await adminSaveDocTemplate(id, payload);
    setBusy("");
    if (!res.ok) { setErr(res.error); if (!getAdminToken()) onError(res); return; }
    setEditing(null);
    onSaved(`Template "${res.template.name}" saved. New ${KIND_LABEL[res.template.type].toLowerCase()}s use it; issued documents keep their wording.`);
  };
  const remove = async (t) => {
    if (!window.confirm(`Delete the template "${t.name}"? Documents already issued keep their wording; new ones for its domains use the default instead.`)) return;
    const res = await adminDeleteDocTemplate(t._id);
    if (!res.ok) { onError(res); return; }
    onSaved(`Template "${t.name}" deleted.`);
  };

  if (editing) {
    // Certificates and LORs have a title and key areas; offer letters don't.
    const cert = editing.type !== "offer_letter";
    return (
      <div className="admin-form">
        <h3 style={{ margin: "0 0 6px" }}>{editing.id ? `Edit "${editing.name}"` : `New ${KIND_LABEL[editing.type].toLowerCase()} template`}</h3>
        <p className="form-note" style={{ margin: "0 0 14px" }}>
          The letterhead, the reference no. and date, the signature and the verification box are added automatically — write only the text in between.
          Documents already issued never change; a long text simply continues on another page.
        </p>
        <div className="admin-form-grid admin-form-grid--2">
          <Field label="Name *"><input maxLength={80} value={editing.name} onChange={set("name")} placeholder="e.g. Web Development" /></Field>
          <Field label="Used for these domains" hint="Comma-separated, as written on the documents. Empty: only when chosen, or as the default.">
            <input maxLength={1000} value={editing.domains} onChange={set("domains")} placeholder="e.g. Web Development, MERN Stack" />
          </Field>
          {cert && <Field label="Title at the top"><input maxLength={80} value={editing.title} onChange={set("title")} placeholder={editing.type === "lor" ? "LETTER OF RECOMMENDATION" : "CERTIFICATE OF COMPLETION"} /></Field>}
        </div>
        <label className="check-row" style={{ margin: "0 0 14px" }}>
          <input type="checkbox" checked={editing.isDefault} onChange={set("isDefault")} />
          <span>Default {KIND_LABEL[editing.type].toLowerCase()} template — used for every domain no other template lists</span>
        </label>
        <Field label="Text *">
          <textarea ref={bodyRef} rows={22} value={editing.body} onChange={set("body")} spellCheck="true"
            style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: ".85rem", lineHeight: 1.6 }} />
        </Field>
        <div style={{ margin: "-6px 0 14px" }}>
          <p className="form-note" style={{ margin: "0 0 6px" }}>Insert a detail at the cursor:</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {Object.entries(placeholders).filter(([k]) => cert || k !== "key_areas").map(([k, help]) => (
              <button type="button" key={k} className="btn btn-ghost" style={{ padding: "4px 10px", fontSize: ".78rem" }} title={help} aria-label={`Insert {${k}}: ${help}`} onClick={() => insert(`{${k}}`)}>{`{${k}}`}</button>
            ))}
          </div>
        </div>
        {cert && (
          <Field label="Key areas for {key_areas} (one per line)" hint="Used when the certificate itself doesn't list key areas.">
            <textarea rows={4} maxLength={2000} value={editing.keyAreas} onChange={set("keyAreas")} />
          </Field>
        )}
        <details style={{ margin: "0 0 14px" }}>
          <summary className="form-note" style={{ cursor: "pointer" }}>How to format the text</summary>
          <ul className="dash-list">{SYNTAX.map(([k, v]) => <li key={k}><code>{k}</code> — {v}</li>)}</ul>
        </details>
        <ModePicker modes={modes} value={previewMode} onChange={setPreviewMode} label="Mode in the preview"
          hint="Only for the preview: the mode is chosen when a document is issued. If the text has no {mode}, it is added by itself." />
        {err && <p className="form-error">{err}</p>}
        <div className="admin-actions">
          <button className="btn btn-ghost" disabled={!!busy} onClick={preview}>{busy === "preview" ? "Making preview…" : "Preview PDF"}</button>
          <button className="btn btn-solid" disabled={!!busy} onClick={save}>{busy === "save" ? "Saving…" : "Save template"}</button>
          <button className="btn btn-ghost" disabled={!!busy} onClick={() => setEditing(null)}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-form">
      <h3 style={{ margin: "0 0 6px" }}>Templates</h3>
      <p className="form-note" style={{ margin: "0 0 14px" }}>
        The wording of offer letters, certificates and Letters of Recommendation. Give a template the domains it is for; documents for other domains use the default
        template, or the built-in wording if there is none. Changing a template only affects documents issued afterwards.
      </p>
      {["offer_letter", "certificate", "lor"].map((type) => (
        <div key={type} style={{ marginBottom: 18 }}>
          <b>{type === "lor" ? "Letters of Recommendation" : `${KIND_LABEL[type]}s`}</b>
          <div className="admin-list" style={{ marginTop: 8 }}>
            {templates.filter((t) => t.type === type).map((t) => (
              <div className="admin-row" key={t._id}>
                <div className="admin-row-main">
                  <b>{t.name} {t.isDefault && <span className="admin-pill read">default</span>}</b>
                  <span className="admin-row-meta">{t.domains ? `Domains: ${t.domains}` : t.isDefault ? "Every domain no other template lists" : "No domains — used only when chosen"}</span>
                </div>
                <div className="admin-row-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-ghost" onClick={() => startEdit(t)}>Edit</button>
                  <button className="btn btn-ghost" onClick={() => startNew(t)}>Copy</button>
                  <button className="btn btn-ghost admin-danger" onClick={() => remove(t)}>Delete</button>
                </div>
              </div>
            ))}
            {builtIn.filter((t) => t.type === type).map((t) => (
              <div className="admin-row" key={t._id}>
                <div className="admin-row-main">
                  <b>{t.name}</b>
                  <span className="admin-row-meta">Comes with the site; used when no template applies. Copy it to make your own.</span>
                </div>
                <div className="admin-row-actions">
                  <button className="btn btn-solid" onClick={() => startNew(t)}>New template from this</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
