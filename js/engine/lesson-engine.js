// Generic lesson engine: runs the fixed lesson loop for ANY content pack.
// Contains zero pack-specific code; every step reads only pack data.
import { STEPS } from "./steps/index.js";
import { state, save, getLessonResume, setLessonResume, clearLessonResume } from "../storage.js";
import * as srs from "../srs.js";
import { countLesson } from "../retention.js";
import { stop as stopSpeech, unlockAudio } from "../speech/tts.js";
import { loadManifest } from "../speech/audio.js";
import { abort as stopRec } from "../speech/recognition.js";
import { abort as stopWhisper, warmEndpoint as warmTranscribe } from "../speech/whisper.js";
import { esc, bi, button, phraseCard } from "../ui/dom.js";
import { cfg, isSimple } from "../admin-config.js";
import { today, addDays } from "../date.js";
import { avatar, guideId, getCharacter } from "../ui/characters.js";
import { getRepairCard, repairCardHTML } from "../ui/repair-card.js";
import { missionFor, missionCardHTML, wireMissions, rpEarned } from "../learning/real-world.js";
import { nextRoleplay, rpLevel } from "./roleplay-level.js";
import { sceneCardHTML } from "./scene-card.js";
import { unaided, nextTaskSeq } from "../learning/tracks.js";
import { wordsOf, wordId } from "./steps/dialogue.js";

// Visual register per step (styling only): listening is quiet, speaking is character-forward, building is a table-top.
const REGISTER = { words: "listen", pattern: "listen", dialogue: "listen", listenPick: "listen", chunks: "speak", shadow: "speak", speechCheck: "speak", roleplay: "speak", wordOrder: "build", sos: "calm" };
export const LESSON_LOOP = ["dialogue", "chunks", "listenPick", "wordOrder", "shadow", "speechCheck", "roleplay", "sos"];
export function lessonSteps(pack, base = LESSON_LOOP) {
  const full = base.length > 1 && base[0] === "dialogue";
  if (full && pack && pack.stage === "A") {
    return (wordsOf(pack).length ? ["words"] : []).concat(pack.patternCard ? ["pattern"] : [], ["chunks", "listenPick"]);
  }
  return (full && wordsOf(pack).length ? ["words"] : []).concat(base);
}

export function packProgress(packId) {
  if (!state.packs[packId]) state.packs[packId] = { lessons: 0, roleplays: [], last: null };
  return state.packs[packId];
}

// opts: { steps?: string[], roleplayId?: string, onExit(), mode?: "lesson"|"roleplay" }
export function runLesson(root, pack, opts = {}) {
  // Preconnect / warm /api/transcribe isolate on lesson mount so first speaking check has low latency.
  warmTranscribe();
  // A full lesson opens with the scene card; beginner packs (with `words`) then teach the words before the dialogue.
  const base = opts.steps || LESSON_LOOP;
  const full = base.length > 1 && base[0] === "dialogue";
  const steps = lessonSteps(pack, base);
  const repair = getRepairCard();
  const saved = opts.resume && steps.length > 1 ? getLessonResume(pack.id) : null;
  let startStep = 0, pendingSub = 0, resumed = false;
  if (saved) {
    const byName = saved.stepName ? steps.indexOf(saved.stepName) : -1;
    const idx = byName >= 0 ? byName : Math.min(Math.max(0, saved.step), steps.length - 1);
    if (idx > 0 || (saved.sub || 0) > 0) {
      startStep = idx;
      pendingSub = saved.sub || 0;
      resumed = true;
    }
  }
  let index = startStep;
  let lastRp = resumed && saved && saved.rpId ? (pack.roleplays || []).find(r => r.id === saved.rpId) || null : null;
  let lastReached = resumed && saved && typeof saved.rpReached === "boolean" ? saved.rpReached : null;
  const knownNow = new Set(); // words tapped "Đã biết" in this run
  let cleanup = null;
  let sosHook = null;

  const persistResume = (sub = 0) => {
    if (steps.length <= 1) return;
    if (index === 0 && sub <= 0) return;
    setLessonResume(pack.id, {
      step: index,
      stepName: steps[index],
      sub,
      total: steps.length,
      rpId: lastRp ? lastRp.id : null,
      rpReached: lastReached,
    });
  };

  root.innerHTML =
    '<div class="lesson">' +
      '<header class="lesson-top">' +
        '<button type="button" class="icon-btn" id="lesson-close" aria-label="Close / Đóng">✕</button>' +
        '<div class="lesson-meta"><div class="bar"><i id="lesson-bar"></i></div>' +
        '<div class="step-name" id="lesson-step"></div></div>' +
        (cfg("sos_always_visible") ? '<button type="button" class="icon-btn sos-btn" id="lesson-sos" aria-label="SOS card / Thẻ cứu nguy" aria-expanded="false">🆘</button>' : "") +
        (repair ? '<button type="button" class="icon-btn repair-btn" id="lesson-repair" aria-label="When you don\'t understand / Khi bạn không hiểu" title="When you don\'t understand / Khi bạn không hiểu" aria-expanded="false">❓</button>' : "") +
      "</header>" +
      (cfg("sos_always_visible") ? '<div class="sos-panel" id="lesson-sos-panel" hidden><div class="sos-card"><div class="sos-head">🆘 ' + bi(pack.sos.title) + "</div>" +
        pack.sosPhrases.map(p => phraseCard(p, { num: false })).join("") + "</div></div>" : "") +
      (repair ? '<div class="sos-panel repair-panel" id="lesson-repair-panel" hidden>' + repairCardHTML(repair) +
        '<button class="btn secondary" id="lesson-repair-close"><span class="btn-txt">' + bi("Close", "Đóng") + "</span></button></div>" : "") +
      '<div class="lesson-body" id="lesson-body"></div>' +
    "</div>";
  const body = root.querySelector("#lesson-body");
  const bar = root.querySelector("#lesson-bar");
  const stepName = root.querySelector("#lesson-step");
  const lessonEl = root.querySelector(".lesson");
  const setRegister = (reg, step) => { lessonEl.dataset.register = reg; lessonEl.dataset.step = step; };

  // Header panels (SOS card, repair card): at most one open at a time.
  const panels = [["#lesson-sos", "#lesson-sos-panel"], ["#lesson-repair", "#lesson-repair-panel"]]
    .map(([b, p]) => [root.querySelector(b), root.querySelector(p)]).filter(([b]) => b);
  const togglePanel = (btn, open) => panels.forEach(([b, p]) => {
    const on = b === btn && open;
    p.hidden = !on;
    b.setAttribute("aria-expanded", String(on));
    if (on && b.id === "lesson-sos" && sosHook) sosHook();
  });
  panels.forEach(([b, p]) => { b.onclick = () => togglePanel(b, p.hidden); });
  const repairClose = root.querySelector("#lesson-repair-close");
  if (repairClose) repairClose.onclick = () => togglePanel(null, false);

  root.querySelector("#lesson-close").onclick = () => {
    teardown();
    opts.onExit && opts.onExit();
  };

  function teardown() { stopSpeech(); stopWhisper(); stopRec(); sosHook = null; if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; } }

  function setSub(done, total) {
    const frac = (index + (total ? done / total : 0)) / steps.length;
    bar.style.width = Math.round(frac * 100) + "%";
  }

  const ctx = {
    pack,
    opts,
    initialSub: 0,
    sub: setSub,
    saveSub(sub) { persistResume(sub); },
    next() { teardown(); index++; index < steps.length ? show() : finish(); },
    setCleanup(fn) { cleanup = fn; },
    onSos(fn) { sosHook = fn; },
    pickRoleplay() {
      if (opts.roleplayId) return pack.roleplays.find(r => r.id === opts.roleplayId) || pack.roleplays[0];
      return nextRoleplay(pack, packProgress(pack.id), rpLevel(pack.id));
    },
    isLesson: steps.length > 1,
    // "Đã biết" in Words First: the word is known; its review card starts a few days later.
    markWord(id) {
      const pp = packProgress(pack.id);
      pp.known = [...new Set((pp.known || []).concat(id))];
      knownNow.add(id);
      save();
    },
    markRoleplay(id, fb) {
      lastRp = id; lastReached = !!fb.reached;
      const pp = packProgress(pack.id);
      const was = rpEarned(pp, id);
      if (!pp.roleplays.includes(id)) pp.roleplays.push(id);
      pp.rp = pp.rp || {};
      const prev = pp.rp[id] || { times: 0 };
      // earned: the task was reached at least once (never taken back); reached: this run's outcome;
      // free: reached at least once without help (Level track, js/learning/tracks.js), never taken back either.
      pp.rp[id] = { times: prev.times + 1, last: today(), firstTry: fb.firstTry, turns: fb.turns, hints: fb.hints,
        practice: fb.practice.map(p => p.phrase.id).filter(Boolean), reached: !!fb.reached, earned: !!fb.reached || was };
      if (unaided(fb, fb.level) || (was && prev.free)) pp.rp[id].free = true;
      // done/doneSeq: when the task was last reached (day + app-wide completion order). A run that misses keeps them, so
      // a failed replay never moves a task ahead of newer successes (records from before doneSeq keep their old day).
      const done = fb.reached ? today() : prev.done || (was ? prev.last : null);
      const doneSeq = fb.reached ? nextTaskSeq() : prev.doneSeq;
      if (done) pp.rp[id].done = done;
      if (doneSeq) pp.rp[id].doneSeq = doneSeq;
      fb.practice.forEach(p => p.phrase.id && srs.add(pack.id, p.phrase.id));
      if (!fb.reached) (fb.missed || []).forEach(p => p.phrase.id && srs.lapse(pack.id, p.phrase.id));
      save();
    },
  };

  function showScene() {
    setRegister("scene", "scene");
    stepName.innerHTML = "";
    bar.style.width = "0%";
    body.innerHTML = sceneCardHTML(pack, steps.length);
    loadManifest(); // usually loaded at app start; started here at the latest, so it is ready when the dialogue plays
    // The tap that starts the lesson also unlocks audio (iOS), because the dialogue auto-plays right after it.
    body.querySelector("#scene-go").onclick = () => { unlockAudio(); show(); };
  }

  function show() {
    const step = STEPS[steps[index]];
    ctx.initialSub = pendingSub;
    pendingSub = 0;
    persistResume(ctx.initialSub);
    setRegister(REGISTER[steps[index]] || "", steps[index]);
    stepName.innerHTML = (steps.length > 1 ? (index + 1) + "/" + steps.length + " · " : "") + bi(step.title);
    setSub(0, 1);
    body.scrollTop = 0;
    window.scrollTo(0, 0);
    step.render(body, ctx);
  }

  function finish() {
    bar.style.width = "100%";
    setRegister("", "finish");
    const isLesson = steps.length > 1;
    if (!isLesson) { teardown(); opts.onExit && opts.onExit(); return; }
    if (isLesson) {
      clearLessonResume(pack.id);
      const pp = packProgress(pack.id);
      pp.lessons++;
      pp.last = today();
      pp.seq = srs.nextLessonSeq();
      pack.chunkPhrases.concat(pack.sosPhrases).forEach(p => p.id && srs.add(pack.id, p.id));
      const known = new Set(pp.known || []);
      wordsOf(pack).forEach(w => srs.add(pack.id, srs.wordCardId(w.word), known.has(wordId(w)) ? { due: addDays(today(), 3) } : {}));
      // A replay: cards that already exist are not re-created, so a word tapped "Đã biết" this time is deferred here.
      wordsOf(pack).forEach(w => knownNow.has(wordId(w)) && srs.deferTo(pack.id, srs.wordCardId(w.word), addDays(today(), 3)));
      countLesson();
      save();
    }
    stepName.innerHTML = bi("Finished", "Hoàn thành");
    // The finish card says "You can now" only when this lesson's role-play reached its task (or there was none).
    const rpDone = lastRp && pack.roleplays.find(r => r.id === lastRp);
    const who = rpDone && getCharacter(rpDone.character);
    const rpAttrs = rpDone ? ' data-rp="' + esc(rpDone.id) + '" data-rp-reached="' + lastReached + '"' +
      (who ? ' data-rp-name="' + esc(who.name) + '" data-rp-role-en="' + esc((rpDone.role || who.role).en) + '" data-rp-role-vi="' + esc((rpDone.role || who.role).vi) + '"' : "") : "";
    const canNow = !rpDone || lastReached;
    body.innerHTML = '<div class="finish"' + rpAttrs + '>' +
      (avatar(guideId(), "happy", { cls: "lg center" }) || '<div class="big-emoji" aria-hidden="true">🎉</div>') +
      "<h2>" + bi("Lesson complete!", "Xong bài học!") + "</h2>" +
      (isLesson
        ? (canNow
            ? '<div class="card cando"><div class="label">' + bi("You can now", "Bây giờ bạn có thể") + "</div>" +
              '<div class="en">✓ ' + esc(pack.canDo.en) + '</div><div class="vi">' + esc(pack.canDo.vi) + "</div></div>"
            : '<div class="card cando practising"><div class="label">' + bi("Keep practising to", "Luyện thêm để") + "</div>" +
              '<div class="en">' + esc(pack.canDo.en) + '</div><div class="vi">' + esc(pack.canDo.vi) + "</div></div>") +
          '<p class="muted center" id="lesson-review-line">' + bi("New phrases were added to your review.", "Cụm từ mới đã được thêm vào phần ôn tập.") + "</p>" +
          missionCardHTML(pack, missionFor(pack, lastRp))
        : "") +
      '<div class="action-bar" id="finish-bar">' +
        (wordsOf(pack).length ? button({ en: "Study script", vi: "Đọc lại bài", icon: "📖", kind: "secondary", id: "lesson-script", viFirst: true }) : "") +
        button({ en: "Back to Home", vi: "Về trang chính", kind: "primary", id: "lesson-done", viFirst: isSimple() }) +
      "</div></div>";
    wireMissions(body, pack);
    body.querySelector("#lesson-done").onclick = () => { teardown(); opts.onExit && opts.onExit(); };
    const script = body.querySelector("#lesson-script");
    if (script) script.onclick = () => { teardown(); if (opts.onScript) opts.onScript(pack.id); else location.hash = "#/script/" + pack.id; };
  }

  if (resumed) show();
  else if (full && !opts.noScene) showScene();
  else show();
  return { destroy: teardown };
}
