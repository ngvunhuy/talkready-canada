import { esc, bi, button } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
const lineRef = (pack, i) => ({ pack: pack.id, ref: "d-" + i });
import { avatar, setMood } from "../../ui/characters.js";
import { cfg } from "../../admin-config.js";

export default {
  title: { en: "Hear the conversation", vi: "Nghe hội thoại" },
  render(body, ctx) {
    const { pack } = ctx;
    const lines = pack.dialogue.lines;
    const voiceOf = l => l.speaker === "other" && pack.dialogue.character ? pack.dialogue.character : l.speaker;
    let playing = 0;
    const audioOnly = cfg("audio_only") === true; // admin-only: English hidden until the learner answers "Did you catch it?"
    body.innerHTML =
      avatar(pack.dialogue.character, "greeting", { say: audioOnly ? "" : bi(pack.dialogue.title) }) + // the title can be a lesson line: audio-only keeps it out of the bubble
      '<p class="muted">' + bi("Listen to the whole conversation. Tap a line to hear it again.", "Nghe cả đoạn hội thoại. Chạm vào một câu để nghe lại.") + "</p>" +
      '<div class="play-row">' +
        button({ en: "Play 1×", vi: "Phát", icon: "▶", kind: "secondary", id: "dlg-1" }) +
        button({ en: "Play 0.75×", vi: "Phát chậm", icon: "🐢", kind: "secondary", id: "dlg-075" }) +
      "</div>" +
      (audioOnly ? '<div class="card" id="dlg-check"><p>' + bi("Listen first. Did you catch it?", "Hãy nghe trước. Bạn nghe kịp không?") + "</p>" +
        '<div class="play-row">' + button({ en: "Yes", vi: "Có", kind: "secondary", id: "dlg-yes" }) + button({ en: "Not yet", vi: "Chưa", kind: "secondary", id: "dlg-notyet" }) + "</div></div>" : "") +
      '<div class="chat">' + lines.map((l, i) =>
        '<button class="bubble ' + l.speaker + '" data-i="' + i + '">' +
          '<span class="who">' + esc(pack.roles[l.speaker].en) + " · " + esc(pack.roles[l.speaker].vi) + "</span>" +
          '<span class="line"' + (audioOnly ? " hidden" : "") + ">" + esc(l.en) + "</span>" + (audioOnly ? '<span class="line hidden-en" aria-hidden="true">🔊 · · ·</span>' : "") + '<span class="vi">' + esc(l.vi) + "</span></button>").join("") + "</div>" +
      button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "dlg-next", attrs: audioOnly ? "hidden" : "" });

    const bubbles = body.querySelectorAll(".bubble");
    const mark = i => bubbles.forEach((b, j) => b.classList.toggle("active", j === i));

    async function playAll(rate) {
      const token = ++playing;
      for (let i = 0; i < lines.length; i++) {
        if (token !== playing) return;
        mark(i);
        setMood(body, lines[i].speaker === "other" ? "greeting" : "listening");
        bubbles[i].scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        await speak(lines[i].en, { rate, who: voiceOf(lines[i]), line: lineRef(pack, i) });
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
      speak(l.en, { who: voiceOf(l), line: lineRef(pack, +b.dataset.i) });
    });
    body.querySelector("#dlg-next").onclick = () => ctx.next();
    if (audioOnly) {
      const reveal = yes => {
        body.querySelectorAll(".bubble .line[hidden]").forEach(e => { e.hidden = false; });
        body.querySelectorAll(".bubble .hidden-en").forEach(e => e.remove());
        body.querySelector("#dlg-check").innerHTML = "<p>" + (yes ? bi("Great listening! Here is the English.", "Nghe giỏi lắm! Đây là chữ tiếng Anh.")
          : bi("That's fine. Read along and play it again.", "Không sao. Đọc theo và nghe lại nhé.")) + "</p>";
        body.querySelector("#dlg-next").hidden = false;
      };
      body.querySelector("#dlg-yes").onclick = () => reveal(true);
      body.querySelector("#dlg-notyet").onclick = () => reveal(false);
    }
    ctx.setCleanup(() => { playing++; stop(); });
  },
};
