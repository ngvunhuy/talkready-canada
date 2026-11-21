// Spaced-repetition review: see Vietnamese, say the English, reveal, grade yourself.
import * as srs from "../srs.js";
import { loadPack } from "../content-loader.js";
import { countReview } from "../retention.js";
import { speak } from "../speech/tts.js";
import { esc, bi, button, phraseCard } from "./dom.js";

export async function renderReview(root, go) {
  const keys = srs.dueKeys(20);
  const cards = [];
  for (const k of keys) {
    const [packId, phraseId] = srs.splitKey(k);
    try {
      const pack = await loadPack(packId);
      const p = pack.phraseMap[phraseId];
      if (p) cards.push({ k, p, pack }); else srs.remove(packId, phraseId);
    } catch (e) { /* pack missing: keep the card for later */ }
  }
  const queue = cards.slice();
  let done = 0;

  function empty() {
    const total = srs.totalCount();
    root.innerHTML = '<div class="screen center-screen"><div class="big-emoji" aria-hidden="true">✅</div>' +
      "<h1>" + (done ? bi("Review done!", "Ôn tập xong!") : bi("Nothing to review now", "Chưa có gì cần ôn")) + "</h1>" +
      '<p class="muted">' + (total
        ? bi("Cards come back when it's time to practise them again.", "Thẻ sẽ quay lại khi đến lúc ôn lại.")
        : bi("Finish a lesson to add phrases here.", "Hoàn thành một bài học để thêm cụm từ vào đây.")) + "</p>" +
      button({ en: "Back to home", vi: "Về trang chính", kind: "primary", id: "rv-home" }) + "</div>";
    root.querySelector("#rv-home").onclick = () => go("#/home");
  }

  function show() {
    if (!queue.length) return empty();
    const { k, p, pack } = queue[0];
    root.innerHTML = '<div class="screen">' +
      '<p class="counter">' + bi(queue.length + " left", "còn " + queue.length + " thẻ") + " · " + esc(pack.icon) + " " + esc(pack.title.en) + "</p>" +
      "<h2>" + bi("Say it in English", "Nói bằng tiếng Anh") + "</h2>" +
      '<div class="card prompt-vi">' + esc(p.vi) + "</div>" +
      '<div id="rv-ans"></div>' +
      button({ en: "Show answer", vi: "Xem đáp án", kind: "primary sticky", id: "rv-show" }) + "</div>";
    root.querySelector("#rv-show").onclick = () => {
      root.querySelector("#rv-show").remove();
      root.querySelector("#rv-ans").innerHTML = phraseCard(p, { vi: false }) +
        '<p class="muted center">' + bi("How was it?", "Bạn nói thế nào?") + "</p>" +
        '<div class="grades">' +
          button({ en: "Again", vi: "Chưa nhớ", kind: "secondary grade-again", id: "g-again" }) +
          button({ en: "Good", vi: "Nhớ", kind: "primary", id: "g-good" }) +
          button({ en: "Easy", vi: "Dễ", kind: "secondary grade-easy", id: "g-easy" }) + "</div>";
      speak(p.en);
      const g = q => {
        const again = srs.grade(k, q);
        countReview();
        const c = queue.shift();
        if (again) queue.push(c); else done++;
        show();
      };
      root.querySelector("#g-again").onclick = () => g(srs.GRADES.again);
      root.querySelector("#g-good").onclick = () => g(srs.GRADES.good);
      root.querySelector("#g-easy").onclick = () => g(srs.GRADES.easy);
    };
  }
  show();
}
