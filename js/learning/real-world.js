// P1-04 task outcomes ("Things I can do") and D-07 real-world missions. Pack data only, stored per profile.
import { state, save } from "../storage.js";
import { today } from "../date.js";
import { esc, bi, button } from "../ui/dom.js";
import { avatar, guideId } from "../ui/characters.js";

export const taskFor = (pack, rp) => (rp && rp.taskOutcome) || (pack && pack.taskOutcome) || null;
const canLine = t => (t.can && t.can.en ? t.can : t);

// P0-5: a role-play's task is earned once a run reached it (pp.rp[id].earned). Records written before outcomes
// were stored (no earned field) keep counting as earned. Map, Me and the lesson summary all read this one rule.
export function rpEarned(rec, id) {
  if (!rec || !(rec.roleplays || []).includes(id)) return false;
  const r = rec.rp && rec.rp[id];
  return !r || r.earned !== false;
}
export const earnedRoleplays = rec => ((rec && rec.roleplays) || []).filter(id => rpEarned(rec, id));

// One line per completed scenario task, newest first. No numbers.
export function canDoList(packs, s = state) {
  const out = [], seen = new Set();
  packs.forEach(p => {
    const rec = s.packs[p.id];
    earnedRoleplays(rec).forEach(id => {
      const t = taskFor(p, p.roleplays.find(r => r.id === id));
      if (!t) return;
      const c = canLine(t);
      if (seen.has(c.en)) return;
      seen.add(c.en);
      out.push({ packId: p.id, rp: id, en: c.en, vi: c.vi, last: (rec.rp && rec.rp[id] && rec.rp[id].last) || rec.last || "" });
    });
  });
  return out.sort((a, b) => (b.last > a.last ? 1 : b.last < a.last ? -1 : 0));
}

export function canDoHTML(list) {
  return '<section class="card can-do-list" id="me-cando"><div class="label">✅ ' + bi("Things I can do", "Những việc tôi làm được") + "</div>" +
    (list.length ? "<ul>" + list.map(l => '<li data-pack="' + esc(l.packId) + '">✓ ' + bi(l.en, l.vi) + "</li>").join("") + "</ul>"
      : '<p class="muted">' + bi("Finish a role-play and the real-world task shows up here.", "Hoàn thành một phần đóng vai, việc làm được ngoài đời sẽ hiện ở đây.") + "</p>") +
    "</section>";
}

const mKey = (pack, m) => pack.id + "/" + m.id;
const missionsOf = s => (s.missions = s.missions || {});
export const missionDone = (pack, m, s = state) => !!missionsOf(s)[mKey(pack, m)];

// Missions to show after finishing: the one tied to this role-play, else the pack's first not-done one.
export function missionFor(pack, rpId) {
  const ms = pack.missions || [];
  return ms.find(m => rpId && m.rp === rpId) || ms.find(m => !m.rp) || ms.find(m => !missionDone(pack, m)) || ms[0] || null;
}

export function missionCardHTML(pack, m) {
  if (!m) return "";
  const done = missionDone(pack, m);
  return '<div class="card mission' + (done ? " done" : "") + '" data-mission="' + esc(mKey(pack, m)) + '">' +
    '<div class="label">🌍 ' + bi("Real-world mission", "Nhiệm vụ ngoài đời") + "</div>" +
    '<p class="mission-text">' + bi(m.en, m.vi) + "</p>" +
    (done
      ? '<p class="mission-ok">✓ ' + bi("Done in real life", "Đã làm ngoài đời") + "</p>" +
        avatar(guideId(), "happy", { cls: "sm", say: bi("You used English out there. I'm so proud of you!", "Bạn đã dùng tiếng Anh ngoài đời. Mai rất tự hào về bạn!") }) +
        '<button class="link mission-undo">' + bi("Not yet, undo", "Chưa làm, hoàn tác") + "</button>"
      : button({ en: "Done", vi: "Xong", icon: "✓", kind: "secondary", attrs: 'data-mission-done="1"' }) +
        '<p class="tiny muted">' + bi("Only when you are ready. Nothing is locked.", "Chỉ khi bạn sẵn sàng. Không có gì bị khoá.") + "</p>") +
    "</div>";
}

// Self-marked in real life; never gates anything.
export function wireMissions(root, pack) {
  root.querySelectorAll(".card.mission").forEach(card => {
    const m = (pack.missions || []).find(x => mKey(pack, x) === card.dataset.mission);
    if (!m) return;
    const done = card.querySelector("[data-mission-done]"), undo = card.querySelector(".mission-undo");
    const rerender = () => { card.outerHTML = missionCardHTML(pack, m); wireMissions(root, pack); };
    if (done) done.onclick = () => { missionsOf(state)[mKey(pack, m)] = today(); save(); rerender(); };
    if (undo) undo.onclick = () => { delete missionsOf(state)[mKey(pack, m)]; save(); rerender(); };
  });
}

export function taskLineHTML(t) {
  return t ? '<div class="card task-done" id="rp-task"><div class="label">🏁 ' + bi("Task done", "Đã làm được") + "</div>" +
    '<div class="en">' + esc(t.en) + '</div><div class="vi">' + esc(t.vi) + "</div></div>" : "";
}
