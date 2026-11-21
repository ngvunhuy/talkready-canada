// All learner data lives in this one localStorage entry. Nothing is ever sent anywhere.
const KEY = "talkready.v1";

function defaults() {
  return {
    version: 1,
    onboarded: false,
    settings: { goalMin: 15, slow: false, recognition: true },
    days: {},        // "YYYY-MM-DD" -> { sec, goalMet, active, lessons, reviews }
    streak: { count: 0, best: 0, last: null, freezes: 1, frozen: [] },
    srs: {},         // "packId/phraseId" -> { ef, reps, int, due, added }
    packs: {},       // packId -> { lessons, roleplays: [ids], last }
  };
}

function merge(base, saved) {
  if (!saved || typeof saved !== "object") return base;
  for (const k of Object.keys(base)) {
    if (saved[k] === undefined) continue;
    if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
      base[k] = merge(base[k], saved[k]);
      for (const extra of Object.keys(saved[k])) if (!(extra in base[k])) base[k][extra] = saved[k][extra];
    } else {
      base[k] = saved[k];
    }
  }
  return base;
}

function load() {
  try { return merge(defaults(), JSON.parse(localStorage.getItem(KEY))); }
  catch (e) { return defaults(); }
}

export const state = load();

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = null;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full or private mode */ }
}

// Batch frequent writes (e.g. the practice timer).
export function saveSoon() {
  if (!timer) timer = setTimeout(save, 5000);
}

export function resetAll() {
  const fresh = defaults();
  fresh.onboarded = true;
  fresh.settings = state.settings;
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, fresh);
  save();
}

window.addEventListener("pagehide", save);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") save(); });
