// Situations list, situation page, phrasebook, SOS card and tips — all rendered from pack data.
import * as srs from "../srs.js";
import { loadAllPacks, loadPack, resolve } from "../content-loader.js";
import { warmPack } from "../speech/audio.js";
import { packProgress, lessonSteps } from "../engine/lesson-engine.js";
import { esc, bi, biVi, button, phraseCard, listenRow } from "./dom.js";
import { state, getLessonResume, clearLessonResume } from "../storage.js";
import { avatar, guideId } from "./characters.js";
import { packHero } from "./hero.js";
import { stampFor } from "./scenes.js";
import { cfg, packVisible, isSimple } from "../admin-config.js";
import { isLocked, packLevel, LEVELS, CAPS } from "../levels.js";
import { isStartHere, isReviewLater } from "../learning/placement.js";
import { loadNumbers, withNumbersEntry } from "../learning/numbers-ui.js";
import { numbersData } from "../learning/numbers.js";
import { missionCardHTML, wireMissions, rpEarned } from "../learning/real-world.js";
import { RP_LEVELS, MAX_LEVEL, rpLevel, setRpLevel, levelLocked, nextRoleplay } from "../engine/roleplay-level.js";
import { TRACK_SECTIONS } from "../learning/tracks.js";

export const lockedForMe = p => isLocked(p, cfg("roleplay_cap"));

// Why a scenario is locked for this profile (shown, never hidden silently).
export function lockReason(p) {
  const lv = LEVELS[packLevel(p)], cap = CAPS[cfg("roleplay_cap")];
  return { en: "Locked: this scenario is " + lv.en + ", above this profile's level limit (" + cap.en + ") set in admin mode.",
    vi: "Đã khoá: tình huống này ở cấp " + lv.vi + ", cao hơn giới hạn của hồ sơ này (" + cap.vi + ") do quản trị đặt." };
}

// Why a role-play level is locked for this profile: same wording as a locked scenario.
export function levelLockReason(level) {
  const lv = RP_LEVELS[level], cap = CAPS[cfg("roleplay_cap")];
  return { en: "Locked: this level is " + lv.en + ", above this profile's level limit (" + cap.en + ") set in admin mode.",
    vi: "Đã khoá: mức này là " + lv.vi + ", cao hơn giới hạn của hồ sơ này (" + cap.vi + ") do quản trị đặt." };
}

// Full mode only: the pack's role-play level, named in words. Simple mode never shows it.
function levelCard(p) {
  const cur = rpLevel(p.id), opts = [];
  for (let l = 1; l <= MAX_LEVEL; l++) {
    const lk = levelLocked(l);
    opts.push('<button class="seg-opt' + (l === cur ? " on" : "") + (lk ? " locked" : "") + '" role="radio" aria-checked="' + (l === cur) + '" data-level="' + l + '"' +
      (lk ? " disabled" : "") + ">" + (lk ? '<span aria-label="Locked / Đã khoá">🔒</span> ' : "") + bi(RP_LEVELS[l].en, RP_LEVELS[l].vi) + "</button>");
  }
  const locked = [];
  for (let l = 1; l <= MAX_LEVEL; l++) if (levelLocked(l)) locked.push(l);
  return '<div class="card rp-level" id="pk-level"><div class="label">🎚️ ' + bi("Role-play level", "Mức đóng vai") + "</div>" +
    '<div class="seg" role="radiogroup">' + opts.join("") + "</div>" +
    '<p class="tiny muted" id="pk-level-about">' + bi(RP_LEVELS[cur].about) + "</p>" +
    locked.map(l => '<p class="tiny lock-why" data-locked-level="' + l + '">🔒 ' + bi(levelLockReason(l)) + "</p>").join("") + "</div>";
}

export async function renderPacks(root, go) {
  const packs = (await loadAllPacks()).filter(p => packVisible(p.id));
  await loadNumbers().catch(e => console.warn(e));
  if (isSimple()) return renderSimplePacks(root, go, packs);
  root.innerHTML = '<div class="screen"><h1>' + bi("Situations", "Tình huống") + "</h1>" +
    button({ en: "My map", vi: "Bản đồ của tôi", icon: "🗺️", kind: "secondary", id: "packs-map" }) +
    TRACK_SECTIONS.map(sec => {
      const list = packs.filter(sec.test);
      if (!list.length) return "";
      return '<section class="track-group" id="packs-track-' + sec.id + '" data-track="' + sec.id + '">' +
        '<h3 class="track-h">' + sec.icon + " " + bi(sec.en, sec.vi) + "</h3>" +
        '<div class="pack-list">' + withNumbersEntry(list, list.map(p => {
          const pp = packProgress(p.id);
          const lk = lockedForMe(p);
          return '<button class="pack-item' + (lk ? " locked" : "") + '" data-id="' + esc(p.id) + '"><span class="pack-ico" aria-hidden="true">' + esc(p.icon) + "</span>" +
            '<span class="pack-txt"><b>' + esc(p.title.en) + '</b><span class="vi">' + esc(p.title.vi) + "</span>" +
            (lk ? '<span class="tiny lock-why">🔒 ' + bi(lockReason(p)) + "</span>" : "") +
            '<span class="tags">' + (p.status === "complete" ? '<span class="tag">' + bi("Full pack", "Đầy đủ") + "</span>" : '<span class="tag soft">' + bi("Starter", "Cơ bản") + "</span>") +
            (isStartHere(p.id) ? '<span class="tag start">🧭 ' + bi("Start here", "Bắt đầu ở đây") + "</span>" : isReviewLater(p.id) ? '<span class="tag soft">🔁 ' + bi("Review later", "Ôn sau") + "</span>" : "") + "</span></span>" +
            (lk ? '<span class="lock-ico" aria-label="Locked / Đã khoá">🔒</span>' : pp.lessons ? stamp(p) : '<span class="chev" aria-hidden="true">›</span>') + "</button>";
        })) + "</div></section>";
    }).join("") + (packs.length ? "" : emptyNote()) + "</div>";
  root.querySelectorAll(".pack-item[data-id]").forEach(b => b.onclick = () => go("#/pack/" + b.dataset.id));
  root.querySelectorAll("[data-numbers]").forEach(b => b.onclick = () => go("#/numbers"));
  root.querySelector("#packs-map").onclick = () => go("#/map");
}

// Simple mode: compact rows (icon, English + Vietnamese title, ✓ once a lesson is finished), no counts
// or bars; packs above the profile's level cap are hidden here. Reads progress without writing it.
const doneOnce = p => !!(state.packs[p.id] && state.packs[p.id].lessons > 0);
function renderSimplePacks(root, go, all) {
  const packs = all.filter(p => !lockedForMe(p));
  const d = numbersData();
  const sections = TRACK_SECTIONS.map(sec => {
    const list = packs.filter(sec.test);
    if (!list.length) return "";
    const rows = list.map(p => '<button class="pack-item s-pack" data-id="' + esc(p.id) + '"><span class="pack-ico" aria-hidden="true">' + esc(p.icon) + "</span>" +
      '<span class="pack-txt"><b>' + esc(p.title.en) + '</b><span class="vi">' + esc(p.title.vi) + "</span></span>" +
      (doneOnce(p) ? '<span class="tick" aria-label="Done / Đã xong">✓</span>' : '<span class="chev" aria-hidden="true">›</span>') + "</button>");
    const at = d ? list.findIndex(p => p.id === d.placeAfter) : -1;
    if (at >= 0 && doneOnce({ id: d.unlockAfter }))
      rows.splice(at + 1, 0, '<button class="pack-item s-pack numbers-entry" data-numbers><span class="pack-ico" aria-hidden="true">' + esc(d.icon) + "</span>" +
        '<span class="pack-txt"><b>' + esc(d.title.en) + '</b><span class="vi">' + esc(d.title.vi) + '</span></span><span class="chev" aria-hidden="true">›</span></button>');
    return '<section class="track-group" id="packs-track-' + sec.id + '" data-track="' + sec.id + '">' +
      '<h3 class="track-h">' + sec.icon + " " + biVi(sec.en, sec.vi) + "</h3>" +
      '<div class="pack-list">' + rows.join("") + "</div></section>";
  }).join("");
  root.innerHTML = '<div class="screen simple-packs"><h1>' + biVi("Situations", "Tình huống") + "</h1>" +
    sections + (packs.length ? "" : emptyNote()) + "</div>";
  root.querySelectorAll(".pack-item[data-id]").forEach(b => b.onclick = () => go("#/pack/" + b.dataset.id));
  root.querySelectorAll("[data-numbers]").forEach(b => b.onclick = () => go("#/numbers"));
}

// Finished at least once: the card gets a "Served" stamp (scene-dependent wording) instead of the chevron.
function stamp(p) {
  const t = stampFor(p);
  return '<span class="stamp" data-stamp="served" aria-label="' + esc(t.en + " / " + t.vi) + '"><span>' + esc(t.en) + '</span><span class="vi">' + esc(t.vi) + "</span></span>";
}

export function emptyNote() {
  return '<div class="card lock-card empty-char">' + avatar(guideId(), "sorry", { cls: "sm center" }) + '<p>' + bi("No situations are switched on for this profile. Ask the person who manages this phone (admin mode).",
    "Chưa có tình huống nào được bật cho hồ sơ này. Hãy hỏi người quản lý điện thoại này (chế độ quản trị).") + "</p></div>";
}

export async function renderPack(root, go, id) {
  const p = await loadPack(id);
  warmPack(p.id);
  const lk = lockedForMe(p);
  if (isSimple()) return renderSimplePack(root, go, p, lk);
  const pp = packProgress(p.id);
  const stepN = lessonSteps(p).length;
  const res = getLessonResume(p.id);
  const hasResume = !!(res && (res.step > 0 || res.sub > 0));
  root.innerHTML = '<div class="screen">' + packTop(p) +
    (lk ? lockCard(p)
      : (hasResume
          ? button({ en: "Continue", vi: "Học tiếp (bước " + (res.step + 1) + "/" + stepN + ")", icon: "▶", kind: "primary", id: "pk-start", attrs: 'data-steps="' + stepN + '" data-resume="1"' }) +
            button({ en: "Start from the beginning", vi: "Học lại từ đầu", icon: "↺", kind: "secondary", id: "pk-restart" })
          : button({ en: pp.lessons ? "Start lesson again" : "Start lesson", vi: "Bắt đầu học (" + stepN + " bước · " + (p.stage === "A" ? "≈3–5 phút" : "≈10 phút") + ")", icon: "▶", kind: "primary", id: "pk-start", attrs: 'data-steps="' + stepN + '"' }))) +
    patternPreviewHTML(p) +
    ((p.roleplays || []).length ? '<h3 class="section-h">' + bi("Role-plays", "Đóng vai") + "</h3>" + (lk ? "" : levelCard(p)) + rpList(p, pp, lk) : "") +
    ((p.missions || []).length ? '<div class="pack-missions" id="pk-missions">' + p.missions.map(m => missionCardHTML(p, m)).join("") + "</div>" : "") +
    '<h3 class="section-h">' + bi("Tools", "Công cụ") + "</h3>" + scriptBtn(p) +
    '<div class="row2">' +
      button({ en: "Phrasebook", vi: p.phrases.length + " cụm từ", icon: "📖", kind: "secondary", id: "pk-phrases" }) +
      button({ en: "SOS card", vi: "Thẻ cứu nguy", icon: "🆘", kind: "secondary", id: "pk-sos" }) + "</div>" +
    button({ en: "When you don't understand", vi: "Khi bạn không hiểu", icon: "❓", kind: "secondary", id: "pk-repair" }) +
    (p.notes.length ? '<h3 class="section-h">🍁 ' + bi("Canada tips", "Lưu ý ở Canada") + "</h3>" + notesHTML(p) : "") +
    "</div>";
  wirePack(root, go, p);
}

// Study Script (packs with target words): the dialogue to read and hear again.
const scriptBtn = p => ((p.words || []).length ? button({ en: "Study script", vi: "Đọc lại bài", icon: "📖", kind: "secondary", id: "pk-script", viFirst: true }) : "");
const packHeroHTML = p => packHero(p) || '<div class="pack-hero"><span class="pack-ico big" aria-hidden="true">' + esc(p.icon) + "</span><h1>" + bi(p.title) + "</h1></div>";
const packTop = p => packHeroHTML(p) + canDoCard(p);
const canDoCard = p => '<div class="card cando"><div class="label">' + bi("Can-do goal", "Mục tiêu") + "</div>" +
    '<div class="en">' + esc(p.canDo.en) + '</div><div class="vi">' + esc(p.canDo.vi) + "</div></div>";
const patternPreviewHTML = p => p.patternCard ? '<div class="card pattern-card" id="pk-pattern"><div class="label">🧩 ' + (isSimple() ? biVi("Pattern", "Mẫu câu") : bi("Pattern", "Mẫu câu")) + "</div>" +
    '<div class="pat-en">' + esc(p.patternCard.pattern.en) + '</div><div class="pat-vi" lang="vi">' + esc(p.patternCard.pattern.vi) + "</div></div>" : "";
const lockCard = p => '<div class="card lock-card" id="pk-lock"><div class="label">🔒 ' + bi("Locked", "Đã khoá") + '</div><p class="why">' + bi(lockReason(p)) + "</p></div>";
const notesHTML = p => p.notes.map(n => '<div class="card note"><div class="en">' + esc(n.en) + '</div><div class="vi">' + esc(n.vi) + "</div>" + listenRow(n.en, "you", { slow: false }) + "</div>").join("");
const rpList = (p, pp, lk) => '<div class="pack-list">' + p.roleplays.map(r =>
      '<button class="pack-item small' + (lk ? " locked" : "") + '" data-rp="' + esc(r.id) + '"' + (lk ? " disabled" : "") + '><span class="pack-ico" aria-hidden="true">' + esc(r.icon || "🎭") + "</span>" +
      '<span class="pack-txt"><b>' + esc(r.title.en) + '</b><span class="vi">' + esc(r.title.vi) + "</span></span>" +
      (lk ? '<span class="lock-ico" aria-label="Locked / Đã khoá">🔒</span>' : rpEarned(pp, r.id) ? '<span class="tick">✓' + (pp.rp && pp.rp[r.id] && pp.rp[r.id].times > 1 ? " ×" + pp.rp[r.id].times : "") + "</span>" : '<span class="chev">›</span>') + "</button>").join("") + "</div>";

function wirePack(root, go, p) {
  const start = root.querySelector("#pk-start");
  if (start) start.onclick = () => go("#/lesson/" + p.id);
  const restart = root.querySelector("#pk-restart");
  if (restart) restart.onclick = () => { clearLessonResume(p.id); go("#/lesson/" + p.id); };
  const rp = root.querySelector("#pk-rp");
  if (rp) rp.onclick = () => go("#/roleplay/" + p.id + "/" + rp.dataset.next);
  root.querySelector("#pk-phrases").onclick = () => go("#/phrases/" + p.id);
  const script = root.querySelector("#pk-script");
  if (script) script.onclick = () => go("#/script/" + p.id);
  root.querySelector("#pk-sos").onclick = () => go("#/sos/" + p.id);
  root.querySelector("#pk-repair").onclick = () => go("#/repair/" + p.id);
  root.querySelectorAll("[data-rp]").forEach(b => b.onclick = () => go("#/roleplay/" + p.id + "/" + b.dataset.rp));
  root.querySelectorAll("#pk-level [data-level]").forEach(b => b.onclick = () => {
    if (!setRpLevel(p.id, Number(b.dataset.level))) return;
    const card = root.querySelector("#pk-level");
    card.outerHTML = levelCard(p);
    wirePack(root, go, p);
  });
  wireMissions(root, p);
}

// Simple mode pack page: three large buttons (Start / Role-play / SOS) right under the hero; the phrasebook,
// repair card, role-play list, missions and Canada tips sit in collapsed sections at the bottom. Reads progress only.
function renderSimplePack(root, go, p, lk) {
  const pp = state.packs[p.id] || { lessons: 0, roleplays: [] };
  const next = nextRoleplay(p, pp, rpLevel(p.id));
  const res = getLessonResume(p.id);
  const hasResume = !!(res && (res.step > 0 || res.sub > 0));
  const big = (en, vi, icon, kind, id, attrs = "") => button({ en, vi, icon, kind: kind + " big", id, attrs, viFirst: true });
  root.innerHTML = '<div class="screen simple-pack">' + packHeroHTML(p) +
    (lk ? lockCard(p) : (hasResume
        ? big("Continue", "Học tiếp", "▶", "primary", "pk-start", 'data-resume="1"') +
          button({ en: "Start from the beginning", vi: "Học lại từ đầu", icon: "↺", kind: "secondary", id: "pk-restart", viFirst: true })
        : big("Start lesson", "Bắt đầu học", "▶", "primary", "pk-start")) +
      (next ? big("Role-play", "Đóng vai", "🎭", "secondary", "pk-rp", 'data-next="' + esc(next.id) + '"') : "")) +
    big("SOS card", "Thẻ cứu nguy", "🆘", "sos", "pk-sos") + scriptBtn(p) + patternPreviewHTML(p) + canDoCard(p) +
    '<details class="s-more" id="pk-tools"><summary>🧰 ' + biVi((p.roleplays || []).length ? "More: role-plays & tools" : "More tools", (p.roleplays || []).length ? "Thêm: đóng vai & công cụ" : "Thêm công cụ") + "</summary>" +
      button({ en: "Phrasebook", vi: p.phrases.length + " cụm từ", icon: "📖", kind: "secondary", id: "pk-phrases", viFirst: true }) +
      button({ en: "When you don't understand", vi: "Khi bạn không hiểu", icon: "❓", kind: "secondary", id: "pk-repair", viFirst: true }) +
      ((p.roleplays || []).length ? rpList(p, pp, lk) : "") +
      ((p.missions || []).length ? '<div class="pack-missions" id="pk-missions">' + p.missions.map(m => missionCardHTML(p, m)).join("") + "</div>" : "") + "</details>" +
    (p.notes.length ? '<details class="s-more" id="pk-tips"><summary>🍁 ' + biVi("Canada tips", "Lưu ý ở Canada") + "</summary>" + notesHTML(p) + "</details>" : "") +
    "</div>";
  wirePack(root, go, p);
}

export async function renderPhrasebook(root, go, id) {
  const p = await loadPack(id);
  const groups = p.sections.length
    ? p.sections.map(s => ({ s, items: p.phrases.filter(ph => ph.section === s.id) }))
    : [{ s: null, items: p.phrases }];
  const add = !isSimple(); // Simple mode phrasebook is read-and-listen only (no + button)
  root.innerHTML = '<div class="screen"><h1>' + bi(p.title.en + " · Phrasebook", "Sổ cụm từ") + "</h1>" +
    (add ? '<p class="muted">' + bi("Tap + to add a phrase to your review.", "Chạm + để thêm vào phần ôn tập.") + "</p>" : "") +
    groups.map(g => (g.s ? '<h3 class="section-h">' + bi(g.s) + "</h3>" : "") +
      g.items.map(ph => '<div class="pb-item">' + phraseCard(ph) + (!add ? "" :
        '<button class="add-srs' + (srs.has(p.id, ph.id) ? " on" : "") + '" data-id="' + esc(ph.id) + '" aria-label="Add to review / Thêm vào ôn tập">' +
        (srs.has(p.id, ph.id) ? "✓" : "+") + "</button>") + "</div>").join("")).join("") + "</div>";
  root.querySelectorAll(".add-srs").forEach(b => b.onclick = () => {
    if (srs.has(p.id, b.dataset.id)) { if (isSimple()) return; srs.remove(p.id, b.dataset.id); } // Simple mode never removes review cards
    else srs.add(p.id, b.dataset.id);
    const on = srs.has(p.id, b.dataset.id);
    b.classList.toggle("on", on); b.textContent = on ? "✓" : "+";
  });
}

export async function renderSos(root, go, id) {
  const p = await loadPack(id);
  root.innerHTML = '<div class="screen"><div class="sos-card"><div class="sos-head">🆘 ' + bi(p.sos.title) + "</div>" +
    p.sosPhrases.map(ph => phraseCard(ph, { num: false })).join("") + "</div></div>";
}

let SOS_CARD = null;
async function loadSosCard() {
  if (SOS_CARD) return SOS_CARD;
  const res = await fetch("packs/sos-card.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load packs/sos-card.json (" + res.status + ")");
  const raw = await res.json();
  for (const s of raw.sections) s.items = await Promise.all(s.phrases.map(async r => (r.pack ? resolve(await loadPack(r.pack), r.phrase) : r)));
  return (SOS_CARD = raw);
}

const showCard = ph => '<div class="card show-card"><div class="show-en" lang="en">' + esc(ph.en) + "</div>" +
  '<div class="vi">' + esc(ph.vi) + "</div>" +
  '<button class="btn listen" data-say="' + esc(ph.en) + '" data-rate="1" aria-label="Listen / Nghe">🔊</button></div>';

// Show-the-phone SOS: one phrase per card in very large English for the other person to read,
// Vietnamese underneath for the learner, one listen button to play it aloud.
// Without a pack id (Home SOS) it shows the general card: emergency + show-the-phone lines.
export async function renderSosShow(root, go, id) {
  if (!id) {
    const c = await loadSosCard();
    root.innerHTML = '<div class="screen sos-show sos-general"><p class="sos-show-head">🆘 ' + bi(c.title) + "</p>" +
      c.sections.map(s => '<section class="sos-sec" data-sec="' + esc(s.id) + '"><h3 class="section-h">' + esc(s.icon || "") + " " + bi(s.label) + "</h3>" +
        s.items.filter(Boolean).map(showCard).join("") + (s.tip ? '<p class="repair-tip">' + bi(s.tip) + "</p>" : "") + "</section>").join("") + "</div>";
    return;
  }
  const p = await loadPack(id);
  root.innerHTML = '<div class="screen sos-show"><p class="sos-show-head">🆘 ' + bi("Show this to the person", "Đưa màn hình này cho người kia xem") + "</p>" +
    p.sosPhrases.map(showCard).join("") + "</div>";
}
