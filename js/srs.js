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

// q: 1 (again), 4 (good), 5 (easy). Returns true if the card should be shown again today.
export function grade(k, q) {
  const c = state.srs[k];
  if (!c) return false;
  delete c.later;
  if (q < 3) {
    c.reps = 0;
    c.int = 0;
    c.due = today();
  } else {
    c.reps += 1;
    if (c.reps === 1) c.int = q === 5 ? 3 : 1;
    else if (c.reps === 2) c.int = q === 5 ? 6 : 3;
    else c.int = Math.round(c.int * c.ef * (q === 5 ? 1.3 : 1));
    c.int = Math.min(c.int, 180);
    c.due = addDays(today(), c.int);
  }
  c.ef = Math.max(1.3, c.ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  save();
  return q < 3;
}
