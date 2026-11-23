// Review grade inferred from how the learner answered; she is never asked to grade herself.
// attempts: the speak-check results for one card, in order ({ pass, partial, typed, self, assisted }); hint: she opened the English first.
// assisted: the model line had been shown or played before that attempt, so a pass on it is copying, not recall.
// A self-pass ("I said it") is weaker evidence than a verified answer: it can keep a card moving but never earns "easy".
import { GRADES } from "../srs.js";

export function inferGrade({ attempts = [], hint = false } = {}) {
  const tries = attempts.length;
  const at = attempts.findIndex(r => r && r.pass && !r.self);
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
  return out(GRADES.again, "not-yet");
}

export const remembered = inferred => inferred.q >= 3;
