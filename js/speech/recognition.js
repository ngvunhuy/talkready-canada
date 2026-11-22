// Speech recognition adapter. Only used where the browser supports it.
// Note: on some browsers (e.g. Chrome) the browser vendor processes the audio; the app itself stores and sends nothing.
// Callers must never treat recognition as a gate: every failure has a self-check / typed fallback.
const Rec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export const supported = !!Rec;

let active = null;

// Resolves { transcripts: [text] }; rejects with { code } on error (no-speech, not-allowed, audio-capture, network, ...).
// onInterim(text) receives the live partial transcript while the learner speaks.
export function listen({ lang = "en-CA", maxMs = 9000, onInterim } = {}) {
  if (!Rec) return Promise.reject({ code: "unsupported" });
  abort();
  return new Promise((resolve, reject) => {
    let r;
    try { r = new Rec(); } catch (e) { reject({ code: "unsupported" }); return; }
    active = r;
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let finalText = "", interim = "", settled = false, timer = 0, guard = 0;
    const settle = (ok, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); clearTimeout(guard);
      if (active === r) active = null;
      ok ? resolve(v) : reject(v);
    };
    timer = setTimeout(() => { try { r.stop(); } catch (e) { /* ignore */ } }, maxMs);
    // Safety net: some browsers never fire onend/onerror.
    guard = setTimeout(() => { try { r.abort(); } catch (e) { /* ignore */ } settle(false, { code: "no-speech" }); }, maxMs + 4000);
    r.onresult = e => {
      let fin = "", tmp = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0] ? e.results[i][0].transcript : "";
        if (e.results[i].isFinal) fin += t; else tmp += t;
      }
      finalText = fin.trim(); interim = tmp.trim();
      if (onInterim) onInterim((finalText + " " + interim).trim());
    };
    r.onerror = e => settle(false, { code: e.error || "error" });
    r.onend = () => {
      const text = finalText || interim;
      text ? settle(true, { transcripts: [text] }) : settle(false, { code: "no-speech" });
    };
    try { r.start(); } catch (e) { settle(false, { code: "start-failed" }); }
  });
}

export function abort() {
  if (active) { const r = active; active = null; try { r.abort(); } catch (e) { /* ignore */ } }
}
