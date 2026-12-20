// D-09 sound effects: exactly three small WebAudio cues, synthesised (no audio files).
// Behind the admin flag sound_fx (default OFF). There is no "wrong answer" sound.
// Never plays during listening steps, while the app or a recording is playing audio, or while the tab is hidden.
import { cfg } from "../admin-config.js";
import { state } from "../storage.js";
import { STEPS } from "../engine/steps/index.js";
import { playing, afterLine } from "../speech/audio.js";

// [frequency Hz, start s, length s]
const TONES = {
  success: [[659.25, 0, .12], [880, .08, .18]],
  completion: [[523.25, 0, .16], [659.25, .12, .16], [783.99, .24, .32]],
  attention: [[587.33, 0, .26]],
};
export const SOUNDS = Object.keys(TONES);
export const played = []; // kinds actually played this page load (read by tests)

export function listening() {
  const name = document.getElementById("lesson-step");
  const listenTitles = [STEPS.dialogue.title.en, STEPS.listenPick.title.en];
  if (name && listenTitles.some(t => name.textContent.includes(t))) return true;
  if (document.querySelector("#view .options, #view .play-big, #view #lp-play")) return true; // listen-and-pick in lessons, drills, numbers, placement
  const synth = window.speechSynthesis;
  return playing() || !!(synth && synth.speaking) || Array.from(document.querySelectorAll("audio")).some(a => !a.paused);
}

// For a cue tied to an element (the mic appears while the other speaker is still talking): wait until quiet.
// A pre-recorded line: wait for its end event (its length is not bounded by the retries). System speech: poll.
export function playWhenQuiet(kind, el, tries = 25) {
  if (!cfg("sound_fx") || !el.isConnected) return;
  if (playing()) { afterLine(() => setTimeout(() => playWhenQuiet(kind, el, tries), 250)); return; }
  if (listening() || document.hidden) { if (tries > 0) setTimeout(() => playWhenQuiet(kind, el, tries - 1), 400); return; }
  play(kind);
}

let ctx = null, meter = null, last = Promise.resolve(false);
// Tests: the audio context, an analyser on the output, and the promise of the latest cue (true once its tones started).
export const audioContext = () => ctx;
export const output = () => meter;
export const lastCue = () => last;

// Returns true when the cue is accepted. It is recorded in `played` only once the audio context is running
// and the tones have started (a suspended context is resumed first), so `played` means actually played.
export function play(kind) {
  if (!TONES[kind] || !cfg("sound_fx") || document.hidden || listening()) return false;
  if (kind === "success" && Date.now() - lastTingAt < 600) return false;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try {
    ctx = ctx || new AC();
    if (!meter) { meter = ctx.createAnalyser(); meter.connect(ctx.destination); }
  } catch (e) { return false; }
  last = (ctx.state === "running" ? Promise.resolve() : ctx.resume()).then(() => {
    if (ctx.state !== "running") return false;
    const t0 = ctx.currentTime + 0.01;
    for (const [f, at, len] of TONES[kind]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.linearRampToValueAtTime(0.08, t0 + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(meter);
      o.start(t0 + at);
      o.stop(t0 + at + len + 0.02);
    }
    played.push(kind);
    return true;
  }).catch(() => false);
  return true;
}

// Gentle "Ting" pass chime (on by default; mute toggle in Me). Never plays on wrong answers.
export const tingPlayed = [];
let lastTingPromise = Promise.resolve(false), lastTingAt = 0;
export const lastTing = () => lastTingPromise;
export const tingEnabled = () => !(state && state.settings && state.settings.ting === false);

function ensureSfxContext() {
  const AC = typeof window !== "undefined" && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  try {
    if (!ctx || ctx.state === "closed" || !(ctx instanceof AC)) {
      ctx = new AC();
      meter = ctx.createAnalyser();
      meter.connect(ctx.destination);
    } else if (!meter) { meter = ctx.createAnalyser(); meter.connect(ctx.destination); }
    return ctx;
  } catch (e) { return null; }
}

export function unlockTing() {
  if (!tingEnabled()) return;
  const c = ensureSfxContext();
  if (c && c.state !== "running" && c.resume) { try { c.resume().catch(() => {}); } catch (e) {} }
}

export function playTing() {
  if (!tingEnabled() || (typeof document !== "undefined" && document.hidden)) {
    lastTingPromise = Promise.resolve(false);
    return false;
  }
  const c = ensureSfxContext();
  if (!c) { lastTingPromise = Promise.resolve(false); return false; }
  const ready = c.state === "running" ? Promise.resolve()
    : (c.resume ? Promise.race([c.resume().catch(() => {}), new Promise(r => setTimeout(r, 200))]) : Promise.resolve());
  lastTingPromise = ready.then(() => {
    if (!tingEnabled() || c.state !== "running") return false;
    const t0 = c.currentTime + 0.008;
    for (const [f, pk, dur] of [[1046.5, 0.065, 0.26], [2093.0, 0.025, 0.18]]) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(pk, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(meter);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
    lastTingAt = Date.now();
    tingPlayed.push("ting");
    return true;
  }).catch(() => false);
  return true;
}
