// The one meaning question after the learner first hears the conversation (listen-first dialogue step).
// Authored packs carry `dialogue.gist`; other packs get a fallback built only from lines and phrases in the pack.
const norm = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function authored(pack) {
  const g = pack.dialogue.gist, n = pack.dialogue.lines.length;
  if (!g || !g.question || !g.question.vi || !Array.isArray(g.options)) return null;
  const options = g.options.filter(o => o && o.vi);
  if (options.length !== g.options.length || options.length < 2 || options.length > 4) return null;
  if (!Number.isInteger(g.answer) || g.answer < 0 || g.answer >= options.length) return null;
  if (!Number.isInteger(g.line) || g.line < 0 || g.line >= n) return null;
  return { question: g.question, options, answer: g.answer, line: g.line, generated: false };
}

// Fallback: "Which of these did you hear?" The answer is the Vietnamese meaning of the other person's richest line;
// the two distractors are meanings of pack phrases that are not in the conversation at all. Nothing is invented.
export function fallbackGist(pack) {
  const lines = pack.dialogue.lines;
  const heardEn = lines.map(l => " " + norm(l.en) + " "), heardVi = lines.map(l => " " + norm(l.vi) + " ");
  // A phrase counts as heard when it is (part of) a line or a line is part of it, e.g. one sentence of a two-sentence line.
  const heard = (all, s) => !!s.trim() && all.some(l => l.includes(" " + s + " ") || (l.trim() && (" " + s + " ").includes(l)));
  let line = -1;
  lines.forEach((l, i) => {
    if (l.speaker !== "other" || !l.vi || !l.en) return;
    if (line < 0 || norm(l.en).split(" ").length > norm(lines[line].en).split(" ").length) line = i;
  });
  if (line < 0) return null;
  const seen = new Set([norm(lines[line].vi)]), wrong = [];
  for (const p of pack.phrases) {
    const vi = norm(p.vi);
    if (!p.vi || !vi || heard(heardEn, norm(p.en)) || heard(heardVi, vi) || seen.has(vi)) continue;
    seen.add(vi);
    wrong.push({ vi: p.vi });
    if (wrong.length === 2) break;
  }
  if (wrong.length < 2) return null;
  return { question: { en: "Which of these did you hear?", vi: "Bạn vừa nghe câu nào?" },
    options: [{ vi: lines[line].vi }, ...wrong], answer: 0, line, generated: true };
}

// null = no honest question for this pack: the step goes straight from listening to the reveal.
export const gistFor = pack => authored(pack) || fallbackGist(pack);
