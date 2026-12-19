// "Practise my mistakes / Luyện lại lỗi của tôi": a ~5-minute drill built from this profile's open mistakes.
// Items are re-asked in a varied form when the pack allows it (variants.js), otherwise as a shuffled repeat.
// An item is resolved only after correct answers in two different drill sessions; it stays in history.
import { state, save } from "../storage.js";
import { loadPack } from "../content-loader.js";
import { speak } from "../speech/tts.js";
import { mountSpeakCheck } from "../ui/speak-check.js";
import { avatar } from "../ui/characters.js";
import { esc, bi, button, shuffle, listenRow } from "../ui/dom.js";
import { learn, noteDrillResult } from "./mistakes.js";
import { openItems, readyToReview } from "./weakness.js";
import { loadExplanations, typeInfo, templateId } from "./explanations.js";
import { shortCard } from "./card.js";
import { loadVariants, vary, otherCustomer, sessionSize, sessionMinutes } from "./variants.js";
import { loadNumbers, numbersData, generate, writtenVi, NUMBERS_ID } from "./numbers.js";
import { numberQuestion, sayItLikeThis } from "./numbers-ui.js";
import { loadRepairCard } from "../ui/repair-card.js";
import { acceptFor } from "../engine/off-script.js";
import { cfg } from "../admin-config.js";
import { listenItems } from "../engine/steps/listen-pick.js";

const words = s => s.split(/\s+/).map(w => w.replace(/^[^\w'$]+|[^\w'$.]+$/g, "").replace(/\.$/, "")).filter(Boolean);

// The answer key of a question: always the source exercise's correct sentence from the pack.
export const keyOf = q => (q.kind === "roleplay" ? q.you.map(p => p.en).join(" ") : q.kind === "numbers" ? q.item.spoken : q.phrase.en);
const lineOf = q => (q.kind === "roleplay" ? q.you[0].en : q.kind === "numbers" ? numberLabel(q) : q.phrase.en);
// Listen questions must not show the number before it is heard.
const numberLabel = q => { const c = numbersData().categories[q.item.cat]; return c.icon + " " + c.label.en + (q.mode === "listen" ? "" : ": " + q.item.written); };
const doneLine = q => (q.kind === "numbers" ? q.item.written : lineOf(q));
const meaningOf = q => (q.kind === "roleplay" ? q.you.map(p => p.vi).join(" ") : q.kind === "numbers" ? q.item.written : q.phrase.vi);

// Turns an open item into a question, or null when its phrase/turn is gone. The target is ALWAYS the pack's
// correct phrase; a swapped-word variant (variants.js) is only ever used as a near-miss distractor.
export function buildQuestion(it, pack, rnd = Math.random) {
  const p = pack.phraseMap[it.phraseId];
  if (!p) return null;
  if (it.kind === "roleplay" && it.meta) {
    const rp = pack.roleplays.find(r => r.id === it.meta.rp);
    // Turns can be inserted later (R-06), so fall back to the turn that still holds this phrase.
    const has = t => t && [].concat(t.you).map(String).includes(String(it.phraseId));
    const tr = rp && (has(rp.turns[it.meta.turn]) ? rp.turns[it.meta.turn] : rp.turns.find(has));
    if (!tr) return null;
    return { it, pack, kind: "roleplay", other: tr.other, you: tr.youPhrases, hint: tr.hint, accept: acceptFor(tr), customer: otherCustomer(it.meta.character, rnd),
      label: { en: "different customer", vi: "khách khác" } };
  }
  const kind = DRILL_KINDS.includes(it.kind) ? it.kind : "say";
  // An item with fixed options (authored meaning, discrimination) is re-asked with exactly those: no near-miss, no near-miss label.
  const fixed = kind === "listenPick" && !!(lpItemOf({ it, pack, phrase: p }) || {}).options;
  const near = kind === "listenPick" && !fixed ? vary(p, pack, rnd) : null;
  return { it, pack, kind, phrase: p, near: near && near.en !== p.en ? near : null, label: near ? near.label : null };
}
const DRILL_KINDS = ["listenPick", "wordOrder", "say"]; // say-it and shadow mistakes (pronunciation, typed vocabulary) are re-asked as "say"

// The pack listen-pick item a drill question re-asks: same phrase AND the kind the learner missed (meaning when unknown).
export function lpItemOf(q) {
  const kind = q.it && q.it.meta && q.it.meta.lpKind === "discrimination" ? "discrimination" : "meaning";
  return listenItems(q.pack).find(x => x.target.en === q.phrase.en && x.kind === kind) || null;
}

// Listen-and-pick options: the key, the near-miss (if any), then other pack lines. Never a second copy of the key.
// An item with authored options (pack listenPick[].options) is re-asked with exactly those options.
export function listenOptions(q, rnd = Math.random) {
  const key = q.phrase.en;
  const item = lpItemOf(q);
  if (item && item.kind === "discrimination") return shuffle(item.options.map(o => (o.en === key ? q.phrase : o)), rnd);
  if (item && item.options) return shuffle(item.options.map((o, k) => (k === item.answer ? q.phrase : { vi: o.vi || "", icon: o.icon || "", en: "" })), rnd);
  // Meaning: the options are shown in Vietnamese, so no two may share a meaning.
  const vis = new Set([q.phrase.vi]);
  const pool = shuffle(q.pack.chunkPhrases.concat(q.pack.phrases).filter(p => p.en !== key), rnd);
  const distractors = [...new Map((q.near ? [q.near] : []).concat(pool).map(p => [p.en, p])).values()].filter(p => p.vi && !vis.has(p.vi) && vis.add(p.vi)).slice(0, 2);
  return shuffle([q.phrase, ...distractors], rnd);
}

// One session: the first open item of every error type (so no type is left out), then the rest by weakness.
export function pickItems(open, size) {
  const first = [];
  const seen = new Set();
  for (const it of open) if (!seen.has(it.type)) { seen.add(it.type); first.push(it); }
  return first.concat(open.filter(it => !first.includes(it))).slice(0, Math.max(size, first.length));
}

// Numbers-drill items are re-asked with a NEW random value of the same kind (price, time, phone, quantity).
export function numbersQuestion(it, rnd = Math.random) {
  return { it, kind: "numbers", mode: it.type === "listening" ? "listen" : "say", item: generate(it.phraseId, rnd), label: { en: "new number", vi: "số mới" } };
}

async function question(it) {
  if (it.packId === NUMBERS_ID) { try { await loadNumbers(); return numbersQuestion(it); } catch (e) { return null; } }
  let pack;
  try { pack = await loadPack(it.packId); } catch (e) { return null; }
  return buildQuestion(it, pack);
}

export async function renderDrill(root, go, type = null) {
  await Promise.all([loadExplanations(), loadVariants(), loadRepairCard().catch(() => null)]);
  const l = learn();
  const isReady = type === "ready";
  const picked = isReady ? readyToReview(state, 5).map(r => r.item) : pickItems(openItems({ type }), sessionSize());
  const sessionId = "d" + Date.now().toString(36);
  const qs = [];
  for (const it of picked) {
    const q = await question(it);
    if (q) qs.push(q);
  }
  const t = !isReady && type && typeInfo(type);
  const history = Object.values(l.items).filter(x => x.resolved && (isReady || !type || x.type === type));

  if (!qs.length) {
    root.innerHTML = '<div class="screen center-screen"><div class="big-emoji" aria-hidden="true">🧹</div>' +
      "<h1>" + bi("No mistakes to practise", "Không có lỗi nào cần luyện") + "</h1>" +
      '<p class="muted">' + (history.length ? bi("Everything you missed is fixed. It stays in your history.", "Mọi lỗi đều đã sửa xong và vẫn được lưu trong lịch sử.")
        : bi("When you miss something in a lesson, it comes here.", "Khi bạn sai trong bài học, câu đó sẽ xuất hiện ở đây.")) + "</p>" +
      button({ en: "Back to review", vi: "Về phần ôn tập", kind: "primary", id: "dr-back" }) + "</div>";
    root.querySelector("#dr-back").onclick = () => go("#/review");
    return;
  }

  const started = Date.now();
  const outcome = [];
  let i = 0;
  let widget = null;
  const cleanup = () => { if (widget) { widget.destroy(); widget = null; } };

  const audioOnly = cfg("audio_only") === true; // admin-only: no English to read until the learner answers
  // Audio only: the intro lists every item in Vietnamese, so no English shows before it is asked.
  // A listening item is listed by its situation only: its sentence or meaning would be the answer.
  const numberLabelVi = q => { const c = numbersData().categories[q.item.cat]; return c.icon + " " + c.label.vi + (q.mode === "listen" ? "" : ": " + writtenVi(q.item.cat, q.item.v)); };
  const listenLine = q => (audioOnly ? q.pack.title.vi : q.pack.title.en + " · " + q.pack.title.vi);
  const introLine = q => (q.kind === "listenPick" ? listenLine(q) : !audioOnly ? lineOf(q) : q.kind === "numbers" ? numberLabelVi(q) : meaningOf(q));
  const tagText = l => (audioOnly ? esc(l.vi) : bi(l)); // audio only: item subtitles are Vietnamese only

  function intro() {
    root.innerHTML = '<div class="screen drill">' +
      '<p class="eyebrow">' + bi("About " + sessionMinutes() + " minutes", "Khoảng " + sessionMinutes() + " phút") + "</p>" +
      "<h1>" + bi("Practise my mistakes", "Luyện lại lỗi của tôi") + "</h1>" +
      (t ? '<p class="tag">' + t.icon + " " + bi(t.en, t.vi) + "</p>" : "") +
      '<p class="muted">' + bi("Things you missed before, asked a little differently. Each one is fixed after you get it right in two different sessions.",
        "Những câu bạn từng sai, hỏi lại theo cách hơi khác. Mỗi câu được tính là đã sửa khi bạn làm đúng ở hai buổi luyện khác nhau.") + "</p>" +
      '<ul class="drill-list">' + qs.map(q => "<li>" + typeInfo(q.it.type).icon + " " + esc(introLine(q)) + "</li>").join("") + "</ul>" +
      button({ en: "Start", vi: "Bắt đầu", kind: "primary sticky", id: "dr-start" }) + "</div>";
    root.querySelector("#dr-start").onclick = show;
  }

  function head(q) {
    return '<p class="counter">' + (i + 1) + " / " + qs.length + " · " + typeInfo(q.it.type).icon + " " + bi(typeInfo(q.it.type)) + "</p>" +
      '<p class="tag soft">↻ ' + tagText(q.label || { en: "shuffled repeat", vi: "lặp lại, đảo thứ tự" }) + "</p>";
  }

  function answered(q, correct, got) {
    cleanup();
    const status = noteDrillResult(q.it.key, sessionId, correct);
    outcome.push({ q, status });
    const after = root.querySelector("#dr-after");
    const expected = keyOf(q);
    const msg = status === "resolved"
      ? '<p class="feedback good">' + bi("Fixed! Right in two different sessions. It stays in your history.", "Đã sửa xong! Đúng ở hai buổi khác nhau. Câu này vẫn được lưu trong lịch sử.") + "</p>"
      : status === "once"
        ? '<p class="feedback good">' + bi("Right! Get it right in one more session to fix it.", "Đúng rồi! Làm đúng thêm một buổi nữa là sửa xong.") + "</p>"
        : '<p class="feedback try">' + bi("Not yet. It stays on your list.", "Chưa đúng. Câu này vẫn ở trong danh sách của bạn.") + "</p>" +
          shortCard({ errorType: q.it.type, explanationId: templateId(q.it.type, q.it.kind), expected, got: got || "", meaning: meaningOf(q) }) + (q.kind === "numbers" ? sayItLikeThis(q.item) : "");
    after.innerHTML = msg + button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "dr-next" });
    after.querySelector("#dr-next").onclick = () => { i++; i < qs.length && Date.now() - started < sessionMinutes() * 60000 ? show() : finish(); };
  }

  function show() {
    const q = qs[i];
    const kinds = { listenPick, wordOrder, roleplay, numbers };
    (kinds[q.kind] || say)(q);
  }

  function listenPick(q) {
    const options = listenOptions(q);
    // Rendered strictly by the pack item's kind: meaning (default) shows only Vietnamese until answered; discrimination
    // shows the two English dialogue lines. Admin audio-only adds nothing for meaning items: English is never an option.
    const item = lpItemOf(q);
    const kind = item && item.kind === "discrimination" ? "discrimination" : "meaning";
    const optHTML = o => kind === "meaning"
      ? '<span class="lp-en" hidden>' + esc(o.en) + '</span><span class="vi lp-vi">' + esc(o.vi) + "</span>"
      : '<span class="lp-en">' + esc(o.en) + "</span>";
    root.innerHTML = '<div class="screen drill">' + head(q) + "<h2>" + bi("What did you hear?", "Bạn nghe thấy câu nào?") + "</h2>" +
      (audioOnly ? '<p class="tiny muted center" id="dr-audio-only">' + bi("Listen. The English shows after you answer.", "Hãy nghe. Chữ tiếng Anh hiện ra sau khi bạn trả lời.") + "</p>" : "") +
      '<button class="btn secondary play-big" id="dr-play">🔊 <span>' + bi("Play again", "Nghe lại") + "</span></button>" +
      '<div class="options" data-kind="' + kind + '">' + options.map((o, k) => '<button class="option" data-k="' + k + '">' + optHTML(o) + "</button>").join("") + "</div>" +
      '<div id="dr-after"></div></div>';
    root.querySelector("#dr-play").onclick = () => speak(q.phrase.en);
    const btns = root.querySelectorAll(".option");
    btns.forEach(b => b.onclick = () => {
      const chosen = options[+b.dataset.k];
      btns.forEach(x => {
        x.disabled = true;
        const en = x.querySelector(".lp-en");
        if (en) en.hidden = false;
        if (options[+x.dataset.k] === q.phrase) x.classList.add("correct");
      });
      if (chosen !== q.phrase) b.classList.add("wrong");
      answered(q, chosen === q.phrase, chosen.en);
    });
    setTimeout(() => speak(q.phrase.en), 250);
  }

  function wordOrder(q) {
    const correct = words(q.phrase.en);
    let tiles = shuffle(correct.map((w, k) => ({ w, k })));
    if (tiles.every((x, k) => x.k === k) && tiles.length > 1) tiles.reverse();
    const answer = [];
    function render(done) {
      root.innerHTML = '<div class="screen drill">' + head(q) + "<h2>" + bi("Build the sentence", "Ghép thành câu") + "</h2>" +
        '<div class="card prompt-vi">' + esc(q.phrase.vi) + "</div>" +
        '<div class="answer-line ' + (done || "") + '">' + (answer.length ? answer.map(x => '<span class="tile placed">' + esc(x.w) + "</span>").join("")
          : '<span class="placeholder">' + bi("Tap the words below", "Chạm vào các từ bên dưới") + "</span>") + "</div>" +
        '<div class="tiles">' + tiles.map((x, k) => '<button class="tile" data-t="' + k + '"' + (answer.includes(x) || done ? " disabled" : "") + ">" + esc(x.w) + "</button>").join("") + "</div>" +
        '<div id="dr-after"></div></div>';
      root.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
        answer.push(tiles[+b.dataset.t]);
        if (answer.length < tiles.length) return render();
        const ok = answer.map(x => x.w.toLowerCase()).join(" ") === correct.map(w => w.toLowerCase()).join(" ");
        render(ok ? "right" : "wrong");
        answered(q, ok, answer.map(x => x.w).join(" "));
        speak(q.phrase.en);
      });
    }
    render();
  }

  function say(q) {
    root.innerHTML = '<div class="screen drill">' + head(q) + "<h2>" + bi("Say this in English", "Nói câu này bằng tiếng Anh") + "</h2>" +
      '<div class="card prompt-vi">' + esc(q.phrase.vi) + "</div>" + '<div id="dr-box"></div><div id="dr-after"></div></div>';
    let last = null;
    widget = mountSpeakCheck(root.querySelector("#dr-box"), {
      phrases: [{ en: q.phrase.en, vi: q.phrase.vi }],
      onAttempt: r => { last = r; },
      onDone: r => { const x = r || last || {}; root.querySelector("#dr-box").innerHTML = '<p class="model">' + esc(q.phrase.en) + "</p>"; answered(q, !!x.pass, x.heard); },
    });
  }

  function roleplay(q) {
    let hinted = false;
    root.innerHTML = '<div class="screen drill">' + head(q) +
      '<div class="scene">' + avatar(q.customer, "listening", { cls: "center" }) + "</div>" +
      '<div class="bubble other static"><span class="who">' + esc(q.pack.roles.other.en) + " · " + esc(q.pack.roles.other.vi) + "</span>" +
        '<span class="line"' + (audioOnly ? " hidden" : "") + ">" + esc(q.other.en) + "</span>" + (audioOnly ? '<span class="line hidden-en" aria-hidden="true">🔊 · · ·</span>' : "") + '<span class="vi">' + esc(q.other.vi || "") + "</span>" + listenRow(q.other.en, q.customer || "other") + "</div>" +
      (q.hint && q.hint.vi ? '<div id="dr-hint"><button class="link" id="dr-hint-btn">💡 ' + bi("Hint", "Gợi ý") + "</button></div>" : "") +
      '<div id="dr-box"></div><div id="dr-after"></div></div>';
    const hb = root.querySelector("#dr-hint-btn");
    if (hb) hb.onclick = () => { hinted = true; hb.outerHTML = '<div class="card hint">💡 ' + esc(q.hint.vi) + "</div>"; };
    // Audio only: the customer's English line shows once the learner has attempted a reply.
    const reveal = () => {
      root.querySelectorAll(".bubble.other .line[hidden]").forEach(e => { e.hidden = false; });
      root.querySelectorAll(".bubble.other .hidden-en").forEach(e => e.remove());
    };
    let last = null;
    widget = mountSpeakCheck(root.querySelector("#dr-box"), {
      phrases: q.you,
      accept: q.accept,
      onAttempt: r => { last = r; reveal(); },
      onDone: r => { reveal(); const x = r || last || {}; answered(q, !!x.pass && !hinted, x.heard); },
    });
    speak(q.other.en, { who: q.customer || "other" });
  }

  function numbers(q) {
    root.innerHTML = '<div class="screen drill numbers"><div id="dr-nq"></div></div>';
    const el = root.querySelector("#dr-nq");
    widget = numberQuestion(el, q.item, q.mode, { head: head(q), audioOnly, onAnswer: a => {
      el.querySelector("#nq-after").id = "dr-after";
      answered(q, !!a.correct, a.got);
    } });
  }

  function finish() {
    cleanup();
    l.drills = (l.drills || []).concat([{ id: sessionId, date: new Date().toISOString(), type: type || null,
      items: outcome.map(o => ({ key: o.q.it.key, status: o.status })) }]).slice(-50);
    save();
    const tagOf = s => s === "resolved" ? '<span class="tag ok">' + bi("fixed", "đã sửa") + "</span>"
      : s === "once" ? '<span class="tag">' + bi("1 more session", "thêm 1 buổi") + "</span>" : '<span class="tag soft">' + bi("keep practising", "luyện tiếp") + "</span>";
    root.innerHTML = '<div class="screen drill">' +
      "<h1>" + bi("Drill done", "Xong buổi luyện") + "</h1>" +
      '<ul class="drill-list">' + outcome.map(o => "<li>" + esc(doneLine(o.q)) + " " + tagOf(o.status) + "</li>").join("") + "</ul>" +
      '<p class="muted">' + bi("Come back in another session to fix the rest.", "Quay lại ở buổi khác để sửa nốt nhé.") + "</p>" +
      button({ en: "Back to review", vi: "Về phần ôn tập", kind: "primary sticky", id: "dr-done" }) + "</div>";
    root.querySelector("#dr-done").onclick = () => go("#/review");
  }

  intro();
  return { destroy: cleanup };
}
