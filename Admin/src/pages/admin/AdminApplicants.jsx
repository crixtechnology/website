import { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getAdminToken, adminGetJobApplications, adminGetJobApplication, adminSetJobApplicationStatus, adminAllowRetest,
  adminExportJobApplications, adminGetJobOpenings, adminGetTestSnapshot, adminGetApplicationCv,
  adminBulkJobApplicationStatus, adminBulkDeleteJobApplications, adminGrantTestAccess, adminGiveTestAccess, adminRevokeTestAccess, adminGetUsers,
} from "../../services/api.js";
import { UserContext } from "../../context/UserContext.jsx";
import { usePageMeta } from "../../hooks/usePageMeta.js";
import { useDebouncedLoad } from "../../hooks/useDebouncedLoad.js";
import UserPicker from "../../components/UserPicker.jsx";

// Times are stored in UTC and always shown in Indian time.
const ist = (d) => (d ? `${new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })} IST` : "—");
const istTime = (d) => new Date(d).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });

const STATUS_PILL = {
  awaiting_access: "read", test_pending: "new", submitted: "new", shortlisted: "lifetime",
  interview_scheduled: "lifetime", selected: "lifetime", not_shortlisted: "expired", rejected: "expired",
};
const ENDED = { manual: "Submitted by the candidate", time_up: "Time ran out", violations: "Auto-submitted: too many violations" };
const VIOLATION = {
  fullscreen_exit: "Left full screen", tab_switch: "Switched tab or app", window_blur: "Window lost focus",
  copy: "Tried to copy", cut: "Tried to cut", paste: "Tried to paste", context_menu: "Right-click", shortcut: "Blocked shortcut",
  no_face: "No face in the webcam photo", multiple_faces: "More than one face in the webcam photo", webcam_off: "Webcam stopped",
};
// What can be done from each status (mirrors the server's ACTIONS).
const CAN = {
  shortlist: ["submitted", "not_shortlisted"],
  not_shortlist: ["submitted"],
  schedule_interview: ["submitted", "shortlisted", "interview_scheduled"],
  select: ["shortlisted", "interview_scheduled"],
  reject: ["shortlisted", "interview_scheduled"],
};
// When a finished test can be reset for a retake (mirrors the server's RETEST_FROM).
const RETEST_FROM = ["submitted", "shortlisted", "not_shortlisted", "rejected"];

// A student's education, on one line: "Gujarat University · B.Com, Commerce · Semester 4 · passing 2028".
const hasEducation = (e) => !!e && !!(e.college || e.course || e.department || e.semester || e.passingYear);
function educationLine(e) {
  const semester = e.semester === "graduated" ? "Graduated" : e.semester ? `Semester ${e.semester}` : "";
  return [e.college, [e.course, e.department].filter(Boolean).join(", "), semester, e.passingYear ? `passing ${e.passingYear}` : ""].filter(Boolean).join(" · ");
}

// "2026-10-14T15:30" typed as Indian time -> the moment in UTC.
const istInputToIso = (value) => (value ? new Date(`${value}:00+05:30`).toISOString() : "");
const isoToIstInput = (iso) => {
  if (!iso) return "";
  const shifted = new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 16);
};

/* ---------- one webcam snapshot (fetched with the admin's login) ---------- */
function Snapshot({ snapshot }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    let objectUrl = "";
    adminGetTestSnapshot(snapshot._id).then((res) => {
      if (!alive) return;
      if (res.ok) { objectUrl = URL.createObjectURL(res.blob); setUrl(objectUrl); }
      else setFailed(true);
    });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [snapshot._id]);
  return (
    <figure className={`snapshot${snapshot.flag ? " flagged" : ""}`}>
      {url ? <img src={url} alt={`Webcam snapshot at ${istTime(snapshot.at)}`} /> : <div className="snapshot-empty">{failed ? "File not available" : "Loading…"}</div>}
      <figcaption>{istTime(snapshot.at)}{snapshot.flag ? ` · ${VIOLATION[snapshot.flag] || snapshot.flag}` : ""}</figcaption>
    </figure>
  );
}

/* ---------- one applicant: the attempt review and the status actions ---------- */
function ApplicantReview({ id, onBack, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ kind: "", text: "" });
  const [interview, setInterview] = useState({ at: "", link: "" });
  const [note, setNote] = useState("");
  const [showAnswers, setShowAnswers] = useState(false);
  const [bonus, setBonus] = useState({ on: false, rupees: BONUS_DEFAULT });

  const load = async () => {
    const res = await adminGetJobApplication(id);
    if (res.ok) {
      setData(res);
      setInterview({ at: isoToIstInput(res.application.interviewAt), link: res.application.interviewLink || "" });
      setNote(res.application.adminNote || "");
      setError("");
    } else setError(res.error || "Could not load this applicant.");
  };
  useEffect(() => { load(); }, [id]);

  if (error) return <><button className="btn btn-ghost" onClick={onBack}>← All applicants</button><p className="form-error" style={{ marginTop: 16 }}>{error}</p></>;
  if (!data) return <p style={{ color: "var(--muted)" }}>Loading...</p>;

  const a = data.application;
  const t = a.attempt;
  const review = data.review;
  // A free internship has no interview round: it can be selected straight from the test.
  // The copy taken when they applied (free internships), else the profile as it is now.
  const education = hasEducation(a.education) ? a.education : hasEducation(a.user?.education) ? a.user.education : null;
  // Every position already taken by a selected applicant (selecting more is still allowed).
  const roleFull = !!a.opening?.positions && a.opening.positions.left === 0 && a.status !== "selected";
  const can = (action) => CAN[action].includes(a.status) || (action === "select" && a.status === "submitted" && a.opening?.audience === "free");
  // One "No" button instead of two that clashed (Not shortlisted / Reject):
  // after the test it marks the candidate not shortlisted; once shortlisted or
  // interviewed it closes the application as not selected (server action
  // "reject", whose message thanks them for interviewing).
  const declineAction = can("reject") ? "reject" : "not_shortlist";
  const declineLabel = declineAction === "reject" ? "Not selected" : "Not shortlisted";

  const openCv = async () => {
    const res = await adminGetApplicationCv(a._id);
    if (!res.ok) { setMsg({ kind: "error", text: res.error || "Could not open the CV." }); return; }
    // Downloaded rather than opened in a tab: a tab opened after the fetch would be popup-blocked.
    const url = URL.createObjectURL(res.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = a.cv.fileName || "cv.pdf";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const act = async (action, label, extra = {}) => {
    if (busy) return;
    const give = action === "select" ? bonusValue(bonus) : 0;
    if (action === "select" && !bonusValid(bonus)) { setMsg({ kind: "error", text: "Enter the bonus as a whole number of rupees (up to ₹1,00,000), or untick it." }); return; }
    if (!window.confirm(`${label} — ${a.user?.name || "this candidate"}? They will be emailed and notified on their dashboard.${give ? `\n\n₹${give} bonus credit is added to their wallet.` : ""}`)) return;
    setBusy(true);
    setMsg({ kind: "", text: "" });
    const res = await adminSetJobApplicationStatus(id, { action, note, ...extra, ...(give ? { bonusRupees: give } : {}) });
    setBusy(false);
    if (res.ok) { setMsg({ kind: "ok", text: `Done — the candidate is now "${res.application.statusLabel}" and has been notified.${res.bonus ? ` ₹${res.bonus} bonus credit was added to their wallet.` : ""}` }); await load(); onChanged && onChanged(); }
    else setMsg({ kind: "error", text: res.error || "Could not update the application." });
  };

  const giveAccess = async () => {
    if (busy) return;
    if (!window.confirm(`Give ${a.user?.name || "this candidate"} access to the ${a.opening?.title || ""} aptitude test? They will be emailed and notified on their dashboard.`)) return;
    setBusy(true);
    setMsg({ kind: "", text: "" });
    const res = await adminGrantTestAccess(id);
    setBusy(false);
    if (res.ok) { setMsg({ kind: "ok", text: "Done — the candidate can take the test now and has been notified." }); await load(); onChanged && onChanged(); }
    else setMsg({ kind: "error", text: res.error || "Could not give test access." });
  };

  const takeBackAccess = async () => {
    if (busy) return;
    if (!window.confirm(`Take back ${a.user?.name || "this candidate"}'s access to the ${a.opening?.title || ""} aptitude test? It leaves their dashboard until you give access again.`)) return;
    setBusy(true);
    setMsg({ kind: "", text: "" });
    const res = await adminRevokeTestAccess(id);
    setBusy(false);
    if (res.ok) { setMsg({ kind: "ok", text: "Done — the test is locked until you give access again." }); await load(); onChanged && onChanged(); }
    else setMsg({ kind: "error", text: res.error || "Could not take test access back." });
  };

  const canRetest = !!t && t.status === "submitted" && RETEST_FROM.includes(a.status);
  const retest = async () => {
    if (busy) return;
    if (!window.confirm(`Allow ${a.user?.name || "this candidate"} to retake the test? Their current score, answers and webcam photos are deleted, and they get a fresh paper.`)) return;
    setBusy(true);
    setMsg({ kind: "", text: "" });
    const res = await adminAllowRetest(id);
    setBusy(false);
    if (res.ok) { setMsg({ kind: "ok", text: "Done — the test is reset and the candidate has been notified to retake it." }); await load(); onChanged && onChanged(); }
    else setMsg({ kind: "error", text: res.error || "Could not reset the test." });
  };

  const schedule = () => {
    if (!interview.at) { setMsg({ kind: "error", text: "Choose the interview date and time." }); return; }
    if (!/^https?:\/\//i.test(interview.link.trim())) { setMsg({ kind: "error", text: "Enter the meeting link (starting with https://)." }); return; }
    act("schedule_interview", a.status === "interview_scheduled" ? "Reschedule the interview" : "Schedule the interview", { interviewAt: istInputToIso(interview.at), interviewLink: interview.link.trim() });
  };

  return (
    <>
      <button className="btn btn-ghost" onClick={onBack}>← All applicants</button>

      <div className="admin-form" style={{ marginTop: 20 }}>
        <h3 style={{ margin: "0 0 6px" }}>
          {a.user?.name || "Candidate"} <span className={`admin-pill ${STATUS_PILL[a.status] || "read"}`}>{a.statusLabel}</span>
        </h3>
        <p className="form-note" style={{ margin: "0 0 4px" }}>
          {a.opening?.title} · {a.user?.email}{a.user?.phone ? ` · ${a.user.phone}` : ""}
        </p>
        <p className="form-note" style={{ margin: 0 }}>
          Applied {ist(a.createdAt)}{a.testAccessAt ? ` · test access given ${ist(a.testAccessAt)}` : ""}
        </p>
        {a.cv ? (
          <p className="form-note" style={{ margin: "4px 0 0" }}>
            CV: <button type="button" className="link-btn" onClick={openCv}>{a.cv.fileName || "cv.pdf"}</button> · uploaded {ist(a.cv.uploadedAt)}
          </p>
        ) : a.opening?.audience === "free" ? <p className="form-note" style={{ margin: "4px 0 0" }}>No CV uploaded yet.</p> : null}
        {education && (
          <p className="form-note" style={{ margin: "4px 0 0" }}>
            {educationLine(education)}{a.education ? "" : " (from their profile now)"}
          </p>
        )}

        {a.status === "awaiting_access" && (
          <>
            <h3 style={{ margin: "22px 0 12px" }}>Test access</h3>
            <p className="form-note" style={{ margin: "0 0 12px" }}>This candidate has applied and is waiting. The test is free; giving access lets them take it once.</p>
            <div className="admin-actions">
              <button className="btn btn-solid" disabled={busy} onClick={giveAccess}>Give test access</button>
            </div>
          </>
        )}

        {a.status === "test_pending" && !t && (
          <>
            <h3 style={{ margin: "22px 0 12px" }}>Test access</h3>
            <p className="form-note" style={{ margin: "0 0 12px" }}>This candidate can take the test now but hasn't started it. You can lock it again until you give access back.</p>
            <div className="admin-actions">
              <button className="btn btn-ghost" disabled={busy} onClick={takeBackAccess}>Take back test access</button>
            </div>
          </>
        )}

        <h3 style={{ margin: "22px 0 12px" }}>Decision</h3>
        <div className="field"><label htmlFor="ap-note">Private note (only admins see it)</label>
          <input id="ap-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Strong on technical, weak on verbal" /></div>
        <div className="admin-actions">
          <button className="btn btn-solid" disabled={busy || !can("shortlist")} onClick={() => act("shortlist", "Shortlist")}>Shortlist</button>
          <button className="btn btn-ghost admin-danger" disabled={busy || !can(declineAction)}
            onClick={() => act(declineAction, declineAction === "reject" ? "Mark as not selected (close the application)" : "Mark as not shortlisted")}>{declineLabel}</button>
          <button className="btn btn-solid" disabled={busy || !can("select")} onClick={() => act("select", roleFull
            ? `All ${a.opening.positions.total} positions for this role are already filled. Select anyway (send the final offer)`
            : "Select (send the final offer)")}>Select</button>
          <button className="btn btn-ghost" disabled={busy || !canRetest} onClick={retest}>Allow retest</button>
        </div>
        {can("select") && <div style={{ marginTop: 10 }}><BonusToggle bonus={bonus} setBonus={setBonus} disabled={busy} /></div>}

        <h3 style={{ margin: "22px 0 12px" }}>Interview</h3>
        <div className="admin-form-grid admin-form-grid--2">
          <div className="field"><label htmlFor="ap-when">Date &amp; time (Indian time)</label>
            <input id="ap-when" type="datetime-local" value={interview.at} onChange={(e) => setInterview({ ...interview, at: e.target.value })} disabled={!can("schedule_interview")} /></div>
          <div className="field"><label htmlFor="ap-link">Meeting link</label>
            <input id="ap-link" type="url" value={interview.link} onChange={(e) => setInterview({ ...interview, link: e.target.value })} placeholder="https://meet.google.com/..." disabled={!can("schedule_interview")} /></div>
        </div>
        <div className="admin-actions">
          <button className="btn btn-solid" disabled={busy || !can("schedule_interview")} onClick={schedule}>
            {a.status === "interview_scheduled" ? "Reschedule interview" : "Schedule interview"}
          </button>
          {a.interviewAt && <span className="form-note" style={{ margin: 0 }}>Currently: {ist(a.interviewAt)}</span>}
        </div>
        {msg.text && <p className={msg.kind === "ok" ? "ref-ok" : "form-error"} role="status" style={{ marginTop: 14 }}>{msg.text}</p>}
      </div>

      {!t ? (
        <p style={{ color: "var(--muted)", marginTop: 24 }}>{a.status === "test_pending" ? "The candidate hasn't started the test yet." : "No test yet — give this candidate test access above when you're ready."}</p>
      ) : (
        <>
          <div className="ref-stats ref-stats--admin" style={{ marginTop: 28 }}>
            <div className="ref-stat ref-stat--accent"><b>{t.score ?? "—"}{t.maxScore != null ? ` / ${t.maxScore}` : ""}</b><span>Score</span></div>
            <div className="ref-stat"><b>{t.passed == null ? "—" : t.passed ? "Yes" : "No"}</b><span>Cleared cut-off</span></div>
            <div className="ref-stat"><b>{t.correctCount ?? "—"}</b><span>Correct</span></div>
            <div className="ref-stat"><b>{t.wrongCount ?? "—"}</b><span>Wrong</span></div>
            <div className="ref-stat"><b>{t.violationCount}</b><span>Violations</span></div>
            <div className="ref-stat"><b>{review.snapshots.length}</b><span>Webcam photos</span></div>
          </div>
          <p className="form-note">
            Started {ist(t.startedAt)} · {t.status === "submitted" ? `${ENDED[t.submitReason] || "Submitted"} at ${ist(t.submittedAt)}` : "Still in progress"}
            {" "}· {review.device || "Unknown device"} · {review.browser || "Unknown browser"} · IP {review.ip || "—"}{review.viaDesktopApp ? " · desktop app" : ""}
          </p>
          <p className="form-note">
            Accepted the test rules &amp; webcam monitoring: {review.consentAt ? ist(review.consentAt) : "not recorded"}
            {" "}· Confirmed 18 or older: {review.adultConfirmedAt ? ist(review.adultConfirmedAt) : "not recorded"}
          </p>

          {t.categoryScores && (
            <>
              <h3 style={{ margin: "28px 0 12px", fontSize: "1.05rem" }}>Category-wise score</h3>
              <div className="admin-list">
                {Object.entries(t.categoryScores).map(([key, c]) => (
                  <div className="admin-row" key={key}>
                    <div className="admin-row-main"><b>{c.label}</b>
                      <span className="admin-row-meta">{c.correct} correct · {c.wrong} wrong · {c.skipped} not answered · of {c.total}</span></div>
                    <div className="admin-row-main" style={{ textAlign: "right" }}><b>{c.score} / {c.max}</b></div>
                  </div>
                ))}
              </div>
            </>
          )}

          <h3 style={{ margin: "28px 0 12px", fontSize: "1.05rem" }}>Violation timeline</h3>
          {review.violations.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>No violations were recorded.</p>
          ) : (
            <div className="admin-list">
              {review.violations.map((v) => (
                <div className="admin-row" key={v._id}>
                  <div className="admin-row-main">
                    <b>{VIOLATION[v.type] || v.type} {v.counted ? <span className="admin-pill expired">counted</span> : <span className="admin-pill read">logged only</span>}</b>
                    <span className="admin-row-meta">{ist(v.at)} ({istTime(v.at)}){v.detail ? ` · ${v.detail}` : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <h3 style={{ margin: "28px 0 12px", fontSize: "1.05rem" }}>Webcam snapshots</h3>
          {review.snapshots.length === 0
            ? <p style={{ color: "var(--muted)" }}>No webcam photos were taken.</p>
            : <div className="snapshot-grid">{review.snapshots.map((s) => <Snapshot key={s._id} snapshot={s} />)}</div>}

          <h3 style={{ margin: "28px 0 12px", fontSize: "1.05rem" }}>Answers</h3>
          <button className="btn btn-ghost" onClick={() => setShowAnswers((v) => !v)}>{showAnswers ? "Hide the answers" : `Show all ${review.questions.length} answers`}</button>
          {showAnswers && (
            <div className="admin-list" style={{ marginTop: 14 }}>
              {review.questions.map((q) => (
                <div className="admin-row" key={q.number}>
                  <div className="admin-row-main">
                    <b style={{ whiteSpace: "pre-wrap" }}>
                      {q.number}. {q.text}{" "}
                      <span className={`admin-pill ${q.outcome === "correct" ? "lifetime" : q.outcome === "wrong" ? "expired" : "read"}`}>{q.outcome === "skipped" ? "not answered" : q.outcome}</span>
                      {q.marked && <> <span className="admin-pill new">marked for review</span></>}
                      {q.generated && <> <span className="admin-pill read" title="Written for this candidate with fresh values, not taken from the question bank">generated</span></>}
                    </b>
                    <span className="admin-row-meta">{q.categoryLabel}</span>
                    <span className="admin-row-meta">
                      {q.options.map((o, i) => (
                        <span key={i} className={i === q.correct ? "question-answer" : i === q.selected ? "question-wrong" : undefined}>
                          {String.fromCharCode(65 + i)}. {o}{i === q.correct ? " ✓" : ""}{i === q.selected ? " (chosen)" : ""}{i < q.options.length - 1 ? "  ·  " : ""}
                        </span>
                      ))}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ---------- the applicants list ---------- */
/* ---------- give a specific student test access, directly ----------
   For a student who hasn't applied (or whose application is waiting): pick the
   student and the role, and they can take that role's test straight away. They
   are emailed and notified, and confirm they're 18+ when they start. */
function GiveTestAccess({ openings, onGiven }) {
  const [students, setStudents] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [openingId, setOpeningId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    adminGetUsers().then((res) => {
      setStudentsLoading(false);
      if (res.ok) setStudents((res.users || []).filter((u) => u.role !== "admin"));
    });
  }, []);

  const give = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!user) { setError("Choose the student."); return; }
    if (!openingId) { setError("Choose the role."); return; }
    const role = openings.find((o) => o._id === openingId);
    if (!window.confirm(`Give ${user.name || user.email} access to the ${role ? role.title : ""} aptitude test? They will be emailed and notified.`)) return;
    setBusy(true);
    setError("");
    const res = await adminGiveTestAccess({ userId: user._id, openingId });
    setBusy(false);
    if (res.ok) {
      setUser(null);
      setOpeningId("");
      onGiven(`${user.name || user.email} can take the ${role ? role.title : ""} test now and has been notified.`);
    } else setError(res.error || "Could not give test access.");
  };

  return (
    <form className="admin-form" onSubmit={give} style={{ marginTop: 28 }}>
      <h3 style={{ margin: "0 0 6px" }}>Give a student test access</h3>
      <p className="form-note" style={{ margin: "0 0 14px" }}>
        The test is free. Pick a student (they need an account) and a role — they can take that role's test once, from My Dashboard.
      </p>
      <div className="admin-form-grid admin-form-grid--2">
        <div className="field"><label htmlFor="ta-student">Student</label>
          <UserPicker id="ta-student" users={students} loading={studentsLoading} value={user} onChange={(u) => { setUser(u); setError(""); }} /></div>
        <div className="field"><label htmlFor="ta-role">Role</label>
          <select id="ta-role" value={openingId} onChange={(e) => { setOpeningId(e.target.value); setError(""); }}>
            <option value="">Choose a role...</option>
            {openings.map((o) => <option key={o._id} value={o._id}>{o.title}{o.status === "closed" ? " (closed)" : ""}</option>)}
          </select></div>
      </div>
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-solid" type="submit" disabled={busy}>{busy ? "Giving access..." : "Give test access"}</button>
    </form>
  );
}

// Decisions for every ticked applicant at once, and the statuses each one works
// from (the server's BULK_ACTIONS in routes/adminCareers.js).
const BULK = {
  select: { label: "Select", from: ["submitted", "shortlisted", "interview_scheduled"], done: "selected" },
  shortlist: { label: "Shortlist", from: ["submitted", "not_shortlisted"], done: "shortlisted" },
  reject: { label: "Reject", from: ["submitted", "shortlisted", "interview_scheduled"], done: "rejected" },
};
const BULK_SLICE = 25; // the most the server takes per request

// Optional wallet credit added when selecting (server: utils/wallet.js grantSelectionBonus).
const BONUS_DEFAULT = 300;
const bonusValue = (b) => (b.on ? Number(b.rupees) : 0);
const bonusValid = (b) => !b.on || (Number.isInteger(Number(b.rupees)) && Number(b.rupees) > 0 && Number(b.rupees) <= 100000);
function BonusToggle({ bonus, setBonus, disabled, each }) {
  return (
    <label className="check-row" style={{ margin: 0 }}>
      <input type="checkbox" checked={bonus.on} disabled={disabled} onChange={(e) => setBonus({ ...bonus, on: e.target.checked })} />
      <span>With Select, add ₹
        <input type="number" min={1} max={100000} step={1} value={bonus.rupees} disabled={disabled || !bonus.on} aria-label="Bonus credit in rupees"
          onChange={(e) => setBonus({ ...bonus, rupees: e.target.value })} style={{ width: 80, margin: "0 4px", padding: "2px 6px", background: "transparent", color: "inherit", border: "1px solid var(--border, rgba(127,127,127,.45))", borderRadius: 6, font: "inherit" }} />
        bonus credit to {each ? "each one's" : "their"} wallet</span>
    </label>
  );
}
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export default function AdminApplicants() {
  usePageMeta({ title: "Applicants | Crix Technology" });
  const navigate = useNavigate();
  const { logout } = useContext(UserContext);
  const [applications, setApplications] = useState([]);
  const [summary, setSummary] = useState(null);
  const [statuses, setStatuses] = useState({});
  const [openings, setOpenings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [openingId, setOpeningId] = useState("");
  const [openId, setOpenId] = useState(null); // the applicant being reviewed
  const [exporting, setExporting] = useState(false);
  const [rowBusy, setRowBusy] = useState("");
  const [notice, setNotice] = useState({ kind: "", text: "" });
  const [ticked, setTicked] = useState(() => new Set());
  const [bulk, setBulk] = useState(null); // { action, done, total } while a bulk decision runs
  const [bonus, setBonus] = useState({ on: false, rupees: BONUS_DEFAULT });

  const filters = { q, status, openingId };
  const load = async (f) => {
    setLoading(true);
    const res = await adminGetJobApplications(f);
    setLoading(false);
    if (res.ok) { setApplications(res.applications || []); setSummary(res.summary); setStatuses(res.statuses || {}); setError(""); }
    else {
      setError(res.error || "Could not load the applicants.");
      if (!getAdminToken()) { logout(); navigate("/admin", { replace: true }); }
    }
  };
  useDebouncedLoad((key) => load(JSON.parse(key)), JSON.stringify(filters));
  useEffect(() => { adminGetJobOpenings().then((res) => { if (res.ok) setOpenings(res.openings || []); }); }, []);

  const giveAccess = async (a) => {
    if (rowBusy) return;
    if (!window.confirm(`Give ${a.user?.name || "this candidate"} access to the ${a.opening?.title || ""} aptitude test? They will be emailed and notified.`)) return;
    setRowBusy(a._id);
    setNotice({ kind: "", text: "" });
    const res = await adminGrantTestAccess(a._id);
    setRowBusy("");
    if (res.ok) { setNotice({ kind: "ok", text: `${a.user?.name || "The candidate"} can take the test now and has been notified.` }); load(filters); }
    else setNotice({ kind: "error", text: res.error || "Could not give test access." });
  };

  // Only applicants on screen count, so one hidden by a filter is never decided by accident.
  const picked = applications.filter((a) => ticked.has(a._id));
  const tick = (id, on) => setTicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const canBulk = (action) => picked.filter((a) => BULK[action].from.includes(a.status));

  const decide = async (action) => {
    const list = canBulk(action);
    if (bulk || !list.length) return;
    const give = action === "select" ? bonusValue(bonus) : 0;
    if (action === "select" && !bonusValid(bonus)) { setNotice({ kind: "error", text: "Enter the bonus as a whole number of rupees (up to ₹1,00,000), or untick it." }); return; }
    const skipped = picked.length - list.length;
    const roles = [...new Set(list.map((a) => a.opening?.title || "a role"))];
    const early = action === "select" ? list.filter((a) => a.status === "submitted" && a.opening?.audience !== "free").length : 0;
    const full = action === "select" ? [...new Set(list.filter((a) => a.opening?.positions && a.opening.positions.left === 0).map((a) => a.opening.title))] : [];
    const lines = [
      `${BULK[action].label} ${plural(list.length, "applicant")} for ${roles.length > 3 ? `${roles.length} roles` : roles.join(", ")}?`,
      "Each one is emailed and notified on their dashboard straight away. This can't be undone for everyone at once.",
      early ? `${early} ${early === 1 ? "has" : "have"} only taken the test: they are selected without a shortlist or interview.` : "",
      full.length ? `All positions are already filled for: ${full.join(", ")}.` : "",
      give ? `₹${give} bonus credit is added to each selected applicant's wallet (₹${(give * list.length).toLocaleString("en-IN")} in all).` : "",
      skipped ? `${plural(skipped, "other ticked applicant")} will be skipped: their status doesn't allow this.` : "",
    ].filter(Boolean);
    if (!window.confirm(lines.join("\n\n"))) return;

    setNotice({ kind: "", text: "" });
    const ids = list.map((a) => a._id);
    let done = 0;
    let credited = 0;
    let error = "";
    for (let i = 0; i < ids.length; i += BULK_SLICE) {
      setBulk({ action, done: i, total: ids.length });
      const res = await adminBulkJobApplicationStatus(ids.slice(i, i + BULK_SLICE), action, give ? { bonusRupees: give } : {});
      if (!res.ok) { error = res.error || "Could not update the applications."; break; }
      done += res.done.length;
      credited += res.done.filter((d) => d.bonus).length;
    }
    setBulk(null);
    setTicked(new Set());
    const left = ids.length - done;
    setNotice(error
      ? { kind: "error", text: `${error} ${done} of ${ids.length} were ${BULK[action].done} before it stopped; the list below is up to date.` }
      : { kind: "ok", text: `${plural(done, "applicant")} ${BULK[action].done} and notified.${credited ? ` ₹${give} bonus credit added to ${credited === 1 ? "1 wallet" : `${credited} wallets`}.` : ""}${left ? ` ${left} had already changed and ${left === 1 ? "was" : "were"} left alone.` : ""}` });
    load(filters);
  };

  // Deletes the ticked applications for good: no email, the account stays.
  const removeTicked = async () => {
    if (bulk || !picked.length) return;
    const ids = picked.map((a) => a._id);
    const names = picked.slice(0, 5).map((a) => a.user?.name || "an applicant").join(", ");
    if (!window.confirm([
      `Delete ${plural(ids.length, "application")} for good? (${names}${ids.length > 5 ? ", …" : ""})`,
      "Each one's test, answers, webcam photos and CV are deleted too. The students are not emailed, and their accounts stay. This can't be undone.",
    ].join("\n\n"))) return;
    setNotice({ kind: "", text: "" });
    let done = 0;
    let error = "";
    const reasons = [];
    for (let i = 0; i < ids.length; i += BULK_SLICE) {
      setBulk({ action: "delete", done: i, total: ids.length });
      const res = await adminBulkDeleteJobApplications(ids.slice(i, i + BULK_SLICE));
      if (!res.ok) { error = res.error || "Could not delete the applications."; break; }
      done += res.done.length;
      reasons.push(...res.skipped.map((x) => x.reason));
    }
    setBulk(null);
    setTicked(new Set());
    const running = reasons.filter((r) => r === "test in progress").length;
    const stuck = reasons.filter((r) => r === "storage").length;
    setNotice(error
      ? { kind: "error", text: `${error} ${done} of ${ids.length} were deleted before it stopped; the list below is up to date.` }
      : { kind: done ? "ok" : "error", text: [
        `${plural(done, "application")} deleted.`,
        running ? `${running} skipped: their test is still in progress.` : "",
        stuck ? `${stuck} skipped: their files couldn't be deleted just now. Try again in a few minutes.` : "",
      ].filter(Boolean).join(" ") });
    load(filters);
  };

  const exportExcel = async () => {
    if (exporting) return;
    setExporting(true);
    const res = await adminExportJobApplications(filters);
    setExporting(false);
    if (!res.ok) { setError(res.error || "Could not export."); return; }
    const url = URL.createObjectURL(res.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.filename || "crix-applicants.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className="section" style={{ paddingTop: 140 }}>
      <div className="wrap">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Admin</span>
            <h1 className="title-lg" style={{ margin: "14px 0 0" }}>Applicants</h1>
            <p style={{ color: "var(--muted)", margin: "6px 0 0" }}>Everyone who applied for a role on the website. The test is free and only opens once you give a candidate test access — on their application, or directly below.
              Free-internship applications made through the Google Form are in that form's responses, not here.</p>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate("/admin")}>← Dashboard</button>
        </div>

        {openId ? (
          <ApplicantReview id={openId} onBack={() => setOpenId(null)} onChanged={() => load(filters)} />
        ) : (
          <>
            {summary && (
              <div className="ref-stats ref-stats--admin">
                <div className="ref-stat"><b>{summary.totalApplicants}</b><span>Total applicants</span></div>
                <div className="ref-stat"><b>{summary.awaitingAccess}</b><span>Waiting for test access</span></div>
                <div className="ref-stat"><b>{summary.testsSubmitted}</b><span>Tests submitted</span></div>
                <div className="ref-stat"><b>{summary.averageScore ?? "—"}</b><span>Average score</span></div>
                <div className="ref-stat"><b>{summary.shortlisted}</b><span>Shortlisted</span></div>
                <div className="ref-stat ref-stat--accent"><b>{summary.selected}</b><span>Selected</span></div>
              </div>
            )}

            <GiveTestAccess openings={openings} onGiven={(text) => { setNotice({ kind: "ok", text }); load(filters); }} />
            {notice.text && <p className={notice.kind === "ok" ? "ref-ok" : "form-error"} role="status" style={{ marginTop: 14 }}>{notice.text}</p>}

            <div className="admin-filters" style={{ marginTop: 28 }}>
              <input className="admin-search" type="search" style={{ margin: 0 }} placeholder="Search by name, email or phone..."
                value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search applicants" />
              <select className="admin-select" value={openingId} onChange={(e) => setOpeningId(e.target.value)} aria-label="Filter by role">
                <option value="">All roles</option>
                {openings.map((o) => (
                  <option key={o._id} value={o._id}>{o.title}{o.positions ? ` (${o.positions.filled}/${o.positions.total} filled)` : ""}</option>
                ))}
              </select>
              <select className="admin-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
                <option value="">All statuses</option>
                {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <button className="btn btn-ghost" onClick={exportExcel} disabled={exporting}>{exporting ? "Preparing…" : "Export to Excel"}</button>
            </div>

            {loading ? (
              <p style={{ color: "var(--muted)", marginTop: 20 }}>Loading...</p>
            ) : error ? (
              <p className="form-error">{error}</p>
            ) : applications.length === 0 ? (
              <p style={{ color: "var(--muted)", marginTop: 20 }}>{q || status || openingId ? "No applicants match that." : "No applicants yet."}</p>
            ) : (
              <>
              <div className="admin-actions" style={{ marginTop: 20, alignItems: "center" }}>
                <label className="check-row" style={{ margin: 0 }}>
                  <input type="checkbox" disabled={!!bulk} checked={picked.length === applications.length}
                    ref={(el) => { if (el) el.indeterminate = picked.length > 0 && picked.length < applications.length; }}
                    onChange={(e) => setTicked(e.target.checked ? new Set(applications.map((a) => a._id)) : new Set())} />
                  <span>{picked.length ? `${picked.length} of ${applications.length} ticked` : `Select all ${applications.length} shown`}</span>
                </label>
                {picked.length > 0 && Object.keys(BULK).map((action) => {
                  const n = canBulk(action).length;
                  return (
                    <button key={action} className={`btn ${action === "select" ? "btn-solid" : "btn-ghost"}${action === "reject" ? " admin-danger" : ""}`}
                      disabled={!!bulk || !n} onClick={() => decide(action)}>
                      {bulk && bulk.action === action ? `Working… ${bulk.done} of ${bulk.total}` : `${BULK[action].label} (${n})`}
                    </button>
                  );
                })}
                {canBulk("select").length > 0 && <BonusToggle bonus={bonus} setBonus={setBonus} disabled={!!bulk} each />}
                {picked.length > 0 && (
                  <button className="btn btn-ghost admin-danger" disabled={!!bulk} onClick={removeTicked}>
                    {bulk && bulk.action === "delete" ? `Deleting… ${bulk.done} of ${bulk.total}` : `Delete (${picked.length})`}
                  </button>
                )}
              </div>
              <p className="form-note" style={{ margin: "8px 0 0" }}>
                Choose a role above to take everyone who applied for it. Applicants who haven't finished their test can't be decided yet and are skipped. Delete removes the ticked applications for good, without emailing anyone.
              </p>
              <div className="admin-list" style={{ marginTop: 14 }}>
                {applications.map((a) => (
                  <div className="admin-row" key={a._id}>
                    <input type="checkbox" checked={ticked.has(a._id)} disabled={!!bulk} onChange={(e) => tick(a._id, e.target.checked)}
                      aria-label={`Tick ${a.user?.name || "applicant"}, ${a.opening?.title || "role"}`} />
                    <div className="admin-row-main" style={{ flex: "1 1 260px" }}>
                      <b>{a.user?.name || "—"} <span className={`admin-pill ${STATUS_PILL[a.status] || "read"}`}>{a.statusLabel}</span></b>
                      <span className="admin-row-meta">{a.opening?.title} · {a.user?.email}{a.user?.phone ? ` · ${a.user.phone}` : ""}</span>
                      <span className="admin-row-meta">
                        Applied {ist(a.createdAt)}
                        {a.interviewAt ? ` · interview ${ist(a.interviewAt)}` : ""}
                      </span>
                    </div>
                    <div className="admin-row-main" style={{ textAlign: "right" }}>
                      <span>Score: <b>{a.attempt && a.attempt.score != null ? `${a.attempt.score} / ${a.attempt.maxScore}` : "—"}</b></span>
                      <span className="admin-row-meta">
                        {a.attempt ? `${a.attempt.violationCount} violation${a.attempt.violationCount === 1 ? "" : "s"}${a.attempt.status === "in_progress" ? " · test in progress" : ""}` : "Test not taken"}
                      </span>
                    </div>
                    <div className="admin-row-actions" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {a.status === "awaiting_access" && (
                        <button className="btn btn-solid" disabled={!!rowBusy} onClick={() => giveAccess(a)}>
                          {rowBusy === a._id ? "Giving…" : "Give test access"}
                        </button>
                      )}
                      <button className="btn btn-ghost" onClick={() => { setOpenId(a._id); window.scrollTo(0, 0); }}>Review</button>
                    </div>
                  </div>
                ))}
              </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
