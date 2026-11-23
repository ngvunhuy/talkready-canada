// Landing hero mini-demo: tap to hear a real café line, then tap to shadow it.
// Presentation only: uses the shared TTS helper, saves nothing, changes no progress.
import { speak, stop, supported as ttsSupported } from "../speech/tts.js";
import { esc, bi } from "./dom.js";
import { setMood } from "./characters.js";

const SAY_SECONDS = 3.5;

export function mountHeroDemo(el, phrase, scene, line = null) {
  let token = 0;
  el.innerHTML =
    '<div class="label">' + bi("Try it now", "Thử ngay") + "</div>" +
    '<p class="demo-sub">' + bi("A customer walks up. You say:", "Một vị khách bước tới. Bạn nói:") + "</p>" +
    '<div class="en big-en">' + esc(phrase.en) + '</div><div class="vi">' + esc(phrase.vi) + "</div>" +
    '<div class="demo-actions">' +
      '<button class="btn secondary demo-btn" id="demo-hear"><span class="btn-ico" aria-hidden="true">🔊</span><span class="btn-txt">' + bi("Tap to hear", "Chạm để nghe") + "</span></button>" +
      '<button class="btn secondary demo-btn" id="demo-shadow"><span class="btn-ico" aria-hidden="true">🗣️</span><span class="btn-txt">' + bi("Tap to shadow", "Chạm để nói theo") + "</span></button>" +
    "</div>" +
    '<div class="demo-status" id="demo-status" aria-live="polite"></div>';

  const status = el.querySelector("#demo-status");
  const shadowBtn = el.querySelector("#demo-shadow");
  const alive = t => t === token && el.isConnected;
  const show = (cls, markup) => { status.className = "demo-status " + cls; status.innerHTML = markup; };
  const noSound = () => ttsSupported ? "" :
    '<p class="tiny">' + bi("Sound is not available in this browser – read the line out loud.", "Trình duyệt này không phát được âm thanh – hãy đọc to câu này.") + "</p>";

  el.querySelector("#demo-hear").onclick = async () => {
    const t = ++token;
    setMood(scene, "greeting");
    show("hearing", '<p class="demo-msg">' + bi("Listen…", "Nghe nhé…") + "</p>" + noSound());
    await speak(phrase.en, { rate: 1, line });
    if (alive(t)) show("", '<p class="demo-msg">' + bi("Now tap “Tap to shadow” and say it with me.", "Giờ chạm “Chạm để nói theo” và nói cùng mình.") + "</p>");
  };

  shadowBtn.onclick = async () => {
    const t = ++token;
    stop();
    setMood(scene, "greeting");
    show("hearing", '<p class="demo-msg">' + bi("Listen first (slow)…", "Nghe trước (chậm)…") + "</p>" + noSound());
    await speak(phrase.en, { rate: 0.75, line });
    if (!alive(t)) return;
    setMood(scene, "listening");
    show("your-turn",
      '<p class="demo-msg"><span class="demo-mic" aria-hidden="true">🎤</span>' + bi("Your turn! Say it out loud now.", "Đến lượt bạn! Hãy nói to ngay.") + "</p>" +
      '<div class="demo-timer" aria-hidden="true"><i style="animation-duration:' + SAY_SECONDS + 's"></i></div>');
    await new Promise(r => setTimeout(r, SAY_SECONDS * 1000));
    if (!alive(t)) return;
    setMood(scene, "happy");
    show("done", '<p class="demo-msg">' + bi("Nice! That's shadowing – every lesson works like this.", "Tốt lắm! Đó là nói theo – mỗi bài học đều như vậy.") + "</p>");
    shadowBtn.querySelector(".btn-txt").innerHTML = bi("Shadow again", "Nói theo lần nữa");
  };
}
