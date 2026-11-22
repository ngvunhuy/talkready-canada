// Varied re-asks for mistake drills (swap sets in packs/drill-variants.json).
let data = null;
export async function loadVariants() {
  if (data) return data;
  const res = await fetch("packs/drill-variants.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load packs/drill-variants.json (" + res.status + ")");
  data = await res.json();
  return data;
}

const reOf = w => new RegExp("\\b" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
const keepCase = (src, w) => (src[0] === src[0].toUpperCase() ? w[0].toUpperCase() + w.slice(1) : w);
const packText = pack => pack.phrases.map(p => p.en).join(" \n ").toLowerCase();

// { en, vi, label } with one word swapped, or null when the pack has no other member to swap in.
// The result is NOT a correct sentence: callers may use it only as a distractor, never as the answer key.
export function vary(phrase, pack, rnd = Math.random) {
  if (!data) return null;
  const text = packText(pack);
  for (const set of data.sets) {
    const present = set.words.filter(w => reOf(w.en).test(phrase.en));
    if (present.length !== 1) continue;
    const from = present[0];
    if (from.vi && !phrase.vi.toLowerCase().includes(from.vi.toLowerCase())) continue;
    const options = set.words.filter(w => w !== from && reOf(w.en).test(text));
    if (!options.length) continue;
    const to = options[Math.floor(rnd() * options.length)];
    const en = phrase.en.replace(reOf(from.en), m => keepCase(m, to.en));
    const viRe = new RegExp(from.vi.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const vi = phrase.vi.replace(viRe, m => keepCase(m, to.vi));
    return { en, vi, label: set.label };
  }
  return null;
}

export function otherCustomer(current, rnd = Math.random) {
  const list = ((data && data.customers) || []).filter(c => c !== current);
  return list.length ? list[Math.floor(rnd() * list.length)] : current;
}

export const sessionSize = () => (data && data.sessionItems) || 8;
export const sessionMinutes = () => (data && data.sessionMinutes) || 5;
