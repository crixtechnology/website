import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { usePageMeta, routeMeta } from "../hooks/usePageMeta.js";
import { useNoIndex } from "../hooks/useNoIndex.js";
import { verifyDocumentCode, verifyDocumentFile, verifyDocumentRef } from "../services/api.js";
import "../styles/documents.css";

// Offer letters & certificates issued by Crix (Admin → Letters & certificates).
// /verify, /verify/:code — anyone checks a document, no login: its
// verification code or QR code shows what Crix actually issued; or upload the
// PDF to see whether it is the untouched original file.

const fmt = (iso) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });
};

const RESULT = {
  genuine: { cls: "ok", title: "Genuine document", text: "Crix Technology issued this document and it is valid. Check that every detail on your copy matches the details below — if anything differs, that copy has been altered." },
  revoked: { cls: "bad", title: "Revoked — no longer valid", text: "Crix Technology issued this document but has since revoked it. It must not be accepted." },
  tampered: { cls: "bad", title: "Can't be confirmed", text: "This record failed its integrity check. Don't accept the document; please contact Crix Technology." },
};

function ResultCard({ doc, viaFile }) {
  const r = RESULT[doc.result] || RESULT.tampered;
  const rows = [
    ["Document", doc.typeLabel],
    ["Reference no.", doc.refNo],
    ["Verification code", doc.verifyCode],
    ["Issued to", doc.recipientName],
    ["College", doc.college],
    ["Enrollment no.", doc.enrollmentNumber],
    ["Domain", doc.domain],
    ["Position", doc.position],
    ["Duration", doc.durationLabel],
    ["Period", doc.startDate && doc.endDate ? `${fmt(doc.startDate)} to ${fmt(doc.endDate)}` : ""],
    ["Start date", doc.endDate ? "" : fmt(doc.startDate)], // offer letters have no end date
    ["Mode", doc.mode],
    ["Issue date", fmt(doc.issueDate)],
    ["Signed by", doc.signatoryName ? `${doc.signatoryName}, ${doc.signatoryTitle}` : ""],
    ["Issued by", doc.issuer],
    ["Revoked on", doc.revokedAt ? new Date(doc.revokedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }) : ""],
  ].filter(([, v]) => v);
  return (
    <div className={`doc-result doc-result--${r.cls}`} role="status">
      <div className="doc-result-head">
        <span className="doc-result-icon" aria-hidden="true">{r.cls === "ok" ? "✓" : "!"}</span>
        <div>
          <h2>{r.title}</h2>
          <p>{viaFile && doc.result === "genuine"
            ? doc.variant === "unsigned"
              ? "This PDF is the unchanged copy without signature and stamp that Crix Technology issued, for printing and signing by hand. "
              : "This PDF is the original file Crix Technology issued, unchanged. "
            : ""}{r.text}</p>
        </div>
      </div>
      <dl className="doc-details">
        {rows.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export function VerifyDocument() {
  const { code: codeParam } = useParams();
  const navigate = useNavigate();
  // /verify is indexed (title, description and keywords from data/seo.json);
  // /verify/<code> shows one person's document, so it isn't, and points at /verify.
  usePageMeta({ ...routeMeta("/verify"), canonicalPath: "/verify" });
  useNoIndex(!!codeParam);
  const [code, setCode] = useState(codeParam || "");
  const [ref, setRef] = useState({ refNo: "", name: "" });
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null); // { doc, viaFile } | { error } | { fileMismatch }
  const fileRef = useRef(null);
  const nameRef = useRef(null);

  const check = async (value) => {
    const v = String(value || "").trim();
    if (!v) return;
    setBusy("code");
    setResult(null);
    const res = await verifyDocumentCode(v);
    setBusy("");
    if (res.ok && res.document) setResult({ doc: res.document });
    else setResult({ error: res.error || "Couldn't check that code.", notFound: res.result === "not_found" });
  };

  useEffect(() => {
    if (codeParam) { setCode(codeParam); check(codeParam); }
  }, [codeParam]);

  const onSubmit = (e) => {
    e.preventDefault();
    const clean = code.trim();
    if (!clean) return;
    // A reference no. typed here: it needs the name with it, in the form below.
    if (/^crix\s*\//i.test(clean)) {
      setRef((r) => ({ ...r, refNo: clean }));
      setCode("");
      setResult(null);
      nameRef.current?.focus();
      return;
    }
    const tail = clean.split("/").filter(Boolean).pop();
    if (tail && tail.toUpperCase() !== String(codeParam || "").toUpperCase()) navigate(`/verify/${encodeURIComponent(tail)}`);
    else check(clean);
  };

  const onRef = async (e) => {
    e.preventDefault();
    if (!ref.refNo.trim() || !ref.name.trim() || busy) return;
    setBusy("ref");
    setResult(null);
    const res = await verifyDocumentRef(ref.refNo.trim(), ref.name.trim());
    setBusy("");
    if (res.ok && res.document) setResult({ doc: res.document });
    else setResult({ error: res.error || "Couldn't check that document.", notFound: res.result === "not_found" });
  };

  const onFile = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (fileRef.current) fileRef.current.value = "";
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { setResult({ error: "That file is too large to be one of our documents." }); return; }
    setBusy("file");
    setResult(null);
    const res = await verifyDocumentFile(f);
    setBusy("");
    if (!res.ok) setResult({ error: res.error || "Couldn't check that file." });
    else if (res.match) setResult({ doc: res.document, viaFile: true });
    else setResult({ fileMismatch: res.message, fileName: f.name });
  };

  return (
    <section className="section doc-page" style={{ paddingTop: 140 }}>
      <div className="wrap" style={{ maxWidth: 820 }}>
        <span className="eyebrow">Document verification</span>
        <h1 className="title-lg" style={{ margin: "14px 0 12px" }}>Is this offer letter or certificate genuine?</h1>
        <p className="doc-lead">
          Scan the QR code at the bottom of the document, enter its 10-character verification code, or upload the PDF to see exactly what we
          issued. An older document without a code is checked by its reference no. and name.
        </p>

        <div className="doc-panels">
          <form className="doc-panel" onSubmit={onSubmit}>
            <h2>Enter the verification code</h2>
            <label htmlFor="doc-code" className="sr-only">Verification code</label>
            <div className="doc-input-row">
              <input id="doc-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. ABCDE-23456"
                autoComplete="off" spellCheck="false" maxLength={200} />
              <button className="btn btn-solid" disabled={!!busy || !code.trim()}>{busy === "code" ? "Checking…" : "Verify"}</button>
            </div>
          </form>
          <div className="doc-panel">
            <h2>Or upload the PDF</h2>
            <p className="doc-note">Shows whether the file is the original we issued, without a single change.</p>
            <label className="btn btn-ghost" style={{ cursor: busy ? "wait" : "pointer" }}>
              {busy === "file" ? "Checking…" : "Choose a PDF"}
              <input ref={fileRef} type="file" accept="application/pdf,.pdf" onChange={onFile} disabled={!!busy} style={{ display: "none" }} />
            </label>
          </div>
          <form className="doc-panel doc-panel--wide" onSubmit={onRef}>
            <h2>No code on it? Use the reference no. and name</h2>
            <p className="doc-note">For offer letters and certificates issued before December 2026. Type both as printed on the document.</p>
            <div className="doc-input-row">
              <label htmlFor="doc-ref" className="sr-only">Reference no. or certificate no.</label>
              <input id="doc-ref" value={ref.refNo} onChange={(e) => setRef((r) => ({ ...r, refNo: e.target.value }))}
                placeholder="Reference no., e.g. CRIX/CERT/2026/07/…" autoComplete="off" spellCheck="false" maxLength={60} />
              <label htmlFor="doc-name" className="sr-only">Full name on the document</label>
              <input id="doc-name" ref={nameRef} value={ref.name} onChange={(e) => setRef((r) => ({ ...r, name: e.target.value }))}
                placeholder="Full name on the document" autoComplete="off" spellCheck="false" maxLength={120} />
              <button className="btn btn-solid" disabled={!!busy || !ref.refNo.trim() || !ref.name.trim()}>{busy === "ref" ? "Checking…" : "Verify"}</button>
            </div>
          </form>
        </div>

        {result && result.doc && <ResultCard doc={result.doc} viaFile={result.viaFile} />}
        {result && result.fileMismatch && (
          <div className="doc-result doc-result--bad" role="status">
            <div className="doc-result-head">
              <span className="doc-result-icon" aria-hidden="true">!</span>
              <div>
                <h2>Not an original file</h2>
                <p>{result.fileMismatch}</p>
              </div>
            </div>
          </div>
        )}
        {result && result.error && (
          <div className={`doc-result ${result.notFound ? "doc-result--bad" : ""}`} role="alert">
            <div className="doc-result-head">
              <span className="doc-result-icon" aria-hidden="true">!</span>
              <div>
                <h2>{result.notFound ? "No such document" : "Couldn't check"}</h2>
                <p>{result.error}</p>
              </div>
            </div>
          </div>
        )}

        <p className="doc-note" style={{ marginTop: 28 }}>
          Questions about a document? <Link to="/contact">Contact us</Link>.
        </p>
      </div>
    </section>
  );
}
