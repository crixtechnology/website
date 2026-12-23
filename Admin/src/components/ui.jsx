import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

/* ---------- CopyButton: copies a value (email, phone...) ---------- */
export function CopyButton({ value, label }) {
  const [done, setDone] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch (e) {
      // Older browsers / non-secure contexts: fall back to a hidden textarea.
      const ta = document.createElement("textarea");
      ta.value = value; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch (err) { /* nothing else to try */ }
      ta.remove();
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), 1800);
  };
  return (
    <button type="button" className={`copy-btn${done ? " is-done" : ""}`} onClick={copy}
      aria-label={done ? `${label} copied` : `Copy ${label}`} title={done ? "Copied" : `Copy ${label}`}>
      {done ? <span>Copied ✓</span> : (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" />
        </svg>
      )}
    </button>
  );
}

/* ---------- ConfirmBox: an in-page "are you sure?" for actions that can't be undone ---------- */
// Starts on Cancel, so a stray Enter never confirms. Escape or a click outside cancels.
export function ConfirmBox({ title, confirmLabel, onConfirm, onCancel, children }) {
  const id = useId();
  const box = useRef(null);
  const cancelBtn = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    cancelBtn.current.focus();
    return () => { if (before && before.isConnected) before.focus(); };
  }, []);
  const onKeyDown = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); onCancel(); }
    if (e.key !== "Tab") return;
    // Keep the keyboard inside the box while it is open.
    const buttons = [...box.current.querySelectorAll("button")];
    const edge = e.shiftKey ? buttons[0] : buttons[buttons.length - 1];
    if (document.activeElement === edge || !box.current.contains(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? buttons[buttons.length - 1] : buttons[0]).focus();
    }
  };
  return createPortal(
    <div className="confirm-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }} onKeyDown={onKeyDown}>
      <div className="confirm-box" ref={box} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} tabIndex={-1}>
        <h3 id={`${id}-t`}>{title}</h3>
        <div id={`${id}-d`}>{children}</div>
        <div className="admin-actions">
          <button type="button" className="btn btn-ghost" ref={cancelBtn} onClick={onCancel}>Cancel</button>
          <button type="button" className="btn btn-ghost admin-danger" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
