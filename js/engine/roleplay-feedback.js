// End-of-role-play feedback: what went well + at most 3 things to practise. No scores.
const MAX_PRACTICE = 3;

// The completion-recap line for a role-play, from the .finish data attributes (d.rp, d.rpReached, d.rpName, d.rpRole*).
// Reached: what she did in THIS scene (its taskOutcome) and with whom. A pack-wide finishWell.roleplay is written for
// a pack's single role-play, so it is used only when the pack has one; otherwise it could credit another scene.
export function rpWellLine(pack, d) {
  const reached = d.rpReached === "true";
  const rps = (pack && pack.roleplays) || [];
  const over = pack && pack.finishWell && pack.finishWell.roleplay;
  if (reached && over && rps.length === 1) return over;
  if (!d.rpName) return null;
  const with_ = { en: d.rpName + " (" + d.rpRoleEn + ")", vi: d.rpName + " (" + d.rpRoleVi + ")" };
  if (!reached) return { en: "You went through the whole scene with " + with_.en, vi: "Bạn đã đi hết cảnh với " + with_.vi };
  const t = (rps.find(r => r.id === d.rp) || {}).taskOutcome;
  return t ? { en: t.en.replace(/\.$/, "") + " – role-play with " + with_.en, vi: t.vi.replace(/\.$/, "") + " – đóng vai với " + with_.vi }
    : { en: "You did the task with " + with_.en + " in role-play", vi: "Bạn đã làm được việc với " + with_.vi + " trong phần đóng vai" };
}

export function buildFeedback(rp, results, level = 1) {
  const n = rp.turns.length;
  const spoken = r => r && !r.self && !r.typed; // typed answers are checked too, but are not "said"
  const recTurns = results.filter(spoken);
  const firstTry = recTurns.filter(r => r.firstPass).length;
  const hints = results.filter(r => r && r.hint).length;
  const sos = results.filter(r => r && r.sos).length;
  const assisted = results.filter(r => r && r.assisted).length;
  // Task outcome. Verified = the key words were checked (spoken or typed, repair pattern included); "I said it" is a
  // self-pass and a near miss is a partial: neither is a failure, neither is verified.
  // Product decision (18/12): self-pass counts toward "reached" at Supported level (1) only;
  // Standard (2) and Challenge (3) keep the verified rule (≥half replies verified). The scene always finishes either way.
  const verified = r => r && r.pass && !r.self;
  const selfOrVerified = r => r && (r.pass || r.self);
  const missedTurn = r => !r || (!r.pass && !r.self && !r.partial);
  const verifiedN = results.filter(verified).length;
  const qualifyingN = level <= 1 ? results.filter(selfOrVerified).length : verifiedN;
  const reached = results.length === n && !results.some(missedTurn) && qualifyingN >= Math.ceil(n / 2);
  const well = [reached ? { en: "You reached the goal: " + rp.goal.en, vi: "Bạn đã đạt mục tiêu: " + rp.goal.vi }
    : { en: "You went through the whole scene.", vi: "Bạn đã đi hết cảnh." }];
  if (recTurns.length && firstTry) well.push({ en: "You said the key words first time in " + firstTry + " of " + n + " replies.", vi: "Bạn nói đúng từ khóa ngay lần đầu ở " + firstTry + " trên " + n + " câu." });
  else if (results.some(r => r && r.typed)) well.push({ en: "You answered all " + n + " replies.", vi: "Bạn đã trả lời cả " + n + " câu." });
  else well.push({ en: "You answered all " + n + " replies out loud.", vi: "Bạn đã trả lời thành tiếng cả " + n + " câu." });
  const helped = hints + sos + assisted;
  if (!helped) well.push({ en: "You didn't need any hints or SOS help.", vi: "Bạn không cần gợi ý hay thẻ cứu nguy nào." });
  else if (recTurns.some(r => r.attempts > 1 && r.pass)) well.push({ en: "You tried again and got it.", vi: "Bạn đã thử lại và làm được." });
  else if (sos) well.push({ en: "You used SOS help when you needed it and finished the scene.", vi: "Bạn đã dùng thẻ cứu nguy khi cần và hoàn thành cảnh." });

  const practice = [];
  results.forEach((r, i) => {
    if (!r) return;
    const phrase = rp.turns[i].youPhrases[0];
    let reason = null;
    if (!r.self && !r.pass) reason = { en: "Key words to say: " + r.missing.join(", "), vi: "Từ khóa cần nói: " + r.missing.join(", ") };
    else if (spoken(r) && !r.firstPass) reason = { en: "It took more than one try.", vi: "Bạn cần thử hơn một lần." };
    else if (r.sos) reason = { en: "You used the SOS card here.", vi: "Bạn đã dùng thẻ cứu nguy ở câu này." };
    else if (r.hint) reason = { en: "You used a hint here.", vi: "Bạn đã dùng gợi ý ở câu này." };
    if (reason) practice.push({ phrase, reason, weight: !r.pass ? 3 : !r.firstPass ? 2 : 1 });
  });
  practice.sort((a, b) => b.weight - a.weight);
  // Every reply that was not verified: queued for review when the task was not reached.
  const missed = [];
  results.forEach((r, i) => {
    if (verified(r)) return;
    const reason = r && r.self ? { en: "You marked this one yourself. Say it once more.", vi: "Bạn tự đánh dấu câu này. Nói lại một lần nữa nhé." }
      : { en: "Key words to say: " + ((r && r.missing) || []).join(", "), vi: "Từ khóa cần nói: " + ((r && r.missing) || []).join(", ") };
    rp.turns[i].youPhrases.forEach(phrase => missed.push({ phrase, reason }));
  });
  return { well: well.slice(0, 3), practice: practice.slice(0, MAX_PRACTICE), missed, firstTry, turns: n, hints, sos, assisted, verified: verifiedN, reached };
}

const NUM_WORD = /^(?:\d[\d.,:$]*|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|hundred|dollar|dollars|cents|minutes|hour|hours)$/i;

// Pick exactly ONE focus point for the 30-second micro-drill after a role-play (or null if nothing needs fixing).
// Priority: missed critical number > final-sound word > missed line > line practised with SOS/hint.
export function pickTakeaway(rp, results, pack = null) {
  const sfWords = new Set(((pack && pack.soundFocus && pack.soundFocus.items) || []).map(w => String(w).toLowerCase()));
  const candidates = [];
  results.forEach((r, i) => {
    if (!r || !rp.turns[i]) return;
    const phrase = rp.turns[i].youPhrases[0];
    if (!phrase) return;
    const missing = Array.isArray(r.missing) ? r.missing : [];
    const missedNum = !r.self && !r.pass && missing.find(w => NUM_WORD.test(String(w)));
    if (missedNum) {
      candidates.push({
        priority: 4, kind: "number", focus: missedNum, phrase,
        en: 'Say the number "' + missedNum + '" clearly in this line.',
        vi: 'Nói rõ số "' + missedNum + '" trong câu này nhé.',
      });
      return;
    }
    const missedSound = !r.self && !r.pass && missing.find(w => sfWords.has(String(w).toLowerCase()) || /[a-z]{3,}(?:s|ed|t|k|d)$/i.test(String(w)));
    if (missedSound) {
      candidates.push({
        priority: 3, kind: "sound", focus: missedSound, phrase,
        en: 'Hold the ending sound in "' + missedSound + '".',
        vi: 'Giữ rõ âm cuối của từ "' + missedSound + '" nhé.',
      });
      return;
    }
    if ((!r.self && !r.pass) || (!r.self && !r.typed && !r.firstPass)) {
      candidates.push({
        priority: 2, kind: "phrase", focus: missing[0] || "", phrase,
        en: "Say this line once more with the model.",
        vi: "Nói lại câu này một lần nữa cùng mẫu nhé.",
      });
      return;
    }
    if (r.sos || r.hint || r.assisted) {
      candidates.push({
        priority: 1, kind: "help", focus: r.sos ? "sos" : "hint", phrase,
        en: r.sos ? "You opened SOS here — say this line once with the model." : "You checked a hint here — say this line once with the model.",
        vi: r.sos ? "Bạn đã mở thẻ cứu nguy ở câu này — nói lại một lần cùng mẫu nhé." : "Bạn đã xem gợi ý ở câu này — nói lại một lần cùng mẫu nhé.",
      });
    }
  });
  candidates.sort((a, b) => b.priority - a.priority);
  return candidates[0] || null;
}
