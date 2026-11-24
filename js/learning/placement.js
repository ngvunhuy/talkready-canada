// "Where should I start?" check: sampling and the starting-point rule (config in packs/placement.json).
// Output is only a recommended first scenario. Nothing is locked; re-taking replaces the suggestion, never progress.
import { state, save } from "../storage.js";
import * as srs from "../srs.js";
import { addDays, today } from "../date.js";
import { learn } from "./mistakes.js";

let conf = null;
export async function loadPlacementConfig() {
  if (conf) return conf;
  const res = await fetch("packs/placement.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load packs/placement.json (" + res.status + ")");
  conf = await res.json();
  return conf;
}

// First-run routing, identical for Guest and profiles (only saving differs): until onboarded, offer the optional
// placement check once, then the start page. Simple mode goes straight to Home, never the landing page.
export function entryHash(hash, simple) {
  if (state.onboarded || simple) return hash === "#/" || hash === "#/welcome" || hash === "#/start" ? "#/home" : hash;
  if (/^#\/(lesson\/|profile\/|welcome$|about$|placement$)/.test(hash)) return hash;
  return state.learn && state.learn.placementOffered ? "#/start" : "#/placement";
}

export const placement = () => (state.learn && state.learn.placement) || null;
export const bandPacks = c => c.tiers.flatMap(t => t.packs);

// results: [{ tier, packId, smooth: bool }]. Returns the recommended pack id.
// A tier is secure when at least secureShare of its items went smoothly. The starting point is the
// earliest missed scenario in the first tier that is not secure; if every tier is secure, c.allClear.
export function recommend(c, results, canOpen = () => true) {
  const band = bandPacks(c);
  for (const t of c.tiers) {
    const rs = results.filter(r => r.tier === t.id);
    if (!rs.length) continue;
    const smooth = rs.filter(r => r.smooth).length;
    if (smooth >= Math.ceil(rs.length * c.secureShare)) continue;
    const missed = rs.filter(r => !r.smooth).map(r => band.indexOf(r.packId)).filter(i => i >= 0);
    const first = band.indexOf(t.packs[0]);
    return band[Math.max(first, Math.min(...missed))];
  }
  return c.allClear && canOpen(c.allClear) ? c.allClear : band[band.length - 1];
}

// Saves the suggestion. Scenarios before it get their key phrases added to review "for later",
// spread over the coming days. Existing review cards and progress are never removed.
export function applyPlacement(c, packId, packsById) {
  const band = bandPacks(c);
  const idx = band.indexOf(packId);
  const earlier = idx > 0 ? band.slice(0, idx) : idx < 0 && packId === c.allClear ? band.slice() : [];
  earlier.forEach((id, i) => {
    const p = packsById[id];
    if (p) p.chunkPhrases.forEach(ph => ph.id && srs.add(id, ph.id, { later: true, due: addDays(today(), (c.reviewLaterFrom || 2) + i) }));
  });
  const prev = placement();
  learn().placement = { date: new Date().toISOString(), recommended: packId, reviewLater: earlier, times: (prev ? prev.times || 1 : 0) + 1 };
  save();
}

export const isReviewLater = packId => { const p = placement(); return !!p && (p.reviewLater || []).includes(packId); };
export const isStartHere = packId => { const p = placement(); return !!p && p.recommended === packId; };

// Index in `packs` the dashboard's Continue should search from (0 without a suggestion).
export function startIndex(packs) {
  const p = placement();
  const i = p ? packs.findIndex(x => x.id === p.recommended) : -1;
  return i < 0 ? 0 : i;
}

// Me "Suggested start": the first scenario from the saved suggestion onward with no finished lesson yet,
// so it moves on after each completion. Reads progress only; the saved suggestion never changes.
export function suggestedStart(packs) {
  if (!placement()) return null;
  const todo = p => !((state.packs[p.id] || {}).lessons > 0);
  return packs.slice(startIndex(packs)).find(todo) || packs.find(todo) || null;
}
