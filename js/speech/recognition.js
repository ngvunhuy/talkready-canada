// Speech recognition adapter. Only used where the browser supports it.
// Note: on some browsers (e.g. Chrome) the browser vendor processes the audio; the app itself stores and sends nothing.
const Rec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export const supported = !!Rec;

let active = null;

// Resolves { transcripts: [best, ...alternatives] }; rejects with { code } on error.
export function listen({ lang = "en-CA", maxMs = 9000 } = {}) {
  if (!Rec) return Promise.reject({ code: "unsupported" });
  abort();
  return new Promise((resolve, reject) => {
    const r = new Rec();
    active = r;
    r.lang = lang;
    r.interimResults = false;
    r.continuous = false;
    r.maxAlternatives = 5;
    let got = null;
    const timer = setTimeout(() => { try { r.stop(); } catch (e) { /* ignore */ } }, maxMs);
    r.onresult = e => {
      const res = e.results[0];
      got = Array.from(res).map(a => a.transcript.trim()).filter(Boolean);
    };
    r.onerror = e => { clearTimeout(timer); active = null; reject({ code: e.error || "error" }); };
    r.onend = () => {
      clearTimeout(timer);
      if (active === r) active = null;
      if (got && got.length) resolve({ transcripts: got });
      else reject({ code: "no-speech" });
    };
    try { r.start(); } catch (e) { clearTimeout(timer); reject({ code: "start-failed" }); }
  });
}

export function abort() {
  if (active) { try { active.abort(); } catch (e) { /* ignore */ } active = null; }
}
