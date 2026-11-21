import { esc, bi, button, listenRow } from "../../ui/dom.js";
import { speak } from "../../speech/tts.js";
import { mountSpeakCheck } from "../../ui/speak-check.js";

// Scripted role-play with a goal. The other person speaks; the learner answers with pack phrases.
export default {
  title: { en: "Role-play", vi: "Đóng vai" },
  render(body, ctx) {
    const { pack } = ctx;
    const rp = ctx.pickRoleplay();
    let t = 0;
    let widget = null;
    ctx.setCleanup(() => widget && widget.destroy());

    body.innerHTML =
      '<div class="rp-intro"><div class="big-emoji" aria-hidden="true">' + esc(rp.icon || pack.icon) + "</div>" +
      "<h2>" + bi(rp.title) + "</h2>" +
      '<div class="card goal"><div class="label">🎯 ' + bi("Your goal", "Mục tiêu của bạn") + "</div>" +
        '<div class="en">' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>" +
      '<p class="muted">' + bi("You are the " + pack.roles.you.en.toLowerCase() + ". Answer out loud.", "Bạn là " + pack.roles.you.vi.toLowerCase() + ". Hãy trả lời thành tiếng.") + "</p>" +
      button({ en: "Start", vi: "Bắt đầu", kind: "primary sticky", id: "rp-start" }) + "</div>";
    body.querySelector("#rp-start").onclick = turn;

    function turn() {
      ctx.sub(t, rp.turns.length);
      const tr = rp.turns[t];
      const hint = tr.hint && tr.hint.vi;
      body.innerHTML =
        '<p class="counter">🎯 ' + esc(rp.goal.en) + "</p>" +
        '<div class="bubble other static"><span class="who">' + esc(pack.roles.other.en) + " · " + esc(pack.roles.other.vi) + "</span>" +
          '<span class="line">' + esc(tr.other.en) + '</span><span class="vi">' + esc(tr.other.vi || "") + "</span>" +
          listenRow(tr.other.en, "other") + "</div>" +
        '<div id="rp-hint">' + (hint ? '<button class="link" id="rp-hint-btn">💡 ' + bi("Hint", "Gợi ý") + "</button>" : "") + "</div>" +
        '<div id="rp-model"></div><div id="rp-box"></div>';
      const hb = body.querySelector("#rp-hint-btn");
      if (hb) hb.onclick = () => { body.querySelector("#rp-hint").innerHTML = '<div class="card hint">💡 ' + esc(hint) + "</div>"; };
      const showModel = () => {
        body.querySelector("#rp-model").innerHTML =
          '<div class="bubble you static"><span class="who">' + bi("Model answer", "Câu mẫu") + "</span>" +
          tr.youPhrases.map(p => '<span class="line">' + esc(p.en) + '</span><span class="vi">' + (p.n ? "#" + p.n + " · " : "") + esc(p.vi) + "</span>").join("") +
          listenRow(tr.youPhrases.map(p => p.en).join(" ")) + "</div>";
      };
      widget = mountSpeakCheck(body.querySelector("#rp-box"), {
        phrases: tr.youPhrases,
        onAttempt: showModel,
        onDone: () => { t++; t < rp.turns.length ? turn() : done(); },
      });
      speak(tr.other.en, { who: "other" });
    }

    function done() {
      ctx.markRoleplay(rp.id);
      ctx.sub(1, 1);
      body.innerHTML = '<div class="rp-intro"><div class="big-emoji" aria-hidden="true">🎯</div>' +
        "<h2>" + bi("Goal reached!", "Đạt mục tiêu!") + "</h2>" +
        '<div class="card goal done"><div class="en">✓ ' + esc(rp.goal.en) + '</div><div class="vi">' + esc(rp.goal.vi) + "</div></div>" +
        button({ en: "Next", vi: "Tiếp theo", kind: "primary sticky", id: "rp-next" }) + "</div>";
      body.querySelector("#rp-next").onclick = () => ctx.next();
    }
  },
};
