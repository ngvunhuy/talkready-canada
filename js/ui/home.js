import { state } from "../storage.js";
import * as srs from "../srs.js";
import { todayRecord, goalProgress, dayStatus } from "../retention.js";
import { loadAllPacks } from "../content-loader.js";
import { packProgress } from "../engine/lesson-engine.js";
import { today, addDays, parseKey } from "../date.js";
import { esc, bi, button } from "./dom.js";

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

export function nextPack(packs) {
  return packs.find(p => packProgress(p.id).lessons === 0) ||
    packs.slice().sort((a, b) => (packProgress(a.id).last || "").localeCompare(packProgress(b.id).last || ""))[0];
}

export async function renderHome(root, go) {
  const packs = await loadAllPacks();
  const rec = todayRecord();
  const mins = Math.floor(rec.sec / 60);
  const goal = state.settings.goalMin;
  const due = srs.dueCount();
  const next = nextPack(packs);
  const pp = packProgress(next.id);

  root.innerHTML =
    '<div class="screen">' +
      '<section class="today-card">' +
        '<div class="ring-wrap">' + goalRing(goalProgress(), mins + " / " + goal + " min") +
          '<div class="ring-label">' + (rec.goalMet ? "✓" : "<b>" + mins + "</b>/" + goal) + '<span class="vi">' + (rec.goalMet ? "Xong!" : "phút") + "</span></div></div>" +
        '<div class="today-text">' +
          "<h2>" + (rec.goalMet ? bi("Daily goal done!", "Đã xong mục tiêu hôm nay!") : bi("Today's goal: " + goal + " min", "Mục tiêu hôm nay: " + goal + " phút")) + "</h2>" +
          '<div class="streak">🔥 <b>' + state.streak.count + "</b> " + bi("day streak", "ngày liên tiếp") + "</div>" +
          '<div class="freeze">❄️ ' + state.streak.freezes + " " + bi("freeze days", "ngày được nghỉ") + "</div>" +
        "</div>" + weekStrip() +
      "</section>" +
      '<section class="next-card">' +
        '<div class="next-icon" aria-hidden="true">' + esc(next.icon) + "</div>" +
        '<div class="eyebrow">' + bi(pp.lessons ? "Practise again" : "Next lesson", pp.lessons ? "Luyện lại" : "Bài tiếp theo") + "</div>" +
        "<h2>" + bi(next.title) + "</h2>" +
        '<p class="muted">' + esc(next.canDo.en) + '<span class="vi">' + esc(next.canDo.vi) + "</span></p>" +
        button({ en: "Start lesson", vi: "Bắt đầu học", icon: "▶", kind: "primary", id: "home-start" }) +
      "</section>" +
      '<div class="row2">' +
        button({ en: "Review" + (due ? " (" + due + ")" : ""), vi: due ? "Ôn tập " + due + " thẻ" : "Ôn tập", icon: "🔁", kind: "secondary", id: "home-review" }) +
        button({ en: "Situations", vi: "Tình huống", icon: "🗺️", kind: "secondary", id: "home-packs" }) +
      "</div>" +
    "</div>";
  root.querySelector("#home-start").onclick = () => go("#/lesson/" + next.id);
  root.querySelector("#home-review").onclick = () => go("#/review");
  root.querySelector("#home-packs").onclick = () => go("#/packs");
}
