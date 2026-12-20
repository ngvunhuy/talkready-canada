import { esc, bi, button, shuffle } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";
import { isSimple } from "../../admin-config.js";
import { playTing, unlockTing } from "../../ui/sfx.js";

const words = s => s.split(/\s+/).map(w => w.replace(/^[^\w'$]+|[^\w'$.]+$/g, "").replace(/\.$/, "")).filter(Boolean);

// Build the sentence by tapping words in order.
export default {
  title: { en: "Put the words in order", vi: "Sắp xếp từ" },
  render(body, ctx) {
    const candidates = ctx.pack.chunkPhrases.filter(p => { const n = words(p.en).length; return n >= 3 && n <= 9; });
    const items = shuffle(candidates.length ? candidates : ctx.pack.chunkPhrases).slice(0, 3);
    let i = 0; // shuffled quiz restarts at question 1 on step resume so no item is skipped or repeated
    ctx.setCleanup(() => stop());
    function show() {
      ctx.sub(i, items.length);
      const p = items[i];
      const correct = words(p.en);
      let tiles = shuffle(correct.map((w, k) => ({ w, k })));
      if (tiles.every((t, k) => t.k === k) && tiles.length > 1) tiles.reverse();
      const answer = [];
      let logged = false;
      const viFirst = isSimple();
      function render(state) {
        body.innerHTML =
          '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
          "<h2>" + bi("Build the sentence", "Ghép thành câu") + "</h2>" +
          '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
          '<div class="answer-line ' + (state || "") + '">' +
            (answer.length ? answer.map((t, k) => '<button class="tile placed" data-a="' + k + '">' + esc(t.w) + "</button>").join("")
              : '<span class="placeholder">' + bi("Tap the words below", "Chạm vào các từ bên dưới") + "</span>") + "</div>" +
          '<div class="tiles">' + tiles.map((t, k) =>
            '<button class="tile" data-t="' + k + '"' + (answer.includes(t) ? " disabled" : "") + ">" + esc(t.w) + "</button>").join("") + "</div>" +
          '<div id="wo-after"></div>' +
          '<div class="action-bar" id="wo-bar"></div>';
        body.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
          unlockTing();
          answer.push(tiles[+b.dataset.t]);
          if (answer.length === tiles.length) checkAnswer(); else render();
        });
        body.querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
          if (state) return;
          answer.splice(+b.dataset.a, 1); render();
        });
      }
      function checkAnswer() {
        const ok = answer.map(t => t.w.toLowerCase()).join(" ") === correct.map(w => w.toLowerCase()).join(" ");
        render(ok ? "right" : "wrong");
        const after = body.querySelector("#wo-after");
        const bar = body.querySelector("#wo-bar");
        if (ok) {
          playTing();
          after.innerHTML = '<p class="feedback good">' + bi("Perfect!", "Hoàn hảo!") + "</p>";
          bar.innerHTML = button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "wo-next", viFirst });
          bar.querySelector("#wo-next").onclick = () => { stop(); i++; i < items.length ? show() : ctx.next(); };
          speak(p.en, { line: phraseLine(ctx.pack, p) });
        } else {
          const miss = logged ? null : noteEvent({ kind: "wordOrder", packId: ctx.pack.id, phraseId: p.id, expected: p.en, got: answer.map(t => t.w).join(" "), meaning: p.vi, correct: false });
          logged = true;
          after.innerHTML = '<p class="feedback try">' + bi("Not yet. Correct order:", "Chưa đúng. Thứ tự đúng là:") + "</p>" +
            (miss ? shortCard(miss) : '<p class="model">' + esc(p.en) + "</p>");
          bar.innerHTML = '<div class="row2">' + button({ en: "Try again", vi: "Thử lại", kind: "secondary", id: "wo-retry", viFirst }) +
            button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "wo-next", viFirst }) + "</div>";
          bar.querySelector("#wo-retry").onclick = () => { answer.length = 0; render(); };
          bar.querySelector("#wo-next").onclick = () => { stop(); i++; i < items.length ? show() : ctx.next(); };
          speak(p.en, { line: phraseLine(ctx.pack, p) });
        }
      }
      render();
    }
    show();
  },
};
