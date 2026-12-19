// Hero bands: Home (Mai greets the learner by name, names the next step, one Continue button)
// and situation pages (character in the setting + a one-line story hook). Presentation only: reads state, writes nothing.
import { state, activeProfile, isGuest } from "../storage.js";
import { today, addDays, daysBetween } from "../date.js";
import { esc, bi, biVi } from "./dom.js";
import { guideId } from "./characters.js";
import { sceneHTML } from "./scenes.js";

let GREET = null;
export async function loadGreetings() {
  if (GREET) return GREET;
  try {
    const res = await fetch("packs/greetings.json", { cache: "no-cache" });
    if (res.ok) GREET = await res.json();
  } catch (e) { console.warn("greetings unavailable", e); }
  return GREET;
}

export const MILESTONES = [7, 14, 30];
export const timeOfDay = hour => (hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 17 ? "day" : "evening");
export const fillName = (text, name) => String(text).replace(/\{\{learnerName\}\}/g, name);

const activeDay = r => !!r && (r.goalMet || r.active || r.lessons > 0 || r.reviews > 0 || r.sec > 0);

// first | comeback | milestone | daily, from saved progress only.
export function greetingState(s = state, t = today()) {
  const before = Object.keys(s.days || {}).filter(k => k < t && activeDay(s.days[k])).sort();
  const lessons = Object.values(s.packs || {}).some(p => p && p.lessons > 0);
  if (!before.length && !lessons) return "first";
  const last = before[before.length - 1];
  const todayActive = activeDay(s.days[t]) && (s.days[t].lessons > 0 || s.days[t].reviews > 0 || s.days[t].active);
  if (last && daysBetween(last, t) >= 3 && !todayActive) return "comeback";
  if (s.streak && MILESTONES.includes(s.streak.count) && s.streak.last === t) return "milestone";
  return "daily";
}

// The greeting line { en, vi, state } for this learner, or null when greetings.json is unavailable.
export function greetingLine({ s = state, t = today(), hour = new Date().getHours(), name, data = GREET } = {}) {
  if (!data) return null;
  const st = greetingState(s, t);
  const slot = timeOfDay(hour);
  const pickFrom = v => { const a = [].concat(v || []); return a.length ? a[daysBetween("2020-01-01", t) % a.length] : null; };
  const line = st === "milestone" ? pickFrom(data.milestones && data.milestones[s.streak.count])
    : pickFrom(data[st] && data[st][slot]) || pickFrom(data.daily && data.daily[slot]);
  if (!line) return null;
  const nm = name || {};
  return { state: st, en: fillName(line.en, nm.en || data.nameFallback.en), vi: fillName(line.vi, nm.vi || data.nameFallback.vi) };
}

const learnerName = () => {
  if (isGuest()) return { en: "Guest", vi: "Khách" };
  const p = activeProfile();
  return p ? { en: p.name, vi: p.name } : null;
};

// Home hero: café scene with Mai, her greeting, "Today: <next situation>" and the one Continue button.
export function homeHero(next, buttonHTML, { simple = false, extra = "" } = {}) {
  const g = greetingLine({ name: learnerName() });
  const label = simple ? biVi : bi;
  const say = g ? label(g.en, g.vi) : label("Hi! Ready for today's practice?", "Chào bạn! Sẵn sàng luyện tập hôm nay chưa?");
  return '<section class="hero-band home-hero" id="home-hero"' + (g ? ' data-greet="' + g.state + '"' : "") + ">" +
    sceneHTML("cafe", guideId(), g && g.state === "milestone" ? "happy" : "greeting", { cls: "compact" }) +
    '<div class="char-say hero-say" id="home-greet">' + say + "</div>" +
    (next ? '<p class="hb-next" id="home-next">' + label("Today: " + next.title.en, "Hôm nay: " + next.title.vi) + "</p>" : "") +
    buttonHTML + extra + "</section>"; // comeback / weekly letter cards sit under Continue so it stays the first action
}

// Situation page hero header; null when the pack has no `hero` (the page keeps its plain header).
export function packHero(p) {
  const h = p.hero;
  if (!h || !h.hookVi) return null;
  const who = h.character || (p.dialogue && p.dialogue.character);
  return '<section class="hero-band pack-hero-band" id="pk-hero">' + sceneHTML(h.scene, who, "greeting", { cls: "compact" }) +
    "<h1>" + bi(p.title) + "</h1>" +
    '<p class="char-say hero-say hook" id="pk-hook">' + bi(h.hookEn, h.hookVi) + "</p></section>";
}
