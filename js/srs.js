// SM-2-lite spaced repetition. Items are phrase references "packId/phraseId".
import { state, save, saveSoon } from "./storage.js";
import { today, addDays } from "./date.js";
import { sortDue } from "./learning/weakness.js";

export const GRADES = { again: 1, good: 4, easy: 5 };

export function key(packId, phraseId) { return packId + "/" + phraseId; }
export function splitKey(k) { const i = k.indexOf("/"); return [k.slice(0, i), k.slice(i + 1)]; }

// Word cards (B-1): "packId/w:<word>" next to the phrase cards, same scheduler and the same session cap.
export const WORD = "w:";
export const wordCardId = word => WORD + String(word).trim().toLowerCase();
export const isWordCard = phraseId => String(phraseId).startsWith(WORD);
// Every target word of a pack whose lesson is done has a card (cards already there are untouched). Lessons completed
// before word data existed get theirs here on the next launch: new, due today, never marked known.
export function seedWords(packs, s = state) {
  let n = 0;
  for (const p of packs) {
    const pp = p && s.packs && s.packs[p.id];
    if (!pp || !(pp.lessons > 0) || !Array.isArray(p.words)) continue;
    for (const w of p.words) if (w && w.word && add(p.id, wordCardId(w.word))) n++;
  }
  return n;
}

export function has(packId, phraseId) { return !!state.srs[key(packId, phraseId)]; }

// opts.due: first due date (default today); opts.later: saved by the starting-point check for later review.
export function add(packId, phraseId, opts = {}) {
  const k = key(packId, phraseId);
  if (state.srs[k]) return false;
  state.srs[k] = { ef: 2.5, reps: 0, int: 0, due: opts.due || today(), added: today() };
  if (opts.later) state.srs[k].later = true;
  saveSoon();
  return true;
}

// A mistake on a phrase: make sure it is in review and due today.
export function lapse(packId, phraseId) {
  const c = state.srs[key(packId, phraseId)];
  if (!c) return add(packId, phraseId);
  delete c.later;
  if (c.due > today()) c.due = today();
  saveSoon();
  return true;
}

// Push an existing card back to `due` (never brings it forward).
export function deferTo(packId, phraseId, due) {
  const c = state.srs[key(packId, phraseId)];
  if (!c || c.due >= due) return false;
  c.due = due;
  saveSoon();
  return true;
}

export function remove(packId, phraseId) { delete state.srs[key(packId, phraseId)]; save(); }

// Word cards never reviewed yet lead the session, newest lesson first, at most WORD_SLOTS of them: they are added at
// the end of a lesson, after its phrases, so the oldest-first order would leave them behind any phrase backlog.
// "Newest lesson" is read from the pack's progress, not the card's day-granular `added` (cards created or seeded on
// one day all tie on it): the lesson completion sequence `seq`, then the completion day `last`, then the later
// position in the curriculum (`order`, packs/index.json), then `added`.
export const WORD_SLOTS = 8;
export function nextLessonSeq(s = state) {
  return 1 + Object.values(s.packs || {}).reduce((m, pp) => Math.max(m, (pp && +pp.seq) || 0), 0);
}
function lessonRecency(order, s = state) {
  const at = new Map(order.map((id, i) => [id, i]));
  return (a, b) => {
    const pa = splitKey(a[0])[0], pb = splitKey(b[0])[0];
    const ra = (s.packs && s.packs[pa]) || {}, rb = (s.packs && s.packs[pb]) || {};
    return ((+rb.seq || 0) - (+ra.seq || 0)) ||
      String(rb.last || "").localeCompare(String(ra.last || "")) ||
      ((at.has(pb) ? at.get(pb) : -1) - (at.has(pa) ? at.get(pa) : -1)) ||
      String(b[1].added || "").localeCompare(String(a[1].added || ""));
  };
}
export function dueKeys(limit = 20, order = []) {
  const t = today();
  const due = Object.entries(state.srs)
    .filter(([, c]) => c.due <= t)
    .sort((a, b) => (a[1].due < b[1].due ? -1 : a[1].due > b[1].due ? 1 : a[1].reps - b[1].reps));
  const ordered = sortDue(due); // weakness-weighted: most-failed error type first, then the most recent mistake
  const fresh = ordered.filter(([k, c]) => isWordCard(splitKey(k)[1]) && !c.last)
    .sort(lessonRecency(order))
    .slice(0, Math.min(WORD_SLOTS, limit));
  const lead = new Set(fresh.map(([k]) => k));
  return fresh.concat(ordered.filter(([k]) => !lead.has(k)))
    .slice(0, limit)
    .map(([k]) => k);
}

export function dueCount() { const t = today(); return Object.values(state.srs).filter(c => c.due <= t).length; }
export function totalCount() { return Object.keys(state.srs).length; }

// The card after grade q (1 again, 4 good, 5 easy) on `day`. Pure: the SM-2-lite rules, unchanged.
export function nextState(c, q, day = today()) {
  const n = Object.assign({}, c);
  delete n.later;
  if (q < 3) {
    n.reps = 0;
    n.int = 0;
    n.due = day;
  } else {
    n.reps += 1;
    if (n.reps === 1) n.int = q === 5 ? 3 : 1;
    else if (n.reps === 2) n.int = q === 5 ? 6 : 3;
    else n.int = Math.round(n.int * n.ef * (q === 5 ? 1.3 : 1));
    n.int = Math.min(n.int, 180);
    n.due = addDays(day, n.int);
  }
  n.ef = Math.max(1.3, n.ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  return n;
}

// Returns true if the card should be shown again today.
export function grade(k, q) {
  const c = state.srs[k];
  if (!c) return false;
  const n = nextState(c, q);
  delete c.later;
  Object.assign(c, n);
  save();
  return q < 3;
}

// Review result inferred from performance (js/learning/infer.js); the learner never grades herself.
// Writes the capped schedule plus the evidence record. Returns the inferred result.
export function gradeInferred(k, inferred, day = today()) {
  const c = state.srs[k];
  if (!c) return null;
  const n = scheduleInferred(c, inferred, day);
  for (const f of Object.keys(c)) if (!(f in n)) delete c[f];
  Object.assign(c, n);
  save();
  return inferred;
}

// Pin "practise this line again": the card comes back tomorrow at the latest. Not a grade: interval,
// ease, reps and the evidence record are untouched.
export function pinEarly(k, day = today()) {
  const c = state.srs[k];
  if (!c) return false;
  const soon = addDays(day, 1);
  if (c.due > soon) c.due = soon;
  save();
  return true;
}

// Confirmation-return rule: inferred evidence moves a card at most one rung of its review ladder per review.
// Up: an "easy" result schedules like "good" and is marked pending; the full easy jump needs a second easy at the
// next review. Down: a weak result on a card that has climbed steps back one rung (ease kept) and is marked
// pending; the full reset needs a second weak result at the next review. Any other result clears the mark.
export function scheduleInferred(c, inferred, day = today()) {
  const q = inferred.q;
  let n, pend = null;
  if (q >= GRADES.easy) {
    if (c.pend === "up") n = nextState(c, GRADES.easy, day);
    else { n = nextState(c, GRADES.good, day); pend = "up"; }
  } else if (q >= 3) {
    n = nextState(c, GRADES.good, day);
  } else if (c.pend === "down" || !(c.reps > 0)) {
    n = nextState(c, GRADES.again, day);
  } else {
    n = stepBack(c, day);
    pend = "down";
  }
  n.prev = c.int || 0;
  if (pend) n.pend = pend; else delete n.pend;
  n.last = { d: day, q, how: inferred.how, first: !!inferred.firstTry, tries: inferred.tries || 0, hint: !!inferred.hint };
  return n;
}

// One rung down: the previous interval when known (cards reviewed before this version use the ladder).
function stepBack(c, day) {
  const n = Object.assign({}, c);
  delete n.later;
  n.reps = c.reps - 1;
  if (!n.reps) n.int = 0;
  else {
    const ladder = n.reps === 1 ? 1 : n.reps === 2 ? 3 : Math.max(1, Math.round(c.int / c.ef));
    n.int = c.prev > 0 && c.prev < c.int ? c.prev : Math.min(ladder, Math.max(1, c.int - 1));
  }
  n.due = n.int ? addDays(day, n.int) : day;
  return n;
}

// ---- Inferred grade (Review): kept in this module so the app shell carries no extra file. ----
// Review grade inferred from how the learner answered; she is never asked to grade herself.
// attempts: the speak-check results for one card, in order ({ pass, partial, typed, self, assisted, heard, transcripts });
// hint: she opened the English first; target: the English line being reviewed.
// assisted: the model line had been shown or played before that attempt, so a pass on it is copying, not recall.
// A verified answer is a keyword pass (not a self-pass) that also has every number in the target line.
//
//   signal                                               grade
//   hint opened before answering                         again
//   verified on the first try, spoken                    easy
//   verified on the first try, typed                     good
//   verified on the 2nd try, unaided                     good
//   verified on a retry after the model was shown/played again
//   verified only on the 3rd+ try                        again
//   self-pass ("I said it") as the only attempt          good (never easy: weaker than verified)
//   self-pass after a miss                               again
//   key words right but a number wrong or missing        again
//   no successful answer                                 again

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORD = { third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13,
  fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30 };
const MONTH_LIST = "january february march april may june july august september october november december".split(" ");
const MONTHS = new Set(MONTH_LIST);
const PRONOUN_ONE = new Set(["which", "this", "that", "the", "each", "any", "every", "another", "other", "no", "big", "small", "first", "last"]);
const unit = t => (t in UNITS ? UNITS[t] : null);
const small = t => (t in UNITS ? UNITS[t] : t in TENS ? TENS[t] : null);

// The numbers in a line as digit strings, words and digits alike: "four seventy-five" and "4.75" both give ["4", "75"];
// "half past three" and "3:30" give ["3", "30"]; "March fourth" and "March 4th" give ["4"]; "two hundred and ten" gives ["210"].
// Leading zeros are kept ("0142"), ":00" minutes and "o'clock" add nothing, "which one" is not a number.
// A month next to a number counts as one ("m5" for May), so the wrong month is a wrong number.
export function numbersIn(text) {
  const toks = String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  const out = [];
  // An ordinal in a date: "March fourth", "5th May", "March the 4th", "the fourth of March", "the fifth day of May" (not "sixth grade this September").
  const nearMonth = i => MONTHS.has(toks[i - 1]) || MONTHS.has(toks[i + 1]) || (toks[i - 1] === "the" && MONTHS.has(toks[i - 2])) ||
    (toks[i + 1] === "of" && MONTHS.has(toks[i + 2])) || (toks[i + 1] === "day" && toks[i + 2] === "of" && MONTHS.has(toks[i + 3]));
  const isNum = t => t != null && (/^\d+$/.test(t) || small(t) != null);
  const valueAt = i => (/^\d+$/.test(toks[i]) ? Number(toks[i]) : small(toks[i]));
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if ((t === "half" || t === "quarter") && /^(past|after|to)$/.test(toks[i + 1]) && isNum(toks[i + 2])) {
      const h = valueAt(i + 2), to = toks[i + 1] === "to";
      out.push(String(to ? (h + 10) % 12 + 1 : h), t === "half" ? "30" : to ? "45" : "15");
      i += 2; continue;
    }
    let m;
    if ((m = t.match(/^(\d+)(st|nd|rd|th)?$/))) { if (t !== "00" && (!m[2] || nearMonth(i))) out.push(m[1]); continue; }
    if (t === "oh" && isNum(toks[i - 1]) && isNum(toks[i + 1])) { out.push("0"); continue; }
    // Ordinals are numbers only in dates ("March fourth", "the 4th of March"): "sixth grade" is not an age of six.
    if (t in ORD || t === "first" || t === "second") { if (nearMonth(i)) out.push(t === "first" ? "1" : t === "second" ? "2" : String(ORD[t])); continue; }
    // A month in a date is part of the number ("June 5" is not "May 5"); "May I ..." is not a date.
    if (MONTHS.has(t)) { if ([i - 3, i - 2, i - 1, i + 1, i + 2].some(j => isNum(toks[j]) || toks[j] in ORD || toks[j] === "first" || toks[j] === "second" || /^\d+(st|nd|rd|th)$/.test(toks[j] || ""))) out.push("m" + (MONTH_LIST.indexOf(t) + 1)); continue; }
    if (t === "one" && (PRONOUN_ONE.has(toks[i - 1]) || (/^an?$/.test(toks[i - 2] || "") && !isNum(toks[i - 1])))) continue; // "a new one", "a good one"
    let v = small(t);
    if (v == null) continue;
    const tail = () => { // a tens word followed by a unit or a unit ordinal: "seventy five", "twenty fourth"
      const n = toks[i + 1];
      if (v % 10 === 0 && v >= 20 && v < 100 && (unit(n) > 0 && unit(n) < 10 || ORD[n] < 10)) { v += unit(n) != null ? unit(n) : ORD[n]; i++; }
    };
    tail();
    if (toks[i + 1] === "thousand") { v *= 1000; i++; const w = small(toks[i + 1]); if (w != null && toks[i + 2] === "hundred") { v += w * 100; i += 2; } }
    else if (toks[i + 1] === "hundred") { v *= 100; i++; }
    if (v >= 100) {
      let j = i + 1;
      if (toks[j] === "and" && small(toks[j + 1]) != null) j++;
      const w = small(toks[j]);
      if (w != null) { i = j; let r = w; const save = v; v = r; tail(); v = save + v; }
    }
    out.push(String(v));
  }
  return out;
}

// Every number in the target appears in one of the answer texts ("2 days" and "two days" agree; "three days" does not).
// Digit by digit also counts when a run of the answer's numbers spells the same sequence: "three oh six five five five ..."
// for "306-555-0142", "nine fifteen" or "915" for "9:15", "4217 for apartment 4" for "four, two, one, seven".
// A written date gives its month by name: "1990-05-05" reads "1990 may 05"; "05/04/1990" reads both day-month and month-day.
function dateReadings(text) {
  const name = n => (+n >= 1 && +n <= 12 ? MONTH_LIST[n - 1] : null);
  const iso = String(text || "").replace(/\b(\d{4}) ?[-/.] ?(\d{1,2}) ?[-/.] ?(\d{1,2})\b/g, (m, y, mo, d) => (name(mo) ? `${y} ${name(mo)} ${d}` : m));
  const slash = /\b(\d{1,2}) ?[-/.] ?(\d{1,2}) ?[-/.] ?(\d{4})\b/g;
  const dayFirst = iso.replace(slash, (m, a, b, y) => (name(b) ? `${a} ${name(b)} ${y}` : m));
  const monthFirst = iso.replace(slash, (m, a, b, y) => (name(a) ? `${name(a)} ${b} ${y}` : m));
  return dayFirst === monthFirst ? [dayFirst] : [dayFirst, monthFirst];
}

export function numbersMatch(target, texts) {
  const strip = n => n.replace(/^0+(?=\d)/, "");
  const isMonth = n => n[0] === "m";
  const want = numbersIn(target);
  if (!want.length) return true;
  const words = t => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
  const tw = words(target), afterOne = new Set(tw.flatMap((w, i) => (w === "one" && tw[i + 1] ? [tw[i + 1]] : [])));
  const wantMonths = want.filter(isMonth), wantRest = want.filter(n => !isMonth(n));
  const covers = (need, have) => { const left = have.slice(); return need.every(n => { const i = left.indexOf(n); if (i < 0) return false; left.splice(i, 1); return true; }); };
  return [].concat(texts).flatMap(dateReadings).some(tx => {
    const got = numbersIn(tx);
    if (!covers(wantMonths, got.filter(isMonth))) return false; // months by name, in any order ("the fourth of March")
    const rest = got.filter(n => !isMonth(n));
    const at = words(tx); // "a muffin" is "one muffin" only where the target says "one muffin" (not "a time" for "one step")
    const ones = at.flatMap((w, i) => (/^an?$/.test(w) && afterOne.has(at[i + 1]) ? ["1"] : []));
    if (!wantRest.length || covers(wantRest.map(strip), rest.concat(ones).map(strip))) return true;
    const seq = wantRest.join("");
    for (let i = 0; i < rest.length; i++) for (let j = i, run = ""; j < rest.length && run.length < seq.length; j++) if ((run += rest[j]) === seq) return true;
    return false;
  });
}

export function inferGrade({ attempts = [], hint = false, target = "" } = {}) {
  const tries = attempts.length;
  const texts = r => (r.transcripts && r.transcripts.length ? r.transcripts : [r.heard || ""]);
  const verified = r => !!(r && r.pass && !r.self && (!target || numbersMatch(target, texts(r))));
  const at = attempts.findIndex(verified);
  const wrongNumber = at < 0 && attempts.some(r => r && ((r.pass && !r.self) || (r.critical && r.critical.kind === "number")));
  const last = attempts[tries - 1] || null;
  const self = !!(last && last.self);
  const how = at >= 0 ? (attempts[at].typed ? "typed" : "spoken") : self ? "self" : last && last.typed ? "typed" : last ? "spoken" : null;
  const out = (q, why) => ({ q, why, how, firstTry: at === 0, tries, hint: !!hint, self });
  if (hint) return out(GRADES.again, "hint");
  if (at === 0) return how === "spoken" ? out(GRADES.easy, "first-spoken") : out(GRADES.good, "first-typed");
  if (at > 0 && attempts[at].assisted) return out(GRADES.again, "assisted");
  if (at === 1) return out(GRADES.good, "second-try");
  if (at > 1) return out(GRADES.again, "many-tries");
  if (self) return tries > 1 ? out(GRADES.again, "self-after-miss") : out(GRADES.good, "self");
  if (wrongNumber) return out(GRADES.again, "wrong-number");
  return out(GRADES.again, "not-yet");
}

export const remembered = inferred => inferred.q >= 3;
