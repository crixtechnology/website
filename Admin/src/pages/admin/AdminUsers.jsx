import { useContext, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getAdminToken, adminGetUsers, adminGetUser, adminUpdateUser, adminDeleteUser, adminBulkDeleteUsers, adminBulkCreditUsers, adminResetUserPassword,
  adminGetCourses, adminGrantSubscription, adminUpdateSubscription, adminRemoveSubscription,
} from "../../services/api.js";
import { UserContext } from "../../context/UserContext.jsx";
import { usePageMeta } from "../../hooks/usePageMeta.js";
import { useDebouncedLoad } from "../../hooks/useDebouncedLoad.js";
import { tierLabel } from "../../utils/tiers.js";
import { phoneError } from "../../utils/phone.js";
import PhoneInput from "../../components/PhoneInput.jsx";
import { ConfirmBox, CopyButton } from "../../components/ui.jsx";
import WalletPanel from "../../components/WalletPanel.jsx";

const BULK_SLICE = 25; // the most the server takes per request
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const SKIP_REASONS = {
  "withdrawal being paid": "a referral withdrawal is still being paid to them",
  storage: "their test photos or CV couldn't be deleted just now — try again in a few minutes",
};

function fmtDate(d) {
  return d ? new Date(d).toLocaleDateString("en-IN") : "—";
}
// <input type="date"> needs yyyy-mm-dd, not an ISO timestamp.
function toDateInput(d) {
  return d ? new Date(d).toISOString().slice(0, 10) : "";
}

// Account directory (search across name/email/phone) with a detail panel
// per user that doubles as their subscription manager — grant, edit the
// validity dates of, or revoke any course's access right from here, same
// underlying Enrollment CRUD as the dedicated Subscriptions page.
export default function AdminUsers() {
  usePageMeta({ title: "Users | Crix Technology" });
  const navigate = useNavigate();
  const { user: me, logout } = useContext(UserContext);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null); // { user, enrollments, applications }
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [editForm, setEditForm] = useState({ name: "", phone: "", role: "student" });
  const [savingUser, setSavingUser] = useState(false);
  // { userId, password } — the temporary password from a reset, shown once
  // for the user it was made for, gone as soon as another user is opened.
  const [tempPw, setTempPw] = useState(null);
  const [resetting, setResetting] = useState(false);

  const [courses, setCourses] = useState([]);
  const [grantForm, setGrantForm] = useState({ courseId: "", endDate: "" });
  const [granting, setGranting] = useState(false);
  const [ticked, setTicked] = useState(() => new Set());
  const [bulk, setBulk] = useState(null); // { action, done, total } while a bulk action runs
  const [asking, setAsking] = useState(null); // { ids, names } while the delete confirm box is open
  const [credit, setCredit] = useState("300"); // rupees for "Add credit"
  const [notice, setNotice] = useState({ kind: "", text: "" });

  const loadList = async (query) => {
    setLoading(true);
    const res = await adminGetUsers(query);
    setLoading(false);
    if (res.ok) { setUsers(res.users || []); setError(""); }
    else {
      setError(res.error || "Could not load users.");
      if (!getAdminToken()) { logout(); navigate("/admin", { replace: true }); }
    }
  };

  // Both types now — an internship can carry a real price and get a real
  // Enrollment the same way a course does, so it needs to be grantable here too.
  useEffect(() => { adminGetCourses().then((res) => { if (res.ok) setCourses(res.courses || []); }); }, []);
  useDebouncedLoad(loadList, q);

  // On narrow screens the detail panel stacks under the list — bring it into view.
  const detailRef = useRef(null);
  const scrollToDetail = () => {
    if (window.matchMedia && window.matchMedia("(max-width: 900px)").matches) {
      setTimeout(() => { if (detailRef.current) detailRef.current.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60);
    }
  };

  const openDetail = async (id) => {
    setSelectedId(id);
    scrollToDetail();
    setDetailLoading(true);
    setDetailError("");
    // Clear immediately, not just on failure: while this fetch is in flight
    // (or if it fails) `detail`/`editForm` must never keep showing the
    // PREVIOUSLY selected user's data next to the NEW selectedId — otherwise
    // Save/Delete below would act on the new id with the old user's data.
    setDetail(null);
    const res = await adminGetUser(id);
    setDetailLoading(false);
    if (res.ok) {
      setDetail(res);
      setEditForm({ name: res.user.name || "", phone: res.user.phone || "", role: res.user.role });
    } else {
      setDetailError(res.error || "Could not load this user.");
    }
  };

  const closeDetail = () => { setSelectedId(null); setDetail(null); setTempPw(null); setGrantForm({ courseId: "", endDate: "" }); };

  const resetPassword = async () => {
    if (resetting) return;
    if (!window.confirm(`Reset ${detail.user.name}'s password?

Only do this after confirming it's really them (WhatsApp or phone). Their current password stops working, they're logged out everywhere, and they'll choose a new one after logging in with the temporary password.`)) return;
    setResetting(true);
    setDetailError("");
    const res = await adminResetUserPassword(selectedId);
    setResetting(false);
    if (res.ok) setTempPw({ userId: selectedId, password: res.tempPassword });
    else setDetailError(res.error || "Could not reset the password.");
  };

  const saveUser = async (e) => {
    e.preventDefault();
    // A disabled submit button doesn't stop the browser's native form
    // submit on Enter inside a text field — without this guard, pressing
    // Enter twice quickly fires two concurrent saves.
    if (savingUser) return;
    // A blank phone is allowed (it clears it); anything typed has to be a real number.
    const phoneProblem = editForm.phone.trim() && phoneError(editForm.phone);
    if (phoneProblem) { setDetailError(`Please enter ${phoneProblem}.`); return; }
    setSavingUser(true);
    const res = await adminUpdateUser(selectedId, editForm);
    setSavingUser(false);
    if (res.ok) { openDetail(selectedId); loadList(q); }
    else setDetailError(res.error || "Could not save.");
  };

  const removeUser = async () => {
    if (!window.confirm(`Delete "${detail.user.name}"'s account? This cannot be undone and removes their subscriptions too.`)) return;
    const res = await adminDeleteUser(selectedId);
    if (res.ok) { closeDetail(); loadList(q); }
    else setDetailError(res.error || "Could not delete.");
  };

  const grantAccess = async (e) => {
    e.preventDefault();
    // A disabled submit button doesn't stop the browser's native form
    // submit on Enter inside a text field — without this guard, pressing
    // Enter twice quickly fires two concurrent grant requests.
    if (granting) return;
    if (!grantForm.courseId) { setDetailError("Pick a course first."); return; }
    setGranting(true);
    const res = await adminGrantSubscription({
      userId: selectedId, courseId: grantForm.courseId,
      endDate: grantForm.endDate || null,
    });
    setGranting(false);
    if (res.ok) { setGrantForm({ courseId: "", endDate: "" }); openDetail(selectedId); }
    else setDetailError(res.error || "Could not grant access.");
  };

  const editSubEndDate = async (enr, endDate) => {
    const res = await adminUpdateSubscription(enr._id, { endDate: endDate || null });
    if (res.ok) openDetail(selectedId); else setDetailError(res.error || "Could not update.");
  };

  const revokeSub = async (enr) => {
    if (!window.confirm(`Revoke access to "${enr.course?.title}"?`)) return;
    const res = await adminRemoveSubscription(enr._id);
    if (res.ok) openDetail(selectedId); else setDetailError(res.error || "Could not revoke.");
  };

  const isSelf = detail && me && String(detail.user._id) === String(me.id);

  // Students only (admin accounts, yours included, are deleted one at a time),
  // and only those on screen, so one hidden by the search is never deleted.
  const deletable = users.filter((u) => u.role !== "admin" && !(me && String(u._id) === String(me.id)));
  const picked = deletable.filter((u) => ticked.has(u._id));
  const tick = (id, on) => setTicked((t) => { const n = new Set(t); if (on) n.add(id); else n.delete(id); return n; });

  // Asks in the page, not with window.confirm: some browsers (embedded ones)
  // hide that dialog and answer Cancel. The ids are fixed when the box opens.
  const askRemoveTicked = () => {
    if (bulk || !picked.length) return;
    const names = picked.slice(0, 5).map((u) => u.name || u.email).join(", ");
    setAsking({ ids: picked.map((u) => u._id), names: `${names}${picked.length > 5 ? ", …" : ""}` });
  };

  const removeTicked = async () => {
    if (bulk || !asking) return;
    const { ids } = asking;
    setAsking(null);
    setNotice({ kind: "", text: "" });
    let done = 0;
    let error = "";
    const skipped = [];
    for (let i = 0; i < ids.length; i += BULK_SLICE) {
      setBulk({ action: "delete", done: i, total: ids.length });
      const res = await adminBulkDeleteUsers(ids.slice(i, i + BULK_SLICE));
      if (!res.ok) { error = res.error || "Could not delete the accounts."; break; }
      done += res.done.length;
      skipped.push(...res.skipped);
      if (res.done.some((d) => d._id === selectedId)) closeDetail();
    }
    setBulk(null);
    setTicked(new Set());
    const why = Object.entries(SKIP_REASONS).map(([key, text]) => {
      const n = skipped.filter((x) => x.reason === key).length;
      return n ? `${n} skipped: ${text}.` : "";
    }).filter(Boolean);
    setNotice(error
      ? { kind: "error", text: `${error} ${done} of ${ids.length} were deleted before it stopped; the list below is up to date.` }
      : { kind: done ? "ok" : "error", text: [`${plural(done, "account")} deleted.`, ...why].join(" ") });
    loadList(q);
  };

  // The same wallet credit for every ticked student; each is emailed about it.
  const creditTicked = async () => {
    if (bulk || !picked.length) return;
    const rupees = Number(credit);
    if (!Number.isInteger(rupees) || rupees <= 0 || rupees > 100000) { setNotice({ kind: "error", text: "Enter the credit as a whole number of rupees (up to ₹1,00,000)." }); return; }
    const ids = picked.map((u) => u._id);
    const names = picked.slice(0, 5).map((u) => u.name || u.email).join(", ");
    if (!window.confirm(`Add ₹${rupees} bonus credit to the wallets of ${plural(ids.length, "student")}? (${names}${ids.length > 5 ? ", …" : ""})\n\n₹${(rupees * ids.length).toLocaleString("en-IN")} in all. Each one is emailed about it.`)) return;
    setNotice({ kind: "", text: "" });
    let done = 0;
    let error = "";
    for (let i = 0; i < ids.length; i += BULK_SLICE) {
      setBulk({ action: "credit", done: i, total: ids.length });
      const res = await adminBulkCreditUsers(ids.slice(i, i + BULK_SLICE), rupees);
      if (!res.ok) { error = res.error || "Could not add the credit."; break; }
      done += res.done.length;
    }
    setBulk(null);
    setTicked(new Set());
    setNotice(error
      ? { kind: "error", text: `${error} ${done} of ${ids.length} got the credit before it stopped.` }
      : { kind: done ? "ok" : "error", text: `₹${rupees} bonus credit added to ${plural(done, "wallet")}.${done < ids.length ? ` ${ids.length - done} couldn't get it.` : ""}` });
    if (selectedId && ids.includes(selectedId)) openDetail(selectedId);
  };

  return (
    <section className="section" style={{ paddingTop: 140 }}>
      <div className="wrap">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Admin</span>
            <h1 className="title-lg" style={{ margin: "14px 0 0" }}>Users</h1>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate("/admin")}>← Dashboard</button>
        </div>

        <input
          className="admin-search" aria-label="Search by name, email or phone"
          type="search"
          placeholder="Search by name, email or phone..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        {error && <p className="form-error">{error}</p>}
        {notice.text && <p className={notice.kind === "ok" ? "ref-ok" : "form-error"} role="status">{notice.text}</p>}

        {asking && (
          <ConfirmBox title={`Delete ${plural(asking.ids.length, "account")} for good?`}
            confirmLabel={`Delete ${plural(asking.ids.length, "account")}`} onConfirm={removeTicked} onCancel={() => setAsking(null)}>
            <p>{asking.names}</p>
            <p>Each one's profile, course access, wallet credit, referral earnings, applications, tests and messages are deleted. Payments and receipts are kept, as tax law requires. Nobody is emailed. This can't be undone.</p>
          </ConfirmBox>
        )}

        <div className={`admin-split${selectedId ? " has-detail" : ""}`}>
          {loading ? (
            <p style={{ color: "var(--muted)" }}>Loading...</p>
          ) : users.length === 0 ? (
            <p style={{ color: "var(--muted)" }}>{q ? "No users match that search." : "No users yet."}</p>
          ) : (
            <div className="admin-list">
              {deletable.length > 0 && (
                <div className="admin-actions" style={{ alignItems: "center" }}>
                  <label className="check-row" style={{ margin: 0 }}>
                    <input type="checkbox" disabled={!!bulk} checked={picked.length === deletable.length}
                      ref={(el) => { if (el) el.indeterminate = picked.length > 0 && picked.length < deletable.length; }}
                      onChange={(e) => setTicked(e.target.checked ? new Set(deletable.map((u) => u._id)) : new Set())} />
                    <span>{picked.length ? `${picked.length} of ${deletable.length} ticked` : `Select all ${deletable.length} shown`}</span>
                  </label>
                  {picked.length > 0 && (
                    <>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        ₹<input type="number" min={1} max={100000} step={1} value={credit} disabled={!!bulk} aria-label="Bonus credit in rupees"
                          onChange={(e) => setCredit(e.target.value)}
                          style={{ width: 80, padding: "6px 8px", background: "transparent", color: "inherit", border: "1px solid var(--line, rgba(127,127,127,.45))", borderRadius: 8, font: "inherit" }} />
                        <button type="button" className="btn btn-solid" disabled={!!bulk} onClick={creditTicked}>
                          {bulk && bulk.action === "credit" ? `Adding… ${bulk.done} of ${bulk.total}` : `Add credit (${picked.length})`}
                        </button>
                      </span>
                      <button type="button" className="btn btn-ghost admin-danger" disabled={!!bulk} onClick={askRemoveTicked}>
                        {bulk && bulk.action === "delete" ? `Deleting… ${bulk.done} of ${bulk.total}` : `Delete (${picked.length})`}
                      </button>
                    </>
                  )}
                </div>
              )}
              {users.map((u) => (
                <div
                  className="admin-row"
                  key={u._id}
                  style={{ cursor: "pointer", borderColor: selectedId === u._id ? "var(--cyan)" : undefined }}
                  onClick={() => openDetail(u._id)}
                >
                  {deletable.includes(u) ? (
                    <input type="checkbox" checked={ticked.has(u._id)} disabled={!!bulk} aria-label={`Tick ${u.name || u.email}`}
                      onClick={(e) => e.stopPropagation()} onChange={(e) => tick(u._id, e.target.checked)} />
                  ) : <span style={{ width: 13 }} aria-hidden="true" />}
                  <div className="admin-row-main" style={{ flex: 1 }}>
                    <b>
                      {u.name} {u.role === "admin" && <span className="admin-pill admin-role">admin</span>}
                      {u.role !== "admin" && (u.profilePending || !u.phone) && (
                        <span className="admin-pill read" title="Name or phone not added yet — they can't buy anything until they are">profile incomplete</span>
                      )}
                    </b>
                    <span className="admin-row-meta">{u.email} {u.phone ? `· ${u.phone}` : ""} · joined {fmtDate(u.createdAt)}{u.internshipDomain ? ` · domain: ${u.internshipDomain}` : ""}{u.importedAt ? " · imported" : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {selectedId && (
            <div className="admin-form admin-detail-panel" ref={detailRef}>
              {detailLoading ? (
                <p style={{ color: "var(--muted)" }}>Loading...</p>
              ) : !detail ? (
                <p className="form-error">{detailError || "Could not load."}</p>
              ) : (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
                    <h3 style={{ margin: 0, minWidth: 0 }}>{detail.user.name}</h3>
                    <button className="btn btn-ghost" onClick={closeDetail}>✕ Close</button>
                  </div>

                  <form onSubmit={saveUser}>
                    <div className="field"><label htmlFor="users-name">Name</label>
                      <input id="users-name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} /></div>
                    <div className="field"><label htmlFor="au-phone">Phone</label>
                      <PhoneInput id="au-phone" value={editForm.phone} onChange={(phone) => setEditForm((f) => ({ ...f, phone }))} /></div>
                    <div className="field"><label htmlFor="users-role">Role</label>
                      <select id="users-role" value={editForm.role} disabled={isSelf} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}>
                        <option value="student">Student</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                    <p className="form-note" style={{ margin: "-8px 0 16px" }}>Email: {detail.user.email} (not editable — it's the login identifier)</p>
                    {detail.user.role !== "admin" && (detail.user.college || detail.user.course || detail.user.semester) && (
                      <p className="form-note" style={{ margin: "-8px 0 16px" }}>
                        Education: {[detail.user.college, [detail.user.course, detail.user.department].filter(Boolean).join(", "),
                          detail.user.semester === "graduated" ? "Graduated" : detail.user.semester ? `Semester ${detail.user.semester}` : "",
                          detail.user.passingYear ? `passing ${detail.user.passingYear}` : ""].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {detailError && <p className="form-error">{detailError}</p>}
                    <div className="admin-actions" style={{ marginBottom: 28 }}>
                      <button className="btn btn-solid" type="submit" disabled={savingUser}>{savingUser ? "Saving..." : "Save changes"}</button>
                      {!isSelf && <button type="button" className="btn btn-ghost admin-danger" onClick={removeUser}>Delete account</button>}
                    </div>
                  </form>

                  {detail.user.role !== "admin" && (
                    <div style={{ marginBottom: 28 }}>
                      <h3 style={{ margin: "0 0 8px" }}>Password</h3>
                      {tempPw && tempPw.userId === detail.user._id ? (
                        <div className="temp-pw-box">
                          <p className="form-note" style={{ margin: "0 0 10px" }}>
                            Temporary password — send it to {detail.user.name} now. It won't be shown again.
                          </p>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <code className="temp-pw-code">{tempPw.password}</code>
                            <CopyButton value={tempPw.password} label="temporary password" />
                          </div>
                          <p className="form-note" style={{ margin: "10px 0 0" }}>
                            They log in with {detail.user.email} and this password, then choose their own.
                          </p>
                        </div>
                      ) : (
                        <>
                          <p className="form-note" style={{ margin: "0 0 12px" }}>
                            If they can't reset it themselves, give them a temporary password. They'll choose a new one at their next login.
                          </p>
                          <button type="button" className="btn btn-ghost" onClick={resetPassword} disabled={resetting}>
                            {resetting ? "Resetting..." : "Reset password"}
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {detail.user.role !== "admin" && detail.wallet && (
                    <div style={{ marginBottom: 28 }}>
                      <h3 style={{ margin: "0 0 8px" }}>Wallet</h3>
                      <WalletPanel key={detail.user._id} userId={detail.user._id} userName={detail.user.name} wallet={detail.wallet}
                        onChange={(wallet) => setDetail((d) => (d ? { ...d, wallet } : d))} />
                    </div>
                  )}

                  <h3 style={{ margin: "0 0 16px" }}>Subscriptions</h3>
                  {detail.enrollments.length === 0 ? (
                    <p style={{ color: "var(--muted)", marginBottom: 20 }}>No course access granted yet.</p>
                  ) : (
                    <div className="admin-list" style={{ marginBottom: 24 }}>
                      {detail.enrollments.map((en) => (
                        <div className="admin-row" key={en._id}>
                          <div className="admin-row-main">
                            <b>{en.course?.title}{en.tier && <> <span className="plan-pill">{tierLabel(en.tier)}</span></>}</b>
                            <span className="admin-row-meta">
                              Since {fmtDate(en.startDate)} ·{" "}
                              {en.endDate ? (
                                <span className={`admin-pill ${en.expired ? "expired" : "new"}`}>
                                  {en.expired ? "expired" : "valid until"} {fmtDate(en.endDate)}
                                </span>
                              ) : (
                                <span className="admin-pill lifetime">lifetime</span>
                              )}
                            </span>
                          </div>
                          <div className="admin-row-actions">
                            <input
                              type="date"
                              defaultValue={toDateInput(en.endDate)}
                              onBlur={(e) => { if (e.target.value !== toDateInput(en.endDate)) editSubEndDate(en, e.target.value); }}
                              title="Change the validity end date — clear it for lifetime access"
                            />
                            <button className="btn btn-ghost admin-danger" onClick={() => revokeSub(en)}>Revoke</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={grantAccess} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                    <div className="field" style={{ margin: 0, flex: "1 1 200px" }}>
                      <label htmlFor="users-grant-access-to">Grant access to</label>
                      <select id="users-grant-access-to" value={grantForm.courseId} onChange={(e) => setGrantForm({ ...grantForm, courseId: e.target.value })}>
                        <option value="">Choose a training track...</option>
                        {courses.map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}
                      </select>
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label htmlFor="users-expires">Expires (optional)</label>
                      <input id="users-expires" type="date" value={grantForm.endDate} onChange={(e) => setGrantForm({ ...grantForm, endDate: e.target.value })} />
                    </div>
                    <button className="btn btn-solid" type="submit" disabled={granting}>{granting ? "Granting..." : "Grant"}</button>
                  </form>

                  {detail.applications.length > 0 && (
                    <>
                      <h3 style={{ margin: "28px 0 16px" }}>Applications</h3>
                      <div className="admin-list">
                        {detail.applications.map((a) => (
                          <div className="admin-row" key={a._id}>
                            <div className="admin-row-main">
                              <b>{a.refTitle}</b>
                              <span className="admin-row-meta">{a.type} · applied {fmtDate(a.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
