import { Suspense, lazy, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import HelpAgent from "./HelpAgent.jsx";
import { site, marquee, programDeliverables } from "../data/content.js";
import {
  submitApplication, createRazorpayOrder, verifyPayment, submitContact, getUpgradeOptions, createUpgradeOrder,
  getPriceQuote, payWithWallet, releaseRazorpayOrder, forgotPassword, resetPassword, hasAccountOnThisDevice,
  checkReferralCode, rememberedReferralCode,
} from "../services/api.js";
import { UserContext, isProfileComplete, profileMissing } from "../context/UserContext.jsx";
import { IDLE_TIMEOUT_MINUTES } from "../hooks/useIdleLogout.js";
import { usePendingPaymentRequests } from "../hooks/usePendingPaymentRequests.js";
import ErrorBoundary from "./ErrorBoundary.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import { trackEvent, analyticsAvailable, openCookieSettings } from "../utils/analytics.js";
import { prefetchRoute } from "../utils/prefetch.js";
import { isValidEmail, emailFormatError, emailError, nameError, looksLikePhone } from "../utils/validators.js";
import { phoneFieldError, compactPhone } from "../utils/phone.js";
import PhoneInput from "./PhoneInput.jsx";
import { FieldError, EmailFieldNote, emailFieldProblem } from "./FormFields.jsx";
import { useEmailCheck } from "../hooks/useEmailCheck.js";
import { useTouched, focusFirstError } from "../hooks/useTouched.js";
import { variantLabel } from "../utils/variants.js";
import { TIER_ORDER, offeredTiers, planPrice, listPrice, offPercent, formatINR, isOpenForBuy, tierLabel } from "../utils/tiers.js";
import { startsInFuture, formatStartDate } from "../utils/startDate.js";
import { formatDuration, isBcaSpecial } from "../utils/duration.js";
import { walletOffPrice } from "../hooks/useWalletCredit.js";
import { programTitle } from "../hooks/usePageMeta.js";
import { usePriceText, useVisitorBonus, bonusOff } from "../hooks/usePriceText.js";
import { isFull, placeWord, positionsTag, programFacts, stipendInfo } from "../utils/positions.js";

export const REDUCED =
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Locks the page from scrolling behind a modal while it's open (used by
// every .modal-backdrop popup). A plain `body{overflow:hidden}` is NOT
// enough on real mobile browsers — iOS Safari and many Android browsers
// don't reliably block *touch-driven* scrolling just from that (a
// long-standing, widely-documented gap), so the page kept scrolling behind
// an open popup: background content (including the footer) would slide up
// underneath it, and on some mobile GPUs a position:fixed + backdrop-filter
// element can visibly glitch against content scrolling under it, briefly
// showing that content on top. Pinning body itself with position:fixed at
// the saved scroll offset (the standard robust technique for this) blocks
// touch scrolling outright instead of just hiding a scrollbar, so there's
// nothing left to scroll behind the popup in the first place. Restores the
// exact scroll position on close.
export function useBodyScrollLock(active) {
  useEffect(() => {
    if (!active) return;
    const scrollY = window.scrollY;
    const body = document.body.style;
    const prev = { position: body.position, top: body.top, left: body.left, right: body.right, width: body.width };
    body.position = "fixed";
    body.top = `-${scrollY}px`;
    body.left = "0";
    body.right = "0";
    body.width = "100%";
    return () => {
      body.position = prev.position;
      body.top = prev.top;
      body.left = prev.left;
      body.right = prev.right;
      body.width = prev.width;
      // html{scroll-behavior:smooth} (global.css) would otherwise turn this
      // restore into a slow animated scroll instead of landing instantly
      // back where the user was.
      const htmlStyle = document.documentElement.style;
      const prevBehavior = htmlStyle.scrollBehavior;
      htmlStyle.scrollBehavior = "auto";
      window.scrollTo(0, scrollY);
      htmlStyle.scrollBehavior = prevBehavior;
    };
  }, [active]);
}

// Popups can stack (the login popup opens over the buy popup), and Escape
// should close only the one on top — not every popup that happens to be open.
// Each open popup registers on this stack; only the last one answers Escape.
const modalStack = [];
export function useModalEscape(active, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active) return;
    const entry = {};
    modalStack.push(entry);
    const onKey = (e) => {
      if (e.key === "Escape" && modalStack[modalStack.length - 1] === entry) closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const at = modalStack.indexOf(entry);
      if (at >= 0) modalStack.splice(at, 1);
    };
  }, [active]);
}

// Keyboard/screen-reader focus for popups: moves focus onto the dialog when it
// opens (so Tab starts inside it, not on the page behind), keeps Tab cycling
// within it, and returns focus to whatever opened it when it closes. Call it
// next to useBodyScrollLock with the same "is open" flag.
export function useModalFocus(active) {
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement;
    const dialog = () => {
      const boxes = document.querySelectorAll(".modal-box");
      return boxes.length ? boxes[boxes.length - 1] : null;
    };
    // Next tick, so the dialog has rendered. Focus the dialog itself rather than
    // its first field — that would pop the on-screen keyboard open on phones.
    const t = setTimeout(() => {
      const box = dialog();
      if (box && !box.contains(document.activeElement)) {
        box.setAttribute("tabindex", "-1");
        box.focus({ preventScroll: true });
      }
    }, 0);
    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const box = dialog();
      if (!box) return;
      const focusable = [...box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled])')]
        .filter((el) => el.getClientRects().length > 0);
      if (!focusable.length) { e.preventDefault(); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      if (opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [active]);
}

/* ---------- Reveal (scroll-in animation wrapper) ---------- */
// Content that's already in the viewport the moment this mounts (almost
// always true for above-the-fold sections right after a page navigation —
// ScrollToTop in App.jsx resets scroll to 0 on every route change) never
// gets a meaningful "scroll into view" moment: animating it in from
// opacity:0/blur(8px) over .9s is just a flash of blurred text, not a
// reveal. That flash was real enough that legal pages were special-cased
// with .section--plain to skip the effect entirely (see global.css)
// instead of fixing it here. useLayoutEffect (synchronous, before the
// browser paints) plus an immediate in-viewport check means already-visible
// content gets the "in" class before its first paint — the browser never
// draws the blurred frame, so no transition is visible — while content
// that's genuinely below the fold still animates in on scroll as before.
// Section labels (.eyebrow) briefly "decode" from random characters when they
// reveal. Only edits the label's existing text node (never replaces it), so
// React still owns the node, and always ends on the exact original text.
const SCRAMBLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*/<>";
function scrambleEyebrows(root) {
  if (REDUCED) return;
  typeOut(root);
  const els = root.matches(".eyebrow") ? [root] : root.querySelectorAll(".eyebrow");
  els.forEach((el) => {
    const node = el.childNodes.length === 1 && el.firstChild.nodeType === 3 ? el.firstChild : null;
    if (!node || el.dataset.scrambled) return;
    el.dataset.scrambled = "1";
    const text = node.nodeValue;
    const t0 = performance.now(), dur = 650;
    const tick = (t) => {
      const k = Math.min((t - t0) / dur, 1);
      const shown = Math.floor(text.length * k);
      node.nodeValue = k < 1
        ? text.slice(0, shown) + text.slice(shown).replace(/\S/g, () => SCRAMBLE_CHARS[(Math.random() * SCRAMBLE_CHARS.length) | 0])
        : text;
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

// [data-typewriter] text (e.g. the CIN on About) types itself out, character
// by character, when its Reveal comes into view. Same text-node-only approach.
function typeOut(root) {
  root.querySelectorAll("[data-typewriter]").forEach((el) => {
    const node = el.childNodes.length === 1 && el.firstChild.nodeType === 3 ? el.firstChild : null;
    if (!node || el.dataset.typed) return;
    el.dataset.typed = "1";
    const text = node.nodeValue;
    const t0 = performance.now(), dur = Math.min(1400, text.length * 55);
    el.classList.add("is-typing");
    const tick = (t) => {
      const k = Math.min((t - t0) / dur, 1);
      node.nodeValue = text.slice(0, Math.max(1, Math.round(text.length * k)));
      if (k < 1) requestAnimationFrame(tick);
      else { node.nodeValue = text; el.classList.remove("is-typing"); }
    };
    requestAnimationFrame(tick);
  });
}

/* ---------- SectionIndex: "on this page" dot rail for long pages ----------
   Fixed to the left edge on wide screens only (upgrade.css hides it below
   1200px); highlights the section currently in the middle of the screen. */
export function SectionIndex({ items }) {
  const [active, setActive] = useState(items[0]?.id);
  const ids = items.map((i) => i.id).join(",");
  useEffect(() => {
    const els = ids.split(",").map((id) => document.getElementById(id)).filter(Boolean);
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => { if (e.isIntersecting) setActive(e.target.id); }),
      { rootMargin: "-45% 0px -50% 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ids]);
  return (
    <nav className="section-index" aria-label="On this page">
      <ul>
        {items.map((it) => (
          <li key={it.id}>
            <a href={`#${it.id}`} className={active === it.id ? "active" : ""} aria-current={active === it.id ? "true" : undefined}
              onClick={(e) => { e.preventDefault(); document.getElementById(it.id)?.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" }); }}>
              <span className="si-dot" aria-hidden="true"></span><span className="si-label">{it.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ---------- CopyButton: copies a value (email, phone, CIN...) ---------- */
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

/* ---------- burstConfetti: a small celebratory burst from an element ----------
   Plain DOM, removed after the animation; skipped for reduced motion. */
export function burstConfetti(fromEl) {
  if (REDUCED || typeof document === "undefined") return;
  const r = fromEl ? fromEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 0, height: 0 };
  const box = document.createElement("div");
  box.className = "confetti";
  box.style.left = r.left + r.width / 2 + "px";
  box.style.top = r.top + r.height / 2 + "px";
  const colors = ["#14C9C9", "#7FE8E0", "#F2B44C", "#E8EEF7", "#1EBE5D"];
  for (let n = 0; n < 28; n++) {
    const s = document.createElement("i");
    const a = (Math.PI * 2 * n) / 28 + Math.random() * 0.4;
    const d = 70 + Math.random() * 90;
    s.style.setProperty("--dx", Math.cos(a) * d + "px");
    s.style.setProperty("--dy", Math.sin(a) * d - 40 + "px");
    s.style.setProperty("--r", Math.random() * 720 - 360 + "deg");
    s.style.background = colors[n % colors.length];
    box.appendChild(s);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1400);
}

// Every Reveal on a page is checked together, in one pass, still before the
// first paint: measuring each one as it mounted made the browser recalculate
// the whole layout once per Reveal (dozens on the home page — most of a phone's
// load time), whereas reading every position first and only then adding the
// classes costs a single layout. One shared IntersectionObserver then handles
// everything below the fold.
const revealQueue = new Set();
let revealFlushScheduled = false;
let revealObserver = null;
// Elements already shown. React re-renders a Reveal's className (e.g. a card's
// entrance direction changes when a list is reordered or filtered), which wipes
// the "in" added here; Reveal puts it back from this set, or the element would
// stay invisible — an empty gap where a card should be.
const revealedEls = new WeakSet();
const showReveal = (el) => { revealedEls.add(el); el.classList.add("in"); scrambleEyebrows(el); };
function revealIO() {
  if (!revealObserver && typeof IntersectionObserver !== "undefined") {
    revealObserver = new IntersectionObserver(
      (es) => es.forEach((e) => { if (e.isIntersecting) { showReveal(e.target); revealObserver.unobserve(e.target); } }),
      { threshold: 0.15 }
    );
  }
  return revealObserver;
}
function flushReveals() {
  revealFlushScheduled = false;
  const els = [...revealQueue].filter((el) => el.isConnected);
  revealQueue.clear();
  const vh = window.innerHeight;
  const rects = els.map((el) => el.getBoundingClientRect()); // all reads first: one layout
  els.forEach((el, i) => {
    if (rects[i].top < vh && rects[i].bottom > 0) { showReveal(el); return; }
    const io = revealIO();
    if (io) io.observe(el); else showReveal(el);
  });
}

export function Reveal({ as: Tag = "div", variant = "reveal", className = "", children, style, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    revealQueue.add(el);
    // A microtask runs after this whole render has been committed but before
    // the browser paints, so visible content still never shows its "hidden" frame.
    if (!revealFlushScheduled) { revealFlushScheduled = true; queueMicrotask(flushReveals); }
    return () => { revealQueue.delete(el); if (revealObserver) revealObserver.unobserve(el); };
  }, []);
  // After every render (before paint): keep a shown element shown.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && revealedEls.has(el) && !el.classList.contains("in")) el.classList.add("in");
  });
  return <Tag ref={ref} className={`${variant} ${className}`} style={style} {...rest}>{children}</Tag>;
}

/* ---------- TiltCard ---------- */
export function TiltCard({ children, style, className }) {
  const ref = useRef(null);
  const onMove = (e) => {
    if (REDUCED) return;
    const card = ref.current, r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    card.style.transform = `perspective(900px) rotateY(${(x - 0.5) * 10}deg) rotateX(${(0.5 - y) * 10}deg)`;
    card.style.setProperty("--mx", x * 100 + "%");
    card.style.setProperty("--my", y * 100 + "%");
  };
  const onLeave = () => { if (ref.current) ref.current.style.transform = "perspective(900px)"; };
  // "lit" while on screen: a light travels around the border (upgrade.css).
  // Off-screen cards drop it so the animation doesn't run where nobody sees it.
  useEffect(() => {
    const card = ref.current;
    if (REDUCED || !card) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => card.classList.toggle("lit", e.isIntersecting)), { threshold: 0.3 });
    io.observe(card);
    return () => io.disconnect();
  }, []);
  return (
    <article ref={ref} className={`card${className ? ` ${className}` : ""}`} style={style} onPointerMove={onMove} onPointerLeave={onLeave}>
      {children}
    </article>
  );
}

/* ---------- SkeletonCards: shimmering stand-ins while live cards load ---------- */
export function SkeletonCards({ count = 3 }) {
  return Array.from({ length: count }, (_, i) => (
    <article key={i} className="card skeleton-card" aria-hidden="true">
      <span className="sk sk-pill"></span>
      <span className="sk sk-title"></span>
      <span className="sk sk-line"></span>
      <span className="sk sk-line"></span>
      <span className="sk sk-line sk-short"></span>
      <span className="sk sk-btn"></span>
    </article>
  ));
}

// A course/internship not yet open for buying (no price set yet, or the
// admin closed it) gets an "Inquire" button straight to WhatsApp instead of
// a dead end — to the Training + Internship number.
// `verb` lets the message (and the button copy that builds it) say "apply
// for" vs "enroll in" so the CTA itself signals internship vs course.
export function whatsappInquiryLink(title, verb = "learning more about") {
  const text = encodeURIComponent(`Hi Crix Technology! I'm interested in ${verb} "${title}". Could you share more details?`);
  return `https://wa.me/${site.whatsappAlt}?text=${text}`;
}

/* ---------- Plans (Basic / Plus / Pro) ----------
   PlanPrice: one plan's price — the final price, with the original price
   struck through and the "% off" badge when Admin set an original price
   (utils/tiers.js listPrice / offPercent). */
// `walletOff` (rupees): the student's wallet credit taken off as well — the
// final price shows, against the full price struck through.
// Logged out, everything between the first and last digit is X, with a * (₹4XX9*); logging in shows the price.
// A logged-out visitor's price has the signup bonus taken off the same way,
// as the credit it becomes once they sign up (PriceLoginNote says so).
export function PlanPrice({ plan, className = "", walletOff = 0 }) {
  const price = usePriceText();
  const bonus = useVisitorBonus();
  const off = walletOff > 0 ? walletOff : bonusOff(planPrice(plan), bonus);
  if (off > 0) {
    const full = listPrice(plan) || planPrice(plan);
    const final = Math.max(0, planPrice(plan) - off);
    const pct = full > 0 ? Math.round(((full - final) / full) * 100) : 0;
    return (
      <span className={`plan-price ${className}`}>
        <span className="price-old"><span className="sr-only">Full price </span>{price(full)}</span>
        <span className="price-now"><span className="sr-only">{walletOff > 0 ? "You pay " : "After signup bonus "}</span>{price(final)}</span>
        {pct > 0 && <span className="price-off">{pct}% off</span>}
      </span>
    );
  }
  const was = listPrice(plan);
  const pct = offPercent(plan);
  return (
    <span className={`plan-price ${className}`}>
      {was && <span className="price-old"><span className="sr-only">Original price </span>{price(was)}</span>}
      <span className="price-now">{was && <span className="sr-only">Now </span>}{price(planPrice(plan))}</span>
      {was && pct > 0 && <span className="price-off">{pct}% off</span>}
    </span>
  );
}

// PriceLoginNote: explains the * on a hidden fee (₹4XX9*) to a logged-out
// visitor, with Log in opening the login popup. Nothing once they're logged in.
export function PriceLoginNote({ className = "" }) {
  const { isLoggedIn, openAuthModal } = useContext(UserContext);
  const bonus = useVisitorBonus();
  if (isLoggedIn) return null;
  return (
    <p className={`price-login-note ${className}`.trim()}>
      *{bonus ? ` After the ${formatINR(bonus.amount)} signup bonus.` : ""}{" "}
      {openAuthModal ? (
        <button type="button" className="price-login-link" onClick={(e) => { e.stopPropagation(); openAuthModal("login"); }}>Log in</button>
      ) : "Log in"}{" "}
      to see the full price
    </p>
  );
}

// PlanCards: the plan comparison — a card per plan with its price and
// admin-written feature list, and a button that starts the purchase on that
// plan. This is the only place plans are shown (the "See more" popup and the
// standalone detail page); program cards carry no prices.
// When the viewer already owns the course, `ownedTier` turns the buttons into
// upgrade actions: their own plan is marked, lower plans read "included", and
// each higher plan offers "Upgrade to …" (via onUpgrade) instead of "Choose".
// readOnly: prices and features only, no buttons — for a place that only shows the fee.
export function PlanCards({ plans, onChoose, ownedTier, onUpgrade, readOnly = false }) {
  const ownedRank = ownedTier ? TIER_ORDER.indexOf(ownedTier) : -1;
  return (
    <>
      <div className="plan-cards" role="list" style={{ "--plans": plans.length }}>
        {plans.map((p) => {
          const rank = TIER_ORDER.indexOf(p.tier);
          return (
            <div className={`plan-card plan-card--${p.tier}`} role="listitem" key={p.tier}>
              <span className="plan-card-name">{tierLabel(p.tier)}</span>
              <PlanPrice plan={p} />
              {p.features?.length ? (
                <ul className="plan-features">
                  {p.features.map((f) => <li key={f}>{f}</li>)}
                </ul>
              ) : null}
              {readOnly ? (
                rank === ownedRank ? <span className="plan-owned">Your current plan</span> : null
              ) : !ownedTier ? (
                <button className="btn btn-solid buy-btn" onClick={() => onChoose(p.tier)}>
                  Choose {tierLabel(p.tier)}
                </button>
              ) : rank === ownedRank ? (
                <span className="plan-owned">Your current plan</span>
              ) : rank < ownedRank ? (
                <span className="plan-owned plan-owned--muted">Included in your plan</span>
              ) : (
                <button className="btn btn-solid buy-btn" onClick={() => onUpgrade(p.tier)}>
                  Upgrade to {tierLabel(p.tier)}
                </button>
              )}
            </div>
          );
        })}
      </div>
      <PriceLoginNote className="plan-cards-note" />
    </>
  );
}

/* ---------- DurationSwitch: pick one duration of a domain ----------
   variants: the domain's tracks, shortest first (utils/variants.js). Either
   onPick(index) — the card switches in place — or hrefOf(variant), which makes
   each option a link (a track's own page links to its other durations). */
// BCA Special (120 hours, a short program for BCA students — utils/duration.js)
// is always the last pill.
const isBcaLength = (v) => isBcaSpecial(v && v.durationDays);

export function DurationSwitch({ variants, active, onPick, hrefOf, label = "Duration" }) {
  if (!variants || variants.length < 2) return null;
  // Two options of the same length (a 6-month track with a stipend and one
  // without): the one that pays a stipend is the "Stipend" pill, last — or,
  // when more than one length has such a twin, "6 months Stipend" so they
  // can be told apart.
  const counts = {};
  variants.forEach((v) => { const t = variantLabel(v); counts[t] = (counts[t] || 0) + 1; });
  const paysStipend = (v) => { const info = stipendInfo(v); return !!info && !info.none; };
  const isStipendTwin = (v) => counts[variantLabel(v)] > 1 && paysStipend(v);
  const twins = variants.filter(isStipendTwin).length;
  const textOf = (v) => {
    const len = variantLabel(v);
    if (!isStipendTwin(v)) return len;
    return twins === 1 ? "Stipend" : <>{len}<span className="duration-opt-tag"> Stipend</span></>;
  };
  const option = (v, n, extra = "", after) => {
    const on = n === active;
    const cls = `duration-opt${on ? " on" : ""}${isStipendTwin(v) && twins === 1 ? " duration-opt--stipend" : ""}${extra}`;
    const aria = isStipendTwin(v) && twins === 1 ? `${variantLabel(v)} with stipend` : undefined;
    return hrefOf ? (
      <Link key={v.slug || n} to={hrefOf(v)} className={cls} aria-current={on ? "page" : undefined} aria-label={aria}
        onClick={after}>{textOf(v)}</Link>
    ) : (
      <button key={v.slug || n} type="button" className={cls} aria-pressed={on} aria-label={aria}
        onClick={() => { onPick(n); if (after) after(); }}>{textOf(v)}</button>
    );
  };
  const all = variants.map((v, n) => n);
  // Order: the other lengths, then the stipend option(s), then BCA Special last.
  const bca = all.filter((n) => isBcaLength(variants[n]) && !isStipendTwin(variants[n]));
  const plain = all.filter((n) => !isStipendTwin(variants[n]) && !bca.includes(n));
  const stipend = all.filter((n) => isStipendTwin(variants[n]));
  const items = [...plain, ...stipend, ...bca].map((n) => option(variants[n], n));
  // A thin "|" between the pills so each one reads as separate (decorative only).
  return (
    <PillRow label={label}>
      {items.flatMap((el, i) => (i ? [<span key={`sep-${i}`} className="duration-sep" aria-hidden="true">|</span>, el] : [el]))}
    </PillRow>
  );
}

// The pill row. Where it wraps onto a second line, the "|" at the break would
// sit at a line's start or end — those are hidden (kept in place, so the
// layout doesn't shift), leaving dividers only between pills on one line.
function PillRow({ label, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return undefined;
    const trim = () => {
      row.querySelectorAll(":scope > .duration-sep").forEach((sep) => {
        const prev = sep.previousElementSibling;
        const next = sep.nextElementSibling;
        if (!prev || !next) return;
        const mid = (el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
        sep.style.visibility = Math.abs(mid(prev) - mid(next)) > 4 ? "hidden" : "";
      });
    };
    trim();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(trim);
    ro.observe(row);
    return () => ro.disconnect();
  });
  return <div ref={ref} className="duration-switch" role="group" aria-label={label}>{children}</div>;
}

/* ---------- TrainingCard: a Training + Internship track ----------
   The same card as a Careers or Free Internship role (Careers.jsx OpeningCard,
   FreeInternships.jsx FreeOpeningCard — .job-card): type pill and positions
   tag, a badge on the right, title, the shared facts (utils/positions.js
   programFacts), then the two buttons. The description and skills live only
   in View details. Only the
   content differs: "Paid training" instead of "Free", the training fee
   with Enroll now (pay online through Razorpay) instead of an application with
   a test, and View details opens the track's own page. A track the admin gave
   no price, or one that's full, offers Request to apply instead. onBuy(item)
   opens the checkout; without it the button goes to the Training + Internship
   page, which opens it. `switcher` is the duration switch of a grouped domain. */
// `wallet` (hooks/useWalletCredit.js) is the logged-in student's credit: when
// some of it would come off the fee, the card also shows what they'd pay.
export function TrainingCard({ item, i = 0, owned, onInquire, onBuy, onDetail, switcher = null, wallet = null }) {
  const navigate = useNavigate();
  const { isAdmin } = useContext(UserContext);
  const full = isFull(item);
  // Admin's Open/Closed switch: a closed track takes no enrollments.
  const closed = item.status === "closed";
  const facts = programFacts({ ...item, type: "internship" }, { stipendStrip: true });
  // The fee the admin set: the cheapest plan's price ("From" when there are several).
  const plans = offeredTiers(item);
  const cheapest = plans.length ? plans.reduce((a, b) => (planPrice(b) < planPrice(a) ? b : a)) : null;
  const canBuy = isOpenForBuy(item) && !full && !!item.slug;
  const walletOff = cheapest && !owned ? walletOffPrice(planPrice(cheapest), wallet) : 0;
  const buy = () => {
    if (onBuy) onBuy(item);
    else navigate(`/training-internship?buy=${encodeURIComponent(item.slug)}`);
  };
  const open = () => {
    if (item.slug) navigate(`/programs/${item.slug}`);
    else if (onDetail) onDetail({ item, kind: "internship", isProgram: true });
  };
  return (
    <Reveal as="div" variant={i % 3 === 0 ? "reveal-l" : i % 3 === 2 ? "reveal-r" : "reveal-top"} style={{ "--i": i }}>
      <TiltCard className="card-type-internship job-card">
        {/* The whole card opens the details; the buttons below are the keyboard route. */}
        <div className="job-card-body" onClick={open}>
          <div className="card-top">
            <div className="card-top-left">
              <span className="type-pill type-pill--internship">Training + Internship</span>
              {/* Closed (Admin's Open/Closed switch): the badge says so, never "Open" too. */}
              {!closed && <span className={`tag${full ? " tag--full" : ""}`}>{positionsTag(item.positions, "Open")}</span>}
            </div>
            {closed ? <span className="closed-badge">Currently closed</span> : <span className="fee-pill">Paid training</span>}
          </div>
          {/* With a duration switch the switch names the length; alone, the title does
              (each length of a domain is its own card on Training + Internship). */}
          <h3>{switcher ? item.title : programTitle(item)}</h3>
          {switcher && <div onClick={(e) => e.stopPropagation()}>{switcher}</div>}
          <StipendStrip item={item} />
          {facts.length ? (
            <dl className="job-facts">
              {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          ) : null}
          {cheapest && !closed ? (
            <div className="card-price">
              <span className="card-price-label">{plans.length > 1 ? "Training fee from" : "Training fee"}</span>
              {/* Logged in with wallet credit: the credit is taken straight off —
                  the price they really pay, with the full price struck through. */}
              <PlanPrice plan={cheapest} walletOff={walletOff} />
              <PriceLoginNote />
              {walletOff > 0 && (
                <span className="card-price-wallet-note">
                  {walletOff >= planPrice(cheapest) ? "Paid in full from" : "Includes"} your {formatINR(walletOff)} wallet credit
                </span>
              )}
            </div>
          ) : null}
        </div>
        <div className="card-btn-row">
          {isAdmin && item.slug ? (
            <Link className="btn btn-solid buy-btn" to={`/learn/${item.slug}`}>Open training →</Link>
          ) : owned ? (
            <Link className="btn btn-solid buy-btn" to="/dashboard">View in My Dashboard →</Link>
          ) : closed ? (
            <button className="btn btn-solid buy-btn" disabled>Applications closed</button>
          ) : canBuy ? (
            <button className="btn btn-solid buy-btn" onClick={buy} title="Pay the training fee securely online with Razorpay">Enroll now</button>
          ) : (
            // Full or not, students apply — a full track's applicants hear about the next batch.
            <button className="btn btn-solid buy-btn" onClick={() => onInquire && onInquire(item)}>Request to apply</button>
          )}
          {item.slug ? (
            // A real link, so open-in-new-tab and crawlers still reach the track's page.
            <a className="btn btn-ghost see-more-btn" href={`/programs/${item.slug}`}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                open();
              }}>
              View details →
            </a>
          ) : (
            <button className="btn btn-ghost see-more-btn" onClick={open}>View details →</button>
          )}
        </div>
      </TiltCard>
    </Reveal>
  );
}

/* ---------- SignupBonusPopup: the welcome-credit offer on Training + Internship ----------
   Opens a moment after the page loads — every time a visitor who isn't logged
   in lands on it — telling them a new account gets `bonus` rupees of wallet
   credit to spend on a program. Nothing shows when the admin has set the bonus
   to 0 or someone is logged in (it closes if they log in meanwhile). */
export function SignupBonusPopup({ bonus }) {
  const { isLoggedIn, openAuthModal } = useContext(UserContext);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Not for someone who already has an account and is just logged out.
    if (isLoggedIn || !(bonus > 0) || hasAccountOnThisDevice()) { setOpen(false); return undefined; }
    const t = setTimeout(() => setOpen(true), 700);
    return () => clearTimeout(t);
  }, [isLoggedIn, bonus]);
  const close = () => setOpen(false);
  useBodyScrollLock(open);
  useModalFocus(open);
  useModalEscape(open, close);
  if (!open) return null;
  const claim = () => { close(); if (openAuthModal) openAuthModal("login"); };
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal-box bonus-modal" role="dialog" aria-modal="true" aria-labelledby="bonus-modal-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={close} aria-label="Close">✕</button>
        <span className="bonus-modal-gift" aria-hidden="true">🎁</span>
        <span className="eyebrow">Signup bonus</span>
        <h3 id="bonus-modal-title">Get {formatINR(bonus)} in your wallet</h3>
        <p>
          Create your free account and we add <b>{formatINR(bonus)}</b> of wallet credit straight away —
          it comes off your training fee at checkout.
        </p>
        <button type="button" className="btn btn-solid buy-btn" style={{ width: "100%" }} onClick={claim}>Sign up &amp; claim {formatINR(bonus)}</button>
        <button type="button" className="btn btn-ghost" style={{ width: "100%", marginTop: 8 }} onClick={close}>Maybe later</button>
      </div>
    </div>
  );
}

// The length a card opens on: 3 months (the one without a stipend twin's
// stipend, when there are two), else the shortest — but BCA Special (the last
// pill) only when it's the only length.
const DEFAULT_DAYS = 90;
function defaultVariant(variants) {
  const paysStipend = (v) => { const info = stipendInfo(v); return !!info && !info.none; };
  const three = (variants || []).map((v, n) => n).filter((n) => Number(variants[n].durationDays) === DEFAULT_DAYS);
  if (!three.length) {
    const notBca = (variants || []).findIndex((v) => !isBcaSpecial(v.durationDays));
    return notBca < 0 ? 0 : notBca;
  }
  return three.find((n) => !paysStipend(variants[n])) ?? three[0];
}

/* ---------- ProgramGroupCard: one card for a domain in several durations ----------
   The selected duration's track fills the card — its details, Request to apply
   and View details all follow the switch. ownedOf(item) says whether the
   student already has that track. A group of one is a plain TrainingCard.
   (isProgram / kind are accepted for the callers' sake; every card here is a track.) */
// eslint-disable-next-line no-unused-vars
export function ProgramGroupCard({ variants, ownedOf, isProgram, kind, ...cardProps }) {
  const [active, setActive] = useState(() => defaultVariant(variants));
  const item = variants[Math.min(active, variants.length - 1)];
  return (
    <TrainingCard {...cardProps} item={item} owned={ownedOf ? ownedOf(item) : false}
      switcher={variants.length > 1 ? <DurationSwitch variants={variants} active={active} onPick={setActive} label={`${item.title}: choose a duration`} /> : null} />
  );
}

/* ---------- TrainingContact: how to join a Training + Internship track ----------
   A priced track is bought online (Enroll now -> Razorpay). This is the other
   route: the Request to apply form or a call / WhatsApp to the Training +
   Internship team, for a track with no price yet or a student who wants to
   talk first. onApply opens the form; leave it out to show only the phone options. */
export function TrainingContact({ onApply, compact = false }) {
  const tel = `tel:${site.phoneAlt.replace(/[^\d+]/g, "")}`;
  return (
    <div className={`training-contact${compact ? " training-contact--compact" : ""}`}>
      {!compact && (
        <p className="training-contact-note">
          To join, pick a program and tap <b>Enroll now</b> — log in (or create a free account) and pay the training fee securely online with Razorpay.
          Want to talk first? Call or WhatsApp our {site.phoneAltLabel} team.
        </p>
      )}
      <div className="training-contact-row">
        {onApply && <button type="button" className="btn btn-solid buy-btn" onClick={onApply}>Request to apply</button>}
        <a className="btn btn-ghost" href={tel}>Call {site.phoneAlt}</a>
        <a className="wa-pill" href={`https://wa.me/${site.whatsappAlt || site.whatsapp}`} target="_blank" rel="noopener noreferrer"
          aria-label={`WhatsApp the ${site.phoneAltLabel} team`}>WhatsApp</a>
      </div>
    </div>
  );
}

/* ---------- InfoCard: a service card ---------- */
// Alternates entrance direction per column (left / top / right) so a 3-up grid
// visibly converges from different sides as it scrolls into view. "Inquiry"
// opens the service inquiry form; "See more" opens the service's details popup.
// (Training + Internship tracks use TrainingCard.)
export function InfoCard({ item, i, onDetail, onServiceInquire }) {
  const variant = i % 3 === 0 ? "reveal-l" : i % 3 === 2 ? "reveal-r" : "reveal-top";
  const openDetail = () => { if (onDetail) onDetail({ item, isProgram: false }); };
  return (
    <Reveal as="div" variant={variant} style={{ "--i": i }}>
      <TiltCard>
        <div className="card-top">
          <div className="card-top-left">
            <span className="tag">{item.tag}</span>
          </div>
        </div>
        <h3>{item.title}</h3>
        <div className="card-peek-wrap">
          <p className="card-benefit">{item.desc}</p>
        </div>
        <div className="card-btn-row">
          {onServiceInquire && (
            <button className="btn btn-solid buy-btn" onClick={() => onServiceInquire(item)} title="Send an inquiry about this service — no account needed">
              Inquiry
            </button>
          )}
          <button className="btn btn-ghost see-more-btn" onClick={openDetail}>
            See more →
          </button>
        </div>
      </TiltCard>
    </Reveal>
  );
}

/* ---------- BenefitIcon: small outline icons for the "Benefits of joining" grid ---------- */
export function BenefitIcon({ name }) {
  const p = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };
  switch (name) {
    case "gift":
      return (<svg {...p}><rect x="3" y="9" width="18" height="12" rx="1.5" /><path d="M3 9h18v4H3z" /><path d="M12 9v12" /><path d="M12 9C9.5 9 8 7.4 8 5.7 8 4.4 9 3.4 10.2 3.4 11.8 3.4 12 6.5 12 9z" /><path d="M12 9c2.5 0 4-1.6 4-3.3 0-1.3-1-2.3-2.2-2.3C12.2 3.4 12 6.5 12 9z" /></svg>);
    case "award":
      return (<svg {...p}><circle cx="12" cy="8" r="5.4" /><path d="M8.4 12.7 7 21l5-2.6L17 21l-1.4-8.3" /></svg>);
    case "home":
      return (<svg {...p}><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /><path d="M10 20v-6h4v6" /></svg>);
    case "document":
      return (<svg {...p}><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4" /><path d="M9.5 12.5h5M9.5 15.5h5M9.5 18h3" /></svg>);
    case "linkedin":
      return (<svg {...p}><circle cx="7" cy="7" r="2" /><path d="M7 11v9" /><path d="M12 20v-5.5c0-2 1.3-3.2 3-3.2s3 1.2 3 3.2V20" /><path d="M12 11v9" /></svg>);
    case "briefcase":
      return (<svg {...p}><rect x="3" y="8" width="18" height="12" rx="1.5" /><path d="M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 13h18" /></svg>);
    case "mentor":
      return (<svg {...p}><circle cx="12" cy="8" r="3.5" /><path d="M5 21c0-3.9 3.1-7 7-7 1 0 2 .2 2.8.6" /><path d="m15.5 17.5 1.5 1.5 3-3" /></svg>);
    case "tasks":
      return (<svg {...p}><rect x="5" y="4" width="14" height="17" rx="1.5" /><path d="M9 3.5h6v2H9z" /><path d="m8.5 12 1.5 1.5L13 10" /><path d="M8.5 17h7" /></svg>);
    case "chat":
      return (<svg {...p}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></svg>);
    case "star":
      return (<svg {...p}><path d="m12 3 2.6 5.9 6.4.6-4.8 4.3 1.4 6.3L12 17l-5.6 3.1 1.4-6.3-4.8-4.3 6.4-.6z" /></svg>);
    default:
      return null;
  }
}

/* ---------- Alert: the one shared success/error/info banner every form on
   the site renders its post-submit message through (Contact, BuyModal,
   InquiryModal, ServiceInquiryModal, AuthModal) — a colored, iconed box
   instead of each form's own plain, easy-to-miss line of text. ---------- */
// `inline` renders the message where it sits in the form instead of floating at the top of
// the screen. Inside a popup that matters: the floating one lands on top of the popup's own
// heading on a phone, and an error belongs next to the button that caused it.
export function Alert({ kind = "info", inline = false, children }) {
  if (!children) return null;
  const icon = kind === "error" ? "!" : kind === "success" ? "✓" : "ⓘ";
  // Portaled straight to <body> rather than rendered in place: `.alert`'s
  // CSS is `position:fixed` so it floats top-center over the whole page,
  // but nearly every form on the site lives inside a Reveal-animated
  // wrapper (transform + will-change:transform for the slide-in effect) —
  // and a `transform` on ANY ancestor turns `position:fixed` into
  // "fixed relative to that ancestor" instead of the viewport, per the
  // CSS spec. Portaling is the standard fix every toast library uses for
  // exactly this reason, so the floating position holds regardless of how
  // deep in the DOM (a modal, a Reveal, both at once) the call site is.
  const box = (
    <div className={`alert alert-${kind}${inline ? " alert-inline" : ""}`} role={kind === "error" ? "alert" : "status"} aria-live="polite">
      <span className="alert-icon" aria-hidden="true">{icon}</span>
      <span>{children}</span>
    </div>
  );
  return inline ? box : createPortal(box, document.body);
}

/* ---------- ProfileGate: a complete profile before any payment ----------
   Wraps a Pay button (and its boxes). While the signed-in account is missing
   a detail every purchase needs (context/UserContext.jsx profileMissing), it
   shows what's missing and a button to Profile instead, which brings them
   back here afterwards. The server refuses the payment too (PROFILE_INCOMPLETE).
   `onLeave` closes the popup the gate sits in before leaving the page. */
export function ProfileGate({ children, onLeave }) {
  const { user } = useContext(UserContext);
  const navigate = useNavigate();
  const location = useLocation();
  const missing = profileMissing(user);
  if (!user || missing.length === 0) return children;
  const go = () => {
    if (onLeave) onLeave();
    navigate(`/profile?reason=complete&next=${encodeURIComponent(location.pathname + location.search)}`);
  };
  return (
    <div className="profile-gate" role="status">
      <p className="form-note" style={{ marginTop: 0 }}>
        Add your {missing.join(" and ")} to your profile before paying — it goes on your receipt.
      </p>
      <button type="button" className="btn btn-solid" style={{ width: "100%" }} onClick={go}>Complete your profile →</button>
    </div>
  );
}

/* ---------- TermsCheckbox: "I agree to the Terms & Conditions" ----------
   Shown above every Pay button on the site (courses, internships, plan
   upgrades, payment requests). The Pay button stays
   disabled until it's ticked, and the server refuses to start a payment
   without it too (Backend/src/utils/terms.js). The links open in a new tab so
   reading the terms doesn't lose the checkout. `what` names the purchase in
   the sentence, e.g. "this course". */
/* ---------- DownloadPdfButton: save a text document (terms, rules) as a PDF ----------
   `getDocument()` returns { title, subtitle?, intro?, sections } (see
   utils/documentPdf.js). The PDF code is loaded only when pressed. */
export function DownloadPdfButton({ getDocument, label = "Download PDF", className = "btn btn-ghost pdf-btn" }) {
  const [state, setState] = useState("idle"); // idle | busy | error
  const onClick = async () => {
    if (state === "busy") return;
    setState("busy");
    try {
      const { downloadDocumentPdf } = await import("../utils/documentPdf.js");
      await downloadDocumentPdf(getDocument());
      setState("idle");
    } catch (e) {
      console.error("PDF download failed:", e);
      setState("error");
    }
  };
  return (
    <button type="button" className={className} onClick={onClick} disabled={state === "busy"}>
      <span aria-hidden="true">⤓ </span>
      {state === "busy" ? "Preparing PDF…" : state === "error" ? "Couldn't make the PDF — try again" : label}
    </button>
  );
}

export function TermsCheckbox({ checked, onChange, disabled = false, what = "this purchase" }) {
  return (
    <label className="check-row terms-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        I have read and agree to the{" "}
        <a href="/terms-of-service" target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a>,
        including the <a href="/terms-of-service#refunds" target="_blank" rel="noopener noreferrer">payment &amp; refund rules</a>,
        for {what}.
      </span>
    </label>
  );
}

// The checkout's "Have a referral code?" box. The code is checked with the server
// when applied (it must belong to a student who has bought a program, and not be
// the buyer's own); `applied` is { code, referrerName } or null. A code from a
// shared ?ref= link is filled in and checked on its own.
export function ReferralCodeField({ applied, onApply, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const remembered = rememberedReferralCode();
    if (!remembered) return undefined;
    let alive = true;
    setOpen(true);
    setCode(remembered);
    checkReferralCode(remembered).then((res) => {
      if (!alive) return;
      if (res.ok) onApply({ code: res.code, referrerName: res.referrerName });
    });
    return () => { alive = false; };
  }, [onApply]);

  const apply = async () => {
    if (checking || !code.trim()) { setError(code.trim() ? "" : "Enter a referral code."); return; }
    setChecking(true);
    setError("");
    const res = await checkReferralCode(code.trim());
    setChecking(false);
    if (res.ok) onApply({ code: res.code, referrerName: res.referrerName });
    else setError(res.error || "That referral code isn't valid.");
  };

  if (applied) {
    return (
      <div className="ref-applied" role="status">
        <span>Referral code <b>{applied.code}</b> from {applied.referrerName} applied ✓</span>
        <button type="button" className="link-btn" disabled={disabled} onClick={() => { onApply(null); setCode(""); }}>Remove</button>
      </div>
    );
  }
  if (!open) {
    return (
      <button type="button" className="link-btn ref-open" disabled={disabled} onClick={() => setOpen(true)}>
        Have a referral code?
      </button>
    );
  }
  return (
    <div className="ref-field">
      <label htmlFor="buy-ref-code">Referral code</label>
      <div className="ref-field-row">
        <input id="buy-ref-code" value={code} maxLength={32} autoComplete="off" spellCheck={false} disabled={disabled || checking}
          placeholder="e.g. CRIXK7P3QZ" aria-invalid={!!error} aria-describedby="buy-ref-hint"
          onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } }} />
        <button type="button" className="btn btn-ghost" onClick={apply} disabled={disabled || checking}>{checking ? "Checking…" : "Apply"}</button>
      </div>
      {error
        ? <p className="field-error" id="buy-ref-hint" role="alert">{error}</p>
        : <p className="ref-field-hint" id="buy-ref-hint">The friend who shared it earns a reward when you pay. Your price stays the same.</p>}
    </div>
  );
}

// Loads Razorpay's Checkout script on first use; resolves false if it can't.
// Shared by BuyModal and UpgradeModal.
export const loadRazorpayScript = () =>
  new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

// How long Checkout may stay open before it closes itself (seconds).
export const CHECKOUT_TIMEOUT_S = 300;

// Opens Razorpay Checkout (every payment on the site goes through here) and
// makes sure it always ends. Before, a failed payment left the buyer on
// Razorpay's own retry screen — and after a cancel in a UPI or bank app, on a
// spinner that never stopped — while the page behind waited for an answer
// that never came. Now a failure closes Checkout straight away, and one that
// never reports back closes after CHECKOUT_TIMEOUT_S; either way
// `onClose(failure)` runs exactly once: failure is null when the buyer simply
// closed it, else { reason } (Razorpay's text, if it gave one) or { timedOut: true }.
// A payment that did go through in the meantime is still confirmed by the
// server's Razorpay webhook. `options.handler` runs on success, as before.
// Ending without success also frees the order's wallet credit (releaseRazorpayOrder).
export function openRazorpayCheckout(options, onClose) {
  let done = false;
  let timer = null;
  const finish = (failure) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    // No payment: free the wallet credit this order was holding.
    releaseRazorpayOrder(options.order_id);
    onClose && onClose(failure);
  };
  const rzp = new window.Razorpay({
    ...options,
    timeout: CHECKOUT_TIMEOUT_S,
    // Our own Pay button is the retry: each try gets a fresh order.
    retry: { enabled: false },
    handler: (resp) => {
      done = true;
      clearTimeout(timer);
      return options.handler(resp);
    },
    modal: { ...(options.modal || {}), ondismiss: () => finish(null) },
  });
  rzp.on("payment.failed", (resp) => {
    // Report first: closing fires ondismiss, which would otherwise win as a plain "closed".
    finish({ reason: resp && resp.error && resp.error.description });
    try { rzp.close(); } catch (e) { /* already closed */ }
  });
  // Razorpay's own timeout should close it first; this is the backstop.
  timer = setTimeout(() => {
    if (done) return;
    finish({ timedOut: true });
    try { rzp.close(); } catch (e) { /* already closed */ }
  }, (CHECKOUT_TIMEOUT_S + 5) * 1000);
  rzp.open();
  return rzp;
}

// What to tell the buyer after openRazorpayCheckout reports a failure.
export const paymentFailedText = (failure) => (failure && failure.timedOut
  ? "The payment window timed out before the payment finished. If money left your account, it's confirmed automatically or returned within 5–7 working days — check My Dashboard, or try again."
  : `The payment didn't go through${failure && failure.reason ? ` (${failure.reason.replace(/\.$/, "")})` : ""}. If any money left your account, it's returned automatically within 5–7 working days. You can try again.`);

// The checkout's itemised total — plan price, wallet credit, what you pay — as
// the server will charge it. `onPayable` tells the buy button what to show as
// the amount. getQuote(): where the price comes from — the checkout's plan
// quote by default; a payment request passes its own (PaymentRequests.jsx).
// Keep it stable (useCallback): a new function re-prices.
export function CheckoutExtras({ item, tier, onPayable, onWalletCovers, getQuote }) {
  const [quote, setQuote] = useState(null);

  useEffect(() => {
    let alive = true;
    onPayable(null);
    onWalletCovers(null);
    (getQuote ? getQuote() : getPriceQuote(item.slug, tier)).then((res) => {
      if (!alive) return;
      setQuote(res.ok ? res : null);
      onPayable(res.ok ? res.payable : null);
      onWalletCovers(res.ok && res.walletCoversAll ? res.walletPayable : null);
    });
    return () => { alive = false; };
  }, [item.slug, tier, onPayable, onWalletCovers, getQuote]);

  // When the wallet pays in full (BuyModal's "Pay with wallet"), the summary shows
  // that — the whole price from wallet credit, nothing left to pay — not the ₹1
  // Razorpay would leave if the credit were applied as a discount.
  const walletAll = !!(quote && quote.walletCoversAll);
  const creditShown = walletAll ? quote.walletPayable : quote && quote.creditApplied;
  const payShown = walletAll ? 0 : quote && quote.payable;
  if (!(quote && creditShown > 0)) return null;
  return (
    <div className="checkout-extras">
      <dl className="order-summary">
        <div><dt>Plan price</dt><dd>{formatINR(quote.planPrice)}</dd></div>
        <div className="is-off"><dt>Wallet credit</dt><dd>−{formatINR(creditShown)}</dd></div>
        <div className="is-total"><dt>You pay</dt><dd>{formatINR(payShown)}</dd></div>
      </dl>
    </div>
  );
}

/* ---------- StipendStrip: a program's stipend, on its card and its page ----------
   The amount, a "Performance based" badge and — when the program opens with
   training months that pay no stipend (Admin) — a month-by-month bar with
   which months are training and which pay. Nothing at all when the program
   pays no stipend (Admin's Stipend box unticked, or an old "No Stipend"). */
const monthsLabel = (from, to) => (from === to ? `Month ${from}` : `Months ${from}–${to}`);
export function StipendStrip({ item, className = "" }) {
  const info = stipendInfo(item);
  if (!info || info.none) return null;
  const { amount, per, months, trainingMonths: t } = info;
  return (
    <div className={`stipend-strip ${className}`.trim()}>
      <div className="stipend-strip-head">
        <span className="stipend-strip-label">Stipend</span>
        <span className="stipend-strip-badge">Performance based</span>
      </div>
      <p className="stipend-strip-amount">{amount}{per && <small>/{per}</small>}</p>
      {t > 0 && (
        <>
          {months && (
            <div className="stipend-track" aria-hidden="true">
              {Array.from({ length: months }, (_, m) => <span key={m} className={m < t ? "is-training" : "is-paid"} />)}
            </div>
          )}
          <div className="stipend-legend">
            <span className="is-training"><i aria-hidden="true" />{monthsLabel(1, t)} · Training</span>
            <span className="is-paid"><i aria-hidden="true" />{months ? monthsLabel(t + 1, months) : `From month ${t + 1}`} · Stipend</span>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- BuyModal: confirms the logged-in account then opens Razorpay Checkout ----------
   Buying is gated behind login (see pages.jsx) — `user` is the account the
   purchase will be made under. Falls back to a guest form if it's ever
   opened without one. */
export function BuyModal({ item, user, initialTier, onClose }) {
  const navigate = useNavigate();
  const { openAuthModal } = useContext(UserContext);
  const location = useLocation();
  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  // status.kind: "" (hidden) | "info" (progress) | "error"
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  // The plan the buyer has clicked; null until they do, in which case the
  // one they arrived with (initialTier, from a "Choose Pro" button) or the
  // first plan on offer is used — see `plan` below.
  const [tier, setTier] = useState(null);
  // What the server will actually charge for the chosen plan (after any wallet
  // credit); null until CheckoutExtras has priced it.
  const [payable, setPayable] = useState(null);
  // The price (rupees) when the wallet alone can pay for the chosen plan, else null.
  const [walletPays, setWalletPays] = useState(null);
  // The Terms & Conditions box; un-ticked again for every new item.
  const [agreed, setAgreed] = useState(false);
  // A friend's referral code, once checked: { code, referrerName } or null.
  const [referral, setReferral] = useState(null);
  useBodyScrollLock(!!item);
  useModalFocus(!!item);

  // This one BuyModal instance stays mounted across different items (the
  // parent just swaps its `item` prop) — closing it mid-flight and opening
  // it again for a different item does NOT cancel onSubmit's still-running
  // async chain below. Without this, that stale chain's later setStatus/
  // setLoading calls land on whichever item is open NOW, e.g. showing a
  // leftover error from item A's failed order while item B's modal is open.
  // Bumped every time a fresh item opens; onSubmit snapshots it at the
  // start and checks it after every await before touching state.
  const genRef = useRef(0);

  const setInfo = (text) => setStatus({ text, kind: "info" });
  const setError = (text) => setStatus({ text, kind: "error" });
  const clearStatus = () => setStatus({ text: "", kind: "" });

  useEffect(() => {
    if (item) {
      genRef.current += 1;
      setForm(user ? { name: user.name || "", email: user.email || "", phone: user.phone || "" } : { name: "", email: "", phone: "" });
      setStatus({ text: "", kind: "" });
      setLoading(false);
      setTier(null);
      setAgreed(false);
      setReferral(null);
    }
  }, [item, user]);

  useModalEscape(!!item, onClose);

  if (!item) return null;

  const plans = offeredTiers(item);
  const plan = plans.find((p) => p.tier === tier) || plans.find((p) => p.tier === initialTier) || plans[0];

  // A logged-in account whose profile is missing name / email / phone is
  // sent to /profile to fill them in (and comes straight back to this
  // purchase via ?buy=<slug>) rather than re-typing them into every modal.
  // The bare guest form only shows when there's somehow no account.
  const needsProfile = !!user && !isProfileComplete(user);
  const goCompleteProfile = () => {
    const back = `${location.pathname}?buy=${encodeURIComponent(item.slug || "")}${plan ? `&tier=${plan.tier}` : ""}`;
    onClose();
    navigate(`/profile?reason=complete&next=${encodeURIComponent(back)}`);
  };

  // When the wallet alone covers the price, the one button pays from it (no Razorpay);
  // otherwise it goes on to the Razorpay checkout, with any credit taken off the price.
  const onSubmit = (e) => { e.preventDefault(); submit(walletPays != null); };

  // useWallet: settle the whole price from wallet credit instead of paying online.
  const submit = async (useWallet) => {
    if (loading) return; // already in flight — avoid double-submitting a payment order
    if (!plan) { setError("Choose a plan to continue."); return; }
    if (!agreed) { setError("Please accept the Terms & Conditions to continue."); return; }
    const missing = [
      !form.name.trim() && "name",
      !form.email.trim() && "email",
      !form.phone.trim() && "phone number",
    ].filter(Boolean);
    if (missing.length) {
      const list = missing.length === 1
        ? missing[0]
        : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
      setError(`Please add your ${list}.`);
      return;
    }
    setLoading(true);
    setInfo("Setting up your enrollment...");

    // Snapshot which "open" this is — see genRef's own comment above.
    const myGen = genRef.current;
    const stale = () => genRef.current !== myGen;

    const appRes = await submitApplication({
      // item.type is always real here — Buy is only reachable for a live,
      // API-sourced item (openForBuy requires a real price/status, which
      // the static content.js fallback never has) — so it's never
      // undefined in practice; "course" is just a defensive fallback.
      type: item.type === "internship" ? "internship" : "course", refTitle: programTitle(item), courseSlug: item.slug,
      name: form.name, email: form.email, phone: form.phone, tier: plan.tier,
    });
    if (stale()) return;
    if (!appRes.ok || !appRes.application) {
      setLoading(false);
      setError(appRes.error || "Could not start right now. Please try again.");
      return;
    }

    if (useWallet) {
      setInfo("Paying from your wallet...");
      const paid = await payWithWallet(appRes.application._id, item.slug, plan.tier, referral && referral.code);
      if (stale()) return;
      setLoading(false);
      if (!paid.ok) { setError(paid.error || "Could not pay from your wallet right now."); return; }
      trackEvent("purchase", {
        transaction_id: `wallet_${appRes.application._id}`, currency: "INR", value: walletPays || 0,
        items: [{ item_id: item.slug, item_name: item.title, item_category: item.type, item_variant: plan.tier }],
      });
      setInfo("Paid from your wallet — opening your training...");
      setTimeout(() => {
        onClose();
        navigate(paid.courseSlug ? `/learn/${paid.courseSlug}` : "/dashboard");
      }, 900);
      return;
    }

    const orderRes = await createRazorpayOrder(appRes.application._id, item.slug, plan.tier, referral && referral.code);
    if (stale()) return;
    if (!orderRes.ok) {
      setLoading(false);
      setError(orderRes.error || "Could not start payment right now.");
      return;
    }

    trackEvent("begin_checkout", {
      currency: orderRes.currency, value: (orderRes.amount || 0) / 100,
      items: [{ item_id: item.slug, item_name: item.title, item_category: item.type, item_variant: plan.tier }],
    });

    const scriptOk = await loadRazorpayScript();
    if (stale()) return;
    setLoading(false);
    if (!scriptOk || !window.Razorpay) {
      setError("Could not load the payment gateway. Check your connection and try again.");
      return;
    }

    openRazorpayCheckout({
      key: orderRes.keyId,
      order_id: orderRes.orderId,
      amount: orderRes.amount,
      currency: orderRes.currency,
      name: "Crix Technology",
      description: `${programTitle(item)} — ${tierLabel(plan.tier)} plan`,
      prefill: { name: form.name, email: form.email, contact: compactPhone(form.phone) },
      theme: { color: "#14C9C9" },
      handler: async (resp) => {
        setInfo("Confirming your payment...");
        const v = await verifyPayment(resp);
        if (stale()) return;
        if (v.ok) {
          trackEvent("purchase", {
            transaction_id: resp.razorpay_payment_id, currency: orderRes.currency, value: (orderRes.amount || 0) / 100,
            items: [{ item_id: item.slug, item_name: item.title, item_category: item.type, item_variant: plan.tier }],
          });
        }
        if (v.ok && v.enrolled) {
          setInfo("Payment confirmed — opening your training...");
          setTimeout(() => {
            onClose();
            navigate(v.courseSlug ? `/learn/${v.courseSlug}` : "/dashboard");
          }, 900);
        } else if (v.ok) {
          setInfo("Payment confirmed — check your Dashboard for access.");
          setTimeout(() => { onClose(); navigate("/dashboard"); }, 1200);
        } else {
          setError(
            (v.error || "We received your payment") +
            " — if your training doesn't unlock shortly, contact us and we'll sort it out."
          );
        }
      },
    }, (failure) => {
      if (stale()) return;
      if (failure) setError(paymentFailedText(failure)); else clearStatus();
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="buy-modal-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <span className="eyebrow">Enroll</span>
        <h3 id="buy-modal-title" style={{ margin: "12px 0 4px" }}>{programTitle(item)}</h3>
        {startsInFuture(item) && (
          <Alert inline kind="info">
            Starts on {formatStartDate(item.startsAt)}. You can buy now and get your receipt straight away — the training opens on the start date.
          </Alert>
        )}

        {plans.length === 0 ? (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", marginBottom: 20 }}>
              This isn't available to buy online right now. Close this and use "Request to apply" instead.
            </p>
            <button className="btn btn-ghost" onClick={onClose} style={{ width: "100%" }}>Close</button>
          </>
        ) : !user ? (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", marginBottom: 20 }}>
              Log in or create an account to continue — your training is unlocked on your account as soon as you've paid.
            </p>
            <button className="btn btn-solid" onClick={() => openAuthModal("login")} style={{ width: "100%" }}>
              Log in to continue
            </button>
          </>
        ) : needsProfile ? (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", marginBottom: 20 }}>
              Purchasing as <b style={{ color: "var(--text)" }}>{user.email}</b>. Add your {profileMissing(user).join(" and ")} to
              your profile before you can enrol.
            </p>
            <button className="btn btn-solid" onClick={goCompleteProfile} style={{ width: "100%" }}>
              Complete your profile →
            </button>
          </>
        ) : (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", marginBottom: 20 }}>
              Purchasing as <b style={{ color: "var(--text)" }}>{user.name}</b> ({user.email}).
            </p>
            <form onSubmit={onSubmit}>
              <fieldset className="plan-picker">
                <legend>{plans.length > 1 ? "Choose your plan" : "Your plan"}</legend>
                {plans.map((p) => (
                  <label className={`plan-option${plan && plan.tier === p.tier ? " is-selected" : ""}`} key={p.tier}>
                    <input type="radio" name="buy-plan" value={p.tier} checked={!!plan && plan.tier === p.tier}
                      onChange={() => { setTier(p.tier); clearStatus(); }} />
                    <span className="plan-option-head">
                      <b>{tierLabel(p.tier)}</b>
                      <PlanPrice plan={p} />
                    </span>
                    {/* Only the selected plan expands its feature list, so
                        three plans don't push the details form off-screen. */}
                    {plan && plan.tier === p.tier && p.features?.length ? (
                      <ul className="plan-features">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                    ) : null}
                  </label>
                ))}
              </fieldset>
              {plan && <CheckoutExtras key={item.slug} item={item} tier={plan.tier} onPayable={setPayable} onWalletCovers={setWalletPays} />}
              <ReferralCodeField key={`ref-${item.slug}`} applied={referral} onApply={setReferral} disabled={loading} />
              <TermsCheckbox checked={agreed} onChange={(v) => { setAgreed(v); clearStatus(); }} disabled={loading}
                what="this training program" />
              <button className="btn btn-solid" type="submit" disabled={loading || !agreed} style={{ width: "100%" }}>
                {loading ? "Please wait..."
                  : walletPays != null ? `Pay ${formatINR(walletPays)} with wallet`
                  : plan ? `Continue to payment · ${formatINR(payable != null ? payable : planPrice(plan))}` : "Continue to payment"}
              </button>
              <Alert inline kind={status.kind}>{status.text}</Alert>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/* ---------- UpgradeModal: move an owned course up a plan (Basic -> Plus/Pro, Plus -> Pro) ----------
   `data` is `{ item, tier? }` (item needs `slug` + `title`; `tier` is the plan
   to preselect) or null when closed. The server prices each step — target
   plan's price minus everything already paid — so what's shown here is exactly
   what create-upgrade-order charges. `onDone` fires once the payment is
   confirmed, so the caller can refresh what it shows about the student's plan. */
export function UpgradeModal({ data, onClose, onDone }) {
  const item = data ? data.item : null;
  const [info, setInfo] = useState(null); // null = loading, else { currentTier, paid, options, reason }
  const [tier, setTier] = useState(null);
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [agreed, setAgreed] = useState(false);
  // Same stale-async guard as BuyModal's genRef: bumped whenever a fresh item
  // opens so a still-running fetch/payment chain from the previous open can't
  // write into this one.
  const genRef = useRef(0);
  useBodyScrollLock(!!item);
  useModalFocus(!!item);

  useEffect(() => {
    if (!item) return;
    genRef.current += 1;
    const gen = genRef.current;
    setInfo(null);
    setTier(null);
    setStatus({ text: "", kind: "" });
    setLoading(false);
    setDone(false);
    setAgreed(false);
    getUpgradeOptions(item.slug).then((res) => {
      if (genRef.current !== gen) return;
      setInfo(res.ok
        ? { currentTier: res.currentTier, paid: res.paid, options: res.options || [], reason: res.reason || "" }
        : { currentTier: null, paid: 0, options: [], reason: res.error || "Could not load your upgrade options." });
    });
  }, [item]);

  useModalEscape(!!item, onClose);

  if (!item) return null;

  const options = info ? info.options : [];
  const selected = options.find((o) => o.tier === tier) || options.find((o) => o.tier === data.tier) || options[0];

  const onPay = async () => {
    if (loading || !selected || !agreed) return; // already in flight — avoid a second order
    setLoading(true);
    setStatus({ text: "", kind: "" });
    const myGen = genRef.current;
    const stale = () => genRef.current !== myGen;

    const orderRes = await createUpgradeOrder(item.slug, selected.tier);
    if (stale()) return;
    if (!orderRes.ok) {
      setLoading(false);
      setStatus({ text: orderRes.error || "Could not start the upgrade right now.", kind: "error" });
      return;
    }
    trackEvent("begin_checkout", {
      currency: orderRes.currency, value: (orderRes.amount || 0) / 100,
      items: [{ item_id: item.slug, item_name: item.title, item_variant: selected.tier }],
    });

    const scriptOk = await loadRazorpayScript();
    if (stale()) return;
    setLoading(false);
    if (!scriptOk || !window.Razorpay) {
      setStatus({ text: "Could not load the payment gateway. Check your connection and try again.", kind: "error" });
      return;
    }

    openRazorpayCheckout({
      key: orderRes.keyId,
      order_id: orderRes.orderId,
      amount: orderRes.amount,
      currency: orderRes.currency,
      name: "Crix Technology",
      description: `${programTitle(item)} — upgrade to ${tierLabel(selected.tier)}`,
      theme: { color: "#14C9C9" },
      handler: async (resp) => {
        setStatus({ text: "Confirming your payment...", kind: "info" });
        const v = await verifyPayment(resp);
        if (stale()) return;
        if (v.ok) {
          trackEvent("purchase", {
            transaction_id: resp.razorpay_payment_id, currency: orderRes.currency, value: (orderRes.amount || 0) / 100,
            items: [{ item_id: item.slug, item_name: item.title, item_variant: selected.tier }],
          });
          setStatus({ text: "", kind: "" });
          setDone(true);
          onDone && onDone();
        } else {
          setStatus({
            text: (v.error || "We received your payment") + " — if your plan doesn't update shortly, contact us and we'll sort it out.",
            kind: "error",
          });
        }
      },
    }, (failure) => {
      if (stale()) return;
      setStatus(failure ? { text: paymentFailedText(failure), kind: "error" } : { text: "", kind: "" });
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="upgrade-modal-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <span className="eyebrow">Upgrade plan</span>
        <h3 id="upgrade-modal-title" style={{ margin: "12px 0 4px" }}>{programTitle(item)}</h3>

        {done ? (
          <>
            <Alert inline kind="success">Payment confirmed — you're now on the {tierLabel(selected ? selected.tier : "")} plan.</Alert>
            <button className="btn btn-solid" onClick={onClose} style={{ width: "100%", marginTop: 16 }}>Done</button>
          </>
        ) : info === null ? (
          <p style={{ color: "var(--muted)", fontSize: ".85rem", marginTop: 12 }}>Checking your plan…</p>
        ) : options.length === 0 ? (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".9rem", margin: "12px 0 20px" }}>
              {info.reason || (info.currentTier === "pro"
                ? "You're already on the highest plan."
                : "There's no higher plan available to upgrade to right now.")}
            </p>
            <button className="btn btn-ghost" onClick={onClose} style={{ width: "100%" }}>Close</button>
          </>
        ) : (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", margin: "4px 0 16px" }}>
              You're on the <b style={{ color: "var(--text)" }}>{tierLabel(info.currentTier)}</b> plan. Pay only the
              difference to move up — everything you've already paid is credited.
            </p>
            <fieldset className="plan-picker">
              <legend>Upgrade to</legend>
              {options.map((o) => (
                <label className={`plan-option${selected && selected.tier === o.tier ? " is-selected" : ""}`} key={o.tier}>
                  <input type="radio" name="upgrade-plan" value={o.tier} checked={!!selected && selected.tier === o.tier}
                    onChange={() => { setTier(o.tier); setStatus({ text: "", kind: "" }); }} />
                  <span className="plan-option-head">
                    <b>{tierLabel(o.tier)}</b>
                    <span className="plan-price"><span className="price-now">{formatINR(o.due)}</span></span>
                  </span>
                  <span className="plan-option-sub">
                    {formatINR(o.planPrice)} plan − {formatINR(info.paid)} already paid
                  </span>
                </label>
              ))}
            </fieldset>
            <ProfileGate onLeave={onClose}>
            <TermsCheckbox checked={agreed} onChange={setAgreed} disabled={loading} what="this upgrade" />
            <button className="btn btn-solid" onClick={onPay} disabled={loading || !agreed} style={{ width: "100%" }}>
              {loading ? "Please wait..." : selected ? `Pay ${formatINR(selected.due)} to upgrade` : "Upgrade"}
            </button>
            </ProfileGate>
            <Alert inline kind={status.kind}>{status.text}</Alert>
          </>
        )}
      </div>
    </div>
  );
}

// InquiryModal: collects name/email/phone/college and creates an Application
// (routes/applications.js) — this is what "Request to apply" opens, replacing the
// old wa.me/phone redirect so a submission is actually captured (and visible at
// /admin/applications) instead of depending on the visitor having WhatsApp
// and the admin catching the message there. No account needed either way.
// `item` doubles as the "is this open" flag, same pattern as BuyModal.
export function InquiryModal({ item, kind, onClose }) {
  const { user, openAuthModal } = useContext(UserContext);
  // This form is the route for a program with no online price (or a full one):
  // it is then paid through a payment request sent to an account,
  // so applying for it needs one (the backend refuses otherwise): a logged-out
  // visitor is asked to log in or sign up first, then sees the form filled in.
  const needsAccount = kind === "internship" && !user;
  // A logged-in student starts with their saved details (not the placeholder
  // name an email signup gets) instead of typing them again.
  const startForm = () => ({
    name: user && !user.profilePending ? user.name || "" : "",
    email: (user && user.email) || "",
    phone: (user && user.phone) || "",
    college: (user && user.education && user.education.college) || "",
  });
  const [form, setForm] = useState(startForm);
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  // What the thank-you line quotes back. The form itself is emptied on success,
  // so typed details don't linger in the page's state once they've been sent.
  const [sent, setSent] = useState(null);
  const emailCheck = useEmailCheck(form.email, !!item);
  const fields = useTouched();
  useBodyScrollLock(!!item);
  useModalFocus(!!item);

  useEffect(() => {
    if (item) {
      setForm(startForm());
      setStatus({ text: "", kind: "" });
      setLoading(false);
      setDone(false);
      setSent(null);
      fields.reset();
    }
  }, [item]);

  // Logged in (or signed up) with the form open: start from the account's details.
  const accountEmail = user && user.email;
  useEffect(() => {
    if (item && accountEmail) setForm((f) => ({ ...startForm(), college: f.college || startForm().college }));
  }, [accountEmail]);

  useModalEscape(!!item, onClose);

  if (!item) return null;

  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    setStatus({ text: "", kind: "" });
  };
  const setPhone = (phone) => {
    setForm((f) => ({ ...f, phone }));
    setStatus({ text: "", kind: "" });
  };

  // Every field's error, live — shown under each field once it's been left
  // or a submit was tried (hooks/useTouched.js). Keyed by input id.
  const errors = {
    "inquiry-name": nameError(form.name),
    "inquiry-email": emailError(form.email),
    "inquiry-phone": phoneFieldError(form.phone),
  };
  const emailProblem = emailFieldProblem(errors["inquiry-email"], emailCheck, fields.show("inquiry-email"));

  const onSubmit = async (e) => {
    e.preventDefault();
    if (loading) return; // already in flight — avoid a duplicate Application record
    const phone = form.phone.trim();
    fields.markSubmitted();
    if (Object.values(errors).some(Boolean)) {
      setStatus({ text: "Please fix the highlighted fields.", kind: "error" });
      focusFirstError(errors, Object.keys(errors));
      return;
    }
    setLoading(true);
    setStatus({ text: "", kind: "" });
    // The live domain check may still be waiting out its typing pause.
    const domain = await emailCheck.verify();
    if (domain && !domain.valid) {
      setLoading(false);
      setStatus({ text: domain.error, kind: "error" });
      focusFirstError({ "inquiry-email": true }, ["inquiry-email"]);
      return;
    }
    const res = await submitApplication({
      type: kind, refTitle: programTitle(item), courseSlug: item.slug,
      name: form.name.trim(), email: form.email.trim(), phone, college: form.college.trim(),
    });
    setLoading(false);
    if (!res.ok) {
      if (res.code === "LOGIN_REQUIRED") { setStatus({ text: res.error, kind: "error" }); openAuthModal("login"); return; }
      setStatus({ text: res.error || "Could not submit right now. Please try again, or email us at " + site.email, kind: "error" });
      return;
    }
    trackEvent("generate_lead", { lead_type: kind, item_id: item.slug, item_name: item.title });
    setSent({ name: form.name.trim(), email: form.email.trim(), phone });
    setForm({ name: "", email: "", phone: "", college: "" });
    fields.reset();
    setDone(true);
    burstConfetti();
  };

  const verb = kind === "internship" ? "apply for" : "enrol in";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="inquiry-modal-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <span className="eyebrow">{kind === "internship" ? "Apply" : "Request"}</span>
        <h3 id="inquiry-modal-title" style={{ margin: "12px 0 4px" }}>{programTitle(item)}</h3>

        {done ? (
          <>
            <Alert inline kind="success">
              Thanks{sent && sent.name ? `, ${sent.name.split(" ")[0]}` : ""} — we've got your details for
              "{programTitle(item)}" and will reach out on {sent && sent.email} or {sent && sent.phone} within 2 working days.
            </Alert>
            {kind === "internship" && (
              <p className="form-note" style={{ marginTop: 12 }}>
                Next: once we confirm your place, we send a payment request for the training fee to your Crix account,
                and you pay it in My Dashboard → Payment requests. Questions? Call or WhatsApp {site.phoneAlt}.
              </p>
            )}
            <button className="btn btn-solid" onClick={onClose} style={{ width: "100%", marginTop: 16 }}>Done</button>
          </>
        ) : needsAccount ? (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".9rem", lineHeight: 1.6, marginBottom: 20 }}>
              Log in or create your free account to apply. That's where we send the payment request for the training fee
              once your place is confirmed.
            </p>
            <button type="button" className="btn btn-solid" style={{ width: "100%" }} onClick={() => openAuthModal("login")}>
              Log in or sign up to apply
            </button>
            <p className="form-note" style={{ marginTop: 14 }}>
              Prefer to talk first? Call or WhatsApp our {site.phoneAltLabel} team on {site.phoneAlt}.
            </p>
          </>
        ) : (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", marginBottom: 20 }}>
              {kind === "internship"
                ? `Share your details and our team will call you to confirm your place on "${programTitle(item)}", then send a payment request for the training fee. Prefer to talk now? Call or WhatsApp ${site.phoneAlt}.`
                : user
                  ? `Check your details and we'll help you ${verb} "${programTitle(item)}".`
                  : `Share your details and we'll help you ${verb} "${programTitle(item)}" — no account needed.`}
            </p>
            <form onSubmit={onSubmit} noValidate>
              <div className="field"><label htmlFor="inquiry-name">Full name</label>
                <input id="inquiry-name" autoComplete="name" value={form.name} onChange={set("name")} placeholder="Your name"
                  onBlur={fields.touch("inquiry-name")} aria-invalid={(fields.show("inquiry-name") && !!errors["inquiry-name"]) || undefined}
                  aria-describedby="inquiry-name-err" />
                <FieldError id="inquiry-name-err">{fields.show("inquiry-name") && errors["inquiry-name"]}</FieldError></div>
              <div className="field"><label htmlFor="inquiry-email">Email</label>
                <input id="inquiry-email" type="email" autoComplete="email" value={form.email} onChange={set("email")} placeholder="you@example.com"
                  readOnly={kind === "internship" && !!accountEmail} title={kind === "internship" && accountEmail ? "Your account's email — the payment request is sent to this account" : undefined}
                  onBlur={fields.touch("inquiry-email")} aria-invalid={!!emailProblem || undefined} aria-describedby="inquiry-email-err" />
                <EmailFieldNote id="inquiry-email-err" localError={errors["inquiry-email"]} check={emailCheck} show={fields.show("inquiry-email")}
                  onUseSuggestion={(email) => setForm((f) => ({ ...f, email }))} /></div>
              <div className="field"><label htmlFor="inquiry-phone">Phone</label>
                <PhoneInput id="inquiry-phone" value={form.phone} onChange={setPhone} onBlur={fields.touch("inquiry-phone")}
                  invalid={fields.show("inquiry-phone") && !!errors["inquiry-phone"]} describedBy="inquiry-phone-err" />
                <FieldError id="inquiry-phone-err">{fields.show("inquiry-phone") && errors["inquiry-phone"]}</FieldError></div>
              <div className="field"><label htmlFor="inquiry-college">College / University (optional)</label>
                <input id="inquiry-college" autoComplete="organization" value={form.college} onChange={set("college")}
                  placeholder={kind === "internship" ? "For your placement records" : "e.g. ABC Institute of Technology"} /></div>
              <button className="btn btn-solid" type="submit" disabled={loading} style={{ width: "100%" }}>
                {loading ? "Sending..." : kind === "internship" ? "Submit application" : "Send request"}
              </button>
              <Alert inline kind={status.kind}>{status.text}</Alert>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

// DetailModal: the "See more" popup for any InfoCard (internship, course, or
// service) — a quick-look at full description + points, without leaving the
// current page/scroll position, replacing what used to be a Link to the
// standalone /programs/:slug page for cards that had a slug (that route and
// CourseDetail itself still exist and still work — just no longer linked
// from a card's "See more").
// `data` is `{ item, kind, isProgram }` or null. `kind` drives the type
// pill + deliverable chips (services pass neither); `isProgram` decides
// whether a Buy/Apply/Request-to-enroll action shows at the bottom, versus
// opening ServiceInquiryModal for services (which are quoted, not sold
// online). Closing this and opening onBuy/onInquire/onServiceInquire happens
// in the same click handler so React batches both state updates into one
// re-render — no flash of both modals at once.

export function DetailModal({ data, onClose, onInquire, onServiceInquire }) {
  useBodyScrollLock(!!data);
  useModalFocus(!!data);

  useModalEscape(!!data, onClose);

  if (!data) return null;
  const { item, kind, isProgram } = data;

  const closed = item.status === "closed";
  const deliverables = kind ? programDeliverables[kind] : null;
  const kindLabel = kind === "internship" ? "Training + Internship" : null;

  const act = (fn) => () => { onClose(); fn && fn(item); };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box detail-modal-box" role="dialog" aria-modal="true" aria-labelledby="detail-modal-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="card-top">
          <div className="card-top-left">
            {kindLabel && <span className={`type-pill type-pill--${kind}`}>{kindLabel}</span>}
            <span className="tag">{item.tag}</span>
          </div>
          {closed && <span className="closed-badge">Currently closed</span>}
        </div>
        <h3 id="detail-modal-title" style={{ margin: "12px 0 10px" }}>{item.title}</h3>
        <p style={{ color: "var(--muted)", fontSize: ".92rem", lineHeight: 1.7 }}>{item.desc}</p>

        {item.durationDays ? (
          <div className="detail-fact" style={{ maxWidth: 220 }}>
            <span>Duration</span><b>{formatDuration(item.durationDays)}</b>
          </div>
        ) : null}

        {isProgram && programFacts({ ...item, type: kind || item.type }).length ? (
          <dl className="job-facts">
            {programFacts({ ...item, type: kind || item.type }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
        ) : null}
        {isProgram && item.skills?.length ? (
          <div className="deliverable-row" style={{ marginTop: 16 }}>
            {item.skills.map((s) => <span key={s} className="deliverable-chip">{s}</span>)}
          </div>
        ) : null}

        {deliverables?.length ? (
          <div className="deliverable-row" style={{ marginTop: item.durationDays ? 0 : 16 }}>
            {deliverables.map((d) => <span key={d} className="deliverable-chip">{d}</span>)}
          </div>
        ) : null}

        {item.points?.length ? (
          <ul className="detail-points">
            {item.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
        ) : null}

        <div style={{ marginTop: 24 }}>
          {isProgram ? (
            closed ? (
              <button className="btn btn-solid buy-btn" disabled>Applications closed</button>
            ) : (
              <button className="btn btn-solid buy-btn" onClick={act(onInquire)}>Request to apply</button>
            )
          ) : onServiceInquire ? (
            <button className="btn btn-solid buy-btn" onClick={act(onServiceInquire)}>Inquiry</button>
          ) : (
            <a className="btn btn-solid buy-btn" href={whatsappInquiryLink(item.title, "learning more about")} target="_blank" rel="noopener noreferrer">
              Get in touch
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

// ServiceInquiryModal: the IT Services card's "Inquiry" button (and its
// DetailModal "See more" popup's own Inquiry action) — a lead-capture form
// posted through the existing /contact pipeline (submitContact ->
// routes/contact.js -> Contact model, visible in AdminMessages.jsx)
// alongside the plain Contact Us page, rather than a new endpoint/model/
// admin page for what's fundamentally the same "someone wants to talk to
// us" record. `interest` is set to the specific service's title so the
// admin can tell which service a lead came in for.
export function ServiceInquiryModal({ item, onClose }) {
  const [form, setForm] = useState({ company: "", name: "", phone: "", email: "", message: "" });
  const [status, setStatus] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [sentName, setSentName] = useState(""); // for the thank-you line; the form itself is emptied on success
  const emailCheck = useEmailCheck(form.email, !!item);
  const fields = useTouched();
  useBodyScrollLock(!!item);
  useModalFocus(!!item);

  useEffect(() => {
    if (item) {
      setForm({ company: "", name: "", phone: "", email: "", message: "" });
      setStatus({ text: "", kind: "" });
      setLoading(false);
      setDone(false);
      setSentName("");
      fields.reset();
    }
  }, [item]);

  useModalEscape(!!item, onClose);

  if (!item) return null;

  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    setStatus({ text: "", kind: "" });
  };
  const setPhone = (phone) => {
    setForm((f) => ({ ...f, phone }));
    setStatus({ text: "", kind: "" });
  };

  const errors = {
    "svc-company": !form.company.trim() ? "Enter your business or company name."
      : form.company.trim().length < 2 ? "Enter a valid business or company name." : "",
    "svc-name": nameError(form.name),
    "svc-phone": phoneFieldError(form.phone),
    "svc-email": emailError(form.email, { required: false }),
  };
  const emailProblem = emailFieldProblem(errors["svc-email"], emailCheck, fields.show("svc-email"));
  const invalid = (id) => (fields.show(id) && !!errors[id]) || undefined;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (loading) return; // already in flight — same guard Contact() uses for this exact race
    const phone = form.phone.trim();
    fields.markSubmitted();
    if (Object.values(errors).some(Boolean)) {
      setStatus({ text: "Please fix the highlighted fields.", kind: "error" });
      focusFirstError(errors, Object.keys(errors));
      return;
    }
    setLoading(true);
    setStatus({ text: "", kind: "" });
    const domain = await emailCheck.verify();
    if (domain && !domain.valid) {
      setLoading(false);
      setStatus({ text: domain.error, kind: "error" });
      focusFirstError({ "svc-email": true }, ["svc-email"]);
      return;
    }
    const res = await submitContact({
      name: form.name.trim(), company: form.company.trim(), phone,
      email: form.email.trim(), interest: item.title, message: form.message.trim(),
    });
    setLoading(false);
    if (!res.ok) {
      setStatus({ text: res.error || "Could not submit right now. Please try again, or email us at " + site.email, kind: "error" });
      return;
    }
    trackEvent("generate_lead", { lead_type: "service_inquiry", item_name: item.title });
    setSentName(form.name.trim());
    setForm({ company: "", name: "", phone: "", email: "", message: "" });
    fields.reset();
    setDone(true);
    burstConfetti();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="service-inquiry-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        <span className="eyebrow">Inquiry</span>
        <h3 id="service-inquiry-title" style={{ margin: "12px 0 4px" }}>{item.title}</h3>

        {done ? (
          <>
            <Alert inline kind="success">
              Thanks{sentName ? `, ${sentName.split(" ")[0]}` : ""} — we've got your details for
              "{item.title}" and will get back to you within two working days.
            </Alert>
            <button className="btn btn-solid" onClick={onClose} style={{ width: "100%", marginTop: 16 }}>Done</button>
          </>
        ) : (
          <>
            <p style={{ color: "var(--muted)", fontSize: ".85rem", marginBottom: 12 }}>
              Tell us about your business and we'll get back to you about "{item.title}" within two
              working days.
            </p>
            {/* This is the one modal with 5 fields (every other modal here has
                4 or fewer) — tighter spacing scoped to just this form via
                .compact-form (global.css) rather than shrinking the shared
                .field/.modal-box rules every other modal also relies on.
                Still not enough on its own for a genuinely short window,
                which is exactly what .modal-box's own overflow-y:auto
                fallback is for — this just pushes the height needed low
                enough that a normal ~650-700px browser viewport (common on
                real laptops once you subtract browser chrome) doesn't need
                it, where it did before. */}
            <form onSubmit={onSubmit} className="compact-form" noValidate>
              <div className="field"><label htmlFor="svc-company">Business / Company name</label>
                <input id="svc-company" autoComplete="organization" value={form.company} onChange={set("company")} placeholder="Your company"
                  onBlur={fields.touch("svc-company")} aria-invalid={invalid("svc-company")} aria-describedby="svc-company-err" />
                <FieldError id="svc-company-err">{invalid("svc-company") && errors["svc-company"]}</FieldError></div>
              <div className="field"><label htmlFor="svc-name">Your name</label>
                <input id="svc-name" autoComplete="name" value={form.name} onChange={set("name")} placeholder="Full name"
                  onBlur={fields.touch("svc-name")} aria-invalid={invalid("svc-name")} aria-describedby="svc-name-err" />
                <FieldError id="svc-name-err">{invalid("svc-name") && errors["svc-name"]}</FieldError></div>
              <div className="field"><label htmlFor="svc-phone">Contact number</label>
                <PhoneInput id="svc-phone" value={form.phone} onChange={setPhone} onBlur={fields.touch("svc-phone")}
                  invalid={!!invalid("svc-phone")} describedBy="svc-phone-err" />
                <FieldError id="svc-phone-err">{invalid("svc-phone") && errors["svc-phone"]}</FieldError></div>
              <div className="field"><label htmlFor="svc-email">Email (optional)</label>
                <input id="svc-email" type="email" autoComplete="email" value={form.email} onChange={set("email")} placeholder="you@example.com"
                  onBlur={fields.touch("svc-email")} aria-invalid={!!emailProblem || undefined} aria-describedby="svc-email-err" />
                <EmailFieldNote id="svc-email-err" localError={errors["svc-email"]} check={emailCheck} show={fields.show("svc-email")}
                  onUseSuggestion={(email) => setForm((f) => ({ ...f, email }))} /></div>
              <div className="field"><label htmlFor="svc-message">Details about your business (optional)</label>
                {/* rows=3 pushed this modal past .modal-box's 96vh cap on an
                    ordinary desktop window (verified: needed ~725px against
                    a 691px cap) — every other field here is a single-line
                    input, this was the one thing forcing the popup itself
                    to scroll. 2 rows still fits a couple of sentences; the
                    textarea itself scrolls internally for anything longer,
                    which is the normal/expected behavior for a textarea. */}
                <textarea id="svc-message" rows="2" value={form.message} onChange={set("message")} placeholder="What are you looking to build or fix?" /></div>
              <button className="btn btn-solid" type="submit" disabled={loading} style={{ width: "100%" }}>
                {loading ? "Sending..." : "Send inquiry"}
              </button>
              <Alert inline kind={status.kind}>{status.text}</Alert>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

// Google Identity Services — loaded once, lazily, only when the modal
// actually needs it (skipped entirely if REACT_APP_GOOGLE_CLIENT_ID isn't set).
const GOOGLE_CLIENT_ID = process.env.REACT_APP_GOOGLE_CLIENT_ID || "";
let googleScriptPromise = null;
function loadGoogleScript() {
  if (googleScriptPromise) return googleScriptPromise;
  googleScriptPromise = new Promise((resolve) => {
    if (window.google?.accounts?.id) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
  return googleScriptPromise;
}

/* ---------- AuthModal: one login popup that also creates accounts ----------
   Rendered once (see App.jsx), driven by UserContext's authModal state —
   call openAuthModal("login", onSuccess) from anywhere to open it; onSuccess(user)
   fires right after a successful login, before the modal closes, so callers
   (e.g. "Buy now") can pick up where they left off without a page redirect.
   There is no separate sign-up form: an email (or Google account) with no
   account comes back NEW_ACCOUNT / AGE_CONFIRMATION_REQUIRED, and the popup
   asks for one "I agree" (age, Terms, Privacy). That click creates the account
   with the password typed and logs in. The new account's name is a placeholder
   until the owner saves their details in Profile. */
export function AuthModal() {
  const { authModal, closeAuthModal, login, loginWithGoogle, sessionExpired } = useContext(UserContext);
  const navigate = useNavigate();
  const [mode, setMode] = useState("login"); // "login" | "forgot"
  const [form, setForm] = useState({ email: "", password: "" });
  // Set once the server says this email (or Google account) has no account
  // yet: the popup then asks for one "I agree" (age, Terms, Privacy) and that
  // click creates the account and logs in. null | { via: "email" } |
  // { via: "google", credential } (Google's ID token, sent again on agreeing).
  const [agree, setAgree] = useState(null);
  const creating = !!agree;
  // After "I agree" for an email sign-up: the 6-digit code emailed to that
  // address, which finishes the account (routes/auth.js createFromLogin).
  const [signupCode, setSignupCode] = useState(null); // null | the code typed so far
  const [status, setStatus] = useState("");
  const [statusKind, setStatusKind] = useState("error");
  const [loading, setLoading] = useState(false);
  // "Forgot password" (mode === "forgot"): step 1 asks for the email and sends a
  // 6-digit code; step 2 takes the code + a new password. See routes/password.js.
  const [resetStep, setResetStep] = useState(1);
  const [reset, setReset] = useState({ otp: "", password: "", confirm: "" });
  const [resendIn, setResendIn] = useState(0); // seconds until "Resend code" is available again
  const googleBtnRef = useRef(null);
  // Only a new account's email needs its domain checked — an existing
  // account's address already got this far once.
  const emailCheck = useEmailCheck(form.email, !!authModal && mode === "login" && creating);
  const fields = useTouched();
  useBodyScrollLock(!!authModal);
  useModalFocus(!!authModal);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  useEffect(() => {
    if (authModal) {
      setMode(authModal.mode === "forgot" ? "forgot" : "login");
      setResetStep(1);
      setReset({ otp: "", password: "", confirm: "" });
      setResendIn(0);
      setForm({ email: "", password: "" });
      setAgree(null);
      setSignupCode(null);
      setStatus("");
      setStatusKind("error");
      setLoading(false);
      fields.reset();
    }
  }, [authModal]);

  useModalEscape(!!authModal, closeAuthModal);

  const switchMode = (m) => {
    setMode(m); setStatus(""); setStatusKind("error"); setAgree(null); setSignupCode(null); fields.reset();
    if (m === "forgot") { setResetStep(1); setReset({ otp: "", password: "", confirm: "" }); setResendIn(0); }
  };

  const finishAuth = (res, fallbackError) => {
    if (res.ok) {
      const onSuccess = authModal?.onSuccess;
      // Empty every field — the password especially — before the popup closes, so
      // nothing typed stays in memory waiting for the next time it opens.
      setForm({ email: "", password: "" });
      closeAuthModal();
      if (onSuccess) onSuccess(res.user);
      // A brand-new account goes to Profile to add its details — unless the
      // caller (e.g. a purchase) carries on, which asks for them itself.
      else if (res.created) navigate("/profile?reason=new");
    } else {
      setStatusKind("error");
      setStatus(res.error || fallbackError);
    }
  };

  // Render the "Continue with Google" button into googleBtnRef whenever the
  // modal opens — skipped entirely if no client ID is set.
  useEffect(() => {
    if (!authModal || !GOOGLE_CLIENT_ID || mode === "forgot") return;
    let cancelled = false;
    loadGoogleScript().then((ok) => {
      if (cancelled || !ok || !window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response) => {
          setLoading(true);
          setStatus("");
          const res = await loginWithGoogle(response.credential);
          setLoading(false);
          // A new Google account: ask for the one "I agree", then create it.
          if (res.code === "AGE_CONFIRMATION_REQUIRED") {
            setAgree({ via: "google", credential: response.credential });
            return;
          }
          finishAuth(res, "Could not sign in with Google.");
        },
      });
      googleBtnRef.current.innerHTML = "";
      // GIS needs a fixed pixel width — size it to the modal so the 320px
      // default can't overflow (and add an inner scrollbar) on narrow phones.
      const avail = googleBtnRef.current.getBoundingClientRect().width;
      const btnWidth = Math.max(220, Math.min(320, Math.round(avail || 320)));
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: "filled_black", size: "large", width: btnWidth, shape: "pill", logo_alignment: "center", text: "continue_with",
      });
    });
    return () => { cancelled = true; };
  }, [authModal, mode, agree]);

  if (!authModal) return null;

  // Live errors under each field (see hooks/useTouched.js for when they show).
  // Logging in only needs a well-formed address; creating an account also
  // refuses disposable ones and checks the domain can take mail.
  // The login box also takes a mobile number (routes/auth.js); creating an
  // account and resetting a password still need the email.
  const errors = {
    "auth-email": !form.email.trim() ? (mode === "login" ? "Enter your email or mobile number." : "Enter your email.")
      : creating ? emailError(form.email)
      : mode === "login" && looksLikePhone(form.email) ? ""
      : isValidEmail(form.email) ? "" : mode === "login" ? "Enter a valid email address or mobile number." : "Enter a valid email address, like you@example.com.",
  };
  if (mode === "login") {
    errors["auth-password"] = !form.password ? "Enter your password."
      : creating && form.password.length < 8 ? "Use at least 8 characters."
      : creating && form.password.length > 72 ? "Use at most 72 characters." : "";
  } else if (resetStep === 2) {
    errors["auth-otp"] = /^\d{6}$/.test(reset.otp.trim()) ? "" : "Enter the 6-digit code from your email.";
    errors["auth-newpw"] = reset.password.length < 8 ? "Use at least 8 characters."
      : reset.password.length > 72 ? "Use at most 72 characters." : "";
    errors["auth-newpw2"] = !reset.confirm ? "Repeat the new password."
      : reset.confirm !== reset.password ? "The two passwords don't match." : "";
  }
  const showErr = (id) => (fields.show(id) && errors[id]) || "";
  const emailProblem = emailFieldProblem(errors["auth-email"], emailCheck, fields.show("auth-email"));
  // Props every plain input here shares: blur marks it touched, and its error
  // line is what a screen reader hears with it.
  const errProps = (id) => ({ onBlur: fields.touch(id), "aria-invalid": !!showErr(id) || undefined, "aria-describedby": `${id}-err` });

  const set = (k) => (e) => {
    setForm({ ...form, [k]: e.target.value });
    setStatus("");
  };

  const setResetField = (k) => (e) => { setReset({ ...reset, [k]: e.target.value }); setStatus(""); };

  // Sends (or re-sends) the emailed code. The server answers the same way
  // whether or not the email has an account, so this never confirms one.
  const sendResetCode = async () => {
    const emailProblem = emailFormatError(form.email);
    if (!form.email.trim()) { setStatus("Enter your email."); return; }
    if (emailProblem) { setStatus(`Please add ${emailProblem}.`); return; }
    setLoading(true);
    setStatus("");
    const res = await forgotPassword(form.email.trim());
    setLoading(false);
    if (!res.ok) { setStatus(res.error || "Could not send the code."); return; }
    setResetStep(2);
    setResendIn(60);
    setStatusKind("info");
    setStatus(res.message);
  };

  const submitReset = async () => {
    if (!/^\d{6}$/.test(reset.otp.trim())) { setStatus("Enter the 6-digit code from your email."); return; }
    if (reset.password.length < 8) { setStatus("New password must be at least 8 characters."); return; }
    if (reset.password.length > 72) { setStatus("New password must be at most 72 characters."); return; }
    if (reset.password !== reset.confirm) { setStatus("The two passwords don't match."); return; }
    setLoading(true);
    setStatus("");
    const res = await resetPassword({ email: form.email.trim(), otp: reset.otp.trim(), newPassword: reset.password });
    setLoading(false);
    if (!res.ok) { setStatus(res.error || "Could not reset your password."); return; }
    // Back to the login form, email kept, so they can sign straight in.
    setMode("login");
    setResetStep(1);
    setReset({ otp: "", password: "", confirm: "" });
    setForm((f) => ({ ...f, password: "" }));
    setStatusKind("success");
    setStatus("Password updated. Log in with your new password.");
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (loading) return; // already in flight — avoid a duplicate request
    fields.markSubmitted();
    setStatusKind("error"); // any status set from here down defaults to an error styling, unless overridden below
    if (mode === "forgot") { await (resetStep === 1 ? sendResetCode() : submitReset()); return; }
    if (!form.email.trim() || !form.password.trim()) { setStatus("Enter your email or mobile number, and your password."); return; }
    setLoading(true);
    setStatus("");
    const res = await login(form.email.trim(), form.password);
    setLoading(false);
    if (res.code === "NEW_ACCOUNT") {
      // No account for this email yet. A new account's password has its own
      // rules: say so on the form; otherwise go straight to the one "I agree".
      if (form.password.length < 8 || form.password.length > 72) {
        setStatus(`There's no account with this email yet. To create one, choose a password of ${form.password.length < 8 ? "at least 8" : "at most 72"} characters.`);
        return;
      }
      const emailProblem = emailFormatError(form.email);
      if (emailProblem) { setStatus(`There's no account with this email yet. Please add ${emailProblem}.`); return; }
      setAgree({ via: "email" });
      return;
    }
    finishAuth(res, "Login failed.");
  };

  // "I agree" in the new-account popup: creates the account and logs in, in one step.
  const confirmCreate = async () => {
    if (loading || !agree) return;
    setLoading(true);
    setStatus("");
    setStatusKind("error");
    let res;
    if (agree.via === "google") {
      res = await loginWithGoogle(agree.credential, { ageConfirmed: true });
    } else {
      // The live domain check may still be waiting out its typing pause.
      const domain = await emailCheck.verify();
      if (domain && !domain.valid) { setLoading(false); setStatus(domain.error); return; }
      res = await login(form.email.trim(), form.password, { createAccount: true, ageConfirmed: true });
      // The account is started: now the code we emailed to that address.
      if (res.code === "VERIFY_EMAIL") {
        setLoading(false);
        setSignupCode("");
        setResendIn(Number(res.resendIn) || 60);
        setStatusKind("info");
        setStatus(res.error);
        return;
      }
    }
    setLoading(false);
    finishAuth(res, "Could not create your account.");
  };

  // The emailed code: finishes the account and logs in.
  const submitSignupCode = async (e) => {
    if (e) e.preventDefault();
    if (loading) return;
    const code = String(signupCode || "").trim();
    setStatusKind("error");
    if (!/^\d{6}$/.test(code)) { setStatus("Enter the 6-digit code from your email."); return; }
    setLoading(true);
    setStatus("");
    const res = await login(form.email.trim(), form.password, { createAccount: true, ageConfirmed: true, code });
    setLoading(false);
    finishAuth(res, "Could not create your account.");
  };

  // "Resend code": starts the sign-up again, which emails a new code.
  const resendSignupCode = async () => {
    if (loading || resendIn > 0) return;
    setLoading(true);
    setStatus("");
    const res = await login(form.email.trim(), form.password, { createAccount: true, ageConfirmed: true });
    setLoading(false);
    setResendIn(Number(res.resendIn) || 60);
    setStatusKind(res.code === "VERIFY_EMAIL" ? "info" : "error");
    setStatus(res.error || "Could not send a new code.");
  };

  // Back from the "I agree" popup to the form, to fix the email or use another.
  const cancelCreate = () => { setAgree(null); setSignupCode(null); setStatus(""); setForm((f) => ({ ...f, password: "" })); };

  if (mode === "login" && agree && signupCode !== null) {
    return (
      <div className="modal-backdrop" onClick={closeAuthModal}>
        <div className="modal-box agree-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" onClick={(e) => e.stopPropagation()}>
          <button className="modal-close" onClick={closeAuthModal} aria-label="Close">✕</button>
          <span className="eyebrow">Almost done</span>
          <h3 id="auth-modal-title" style={{ margin: "10px 0 8px" }}>Check your email</h3>
          <p className="form-note" style={{ marginTop: 0 }}>
            Enter the 6-digit code we sent to <b>{form.email.trim()}</b> to finish creating your account.
            It can take a minute to arrive — check your spam folder too.
          </p>
          <form onSubmit={submitSignupCode}>
            <div className="field"><label htmlFor="auth-signup-code">6-digit code</label>
              <input id="auth-signup-code" value={signupCode} onChange={(e) => { setSignupCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setStatus(""); }}
                placeholder="123456" inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="one-time-code" autoFocus disabled={loading} /></div>
            <Alert inline kind={statusKind}>{status}</Alert>
            <button type="submit" className="btn btn-solid" style={{ width: "100%" }} disabled={loading}>
              {loading ? "Please wait…" : "Create my account"}
            </button>
          </form>
          <p className="form-note" style={{ marginTop: 14 }}>
            <button type="button" className="link-btn" disabled={loading || resendIn > 0} onClick={resendSignupCode}>
              {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
            </button>
            {" · "}
            <button type="button" className="link-btn" disabled={loading} onClick={cancelCreate}>Use a different email</button>
          </p>
        </div>
      </div>
    );
  }

  if (mode === "login" && agree) {
    return (
      <div className="modal-backdrop" onClick={closeAuthModal}>
        <div className="modal-box agree-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" onClick={(e) => e.stopPropagation()}>
          <button className="modal-close" onClick={closeAuthModal} aria-label="Close">✕</button>
          <span className="eyebrow">New here</span>
          <h3 id="auth-modal-title" style={{ margin: "10px 0 8px" }}>Create your account</h3>
          <p className="form-note" style={{ marginTop: 0 }}>
            {agree.via === "google"
              ? "There's no Crix account for this Google account yet. Agree below and we'll create it and sign you in."
              : <>There's no account for <b>{form.email.trim()}</b> yet. Agree below and we'll email you a 6-digit code to confirm it's your address, then create the account with the password you entered.</>}
          </p>
          <div className="agree-box">
            <span className="agree-box-title">By creating an account, I confirm that:</span>
            <ul>
              <li>I am 18 or older — or I am 16 or 17 and my parent or guardian has agreed to me using Crix Technology.</li>
              <li>I agree to the <a href="/terms-of-service" target="_blank" rel="noopener noreferrer">Terms of Service</a> and
                the <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</li>
            </ul>
          </div>
          <Alert inline kind={statusKind}>{status}</Alert>
          <button type="button" className="btn btn-solid" style={{ width: "100%" }} disabled={loading} onClick={confirmCreate}>
            {loading ? "Creating your account…" : "I agree — create my account"}
          </button>
          <button type="button" className="btn btn-ghost" style={{ width: "100%", marginTop: 10 }} disabled={loading} onClick={cancelCreate}>
            {agree.via === "google" ? "Cancel" : "Use a different email"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={closeAuthModal}>
      <div className="modal-box" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={closeAuthModal} aria-label="Close">✕</button>
        <span className="eyebrow">{mode === "forgot" ? "Account recovery" : "Welcome"}</span>
        <h3 id="auth-modal-title" style={{ margin: "10px 0 14px" }}>
          {mode === "forgot" ? "Reset your password" : "Log in or create an account"}
        </h3>
        {sessionExpired && (
          <Alert inline kind="info">You were signed out after {IDLE_TIMEOUT_MINUTES} minutes of inactivity. Please log in again.</Alert>
        )}
        {GOOGLE_CLIENT_ID && mode !== "forgot" && (
          <>
            <div ref={googleBtnRef} className="google-btn-wrap" />
            <div className="auth-divider"><span>or</span></div>
          </>
        )}
        <form onSubmit={onSubmit}>
          {mode === "forgot" && (
            <>
              <p className="form-note" style={{ marginTop: 0 }}>
                {resetStep === 1
                  ? "Enter your account email and we'll send you a 6-digit code."
                  : `Enter the code we emailed to ${form.email.trim()} and choose a new password.`}
              </p>
              {/* The reset email can fail to arrive (the server can't always send
                  mail) — never leave anyone stuck waiting on it. */}
              {resetStep === 2 && <p className="form-note" style={{ marginTop: 0 }}>
                Didn't get the code?{" "}
                <a href={`https://wa.me/${site.whatsappAlt}?text=${encodeURIComponent("Hi Crix Technology! I can't log in — please help me reset my password.")}`}
                  target="_blank" rel="noopener noreferrer">Message us on WhatsApp</a>{" "}
                and we'll reset it for you.
              </p>}
              <div className="field"><label htmlFor="auth-email">Email</label>
                <input id="auth-email" type="email" value={form.email} onChange={set("email")} placeholder="you@example.com"
                  autoComplete="username" disabled={loading || resetStep === 2} {...errProps("auth-email")} />
                <FieldError id="auth-email-err">{resetStep === 1 && showErr("auth-email")}</FieldError></div>
              {resetStep === 2 && (
                <>
                  <div className="field"><label htmlFor="auth-otp">6-digit code</label>
                    <input id="auth-otp" value={reset.otp} onChange={setResetField("otp")} placeholder="123456"
                      inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="one-time-code" disabled={loading} {...errProps("auth-otp")} />
                    <FieldError id="auth-otp-err">{showErr("auth-otp")}</FieldError></div>
                  <div className="field"><label htmlFor="auth-newpw">New password</label>
                    <input id="auth-newpw" type="password" value={reset.password} onChange={setResetField("password")}
                      placeholder="At least 8 characters" autoComplete="new-password" disabled={loading} {...errProps("auth-newpw")} />
                    <FieldError id="auth-newpw-err">{showErr("auth-newpw")}</FieldError></div>
                  <div className="field"><label htmlFor="auth-newpw2">Confirm new password</label>
                    <input id="auth-newpw2" type="password" value={reset.confirm} onChange={setResetField("confirm")}
                      placeholder="Repeat the new password" autoComplete="new-password" disabled={loading} {...errProps("auth-newpw2")} />
                    <FieldError id="auth-newpw2-err">{showErr("auth-newpw2")}</FieldError></div>
                </>
              )}
            </>
          )}
          {mode === "login" && (
            <>
              <div className="field"><label htmlFor="auth-email">{creating ? "Email" : "Email or mobile number"}</label>
                <input id="auth-email" type={creating ? "email" : "text"} value={form.email} onChange={set("email")} placeholder={creating ? "you@example.com" : "you@example.com or 98765 43210"} autoComplete="username" disabled={loading}
                  {...errProps("auth-email")} aria-invalid={!!emailProblem || undefined} />
                <EmailFieldNote id="auth-email-err" localError={errors["auth-email"]} check={emailCheck} show={fields.show("auth-email")}
                  onUseSuggestion={(email) => { setForm((f) => ({ ...f, email })); setStatus(""); }} /></div>
              <div className="field"><label htmlFor="auth-password">Password</label>
                <input id="auth-password" type="password" value={form.password} onChange={set("password")}
                  placeholder="••••••••" autoComplete="current-password" disabled={loading} {...errProps("auth-password")} />
                <FieldError id="auth-password-err">{showErr("auth-password")}</FieldError>
                <button type="button" className="link-btn" style={{ marginTop: 6, fontSize: ".82rem" }}
                  onClick={() => switchMode("forgot")}>Forgot password?</button>
              </div>
              <p className="form-note" style={{ marginTop: 0 }}>New to Crix? Enter your email and choose a password (at least 8 characters) — we'll email you a code to confirm it and create your account.</p>
            </>
          )}
          <Alert inline kind={statusKind}>{status}</Alert>
          <button className="btn btn-solid" type="submit" disabled={loading} style={{ width: "100%" }}>
            {loading ? "Please wait..."
              : mode === "forgot" ? (resetStep === 1 ? "Send code" : "Reset password")
              : "Continue"}
          </button>
        </form>
        <p className="form-note" style={{ marginTop: 14 }}>
          {mode === "forgot" ? (
            <>
              {resetStep === 2 && (
                <>
                  <button type="button" className="link-btn" disabled={loading || resendIn > 0} onClick={() => { setStatusKind("error"); sendResetCode(); }}>
                    {resendIn > 0 ? `Resend code in ${resendIn}s` : "Resend code"}
                  </button>
                  {" · "}
                </>
              )}
              <button type="button" className="link-btn" onClick={() => switchMode("login")}>Back to log in</button>
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}

/* ---------- Logo (brand mark + stacked wordmark, matching the real logo) ---------- */
export function Logo({ className = "" }) {
  return (
    <span className={`logo ${className}`}>
      <img src="/logo-icon.png" alt="" width="81" height="72" onError={(e) => { e.currentTarget.style.display = "none"; }} />
      <span className="logo-text">
        <span className="logo-top">CRIX</span>
        <span className="logo-bottom">TECHNOLOGY</span>
      </span>
    </span>
  );
}

/* ---------- Navbar ---------- */
/* Sun/moon toggle — shows the icon for the theme you'd SWITCH TO (a sun
   while dark, inviting you toward light) rather than the current one,
   matching the usual convention for this kind of control. Rendered twice, as
   the same round icon button: in the header on desktop, and inside the mobile
   menu right beside the Log in / account buttons — under the mobile
   breakpoint the header only holds the logo and the burger, so a lone icon
   used to float in the middle between them. CSS shows one or the other. */
function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const label = isDark ? "Switch to light mode" : "Switch to dark mode";
  // The new theme spreads out as a circle from this button (View Transitions
  // API). Browsers without it, and reduced-motion users, just switch.
  const onToggle = (e) => {
    if (REDUCED || !document.startViewTransition) { toggleTheme(); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const transition = document.startViewTransition(() => {
      // Apply the attribute right here too: ThemeProvider sets it in an effect,
      // which may land after the transition has captured the new state.
      if (isDark) document.documentElement.setAttribute("data-theme", "light");
      else document.documentElement.removeAttribute("data-theme");
      flushSync(toggleTheme);
    });
    transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 600, easing: "cubic-bezier(.2,.7,.2,1)", pseudoElement: "::view-transition-new(root)" }
      );
    }).catch(() => {});
  };
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={onToggle}
      aria-label={label}
      title={label}
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4.5" />
          <path d="M12 2.5v2.5M12 19v2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M2.5 12h2.5M19 12h2.5M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />
        </svg>
      )}
    </button>
  );
}

// The pages under "Internships": a dropdown on desktop, a second slide-in
// panel in the mobile menu.
const PROGRAM_MENU = [
  { to: "/training-internship", label: "Training + Internship", desc: "Paid training · offer letter, certificate + LOR" },
  // FREE-INTERNSHIP OFF:
  // { to: "/free-internships", label: "Free Internship", desc: "Free to apply · aptitude test · interview" },
];
const isProgramPath = (pathname) => PROGRAM_MENU.some((m) => m.to === pathname);
const NAV_MOBILE = "(max-width:1100px)";

const Chevron = ({ dir = "down" }) => (
  <svg className={`nav-chev nav-chev--${dir}`} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === "down" ? "M6 9l6 6 6-6" : dir === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
  </svg>
);

// Desktop: "Internships" opens a small menu (hover or click).
function ProgramsDropdown() {
  const [open, setOpen] = useState(false);
  // While the mouse is over it, a click keeps it open instead of toggling it
  // shut again (the hover already opened it).
  const hovered = useRef(false);
  const ref = useRef(null);
  const location = useLocation();
  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onOutside = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); ref.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <li className={`nav-drop${open ? " open" : ""}`} ref={ref}
      onMouseEnter={() => { hovered.current = true; setOpen(true); }}
      onMouseLeave={() => { hovered.current = false; setOpen(false); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <button type="button" className={`nav-drop-btn${isProgramPath(location.pathname) ? " active" : ""}`}
        aria-expanded={open} aria-haspopup="true" aria-controls="nav-drop-programs"
        onClick={() => setOpen((v) => hovered.current || !v)}>
        Internships <Chevron />
      </button>
      <ul id="nav-drop-programs" className="nav-drop-menu">
        {PROGRAM_MENU.map((m) => (
          <li key={m.to}>
            <NavLink to={m.to} end onClick={() => setOpen(false)}>
              <b>{m.label}</b><span>{m.desc}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </li>
  );
}

export function Navbar() {
  const [open, setOpen] = useState(false);
  // Mobile menu: the "Internships" panel slid in over the main one.
  const [sub, setSub] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navRef = useRef(null);
  const drawerRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isLoggedIn, isAdmin, logout, openAuthModal } = useContext(UserContext);
  // Payment requests the admin sent this student — a count on "My Dashboard"
  // and a banner on every other page until they're paid.
  const pendingRequests = usePendingPaymentRequests(isLoggedIn && !isAdmin);
  const dueBadge = pendingRequests.length > 0 && (
    <span className="nav-due-badge" aria-label={`${pendingRequests.length} payment request${pendingRequests.length === 1 ? "" : "s"} due`}>
      {pendingRequests.length}
    </span>
  );

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the mobile drawer on navigation, on Escape (the submenu first), and
  // when the window grows past the mobile breakpoint.
  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => { if (!open) setSub(false); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (sub) setSub(false); else setOpen(false);
    };
    const mq = window.matchMedia(NAV_MOBILE);
    const onWide = () => { if (!mq.matches) setOpen(false); };
    document.addEventListener("keydown", onKey);
    mq.addEventListener?.("change", onWide);
    return () => {
      document.removeEventListener("keydown", onKey);
      mq.removeEventListener?.("change", onWide);
    };
  }, [open, sub]);
  useBodyScrollLock(open);
  // Focus follows the panel that's showing; back to the menu button on close.
  const burgerRef = useRef(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      const t = setTimeout(() => {
        drawerRef.current?.querySelector(sub ? ".nav-drawer-sub .nav-drawer-back" : ".nav-drawer-main .nav-drawer-close")?.focus({ preventScroll: true });
      }, 0);
      wasOpen.current = true;
      return () => clearTimeout(t);
    }
    if (wasOpen.current) { wasOpen.current = false; burgerRef.current?.focus({ preventScroll: true }); }
  }, [open, sub]);

  const links = [
    ["/services", "IT Services"],
    ["/training-internship", "Internships"],
    ["/about", "About"],
    ["/careers", "Careers"],
    ["/contact", "Contact"],
  ];
  const close = () => setOpen(false);
  return (
    <nav ref={navRef} className={`topbar ${scrolled ? "scrolled" : ""}`}>
      {/* Phones and tablets: the menu slides in from the right, over a dimmed
          page. Portaled to <body>: .nav-in has a backdrop-filter, which would
          make it (56px tall) the containing block for these fixed panels
          instead of the viewport. Always rendered so it can slide out too;
          inert while closed so nothing in it can be tabbed to. */}
      {createPortal(
        <>
          {open && <div className="nav-backdrop open" onClick={close} aria-hidden="true" />}
          <div id="nav-drawer" ref={drawerRef} className={`nav-drawer${open ? " open" : ""}${sub ? " sub" : ""}`}
            role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!open} inert={open ? undefined : ""}>
            <div className="nav-drawer-panel nav-drawer-main" inert={sub ? "" : undefined}>
              <div className="nav-drawer-head">
                <span className="nav-drawer-title">Menu</span>
                <button type="button" className="nav-drawer-close" aria-label="Close menu" onClick={close}>✕</button>
              </div>
              <ul className="nav-drawer-links">
                {links.map(([to, label]) => (
                  <li key={to}>
                    {to === "/training-internship" ? (
                      <button type="button" className={`nav-drawer-item${isProgramPath(location.pathname) ? " active" : ""}`}
                        aria-expanded={sub} aria-controls="nav-drawer-programs" onClick={() => setSub(true)}>
                        {label} <Chevron dir="right" />
                      </button>
                    ) : (
                      <NavLink className="nav-drawer-item" to={to} onClick={close}>{label}</NavLink>
                    )}
                  </li>
                ))}
              </ul>
              {/* .nav-cta/.nav-account in the header are desktop-only — the
                  same account links, for phones. */}
              <div className="nav-links-mobile-account">
                {isLoggedIn ? (
                  <>
                    <NavLink to="/profile" onClick={close}>Profile</NavLink>
                    {isAdmin && <NavLink to="/dashboard" onClick={close}>All Programs</NavLink>}
                    <NavLink to="/dashboard" onClick={close}>
                      My Dashboard{!isAdmin && dueBadge}
                    </NavLink>
                    <button className="btn btn-ghost nav-logout" onClick={() => { logout(); close(); navigate("/"); }}>Log out</button>
                  </>
                ) : (
                  <button className="nav-cta" onClick={() => { close(); openAuthModal("login"); }}>Log in</button>
                )}
              </div>
            </div>
            <div id="nav-drawer-programs" className="nav-drawer-panel nav-drawer-sub" inert={sub ? undefined : ""}>
              <div className="nav-drawer-head">
                <button type="button" className="nav-drawer-back" onClick={() => setSub(false)}>
                  <Chevron dir="left" /> Back
                </button>
                <button type="button" className="nav-drawer-close" aria-label="Close menu" onClick={close}>✕</button>
              </div>
              <span className="nav-drawer-title nav-drawer-subtitle">Internships</span>
              <ul className="nav-drawer-links">
                {PROGRAM_MENU.map((m) => (
                  <li key={m.to}>
                    <NavLink className="nav-drawer-item nav-drawer-option" to={m.to} end onClick={close}>
                      <b>{m.label}</b><span>{m.desc}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>,
        document.body
      )}
      <div className="wrap nav-in">
        <Link to="/" onClick={close}><Logo /></Link>
        <ul id="primary-nav" className="nav-links">
          {links.map(([to, label]) => {
            if (to === "/training-internship") return <ProgramsDropdown key={to} />;
            // NavLink's own isActive matches on pathname only, so it can't
            // tell two links to the same page with different #sections
            // apart — both would light up together. Compare the
            // hash ourselves for a link that has one. Passing a *function*
            // to className (rather than a string) is required here — with a
            // string, NavLink always re-appends its own pathname-only
            // "active" regardless of what string you give it, silently
            // undoing this override.
            const [toPath, toHash] = to.split("#");
            const isActive = toHash
              ? location.pathname === toPath && location.hash === `#${toHash}`
              : location.pathname === toPath;
            return (
              <li key={to}>
                <NavLink to={to} onClick={() => setOpen(false)} className={() => (isActive ? "active" : "")}>{label}</NavLink>
              </li>
            );
          })}
        </ul>
        {/* Always in the header, before Log in / the account links on desktop,
            and right beside the menu button on phones and tablets (same
            arrangement as freeweb.co.in) — never inside the menu. */}
        <ThemeToggle />
        {isLoggedIn ? (
          <span className="nav-account">
            <NavLink className="nav-account-link" to="/profile" onClick={() => setOpen(false)}>Profile</NavLink>
            {isAdmin && (
              <NavLink className="nav-account-link" to="/dashboard" onClick={() => setOpen(false)}>All Programs</NavLink>
            )}
            <Link className="nav-cta" to="/dashboard" onClick={() => setOpen(false)}>
              My Dashboard{!isAdmin && dueBadge}
            </Link>
            <button className="btn btn-ghost nav-logout" onClick={() => { logout(); setOpen(false); navigate("/"); }}>
              Log out
            </button>
          </span>
        ) : (
          <button className="nav-cta" onClick={() => { setOpen(false); openAuthModal("login"); }}>Log in</button>
        )}
        <button ref={burgerRef} className={`burger${dueBadge ? " has-due" : ""}`} aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open} aria-controls="nav-drawer"
          onClick={() => setOpen(!open)}>☰</button>
      </div>
      {location.pathname !== "/dashboard" && <PaymentRequestBanner requests={pendingRequests} />}
      {/* One floating reminder at a time: a payment request outranks this one. */}
      {isLoggedIn && !isAdmin && !pendingRequests.length && location.pathname !== "/profile" && <ProfileReminderBanner user={user} />}
    </nav>
  );
}

// A small floating reminder, on every page but the dashboard itself, that the
// admin has asked this student to pay for something. Dismissible for the rest
// of the tab's session; a new request brings it back.
function PaymentRequestBanner({ requests }) {
  const key = requests.map((r) => r._id).sort().join(",");
  const [dismissed, setDismissed] = useState(() => {
    try { return window.sessionStorage.getItem("crix_preq_dismissed") || ""; } catch (e) { return ""; }
  });
  if (!requests.length || dismissed === key) return null;
  const dismiss = () => {
    setDismissed(key);
    try { window.sessionStorage.setItem("crix_preq_dismissed", key); } catch (e) { /* storage blocked */ }
  };
  const first = requests[0];
  const text = requests.length === 1
    ? `Payment requested: ${first.course?.title || "a training program"} — ${formatINR(first.amount)}`
    : `You have ${requests.length} payment requests waiting`;
  return createPortal(
    <div className="preq-banner" role="status">
      <span className="preq-banner-dot" aria-hidden="true" />
      <span className="preq-banner-text">{text}</span>
      <Link className="preq-banner-link" to="/dashboard">Pay now →</Link>
      <button className="preq-banner-close" onClick={dismiss} aria-label="Dismiss">✕</button>
    </div>,
    document.body
  );
}

// A student whose profile is missing a detail every purchase needs (an account
// made from the login form, or an older one with no phone) is reminded on every
// page but Profile itself. Dismissible for the rest of the tab's session.
function ProfileReminderBanner({ user }) {
  const missing = profileMissing(user);
  const [dismissed, setDismissed] = useState(() => {
    try { return window.sessionStorage.getItem("crix_profile_reminder") === "1"; } catch (e) { return false; }
  });
  if (!missing.length || dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { window.sessionStorage.setItem("crix_profile_reminder", "1"); } catch (e) { /* storage blocked */ }
  };
  return createPortal(
    <div className="preq-banner profile-reminder" role="status">
      <span className="preq-banner-dot" aria-hidden="true" />
      <span className="preq-banner-text">Add your {missing.join(" and ")} — you'll need {missing.length > 1 ? "them" : "it"} to buy</span>
      <Link className="preq-banner-link" to="/profile?reason=complete">Complete profile →</Link>
      <button className="preq-banner-close" onClick={dismiss} aria-label="Dismiss">✕</button>
    </div>,
    document.body
  );
}

/* ---------- SocialIcon: small outline icons for the footer's social row ---------- */
function SocialIcon({ name }) {
  const p = { width: 17, height: 17, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };
  if (name === "linkedin") {
    return (<svg {...p}><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" /><rect x="2" y="9" width="4" height="12" /><circle cx="4" cy="4" r="2" /></svg>);
  }
  if (name === "instagram") {
    return (<svg {...p}><rect x="2" y="2" width="20" height="20" rx="5" ry="5" /><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" /><line x1="17.5" y1="6.5" x2="17.51" y2="6.5" /></svg>);
  }
  return null;
}

/* ---------- Footer ---------- */
const FOOT_COLS = [
  {
    heading: "For Businesses",
    links: [
      ["Web & App Development", "/services"],
      ["AI & Automation", "/services"],
      ["Chatbot Development", "/services"],
      ["Digital Marketing", "/services"],
      ["IT Consulting", "/services"],
    ],
  },
  {
    heading: "For Students",
    links: [
      ["Training + Internship", "/training-internship"],
      ["How you're assessed", "/training-internship#selection"],
      // FREE-INTERNSHIP OFF:
      // ["Free Internship", "/free-internships"],
      ["Verify a certificate", "/verify"],
      ["Student support", "/contact"],
    ],
  },
  {
    heading: "Company",
    links: [
      ["About Us", "/about"],
      ["Careers", "/careers"],
      ["Contact", "/contact"],
      ["Privacy Policy", "/privacy-policy"],
      ["Terms of Service", "/terms-of-service"],
      ["Client Services Terms", "/client-terms"],
    ],
  },
];

export function Footer() {
  const tel = (n) => `tel:${n.replace(/[^\d+]/g, "")}`;
  return (
    <footer>
      <div className="wrap foot">
        <div className="foot-brand">
          <Logo className="foot-logo" />
          <p className="foot-desc">
            Your one-stop solution for IT services, and training that leads to
            internships. Based in Ahmedabad — serving clients pan-India and globally.
          </p>
          <div className="foot-contact">
            <ul className="foot-phones">
              {/* Training + Internship first, then IT services. */}
              {site.phoneAlt && (
                <li className="dept-block dept--programs">
                  <span className="dept-tag">{site.phoneAltLabel}</span>
                  <span className="dept-hint">{site.phoneAltHint}</span>
                  <div className="foot-phone-row">
                    <a href={tel(site.phoneAlt)}>{site.phoneAlt}</a>
                    <a className="wa-pill" href={`https://wa.me/${site.whatsappAlt || site.whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${site.phoneAltLabel}`}>WhatsApp</a>
                  </div>
                </li>
              )}
              <li className="dept-block dept--it">
                <span className="dept-tag">{site.phoneLabel}</span>
                <span className="dept-hint">{site.phoneHint}</span>
                <div className="foot-phone-row">
                  <a href={tel(site.phone)}>{site.phone}</a>
                  <a className="wa-pill" href={`https://wa.me/${site.whatsapp}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${site.phoneLabel}`}>WhatsApp</a>
                </div>
              </li>
            </ul>
            <a className="foot-email" href={`mailto:${site.email}`}>{site.email}</a>
            {site.hours && <span className="foot-hours">{site.hours}</span>}
          </div>
          {(site.linkedin || site.instagram) && (
            <div className="foot-social">
              {site.linkedin && <a href={site.linkedin} target="_blank" rel="noopener noreferrer" aria-label="LinkedIn"><SocialIcon name="linkedin" /></a>}
              {site.instagram && <a href={site.instagram} target="_blank" rel="noopener noreferrer" aria-label="Instagram"><SocialIcon name="instagram" /></a>}
            </div>
          )}
        </div>
        <div className="foot-cols">
          {FOOT_COLS.map((col) => (
            <div key={col.heading}>
              {/* aria-level keeps the footer's column titles at level 2 for screen readers (it follows
                  a section heading, so an h4 was a skipped level) without touching the styling. */}
              <h4 aria-level={2}>{col.heading}</h4>
              <ul className="foot-links">
                {col.links.map(([label, to]) => (
                  <li key={label}><Link to={to}>{label}</Link></li>
                ))}
                {/* Re-opens the cookie banner (components/CookieConsent.jsx) — only when there's something to choose. */}
                {col.heading === "Company" && analyticsAvailable() && (
                  <li><button type="button" className="link-btn foot-link-btn" onClick={openCookieSettings}>Cookie settings</button></li>
                )}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="wrap foot-base">
        <span>© {site.year} {site.legalName || "Crix Technology Private Limited"} · {site.city}</span>
        <span className="mono">CIN: {site.cin}{site.udyam ? ` · Udyam: ${site.udyam}` : ""}</span>
      </div>
    </footer>
  );
}

/* ---------- Chrome: loader, progress bar, back-to-top, WhatsApp ---------- */
export function Chrome() {
  const [loaded, setLoaded] = useState(false);
  const [showTop, setShowTop] = useState(false);
  // Phones have no hover, so the "Need help?" note would never be seen
  // there: on touch screens it slides out once per visit, a few seconds in,
  // then tucks itself away again.
  const [waPeek, setWaPeek] = useState(false);
  const progressRef = useRef(null);

  useEffect(() => {
    let seen = false;
    try { seen = !!sessionStorage.getItem("crix-wa-peek"); } catch (e) { /* storage blocked — just peek */ }
    if (seen || REDUCED || !window.matchMedia("(hover: none)").matches) return;
    let hide;
    const show = setTimeout(() => {
      setWaPeek(true);
      try { sessionStorage.setItem("crix-wa-peek", "1"); } catch (e) { /* ignore */ }
      hide = setTimeout(() => setWaPeek(false), 4500);
    }, 4000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, []);

  // Mouse-only effects, one shared listener: the page-wide cursor spotlight,
  // and a 3D tilt + shine on benefit tiles and plan cards (program cards
  // already tilt through TiltCard). Skipped for touch and reduced motion.
  const spotRef = useRef(null);
  const ringRef = useRef(null);

  // Blur-up images: any <img class="blur-up"> starts blurred/faded and
  // sharpens once loaded (upgrade.css). Capture-phase listener, since load
  // and error events don't bubble.
  useEffect(() => {
    const onDone = (e) => {
      const img = e.target;
      if (img instanceof HTMLImageElement && img.classList.contains("blur-up")) img.classList.add("is-loaded");
    };
    document.addEventListener("load", onDone, true);
    document.addEventListener("error", onDone, true);
    return () => {
      document.removeEventListener("load", onDone, true);
      document.removeEventListener("error", onDone, true);
    };
  }, []);

  // Prefetch a lazily-loaded page's code as soon as a link to it is hovered,
  // focused or touched, so the click itself feels instant (utils/prefetch.js).
  useEffect(() => {
    const onIntent = (e) => {
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!a || a.origin !== window.location.origin) return;
      prefetchRoute(a.pathname);
    };
    document.addEventListener("pointerover", onIntent, { passive: true });
    document.addEventListener("focusin", onIntent);
    document.addEventListener("touchstart", onIntent, { passive: true });
    return () => {
      document.removeEventListener("pointerover", onIntent);
      document.removeEventListener("focusin", onIntent);
      document.removeEventListener("touchstart", onIntent);
    };
  }, []);

  useEffect(() => {
    if (REDUCED || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let raf = 0, last = null, active = null, magnet = null;
    const reset = (el) => { el.style.transform = ""; el.classList.remove("is-tilting"); };
    const release = (el) => { el.style.translate = ""; };
    const frame = () => {
      raf = 0;
      const e = last;
      const spot = spotRef.current;
      if (spot) {
        spot.style.setProperty("--sx", e.clientX + "px");
        spot.style.setProperty("--sy", e.clientY + "px");
        spot.classList.add("on");
      }
      // Cursor ring: follows the pointer (the real cursor stays visible) and
      // grows over anything clickable.
      const ring = ringRef.current;
      if (ring) {
        ring.style.translate = `${e.clientX}px ${e.clientY}px`;
        ring.classList.add("on");
        const hot = e.target instanceof Element && e.target.closest("a,button,summary,label,select,input,textarea,[role=button]");
        ring.classList.toggle("is-hot", !!hot);
      }
      // Magnetic buttons: the primary pills drift toward the cursor while hovered.
      const btn = e.target instanceof Element ? e.target.closest(".btn-solid, .nav-cta") : null;
      if (magnet && magnet !== btn) release(magnet);
      magnet = btn;
      if (btn && !btn.disabled) {
        const b = btn.getBoundingClientRect();
        const dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
        btn.style.translate = `${(dx * 0.18).toFixed(1)}px ${(dy * 0.3).toFixed(1)}px`;
      }
      const el = e.target instanceof Element ? e.target.closest(".benefit, .plan-card") : null;
      if (active && active !== el) reset(active);
      active = el;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.classList.add("is-tilting");
      el.style.transform = `perspective(800px) rotateY(${(x - 0.5) * 8}deg) rotateX(${(0.5 - y) * 8}deg) translateY(-3px)`;
      el.style.setProperty("--tx", x * 100 + "%");
      el.style.setProperty("--ty", y * 100 + "%");
    };
    const onMove = (e) => { last = e; if (!raf) raf = requestAnimationFrame(frame); };
    const onOut = (e) => {
      if (e.relatedTarget) return; // still inside the window
      spotRef.current?.classList.remove("on");
      ringRef.current?.classList.remove("on");
      if (active) { reset(active); active = null; }
      if (magnet) { release(magnet); magnet = null; }
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onOut);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onOut);
      if (active) reset(active);
      if (magnet) release(magnet);
    };
  }, []);

  // Section headings fill with colour as they scroll up into view: sets
  // --fill (0 → 1) on each `.section h2`, read by upgrade.css. Headings never
  // touched here (reduced motion) keep the CSS default of fully filled.
  useEffect(() => {
    if (REDUCED) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const vh = window.innerHeight;
      document.querySelectorAll(".section h2").forEach((h) => {
        const top = h.getBoundingClientRect().top;
        const p = Math.min(1, Math.max(0, (vh * 0.95 - top) / (vh * 0.4)));
        h.style.setProperty("--fill", p.toFixed(3));
      });
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  useEffect(() => {
    // The splash goes as soon as the page has painted once — holding it longer
    // only delayed the content behind it (Lighthouse: ~1 s on a mid-range phone).
    const t = setTimeout(() => requestAnimationFrame(() => setLoaded(true)), 0);
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) progressRef.current.style.width = (max > 0 ? (y / max) * 100 : 0) + "%";
      if (window.innerWidth >= 700) {
        setShowTop(y > 600);
      } else {
        // On a phone the button sits over the text you're reading, so it only shows while
        // scrolling UP (when you're likely heading back to the top), and hides again on the way down.
        const dy = y - lastY;
        if (y <= 600) setShowTop(false);
        else if (dy < -8) setShowTop(true);
        else if (dy > 8) setShowTop(false);
        if (Math.abs(dy) > 8) lastY = y;
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => { clearTimeout(t); window.removeEventListener("scroll", onScroll); };
  }, []);

  return (
    <>
      <div id="loader" className={loaded ? "done" : ""}>
        <div className="ld"><Logo /></div>
      </div>
      <div id="progress" ref={progressRef}></div>
      <div id="spotlight" ref={spotRef} aria-hidden="true"></div>
      <div id="cursor-ring" ref={ringRef} aria-hidden="true"></div>
      <HelpAgent peek={waPeek} />
      {/* Invisible must also mean unreachable: hidden, it is out of the tab order and away from screen readers. */}
      <button id="toTop" className={showTop ? "show" : ""} aria-label="Back to top"
        tabIndex={showTop ? 0 : -1} aria-hidden={showTop ? undefined : true}
        onClick={() => window.scrollTo({ top: 0, behavior: REDUCED ? "auto" : "smooth" })}>↑</button>
    </>
  );
}

/* ---------- Marquee ---------- */
// Brand marks for the tech strip (Simple Icons, CC0 — saved in public/tech-icons).
// Anything without a mark here keeps the plain ◆ bullet.
const TECH_ICONS = {
  "React": "react", "Next.js": "nextdotjs", "Node.js": "nodedotjs", "Express": "express",
  "TypeScript": "typescript", "Python": "python", "MongoDB": "mongodb", "PostgreSQL": "postgresql",
  "MySQL": "mysql", "LangChain": "langchain", "OpenAI & LLM APIs": "openai", "Gemini API": "googlegemini",
  "React Native": "react", "Flutter": "flutter", "JWT Auth": "jsonwebtokens", "Docker": "docker", "CI/CD": "githubactions",
};
export function Marquee() {
  const items = [...marquee, ...marquee];
  return (
    <div className="marquee" aria-hidden="true">
      <div className="track">
        {items.map((t, i) => {
          const icon = TECH_ICONS[t];
          return (
            <span key={i}>
              {icon
                ? <i className="tech-logo" style={{ "--logo": `url(/tech-icons/${icon}.svg)` }}></i>
                : <i>◆</i>}
              {t}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- RotatingWord ---------- */
export function RotatingWord({ words }) {
  const [i, setI] = useState(0);
  const [swap, setSwap] = useState(false);
  useEffect(() => {
    if (REDUCED) return;
    let swapTimer;
    const t = setInterval(() => {
      setSwap(true);
      swapTimer = setTimeout(() => { setI((v) => (v + 1) % words.length); setSwap(false); }, 360);
    }, 3400);
    return () => { clearInterval(t); clearTimeout(swapTimer); };
  }, [words]);
  return <span className={`rotator ${swap ? "swap" : ""}`}>{words[i]}</span>;
}

/* ---------- Counter ---------- */
export function Counter({ value, suffix = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => {
        if (!e.isIntersecting) return;
        io.unobserve(el);
        if (REDUCED) { el.textContent = value + suffix; return; }
        const t0 = performance.now(), dur = 1400;
        const tick = (t) => {
          const k = Math.min((t - t0) / dur, 1);
          el.textContent = Math.round(value * (1 - Math.pow(1 - k, 3))) + suffix;
          if (k < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [value, suffix]);
  return <b ref={ref}>0</b>;
}

/* ---------- Hero3D: neural constellation background ---------- */
// The scene itself is in Scene3D.jsx and loads on its own, after the page is
// interactive, so three.js isn't part of the main script. Nothing shows until then
// (the canvas is a decorative background), so there's no loading fallback — and if the
// download fails, or the browser has WebGL switched off, the background simply doesn't
// appear rather than taking the whole page down with it.
const Hero3DScene = lazy(() => import("./Scene3D.jsx").then((m) => ({ default: m.Hero3D })));
// Phones, tablets and low-power devices get a lighter version of the hero's
// scene (fewer points, 30 frames a second — HERO3D_DETAIL in Scene3D.jsx), started
// later: drawing the full one on a phone's processor was most of what made the
// home page slow to load and respond.
const LITE_3D = typeof window !== "undefined" && (
  window.matchMedia("(max-width: 820px), (pointer: coarse)").matches ||
  (navigator.hardwareConcurrency || 8) <= 4
);
const SAVE_DATA = typeof navigator !== "undefined" && !!(navigator.connection && navigator.connection.saveData);
// The scene starts only once the page has loaded and the browser is idle, then
// fades in (.bg3d in global.css): setting up WebGL and drawing its first frames
// then never competes with the page itself becoming visible and usable. On a
// lite device it waits for the visitor's first touch, scroll or key — or, if
// they just read, a few seconds more — so even a slow phone has finished
// loading before any of it starts.
function useAfterLoadIdle(lite) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let idleId = 0, timer = 0, done = false;
    const start = () => {
      if (done) return;
      done = true;
      if (window.requestIdleCallback) idleId = window.requestIdleCallback(() => setReady(true), { timeout: 2500 });
      else timer = setTimeout(() => setReady(true), 300);
    };
    const kicks = ["pointerdown", "touchstart", "scroll", "keydown"];
    const onLoad = () => { timer = setTimeout(start, lite ? 6000 : 0); };
    if (lite) kicks.forEach((ev) => window.addEventListener(ev, start, { once: true, passive: true }));
    if (document.readyState === "complete") onLoad();
    else window.addEventListener("load", onLoad, { once: true });
    return () => {
      window.removeEventListener("load", onLoad);
      kicks.forEach((ev) => window.removeEventListener(ev, start));
      if (idleId && window.cancelIdleCallback) window.cancelIdleCallback(idleId);
      clearTimeout(timer);
    };
  }, [lite]);
  return ready;
}

// Without a graphics card the browser draws WebGL on the processor ("software"
// rendering: SwiftShader, llvmpipe, Microsoft Basic Render). There, just
// preparing the globe's shaders froze the page for several seconds (PageSpeed's
// test machines run this way), so those browsers get no hero 3D at all.
let softwareGL;
function isSoftwareGL() {
  if (softwareGL === undefined) {
    softwareGL = false;
    try {
      const gl = document.createElement("canvas").getContext("webgl");
      const info = gl && gl.getExtension("WEBGL_debug_renderer_info");
      softwareGL = !!info && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
      const lose = gl && gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
    } catch (e) {}
  }
  return softwareGL;
}

export function Hero3D() {
  const ready = useAfterLoadIdle(LITE_3D);
  // Someone who has asked their browser to save data gets no 3D download at all.
  if (SAVE_DATA || !ready || isSoftwareGL()) return null;
  return <ErrorBoundary fallback={null}><Suspense fallback={null}><Hero3DScene lite={LITE_3D} /></Suspense></ErrorBoundary>;
}

// Renders `children` only once the placeholder scrolls near the screen — for
// heavy things further down a page (the laptop's 3D scene), so they cost
// nothing while the page loads.
// `placeholderClassName` gives the stand-in the real thing's size, so nothing jumps.
function WhenVisible({ children, placeholderClassName = "", margin = "200px" }) {
  const ref = useRef(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || show) return undefined;
    if (typeof IntersectionObserver === "undefined") { setShow(true); return undefined; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setShow(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [show, margin]);
  return show ? children : <div ref={ref} className={placeholderClassName} aria-hidden="true" />;
}

/* ---------- Aurora ---------- */
export function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <span className="a1"></span><span className="a2"></span><span className="a3"></span><span className="a4"></span>
    </div>
  );
}

/* ---------- MorphParticles: the morphing point cloud on the laptop mockup's screen ---------- */
// Loaded with the other 3D scene, from Scene3D.jsx.
const MorphParticlesScene = lazy(() => import("./Scene3D.jsx").then((m) => ({ default: m.MorphParticles })));
function MorphParticles() {
  // Further down the home page: started only when it scrolls into view.
  return <WhenVisible placeholderClassName="particle-stage"><ErrorBoundary fallback={null}><Suspense fallback={null}><MorphParticlesScene /></Suspense></ErrorBoundary></WhenVisible>;
}

/* ---------- LiveDevice: laptop mockup, screen shows the morphing particle scene ---------- */
export function LiveDevice() {
  return (
    <div className="device-rig">
      <div className="device">
        <div className="device-inner">
          <div className="device-topbar">
            <i></i><i></i><i></i>
            <span>crixtechnology.com</span>
          </div>
          <MorphParticles />
          <div className="device-sheen"></div>
        </div>
      </div>
      <div className="device-deck"></div>
      <svg className="device-cable-svg" viewBox="0 0 300 90" aria-hidden="true">
        <defs>
          <linearGradient id="deviceCableGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--amber)" />
            <stop offset="100%" stopColor="var(--teal)" />
          </linearGradient>
        </defs>
        <path className="device-cable-line" d="M20,10 C90,20 140,40 260,70" />
        <path className="device-cable-flow" d="M20,10 C90,20 140,40 260,70" />
        <circle className="device-node" cx="266" cy="72" r="5" />
        <circle cx="266" cy="72" r="3" fill="var(--cyan)" />
      </svg>
    </div>
  );
}
