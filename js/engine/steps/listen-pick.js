import { esc, bi, button, shuffle } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";
import { cfg } from "../../admin-config.js";

// Hear a phrase, pick which one it was. Distractors come from the same pack.
export default {
  title: { en: "Listen and pick", vi: "Nghe và chọn" },
  render(body, ctx) {
    const { pack } = ctx;
    const items = shuffle(pack.chunkPhrases).slice(0, 4);
    let i = 0;
    function show() {
      ctx.sub(i, items.length);
      const target = items[i];
      const pool = shuffle(pack.chunkPhrases.concat(pack.phrases).filter(p => p.en !== target.en));
      const distractors = [...new Map(pool.map(p => [p.en, p])).values()].slice(0, 2);
      const options = shuffle([target, ...distractors]);
      let replayed = false;
      const audioOnly = cfg("audio_only") === true; // admin-only: no English to read until the learner answers
      const optHTML = o => audioOnly
        ? '<span class="lp-en" hidden>' + esc(o.en) + '</span><span class="vi lp-vi">' + esc(o.vi) + "</span>"
        : esc(o.en);
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
        "<h2>" + bi("What did you hear?", "Bạn nghe thấy câu nào?") + "</h2>" +
        (audioOnly ? '<p class="tiny muted center" id="lp-audio-only">' + bi("Listen. The English shows after you answer.", "Hãy nghe. Chữ tiếng Anh hiện ra sau khi bạn trả lời.") + "</p>" : "") +
        '<button class="btn secondary play-big" id="lp-play" aria-label="Play again / Nghe lại">🔊 <span>' + bi("Play again", "Nghe lại") + "</span></button>" +
        '<div class="options">' + options.map((o, k) =>
          '<button class="option" data-k="' + k + '">' + optHTML(o) + "</button>").join("") + "</div>" +
        '<div id="lp-after"></div>';
      body.querySelector("#lp-play").onclick = () => { replayed = true; speak(target.en, { line: phraseLine(ctx.pack, target) }); };
      const btns = body.querySelectorAll(".option");
      btns.forEach(b => b.onclick = () => {
        const chosen = options[+b.dataset.k];
        const ok = chosen === target;
        btns.forEach(x => {
          x.disabled = true;
          const en = x.querySelector(".lp-en");
          if (en) en.hidden = false;
          if (options[+x.dataset.k] === target) x.classList.add("correct");
        });
        if (!ok) b.classList.add("wrong");
        const miss = ok ? null : noteEvent({ kind: "listenPick", packId: ctx.pack.id, phraseId: target.id, expected: target.en, got: chosen.en, meaning: target.vi, replayed });
        body.querySelector("#lp-after").innerHTML =
          '<p class="feedback ' + (ok ? "good" : "try") + '">' +
            (ok ? bi("Correct!", "Đúng rồi!") : bi("Not quite. The answer is in green.", "Chưa đúng. Đáp án là câu màu xanh.")) + "</p>" +
          (miss ? shortCard(miss) : '<p class="vi center">' + esc(target.vi) + "</p>") +
          button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "lp-next" });
        body.querySelector("#lp-next").onclick = () => { i++; i < items.length ? show() : ctx.next(); };
        if (!ok) speak(target.en, { line: phraseLine(ctx.pack, target) });
      });
      setTimeout(() => speak(target.en, { line: phraseLine(ctx.pack, target) }), 250);
    }
    show();
  },
};
