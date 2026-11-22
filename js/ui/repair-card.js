// Day-1 repair toolkit ("When you don't understand"), reachable from every lesson and role-play.
// Content lives in packs/repair-card.json; {pack, phrase} references reuse pack phrases (e.g. cafe-13-clarify).
import { loadPack, resolve } from "../content-loader.js";
import { esc, bi, phraseCard } from "./dom.js";

let card = null;

async function item(ref) {
  if (!ref.pack) return ref;
  const p = resolve(await loadPack(ref.pack), ref.phrase);
  if (!p) throw new Error("repair-card: unknown phrase " + ref.pack + "/" + ref.phrase);
  return { en: p.en, vi: p.vi };
}

export async function loadRepairCard() {
  if (card) return card;
  const res = await fetch("packs/repair-card.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load packs/repair-card.json (" + res.status + ")");
  const raw = await res.json();
  for (const s of raw.strategies) s.items = await Promise.all(s.phrases.map(item));
  card = raw;
  return card;
}

export const getRepairCard = () => card;

export function repairCardHTML(c = card) {
  if (!c) return "";
  return '<div class="repair-card"><div class="repair-head">❓ ' + bi(c.title) + "</div>" +
    (c.intro ? '<p class="repair-intro">' + bi(c.intro) + "</p>" : "") +
    c.strategies.map((s, i) => '<div class="repair-strat" data-id="' + esc(s.id) + '">' +
      '<div class="label"><span class="repair-n">' + (i + 1) + "</span> " + esc(s.icon || "") + " " + bi(s.label) + "</div>" +
      s.items.map(p => phraseCard(p, { num: false })).join("") +
      (s.tip ? '<p class="repair-tip">' + bi(s.tip) + "</p>" : "") + "</div>").join("") + "</div>";
}

export async function renderRepair(root) {
  await loadRepairCard();
  root.innerHTML = '<div class="screen">' + repairCardHTML() + "</div>";
}
