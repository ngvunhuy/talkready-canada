// Generic lesson engine: runs the fixed lesson loop for ANY content pack.
// Contains zero pack-specific code; every step reads only pack data.
import { STEPS } from "./steps/index.js";
import { state, save } from "../storage.js";
import * as srs from "../srs.js";
import { countLesson } from "../retention.js";
import { stop as stopSpeech } from "../speech/tts.js";
import { abort as stopRec } from "../speech/recognition.js";
import { esc, bi, button, confirmBi } from "../ui/dom.js";

export const LESSON_LOOP = ["dialogue", "chunks", "listenPick", "wordOrder", "shadow", "speechCheck", "roleplay", "sos"];

export function packProgress(packId) {
  if (!state.packs[packId]) state.packs[packId] = { lessons: 0, roleplays: [], last: null };
  return state.packs[packId];
}

// opts: { steps?: string[], roleplayId?: string, onExit(), mode?: "lesson"|"roleplay" }
export function runLesson(root, pack, opts = {}) {
  const steps = opts.steps || LESSON_LOOP;
  let index = 0;
  let cleanup = null;

  root.innerHTML =
    '<div class="lesson">' +
      '<header class="lesson-top">' +
        '<button class="icon-btn" id="lesson-close" aria-label="Close / Đóng">✕</button>' +
        '<div class="lesson-meta"><div class="bar"><i id="lesson-bar"></i></div>' +
        '<div class="step-name" id="lesson-step"></div></div>' +
      "</header>" +
      '<div class="lesson-body" id="lesson-body"></div>' +
    "</div>";
  const body = root.querySelector("#lesson-body");
  const bar = root.querySelector("#lesson-bar");
  const stepName = root.querySelector("#lesson-step");

  root.querySelector("#lesson-close").onclick = () => {
    if (index === 0 || confirmBi("Leave this lesson?", "Rời bài học này?")) { teardown(); opts.onExit && opts.onExit(); }
  };

  function teardown() { stopSpeech(); stopRec(); if (cleanup) { try { cleanup(); } catch (e) { /* ignore */ } cleanup = null; } }

  function setSub(done, total) {
    const frac = (index + (total ? done / total : 0)) / steps.length;
    bar.style.width = Math.round(frac * 100) + "%";
  }

  const ctx = {
    pack,
    opts,
    sub: setSub,
    next() { teardown(); index++; index < steps.length ? show() : finish(); },
    setCleanup(fn) { cleanup = fn; },
    pickRoleplay() {
      if (opts.roleplayId) return pack.roleplays.find(r => r.id === opts.roleplayId) || pack.roleplays[0];
      const done = packProgress(pack.id).roleplays;
      return pack.roleplays.find(r => !done.includes(r.id)) || pack.roleplays[packProgress(pack.id).lessons % pack.roleplays.length];
    },
    markRoleplay(id) {
      const pp = packProgress(pack.id);
      if (!pp.roleplays.includes(id)) pp.roleplays.push(id);
      save();
    },
  };

  function show() {
    const step = STEPS[steps[index]];
    stepName.innerHTML = (steps.length > 1 ? (index + 1) + "/" + steps.length + " · " : "") + bi(step.title);
    setSub(0, 1);
    body.scrollTop = 0;
    window.scrollTo(0, 0);
    step.render(body, ctx);
  }

  function finish() {
    bar.style.width = "100%";
    const isLesson = steps.length > 1;
    if (isLesson) {
      const pp = packProgress(pack.id);
      pp.lessons++;
      pp.last = new Date().toISOString().slice(0, 10);
      pack.chunkPhrases.concat(pack.sosPhrases).forEach(p => p.id && srs.add(pack.id, p.id));
      countLesson();
      save();
    }
    stepName.innerHTML = bi("Finished", "Hoàn thành");
    body.innerHTML = '<div class="finish">' +
      '<div class="big-emoji" aria-hidden="true">🎉</div>' +
      "<h2>" + bi(isLesson ? "Lesson complete!" : "Role-play complete!", isLesson ? "Xong bài học!" : "Xong phần đóng vai!") + "</h2>" +
      (isLesson
        ? '<div class="card cando"><div class="label">' + bi("You can now", "Bây giờ bạn có thể") + "</div>" +
            '<div class="en">✓ ' + esc(pack.canDo.en) + '</div><div class="vi">' + esc(pack.canDo.vi) + "</div></div>" +
          '<p class="muted center">' + bi("New phrases were added to your review.", "Cụm từ mới đã được thêm vào phần ôn tập.") + "</p>"
        : "") +
      button({ en: "Done", vi: "Xong", kind: "primary", id: "lesson-done" }) + "</div>";
    body.querySelector("#lesson-done").onclick = () => { teardown(); opts.onExit && opts.onExit(); };
  }

  show();
  return { destroy: teardown };
}
