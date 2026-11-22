import { state, activeProfile } from "../storage.js";
import * as srs from "../srs.js";
import { todayRecord, goalProgress, dayStatus, toMinutes } from "../retention.js";
import { loadAllPacks } from "../content-loader.js";
import { packProgress } from "../engine/lesson-engine.js";
import { today, addDays, parseKey } from "../date.js";
import { esc, bi, biVi, button } from "./dom.js";
import { avatar, guideId } from "./characters.js";
import { packVisible, isSimple } from "../admin-config.js";
import { lockedForMe, lockReason, emptyNote } from "./packs.js";
import { startIndex } from "../learning/placement.js";
import { loadNumbers, withNumbersEntry } from "../learning/numbers-ui.js";

export function goalRing(progress, label) {
  const r = 52, c = 2 * Math.PI * r;
  return '<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="' + esc(label) + '">' +
    '<circle cx="60" cy="60" r="' + r + '" class="ring-bg"/>' +
    '<circle cx="60" cy="60" r="' + r + '" class="ring-fg" stroke-dasharray="' + c + '" stroke-dashoffset="' + (c * (1 - progress)) + '"' + (progress > 0 ? "" : ' stroke-opacity="0"') + "/>" +
    "</svg>";
}

export function weekStrip() {
  const names = ["S", "M", "T", "W", "T", "F", "S"];
  let out = '<div class="week">';
  for (let i = 6; i >= 0; i--) {
    const k = addDays(today(), -i);
    const st = dayStatus(k);
    out += '<div class="day ' + st + (i === 0 ? " now" : "") + '"><span class="dn">' + names[parseKey(k).getDay()] + "</span>" +
      '<span class="dot">' + (st === "done" ? "✓" : st === "frozen" ? "❄" : "") + "</span></div>";
  }
  return out + "</div>";
}

// Continue: the first pack whose role-plays are not all done yet, else the least recently practised.
export function nextPack(packs) {
  const todo = p => packProgress(p.id).roleplays.length < p.roleplays.length;
  return packs.slice(startIndex(packs)).find(todo) || packs.find(todo) ||
    packs.slice().sort((a, b) => (packProgress(a.id).last || "").localeCompare(packProgress(b.id).last || ""))[0];
}

export function packPercent(p) {
  const pp = packProgress(p.id);
  const rp = Math.min(pp.roleplays.length, p.roleplays.length);
  return { rp, total: p.roleplays.length, lessons: pp.lessons, frac: rp / p.roleplays.length };
}

const FLAME = '<span class="flame" aria-hidden="true"><svg viewBox="0 0 28 32"><path class="fl-o" d="M14 1 C16 8 25 12 25 21 A11 11 0 0 1 3 21 C3 15 7 12 8 7 C10 10 11 12 12 12 C12 8 12 5 14 1 Z" fill="#e8562a"/>' +
  '<path class="fl-i" d="M14 14 C15 18 20 20 20 24 A6 6 0 0 1 8 24 C8 21 10 20 11 17 C12 19 13 19 13.5 19 C13.5 17 13 16 14 14 Z" fill="#f8c33c"/></svg></span>';

export async function renderHome(root, go) {
  const packs = (await loadAllPacks()).filter(p => packVisible(p.id));
  await loadNumbers().catch(e => console.warn(e));
  const open = packs.filter(p => !lockedForMe(p));
  if (isSimple()) return renderSimpleHome(root, go, open);
  const rec = todayRecord();
  const mins = toMinutes(rec.sec);
  const goal = state.settings.goalMin;
  const due = srs.dueCount();
  const next = nextPack(open);
  const np = next && packPercent(next);
  const greet = rec.goalMet
    ? bi("Goal done today. Great work!", "Hôm nay đã xong mục tiêu. Giỏi lắm!")
    : rec.sec > 0 ? bi("Welcome back! Let's keep going.", "Chào mừng trở lại! Mình học tiếp nhé.")
    : bi("Hi! Ready for today's practice?", "Chào bạn! Sẵn sàng luyện tập hôm nay chưa?");

  root.innerHTML =
    '<div class="screen dash">' +
      avatar(guideId(), rec.goalMet ? "happy" : "greeting", { cls: "sm", say: greet }) +
      '<section class="today-card">' +
        '<div class="ring-wrap">' + goalRing(goalProgress(), mins + " / " + goal + " min") +
          '<div class="ring-label">' + (rec.goalMet ? "✓" : "<b>" + mins + "</b>/" + goal) + '<span class="vi">' + (rec.goalMet ? "Xong!" : "phút") + "</span></div></div>" +
        '<div class="today-text">' +
          "<h2>" + bi("Today's goal", "Mục tiêu hôm nay") + "</h2>" +
          '<div class="streak' + (state.streak.count ? "" : " cold") + '">' + FLAME + ' <b>' + state.streak.count + "</b> " + bi("day streak", "ngày liên tiếp") + "</div>" +
          '<div class="freeze">❄️ ' + state.streak.freezes + " " + bi("freeze days", "ngày được nghỉ") + "</div>" +
        "</div>" + weekStrip() +
      "</section>" +
      (next ? '<section class="next-card">' +
        '<div class="next-icon" aria-hidden="true">' + esc(next.icon) + "</div>" +
        '<div class="eyebrow">' + bi(np.lessons ? "Continue" : "Next lesson", np.lessons ? "Học tiếp" : "Bài tiếp theo") + "</div>" +
        "<h2>" + bi(next.title) + "</h2>" +
        '<p class="muted">' + esc(next.canDo.en) + '<span class="vi">' + esc(next.canDo.vi) + "</span></p>" +
        '<div class="pbar"><span style="width:' + Math.round(np.frac * 100) + '%"></span></div>' +
        '<p class="tiny muted">' + np.rp + "/" + np.total + " " + bi("role-plays done", "phần đóng vai đã xong") + "</p>" +
        button({ en: "Continue", vi: "Học tiếp – " + next.title.vi, icon: "▶", kind: "primary", id: "home-start" }) +
      "</section>" : emptyNote()) +
      '<h3 class="section-h">' + bi("Your situations", "Các tình huống của bạn") + "</h3>" +
      '<div class="pack-list">' + withNumbersEntry(packs, packs.map(p => {
        const pc = packPercent(p);
        const lk = lockedForMe(p);
        return '<button class="pack-item small' + (lk ? " locked" : "") + '" data-pack="' + esc(p.id) + '"><span class="pack-ico" aria-hidden="true">' + esc(p.icon) + "</span>" +
          '<span class="pack-txt"><b>' + esc(p.title.en) + '</b><span class="vi">' + pc.rp + "/" + pc.total + " role-plays · " + pc.lessons + " " + (pc.lessons === 1 ? "lesson" : "lessons") + "</span>" +
          (lk ? '<span class="tiny lock-why">🔒 ' + bi(lockReason(p)) + "</span>" : '<span class="pbar thin"><span style="width:' + Math.round(pc.frac * 100) + '%"></span></span>') + "</span>" +
          (lk ? '<span class="lock-ico" aria-label="Locked / Đã khoá">🔒</span>' : pc.frac >= 1 ? '<span class="tick">✓</span>' : '<span class="chev">›</span>') + "</button>";
      })) + "</div>" +
      button({ en: "Review" + (due ? " (" + due + ")" : ""), vi: due ? "Ôn tập " + due + " thẻ" : "Ôn tập", icon: "🔁", kind: "secondary", id: "home-review" }) +
    "</div>";
  if (next) root.querySelector("#home-start").onclick = () => go("#/lesson/" + next.id);
  root.querySelector("#home-review").onclick = () => go("#/review");
  root.querySelectorAll("[data-pack]").forEach(b => b.onclick = () => go("#/pack/" + b.dataset.pack));
  root.querySelectorAll("[data-numbers]").forEach(b => b.onclick = () => go("#/numbers"));
}

// Simple Home: the same data as the full dashboard, filtered to three big choices (Continue, Review when due, SOS)
// plus Mai's greeting and one streak line. Never writes learning data.
function renderSimpleHome(root, go, open) {
  const p = activeProfile();
  const next = nextPack(open);
  const due = srs.dueCount() > 0;
  const n = state.streak.count;
  root.innerHTML =
    '<div class="screen dash simple-home">' +
      avatar(guideId(), "greeting", { cls: "sm", say: p ? biVi("Hi " + p.name + "!", "Chào " + p.name + "!") : biVi("Hi there!", "Chào bạn!") }) +
      '<p class="s-streak' + (n ? "" : " cold") + '"><span aria-hidden="true">🔥</span> <b>' + n + "</b> " + biVi("day streak", "ngày liên tiếp") + "</p>" +
      (next ? button({ en: "Continue", vi: "Học tiếp", icon: "▶", kind: "primary big", id: "home-start", viFirst: true }) : emptyNote()) +
      (due ? button({ en: "Review", vi: "Ôn tập", icon: "🔁", kind: "secondary big", id: "home-review", viFirst: true }) : "") +
      (next ? button({ en: "SOS · show the phone", vi: "Cứu nguy", icon: "🆘", kind: "sos big", id: "home-sos", viFirst: true }) : "") +
    "</div>";
  if (next) {
    root.querySelector("#home-start").onclick = () => go("#/lesson/" + next.id);
    root.querySelector("#home-sos").onclick = () => go("#/sos-show/" + next.id);
  }
  if (due) root.querySelector("#home-review").onclick = () => go("#/review");
}
