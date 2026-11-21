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
  if (repairStreak()) save();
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

const isActiveDay = r => !!r && (r.goalMet || r.active || r.lessons > 0 || r.reviews > 0);

// Brings the streak up to date with the saved day records. Also repairs progress saved
// by older builds, where a finished lesson or review did not count as an active day.
export function repairStreak() {
  const s = state.streak;
  const t = today();
  const end = [t, addDays(t, -1)].find(k => isActiveDay(state.days[k]));
  if (!end || (s.last && s.last >= end)) return false;
  let add = 0, joined = false, k = end;
  for (let i = 0; i < 1000; i++, k = addDays(k, -1)) {
    if (k === s.last) { joined = true; break; }
    if (isActiveDay(state.days[k])) { state.days[k].active = true; add++; }
    else if (!s.frozen.includes(k)) break;
  }
  const base = joined ? s.count : 0;
  for (let c = base + 1; c <= base + add; c++) if (c % FREEZE_EVERY === 0 && s.freezes < MAX_FREEZES) s.freezes++;
  s.count = base + add;
  s.last = end;
  s.best = Math.max(s.best, s.count);
  return true;
}

// Marks today as an active streak day. Any finished lesson or review counts, as does meeting the goal.
function completeDay() {
  todayRecord().active = true;
  repairStreak();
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
  if (isActiveDay(r)) return "done";
  if (state.streak.frozen.includes(key)) return "frozen";
  if (r && r.sec > 0) return "partial";
  return "none";
}
