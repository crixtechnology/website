import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { usePageMeta } from "../hooks/usePageMeta.js";
import { verifyDocumentCode, verifyDocumentFile, lookupDocuments } from "../services/api.js";
import "../styles/documents.css";

// Offer letters & certificates issued by Crix (Admin → Letters & certificates).
//   /verify, /verify/:code — anyone checks a document: its verification code or
//     QR code shows what Crix actually issued; or upload the PDF to see whether
//     it is the untouched original file.
//   /my-documents — no login: enter the email the documents were issued to (or
//     a reference no.) and see each one's name, kind, issue date, reference no.,
//     domain and whether it is genuine. No PDFs here.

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
    ["Period", doc.startDate ? `${fmt(doc.startDate)} to ${fmt(doc.endDate)}` : ""],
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
          <p>{viaFile && doc.result === "genuine" ? "This PDF is the original file Crix Technology issued, unchanged. " : ""}{r.text}</p>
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
  usePageMeta({
    title: "Verify an Offer Letter or Certificate | Crix Technology",
    description: "Check that an offer letter or internship certificate from Crix Technology is genuine — enter its verification code, scan its QR code or upload the PDF.",
  });
  const [code, setCode] = useState(codeParam || "");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState(null); // { doc, viaFile } | { error } | { fileMismatch }
  const fileRef = useRef(null);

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
    const tail = clean.split("/").filter(Boolean).pop();
    if (tail && tail.toUpperCase() !== String(codeParam || "").toUpperCase()) navigate(`/verify/${encodeURIComponent(tail)}`);
    else check(clean);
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
          Every offer letter and certificate from Crix Technology has a reference no., a 10-character verification code and a QR code at the
          bottom. Scan the QR code, enter the code, or upload the PDF to see exactly what we issued.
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
          Looking for your own documents? <Link to="/my-documents">See my documents</Link>. Questions about a document? <Link to="/contact">Contact us</Link>.
        </p>
      </div>
    </section>
  );
}

export function MyDocuments() {
  usePageMeta({
    title: "My Offer Letters & Certificates | Crix Technology",
    description: "See the offer letters and internship certificates Crix Technology has issued to you, and check that each one is genuine.",
  });
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!q.trim() || busy) return;
    setBusy(true);
    const r = await lookupDocuments(q.trim());
    setBusy(false);
    setRes(r);
  };

  const docs = res && res.ok ? res.documents : [];
  return (
    <section className="section doc-page" style={{ paddingTop: 140 }}>
      <div className="wrap" style={{ maxWidth: 820 }}>
        <span className="eyebrow">My documents</span>
        <h1 className="title-lg" style={{ margin: "14px 0 12px" }}>Your offer letters &amp; certificates</h1>
        <p className="doc-lead">
          Enter the email address your documents were issued to, or a reference no. You'll see each document's details and whether it is
          genuine. No login needed.
        </p>
        <form className="doc-panel" onSubmit={onSubmit}>
          <label htmlFor="doc-q" className="sr-only">Email or reference no.</label>
          <div className="doc-input-row">
            <input id="doc-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="you@example.com or CRIX/INT/2026/12/00001" maxLength={191} autoComplete="email" />
            <button className="btn btn-solid" disabled={busy || !q.trim()}>{busy ? "Searching…" : "Show"}</button>
          </div>
        </form>

        {res && !res.ok && <p className="form-error" role="alert" style={{ marginTop: 16 }}>{res.error}</p>}
        {res && res.ok && docs.length === 0 && (
          <p className="doc-note" role="status" style={{ marginTop: 20 }}>
            No documents were found for that. Check the spelling — it must be the email the documents were issued to. Still missing? <Link to="/contact">Contact us</Link>.
          </p>
        )}
        {docs.length > 0 && (
          <div className="doc-table-wrap" role="region" aria-label="Your documents" tabIndex={0}>
            <table className="doc-table">
              <thead>
                <tr><th>Name</th><th>Document</th><th>Issue date</th><th>Reference no.</th><th>Domain</th><th>Status</th></tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.refNo}>
                    <td data-label="Name">{d.recipientName}</td>
                    <td data-label="Document">{d.type === "offer_letter" ? "Offer letter" : "Certificate"}</td>
                    <td data-label="Issue date">{fmt(d.issueDate)}</td>
                    <td data-label="Reference no." className="mono">{d.refNo}</td>
                    <td data-label="Domain">{d.domain}</td>
                    <td data-label="Status">
                      <span className={`doc-pill doc-pill--${d.result === "genuine" ? "ok" : "bad"}`}>
                        {d.result === "genuine" ? "Genuine" : d.result === "revoked" ? "Revoked" : "Check failed"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="doc-note" style={{ marginTop: 28 }}>
          Someone else checking your document (a college or employer) can use <Link to="/verify">the verify page</Link> with the code or QR code on it.
        </p>
      </div>
    </section>
  );
}
