import { esc, bi, biVi, button, phraseCard, listenRow } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { wordsOf, wordId, wordLine, stressHTML } from "./dialogue.js";
import { mountSpeakCheck, heardBox } from "../../ui/speak-check.js";
import { phraseLine } from "../../speech/audio.js";
import { cfg } from "../../admin-config.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";

// Say the phrase from its Vietnamese meaning; keyword spotting checks it.
export default {
  title: { en: "Say it", vi: "Nói câu" },
  render(body, ctx) {
    const items = ctx.pack.chunkPhrases;
    let i = 0;
    let widget = null;
    ctx.setCleanup(() => widget && widget.destroy());
    function show() {
      ctx.sub(i, items.length);
      const p = items[i];
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
        "<h2>" + bi("Say this in English", "Nói câu này bằng tiếng Anh") + "</h2>" +
        '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
        '<div id="sc-model">' + (cfg("hints_enabled") ? '<button class="link" id="sc-hint">' + bi("Show the English", "Xem câu tiếng Anh") + "</button>" : "") + "</div>" +
        '<div id="sc-explain"></div><div id="sc-box"></div><div class="action-bar" id="sc-bar"></div>';
      let logged = null;
      const explain = html => { body.querySelector("#sc-explain").innerHTML = html; };
      const reveal = () => { body.querySelector("#sc-model").innerHTML = phraseCard(p, { vi: false, line: phraseLine(ctx.pack, p) }); };
      const hb = body.querySelector("#sc-hint");
      if (hb) hb.onclick = reveal;
      widget = mountSpeakCheck(body.querySelector("#sc-box"), {
        phrases: [p], line: phraseLine(ctx.pack, p), bar: body.querySelector("#sc-bar"),
        onStart: () => explain(""),
        onAttempt: r => {
          reveal();
          explain("");
          if (r.self || r.pass) return;
          // Log the first miss only; the card always describes the current attempt.
          if (!logged) logged = noteEvent({ kind: "speechCheck", packId: ctx.pack.id, phraseId: p.id, expected: p.en, got: r.heard, meaning: p.vi, pass: false, typed: !!r.typed });
          if (logged) explain(shortCard(Object.assign({}, logged, { got: r.heard || "", via: r.typed ? "typed" : r.heard ? "heard" : null })));
        },
        onFail: reveal,
        onDone: () => { i++; i < items.length ? show() : soundFocus(body, ctx); },
      });
    }
    show();
  },
};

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
        box.innerHTML = heardBox(r) + '<p class="feedback good" lang="vi">' + biVi(copy("passEn", "I can hear the ending."), copy("passVi", "Nghe rõ âm cuối rồi!")) + "</p>";
        bar.innerHTML = button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "sf-next", viFirst: true });
        bar.querySelector("#sf-next").onclick = () => { i++; show(); };
      },
    });
  }
  show();
}
