// "Where should I start? / Nên bắt đầu từ đâu?" — an optional ~3-minute check. Never a score: the only
// output is a suggested first scenario. Every scenario stays open.
import { state, save } from "../storage.js";
import { loadPack } from "../content-loader.js";
import { speak } from "../speech/tts.js";
import { mountSpeakCheck } from "../ui/speak-check.js";
import { avatar, guideId } from "../ui/characters.js";
import { esc, bi, button, shuffle, listenRow } from "../ui/dom.js";
import { isSimple } from "../admin-config.js";
import { lockedForMe } from "../ui/packs.js";
import { learn, noteEvent } from "./mistakes.js";
import { loadExplanations } from "./explanations.js";
import { shortCard } from "./card.js";
import { loadPlacementConfig, bandPacks, recommend, applyPlacement, placement } from "./placement.js";

const words = s => s.split(/\s+/).map(w => w.replace(/^[^\w'$]+|[^\w'$.]+$/g, "").replace(/\.$/, "")).filter(Boolean);
const pick = a => a[Math.floor(Math.random() * a.length)];

// Tiers the check samples from that have no pack loaded (e.g. offline before the packs were saved).
export const missingTiers = (c, packs) => [...new Set(c.items.map(s => s.tier))].filter(id => {
  const t = c.tiers.find(x => x.id === id);
  return !t || !t.packs.some(p => packs[p]);
});

// Builds the item list: each item samples a pack of its tier and a phrase not used yet.
function sample(c, packs) {
  const used = new Set();
  return c.items.map(spec => {
    const tier = c.tiers.find(t => t.id === spec.tier);
    const pool = tier.packs.map(id => packs[id]).filter(Boolean);
    const pack = pick(pool);
    if (spec.kind === "roleplay") {
      const rp = pack.roleplays.find(r => r.turns.length >= spec.turns) || pack.roleplays[0];
      return { ...spec, pack, rp, turns: rp.turns.slice(0, spec.turns) };
    }
    let cands = pack.chunkPhrases.filter(p => !used.has(pack.id + p.id));
    if (spec.kind === "wordOrder") cands = cands.filter(p => { const n = words(p.en).length; return n >= 3 && n <= 8; });
    const phrase = pick(cands.length ? cands : pack.chunkPhrases);
    used.add(pack.id + phrase.id);
    return { ...spec, pack, phrase };
  });
}

export async function renderPlacement(root, go) {
  const [c] = await Promise.all([loadPlacementConfig(), loadExplanations()]);
  const ids = bandPacks(c);
  const packs = {};
  (await Promise.allSettled(ids.map(loadPack))).forEach((r, i) => { if (r.status === "fulfilled") packs[ids[i]] = r.value; });
  const l = learn();
  const firstTime = !state.onboarded;
  let items = [], results = [], i = 0, widget = null;
  const cleanup = () => { if (widget) { widget.destroy(); widget = null; } };
  const after = () => root.querySelector("#pl-after");
  const bar = () => root.querySelector("#pl-bar");
  const viFirst = () => isSimple();
  const leave = () => { cleanup(); l.placementOffered = true; save(); go(state.onboarded ? "#/me" : "#/start"); };

  function intro() {
    const prev = placement();
    root.innerHTML = '<div class="screen placement">' +
      avatar(guideId(), "greeting", { cls: "sm", say: bi("No pressure. This only helps you choose where to begin.", "Không áp lực. Phần này chỉ giúp bạn chọn chỗ bắt đầu.") }) +
      '<p class="eyebrow">' + bi("About 3 minutes · optional", "Khoảng 3 phút · không bắt buộc") + "</p>" +
      "<h1>" + bi("Where should I start?", "Nên bắt đầu từ đâu?") + "</h1>" +
      '<ul class="drill-list">' +
        "<li>👂 " + bi("Listen and pick (3)", "Nghe và chọn (3)") + "</li>" +
        "<li>🧩 " + bi("Put words in order (2)", "Sắp xếp từ (2)") + "</li>" +
        "<li>🎤 " + bi("Say it (2)", "Nói câu (2)") + "</li>" +
        "<li>🎭 " + bi("A short role-play (3 replies)", "Một đoạn đóng vai ngắn (3 câu)") + "</li></ul>" +
      '<p class="muted">' + bi("Café English for beginners. At the end you get one suggestion: a situation to start with. Every situation stays open.",
        "Tiếng Anh quán cà phê cho người mới. Cuối cùng bạn nhận được một gợi ý: tình huống nên học trước. Mọi tình huống vẫn mở.") + "</p>" +
      (prev ? '<p class="tiny muted">' + bi("Doing it again only changes the suggestion. Your progress stays.", "Làm lại chỉ thay đổi gợi ý. Tiến độ của bạn vẫn giữ nguyên.") + "</p>" : "") +
      '<div class="action-bar" id="pl-bar">' +
        button({ en: "Start", vi: "Bắt đầu", kind: "primary", id: "pl-start", viFirst: viFirst() }) +
        '<button class="link" id="pl-skip">' + (firstTime ? bi("Skip, I'll choose myself", "Bỏ qua, tôi tự chọn") : bi("Not now", "Để sau")) + "</button>" +
      "</div></div>";
    root.querySelector("#pl-start").onclick = () => {
      if (missingTiers(c, packs).length) return notReady();
      try { items = sample(c, packs); } catch (e) { console.warn("Placement sample failed", e); return notReady(); }
      results = []; i = 0; show();
    };
    root.querySelector("#pl-skip").onclick = leave;
  }

  function notReady() {
    root.innerHTML = '<div class="screen placement" id="pl-not-ready">' +
      avatar(guideId(), "greeting", { cls: "sm", say: bi("No problem. We can do this later.", "Không sao. Mình làm sau cũng được.") }) +
      "<h1>" + bi("This check needs the internet once", "Phần kiểm tra này cần mạng một lần") + "</h1>" +
      '<p class="muted">' + bi("Some practice for this check is not on this phone yet. Connect to the internet, then try again. Or skip it and choose a situation yourself.",
        "Một số bài cho phần kiểm tra này chưa có trên điện thoại. Hãy kết nối mạng rồi thử lại. Hoặc bỏ qua và tự chọn tình huống.") + "</p>" +
      button({ en: "Try again", vi: "Thử lại", kind: "primary", id: "pl-retry" }) +
      '<button class="link" id="pl-skip">' + (firstTime ? bi("Skip, I'll choose myself", "Bỏ qua, tôi tự chọn") : bi("Not now", "Để sau")) + "</button></div>";
    root.querySelector("#pl-retry").onclick = () => renderPlacement(root, go);
    root.querySelector("#pl-skip").onclick = leave;
  }

  function head(title) {
    return '<p class="counter">' + (i + 1) + " / " + items.length + '</p><h2>' + bi(title) + "</h2>";
  }

  function record(it, smooth) {
    results.push({ tier: it.tier, packId: it.pack.id, smooth });
    const target = bar() || after();
    const nb = target.querySelector("#pl-next") || null;
    if (!nb) target.innerHTML = button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "pl-next", viFirst: viFirst() });
    target.querySelector("#pl-next").onclick = () => { cleanup(); i++; i < items.length ? show() : result(); };
  }

  function show() {
    const it = items[i];
    ({ listenPick, wordOrder, speechCheck, roleplay })[it.kind](it);
  }

  function listenPick(it) {
    const pool = shuffle(ids.flatMap(id => (packs[id] ? packs[id].chunkPhrases : [])).filter(p => p.en !== it.phrase.en));
    const options = shuffle([it.phrase, ...[...new Map(pool.map(p => [p.en, p])).values()].slice(0, 2)]);
    let replayed = false;
    root.innerHTML = '<div class="screen placement">' + head({ en: "What did you hear?", vi: "Bạn nghe thấy câu nào?" }) +
      '<div class="options">' + options.map((o, k) => '<button class="option" data-k="' + k + '">' + esc(o.en) + "</button>").join("") + "</div>" +
      '<div id="pl-after"></div>' +
      '<div class="action-bar" id="pl-bar"><button class="btn secondary play-big" id="pl-play">🔊 <span>' + bi("Play again", "Nghe lại") + "</span></button></div></div>";
    root.querySelector("#pl-play").onclick = () => { replayed = true; speak(it.phrase.en); };
    const btns = root.querySelectorAll(".option");
    btns.forEach(b => b.onclick = () => {
      const chosen = options[+b.dataset.k];
      const ok = chosen === it.phrase;
      btns.forEach(x => { x.disabled = true; if (options[+x.dataset.k] === it.phrase) x.classList.add("correct"); });
      if (!ok) b.classList.add("wrong");
      const miss = ok ? null : noteEvent({ kind: "listenPick", src: "placement", packId: it.pack.id, phraseId: it.phrase.id, expected: it.phrase.en, got: chosen.en, meaning: it.phrase.vi, replayed });
      after().innerHTML = ok ? '<p class="feedback good">' + bi("Got it.", "Đúng rồi.") + "</p>" : shortCard(miss);
      record(it, ok);
    });
    setTimeout(() => speak(it.phrase.en), 250);
  }

  function wordOrder(it) {
    const correct = words(it.phrase.en);
    let tiles = shuffle(correct.map((w, k) => ({ w, k })));
    if (tiles.every((x, k) => x.k === k) && tiles.length > 1) tiles.reverse();
    const answer = [];
    function render(done) {
      root.innerHTML = '<div class="screen placement">' + head({ en: "Build the sentence", vi: "Ghép thành câu" }) +
        '<div class="card prompt-vi">' + esc(it.phrase.vi) + "</div>" +
        '<div class="answer-line ' + (done || "") + '">' + (answer.length ? answer.map(x => '<span class="tile placed">' + esc(x.w) + "</span>").join("")
          : '<span class="placeholder">' + bi("Tap the words below", "Chạm vào các từ bên dưới") + "</span>") + "</div>" +
        '<div class="tiles">' + tiles.map((x, k) => '<button class="tile" data-t="' + k + '"' + (answer.includes(x) || done ? " disabled" : "") + ">" + esc(x.w) + "</button>").join("") + "</div>" +
        '<div id="pl-after"></div><div class="action-bar" id="pl-bar"></div></div>';
      root.querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
        answer.push(tiles[+b.dataset.t]);
        if (answer.length < tiles.length) return render();
        const ok = answer.map(x => x.w.toLowerCase()).join(" ") === correct.map(w => w.toLowerCase()).join(" ");
        render(ok ? "right" : "wrong");
        const miss = ok ? null : noteEvent({ kind: "wordOrder", src: "placement", packId: it.pack.id, phraseId: it.phrase.id, expected: it.phrase.en, got: answer.map(x => x.w).join(" "), meaning: it.phrase.vi, correct: false });
        after().innerHTML = ok ? '<p class="feedback good">' + bi("Got it.", "Đúng rồi.") + "</p>" : shortCard(miss);
        record(it, ok);
      });
    }
    render();
  }

  // Self-check fallback asks how it felt, so the suggestion still responds without a microphone.
  function selfAsk(it) {
    const target = bar() || after();
    target.innerHTML = '<p class="muted center">' + bi("How did that feel?", "Bạn thấy thế nào?") + "</p>" +
      '<div class="row2">' + button({ en: "Easy to say", vi: "Dễ nói", kind: "secondary", id: "pl-easy", viFirst: viFirst() }) + button({ en: "Hard to say", vi: "Khó nói", kind: "secondary", id: "pl-hard", viFirst: viFirst() }) + "</div>";
    return new Promise(res => {
      target.querySelector("#pl-easy").onclick = () => { target.innerHTML = ""; res(true); };
      target.querySelector("#pl-hard").onclick = () => { target.innerHTML = ""; res(false); };
    });
  }

  function speechCheck(it) {
    root.innerHTML = '<div class="screen placement">' + head({ en: "Say this in English", vi: "Nói câu này bằng tiếng Anh" }) +
      '<div class="card prompt-vi">' + esc(it.phrase.vi) + "</div>" + '<div id="pl-box"></div><div id="pl-after"></div><div class="action-bar" id="pl-bar"></div></div>';
    let missed = null;
    widget = mountSpeakCheck(root.querySelector("#pl-box"), {
      phrases: [it.phrase], bar: bar(),
      onAttempt: r => {
        if (r.self || r.pass || missed) return;
        missed = noteEvent({ kind: "speechCheck", src: "placement", packId: it.pack.id, phraseId: it.phrase.id, expected: it.phrase.en, got: r.heard, meaning: it.phrase.vi, pass: false, typed: !!r.typed });
      },
      onDone: async r => {
        root.querySelector("#pl-box").innerHTML = '<p class="model">' + esc(it.phrase.en) + "</p>" + listenRow(it.phrase.en);
        const smooth = r && r.self ? await selfAsk(it) : !!(r && r.pass) && !missed;
        if (missed) after().innerHTML = shortCard(missed);
        record(it, smooth);
      },
    });
  }

  function roleplay(it) {
    let t = 0, smoothTurns = 0;
    const who = it.rp.character;
    function turn() {
      const tr = it.turns[t];
      let hinted = false, missed = null;
      root.innerHTML = '<div class="screen placement">' + head({ en: "Mini role-play · reply " + (t + 1) + " of " + it.turns.length, vi: "Đóng vai ngắn · câu " + (t + 1) + " / " + it.turns.length }) +
        '<p class="muted">🎯 ' + bi(it.rp.goal) + "</p>" +
        '<div class="scene">' + avatar(who, tr.mood || "listening", { cls: "center", role: it.rp.role }) + "</div>" +
        '<div class="bubble other static"><span class="who">' + esc(it.pack.roles.other.en) + " · " + esc(it.pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(tr.other.en) + '</span><span class="vi">' + esc(tr.other.vi || "") + "</span>" + listenRow(tr.other.en, who || "other") + "</div>" +
        (tr.hint && tr.hint.vi ? '<div><button class="link" id="pl-hint">💡 ' + bi("Hint", "Gợi ý") + "</button></div>" : "") +
        '<div id="pl-box"></div><div id="pl-after"></div><div class="action-bar" id="pl-bar"></div></div>';
      const log = ev => missed || (missed = noteEvent({ kind: "roleplay", src: "placement", packId: it.pack.id, scenarioId: it.rp.id, phraseId: tr.youPhrases[0].id,
        expected: tr.youPhrases.map(p => p.en).join(" "), meaning: tr.youPhrases.map(p => p.vi).join(" "), got: ev.got || "", ...ev,
        meta: { rp: it.rp.id, turn: t, other: { en: tr.other.en, vi: tr.other.vi || "" }, character: who } }));
      const hb = root.querySelector("#pl-hint");
      if (hb) hb.onclick = () => { hinted = true; hb.outerHTML = '<div class="card hint">💡 ' + esc(tr.hint.vi) + "</div>"; log({ hint: true }); };
      widget = mountSpeakCheck(root.querySelector("#pl-box"), {
        phrases: tr.youPhrases, bar: bar(),
        onAttempt: r => { if (!r.self && !r.pass) log({ pass: false, got: r.heard, typed: !!r.typed }); },
        onDone: async r => {
          cleanup();
          const smooth = r && r.self ? await selfAsk(it) && !hinted : !!(r && r.pass) && !missed;
          if (smooth) smoothTurns++;
          t++;
          if (t < it.turns.length) return turn();
          if (missed) after().innerHTML = shortCard(missed);
          record(it, smoothTurns >= 2);
        },
      });
      speak(tr.other.en, { who: who || "other" });
    }
    turn();
  }

  function result() {
    cleanup();
    const recId = recommend(c, results, id => packs[id] ? !lockedForMe(packs[id]) : true);
    let rec = packs[recId];
    applyPlacement(c, recId, packs);
    l.placementOffered = true;
    state.onboarded = true;
    save();
    loadPack(recId).then(p => { rec = p; paint(); }).catch(paint);
    function paint() {
      const later = placement().reviewLater.map(id => packs[id]).filter(Boolean);
      root.innerHTML = '<div class="screen placement">' +
        avatar(guideId(), "happy", { cls: "sm", say: bi("Thanks! Here is a good place to begin.", "Cảm ơn bạn! Đây là chỗ tốt để bắt đầu.") }) +
        "<h1>" + bi("Your starting point", "Điểm bắt đầu của bạn") + "</h1>" +
        (rec ? '<div class="card start-here"><span class="pack-ico big" aria-hidden="true">' + esc(rec.icon) + "</span><div><b>" + esc(rec.title.en) + '</b><span class="vi">' + esc(rec.title.vi) + "</span></div></div>" : "") +
        (later.length ? '<p class="muted">' + bi("Earlier situations are saved in Review for later: ", "Các tình huống trước đó được lưu vào phần Ôn tập để ôn sau: ") +
          later.map(p => esc(p.title.en)).join(", ") + "</p>" : "") +
        '<p class="muted">🔓 ' + bi("This is only a suggestion. Every situation is open: you can start anywhere.", "Đây chỉ là gợi ý. Mọi tình huống đều mở: bạn có thể bắt đầu ở bất kỳ đâu.") + "</p>" +
        '<div class="action-bar" id="pl-bar">' +
          button({ en: "Start here", vi: "Bắt đầu ở đây", kind: "primary", id: "pl-go", viFirst: viFirst() }) +
          button({ en: "Choose a different situation", vi: "Chọn tình huống khác", kind: "secondary", id: "pl-other", viFirst: viFirst() }) +
        "</div></div>";
      root.querySelector("#pl-go").onclick = () => go("#/pack/" + recId);
      root.querySelector("#pl-other").onclick = () => go("#/packs");
    }
  }

  intro();
  return { destroy: cleanup };
}
