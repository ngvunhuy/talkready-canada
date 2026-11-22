import { esc, bi, button, listenRow } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";
import { avatar, setMood, guideId } from "../../ui/characters.js";
import { buildFeedback } from "../roleplay-feedback.js";
import { cfg } from "../../admin-config.js";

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
        (avatar(who, rp.turns[0].mood || baseMood, { cls: "lg center" }) || '<div class="big-emoji" aria-hidden="true">' + esc(rp.icon || pack.icon) + "</div>") +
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
      const res = { attempts: 0, firstPass: false, pass: false, self: false, hint: false, missing: [] };
      results[t] = res;
      const hint = cfg("hints_enabled") && tr.hint && tr.hint.vi;
      body.innerHTML =
        '<p class="counter">🎯 ' + esc(rp.goal.en) + " · " + (t + 1) + "/" + rp.turns.length + "</p>" +
        '<div class="scene">' + avatar(who, mood, { cls: "center" }) + "</div>" +
        '<div class="bubble other static"><span class="who">' + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(tr.other.en) + '</span><span class="vi">' + esc(tr.other.vi || "") + "</span>" +
          listenRow(tr.other.en, "other") + "</div>" +
        '<div id="rp-hint">' + (hint ? '<button class="link" id="rp-hint-btn">💡 ' + bi("Hint", "Gợi ý") + "</button>" : "") + "</div>" +
        '<div id="rp-model"></div><div id="rp-box"></div>';
      const scene = body.querySelector(".scene");
      const hb = body.querySelector("#rp-hint-btn");
      if (hb) hb.onclick = () => { res.hint = true; body.querySelector("#rp-hint").innerHTML = '<div class="card hint">💡 ' + esc(hint) + "</div>"; };
      const showModel = () => {
        body.querySelector("#rp-model").innerHTML =
          '<div class="bubble you static"><span class="who">' + bi("Model answer", "Câu mẫu") + "</span>" +
          tr.youPhrases.map(p => '<span class="line">' + esc(p.en) + '</span><span class="vi">' + (p.n ? "#" + p.n + " · " : "") + esc(p.vi) + "</span>").join("") +
          listenRow(tr.youPhrases.map(p => p.en).join(" ")) + "</div>";
      };
      widget = mountSpeakCheck(body.querySelector("#rp-box"), {
        phrases: tr.youPhrases,
        onAttempt: r => {
          res.attempts++;
          if (res.attempts === 1) res.firstPass = !!r.pass && !r.self;
          res.pass = !!r.pass; res.self = !!r.self; res.typed = !!r.typed; res.missing = r.missing || [];
          setMood(scene, r.pass || r.partial ? "happy" : "listening");
          showModel();
        },
        onFail: showModel,
        onDone: () => { t++; t < rp.turns.length ? turn() : done(); },
      });
      speak(tr.other.en, { who: "other" });
    }

    function done() {
      const fb = buildFeedback(rp, results);
      ctx.markRoleplay(rp.id, fb);
      ctx.sub(1, 1);
      const standalone = !ctx.isLesson;
      body.innerHTML = '<div class="rp-intro">' +
        avatar(who, "happy", { cls: "lg center", say: bi("Goal reached!", "Đạt mục tiêu!") }) +
        '<div class="card goal done"><div class="en">✓ ' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>" +
        '<div class="card fb good-list"><div class="label">👍 ' + bi("What went well", "Bạn đã làm tốt") + "</div><ul>" +
          fb.well.map(w => "<li>" + bi(w) + "</li>").join("") + "</ul></div>" +
        '<div class="card fb practice-list"><div class="label">🎯 ' + bi("Practise next", "Cần luyện thêm") + "</div>" +
          (fb.practice.length
            ? "<ul>" + fb.practice.map(p => '<li><b>' + esc(p.phrase.en) + "</b>" + bi(p.reason) + listenRow(p.phrase.en) + "</li>").join("") + "</ul>" +
              '<p class="tiny muted">' + bi("Added to your review.", "Đã thêm vào phần ôn tập.") + "</p>"
            : '<p>' + bi("Nothing to fix this time. Do it again tomorrow to make it stick.", "Lần này không có gì cần sửa. Ngày mai luyện lại để nhớ lâu hơn.") + "</p>") +
        "</div>" +
        (avatar(guideId(), "happy", { cls: "sm", say: bi("Progress saved on this phone.", "Tiến độ đã được lưu trên điện thoại này.") })) +
        (standalone ? '<button class="link" id="rp-again">' + bi("Try this role-play again", "Luyện lại phần đóng vai này") + "</button>" : "") +
        button({ en: standalone ? "Done" : "Next", vi: standalone ? "Xong" : "Tiếp theo", kind: "primary sticky", id: "rp-next" }) + "</div>";
      body.querySelector("#rp-next").onclick = () => ctx.next();
      const again = body.querySelector("#rp-again");
      if (again) again.onclick = intro;
    }

    intro();
  },
};
