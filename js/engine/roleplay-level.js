// Adaptive role-play difficulty (roadmap #23): one level per profile per pack.
// 1 Supported (the original experience), 2 Standard, 3 Challenge. Levels only move when the learner taps an offer.
// The admin role-play cap (roleplay_cap) is a hard ceiling. Stored only through js/storage.js.
import { rpLevelRec, setRpLevelRec } from "../storage.js";
import { cfg } from "../admin-config.js";
import { CAPS } from "../levels.js";

export const RP_LEVELS = {
  1: { en: "Supported", vi: "Có hỗ trợ", about: { en: "Model answers show after each try.", vi: "Câu mẫu hiện sau mỗi lần thử." } },
  2: { en: "Standard", vi: "Tiêu chuẩn", about: { en: "Model answers stay hidden until you tap Hint. Off-script turns included.", vi: "Câu mẫu ẩn cho đến khi bạn chạm Gợi ý. Có lượt ngoài kịch bản." } },
  3: { en: "Challenge", vi: "Thử thách", about: { en: "Hint only after your first try. Off-script turns, other role-plays first, natural speed.", vi: "Chỉ có gợi ý sau lần thử đầu. Có lượt ngoài kịch bản, ưu tiên phần đóng vai khác, tốc độ tự nhiên." } },
};
export const MAX_LEVEL = 3;
const WINS_TO_OFFER = 2;

// A0–A1 cap → Supported only; A1+ cap → up to Standard; All → up to Challenge.
export const levelCeiling = profileId => Math.min(MAX_LEVEL, (CAPS[cfg("roleplay_cap", profileId)] || CAPS.all).rank);
const clamp = (n, profileId) => Math.max(1, Math.min(levelCeiling(profileId), Number(n) || 1));

export const rpLevel = (packId, profileId) => clamp((rpLevelRec(packId, profileId) || {}).level, profileId);
export const levelLocked = (level, profileId) => level > levelCeiling(profileId);

// Sets the level (tap on the pack page or on an offer). Never above the cap.
export function setRpLevel(packId, level, profileId) {
  if (levelLocked(level, profileId) || level < 1) return false;
  setRpLevelRec(packId, { level, wins: 0 }, profileId);
  return true;
}

// Records one finished role-play. reached = the task outcome was reached (every turn ended passed).
// Returns the offer to show on the completion screen: "up", "down" or null.
export function recordRun(packId, reached, profileId) {
  const level = rpLevel(packId, profileId);
  const rec = rpLevelRec(packId, profileId) || {};
  // Keep the stored choice: a lowered admin cap clamps it on read but must not overwrite it,
  // and runs played below the choice (capped) do not count towards its level-up offer.
  const chosen = rec.level || level;
  const wins = reached && chosen === level ? (rec.wins || 0) + 1 : 0;
  setRpLevelRec(packId, { level: chosen, wins }, profileId);
  if (reached) return wins >= WINS_TO_OFFER && !levelLocked(level + 1, profileId) ? "up" : null;
  return level > 1 ? "down" : null;
}

export function acceptOffer(packId, kind, profileId) {
  const level = rpLevel(packId, profileId) + (kind === "up" ? 1 : -1);
  return setRpLevel(packId, level, profileId) ? level : null;
}

// "Not now" on a level-up offer starts the count again, so it is not asked after every run.
export function dismissOffer(packId, kind, profileId) {
  if (kind !== "up") return;
  setRpLevelRec(packId, { level: (rpLevelRec(packId, profileId) || {}).level || 1, wins: 0 }, profileId);
}

// Turns played at this level: off-script turns marked "fromLevel" are left out below it.
export const turnsAt = (rp, level) => rp.turns.map((tr, i) => ({ tr, i }))
  .filter(({ tr }) => !(tr.offScript && tr.offScript.fromLevel > level));

// What the other person says: at Challenge, the turn's natural-speed line when the pack has one.
export function otherLine(tr, level) {
  const n = level >= 3 && tr.natural && tr.natural.en ? tr.natural : null;
  return n ? { en: n.en, vi: n.vi || tr.other.vi || "", natural: true } : { en: tr.other.en, vi: tr.other.vi || "", natural: false };
}

// Next role-play for a lesson / the Simple "Role-play" button. Challenge prefers the pack's second variants.
export function nextRoleplay(pack, pp, level) {
  const pool = level >= 3 && pack.roleplays.length > 1 ? pack.roleplays.slice(1) : pack.roleplays;
  return pool.find(r => !pp.roleplays.includes(r.id)) || pool[pp.lessons % pool.length];
}
