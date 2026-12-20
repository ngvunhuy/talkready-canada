// Offline-first service worker. Precache = the app shell plus every pack its data files point to (first lesson `hook`,
// placement tiers, SOS and repair cards): today 14 packs, 140 KB (178 KB with the data files). First visit ≈ 0.76 MB
// on the wire, measured by tools/sw_checks.py (budget 1.5 MB). Other packs are cached when they are first fetched, so packs the learner has opened keep working offline;
// a pack the page fetched before this worker controlled it is cached on the page's request (message "keep").
// Pre-recorded audio (audio/*.mp3) is never precached: a pack's files are cached when the pack is opened.
// The progress map (js/ui/map.js) is not precached: a page with an active learner asks for it in the background.
// Bump VERSION whenever app files or packs change.
const VERSION = "talkready-v76";
const APP = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "css/motion.css", "css/learning.css", "fonts/bvp-Regular.woff2", "fonts/bvp-SemiBold.woff2", "fonts/bvp-ExtraBold.woff2", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "js/main.js", "js/practice-clock.js", "js/admin-config.js", "js/levels.js", "js/date.js", "js/storage.js", "js/retention.js", "js/srs.js", "js/content-loader.js",
  "js/speech/tts.js", "js/speech/audio.js", "js/speech/recognition.js", "js/speech/whisper.js", "js/speech/keywords.js", "js/speech/recorder.js",
  "js/ui/dom.js", "js/ui/speak-check.js", "js/ui/onboarding.js", "js/ui/home.js", "js/ui/packs.js", "js/ui/review.js", "js/ui/me.js", "js/ui/help.js", "js/ui/admin.js", "js/ui/profiles.js", "js/ui/backup.js", "js/ui/landing.js", "js/ui/characters.js", "js/ui/motion.js", "js/ui/hero.js", "js/ui/scenes.js", "js/ui/net-status.js", "js/ui/hero-demo.js", "js/ui/repair-card.js", "js/ui/sfx.js", "js/engine/roleplay-feedback.js",
  "js/engine/lesson-engine.js", "js/engine/gist.js", "js/engine/scene-card.js", "js/engine/steps/index.js", "js/engine/steps/dialogue.js", "js/engine/steps/pattern.js", "js/engine/steps/chunks.js",
  "js/engine/steps/listen-pick.js", "js/engine/steps/word-order.js", "js/engine/steps/shadow.js",
  "js/engine/steps/speech-check.js", "js/engine/steps/roleplay.js", "js/engine/off-script.js", "js/engine/roleplay-level.js", "js/engine/steps/sos.js",
  "js/learning/explanations.js", "js/learning/mistakes.js", "js/learning/real-world.js", "js/learning/tracks.js", "js/ui/home-cards.js", "js/learning/weakness.js", "js/learning/card.js",
  "js/learning/placement.js", "js/learning/placement-ui.js", "js/learning/variants.js", "js/learning/drill.js", "js/learning/numbers.js", "js/learning/numbers-ui.js",
  "packs/index.json", "packs/characters.json", "packs/explanations.json", "packs/placement.json", "packs/drill-variants.json", "packs/repair-card.json", "packs/numbers-drill.json", "packs/greetings.json", "packs/sos-card.json",
  "audio/manifest.json", // small index of pre-recorded lines; the MP3s themselves are cached lazily
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k !== VERSION);
    const cache = await caches.open(VERSION);
    // First install: reuse the responses the page has just downloaded (HTTP cache) instead of fetching them twice.
    // Update: revalidate, so unchanged files cost a 304 and changed files are fresh.
    const mode = old.length ? "no-cache" : "force-cache";
    await cache.addAll(APP.map(u => new Request(u, { cache: mode })));
    const idx = await (await cache.match("packs/index.json")).json();
    // Packs the precached data points to (first lesson, placement tiers, SOS and repair cards), read from the data itself.
    const ids = new Set(idx.packs), want = new Set();
    const walk = v => { if (typeof v === "string") { if (ids.has(v)) want.add(v); } else if (v && typeof v === "object") Object.values(v).forEach(walk); };
    walk(idx.hook);
    for (const u of APP) if (u.startsWith("packs/") && u !== "packs/index.json") walk(await (await cache.match(u)).json());
    await cache.addAll([...want].map(id => new Request("packs/" + id + ".json", { cache: mode })));
    // Carry over packs cached by the previous version (fresh copy if online), so an update keeps them offline.
    // Revalidated in parallel (unchanged packs cost a 304), so an update does not wait for one round trip per pack.
    // Audio files are carried over as they are (their URL carries a content hash), but only those the current manifest still lists.
    const audioNow = await currentAudio(cache), carry = [];
    for (const k of old) { const oc = await caches.open(k); for (const req of await oc.keys()) carry.push([oc, req]); }
    await inParallel(carry, 8, async ([oc, req]) => {
      const u = new URL(req.url);
      if (isAudioUrl(u)) { if (audioNow.has(req.url) && !(await cache.match(req))) await cache.put(req.url, await oc.match(req)); return; }
      if (!u.pathname.includes("/packs/") || await cache.match(req)) return;
      let res = null;
      try { res = await fetch(req.url, { cache: "no-cache" }); } catch (e) { /* offline: keep the old copy */ }
      await cache.put(req.url, res && res.ok ? res : await oc.match(req));
    });
    await self.skipWaiting();
  })());
});

// Runs fn over items with at most n in flight.
async function inParallel(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

// Audio file URLs listed by the cached manifest; superseded recordings are not in it. Same rule as urlFor in
// js/speech/audio.js: ?h=<v>, the hash of the file's bytes, so a re-rendered file never reuses an old cache entry.
const isAudioUrl = u => u.pathname.includes("/audio/") && u.pathname.endsWith(".mp3");
async function currentAudio(cache) {
  const res = await cache.match("audio/manifest.json");
  const m = res ? await res.json() : { packs: {} };
  const base = new URL("audio/", self.registration.scope);
  return new Set(Object.values(m.packs || {}).flatMap(p => Object.values(p.lines || {}).map(e => new URL(e.file + "?h=" + (e.v || e.hash), base).href)));
}

// Screens where a reload would interrupt the learner mid-exercise.
const BUSY = /#\/(lesson|roleplay|review|welcome|placement|drill|numbers)\b/;

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k !== VERSION);
    for (const k of old) await caches.delete(k);
    // Drop superseded recordings (regenerated or removed lines) from the current cache.
    const cache = await caches.open(VERSION), audioNow = await currentAudio(cache);
    for (const req of await cache.keys()) if (isAudioUrl(new URL(req.url)) && !audioNow.has(req.url)) await cache.delete(req);
    await self.clients.claim();
    // On an update, reload open pages still running the previous cached code, except mid-exercise.
    // The query string forces a full load (same-URL-with-hash navigation would not reload).
    if (old.length) {
      for (const c of await self.clients.matchAll({ type: "window" })) {
        const url = new URL(c.url);
        if (BUSY.test(url.hash)) continue;
        url.searchParams.set("v", VERSION);
        c.navigate(url.href).catch(() => {});
      }
    }
  })());
});

// The page asks to keep same-origin files offline: packs and audio it fetched before this worker controlled it
// (those requests never passed through here), and the full-mode map module (asked again after an update). Packs and the
// map are revalidated (a 304 when unchanged), so an older copy left in the HTTP cache by the previous version is never
// stored. Audio URLs carry the hash of the file's bytes (superseded ones are skipped), so the copy the page just
// downloaded is reused: new bytes always come with a new URL.
self.addEventListener("message", event => {
  const d = event.data;
  if (!d || d.type !== "keep" || !Array.isArray(d.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    let audioNow = null;
    await inParallel(d.urls, 8, async raw => {
      let url;
      try { url = new URL(raw, self.location.href); } catch (e) { return; }
      if (url.origin !== self.location.origin) return;
      const audio = isAudioUrl(url), key = audio ? url.href : url.origin + url.pathname;
      if (audio && !(audioNow = audioNow || await currentAudio(cache)).has(key)) return; // superseded recording
      if (await cache.match(key)) return;
      try { const res = await fetch(key, { cache: audio ? "force-cache" : "no-cache" }); if (res.ok) await cache.put(key, res); } catch (e) { /* offline: try again next time */ }
    });
  })());
});

// A cached audio file answers <audio> range requests with 206 (Safari needs it to play media from the cache).
async function ranged(req, res) {
  const range = req.headers.get("range");
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) return res;
  const buf = await res.arrayBuffer();
  const start = m[1] ? +m[1] : Math.max(0, buf.byteLength - +m[2]);
  const end = m[1] && m[2] ? Math.min(+m[2], buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    "Content-Type": res.headers.get("Content-Type") || "audio/mpeg", "Accept-Ranges": "bytes",
    "Content-Range": "bytes " + start + "-" + end + "/" + buf.byteLength, "Content-Length": String(end - start + 1) } });
}

// Packs and the audio manifest: network first (fresh content) and cached on the way through, fall back to cache.
// Audio files: cached when first fetched (a pack's files are fetched when the pack is opened), keyed by URL incl. ?h=<hash>.
// Everything else: cache first.
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  const isPack = url.pathname.includes("/packs/") || url.pathname.endsWith("/audio/manifest.json");
  const isAudio = !isPack && isAudioUrl(url);
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (isAudio) {
      const key = url.origin + url.pathname + url.search; // ?h=<hash>: a regenerated line gets a new cache entry
      let res = await cache.match(key);
      if (!res) {
        try {
          res = await fetch(key);
          if (!res.ok) return res;
          await cache.put(key, res.clone());
        } catch (e) { return Response.error(); }
      }
      return ranged(req, res);
    }
    if (isPack) {
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(url.origin + url.pathname, res.clone());
        return res;
      } catch (e) {
        return (await cache.match(req, { ignoreSearch: true })) || Response.error();
      }
    }
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      // The map module is not precached nor carried over on update: revalidate it, so a
      // full-mode page never caches an older copy left in the HTTP cache by the previous version.
      const res = await (url.pathname.endsWith("/js/ui/map.js") ? fetch(url.href, { cache: "no-cache" }) : fetch(req));
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
      return Response.error();
    }
  })());
});
