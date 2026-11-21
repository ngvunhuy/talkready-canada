// Presentation-only motion layer. Watches the rendered DOM and adds animation hooks
// (step transitions, character reactions, completion confetti, progress ring).
// Reads nothing from storage and changes no app state.
import { characterSVG, guideId } from "./characters.js";

const view = document.getElementById("view");
const reduce = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
const seen = new WeakSet();
let lastStep = "";

const once = el => (seen.has(el) ? false : (seen.add(el), true));
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

function stepKey(body) {
  const name = view.querySelector("#lesson-step");
  const counter = body.querySelector(":scope > .counter");
  return [name && name.textContent, counter && counter.textContent,
    !!body.querySelector(".rp-intro"), !!body.querySelector(".goal.done"), !!body.querySelector(".finish")].join("|");
}

function stepTransition() {
  const body = view.querySelector("#lesson-body");
  if (!body) { lastStep = ""; return; }
  const key = stepKey(body);
  if (key === lastStep) return;
  const first = !lastStep;
  lastStep = key;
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
  const scope = fb.closest("#lesson-body, .screen") || view;
  const char = Array.from(scope.querySelectorAll(".char")).find(c => !c.classList.contains("fb-char"));
  if (char) {
    if (!ok) {
      replay(char, "encourage");
      setTimeout(() => char.classList.remove("encourage"), 1800);
    } else if (char.dataset.mood !== "happy") {
      replay(char, "bump");
    }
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

const COLORS = ["#d62828", "#f6c343", "#1f7a4d", "#2b6cb0", "#f08aa0"];
function confetti(finish) {
  window.scrollTo(0, 0);
  if (reduce.matches) return;
  const box = document.createElement("div");
  box.className = "confetti";
  box.setAttribute("aria-hidden", "true");
  for (let k = 0; k < 18; k++) {
    const a = (-165 + (150 * k) / 17 + (Math.random() * 10 - 5)) * Math.PI / 180;
    const d = 70 + Math.random() * 80;
    const i = document.createElement("i");
    i.style.setProperty("--x", Math.round(Math.cos(a) * d) + "px");
    i.style.setProperty("--y", Math.round(Math.sin(a) * d) + "px");
    i.style.setProperty("--r", Math.round(Math.random() * 540 - 270) + "deg");
    i.style.setProperty("--d", Math.round(Math.random() * 140) + "ms");
    i.style.setProperty("--c", COLORS[k % COLORS.length]);
    box.appendChild(i);
  }
  finish.prepend(box);
  setTimeout(() => box.remove(), 1200);
}

function ring(fg) {
  if (reduce.matches || fg.getAttribute("stroke-opacity") === "0") return;
  const target = fg.getAttribute("stroke-dashoffset");
  const full = fg.getAttribute("stroke-dasharray");
  fg.style.transition = "none";
  fg.style.strokeDashoffset = full;
  fg.getBoundingClientRect();
  fg.style.transition = "";
  fg.classList.add("ring-anim");
  requestAnimationFrame(() => requestAnimationFrame(() => { fg.style.strokeDashoffset = target; }));
}

function scan() {
  stepTransition();
  view.querySelectorAll(".feedback.good, .feedback.try").forEach(el => once(el) && react(el));
  view.querySelectorAll(".finish").forEach(el => once(el) && confetti(el));
  view.querySelectorAll(".ring-fg").forEach(el => once(el) && ring(el));
}

if (view) {
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; scan(); });
  }).observe(view, { childList: true, subtree: true });
  scan();
}
