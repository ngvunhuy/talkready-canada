// D-06 comeback card and D-08 weekly recap letter from Mai. Home only (inside the greeting block in Simple mode).
// Built from this profile's saved progress; never shows days missed, scores or comparisons.
import { state, save } from "../storage.js";
import { today, addDays, daysBetween, parseKey } from "../date.js";
import { esc, bi, biVi, button } from "./dom.js";
import { avatar, guideId } from "./characters.js";
import * as srs from "../srs.js";
import { packLevel } from "../levels.js";
import { taskFor } from "../learning/real-world.js";
import { openItems } from "../learning/weakness.js";

const activeDay = r => !!r && (r.goalMet || r.active || r.lessons > 0 || r.reviews > 0 || r.sec > 0);

// 0 = no comeback; 1 = one missed day; 2 = two or three; 3 = four or more. Streak and freeze rules are untouched.
export function comebackLevel(s = state, t = today()) {
  const r = (s.days || {})[t];
  if (r && (r.lessons > 0 || r.reviews > 0 || r.active)) return 0;
  const before = Object.keys(s.days || {}).filter(k => k < t && activeDay(s.days[k])).sort();
  if (!before.length) return 0;
  const missed = daysBetween(before[before.length - 1], t) - 1;
  return missed <= 0 ? 0 : missed === 1 ? 1 : missed <= 3 ? 2 : 3;
}

// "Start fresh" pack: the first open situation at the learner's current level.
export function freshPack(open, next) {
  const lvl = next ? packLevel(next) : null;
  return (lvl && open.find(p => packLevel(p) === lvl)) || open[0] || null;
}

export function comebackCard(level, { next, fresh, simple = false }) {
  if (!level) return "";
  const L = simple ? biVi : bi;
  const say = level === 1
    ? L("Welcome back! I'm happy to see you.", "Chào mừng bạn quay lại! Mai rất vui được gặp bạn.")
    : level === 2
      ? L("Welcome back! Let's warm up together, nice and easy.", "Chào mừng bạn quay lại! Mình cùng khởi động nhẹ nhàng nhé.")
      : L("Welcome back! Everything you learned is still here. Let's take it gently.", "Chào mừng bạn quay lại! Mọi thứ bạn đã học vẫn còn đây. Mình đi từ từ nhé.");
  const body = level === 1
    ? (next ? '<p class="cb-suggest">' + L("Today's suggestion: " + next.title.en, "Gợi ý hôm nay: " + next.title.vi) + "</p>" : "")
    : button({ en: "Gentle 3-minute review", vi: "Ôn nhẹ 3 phút", icon: "🌱", kind: "secondary" + (simple ? " big" : ""), id: "cb-review", viFirst: simple }) +
      (level === 3 && fresh ? button({ en: "Start fresh from " + fresh.title.en, vi: "Bắt đầu lại từ " + fresh.title.vi, icon: "🌅", kind: "secondary" + (simple ? " big" : ""), id: "cb-fresh", viFirst: simple }) : "");
  return '<div class="card comeback" id="home-comeback" data-level="' + level + '">' +
    '<p class="cb-say">' + say + "</p>" + body + "</div>";
}

export function wireComeback(root, go, { next, fresh }) {
  const r = root.querySelector("#cb-review"), f = root.querySelector("#cb-fresh");
  if (r) r.onclick = () => go(srs.dueCount() > 0 ? "#/review" : next ? "#/lesson/" + next.id : "#/review");
  if (f) f.onclick = () => go("#/lesson/" + fresh.id);
}

// ---- D-08 weekly letter ----
export const weekKey = (t = today()) => addDays(t, -parseKey(t).getDay()); // the Sunday on/before t

const IMPROVED = {
  listening: ["Your ears got sharper: phrases that used to slip past you are clear now.", "Tai bạn nghe tốt hơn: những câu trước đây bạn nghe sót, giờ đã rõ."],
  pronunciation: ["Your words came out clearer: sounds you used to trip on are smoother now.", "Bạn nói rõ hơn: những âm trước đây hay vấp giờ đã trôi chảy hơn."],
  vocabulary: ["You found the right words more easily: words you mixed up before now stick.", "Bạn tìm từ dễ hơn: những từ trước đây hay nhầm giờ đã nhớ."],
  grammar: ["Your sentences got tidier: small mistakes you made before are fixed now.", "Câu của bạn gọn gàng hơn: những lỗi nhỏ trước đây giờ đã sửa được."],
  communication: ["You kept the conversation going more easily, with fewer hints.", "Bạn giữ cuộc nói chuyện dễ dàng hơn, cần ít gợi ý hơn."],
};

// What the letter says, from this profile's last 7 days. null when there was no practice to write about.
export function buildRecap(packs, s = state, t = today()) {
  const from = addDays(t, -7);
  const names = [], seenPack = new Set(), seen = new Set();
  packs.forEach(p => {
    const rec = s.packs[p.id];
    if (!rec) return;
    let practised = rec.last && rec.last >= from, named = false;
    Object.entries(rec.rp || {}).forEach(([id, r]) => {
      if (!r || !r.last || r.last < from) return;
      practised = named = true;
      const t2 = taskFor(p, p.roleplays.find(x => x.id === id));
      const c = t2 ? (t2.can && t2.can.en ? t2.can : t2) : null;
      if (c && !seen.has(c.en)) { seen.add(c.en); names.push({ en: c.en, vi: c.vi }); }
    });
    if (practised) {
      seenPack.add(p.id);
      if (!named) names.push({ en: p.title.en, vi: p.title.vi });
    }
  });
  if (!seenPack.size) return null;
  const counts = {};
  Object.values((s.learn && s.learn.items) || {}).forEach(it => { if (it.resolved && it.resolved >= from) counts[it.type] = (counts[it.type] || 0) + 1; });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const imp = top && IMPROVED[top[0]] ? IMPROVED[top[0]]
    : ["You kept coming back to practise. That is how English sticks.", "Bạn vẫn quay lại luyện tập. Đó là cách tiếng Anh ở lại với bạn."];
  return { scenarios: seenPack.size, practised: names.slice(0, 5).map(({ en, vi }) => ({ en, vi })), improved: { en: imp[0], vi: imp[1], type: top ? top[0] : null } };
}

function suggestion(next, s = state) {
  if (openItems({}, s).length) return { en: "Next week: spend a few minutes on “Practise my mistakes”.", vi: "Tuần tới: dành vài phút cho “Luyện lại lỗi của tôi”." };
  if (next) return { en: "Next week: try " + next.title.en + ".", vi: "Tuần tới: thử " + next.title.vi + ".", pack: next.id };
  return { en: "Next week: replay your favourite role-play once.", vi: "Tuần tới: luyện lại một phần đóng vai bạn thích." };
}

// First Home open on/after Sunday writes this week's letter once; it shows until the learner closes it.
export function currentRecap(packs, next, s = state, t = today()) {
  const wk = weekKey(t);
  if (!s.recap || s.recap.week !== wk) {
    const r = buildRecap(packs, s, t);
    s.recap = { week: wk, day: t, closed: !r, letter: r ? Object.assign(r, { next: suggestion(next, s) }) : null };
    save();
  }
  return s.recap.closed ? null : s.recap.letter;
}

export function recapCard(letter, { simple = false } = {}) {
  if (!letter) return "";
  const L = simple ? biVi : bi;
  const n = letter.scenarios;
  return '<div class="card recap-letter" id="home-recap">' +
    '<div class="label">💌 ' + L("A letter from Mai", "Thư của Mai") + "</div>" +
    "<p>" + L("Dear friend, this week you practised " + n + (n === 1 ? " situation:" : " situations:"), "Bạn thân mến, tuần này bạn đã luyện " + n + " tình huống:") + "</p>" +
    '<ul class="recap-list">' + letter.practised.map(p => "<li>✓ " + L(p.en, p.vi) + "</li>").join("") + "</ul>" +
    '<p class="recap-improved">🌱 ' + L(letter.improved.en, letter.improved.vi) + "</p>" +
    '<p class="recap-next">➡️ ' + L(letter.next.en, letter.next.vi) + "</p>" +
    '<p class="recap-sign">' + L("See you soon, Mai", "Hẹn gặp lại, Mai") + "</p>" +
    '<div class="row2">' + button({ en: "Thanks, Mai", vi: "Cảm ơn Mai", kind: "secondary", id: "recap-close", viFirst: simple }) +
      button({ en: "Save as picture", vi: "Lưu thành ảnh", icon: "🖼️", kind: "secondary", id: "recap-share", viFirst: simple }) + "</div>" +
    "</div>";
}

// Optional: draw the letter on a canvas and share or download it. Nothing is sent anywhere by the app.
export function recapCanvas(letter) {
  const W = 1080, pad = 70, c = document.createElement("canvas");
  const lines = [["A letter from Mai", "Thư của Mai", 54, "#14213d"],
    ["This week you practised " + letter.scenarios + (letter.scenarios === 1 ? " situation:" : " situations:"), "Tuần này bạn đã luyện " + letter.scenarios + " tình huống:", 38, "#222"]]
    .concat(letter.practised.map(p => ["✓ " + p.en, p.vi, 36, "#222"]))
    .concat([["🌱 " + letter.improved.en, letter.improved.vi, 34, "#2e7d32"], ["➡️ " + letter.next.en, letter.next.vi, 34, "#222"], ["See you soon, Mai", "Hẹn gặp lại, Mai", 36, "#14213d"]]);
  const ctx = c.getContext("2d");
  const wrap = (text, size) => {
    ctx.font = size + "px sans-serif";
    const out = []; let cur = "";
    String(text).split(" ").forEach(w => { const tryL = cur ? cur + " " + w : w; if (ctx.measureText(tryL).width > W - pad * 2 && cur) { out.push(cur); cur = w; } else cur = tryL; });
    if (cur) out.push(cur);
    return out;
  };
  c.width = W; c.height = 3000;
  let y = pad;
  const draw = (dry) => {
    y = pad + 20;
    lines.forEach(([en, vi, size, color]) => {
      wrap(en, size).forEach(l => { if (!dry) { ctx.font = "bold " + size + "px sans-serif"; ctx.fillStyle = color; ctx.fillText(l, pad, y + size); } y += size * 1.3; });
      wrap(vi, size * 0.8).forEach(l => { if (!dry) { ctx.font = (size * 0.8) + "px sans-serif"; ctx.fillStyle = "#666"; ctx.fillText(l, pad, y + size * 0.8); } y += size * 1.1; });
      y += 24;
    });
  };
  draw(true);
  c.height = y + pad;
  ctx.fillStyle = "#fff8ee"; ctx.fillRect(0, 0, W, c.height);
  ctx.fillStyle = "#e9c46a"; ctx.fillRect(0, 0, W, 16);
  draw(false);
  return c;
}

export function wireRecap(root, letter, rerender) {
  const close = root.querySelector("#recap-close"), share = root.querySelector("#recap-share");
  if (close) close.onclick = () => { state.recap.closed = true; save(); rerender(); };
  if (share) share.onclick = () => recapCanvas(letter).toBlob(async blob => {
    const file = new File([blob], "talkready-letter.png", { type: "image/png" });
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) return await navigator.share({ files: [file] }); } catch (e) { if (e && e.name === "AbortError") return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, "image/png");
}
