// Spaced-repetition review: see Vietnamese, say the English, reveal, grade yourself.
import * as srs from "../srs.js";
import { loadPack } from "../content-loader.js";
import { countReview } from "../retention.js";
import { speak } from "../speech/tts.js";
import { esc, bi, button, phraseCard } from "./dom.js";
import { state } from "../storage.js";
import { whyDue, openItems } from "../learning/weakness.js";
import { learn } from "../learning/mistakes.js";
import { loadExplanations } from "../learning/explanations.js";
import { fullCard } from "../learning/card.js";
import { loadNumbers, numbersEntry } from "../learning/numbers-ui.js";
import { numbersData } from "../learning/numbers.js";
import { isSimple } from "../admin-config.js";

// "Practise my mistakes" entry + the full explanation cards for recent mistakes (one per item).
function mistakesPanel() {
  return '<section class="numbers-panel"><div class="pack-list">' + numbersEntry() + "</div></section>" + mistakeBook();
}
function mistakeBook() {
  const log = mistakeLog();
  if (!log) return "";
  return '<section class="mistakes-panel">' +
    (openItems().length ? button({ en: "Practise my mistakes", vi: "Luyện lại lỗi của tôi", icon: "🎯", kind: "secondary", id: "rv-drill" }) : "") +
    log + "</section>";
}
// The collapsed "My mistakes, explained" log: full explanation cards for recent mistakes, the same in both modes.
function mistakeLog() {
  const l = learn();
  const seen = new Set();
  const recent = l.log.slice().reverse().filter(e => { const k = e.item || e.id; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 15);
  if (!recent.length) return "";
  const status = e => {
    const it = e.item && l.items[e.item];
    if (!it) return null;
    if (it.resolved) return { en: "fixed", vi: "đã sửa" };
    return it.okSessions.length ? { en: "1 more session", vi: "thêm 1 buổi" } : { en: "to practise", vi: "cần luyện" };
  };
  return '<details class="mistake-book"><summary>' + bi("My mistakes, explained", "Lỗi của tôi và giải thích") + "</summary>" +
    recent.map(e => fullCard(e, { status: status(e) })).join("") + "</details>";
}

// Simple mode: two big choices on top, the mistake log collapsed below, a small Numbers drill link at the bottom.
function simpleHub() {
  const d = numbersData();
  const log = mistakeLog();
  return '<div class="screen simple-review"><h1>' + bi("Review", "Ôn tập") + "</h1>" +
    button({ en: "Review phrases", vi: "Ôn câu đã học", icon: "🔁", kind: "primary big", id: "rv-phrases" }) +
    button({ en: "Practise my mistakes", vi: "Luyện lỗi của tôi", icon: "🎯", kind: "secondary big", id: "rv-drill" }) +
    (log ? '<section class="mistakes-panel">' + log + "</section>" : "") +
    (d ? '<button class="link rv-numbers" data-numbers><span aria-hidden="true">' + esc(d.icon) + "</span> " + bi(d.title) + "</button>" : "") +
    "</div>";
}

export async function renderReview(root, go) {
  await Promise.all([loadExplanations(), loadNumbers().catch(e => console.warn(e))]);
  const keys = srs.dueKeys(20);
  const cards = [];
  for (const k of keys) {
    const [packId, phraseId] = srs.splitKey(k);
    try {
      const pack = await loadPack(packId);
      const p = pack.phraseMap[phraseId];
      if (p) cards.push({ k, p, pack }); else srs.remove(packId, phraseId);
    } catch (e) { /* pack missing: keep the card for later */ }
  }
  const queue = cards.slice();
  let done = 0;
  const simple = isSimple();
  const panel = () => (simple ? "" : mistakesPanel());

  function hub() {
    root.innerHTML = simpleHub();
    root.querySelector("#rv-phrases").onclick = show;
    wirePanel();
  }

  function empty() {
    const total = srs.totalCount();
    root.innerHTML = '<div class="screen center-screen"><div class="big-emoji" aria-hidden="true">✅</div>' +
      "<h1>" + (done ? bi("Review done!", "Ôn tập xong!") : bi("Nothing to review now", "Chưa có gì cần ôn")) + "</h1>" +
      '<p class="muted">' + (total
        ? bi("Cards come back when it's time to practise them again.", "Thẻ sẽ quay lại khi đến lúc ôn lại.")
        : bi("Finish a lesson to add phrases here.", "Hoàn thành một bài học để thêm cụm từ vào đây.")) + "</p>" +
      button({ en: "Back to home", vi: "Về trang chính", kind: "primary", id: "rv-home" }) +
      (simple ? button({ en: "Back to review", vi: "Về phần ôn tập", kind: "secondary", id: "rv-back" }) : "") + "</div>" + panel();
    root.querySelector("#rv-home").onclick = () => go("#/home");
    if (simple) root.querySelector("#rv-back").onclick = hub;
    wirePanel();
  }

  function show() {
    if (!queue.length) return empty();
    const { k, p, pack } = queue[0];
    root.innerHTML = '<div class="screen">' +
      '<p class="counter">' + bi(queue.length + " left in this session", "còn " + queue.length + " thẻ trong lượt này") + " · " + esc(pack.icon) + " " + esc(pack.title.en) + "</p>" +
      '<p class="why-due">🕑 ' + bi(whyDue(k, state.srs[k])) + "</p>" +
      "<h2>" + bi("Say it in English", "Nói bằng tiếng Anh") + "</h2>" +
      '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
      '<div id="rv-ans"></div>' +
      button({ en: "Show answer", vi: "Xem đáp án", kind: "primary sticky", id: "rv-show" }) + "</div>" + panel();
    wirePanel();
    root.querySelector("#rv-show").onclick = () => {
      root.querySelector("#rv-show").remove();
      root.querySelector("#rv-ans").innerHTML = phraseCard(p, { vi: false }) +
        '<p class="muted center">' + bi("How was it?", "Bạn nói thế nào?") + "</p>" +
        '<div class="grades">' +
          button({ en: "Again", vi: "Chưa nhớ", kind: "secondary grade-again", id: "g-again" }) +
          button({ en: "Good", vi: "Nhớ", kind: "primary", id: "g-good" }) +
          button({ en: "Easy", vi: "Dễ", kind: "secondary grade-easy", id: "g-easy" }) + "</div>";
      speak(p.en);
      const g = q => {
        const again = srs.grade(k, q);
        countReview();
        const c = queue.shift();
        if (again) queue.push(c); else done++;
        show();
      };
      root.querySelector("#g-again").onclick = () => g(srs.GRADES.again);
      root.querySelector("#g-good").onclick = () => g(srs.GRADES.good);
      root.querySelector("#g-easy").onclick = () => g(srs.GRADES.easy);
    };
  }
  function wirePanel() {
    const d = root.querySelector("#rv-drill");
    if (d) d.onclick = () => go("#/drill");
    root.querySelectorAll("[data-numbers]").forEach(b => b.onclick = () => go("#/numbers"));
  }
  if (simple) hub(); else show();
}
