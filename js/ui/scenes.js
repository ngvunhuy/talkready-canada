// Setting backdrops for hero bands (Home, situation pages, landing): inline SVG, no image files.
// Each scene has a back wall (behind the character), a front piece (counter/desk in front) and a CSS class.
import { esc } from "./dom.js";
import { characterSVG, getCharacter } from "./characters.js";

const art = inner => '<svg class="hero-art" viewBox="0 0 400 270" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' + inner + "</svg>";
const front = (top, body, line) => '<svg viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true">' +
  '<rect x="0" y="0" width="400" height="12" rx="4" fill="' + top + '"/><rect x="0" y="10" width="400" height="70" fill="' + body + '"/>' +
  '<g stroke="' + line + '" stroke-width="3" opacity=".55"><path d="M0 34 H400"/><path d="M0 58 H400"/></g></svg>';

export const CAFE_WALL = art(
  '<rect x="22" y="58" width="104" height="84" rx="10" fill="var(--board)"/><rect x="22" y="58" width="104" height="84" rx="10" fill="none" stroke="#8b532d" stroke-width="5"/>' +
  '<g fill="#f6efe2" opacity=".85"><rect x="36" y="74" width="46" height="5" rx="2.5"/><rect x="36" y="88" width="62" height="4" rx="2"/><rect x="36" y="100" width="54" height="4" rx="2"/><rect x="36" y="112" width="66" height="4" rx="2"/><rect x="36" y="124" width="40" height="4" rx="2"/></g>' +
  '<rect x="100" y="70" width="14" height="10" rx="3" fill="#e8562a"/>' +
  '<g transform="translate(296 52)"><rect width="82" height="82" rx="41" fill="#fff6ea"/><rect x="5" y="5" width="72" height="72" rx="36" fill="#cfe4ef"/>' +
  '<path d="M41 18 l4 8 5-3 -1 9 6-4 2 4 7 1 -4 5 3 3 -11 7 1 4 -10-1 v9 h-4 v-9 l-10 1 1-4 -11-7 3-3 -4-5 7-1 2-4 6 4 -1-9 5 3z" fill="var(--primary)"/></g>' +
  '<rect x="270" y="160" width="118" height="7" rx="3" fill="#8b532d"/>' +
  '<g fill="#fffdf9" stroke="#c9b9a6" stroke-width="2"><rect x="282" y="140" width="18" height="20" rx="4"/><rect x="308" y="136" width="20" height="24" rx="4"/><rect x="336" y="142" width="16" height="18" rx="4"/></g>' +
  '<rect x="358" y="128" width="20" height="32" rx="6" fill="var(--success)"/>' +
  '<path d="M200 0 v30" stroke="#6b4a33" stroke-width="2"/><path d="M184 44 q16 -20 32 0 z" fill="#f2b84b"/>' +
  '<g fill="#a86b3f" opacity=".5"><rect x="40" y="168" width="54" height="7" rx="3"/></g>');
export const CAFE_COUNTER = '<svg viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true">' +
  '<rect x="0" y="0" width="400" height="12" rx="4" fill="var(--wood-top)"/><rect x="0" y="10" width="400" height="70" fill="var(--wood)"/>' +
  '<g stroke="var(--wood-2)" stroke-width="3" opacity=".55"><path d="M0 34 H400"/><path d="M0 58 H400"/></g>' +
  '<g fill="var(--wood-2)" opacity=".5"><rect x="70" y="18" width="4" height="62"/><rect x="200" y="18" width="4" height="62"/><rect x="330" y="18" width="4" height="62"/></g>' +
  "</svg>";
export const CUP = '<svg class="hero-cup" viewBox="0 0 48 56" aria-hidden="true">' +
  '<g class="steam" fill="none" stroke="#c9bfb2" stroke-width="2.6" stroke-linecap="round">' +
  '<path class="s1" d="M17 16 q-4 -6 0 -12"/><path class="s2" d="M26 16 q4 -6 0 -12"/></g>' +
  '<path d="M8 22 H38 L35 50 Q34 54 30 54 H16 Q12 54 11 50 Z" fill="#fff" stroke="#3a2a20" stroke-width="2"/>' +
  '<path d="M10 32 H36 L35 40 H11 Z" fill="#c8302a"/>' +
  '<path d="M38 27 q9 0 8 8 q-1 7 -10 7" fill="none" stroke="#3a2a20" stroke-width="2"/></svg>';

const WINDOW = (x, y, w, h, sky) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="8" fill="' + sky + '"/>' +
  '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="8" fill="none" stroke="#fff" stroke-width="6"/>' +
  '<path d="M' + (x + w / 2) + " " + y + " v" + h + " M" + x + " " + (y + h / 2) + " h" + w + '" stroke="#fff" stroke-width="4"/>';

// Stamp shown on a finished situation card; café work is "served", everything else is "done".
const DONE = { en: "Done", vi: "Đã xong" };
export const SCENES = {
  cafe: { wall: CAFE_WALL, front: CAFE_COUNTER, extra: CUP, stamp: { en: "Served", vi: "Đã phục vụ" } },
  clinic: { wall: art(WINDOW(28, 60, 100, 80, "#d6ecf7") +
      '<g transform="translate(300 54)"><rect width="76" height="76" rx="16" fill="#fff"/><path d="M28 14 h20 v14 h14 v20 h-14 v14 h-20 v-14 h-14 v-20 h14 z" fill="#d64545"/></g>' +
      '<rect x="290" y="150" width="96" height="10" rx="4" fill="#b9c7cf"/><g fill="#7fb7a6"><circle cx="312" cy="140" r="10"/><rect x="309" y="140" width="6" height="12"/></g>'),
    front: front("#e7eef2", "#c7d5dd", "#9fb4c4"), stamp: DONE },
  phone: { wall: art(WINDOW(26, 62, 96, 76, "#273b63") + '<g fill="#f6e7a8"><circle cx="96" cy="84" r="9"/></g>' +
      '<g transform="translate(286 70)"><rect width="96" height="64" rx="8" fill="#22314f"/><rect x="6" y="6" width="84" height="44" rx="4" fill="#9cc7e8"/><path d="M40 64 h16 l4 14 h-24 z" fill="#22314f"/>' +
      '<path d="M46 16 c-8 0 -12 6 -12 12 c0 9 12 18 12 18 s12 -9 12 -18 c0 -6 -4 -12 -12 -12 z" fill="#d64545"/><circle cx="46" cy="28" r="4" fill="#fff"/></g>'),
    front: front("#5c6f8f", "#3e4e6b", "#2c3a54"), stamp: DONE },
  school: { wall: art('<rect x="20" y="56" width="132" height="86" rx="8" fill="#2f5d46"/><rect x="20" y="56" width="132" height="86" rx="8" fill="none" stroke="#a86b3f" stroke-width="6"/>' +
      '<text x="40" y="104" font-family="sans-serif" font-size="28" font-weight="700" fill="#f6efe2">A B C</text><rect x="40" y="116" width="70" height="4" rx="2" fill="#f6efe2" opacity=".7"/>' +
      '<g transform="translate(316 60)"><circle r="30" cx="30" cy="30" fill="#fff" stroke="#3a2a20" stroke-width="4"/><path d="M30 30 V14 M30 30 h12" stroke="#3a2a20" stroke-width="4" stroke-linecap="round"/></g>' +
      '<g fill="#f2b84b"><path d="M290 140 l8 -18 8 18 z"/></g><g fill="#e8562a"><rect x="322" y="128" width="14" height="14" rx="3"/></g><g fill="#3a6ea5"><circle cx="360" cy="136" r="8"/></g>'),
    front: front("var(--wood-top)", "var(--wood)", "var(--wood-2)"), stamp: DONE },
  store: { wall: art('<g fill="#c9b9a6"><rect x="16" y="82" width="120" height="6" rx="3"/><rect x="16" y="130" width="120" height="6" rx="3"/><rect x="270" y="82" width="120" height="6" rx="3"/><rect x="270" y="130" width="120" height="6" rx="3"/></g>' +
      '<g fill="#e8562a"><rect x="24" y="56" width="20" height="26" rx="4"/><rect x="284" y="104" width="22" height="26" rx="4"/></g><g fill="#3a6ea5"><rect x="50" y="62" width="18" height="20" rx="4"/><rect x="314" y="58" width="20" height="24" rx="4"/></g>' +
      '<g fill="#2f6b4f"><rect x="76" y="54" width="22" height="28" rx="4"/><rect x="60" y="106" width="22" height="24" rx="4"/></g><g fill="#f2b84b"><circle cx="112" cy="70" r="11"/><circle cx="350" cy="118" r="11"/><circle cx="104" cy="118" r="11"/></g>' +
      '<g fill="#fff" stroke="#c9b9a6" stroke-width="2"><rect x="28" y="108" width="24" height="22" rx="4"/><rect x="340" y="62" width="30" height="20" rx="4"/></g>'),
    front: front("#d9dee3", "#9aa7b3", "#7b8894"), stamp: DONE },
  bus: { wall: art(WINDOW(14, 46, 110, 88, "#bfe3f5") + WINDOW(282, 46, 110, 88, "#bfe3f5") +
      '<g fill="#fff" opacity=".9"><ellipse cx="60" cy="74" rx="22" ry="8"/><ellipse cx="330" cy="70" rx="18" ry="7"/></g>' +
      '<path d="M150 0 v270 M250 0 v270" stroke="#f2b84b" stroke-width="7"/><path d="M0 20 H400" stroke="#9aa5b8" stroke-width="6"/>'),
    front: front("#3a6ea5", "#2c5a8c", "#1f4e8c"), stamp: DONE },
  home: { wall: art(WINDOW(26, 50, 110, 92, "#dbe9f5") + '<g fill="#fff"><circle cx="50" cy="76" r="3"/><circle cx="76" cy="66" r="2.5"/><circle cx="110" cy="84" r="3"/><circle cx="62" cy="112" r="2.5"/><circle cx="118" cy="120" r="3"/><rect x="32" y="126" width="98" height="12" rx="6"/></g>' +
      '<g transform="translate(290 100)" fill="none" stroke="#9aa5b8" stroke-width="6"><path d="M0 0 v48 M18 0 v48 M36 0 v48 M54 0 v48 M72 0 v48 M90 0 v48"/></g><rect x="284" y="148" width="104" height="8" rx="4" fill="#9aa5b8"/>' +
      '<g transform="translate(322 44)"><rect width="40" height="44" rx="4" fill="#f6efe2" stroke="#a86b3f" stroke-width="4"/><path d="M20 12 l10 10 h-20 z" fill="#c8302a"/></g>'),
    front: front("var(--wood-top)", "var(--wood)", "var(--wood-2)"), stamp: DONE },
};
export const sceneOf = id => SCENES[id] || SCENES.cafe;
export const stampFor = p => (p.hero && SCENES[p.hero.scene] ? SCENES[p.hero.scene].stamp : DONE);

// A setting with one character standing behind the counter. `cls` adds size modifiers.
export function sceneHTML(scene, charId, mood = "greeting", { cls = "", id = "" } = {}) {
  const s = sceneOf(scene);
  const has = !!getCharacter(charId);
  return '<div class="hero-scene sc-' + esc(SCENES[scene] ? scene : "cafe") + (cls ? " " + cls : "") + '"' + (id ? ' id="' + id + '"' : "") + ">" + s.wall +
    (has ? '<div class="char hero-mai" data-char="' + esc(charId) + '" data-mood="' + esc(mood) + '"><div class="char-art">' + characterSVG(charId, mood) + "</div></div>" : "") +
    '<div class="hero-counter" aria-hidden="true">' + s.front + "</div>" + (s.extra || "") + "</div>";
}
