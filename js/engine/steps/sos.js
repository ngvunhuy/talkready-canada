import { esc, bi, button, phraseCard } from "../../ui/dom.js";
import { isSimple } from "../../admin-config.js";

// SOS card: rescue phrases for when things go wrong. Saved to review at the end of the lesson.
export default {
  title: { en: "SOS card", vi: "Thẻ cứu nguy" },
  render(body, ctx) {
    const { pack } = ctx;
    body.innerHTML =
      '<div class="sos-card"><div class="sos-head">🆘 ' + bi(pack.sos.title) + "</div>" +
      pack.sosPhrases.map((p, i) => phraseCard(p, { num: false, line: { pack: pack.id, ref: "sos-" + i } })).join("") + "</div>" +
      '<p class="muted center">' + bi("Find this card any time on the situation page.", "Bạn có thể xem lại thẻ này ở trang tình huống.") + "</p>" +
      '<div class="action-bar" id="sos-bar">' +
        button({ en: "Finish lesson", vi: "Hoàn thành bài học", kind: "primary", id: "sos-next", viFirst: isSimple() }) +
      "</div>";
    body.querySelector("#sos-next").onclick = () => ctx.next();
  },
};
