// First-session hook: the learner says a real café line before anything else.
import { state, save } from "../storage.js";
import * as srs from "../srs.js";
import { loadIndex, loadPack, resolve } from "../content-loader.js";
import { speak } from "../speech/tts.js";
import { mountSpeakCheck } from "./speak-check.js";
import { esc, bi, button, listenRow } from "./dom.js";

export async function renderOnboarding(root, go) {
  const idx = await loadIndex();
  const pack = await loadPack(idx.hook.pack);
  const p = resolve(pack, idx.hook.phrase);
  let widget = null;

  root.innerHTML =
    '<div class="screen hook">' +
      '<p class="eyebrow">' + bi("TalkReady Canada", "Tiếng Anh tình huống ở Canada") + "</p>" +
      "<h1>" + bi("Say your first line at work", "Nói câu đầu tiên ở chỗ làm") + "</h1>" +
      '<p class="muted">' + bi("You work at a café counter. A customer walks in. Listen, then say:",
        "Bạn làm ở quầy cà phê. Một vị khách bước vào. Nghe rồi nói:") + "</p>" +
      '<div class="card phrase hero"><div class="en big-en">' + esc(p.en) + '</div><div class="vi">' + esc(p.vi) + "</div>" +
        listenRow(p.en) + "</div>" +
      '<div id="hook-box"></div>' +
    "</div>";

  widget = mountSpeakCheck(root.querySelector("#hook-box"), { phrases: [p], onDone: () => { widget.destroy(); success(); } });

  function success() {
    state.onboarded = true;
    srs.add(pack.id, p.id);
    save();
    root.innerHTML =
      '<div class="screen hook">' +
        '<div class="big-emoji" aria-hidden="true">🎉</div>' +
        "<h1>" + bi("You just spoke English for work!", "Bạn vừa nói tiếng Anh cho công việc!") + "</h1>" +
        '<p class="muted">' + bi("How many minutes a day do you want to practise?", "Mỗi ngày bạn muốn luyện bao nhiêu phút?") + "</p>" +
        '<div class="goal-pick">' + [5, 10, 15].map(m =>
          '<button class="goal-opt' + (state.settings.goalMin === m ? " on" : "") + '" data-m="' + m + '"><b>' + m + "</b>" + bi("min", "phút") + "</button>").join("") + "</div>" +
        button({ en: "Start the café lesson", vi: "Bắt đầu bài quầy cà phê", kind: "primary sticky", id: "hook-go" }) +
        '<button class="link" id="hook-home">' + bi("Look around first", "Xem qua ứng dụng trước") + "</button>" +
      "</div>";
    root.querySelectorAll(".goal-opt").forEach(b => b.onclick = () => {
      state.settings.goalMin = +b.dataset.m; save();
      root.querySelectorAll(".goal-opt").forEach(x => x.classList.toggle("on", x === b));
    });
    root.querySelector("#hook-go").onclick = () => go("#/lesson/" + pack.id);
    root.querySelector("#hook-home").onclick = () => go("#/home");
    speak("Great job!");
  }
}
