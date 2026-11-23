// SM-2-lite spaced repetition. Items are phrase references "packId/phraseId".
import { state, save, saveSoon } from "./storage.js";
import { today, addDays } from "./date.js";
import { sortDue } from "./learning/weakness.js";

export const GRADES = { again: 1, good: 4, easy: 5 };

export function key(packId, phraseId) { return packId + "/" + phraseId; }
export function splitKey(k) { const i = k.indexOf("/"); return [k.slice(0, i), k.slice(i + 1)]; }

export function has(packId, phraseId) { return !!state.srs[key(packId, phraseId)]; }

// opts.due: first due date (default today); opts.later: saved by the starting-point check for later review.
export function add(packId, phraseId, opts = {}) {
  const k = key(packId, phraseId);
  if (state.srs[k]) return false;
  state.srs[k] = { ef: 2.5, reps: 0, int: 0, due: opts.due || today(), added: today() };
  if (opts.later) state.srs[k].later = true;
  saveSoon();
  return true;
}

// A mistake on a phrase: make sure it is in review and due today.
export function lapse(packId, phraseId) {
  const c = state.srs[key(packId, phraseId)];
  if (!c) return add(packId, phraseId);
  delete c.later;
  if (c.due > today()) c.due = today();
  saveSoon();
  return true;
}

export function remove(packId, phraseId) { delete state.srs[key(packId, phraseId)]; save(); }

export function dueKeys(limit = 20) {
  const t = today();
  const due = Object.entries(state.srs)
    .filter(([, c]) => c.due <= t)
    .sort((a, b) => (a[1].due < b[1].due ? -1 : a[1].due > b[1].due ? 1 : a[1].reps - b[1].reps));
  return sortDue(due) // weakness-weighted: most-failed error type first, then the most recent mistake
    .slice(0, limit)
    .map(([k]) => k);
}

export function dueCount() { const t = today(); return Object.values(state.srs).filter(c => c.due <= t).length; }
export function totalCount() { return Object.keys(state.srs).length; }

// The card after grade q (1 again, 4 good, 5 easy) on `day`. Pure: the SM-2-lite rules, unchanged.
export function nextState(c, q, day = today()) {
  const n = Object.assign({}, c);
  delete n.later;
  if (q < 3) {
    n.reps = 0;
    n.int = 0;
    n.due = day;
  } else {
    n.reps += 1;
    if (n.reps === 1) n.int = q === 5 ? 3 : 1;
    else if (n.reps === 2) n.int = q === 5 ? 6 : 3;
    else n.int = Math.round(n.int * n.ef * (q === 5 ? 1.3 : 1));
    n.int = Math.min(n.int, 180);
    n.due = addDays(day, n.int);
  }
  n.ef = Math.max(1.3, n.ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  return n;
}

// Returns true if the card should be shown again today.
export function grade(k, q) {
  const c = state.srs[k];
  if (!c) return false;
  const n = nextState(c, q);
  delete c.later;
  Object.assign(c, n);
  save();
  return q < 3;
}

// Review result inferred from performance (js/learning/infer.js); the learner never grades herself.
// Writes the capped schedule plus the evidence record. Returns the inferred result.
export function gradeInferred(k, inferred, day = today()) {
  const c = state.srs[k];
  if (!c) return null;
  const n = scheduleInferred(c, inferred, day);
  for (const f of Object.keys(c)) if (!(f in n)) delete c[f];
  Object.assign(c, n);
  save();
  return inferred;
}

// Pin "practise this line again": the card comes back tomorrow at the latest. Not a grade: interval,
// ease, reps and the evidence record are untouched.
export function pinEarly(k, day = today()) {
  const c = state.srs[k];
  if (!c) return false;
  const soon = addDays(day, 1);
  if (c.due > soon) c.due = soon;
  save();
  return true;
}

// Confirmation-return rule: inferred evidence moves a card at most one rung of its review ladder per review.
// Up: an "easy" result schedules like "good" and is marked pending; the full easy jump needs a second easy at the
// next review. Down: a weak result on a card that has climbed steps back one rung (ease kept) and is marked
// pending; the full reset needs a second weak result at the next review. Any other result clears the mark.
export function scheduleInferred(c, inferred, day = today()) {
  const q = inferred.q;
  let n, pend = null;
  if (q >= GRADES.easy) {
    if (c.pend === "up") n = nextState(c, GRADES.easy, day);
    else { n = nextState(c, GRADES.good, day); pend = "up"; }
  } else if (q >= 3) {
    n = nextState(c, GRADES.good, day);
  } else if (c.pend === "down" || !(c.reps > 0)) {
    n = nextState(c, GRADES.again, day);
  } else {
    n = stepBack(c, day);
    pend = "down";
  }
  n.prev = c.int || 0;
  if (pend) n.pend = pend; else delete n.pend;
  n.last = { d: day, q, how: inferred.how, first: !!inferred.firstTry, tries: inferred.tries || 0, hint: !!inferred.hint };
  return n;
}

// One rung down: the previous interval when known (cards reviewed before this version use the ladder).
function stepBack(c, day) {
  const n = Object.assign({}, c);
  delete n.later;
  n.reps = c.reps - 1;
  if (!n.reps) n.int = 0;
  else {
    const ladder = n.reps === 1 ? 1 : n.reps === 2 ? 3 : Math.max(1, Math.round(c.int / c.ef));
    n.int = c.prev > 0 && c.prev < c.int ? c.prev : Math.min(ladder, Math.max(1, c.int - 1));
  }
  n.due = n.int ? addDays(day, n.int) : day;
  return n;
}
