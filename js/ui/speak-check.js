// "Say it" widget: keyword-spotting speech check with an honest "I heard: ..." readout.
// Never shows a percentage or pronunciation score.
// RULE: speech recognition NEVER blocks progress. "I said it ✓" is always one tap in the sticky bar,
// and after any failed attempt the learner gets Try again / "I said it ✓" / "Type it".
import { state, save } from "../storage.js";
import { cfg, isSimple } from "../admin-config.js";
import * as rec from "../speech/recognition.js";
import * as whisper from "../speech/whisper.js";
import { releaseAudio, isAudioReadyForMic, prepareAudioForMic } from "../speech/tts.js";
import { keywordsFor, check } from "../speech/keywords.js";
import { esc, bi, biVi, button, listenRow } from "./dom.js";
import { playTing, unlockTing } from "./sfx.js";

// Runtime switch: Whisper record+transcribe is primary; tests exercising Web Speech specifically can toggle preferWhisper.
export const engineMode = { preferWhisper: true };

// "Speech steps off": the learner's own setting or the admin switch forces self-check / type mode.
export const speechStepsOff = () => !state.settings.recognition || !cfg("speech_recognition_enabled");
export function canRecognize() { return (whisper.isSupported() || rec.supported) && !speechStepsOff(); }

const FAIL = {
  "no-speech": ["I didn't hear anything. Wait for “Listening…”, hold the phone closer, or choose how to continue.",
    "Mình chưa nghe thấy gì. Chờ hiện “Đang nghe…”, đưa điện thoại gần hơn, hoặc chọn cách tiếp tục."],
  "not-allowed": ["The microphone is not allowed. Tap the microphone below after allowing access in your browser, or choose how to continue.",
    "Micro chưa được cho phép. Hãy bật quyền Micro trong trình duyệt rồi chạm nút micro bên dưới, hoặc chọn cách tiếp tục."],
  aborted: ["Tap the microphone button below to speak, or choose how to continue.",
    "Chạm nút micro bên dưới để nói, hoặc chọn cách tiếp tục."],
  "audio-capture": ["No microphone was found. Say it aloud and tap “I said it”, or type your answer.",
    "Không tìm thấy micro. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  network: ["Online speech check is unavailable right now. Say it aloud and tap “I said it”, or type your answer.",
    "Kiểm tra giọng nói trực tuyến hiện chưa dùng được. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  offline: ["You are offline. Lessons still work — say it aloud and tap “I said it”, or type your answer.",
    "Bạn đang ngoại tuyến. Bài học vẫn hoạt động — hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  quota: ["Online speech check is busy right now. Say it aloud and tap “I said it”, or type your answer.",
    "Kiểm tra giọng nói trực tuyến đang bận. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  unsupported: ["The speech check doesn't work in this browser. Say it aloud and tap “I said it”, or type your answer.",
    "Trình duyệt này không kiểm tra giọng nói được. Hãy nói to rồi chạm “Tôi đã nói”, hoặc gõ câu trả lời."],
  nomatch: ["I heard you, but not the key words yet. Listen to the model, then choose how to continue.",
    "Mình nghe được bạn, nhưng chưa có từ khóa. Nghe câu mẫu rồi chọn cách tiếp tục."],
  critical: ["Check the order detail above. Listen to the model, then choose how to continue.",
    "Hãy kiểm tra lại chi tiết đơn hàng ở trên. Nghe câu mẫu rồi chọn cách tiếp tục."],
  other: ["The speech check didn't work this time. Choose how to continue.",
    "Lần này không kiểm tra giọng nói được. Hãy chọn cách tiếp tục."],
};
const ALIAS = { "service-not-allowed": "not-allowed", "start-failed": "unsupported", "language-not-supported": "unsupported" };
export const failCode = code => { const c = ALIAS[code] || code; return FAIL[c] ? c : "other"; };
const lbl = (en, vi) => (isSimple() ? biVi(en, vi) : bi(en, vi));

// One-time (per profile) reassurance the first time recognition fails.
function noticeHtml() {
  if (state.settings.recNoticeShown) return "";
  state.settings.recNoticeShown = true;
  save();
  return '<div class="card notice" role="note"><div class="label">💡 ' + lbl("Good to know", "Bạn nên biết") + "</div>" +
    "<p>" + lbl("You can always practise speaking by listening, repeating aloud and tapping “I said it”. The microphone check is optional.",
      "Bạn luôn có thể luyện nói bằng cách nghe, nhắc lại thành tiếng và chạm “Tôi đã nói”. Kiểm tra bằng micro là không bắt buộc.") + "</p></div>";
}

const chips = r => '<div class="chips">' +
  r.matched.map(k => '<span class="chip ok">✓ ' + esc(k) + "</span>").join("") +
  r.missing.map(k => '<span class="chip miss">○ ' + esc(k) + "</span>").join("") + "</div>";

export const heardBox = (r, typed) => '<div class="heard"><div class="heard-label">' +
  (typed ? lbl("You typed:", "Bạn đã gõ:") : lbl("I heard:", "Mình nghe được:")) + "</div>" +
  '<div class="heard-text">“' + esc(r.heard || "…") + "”</div>" + chips(r) + "</div>";

// opts.accept: extra keyword sets that also count as a pass (e.g. repair + confirm on off-script turns).
export function judge(keywords, transcripts, accept, exact, target, requireAll) {
  const checkOpts = Object.assign({}, target ? { target } : {}, requireAll ? { requireAll: true } : {});
  const r = check(keywords, transcripts, exact, checkOpts);
  if (r.pass || !accept) return r;
  for (const ks of accept) {
    const a = check(ks, transcripts, exact);
    if (a.pass) return Object.assign(r, { pass: true, partial: false, nearMiss: false, critical: null, repair: true, matched: a.matched, missing: [] });
  }
  return r;
}

// opts.bar: an element (class "action-bar") that holds the widget's buttons so they stay pinned at the bottom
// while content above scrolls. Without it everything renders in el.
function painter(el, bar) {
  const paint = (cls, st, info, acts) => {
    const open = '<div class="' + cls + '" data-state="' + st + '">';
    if (!bar) { el.innerHTML = open + info + acts + "</div>"; return; }
    el.innerHTML = info ? open + info + "</div>" : "";
    bar.innerHTML = '<div class="speak speak-acts" data-state="' + st + '">' + acts + "</div>";
  };
  const $ = sel => el.querySelector(sel) || (bar && bar.querySelector(sel));
  return { paint, $ };
}

export function mountFallback(el, opts) {
  const keywords = keywordsFor(opts.phrases);
  const modelText = opts.phrases.map(p => p.en).join(" ");
  el.dataset.model = modelText;
  const { paint, $ } = painter(el, opts.bar);
  const viFirst = isSimple();
  const finish = r => { opts.onAttempt && opts.onAttempt(r); opts.onDone && opts.onDone(r); };
  const code = opts.code ? failCode(opts.code) : null;
  const notice = code && !opts.forced ? noticeHtml() : "";
  if (code) opts.onFail && opts.onFail(code);

  // opts.listen: false (or a function returning false) hides the model's listen buttons on this panel.
  const listenOK = () => (typeof opts.listen === "function" ? opts.listen() : opts.listen !== false);
  function renderPanel() {
    const crit = opts.heard && opts.heard.critical;
    const msg = opts.forced
      ? '<p class="feedback">' + lbl("Say it out loud, then tap “I said it” – or type it.", "Hãy nói to, rồi chạm “Tôi đã nói” – hoặc gõ câu trả lời.") + "</p>"
      : crit ? '<p class="feedback try" role="status" data-code="critical">' + lbl(crit.en, crit.vi) + "</p>"
      : code ? '<p class="feedback try" role="status" data-code="' + code + '">' + (code === "nomatch" && opts.tryMsg ? biVi(opts.tryMsg) : lbl(FAIL[code][0], FAIL[code][1])) + "</p>"
      : '<p class="feedback">' + lbl("Say it out loud. Then listen and compare.", "Hãy nói to. Sau đó nghe và so sánh.") + "</p>";
    const showModelCard = (code === "nomatch" || code === "critical") && listenOK();
    paint("speak fallback", opts.forced ? "self" : code ? "fail" : "self",
      notice + (opts.bar ? "" : msg) + (opts.heard ? heardBox(opts.heard) : "") +
      (showModelCard
        ? '<div class="card model-line"><div class="label">' + lbl("Model line", "Câu mẫu") + '</div><div class="en">' + esc(modelText) + "</div>" +
          listenRow(modelText, opts.who || "you", { line: opts.line }) + "</div>"
        : listenOK() ? listenRow(modelText, opts.who || "you", { line: opts.line }) : ""),
      (opts.bar ? msg : "") + '<div class="paths' + (opts.retry ? "" : " paths-2") + '">' +
        (opts.retry ? button({ en: "Try again", vi: "Thử lại", icon: "🎤", kind: "path", id: "sc-retry", viFirst }) : "") +
        button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) +
        button({ en: "Type it", vi: "Gõ câu trả lời", icon: "⌨️", kind: "path", id: "sc-type", viFirst }) +
      "</div>");
    if ($("#sc-retry")) $("#sc-retry").onclick = opts.retry;
    $("#sc-done").onclick = () => finish({ self: true, pass: true, heard: "", matched: [], missing: [] });
    $("#sc-type").onclick = renderType;
  }

  function renderType(prev) {
    opts.onStart && opts.onStart();
    paint("speak typed", "type",
      '<label class="type-label" for="sc-input">' + lbl("Type your answer in English", "Gõ câu trả lời bằng tiếng Anh") + "</label>" +
      '<input id="sc-input" class="text-in" type="text" lang="en" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="done">' +
      '<p class="tiny muted" id="sc-type-msg" role="status"></p>',
      button({ en: "Check", vi: "Kiểm tra", kind: "primary", id: "sc-check", viFirst }) +
      '<button class="link" id="sc-back">' + lbl("Back to the options", "Quay lại các lựa chọn") + "</button>");
    const input = $("#sc-input");
    if (typeof prev === "string") input.value = prev;
    const submit = () => {
      const text = input.value.trim();
      if (!text) { $("#sc-type-msg").innerHTML = lbl("Type a few words first.", "Hãy gõ vài từ trước."); return; }
      unlockTing();
      renderTyped(judge(keywords, [text], opts.accept, opts.exact, modelText, opts.requireAll));
    };
    $("#sc-check").onclick = submit;
    input.onkeydown = e => { if (e.key === "Enter") submit(); };
    $("#sc-back").onclick = renderPanel;
    input.focus();
  }

  function renderTyped(r) {
    r.typed = true;
    const partial = !!r.nearMiss;
    if (r.pass) playTing();
    opts.onAttempt && opts.onAttempt(Object.assign({ partial }, r));
    if (r.pass && opts.doneOnPass) return opts.onDone && opts.onDone(r);
    const fb = r.pass
      ? '<p class="feedback good">' + lbl("Nice! Your answer has the key words.", "Tốt lắm! Câu trả lời có đủ từ khóa.") + "</p>"
      : r.critical
        ? '<p class="feedback try" role="status" data-code="critical">' + lbl(r.critical.en, r.critical.vi) + "</p>"
        : partial
          ? '<p class="feedback good">' + lbl("Good try! You have most of the key words. Compare with the model line, then say it aloud.", "Cố gắng tốt! Bạn đã có gần đủ từ khóa. So sánh với câu mẫu rồi nói to nhé.") + "</p>"
          : '<p class="feedback try">' + lbl("Not quite yet. Compare with the model line and say it aloud.", "Chưa đúng lắm. So sánh với câu mẫu rồi nói to nhé.") + "</p>";
    paint("speak", "typed-" + (r.pass ? "pass" : partial ? "partial" : "miss"), heardBox(r, true) + fb +
      (r.pass ? "" : '<div class="card model-line"><div class="label">' + lbl("Model line", "Câu mẫu") + '</div><div class="en">' + esc(modelText) + "</div>" +
        listenRow(modelText, opts.who || "you", { line: opts.line }) + "</div>"),
      (r.pass ? "" : '<button class="link" id="sc-type">' + lbl("Type it again", "Gõ lại") + "</button>") +
      button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next", viFirst }));
    $("#sc-next").onclick = () => opts.onDone && opts.onDone(r);
    const again = $("#sc-type");
    if (again) again.onclick = () => renderType(r.heard);
  }

  if (opts.startType) renderType(); else renderPanel();
}

// opts: { phrases: [phrase], onStart(), onAttempt(result), onDone(result), onFail(code), who, doneOnPass?, bar? }
// doneOnPass: a passing answer (spoken or typed) finishes at once, for callers that show their own reveal.
export function mountSpeakCheck(el, opts) {
  const keywords = keywordsFor(opts.phrases);
  const modelText = opts.phrases.map(p => p.en).join(" ");
  el.dataset.model = modelText;
  const { paint, $ } = painter(el, opts.bar);
  const viFirst = isSimple();
  let alive = true, run = 0, advanceTimer = 0;
  const clearAdvance = () => { if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = 0; } };

  function finish(result) { clearAdvance(); whisper.abort(); rec.abort(); opts.onDone && opts.onDone(result); }
  const selfPass = () => {
    const r = { self: true, pass: true, heard: "", matched: [], missing: [] };
    opts.onAttempt && opts.onAttempt(r);
    finish(r);
  };
  const fallback = extra => {
    clearAdvance();
    opts.onResult && opts.onResult(extra && extra.code ? "fail" : "");
    return mountFallback(el, Object.assign({ phrases: opts.phrases, line: opts.line, accept: opts.accept, exact: opts.exact, requireAll: opts.requireAll, tryMsg: opts.tryMsg, doneOnPass: opts.doneOnPass, who: opts.who, listen: opts.listen, bar: opts.bar, onStart: opts.onStart, onAttempt: opts.onAttempt, onDone: finish, onFail: opts.onFail }, extra));
  };

  function renderIdle() {
    clearAdvance();
    opts.onResult && opts.onResult("");
    paint("speak", "idle", "",
      button({ en: "Tap and speak", vi: "Chạm rồi nói", icon: "🎤", kind: "primary mic", id: "sc-mic", viFirst }) +
      '<div class="paths paths-2">' +
        button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) +
        button({ en: "Type it", vi: "Gõ câu trả lời", icon: "⌨️", kind: "path", id: "sc-type", viFirst }) +
      "</div>");
    $("#sc-mic").onclick = () => { unlockTing(); startListening(); };
    $("#sc-done").onclick = selfPass;
    $("#sc-type").onclick = () => fallback({ retry: () => startListening(), startType: true });
  }

  // Prominent tap-to-talk recovery for not-allowed / service-not-allowed / immediate aborted (iOS Safari).
  function renderTapToTalk(rawCode) {
    clearAdvance();
    opts.onResult && opts.onResult("fail");
    const c = failCode(rawCode);
    opts.onFail && opts.onFail(c);
    const msg = '<p class="feedback try" role="status" data-code="' + c + '">' + lbl(FAIL[c][0], FAIL[c][1]) + "</p>";
    paint("speak", "tap-to-talk", noticeHtml() + (opts.bar ? "" : msg),
      (opts.bar ? msg : "") +
      button({ en: "Tap and speak", vi: "Chạm rồi nói", icon: "🎤", kind: "primary mic", id: "sc-mic", viFirst }) +
      '<div class="paths paths-2">' +
        button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) +
        button({ en: "Type it", vi: "Gõ câu trả lời", icon: "⌨️", kind: "path", id: "sc-type", viFirst }) +
      "</div>");
    $("#sc-mic").onclick = () => { unlockTing(); startListening(); };
    $("#sc-done").onclick = selfPass;
    $("#sc-type").onclick = () => fallback({ retry: () => startListening(), startType: true });
  }

  function handleTranscripts(clean, lang, engine) {
    const r = judge(keywords, clean, opts.accept, opts.exact, modelText, opts.requireAll);
    r.transcripts = clean;
    r.lang = lang || "en";
    r.engine = engine || "whisper";
    r.partial = !!r.nearMiss;
    if (r.critical) { opts.onAttempt && opts.onAttempt(r); return fallback({ code: "critical", heard: r, retry: () => startListening() }); }
    if (!r.pass && !r.nearMiss) { opts.onAttempt && opts.onAttempt(r); return fallback({ code: "nomatch", heard: r, retry: () => startListening() }); }
    if (r.pass) playTing();
    opts.onAttempt && opts.onAttempt(r);
    if (r.pass && opts.doneOnPass) return finish(r);
    return renderResult(r);
  }

  async function runWhisper(my) {
    const paintPrep = withSelfCheck => {
      paint("speak", "preparing", "",
        '<button class="btn primary mic preparing" id="sc-prep" disabled><span class="btn-ico" aria-hidden="true">⏳</span>' +
          '<span class="btn-txt">' + lbl("Getting ready…", "Đang chuẩn bị…") + '</span><span class="mic-done tiny">' + lbl("Wait a moment", "Chờ một chút") + "</span></button>" +
        (withSelfCheck ? '<div class="paths paths-1">' + button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) + "</div>" : ""));
      if (withSelfCheck) $("#sc-done").onclick = () => { run++; selfPass(); };
    };
    if (!isAudioReadyForMic()) {
      paintPrep(false);
      await releaseAudio();
      if (!alive || my !== run) return { done: true };
    }
    paintPrep(true);
    const onOpen = () => {
      if (!alive || my !== run) return;
      paint("speak", "listening", "",
        '<button class="btn primary mic listening" id="sc-stop"><span class="btn-ico pulse" aria-hidden="true">🎤</span>' +
          '<span class="btn-txt">' + lbl("Listening… speak now", "Đang nghe… hãy nói") + '</span><span class="mic-done tiny">' + lbl("Tap when you finish", "Nói xong thì chạm") + "</span></button>" +
        '<div class="level-wrap"><div class="level-meter" id="sc-meter" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
          '<div class="level-bar" id="sc-meter-bar"></div></div></div>' +
        '<div class="paths paths-1">' + button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) + "</div>");
      $("#sc-stop").onclick = () => whisper.stop();
      $("#sc-done").onclick = () => { run++; selfPass(); };
    };
    const onLevel = level => {
      if (!alive || my !== run) return;
      const pct = Math.max(4, Math.min(100, Math.round(level * 100)));
      const meter = $("#sc-meter"), barEl = $("#sc-meter-bar");
      if (meter) meter.setAttribute("aria-valuenow", String(pct));
      if (barEl) barEl.style.width = pct + "%";
    };
    const onTranscribing = () => {
      if (!alive || my !== run) return;
      paint("speak", "transcribing", "",
        '<button class="btn primary mic preparing" id="sc-prep" disabled><span class="btn-ico" aria-hidden="true">⏳</span>' +
          '<span class="btn-txt">' + lbl("Checking what you said…", "Đang kiểm tra câu nói…") + '</span><span class="mic-done tiny">' + lbl("Just a moment", "Chờ một chút") + "</span></button>" +
        '<div class="paths paths-1">' + button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) + "</div>");
      $("#sc-done").onclick = () => { run++; selfPass(); };
    };

    try {
      const listenOpts = {
        prompt: modelText,
        onOpen,
        onLevel,
        onTranscribing,
      };
      // Long multi-sentence role-play turns allow brief pauses between clauses without cutting off early.
      if (opts.continuous) listenOpts.silenceMs = Math.max(whisper.timing.silenceMs, 2400);
      const out = await whisper.listen(listenOpts);
      if (!alive || my !== run) return { done: true };
      const clean = (out.transcripts || []).filter(t => t && String(t).trim());
      if (!clean.length) {
        fallback({ code: "no-speech", retry: () => startListening() });
        return { done: true };
      }
      handleTranscripts(clean, out.lang, "whisper");
      return { done: true };
    } catch (err) {
      if (!alive || my !== run) return { done: true };
      if (err && err.callerAborted) return { done: true };
      const code = (err && err.code) || "other";
      if (code === "not-allowed") {
        renderTapToTalk(code);
        return { done: true };
      }
      if (err && err.fallbackable) {
        return { done: false, fallbackErr: err };
      }
      fallback({ code, retry: () => startListening() });
      return { done: true };
    }
  }

  // Iterative listen loop: Whisper primary when supported, falling back to Web Speech (if available) then 3-path fallback.
  async function startListening() {
    clearAdvance();
    opts.onResult && opts.onResult("");
    const my = ++run;
    opts.onStart && opts.onStart();

    let degradedNote = "";
    if (engineMode.preferWhisper && whisper.isSupported()) {
      const wRes = await runWhisper(my);
      if (wRes.done || !alive || my !== run) return;
      const fe = wRes.fallbackErr || {};
      const failKey = fe.offline ? "offline" : (fe.code === "quota" ? "quota" : "network");
      if (!rec.supported) {
        return fallback({ code: failKey, retry: () => startListening() });
      }
      degradedNote = '<p class="tiny muted" id="sc-degraded">' + (fe.offline
        ? lbl("Offline: using device speech check.", "Ngoại tuyến: đang dùng kiểm tra giọng nói trên máy.")
        : lbl("Online check unavailable: using device speech check.", "Kiểm tra trực tuyến tạm gián đoạn: đang dùng kiểm tra trên máy.")) + "</p>";
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      if (!alive || my !== run) return;
      const isRetry = attempt > 0;
      let stopped = false;
      const missed = isRetry ? '<p class="tiny muted" id="sc-missed">' + lbl("I didn't catch that.", "Mình chưa nghe rõ.") + "</p>" : "";
      const again = isRetry ? '<p class="tiny muted" id="sc-again">' + lbl("I didn't catch that. Say it once more.", "Mình chưa nghe rõ. Nói lại một lần nữa nhé.") + "</p>" : "";
      const prepLabel = isRetry ? lbl("Listening again…", "Đang nghe lại…") : lbl("Getting ready…", "Đang chuẩn bị…");
      paint("speak", isRetry ? "retrying" : "preparing", "",
        '<button class="btn primary mic preparing" id="sc-prep" disabled><span class="btn-ico" aria-hidden="true">⏳</span>' +
          '<span class="btn-txt">' + prepLabel + '</span><span class="mic-done tiny">' + lbl("Wait a moment", "Chờ một chút") + "</span></button>" + degradedNote + missed);
      const onOpen = () => {
        if (!alive || my !== run) return;
        paint("speak", "listening", "",
          '<button class="btn primary mic listening" id="sc-stop"><span class="btn-ico pulse" aria-hidden="true">🎤</span>' +
            '<span class="btn-txt">' + lbl("Listening… speak now", "Đang nghe… hãy nói") + '</span><span class="mic-done tiny">' + lbl("Tap when you finish", "Nói xong thì chạm") + "</span></button>" +
          '<div class="heard live"><div class="heard-label">' + lbl("I heard:", "Mình nghe được:") + "</div>" +
            '<div class="heard-text" id="sc-live" aria-live="polite">…</div>' + degradedNote + again + "</div>" +
          '<div class="paths paths-1">' + button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) + "</div>");
        $("#sc-stop").onclick = () => { stopped = true; rec.stop(); };
        $("#sc-done").onclick = () => { run++; selfPass(); };
      };
      if (!isAudioReadyForMic()) {
        await releaseAudio();
        if (!alive || my !== run) return;
      }
      let out = null, err = null;
      try {
        out = await rec.listen({
          continuous: !!opts.continuous,
          retry: isRetry,
          onOpen,
          onInterim: t => { const l = $("#sc-live"); if (l) l.textContent = "“" + t + "”"; },
        });
      } catch (e) {
        err = e;
      }
      if (!alive || my !== run) return;

      if (!err) {
        const clean = (out.transcripts || []).filter(t => t && String(t).trim());
        if (!clean.length) {
          if (!isRetry && !stopped) continue;
          return fallback({ code: "no-speech", retry: () => startListening() });
        }
        return handleTranscripts(clean, out.lang, "webspeech");
      }

      const code = (err && err.code) || "other";
      if (code === "not-allowed" || code === "service-not-allowed" || code === "aborted") {
        return renderTapToTalk(code);
      }
      if (!isRetry && !stopped && failCode(code) === "no-speech") {
        continue;
      }
      return fallback({ code, retry: () => startListening() });
    }
  }

  function renderResult(r) {
    clearAdvance();
    opts.onResult && opts.onResult(r.pass ? "pass" : "partial");
    const autoMs = r.pass && typeof opts.autoAdvanceMs === "number" && opts.autoAdvanceMs > 0 ? opts.autoAdvanceMs : 0;
    const passInfo = '<div class="result-banner good" id="sc-result">' +
      '<p class="feedback good">✓ ' + lbl("Nice! You said", "Tốt lắm! Bạn nói") + ' <span class="heard-text rb-heard">“' + esc(r.heard || "…") + "”</span></p>" +
      chips(r) + "</div>";
    const partialInfo = heardBox(r) +
      '<p class="feedback good">' + lbl("Almost there! Listen to the model line and try once more, or continue.", "Gần được rồi! Nghe câu mẫu rồi thử thêm một lần, hoặc tiếp tục nhé.") + "</p>" +
      '<div class="card model-line"><div class="label">' + lbl("Model line", "Câu mẫu") + '</div><div class="en">' + esc(modelText) + "</div>" +
      listenRow(modelText, opts.who || "you", { line: opts.line }) + "</div>";
    const passActs = autoMs
      ? '<div class="auto-acts">' +
          button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next", viFirst }) +
          button({ en: "Stay", vi: "Ở lại", kind: "secondary stay-btn", id: "sc-stay", viFirst }) +
        "</div>"
      : button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next", viFirst });
    paint("speak", r.pass ? "pass" : "partial", r.pass ? passInfo : partialInfo,
      r.pass
        ? passActs
        : '<div class="paths paths-2">' +
            button({ en: "Try again", vi: "Thử lại", icon: "🎤", kind: "path", id: "sc-mic", viFirst }) +
            button({ en: "I said it ✓", vi: "Tôi đã nói", kind: "path", id: "sc-done", viFirst }) +
          "</div>" +
          button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-next", viFirst }));
    const stay = () => {
      if (!advanceTimer) return;
      clearAdvance();
      el.dataset.stayed = "1";
      const sb = $("#sc-stay");
      if (sb) sb.remove();
    };
    $("#sc-next").onclick = () => finish(r);
    const sb = $("#sc-stay");
    if (sb) sb.onclick = stay;
    const rb = $("#sc-result");
    if (rb && autoMs) rb.onclick = stay;
    if (autoMs) {
      delete el.dataset.stayed;
      advanceTimer = setTimeout(() => {
        advanceTimer = 0;
        if (alive) finish(r);
      }, autoMs);
    }
    const m = $("#sc-mic");
    if (m) m.onclick = () => { unlockTing(); startListening(); };
    const d = $("#sc-done");
    if (d) d.onclick = selfPass;
  }

  if (speechStepsOff()) fallback({ forced: true });
  else if (!canRecognize()) fallback({ code: "unsupported" });
  else if (opts.autoStart) startListening();
  else { renderIdle(); prepareAudioForMic(); }
  return {
    cancelAutoAdvance: clearAdvance,
    destroy() { alive = false; run++; clearAdvance(); whisper.abort(); rec.abort(); },
  };
}
