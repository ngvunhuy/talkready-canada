// Speech recognition adapter with serialized session management. Only used where the browser supports it.
// Note: on some browsers (e.g. Chrome) the browser vendor processes the audio; the app itself stores and sends nothing.
// Callers must never treat recognition as a gate: every failure has a self-check / typed fallback.
import { getDevice, setDevice, getProfileDevice, setProfileDevice } from "../storage.js";

const getRec = () => (typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null);

export const supported = !!getRec();
// Recognition language: Canadian English first, US English when the device has no en-CA model.
export const LANGS = ["en-CA", "en-US"];
export const DIAG_HISTORY_MAX = 10;

// Timing knobs (exported so unit tests can verify exact timer behavior without multi-second waits).
export const timing = {
  maxMs: 12000,          // listening timeout, measured from onstart/onOpen (not listen() call)
  interimSettleMs: 800,  // settle after last non-empty interim if no newer result or isFinal arrives
  errorGraceMs: 1000,    // rescue if onerror fires and onend never follows
  finalGraceMs: 300,     // rescue if isFinal arrives and onend never follows (non-continuous)
  continuousSettleMs: 1800, // pause grace after isFinal in continuous mode so multi-phrase answers are not cut short
  startGuardMs: 8000,    // rescue if onstart never fires at all
  teardownGuardMs: 2000, // max wait for previous native session's onend before proceeding and logging
  cooldownMs: 500,       // cooldown after previous native onend before calling next r.start()
};

// The language the last recognition actually ran in (shown on the listening card, kept for diagnosis).
export let lastLang = null;
let langAt = -1; // -1 = lazy-load from device preference
let serviceErrCount = 0;

// Session manager state: enforces a single active native SpeechRecognition session at all times.
let queueToken = 0;
let active = null;
let activeAbort = null;
let pendingEnd = null;      // { r, promise, armGuard, ended } for a native session whose onend has not fired yet
let lastEndedAt = 0;        // performance.now() of the last native onend (or teardown guard expiry)
let lastTeardownTimedOut = false;

function setAudioSession(type) {
  try {
    if (typeof navigator !== "undefined" && navigator.audioSession && "type" in navigator.audioSession) {
      navigator.audioSession.type = type;
    }
  } catch (e) { /* ignore unsupported values or read-only environments */ }
}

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

export function getDiagHistory() {
  const hist = getProfileDevice("speechDiagHistory");
  return Array.isArray(hist) ? hist : [];
}

export function getLastDiag() {
  const hist = getDiagHistory();
  if (hist.length) return hist[hist.length - 1];
  return getProfileDevice("lastSpeechDiag") || null;
}

export function clearDiagHistory() {
  setProfileDevice("speechDiagHistory", null);
  setProfileDevice("lastSpeechDiag", null);
}

export function clearLastDiag() {
  clearDiagHistory();
}

export function appendDiag(entry) {
  const hist = getDiagHistory();
  const prevAttempt = hist.length ? (hist[hist.length - 1].attempt || 0) : 0;
  const full = Object.assign({ attempt: prevAttempt + 1, engine: "webspeech" }, entry);
  const next = hist.concat(full).slice(-DIAG_HISTORY_MAX);
  setProfileDevice("speechDiagHistory", next);
  setProfileDevice("lastSpeechDiag", full);
  return full;
}

// True when no native session is active/ending and the post-onend cooldown has already elapsed.
// Callers can use this to know whether listen() will invoke r.start() synchronously inside a tap handler.
export function isReady() {
  if (active || pendingEnd) return false;
  if (!lastEndedAt) return true;
  return performance.now() - lastEndedAt >= timing.cooldownMs;
}

// Wait for any active/stopping native session's onend (capped by teardownGuardMs) plus cooldownMs.
export async function waitForIdle() {
  while (pendingEnd) {
    pendingEnd.armGuard();
    await pendingEnd.promise;
  }
  if (lastEndedAt > 0) {
    const rem = timing.cooldownMs - (performance.now() - lastEndedAt);
    if (rem > 0) await new Promise(res => setTimeout(res, rem));
  }
}

// Abort only the currently active session without clearing pendingEnd (teardown still awaits native onend).
function abortActive() {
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
  if (pendingEnd) pendingEnd.armGuard();
}

// Serialize before starting a new native session. Returns null when ready synchronously (no await needed),
// or a Promise<boolean> resolving true if still current (not superseded by a newer listen/abort).
function waitForReady(myToken) {
  if (isReady()) return null;
  return (async () => {
    while (pendingEnd) {
      pendingEnd.armGuard();
      await pendingEnd.promise;
      if (myToken !== queueToken) return false;
    }
    if (lastEndedAt > 0) {
      const rem = timing.cooldownMs - (performance.now() - lastEndedAt);
      if (rem > 0) await new Promise(res => setTimeout(res, rem));
      if (myToken !== queueToken) return false;
    }
    return myToken === queueToken;
  })();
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
// continuous defaults to false (Words First & short lines); callers pass continuous:true only for long role-play answers.
export function listen({ langs = LANGS, maxMs = timing.maxMs, continuous = false, retry = false, onInterim, onOpen } = {}) {
  const Rec = getRec();
  if (!Rec) return Promise.reject({ code: "unsupported" });

  // Cancel any stale queued listen() and abort any currently active session.
  const myToken = ++queueToken;
  const queuedAt = performance.now();
  abortActive();

  const startIdx = preferredIndex(langs);

  const run = (i, retried, isRetryFlag) => {
    const lang = langs[i];
    const ready = waitForReady(myToken);
    const launch = () => {
      if (myToken !== queueToken) {
        const nowMs = performance.now();
        const diag = appendDiag({
          engine: "webspeech",
          retry: !!isRetryFlag,
          callerAborted: true,
          at: new Date().toISOString(),
          startedAtMs: Math.round(queuedAt),
          endedAtMs: Math.round(nowMs),
          gapSincePrevOnendMs: lastEndedAt ? Math.max(0, Math.round(nowMs - lastEndedAt)) : null,
          teardownTimedOut: false,
          lang,
          continuous: !!continuous,
          ok: false,
          error: "caller-aborted",
          transcript: "",
          interim: [],
          final: [],
          alternatives: [],
          timing: { startToOpenMs: null, openToFirstResultMs: null, totalMs: Math.round(nowMs - queuedAt), gapSincePrevOnendMs: lastEndedAt ? Math.max(0, Math.round(nowMs - lastEndedAt)) : null },
        });
        return Promise.reject({ code: "aborted", lang, immediate: true, callerAborted: true, diag });
      }
      return once(Rec, lang, maxMs, !!continuous, !!isRetryFlag, onInterim, onOpen);
    };

    const p = ready ? ready.then(ok => (ok ? launch() : launch())) : launch();
    return p.then(v => {
      serviceErrCount = 0;
      if (i > 0) {
        langAt = i;
        setDevice("speechLang", langs[i]);
      }
      return v;
    }, err => {
      if (myToken !== queueToken || (err && err.callerAborted)) throw err;
      const code = err && err.code;
      if (code === "language-not-supported" && i + 1 < langs.length && !retried) {
        return run(i + 1, true, true);
      }
      if (SERVICE_ERR.test(code || "") && i === 0 && i + 1 < langs.length && !retried) {
        serviceErrCount++;
        if (serviceErrCount >= 2) {
          serviceErrCount = 0;
          return run(i + 1, true, true);
        }
      } else if (code !== "aborted") {
        serviceErrCount = 0;
      }
      throw err;
    });
  };

  return run(startIdx, false, !!retry);
}

function once(Rec, lang, maxMs, continuous, retry, onInterim, onOpen) {
  return new Promise((resolve, reject) => {
    let r;
    try { r = new Rec(); } catch (e) { reject({ code: "unsupported", lang, immediate: true }); return; }
    active = r;
    lastLang = lang;
    r.lang = lang;
    r.interimResults = true;
    r.continuous = !!continuous;
    r.maxAlternatives = 5;

    const startAt = performance.now();
    const gapSincePrevOnendMs = lastEndedAt > 0 ? Math.max(0, Math.round(startAt - lastEndedAt)) : null;
    const prevTeardownTimedOut = lastTeardownTimedOut;
    lastTeardownTimedOut = false;

    let openAt = null, firstResultAt = null;
    let finalAlts = [], interimAlts = [];
    const diagInterim = [], diagFinal = [];
    let settled = false, opened = false, abortedByCaller = false, lastError = null;
    let timer = 0, guard = 0, startGuard = 0, interimTimer = 0, finalTimer = 0, errTimer = 0;

    // Native teardown tracker: resolves only when r.onend fires, r.start() throws, or teardownGuardMs expires.
    let endResolve = null;
    let teardownTimer = 0;
    const endPromise = new Promise(res => { endResolve = res; });
    const myEnd = {
      r,
      promise: endPromise,
      ended: false,
      armGuard() {
        if (myEnd.ended || teardownTimer) return;
        teardownTimer = setTimeout(() => {
          if (myEnd.ended) return;
          if (typeof console !== "undefined" && console.warn) {
            console.warn("[speech] previous session onend timed out after " + timing.teardownGuardMs + "ms; proceeding");
          }
          markNativeEnded(true);
        }, timing.teardownGuardMs);
      },
    };
    const markNativeEnded = timedOut => {
      if (myEnd.ended) return;
      myEnd.ended = true;
      clearTimeout(teardownTimer);
      teardownTimer = 0;
      lastEndedAt = performance.now();
      lastTeardownTimedOut = !!timedOut;
      if (pendingEnd === myEnd) pendingEnd = null;
      if ((!active || active === r) && !pendingEnd) setAudioSession("playback");
      endResolve();
    };
    pendingEnd = myEnd;

    const clearAll = () => {
      clearTimeout(timer); clearTimeout(guard); clearTimeout(startGuard);
      clearTimeout(interimTimer); clearTimeout(finalTimer); clearTimeout(errTimer);
    };
    const heardAlts = () => (finalAlts.length ? finalAlts : interimAlts);

    const recordDiag = (ok, code, transcripts) => {
      const nowMs = performance.now();
      return appendDiag({
        engine: "webspeech",
        retry: !!retry,
        callerAborted: !!abortedByCaller,
        at: new Date().toISOString(),
        startedAtMs: Math.round(startAt),
        endedAtMs: Math.round(nowMs),
        gapSincePrevOnendMs,
        teardownTimedOut: prevTeardownTimedOut,
        lang,
        continuous: !!continuous,
        ok,
        error: ok ? null : (abortedByCaller ? "caller-aborted" : (code || "error")),
        transcript: (transcripts && transcripts[0]) || "",
        interim: diagInterim.slice(-5),
        final: diagFinal.slice(-5),
        alternatives: (transcripts || []).slice(0, 5),
        timing: {
          startToOpenMs: openAt !== null ? Math.round(openAt - startAt) : null,
          openToFirstResultMs: openAt !== null && firstResultAt !== null ? Math.round(firstResultAt - openAt) : null,
          totalMs: Math.round(nowMs - startAt),
          gapSincePrevOnendMs,
        },
      });
    };

    const settle = (ok, v) => {
      if (settled) return;
      settled = true;
      clearAll();
      if (active === r) { active = null; activeAbort = null; }
      // Native session may still be tearing down until r.onend fires; arm the 2s guard if not ended yet.
      if (!myEnd.ended) myEnd.armGuard();
      const diag = recordDiag(ok, ok ? null : v.code, ok ? v.transcripts : heardAlts());
      const out = Object.assign({ lang, diag }, v);
      ok ? resolve(out) : reject(out);
    };

    activeAbort = () => {
      abortedByCaller = true;
      clearAll();
      try { r.abort(); } catch (e) { /* ignore */ }
      if (!myEnd.ended) myEnd.armGuard();
      if (!settled) settle(false, { code: "aborted", immediate: !opened, callerAborted: true });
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
        // In continuous mode (multi-phrase role-play answers), allow a mid-sentence pause before stopping.
        const grace = continuous ? timing.continuousSettleMs : timing.finalGraceMs;
        finalTimer = setTimeout(() => {
          try { r.stop(); } catch (err) { /* ignore */ }
          settle(true, { transcripts: finalAlts });
        }, grace);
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
      markNativeEnded(false);
      const alts = heardAlts();
      if (alts.length && !/not-allowed|service-not-allowed|audio-capture/.test(lastError || "")) {
        settle(true, { transcripts: alts });
      } else {
        settle(false, { code: lastError || "no-speech", immediate: !opened });
      }
    };

    setAudioSession("play-and-record");
    try {
      r.start();
    } catch (e) {
      markNativeEnded(false);
      settle(false, { code: "start-failed", immediate: true });
    }
  });
}

// The learner is done speaking: end the active session keeping what was heard, or cancel a queued start before it opens.
export function stop() {
  if (active) {
    try { active.stop(); } catch (e) { /* ignore */ }
  } else {
    queueToken++;
  }
}

// Leaving the screen: drop any queued or active session and its result; native teardown still completes before next start().
export function abort() {
  queueToken++;
  abortActive();
}
