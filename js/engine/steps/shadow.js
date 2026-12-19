import { bi, biVi, button, phraseCard } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import * as recorder from "../../speech/recorder.js";
import { mountFallback, speechStepsOff } from "../../ui/speak-check.js";
import { isSimple } from "../../admin-config.js";

// Shadowing: listen, record yourself, compare with the model.
// The microphone never blocks progress: if recording fails (or speech steps are off) the learner gets
// Try again / I said it / Type it.

const micCode = e => {
  const n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "not-allowed";
  if (e && e.code === "unsupported") return "unsupported";
  return "audio-capture";
};
export default {
  title: { en: "Shadow: record and compare", vi: "Nói theo: ghi âm và so sánh" },
  render(body, ctx) {
    const items = ctx.pack.chunkPhrases.slice(0, 3);
    let i = 0;
    let session = null;
    ctx.setCleanup(() => { if (session) session.stop(); });

    function show() {
      ctx.sub(i, items.length);
      const p = items[i];
      let myUrl = null;
      const nextBtn = () => { i++; i < items.length ? show() : ctx.next(); };

      const viFirst = isSimple();
      const skipLink = '<button class="link" id="sh-skip">' + (viFirst ? biVi("Can't record now? Self-check or type", "Không ghi âm được? Tự kiểm tra hoặc gõ") : bi("Can't record now? Self-check or type", "Không ghi âm được? Tự kiểm tra hoặc gõ")) + "</button>";

      function render(phase, code) {
        if (phase === "fallback") {
          body.innerHTML = '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
            phraseCard(p, { listen: false, cls: "hero" }) +
            '<p class="feedback">' + bi("Listen, then say it aloud 3 times.", "Nghe rồi nói to 3 lần.") + "</p>" +
            '<div id="sh-box"></div><div class="action-bar" id="sh-bar"></div>';
          const forced = speechStepsOff();
          mountFallback(body.querySelector("#sh-box"), {
            phrases: [p], line: phraseLine(ctx.pack, p), code: forced ? null : code, forced, bar: body.querySelector("#sh-bar"),
            retry: forced || !recorder.supported ? null : () => render("ready"), onDone: nextBtn,
          });
          return;
        }
        let actions = "";
        if (phase === "listen") {
          actions = button({ en: "Listen first", vi: "Nghe trước", icon: "🔊", kind: "primary", id: "sh-listen", viFirst }) + skipLink;
        } else if (phase === "ready") {
          actions = button({ en: "Record yourself", vi: "Ghi âm giọng bạn", icon: "🎙️", kind: "primary", id: "sh-rec", viFirst }) +
            '<div class="paths paths-2">' +
              button({ en: "Listen again", vi: "Nghe lại", icon: "🔊", kind: "path", id: "sh-listen", viFirst }) +
              button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sh-skip", viFirst }) +
            "</div>";
        } else if (phase === "recording") {
          actions = '<button class="btn primary recording" id="sh-stop"><span class="btn-ico pulse">⏹</span><span class="btn-txt">' +
            (viFirst ? biVi("Recording… tap to stop", "Đang ghi âm… chạm để dừng") : bi("Recording… tap to stop", "Đang ghi âm… chạm để dừng")) + "</span></button>";
        } else if (phase === "compare") {
          actions = '<div class="row2">' +
            button({ en: "Model", vi: "Giọng mẫu", icon: "🔊", kind: "secondary", id: "sh-listen", viFirst }) +
            button({ en: "Me", vi: "Giọng tôi", icon: "▶", kind: "secondary", id: "sh-mine", viFirst }) + "</div>" +
            '<button class="link" id="sh-rec">' + (viFirst ? biVi("Record again", "Ghi âm lại") : bi("Record again", "Ghi âm lại")) + "</button>" +
            button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "sh-next", viFirst });
        }
        body.innerHTML =
          '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
          phraseCard(p, { listen: false, cls: "hero" }) +
          '<p class="tiny muted center">' + bi("Your recording stays on this phone.", "Bản ghi âm chỉ ở trên điện thoại này.") + "</p>" +
          '<div class="action-bar" id="sh-bar">' + actions + "</div>";

        const $ = id => body.querySelector(id);
        if ($("#sh-listen")) $("#sh-listen").onclick = async () => {
          await speak(p.en, { rate: 0.75, line: phraseLine(ctx.pack, p) });
          if (phase === "listen") render("ready");
        };
        if ($("#sh-rec")) $("#sh-rec").onclick = async () => {
          try {
            session = await recorder.start();
            render("recording");
            session.finished.then(url => { myUrl = url; session = null; render("compare"); recorder.play(url); });
          } catch (e) { render("fallback", micCode(e)); }
        };
        if ($("#sh-skip")) $("#sh-skip").onclick = () => render("fallback");
        if ($("#sh-stop")) $("#sh-stop").onclick = () => session && session.stop();
        if ($("#sh-mine")) $("#sh-mine").onclick = () => myUrl && recorder.play(myUrl);
        if ($("#sh-next")) $("#sh-next").onclick = nextBtn;
      }
      if (speechStepsOff()) render("fallback");
      else if (!recorder.supported) render("fallback", "unsupported");
      else render("listen");
    }
    show();
  },
};
