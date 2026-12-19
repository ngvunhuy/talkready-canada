// Speech recognition adapter. Only used where the browser supports it.
// Note: on some browsers (e.g. Chrome) the browser vendor processes the audio; the app itself stores and sends nothing.
// Callers must never treat recognition as a gate: every failure has a self-check / typed fallback.
import { getDevice, setDevice, getProfileDevice, setProfileDevice } from "../storage.js";

const getRec = () => (typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null);

export const supported = !!getRec();
// Recognition language: Canadian English first, US English when the device has no en-CA model.
export const LANGS = ["en-CA", "en-US"];
// Timing knobs (exported so unit tests can verify exact timer behavior without multi-second waits).
export const timing = {
  maxMs: 12000,          // listening timeout, measured from onstart/onOpen (not listen() call)
  interimSettleMs: 800,  // settle after last non-empty interim if no newer result or isFinal arrives
  errorGraceMs: 1000,    // rescue if onerror fires and onend never follows
  finalGraceMs: 300,     // rescue if isFinal arrives and onend never follows
  startGuardMs: 8000,    // rescue if onstart never fires at all
};

// The language the last recognition actually ran in (shown on the listening card, kept for diagnosis).
export let lastLang = null;
let langAt = -1; // -1 = lazy-load from device preference
let serviceErrCount = 0;
let active = null;
let activeAbort = null;

function preferredIndex(langs) {
  if (langAt >= 0) return Math.min(langAt, langs.length - 1);
  const saved = getDevice("speechLang");
  const idx = saved ? langs.indexOf(saved) : -1;
  langAt = idx >= 0 ? idx : 0;
  return langAt;
}

export function resetLangPreference() {
  langAt = 0;
  serviceErrCount = 0;
  setDevice("speechLang", null);
}

export function getLastDiag() {
  return getProfileDevice("lastSpeechDiag") || null;
}

export function clearLastDiag() {
  setProfileDevice("lastSpeechDiag", null);
}

// Extract up to maxAlts combined alternative transcripts from a SpeechRecognitionResultList.
function extractAlts(results, onlyFinal) {
  const segs = [];
  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (!res) continue;
    if (onlyFinal && !res.isFinal) continue;
    const alts = [];
    for (let j = 0; j < res.length; j++) {
      const t = res[j] && res[j].transcript ? String(res[j].transcript).trim() : "";
      if (t) alts.push(t);
    }
    if (alts.length) segs.push(alts);
  }
  if (!segs.length) return [];
  const maxK = Math.max(...segs.map(s => s.length));
  const out = [];
  const seen = new Set();
  for (let k = 0; k < maxK; k++) {
    const joined = segs.map(s => s[Math.min(k, s.length - 1)]).join(" ").replace(/\s+/g, " ").trim();
    if (joined && !seen.has(joined)) { seen.add(joined); out.push(joined); }
  }
  return out;
}

const SERVICE_ERR = /^(service-not-allowed|network|error)$/;

// Resolves { transcripts: [best, ...alts], lang, diag };
// rejects with { code, lang, immediate, diag } on error (no-speech, not-allowed, audio-capture, network, ...).
// onInterim(text) receives the live partial transcript while the learner speaks.
export function listen({ langs = LANGS, maxMs = timing.maxMs, onInterim, onOpen } = {}) {
  const Rec = getRec();
  if (!Rec) return Promise.reject({ code: "unsupported" });
  abort();
  const startIdx = preferredIndex(langs);
  const run = (i, retried) => once(Rec, langs[i], maxMs, onInterim, onOpen).then(v => {
    serviceErrCount = 0;
    if (i > 0) {
      langAt = i;
      setDevice("speechLang", langs[i]);
    }
    return v;
  }, err => {
    const code = err && err.code;
    if (code === "language-not-supported" && i + 1 < langs.length && !retried) {
      return run(i + 1, true);
    }
    if (SERVICE_ERR.test(code || "") && i === 0 && i + 1 < langs.length && !retried) {
      serviceErrCount++;
      if (serviceErrCount >= 2) {
        serviceErrCount = 0;
        return run(i + 1, true);
      }
    } else if (code !== "aborted") {
      serviceErrCount = 0;
    }
    throw err;
  });
  return run(startIdx, false);
}

function once(Rec, lang, maxMs, onInterim, onOpen) {
  return new Promise((resolve, reject) => {
    let r;
    try { r = new Rec(); } catch (e) { reject({ code: "unsupported", lang, immediate: true }); return; }
    active = r;
    lastLang = lang;
    r.lang = lang;
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 5;

    const startAt = performance.now();
    let openAt = null, firstResultAt = null;
    let finalAlts = [], interimAlts = [];
    const diagInterim = [], diagFinal = [];
    let settled = false, opened = false, abortedByCaller = false, lastError = null;
    let timer = 0, guard = 0, startGuard = 0, interimTimer = 0, finalTimer = 0, errTimer = 0;

    const clearAll = () => {
      clearTimeout(timer); clearTimeout(guard); clearTimeout(startGuard);
      clearTimeout(interimTimer); clearTimeout(finalTimer); clearTimeout(errTimer);
    };
    const heardAlts = () => (finalAlts.length ? finalAlts : interimAlts);

    const recordDiag = (ok, code, transcripts) => {
      if (abortedByCaller) return null;
      const nowMs = performance.now();
      const diag = {
        at: new Date().toISOString(),
        lang,
        ok,
        error: ok ? null : (code || "error"),
        interim: diagInterim.slice(-5),
        final: diagFinal.slice(-5),
        alternatives: (transcripts || []).slice(0, 5),
        timing: {
          startToOpenMs: openAt !== null ? Math.round(openAt - startAt) : null,
          openToFirstResultMs: openAt !== null && firstResultAt !== null ? Math.round(firstResultAt - openAt) : null,
          totalMs: Math.round(nowMs - startAt),
        },
      };
      setProfileDevice("lastSpeechDiag", diag);
      return diag;
    };

    const settle = (ok, v) => {
      if (settled) return;
      settled = true;
      clearAll();
      if (active === r) { active = null; activeAbort = null; }
      const diag = recordDiag(ok, ok ? null : v.code, ok ? v.transcripts : heardAlts());
      const out = Object.assign({ lang, diag }, v);
      ok ? resolve(out) : reject(out);
    };

    activeAbort = () => {
      abortedByCaller = true;
      clearAll();
      try { r.abort(); } catch (e) { /* ignore */ }
      if (!settled) settle(false, { code: "aborted", immediate: !opened });
    };

    const armListenTimers = () => {
      clearTimeout(timer); clearTimeout(guard);
      timer = setTimeout(() => {
        try { r.stop(); } catch (e) { /* ignore */ }
      }, maxMs);
      guard = setTimeout(() => {
        try { r.abort(); } catch (e) { /* ignore */ }
        const alts = heardAlts();
        alts.length ? settle(true, { transcripts: alts }) : settle(false, { code: lastError || "no-speech", immediate: false });
      }, maxMs + 1500);
    };

    // onOpen: the mic is really listening (start/audiostart, or a first result on a browser that skips both).
    // Listening timeout (12s) starts here, never before onstart.
    const open = () => {
      if (opened) return;
      opened = true;
      openAt = performance.now();
      clearTimeout(startGuard);
      armListenTimers();
      if (onOpen) onOpen(lang);
    };

    r.onstart = r.onaudiostart = open;

    startGuard = setTimeout(() => {
      if (opened || settled) return;
      try { r.abort(); } catch (e) { /* ignore */ }
      settle(false, { code: lastError || "no-speech", immediate: true });
    }, timing.startGuardMs);

    r.onresult = e => {
      open();
      if (firstResultAt === null) firstResultAt = performance.now();
      const results = (e && e.results) || [];
      let hasFinal = false, hasInterim = false;
      for (let i = 0; i < results.length; i++) {
        if (!results[i]) continue;
        if (results[i].isFinal) hasFinal = true; else hasInterim = true;
      }
      const nextFinal = extractAlts(results, true);
      const nextAll = extractAlts(results, false);
      if (nextFinal.length) {
        finalAlts = nextFinal;
        if (diagFinal[diagFinal.length - 1] !== nextFinal[0]) diagFinal.push(nextFinal[0]);
      }
      interimAlts = nextAll;
      const liveText = nextAll[0] || nextFinal[0] || "";
      if (liveText && !hasFinal && diagInterim[diagInterim.length - 1] !== liveText) diagInterim.push(liveText);
      if (liveText && onInterim) onInterim(liveText);

      // Never abort on first interim: wait for isFinal, or settle 800ms after last non-empty interim.
      clearTimeout(interimTimer);
      clearTimeout(finalTimer);
      if (hasFinal && !hasInterim && finalAlts.length) {
        finalTimer = setTimeout(() => {
          try { r.stop(); } catch (err) { /* ignore */ }
          settle(true, { transcripts: finalAlts });
        }, timing.finalGraceMs);
      } else if (interimAlts.length) {
        interimTimer = setTimeout(() => {
          try { r.stop(); } catch (err) { /* ignore */ }
          finalTimer = setTimeout(() => {
            const alts = heardAlts();
            if (alts.length) settle(true, { transcripts: alts });
          }, timing.finalGraceMs);
        }, timing.interimSettleMs);
      }
    };

    // Words already heard are kept when the session ends with a non-permission error.
    // If onend does not follow within 1s, settle with the error so callers never hang.
    r.onerror = e => {
      const code = (e && e.error) || "error";
      lastError = code;
      const fatal = /^(not-allowed|service-not-allowed|audio-capture|language-not-supported)$/.test(code);
      if (fatal || (code === "aborted" && !opened)) {
        settle(false, { code, immediate: !opened });
        return;
      }
      clearTimeout(errTimer);
      errTimer = setTimeout(() => {
        const alts = heardAlts();
        if (alts.length && !/not-allowed|service-not-allowed|audio-capture/.test(code)) settle(true, { transcripts: alts });
        else settle(false, { code, immediate: !opened });
      }, timing.errorGraceMs);
    };

    r.onend = () => {
      const alts = heardAlts();
      if (alts.length && !/not-allowed|service-not-allowed|audio-capture/.test(lastError || "")) {
        settle(true, { transcripts: alts });
      } else {
        settle(false, { code: lastError || "no-speech", immediate: !opened });
      }
    };

    try { r.start(); } catch (e) { settle(false, { code: "start-failed", immediate: true }); }
  });
}

// The learner is done speaking: end the session but keep (and deliver) what was heard.
export function stop() {
  if (active) { try { active.stop(); } catch (e) { /* ignore */ } }
}

// Leaving the screen: drop the session and its result.
export function abort() {
  if (activeAbort) {
    const fn = activeAbort;
    active = null;
    activeAbort = null;
    fn();
  } else if (active) {
    const r = active;
    active = null;
    try { r.abort(); } catch (e) { /* ignore */ }
  }
}
