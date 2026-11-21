// Daily goal (active practice minutes) and streak with freeze days.
// No hearts, no leagues, no notifications.
import { state, save, saveSoon } from "./storage.js";
import { today, addDays, daysBetween } from "./date.js";

const MAX_FREEZES = 2;
const FREEZE_EVERY = 7; // earn one freeze for every 7-day streak

export function todayRecord() {
  const k = today();
  if (!state.days[k]) state.days[k] = { sec: 0, goalMet: false, lessons: 0, reviews: 0 };
  return state.days[k];
}

export function goalSeconds() { return state.settings.goalMin * 60; }

export function goalProgress() {
  return Math.min(1, todayRecord().sec / goalSeconds());
}

// Called on app start: spend freezes on missed days, or reset the streak.
export function reconcileStreak() {
  const s = state.streak;
  if (!s.last) return;
  const missed = daysBetween(s.last, today()) - 1;
  if (missed <= 0) return;
  if (s.freezes >= missed) {
    for (let i = 1; i <= missed; i++) s.frozen.push(addDays(s.last, i));
    s.freezes -= missed;
    s.last = addDays(today(), -1);
  } else {
    s.count = 0;
    s.last = null;
  }
  s.frozen = s.frozen.slice(-30);
  save();
}

// Marks today as an active streak day. Any finished lesson or review counts, as does meeting the goal.
function completeDay() {
  const s = state.streak;
  const t = today();
  todayRecord().active = true;
  if (s.last === t) return;
  s.count = s.last === addDays(t, -1) ? s.count + 1 : 1;
  s.last = t;
  s.best = Math.max(s.best, s.count);
  if (s.count % FREEZE_EVERY === 0 && s.freezes < MAX_FREEZES) s.freezes++;
}

export function addPracticeSeconds(n) {
  const r = todayRecord();
  r.sec += n;
  if (!r.goalMet && r.sec >= goalSeconds()) {
    r.goalMet = true;
    completeDay();
    save();
    return true;
  }
  saveSoon();
  return false;
}

// Re-check after the learner lowers the goal.
export function recheckGoal() {
  const r = todayRecord();
  if (!r.goalMet && r.sec >= goalSeconds()) { r.goalMet = true; completeDay(); }
  save();
}

export function countLesson() { todayRecord().lessons++; completeDay(); save(); }
export function countReview() { todayRecord().reviews++; completeDay(); save(); }

// One rounding rule for every minutes display, so today and all-time totals agree.
export const toMinutes = sec => Math.floor(sec / 60);
export function totalPracticeSeconds() {
  return Object.values(state.days).reduce((n, d) => n + (d.sec || 0), 0);
}

export function dayStatus(key) {
  const r = state.days[key];
  if (r && (r.goalMet || r.active)) return "done";
  if (state.streak.frozen.includes(key)) return "frozen";
  if (r && r.sec > 0) return "partial";
  return "none";
}
