// "Say it" widget: keyword-spotting speech check with an honest "I heard: ..." readout.
// Never shows a percentage or pronunciation score. Falls back to self-check.
import { state } from "../storage.js";
import { cfg } from "../admin-config.js";
import * as rec from "../speech/recognition.js";
import { keywordsFor, check } from "../speech/keywords.js";
import { esc, bi, button, listenRow } from "./dom.js";

export function canRecognize() { return rec.supported && state.settings.recognition && cfg("speech_recognition_enabled"); }

// opts: { phrases: [phrase], onAttempt(result), onDone(result), who }
export function mountSpeakCheck(el, opts) {
  const keywords = keywordsFor(opts.phrases);
  const modelText = opts.phrases.map(p => p.en).join(" ");
  el.dataset.model = modelText;
  let mode = canRecognize() ? "rec" : "self";
  let note = "";

  function finish(result) { rec.abort(); opts.onDone && opts.onDone(result); }

  function renderIdle() {
    if (mode === "self") return renderSelf();
    el.innerHTML = '<div class="speak">' +
      (note ? '<p class="note-line">' + note + "</p>" : "") +
      button({ en: "Tap and speak", vi: "Chạm rồi nói", icon: "🎤", kind: "primary mic", id: "sc-mic" }) +
      '<button class="link" id="sc-self">' + bi("Can't speak now? Self-check", "Không nói được? Tự kiểm tra") + "</button></div>";
    el.querySelector("#sc-mic").onclick = startListening;
    el.querySelector("#sc-self").onclick = () => { mode = "self"; note = ""; renderSelf(); };
  }

  function startListening() {
    el.innerHTML = '<div class="speak">' +
      '<button class="btn primary mic listening" id="sc-stop"><span class="btn-ico pulse" aria-hidden="true">🎤</span>' +
      '<span class="btn-txt">' + bi("Listening… speak now", "Đang nghe… hãy nói") + "</span></button></div>";
    el.querySelector("#sc-stop").onclick = () => rec.abort();
    rec.listen().then(({ transcripts }) => {
      const r = check(keywords, transcripts);
      opts.onAttempt && opts.onAttempt(r);
      renderResult(r);
    }).catch(err => {
      const code = err && err.code;
      if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture" ||
          code === "network" || code === "unsupported" || code === "start-failed" || code === "language-not-supported") {
        mode = "self";
        note = bi("Speech check is not available here – use self-check.", "Không dùng được kiểm tra giọng nói – hãy tự kiểm tra.");
        renderSelf();
      } else {
        note = bi("I didn't hear anything. Try again.", "Mình chưa nghe thấy gì. Thử lại nhé.");
        renderIdle();
      }
    });
  }

  function chips(r) {
    return '<div class="chips">' +
      r.matched.map(k => '<span class="chip ok">✓ ' + esc(k) + "</span>").join("") +
      r.missing.map(k => '<span class="chip miss">○ ' + esc(k) + "</span>").join("") + "</div>";
  }

  function renderResult(r) {
    el.innerHTML = '<div class="speak">' +
      '<div class="heard"><div class="heard-label">' + bi("I heard:", "Mình nghe được:") + "</div>" +
      '<div class="heard-text">“' + esc(r.heard || "…") + "”</div>" + chips(r) + "</div>" +
      (r.pass
        ? '<p class="feedback good">' + bi("Nice! You said the key words.", "Tốt lắm! Bạn đã nói đủ từ khóa.") + "</p>" +
          button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next" })
        : '<p class="feedback try">' + bi("Almost! Listen, then try again.", "Gần được rồi! Nghe lại rồi thử lần nữa.") + "</p>" +
          listenRow(modelText, opts.who || "you") +
          button({ en: "Try again", vi: "Thử lại", icon: "🎤", kind: "primary mic", id: "sc-mic" }) +
          '<button class="link" id="sc-next">' + bi("Continue anyway", "Vẫn tiếp tục") + "</button>") +
      "</div>";
    el.querySelector("#sc-next").onclick = () => finish(r);
    const m = el.querySelector("#sc-mic");
    if (m) m.onclick = startListening;
  }

  function renderSelf() {
    el.innerHTML = '<div class="speak">' +
      (note ? '<p class="note-line">' + note + "</p>" : "") +
      '<p class="feedback">' + bi("Say it out loud. Then listen and compare.", "Hãy nói to. Sau đó nghe và so sánh.") + "</p>" +
      listenRow(modelText, opts.who || "you") +
      button({ en: "I said it", vi: "Tôi đã nói", icon: "✓", kind: "primary", id: "sc-done" }) + "</div>";
    el.querySelector("#sc-done").onclick = () => {
      const r = { self: true, pass: true, heard: "", matched: [], missing: [] };
      opts.onAttempt && opts.onAttempt(r);
      finish(r);
    };
  }

  renderIdle();
  return { destroy() { rec.abort(); } };
}
