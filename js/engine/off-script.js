// Off-script role-play turns (R-06). A turn with "offScript" also passes when the learner uses any
// repair + confirm pattern from the repair card (packs/repair-card.json phrases with "keywords")
// together with one of the turn's "confirm" words – not only the exact model phrase.
import { getRepairCard } from "../ui/repair-card.js";

export function repairPatterns(card = getRepairCard()) {
  return card ? card.strategies.flatMap(s => (s.items || s.phrases).filter(p => p.keywords && p.keywords.length)) : [];
}

export function acceptFor(turn, card = getRepairCard()) {
  const os = turn && turn.offScript;
  if (!os || !Array.isArray(os.confirm) || !os.confirm.length) return null;
  const words = os.confirm.flat();
  const sets = repairPatterns(card).map(p => p.keywords.concat([words]));
  return sets.length ? sets : null;
}

export function offScriptTag(turn, card = getRepairCard()) {
  const os = turn && turn.offScript, c = card && card.offScript;
  if (!os || !c) return null;
  return { label: c.label, kind: (c.kinds && c.kinds[os.kind]) || null, tip: c.tip || null };
}
