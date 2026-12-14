import { useContext, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getAdminToken, adminImportStudents } from "../../services/api.js";
import { UserContext } from "../../context/UserContext.jsx";
import { usePageMeta } from "../../hooks/usePageMeta.js";

// The sheet layout the import reads, as a CSV the admin can open in Excel.
const TEMPLATE = [
  "name,email,mobile,password,domain,college,course,department,semester,passing year",
  "Riya Sharma,riya.sharma@example.com,9876543210,Riya@2026,MERN Stack,ABC Institute of Technology,B.Tech,Computer Science,6,2027",
  "Aman Verma,aman.verma@example.com,+91 9123456780,Aman#Pass1,Data Science,XYZ College,BCA,Computer Applications,4,2027",
].join("\r\n");

const TEST_TEXT = {
  granted: "Test ready",
  waiting: "Waiting for access",
  none: "No test",
};
const testText = (t) => TEST_TEXT[t] || (t ? t[0].toUpperCase() + t.slice(1) : "");
// "MERN Stack Aptitude: Test ready · Python Developer: Waiting for access"
const testsText = (tests) => (tests || []).map((t) => `${t.role}: ${testText(t.result)}`).join(" · ");
// Rows written per request: keeps each one far inside the server's time limit.
const BATCH_ROWS = 25;
const SUMMED = ["created", "updated", "skipped", "testsGiven", "testsWaiting"];

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function download(name, text) {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Admin → Import students: upload an Excel sheet of students; each row becomes
// an account (email + password from the sheet) with its internship domain's
// aptitude test on the student's dashboard. The file is checked first and
// nothing is saved until "Import" — the admin confirms which role's test each
// domain gets, and whether access starts now.
export default function AdminStudentImport() {
  usePageMeta({ title: "Import Students | Crix Technology" });
  const navigate = useNavigate();
  const { logout } = useContext(UserContext);
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [check, setCheck] = useState(null); // the dry-run answer
  const [result, setResult] = useState(null); // the import's answer
  const [domainChoice, setDomainChoice] = useState({}); // domain key -> role id | ""
  const [grantNow, setGrantNow] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [progress, setProgress] = useState(null); // { done, total } while importing

  const failed = (res) => {
    setError(res.error || "Something went wrong.");
    if (!getAdminToken()) { logout(); navigate("/admin", { replace: true }); }
  };

  const onFile = async (e) => {
    const chosen = e.target.files && e.target.files[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!chosen || busy) return;
    setFile(chosen);
    setCheck(null);
    setResult(null);
    setError("");
    setBusy("check");
    const res = await adminImportStudents(chosen, { commit: false });
    setBusy("");
    if (!res.ok) { failed(res); return; }
    setCheck(res);
    setDomainChoice(Object.fromEntries((res.domains || []).map((d) => [d.key, d.openingId || ""])));
  };

  const openings = check ? check.openings || [] : [];
  const ready = check ? check.summary.ready : 0;
  // Tests to be given: one per student whose (first) domain has a role.
  const withTest = useMemo(
    () => (check ? (check.domains || []).reduce((sum, d) => sum + (domainChoice[d.key] ? d.count : 0), 0) : 0),
    [check, domainChoice],
  );
  const unmatched = check ? (check.domains || []).filter((d) => !domainChoice[d.key]) : [];
  const problemRows = check ? check.rows.filter((r) => r.errors.length) : [];
  // Existing accounts whose name or mobile differ from the sheet: test given anyway.
  const noteRows = check ? check.rows.filter((r) => r.note && !r.errors.length) : [];

  const runImport = async () => {
    if (!file || busy || !ready) return;
    const lines = [
      `Import ${ready} student${ready === 1 ? "" : "s"}?`,
      check.summary.newAccounts ? `• ${check.summary.newAccounts} new account${check.summary.newAccounts === 1 ? "" : "s"} will be created with the passwords in the sheet.` : "",
      check.summary.existingAccounts ? `• ${check.summary.existingAccounts} already ha${check.summary.existingAccounts === 1 ? "s an account" : "ve accounts"} (found by email): no new account or password, the account isn't changed — they just get their domain's test.` : "",
      withTest ? `• ${withTest} aptitude test${withTest === 1 ? "" : "s"} will be given — one per student, for the first domain they chose${grantNow ? " — open now, and each student is emailed" : ", locked until you give access in Job applicants"}.` : "",
      problemRows.length ? `• ${problemRows.length} row${problemRows.length === 1 ? "" : "s"} with problems will be skipped.` : "",
    ].filter(Boolean);
    if (!window.confirm(lines.join("\n"))) return;
    setBusy("import");
    setError("");
    // In slices of rows, one request each; the totals add up as they go.
    const total = check.summary.rows;
    const done = { summary: Object.fromEntries(SUMMED.map((k) => [k, 0])), rows: [] };
    let stopped = "";
    for (let from = 0; from < total; from += BATCH_ROWS) {
      setProgress({ done: from, total });
      const res = await adminImportStudents(file, { commit: true, grantNow, mustChangePassword, domains: domainChoice, from, to: from + BATCH_ROWS });
      if (!res.ok) {
        stopped = `${res.error || "Something went wrong."} The import stopped before row ${from + 2}. Everything before it is saved — upload the same file again to finish: students already imported are recognised and get no second test.`;
        if (!getAdminToken()) { logout(); navigate("/admin", { replace: true }); return; }
        break;
      }
      for (const k of SUMMED) done.summary[k] += res.summary[k] || 0;
      done.rows.push(...res.rows);
    }
    setProgress(null);
    setBusy("");
    setResult(done);
    setError(stopped);
    setCheck(null);
    setFile(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const reset = () => { setCheck(null); setResult(null); setFile(null); setError(""); };

  const downloadReport = () => {
    const head = ["row", "name", "email", "mobile", "domain", "other domains chosen (not used)", "account", "result", "test", "problems"];
    const body = result.rows.map((r) => [r.row, r.name, r.email, r.phone, r.domain, (r.otherDomains || []).join(", "), r.account, r.status, testsText(r.tests), r.errors.join("; ")].map(csvCell).join(","));
    download("crix-student-import-report.csv", [head.join(","), ...body].join("\r\n"));
  };

  return (
    <section className="section" style={{ paddingTop: 140 }}>
      <div className="wrap">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Admin</span>
            <h1 className="title-lg" style={{ margin: "14px 0 0" }}>Import students</h1>
            <p style={{ color: "var(--muted)", margin: "6px 0 0" }}>
              Upload an Excel sheet of students. Each one gets an account they log in to with the email and password in the sheet, and the aptitude test for the internship domain they chose — nothing else.
            </p>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate("/admin")}>← Dashboard</button>
        </div>

        {result && (
          <div className="admin-form" role="status">
            <h3 style={{ margin: "0 0 14px" }}>{error ? "Import stopped part-way" : "Import finished"}</h3>
            {error && <p className="form-error" style={{ marginTop: 0 }}>{error}</p>}
            <div className="ref-stats ref-stats--admin" style={{ marginBottom: 18 }}>
              <div className="ref-stat"><b>{result.summary.created}</b><span>new accounts</span></div>
              <div className="ref-stat"><b>{result.summary.updated}</b><span>existing accounts updated</span></div>
              <div className="ref-stat"><b>{result.summary.testsGiven}</b><span>tests ready</span></div>
              <div className="ref-stat"><b>{result.summary.testsWaiting}</b><span>tests waiting for access</span></div>
              <div className="ref-stat"><b>{result.summary.skipped}</b><span>rows skipped</span></div>
            </div>
            {result.summary.testsWaiting > 0 && (
              <p className="form-note" style={{ margin: "0 0 12px" }}>
                Tests waiting for access are locked until you give it in <Link to="/admin/applicants">Job applicants</Link> (filter by “Waiting for test access”).
              </p>
            )}
            <div className="admin-list">
              {result.rows.map((r) => (
                <div className="admin-row" key={r.row}>
                  <div className="admin-row-main">
                    <b>{r.name || r.email || `Row ${r.row}`}</b>
                    <span className="admin-row-meta">
                      Row {r.row} · {r.email}{r.domain ? ` · ${r.domain}` : ""}
                      {r.otherDomains && r.otherDomains.length > 0 ? ` (also chose ${r.otherDomains.join(", ")} — not used)` : ""}
                    </span>
                    {r.errors.length > 0 && <span className="form-error" style={{ margin: 0 }}>{r.errors.join(" · ")}</span>}
                    {r.note && !r.errors.length && <span className="admin-row-meta">{r.note}</span>}
                  </div>
                  <div className="admin-row-main" style={{ textAlign: "right" }}>
                    <span>{r.status === "created" ? "Account created" : r.status === "updated" ? "Existing account" : "Skipped"}</span>
                    {r.tests && r.tests.length > 0 && <span className="admin-row-meta">{testsText(r.tests)}</span>}
                  </div>
                </div>
              ))}
            </div>
            <div className="admin-actions" style={{ marginTop: 16 }}>
              <button className="btn btn-solid" onClick={downloadReport}>Download the report (CSV)</button>
              <button className="btn btn-ghost" onClick={reset}>Import another file</button>
            </div>
          </div>
        )}

        {!result && (
          <div className="admin-form">
            <h3 style={{ margin: "0 0 10px" }}>1. Choose the file</h3>
            <p className="form-note" style={{ margin: "0 0 8px" }}>
              First row: <b>name, email, mobile, password, domain</b>. Optional: college, course, department, semester, passing year.
              Passwords need 8–72 characters. A student whose email already has an account isn't given a new one or a new password, and the account
              isn't changed — they just get their domain's test, even if the account's name or mobile differ from the sheet (those are listed for you). Students log in with their email or their mobile number, so each number must be on one account only.
              A 10-digit mobile number is taken as Indian (+91). Up to 1000 students per file.
              A domain cell can list several domains separated by commas (as a Google Form exports them) — only the first one counts: the student gets
              that domain's test and no other.
              Google Form exports work as they are: extra columns (timestamp, score, answers) are ignored.
            </p>
            <p className="form-note" style={{ margin: "0 0 14px" }}>
              Each domain is matched to a role in <Link to="/admin/job-openings">Job openings</Link>, whose test settings and technical question set it uses.
              Keep a role <b>Closed</b> to use it only for imported students — it then never shows on the public careers page.
            </p>
            <div className="admin-actions">
              <label className="btn btn-solid" style={{ cursor: busy ? "wait" : "pointer" }}>
                {busy === "check" ? "Checking…" : file ? "Choose a different file" : "Choose a file (.xlsx or .csv)"}
                <input ref={fileRef} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={onFile} disabled={!!busy} style={{ display: "none" }} />
              </label>
              <button type="button" className="btn btn-ghost" onClick={() => download("crix-student-import-template.csv", TEMPLATE)}>Download a template</button>
            </div>
            {file && <p className="form-note" style={{ margin: "12px 0 0" }}>File: <b>{file.name}</b></p>}
            {error && <p className="form-error">{error}</p>}
          </div>
        )}

        {check && (
          <>
            <div className="admin-form" style={{ marginTop: 24 }}>
              <h3 style={{ margin: "0 0 14px" }}>2. Check what will be imported</h3>
              <div className="ref-stats ref-stats--admin" style={{ marginBottom: 6 }}>
                <div className="ref-stat"><b>{check.summary.rows}</b><span>rows in the file</span></div>
                <div className="ref-stat"><b>{check.summary.newAccounts}</b><span>new accounts</span></div>
                <div className="ref-stat"><b>{check.summary.existingAccounts}</b><span>already have an account</span></div>
                <div className="ref-stat"><b>{withTest}</b><span>tests to give</span></div>
                {check.summary.moreThanOneDomain > 0 && (
                  <div className="ref-stat"><b>{check.summary.moreThanOneDomain}</b><span>chose several domains — first one used</span></div>
                )}
                <div className="ref-stat"><b>{check.summary.withProblems}</b><span>rows with problems</span></div>
              </div>
              {check.summary.existingAccounts > 0 && (
                <p className="form-note" style={{ margin: "8px 0 0" }}>
                  These students already have an account (found by their email): no new account or password is made and the account isn't
                  changed — they just get their domain's test.
                </p>
              )}
              {noteRows.length > 0 && (
                <details style={{ marginTop: 10 }}>
                  <summary className="form-note" style={{ cursor: "pointer" }}>
                    {noteRows.length} existing account{noteRows.length === 1 ? " has" : "s have"} a different name or mobile from the sheet — they still get their test
                  </summary>
                  <ul className="dash-list">
                    {noteRows.map((r) => <li key={r.row}>Row {r.row} ({r.email}): {r.note}</li>)}
                  </ul>
                </details>
              )}
            </div>

            {check.domains.length > 0 && (
              <div className="admin-form" style={{ marginTop: 24 }}>
                <h3 style={{ margin: "0 0 6px" }}>3. Which test each domain gets</h3>
                <p className="form-note" style={{ margin: "0 0 14px" }}>Matched automatically where a role's name fits. Change any of them, or choose “No test”.</p>
                {check.domains.map((d) => (
                  <div className="field" key={d.key}>
                    <label htmlFor={`dom-${d.key}`}>{d.label} <span style={{ color: "var(--muted)", fontWeight: 400 }}>· {d.count} student{d.count === 1 ? "" : "s"}</span></label>
                    <select id={`dom-${d.key}`} className="admin-select" style={{ width: "100%" }} value={domainChoice[d.key] || ""}
                      onChange={(e) => setDomainChoice((c) => ({ ...c, [d.key]: e.target.value }))}>
                      <option value="">— No test —</option>
                      {openings.map((o) => (
                        <option key={o._id} value={o._id}>{o.title}{o.audience === "free" ? " (old free-internship role — not editable in Job openings)" : o.status === "closed" ? " (closed — not on the careers page)" : ""}</option>
                      ))}
                    </select>
                  </div>
                ))}
                {unmatched.length > 0 && (
                  <p className="form-error" style={{ marginTop: 4 }}>
                    {unmatched.map((d) => d.label).join(", ")} {unmatched.length === 1 ? "has" : "have"} no test yet. Pick a role above, or add one in <Link to="/admin/job-openings">Job openings</Link> and upload the file again.
                  </p>
                )}
              </div>
            )}

            {problemRows.length > 0 && (
              <div className="admin-form" style={{ marginTop: 24 }}>
                <h3 style={{ margin: "0 0 6px" }}>Rows that will be skipped</h3>
                <p className="form-note" style={{ margin: "0 0 12px" }}>Fix these in the sheet and upload it again, or import the rest now and upload just these later.</p>
                <ul className="dash-list">
                  {problemRows.map((r) => <li key={r.row}>Row {r.row}{r.email ? ` (${r.email})` : ""}: {r.errors.join("; ")}</li>)}
                </ul>
              </div>
            )}

            <div className="admin-form" style={{ marginTop: 24 }}>
              <h3 style={{ margin: "0 0 12px" }}>{check.domains.length > 0 ? "4" : "3"}. Import</h3>
              <label className="check-row">
                <input type="checkbox" checked={grantNow} onChange={(e) => setGrantNow(e.target.checked)} />
                <span>Open the tests now — students can take them straight away and are emailed. (Off: they stay locked until you give access in Job applicants.)</span>
              </label>
              <label className="check-row" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={mustChangePassword} onChange={(e) => setMustChangePassword(e.target.checked)} />
                <span>Ask new students to choose their own password after their first login (recommended — the sheet's passwords are known to whoever has the file)</span>
              </label>
              {error && <p className="form-error">{error}</p>}
              <div className="admin-actions" style={{ marginTop: 16 }}>
                <button className="btn btn-solid" disabled={!!busy || !ready} onClick={runImport}>
                  {busy === "import" ? `Importing… ${progress ? `${Math.min(progress.done, progress.total)} of ${progress.total} rows` : ""}` : ready ? `Import ${ready} student${ready === 1 ? "" : "s"}` : "Nothing to import"}
                </button>
                <button className="btn btn-ghost" disabled={!!busy} onClick={reset}>Cancel</button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
