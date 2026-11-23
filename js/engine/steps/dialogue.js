// Listen-first dialogue: 1) hear the whole scene with the English masked, 2) one meaning question (no score, no fail),
// 3) read & hear: the lines are revealed one by one as the conversation replays.
import { esc, bi, biVi, button, shuffle } from "../../ui/dom.js";
import { speak, stop, canHear } from "../../speech/tts.js";
import { characterSVG, getCharacter } from "../../ui/characters.js";
import { gistFor } from "../gist.js";
import { manifestReady } from "../../speech/audio.js";

const lineRef = (pack, i) => ({ pack: pack.id, ref: "d-" + i });
const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const pause = ms => new Promise(r => setTimeout(r, ms));
const YOU_ART = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="46" r="24" fill="var(--sky)"/><path d="M18 120 C22 82 98 82 102 120 Z" fill="var(--sky)"/></svg>';

export default {
  title: { en: "Hear the conversation", vi: "Nghe hội thoại" },
  render(body, ctx) {
    const { pack } = ctx;
    const d = pack.dialogue, lines = d.lines;
    const char = getCharacter(d.character);
    const voiceOf = l => l.speaker === "other" && d.character ? d.character : l.speaker;
    const gist = gistFor(pack);
    let token = 0, rate = 1;
    ctx.setCleanup(() => { token++; stop(); });
    const say = (i, r = rate) => speak(lines[i].en, { rate: r, who: voiceOf(lines[i]), line: lineRef(pack, i) });
    const label = who => who === "other" ? (char ? esc(char.name) + " · " : "") + esc(pack.roles.other.vi) : "Bạn · " + esc(pack.roles.you.vi);

    // ---- 1. HEAR THE SCENE: no English text anywhere in the DOM ----
    body.innerHTML =
      '<div class="listen-first" data-phase="hear">' +
        '<p class="gist-line" id="dlg-situation" lang="vi">' + esc(d.title.vi) + "</p>" +
        '<div class="ls-stage" id="dlg-stage">' +
          ["other", "you"].map(who => '<div class="ls-person" data-who="' + who + '">' +
            '<div class="ls-art">' + (who === "other" && char ? characterSVG(d.character, "greeting") : YOU_ART) + "</div>" +
            '<span class="speaking" aria-hidden="true"><i></i><i></i><i></i></span>' +
            '<span class="ls-name" lang="vi">' + label(who) + "</span></div>").join("") +
        "</div>" +
        '<div class="ls-dots" aria-hidden="true">' + lines.map(l => '<i class="' + l.speaker + '"></i>').join("") + "</div>" +
        '<p class="ls-status" id="dlg-status" aria-live="polite"></p>' +
        '<div id="dlg-gist"></div>' +
        button({ en: "Play again", vi: "Nghe lại", icon: "🔁", kind: "primary play-big", id: "dlg-replay", viFirst: true }) +
        '<button class="link ls-slow" id="dlg-slow">🐢 ' + biVi("Slower (0.75×)", "Nghe chậm (0.75×)") + "</button>" +
      "</div>";
    const root = body.querySelector(".listen-first");
    const stage = body.querySelector("#dlg-stage");
    const dots = body.querySelectorAll(".ls-dots i");
    const status = body.querySelector("#dlg-status");
    const replay = body.querySelector("#dlg-replay");
    const speaking = i => {
      stage.dataset.speaking = i < 0 ? "" : lines[i].speaker;
      root.dataset.line = i < 0 ? "" : String(i);
      dots.forEach((e, j) => e.classList.toggle("on", j === i));
    };
    const statusVi = (en, vi) => { status.innerHTML = biVi(en, vi); };

    async function hearAll(r) {
      const t = ++token;
      rate = r;
      if (!manifestReady()) statusVi("Loading the audio…", "Đang tải âm thanh…");
      if (!(await canHear(lines.map((_, i) => lineRef(pack, i))))) { if (t === token) noAudio(); return; }
      if (t !== token) return;
      statusVi("Listening…", "Đang nghe…");
      for (let i = 0; i < lines.length; i++) {
        if (t !== token) return;
        speaking(i);
        await say(i, r);
        await pause(350);
      }
      if (t !== token) return;
      speaking(-1);
      statusVi("", "");
      if (root.dataset.phase === "hear") askGist();
    }
    async function hearLine(i) {
      const t = ++token;
      speaking(i);
      await say(i);
      if (t === token) speaking(-1);
    }
    replay.onclick = () => hearAll(1);
    body.querySelector("#dlg-slow").onclick = () => hearAll(0.75);

    // Nothing on this device can play the lines: say so once and go straight to reading, never a quiz on silence.
    function noAudio() {
      root.dataset.phase = "noaudio";
      speaking(-1);
      replay.hidden = true;
      body.querySelector("#dlg-slow").hidden = true;
      statusVi("No audio on this device — you can read the conversation instead.", "Không phát được âm thanh trên thiết bị này — bạn có thể đọc lại đoạn hội thoại.");
      const box = body.querySelector("#dlg-gist");
      box.innerHTML = button({ en: "Read the conversation", vi: "Đọc đoạn hội thoại", icon: "📖", kind: "primary sticky", id: "dlg-read", viFirst: true });
      box.querySelector("#dlg-read").onclick = () => reveal(true);
    }

    // ---- 2. ONE GIST QUESTION: a wrong pick replays the mapped line; she picks again ----
    function askGist() {
      if (!gist) return reveal();
      root.dataset.phase = "gist";
      ctx.sub(1, 3);
      replay.className = "btn secondary play-big";
      const order = shuffle(gist.options.map((_, k) => k));
      const box = body.querySelector("#dlg-gist");
      box.innerHTML =
        '<h2 class="gist-q" lang="vi">' + esc(gist.question.vi) + "</h2>" +
        '<div class="options gist-options">' + order.map(k => {
          const o = gist.options[k];
          return '<button class="option gist-opt" data-k="' + k + '">' +
            (o.icon ? '<span class="gist-ico" aria-hidden="true">' + esc(o.icon) + "</span>" : "") +
            '<span lang="vi">' + esc(o.vi) + "</span></button>";
        }).join("") + "</div>" +
        '<div id="dlg-gist-after" aria-live="polite"></div>';
      const after = box.querySelector("#dlg-gist-after");
      box.querySelectorAll(".gist-opt").forEach(b => b.onclick = () => {
        if (+b.dataset.k === gist.answer) {
          token++; stop(); speaking(-1);
          box.querySelectorAll(".gist-opt").forEach(x => { x.disabled = true; });
          b.classList.add("correct");
          replay.hidden = true;
          body.querySelector("#dlg-slow").hidden = true;
          after.innerHTML = '<p class="feedback good">' + biVi("Yes! You understood.", "Đúng rồi! Bạn đã nghe hiểu.") + "</p>" +
            button({ en: "Read & hear", vi: "Xem chữ và nghe lại", icon: "📖", kind: "primary sticky", id: "dlg-reveal", viFirst: true });
          after.querySelector("#dlg-reveal").onclick = () => reveal();
          return;
        }
        b.classList.add("tried");
        b.disabled = true;
        after.innerHTML = '<p class="feedback try">' + biVi("Listen to this part again, then choose.", "Nghe lại đoạn này rồi chọn nhé.") + "</p>";
        hearLine(gist.line);
      });
      box.querySelector(".gist-q").scrollIntoView({ block: "nearest", behavior: smooth() });
    }

    // ---- 3. READ & HEAR: each line appears as it plays; her lines are marked; tap a line to hear it ----
    function reveal(silent = false) {
      token++; stop();
      ctx.sub(2, 3);
      body.innerHTML =
        '<div class="listen-first" data-phase="reveal">' +
          '<p class="muted">' + (silent ? bi("Read the conversation.", "Đọc đoạn hội thoại.") : bi("Read and listen. Tap a line to hear it again.", "Đọc và nghe. Chạm vào một câu để nghe lại.")) + "</p>" +
          '<div class="seg small rate-seg" id="dlg-rate" role="radiogroup"' + (silent ? " hidden" : "") + '>' + [[1, "▶ 1×"], [0.75, "🐢 0.75×"]].map(([r, t]) =>
            '<button class="seg-opt' + (r === rate ? " on" : "") + '" role="radio" aria-checked="' + (r === rate) + '" data-r="' + r + '">' + t + "</button>").join("") + "</div>" +
          '<div class="chat">' + lines.map((l, i) =>
            "<" + (silent ? 'div class="bubble read vi-open ' : 'button class="bubble ') + l.speaker + (l.speaker === "you" ? " mine" : "") + '" data-i="' + i + '" hidden>' +
              '<span class="who">' + (l.speaker === "you" ? esc(pack.roles.you.en) + " · " + esc(pack.roles.you.vi) + ' <span class="mine-tag" lang="vi">Câu của bạn</span>'
                : (char ? esc(char.name) + " · " : "") + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi)) + "</span>" +
              '<span class="line">' + esc(l.en) + '</span><span class="vi">' + esc(l.vi) + "</span></" + (silent ? "div>" : "button>")).join("") + "</div>" +
          button({ en: "Play it all again", vi: "Nghe lại cả đoạn", icon: "🔁", kind: "secondary", id: "dlg-all", attrs: "hidden" }) +
          button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "dlg-next", attrs: "hidden" }) +
        "</div>";
      const bubbles = body.querySelectorAll(".bubble");
      const mark = i => bubbles.forEach((b, j) => b.classList.toggle("active", j === i));
      const done = () => {
        bubbles.forEach(b => { b.hidden = false; });
        mark(-1);
        body.querySelector("#dlg-all").hidden = silent;
        body.querySelector("#dlg-next").hidden = false;
      };
      async function readAll() {
        const t = ++token;
        for (let i = 0; i < lines.length; i++) {
          if (t !== token) return;
          bubbles[i].hidden = false;
          mark(i);
          bubbles[i].scrollIntoView({ block: "nearest", behavior: smooth() });
          await say(i);
          await pause(350);
        }
        if (t === token) done();
      }
      if (!silent) bubbles.forEach(b => b.onclick = async () => {
        const i = +b.dataset.i, t = ++token;
        stop(); done(); mark(i);
        await say(i);
        if (t === token) mark(-1);
      });
      body.querySelectorAll("#dlg-rate .seg-opt").forEach(b => b.onclick = () => {
        rate = +b.dataset.r;
        body.querySelectorAll("#dlg-rate .seg-opt").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); });
      });
      body.querySelector("#dlg-all").onclick = () => { stop(); bubbles.forEach(b => { b.hidden = true; }); readAll(); };
      body.querySelector("#dlg-next").onclick = () => ctx.next();
      silent ? done() : readAll();
    }

    ctx.sub(0, 3);
    hearAll(1);
  },
};
