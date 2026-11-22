// Generative numbers drill (R-02): random prices, times, phone numbers and quantities, their spoken forms,
// keyword alternatives for the speech check and one-digit-off distractors. All words, frames and ranges come
// from packs/numbers-drill.json; this module holds only the rules that combine them.
let data = null;

export async function loadNumbers() {
  if (data) return data;
  const res = await fetch("packs/numbers-drill.json", { cache: "no-cache" });
  if (!res.ok) throw new Error("Could not load packs/numbers-drill.json (" + res.status + ")");
  data = await res.json();
  return data;
}
export const numbersData = () => data;
export const NUMBERS_ID = "numbers";
export const CATEGORIES = ["money", "time", "phone", "qty"];

const int = (rnd, lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = (rnd, a) => a[Math.floor(rnd() * a.length)];
const pad2 = n => String(n).padStart(2, "0");
const fillFrame = (s, slots) => s.replace(/\{(spoken|Spoken|written)\}/g, (m, k) => k === "Spoken" ? slots.spoken[0].toUpperCase() + slots.spoken.slice(1) : slots[k]);

export function words(n, d = data) {
  const w = d.words;
  if (n < 20) return w.ones[n];
  return w.tens[Math.floor(n / 10)] + (n % 10 ? "-" + w.ones[n % 10] : "");
}
// Under 10: "oh five".
const minuteWords = (m, d) => (m < 10 ? d.words.zero + " " + d.words.ones[m] : words(m, d));
const digitWord = (c, d) => (c === "0" ? d.words.zero : d.words.ones[+c]);

// Every way to say a digit string one digit at a time ("oh"/"o"/"zero" for 0), capped for long runs of zeros.
function digitAlts(digits, d) {
  let out = [""];
  for (const c of digits) {
    const opts = c === "0" ? d.words.zeroAlts : [d.words.ones[+c]];
    out = out.flatMap(p => opts.map(o => (p ? p + " " : "") + o)).slice(0, 81);
  }
  return out;
}

// ---- Values: { cat, v } → written / spoken / keywords ----
export function written(cat, v, d = data) {
  switch (cat) {
    case "money": return "$" + v.d + "." + pad2(v.c);
    case "time": return v.h + ":" + pad2(v.m);
    case "phone": return v.area + "-" + v.mid + "-" + v.last;
    case "qty": return v.n + " " + qtyNoun(v, d).en;
  }
}
// The written value as a Vietnamese learner reads it (quantities name the item in Vietnamese; other kinds are digits).
export const writtenVi = (cat, v, d = data) => (cat === "qty" ? v.n + " " + qtyNoun(v, d).vi : written(cat, v, d));
function qtyNoun(v, d) {
  const it = d.categories.qty.items[v.item];
  const size = it.sized && v.size != null ? d.categories.qty.sizes[v.size] : null;
  return { en: (size ? size.en + " " : "") + (v.n === 1 ? it.one : it.many), vi: it.vi + (size ? " " + size.vi : "") };
}
export function spoken(cat, v, d = data) {
  switch (cat) {
    case "money": return words(v.d, d) + " " + minuteWords(v.c, d);
    case "time": return words(v.h, d) + " " + (v.m ? minuteWords(v.m, d) : d.words.oclock);
    case "phone": return [v.area, v.mid, v.last].map(g => [...g].map(c => digitWord(c, d)).join(" ")).join(", ");
    case "qty": return words(v.n, d) + " " + qtyNoun(v, d).en;
  }
}
// Keyword alternatives for the existing keyword check (2 key words each, so both must be said).
export function keywords(cat, v, d = data) {
  switch (cat) {
    case "money": {
      const whole = v.d + "." + pad2(v.c);
      const cents = v.c < 10 ? digitAlts(pad2(v.c), d).concat([pad2(v.c)]) : [words(v.c, d), String(v.c)];
      return [[words(v.d, d), String(v.d), whole], cents.concat([whole])];
    }
    case "time": {
      const mins = !v.m ? d.words.oclockAlts.slice() : v.m < 10 ? digitAlts(pad2(v.m), d).concat([pad2(v.m)]) : [words(v.m, d), String(v.m)];
      return [[words(v.h, d), String(v.h)], mins];
    }
    case "phone": {
      const all = v.area + v.mid + v.last, rest = v.mid + v.last;
      return [digitAlts(v.area, d).concat([v.area, all]), digitAlts(rest, d).concat([v.mid + " " + v.last, rest, all])];
    }
    case "qty": {
      const it = d.categories.qty.items[v.item];
      return [[words(v.n, d), String(v.n)].concat(v.n === 1 ? ["a", "an"] : []), [it.one, it.many]];
    }
  }
}

// ---- Random values ----
function randomValue(cat, rnd, d) {
  const c = d.categories[cat];
  switch (cat) {
    case "money": return { d: int(rnd, c.dollars[0], c.dollars[1]), c: int(rnd, c.cents[0], c.cents[1]) };
    case "time": {
      const k = pick(rnd, c.kinds);
      const steps = Math.floor(60 / k.minuteStep);
      return { kind: k.id, h: int(rnd, k.hours[0], k.hours[1]), m: int(rnd, 0, steps - 1) * k.minuteStep };
    }
    case "phone": return { area: pick(rnd, c.areaCodes), mid: String(int(rnd, 200, 999)), last: String(int(rnd, 0, 9999)).padStart(4, "0") };
    case "qty": {
      const item = int(rnd, 0, c.items.length - 1);
      return { n: int(rnd, c.range[0], c.range[1]), item, size: c.items[item].sized ? int(rnd, 0, c.sizes.length - 1) : null };
    }
  }
}

function framesOf(cat, v, d) {
  const c = d.categories[cat];
  return cat === "time" ? c.kinds.find(k => k.id === v.kind).frames : c.frames;
}

// One drill item. rnd is injectable so tests can seed it.
export function makeItem(cat, v, rnd = Math.random, d = data) {
  const w = written(cat, v, d), s = spoken(cat, v, d);
  const fr = pick(rnd, framesOf(cat, v, d));
  const vi = cat === "qty" ? v.n + " " + qtyNoun(v, d).vi : w;
  return { cat, v, written: w, spoken: s, keywords: keywords(cat, v, d),
    say: fillFrame(fr.en, { spoken: s, written: w }), vi: fillFrame(fr.vi, { spoken: s, written: vi }) };
}

export function generate(cat, rnd = Math.random, d = data, avoid = []) {
  const skip = new Set((d.avoid || []).concat(avoid));
  for (let tries = 0; tries < 50; tries++) {
    const v = randomValue(cat, rnd, d);
    const it = makeItem(cat, v, rnd, d);
    if (!skip.has(it.written)) return it;
  }
  return makeItem(cat, randomValue(cat, rnd, d), rnd, d);
}

// A round: the plan's categories in order, never the same written value twice.
export function round(rnd = Math.random, d = data) {
  const seen = [];
  return (d.roundPlan || CATEGORIES).slice(0, d.roundItems || 5).map(cat => {
    const it = generate(cat, rnd, d, seen);
    seen.push(it.written);
    return it;
  });
}

// ---- Distractors: same category, exactly one digit different (quantities: the nearest other counts) ----
function valid(cat, v, d) {
  switch (cat) {
    case "money": return v.d >= 1 && v.d <= 99 && v.c >= 0 && v.c <= 99;
    case "time": return v.h >= 1 && v.h <= 12 && v.m >= 0 && v.m <= 59;
    case "phone": return /^[2-9]\d\d$/.test(v.area) && /^[2-9]\d\d$/.test(v.mid);
    case "qty": return v.n >= d.categories.qty.range[0] && v.n <= d.categories.qty.range[1];
  }
}
function oneDigitVariants(cat, v, d) {
  const out = [];
  const swapIn = (str, i, c) => str.slice(0, i) + c + str.slice(i + 1);
  const each = (str, set) => { for (let i = 0; i < str.length; i++) for (const c of "0123456789") if (c !== str[i]) { const x = set(swapIn(str, i, c)); if (x && valid(cat, x, d)) out.push(x); } };
  switch (cat) {
    case "money": each(String(v.d) + pad2(v.c), s => (s[0] === "0" ? null : { d: +s.slice(0, -2), c: +s.slice(-2) })); break;
    case "time": each(String(v.h) + pad2(v.m), s => (s[0] === "0" ? null : { kind: v.kind, h: +s.slice(0, -2), m: +s.slice(-2) })); break;
    case "phone": each(v.area + v.mid + v.last, s => ({ area: s.slice(0, 3), mid: s.slice(3, 6), last: s.slice(6) })); break;
    case "qty": each(String(v.n), s => (s[0] === "0" ? null : Object.assign({}, v, { n: +s }))); break;
  }
  return out;
}
export function distractors(item, n = 3, rnd = Math.random, d = data) {
  const pool = oneDigitVariants(item.cat, item.v, d);
  if (item.cat === "qty") {
    const [lo, hi] = d.categories.qty.range;
    for (let k = 1; pool.length < 12 && k <= hi; k++) for (const m of [item.v.n - k, item.v.n + k]) if (m >= lo && m <= hi) pool.push(Object.assign({}, item.v, { n: m }));
  }
  const byText = new Map();
  for (const v of pool.sort(() => rnd() - 0.5)) { const w = written(item.cat, v, d); if (w !== item.written && !byText.has(w)) byText.set(w, v); }
  return [...byText.entries()].slice(0, n).map(([w, v]) => makeItem(item.cat, v, rnd, d));
}

// Number of digit positions where two written forms differ (same length), or Infinity.
export function digitDiff(a, b) {
  if (a.length !== b.length) return Infinity;
  let k = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { if (!/\d/.test(a[i] + b[i])) return Infinity; k++; }
  return k;
}
