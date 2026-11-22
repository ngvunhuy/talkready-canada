// CEFR band of each pack, used by the per-profile role-play difficulty cap.
// Kept in code (not in pack files) so packs stay unchanged; a pack may later declare "level" itself.
export const LEVELS = {
  a0a1:   { rank: 1, en: "A0–A1", vi: "A0–A1" },
  a1plus: { rank: 2, en: "A1+", vi: "A1+" },
  a2:     { rank: 3, en: "A2", vi: "A2" },
};
export const CAPS = {
  a0a1:   { rank: 1, en: "A0–A1 only", vi: "Chỉ A0–A1" },
  a1plus: { rank: 2, en: "Up to A1+", vi: "Đến A1+" },
  all:    { rank: 99, en: "All levels", vi: "Mọi cấp độ" },
};

const A1PLUS_CAFE = /^cafe-(1[5-9]|2\d)-/; // café scenarios 15+ form the A1+ band
const A2_PACKS = ["supermarket", "food-ordering", "transit", "doctor", "winter-home"]; // outside the café A0–A1+ ladder

export function packLevel(pack) {
  const id = typeof pack === "string" ? pack : pack.id;
  if (pack && pack.level && LEVELS[pack.level]) return pack.level;
  if (A1PLUS_CAFE.test(id)) return "a1plus";
  if (A2_PACKS.includes(id)) return "a2";
  return "a0a1";
}

export const isLocked = (pack, cap) => LEVELS[packLevel(pack)].rank > (CAPS[cap] || CAPS.all).rank;
