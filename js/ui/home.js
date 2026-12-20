import { state } from "../storage.js";
import * as srs from "../srs.js";
import { todayRecord, goalProgress, dayStatus, toMinutes } from "../retention.js";
import { loadAllPacks } from "../content-loader.js";
import { packProgress } from "../engine/lesson-engine.js";
import { today, addDays, parseKey } from "../date.js";
import { esc, bi, biVi, button } from "./dom.js";
import { homeHero, loadGreetings } from "./hero.js";
import { packVisible, isSimple } from "../admin-config.js";
import { lockedForMe, lockReason, emptyNote } from "./packs.js";
import { startIndex } from "../learning/placement.js";
import { loadNumbers, withNumbersEntry } from "../learning/numbers-ui.js";
import { tracks, tracksHTML, TRACK_SECTIONS } from "../learning/tracks.js";
import { comebackLevel, comebackCard, wireComeback, freshPack, currentRecap, recapCard, wireRecap } from "./home-cards.js";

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

// Continue: the first pack whose role-plays are not all done yet (or lesson not done for no-roleplay Stage A packs), else the least recently practised.
export function nextPack(packs) {
  const todo = p => p.roleplays.length
    ? packProgress(p.id).roleplays.length < p.roleplays.length
    : packProgress(p.id).lessons < 1;
  return packs.slice(startIndex(packs)).find(todo) || packs.find(todo) ||
    packs.slice().sort((a, b) => (packProgress(a.id).last || "").localeCompare(packProgress(b.id).last || ""))[0];
}

export function packPercent(p) {
  const pp = packProgress(p.id);
  if (!p.roleplays.length) return { rp: pp.lessons ? 1 : 0, total: 1, lessons: pp.lessons, frac: pp.lessons ? 1 : 0 };
  const rp = Math.min(pp.roleplays.length, p.roleplays.length);
  return { rp, total: p.roleplays.length, lessons: pp.lessons, frac: rp / p.roleplays.length };
}

const FLAME = '<span class="flame" aria-hidden="true"><svg viewBox="0 0 28 32"><path class="fl-o" d="M14 1 C16 8 25 12 25 21 A11 11 0 0 1 3 21 C3 15 7 12 8 7 C10 10 11 12 12 12 C12 8 12 5 14 1 Z" fill="#e8562a"/>' +
  '<path class="fl-i" d="M14 14 C15 18 20 20 20 24 A6 6 0 0 1 8 24 C8 21 10 20 11 17 C12 19 13 19 13.5 19 C13.5 17 13 16 14 14 Z" fill="#f8c33c"/></svg></span>';

// A finished lesson with target words: its Study Script one tap from its card.
export const scriptLink = (p, s = state) => ((p.words || []).length && s.packs[p.id] && s.packs[p.id].lessons > 0
  ? '<button class="link script-link" data-script="' + esc(p.id) + '"><span aria-hidden="true">📖</span> ' + biVi("Study script", "Đọc lại bài") + "</button>" : "");

export async function renderHome(root, go) {
  const all = await loadAllPacks();
  srs.seedWords(all); // word cards for lessons finished before word data existed
  const packs = all.filter(p => packVisible(p.id));
  await Promise.all([loadNumbers().catch(e => console.warn(e)), loadGreetings()]);
  const open = packs.filter(p => !lockedForMe(p));
  if (isSimple()) return renderSimpleHome(root, go, open, packs, all);
  const rec = todayRecord();
  const mins = toMinutes(rec.sec);
  const goal = state.settings.goalMin;
  srs.seedWords(packs.filter(p => state.packs[p.id] && state.packs[p.id].lessons > 0));
  const due = srs.dueCount();
  const next = nextPack(open);
  const cb = comebackLevel(), fresh = freshPack(open, next), letter = currentRecap(packs, next);
  const welcomeCard = !state.onboarded ? '<section class="card welcome-card" id="home-welcome">' +
    '<div class="label">' + bi("First line with Mai", "Câu đầu tiên cùng Mai") + "</div>" +
    "<p>" + bi("Practise one real workplace line for café or Westos Pizza shifts – or pick any situation below.",
      "Luyện thử một câu tiếng Anh đi làm cho ca quán cà phê hoặc Westos Pizza – hoặc chọn bất kỳ tình huống nào bên dưới.") + "</p>" +
    button({ en: "Try your first line", vi: "Thử câu đầu tiên", icon: "🎤", kind: "secondary", id: "home-welcome-go" }) +
    "</section>" : "";
  root.innerHTML =
    '<div class="screen dash">' +
      homeHero(next, next ? button({ en: "Continue", vi: "Học tiếp", icon: "▶", kind: "primary", id: "home-start" }) : emptyNote()) +
      welcomeCard + recapCard(letter) + comebackCard(cb, { next, fresh }) +
      '<section class="today-card">' +
        '<div class="ring-wrap">' + goalRing(goalProgress(), mins + " / " + goal + " min") +
          '<div class="ring-label">' + (rec.goalMet ? "✓" : "<b>" + mins + "</b>/" + goal) + '<span class="vi">' + (rec.goalMet ? "Xong!" : "phút") + "</span></div></div>" +
        '<div class="today-text">' +
          "<h2>" + bi("Today's goal", "Mục tiêu hôm nay") + "</h2>" +
          (cb ? "" : '<div class="streak' + (state.streak.count ? "" : " cold") + '">' + FLAME + ' <b>' + state.streak.count + "</b> " + bi("day streak", "ngày liên tiếp") + "</div>") +
          '<div class="freeze">❄️ ' + state.streak.freezes + " " + bi("freeze days", "ngày được nghỉ") + "</div>" +
        "</div>" + weekStrip() +
      "</section>" +
      tracksHTML(tracks(all), { id: "home-tracks" }) +
      '<h3 class="section-h">' + bi("Your situations", "Các tình huống của bạn") + "</h3>" +
      button({ en: "My map", vi: "Bản đồ của tôi", icon: "🗺️", kind: "secondary", id: "home-map" }) +
      TRACK_SECTIONS.map(sec => {
        const list = packs.filter(sec.test);
        if (!list.length) return "";
        return '<section class="track-group" id="home-track-' + sec.id + '" data-track="' + sec.id + '">' +
          '<h4 class="track-h">' + sec.icon + " " + bi(sec.en, sec.vi) + "</h4>" +
          '<div class="pack-list">' + withNumbersEntry(list, list.map(p => {
            const pc = packPercent(p);
            const lk = lockedForMe(p);
            return '<button class="pack-item small' + (lk ? " locked" : "") + '" data-pack="' + esc(p.id) + '"><span class="pack-ico" aria-hidden="true">' + esc(p.icon) + "</span>" +
              '<span class="pack-txt"><b>' + esc(p.title.en) + '</b><span class="vi">' + pc.rp + "/" + pc.total + " role-plays · " + pc.lessons + " " + (pc.lessons === 1 ? "lesson" : "lessons") + "</span>" +
              (lk ? '<span class="tiny lock-why">🔒 ' + bi(lockReason(p)) + "</span>" : '<span class="pbar thin"><span style="width:' + Math.round(pc.frac * 100) + '%"></span></span>') + "</span>" +
              (lk ? '<span class="lock-ico" aria-label="Locked / Đã khoá">🔒</span>' : pc.frac >= 1 ? '<span class="tick">✓</span>' : '<span class="chev">›</span>') + "</button>" + scriptLink(p);
          })) + "</div></section>";
      }).join("") +
      button({ en: "Review" + (due ? " · " + due + " due now" : ""), vi: due ? "Ôn tập · " + due + " thẻ đến hạn" : "Ôn tập", icon: "🔁", kind: "secondary", id: "home-review" }) +
    "</div>";
  if (next) root.querySelector("#home-start").onclick = () => go("#/lesson/" + next.id);
  const wg = root.querySelector("#home-welcome-go");
  if (wg) wg.onclick = () => go("#/welcome");
  root.querySelector("#home-review").onclick = () => go("#/review");
  root.querySelector("#home-map").onclick = () => go("#/map");
  root.querySelectorAll("[data-pack]").forEach(b => b.onclick = () => go("#/pack/" + b.dataset.pack));
  root.querySelectorAll("[data-script]").forEach(b => b.onclick = () => go("#/script/" + b.dataset.script));
  root.querySelectorAll("[data-numbers]").forEach(b => b.onclick = () => go("#/numbers"));
  wireComeback(root, go, { next, fresh });
  wireRecap(root, letter, () => renderHome(root, go));
}

// Simple Home: the same data as the full dashboard, filtered to three big choices (Continue, Review when due, SOS),
// the latest finished lesson's Study Script link, the same words-known / tasks card as full Home and its My map link,
// under the hero (Mai greets by name, names the next step), plus one streak line. Never writes learning data.
function renderSimpleHome(root, go, open, packs, all) {
  const next = nextPack(open);
  const cb = comebackLevel(), fresh = freshPack(open, next), letter = currentRecap(packs, next);
  srs.seedWords(packs.filter(p => state.packs[p.id] && state.packs[p.id].lessons > 0));
  const due = srs.dueCount() > 0;
  const n = state.streak.count;
  const script = packs.filter(p => scriptLink(p)).sort((x, y) => String(state.packs[y.id].last || "").localeCompare(String(state.packs[x.id].last || "")))[0]; // the latest finished lesson's script
  root.innerHTML =
    '<div class="screen dash simple-home">' +
      homeHero(next, next ? button({ en: "Continue", vi: "Học tiếp", icon: "▶", kind: "primary big", id: "home-start", viFirst: true }) : emptyNote(),
        { simple: true, extra: recapCard(letter, { simple: true }) + comebackCard(cb, { next, fresh, simple: true }) }) +
      (cb ? "" : '<p class="s-streak' + (n ? "" : " cold") + '"><span aria-hidden="true">🔥</span> <b>' + n + "</b> " + biVi("day streak", "ngày liên tiếp") + "</p>") +
      (script ? scriptLink(script) : "") +
      (due ? button({ en: "Review", vi: "Ôn tập", icon: "🔁", kind: "secondary big", id: "home-review", viFirst: true }) : "") +
      button({ en: "SOS · show the phone", vi: "Cứu nguy", icon: "🆘", kind: "sos big", id: "home-sos", viFirst: true }) +
      tracksHTML(tracks(all), { id: "home-tracks", simple: true }) +
      '<button class="link map-link" id="home-map"><span aria-hidden="true">🗺️</span> ' + biVi("My map", "Bản đồ của tôi") + "</button>" +
    "</div>";
  if (next) root.querySelector("#home-start").onclick = () => go("#/lesson/" + next.id);
  root.querySelector("#home-map").onclick = () => go("#/map");
  root.querySelector("#home-sos").onclick = () => go("#/sos-show"); // general SOS card, not the lesson's repair phrases
  if (due) root.querySelector("#home-review").onclick = () => go("#/review");
  root.querySelectorAll("[data-script]").forEach(b => b.onclick = () => go("#/script/" + b.dataset.script));
  wireComeback(root, go, { next, fresh });
  wireRecap(root, letter, () => renderHome(root, go));
}
