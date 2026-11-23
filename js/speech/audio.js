// Pre-recorded neural audio (audio/manifest.json, made by tools/generate_audio.py).
// speak() in tts.js plays a file first when the line has one; anything else falls back to speechSynthesis.
const BASE = "audio/";
let manifest = null, loading = null, el = null, token = 0, stopper = null;

export function loadManifest() {
  if (!loading) loading = fetch(BASE + "manifest.json", { cache: "no-cache" })
    .then(r => (r.ok ? r.json() : null)).then(m => { manifest = m || { packs: {} }; return manifest; })
    .catch(() => { manifest = null; loading = null; return null; });
  return loading;
}
if (typeof window !== "undefined" && typeof fetch === "function") loadManifest();

// line: { pack, ref }. Returns the manifest entry or null.
export function entryFor(line) {
  if (!line || !manifest) return null;
  const p = manifest.packs && manifest.packs[line.pack];
  return (p && p.lines && p.lines[line.ref]) || null;
}
export const hasLine = line => !!entryFor(line);
export const urlFor = e => BASE + e.file + "?h=" + e.hash;
export const phraseLine = (pack, p) => (pack && p && p.id != null ? { pack: pack.id || pack, ref: "p-" + p.id } : null);

// Resolves true when the file played to the end, false if it was stopped, null if it could not play (caller falls back).
export function playLine(line, rate = 1) {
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
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (done) return; done = true; el.onended = el.onerror = null; resolve(my === token ? v : false); };
    el.onended = () => finish(true);
    el.onerror = () => finish(null);
    const p = el.play();
    if (p && p.catch) p.catch(() => finish(null));
    // Safety net if neither ended nor error ever fires.
    setTimeout(() => finish(true), ((e.seconds || 6) / rate) * 1000 + 4000);
    stopper = () => finish(false);
  });
}

export function stopAudio() {
  token++;
  if (stopper) { const s = stopper; stopper = null; s(); }
  if (el && !el.paused) el.pause();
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
  for (let i = 0; i < urls.length; i += 4) {
    await Promise.all(urls.slice(i, i + 4).map(u => fetch(u).then(r => r.blob()).catch(() => null)));
  }
}
