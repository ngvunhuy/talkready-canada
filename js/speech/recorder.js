// Microphone recorder for shadowing (record yourself, then compare). Audio stays in memory on the device.
export const supported = !!(typeof navigator !== "undefined" && navigator.mediaDevices &&
  navigator.mediaDevices.getUserMedia && typeof window.MediaRecorder !== "undefined");

let lastUrl = null;

// Starts recording. Returns { stop(): Promise<url> }. Rejects if the mic is unavailable.
export async function start({ maxMs = 8000 } = {}) {
  if (!supported) throw { code: "unsupported" };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const finished = new Promise(resolve => {
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      lastUrl = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
      resolve(lastUrl);
    };
  });
  rec.start();
  const timer = setTimeout(() => { if (rec.state === "recording") rec.stop(); }, maxMs);
  return {
    stop() { clearTimeout(timer); if (rec.state === "recording") rec.stop(); return finished; },
    finished,
  };
}

let playingEl = null;
let playingDone = null;

export function stopPlayback() {
  if (playingDone) { const d = playingDone; playingDone = null; d(false); }
  if (!playingEl) return;
  const a = playingEl;
  playingEl = null;
  a.onended = a.onerror = null;
  try { a.pause(); } catch (e) { /* ignore */ }
}

export function play(url) {
  stopPlayback();
  return new Promise(resolve => {
    const a = new Audio(url);
    playingEl = a;
    let settled = false;
    const done = ok => {
      if (settled) return;
      settled = true;
      if (playingEl === a) playingEl = null;
      if (playingDone === done) playingDone = null;
      a.onended = a.onerror = null;
      resolve(ok);
    };
    playingDone = done;
    a.onended = () => done(true);
    a.onerror = () => done(false);
    const p = a.play();
    if (p && p.then) p.then(() => { if (settled) try { a.pause(); } catch (e) { /* ignore */ } }, () => done(false));
  });
}
