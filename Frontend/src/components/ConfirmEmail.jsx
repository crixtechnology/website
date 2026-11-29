import { useContext, useEffect, useState } from "react";
import { UserContext } from "../context/UserContext.jsx";
import { Alert } from "./ui.jsx";
import { requestEmailConfirm, confirmEmail } from "../services/api.js";

// "Confirm your email" under the Email field in Profile. Only for an older
// account made from the login form before sign-up asked for an emailed code:
// confirming the address once lets Google sign-in be used with it (the server
// won't link Google to an unconfirmed email — routes/auth.js). Not a <form>:
// it sits inside the profile form, and forms can't be nested.
export default function ConfirmEmail() {
  const { user, refreshUser } = useContext(UserContext);
  const [phase, setPhase] = useState("idle"); // idle -> code -> done
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  // Only a definite "not confirmed" — an older cached user without the field shows nothing.
  if (!user || (user.emailVerified !== false && phase !== "done")) return null;
  if (phase === "done") {
    return <Alert inline kind="success">Email confirmed. You can now also sign in with Google.</Alert>;
  }

  const send = async () => {
    if (busy || resendIn > 0) return;
    setBusy(true);
    setStatus({ text: "", kind: "" });
    const res = await requestEmailConfirm();
    setBusy(false);
    if (!res.ok) { setStatus({ text: res.error, kind: "error" }); return; }
    if (res.verified) { setPhase("done"); refreshUser(); return; }
    setPhase("code");
    setResendIn(60);
    setStatus({ text: res.message, kind: "info" });
  };

  const submit = async () => {
    if (busy) return;
    if (!/^\d{6}$/.test(code.trim())) { setStatus({ text: "Enter the 6-digit code from your email.", kind: "error" }); return; }
    setBusy(true);
    const res = await confirmEmail(code.trim());
    setBusy(false);
    if (!res.ok) { setStatus({ text: res.error, kind: "error" }); return; }
    setCode("");
    setPhase("done");
    refreshUser();
  };

  return (
    <div className="confirm-email" style={{ marginTop: 10 }}>
      <p className="form-note" style={{ margin: "0 0 8px" }}>
        <b>Confirm your email</b> — we'll send a 6-digit code to it. Once it's confirmed, you can also sign in with Google.
      </p>
      {phase === "code" && (
        <div className="field" style={{ marginBottom: 8 }}>
          <label htmlFor="pf-confirm-code">6-digit code</label>
          <input id="pf-confirm-code" value={code} inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="one-time-code"
            placeholder="123456" disabled={busy}
            onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setStatus({ text: "", kind: "" }); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} />
        </div>
      )}
      <Alert inline kind={status.kind}>{status.text}</Alert>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {phase === "code" && (
          <button type="button" className="btn btn-solid" disabled={busy} onClick={submit}>{busy ? "Checking…" : "Confirm email"}</button>
        )}
        <button type="button" className={phase === "code" ? "btn btn-ghost" : "btn btn-solid"} disabled={busy || resendIn > 0} onClick={send}>
          {phase === "code" ? (resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code") : busy ? "Sending…" : "Send code"}
        </button>
      </div>
    </div>
  );
}
