// Presentation-only motion layer. Watches the rendered DOM and adds animation hooks
// (step transitions, lesson companion, character reactions, completion moment, progress ring).
// Reads nothing from storage and changes no app state; ids and data attributes are never touched.
import { characterSVG, guideId, getCharacter } from "./characters.js";
import { bi, esc } from "./dom.js";
import { loadPack, resolve } from "../content-loader.js";
import { play as sfx, playWhenQuiet } from "./sfx.js";
import { playing as recordingPlaying } from "../speech/audio.js";
import { rpWellLine } from "../engine/roleplay-feedback.js";

const view = document.getElementById("view");
const root = document.documentElement;
const reduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
const seen = new WeakSet();
let lastStep = "";
let stepsSeen = new Set();

const once = el => (seen.has(el) ? false : (seen.add(el), true));
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

// Only one character on screen runs the idle rig (breathe + blink), so the rig never exceeds
// three concurrent animations (breathe, blink, one reaction).
const LEAD = ".companion .char, .finish .char, .scene .char, .hero-mai, .dash > .char, .center-screen .char, .empty-char .char";
function pickLead() {
  const lead = view.querySelector(LEAD) || view.querySelector(".char:not(.fb-char)");
  view.querySelectorAll(".char.alive").forEach(c => c !== lead && c.classList.remove("alive"));
  if (lead) lead.classList.add("alive");
}

// ---------- Lesson companion: Mai sits at the top of every step and reacts to its state ----------
const SAY = {
  step: [["You've got this. One step at a time.", "Bạn làm được mà. Từng bước một nhé."],
    ["Listen first, then try. No rush.", "Nghe trước, rồi thử. Không vội đâu."],
    ["Nice and easy – I'm right here.", "Cứ từ từ – có mình ở đây."]],
  good: [["Yes! That's it.", "Đúng rồi! Giỏi lắm."], ["Perfect – just like in real life.", "Tuyệt – y như ngoài đời thật."], ["Great job!", "Làm tốt lắm!"]],
  try: [["Almost! Look at the model answer.", "Gần đúng rồi! Xem câu mẫu nhé."], ["That's okay – mistakes help you learn.", "Không sao – sai giúp mình học."], ["Good try! Let's look together.", "Thử tốt lắm! Mình cùng xem nhé."]],
  speak: [["Your turn – speak when you're ready.", "Đến lượt bạn – sẵn sàng thì nói nhé."]],
};
export function goodSay(packId) {
  const id = packId || (location.hash.match(/^#\/(?:lesson|roleplay)\/([\w-]+)/) || [])[1] || "";
  const mid = /^cafe-/.test(id) ? ["Perfect – just like a real café.", "Tuyệt – y như ở quán thật."]
    : /^westos-/.test(id) ? ["Perfect – just like a real shift at Westos.", "Tuyệt – y như một ca làm thật ở Westos."]
    : /^market-/.test(id) ? ["Perfect – just like a real shift at the store.", "Tuyệt – y như một ca làm thật ở siêu thị."]
    : /^bakery-/.test(id) ? ["Perfect – just like a real shift at the bakery.", "Tuyệt – y như một ca làm thật ở tiệm bánh."]
    : SAY.good[1];
  return [SAY.good[0], mid, SAY.good[2]];
}
const pick = (arr, n) => arr[n % arr.length];
let sayCount = 0;

function companion() {
  const lesson = view.querySelector(".lesson");
  const body = view.querySelector("#lesson-body");
  if (!lesson || !body) return null;
  let box = lesson.querySelector(":scope > .companion");
  if (!box) {
    const id = guideId();
    if (!id || !characterSVG(id, "listening")) return null;
    box = document.createElement("div");
    box.className = "companion";
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = '<div class="char sm" data-char="' + id + '" data-mood="greeting"><div class="char-art">' + characterSVG(id, "greeting") + "</div></div>" +
      '<div class="companion-say"></div>';
    body.before(box);
  }
  return box;
}

function companionSet(state, mood) {
  const box = companion();
  if (!box) return;
  const char = box.querySelector(".char");
  const list = state === "good" ? goodSay() : state === "step" && view.querySelector("#sc-mic, #sh-rec, #rp-start") ? SAY.speak : SAY[state];
  const [en, vi] = pick(list, sayCount++);
  box.dataset.state = state;
  box.querySelector(".companion-say").innerHTML = bi(en, vi);
  if (char.dataset.mood !== mood) {
    char.dataset.mood = mood;
    char.querySelector(".char-art").innerHTML = characterSVG(char.dataset.char, mood);
  }
  if (state === "good") replay(char, "bump");
  if (state === "try") { replay(char, "encourage"); setTimeout(() => char.classList.remove("encourage"), 1800); }
}

function stepKey(body) {
  const name = view.querySelector("#lesson-step");
  const counter = body.querySelector(":scope > .counter");
  return [name && name.textContent, counter && counter.textContent,
    !!body.querySelector(".rp-intro"), !!body.querySelector(".goal.done"), !!body.querySelector(".finish")].join("|");
}

function stepTransition() {
  const body = view.querySelector("#lesson-body");
  if (!body) { lastStep = ""; stepsSeen = new Set(); return; }
  const key = stepKey(body);
  if (key === lastStep) return;
  const first = !lastStep;
  lastStep = key;
  const name = view.querySelector("#lesson-step");
  if (name && !body.querySelector(".finish")) stepsSeen.add(name.childNodes[0] ? name.childNodes[0].textContent.trim() : name.textContent);
  companionSet("step", first ? "greeting" : "listening");
  if (!first) replay(body, "step-in");
}

function miniGuide(mood) {
  const id = guideId();
  const svg = id ? characterSVG(id, mood) : "";
  if (!svg) return null;
  const s = document.createElement("span");
  s.className = "char fb-char";
  s.dataset.char = id;
  s.dataset.mood = mood;
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = '<span class="char-art">' + svg + "</span>";
  return s;
}

function react(fb) {
  const ok = fb.classList.contains("good");
  if (ok && !fb.closest('[data-state$="partial"]')) sfx("success"); // only a full pass; a mistake or a partial answer never makes a sound
  if (view.querySelector("#lesson-body")) {
    companionSet(ok ? "good" : "try", ok ? "happy" : "listening");
    if (ok) litKeywords(fb.closest("#lesson-body"));
    const sceneChar = fb.closest("#lesson-body").querySelector(".scene .char");
    if (sceneChar && !ok) { replay(sceneChar, "encourage"); setTimeout(() => sceneChar.classList.remove("encourage"), 1800); }
    return;
  }
  const scope = fb.closest(".screen") || view;
  const char = Array.from(scope.querySelectorAll(".char")).find(c => !c.classList.contains("fb-char"));
  if (char) {
    if (!ok) { replay(char, "encourage"); setTimeout(() => char.classList.remove("encourage"), 1800); }
    else if (char.dataset.mood !== "happy") replay(char, "bump");
    return;
  }
  const face = miniGuide(ok ? "happy" : "listening");
  if (!face) return;
  const text = document.createElement("span");
  text.className = "fb-text";
  while (fb.firstChild) text.appendChild(fb.firstChild);
  fb.append(face, text);
  fb.classList.add("has-fb-char");
  if (!ok) requestAnimationFrame(() => face.classList.add("encourage"));
}

// Correct moment: keyword chips and the right option light up one after another.
function litKeywords(scope) {
  if (!scope) return;
  scope.querySelectorAll(".chip.ok, .option.correct, .answer-line.right .tile").forEach((el, i) => {
    el.style.setProperty("--lit", i * 70 + "ms");
    el.classList.add("lit");
  });
}

// ---------- Completion moment ----------
// A pack may replace any line with "finishWell": { "<key>": { "en", "vi" } }. The role-play line names the
// role-play's own counterpart and scene (set on .finish by the lesson engine): see rpWellLine.
const WELL = [
  ["roleplay", /role|đóng vai/i, null, null],
  ["say", /say it|speak|nói câu/i, "You spoke English on your own", "Bạn đã tự nói tiếng Anh"],
  ["dialogue", /conversation|dialogue|hội thoại/i, "You understood a real conversation", "Bạn đã nghe hiểu một đoạn hội thoại thật"],
  ["shadow", /shadow|nói theo/i, "You said the lines out loud", "Bạn đã nói to các câu"],
  ["phrases", /phrase|cụm/i, "You learned the key phrases", "Bạn đã học các cụm từ chính"],
];
const COLORS = ["#c8302a", "#f2b84b", "#2f6b4f", "#3a6ea5", "#f08aa0", "#e8562a"];
async function finishMoment(finish) {
  window.scrollTo(0, 0);
  const said = [];
  const names = Array.from(stepsSeen).join(" ");
  const m = location.hash.match(/^#\/lesson\/([\w-]+)$/);
  const pack = m ? await loadPack(m[1]).catch(() => null) : null;
  const over = (pack && pack.finishWell) || {};
  const d = finish.dataset;
  WELL.forEach(([key, re, en, vi]) => {
    if (!re.test(names) || said.length >= 3) return;
    if (key === "roleplay") {
      const line = rpWellLine(pack, d);
      if (line) said.push(bi(line.en, line.vi));
      return;
    }
    const o = over[key];
    said.push(o ? bi(o.en, o.vi) : bi(en, vi));
  });
  if (!said.length) said.push(bi("You finished every step", "Bạn đã hoàn thành mọi bước"));
  const card = document.createElement("div");
  card.className = "card well-card";
  card.innerHTML = '<div class="label">' + bi("What went well", "Điều bạn đã làm tốt") + '</div><ul class="ticks-well">' + said.map(s => "<li>" + s + "</li>").join("") + "</ul>";
  const h = finish.querySelector("h2");
  if (h) h.after(card);
  if (pack) finishStar(finish, pack);
  sfx("completion");
  if (reduce.matches) return;
  const box = document.createElement("div");
  box.className = "confetti";
  box.setAttribute("aria-hidden", "true");
  for (let k = 0; k < 12; k++) {
    const a = (-160 + (140 * k) / 11 + (Math.random() * 8 - 4)) * Math.PI / 180;
    const d = 80 + Math.random() * 70;
    const i = document.createElement("i");
    i.style.setProperty("--x", Math.round(Math.cos(a) * d) + "px");
    i.style.setProperty("--y", Math.round(Math.sin(a) * d) + "px");
    i.style.setProperty("--r", Math.round(Math.random() * 400 - 200) + "deg");
    i.style.setProperty("--d", Math.round(Math.random() * 120) + "ms");
    i.style.setProperty("--c", COLORS[k % COLORS.length]);
    box.appendChild(i);
  }
  finish.prepend(box);
  setTimeout(() => box.remove(), 1200);
}

// The scenario's own character takes Mai's place and cheers (happy); "her phrase of the day"
// (pack hero.phrase, else the first key phrase) replays with one tap through the shared [data-say] handler.
function finishStar(finish, pack) {
  const who = (pack.hero && pack.hero.character) || (pack.dialogue && pack.dialogue.character);
  const char = finish.querySelector(":scope > .char");
  if (char && who && getCharacter(who) && who !== char.dataset.char) {
    char.dataset.char = who;
    char.querySelector(".char-art").innerHTML = characterSVG(who, "happy");
    const name = char.querySelector(".char-name");
    if (name) name.innerHTML = esc(getCharacter(who).name) + '<span class="vi">' + esc(getCharacter(who).role.vi) + "</span>";
  }
  const ph = (pack.hero && pack.hero.phrase && resolve(pack, pack.hero.phrase)) || (pack.chunkPhrases || [])[0];
  const plain = finish.querySelector(":scope > p.muted.center");
  if (!ph || !plain) return;
  const pod = document.createElement("div");
  pod.className = "card pod";
  pod.id = "fin-pod";
  pod.innerHTML = '<div class="label">' + bi("Your phrase of the day", "Câu của bạn hôm nay") + "</div>" +
    '<button class="pod-play" id="fin-pod-play" data-say="' + esc(ph.en) + '" data-rate="1" aria-label="Listen / Nghe: ' + esc(ph.en) + '">' +
    '<span class="pod-ico" aria-hidden="true">🔊</span><span class="pod-txt"><span class="en big-en">' + esc(ph.en) + '</span><span class="vi">' + esc(ph.vi || "") + "</span></span></button>";
  plain.classList.add("tiny");
  plain.before(pod);
  pod.append(plain);
}

function ring(fg) {
  if (reduce.matches || fg.getAttribute("stroke-opacity") === "0") return;
  fg.classList.add("ring-anim"); // opacity fade only: stroke-dashoffset is never animated
}

// Gentle "your turn to speak" on the FIRST speaking turn of each step only: not on later role-play turns,
// later Say it items, Try again or Record again.
let cued = { body: null, step: "" };
function speakCue(el) {
  const body = view.querySelector("#lesson-body"), name = view.querySelector("#lesson-step");
  const step = name ? name.textContent : "";
  if (cued.body === body && cued.step === step) return;
  cued = { body, step };
  playWhenQuiet("attention", el);
}

function scan() {
  stepTransition();
  view.querySelectorAll(".feedback.good, .feedback.try").forEach(el => once(el) && react(el));
  view.querySelectorAll(".finish").forEach(el => once(el) && finishMoment(el));
  view.querySelectorAll(".ring-fg").forEach(el => once(el) && ring(el));
  view.querySelectorAll('#lesson-body .speak[data-state="idle"] #sc-mic, #lesson-body #sh-rec.btn').forEach(el => once(el) && speakCue(el));
  pickLead();
}

// Listening nod while audio plays: watch the speech synth / audio elements, never drive them.
const synth = window.speechSynthesis;
setInterval(() => {
  if (document.hidden) return;
  const playing = recordingPlaying() || !!(synth && synth.speaking) || Array.from(document.querySelectorAll("audio")).some(a => !a.paused);
  root.classList.toggle("audio-on", playing);
}, 250);

// Pause every animation while the tab is hidden.
const sync = () => root.classList.toggle("anim-paused", document.hidden);
document.addEventListener("visibilitychange", sync);
sync();

if (view) {
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; scan(); });
  }).observe(view, { childList: true, subtree: true });
  scan();
}
