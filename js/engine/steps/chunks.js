import { bi, button, phraseCard } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import { isSimple } from "../../admin-config.js";

export default {
  title: { en: "Learn key phrases", vi: "Học cụm từ chính" },
  render(body, ctx) {
    const list = ctx.pack.chunkPhrases;
    const viFirst = isSimple();
    let i = Math.min(Math.max(0, ctx.initialSub || 0), Math.max(0, list.length - 1));
    ctx.setCleanup(() => stop());
    function show() {
      ctx.sub(i, list.length);
      ctx.saveSub && ctx.saveSub(i);
      const p = list[i];
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + list.length + "</p>" +
        '<p class="muted">' + bi("Listen. Repeat out loud 3 times.", "Nghe. Nhắc lại to 3 lần.") + "</p>" +
        phraseCard(p, { cls: "hero", line: phraseLine(ctx.pack, p) }) +
        '<div class="action-bar" id="ch-bar">' +
          button({ en: i < list.length - 1 ? "Next phrase" : "Next", vi: i < list.length - 1 ? "Cụm tiếp theo" : "Tiếp theo", kind: "primary", id: "ch-next", viFirst }) +
        "</div>";
      body.querySelector("#ch-next").onclick = () => { stop(); i++; i < list.length ? show() : ctx.next(); };
      speak(p.en, { line: phraseLine(ctx.pack, p) });
    }
    show();
  },
};
