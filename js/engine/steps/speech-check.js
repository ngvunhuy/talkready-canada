import { esc, bi, button, phraseCard } from "../../ui/dom.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";
import { cfg } from "../../admin-config.js";

// Say the phrase from its Vietnamese meaning; keyword spotting checks it.
export default {
  title: { en: "Say it", vi: "Nói câu" },
  render(body, ctx) {
    const items = ctx.pack.chunkPhrases;
    let i = 0;
    let widget = null;
    ctx.setCleanup(() => widget && widget.destroy());
    function show() {
      ctx.sub(i, items.length);
      const p = items[i];
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
        "<h2>" + bi("Say this in English", "Nói câu này bằng tiếng Anh") + "</h2>" +
        '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
        '<div id="sc-model">' + (cfg("hints_enabled") ? '<button class="link" id="sc-hint">' + bi("Show the English", "Xem câu tiếng Anh") + "</button>" : "") + "</div>" +
        '<div id="sc-box"></div>';
      const reveal = () => { body.querySelector("#sc-model").innerHTML = phraseCard(p, { vi: false }); };
      const hb = body.querySelector("#sc-hint");
      if (hb) hb.onclick = reveal;
      widget = mountSpeakCheck(body.querySelector("#sc-box"), {
        phrases: [p],
        onAttempt: reveal,
        onFail: reveal,
        onDone: () => { i++; i < items.length ? show() : ctx.next(); },
      });
    }
    show();
  },
};
