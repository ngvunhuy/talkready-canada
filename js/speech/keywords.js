// Keyword spotting: did the learner say the important words? No scores, no percentages.
// Forgiving for Vietnamese-accented English (unless exact=true for Sound Focus drills),
// while keeping numbers, sizes, and negations ("no onion") strict with specific feedback.
const STOP = new Set(("a an the and or but so to of in on at for with by from is are was were be been am i you he she it we they " +
  "me my your his her its our their this that these those there here what which who how when where can could would will " +
  "do does did have has had please just let oh eh isn't it's that's i'm i'll there's don't sorry okay ok yes no").split(" "));

export function normalize(text) {
  return String(text).toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\$/g, " ")
    .replace(/[^a-z0-9'.\s-]/g, " ")
    .replace(/(\D)\.|\.(\D|$)/g, "$1 $2")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Rule 1: final -s / -ed / -ing dropped (wings→wing, baked→bake, cups→cup, iced→ice).
function stems(w) {
  const out = new Set([w]);
  if (w.length >= 4) {
    if (w.endsWith("ies")) out.add(w.slice(0, -3) + "y");
    if (w.endsWith("ing") && w.length >= 5) out.add(w.slice(0, -3));
    if (w.endsWith("ed")) { out.add(w.slice(0, -2)); out.add(w.slice(0, -1)); }
    if (w.endsWith("es")) { out.add(w.slice(0, -2)); out.add(w.slice(0, -1)); }
    else if (w.endsWith("s") && !w.endsWith("ss")) out.add(w.slice(0, -1));
  }
  return [...out];
}

// Build a regex for one target stem allowing Vietnamese-accent confusions:
//   th → t/d (thank→tank, this→dis, three→tree)
//   v  → b/f (very→bery/fery, five→fibe/fife, vanilla→banilla)
//   l  ↔ r   (latte→ratte, regular→legular, cream→cleam)
const reCache = new Map();
function accentRegex(target) {
  let re = reCache.get(target);
  if (re) return re;
  let pat = "^";
  for (let i = 0; i < target.length; i++) {
    if (target[i] === "t" && target[i + 1] === "h") { pat += "(?:th|t|d)"; i++; continue; }
    const ch = target[i];
    if (ch === "v") pat += "[vbf]";
    else if (ch === "l" || ch === "r") pat += "[lr]";
    else pat += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  pat += "$";
  re = new RegExp(pat);
  reCache.set(target, re);
  return re;
}

// Rule 4: final consonant(s) (+ optional silent e) dropped (cheese→chee, milk→mil, card→car, toast→toas).
// Requires target ≥ 4 chars and heard ≥ 3 chars so short noise words never match unrelated targets.
function droppedEndingTargets(target) {
  const out = [];
  if (target.length < 4) return out;
  const m = target.match(/([bcdfghjklmnpqrstvwxz]+e?)$/);
  if (m) {
    const base = target.slice(0, -m[1].length);
    if (base.length >= 3 && m[1].length <= 2) out.push(base);
    if (m[1].length >= 2 && target.length - 1 >= 3) out.push(target.slice(0, -1));
  }
  return out;
}

// Does one heard token match one target word under the accent rules?
export function tokenMatches(heard, target, exact) {
  if (!heard || !target) return false;
  if (heard === target) return true;
  if (exact) return false;
  const hStems = stems(heard);
  const tStems = stems(target);
  for (const ts of tStems) {
    const re = accentRegex(ts);
    for (const hs of hStems) if (re.test(hs)) return true;
    // Final consonant drop (never on pure digits)
    if (!/^\d+$/.test(ts)) {
      for (const base of droppedEndingTargets(ts)) {
        const bre = accentRegex(base);
        for (const hs of hStems) if (hs.length >= 3 && bre.test(hs)) return true;
      }
    }
  }
  return false;
}

// ---- Critical tokens: numbers, sizes, and negations ----
const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const PRONOUN_ONE = new Set(["which", "this", "that", "the", "each", "any", "every", "another", "other", "no", "big", "small", "first", "last", "a", "an"]);
const IDIOM_ONE = new Set(["moment", "second", "sec", "more", "thing"]);

// Extract numbers as { val: "12", label: "twelve" } from text.
// allowTree: when the target expects "three" (3), "tree" (th→t) is read as 3.
export function extractNumbers(text, allowTree = false) {
  const raw = String(text || "").toLowerCase().replace(/[’‘]/g, "'").replace(/\$/g, " ")
    .replace(/(\d)\.(\d)/g, "$1__DEC__$2").replace(/[^a-z0-9_]+/g, " ").replace(/__DEC__/g, ".");
  const toks = raw.trim().split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    // Decimal/price like 4.50 or 12.50
    const dm = t.match(/^(\d+)\.(\d+)$/);
    if (dm) {
      out.push({ val: String(Number(dm[1])), label: t });
      if (dm[2] !== "00") out.push({ val: String(Number(dm[2])), label: t });
      continue;
    }
    const im = t.match(/^(\d+)$/);
    if (im) {
      if (im[1] !== "00") out.push({ val: String(Number(im[1])), digits: im[1], label: im[1] });
      continue;
    }
    if ((t === "half" || t === "quarter") && (toks[i + 1] === "past" || toks[i + 1] === "after") && toks[i + 2]) {
      const hrTok = toks[i + 2];
      const hr = /^\d+$/.test(hrTok) ? Number(hrTok) : (hrTok in NUM_WORDS ? NUM_WORDS[hrTok] : null);
      if (hr != null) {
        out.push({ val: String(hr), digits: String(hr), label: hrTok });
        out.push({ val: t === "half" ? "30" : "15", digits: t === "half" ? "30" : "15", label: t + " " + toks[i + 1] + " " + hrTok });
        i += 2;
        continue;
      }
    }
    if (t === "oh" || t === "o") {
      const prev = toks[i - 1], nxt = toks[i + 1];
      const isNum = x => x && (/^\d+$/.test(x) || x in NUM_WORDS || x === "oh" || x === "o");
      if (isNum(prev) && isNum(nxt)) {
        out.push({ val: "0", digits: "0", label: t });
        continue;
      }
    }
    if (t === "one" && (PRONOUN_ONE.has(toks[i - 1]) || IDIOM_ONE.has(toks[i + 1]))) continue;
    let w = t;
    if (allowTree && (w === "tree" || w === "dree")) w = "three";
    else if (w === "fibe" || w === "fife") w = "five";
    else if (w === "tirty") w = "thirty";
    else if (w === "tirteen") w = "thirteen";
    if (!(w in NUM_WORDS)) continue;
    let v = NUM_WORDS[w];
    let label = t;
    // Compound tens + units: "twenty five" → 25
    const next = toks[i + 1];
    if (v >= 20 && v < 100 && v % 10 === 0 && next in NUM_WORDS && NUM_WORDS[next] > 0 && NUM_WORDS[next] < 10) {
      v += NUM_WORDS[next];
      label = t + " " + next;
      i++;
    }
    out.push({ val: String(v), label });
  }
  return out;
}

const SIZES = ["small", "medium", "large", "regular", "tall", "grande", "venti", "mini"];
function extractSizes(text, exact) {
  const toks = normalize(text).split(" ").filter(Boolean);
  const found = [];
  for (const s of SIZES) {
    if (toks.some(t => tokenMatches(t, s, exact))) found.push(s);
  }
  return [...new Set(found)];
}

const NEG_SKIP = new Set(["problem", "worries", "worry", "thanks", "thank", "that", "that's", "thats", "i", "it", "it's", "we", "you", "one", "way", "need"]);
const NEG_WORDS = new Set(["no", "not", "without", "don't", "dont", "isn't", "isnt", "aren't", "arent", "wasn't", "wasnt", "weren't", "werent", "hasn't", "hasnt", "haven't", "havent", "doesn't", "doesnt", "didn't", "didnt", "can't", "cant", "won't", "wont", "never", "hold", "none", "zero"]);
const VERBAL_NEG = new Set(["not", "don't", "dont", "doesn't", "doesnt", "haven't", "havent", "hasn't", "hasnt", "didn't", "didnt"]);
function extractNegations(text) {
  const toks = normalize(text).split(" ").filter(Boolean);
  const out = [];
  for (let i = 0; i < toks.length - 1; i++) {
    const t = toks[i], next = toks[i + 1];
    if ((t === "no" || t === "without") && next.length >= 2 && !NEG_SKIP.has(next) && !STOP.has(next)) {
      out.push({ neg: t, item: next, phrase: t + " " + next });
    }
  }
  return out;
}

function checkCritical(targetText, heardText, exact, keywords = []) {
  if (!targetText) return null;
  // 1. Numbers
  const tNums = extractNumbers(targetText, false);
  if (tNums.length) {
    const wantsThree = tNums.some(n => n.val === "3" || (n.digits && n.digits.includes("3")));
    const hNums = extractNumbers(heardText, !exact && wantsThree);
    const tSeq = tNums.map(n => n.digits || n.val).join("");
    const hSeq = hNums.map(n => n.digits || n.val).join("");
    const hasPlainDollar = /\$\d+(?!\.\d)/.test(heardText) || /\$\d+(?!\.\d)/.test(targetText);
    const isCodeOrTime = (!hasPlainDollar && tSeq.length >= 3 &&
      (tNums.some(n => n.digits && n.digits.length >= 3) || hNums.some(n => n.digits && n.digits.length >= 3))) ||
      /\d:\d\d/.test(targetText) || /\d:\d\d/.test(heardText);
    if (isCodeOrTime && tSeq && hSeq === tSeq) {
      // Exact digit-sequence match for codes/years/phones (472, 4217, 1990, 306-555-0142) or colon times (3:30, 8:05)
    } else {
      const tVals = new Set(tNums.map(n => n.val));
      const hVals = new Set(hNums.map(n => n.val));
      const wrong = hNums.find(n => !tVals.has(n.val));
      const missing = tNums.find(n => !hVals.has(n.val));
      if (wrong && missing) {
        return {
          kind: "number", heard: wrong.label, expected: missing.label,
          en: "I heard " + wrong.label + ". The order is " + missing.label + ".",
          vi: "Mình nghe là " + wrong.label + ". Đơn là " + missing.label + ".",
        };
      }
      if (wrong) {
        const exp = tNums[0].label;
        return {
          kind: "number", heard: wrong.label, expected: exp,
          en: "I heard " + wrong.label + ". The order is " + exp + ".",
          vi: "Mình nghe là " + wrong.label + ". Đơn là " + exp + ".",
        };
      }
      if (missing) {
        return {
          kind: "number", heard: "", expected: missing.label,
          en: "I didn't hear the number. The order is " + missing.label + ".",
          vi: "Mình chưa nghe thấy con số. Đơn là " + missing.label + ".",
        };
      }
    }
  }
  // 2. Sizes (only when target specifies a single order size, not a question listing sizes)
  const tSizes = extractSizes(targetText, true);
  if (tSizes.length === 1) {
    const hSizes = extractSizes(heardText, exact);
    const wrong = hSizes.find(s => s !== tSizes[0]);
    if (wrong && !hSizes.includes(tSizes[0])) {
      return {
        kind: "size", heard: wrong, expected: tSizes[0],
        en: "I heard " + wrong + ". The order is " + tSizes[0] + ".",
        vi: "Mình nghe là " + wrong + ". Đơn là " + tSizes[0] + ".",
      };
    }
  }
  // 3. Negations ("no onion", "without sugar", etc.)
  const tNegs = extractNegations(targetText);
  if (tNegs.length) {
    const hToks = normalize(heardText).split(" ").filter(Boolean);
    const altsFor = item => {
      const set = new Set([item]);
      for (const k of keywords || []) {
        if (!Array.isArray(k)) continue;
        const toks = k.flatMap(a => normalize(a).split(" ").filter(Boolean));
        if (toks.some(w => tokenMatches(w, item, exact))) toks.forEach(w => { if (!NEG_WORDS.has(w) && !STOP.has(w)) set.add(w); });
      }
      return [...set];
    };
    const hasNegatedItem = item => {
      const alts = altsFor(item);
      for (let i = 0; i < hToks.length; i++) {
        if (!alts.some(a => tokenMatches(hToks[i], a, exact))) continue;
        if ((i > 0 && NEG_WORDS.has(hToks[i - 1])) || (i > 1 && NEG_WORDS.has(hToks[i - 2])) || (i > 2 && VERBAL_NEG.has(hToks[i - 3]))) return true;
      }
      return false;
    };
    const missingNeg = tNegs.find(neg => !hasNegatedItem(neg.item));
    if (missingNeg) {
      return {
        kind: "negation", heard: "", expected: missingNeg.phrase,
        en: "Watch the negation: the order is “" + missingNeg.phrase + "”.",
        vi: "Chú ý từ phủ định: đơn là “" + missingNeg.phrase + "”.",
      };
    }
  }
  return null;
}

// Pick up to 4 meaningful words when a phrase has no explicit keywords.
export function autoKeywords(sentence) {
  const words = normalize(sentence).split(" ").filter(w => w.length >= 3 && !STOP.has(w));
  const uniq = [...new Set(words)];
  if (!uniq.length) return normalize(sentence).split(" ").filter(Boolean).slice(0, 2);
  return uniq.sort((a, b) => b.length - a.length).slice(0, 4);
}

export function keywordsFor(phrases) {
  const list = [];
  phrases.forEach(p => (p.keywords && p.keywords.length ? p.keywords : autoKeywords(p.en)).forEach(k => list.push(k)));
  return list;
}

function matchPhrase(parts, tokens, exact) {
  if (parts.length === 1) return tokens.some(t => tokenMatches(t, parts[0], exact));
  for (let i = 0; i <= tokens.length - parts.length; i++) {
    let ok = true;
    for (let j = 0; j < parts.length; j++) {
      if (!tokenMatches(tokens[i + j], parts[j], exact)) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function matchOne(alts, text, tokens, exact) {
  return [].concat(alts).some(a => {
    const n = normalize(String(a));
    if (!n) return false;
    const parts = n.split(" ").filter(Boolean);
    if (parts.length > 1) {
      if ((" " + text + " ").includes(" " + n + " ")) return true;
      return !exact && matchPhrase(parts, tokens, false);
    }
    // Also match number-word ↔ digit equivalence (e.g. keyword "12" vs heard "twelve", or "three" vs "3"/"tree")
    if (!exact && /^\d+$/.test(n)) {
      const hNums = extractNumbers(text, n === "3");
      if (hNums.some(x => x.val === String(Number(n)))) return true;
    }
    if (!exact && n in NUM_WORDS) {
      const hNums = extractNumbers(text, n === "three");
      if (hNums.some(x => x.val === String(NUM_WORDS[n]))) return true;
    }
    return tokens.some(t => tokenMatches(t, n, exact));
  });
}

// keywords: array of strings or arrays of alternatives. transcripts: recognizer alternatives.
// exact: no accent/stemming relaxation (sound focus drills those endings).
// opts: { target?: string } — full target line for short-line (1–3 words) and critical-token checks.
export function check(keywords, transcripts, exact, opts = {}) {
  const label = k => [].concat(k)[0];
  const target = opts && opts.target ? String(opts.target) : "";
  const targetWords = target ? normalize(target).split(" ").filter(Boolean).length : 0;
  const shortLine = (targetWords > 0 && targetWords <= 3) || (!target && keywords.length === 1);
  const n = keywords.length;
  const need = opts && opts.requireAll ? n : (shortLine ? 1 : (n <= 1 ? 1 : Math.ceil(n * 0.6)));

  let best = null;
  transcripts.forEach((tr, i) => {
    const text = normalize(tr);
    const tokens = text.split(" ").filter(Boolean);
    const matched = [], missing = [];
    keywords.forEach(k => (matchOne(k, text, tokens, exact) ? matched : missing).push(label(k)));
    const critical = checkCritical(target, tr, exact, keywords);
    const pass = !critical && matched.length >= need;
    const score = (pass ? 1000 : 0) + (!critical ? 100 : 0) + matched.length;
    if (!best || score > best._score) best = { heard: tr, matched, missing, critical, pass, alt: i, _score: score };
  });
  if (!best) best = { heard: "", matched: [], missing: keywords.map(label), critical: null, pass: false };
  delete best._score;
  const ratio = n ? best.matched.length / n : 1;
  best.heard = best.heard || transcripts[0] || ""; // show the best-matching alternative
  best.nearMiss = !best.pass && !best.critical && best.matched.length > 0 && ratio >= 0.4;
  best.partial = best.nearMiss;
  return best;
}
