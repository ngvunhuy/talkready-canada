// "Say it" widget: keyword-spotting speech check with an honest "I heard: ..." readout.
// Never shows a percentage or pronunciation score.
// RULE: speech recognition NEVER blocks progress. After any failed attempt the learner gets three equal paths:
// Try again, "I said it" (self-check, completes the step) and "Type it" (checked with the same keyword logic).
import { state, save } from "../storage.js";
import { cfg } from "../admin-config.js";
import * as rec from "../speech/recognition.js";
import { keywordsFor, check } from "../speech/keywords.js";
import { esc, bi, biVi, button, listenRow } from "./dom.js";

// "Speech steps off": the learner's own setting or the admin switch forces self-check / type mode.
export const speechStepsOff = () => !state.settings.recognition || !cfg("speech_recognition_enabled");
export function canRecognize() { return rec.supported && !speechStepsOff(); }

const FAIL = {
  "no-speech": ["I didn't hear anything. That's OK – choose how to continue.",
    "Mình chưa nghe thấy gì. Không sao – hãy chọn cách tiếp tục."],
  "not-allowed": ["The microphone is not allowed. To allow it, tap the lock icon next to the web address and turn on Microphone, then try again. Or say it aloud and tap “I said it”.",
    "Micro chưa được cho phép. Để bật, chạm biểu tượng ổ khóa cạnh địa chỉ web và bật Micro, rồi thử lại. Hoặc nói to rồi chạm “Tôi đã nói”."],
  "audio-capture": ["No microphone was found. Say it aloud and tap “I said it”, or type your answer.",
    "Không tìm thấy micro. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  network: ["The speech check needs the internet right now. Say it aloud and tap “I said it”, or type your answer.",
    "Kiểm tra giọng nói đang cần mạng. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  unsupported: ["The speech check doesn't work in this browser. Say it aloud and tap “I said it”, or type your answer.",
    "Trình duyệt này không kiểm tra giọng nói được. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  nomatch: ["I heard you, but not the key words yet. Listen to the model, then choose how to continue.",
    "Mình nghe được bạn, nhưng chưa có từ khóa. Nghe câu mẫu rồi chọn cách tiếp tục."],
  other: ["The speech check didn't work this time. Choose how to continue.",
    "Lần này không kiểm tra giọng nói được. Hãy chọn cách tiếp tục."],
};
const ALIAS = { "service-not-allowed": "not-allowed", aborted: "no-speech", "start-failed": "unsupported", "language-not-supported": "unsupported" };
export const failCode = code => { const c = ALIAS[code] || code; return FAIL[c] ? c : "other"; };

// One-time (per profile) reassurance the first time recognition fails.
function noticeHtml() {
  if (state.settings.recNoticeShown) return "";
  state.settings.recNoticeShown = true;
  save();
  return '<div class="card notice" role="note"><div class="label">💡 ' + bi("Good to know", "Bạn nên biết") + "</div>" +
    "<p>" + bi("You can always practise speaking by listening, repeating aloud and tapping “I said it”. The microphone check is optional.",
      "Bạn luôn có thể luyện nói bằng cách nghe, nhắc lại thành tiếng và chạm “Tôi đã nói”. Kiểm tra bằng micro là không bắt buộc.") + "</p></div>";
}

const chips = r => '<div class="chips">' +
  r.matched.map(k => '<span class="chip ok">✓ ' + esc(k) + "</span>").join("") +
  r.missing.map(k => '<span class="chip miss">○ ' + esc(k) + "</span>").join("") + "</div>";

export const heardBox = (r, typed) => '<div class="heard"><div class="heard-label">' +
  (typed ? bi("You typed:", "Bạn đã gõ:") : bi("I heard:", "Mình nghe được:")) + "</div>" +
  '<div class="heard-text">“' + esc(r.heard || "…") + "”</div>" + chips(r) + "</div>";

// Fallback panel: three equal paths. Used after a failed attempt, in "speech steps off" mode,
// and by any speaking step (e.g. Shadow) whose microphone path failed.
// opts: { phrases, who, code?, heard?: result, retry?: fn, forced?: bool, onStart, onAttempt, onDone, onFail }
// onStart runs when a new attempt begins (speaking or typing), so callers can clear the previous attempt's feedback.
// opts.tryMsg: { en, vi } shown instead of the generic message after a recognised answer without the key words.
// opts.accept: extra keyword sets that also count as a pass (e.g. repair + confirm on off-script turns).
export function judge(keywords, transcripts, accept) {
  const r = check(keywords, transcripts);
  if (r.pass || !accept) return r;
  for (const ks of accept) {
    const a = check(ks, transcripts);
    if (a.pass) return Object.assign(r, { pass: true, partial: false, repair: true, matched: a.matched, missing: [] });
  }
  return r;
}

export function mountFallback(el, opts) {
  const keywords = keywordsFor(opts.phrases);
  const modelText = opts.phrases.map(p => p.en).join(" ");
  el.dataset.model = modelText;
  const finish = r => { opts.onAttempt && opts.onAttempt(r); opts.onDone && opts.onDone(r); };
  const code = opts.code ? failCode(opts.code) : null;
  const notice = code && !opts.forced ? noticeHtml() : "";
  if (code) opts.onFail && opts.onFail(code);

  // opts.listen: false (or a function returning false) hides the model's listen buttons on this panel.
  const listenOK = () => (typeof opts.listen === "function" ? opts.listen() : opts.listen !== false);
  function renderPanel() {
    const msg = opts.forced
      ? '<p class="feedback">' + bi("Say it out loud, then tap “I said it” – or type it.", "Hãy nói to, rồi chạm “Tôi đã nói” – hoặc gõ câu trả lời.") + "</p>"
      : code ? '<p class="feedback try" role="status" data-code="' + code + '">' + (code === "nomatch" && opts.tryMsg ? biVi(opts.tryMsg) : bi(FAIL[code][0], FAIL[code][1])) + "</p>"
      : '<p class="feedback">' + bi("Say it out loud. Then listen and compare.", "Hãy nói to. Sau đó nghe và so sánh.") + "</p>";
    el.innerHTML = '<div class="speak fallback" data-state="' + (opts.forced ? "self" : code ? "fail" : "self") + '">' +
      notice + msg + (opts.heard ? heardBox(opts.heard) : "") +
      (listenOK() ? listenRow(modelText, opts.who || "you", { line: opts.line }) : "") +
      '<div class="paths">' +
        (opts.retry ? button({ en: "Try again", vi: "Thử lại", icon: "🎤", kind: "path", id: "sc-retry" }) : "") +
        button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done" }) +
        button({ en: "Type it", vi: "Gõ câu trả lời", icon: "⌨️", kind: "path", id: "sc-type" }) +
      "</div></div>";
    const $ = s => el.querySelector(s);
    if ($("#sc-retry")) $("#sc-retry").onclick = opts.retry;
    $("#sc-done").onclick = () => finish({ self: true, pass: true, heard: "", matched: [], missing: [] });
    $("#sc-type").onclick = renderType;
  }

  function renderType(prev) {
    opts.onStart && opts.onStart();
    el.innerHTML = '<div class="speak typed" data-state="type">' +
      '<label class="type-label" for="sc-input">' + bi("Type your answer in English", "Gõ câu trả lời bằng tiếng Anh") + "</label>" +
      '<input id="sc-input" class="text-in" type="text" lang="en" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="done">' +
      '<p class="tiny muted" id="sc-type-msg" role="status"></p>' +
      button({ en: "Check", vi: "Kiểm tra", kind: "primary", id: "sc-check" }) +
      '<button class="link" id="sc-back">' + bi("Back to the options", "Quay lại các lựa chọn") + "</button></div>";
    const input = el.querySelector("#sc-input");
    if (typeof prev === "string") input.value = prev;
    const submit = () => {
      const text = input.value.trim();
      if (!text) { el.querySelector("#sc-type-msg").innerHTML = bi("Type a few words first.", "Hãy gõ vài từ trước."); return; }
      renderTyped(judge(keywords, [text], opts.accept));
    };
    el.querySelector("#sc-check").onclick = submit;
    input.onkeydown = e => { if (e.key === "Enter") submit(); };
    el.querySelector("#sc-back").onclick = renderPanel;
    input.focus();
  }

  function renderTyped(r) {
    r.typed = true;
    const partial = !r.pass && r.matched.length > 0;
    opts.onAttempt && opts.onAttempt(Object.assign({ partial }, r));
    if (r.pass && opts.doneOnPass) return opts.onDone && opts.onDone(r);
    el.innerHTML = '<div class="speak" data-state="typed-' + (r.pass ? "pass" : partial ? "partial" : "miss") + '">' + heardBox(r, true) +
      (r.pass
        ? '<p class="feedback good">' + bi("Nice! Your answer has the key words.", "Tốt lắm! Câu trả lời có đủ từ khóa.") + "</p>"
        : partial
          ? '<p class="feedback good">' + bi("Good try! You have some of the key words. Compare with the model line, then say it aloud.", "Cố gắng tốt! Bạn có một số từ khóa. So sánh với câu mẫu rồi nói to nhé.") + "</p>"
          : '<p class="feedback try">' + bi("Not quite yet. Compare with the model line and say it aloud.", "Chưa đúng lắm. So sánh với câu mẫu rồi nói to nhé.") + "</p>") +
      (r.pass ? "" : '<div class="card model-line"><div class="label">' + bi("Model line", "Câu mẫu") + '</div><div class="en">' + esc(modelText) + "</div>" +
        listenRow(modelText, opts.who || "you", { line: opts.line }) + "</div>") +
      (r.pass ? "" : '<button class="link" id="sc-type">' + bi("Type it again", "Gõ lại") + "</button>") +
      button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next" }) + "</div>";
    el.querySelector("#sc-next").onclick = () => opts.onDone && opts.onDone(r);
    const again = el.querySelector("#sc-type");
    if (again) again.onclick = () => renderType(r.heard);
  }

  renderPanel();
}

// opts: { phrases: [phrase], onStart(), onAttempt(result), onDone(result), onFail(code), who, doneOnPass? }
// doneOnPass: a passing answer (spoken or typed) finishes at once, for callers that show their own reveal.
export function mountSpeakCheck(el, opts) {
  const keywords = keywordsFor(opts.phrases);
  const modelText = opts.phrases.map(p => p.en).join(" ");
  el.dataset.model = modelText;
  let alive = true;

  function finish(result) { rec.abort(); opts.onDone && opts.onDone(result); }
  const fallback = extra => mountFallback(el, Object.assign({ phrases: opts.phrases, line: opts.line, accept: opts.accept, tryMsg: opts.tryMsg, doneOnPass: opts.doneOnPass, who: opts.who, listen: opts.listen, onStart: opts.onStart, onAttempt: opts.onAttempt, onDone: finish, onFail: opts.onFail }, extra));

  function renderIdle() {
    el.innerHTML = '<div class="speak" data-state="idle">' +
      button({ en: "Tap and speak", vi: "Chạm rồi nói", icon: "🎤", kind: "primary mic", id: "sc-mic" }) +
      '<button class="link" id="sc-self">' + bi("Can't speak now? Self-check or type", "Không nói được? Tự kiểm tra hoặc gõ") + "</button></div>";
    el.querySelector("#sc-mic").onclick = startListening;
    el.querySelector("#sc-self").onclick = () => fallback({ retry: startListening });
  }

  function startListening() {
    opts.onStart && opts.onStart();
    el.innerHTML = '<div class="speak" data-state="listening">' +
      '<button class="btn primary mic listening" id="sc-stop"><span class="btn-ico pulse" aria-hidden="true">🎤</span>' +
      '<span class="btn-txt">' + bi("Listening… speak now", "Đang nghe… hãy nói") + "</span></button>" +
      '<div class="heard live"><div class="heard-label">' + bi("I heard:", "Mình nghe được:") + '</div><div class="heard-text" id="sc-live" aria-live="polite">…</div></div></div>';
    el.querySelector("#sc-stop").onclick = () => rec.abort();
    rec.listen({ lang: "en-CA", onInterim: t => { const l = el.querySelector("#sc-live"); if (l) l.textContent = "“" + t + "”"; } })
      .then(({ transcripts }) => {
        if (!alive) return;
        const r = judge(keywords, transcripts, opts.accept);
        r.transcripts = transcripts;
        r.partial = !r.pass && r.matched.length > 0;
        if (!r.pass && !r.partial) { opts.onAttempt && opts.onAttempt(r); return fallback({ code: "nomatch", heard: r, retry: startListening }); }
        opts.onAttempt && opts.onAttempt(r);
        if (r.pass && opts.doneOnPass) return finish(r);
        renderResult(r);
      })
      .catch(err => { if (alive) fallback({ code: (err && err.code) || "other", retry: startListening }); });
  }

  function renderResult(r) {
    el.innerHTML = '<div class="speak" data-state="' + (r.pass ? "pass" : "partial") + '">' + heardBox(r) +
      (r.pass
        ? '<p class="feedback good">' + bi("Nice! You said the key words.", "Tốt lắm! Bạn đã nói đủ từ khóa.") + "</p>"
        : '<p class="feedback good">' + bi("Good try! I heard some of the key words. Listen to the model line and say it once more if you like.", "Cố gắng tốt! Mình nghe được một số từ khóa. Nghe câu mẫu và nói lại nếu bạn muốn.") + "</p>" +
          '<div class="card model-line"><div class="label">' + bi("Model line", "Câu mẫu") + '</div><div class="en">' + esc(modelText) + "</div>" +
          listenRow(modelText, opts.who || "you", { line: opts.line }) + "</div>" +
          button({ en: "Try again", vi: "Thử lại", icon: "🎤", kind: "secondary", id: "sc-mic" })) +
      button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next" }) + "</div>";
    el.querySelector("#sc-next").onclick = () => finish(r);
    const m = el.querySelector("#sc-mic");
    if (m) m.onclick = startListening;
  }

  if (speechStepsOff()) fallback({ forced: true });
  else if (!rec.supported) fallback({ code: "unsupported" });
  else renderIdle();
  return { destroy() { alive = false; rec.abort(); } };
}
