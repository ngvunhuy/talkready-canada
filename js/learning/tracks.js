// B-3 level-track surfaces (Home + progress Map). Read-only: everything is computed from state that already exists.
//  - Words known: a pack target word counts once its card's `reps` (successful Review recalls, written only by the
//    inferred-grade engine) reaches KNOWN_RECALLS. A miss steps the card back one rung (reps 2 → 1), so a word at 2
//    leaves the count until the next successful recall; a word higher up stays. Cards of packs not loaded (first
//    offline open) still count; the total is then not shown, since it would be the downloaded lessons only. "Đã biết" alone never counts (it only defers the card).
//    A word that is a target in several lessons is one word: known when any of its cards is.
//  - Survival track: café tasks performed = role-plays whose task was reached (rpEarned), one line per task.
//  - Level track: words known + café tasks done without help (`free`: reached at Standard/Challenge with no Hint, no SOS).
//    A level is never read from lessons finished, and no level is ever promised by a date.
import { state } from "../storage.js";
import { key, splitKey, wordCardId, isWordCard } from "../srs.js";
import { indexedPackIds } from "../content-loader.js";
import { taskFor, rpEarned, earnedRoleplays } from "./real-world.js";
import { esc, bi, biVi } from "../ui/dom.js";

export const KNOWN_RECALLS = 2;
export const isFoundations = p => /^foundations-/.test(p.id);
export const isCafe = p => /^cafe-/.test(p.id);
export const isWestos = p => /^westos-/.test(p.id);
export const isMarket = p => /^market-/.test(p.id);
export const isBakery = p => /^bakery-/.test(p.id);
export const TRACK_SECTIONS = [
  { id: "foundations", icon: "🌱", en: "Foundations · Stage A", vi: "Nền tảng · Giai đoạn A", test: isFoundations },
  { id: "cafe", icon: "☕", en: "The café", vi: "Quán cà phê", test: isCafe },
  { id: "westos", icon: "🍕", en: "Westos Pizza", vi: "Quán pizza Westos", test: isWestos },
  { id: "market", icon: "🛒", en: "Supermarket", vi: "Siêu thị", test: isMarket },
  { id: "bakery", icon: "🥐", en: "Bakery", vi: "Tiệm bánh", test: isBakery },
  { id: "regina", icon: "🍁", en: "Around Regina", vi: "Quanh thành phố Regina", test: p => !isFoundations(p) && !isCafe(p) && !isWestos(p) && !isMarket(p) && !isBakery(p) },
];

export const cardKnown = c => !!c && (+c.reps || 0) >= KNOWN_RECALLS;

export function wordsKnown(packs, s = state, ids = indexedPackIds()) {
  const cards = new Map(); // word -> its card keys, one per lesson that targets it
  for (const p of packs || []) for (const w of (p && p.words) || []) {
    if (!w || !w.word) continue;
    const id = wordCardId(w.word);
    if (!cards.has(id)) cards.set(id, []);
    cards.get(id).push(key(p.id, id));
  }
  const srs = (s && s.srs) || {};
  const loaded = new Set((packs || []).filter(Boolean).map(p => p.id));
  const known = new Set([...cards].filter(([, ks]) => ks.some(k => cardKnown(srs[k]))).map(([id]) => id));
  for (const k in srs) {
    const [pid, id] = splitKey(k);
    if (!loaded.has(pid) && ids.includes(pid) && isWordCard(id) && cardKnown(srs[k])) known.add(id);
  }
  const words = [...known].map(id => id.slice(2));
  return { known: words.length, total: cards.size, partial: ids.some(id => !loaded.has(id)), words };
}

// App-wide order of role-play task completions (Survival "newest first" needs more than the day).
export const nextTaskSeq = (s = state) => 1 + Object.values(s.packs || {}).reduce((m, pp) =>
  Object.values((pp && pp.rp) || {}).reduce((n, r) => Math.max(n, (r && +r.doneSeq) || 0), m), 0);

// One line per performed café task (the pack's or role-play's taskOutcome, as said on the completion screen), newest first.
export function survivalTasks(packs, s = state) {
  const out = [];
  for (const p of (packs || []).filter(isCafe)) {
    const rec = s.packs && s.packs[p.id];
    for (const id of earnedRoleplays(rec)) {
      const t = taskFor(p, (p.roleplays || []).find(r => r.id === id));
      if (!t || !t.en) continue;
      const r = (rec.rp && rec.rp[id]) || {};
      const last = r.done || r.last || rec.last || "", seq = +r.doneSeq || 0;
      const o = out.find(x => x.en === t.en);
      if (o) { if (r.free) o.free = true; if (seq > o.seq || (seq === o.seq && last > o.last)) Object.assign(o, { packId: p.id, rp: id, last, seq }); continue; }
      out.push({ packId: p.id, rp: id, en: t.en, vi: t.vi, last, seq, free: !!r.free });
    }
  }
  // Newest completion first; records from before doneSeq (seq 0) follow, by day.
  return out.sort((a, b) => (b.seq - a.seq) || (b.last > a.last ? 1 : b.last < a.last ? -1 : 0));
}

// A run that counts towards the Level track: the task reached with the model answers hidden (Standard or Challenge)
// and no Hint (the Vietnamese hint + model answer) or SOS card opened, and no reply passed after the model line was shown.
export const unaided = (fb, level) => !!(fb && fb.reached && level >= 2 && !fb.hints && !fb.sos && !fb.assisted);
export const freeEarned = (rec, id) => rpEarned(rec, id) && !!(rec.rp && rec.rp[id] && rec.rp[id].free);

export function tracks(packs, s = state) {
  const words = wordsKnown(packs, s), tasks = survivalTasks(packs, s);
  return { words, tasks, free: tasks.filter(t => t.free).length };
}

// The shared card (Home Full + Simple, Map). opts.all: every task line (Map); otherwise the newest three.
export function tracksHTML(t, opts = {}) {
  const b = opts.simple ? biVi : bi, n = t.words.known, lines = opts.all ? t.tasks : t.tasks.slice(0, 3);
  return '<section class="card tracks" id="' + (opts.id || "tracks") + '">' +
    '<div class="tr-words"><span class="tr-big" aria-hidden="true">' + n + "</span><div>" +
      "<b>" + b("You know " + n + (n === 1 ? " word" : " words"), "Bạn đã biết " + n + " từ") + "</b>" +
      '<span class="tiny muted">' + b((t.words.partial ? "" : "of " + t.words.total + " words in the café lessons. ") +
          "A word counts once you have remembered it " + KNOWN_RECALLS + " times in Review; forgetting it can take it off again.",
        (t.words.partial ? "" : "trong " + t.words.total + " từ của các bài ở quán cà phê. ") +
          "Một từ được tính khi bạn đã nhớ được nó " + KNOWN_RECALLS + " lần trong phần Ôn tập; nếu quên, từ đó có thể bị trừ ra.") + "</span>" +
    "</div></div>" +
    '<div class="tr-sec" id="' + (opts.id || "tracks") + '-survival"><div class="label">☕ ' + b("Café tasks you have done: " + t.tasks.length, "Việc ở quán bạn đã làm được: " + t.tasks.length) + "</div>" +
      (opts.all ? '<p class="tiny muted">' + b("Survival English at work (about CLB 1–2). A task counts when you finish its role-play and reach the goal.",
        "Tiếng Anh sinh tồn khi đi làm (khoảng CLB 1–2). Một việc được tính khi bạn đóng vai xong và đạt mục tiêu.") + "</p>" : "") +
      (lines.length ? '<ul class="tr-tasks">' + lines.map(l => '<li data-pack="' + esc(l.packId) + '"' + (l.free ? ' class="free"' : "") + ">✓ " + b(l.en, l.vi) +
        (l.free ? ' <span class="tr-free">' + b("without help", "không cần trợ giúp") + "</span>" : "") + "</li>").join("") + "</ul>"
        : '<p class="muted tiny">' + b("Finish a café role-play and reach its goal: the task you did shows up here.", "Đóng vai xong ở quán và đạt mục tiêu: việc bạn đã làm sẽ hiện ở đây.") + "</p>") +
    "</div>" +
    '<div class="tr-sec" id="' + (opts.id || "tracks") + '-level"><div class="label">🎯 ' + b("Done without help: " + t.free, "Làm được không cần trợ giúp: " + t.free) + "</div>" +
      '<p class="tiny muted">' + b("Your level (A1, A2) comes from the words you know and the tasks you do without the model answer, a hint or the SOS card, never from how many lessons you finished. Try a role-play at Standard or Challenge.",
        "Trình độ (A1, A2) dựa trên số từ bạn biết và những việc bạn làm được mà không cần câu mẫu, gợi ý hay thẻ cứu nguy, không dựa trên số bài đã học. Hãy thử đóng vai ở mức Tiêu chuẩn hoặc Thử thách.") + "</p>" +
    "</div></section>";
}
