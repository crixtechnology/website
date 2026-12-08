import { useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  getAdminToken, adminGetReferralPayouts, adminSettleReferralPayout, adminGetReferralEarnings, adminCancelReferralEarning,
} from "../../services/api.js";
import { UserContext } from "../../context/UserContext.jsx";
import { usePageMeta } from "../../hooks/usePageMeta.js";
import { formatINR } from "../../utils/tiers.js";

const PAYOUT_PILL = { requested: "new", paid: "lifetime", rejected: "read" };
const PAYOUT_LABEL = { requested: "To pay", paid: "Paid", rejected: "Rejected" };
const EARNING_PILL = { held: "new", available: "lifetime", cancelled: "read" };
const EARNING_LABEL = { held: "On hold", available: "Withdrawable", cancelled: "Cancelled" };

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-IN") : "—");
const fmtDateTime = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—");

// Refer & Earn: students who asked for their referral earnings to be sent to
// their UPI ID. Pay each one from the company UPI app within 48 hours, then mark
// it paid here with the UPI reference (UTR) — the student is told by email and on
// their dashboard. Rejecting gives the amount back to their available balance.
// Below: every referral earning, which can be cancelled while it's still in its
// 10-day hold (e.g. the friend's purchase was refunded).
export default function AdminReferralPayouts() {
  usePageMeta({ title: "Referral Payouts | Crix Technology" });
  const navigate = useNavigate();
  const { logout } = useContext(UserContext);
  const [status, setStatus] = useState("requested");
  const [payouts, setPayouts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [earnings, setEarnings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  // The row whose "Mark paid" / "Reject" form is open: { id, action, text }.
  const [acting, setActing] = useState(null);
  const [actError, setActError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const [p, e] = await Promise.all([adminGetReferralPayouts(status), adminGetReferralEarnings()]);
    setLoading(false);
    if (p.ok) { setPayouts(p.payouts || []); setSummary(p.summary || null); setError(""); }
    else {
      setError(p.error || "Could not load the payout requests.");
      if (!getAdminToken()) { logout(); navigate("/admin", { replace: true }); }
    }
    if (e.ok) setEarnings(e.earnings || []);
  }, [status, logout, navigate]);

  useEffect(() => { load(); }, [load]);

  const submitAction = async (ev) => {
    ev.preventDefault();
    if (!acting || busy) return;
    setBusy(acting.id);
    setActError("");
    const body = acting.action === "paid" ? { action: "paid", reference: acting.text } : { action: "rejected", note: acting.text };
    const res = await adminSettleReferralPayout(acting.id, body);
    setBusy("");
    if (!res.ok) { setActError(res.error || "Could not save."); return; }
    setActing(null);
    load();
  };

  const cancelEarning = async (earning) => {
    const reason = window.prompt(`Cancel ${formatINR(earning.amount)} earned by ${earning.referrer?.name || "this student"}? Say why — they will see this.`, "The purchase was refunded.");
    if (!reason) return;
    setBusy(earning.id);
    const res = await adminCancelReferralEarning(earning.id, reason);
    setBusy("");
    if (!res.ok) { window.alert(res.error || "Could not cancel it."); return; }
    load();
  };

  return (
    <section className="section" style={{ paddingTop: 140 }}>
      <div className="wrap">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Admin</span>
            <h1 className="title-lg" style={{ margin: "14px 0 0" }}>Referral payouts</h1>
          </div>
          <button className="btn btn-ghost" onClick={() => navigate("/admin")}>← Dashboard</button>
        </div>
        <p style={{ color: "var(--muted)", margin: "0 0 24px", lineHeight: 1.7 }}>
          Students earn 5% of what a friend pays with their referral code. After a 10-day hold they can ask for it to be sent to
          their UPI ID. Pay each request from the company UPI app within 48 hours, then mark it paid with the UPI reference.
        </p>

        {summary && (
          <p className="form-note" style={{ marginBottom: 16 }}>
            <b>{summary.requested}</b> waiting ({formatINR(summary.requestedAmount)})
            {summary.overdue > 0 && <> · <b style={{ color: "var(--danger, #f87171)" }}>{summary.overdue} past 48 hours</b></>}
            {" "}· {summary.paid} paid ({formatINR(summary.paidAmount)}) · {summary.rejected} rejected
          </p>
        )}

        <div className="admin-filters">
          <select className="admin-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="requested">To pay</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
            <option value="">All</option>
          </select>
        </div>

        {loading ? (
          <p style={{ color: "var(--muted)", marginTop: 16 }}>Loading...</p>
        ) : error ? (
          <p className="form-error">{error}</p>
        ) : payouts.length === 0 ? (
          <p style={{ color: "var(--muted)", marginTop: 16 }}>{status === "requested" ? "Nothing to pay right now." : "No requests here."}</p>
        ) : (
          <div className="admin-list" style={{ marginTop: 16 }}>
            {payouts.map((p) => (
              <div className="admin-row" key={p.id} style={{ flexWrap: "wrap" }}>
                <div className="admin-row-main">
                  <b>{p.user?.name || "Deleted account"}</b>
                  <span className="admin-row-meta">{p.user?.email}{p.user?.phone ? ` · ${p.user.phone}` : ""}</span>
                </div>
                <div className="admin-row-main">
                  <b>{formatINR(p.amount)} → <span style={{ fontFamily: "'JetBrains Mono',monospace" }}>{p.upiId}</span></b>
                  <span className="admin-row-meta">
                    Name on UPI: {p.upiName || "—"} · asked {fmtDateTime(p.createdAt)}
                    {p.status === "requested" && <> · pay by <b style={p.overdue ? { color: "var(--danger, #f87171)" } : undefined}>{fmtDateTime(p.dueBy)}{p.overdue ? " (overdue)" : ""}</b></>}
                    {p.status === "paid" && ` · paid ${fmtDateTime(p.paidAt)} · UTR ${p.reference}`}
                    {p.adminNote ? ` · ${p.adminNote}` : ""}
                  </span>
                </div>
                <div className="admin-row-actions">
                  <span className={`admin-pill ${p.overdue ? "expired" : PAYOUT_PILL[p.status] || "read"}`}>{p.overdue ? "Overdue" : PAYOUT_LABEL[p.status]}</span>
                  {p.status === "requested" && (
                    <>
                      <button className="btn btn-solid" onClick={() => { setActing({ id: p.id, action: "paid", text: "" }); setActError(""); }}>Mark paid</button>
                      <button className="btn btn-ghost admin-danger" onClick={() => { setActing({ id: p.id, action: "rejected", text: "" }); setActError(""); }}>Reject</button>
                    </>
                  )}
                </div>
                {acting && acting.id === p.id && (
                  <form onSubmit={submitAction} className="admin-form" style={{ flexBasis: "100%", marginTop: 12 }}>
                    <div className="field">
                      <label htmlFor={`act-${p.id}`}>{acting.action === "paid" ? "UPI transaction reference (UTR)" : "Why it can't be paid (the student sees this)"}</label>
                      <input id={`act-${p.id}`} autoFocus maxLength={acting.action === "paid" ? 100 : 200} value={acting.text}
                        placeholder={acting.action === "paid" ? "e.g. 412345678901" : "e.g. The UPI ID doesn't exist."}
                        onChange={(e) => setActing({ ...acting, text: e.target.value })} />
                    </div>
                    {actError && <p className="form-error">{actError}</p>}
                    <div style={{ display: "flex", gap: 10 }}>
                      <button className="btn btn-solid" type="submit" disabled={busy === p.id}>
                        {busy === p.id ? "Saving..." : acting.action === "paid" ? `Confirm ${formatINR(p.amount)} paid` : "Reject request"}
                      </button>
                      <button className="btn btn-ghost" type="button" onClick={() => setActing(null)}>Cancel</button>
                    </div>
                  </form>
                )}
              </div>
            ))}
          </div>
        )}

        <h2 style={{ margin: "48px 0 8px", fontSize: "1.2rem" }}>Referral earnings</h2>
        <p style={{ color: "var(--muted)", margin: "0 0 16px", lineHeight: 1.7 }}>
          Each purchase made with a referral code. An earning on hold can be cancelled — for example if the purchase was refunded.
        </p>
        {earnings.length === 0 ? (
          <p style={{ color: "var(--muted)" }}>No referral purchases yet.</p>
        ) : (
          <div className="admin-list">
            {earnings.map((e) => (
              <div className="admin-row" key={e.id}>
                <div className="admin-row-main">
                  <b>{e.referrer?.name || "Deleted account"}</b>
                  <span className="admin-row-meta">{e.referrer?.email}</span>
                </div>
                <div className="admin-row-main">
                  <b>{formatINR(e.amount)} <span className="admin-row-meta">of {formatINR(e.purchaseAmount)}</span></b>
                  <span className="admin-row-meta">
                    {e.buyerName} bought {e.itemTitle || "a program"} · {fmtDate(e.createdAt)}
                    {e.status === "held" ? ` · withdrawable from ${fmtDate(e.availableAt)}` : ""}
                    {e.status === "cancelled" && e.cancelReason ? ` · ${e.cancelReason}` : ""}
                  </span>
                </div>
                <div className="admin-row-actions">
                  <span className={`admin-pill ${EARNING_PILL[e.status]}`}>{EARNING_LABEL[e.status]}</span>
                  {e.status === "held" && (
                    <button className="btn btn-ghost admin-danger" disabled={busy === e.id} onClick={() => cancelEarning(e)}>Cancel</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
