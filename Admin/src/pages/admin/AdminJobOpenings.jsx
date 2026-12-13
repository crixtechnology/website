import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getAdminToken, adminGetJobOpenings, adminCreateJobOpening, adminUpdateJobOpening, adminDeleteJobOpening,
} from "../../services/api.js";
import { UserContext } from "../../context/UserContext.jsx";
import { usePageMeta } from "../../hooks/usePageMeta.js";

// Which technical question bank a role's test draws from.
const TECH = [
  ["web", "Web Development"], ["fullstack", "Full Stack Development"], ["datascience", "Data Science"],
  ["frontend", "Frontend (React & JavaScript)"], ["python", "Python Programming"],
  ["webfundamentals", "Web Fundamentals (HTML, CSS, JS, HTTP)"], ["aiml", "AI / Machine Learning"],
];
const COUNT_FIELDS = [["quantitative", "Quantitative"], ["logical", "Logical reasoning"], ["verbal", "Verbal ability"], ["technical", "Technical"]];

const EMPTY_FORM = {
  title: "", summary: "", techCategory: "web", skills: "", responsibilities: "", eligibility: "",
  stipend: "Up to ₹6,000/month (performance based)", experience: "0–1 year (freshers welcome)", duration: "3 months", mode: "Remote / Ahmedabad",
  startsOn: "", group: "", positions: "", order: "", durationMinutes: "30", quantitative: "10", logical: "10", verbal: "10", technical: "10",
  marksPerQuestion: "1", cutoffScore: "0", testOpensAt: "", testClosesAt: "",
};

// The test window is typed and shown in India time whatever the browser's
// clock says: "2026-12-15T00:00" in the box is 15 Dec 2026, 12:00 am IST.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const istInputValue = (iso) => (iso ? new Date(new Date(iso).getTime() + IST_OFFSET_MS).toISOString().slice(0, 16) : "");
const isoFromIstInput = (value) => (value ? new Date(`${value}:00+05:30`).toISOString() : null);
const istLabel = (iso) =>
  new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) + " IST";
export function testWindowLine(test) {
  if (!test || (!test.opensAt && !test.closesAt)) return "";
  if (test.opensAt && test.closesAt) return `Test can be started ${istLabel(test.opensAt)} – ${istLabel(test.closesAt)}`;
  return test.opensAt ? `Test can be started from ${istLabel(test.opensAt)}` : `Test can be started until ${istLabel(test.closesAt)}`;
}

function openingToForm(o) {
  const c = o.test.questionCounts || {};
  return {
    title: o.title || "", summary: o.summary || "", techCategory: o.techCategory || "web",
    skills: (o.skills || []).join(", "),
    responsibilities: (o.responsibilities || []).join("\n"),
    eligibility: (o.eligibility || []).join("\n"),
    stipend: o.stipend || "", experience: o.experience || "", duration: o.duration || "", mode: o.mode || "",
    startsOn: o.startsOn || "", group: o.group || "",
    positions: o.positions ? String(o.positions.total) : "",
    order: String(o.order ?? ""), durationMinutes: String(o.test.durationMinutes),
    quantitative: String(c.quantitative ?? 0), logical: String(c.logical ?? 0), verbal: String(c.verbal ?? 0), technical: String(c.technical ?? 0),
    marksPerQuestion: String(o.test.marksPerQuestion), cutoffScore: String(o.test.cutoffScore ?? 0),
    testOpensAt: istInputValue(o.test.opensAt), testClosesAt: istInputValue(o.test.closesAt),
  };
}

const lines = (text) => text.split("\n").map((p) => p.trim()).filter(Boolean);

// "2 of 5 positions filled" — selected applicants fill a role's positions.
function positionsLine(p) {
  if (!p) return "Positions not set";
  return `${p.filled} of ${p.total} position${p.total === 1 ? "" : "s"} filled`;
}

// Every opening and the question-bank sizes, from one request. A Careers role
// has audience "general". Older free-internship openings (audience "free") may
// still be stored, but the Free Internship page no longer uses them — its roles
// are in the website's code — so they are left out of this page.
export function useJobOpenings() {
  const navigate = useNavigate();
  const { logout } = useContext(UserContext);
  const [openings, setOpenings] = useState([]);
  const [bank, setBank] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Latest logout/navigate without making `load` change identity (and refetch) each render.
  const leave = useRef(null);
  leave.current = () => { logout(); navigate("/admin", { replace: true }); };
  const load = useCallback(async () => {
    setLoading(true);
    const res = await adminGetJobOpenings();
    setLoading(false);
    if (res.ok) { setOpenings(res.openings || []); setBank(res.bank || {}); setError(""); }
    else {
      setError(res.error || "Could not load the job openings.");
      if (!getAdminToken()) leave.current();
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { openings, bank, loading, error, load };
}

// The add/edit form for one Careers role. `editing` is the role being edited,
// or null. `head` is shown above the fields; `title` is the heading.
// copyFrom: a role whose details fill the form as a NEW one (the list's Copy
// button) — the same role in another duration or batch then only needs what
// differs changed before Create. Its display order is left to "last".
// cancelable: always offer Cancel (the form is opened from an Add button and
// closes again), not only while editing or copying.
export function OpeningForm({ editing, copyFrom = null, onSaved, onCancel, head = null, title, cancelable = false }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editingId = editing ? editing._id : null;
  useEffect(() => {
    setForm(editing ? openingToForm(editing) : copyFrom ? { ...openingToForm(copyFrom), order: "" } : EMPTY_FORM);
    setError("");
  }, [editing, copyFrom]);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const onSubmit = async (e) => {
    e.preventDefault();
    if (saving) return; // Enter pressed twice, or a slow network
    if (!form.title.trim()) { setError("The title is required."); return; }
    const positions = Number(form.positions);
    if (!Number.isInteger(positions) || positions < 1 || positions > 1000) { setError("Enter how many positions this role has (1 to 1000)."); return; }
    if (form.testOpensAt && form.testClosesAt && form.testClosesAt <= form.testOpensAt) { setError("The test must close after it opens."); return; }
    setSaving(true);
    setError("");
    const payload = {
      title: form.title.trim(), summary: form.summary.trim(),
      skills: form.skills.split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
      responsibilities: lines(form.responsibilities), eligibility: lines(form.eligibility),
      stipend: form.stipend.trim(), experience: form.experience.trim(), duration: form.duration.trim(), mode: form.mode.trim(),
      startsOn: form.startsOn.trim(),
      positions,
      // No Display order box any more: an edited role keeps the place it had, a new one goes last.
      ...(form.order.trim() ? { order: Number(form.order) } : {}),
      audience: "general",
      techCategory: form.techCategory,
      durationMinutes: Number(form.durationMinutes),
      questionCounts: Object.fromEntries(COUNT_FIELDS.map(([k]) => [k, Number(form[k])])),
      marksPerQuestion: Number(form.marksPerQuestion), cutoffScore: Number(form.cutoffScore),
      testOpensAt: isoFromIstInput(form.testOpensAt), testClosesAt: isoFromIstInput(form.testClosesAt),
    };
    const res = editingId ? await adminUpdateJobOpening(editingId, payload) : await adminCreateJobOpening(payload);
    setSaving(false);
    if (res.ok) { setForm(EMPTY_FORM); onSaved && onSaved(); }
    else setError(res.error || "Could not save.");
  };

  const totalMarks = COUNT_FIELDS.reduce((sum, [k]) => sum + (Number(form[k]) || 0), 0) * (Number(form.marksPerQuestion) || 0);

  return (
    <form onSubmit={onSubmit} className="admin-form">
      <h3 style={{ margin: "0 0 16px" }}>{title || (editingId ? "Edit opening" : "Add a new opening")}</h3>
      {head}
      {!editingId && copyFrom && (
        <p className="form-note copy-note" style={{ margin: "0 0 16px" }}>
          Filled in from <b>{copyFrom.title}</b>. Change what differs — usually the title, duration and start — then press Create.
          This adds a new role; the original stays as it is.
        </p>
      )}
      <div className="admin-form-grid">
        <div className="field"><label htmlFor="jo-title">Title</label>
          <input id="jo-title" value={form.title} onChange={set("title")} placeholder="Web Development Intern" /></div>
        <div className="field"><label htmlFor="jo-tech">Technical questions from</label>
          <select id="jo-tech" value={form.techCategory} onChange={set("techCategory")}>
            {TECH.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select></div>
      </div>
      <div className="field"><label htmlFor="jo-summary">Short description</label>
        <textarea id="jo-summary" rows="2" value={form.summary} onChange={set("summary")} placeholder="Shown on the card" /></div>
      <div className="field"><label htmlFor="jo-skills">Skills (separate with commas)</label>
        <input id="jo-skills" value={form.skills} onChange={set("skills")} placeholder="HTML, CSS, JavaScript, React basics" /></div>
      <div className="admin-form-grid admin-form-grid--2">
        <div className="field"><label htmlFor="jo-resp">Responsibilities (one per line)</label>
          <textarea id="jo-resp" rows="4" value={form.responsibilities} onChange={set("responsibilities")} /></div>
        <div className="field"><label htmlFor="jo-elig">Eligibility (one per line)</label>
          <textarea id="jo-elig" rows="4" value={form.eligibility} onChange={set("eligibility")} /></div>
      </div>
      <div className="admin-form-grid">
        <div className="field"><label htmlFor="jo-positions">Positions available</label>
          <input id="jo-positions" type="number" min="1" max="1000" step="1" value={form.positions} onChange={set("positions")} placeholder="e.g. 5" />
          <p className="form-note" style={{ margin: "6px 0 0" }}>Each applicant you mark Selected fills one. When all are filled, the role shows “All positions filled” and takes no new applications.</p></div>
        <div className="field"><label htmlFor="jo-stipend">Stipend</label>
          <input id="jo-stipend" value={form.stipend} onChange={set("stipend")} /></div>
        <div className="field"><label htmlFor="jo-exp">Experience</label>
          <input id="jo-exp" value={form.experience} onChange={set("experience")} /></div>
        <div className="field"><label htmlFor="jo-duration">Duration</label>
          <input id="jo-duration" value={form.duration} onChange={set("duration")} /></div>
        <div className="field"><label htmlFor="jo-mode">Mode</label>
          <input id="jo-mode" value={form.mode} onChange={set("mode")} /></div>
        <div className="field"><label htmlFor="jo-starts-on">Starts on (optional)</label>
          <input id="jo-starts-on" maxLength={60} value={form.startsOn} onChange={set("startsOn")} placeholder="e.g. 2nd week of January" />
          <p className="form-note" style={{ margin: "6px 0 0" }}>Roughly when it starts — an estimate shown on the card. Leave empty to show nothing.</p></div>
      </div>

      <h3 style={{ margin: "12px 0 16px" }}>Aptitude test for this role</h3>
      <div className="admin-form-grid">
        <div className="field"><label htmlFor="jo-mins">Duration (minutes)</label>
          <input id="jo-mins" type="number" min="5" max="300" step="1" value={form.durationMinutes} onChange={set("durationMinutes")} /></div>
        {COUNT_FIELDS.map(([k, label]) => (
          <div className="field" key={k}><label htmlFor={`jo-${k}`}>{label} questions</label>
            <input id={`jo-${k}`} type="number" min="0" max="60" step="1" value={form[k]} onChange={set(k)} /></div>
        ))}
        <div className="field"><label htmlFor="jo-marks">Marks per question</label>
          <input id="jo-marks" type="number" min="0.25" step="0.25" value={form.marksPerQuestion} onChange={set("marksPerQuestion")} /></div>
        <div className="field"><label htmlFor="jo-cutoff">Cut-off score</label>
          <input id="jo-cutoff" type="number" min="0" step="0.25" value={form.cutoffScore} onChange={set("cutoffScore")} /></div>
        <div className="field"><label htmlFor="jo-opens">Test can be started from (IST)</label>
          <input id="jo-opens" type="datetime-local" value={form.testOpensAt} onChange={set("testOpensAt")} /></div>
        <div className="field"><label htmlFor="jo-closes">Test can be started until (IST)</label>
          <input id="jo-closes" type="datetime-local" value={form.testClosesAt} onChange={set("testClosesAt")} /></div>
      </div>
      <p className="form-note" style={{ margin: "-4px 0 8px" }}>
        Leave both empty to let candidates start the test any time once they have access. Outside these times the test still shows on their
        dashboard, with when it opens, but can't be started. A test already started keeps its full time even if the window closes meanwhile.
      </p>
      <p className="form-note" style={{ margin: "-4px 0 16px" }}>
        Each candidate gets a random pick from every category, with the options shuffled. This test is out of {totalMarks} marks.
        Changes apply to tests started from now on — a test already under way keeps the rules it started with.
      </p>
      {error && <p className="form-error">{error}</p>}
      <div className="admin-actions">
        <button className="btn btn-solid" type="submit" disabled={saving}>{saving ? "Saving..." : editingId ? "Save changes" : "Create"}</button>
        {(editingId || copyFrom || cancelable) && <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

// The list of openings, each with its status toggle, Edit, Copy and Delete.
// onCopy(opening) starts a new opening from that one's details (see OpeningForm).
export function OpeningList({ openings, bank, onEdit, onCopy, onChanged, empty }) {
  const [error, setError] = useState("");

  const toggleStatus = async (o) => {
    const res = await adminUpdateJobOpening(o._id, { status: o.status === "open" ? "closed" : "open" });
    if (res.ok) { setError(""); onChanged(); } else setError(res.error || "Could not update the status.");
  };

  const remove = async (o) => {
    if (!window.confirm(`Delete "${o.title}"? This cannot be undone.`)) return;
    const res = await adminDeleteJobOpening(o._id);
    if (res.ok) { setError(""); onChanged(); } else setError(res.error || "Could not delete.");
  };

  // A role that asks for more questions than its banks hold gets a shorter test.
  const shortBanks = (o) => {
    const c = o.test.questionCounts || {};
    const need = [["quantitative", c.quantitative], ["logical", c.logical], ["verbal", c.verbal], [o.techCategory, c.technical]];
    return need.filter(([cat, n]) => n > (bank[cat] || 0)).map(([cat, n]) => `${cat} (needs ${n}, bank has ${bank[cat] || 0})`);
  };

  if (openings.length === 0) return <p style={{ color: "var(--muted)" }}>{empty}</p>;
  return (
    <>
      {error && <p className="form-error">{error}</p>}
      <div className="admin-list">
        {openings.map((o) => {
          const short = shortBanks(o);
          return (
            <div className="admin-row" key={o._id}>
              <div className="admin-row-main">
                <b>{o.title}</b>
                {(o.group || o.duration) && (
                  <span className="admin-row-meta">{[o.group && `group: ${o.group}`, o.duration].filter(Boolean).join(" · ")}</span>
                )}
                <span className="admin-row-meta">
                  {o.applicants} applicant{o.applicants === 1 ? "" : "s"} · free to apply · {o.test.questions} questions in {o.test.durationMinutes} min ·
                  {" "}+{o.test.marksPerQuestion} each · cut-off {o.test.cutoffScore}
                </span>
                {testWindowLine(o.test) && <span className="admin-row-meta">{testWindowLine(o.test)}</span>}
                <span className="admin-row-meta" style={o.positions && o.positions.left === 0 ? { color: "var(--amber)" } : !o.positions ? { color: "var(--muted)" } : undefined}>
                  {positionsLine(o.positions)}
                  {o.positions && (o.positions.left === 0 ? " — full, no new applications" : ` · ${o.positions.left} left`)}
                  {!o.positions && " — edit it to add a number"}
                </span>
                {short.length > 0 && (
                  <span className="admin-row-meta" style={{ color: "var(--danger)" }}>
                    Not enough questions in: {short.join(", ")}. Candidates will get fewer until you add more.
                  </span>
                )}
              </div>
              <div className="admin-row-actions">
                <button className={`status-toggle ${o.status === "open" ? "open" : "closed"}`} onClick={() => toggleStatus(o)}
                  title={o.status === "open" ? "Shown on the site and open for applications — click to close" : "Closed: hidden from the site — click to reopen"}>
                  {o.status === "open" ? "Open" : "Closed"}
                </button>
                <button className="btn btn-ghost" onClick={() => onEdit(o)}>Edit</button>
                {onCopy && <button className="btn btn-ghost" onClick={() => onCopy(o)} title="Start a new one with these details — for another duration or batch">Copy</button>}
                <button className="btn btn-ghost admin-danger" onClick={() => remove(o)}>Delete</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// The roles on the public Careers page — add, edit, or close — and each role's
// aptitude-test settings (length, questions per category, marking, cut-off).
export default function AdminJobOpenings() {
  usePageMeta({ title: "Job Openings | Crix Technology" });
  const navigate = useNavigate();
  const { openings, bank, loading, error, load } = useJobOpenings();
  const [editing, setEditing] = useState(null);
  const [copying, setCopying] = useState(null); // the role the form was filled from by Copy
  // The long form stays shut until it's needed (Add, Edit or Copy), so the
  // roles are the first thing on the page instead of a screen's scroll away.
  const [formOpen, setFormOpen] = useState(false);
  const [q, setQ] = useState("");
  const allRoles = openings.filter((o) => o.audience !== "free");
  const needle = q.trim().toLowerCase();
  const roles = needle
    ? allRoles.filter((o) => [o.title, o.duration, ...(o.skills || [])].some((v) => String(v || "").toLowerCase().includes(needle)))
    : allRoles;

  const toTop = () => window.scrollTo({ top: 0, behavior: "smooth" });
  const startEdit = (o) => { setCopying(null); setEditing(o); setFormOpen(true); toTop(); };
  const startCopy = (o) => { setEditing(null); setCopying(o); setFormOpen(true); toTop(); };
  const clearForm = () => { setEditing(null); setCopying(null); setFormOpen(false); };

  return (
    <section className="section" style={{ paddingTop: 140 }}>
      <div className="wrap">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Admin</span>
            <h1 className="title-lg" style={{ margin: "14px 0 0" }}>Job openings</h1>
            <p style={{ color: "var(--muted)", margin: "6px 0 0" }}>
              The roles on the public Careers page, and each role's aptitude test.
            </p>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate("/admin")}>← Dashboard</button>
        </div>

        {formOpen ? (
          <OpeningForm editing={editing} copyFrom={copying} cancelable onSaved={() => { clearForm(); load(); }} onCancel={clearForm}
            title={editing ? "Edit role" : copying ? "Add a copy of a Careers role" : "Add a new Careers role"} />
        ) : (
          <div className="list-toolbar">
            <button type="button" className="btn btn-solid" onClick={() => setFormOpen(true)}>+ Add a Careers role</button>
            <input className="admin-search" type="search" aria-label="Search roles by title, skill or duration"
              placeholder="Search roles by title, skill or duration..." value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="list-count">{needle ? `${roles.length} of ${allRoles.length}` : allRoles.length} role{allRoles.length === 1 ? "" : "s"}</span>
          </div>
        )}

        {error && <p className="form-error" style={{ marginTop: 24 }}>{error}</p>}
        <div style={{ marginTop: formOpen ? 32 : 0 }}>
          {loading
            ? <p style={{ color: "var(--muted)" }}>Loading...</p>
            : <OpeningList openings={roles} bank={bank} onEdit={startEdit} onCopy={startCopy} onChanged={load}
                empty={needle ? "No roles match that search." : "No Careers roles yet — press Add a Careers role."} />}
        </div>
      </div>
    </section>
  );
}
