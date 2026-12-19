// Per-profile weakness stats read from the mistake log: error-type counts, open items, review ordering
// and the honest "why is this due" line. Read-only; mistakes.js writes the log.
import { state } from "../storage.js";
import { daysBetween } from "../date.js";
import { typeInfo } from "./explanations.js";

const WEEK_MS = 7 * 86400000;

export const learnOf = (s = state) => (s && s.learn) || { placement: null, log: [], older: { total: 0, byType: {} }, items: {} };

// { errorType: count } across the kept log and the summarised older entries.
export function typeCounts(s = state) {
  const l = learnOf(s);
  const out = {};
  const older = (l.older && l.older.byType) || {};
  for (const t of Object.keys(older)) out[t] = (out[t] || 0) + older[t];
  for (const e of l.log || []) out[e.errorType] = (out[e.errorType] || 0) + 1;
  return out;
}

// Error types from most to least frequent.
export function typeOrder(s = state) {
  return Object.entries(typeCounts(s)).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

export function weakestType(s = state) {
  const c = typeCounts(s);
  const t = typeOrder(s)[0];
  return t ? { type: t, count: c[t] } : null;
}

// Most-failed type first, then the most recent mistake, then the most misses.
export function itemComparator(s = state) {
  const order = typeOrder(s);
  const rank = t => { const i = order.indexOf(t); return i < 0 ? 99 : i; };
  return (a, b) => rank(a.type) - rank(b.type) || String(b.last).localeCompare(String(a.last)) || b.misses - a.misses;
}

// Unresolved mistake items, weakest first. opts.type limits to one error type.
export function openItems({ type = null } = {}, s = state) {
  const items = learnOf(s).items || {};
  return Object.entries(items).filter(([, it]) => !it.resolved && (!type || it.type === type))
    .map(([key, it]) => ({ key, ...it })).sort(itemComparator(s));
}

// The weakest open item for an SRS card ("packId/phraseId"), or null.
function cardItem(cardKey, s) {
  const list = openItems({}, s).filter(it => it.packId + "/" + it.phraseId === cardKey);
  return list[0] || null;
}

// Stable re-order of due SRS entries ([key, card]) so weak, recently missed phrases come first.
export function sortDue(entries, s = state) {
  const cmp = itemComparator(s);
  const withItem = entries.map((e, i) => ({ e, i, it: cardItem(e[0], s) }));
  withItem.sort((a, b) => (a.it && b.it ? cmp(a.it, b.it) || a.i - b.i : a.it ? -1 : b.it ? 1 : a.i - b.i));
  return withItem.map(x => x.e);
}

// Mistakes on one phrase within the last 7 days.
export function weekMisses(cardKey, s = state, now = Date.now()) {
  return (learnOf(s).log || []).filter(e => e.packId + "/" + e.phraseId === cardKey && now - Date.parse(e.date) < WEEK_MS);
}

const times = (n, en) => (n === 1 ? "once" : n === 2 ? "twice" : n + " times") + en;

// One honest line (EN + VI) saying why a review card is due today.
export function whyDue(cardKey, card, s = state) {
  const week = weekMisses(cardKey, s);
  const it = cardItem(cardKey, s);
  if (week.length) {
    const counts = {};
    week.forEach(e => { counts[e.errorType] = (counts[e.errorType] || 0) + 1; });
    const order = typeOrder(s);
    const rank = t => { const i = order.indexOf(t); return i < 0 ? 99 : i; };
    const ts = Object.keys(counts).sort((a, b) => rank(a) - rank(b)).map(typeInfo);
    return { en: "Practised with help " + times(week.length, " this week") + " (" + ts.map(t => t.en.toLowerCase()).join(", ") + ")",
      vi: "Tuần này bạn đã luyện câu này có trợ giúp " + week.length + " lần (" + ts.map(t => t.vi.toLowerCase()).join(", ") + ")" };
  }
  if (it) {
    const t = typeInfo(it.type);
    return { en: "Practised with help " + times(it.misses, "") + " before — let's try again (" + t.en.toLowerCase() + ")",
      vi: "Trước đây bạn đã luyện câu này có trợ giúp " + it.misses + " lần — thử lại nhé (" + t.vi.toLowerCase() + ")" };
  }
  if (card && card.later) return { en: "From a situation before your starting point, saved for later", vi: "Từ tình huống trước điểm bắt đầu của bạn, để ôn sau" };
  if (card && !card.reps) return cardKey.includes("/w:") ? { en: "New word from your lesson", vi: "Từ mới trong bài học của bạn" }
    : { en: "New phrase from your practice", vi: "Cụm từ mới từ bài luyện của bạn" };
  // The real gap from the last review to the due date, so a pinned card (brought back early) says 1 day, not its interval.
  const gap = !card ? 1 : card.last && card.last.d && card.due ? Math.max(1, daysBetween(card.last.d, card.due)) : card.int;
  return { en: "Due again " + gap + " day(s) after your last review", vi: "Đến lịch ôn lại sau " + gap + " ngày kể từ lần ôn trước" };
}

// Positive "ready to review" queue: words/lines missed or practised with help, reusing existing weakness/SRS data.
// Uses the same first-per-type + weakness order as drill.pickItems so "Review these now" drills these exact items.
// Read-only surfacing — never alters SRS scheduling, caps or ordering.
export function readyToReview(s = state, limit = 5) {
  const open = openItems({}, s);
  const first = [];
  const seenType = new Set();
  for (const it of open) if (!seenType.has(it.type)) { seenType.add(it.type); first.push(it); }
  const ordered = first.concat(open.filter(it => !first.includes(it)));
  const seen = new Set();
  const out = [];
  for (const it of ordered) {
    const id = it.packId && it.phraseId ? it.packId + "/" + it.phraseId : it.expected || it.key;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ key: id, packId: it.packId, phraseId: it.phraseId, en: it.expected || "", vi: it.meaning || "", count: it.misses || 1, item: it });
    if (out.length >= limit) break;
  }
  return out;
}
