// Original 2D anime-style characters, drawn as inline SVG from data in packs/characters.json.
// Fully offline. Expressions: greeting, listening, happy, sorry, rush.
import { esc } from "./dom.js";
import { setCast } from "../speech/tts.js";

export const MOODS = ["greeting", "listening", "happy", "sorry", "rush"];
let DATA = { guide: null, characters: {} };

export async function loadCharacters() {
  try {
    const res = await fetch("packs/characters.json", { cache: "no-cache" });
    if (res.ok) DATA = await res.json();
  } catch (e) { console.warn("characters unavailable", e); }
  setCast(DATA);
  return DATA;
}

export const guideId = () => DATA.guide;
export const getCharacter = id => DATA.characters[id] || null;

const darken = (hex, f = 0.78) => {
  const n = parseInt(hex.slice(1).padEnd(6, hex.slice(-1)), 16);
  const c = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return "rgb(" + c(16) + "," + c(8) + "," + c(0) + ")";
};

function backHair(c) {
  const h = c.hair;
  switch (c.hairStyle) {
    case "long": return '<path d="M52 92 C44 40 156 40 148 92 L156 182 C130 192 70 192 44 182 Z" fill="' + h + '"/>';
    case "bob": return '<path d="M50 96 C42 38 158 38 150 96 L152 134 C140 142 60 142 48 134 Z" fill="' + h + '"/>';
    case "ponytail": return '<path d="M138 70 C170 70 176 120 160 156 C156 130 150 108 136 96 Z" fill="' + h + '"/>';
    case "bun": return '<circle cx="100" cy="34" r="20" fill="' + h + '"/>';
    default: return "";
  }
}

function frontHair(c) {
  const h = c.hair;
  if (c.hairStyle === "short") {
    return '<path d="M58 92 C50 44 80 30 100 31 C126 30 152 46 142 92 L137 72 L127 79 L119 62 L107 74 L97 59 L87 74 L77 63 L67 80 Z" fill="' + h + '"/>';
  }
  const side = c.hairStyle === "bob" || c.hairStyle === "long"
    ? '<path d="M56 84 L50 128 L64 118 Z M144 84 L150 128 L136 118 Z" fill="' + h + '"/>' : "";
  return side + '<path d="M57 90 C52 40 148 40 143 90 L136 74 L127 88 L117 70 L106 85 L96 68 L85 84 L74 70 L64 88 Z" fill="' + h + '"/>';
}

function eyes(c, mood) {
  const one = (x, flip) => {
    if (mood === "happy") return '<path d="M' + (x - 10) + ' 101 Q' + x + ' 89 ' + (x + 10) + ' 101" stroke="#2a1d1d" stroke-width="4" fill="none" stroke-linecap="round"/>';
    const ry = mood === "rush" ? 12 : mood === "sorry" ? 9.5 : 11;
    const pr = mood === "rush" ? 3 : 4.2;
    return '<ellipse cx="' + x + '" cy="100" rx="9.5" ry="' + ry + '" fill="#fff"/>' +
      '<ellipse cx="' + x + '" cy="' + (mood === "sorry" ? 103 : 101) + '" rx="7.2" ry="' + (ry - 2) + '" fill="' + c.eyes + '"/>' +
      '<ellipse cx="' + x + '" cy="' + (mood === "sorry" ? 104 : 102) + '" rx="' + pr + '" ry="' + (pr + 1.2) + '" fill="#1b1212"/>' +
      '<circle cx="' + (x - 3) + '" cy="96" r="2.8" fill="#fff"/><circle cx="' + (x + 3) + '" cy="105" r="1.3" fill="#fff"/>' +
      '<path d="M' + (x - 11) + " " + (100 - ry + 3) + " Q" + x + " " + (100 - ry - 4) + " " + (x + 11) + " " + (100 - ry + 3) + '" stroke="#2a1d1d" stroke-width="3.6" fill="none" stroke-linecap="round"/>' +
      (flip ? "" : "");
  };
  return one(80) + one(120, true);
}

function brows(c, mood) {
  const col = darken(c.hair, 0.8);
  const b = {
    greeting: ["M70 80 Q80 74 90 79", "M110 79 Q120 74 130 80"],
    listening: ["M70 82 Q80 78 90 81", "M110 81 Q120 78 130 82"],
    happy: ["M70 80 Q80 74 90 79", "M110 79 Q120 74 130 80"],
    sorry: ["M70 82 Q80 80 90 76", "M110 76 Q120 80 130 82"],
    rush: ["M70 78 Q80 80 90 83", "M110 83 Q120 80 130 78"],
  }[mood];
  return b.map(d => '<path d="' + d + '" stroke="' + col + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>').join("");
}

function mouth(mood) {
  switch (mood) {
    case "greeting": return '<path d="M90 121 Q100 134 110 121 Z" fill="#8c2f39"/><path d="M94 127 Q100 131 106 127 Q100 133 94 127 Z" fill="#e8838f"/>';
    case "happy": return '<path d="M87 119 Q100 138 113 119 Z" fill="#8c2f39"/><path d="M92 128 Q100 134 108 128 Q100 136 92 128 Z" fill="#e8838f"/>';
    case "sorry": return '<path d="M92 127 Q96 123 100 125 Q104 123 108 127" stroke="#7a3a3a" stroke-width="2.6" fill="none" stroke-linecap="round"/>';
    case "rush": return '<ellipse cx="100" cy="125" rx="5" ry="4" fill="#8c2f39"/>';
    default: return '<path d="M93 122 Q100 127 107 122" stroke="#7a3a3a" stroke-width="2.6" fill="none" stroke-linecap="round"/>';
  }
}

function outfit(c) {
  const o = c.outfit;
  let s = '<path d="M28 200 C32 162 64 150 100 150 C136 150 168 162 172 200 Z" fill="' + o + '"/>' +
    '<path d="M86 150 L100 166 L114 150 Z" fill="' + darken(o, 0.7) + '"/>';
  switch (c.accessory) {
    case "apron": s += '<path d="M70 160 L130 160 L136 200 L64 200 Z" fill="#c8a27a"/><path d="M76 160 L86 150 M124 160 L114 150" stroke="#c8a27a" stroke-width="5"/><rect x="88" y="174" width="24" height="12" rx="3" fill="#fff" opacity=".85"/>'; break;
    case "tie": s += '<path d="M96 152 L104 152 L108 186 L100 196 L92 186 Z" fill="#c0392b"/><path d="M80 150 L100 168 L120 150" stroke="#fff" stroke-width="5" fill="none"/>'; break;
    case "scarf": s += '<path d="M72 146 Q100 166 128 146 L130 160 Q100 178 70 160 Z" fill="#c0392b"/><path d="M110 162 L118 196 L106 196 Z" fill="#a93226"/>'; break;
    case "stethoscope": s += '<path d="M84 152 Q78 182 96 186 M116 152 Q122 182 104 186" stroke="#455a64" stroke-width="3.5" fill="none"/><circle cx="100" cy="188" r="6" fill="#90a4ae"/><path d="M86 150 L100 166 L114 150" stroke="#9fb4c4" stroke-width="3" fill="none"/>'; break;
    case "beanie": s += '<path d="M66 154 Q100 172 134 154 L136 166 Q100 184 64 166 Z" fill="#f2f2f2"/>'; break;
  }
  return s;
}

function headwear(c) {
  switch (c.accessory) {
    case "beanie": return '<path d="M54 82 C52 30 148 30 146 82 Z" fill="#c0392b"/><rect x="52" y="74" width="96" height="14" rx="7" fill="#e74c3c"/><circle cx="100" cy="30" r="9" fill="#f2f2f2"/>';
    case "cap": return '<path d="M56 78 C56 38 144 38 144 78 Z" fill="' + darken(c.outfit, 0.9) + '"/><path d="M56 76 L160 76 Q150 88 120 84 L56 84 Z" fill="' + darken(c.outfit, 0.7) + '"/>';
    case "glasses": return '<g fill="none" stroke="#3b3b3b" stroke-width="2.6"><rect x="67" y="89" width="26" height="22" rx="8"/><rect x="107" y="89" width="26" height="22" rx="8"/><path d="M93 98 L107 98"/></g>';
    case "earrings": return '<circle cx="58" cy="112" r="3.2" fill="#f1c40f"/><circle cx="142" cy="112" r="3.2" fill="#f1c40f"/>';
    default: return "";
  }
}

function extras(mood) {
  switch (mood) {
    case "greeting": return '<g fill="#f6c343"><path d="M164 50 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4 Z"/><path d="M36 60 l2.5 6 6 2.5 -6 2.5 -2.5 6 -2.5 -6 -6 -2.5 6 -2.5 Z"/></g>';
    case "happy": return '<g fill="#f08aa0"><path d="M166 56 c-6 -8 -16 0 0 12 c16 -12 6 -20 0 -12 Z"/></g>';
    case "rush": return '<path d="M150 74 C156 86 162 92 156 98 C150 102 144 96 148 88 Z" fill="#7cc4f2"/><g stroke="#9aa5b8" stroke-width="3" stroke-linecap="round"><path d="M20 120 L40 120"/><path d="M14 136 L38 136"/><path d="M22 152 L40 152"/></g>';
    case "sorry": return '<path d="M40 64 q6 -10 12 0 q-6 6 -12 0" fill="none" stroke="#9aa5b8" stroke-width="2.5"/>';
    case "listening": return '<g fill="none" stroke="#9aa5b8" stroke-width="3" stroke-linecap="round"><path d="M160 92 q8 8 0 16"/><path d="M168 86 q14 14 0 28"/></g>';
    default: return "";
  }
}

// Raised hand for the greeting wave; rotates about the wrist in css/motion.css.
function waveHand(c) {
  return '<g class="c-wave"><path d="M150 186 Q156 170 160 152" stroke="' + c.skin + '" stroke-width="11" stroke-linecap="round" fill="none"/>' +
    '<ellipse cx="161" cy="146" rx="10" ry="11" fill="' + c.skin + '"/>' +
    '<path d="M154 138 v-9 M160 136 v-11 M166 137 v-9 M171 142 l5 -4" stroke="' + c.skin + '" stroke-width="5" stroke-linecap="round"/></g>';
}

export function characterSVG(id, mood = "listening") {
  const c = getCharacter(id);
  if (!c) return "";
  if (!MOODS.includes(mood)) mood = "listening";
  const skinShade = darken(c.skin, 0.88);
  const blush = mood === "greeting" || mood === "happy" || mood === "sorry";
  const hairInHead = c.hairStyle === "bun";
  // Groups (.c-body, .c-head, .c-eyes, .c-wave) are animation hooks for css/motion.css.
  return '<svg class="char-svg" viewBox="0 0 200 200" role="img" aria-label="' + esc(c.name + " – " + mood) + '">' +
    '<g class="c-body">' +
    (hairInHead ? "" : backHair(c)) +
    '<rect x="88" y="128" width="24" height="28" rx="8" fill="' + skinShade + '"/>' +
    outfit(c) +
    '<g class="c-head">' + (hairInHead ? backHair(c) : "") +
    '<ellipse cx="59" cy="102" rx="6" ry="9" fill="' + c.skin + '"/><ellipse cx="141" cy="102" rx="6" ry="9" fill="' + c.skin + '"/>' +
    '<path d="M60 84 C60 48 140 48 140 84 L138 106 C134 128 117 142 100 144 C83 142 66 128 62 106 Z" fill="' + c.skin + '"/>' +
    (c.beard ? '<path d="M64 112 C70 136 86 148 100 148 C114 148 130 136 136 112 C130 126 118 136 100 136 C82 136 70 126 64 112 Z" fill="' + c.hair + '"/>' : "") +
    (blush ? '<ellipse cx="74" cy="117" rx="7" ry="4" fill="#f28b9b" opacity=".45"/><ellipse cx="126" cy="117" rx="7" ry="4" fill="#f28b9b" opacity=".45"/>' : "") +
    '<g class="c-eyes">' + eyes(c, mood) + "</g>" + brows(c, mood) +
    '<path d="M99 110 Q101 113 98 115" stroke="' + skinShade + '" stroke-width="2" fill="none" stroke-linecap="round"/>' +
    mouth(mood) + frontHair(c) + headwear(c) + "</g>" + (mood === "greeting" ? waveHand(c) : "") + "</g>" + extras(mood) +
    "</svg>";
}

// Character with optional speech bubble. Re-render with setMood() as the scene changes.
// role: optional { en, vi } scene label that replaces the character's default role (pack role-play `role`).
export function avatar(id, mood, { cls = "", say = "", role = null } = {}) {
  if (!getCharacter(id)) return "";
  const c = getCharacter(id);
  return '<div class="char ' + cls + '" data-char="' + esc(id) + '" data-mood="' + esc(mood) + '">' +
    '<div class="char-art">' + characterSVG(id, mood) + "</div>" +
    (say ? '<div class="char-say">' + say + "</div>" : '<div class="char-name">' + esc(c.name) + '<span class="vi">' + esc((role || c.role).vi) + "</span></div>") +
    "</div>";
}

export function setMood(root, mood) {
  const el = root && (root.matches && root.matches("[data-char]") ? root : root.querySelector("[data-char]"));
  if (!el || el.dataset.mood === mood) return;
  el.dataset.mood = mood;
  el.querySelector(".char-art").innerHTML = characterSVG(el.dataset.char, mood);
  el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump");
}
