import { esc, bi, biVi, button, phraseCard, listenRow } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
import { wordsOf, wordId, wordLine, stressHTML } from "./dialogue.js";
import { mountSpeakCheck, heardBox } from "../../ui/speak-check.js";
import { phraseLine } from "../../speech/audio.js";
import { cfg, isSimple } from "../../admin-config.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";

export const ANTICIPATION_SEC = 4;

// Say the phrase from its Vietnamese meaning; keyword spotting checks it.
export default {
  title: { en: "Say it", vi: "Nói câu" },
  render(body, ctx) {
    const items = ctx.pack.chunkPhrases;
    let i = Math.min(Math.max(0, ctx.initialSub || 0), Math.max(0, items.length - 1));
    let widget = null;
    let timer = null;
    const stopTimer = () => { if (timer) { clearInterval(timer); timer = null; } };
    ctx.setCleanup(() => { stopTimer(); if (widget) widget.destroy(); stop(); });
    const sayLog = [];
    function show() {
      stopTimer();
      stop();
      ctx.sub(i, items.length);
      ctx.saveSub && ctx.saveSub(i);
      const p = items[i];
      const line = phraseLine(ctx.pack, p);
      const t = isSimple() ? biVi : bi;
      let left = ANTICIPATION_SEC;
      let revealed = false;
      const entry = { phrase: p, line, missed: false, hinted: false, missing: [] };
      sayLog.push(entry);
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
        "<h2>" + t("Say this in English", "Nói câu này bằng tiếng Anh") + "</h2>" +
        '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
        '<button type="button" class="anticipation" id="sc-wait" data-state="waiting" data-left="' + left + '" aria-live="polite">' +
          '<span class="ant-txt" id="sc-wait-txt">' + t("Say it now… " + left + "s", "Thử nói ra nhé… " + left + " giây") + "</span>" +
          '<span class="ant-skip">' + t("Tap to hear model now", "Chạm để nghe mẫu ngay") + "</span>" +
          '<span class="ant-bar"><i id="sc-wait-bar" style="width:100%"></i></span>' +
        "</button>" +
        '<div id="sc-model">' + (cfg("hints_enabled") ? '<button class="link" id="sc-hint">' + t("Show the English", "Xem câu tiếng Anh") + "</button>" : "") + "</div>" +
        '<div id="sc-explain"></div><div id="sc-box"></div><div class="action-bar" id="sc-bar"></div>';
      let logged = null;
      const waitBtn = body.querySelector("#sc-wait");
      const waitTxt = body.querySelector("#sc-wait-txt");
      const waitBar = body.querySelector("#sc-wait-bar");
      const explain = html => { const el = body.querySelector("#sc-explain"); if (el) el.innerHTML = html; };
      const reveal = () => {
        if (revealed) return;
        revealed = true;
        const m = body.querySelector("#sc-model");
        if (m) m.innerHTML = phraseCard(p, { vi: false, line });
      };
      const cancelWait = (state = "skipped") => {
        stopTimer();
        if (waitBtn) { waitBtn.dataset.state = state; waitBtn.hidden = true; }
      };
      const playModel = (state = "done") => {
        cancelWait(state);
        reveal();
        speak(p.en, { line });
      };
      waitBtn.onclick = () => playModel("skipped");
      timer = setInterval(() => {
        left--;
        if (left <= 0) return playModel("done");
        waitBtn.dataset.left = String(left);
        if (waitTxt) waitTxt.innerHTML = t("Say it now… " + left + "s", "Thử nói ra nhé… " + left + " giây");
        if (waitBar) waitBar.style.width = Math.round((left / ANTICIPATION_SEC) * 100) + "%";
      }, 1000);
      const hb = body.querySelector("#sc-hint");
      if (hb) hb.onclick = () => { entry.hinted = true; cancelWait("hint"); reveal(); };
      widget = mountSpeakCheck(body.querySelector("#sc-box"), {
        phrases: [p], line, bar: body.querySelector("#sc-bar"),
        onStart: () => { cancelWait("speaking"); explain(""); },
        onAttempt: r => {
          cancelWait("answered");
          reveal();
          explain("");
          if (r.self || r.pass) return;
          entry.missed = true;
          if (r.missing && r.missing.length) entry.missing = r.missing.slice();
          // Log the first miss only; the card always describes the current attempt.
          if (!logged) logged = noteEvent({ kind: "speechCheck", packId: ctx.pack.id, phraseId: p.id, expected: p.en, got: r.heard, meaning: p.vi, pass: false, typed: !!r.typed });
          if (logged) explain(shortCard(Object.assign({}, logged, { got: r.heard || "", via: r.typed ? "typed" : r.heard ? "heard" : null })));
        },
        onFail: code => { if (code === "unsupported") return; cancelWait("failed"); reveal(); },
        onDone: () => {
          stopTimer();
          i++;
          if (i < items.length) return show();
          const focus = sayLog.find(x => x.missed) || sayLog.find(x => x.hinted);
          if (focus) return sayTakeaway(body, ctx, focus, () => soundFocus(body, ctx));
          soundFocus(body, ctx);
        },
      });
    }
    show();
  },
};

// One-takeaway 30-second micro-drill after Say it when at least one line was missed or hinted.
function sayTakeaway(body, ctx, item, done) {
  const t = isSimple() ? biVi : bi;
  const why = item.missed && item.missing.length
    ? t("Key word to hold: " + item.missing[0], "Từ cần giữ rõ: " + item.missing[0])
    : item.missed
      ? t("Try this line once more with the model.", "Thử lại câu này một lần nữa cùng mẫu nhé.")
      : t("You checked the English here — say it once with the model.", "Bạn đã xem gợi ý ở câu này — nói lại một lần cùng mẫu nhé.");
  body.innerHTML =
    '<div class="card takeaway" id="sc-takeaway" data-kind="say">' +
      '<div class="label">🎯 ' + t("One quick focus (30s)", "Một điểm tập trung (30 giây)") + "</div>" +
      '<p class="tk-why">' + why + "</p>" +
      phraseCard(item.phrase, { num: false, line: item.line }) +
    "</div>" +
    '<div class="action-bar" id="sc-tk-bar">' +
      button({ en: "Continue", vi: "Tiếp tục", kind: "primary", id: "sc-tk-next", viFirst: isSimple() }) +
    "</div>";
  speak(item.phrase.en, { line: item.line });
  body.querySelector("#sc-tk-next").onclick = done;
}

// Sound-focus micro-task (pack `soundFocus`, B-1): after the say-it items, each drill word once. The keyword check on the
// word itself stands in for its final sound ("mill" is not "milk"). Feedback names only the target; no score; never blocks.
// Retry/pass copy defaults to final sounds; packs with another target set tryEn/tryVi/passEn/passVi ("{tail}" = word).
export function soundFocus(body, ctx) {
  const sf = ctx.pack.soundFocus;
  const items = sf && Array.isArray(sf.items) ? sf.items.filter(Boolean).map(String) : [];
  if (!items.length) return ctx.next();
  let i = 0, widget = null;
  ctx.setCleanup(() => widget && widget.destroy());
  const words = wordsOf(ctx.pack), endings = sf.endings || {};
  function show() {
    if (widget) { widget.destroy(); widget = null; }
    if (i >= items.length) return ctx.next();
    ctx.sub(i, items.length);
    const word = items[i].trim(), id = wordId(word), line = wordLine(ctx.pack, word);
    const w = words.find(x => wordId(x) === id) || { word, stress: word.toUpperCase() };
    const end = endings[word] || endings[id] || "";
    const tail = word + (end ? " — " + end : "") + ".";
    const copy = (k, d) => (typeof sf[k] === "string" && sf[k].trim() ? sf[k] : d).replace("{tail}", tail);
    body.innerHTML = '<div class="sound-focus" data-target="' + esc(sf.target) + '" data-word="' + esc(id) + '">' +
      '<p class="counter" lang="vi">' + biVi(sf.titleEn + " · " + (i + 1) + " / " + items.length, sf.titleVi + " · " + (i + 1) + " / " + items.length) + "</p>" +
      '<p class="sf-tip" lang="vi">' + esc(sf.tipVi) + "</p>" +
      '<p class="wf-word">' + stressHTML(w) + "</p>" +
      (end ? '<p class="sf-end" lang="vi">' + biVi("Ending sound", "Âm cuối") + ' <b lang="en">' + esc(end) + "</b></p>" : "") +
      listenRow(word, "you", { line }) + '<div id="sf-box"></div><div class="action-bar" id="sf-bar"></div></div>';
    speak(word, { line });
    const bar = body.querySelector("#sf-bar");
    widget = mountSpeakCheck(body.querySelector("#sf-box"), {
      phrases: [{ en: word, keywords: [word] }], line, doneOnPass: true, exact: true, bar,
      tryMsg: { en: copy("tryEn", "Hold the ending: {tail}"), vi: copy("tryVi", "Thử giữ âm cuối nhé: {tail}") },
      onDone: r => {
        if (!(r && r.pass && !r.self && !r.typed)) { i++; return show(); } // self-pass, typed or moved on: done
        widget.destroy(); widget = null;
        const box = body.querySelector("#sf-box");
        box.innerHTML = '<div class="result-banner good"><p class="feedback good" lang="vi">✓ ' + biVi(copy("passEn", "I can hear the ending."), copy("passVi", "Nghe rõ âm cuối rồi!")) +
          (r.heard ? ' <span class="heard-label">' + biVi("I heard:", "Mình nghe:") + '</span> <span class="heard-text rb-heard">“' + esc(r.heard) + "”</span>" : "") + "</p></div>";
        bar.innerHTML = button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "sf-next", viFirst: true });
        bar.querySelector("#sf-next").onclick = () => { i++; show(); };
      },
    });
  }
  show();
}
