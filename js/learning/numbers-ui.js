// Numbers drill screens (#/numbers, #/numbers/listen, #/numbers/say). Copy comes from packs/numbers-drill.json.
// Progress is shown only as completed rounds; nothing here ever shows a score.
import { state, save } from "../storage.js";
import { speak } from "../speech/tts.js";
import { mountSpeakCheck } from "../ui/speak-check.js";
import { esc, bi, button, shuffle } from "../ui/dom.js";
import { packProgress } from "../engine/lesson-engine.js";
import { learn, noteEvent, noteDrillResult, itemKey } from "./mistakes.js";
import { loadExplanations } from "./explanations.js";
import { shortCard } from "./card.js";
import { loadNumbers, numbersData, round, distractors, writtenVi, NUMBERS_ID } from "./numbers.js";
export { loadNumbers };

export const MODES = ["listen", "say"];
const TYPE_OF = { listen: "listening", say: "pronunciation" };
const KIND_OF = { listen: "numbersListen", say: "numbersSay" };

export function numbersProgress() {
  const l = learn();
  if (!l.numbers || typeof l.numbers !== "object") l.numbers = {};
  const n = l.numbers;
  if (!n.rounds) n.rounds = { listen: 0, say: 0 };
  if (!Array.isArray(n.history)) n.history = [];
  return n;
}
export const numbersUnlocked = (d = numbersData()) => !!d && packProgress(d.unlockAfter).lessons > 0;

// Entry row for the café path (home / situations list), placed right after d.placeAfter.
export function numbersEntry(d = numbersData()) {
  if (!d) return "";
  const r = numbersProgress().rounds, on = numbersUnlocked(d);
  return '<button class="pack-item small numbers-entry' + (on ? "" : " locked") + '" data-numbers><span class="pack-ico" aria-hidden="true">' + esc(d.icon) + "</span>" +
    '<span class="pack-txt"><b>' + esc(d.title.en) + '</b><span class="vi">' + esc(d.title.vi) + "</span>" +
    '<span class="tiny muted">' + (on ? bi(d.copy.entry) + roundsLine(r, d) : "🔒 " + bi(d.copy.locked)) + "</span></span>" +
    (on ? '<span class="chev" aria-hidden="true">›</span>' : '<span class="lock-ico" aria-label="Locked / Đã khoá">🔒</span>') + "</button>";
}
// Inserts the entry after the placeAfter pack in a rendered list of pack HTML strings.
export function withNumbersEntry(packs, rows, d = numbersData()) {
  if (!d) return rows.join("");
  const at = packs.findIndex(p => p.id === d.placeAfter);
  if (at < 0) return rows.join("");
  return rows.slice(0, at + 1).concat([numbersEntry(d)], rows.slice(at + 1)).join("");
}

function roundsLine(r, d) {
  return '<span class="rounds-label">' + bi(d.copy.rounds) + "</span>" +
    MODES.map(m => '<span class="rounds-count">' + d.modes[m].icon + " <b>" + (r[m] || 0) + "</b> " + bi(d.modes[m]) + "</span>").join("");
}

// One question. mode "listen": TTS + 4 written options; "say": written value + the shared speak check.
// onAnswer({ correct, got, typed, self, replayed }) runs once. audioOnly: no English before answering
// (listen options and the say-mode value show Vietnamese, the English is revealed after answering; the category tag is Vietnamese only).
export function numberQuestion(el, item, mode, { onAnswer, head = "", audioOnly = false }) {
  const d = numbersData();
  const m = d.modes[mode];
  let widget = null;
  const tag = '<p class="tag soft">' + esc(d.categories[item.cat].icon) + " " + (audioOnly ? esc(d.categories[item.cat].label.vi) : bi(d.categories[item.cat].label)) + "</p>";
  if (mode === "listen") {
    const options = shuffle([item].concat(distractors(item, 3)));
    let replayed = false;
    const optHTML = o => audioOnly
      ? '<span class="lp-en" hidden>' + esc(o.written) + '</span><span class="vi lp-vi">' + esc(writtenVi(o.cat, o.v)) + "</span>"
      : esc(o.written);
    el.innerHTML = head + "<h2>" + bi(m.prompt) + "</h2>" + tag +
      '<button class="btn secondary play-big" id="nq-play">🔊 <span>' + bi(d.copy.play) + "</span></button>" +
      '<div class="options numbers-options">' + options.map((o, k) => '<button class="option" data-k="' + k + '">' + optHTML(o) + "</button>").join("") + "</div>" +
      '<div id="nq-after"></div>';
    el.querySelector("#nq-play").onclick = () => { replayed = true; speak(item.say); };
    const btns = el.querySelectorAll(".option");
    btns.forEach(b => b.onclick = () => {
      const chosen = options[+b.dataset.k];
      const correct = chosen === item;
      btns.forEach(x => {
        x.disabled = true;
        const en = x.querySelector(".lp-en");
        if (en) en.hidden = false;
        if (options[+x.dataset.k] === item) x.classList.add("correct");
      });
      if (!correct) b.classList.add("wrong");
      onAnswer({ correct, got: chosen.written, replayed });
    });
    setTimeout(() => speak(item.say), 250);
  } else {
    el.innerHTML = head + "<h2>" + bi(m.prompt) + "</h2>" + tag +
      '<div class="card number-show"><div class="number-big">' + esc(audioOnly ? writtenVi(item.cat, item.v) : item.written) + '</div><div class="vi">' + esc(item.vi) + "</div></div>" +
      '<div id="nq-box"></div><div id="nq-after"></div>';
    let last = null;
    widget = mountSpeakCheck(el.querySelector("#nq-box"), {
      phrases: [{ en: item.spoken, vi: item.vi, keywords: item.keywords }],
      onAttempt: r => { last = r; },
      onDone: r => {
        const x = r || last || {};
        if (widget) { widget.destroy(); widget = null; }
        el.querySelector("#nq-box").innerHTML = "";
        if (audioOnly) el.querySelector(".number-big").textContent = item.written;
        onAnswer({ correct: !!x.pass, got: x.heard || "", typed: !!x.typed, self: !!x.self });
      },
    });
  }
  return { destroy() { if (widget) { widget.destroy(); widget = null; } } };
}

// The spoken form under an answered question ("$7.35 → seven thirty-five").
export function sayItLikeThis(item) {
  const d = numbersData();
  return '<div class="card model-line"><div class="label">' + bi(d.copy.sayIt) + '</div><div class="en"><b>' + esc(item.written) + "</b> → " + esc(item.spoken) + "</div>" +
    '<div class="listen-row"><button class="btn listen" data-say="' + esc(item.say) + '" data-who="other" data-rate="1">🔊 <span>1×</span></button>' +
    '<button class="btn listen" data-say="' + esc(item.say) + '" data-who="other" data-rate="0.75">🐢 <span>0.75×</span></button></div></div>';
}

// Logs a wrong answer (same mistake log as lessons) or counts a right one toward "fixed in 2 sessions".
export function noteNumberAnswer(item, mode, a, sessionId) {
  const type = TYPE_OF[mode];
  const key = itemKey(NUMBERS_ID, item.cat, type);
  const open = learn().items[key];
  // A right answer counts toward "fixed" only in a later session than the miss.
  if (a.correct) { if (open && open.missSession !== sessionId) noteDrillResult(key, sessionId, true); return null; }
  const e = noteEvent({ kind: KIND_OF[mode], packId: NUMBERS_ID, scenarioId: NUMBERS_ID, phraseId: item.cat, expected: item.spoken,
    got: a.got, meaning: item.written, typed: a.typed, self: a.self, replayed: a.replayed, src: "numbers", srs: false,
    meta: { cat: item.cat, mode, written: item.written } });
  if (e && learn().items[key]) { learn().items[key].missSession = sessionId; save(); }
  return e;
}

export async function renderNumbers(root, go, mode = null) {
  const [d] = await Promise.all([loadNumbers(), loadExplanations()]);
  const prog = numbersProgress();
  if (!numbersUnlocked(d)) {
    root.innerHTML = '<div class="screen center-screen"><div class="big-emoji" aria-hidden="true">' + esc(d.icon) + "</div><h1>" + bi(d.title) + "</h1>" +
      '<p class="muted">🔒 ' + bi(d.copy.locked) + "</p>" + button({ en: d.copy.back.en, vi: d.copy.back.vi, kind: "primary", id: "nm-back" }) + "</div>";
    root.querySelector("#nm-back").onclick = () => go("#/home");
    return;
  }
  if (!mode) return intro();

  const items = round();
  const sessionId = "n" + Date.now().toString(36);
  const outcome = [];
  let i = 0, q = null;
  const cleanup = () => { if (q) { q.destroy(); q = null; } };

  function intro() {
    const firstTime = !prog.rounds.listen && !prog.rounds.say;
    const rules = '<div class="number-rules">' + d.rules.map(r => '<div class="card rule" data-rule="' + esc(r.id) + '"><div class="rule-head">' + esc(r.icon) + " <b>" + esc(r.written) + "</b> → <span class=\"say\">" + esc(r.say) + "</span></div>" +
      '<p class="tiny">' + bi(r.en, r.vi) + "</p></div>").join("") + "</div>";
    root.innerHTML = '<div class="screen drill numbers">' +
      '<p class="eyebrow">' + esc(d.icon) + " A0–A1</p><h1>" + bi(d.title) + "</h1>" +
      '<p class="muted">' + bi(d.intro) + "</p>" +
      (firstTime ? "<h2>" + bi(d.rulesTitle) + "</h2>" + rules : '<details class="rules-box"><summary>' + bi(d.rulesTitle) + "</summary>" + rules + "</details>") +
      '<p class="rounds" id="nm-rounds">' + (firstTime ? bi(d.copy.noRounds) : roundsLine(prog.rounds, d)) + "</p>" +
      '<div class="mode-list">' + MODES.map(m => '<button class="pack-item small" data-mode="' + m + '"><span class="pack-ico" aria-hidden="true">' + d.modes[m].icon + "</span>" +
        '<span class="pack-txt"><b>' + esc(d.modes[m].en) + '</b><span class="vi">' + esc(d.modes[m].vi) + '</span><span class="tiny muted">' + bi(d.modes[m].about) + "</span></span>" +
        '<span class="chev" aria-hidden="true">›</span></button>').join("") + "</div></div>";
    root.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => go("#/numbers/" + b.dataset.mode));
  }

  function show() {
    const head = '<p class="counter">' + d.modes[mode].icon + " " + bi(d.modes[mode]) + " · " + (i + 1) + " / " + items.length + "</p>";
    root.innerHTML = '<div class="screen drill numbers" data-mode="' + mode + '" data-written="' + esc(items[i].written) + '"><div id="nq"></div></div>';
    const el = root.querySelector("#nq");
    q = numberQuestion(el, items[i], mode, { head, onAnswer: a => answered(el, a) });
  }

  function answered(el, a) {
    const it = items[i];
    const e = noteNumberAnswer(it, mode, a, sessionId);
    outcome.push({ it, ok: !!a.correct });
    const after = el.querySelector("#nq-after");
    after.innerHTML = (a.correct ? '<p class="feedback good">' + bi(d.copy.right) + "</p>" : '<p class="feedback try">' + bi(d.copy.wrong) + "</p>" + (e ? shortCard(e) : "")) +
      sayItLikeThis(it) + button({ en: d.copy.next.en, vi: d.copy.next.vi, kind: "primary sticky", id: "nq-next" });
    after.querySelector("#nq-next").onclick = () => { cleanup(); i++; i < items.length ? show() : finish(); };
  }

  function finish() {
    cleanup();
    prog.rounds[mode] = (prog.rounds[mode] || 0) + 1;
    prog.last = new Date().toISOString();
    prog.history = prog.history.concat([{ id: sessionId, date: prog.last, mode, values: outcome.map(o => o.it.written) }]).slice(-30);
    save();
    const other = mode === "listen" ? "say" : "listen";
    root.innerHTML = '<div class="screen drill numbers done">' +
      '<div class="big-emoji" aria-hidden="true">✅</div><h1>' + bi(d.copy.roundDone) + "</h1>" +
      '<ul class="drill-list number-values">' + outcome.map(o => "<li><b>" + esc(o.it.written) + "</b> · " + esc(o.it.spoken) + "</li>").join("") + "</ul>" +
      '<p class="rounds">' + roundsLine(prog.rounds, d) + "</p>" +
      '<p class="muted">' + bi(d.copy.roundNote) + "</p>" +
      button({ en: d.copy.again.en, vi: d.copy.again.vi, kind: "primary", id: "nm-again" }) +
      button({ en: d.copy.otherMode.en + " · " + d.modes[other].en, vi: d.copy.otherMode.vi + " · " + d.modes[other].vi, icon: d.modes[other].icon, kind: "secondary", id: "nm-other" }) +
      button({ en: d.copy.back.en, vi: d.copy.back.vi, kind: "secondary", id: "nm-back" }) + "</div>";
    root.querySelector("#nm-again").onclick = () => renderNumbers(root, go, mode);
    root.querySelector("#nm-other").onclick = () => go("#/numbers/" + other);
    root.querySelector("#nm-back").onclick = () => go("#/numbers");
  }

  show();
  return { destroy: cleanup };
}
