import { esc, bi, button } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
import { avatar, setMood } from "../../ui/characters.js";

export default {
  title: { en: "Hear the conversation", vi: "Nghe hội thoại" },
  render(body, ctx) {
    const { pack } = ctx;
    const lines = pack.dialogue.lines;
    let playing = 0;
    body.innerHTML =
      avatar(pack.dialogue.character, "greeting", { say: bi(pack.dialogue.title) }) +
      '<p class="muted">' + bi("Listen to the whole conversation. Tap a line to hear it again.", "Nghe cả đoạn hội thoại. Chạm vào một câu để nghe lại.") + "</p>" +
      '<div class="play-row">' +
        button({ en: "Play 1×", vi: "Phát", icon: "▶", kind: "secondary", id: "dlg-1" }) +
        button({ en: "Play 0.75×", vi: "Phát chậm", icon: "🐢", kind: "secondary", id: "dlg-075" }) +
      "</div>" +
      '<div class="chat">' + lines.map((l, i) =>
        '<button class="bubble ' + l.speaker + '" data-i="' + i + '">' +
          '<span class="who">' + esc(pack.roles[l.speaker].en) + " · " + esc(pack.roles[l.speaker].vi) + "</span>" +
          '<span class="line">' + esc(l.en) + '</span><span class="vi">' + esc(l.vi) + "</span></button>").join("") + "</div>" +
      button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "dlg-next" });

    const bubbles = body.querySelectorAll(".bubble");
    const mark = i => bubbles.forEach((b, j) => b.classList.toggle("active", j === i));

    async function playAll(rate) {
      const token = ++playing;
      for (let i = 0; i < lines.length; i++) {
        if (token !== playing) return;
        mark(i);
        setMood(body, lines[i].speaker === "other" ? "greeting" : "listening");
        bubbles[i].scrollIntoView({ block: "nearest", behavior: "smooth" });
        await speak(lines[i].en, { rate, who: lines[i].speaker });
        await new Promise(r => setTimeout(r, 350));
      }
      if (token === playing) mark(-1);
    }
    body.querySelector("#dlg-1").onclick = () => playAll(1);
    body.querySelector("#dlg-075").onclick = () => playAll(0.75);
    bubbles.forEach(b => b.onclick = () => {
      playing++;
      const l = lines[+b.dataset.i];
      mark(+b.dataset.i);
      speak(l.en, { who: l.speaker });
    });
    body.querySelector("#dlg-next").onclick = () => ctx.next();
    ctx.setCleanup(() => { playing++; stop(); });
  },
};
