import { formatDurationShort } from "./duration.js";

// Training + Internship tracks — and Free Internship roles — that share a
// domain `group` (set in Admin) are one domain offered in several durations.
// The home page and Free Internships show each group as a single card with a
// duration switch (the Training + Internship page shows a card per duration,
// under its duration filter); one with
// no group is a group of one. A track's length is durationDays; a role's is
// its Duration text ("6 months").

const DAYS_PER = { day: 1, week: 7, month: 30, year: 365 };
const daysOf = (v) => {
  if (v && v.durationDays) return Number(v.durationDays);
  const m = String((v && v.duration) || "").toLowerCase().match(/(\d+(?:\.\d+)?)\s*(day|week|month|year)/);
  return m ? Number(m[1]) * DAYS_PER[m[2]] : Infinity;
};

const groupKey = (item) => {
  const g = String((item && item.group) || "").trim().toLowerCase();
  return g ? `${item.type || ""}:${g}` : null;
};

// [{ key, variants }] in the order each group first appears, its durations
// shortest first (a track with no duration goes last).
export function groupVariants(items) {
  const groups = [];
  const byKey = new Map();
  (items || []).forEach((item, i) => {
    const key = groupKey(item);
    if (key && byKey.has(key)) { byKey.get(key).variants.push(item); return; }
    const entry = { key: key || `solo:${item.slug || item._id || item.title || i}`, variants: [item] };
    if (key) byKey.set(key, entry);
    groups.push(entry);
  });
  groups.forEach((g) => g.variants.sort((a, b) => daysOf(a) - daysOf(b)));
  return groups;
}

// Other tracks in this one's group (itself included), shortest first.
export function siblingsOf(item, items) {
  const key = groupKey(item);
  if (!key) return [item];
  return groupVariants((items || []).filter((c) => groupKey(c) === key))[0]?.variants || [item];
}

// The one page of a track's durations that search engines are told to list
// (its canonical address): the 3-month version, or — if the track has none —
// its shortest. The 3 / 6 month and BCA Special pages share almost all their
// text, so Google treated them as duplicates of each other ("Duplicate, Google
// chose different canonical than user"); naming one main page stops that.
// Ties go to the shorter, then alphabetically first, address, so it never
// depends on list order. Must match mainVariant() in scripts/prerender-meta.js.
const MAIN_DAYS = 90;
export function mainVariant(variants) {
  const list = (variants || []).filter((v) => v && v.slug);
  if (!list.length) return null;
  const rank = (v) => [daysOf(v) === MAIN_DAYS ? 0 : 1, daysOf(v), v.slug.length, v.slug];
  return [...list].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i += 1) {
      if (ra[i] < rb[i]) return -1;
      if (ra[i] > rb[i]) return 1;
    }
    return 0;
  })[0];
}

// What the switch calls a duration: "3 months" or "BCA Special · 120 hrs" (a
// track's length) or a role's Duration text, else its tag or title.
export const variantLabel = (item) => formatDurationShort(item.durationDays) || String(item.duration || "").trim() || item.tag || item.title;
