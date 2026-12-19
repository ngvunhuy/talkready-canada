// Practice minutes. Time counts only while an exercise screen is open (lesson, role-play, drill, numbers drill, review, placement),
// the page is visible, and the learner acted on an exercise screen in the last IDLE_MS – and only for the profile
// that acted. Taps on Today, Me, the profile picker, etc. never count, and switching profiles stops the clock.
import { state } from "./storage.js";
import { isSimple } from "./admin-config.js";

export const IDLE_MS = 90000;
export const EXERCISE = /^#\/(lesson|roleplay|drill|numbers|review|placement)\b/;

// who(): active profile id or null; where(): current hash; visible(): bool; add(sec): adds to the active profile.
export function practiceClock({ who, where, visible, add, now = Date.now }) {
  let last = null; // { who, t } of the last input on an exercise screen
  return {
    touch() { last = EXERCISE.test(where()) && who() ? { who: who(), t: now() } : null; },
    // Adds sec when the learner is practising; returns add()'s result, or null when nothing was counted.
    tick(sec) {
      if (!last || !visible() || !EXERCISE.test(where()) || last.who !== who() || now() - last.t > IDLE_MS) return null;
      return add(sec);
    },
  };
}

// The timer gate: practice counts once first-run setup is done or placement was skipped, or from the first screen in Simple mode (a profile or Guest alike).
export const practiceCounts = () => !!(state.onboarded || isSimple() || (state.learn && state.learn.placementOffered));
// One timer tick through the gate: what the app's 5-second interval runs.
export const practiceTick = (clock, sec) => (practiceCounts() ? clock.tick(sec) : null);
