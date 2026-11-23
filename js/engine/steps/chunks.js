import { bi, button, phraseCard } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";

export default {
  title: { en: "Learn key phrases", vi: "Học cụm từ chính" },
  render(body, ctx) {
    const list = ctx.pack.chunkPhrases;
    let i = 0;
    function show() {
      ctx.sub(i, list.length);
      const p = list[i];
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + list.length + "</p>" +
        '<p class="muted">' + bi("Listen. Repeat out loud 3 times.", "Nghe. Nhắc lại to 3 lần.") + "</p>" +
        phraseCard(p, { cls: "hero", line: phraseLine(ctx.pack, p) }) +
        button({ en: i < list.length - 1 ? "Next phrase" : "Next", vi: i < list.length - 1 ? "Cụm tiếp theo" : "Tiếp theo", kind: "primary sticky", id: "ch-next" });
      body.querySelector("#ch-next").onclick = () => { i++; i < list.length ? show() : ctx.next(); };
      speak(p.en, { line: phraseLine(ctx.pack, p) });
    }
    show();
  },
};
