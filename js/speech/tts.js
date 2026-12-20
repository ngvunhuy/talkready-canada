// Text-to-speech adapter (Web Speech API speechSynthesis). No network, no keys.
// Voices are ranked by quality tier first (A: enhanced/premium/neural, B: plain, C: compact), region second
// (en-CA, en-US, en-GB, other English). Every character in packs/characters.json gets a cast voice + pitch/rate.
import { cfg, onConfigChange } from "../admin-config.js";
import { hasLine, playLine, stopAudio, loadManifest, primeAudio, playing, afterLine, audioElement } from "./audio.js";
import { stopPlayback } from "./recorder.js";
const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
const listeners = new Set();
const voiceListeners = new Set();
let ranked = [];
let cast = { you: null, other: null, chars: {} };
let castData = { order: [], profiles: {} };
let ttsToken = 0;
let currentPlayback = null;
let audioReleasedAt = 0;
let audioCleanlyReleased = false;
let prepToken = 0;

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
}

export const supported = !!(synth && typeof SpeechSynthesisUtterance !== "undefined");

const TIER_A = /enhanced|premium|natural|neural|siri|google/i;
const TIER_C = /compact|eloquence/i;
// macOS / iOS novelty voices: used only when nothing else exists.
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|pipe organ)\b/i;
const FEMALE = /\b(female|samantha|ava|zoe|karen|moira|fiona|tessa|allison|susan|catherine|nicky|victoria|kate|serena|veena|amelie|joelle|evan?gelina|emma|olivia|jenny|aria|clara|libby|sonia|natasha|michelle|sara|siri female)\b/i;
const MALE = /\b(male|daniel|alex|tom|fred|aaron|gordon|arthur|david|oliver|rishi|lee|mark|guy|ryan|liam|thomas|james|eric|siri male)\b/i;

const norm = l => String(l || "").replace("_", "-").toLowerCase();
const isEnglish = v => /^en([-_]|$)/i.test(v.lang || "");
const label = v => (v.name || "") + " " + (v.voiceURI || "");

// 0 = A (best), 1 = B, 2 = C (compact/robotic), 3 = novelty.
export function voiceTier(v) {
  const s = label(v);
  if (NOVELTY.test(v.name || "")) return 3;
  if (TIER_C.test(s)) return 2;
  if (TIER_A.test(s)) return 0;
  return 1;
}
const regionRank = v => { const l = norm(v.lang); return l === "en-ca" ? 0 : l === "en-us" ? 1 : l === "en-gb" ? 2 : 3; };
export function voiceGender(v) {
  const n = (v.name || "").replace(/\(.*?\)/g, " ");
  if (/\bfemale\b/i.test(n)) return "female";
  if (/\bmale\b/i.test(n)) return "male";
  const f = FEMALE.test(n), m = MALE.test(n);
  return f && !m ? "female" : m && !f ? "male" : null;
}
const score = v => voiceTier(v) * 10 + regionRank(v) + (v.localService ? 0 : 0.5);

// English voices, best first. Stable for equal scores (keeps the device's order).
export function rankVoices(list) {
  return list.filter(isEnglish).map((v, i) => ({ v, i, s: score(v) })).sort((a, b) => a.s - b.s || a.i - b.i).map(x => x.v);
}

const findVoice = (list, name) => name ? list.find(v => v.voiceURI === name) || list.find(v => v.name === name) || null : null;
const DEF = { pitch: 1, rate: 1, prefer: ["any"], voiceName: "" };
const profileOf = c => Object.assign({}, DEF, (c && c.voice) || {});

// Deterministic casting. order = character ids in cast order; profiles = id -> { pitch, rate, prefer, voiceName }.
export function buildCast(list, { order = [], profiles = {}, narrator = "" } = {}) {
  const all = rankVoices(list);
  const real = all.filter(v => voiceTier(v) < 3);
  const pool0 = real.length ? real : all;
  const you = findVoice(all, narrator) || pool0[0] || null;
  // Distinct voices for characters: A/B voices other than the narrator (compact ones only if the narrator is compact too).
  const maxTier = you && voiceTier(you) >= 2 ? 2 : 1;
  const pool = pool0.filter(v => v !== you && voiceTier(v) <= maxTier);
  const uses = new Map(pool.map(v => [v, 0]));
  const pick = prefer => {
    if (!pool.length) return you;
    const want = (prefer || []).find(g => g === "female" || g === "male") || null;
    // A voice known to be the other gender is avoided while any other voice is left (a nurse never gets "Daniel");
    // otherwise unused voices first. Unknown gender counts as neutral.
    const g = v => { const x = want && voiceGender(v); return !x ? 1 : x === want ? 0 : 2; };
    const best = pool.map((v, i) => ({ v, k: [g(v) === 2 ? 1 : 0, uses.get(v), voiceTier(v), g(v), i] }))
      .sort((a, b) => { for (let j = 0; j < a.k.length; j++) if (a.k[j] !== b.k[j]) return a.k[j] - b.k[j]; return 0; })[0].v;
    uses.set(best, uses.get(best) + 1);
    return best;
  };
  const chars = {};
  for (const id of order) {
    const p = profileOf({ voice: profiles[id] });
    const own = findVoice(all, p.voiceName);
    const voice = own || pick(p.prefer);
    let { pitch, rate } = p;
    // Sharing the narrator's voice: keep an audible difference (pitch >= 0.08 or rate >= 0.05).
    if (voice === you && Math.abs(pitch - 1) < 0.08 && Math.abs(rate - 1) < 0.05) pitch = (p.prefer || []).includes("male") ? 0.9 : 1.1;
    chars[id] = { voice, pitch: +pitch.toFixed(2), rate: +rate.toFixed(2) };
  }
  const otherVoice = pool[0] || you;
  return { you: { voice: you, pitch: 1, rate: 1 }, other: { voice: otherVoice, pitch: otherVoice === you ? 1.2 : 1, rate: 1 }, chars };
}

function recast() {
  if (!supported) return;
  ranked = rankVoices(synth.getVoices());
  let narrator = "";
  try { narrator = cfg("tts_voice"); } catch (e) { narrator = ""; }
  cast = buildCast(ranked, { order: castData.order, profiles: castData.profiles, narrator });
  voiceListeners.forEach(fn => fn());
}

// Called once packs/characters.json is loaded (js/ui/characters.js).
export function setCast(data) {
  const chars = (data && data.characters) || {};
  const extra = (data && data.extraVoices) || {};
  const order = Object.keys(chars).concat(Object.keys(extra).filter(id => !chars[id]));
  const profiles = {};
  for (const id of order) profiles[id] = (chars[id] && chars[id].voice) || (extra[id] && extra[id].voice) || extra[id] || {};
  castData = { order, profiles };
  recast();
}

if (supported) {
  recast();
  synth.addEventListener ? synth.addEventListener("voiceschanged", recast) : (synth.onvoiceschanged = recast);
  onConfigChange(recast);
}

// English device voices, best first: [{ name, lang, tier }] (admin voice picker).
export const englishVoices = () => ranked.map(v => ({ name: v.name, lang: v.lang, id: v.voiceURI || v.name, tier: "ABCD"[voiceTier(v)] }));
export const onVoices = fn => voiceListeners.add(fn);
// Resolved casting: [{ id, voice, lang, pitch, rate }] for "you", "other" and every character.
export function castTable() {
  const row = (id, c) => ({ id, voice: c && c.voice ? c.voice.name : "(browser default)", lang: c && c.voice ? c.voice.lang : "en-CA", pitch: c ? c.pitch : 1, rate: c ? c.rate : 1 });
  return [row("you", cast.you), row("other", cast.other)].concat(Object.entries(cast.chars).map(([id, c]) => row(id, c)));
}
const castFor = who => (who === "you" || !who ? cast.you : who === "other" ? cast.other : cast.chars[who] || cast.other) || cast.you;

export function cleanForSpeech(text) {
  return String(text).replace(/\s\/\s/g, ". ").replace(/\s[-–]\s/g, ", ").replace(/…/g, ", ").replace(/[“”"]/g, "");
}

export function onSpeak(fn) { listeners.add(fn); }

// who: "you" | "other" | a characters.json id. Returns a promise that resolves when speech ends (or fails).
// line: { pack, ref } of a pre-recorded file (js/speech/audio.js); played first, system TTS is the fallback.
export function speak(text, opts = {}) {
  const { rate = cfg("tts_rate_default"), line = null } = opts;
  audioCleanlyReleased = false;
  prepToken++;
  let p;
  if (line && hasLine(line)) {
    listeners.forEach(fn => fn());
    if (supported) synth.cancel();
    p = playLine(line, rate).then(ok => (ok === null ? speakTTS(text, opts, false) : ok));
  } else {
    stopAudio();
    p = speakTTS(text, opts);
  }
  const tracked = p.finally(() => { if (currentPlayback === tracked) currentPlayback = null; });
  currentPlayback = tracked;
  return tracked;
}

function speakTTS(text, { rate = cfg("tts_rate_default"), who = "you", voiceName = "", fallback = null } = {}, notify = true) {
  if (notify) listeners.forEach(fn => fn());
  if (!supported) return Promise.resolve(false);
  const my = ++ttsToken;
  synth.cancel();
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(cleanForSpeech(text));
    const c = castFor(who);
    const v = fallback || findVoice(ranked, voiceName) || (c && c.voice);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-CA";
    u.rate = rate * 0.95 * (voiceName ? 1 : (c ? c.rate : 1));
    u.pitch = voiceName ? 1 : (c ? c.pitch : 1);
    let done = false;
    const finish = ok => { if (!done) { done = true; resolve(ok); } };
    u.onend = () => finish(true);
    // A network voice (e.g. Google, offline) can fail: retry once on the best on-device voice, same pitch/rate.
    const local = v && !v.localService && !fallback ? ranked.find(x => x.localService) : null;
    u.onerror = e => {
      if (my === ttsToken && local && !done && !/interrupted|canceled/.test((e && e.error) || "")) { done = true; resolve(speakTTS(text, { rate, who, voiceName, fallback: local }, false)); }
      else finish(false);
    };
    // Safety net: some mobile browsers never fire onend.
    setTimeout(() => finish(true), 1500 + text.length * 120 / (rate * (c ? c.rate : 1)));
    synth.speak(u);
  });
}
// Call inside a tap (the scene card's start button): unlocks the shared audio element and, on iOS, speech synthesis,
// so the dialogue can auto-play right after the tap.
export function unlockAudio() {
  audioCleanlyReleased = false;
  primeAudio();
  if (!supported) return;
  const u = new SpeechSynthesisUtterance("");
  u.volume = 0;
  synth.speak(u);
}
// Pre-flight: can any of these lines actually be heard (a recording, or a system voice)? speak()'s result can't tell:
// its safety-net timer resolves true when a silent utterance never fires onend.
export async function canHear(lines = []) {
  await loadManifest();
  if (lines.some(l => l && hasLine(l))) return true;
  if (!supported) return false;
  if (!synth.getVoices().length) await new Promise(r => {
    const t = setTimeout(r, 1500);
    if (synth.addEventListener) synth.addEventListener("voiceschanged", () => { clearTimeout(t); r(); }, { once: true });
  });
  return synth.getVoices().length > 0;
}
export function stop() { ttsToken++; prepToken++; currentPlayback = null; stopAudio(); stopPlayback(); if (supported) synth.cancel(); }
// Before the microphone opens: wait for any active model playback to finish cleanly (real ended / TTS onend)
// so the model word is never truncated, then release the audio session and settle (700ms on iOS, 300ms elsewhere).
export const release = { settleMs: isIOS() ? 700 : 300, iosSettleMs: 700, otherSettleMs: 300, maxMs: 800, playbackMaxMs: 15000 };
const isPlaybackBusy = () => !!currentPlayback || playing() || (supported && (synth.speaking || synth.pending));
const hasAudioSrc = () => { const a = audioElement(); return !!(a && a.getAttribute && a.getAttribute("src")); };
// True when playback has already ended, the shared audio element has been cleared, and the settle window elapsed.
// Lets tap handlers start recognition synchronously without an extra await when the learner taps after the model finishes.
export function isAudioReadyForMic() {
  return !isPlaybackBusy() && !hasAudioSrc() && audioCleanlyReleased && (performance.now() - audioReleasedAt >= release.settleMs);
}
// Proactively release the shared audio element once any active model playback finishes, before the user taps the mic.
export function prepareAudioForMic() {
  const my = ++prepToken;
  const finishPrep = () => {
    if (my !== prepToken || isPlaybackBusy()) return;
    stopAudio();
    stopPlayback();
    audioReleasedAt = performance.now();
    audioCleanlyReleased = true;
  };
  if (currentPlayback) {
    currentPlayback.finally(finishPrep);
  } else if (playing()) {
    afterLine(finishPrep);
  } else if (hasAudioSrc()) {
    finishPrep();
  }
}
export async function releaseAudio({ waitForPlayback = true } = {}) {
  if (isAudioReadyForMic()) return;
  if (waitForPlayback) {
    if (currentPlayback) {
      await Promise.race([currentPlayback, new Promise(r => setTimeout(r, release.playbackMaxMs))]);
    } else if (playing()) {
      await new Promise(r => {
        const t = setTimeout(r, release.playbackMaxMs);
        afterLine(() => { clearTimeout(t); r(); });
      });
    }
  }
  if (!isPlaybackBusy() && !hasAudioSrc() && audioCleanlyReleased) {
    const rem = release.settleMs - (performance.now() - audioReleasedAt);
    if (rem > 0) await new Promise(r => setTimeout(r, rem));
    return;
  }
  stop();
  const busy = () => playing() || (supported && (synth.speaking || synth.pending));
  for (let t = 0; busy() && t < release.maxMs; t += 50) await new Promise(r => setTimeout(r, 50));
  audioReleasedAt = performance.now();
  audioCleanlyReleased = true;
  if (release.settleMs) await new Promise(r => setTimeout(r, release.settleMs));
}
