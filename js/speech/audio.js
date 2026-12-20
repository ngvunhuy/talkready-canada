// Pre-recorded neural audio (audio/manifest.json, made by tools/generate_audio.py).
// speak() in tts.js plays a file first when the line has one; anything else falls back to speechSynthesis.
import { controlled, keepOffline } from "../content-loader.js";
const BASE = "audio/";
let manifest = null, loading = null, el = null, token = 0, stopper = null, busy = false;
const quiet = new Set();
// Watchdog for a file that never ends or errors: grace after the expected end, then re-checked while it still progresses.
export const watchdog = { graceMs: 4000, pollMs: 2000 };

// The player is detached from the DOM, so other modules ask here whether a recording is playing.
export const playing = () => busy;
// fn runs once when the current recording ends (or is stopped / fails). Runs at once if nothing is playing.
export function afterLine(fn) { if (busy) quiet.add(fn); else fn(); }

// fresh: refetch even if loaded (an update may have regenerated lines). A failed refetch (HTTP error, network error or
// bad JSON) keeps the manifest it had, and the next call tries again.
export function loadManifest(fresh = false) {
  if (!loading || fresh) loading = fetch(BASE + "manifest.json", { cache: "no-cache" })
    .then(r => { if (!r.ok) throw new Error("manifest " + r.status); return r.json(); })
    .then(m => (manifest = m && m.packs ? m : manifest))
    .catch(() => { loading = null; return manifest; });
  return loading;
}
if (typeof window !== "undefined" && typeof fetch === "function") loadManifest();
// An updated service worker took over: re-resolve line URLs from its manifest, so an exercise left open plays the
// current recording, not a pruned one (playLine waits for the refetch).
let refreshing = null;
export function manifestChanged() {
  const p = refreshing = loadManifest(true).finally(() => { if (refreshing === p) refreshing = null; });
  return p;
}
// A first install taking over an uncontrolled page changes nothing: the manifest was just fetched.
if (typeof navigator !== "undefined" && navigator.serviceWorker) {
  let owner = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    const had = owner;
    owner = navigator.serviceWorker.controller;
    if (had) manifestChanged();
  });
}

// line: { pack, ref }. Returns the manifest entry or null.
export function entryFor(line) {
  if (!line || !manifest) return null;
  const p = manifest.packs && manifest.packs[line.pack];
  return (p && p.lines && p.lines[line.ref]) || null;
}
export const hasLine = line => !!entryFor(line);
export const manifestReady = () => !!manifest;
// Call inside a tap. iOS lets a media element play without a gesture only after a play() call made inside one; this
// shared element then plays every later line, even after async work (waiting for the manifest, the voice check).
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
export function primeAudio() {
  if (typeof Audio === "undefined") return;
  el = el || new Audio();
  if (busy || !el.paused) return;
  el.src = SILENCE;
  const p = el.play();
  if (p && p.catch) p.catch(() => {});
}
// v: hash of the file's bytes (a re-render with new bytes gets a new URL); hash (synthesis inputs) for older manifests.
export const urlFor = e => BASE + e.file + "?h=" + (e.v || e.hash);
export const phraseLine = (pack, p) => (pack && p && p.id != null ? { pack: pack.id || pack, ref: "p-" + p.id } : null);

// Resolves true when the file played to the end, false if it was stopped, null if it could not play (caller falls back).
export function playLine(line, rate = 1) {
  if (refreshing) {
    const waitToken = ++token;
    return refreshing.then(() => (waitToken === token ? playLine(line, rate) : false));
  }
  const e = entryFor(line);
  if (!e || typeof Audio === "undefined") return Promise.resolve(null);
  stopAudio();
  const my = ++token;
  // One shared element: once a tap has started it, iOS lets it keep playing the following lines.
  el = el || new Audio();
  el.src = urlFor(e);
  el.playbackRate = rate;
  el.defaultPlaybackRate = rate;
  if ("preservesPitch" in el) el.preservesPitch = true;
  busy = true;
  return new Promise(resolve => {
    let done = false, timer = 0, last = 0; // stalled at 0 (unpaused, never started) is not progress
    const finish = v => {
      if (done) return;
      done = true; clearTimeout(timer); el.onended = el.onerror = null;
      if (my === token) { busy = false; stopper = null; const fns = [...quiet]; quiet.clear(); fns.forEach(fn => fn()); }
      resolve(my === token ? v : false);
    };
    el.onended = () => finish(true);
    el.onerror = () => finish(null);
    const p = el.play();
    if (p && p.then) p.then(() => { if (my !== token) el.pause(); }, () => finish(null));
    // Neither ended nor error by the expected end: keep waiting while the file still progresses;
    // if it is stuck (still loading, stalled) stop it and report null, so speak() falls back to system speech.
    const watch = () => {
      if (done) return;
      if (!el.paused && !el.ended && el.currentTime > last) { last = el.currentTime; timer = setTimeout(watch, watchdog.pollMs); return; }
      el.pause();
      finish(null);
    };
    timer = setTimeout(watch, ((e.seconds || 6) / rate) * 1000 + watchdog.graceMs);
    stopper = () => finish(false);
  });
}

export const audioElement = () => el;

export function stopAudio() {
  if (stopper) { const s = stopper; stopper = null; s(); }
  token++;
  if (el) {
    el.onended = el.onerror = null;
    try { el.pause(); } catch (e) { /* ignore */ }
    try { el.currentTime = 0; } catch (e) { /* ignore */ }
    try {
      if (el.getAttribute && el.getAttribute("src")) el.removeAttribute("src");
      el.src = "";
    } catch (e) { /* ignore */ }
    try { if (typeof el.load === "function") el.load(); } catch (e) { /* ignore */ }
  }
}

// Pack opened: fetch its audio files so the service worker caches them for offline use.
const warmed = new Set();
export async function warmPack(packId) {
  if (warmed.has(packId)) return;
  if (typeof navigator !== "undefined" && navigator.connection && navigator.connection.saveData) return;
  const m = manifest || (await loadManifest());
  const p = m && m.packs && m.packs[packId];
  if (!p) return;
  warmed.add(packId);
  const urls = [...new Set(Object.values(p.lines).map(urlFor))];
  let failed = 0, bypass = !controlled(); // requests started before the worker took over never pass through it
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(urls.slice(i, i + 4).map(u => fetch(u).then(r => { if (!r.ok) throw r; return r.blob(); }).catch(() => { failed++; })));
  }
  if (bypass) keepOffline(urls);
  // Offline or a failed file: not warmed, so opening the pack again (back online) retries.
  if (failed) warmed.delete(packId);
  return !failed;
}
