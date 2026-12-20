// Listen-first dialogue: 1) hear the whole scene with the English masked, 2) one meaning question (no score, no fail),
// 3) read & hear: the lines are revealed one by one as the conversation replays.
// Beginner track (packs with `words`, B-1): the scene is first heard and read exchange by exchange (hear with the English
// hidden, then reveal line by line with tappable target words), then heard whole once more before the same gist question.
// This module also holds the Words First step and the Study Script page (they share the tappable-word helpers).
import { esc, bi, biVi, button, shuffle, listenRow } from "../../ui/dom.js";
import { speak, stop, canHear } from "../../speech/tts.js";
import { characterSVG, getCharacter } from "../../ui/characters.js";
import { gistFor } from "../gist.js";
import { manifestReady } from "../../speech/audio.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";
import { playTing, unlockTing } from "../../ui/sfx.js";

const lineRef = (pack, i) => ({ pack: pack.id, ref: "d-" + i });
const smooth = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const pause = ms => new Promise(r => setTimeout(r, ms));
const YOU_ART = '<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="46" r="24" fill="var(--sky)"/><path d="M18 120 C22 82 98 82 102 120 Z" fill="var(--sky)"/></svg>';

// ---- Target words (pack `words`): data only; the engine never names a word ----
export const wordsOf = pack => (pack && Array.isArray(pack.words) ? pack.words : []).filter(w => w && w.word);
export const wordId = w => String(typeof w === "string" ? w : w.word).trim().toLowerCase();
export const wordLine = (pack, w) => ({ pack: pack.id, ref: "w-" + wordId(w) });
// "COFFee": the UPPERCASE run is the stressed syllable, marked; letters keep the word's own case ("SATurday" → Saturday).
export function stressHTML(w) {
  const s = String(w.stress || w.word), word = String(w.word || "");
  const shown = word.toLowerCase() === s.toLowerCase() ? word : s.toLowerCase();
  let at = 0;
  return '<span class="stress-word" lang="en">' + s.replace(/[A-Z]+|[^A-Z]+/g, part => {
    const txt = esc(shown.slice(at, at += part.length));
    return /[A-Z]/.test(part) ? '<b class="stress">' + txt + "</b>" : txt;
  }) + "</span>";
}
const reEsc = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A line's English with every target word as a tappable button (whole words, any case).
export function markWords(text, words) {
  const t = String(text || "");
  if (!words.length) return esc(t);
  const re = new RegExp("(^|[^A-Za-z])(" + words.map(w => reEsc(String(w.word).trim())).join("|") + ")(?![A-Za-z])", "gi");
  let out = "", last = 0, m;
  while ((m = re.exec(t))) {
    const at = m.index + m[1].length;
    out += esc(t.slice(last, at)) + '<button type="button" class="tw" data-w="' + esc(m[2].toLowerCase()) + '" aria-expanded="false">' + esc(m[2]) + "</button>";
    last = at + m[2].length;
  }
  return out + esc(t.slice(last));
}
// Tap a target word: hear it (recording, else system voice) and see its meaning and stress in a small popover.
export function wireWords(el, pack) {
  const byId = new Map(wordsOf(pack).map(w => [wordId(w), w]));
  el.addEventListener("click", e => {
    const b = e.target.closest(".tw");
    if (!b || !el.contains(b)) return;
    e.stopPropagation(); // not a line tap, not the global listen / show-Vietnamese handlers
    const w = byId.get(b.dataset.w);
    if (!w) return;
    speak(w.word, { line: wordLine(pack, w) });
    if (b.classList.contains("ss-word")) return; // the word list already shows meaning and stress
    const open = b.getAttribute("aria-expanded") === "true";
    el.querySelectorAll(".tw-pop").forEach(p => p.remove());
    el.querySelectorAll('.tw[aria-expanded="true"]').forEach(x => x.setAttribute("aria-expanded", "false"));
    if (open) return;
    b.setAttribute("aria-expanded", "true");
    const pop = document.createElement("span");
    pop.className = "tw-pop";
    pop.setAttribute("role", "status");
    pop.dataset.w = b.dataset.w;
    pop.innerHTML = (w.picture ? '<span class="tw-pic" aria-hidden="true">' + esc(w.picture) + "</span>" : "") + stressHTML(w) +
      '<span class="tw-vi" lang="vi">' + esc(w.vi) + "</span>";
    (b.closest(".bubble") || b.parentNode).appendChild(pop);
  }, true);
}

// Exchanges: consecutive lines up to a speaker-pair boundary (a new exchange starts when the exchange's first speaker
// speaks again after the other one has answered). A strictly alternating dialogue becomes pairs of lines.
export function exchangesOf(lines) {
  const out = [];
  lines.forEach((l, i) => {
    const cur = out[out.length - 1];
    if (!cur || (l.speaker === lines[cur[0]].speaker && cur.some(j => lines[j].speaker !== l.speaker))) out.push([i]);
    else cur.push(i);
  });
  return out;
}
const whoLabel = (pack, char, l) => l.speaker === "you"
  ? esc(pack.roles.you.en) + " · " + esc(pack.roles.you.vi) + ' <span class="mine-tag" lang="vi">Câu của bạn</span>'
  : (char ? esc(char.name) + " · " : "") + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi);
// A readable line: English (target words tappable), Vietnamese under it; tap the line (or its speaker button) to hear it.
const lineHTML = (pack, char, words, l, i, hidden) =>
  '<div class="bubble ' + l.speaker + (l.speaker === "you" ? " mine" : "") + ' vi-open wline" data-i="' + i + '"' + (hidden ? " hidden" : "") + ">" +
    '<span class="who">' + whoLabel(pack, char, l) + "</span>" +
    '<span class="line" lang="en">' + markWords(l.en, words) + '</span><span class="vi" lang="vi">' + esc(l.vi) + "</span>" +
    '<button type="button" class="wl-play" aria-label="Hear this line / Nghe câu này">🔊</button></div>';

export default {
  title: { en: "Hear the conversation", vi: "Nghe hội thoại" },
  render(body, ctx) {
    const { pack } = ctx;
    const d = pack.dialogue, lines = d.lines;
    const char = getCharacter(d.character);
    const voiceOf = l => l.speaker === "other" && d.character ? d.character : l.speaker;
    const gist = gistFor(pack);
    const words = wordsOf(pack), exchanges = words.length ? exchangesOf(lines) : [];
    const beginner = exchanges.length > 0;
    // Progress: on the beginner track each exchange is one part and the whole-dialogue pass + gist is the last one.
    const sub = (done, total) => (beginner ? ctx.sub(exchanges.length + done / total, exchanges.length + 1) : ctx.sub(done, total));
    let token = 0, rate = 1;
    ctx.setCleanup(() => { token++; stop(); });
    const say = (i, r = rate) => speak(lines[i].en, { rate: r, who: voiceOf(lines[i]), line: lineRef(pack, i) });
    const label = who => who === "other" ? (char ? esc(char.name) + " · " : "") + esc(pack.roles.other.vi) : "Bạn · " + esc(pack.roles.you.vi);

    const stageHTML = () => '<div class="ls-stage" id="dlg-stage">' +
      ["other", "you"].map(who => '<div class="ls-person" data-who="' + who + '">' +
        '<div class="ls-art">' + (who === "other" && char ? characterSVG(d.character, "greeting") : YOU_ART) + "</div>" +
        '<span class="speaking" aria-hidden="true"><i></i><i></i><i></i></span>' +
        '<span class="ls-name" lang="vi">' + label(who) + "</span></div>").join("") +
      "</div>";

    // ---- 0. BEGINNER: exchange by exchange — hear (English hidden), then reveal line by line with tappable words ----
    let k = Math.min(Math.max(0, ctx.initialSub || 0), Math.max(0, exchanges.length - 1));
    async function playEx(r, onLine) {
      const t = ++token;
      rate = r;
      for (const i of exchanges[k]) {
        if (t !== token) return false;
        onLine(i);
        // A line that fails to play never traps the learner: the chunk carries on and its words still appear.
        try { await say(i, r); } catch (e) { /* reveal anyway */ }
        await pause(300);
      }
      return t === token;
    }
    const exHead = () => '<p class="counter dx-count" lang="vi">' + biVi("Part " + (k + 1) + " of " + exchanges.length, "Đoạn " + (k + 1) + " / " + exchanges.length) + "</p>";
    function exHear() {
      ctx.sub(k, exchanges.length + 1);
      ctx.saveSub && ctx.saveSub(k);
      body.innerHTML =
        '<div class="listen-first dx" data-phase="chunk-hear" data-ex="' + k + '">' + exHead() +
          '<p class="gist-line" lang="vi">' + esc(d.title.vi) + "</p>" + stageHTML() +
          '<p class="ls-status" id="dlg-status" aria-live="polite">' + biVi("Listen first. The words appear when it ends.", "Nghe trước. Chữ sẽ hiện ra khi nghe xong.") + "</p>" +
          '<div class="action-bar" id="dx-bar">' +
            button({ en: "Play again", vi: "Nghe lại", icon: "🔁", kind: "secondary", id: "dx-replay", viFirst: true }) +
            '<button class="link ls-slow" id="dx-slow">🐢 ' + biVi("Slower (0.75×)", "Nghe chậm (0.75×)") + "</button>" +
          "</div>" +
        "</div>";
      const stage = body.querySelector("#dlg-stage");
      // Ears only while it plays; when the chunk ends (played or failed) its script appears by itself — no extra tap.
      const play = async r => {
        const ok = await playEx(r, i => { stage.dataset.speaking = lines[i].speaker; });
        if (ok) { stage.dataset.speaking = ""; exReveal(); }
      };
      body.querySelector("#dx-replay").onclick = () => { stop(); play(1); };
      body.querySelector("#dx-slow").onclick = () => { stop(); play(0.75); };
      play(1);
    }
    // The chunk's script (EN + VI) after its first listen: everything visible, replays keep it visible.
    function exReveal() {
      ctx.sub(k + 0.5, exchanges.length + 1);
      body.innerHTML =
        '<div class="listen-first dx" data-phase="chunk-reveal" data-ex="' + k + '">' + exHead() +
          '<p class="muted" lang="vi">' + biVi("Tap a bold word to hear it. Tap a line to hear it again.", "Chạm vào từ in đậm để nghe. Chạm vào câu để nghe lại.") + "</p>" +
          '<div class="chat">' + exchanges[k].map(i => lineHTML(pack, char, words, lines[i], i, true)).join("") + "</div>" +
          '<div class="action-bar" id="dx-bar">' +
            button({ en: "Listen again with the words", vi: "Nghe lại", icon: "🔁", kind: "secondary", id: "dx-again", viFirst: true, attrs: "hidden" }) +
            button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "dx-next", viFirst: true, attrs: "hidden" }) +
          "</div>" +
        "</div>";
      wireWords(body.querySelector(".chat"), pack);
      const bubbles = [...body.querySelectorAll(".wline")];
      const at = i => bubbles.find(b => +b.dataset.i === i);
      const mark = i => bubbles.forEach(b => b.classList.toggle("active", +b.dataset.i === i));
      const done = () => {
        bubbles.forEach(b => { b.hidden = false; });
        mark(-1);
        body.querySelector("#dx-next").hidden = false;
        body.querySelector("#dx-again").hidden = false;
      };
      const read = async () => {
        const ok = await playEx(rate, i => { const b = at(i); b.hidden = false; mark(i); b.scrollIntoView({ block: "nearest", behavior: smooth() }); });
        if (ok) done();
      };
      bubbles.forEach(b => b.onclick = async e => {
        e.stopPropagation();
        const i = +b.dataset.i, t = ++token;
        stop(); done(); mark(i);
        await say(i);
        if (t === token) mark(-1);
      });
      body.querySelector("#dx-again").onclick = () => { stop(); read(); };
      body.querySelector("#dx-next").onclick = () => {
        token++; stop();
        k++;
        if (k < exchanges.length) exHear(); else listenFirst();
      };
      done();
    }

    // ---- 1. HEAR THE SCENE: no English text anywhere in the DOM ----
    function listenFirst() {
      body.innerHTML =
        '<div class="listen-first" data-phase="hear">' +
          '<p class="gist-line" id="dlg-situation" lang="vi">' + esc(d.title.vi) + "</p>" +
          stageHTML() +
          '<div class="ls-dots" aria-hidden="true">' + lines.map(l => '<i class="' + l.speaker + '"></i>').join("") + "</div>" +
          '<p class="ls-status" id="dlg-status" aria-live="polite"></p>' +
          '<div id="dlg-gist"></div>' +
          '<div class="action-bar" id="dlg-bar">' +
            button({ en: "Play again", vi: "Nghe lại", icon: "🔁", kind: "primary play-big", id: "dlg-replay", viFirst: true }) +
            '<button class="link ls-slow" id="dlg-slow">🐢 ' + biVi("Slower (0.75×)", "Nghe chậm (0.75×)") + "</button>" +
          "</div>" +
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
        const bar = body.querySelector("#dlg-bar");
        bar.insertAdjacentHTML("beforeend", button({ en: "Read the conversation", vi: "Đọc đoạn hội thoại", icon: "📖", kind: "primary", id: "dlg-read", viFirst: true }));
        bar.querySelector("#dlg-read").onclick = () => reveal(true);
      }

      // ---- 2. ONE GIST QUESTION: a wrong pick replays the mapped line; she picks again ----
      function askGist() {
        if (!gist) return reveal();
        root.dataset.phase = "gist";
        sub(1, 3);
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
          unlockTing();
          if (+b.dataset.k === gist.answer) {
            playTing();
            token++; stop(); speaking(-1);
            box.querySelectorAll(".gist-opt").forEach(x => { x.disabled = true; });
            b.classList.add("correct");
            replay.hidden = true;
            body.querySelector("#dlg-slow").hidden = true;
            after.innerHTML = '<p class="feedback good">' + biVi("Yes! You understood.", "Đúng rồi! Bạn đã nghe hiểu.") + "</p>";
            const bar = body.querySelector("#dlg-bar");
            bar.insertAdjacentHTML("beforeend", beginner // every line was already read exchange by exchange
              ? button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "dlg-next", viFirst: true })
              : button({ en: "Read & hear", vi: "Xem chữ và nghe lại", icon: "📖", kind: "primary", id: "dlg-reveal", viFirst: true }));
            if (beginner) bar.querySelector("#dlg-next").onclick = () => ctx.next();
            else bar.querySelector("#dlg-reveal").onclick = () => reveal();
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
        sub(2, 3);
        body.innerHTML =
          '<div class="listen-first" data-phase="reveal">' +
            '<p class="muted">' + (silent ? bi("Read the conversation.", "Đọc đoạn hội thoại.") : bi("Read and listen. Tap a line to hear it again.", "Đọc và nghe. Chạm vào một câu để nghe lại.")) + "</p>" +
            '<div class="seg small rate-seg" id="dlg-rate" role="radiogroup"' + (silent ? " hidden" : "") + '>' + [[1, "▶ 1×"], [0.75, "🐢 0.75×"]].map(([r, t]) =>
              '<button class="seg-opt' + (r === rate ? " on" : "") + '" role="radio" aria-checked="' + (r === rate) + '" data-r="' + r + '">' + t + "</button>").join("") + "</div>" +
            '<div class="chat">' + lines.map((l, i) =>
              "<" + (silent ? 'div class="bubble read vi-open ' : 'button class="bubble ') + l.speaker + (l.speaker === "you" ? " mine" : "") + '" data-i="' + i + '" hidden>' +
                '<span class="who">' + (l.speaker === "you" ? esc(pack.roles.you.en) + " · " + esc(pack.roles.you.vi) + ' <span class="mine-tag" lang="vi">Câu của bạn</span>'
                  : (char ? esc(char.name) + " · " : "") + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi)) + "</span>" +
                '<span class="line">' + (silent ? markWords(l.en, words) : esc(l.en)) + '</span><span class="vi">' + esc(l.vi) + "</span></" + (silent ? "div>" : "button>")).join("") + "</div>" +
            '<div class="action-bar" id="dlg-bar">' +
              button({ en: "Play it all again", vi: "Nghe lại cả đoạn", icon: "🔁", kind: "secondary", id: "dlg-all", attrs: "hidden" }) +
              button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "dlg-next", attrs: "hidden" }) +
            "</div>" +
          "</div>";
        if (silent && words.length) wireWords(body.querySelector(".chat"), pack);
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

      sub(0, 3);
      hearAll(1);
    }

    // No recording and no voice: skip the exchanges (nothing to hear); the listen-first step says so and leads to reading.
    if (beginner) {
      const initToken = token;
      canHear(lines.map((_, i) => lineRef(pack, i))).then(ok => {
        if (initToken !== token) return;
        ok ? exHear() : listenFirst();
      });
    } else listenFirst();
  },
};


// ---- Step 0.5, beginner track: WORDS FIRST — one target word per screen, before the dialogue ----
// Picture, the word's audio (recording, else system voice; slow replay), the written word with its stressed syllable,
// the Vietnamese meaning, then "Nói theo" (keyword check with the usual never-blocking fallback). "Đã biết" skips it.
export const wordsFirst = {
  title: { en: "Words first", vi: "Học từ trước" },
  render(body, ctx) {
    const { pack } = ctx;
    const words = wordsOf(pack).slice(0, 8);
    let i = Math.min(Math.max(0, ctx.initialSub || 0), Math.max(0, words.length - 1)), widget = null;
    ctx.setCleanup(() => { if (widget) widget.destroy(); stop(); });
    function show() {
      stop();
      if (widget) { widget.destroy(); widget = null; }
      if (i >= words.length) return ctx.next();
      ctx.sub(i, words.length);
      ctx.saveSub && ctx.saveSub(i);
      const w = words[i], line = wordLine(pack, w);
      const sf = pack.soundFocus || null;
      const sfEnd = sf && sf.endings ? (sf.endings[w.word] || sf.endings[wordId(w)] || "") : "";
      let firstFailHelped = false;
      body.innerHTML = '<div class="words-first" data-word="' + esc(wordId(w)) + '">' +
        '<div class="wf-dots" role="img" aria-label="' + (i + 1) + " / " + words.length + '">' +
          words.map((_, j) => '<i class="' + (j < i ? "done" : j === i ? "on" : "") + '"></i>').join("") + "</div>" +
        (w.picture ? '<div class="wf-pic" aria-hidden="true">' + esc(w.picture) + "</div>" : "") +
        '<p class="wf-word">' + stressHTML(w) + "</p>" +
        '<p class="wf-vi" lang="vi">' + esc(w.vi) + "</p>" +
        listenRow(w.word, "you", { line }) +
        '<h2 class="wf-say" lang="vi">' + biVi("Say it after me", "Nói theo") + "</h2>" +
        '<div id="wf-hint" class="card wf-hint" role="status" hidden></div>' +
        '<div id="wf-box"></div>' +
        (pack.stage === "A" ? "" : '<button class="link wf-known" id="wf-known">' + biVi("I know this word", "Đã biết") + "</button>") +
        '<div class="action-bar" id="wf-bar"></div></div>';
      const showSingleWordHelp = () => {
        if (firstFailHelped) return;
        firstFailHelped = true;
        const hintEl = body.querySelector("#wf-hint");
        if (hintEl) {
          hintEl.innerHTML = sfEnd
            ? biVi("🐢 Slow replay (0.75×) — hold the ending sound “-" + sfEnd + "” in " + w.word + ".",
              "🐢 Nghe chậm (0.75×) — giữ rõ âm cuối “-" + sfEnd + "” trong từ " + w.word + ".")
            : biVi("🐢 Slow replay (0.75×) — stress the bold part: " + (w.stress || w.word) + ".",
              "🐢 Nghe chậm (0.75×) — nhấn mạnh phần in đậm: " + (w.stress || w.word) + ".");
          hintEl.hidden = false;
        }
        speak(w.word, { line, rate: 0.75 });
      };
      speak(w.word, { line });
      const wfEl = body.querySelector(".words-first");
      widget = mountSpeakCheck(body.querySelector("#wf-box"), {
        phrases: [{ en: w.word, keywords: [w.word] }], line, bar: body.querySelector("#wf-bar"),
        exact: !!(pack.stage === "A" && sfEnd),
        autoAdvanceMs: 1200,
        onResult: st => {
          if (!wfEl) return;
          if (st) wfEl.dataset.result = st; else delete wfEl.dataset.result;
        },
        onAttempt: r => { if (r && !r.pass && !r.self) showSingleWordHelp(); },
        onFail: code => { if (code && code !== "unsupported") showSingleWordHelp(); },
        onDone: () => { i++; show(); },
      });
      wfEl.querySelectorAll("[data-say]").forEach(b => b.addEventListener("click", () => {
        if (widget && widget.cancelAutoAdvance) widget.cancelAutoAdvance();
      }));
      const knownBtn = body.querySelector("#wf-known");
      if (knownBtn) knownBtn.onclick = () => { ctx.markWord && ctx.markWord(wordId(w)); i++; show(); };
    }
    show();
  },
};

// ---- Study Script: the whole dialogue to read and hear again; no score, no gate ----
export function renderStudyScript(root, pack) {
  const d = pack.dialogue, lines = d.lines, words = wordsOf(pack), char = getCharacter(d.character);
  const voiceOf = l => (l.speaker === "other" && d.character ? d.character : l.speaker);
  const say = (i, rate = 1) => speak(lines[i].en, { rate, who: voiceOf(lines[i]), line: lineRef(pack, i) });
  let token = 0;
  root.innerHTML = '<div class="screen study-script" id="study-script">' +
    '<h1><span aria-hidden="true">📖</span> ' + biVi("Study script", "Đọc lại bài") + "</h1>" +
    '<p class="ss-title">' + biVi(d.title.en || "", d.title.vi || "") + "</p>" +
    button({ en: "Play all", vi: "Nghe cả bài", icon: "▶", kind: "primary", id: "ss-play", viFirst: true }) +
    '<div class="chat ss-chat">' + lines.map((l, i) => lineHTML(pack, char, words, l, i, false)).join("") + "</div>" +
    (words.length ? '<h2 class="section-h">' + biVi("Lesson words", "Từ của bài") + "</h2>" +
      '<div class="ss-words">' + words.map(w => '<button type="button" class="tw ss-word" data-w="' + esc(wordId(w)) + '">' +
        (w.picture ? '<span class="tw-pic" aria-hidden="true">' + esc(w.picture) + "</span>" : "") + stressHTML(w) +
        '<span class="tw-vi" lang="vi">' + esc(w.vi) + "</span></button>").join("") + "</div>" : "") +
    "</div>";
  const page = root.querySelector("#study-script"), play = page.querySelector("#ss-play");
  const bubbles = [...page.querySelectorAll(".wline")];
  const alive = () => root.contains(page);
  const mark = i => bubbles.forEach(b => b.classList.toggle("active", +b.dataset.i === i));
  const label = on => { if (on) play.dataset.on = "1"; else delete play.dataset.on; play.querySelector(".btn-txt").innerHTML = on ? biVi("Stop", "Dừng") : biVi("Play all", "Nghe cả bài"); play.querySelector(".btn-ico").textContent = on ? "⏹" : "▶"; };
  wireWords(page, pack);
  bubbles.forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const i = +b.dataset.i, t = ++token;
    stop(); label(false); mark(i);
    await say(i);
    if (t === token && alive()) mark(-1);
  });
  play.onclick = async () => {
    const t = ++token;
    stop();
    if (play.dataset.on) { label(false); mark(-1); return; }
    label(true);
    for (let i = 0; i < lines.length; i++) {
      if (t !== token || !alive()) return;
      mark(i);
      bubbles[i].scrollIntoView({ block: "nearest", behavior: smooth() });
      await say(i);
      await pause(350);
    }
    if (t === token && alive()) { label(false); mark(-1); }
  };
  return { destroy() { token++; stop(); } };
}
