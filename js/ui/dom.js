// Small DOM helpers shared by all screens.
import { cfg } from "../admin-config.js";
export const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Bilingual label: English first with Vietnamese support text below (or the reverse when the UI language is VI-first).
export function bi(en, vi) {
  if (en && typeof en === "object") { vi = en.vi; en = en.en; }
  if (vi && cfg("ui_language") === "vi") return biVi(en, vi);
  return esc(en) + (vi ? ' <span class="vi">' + esc(vi) + "</span>" : ""); // the space keeps EN and VI apart in inline/flex layouts and in copied text
}

// Always Vietnamese first, English below (VI-first UI language and Simple mode tab labels).
export function biVi(en, vi) {
  if (en && typeof en === "object") { vi = en.vi; en = en.en; }
  return esc(vi) + ' <span class="vi en-sub" lang="en">' + esc(en) + "</span>";
}

export function html(el, markup) { el.innerHTML = markup; return el; }

export function $(sel, root = document) { return root.querySelector(sel); }

export function on(root, sel, fn) {
  const el = root.querySelector(sel);
  if (el) el.addEventListener("click", fn);
  return el;
}

export function button({ en, vi, icon = "", kind = "secondary", id = "", attrs = "", viFirst = false }) {
  return '<button class="btn ' + kind + '"' + (id ? ' id="' + id + '"' : "") + " " + attrs + ">" +
    (icon ? '<span class="btn-ico" aria-hidden="true">' + icon + "</span>" : "") +
    '<span class="btn-txt">' + (viFirst ? biVi : bi)(en, vi) + "</span></button>";
}

// Listen buttons: 1x and 0.75x. Handled by the global [data-say] click handler.
// line: { pack, ref } of a pre-recorded audio file (js/speech/audio.js), if the text has one.
export function listenRow(text, who = "you", { slow = true, line = null } = {}) {
  const t = esc(text) + (line ? '" data-pack="' + esc(line.pack) + '" data-ref="' + esc(line.ref) : "");
  return '<div class="listen-row">' +
    '<button class="btn listen" data-say="' + t + '" data-who="' + who + '" data-rate="1" aria-label="Listen / Nghe">🔊 <span>1×</span></button>' +
    (slow ? '<button class="btn listen" data-say="' + t + '" data-who="' + who + '" data-rate="0.75" aria-label="Listen slowly / Nghe chậm">🐢 <span>0.75×</span></button>' : "") +
    "</div>";
}

export function phraseCard(p, { vi = true, num = true, listen = true, cls = "", line = null } = {}) {
  return '<div class="card phrase ' + cls + '">' +
    (num && p.n ? '<div class="num">#' + p.n + "</div>" : "") +
    '<div class="en big-en">' + esc(p.en) + "</div>" +
    (vi && p.vi ? '<div class="vi">' + esc(p.vi) + "</div>" : "") +
    (listen ? listenRow(p.en, "you", { line }) : "") + "</div>";
}

export function shuffle(a, rnd = Math.random) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export function confirmBi(en, vi) { return window.confirm(cfg("ui_language") === "vi" ? vi + "\n" + en : en + "\n" + vi); }
