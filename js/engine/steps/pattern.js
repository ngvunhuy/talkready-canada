// Stage A Pattern Card step: one EN+VI grammar/phrase pattern + modelled listen-repeat examples (never free production).
import { speak, stop } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import { esc, bi, biVi, listenRow } from "../../ui/dom.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";
import { isSimple } from "../../admin-config.js";

function patternHTML(text) {
  return esc(text || "").replace(/___+/g, '<span class="pat-slot">___</span>');
}

export default {
  title: { en: "Pattern card", vi: "Mẫu câu" },
  render(body, ctx) {
    const { pack } = ctx;
    const pc = pack.patternCard;
    const examples = (pc && pc.examplePhrases && pc.examplePhrases.length) ? pc.examplePhrases : pack.chunkPhrases.slice(0, 3);
    if (!pc || !examples.length) return ctx.next();
    let i = Math.min(Math.max(0, ctx.initialSub || 0), Math.max(0, examples.length - 1)), widget = null;
    ctx.setCleanup(() => { if (widget) widget.destroy(); stop(); });
    const b = isSimple() ? biVi : bi;

    function show() {
      stop();
      if (widget) { widget.destroy(); widget = null; }
      if (i >= examples.length) return ctx.next();
      ctx.sub(i, examples.length);
      ctx.saveSub && ctx.saveSub(i);
      const ex = examples[i], line = phraseLine(pack, ex);
      body.innerHTML = '<div class="pattern-step" id="pattern-step" data-example="' + i + '">' +
        '<div class="wf-dots" role="img" aria-label="' + (i + 1) + " / " + examples.length + '">' +
          examples.map((_, j) => '<i class="' + (j < i ? "done" : j === i ? "on" : "") + '"></i>').join("") + "</div>" +
        '<div class="card pattern-card" id="pattern-card">' +
          '<div class="label">🧩 ' + b("Today's pattern", "Mẫu câu hôm nay") + "</div>" +
          '<p class="pat-en">' + patternHTML(pc.pattern.en) + "</p>" +
          '<p class="pat-vi" lang="vi">' + esc(pc.pattern.vi) + "</p>" +
          (pc.tip ? '<p class="pat-tip tiny muted">' + b(pc.tip.en, pc.tip.vi) + "</p>" : "") +
        "</div>" +
        '<div class="card pat-ex">' +
          '<div class="en">' + esc(ex.en) + '</div><div class="vi" lang="vi">' + esc(ex.vi) + "</div>" +
          listenRow(ex.en, "you", { line }) +
        "</div>" +
        '<div id="pat-box"></div>' +
        '<div class="action-bar" id="pat-bar"></div></div>';
      speak(ex.en, { line });
      const stepEl = body.querySelector("#pattern-step");
      widget = mountSpeakCheck(body.querySelector("#pat-box"), {
        phrases: [ex], line, bar: body.querySelector("#pat-bar"),
        requireAll: true,
        autoAdvanceMs: 1200,
        onResult: st => {
          if (!stepEl) return;
          if (st) stepEl.dataset.result = st; else delete stepEl.dataset.result;
        },
        onDone: () => { i++; show(); },
      });
      stepEl.querySelectorAll("[data-say]").forEach(btn => btn.addEventListener("click", () => {
        if (widget && widget.cancelAutoAdvance) widget.cancelAutoAdvance();
      }));
    }
    show();
  },
};
