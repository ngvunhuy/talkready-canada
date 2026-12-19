// First-session hook: the learner says a real café line before anything else.
import { state, save } from "../storage.js";
import * as srs from "../srs.js";
import { loadIndex, loadPack, resolve } from "../content-loader.js";
import { speak } from "../speech/tts.js";
import { phraseLine } from "../speech/audio.js";
import { mountSpeakCheck } from "./speak-check.js";
import { esc, bi, button, listenRow } from "./dom.js";
import { avatar, setMood, guideId } from "./characters.js";

export async function renderOnboarding(root, go) {
  const idx = await loadIndex();
  const pack = await loadPack(idx.hook.pack);
  const p = resolve(pack, idx.hook.phrase);
  let widget = null;

  root.innerHTML =
    '<div class="screen hook">' +
      '<p class="eyebrow">' + bi("First line · Workplace English", "Câu đầu tiên · Tiếng Anh đi làm") + "</p>" +
      "<h1>" + bi("Say your first line at work", "Nói câu đầu tiên ở chỗ làm") + "</h1>" +
      avatar(guideId(), "listening", { say: bi("A customer walks in. You say hi first!", "Một vị khách bước vào. Bạn chào trước nhé!") }) +
      '<p class="muted">' + bi("Listen, then say:", "Nghe rồi nói:") + "</p>" +
      '<div class="card phrase hero"><div class="en big-en">' + esc(p.en) + '</div><div class="vi">' + esc(p.vi) + "</div>" +
        listenRow(p.en, "you", { line: phraseLine(pack, p) }) + "</div>" +
      '<div id="hook-box"></div>' +
    "</div>";

  widget = mountSpeakCheck(root.querySelector("#hook-box"), { phrases: [p], line: phraseLine(pack, p), onDone: () => { widget.destroy(); success(); } });

  function success() {
    state.onboarded = true;
    srs.add(pack.id, p.id);
    save();
    root.innerHTML =
      '<div class="screen hook">' +
        avatar(guideId(), "happy", { cls: "lg center", say: bi("You just spoke English for work!", "Bạn vừa nói tiếng Anh cho công việc!") }) +
        '<p class="muted center">' + bi("Now let's practise your first full workplace conversation — café or Westos Pizza.", "Giờ mình cùng luyện trọn đoạn hội thoại đi làm đầu tiên — quán cà phê hoặc Westos Pizza.") + "</p>" +
        button({ en: "Continue the lesson", vi: "Tiếp tục bài học", kind: "primary sticky", id: "hook-go" }) +
      "</div>";
    root.querySelector("#hook-go").onclick = () => go("#/lesson/" + pack.id);
    speak("Great job!");
  }
  return { destroy() { if (widget) { widget.destroy(); widget = null; } } };
}
