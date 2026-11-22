// Text-to-speech adapter (Web Speech API speechSynthesis). No network, no keys.
import { cfg } from "../admin-config.js";
const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
let voices = { you: null, other: null };
let listeners = new Set();

export const supported = !!(synth && typeof SpeechSynthesisUtterance !== "undefined");

function pickVoices() {
  if (!supported) return;
  const all = synth.getVoices().filter(v => /^en[-_]/i.test(v.lang) || v.lang === "en");
  const rank = v => {
    const l = v.lang.replace("_", "-").toLowerCase();
    let s = l === "en-ca" ? 0 : l === "en-us" ? 1 : l === "en-gb" ? 2 : 3;
    if (v.localService) s -= 0.5;
    if (/google|natural|enhanced|premium|samantha|siri/i.test(v.name)) s -= 0.3;
    return s;
  };
  all.sort((a, b) => rank(a) - rank(b));
  voices.you = all[0] || null;
  voices.other = all.find(v => v !== all[0] && v.lang.slice(0, 5) === (all[0] && all[0].lang.slice(0, 5))) || all[1] || all[0] || null;
}
if (supported) {
  pickVoices();
  synth.addEventListener ? synth.addEventListener("voiceschanged", pickVoices) : (synth.onvoiceschanged = pickVoices);
}

export function cleanForSpeech(text) {
  return String(text).replace(/\s\/\s/g, ". ").replace(/\s[-–]\s/g, ", ").replace(/…/g, ", ").replace(/[“”"]/g, "");
}

export function onSpeak(fn) { listeners.add(fn); }

// Returns a promise that resolves when speech ends (or fails).
export function speak(text, { rate = cfg("tts_rate_default"), who = "you" } = {}) {
  listeners.forEach(fn => fn());
  if (!supported) return Promise.resolve(false);
  synth.cancel();
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(cleanForSpeech(text));
    const v = voices[who] || voices.you;
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "en-CA";
    u.rate = rate * 0.95;
    u.pitch = who === "other" && voices.other === voices.you ? 1.2 : 1;
    let done = false;
    const finish = ok => { if (!done) { done = true; resolve(ok); } };
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    // Safety net: some mobile browsers never fire onend.
    setTimeout(() => finish(true), 1500 + text.length * 120 / rate);
    synth.speak(u);
  });
}

export function stop() { if (supported) synth.cancel(); }
