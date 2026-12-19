// Spaced-repetition review: see Vietnamese, say or type the English, reveal, "Next". The learner never grades
// herself: the result is inferred from how she answered (js/learning/infer.js).
import * as srs from "../srs.js";
import { loadPack, loadIndex } from "../content-loader.js";
import { countReview } from "../retention.js";
import { speak, stop, canHear } from "../speech/tts.js";
import { phraseLine } from "../speech/audio.js";
import { esc, bi, button, phraseCard, listenRow, shuffle } from "./dom.js";
import { mountSpeakCheck, heardBox } from "./speak-check.js";
import { state } from "../storage.js";
import { today, daysBetween, addDays } from "../date.js";
import { inferGrade, remembered } from "../srs.js";
import { whyDue, openItems, readyToReview } from "../learning/weakness.js";
import { learn } from "../learning/mistakes.js";
import { loadExplanations } from "../learning/explanations.js";
import { fullCard } from "../learning/card.js";
import { loadNumbers, numbersEntry } from "../learning/numbers-ui.js";
import { numbersData } from "../learning/numbers.js";
import { isSimple, cfg } from "../admin-config.js";
import { wordsOf, wordLine, stressHTML } from "../engine/steps/dialogue.js";

// Positive "Ready to review" queue: words/lines missed or practised with help, surfaced without gating.
function readyQueueHTML() {
  const list = readyToReview(state, 5);
  if (!list.length) return "";
  return '<section class="card ready-queue" id="rv-ready-queue">' +
    '<div class="label">✨ ' + bi("Ready to review", "Sẵn sàng ôn lại") + "</div>" +
    '<p class="tiny muted">' + bi("Lines you practised with help — ready for a quick refresh.", "Những câu bạn từng luyện có trợ giúp — sẵn sàng ôn nhanh.") + "</p>" +
    '<ul class="rq-list">' + list.map(it => '<li><span>' + esc(it.en) + '</span>' + (it.vi ? '<span class="vi">' + esc(it.vi) + "</span>" : "") + "</li>").join("") + "</ul>" +
    button({ en: "Review these now", vi: "Ôn ngay", icon: "✨", kind: "secondary", id: "rv-ready-go", viFirst: isSimple() }) +
  "</section>";
}

// "Practise my mistakes" entry + the full explanation cards for recent mistakes (one per item).
function mistakesPanel() {
  return readyQueueHTML() + '<section class="numbers-panel"><div class="pack-list">' + numbersEntry() + "</div></section>" + mistakeBook();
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
    readyQueueHTML() +
    (log ? '<section class="mistakes-panel">' + log + "</section>" : "") +
    (d ? '<button class="link rv-numbers" data-numbers><span aria-hidden="true">' + esc(d.icon) + "</span> " + bi(d.title) + "</button>" : "") +
    "</div>";
}

// The pin is offered only after the learner's first week (from her first practice day or first review card).
export function firstWeekOver(s = state, day = today()) {
  const firsts = Object.keys(s.days || {}).concat(Object.values(s.srs || {}).map(c => c && c.added).filter(Boolean)).sort();
  return !!firsts.length && daysBetween(firsts[0], day) >= 7;
}

const lines = (n, en) => n + " " + (n === 1 ? en : en + "s");
export const SOON_DAYS = 3;
// End-of-review summary in words: lines remembered, lines coming back soon (due within SOON_DAYS) and lines
// coming back later. No score.
export function reviewSummary(good, soon, later = 0) {
  if (later) {
    const en = [], vi = [];
    if (soon) { en.push(lines(soon, "line") + " will come back soon"); vi.push(soon + " câu sẽ quay lại sớm"); }
    en.push(lines(later, "line") + " will come back later for another look"); vi.push(later + " câu sẽ quay lại sau để ôn thêm");
    return good ? { en: "Today you remembered " + lines(good, "line") + " well, and " + en.join(", and ") + ".", vi: "Hôm nay bạn nhớ tốt " + good + " câu, " + vi.join(", ") + "." }
      : { en: en.join(", and ") + ".", vi: vi.join(", ") + "." };
  }
  if (good && soon) return { en: "Today you remembered " + lines(good, "line") + " well, and " + lines(soon, "line") + " will come back soon.",
    vi: "Hôm nay bạn nhớ tốt " + good + " câu, " + soon + " câu sẽ quay lại sớm." };
  if (good) return { en: "Today you remembered " + lines(good, "line") + " well.", vi: "Hôm nay bạn nhớ tốt " + good + " câu." };
  return { en: lines(soon, "line") + (soon === 1 ? " is" : " are") + " coming back soon, so you can practise " + (soon === 1 ? "it" : "them") + " again.",
    vi: soon + " câu sẽ quay lại sớm để bạn luyện thêm." };
}

export async function renderReview(root, go) {
  await Promise.all([loadExplanations(), loadNumbers().catch(e => console.warn(e))]);
  // Word cards for every finished lesson with target words (lessons finished before word data existed included).
  const doneIds = Object.keys(state.packs || {}).filter(id => state.packs[id] && state.packs[id].lessons > 0);
  srs.seedWords((await Promise.all(doneIds.map(id => loadPack(id).catch(() => null)))).filter(Boolean));
  const order = await loadIndex().then(i => i.packs, () => []);
  const keys = srs.dueKeys(20, order); // phrase and word cards share the session cap
  const cards = [];
  for (const k of keys) {
    const [packId, phraseId] = srs.splitKey(k);
    try {
      const pack = await loadPack(packId);
      if (srs.isWordCard(phraseId)) {
        const w = wordsOf(pack).find(x => srs.wordCardId(x.word) === phraseId);
        if (w) cards.push({ k, w, pack, p: { id: phraseId, en: w.word, vi: w.vi, keywords: [w.word] } }); else srs.remove(packId, phraseId);
        continue;
      }
      const p = pack.phraseMap[phraseId];
      if (p) cards.push({ k, p, pack }); else srs.remove(packId, phraseId);
    } catch (e) { /* pack missing: keep the card for later */ }
  }
  const queue = cards.slice();
  let done = 0, widget = null, wordTurn = 0;
  const again = new Set();
  const outcome = new Map(); // card -> remembered on its first showing this session
  const simple = isSimple();
  const panel = () => (simple ? "" : mistakesPanel());

  // Remembered (first showing) / back within SOON_DAYS / back later: "soon" is only claimed when the due date is near.
  function tally() {
    const by = addDays(today(), SOON_DAYS);
    let good = 0, soon = 0, later = 0;
    for (const [k, ok] of outcome) {
      if (ok) good++;
      else if (!state.srs[k] || state.srs[k].due <= by) soon++;
      else later++;
    }
    return [good, soon, later];
  }

  function hub() {
    root.innerHTML = simpleHub();
    root.querySelector("#rv-phrases").onclick = show;
    wirePanel();
  }

  function empty() {
    const total = srs.totalCount();
    root.innerHTML = '<div class="screen center-screen"><div class="big-emoji" aria-hidden="true">✅</div>' +
      "<h1>" + (done ? bi("Review done!", "Ôn tập xong!") : bi("Nothing to review now", "Chưa có gì cần ôn")) + "</h1>" +
      (done ? '<p class="rv-summary" id="rv-summary">' + bi(reviewSummary(...tally())) + "</p>" : "") +
      '<p class="muted">' + (total
        ? bi("Cards come back when it's time to practise them again.", "Thẻ sẽ quay lại khi đến lúc ôn lại.")
        : bi("Finish a lesson to add phrases here.", "Hoàn thành một bài học để thêm cụm từ vào đây.")) + "</p>" +
      button({ en: "Back to home", vi: "Về trang chính", kind: "primary", id: "rv-home" }) +
      (simple ? button({ en: "Back to review", vi: "Về phần ôn tập", kind: "secondary", id: "rv-back" }) : "") + "</div>" + panel();
    root.querySelector("#rv-home").onclick = () => go("#/home");
    if (simple) root.querySelector("#rv-back").onclick = hub;
    wirePanel();
  }

  function head(k, pack, n = queue.length) {
    return '<p class="counter">' + bi(n + " left in this session", "còn " + n + " thẻ trong lượt này") + " · " + esc(pack.icon) + " " + esc(pack.title.en) + "</p>" +
      '<p class="why-due">🕑 ' + bi(whyDue(k, state.srs[k])) + "</p>";
  }

  function show() {
    if (widget) { widget.destroy(); widget = null; }
    if (!queue.length) return empty();
    if (queue[0].w) return showWord(queue[0]);
    const { k, p, pack } = queue[0];
    const line = phraseLine(pack, p);
    const attempts = [];
    let hint = false, assisted = false;
    root.innerHTML = '<div class="screen">' + head(k, pack) +
      "<h2>" + bi("Say it in English", "Nói bằng tiếng Anh") + "</h2>" +
      '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
      '<div id="rv-model">' + (cfg("hints_enabled") ? '<button class="link" id="rv-hint">' + bi("Show the English", "Xem câu tiếng Anh") + "</button>" : "") + "</div>" +
      '<div id="rv-box"></div><div class="action-bar" id="rv-bar"></div></div>' + panel();
    wirePanel();
    root.querySelector("#rv-box").addEventListener("click", e => { if (e.target.closest(".listen")) assisted = true; });
    const hb = root.querySelector("#rv-hint");
    if (hb) hb.onclick = () => { hint = true; root.querySelector("#rv-model").innerHTML = phraseCard(p, { vi: false, line }); };
    widget = mountSpeakCheck(root.querySelector("#rv-box"), {
      phrases: [p], line, doneOnPass: true, bar: root.querySelector("#rv-bar"),
      listen: () => attempts.length > 0, // hearing the model before answering would give the answer away
      onAttempt: r => {
        attempts.push(Object.assign({}, r, { assisted }));
        if (!r.pass) assisted = true; // any miss (spoken, partial, critical, or typed) reveals the model line
      },
      onDone: r => {
        if (!attempts.length && r) attempts.push(r);
        reveal(k, p, pack, line, inferGrade({ attempts, hint, target: p.en }), r);
      },
    });
  }

  // Word card: hear the word, then say it (picture as the cue), or pick its meaning from 3 (no picture until the answer: it would give the meaning away).
  // Graded by the same inferred-grade engine; a word has no numbers, so the number guard does not apply.
  function showWord({ k, p, pack, w }) {
    const line = wordLine(pack, w);
    const others = wordsOf(pack).filter(x => x !== w && x.vi !== w.vi);
    const pick = wordTurn++ % 2 === 1 && others.length >= 2;
    const attempts = [];
    let assisted = false;
    const done = r => reveal(k, p, pack, line, inferGrade({ attempts, hint: false, target: "" }), r, w, pick);
    root.innerHTML = '<div class="screen rv-word" data-k="' + esc(k) + '" data-mode="' + (pick ? "pick" : "say") + '">' + head(k, pack) +
      "<h2>" + (pick ? bi("Listen. What does this word mean?", "Nghe. Từ này nghĩa là gì?") : bi("Listen, then say the word", "Nghe rồi nói lại từ này")) + "</h2>" +
      '<div class="card rv-wcard">' + (w.picture && !pick ? '<div class="wf-pic" aria-hidden="true">' + esc(w.picture) + "</div>" : "") + listenRow(w.word, "you", { line }) + "</div>" +
      '<div id="rv-box"></div><div class="action-bar" id="rv-bar"></div></div>' + panel();
    wirePanel();
    speak(w.word, { line });
    const box = root.querySelector("#rv-box");
    // Nothing on this device can play the word: show it written, so the meaning question is read, never a blind guess.
    const card = root.querySelector(".rv-word .rv-wcard");
    if (pick) canHear([line]).then(ok => {
      if (!ok && root.contains(card)) card.insertAdjacentHTML("afterbegin", '<p class="wf-word">' + stressHTML(w) + "</p>");
    });
    if (pick) {
      const opts = shuffle([w].concat(shuffle(others).slice(0, 2)));
      box.innerHTML = '<div class="options rv-options">' + opts.map((o, j) => '<button class="option rv-opt" data-j="' + j + '" lang="vi">' + esc(o.vi) + "</button>").join("") + "</div>";
      // One pick, right or wrong, then the feedback: picture, word and its meaning together.
      box.querySelectorAll(".rv-opt").forEach(b => b.onclick = () => {
        attempts.push({ pass: opts[+b.dataset.j] === w, typed: true, heard: "", matched: [], missing: [], assisted: false });
        done(null);
      });
      return;
    }
    widget = mountSpeakCheck(box, {
      phrases: [p], line, doneOnPass: true, bar: root.querySelector("#rv-bar"),
      // Hearing the word is the prompt itself; a typed miss shows the model word, so a retry after it is copying.
      onAttempt: r => {
        attempts.push(Object.assign({}, r, { assisted }));
        if (!r.pass && (r.typed || r.partial)) assisted = true;
      },
      onDone: r => { if (!attempts.length && r) attempts.push(r); done(r); },
    });
  }

  // The answer: the recorded line plays and the text shows. One tap moves on.
  function reveal(k, p, pack, line, inferred, r, w = null, picked = false) {
    if (widget) { widget.destroy(); widget = null; }
    const pin = !simple && firstWeekOver();
    let pinned = false;
    const ok = remembered(inferred);
    const leftAfter = Math.max(0, queue.length - 1);
    root.innerHTML = '<div class="screen rv-reveal">' + head(k, pack, leftAfter) +
      '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
      (r && r.heard && !r.self ? heardBox(r, r.typed) : "") +
      '<p class="feedback good">' + (ok && inferred.firstTry ? bi("Nice – you remembered it.", "Tốt lắm – bạn đã nhớ câu này.")
        : picked ? bi("Not that one. Here is the word and its meaning.", "Chưa đúng. Đây là từ và nghĩa của nó.") // one pick per word card: no retry to point to
        : inferred.why === "wrong-number" ? bi("Check the number, then say it once more.", "Hãy kiểm tra lại con số, rồi nói lại một lần nữa.")
        : bi("Here it is. Listen, then say it once more.", "Câu đây. Hãy nghe rồi nói lại một lần nữa.")) + "</p>" +
      (w ? '<div class="card phrase rv-wcard">' + (w.picture ? '<div class="wf-pic" aria-hidden="true">' + esc(w.picture) + "</div>" : "") +
          '<div class="en big-en wf-word">' + stressHTML(w) + "</div>" + listenRow(w.word, "you", { line }) + "</div>"
        : phraseCard(p, { vi: false, line })) +
      '<div class="action-bar" id="rv-bar">' +
        (pin ? '<button class="link rv-pin" id="rv-pin" aria-pressed="false">📌 ' + bi("Practise this line again soon", "Luyện lại câu này") + "</button>" : "") +
        button({ en: "Next", vi: "Tiếp", kind: "primary", id: "rv-next", viFirst: simple }) +
      "</div></div>" + panel();
    wirePanel();
    speak(p.en, { line });
    const pb = root.querySelector("#rv-pin");
    if (pb) pb.onclick = () => { pinned = !pinned; pb.setAttribute("aria-pressed", String(pinned)); pb.classList.toggle("on", pinned); };
    root.querySelector("#rv-next").onclick = () => {
      stop();
      srs.gradeInferred(k, inferred);
      if (pinned) srs.pinEarly(k);
      if (!outcome.has(k)) outcome.set(k, ok && !pinned); // a line missed then recalled later in the session still comes back soon
      countReview();
      const c = queue.shift();
      if (!again.has(k) && state.srs[k] && state.srs[k].due <= today()) { again.add(k); queue.push(c); } // still due today: it comes round once more
      done++;
      show();
    };
  }
  function wirePanel() {
    const d = root.querySelector("#rv-drill");
    if (d) d.onclick = () => go("#/drill");
    const rq = root.querySelector("#rv-ready-go");
    if (rq) rq.onclick = () => go("#/drill/ready");
    root.querySelectorAll("[data-numbers]").forEach(b => b.onclick = () => go("#/numbers"));
  }
  if (simple) hub(); else show();
}
