// Loads JSON content packs and resolves phrase references.
// The engine never knows which pack it is running: everything comes from here.
const BASE = "packs/";
const cache = new Map();
let indexData = null;

async function fetchJSON(url) {
  const bypass = !controlled(); // decided when the request starts: a worker taking over mid-download never sees it
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load " + url + " (" + res.status + ")");
  if (bypass) keepOffline(url);
  return res.json();
}

// First visit: files fetched before the service worker controls the page never pass through it, and this module keeps
// them in memory only, so ask the worker to cache them (sw.js "keep"); reopening them offline later then works.
const sw = () => (typeof navigator !== "undefined" && navigator.serviceWorker && typeof location !== "undefined" && location.protocol !== "file:" ? navigator.serviceWorker : null);
export const controlled = () => !sw() || !!sw().controller;
let keep = null;
export function keepOffline(urls) {
  const w = sw();
  if (!w) return;
  if (!keep) {
    keep = new Set();
    setTimeout(() => {
      const list = [...keep].map(u => new URL(u, location.href).href);
      keep = null;
      w.ready.then(r => r.active && r.active.postMessage({ type: "keep", urls: list })).catch(() => {});
    }, 0);
  }
  [].concat(urls).forEach(u => keep.add(u));
}

export async function loadIndex() {
  if (!indexData) indexData = await fetchJSON(BASE + "index.json");
  return indexData;
}

export async function loadPack(id) {
  if (cache.has(id)) return cache.get(id);
  const raw = await fetchJSON(BASE + encodeURIComponent(id) + ".json");
  const pack = normalize(raw);
  cache.set(id, pack);
  return pack;
}

export const indexedPackIds = () => (indexData && indexData.packs) || [];

export async function loadAllPacks() {
  const idx = await loadIndex();
  const results = await Promise.allSettled(idx.packs.map(loadPack));
  results.forEach((r, i) => { if (r.status === "rejected") console.warn("Pack failed:", idx.packs[i], r.reason); });
  return results.filter(r => r.status === "fulfilled").map(r => r.value);
}

export function getCachedPack(id) { return cache.get(id); }

// Turn a reference ("12", {phrase:"12"}, or an inline {en, vi}) into a phrase object.
export function resolve(pack, ref) {
  if (ref == null) return null;
  if (typeof ref === "string" || typeof ref === "number") return pack.phraseMap[String(ref)] || null;
  if (ref.phrase != null) return { ...pack.phraseMap[String(ref.phrase)], ...ref, phrase: undefined };
  return ref;
}

function need(cond, msg, pack) {
  if (!cond) throw new Error("Pack \"" + (pack.id || "?") + "\": " + msg);
}

function normalize(p) {
  need(p.id && p.title && p.canDo, "missing id, title or canDo", p);
  need(Array.isArray(p.phrases) && p.phrases.length, "missing phrases", p);
  p.phraseMap = {};
  p.phrases.forEach(ph => { need(ph.id != null && ph.en, "phrase without id/en", p); ph.id = String(ph.id); p.phraseMap[ph.id] = ph; });
  const r = ref => { const x = resolve(p, ref); need(x && x.en, "unknown phrase reference " + JSON.stringify(ref), p); return x; };

  p.roles = p.roles || { you: { en: "You", vi: "Bạn" }, other: { en: "Other person", vi: "Người kia" } };
  p.sections = p.sections || [];
  p.notes = p.notes || [];
  need(p.dialogue && Array.isArray(p.dialogue.lines), "missing dialogue", p);
  p.dialogue.lines = p.dialogue.lines.map(l => ({ speaker: l.speaker === "you" ? "you" : "other", ...r(l) }));
  need(Array.isArray(p.chunks) && p.chunks.length >= 3 && p.chunks.length <= 5, "chunks must have 3-5 items", p);
  p.chunkPhrases = p.chunks.map(r);
  if (p.patternCard && Array.isArray(p.patternCard.examples)) {
    p.patternCard.examplePhrases = p.patternCard.examples.map(r);
  }
  p.roleplays = Array.isArray(p.roleplays) ? p.roleplays : [];
  if (p.stage !== "A") need(p.roleplays.length, "missing roleplays", p);
  p.roleplays.forEach(rp => {
    need(rp.id && rp.goal && Array.isArray(rp.turns) && rp.turns.length, "bad roleplay " + rp.id, p);
    rp.turns.forEach(t => { t.youPhrases = [].concat(t.you).map(r); });
  });
  need(p.sos && Array.isArray(p.sos.phrases), "missing sos", p);
  p.sosPhrases = p.sos.phrases.map(r);
  return p;
}
