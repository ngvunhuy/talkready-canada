// Pre-recorded neural audio (audio/manifest.json, made by tools/generate_audio.py).
// Prefers WebAudio (fetch + decodeAudioData + AudioBufferSourceNode) to avoid WebKit Bug 321436
// (HTMLAudioElement playback wedging iOS SpeechRecognition), with automatic fallback to HTMLAudioElement.
// speak() in tts.js plays a file first when the line has one; anything else falls back to speechSynthesis.
import { controlled, keepOffline } from "../content-loader.js";
const BASE = "audio/";
let manifest = null, loading = null, el = null, token = 0, stopper = null, busy = false;
let audioCtx = null, activeSource = null, lastUsedEngine = null;
const decodedCache = new Map();
const DECODED_MAX = 24;
const quiet = new Set();

// Watchdog for a file that never ends or errors: grace after the expected end, then re-checked while it still progresses.
export const watchdog = { graceMs: 4000, pollMs: 2000 };
// Runtime switch (default true: WebAudio primary, HTMLAudioElement fallback). Tests can toggle to exercise either path.
export const playbackMode = { preferWebAudio: true };
export const lastEngine = () => lastUsedEngine;

// The player is detached from the DOM, so other modules ask here whether a recording is playing.
export const playing = () => busy;
// fn runs once when the current recording ends (or is stopped / fails). Runs at once if nothing is playing.
export function afterLine(fn) { if (busy) quiet.add(fn); else fn(); }

function getAudioContext() {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx || audioCtx.state === "closed" || !(audioCtx instanceof AC)) {
    try { audioCtx = new AC(); } catch (e) { return null; }
  }
  return audioCtx;
}

function canUseWebAudio() {
  return !!(playbackMode.preferWebAudio && typeof fetch === "function" &&
    typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext));
}

export function resumeAudioContext() {
  if (!canUseWebAudio()) return null;
  const ctx = getAudioContext();
  if (ctx && ctx.state !== "running" && ctx.resume) { try { return ctx.resume().catch(() => {}); } catch (e) {} }
  return null;
}

export function resetAudioContext() { audioCtx = null; }

let gestureUnlocked = false;
function onUserGesture() {
  if (!canUseWebAudio()) return;
  if (!gestureUnlocked) { gestureUnlocked = true; primeAudio(); }
  else if (audioCtx && audioCtx.state !== "running" && audioCtx.state !== "closed") resumeAudioContext();
}
if (typeof window !== "undefined" && window.addEventListener) {
  ["pointerdown", "touchstart", "click", "keydown"].forEach(ev =>
    window.addEventListener(ev, onUserGesture, { capture: true, passive: true }));
}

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
  decodedCache.clear();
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

// Call inside a tap. Unlocks WebAudio (preferred) or the shared HTMLAudioElement (fallback) on iOS.
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
export function primeAudio() {
  if (canUseWebAudio()) {
    const ctx = getAudioContext();
    if (ctx) {
      try {
        if (ctx.state !== "running" && typeof ctx.resume === "function") ctx.resume().catch(() => {});
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch (e) { /* ignore */ }
      return;
    }
  }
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

function cacheDecoded(url, buf) {
  if (decodedCache.has(url)) decodedCache.delete(url);
  decodedCache.set(url, buf);
  if (decodedCache.size > DECODED_MAX) {
    const oldest = decodedCache.keys().next().value;
    decodedCache.delete(oldest);
  }
}

function decodeBuffer(ctx, arrayBuf) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const ok = b => { if (!settled) { settled = true; resolve(b); } };
    const fail = e => { if (!settled) { settled = true; reject(e || new Error("decode failed")); } };
    try {
      const p = ctx.decodeAudioData(arrayBuf, ok, fail);
      if (p && typeof p.then === "function") p.then(ok, fail);
    } catch (e) {
      fail(e);
    }
  });
}

async function decodeUrl(ctx, url, signal) {
  if (decodedCache.has(url)) {
    const hit = decodedCache.get(url);
    decodedCache.delete(url);
    decodedCache.set(url, hit);
    return hit;
  }
  const res = await fetch(url, signal ? { signal } : undefined);
  if (!res.ok) throw new Error("audio " + res.status);
  const raw = await res.arrayBuffer();
  const decoded = await decodeBuffer(ctx, raw.slice(0));
  if (!decoded) throw new Error("decode empty");
  cacheDecoded(url, decoded);
  return decoded;
}

function playViaWebAudio(e, rate, my) {
  const ctx = getAudioContext();
  if (!ctx) return Promise.resolve(null);
  // Synchronously initiate resume inside the caller's tap/gesture stack (critical on iOS Safari for suspended/interrupted states).
  let resumeP = null;
  if (ctx.state !== "running" && typeof ctx.resume === "function") {
    try { resumeP = ctx.resume().catch(() => {}); } catch (err) { resumeP = null; }
  }
  const url = urlFor(e);
  busy = true;
  return new Promise(resolve => {
    let done = false, timer = 0, src = null;
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const finish = v => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ctrl && !ctrl.signal.aborted) { try { ctrl.abort(); } catch (err) { /* ignore */ } }
      if (src) {
        src.onended = null;
        try { src.stop(); } catch (err) { /* ignore */ }
        try { src.disconnect(); } catch (err) { /* ignore */ }
        if (activeSource === src) activeSource = null;
        src = null;
      }
      if (my === token) {
        busy = false;
        stopper = null;
        const fns = [...quiet];
        quiet.clear();
        fns.forEach(fn => fn());
      }
      resolve(my === token ? v : false);
    };
    stopper = () => finish(false);

    // Watchdog covers stalled fetch/decode as well as playback so callers fall back cleanly.
    timer = setTimeout(() => finish(null), ((e.seconds || 6) / rate) * 1000 + watchdog.graceMs);

    const ensureRunning = async () => {
      if (ctx.state === "running") return true;
      if (typeof ctx.resume === "function") {
        let p = resumeP;
        resumeP = null;
        if (!p) { try { p = ctx.resume().catch(() => {}); } catch (err) { p = Promise.resolve(); } }
        await Promise.race([p, new Promise(r => setTimeout(r, 300))]);
      }
      return ctx.state === "running";
    };

    (async () => {
      try {
        if (!(await ensureRunning())) return finish(null);
        if (done || my !== token) return finish(false);
        const buf = await decodeUrl(ctx, url, ctrl ? ctrl.signal : undefined);
        if (done || my !== token) return finish(false);
        // Re-verify running right before start (iOS can interrupt during async fetch/decode).
        if (!(await ensureRunning())) return finish(null);
        if (done || my !== token) return finish(false);
        clearTimeout(timer);
        src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        src.connect(ctx.destination);
        activeSource = src;
        lastUsedEngine = "webaudio";
        const startTime = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
        src.onended = () => finish(true);
        const durMs = ((buf.duration || e.seconds || 6) / rate) * 1000;
        // If onended never fires, only treat as played if the context actually ran and advanced time; otherwise fall back.
        timer = setTimeout(() => {
          const progressed = ctx.state === "running" && typeof ctx.currentTime === "number" && ctx.currentTime > startTime;
          finish(progressed ? true : null);
        }, durMs + watchdog.graceMs);
        src.start(0);
      } catch (err) {
        finish(null);
      }
    })();
  });
}

function playViaElement(e, rate, my) {
  if (typeof Audio === "undefined") return Promise.resolve(null);
  // One shared element: once a tap has started it, iOS lets it keep playing the following lines.
  el = el || new Audio();
  el.src = urlFor(e);
  el.playbackRate = rate;
  el.defaultPlaybackRate = rate;
  if ("preservesPitch" in el) el.preservesPitch = true;
  busy = true;
  lastUsedEngine = "element";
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

// Resolves true when the file played to the end, false if it was stopped, null if it could not play (caller falls back).
export function playLine(line, rate = 1) {
  if (refreshing) {
    const waitToken = ++token;
    return refreshing.then(() => (waitToken === token ? playLine(line, rate) : false));
  }
  const e = entryFor(line);
  if (!e) return Promise.resolve(null);
  stopAudio();
  const my = ++token;
  // WebAudio AudioBufferSourceNode.playbackRate shifts pitch; prefer HTMLAudioElement (preservesPitch=true) for slow/fast replay,
  // falling back to unlocked WebAudio if autoplay blocks the element (e.g. automatic slow replay on iOS Safari).
  if (canUseWebAudio() && Math.abs(rate - 1) < 0.01) {
    return playViaWebAudio(e, rate, my).then(res => {
      if (res !== null || my !== token) return res;
      return playViaElement(e, rate, my);
    });
  }
  return playViaElement(e, rate, my).then(res => {
    if (res !== null || my !== token || !canUseWebAudio()) return res;
    return playViaWebAudio(e, rate, my);
  });
}

export const audioElement = () => el;

export function stopAudio() {
  if (stopper) { const s = stopper; stopper = null; s(); }
  token++;
  if (activeSource) {
    const src = activeSource;
    activeSource = null;
    src.onended = null;
    try { src.stop(); } catch (e) { /* ignore */ }
    try { src.disconnect(); } catch (e) { /* ignore */ }
  }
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
