// End-of-role-play feedback: what went well + at most 3 things to practise. No scores.
const MAX_PRACTICE = 3;

export function buildFeedback(rp, results) {
  const n = rp.turns.length;
  const spoken = r => r && !r.self && !r.typed; // typed answers are checked too, but are not "said"
  const recTurns = results.filter(spoken);
  const firstTry = recTurns.filter(r => r.firstPass).length;
  const hints = results.filter(r => r && r.hint).length;
  const well = [{ en: "You reached the goal: " + rp.goal.en, vi: "Bạn đã đạt mục tiêu: " + rp.goal.vi }];
  if (recTurns.length && firstTry) well.push({ en: "You said the key words first time in " + firstTry + " of " + n + " replies.", vi: "Bạn nói đúng từ khóa ngay lần đầu ở " + firstTry + " trên " + n + " câu." });
  else if (results.some(r => r && r.typed)) well.push({ en: "You answered all " + n + " replies.", vi: "Bạn đã trả lời cả " + n + " câu." });
  else well.push({ en: "You answered all " + n + " replies out loud.", vi: "Bạn đã trả lời thành tiếng cả " + n + " câu." });
  if (!hints) well.push({ en: "You didn't need any hints.", vi: "Bạn không cần gợi ý nào." });
  else if (recTurns.some(r => r.attempts > 1 && r.pass)) well.push({ en: "You tried again and got it.", vi: "Bạn đã thử lại và làm được." });

  const practice = [];
  results.forEach((r, i) => {
    if (!r) return;
    const phrase = rp.turns[i].youPhrases[0];
    let reason = null;
    if (!r.self && !r.pass) reason = { en: "Key words to say: " + r.missing.join(", "), vi: "Từ khóa cần nói: " + r.missing.join(", ") };
    else if (spoken(r) && !r.firstPass) reason = { en: "It took more than one try.", vi: "Bạn cần thử hơn một lần." };
    else if (r.hint) reason = { en: "You used a hint here.", vi: "Bạn đã dùng gợi ý ở câu này." };
    if (reason) practice.push({ phrase, reason, weight: !r.pass ? 3 : !r.firstPass ? 2 : 1 });
  });
  practice.sort((a, b) => b.weight - a.weight);
  // Task outcome reached: every reply ended with the key words (spoken, typed, repair pattern) or "I said it".
  const reached = results.length === n && results.every(r => r && (r.pass || r.self));
  return { well: well.slice(0, 3), practice: practice.slice(0, MAX_PRACTICE), firstTry, turns: n, hints, reached };
}
