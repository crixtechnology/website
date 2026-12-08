import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getMyReferrals, requestReferralPayout } from "../services/api.js";
import { formatINR } from "../utils/tiers.js";

const shortDate = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dateTime = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const UPI_RE = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

const EARNING_STATUS = { held: "On hold", available: "Ready", cancelled: "Cancelled" };
const PAYOUT_STATUS = { requested: "Processing", paid: "Paid", rejected: "Not paid" };

// My Dashboard → Refer & Earn. A student who has bought a program gets a
// referral code to share; when a friend pays for a program with it, they earn a
// share of what the friend paid. After a hold it can be withdrawn to a UPI ID,
// and Crix pays it within the stated hours. (Backend: utils/referralEarnings.js.)
export default function ReferEarnCard() {
  const [data, setData] = useState(undefined); // undefined = loading, null = couldn't load
  const [copied, setCopied] = useState("");
  const [upiId, setUpiId] = useState("");
  const [upiName, setUpiName] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getMyReferrals().then((res) => {
      if (!alive) return;
      setData(res.ok ? res.referrals : null);
      if (res.ok && res.referrals.lastUpi) {
        setUpiId(res.referrals.lastUpi.upiId);
        setUpiName(res.referrals.lastUpi.upiName);
      }
    });
    return () => { alive = false; };
  }, []);

  if (data === undefined) return <div className="wallet-card" aria-busy="true"><span className="eyebrow">Refer &amp; Earn</span><p className="wallet-muted">Loading…</p></div>;
  if (data === null) return <div className="wallet-card"><span className="eyebrow">Refer &amp; Earn</span><p className="wallet-muted">Couldn't load Refer &amp; Earn right now. Please try again shortly.</p></div>;

  if (!data.eligible) {
    return (
      <section className="wallet-card" aria-labelledby="refer-title">
        <span className="eyebrow">Refer &amp; Earn</span>
        <h2 id="refer-title" className="refer-title">Earn {data.percent}% for every friend who joins</h2>
        <p className="wallet-lede">
          Your referral code unlocks after you buy your first training program. Share it with friends — when they pay
          for a program with your code, you earn {data.percent}% of what they paid, which you can withdraw to your UPI ID.
        </p>
        <Link className="btn btn-solid wallet-browse" to="/training-internship">Browse training tracks</Link>
      </section>
    );
  }

  const shareLink = `${window.location.origin}/training-internship?ref=${data.code}`;
  const shareText = `Join a Training + Internship program at Crix Technology. Use my referral code ${data.code} at checkout: ${shareLink}`;
  const copy = async (what, text) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(""), 2000); } catch (e) { /* clipboard blocked: the text is selectable */ }
  };
  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: "Crix Technology", text: shareText }); } catch (e) { /* closed */ }
    } else copy("message", shareText);
  };

  const t = data.totals;
  const openPayout = data.payouts.find((p) => p.status === "requested");
  const upiProblem = upiId && !UPI_RE.test(upiId.trim()) ? "Enter a UPI ID like name@okhdfcbank." : "";

  const withdraw = async (e) => {
    e.preventDefault();
    if (sending) return;
    if (!UPI_RE.test(upiId.trim())) { setError("Enter a valid UPI ID, like name@okhdfcbank."); return; }
    if (upiName.trim().length < 2) { setError("Enter the name on your UPI account."); return; }
    setSending(true);
    setError("");
    const res = await requestReferralPayout(upiId.trim(), upiName.trim());
    setSending(false);
    if (!res.ok) { setError(res.error || "Could not send your request."); return; }
    // The "on its way" note below now shows the request.
    setData(res.referrals);
  };

  return (
    <section className="wallet-card" aria-labelledby="refer-title">
      <span className="eyebrow">Refer &amp; Earn</span>
      <h2 id="refer-title" className="refer-title">Your referral code</h2>
      <div className="refer-code-row">
        <code className="refer-code allow-copy">{data.code}</code>
        <button type="button" className="btn btn-ghost" onClick={() => copy("code", data.code)}>{copied === "code" ? "Copied ✓" : "Copy code"}</button>
        <button type="button" className="btn btn-solid" onClick={share}>{copied === "message" ? "Message copied ✓" : "Share"}</button>
      </div>
      <p className="wallet-muted refer-link allow-copy">{shareLink}</p>

      <ul className="check-list wallet-rules">
        <li>Your friend enters your code when they pay for a training program.</li>
        <li>You earn {data.percent}% of what they pay online (wallet credit they use doesn't count).</li>
        <li>Each earning can be withdrawn {data.holdDays} days after your friend's purchase.</li>
        <li>Withdraw to your UPI ID — it's paid within {data.payoutHours} hours of your request.</li>
      </ul>

      <div className="ref-stats">
        <div className="ref-stat"><b>{formatINR(t.available)}</b><span>Ready to withdraw</span></div>
        <div className="ref-stat"><b>{formatINR(t.held)}</b><span>On hold</span></div>
        <div className="ref-stat"><b>{formatINR(t.requested)}</b><span>Processing</span></div>
        <div className="ref-stat"><b>{formatINR(t.paidOut)}</b><span>Paid to you</span></div>
      </div>

      <h3 className="wallet-history-title">Withdraw to UPI</h3>
      {openPayout ? (
        <p className="wallet-note" role="status">
          {formatINR(openPayout.amount)} is on its way to <b>{openPayout.upiId}</b> — it will be paid by {dateTime(openPayout.dueBy)}.
          You can ask for the next withdrawal once this one has been paid.
        </p>
      ) : t.available > 0 ? (
        <form className="refer-payout" onSubmit={withdraw} noValidate>
          <div className="field">
            <label htmlFor="refer-upi">UPI ID</label>
            <input id="refer-upi" value={upiId} maxLength={100} autoComplete="off" spellCheck={false} placeholder="name@okhdfcbank"
              aria-invalid={!!upiProblem} onChange={(e) => { setUpiId(e.target.value.replace(/\s+/g, "")); setError(""); }} />
            {upiProblem && <p className="field-error">{upiProblem}</p>}
          </div>
          <div className="field">
            <label htmlFor="refer-upi-name">Name on the UPI account</label>
            <input id="refer-upi-name" value={upiName} maxLength={100} autoComplete="name"
              onChange={(e) => { setUpiName(e.target.value); setError(""); }} />
          </div>
          <button className="btn btn-solid" type="submit" disabled={sending} style={{ width: "100%" }}>
            {sending ? "Sending…" : `Withdraw ${formatINR(t.available)}`}
          </button>
          {error && <p className="field-error" role="alert">{error}</p>}
        </form>
      ) : (
        <p className="wallet-muted wallet-empty">
          {t.held > 0
            ? `Nothing is ready yet — your ${formatINR(t.held)} on hold can be withdrawn ${data.holdDays} days after each purchase.`
            : "No earnings yet. Share your code — you'll see each friend's purchase here."}
        </p>
      )}

      {data.earnings.length > 0 && (
        <>
          <h3 className="wallet-history-title">Earnings</h3>
          <ul className="ref-list wallet-history">
            {data.earnings.map((e) => (
              <li key={e.id}>
                <span>
                  <span className="wallet-type">{EARNING_STATUS[e.status]}</span>
                  {e.buyerName} bought {e.itemTitle || "a program"}{" "}
                  <small>· {shortDate(e.createdAt)}
                    {e.status === "held" ? ` · ready on ${shortDate(e.availableAt)}` : ""}
                    {e.status === "cancelled" && e.cancelReason ? ` · ${e.cancelReason}` : ""}
                  </small>
                </span>
                <b className={e.status === "cancelled" ? "wallet-out" : "wallet-in"}>{e.status === "cancelled" ? "" : "+"}{formatINR(e.amount)}</b>
              </li>
            ))}
          </ul>
        </>
      )}

      {data.payouts.length > 0 && (
        <>
          <h3 className="wallet-history-title">Withdrawals</h3>
          <ul className="ref-list wallet-history">
            {data.payouts.map((p) => (
              <li key={p.id}>
                <span>
                  <span className="wallet-type">{PAYOUT_STATUS[p.status]}</span>
                  To {p.upiId}{" "}
                  <small>· {shortDate(p.createdAt)}
                    {p.status === "paid" && p.reference ? ` · UPI ref ${p.reference}` : ""}
                    {p.status === "rejected" && p.adminNote ? ` · ${p.adminNote}` : ""}
                  </small>
                </span>
                <b className="wallet-out">{formatINR(p.amount)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
