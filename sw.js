// Offline-first service worker: precaches the app shell plus the packs its data files point to
// (first lesson `hook`, placement tiers, SOS and repair cards).
// Other packs are cached when they are first fetched, so packs the learner has opened keep working offline.
// Bump VERSION whenever app files or packs change.
const VERSION = "talkready-v49";
const APP = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "css/motion.css", "css/learning.css", "fonts/bvp-Regular.woff2", "fonts/bvp-SemiBold.woff2", "fonts/bvp-ExtraBold.woff2", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "js/main.js", "js/practice-clock.js", "js/admin-config.js", "js/levels.js", "js/date.js", "js/storage.js", "js/retention.js", "js/srs.js", "js/content-loader.js",
  "js/speech/tts.js", "js/speech/recognition.js", "js/speech/keywords.js", "js/speech/recorder.js",
  "js/ui/dom.js", "js/ui/speak-check.js", "js/ui/onboarding.js", "js/ui/home.js", "js/ui/packs.js", "js/ui/review.js", "js/ui/me.js", "js/ui/help.js", "js/ui/admin.js", "js/ui/profiles.js", "js/ui/backup.js", "js/ui/landing.js", "js/ui/characters.js", "js/ui/motion.js", "js/ui/hero.js", "js/ui/scenes.js", "js/ui/net-status.js", "js/ui/hero-demo.js", "js/ui/repair-card.js", "js/ui/map.js", "js/ui/sfx.js", "js/engine/roleplay-feedback.js",
  "js/engine/lesson-engine.js", "js/engine/steps/index.js", "js/engine/steps/dialogue.js", "js/engine/steps/chunks.js",
  "js/engine/steps/listen-pick.js", "js/engine/steps/word-order.js", "js/engine/steps/shadow.js",
  "js/engine/steps/speech-check.js", "js/engine/steps/roleplay.js", "js/engine/off-script.js", "js/engine/roleplay-level.js", "js/engine/steps/sos.js",
  "js/learning/explanations.js", "js/learning/mistakes.js", "js/learning/real-world.js", "js/ui/home-cards.js", "js/learning/weakness.js", "js/learning/card.js",
  "js/learning/placement.js", "js/learning/placement-ui.js", "js/learning/variants.js", "js/learning/drill.js", "js/learning/numbers.js", "js/learning/numbers-ui.js",
  "packs/index.json", "packs/characters.json", "packs/explanations.json", "packs/placement.json", "packs/drill-variants.json", "packs/repair-card.json", "packs/numbers-drill.json", "packs/greetings.json", "packs/sos-card.json",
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
    for (const k of old) {
      const oc = await caches.open(k);
      for (const req of await oc.keys()) {
        if (!new URL(req.url).pathname.includes("/packs/") || await cache.match(req)) continue;
        let res = null;
        try { res = await fetch(req.url, { cache: "no-cache" }); } catch (e) { /* offline: keep the old copy */ }
        await cache.put(req.url, res && res.ok ? res : await oc.match(req));
      }
    }
    await self.skipWaiting();
  })());
});

// Screens where a reload would interrupt the learner mid-exercise.
const BUSY = /#\/(lesson|roleplay|review|welcome|placement|drill|numbers)\b/;

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k !== VERSION);
    for (const k of old) await caches.delete(k);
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

// Packs: network first (fresh content) and cached on the way through, fall back to cache. Everything else: cache first.
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  const url = new URL(req.url);
  const isPack = url.pathname.includes("/packs/");
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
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
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
      return Response.error();
    }
  })());
});
