import { esc, bi, button, listenRow } from "../../ui/dom.js";
import { speak, stop } from "../../speech/tts.js";
import { phraseLine } from "../../speech/audio.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";
import { avatar, setMood, guideId } from "../../ui/characters.js";
import { buildFeedback, pickTakeaway } from "../roleplay-feedback.js";
import { cfg } from "../../admin-config.js";
import { isGuest } from "../../storage.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";
import { typeInfo } from "../../learning/explanations.js";
import { getRepairCard, repairCardHTML } from "../../ui/repair-card.js";
import { acceptFor, offScriptTag } from "../off-script.js";
import { taskFor, taskLineHTML, missionFor, missionCardHTML, wireMissions } from "../../learning/real-world.js";
import { isSimple } from "../../admin-config.js";
import { RP_LEVELS, rpLevel, turnsAt, otherLine, recordRun, acceptOffer, dismissOffer } from "../roleplay-level.js";

function offTag(tr) {
  const o = offScriptTag(tr);
  if (!o) return "";
  return '<div class="card off-script" data-kind="' + esc(tr.offScript.kind) + '"><div class="label">↪ ' + bi(o.label) + "</div>" +
    (o.kind ? "<p>" + bi(o.kind) + "</p>" : "") + (o.tip ? '<p class="tiny muted">' + bi(o.tip) + "</p>" : "") + "</div>";
}

// Scripted role-play with a goal. The other person speaks; the learner answers with pack phrases.
export default {
  title: { en: "Role-play", vi: "Đóng vai" },
  render(body, ctx) {
    const { pack } = ctx;
    const rp = ctx.pickRoleplay();
    const who = rp.character;
    const baseMood = rp.mood || "listening";
    let t = 0;
    let widget = null;
    let results = [];
    let lv = 1, turns = [], played = rp;
    ctx.setCleanup(() => { if (widget) widget.destroy(); stop(); });

    function intro() {
      t = 0; results = [];
      lv = rpLevel(pack.id);
      turns = turnsAt(rp, lv);
      played = Object.assign({}, rp, { turns: turns.map(x => x.tr) });
      body.innerHTML =
        '<div class="rp-intro">' +
        (avatar(who, turns[0].tr.mood || baseMood, { cls: "lg center", role: rp.role }) || '<div class="big-emoji" aria-hidden="true">' + esc(rp.icon || pack.icon) + "</div>") +
        "<h2>" + bi(rp.title) + "</h2>" +
        (isSimple() ? "" : '<p class="rp-level-tag"><span class="tag">' + bi(RP_LEVELS[lv].en, RP_LEVELS[lv].vi) + "</span></p>") +
        '<div class="card goal"><div class="label">🎯 ' + bi("Your goal", "Mục tiêu của bạn") + "</div>" +
          '<div class="en">' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>" +
        '<p class="muted">' + bi("You are the " + pack.roles.you.en.toLowerCase() + ". Answer out loud.", "Bạn là " + pack.roles.you.vi.toLowerCase() + ". Hãy trả lời thành tiếng.") + "</p>" +
        '<div class="action-bar" id="rp-bar">' +
          button({ en: "Start", vi: "Bắt đầu", kind: "primary", id: "rp-start", viFirst: isSimple() }) +
        "</div></div>";
      body.querySelector("#rp-start").onclick = turn;
    }

    function turn() {
      ctx.sub(t, turns.length);
      const { tr, i: turnIndex } = turns[t];
      const mood = tr.mood || baseMood;
      // shown: the model line was on screen or played on this turn; a pass after that is copying (assisted), not unaided.
      const res = { attempts: 0, firstPass: false, pass: false, self: false, hint: false, sos: false, missing: [], miss: null, shown: false, assisted: false };
      results[t] = res;
      const hintsOn = cfg("hints_enabled");
      const hint = hintsOn && tr.hint && tr.hint.vi;
      // Supported: Hint shows the VI hint, the model answer shows after every try (the original behaviour).
      // Standard: Hint shows the VI hint + model answer, nothing until tapped. Challenge: as Standard, Hint only after the first try.
      const tapModel = lv >= 2 && hintsOn;
      const hintFirst = lv >= 3 && tapModel;
      const line = otherLine(tr, lv);
      const ref = { pack: pack.id, ref: "rp-" + rp.id + "-" + turnIndex + (line.natural ? "-natural" : "") };
      const modelRef = tr.youPhrases.length === 1 ? phraseLine(pack, tr.youPhrases[0]) : null;
      const hintBtn = '<button class="link" id="rp-hint-btn">💡 ' + bi("Hint", "Gợi ý") + "</button>";
      body.innerHTML =
        '<p class="counter">🎯 <span>' + esc(rp.goal.en) + " · " + (t + 1) + "/" + turns.length + '<span class="vi">' + esc(rp.goal.vi || "") + "</span></span></p>" +
        '<div class="scene">' + avatar(who, mood, { cls: "center", role: rp.role }) + "</div>" +
        '<div class="bubble other static"><span class="who">' + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(line.en) + '</span><span class="vi">' + esc(line.vi) + "</span>" +
          listenRow(line.en, who || "other", { line: ref }) + "</div>" +
        offTag(tr) +
        '<div id="rp-hint">' + ((tapModel ? !hintFirst : hint) ? hintBtn : "") +
          (pack.sosPhrases.length ? '<button class="link" id="rp-sos-btn">🆘 ' + bi("I'm stuck", "Tôi bị bí") + "</button>" : "") +
          (getRepairCard() ? '<button class="link" id="rp-repair-btn" aria-expanded="false">❓ ' + bi("Don't understand?", "Không hiểu?") + "</button>" : "") + "</div>" +
        '<div id="rp-repair"></div><div id="rp-sos"></div><div id="rp-explain"></div><div id="rp-model"></div><div id="rp-box"></div>' +
        // The speak button and the ways to go on stay on screen; the cards above scroll under them.
        '<div class="action-bar" id="rp-bar"></div>';
      const you = tr.youPhrases;
      // Communication mistake: this turn needed a hint or SOS, or the goal line was not said. One per turn.
      const miss = ev => {
        if (res.miss) return showMiss(shortCard(Object.assign({}, res.miss, "got" in ev ? { got: ev.got || "", via: ev.typed ? "typed" : ev.got ? "heard" : null } : {})));
        res.miss = noteEvent({ kind: "roleplay", packId: pack.id, scenarioId: rp.id, phraseId: you[0].id, expected: you.map(p => p.en).join(" "),
          meaning: you.map(p => p.vi).join(" "), got: ev.got || "", typed: ev.typed, hint: ev.hint, sos: ev.sos, pass: ev.pass, self: ev.self,
          meta: { rp: rp.id, turn: turnIndex, other: { en: tr.other.en, vi: tr.other.vi || "" }, character: who } });
        showMiss();
      };
      const showMiss = (html = res.miss ? shortCard(res.miss) : "") => { const ex = body.querySelector("#rp-explain"); if (ex) ex.innerHTML = html; };
      const scene = body.querySelector(".scene");
      const wireHint = () => {
        const hb = body.querySelector("#rp-hint-btn");
        if (!hb) return;
        hb.onclick = () => {
          res.hint = true;
          // One line until tapped, so the hint never pushes the controls away.
          hb.outerHTML = hint ? '<button class="card hint clamp" id="rp-hint-card" aria-expanded="false">💡 ' + esc(hint) + "</button>" : "";
          const hc = body.querySelector("#rp-hint-card");
          if (hc) hc.onclick = () => hc.setAttribute("aria-expanded", String(hc.getAttribute("aria-expanded") !== "true"));
          if (tapModel) showModel(true);
          miss({ hint: true });
        };
      };
      wireHint();
      const sb = body.querySelector("#rp-sos-btn");
      if (ctx.onSos) ctx.onSos(() => { res.sos = true; miss({ sos: true }); });
      if (sb) sb.onclick = () => {
        res.sos = true; sb.remove();
        body.querySelector("#rp-sos").innerHTML = '<div class="sos-card"><div class="sos-head">🆘 ' + bi(pack.sos.title) + "</div>" +
          pack.sosPhrases.map(p => '<div class="line">' + esc(p.en) + '<span class="vi">' + esc(p.vi) + "</span></div>").join("") + "</div>";
        miss({ sos: true });
      };
      // Repair strategies are a skill, not a mistake: opening the card is not logged.
      const rb = body.querySelector("#rp-repair-btn");
      if (rb) rb.onclick = () => {
        const box = body.querySelector("#rp-repair"), open = !box.innerHTML;
        box.innerHTML = open ? repairCardHTML() : "";
        rb.setAttribute("aria-expanded", String(open));
      };
      // The model answer sits behind a "Câu mẫu / Model answer" toggle: open when the learner asked for it (Hint), closed
      // when it simply becomes available after a try. Its open/closed state survives the next try.
      const showModel = open => {
        const box = body.querySelector("#rp-model"), prev = box.querySelector("#rp-model-btn");
        if (prev) { if (open) setModel(true); return; }
        box.innerHTML =
          '<button class="link model-toggle" id="rp-model-btn" aria-expanded="false" aria-controls="rp-model-body">' + bi("Model answer", "Câu mẫu") + "</button>" +
          '<div class="bubble you static" id="rp-model-body" hidden><span class="who">' + bi("Model answer", "Câu mẫu") + "</span>" +
          tr.youPhrases.map(p => '<span class="line">' + esc(p.en) + '</span><span class="vi">' + (p.n ? "#" + p.n + " · " : "") + esc(p.vi) + "</span>").join("") +
          listenRow(tr.youPhrases.map(p => p.en).join(" "), "you", { line: modelRef }) + "</div>";
        box.querySelector("#rp-model-btn").onclick = () => setModel(box.querySelector("#rp-model-body").hidden);
        setModel(!!open);
      };
      const setModel = open => {
        if (open) res.shown = true;
        body.querySelector("#rp-model-body").hidden = !open;
        body.querySelector("#rp-model-btn").setAttribute("aria-expanded", String(open));
      };
      for (const el of body.querySelectorAll("#rp-box, #rp-model")) el.addEventListener("click", e => { if (e.target.closest(".listen")) res.shown = true; });
      speak(line.en, line.natural ? { who: who || "other", rate: 1, line: ref } : { who: who || "other", line: ref });
      // continuous=true only for multi-phrase or long (>=8 word) role-play answers where a learner may pause
      // mid-sentence; short lines keep continuous=false so WebKit ends cleanly without fixed-timer stop races.
      const answerWords = tr.youPhrases.map(p => p.en).join(" ").trim().split(/\s+/).filter(Boolean).length;
      const longAnswer = tr.youPhrases.length > 1 || answerWords >= 8;
      widget = mountSpeakCheck(body.querySelector("#rp-box"), {
        phrases: tr.youPhrases, line: modelRef, bar: body.querySelector("#rp-bar"),
        continuous: longAnswer,
        accept: acceptFor(tr),
        listen: tapModel ? () => res.hint : true,
        onStart: () => showMiss(""),
        onAttempt: r => {
          res.attempts++;
          if (r.pass && res.shown) res.assisted = true;
          if (!r.pass && !r.self) res.shown = true; // a miss or near miss shows the model line
          if (res.attempts === 1) res.firstPass = !!r.pass && !r.self;
          res.pass = !!r.pass; res.self = !!r.self; res.typed = !!r.typed; res.partial = !r.pass && !!r.partial; res.missing = r.missing || [];
          if (!r.self && !r.pass) miss({ pass: false, got: r.heard, typed: !!r.typed });
          setMood(scene, r.pass || r.partial ? "happy" : "listening");
          if (hintFirst && res.attempts === 1 && !res.hint && !body.querySelector("#rp-hint-btn")) {
            body.querySelector("#rp-hint").insertAdjacentHTML("afterbegin", hintBtn);
            wireHint();
          }
          if (!tapModel) showModel();
        },
        onFail: () => { if (!tapModel) showModel(); },
        onDone: () => (tr.reply ? reply(tr, turnIndex) : nextTurn()),
      });
    }

    function nextTurn() { t++; t < turns.length ? turn() : done(); }

    // The customer answers the learner's check-and-confirm question, then the role-play goes on.
    function reply(tr, turnIndex) {
      const ref = { pack: pack.id, ref: "rp-" + rp.id + "-" + turnIndex + "-reply" };
      if (ctx.onSos) ctx.onSos(null);
      if (widget) { widget.destroy(); widget = null; }
      body.innerHTML =
        '<p class="counter">🎯 <span>' + esc(rp.goal.en) + " · " + (t + 1) + "/" + turns.length + '<span class="vi">' + esc(rp.goal.vi || "") + "</span></span></p>" +
        '<div class="scene">' + avatar(who, "happy", { cls: "center", role: rp.role }) + "</div>" +
        '<div class="bubble other static"><span class="who">' + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(tr.reply.en) + '</span><span class="vi">' + esc(tr.reply.vi || "") + "</span>" +
          listenRow(tr.reply.en, who || "other", { line: ref }) + "</div>" +
        '<div class="action-bar" id="rp-cont-bar">' + button({ en: "Next", vi: "Tiếp theo", kind: "primary", id: "rp-cont", viFirst: isSimple() }) + "</div>";
      body.querySelector("#rp-cont").onclick = nextTurn;
      speak(tr.reply.en, { who: who || "other", line: ref });
    }

    function done() {
      if (ctx.onSos) ctx.onSos(null);
      const fb = buildFeedback(played, results, lv);
      fb.level = lv;
      ctx.markRoleplay(rp.id, fb);
      const offer = recordRun(pack.id, fb.reached);
      ctx.sub(1, 1);
      const standalone = !ctx.isLesson;
      const tk = pickTakeaway(played, results, pack);
      const tkLine = tk ? phraseLine(pack, tk.phrase) : null;
      const takeawayHTML = tk
        ? '<div class="card takeaway" id="rp-takeaway" data-kind="' + esc(tk.kind) + '">' +
            '<div class="label">🎯 ' + bi("One focus (30s)", "Một điểm tập trung (30 giây)") + "</div>" +
            '<p class="tk-why">' + bi(tk.en, tk.vi) + "</p>" +
            '<div class="tk-model"><b>' + esc(tk.phrase.en) + '</b><span class="vi">' + esc(tk.phrase.vi || "") + "</span>" +
              listenRow(tk.phrase.en, "you", { line: tkLine }) + "</div>" +
            '<button class="btn secondary" id="rp-tk-done"><span class="btn-txt">' + bi("I practised it ✓", "Tôi đã luyện ✓") + "</span></button>" +
          "</div>"
        : '<div class="card takeaway good" id="rp-takeaway" data-kind="clean">' +
            '<p class="tk-clean">✓ ' + bi("Nothing to fix this time — your key lines were clear. Try again tomorrow to make them stick.",
              "Lần này không có gì cần sửa — các câu chính của bạn đều rõ ràng. Ngày mai luyện lại để nhớ lâu hơn nhé.") + "</p>" +
          "</div>";
      // Honest outcome: success copy and the earned task only when the task was reached; otherwise a warm
      // "practise these lines" card with every reply that was not verified (already queued for review by markRoleplay).
      const task = fb.reached ? (taskFor(pack, rp) || { en: "You reached the goal: " + rp.goal.en, vi: "Bạn đã đạt mục tiêu: " + rp.goal.vi }) : null;
      const lineList = list => "<ul>" + list.map(p => '<li><b>' + esc(p.phrase.en) + "</b>" + bi(p.reason) + listenRow(p.phrase.en, "you", { line: phraseLine(pack, p.phrase) }) + "</li>").join("") + "</ul>";
      const queued = '<p class="tiny muted">' + bi("Added to your review.", "Đã thêm vào phần ôn tập.") + "</p>";
      body.innerHTML = '<div class="rp-intro" data-outcome="' + (fb.reached ? "reached" : "practise") + '">' +
        (fb.reached
          ? avatar(who, "happy", { cls: "lg center", say: bi("Goal reached!", "Đạt mục tiêu!") }) +
            taskLineHTML(task) +
            '<div class="card goal done"><div class="en">✓ ' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>"
          : avatar(who, "happy", { cls: "lg center", say: bi("We went through the whole scene. Let's practise these lines:", "Mình đã đi hết cảnh. Luyện thêm mấy câu này nhé:") }) +
            '<div class="card fb practice-list" id="rp-missed"><div class="label">🎯 ' + bi("Practise these lines", "Luyện thêm mấy câu này") + "</div>" +
              lineList(fb.missed) + queued + "</div>" +
            '<div class="card goal"><div class="label">' + bi("Your goal", "Mục tiêu của bạn") + '</div><div class="en">' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>") +
        '<div class="card fb good-list"><div class="label">👍 ' + bi("What went well", "Bạn đã làm tốt") + "</div><ul>" +
          fb.well.map(w => "<li>" + bi(w) + "</li>").join("") + "</ul></div>" +
        takeawayHTML + offerHTML(offer) +
        (avatar(guideId(), "happy", { cls: "sm", say: isGuest() ? bi("Guest mode: progress is not saved.", "Chế độ khách: tiến độ không được lưu.")
          : bi("Progress saved on this phone.", "Tiến độ đã được lưu trên điện thoại này.") })) +
        (standalone ? missionCardHTML(pack, missionFor(pack, rp.id)) : "") +
        '<div class="action-bar" id="rp-bar">' +
          (standalone ? '<button class="link" id="rp-again">' + bi("Try this role-play again", "Luyện lại phần đóng vai này") + "</button>" : "") +
          button({ en: standalone ? "Back to the situation" : "Next", vi: standalone ? "Về tình huống" : "Tiếp theo", kind: "primary", id: "rp-next", viFirst: isSimple() }) +
        "</div></div>";
      body.querySelector("#rp-next").onclick = () => ctx.next();
      const tkBtn = body.querySelector("#rp-tk-done");
      if (tkBtn) tkBtn.onclick = () => {
        tkBtn.disabled = true;
        tkBtn.innerHTML = '<span class="btn-txt">✓ ' + bi("Practised!", "Đã luyện!") + "</span>";
      };
      wireMissions(body, pack);
      wireOffer(offer);
      const again = body.querySelector("#rp-again");
      if (again) again.onclick = intro;
    }

    // Level offers: one tap to accept, dismissible, never automatic. Simple mode never names the level.
    function offerHTML(kind) {
      if (!kind) return "";
      const q = kind === "up" ? ["Try the harder version next time?", "Lần sau thử mức khó hơn?"] : ["Try the version with more help next time?", "Lần sau thử mức có nhiều trợ giúp hơn?"];
      return '<div class="card level-offer" id="rp-level-offer" data-offer="' + kind + '"><p class="offer-q">' + bi(q[0], q[1]) + "</p>" +
        '<div class="offer-acts">' + button({ en: "Yes, next time", vi: "Có, lần sau", kind: "secondary", id: "rp-level-yes" }) +
        '<button class="link" id="rp-level-no">' + bi("Not now", "Để sau") + "</button></div></div>";
    }
    function wireOffer(kind) {
      const card = body.querySelector("#rp-level-offer");
      if (!card) return;
      card.querySelector("#rp-level-yes").onclick = () => {
        const to = acceptOffer(pack.id, kind);
        card.innerHTML = '<p class="offer-ok">✓ ' + (to && !isSimple() ? bi("Next time: " + RP_LEVELS[to].en + ".", "Lần sau: " + RP_LEVELS[to].vi + ".") : bi("OK, next time.", "Được, lần sau nhé.")) + "</p>";
      };
      card.querySelector("#rp-level-no").onclick = () => { dismissOffer(pack.id, kind); card.remove(); };
    }

    intro();
  },
};
