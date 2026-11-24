// Keyword spotting: did the learner say the important words? No scores, no percentages.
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

const stem = w => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w);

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

function matchOne(alts, text, tokens, exact) {
  return [].concat(alts).some(a => {
    const n = normalize(String(a));
    if (!n) return false;
    if (n.includes(" ")) return (" " + text + " ").includes(" " + n + " ");
    return tokens.some(t => t === n || (!exact && stem(t) === stem(n)));
  });
}

// keywords: array of strings or arrays of alternatives. transcripts: recognizer alternatives.
// exact: no -s/-ed/-ing stemming (sound focus drills those endings).
export function check(keywords, transcripts, exact) {
  const label = k => [].concat(k)[0];
  let best = null;
  transcripts.forEach((tr, i) => {
    const text = normalize(tr);
    const tokens = text.split(" ");
    const matched = [], missing = [];
    keywords.forEach(k => (matchOne(k, text, tokens, exact) ? matched : missing).push(label(k)));
    if (!best || matched.length > best.matched.length) best = { heard: tr, matched, missing, alt: i };
  });
  if (!best) best = { heard: "", matched: [], missing: keywords.map(label) };
  const n = keywords.length;
  const need = n <= 2 ? n : Math.ceil(n * 0.6);
  best.heard = transcripts[0] || best.heard; // always show what was actually heard first
  best.pass = best.matched.length >= need;
  return best;
}
