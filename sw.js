// Offline-first service worker: precaches the app shell and every content pack.
// Bump VERSION whenever app files or packs change.
const VERSION = "talkready-v5";
const APP = [
  "./", "index.html", "manifest.webmanifest", "css/app.css",
  "css/motion.css", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png",
  "js/main.js", "js/date.js", "js/storage.js", "js/retention.js", "js/srs.js", "js/content-loader.js",
  "js/speech/tts.js", "js/speech/recognition.js", "js/speech/keywords.js", "js/speech/recorder.js",
  "js/ui/dom.js", "js/ui/speak-check.js", "js/ui/onboarding.js", "js/ui/home.js", "js/ui/packs.js", "js/ui/review.js", "js/ui/me.js", "js/ui/landing.js", "js/ui/characters.js", "js/ui/motion.js", "js/ui/hero-demo.js", "js/engine/roleplay-feedback.js",
  "js/engine/lesson-engine.js", "js/engine/steps/index.js", "js/engine/steps/dialogue.js", "js/engine/steps/chunks.js",
  "js/engine/steps/listen-pick.js", "js/engine/steps/word-order.js", "js/engine/steps/shadow.js",
  "js/engine/steps/speech-check.js", "js/engine/steps/roleplay.js", "js/engine/steps/sos.js",
  "packs/index.json", "packs/characters.json",
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(APP.map(u => new Request(u, { cache: "reload" })));
    // Cache every pack listed in the index, so new packs need no code change here.
    const idx = await (await fetch("packs/index.json", { cache: "reload" })).json();
    await cache.addAll(idx.packs.map(id => new Request("packs/" + id + ".json", { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Packs: network first (fresh content), fall back to cache. Everything else: cache first.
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
