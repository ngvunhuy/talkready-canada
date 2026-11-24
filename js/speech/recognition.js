// Speech recognition adapter. Only used where the browser supports it.
// Note: on some browsers (e.g. Chrome) the browser vendor processes the audio; the app itself stores and sends nothing.
// Callers must never treat recognition as a gate: every failure has a self-check / typed fallback.
const Rec = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export const supported = !!Rec;
// Recognition language: Canadian English first, US English when the device has no en-CA model.
export const LANGS = ["en-CA", "en-US"];
// The language the last recognition actually ran in (shown on the listening card, kept for diagnosis).
export let lastLang = null;
let langAt = 0; // en-CA was rejected once on this device: start with the fallback from then on

let active = null;

// Resolves { transcripts: [text], lang }; rejects with { code, lang } on error (no-speech, not-allowed, audio-capture, network, ...).
// onInterim(text) receives the live partial transcript while the learner speaks.
export function listen({ langs = LANGS, maxMs = 9000, onInterim, onOpen } = {}) {
  if (!Rec) return Promise.reject({ code: "unsupported" });
  abort();
  const run = i => once(langs[i], maxMs, onInterim, onOpen).then(v => { if (i > 0) langAt = i; return v; }, err => {
    if (err && err.code === "language-not-supported" && i + 1 < langs.length) return run(i + 1);
    throw err;
  });
  return run(Math.min(langAt, langs.length - 1));
}

function once(lang, maxMs, onInterim, onOpen) {
  return new Promise((resolve, reject) => {
    let r;
    try { r = new Rec(); } catch (e) { reject({ code: "unsupported", lang }); return; }
    active = r;
    lastLang = lang;
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let finalText = "", interim = "", settled = false, timer = 0, guard = 0;
    const heard = () => finalText || interim;
    // onOpen: the mic is really listening (start/audiostart, or a first result on a browser that skips both).
    let opened = false;
    const open = () => { if (!opened) { opened = true; if (onOpen) onOpen(lang); } };
    r.onstart = r.onaudiostart = open;
    const settle = (ok, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer); clearTimeout(guard);
      if (active === r) active = null;
      ok ? resolve(Object.assign({ lang }, v)) : reject(Object.assign({ lang }, v));
    };
    timer = setTimeout(() => { try { r.stop(); } catch (e) { /* ignore */ } }, maxMs);
    // Safety net: some browsers never fire onend/onerror.
    guard = setTimeout(() => {
      try { r.abort(); } catch (e) { /* ignore */ }
      heard() ? settle(true, { transcripts: [heard()] }) : settle(false, { code: "no-speech" });
    }, maxMs + 4000);
    r.onresult = e => {
      open();
      let fin = "", tmp = "";
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0] ? e.results[i][0].transcript : "";
        if (e.results[i].isFinal) fin += t; else tmp += t;
      }
      finalText = fin.trim(); interim = tmp.trim();
      if (onInterim) onInterim((finalText + " " + interim).trim());
    };
    // Words already heard are kept when the session ends with an error (iOS often ends with no-speech/aborted after a
    // partial result): only a permission or device error discards them.
    r.onerror = e => {
      const code = e.error || "error";
      if (heard() && !/not-allowed|service-not-allowed|audio-capture/.test(code)) settle(true, { transcripts: [heard()] });
      else settle(false, { code });
    };
    r.onend = () => (heard() ? settle(true, { transcripts: [heard()] }) : settle(false, { code: "no-speech" }));
    try { r.start(); } catch (e) { settle(false, { code: "start-failed" }); }
  });
}

// The learner is done speaking: end the session but keep (and deliver) what was heard.
export function stop() {
  if (active) { try { active.stop(); } catch (e) { /* ignore */ } }
}

// Leaving the screen: drop the session and its result.
export function abort() {
  if (active) { const r = active; active = null; try { r.abort(); } catch (e) { /* ignore */ } }
}
