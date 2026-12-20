// Step 0 of every lesson: who, where, her role and today's goal — Vietnamese only, one button.
// Packs may author `sceneCard: { place: {vi}, goal: {vi} }`; otherwise the card reads existing pack fields.
import { esc } from "../ui/dom.js";
import { getCharacter, avatar } from "../ui/characters.js";
import { sceneHTML, SCENES } from "../ui/scenes.js";

export function sceneInfo(pack) {
  const sc = pack.sceneCard || {};
  const charId = (pack.dialogue && pack.dialogue.character) || (pack.hero && pack.hero.character) || "";
  const char = getCharacter(charId);
  const can = (pack.canDo && pack.canDo.vi) || "";
  const goal = (sc.goal && sc.goal.vi) || (/^Tôi có thể /.test(can) ? "Hôm nay: " + can.replace(/^Tôi có thể /, "") : can);
  return {
    scene: pack.hero && SCENES[pack.hero.scene] ? pack.hero.scene : "",
    charId: char ? charId : "",
    place: (sc.place && sc.place.vi) || pack.title.vi,
    role: pack.roles.you.vi,
    other: (char ? char.name + " · " : "") + pack.roles.other.vi,
    goal,
  };
}

export function sceneCardHTML(pack, stepCount) {
  const s = sceneInfo(pack);
  return '<div class="scene-card" id="scene-card" lang="vi">' +
    (s.scene ? sceneHTML(s.scene, s.charId, "greeting", { cls: "scn-art" }) : s.charId ? avatar(s.charId, "greeting", { cls: "center lg" }) : "") +
    '<p class="scn-place">' + esc(s.place) + "</p>" +
    '<dl class="scn-roles">' +
      '<div><dt>Bạn là</dt><dd>' + esc(s.role) + "</dd></div>" +
      '<div><dt>Gặp</dt><dd>' + esc(s.other) + "</dd></div>" +
    "</dl>" +
    (s.goal ? '<p class="scn-goal">' + esc(s.goal) + "</p>" : "") +
    (stepCount ? '<p class="scn-steps tiny muted" id="scn-steps" data-steps="' + stepCount + '">' + stepCount + " bước · " + (pack.stage === "A" ? "≈3–5 phút" : "≈10 phút") + "</p>" : "") +
    '<div class="action-bar" id="scene-bar"><button class="btn primary scn-go" id="scene-go"><span class="btn-txt">Bắt đầu</span></button></div>' +
  "</div>";
}
