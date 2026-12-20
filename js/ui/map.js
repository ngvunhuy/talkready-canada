// D-05 progress map, Full and Simple mode (B-3: the same surfaces in both; Simple reads Vietnamese first).
// The words-known / café tasks card (js/learning/tracks.js) on top, then the café as three zones by band and the life packs as a Regina street line. Each scenario is a node
// with exactly two states: not yet / can-do done (no stars, points or percentages). Reads progress only;
// the one write is the list of done nodes that already lit up, so the light-up plays once per node.
import { state, save } from "../storage.js";
import { loadAllPacks } from "../content-loader.js";
import { packVisible, isSimple } from "../admin-config.js";
import { tracks, tracksHTML, isFoundations, isCafe, isWestos, isMarket, isBakery } from "../learning/tracks.js";
import { packLevel } from "../levels.js";
import { esc, bi, biVi } from "./dom.js";
import { earnedRoleplays } from "../learning/real-world.js";
import { scriptLink } from "./home.js";

const ZONES = [
  { band: "a0a1", icon: "☕", name: { en: "The counter", vi: "Quầy thu ngân" }, sub: { en: "A0–A1 · orders and payment", vi: "A0–A1 · nhận order và tính tiền" } },
  { band: "a1plus", icon: "🪑", name: { en: "The floor", vi: "Khu bàn khách" }, sub: { en: "A1+ · problems and coworkers", vi: "A1+ · xử lý vấn đề và đồng nghiệp" } },
  { band: "a2", icon: "🕘", name: { en: "The full shift", vi: "Trọn một ca làm" }, sub: { en: "A2 · open to close", vi: "A2 · từ mở cửa đến đóng cửa" } },
];

export { isFoundations, isCafe, isWestos, isMarket, isBakery };
export function nodeDone(p, s = state) {
  const r = s.packs[p.id];
  if (!r) return false;
  // Can-do done = a role-play task was earned. A lesson stored before role-play outcomes existed (no rp records) still counts.
  return earnedRoleplays(r).length > 0 || (r.lessons > 0 && !Object.keys(r.rp || {}).length);
}
// The pack's own taskOutcome can-do line (same line as Me → "Things I can do"). Only packs without one fall back to a
// role-play's outcome (first done role-play, else the first role-play), then canDo. Role-play outcomes stay in the lesson summary.
const canOf = t => (t && t.can && t.can.en ? t.can : t);
export function canDoLine(p, s = state) {
  const own = canOf(p.taskOutcome);
  if (own && own.en) return own;
  const done = earnedRoleplays(s.packs[p.id]), rps = p.roleplays || [];
  const c = canOf((rps.find(r => done.includes(r.id) && r.taskOutcome) || rps.find(r => r.taskOutcome) || {}).taskOutcome);
  return c && c.en ? c : p.canDo;
}

function node(p, lit) {
  const done = nodeDone(p);
  const c = done ? canDoLine(p) : null;
  const label = p.title.en + " / " + p.title.vi + " – " + (done ? "Done / Đã xong: " + c.en + " / " + c.vi : "Not yet / Chưa");
  return '<li class="map-node ' + (done ? "done" : "todo") + (lit ? " lit-wait" : "") + '">' +
    '<button class="mn-btn" data-pack="' + esc(p.id) + '" aria-label="' + esc(label) + '">' +
      '<span class="mn-dot" aria-hidden="true"><span class="mn-ico">' + esc(p.icon || "•") + "</span>" + (done ? '<span class="mn-tick">✓</span>' : "") + "</span>" +
      '<span class="mn-txt"><b>' + esc(p.title.en) + '</b><span class="vi">' + esc(p.title.vi) + "</span>" +
        (done ? '<span class="mn-can"><span class="en">' + esc(c.en) + '</span><span class="vi">' + esc(c.vi) + "</span></span>"
          : '<span class="mn-not">' + bi("Not yet", "Chưa") + "</span>") +
      "</span></button>" + scriptLink(p) + "</li>";
}

export async function renderMap(root, go) {
  const all = await loadAllPacks(), packs = all.filter(p => packVisible(p.id));
  const seen = new Set(Array.isArray(state.mapLit) ? state.mapLit : []);
  const fresh = packs.filter(p => nodeDone(p) && !seen.has(p.id)).map(p => p.id);
  const n = p => node(p, fresh.includes(p.id));
  const foundations = packs.filter(isFoundations), cafe = packs.filter(isCafe), westos = packs.filter(isWestos), market = packs.filter(isMarket), bakery = packs.filter(isBakery), life = packs.filter(p => !isFoundations(p) && !isCafe(p) && !isWestos(p) && !isMarket(p) && !isBakery(p));
  const zones = ZONES.map(z => ({ ...z, packs: cafe.filter(p => packLevel(p) === z.band) })).filter(z => z.packs.length);
  const head = isSimple() ? biVi : bi;
  root.innerHTML = '<div class="screen map-screen">' +
    "<h1>" + head("My map", "Bản đồ của tôi") + "</h1>" +
    '<p class="muted">' + head("Every place you can handle lights up. Tap a place to open it.", "Mỗi nơi bạn làm được sẽ sáng lên. Chạm vào một nơi để mở.") + "</p>" +
    tracksHTML(tracks(all), { id: "map-tracks", all: true, simple: isSimple() }) +
    (foundations.length ? '<section class="map-foundations" id="map-foundations"><h3 class="section-h">🌱 ' + head("Foundations · Stage A", "Nền tảng · Giai đoạn A") + "</h3>" +
      '<ol class="map-path street">' + foundations.map(n).join("") + "</ol></section>" : "") +
    (cafe.length ? '<section class="map-cafe" id="map-cafe"><h3 class="section-h">☕ ' + head("The café", "Quán cà phê") + "</h3>" +
      zones.map(z => '<section class="map-zone" data-zone="' + z.band + '"><header class="mz-head"><span class="mz-ico" aria-hidden="true">' + z.icon + "</span>" +
        '<span class="mz-txt"><b>' + esc(z.name.en) + '</b><span class="vi">' + esc(z.name.vi) + '</span><span class="mz-sub">' + bi(z.sub) + "</span></span></header>" +
        '<ol class="map-path">' + z.packs.map(n).join("") + "</ol></section>").join("") + "</section>" : "") +
    (westos.length ? '<section class="map-westos" id="map-westos"><h3 class="section-h">🍕 ' + head("Westos Pizza", "Quán pizza Westos") + "</h3>" +
      '<ol class="map-path street">' + westos.map(n).join("") + "</ol></section>" : "") +
    (market.length ? '<section class="map-market" id="map-market"><h3 class="section-h">🛒 ' + head("Supermarket", "Siêu thị") + "</h3>" +
      '<ol class="map-path street">' + market.map(n).join("") + "</ol></section>" : "") +
    (bakery.length ? '<section class="map-bakery" id="map-bakery"><h3 class="section-h">🥐 ' + head("Bakery", "Tiệm bánh") + "</h3>" +
      '<ol class="map-path street">' + bakery.map(n).join("") + "</ol></section>" : "") +
    (life.length ? '<section class="map-street" id="map-street"><h3 class="section-h">🍁 ' + head("Around Regina", "Quanh thành phố Regina") + "</h3>" +
      '<ol class="map-path street">' + life.map(n).join("") + "</ol></section>" : "") +
    "</div>";
  root.querySelectorAll(".mn-btn[data-pack], .tr-tasks [data-pack]").forEach(b => b.onclick = () => go("#/pack/" + b.dataset.pack));
  root.querySelectorAll("[data-script]").forEach(b => b.onclick = () => go("#/script/" + b.dataset.script));
  watchLit(root);
}

// A new done node lights up (and is marked seen) only when it enters the viewport, so an offscreen
// node's one-time light-up is not spent while the learner is still looking at the top of the map.
let watcher = null;
function lightUp(li) {
  li.classList.replace("lit-wait", "lit-new");
  const id = li.querySelector("[data-pack]").dataset.pack;
  const lit = Array.isArray(state.mapLit) ? state.mapLit : (state.mapLit = []);
  if (!lit.includes(id)) { lit.push(id); save(); }
}
function watchLit(root) {
  if (watcher) watcher.disconnect();
  watcher = null;
  const wait = root.querySelectorAll(".map-node.lit-wait");
  if (!wait.length) return;
  if (typeof IntersectionObserver === "undefined") return wait.forEach(lightUp);
  // Callbacks also fire below the threshold (first observation, edge contact): only half the node in view counts as seen.
  const SEEN = 0.5;
  watcher = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting || e.intersectionRatio < SEEN) return;
    watcher.unobserve(e.target);
    lightUp(e.target);
  }), { threshold: SEEN });
  wait.forEach(li => watcher.observe(li));
}
