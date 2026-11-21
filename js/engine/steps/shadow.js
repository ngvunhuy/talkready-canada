import { bi, button, phraseCard } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import * as recorder from "../../speech/recorder.js";

// Shadowing: listen, record yourself, compare with the model.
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

      function render(phase) {
        let actions = "";
        if (!recorder.supported || phase === "nomic") {
          actions = '<p class="feedback">' + bi("Listen, then say it with the voice 3 times.", "Nghe rồi nói theo 3 lần.") + "</p>" +
            button({ en: "Listen", vi: "Nghe", icon: "🔊", kind: "secondary", id: "sh-listen" }) +
            button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "sh-next" });
        } else if (phase === "listen") {
          actions = button({ en: "Listen first", vi: "Nghe trước", icon: "🔊", kind: "primary", id: "sh-listen" });
        } else if (phase === "ready") {
          actions = button({ en: "Listen again", vi: "Nghe lại", icon: "🔊", kind: "secondary", id: "sh-listen" }) +
            button({ en: "Record yourself", vi: "Ghi âm giọng bạn", icon: "🎙️", kind: "primary", id: "sh-rec" });
        } else if (phase === "recording") {
          actions = '<button class="btn primary recording" id="sh-stop"><span class="btn-ico pulse">⏹</span><span class="btn-txt">' +
            bi("Recording… tap to stop", "Đang ghi âm… chạm để dừng") + "</span></button>";
        } else if (phase === "compare") {
          actions = '<div class="row2">' +
            button({ en: "Model", vi: "Giọng mẫu", icon: "🔊", kind: "secondary", id: "sh-listen" }) +
            button({ en: "Me", vi: "Giọng tôi", icon: "▶", kind: "secondary", id: "sh-mine" }) + "</div>" +
            '<button class="link" id="sh-rec">' + bi("Record again", "Ghi âm lại") + "</button>" +
            button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "sh-next" });
        }
        body.innerHTML =
          '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
          phraseCard(p, { listen: false, cls: "hero" }) + '<div class="actions">' + actions + "</div>" +
          (recorder.supported ? '<p class="tiny muted center">' + bi("Your recording stays on this phone.", "Bản ghi âm chỉ ở trên điện thoại này.") + "</p>" : "");

        const $ = id => body.querySelector(id);
        if ($("#sh-listen")) $("#sh-listen").onclick = async () => {
          await speak(p.en, { rate: 0.75 });
          if (phase === "listen") render("ready");
        };
        if ($("#sh-rec")) $("#sh-rec").onclick = async () => {
          try {
            session = await recorder.start();
            render("recording");
            session.finished.then(url => { myUrl = url; session = null; render("compare"); recorder.play(url); });
          } catch (e) { render("nomic"); }
        };
        if ($("#sh-stop")) $("#sh-stop").onclick = () => session && session.stop();
        if ($("#sh-mine")) $("#sh-mine").onclick = () => myUrl && recorder.play(myUrl);
        if ($("#sh-next")) $("#sh-next").onclick = nextBtn;
      }
      render(recorder.supported ? "listen" : "nomic");
    }
    show();
  },
};
