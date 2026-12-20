import { esc, bi, biVi, button, shuffle } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";
import { resolve } from "../../content-loader.js";
import { isSimple } from "../../admin-config.js";
import { playTing, unlockTing } from "../../ui/sfx.js";

// Hear a phrase, pick an answer. Options are rendered strictly by the item's kind (pack `listenPick`):
// meaning = pictures / Vietnamese only, never English; discrimination = two English lines from this pack's dialogue.
// A pack without `listenPick` uses its chunks as meaning items; an item without a valid kind is a meaning item.
const dialogueEn = pack => new Set(pack.dialogue.lines.map(l => l.en));

export function listenItems(pack) {
  const raw = Array.isArray(pack.listenPick) && pack.listenPick.length ? pack.listenPick : pack.chunks.map(c => ({ phrase: c }));
  const heard = dialogueEn(pack);
  return raw.map(it => {
    const target = resolve(pack, it && typeof it === "object" && !Array.isArray(it) && it.phrase != null ? it.phrase : it);
    if (!target || !target.en) return null;
    if (it.kind === "discrimination") {
      const opts = (it.options || []).map(r => resolve(pack, r)).filter(o => o && o.en);
      const ok = opts.length === 2 && opts[0].en !== opts[1].en && opts.some(o => o.en === target.en) && opts.every(o => heard.has(o.en));
      if (ok) return { kind: "discrimination", target, options: opts };
    }
    const own = Array.isArray(it.options) && it.kind !== "discrimination" && Number.isInteger(it.answer) && it.options[it.answer] &&
      it.options.every(o => o && typeof o === "object" && !o.en && !o.phrase && (o.vi || o.icon)) ? it.options : null;
    return { kind: "meaning", target, options: own, answer: own ? it.answer : null };
  }).filter(Boolean);
}

// Option objects: { vi?, icon?, en?, ok }. English only ever appears on discrimination items.
export function listenOptions(pack, item, rnd = Math.random) {
  if (item.kind === "discrimination") return shuffle(item.options.map(o => ({ en: o.en, phrase: o, ok: o.en === item.target.en })), rnd);
  if (item.options) return shuffle(item.options.map((o, k) => ({ vi: o.vi || "", icon: o.icon || "", ok: k === item.answer })), rnd);
  const t = item.target, seen = new Set([t.vi]);
  const pool = shuffle(pack.chunkPhrases.concat(pack.phrases).filter(p => p.en !== t.en && p.vi), rnd).filter(p => !seen.has(p.vi) && seen.add(p.vi));
  return shuffle([t].concat(pool.slice(0, 2)).map(p => ({ vi: p.vi, icon: p.icon || "", phrase: p, ok: p === t })), rnd);
}

const optHTML = o => o.en != null
  ? '<span class="lp-en">' + esc(o.en) + "</span>"
  : (o.icon ? '<span class="lp-ico" aria-hidden="true">' + esc(o.icon) + "</span>" : "") + '<span class="lp-vi">' + esc(o.vi) + "</span>";

export default {
  title: { en: "Listen and pick", vi: "Nghe và chọn" },
  render(body, ctx) {
    const { pack } = ctx;
    const items = shuffle(listenItems(pack)).slice(0, 4);
    let i = 0; // shuffled quiz restarts at question 1 on step resume so no item is skipped or repeated
    let sayTimer = 0;
    const clearSay = () => { if (sayTimer) { clearTimeout(sayTimer); sayTimer = 0; } };
    ctx.setCleanup(() => { clearSay(); stop(); });
    function show() {
      clearSay();
      ctx.sub(i, items.length);
      const item = items[i], target = item.target;
      const options = listenOptions(pack, item);
      const say = () => speak(target.en, { line: phraseLine(pack, target) });
      let replayed = false;
      const q = item.kind === "discrimination" ? ["Which line did you hear?", "Bạn nghe thấy câu nào?"] : ["What does it mean?", "Câu bạn nghe có nghĩa là gì?"];
      const viFirst = isSimple();
      body.innerHTML =
        '<p class="counter">' + (i + 1) + " / " + items.length + "</p>" +
        "<h2>" + bi(q[0], q[1]) + "</h2>" +
        '<div class="options lp-' + item.kind + '" data-kind="' + item.kind + '">' + options.map((o, k) =>
          '<button class="option" data-k="' + k + '">' + optHTML(o) + "</button>").join("") + "</div>" +
        '<div id="lp-after"></div>' +
        '<div class="action-bar" id="lp-bar">' +
          '<button class="btn secondary play-big" id="lp-play" aria-label="Play again / Nghe lại">🔊 <span>' + (viFirst ? biVi("Play again", "Nghe lại") : bi("Play again", "Nghe lại")) + "</span></button>" +
        "</div>";
      body.querySelector("#lp-play").onclick = () => { replayed = true; say(); };
      const btns = body.querySelectorAll(".option");
      btns.forEach(b => b.onclick = () => {
        unlockTing();
        const chosen = options[+b.dataset.k];
        btns.forEach(x => {
          x.disabled = true;
          if (options[+x.dataset.k].ok) x.classList.add("correct");
        });
        if (!chosen.ok) b.classList.add("wrong");
        else playTing();
        const got = chosen.phrase ? chosen.phrase.en : chosen.vi;
        const miss = chosen.ok ? null : noteEvent({ kind: "listenPick", packId: pack.id, phraseId: target.id, expected: target.en, got, meaning: target.vi, replayed, meta: { lpKind: item.kind } });
        body.querySelector("#lp-after").innerHTML =
          '<p class="feedback ' + (chosen.ok ? "good" : "try") + '">' +
            (chosen.ok ? bi("Correct!", "Đúng rồi!") : bi("Not quite. The answer is in green.", "Chưa đúng. Đáp án là câu màu xanh.")) + "</p>" +
          (miss ? shortCard(miss) : '<div class="card lp-heard" id="lp-heard"><div class="en">' + esc(target.en) + '</div><div class="vi">' + esc(target.vi) + "</div></div>");
        const bar = body.querySelector("#lp-bar");
        bar.innerHTML = button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "lp-next", viFirst });
        bar.querySelector("#lp-next").onclick = () => { clearSay(); stop(); i++; i < items.length ? show() : ctx.next(); };
        if (!chosen.ok) say();
      });
      sayTimer = setTimeout(() => { sayTimer = 0; say(); }, 250);
    }
    show();
  },
};
