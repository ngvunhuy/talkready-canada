// App entry: routing, tab bar, practice timer, global listen buttons, service worker.
import { state, save, autoStart, needsMigration, hasActive, activeProfile, isGuest, activeId, profiles } from "./storage.js";
import { practiceClock } from "./practice-clock.js";
import { reconcileStreak, addPracticeSeconds } from "./retention.js";
import { loadPack, keepOffline } from "./content-loader.js";
import { runLesson, LESSON_LOOP } from "./engine/lesson-engine.js";
import { renderStudyScript } from "./engine/steps/dialogue.js";
import { speak, stop as stopSpeech } from "./speech/tts.js";
import { warmPack } from "./speech/audio.js";
import { abort as stopRec } from "./speech/recognition.js";
import { renderOnboarding } from "./ui/onboarding.js";
import { renderHome } from "./ui/home.js";
import { renderLanding } from "./ui/landing.js";
import { renderPacks, renderPack, renderPhrasebook, renderSos, renderSosShow } from "./ui/packs.js";
import { renderReview } from "./ui/review.js";
import { renderMe } from "./ui/me.js";
import { renderHelp } from "./ui/help.js";
import { renderAdmin } from "./ui/admin.js";
import { renderPicker, renderNewProfile, renderPinEntry, renderMigrate, renderEditProfile, renderSetPin, profileAvatar } from "./ui/profiles.js";
import { bi, biVi, button } from "./ui/dom.js";
import { loadCharacters } from "./ui/characters.js";
import { applyConfig, cfg, isSimple, simplePicker, onConfigChange } from "./admin-config.js";
import { isLocked } from "./levels.js";
import { renderPlacement } from "./learning/placement-ui.js";
import { renderDrill } from "./learning/drill.js";
import { renderNumbers } from "./learning/numbers-ui.js";
import { loadExplanations } from "./learning/explanations.js";
import { loadRepairCard, renderRepair } from "./ui/repair-card.js";

const view = document.getElementById("view");
const tabs = document.getElementById("tabs");
const back = document.getElementById("back");
const who = document.getElementById("who");
const guestBar = document.getElementById("guest-bar");
let current = null;

const go = hash => { if (location.hash === hash) route(); else location.hash = hash; };

const ROUTES = [
  [/^#\/home$/, () => renderHome(view, go), "home"],
  [/^#\/about$/, () => renderLanding(view, go), "me", "#/me"],
  [/^#\/packs$/, () => renderPacks(view, go), "packs"],
  [/^#\/map$/, async () => (await import("./ui/map.js")).renderMap(view, go), "packs", "#/packs"], // full mode only: loaded on demand, never in Simple mode
  [/^#\/pack\/([\w-]+)$/, id => renderPack(view, go, id), "packs", "#/packs"],
  [/^#\/phrases\/([\w-]+)$/, id => renderPhrasebook(view, go, id), "packs", id => "#/pack/" + id],
  [/^#\/sos\/([\w-]+)$/, id => renderSos(view, go, id), "packs", id => "#/pack/" + id],
  [/^#\/sos-show(?:\/([\w-]+))?$/, id => renderSosShow(view, go, id), "home", "#/home"],
  [/^#\/repair(?:\/([\w-]+))?$/, () => renderRepair(view), "packs", id => id ? "#/pack/" + id : "#/packs"],
  [/^#\/review$/, () => renderReview(view, go), "review"],
  [/^#\/me$/, () => renderMe(view, go), "me"],
  [/^#\/(?:help|faq)$/, () => renderHelp(view), "me", "#/me"], // #/faq is an alias of Help
  [/^#\/profile\/edit$/, () => renderEditProfile(view, go), "me", "#/me"],
  [/^#\/profile\/pin$/, () => renderSetPin(view, go), "me", "#/profile/edit"],
  [/^#\/admin(?:\/(config|danger))?(?:\/([\w-]+))?$/, (sub, arg) => renderAdmin(view, go, sub, arg), "me", "#/me"],
  [/^#\/placement$/, () => renderPlacement(view, go), null],
  [/^#\/drill(?:\/(\w+))?$/, type => renderDrill(view, go, type || null), "review", "#/review"],
  [/^#\/numbers(?:\/(listen|say))?$/, mode => renderNumbers(view, go, mode || null), "review", mode => (mode ? "#/numbers" : "#/review")],
  [/^#\/script\/([\w-]+)$/, async id => { const p = await loadPack(id); warmPack(p.id); current = renderStudyScript(view, p); }, "packs", id => "#/pack/" + id],
  [/^#\/lesson\/([\w-]+)$/, async id => lesson(id, {}), null],
  [/^#\/roleplay\/([\w-]+)\/([\w-]+)$/, async (id, rp) => lesson(id, { steps: ["roleplay"], roleplayId: rp }, "#/pack/" + id), null],
];

async function lesson(id, opts, exitTo = "#/home") {
  const [pack] = await Promise.all([loadPack(id), loadExplanations(), loadRepairCard().catch(e => console.warn(e))]);
  if (isLocked(pack, cfg("roleplay_cap"))) return go("#/pack/" + id); // the pack page shows why it is locked
  warmPack(pack.id);
  current = runLesson(view, pack, { steps: LESSON_LOOP, ...opts, onExit: () => go(exitTo), onScript: pid => go("#/script/" + pid) });
}

let mapKept = false;
async function route() {
  if (appUpdated) { save(); location.reload(); return; }
  if (current) { current.destroy(); current = null; }
  stopSpeech(); stopRec();
  autoStart();
  let hash = location.hash || "#/";
  if (needsMigration()) hash = "#/migrate";
  else if (!hasActive() && !/^#\/(profiles(\/.*)?|about)$/.test(hash)) hash = "#/profiles";
  else if (hasActive() && hash === "#/migrate") hash = "#/home";
  if (hash === "#/profiles/new" && simplePicker()) hash = "#/profiles"; // Simple picker has no Add profile
  if (/^#\/profile\//.test(hash) && isSimple()) hash = "#/me"; // Simple Me has no Edit profile (PIN, delete)
  if (hash === "#/map" && isSimple()) hash = "#/home"; // the progress map is full mode only
  const picking = /^#\/(profiles(\/.*)?|migrate)$/.test(hash);
  const skipLanding = !!activeProfile() && isSimple(); // Simple mode: a saved profile goes straight to Home, never the landing page
  if (!picking && hasActive()) {
    if (!state.onboarded && !skipLanding && !/^#\/(lesson\/|profile\/|welcome$|about$|placement$)/.test(hash))
      hash = state.learn && state.learn.placementOffered ? "#/start" : "#/placement"; // offer the optional check once
    else if ((state.onboarded || skipLanding) && (hash === "#/" || hash === "#/welcome" || hash === "#/start")) hash = "#/home";
  }
  paused = picking;
  applyConfig(); // the active profile may have changed
  // Full mode: keep the map offline as soon as a learner is active, or on the picker (where an update's reload lands)
  // while any saved profile uses full mode; asked again while offline. Simple mode never downloads it.
  const wantsMap = !picking && hasActive() ? !isSimple() : profiles().some(p => !isSimple(p.id));
  if (!mapKept && wantsMap) { keepOffline("js/ui/map.js"); mapKept = navigator.onLine !== false; }
  updateHeader(picking);

  document.body.classList.remove("in-lesson", "no-tabs");
  window.scrollTo(0, 0);
  try {
    if (picking) {
      document.body.classList.add("no-tabs");
      back.hidden = !hasActive() || hash === "#/migrate";
      back.onclick = () => go(hash === "#/profiles" ? "#/home" : "#/profiles");
      const m = hash.match(/^#\/profiles\/pin\/([\w-]+)$/);
      if (m) return renderPinEntry(view, go, m[1]);
      if (hash === "#/profiles/new") return renderNewProfile(view, go);
      if (hash === "#/migrate") return renderMigrate(view, go);
      return renderPicker(view, go);
    }
    if (hash === "#/start") {
      document.body.classList.add("no-tabs");
      back.hidden = true;
      return await renderLanding(view, go);
    }
    if (hash === "#/welcome") {
      document.body.classList.add("no-tabs");
      back.hidden = true;
      return await renderOnboarding(view, go);
    }
    for (const [re, fn, tab, backTo] of ROUTES) {
      const m = hash.match(re);
      if (!m) continue;
      if (!tab) document.body.classList.add("in-lesson");
      const onTab = tab === "review" && isSimple() ? "home" : tab; // Simple mode hides the Review tab; Review opens from Today
      tabs.querySelectorAll("a").forEach(a => a.classList.toggle("on", a.dataset.tab === onTab));
      back.hidden = !backTo;
      if (backTo) back.onclick = () => go(typeof backTo === "function" ? backTo(m[1]) : backTo);
      return await fn(...m.slice(1));
    }
    go("#/home");
  } catch (e) {
    console.error(e);
    view.innerHTML = '<div class="screen center-screen"><h2>' + bi("Something went wrong", "Đã có lỗi xảy ra") + "</h2>" +
      '<p class="muted">' + String(e.message || e) + "</p>" + button({ en: "Home", vi: "Trang chính", kind: "primary", id: "err-home" }) + "</div>";
    view.querySelector("#err-home").onclick = () => go("#/home");
  }
}

// Header: who is learning (tap to switch user) and the guest-mode notice.
function updateHeader(picking) {
  const p = activeProfile();
  who.hidden = picking || !hasActive();
  who.innerHTML = (p ? profileAvatar(p, "sm") : '<span class="pav sm guest-ico" aria-hidden="true">👤</span>') +
    '<span class="who-txt">' + bi("Switch", "Đổi") + "</span>";
  who.setAttribute("aria-label", "Switch user / Đổi người dùng" + (p ? " (" + p.name + ")" : ""));
  guestBar.hidden = !isGuest();
  guestBar.innerHTML = bi("Guest mode: progress is not saved.", "Chế độ khách: tiến độ không được lưu.");
  updateTabs();
}
function updateTabs() {
  const label = isSimple() ? biVi : bi;
  tabs.querySelectorAll("a").forEach(a => { a.querySelector(".tab-txt").innerHTML = label(TAB_LABELS[a.dataset.tab]); });
}
onConfigChange(updateTabs);
const TAB_LABELS = { home: { en: "Today", vi: "Hôm nay" }, packs: { en: "Situations", vi: "Tình huống" },
  review: { en: "Review", vi: "Ôn tập" }, me: { en: "Me", vi: "Tôi" } };
who.onclick = () => go("#/profiles");

// Any element with data-say speaks its text (1x or 0.75x).
document.addEventListener("click", e => {
  const b = e.target.closest("[data-say]");
  if (!b) return;
  speak(b.dataset.say, { rate: +b.dataset.rate || cfg("tts_rate_default"), who: b.dataset.who || "you",
    line: b.dataset.ref ? { pack: b.dataset.pack, ref: b.dataset.ref } : null });
});

// Reduced / minimal Vietnamese support: translations start hidden; tap the card to show them.
document.addEventListener("click", e => {
  if (!document.documentElement.classList.contains("vi-fade")) return;
  const c = e.target.closest(".phrase, .bubble, .note");
  if (c && !e.target.closest(".listen-row, .bubble.read")) c.classList.toggle("vi-open"); // read-only lines always show it
});

// Practice timer: counts active, visible time with recent interaction (no idle counting).
let paused = false;
const clock = practiceClock({ who: activeId, where: () => location.hash, visible: () => document.visibilityState === "visible", add: addPracticeSeconds });
["pointerdown", "keydown", "touchstart"].forEach(ev => document.addEventListener(ev, clock.touch, { passive: true }));
setInterval(() => {
  if (document.visibilityState !== "visible" || !(state.onboarded || (activeProfile() && isSimple())) || paused) return;
  if (clock.tick(5)) toast(bi("Daily goal done! 🎉", "Đã xong mục tiêu hôm nay!"));
}, 5000);

function toast(markup) {
  const t = document.createElement("div");
  t.className = "toast";
  t.innerHTML = markup;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

reconcileStreak();
window.addEventListener("hashchange", route);
loadCharacters().finally(route);

// When an updated service worker takes over, reload on the next screen change so new code runs
// before the next lesson (the old page keeps running the cached code until then).
let appUpdated = false;
if (location.search) history.replaceState(null, "", location.pathname + location.hash);
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController) appUpdated = true; });
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(err => console.warn("SW failed", err)));
}
