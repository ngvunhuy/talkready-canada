// Record + server Whisper transcription engine (POST /api/transcribe).
// Primary speaking-check engine so iOS Safari avoids WebKit SpeechRecognition bugs (326069, 321436, 331739).
// Privacy: audio is sent only to same-origin /api/transcribe (Cloudflare Workers AI) to transcribe and is never stored.
import { isIOS } from "./tts.js";
import { appendDiag } from "./recognition.js";

export const ENDPOINT = "/api/transcribe";

export const timing = {
  maxMs: 8000,            // hard cap on one recording (8s)
  silenceMs: 1200,        // auto-stop after 1.2s of silence once speech was detected
  noSpeechMs: 4500,       // auto-stop if no speech detected at all
  minSpeechMs: 250,       // minimum recording length before silence auto-stop can fire
  speechThreshold: 0.018, // RMS level above which audio counts as speech
  meterPollMs: 50,        // WebAudio analyser RMS poll interval
  fetchTimeoutMs: 15000,  // HTTP timeout for /api/transcribe
};

export function isSupported() {
  return !!(typeof navigator !== "undefined" &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === "function" &&
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    typeof fetch === "function");
}
export const supported = isSupported();

export function pickMimeType() {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") return "";
  const isType = typeof window.MediaRecorder.isTypeSupported === "function"
    ? t => { try { return window.MediaRecorder.isTypeSupported(t); } catch (e) { return false; } }
    : () => false;
  const prefs = isIOS()
    ? ["audio/mp4", "audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const t of prefs) if (isType(t)) return t;
  return "";
}

function extFor(mime) {
  const m = String(mime || "").toLowerCase();
  if (m.includes("mp4") || m.includes("m4a")) return "mp4";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("wav")) return "wav";
  return "webm";
}

function setAudioSession(type) {
  try {
    if (typeof navigator !== "undefined" && navigator.audioSession && "type" in navigator.audioSession) {
      navigator.audioSession.type = type;
    }
  } catch (e) { /* ignore unsupported values or read-only environments */ }
}

function computeRms(analyser, floatBuf, byteBuf) {
  if (floatBuf && typeof analyser.getFloatTimeDomainData === "function") {
    analyser.getFloatTimeDomainData(floatBuf);
    let sum = 0;
    for (let i = 0; i < floatBuf.length; i++) sum += floatBuf[i] * floatBuf[i];
    return Math.sqrt(sum / floatBuf.length);
  }
  if (byteBuf && typeof analyser.getByteTimeDomainData === "function") {
    analyser.getByteTimeDomainData(byteBuf);
    let sum = 0;
    for (let i = 0; i < byteBuf.length; i++) {
      const v = (byteBuf[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / byteBuf.length);
  }
  return 0;
}

let state = "idle"; // "idle" | "preparing" | "recording" | "transcribing"
let sessionToken = 0;
let activeStop = null;
let activeAbort = null;

export function getState() { return state; }

function setState(next, cb) {
  if (state === next) return;
  state = next;
  if (cb) { try { cb(next); } catch (e) { /* ignore */ } }
}

function classifyMicError(err) {
  const name = String((err && err.name) || "");
  if (/NotAllowed|PermissionDenied|Security/i.test(name)) return { code: "not-allowed", fallbackable: false };
  if (/NotFound|DevicesNotFound|Overconstrained/i.test(name)) return { code: "audio-capture", fallbackable: false };
  if (/NotSupported|TypeError/i.test(name)) return { code: "unsupported", fallbackable: true };
  return { code: "audio-capture", fallbackable: false };
}

// Records from the mic (auto-stop on 1.2s silence, max 8s, or stop()) and POSTs to /api/transcribe.
// Resolves { transcripts: [text], text, engine: "whisper", diag }.
// Rejects { code, fallbackable, callerAborted?, httpStatus?, diag }.
export async function listen({
  prompt = "",
  maxMs = timing.maxMs,
  silenceMs = timing.silenceMs,
  noSpeechMs = timing.noSpeechMs,
  endpoint = ENDPOINT,
  onState,
  onOpen,
  onLevel,
  onTranscribing,
} = {}) {
  if (!isSupported()) {
    const diag = appendDiag({
      engine: "whisper",
      at: new Date().toISOString(),
      ok: false,
      error: "unsupported",
      callerAborted: false,
      recordDurationMs: 0,
      rmsPeak: 0,
      transcript: "",
      final: [],
      interim: [],
      alternatives: [],
      latencyMs: null,
      httpStatus: null,
      timing: { recordDurationMs: 0, latencyMs: null, totalMs: 0 },
    });
    throw { code: "unsupported", fallbackable: true, diag };
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const diag = appendDiag({
      engine: "whisper",
      at: new Date().toISOString(),
      ok: false,
      error: "offline",
      callerAborted: false,
      recordDurationMs: 0,
      rmsPeak: 0,
      transcript: "",
      final: [],
      interim: [],
      alternatives: [],
      latencyMs: null,
      httpStatus: 0,
      timing: { recordDurationMs: 0, latencyMs: null, totalMs: 0 },
    });
    throw { code: "network", fallbackable: true, offline: true, httpStatus: 0, diag };
  }

  // Abort any previous in-flight session.
  abort();
  const my = ++sessionToken;
  const startedAt = performance.now();
  setState("preparing", onState);

  let stream = null;
  let audioCtx = null;
  let sourceNode = null;
  let analyser = null;
  let rec = null;
  let meterTimer = 0;
  let maxTimer = 0;
  let fetchCtrl = null;
  let fetchTimer = 0;
  let abortedByCaller = false;
  let stopReason = "";
  let rmsPeak = 0;
  let heardSpeech = false;
  let recStartAt = 0;
  let recordDurationMs = 0;
  let mimeType = "";

  const releaseMedia = () => {
    clearInterval(meterTimer); meterTimer = 0;
    clearTimeout(maxTimer); maxTimer = 0;
    if (sourceNode) { try { sourceNode.disconnect(); } catch (e) { /* ignore */ } sourceNode = null; }
    analyser = null;
    if (audioCtx) {
      const c = audioCtx;
      audioCtx = null;
      try { if (c.state !== "closed" && typeof c.close === "function") c.close().catch(() => {}); } catch (e) { /* ignore */ }
    }
    if (stream) {
      const s = stream;
      stream = null;
      try { s.getTracks().forEach(t => { try { t.stop(); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
    }
    setAudioSession("playback");
  };

  const logDiag = ({ ok, error = null, transcript = "", latencyMs = null, httpStatus = null, bytes = 0 }) => {
    const totalMs = Math.round(performance.now() - startedAt);
    const clean = String(transcript || "").trim();
    return appendDiag({
      engine: "whisper",
      at: new Date().toISOString(),
      ok: !!ok,
      error: ok ? null : (abortedByCaller ? "caller-aborted" : (error || "error")),
      callerAborted: !!abortedByCaller,
      retry: false,
      lang: "en",
      recordDurationMs: Math.round(recordDurationMs),
      rmsPeak: Math.round(rmsPeak * 10000) / 10000,
      transcript: clean,
      final: clean ? [clean] : [],
      interim: [],
      alternatives: clean ? [clean] : [],
      latencyMs: typeof latencyMs === "number" ? Math.round(latencyMs) : null,
      httpStatus: typeof httpStatus === "number" ? httpStatus : null,
      stopReason,
      mimeType,
      bytes,
      timing: {
        recordDurationMs: Math.round(recordDurationMs),
        latencyMs: typeof latencyMs === "number" ? Math.round(latencyMs) : null,
        totalMs,
      },
    });
  };

  const finishSession = () => {
    clearTimeout(fetchTimer); fetchTimer = 0;
    releaseMedia();
    if (my === sessionToken) {
      activeStop = null;
      activeAbort = null;
      setState("idle", onState);
    }
  };

  activeAbort = () => {
    abortedByCaller = true;
    stopReason = "abort";
    if (fetchCtrl) { try { fetchCtrl.abort(); } catch (e) { /* ignore */ } }
    if (rec && rec.state === "recording") { try { rec.stop(); } catch (e) { /* ignore */ } }
    releaseMedia();
  };

  try {
    setAudioSession("play-and-record");
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const { code, fallbackable } = classifyMicError(err);
      const diag = logDiag({ ok: false, error: code });
      finishSession();
      throw { code, fallbackable, diag };
    }

    if (abortedByCaller || my !== sessionToken) {
      const diag = logDiag({ ok: false, error: "caller-aborted" });
      finishSession();
      throw { code: "aborted", fallbackable: false, callerAborted: true, diag };
    }

    // Set up MediaRecorder
    const picked = pickMimeType();
    try {
      rec = picked ? new window.MediaRecorder(stream, { mimeType: picked }) : new window.MediaRecorder(stream);
    } catch (err) {
      try { rec = new window.MediaRecorder(stream); } catch (e2) {
        const diag = logDiag({ ok: false, error: "unsupported" });
        finishSession();
        throw { code: "unsupported", fallbackable: true, diag };
      }
    }
    mimeType = rec.mimeType || picked || (isIOS() ? "audio/mp4" : "audio/webm");

    // Set up WebAudio analyser for live RMS level meter + silence auto-stop
    const AC = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
    let floatBuf = null, byteBuf = null;
    if (AC) {
      try {
        audioCtx = new AC();
        if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
          audioCtx.resume().catch(() => {});
        }
        sourceNode = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        sourceNode.connect(analyser);
        floatBuf = new Float32Array(analyser.fftSize);
        byteBuf = new Uint8Array(analyser.fftSize);
      } catch (e) {
        analyser = null;
      }
    }

    const chunks = [];
    rec.ondataavailable = e => { if (e && e.data && e.data.size > 0) chunks.push(e.data); };

    const stopRecording = reason => {
      if (!stopReason) stopReason = reason;
      clearInterval(meterTimer); meterTimer = 0;
      clearTimeout(maxTimer); maxTimer = 0;
      if (rec && rec.state === "recording") {
        try { rec.stop(); } catch (e) { /* ignore */ }
      }
    };
    activeStop = () => stopRecording("user");

    let blob;
    try {
      blob = await new Promise((resolve, reject) => {
        rec.onerror = () => reject({ code: "audio-capture", fallbackable: true });
        rec.onstop = () => {
          recordDurationMs = recStartAt ? Math.max(0, performance.now() - recStartAt) : 0;
          const type = rec.mimeType || mimeType || (isIOS() ? "audio/mp4" : "audio/webm");
          mimeType = type;
          resolve(new Blob(chunks, { type }));
        };
        recStartAt = performance.now();
        let lastSpeechAt = recStartAt;
        setState("recording", onState);
        if (onOpen) { try { onOpen("en"); } catch (e) { /* ignore */ } }

        try { rec.start(); } catch (e) { reject({ code: "unsupported", fallbackable: true }); return; }

        maxTimer = setTimeout(() => stopRecording("max-duration"), maxMs);
        if (analyser) {
          meterTimer = setInterval(() => {
            if (!analyser || abortedByCaller || my !== sessionToken) return;
            const now = performance.now();
            const rms = computeRms(analyser, floatBuf, byteBuf);
            if (rms > rmsPeak) rmsPeak = rms;
            const level = Math.min(1, rms / 0.18);
            if (onLevel) { try { onLevel(level, rms); } catch (e) { /* ignore */ } }
            if (rms >= timing.speechThreshold) {
              heardSpeech = true;
              lastSpeechAt = now;
            } else if (heardSpeech && (now - recStartAt >= timing.minSpeechMs) && (now - lastSpeechAt >= silenceMs)) {
              stopRecording("silence");
            } else if (!heardSpeech && (now - recStartAt >= noSpeechMs)) {
              stopRecording("no-speech-timeout");
            }
          }, timing.meterPollMs);
        }
      });
    } catch (recErr) {
      const code = (recErr && recErr.code) || "audio-capture";
      const diag = logDiag({ ok: false, error: code });
      finishSession();
      throw { code, fallbackable: recErr ? !!recErr.fallbackable : true, diag };
    }

    // Release mic immediately once recording ends (before network upload).
    releaseMedia();

    if (abortedByCaller || my !== sessionToken) {
      const diag = logDiag({ ok: false, error: "caller-aborted", bytes: blob.size });
      finishSession();
      throw { code: "aborted", fallbackable: false, callerAborted: true, diag };
    }

    if (!blob || blob.size === 0) {
      const diag = logDiag({ ok: false, error: "no-speech", bytes: 0 });
      finishSession();
      throw { code: "no-speech", fallbackable: false, diag };
    }

    // Upload to same-origin /api/transcribe
    setState("transcribing", onState);
    if (onTranscribing) { try { onTranscribing(); } catch (e) { /* ignore */ } }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const diag = logDiag({ ok: false, error: "offline", httpStatus: 0, bytes: blob.size });
      finishSession();
      throw { code: "network", fallbackable: true, offline: true, httpStatus: 0, diag };
    }

    const form = new FormData();
    form.append("audio", blob, "speech." + extFor(mimeType));
    if (prompt) form.append("prompt", String(prompt).slice(0, 240));

    fetchCtrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    let timedOut = false;
    fetchTimer = setTimeout(() => {
      timedOut = true;
      if (fetchCtrl) { try { fetchCtrl.abort(); } catch (e) { /* ignore */ } }
    }, timing.fetchTimeoutMs);

    const fetchStart = performance.now();
    let res;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        body: form,
        signal: fetchCtrl ? fetchCtrl.signal : undefined,
      });
    } catch (err) {
      const latencyMs = performance.now() - fetchStart;
      if (abortedByCaller || my !== sessionToken) {
        const diag = logDiag({ ok: false, error: "caller-aborted", latencyMs, httpStatus: 0, bytes: blob.size });
        finishSession();
        throw { code: "aborted", fallbackable: false, callerAborted: true, diag };
      }
      const code = timedOut ? "timeout" : "network";
      const diag = logDiag({ ok: false, error: code, latencyMs, httpStatus: 0, bytes: blob.size });
      finishSession();
      throw { code: "network", fallbackable: true, httpStatus: 0, diag };
    } finally {
      clearTimeout(fetchTimer); fetchTimer = 0;
    }

    const latencyMs = performance.now() - fetchStart;
    if (abortedByCaller || my !== sessionToken) {
      const diag = logDiag({ ok: false, error: "caller-aborted", latencyMs, httpStatus: res.status, bytes: blob.size });
      finishSession();
      throw { code: "aborted", fallbackable: false, callerAborted: true, diag };
    }

    if (!res.ok) {
      const status = res.status;
      const errCode = status === 429 ? "quota" : status >= 500 ? "server" : "http-" + status;
      const diag = logDiag({ ok: false, error: errCode, latencyMs, httpStatus: status, bytes: blob.size });
      finishSession();
      throw { code: status === 429 ? "quota" : "network", fallbackable: true, httpStatus: status, diag };
    }

    let data = null;
    try { data = await res.json(); } catch (e) {
      const diag = logDiag({ ok: false, error: "bad-json", latencyMs, httpStatus: res.status, bytes: blob.size });
      finishSession();
      throw { code: "network", fallbackable: true, httpStatus: res.status, diag };
    }

    const text = data && typeof data.text === "string" ? data.text.trim() : "";
    if (!text) {
      const diag = logDiag({ ok: false, error: "no-speech", transcript: "", latencyMs, httpStatus: res.status, bytes: blob.size });
      finishSession();
      throw { code: "no-speech", fallbackable: false, httpStatus: res.status, diag };
    }

    const diag = logDiag({ ok: true, transcript: text, latencyMs, httpStatus: res.status, bytes: blob.size });
    finishSession();
    return { transcripts: [text], text, lang: "en", engine: "whisper", diag };
  } catch (err) {
    finishSession();
    throw err;
  }
}

export function stop() {
  if (activeStop) activeStop();
}

export function abort() {
  sessionToken++;
  if (activeAbort) {
    const fn = activeAbort;
    activeAbort = null;
    activeStop = null;
    fn();
  }
  state = "idle";
}
