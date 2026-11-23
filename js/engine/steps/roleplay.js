import { esc, bi, button, listenRow } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";
import { avatar, setMood, guideId } from "../../ui/characters.js";
import { buildFeedback } from "../roleplay-feedback.js";
import { cfg } from "../../admin-config.js";
import { isGuest } from "../../storage.js";
import { noteEvent } from "../../learning/mistakes.js";
import { shortCard } from "../../learning/card.js";
import { typeInfo } from "../../learning/explanations.js";
import { getRepairCard, repairCardHTML } from "../../ui/repair-card.js";
import { acceptFor, offScriptTag } from "../off-script.js";
import { taskFor, taskLineHTML, missionFor, missionCardHTML, wireMissions } from "../../learning/real-world.js";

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
    ctx.setCleanup(() => widget && widget.destroy());

    function intro() {
      t = 0; results = [];
      body.innerHTML =
        '<div class="rp-intro">' +
        (avatar(who, rp.turns[0].mood || baseMood, { cls: "lg center", role: rp.role }) || '<div class="big-emoji" aria-hidden="true">' + esc(rp.icon || pack.icon) + "</div>") +
        "<h2>" + bi(rp.title) + "</h2>" +
        '<div class="card goal"><div class="label">🎯 ' + bi("Your goal", "Mục tiêu của bạn") + "</div>" +
          '<div class="en">' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>" +
        '<p class="muted">' + bi("You are the " + pack.roles.you.en.toLowerCase() + ". Answer out loud.", "Bạn là " + pack.roles.you.vi.toLowerCase() + ". Hãy trả lời thành tiếng.") + "</p>" +
        button({ en: "Start", vi: "Bắt đầu", kind: "primary sticky", id: "rp-start" }) + "</div>";
      body.querySelector("#rp-start").onclick = turn;
    }

    function turn() {
      ctx.sub(t, rp.turns.length);
      const tr = rp.turns[t];
      const mood = tr.mood || baseMood;
      const res = { attempts: 0, firstPass: false, pass: false, self: false, hint: false, sos: false, missing: [], miss: null };
      results[t] = res;
      const hint = cfg("hints_enabled") && tr.hint && tr.hint.vi;
      body.innerHTML =
        '<p class="counter">🎯 <span>' + esc(rp.goal.en) + " · " + (t + 1) + "/" + rp.turns.length + '<span class="vi">' + esc(rp.goal.vi || "") + "</span></span></p>" +
        '<div class="scene">' + avatar(who, mood, { cls: "center", role: rp.role }) + "</div>" +
        '<div class="bubble other static"><span class="who">' + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(tr.other.en) + '</span><span class="vi">' + esc(tr.other.vi || "") + "</span>" +
          listenRow(tr.other.en, "other") + "</div>" +
        offTag(tr) +
        '<div id="rp-hint">' + (hint ? '<button class="link" id="rp-hint-btn">💡 ' + bi("Hint", "Gợi ý") + "</button>" : "") +
          (pack.sosPhrases.length ? '<button class="link" id="rp-sos-btn">🆘 ' + bi("I'm stuck", "Tôi bị bí") + "</button>" : "") +
          (getRepairCard() ? '<button class="link" id="rp-repair-btn" aria-expanded="false">❓ ' + bi("Don't understand?", "Không hiểu?") + "</button>" : "") + "</div>" +
        '<div id="rp-repair"></div><div id="rp-sos"></div><div id="rp-explain"></div><div id="rp-model"></div><div id="rp-box"></div>';
      const you = tr.youPhrases;
      // Communication mistake: this turn needed a hint or SOS, or the goal line was not said. One per turn.
      const miss = ev => {
        if (res.miss) return showMiss(shortCard(Object.assign({}, res.miss, "got" in ev ? { got: ev.got || "", via: ev.typed ? "typed" : ev.got ? "heard" : null } : {})));
        res.miss = noteEvent({ kind: "roleplay", packId: pack.id, scenarioId: rp.id, phraseId: you[0].id, expected: you.map(p => p.en).join(" "),
          meaning: you.map(p => p.vi).join(" "), got: ev.got || "", typed: ev.typed, hint: ev.hint, sos: ev.sos, pass: ev.pass, self: ev.self,
          meta: { rp: rp.id, turn: t, other: { en: tr.other.en, vi: tr.other.vi || "" }, character: who } });
        showMiss();
      };
      const showMiss = (html = res.miss ? shortCard(res.miss) : "") => { body.querySelector("#rp-explain").innerHTML = html; };
      const scene = body.querySelector(".scene");
      const hb = body.querySelector("#rp-hint-btn");
      if (hb) hb.onclick = () => { res.hint = true; hb.outerHTML = '<div class="card hint">💡 ' + esc(hint) + "</div>"; miss({ hint: true }); };
      const sb = body.querySelector("#rp-sos-btn");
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
      const showModel = () => {
        body.querySelector("#rp-model").innerHTML =
          '<div class="bubble you static"><span class="who">' + bi("Model answer", "Câu mẫu") + "</span>" +
          tr.youPhrases.map(p => '<span class="line">' + esc(p.en) + '</span><span class="vi">' + (p.n ? "#" + p.n + " · " : "") + esc(p.vi) + "</span>").join("") +
          listenRow(tr.youPhrases.map(p => p.en).join(" ")) + "</div>";
      };
      widget = mountSpeakCheck(body.querySelector("#rp-box"), {
        phrases: tr.youPhrases,
        accept: acceptFor(tr),
        onStart: () => showMiss(""),
        onAttempt: r => {
          res.attempts++;
          if (res.attempts === 1) res.firstPass = !!r.pass && !r.self;
          res.pass = !!r.pass; res.self = !!r.self; res.typed = !!r.typed; res.missing = r.missing || [];
          if (!r.self && !r.pass) miss({ pass: false, got: r.heard, typed: !!r.typed });
          setMood(scene, r.pass || r.partial ? "happy" : "listening");
          showModel();
        },
        onFail: showModel,
        onDone: () => (tr.reply ? reply(tr) : nextTurn()),
      });
      speak(tr.other.en, { who: "other" });
    }

    function nextTurn() { t++; t < rp.turns.length ? turn() : done(); }

    // The customer answers the learner's check-and-confirm question, then the role-play goes on.
    function reply(tr) {
      if (widget) { widget.destroy(); widget = null; }
      body.innerHTML =
        '<p class="counter">🎯 <span>' + esc(rp.goal.en) + " · " + (t + 1) + "/" + rp.turns.length + '<span class="vi">' + esc(rp.goal.vi || "") + "</span></span></p>" +
        '<div class="scene">' + avatar(who, "happy", { cls: "center", role: rp.role }) + "</div>" +
        '<div class="bubble other static"><span class="who">' + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(tr.reply.en) + '</span><span class="vi">' + esc(tr.reply.vi || "") + "</span>" +
          listenRow(tr.reply.en, "other") + "</div>" +
        button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "rp-cont" });
      body.querySelector("#rp-cont").onclick = nextTurn;
      speak(tr.reply.en, { who: "other" });
    }

    function done() {
      const fb = buildFeedback(rp, results);
      ctx.markRoleplay(rp.id, fb);
      ctx.sub(1, 1);
      const standalone = !ctx.isLesson;
      const types = {};
      results.forEach(r => { if (r && r.miss) types[r.miss.errorType] = (types[r.miss.errorType] || 0) + 1; });
      const top = Object.entries(types).sort((a, b) => b[1] - a[1])[0];
      const ti = top && typeInfo(top[0]);
      const typeLine = '<div class="card fb type-line"><div class="label">🧭 ' + bi("Most common mistake type", "Loại lỗi gặp nhiều nhất") + "</div>" +
        (ti ? "<p>" + ti.icon + " " + bi(ti.en, ti.vi) + ' · <a href="#/drill/' + top[0] + '" class="link" id="rp-drill">' + bi("Practise my mistakes", "Luyện lại lỗi của tôi") + "</a></p>"
          : "<p>" + bi("No mistakes noted in this role-play.", "Không ghi nhận lỗi nào trong phần đóng vai này.") + "</p>") + "</div>";
      body.innerHTML = '<div class="rp-intro">' +
        avatar(who, "happy", { cls: "lg center", say: bi("Goal reached!", "Đạt mục tiêu!") }) +
        '<div class="card goal done"><div class="en">✓ ' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>" +
        taskLineHTML(taskFor(pack, rp)) +
        '<div class="card fb good-list"><div class="label">👍 ' + bi("What went well", "Bạn đã làm tốt") + "</div><ul>" +
          fb.well.map(w => "<li>" + bi(w) + "</li>").join("") + "</ul></div>" +
        '<div class="card fb practice-list"><div class="label">🎯 ' + bi("Practise next", "Cần luyện thêm") + "</div>" +
          (fb.practice.length
            ? "<ul>" + fb.practice.map(p => '<li><b>' + esc(p.phrase.en) + "</b>" + bi(p.reason) + listenRow(p.phrase.en) + "</li>").join("") + "</ul>" +
              (isGuest() ? "" : '<p class="tiny muted">' + bi("Added to your review.", "Đã thêm vào phần ôn tập.") + "</p>")
            : '<p>' + bi("Nothing to fix this time. Do it again tomorrow to make it stick.", "Lần này không có gì cần sửa. Ngày mai luyện lại để nhớ lâu hơn.") + "</p>") +
        "</div>" + typeLine +
        (avatar(guideId(), "happy", { cls: "sm", say: isGuest() ? bi("Guest mode: progress is not saved.", "Chế độ khách: tiến độ không được lưu.")
          : bi("Progress saved on this phone.", "Tiến độ đã được lưu trên điện thoại này.") })) +
        (standalone ? missionCardHTML(pack, missionFor(pack, rp.id)) : "") +
        (standalone ? '<button class="link" id="rp-again">' + bi("Try this role-play again", "Luyện lại phần đóng vai này") + "</button>" : "") +
        button({ en: standalone ? "Back to the situation" : "Next", vi: standalone ? "Về tình huống" : "Tiếp theo", kind: "primary sticky", id: "rp-next" }) + "</div>";
      body.querySelector("#rp-next").onclick = () => ctx.next();
      wireMissions(body, pack);
      const again = body.querySelector("#rp-again");
      if (again) again.onclick = intro;
    }

    intro();
  },
};
