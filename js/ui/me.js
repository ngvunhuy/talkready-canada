// Progress and settings. All data lives only in this browser.
import { state, save, resetAll } from "../storage.js";
import * as srs from "../srs.js";
import { recheckGoal, todayRecord } from "../retention.js";
import { supported as recSupported } from "../speech/recognition.js";
import { supported as ttsSupported } from "../speech/tts.js";
import { goalRing, weekStrip } from "./home.js";
import { goalProgress } from "../retention.js";
import { bi, button, confirmBi } from "./dom.js";

export function renderMe(root, go) {
  const lessons = Object.values(state.packs).reduce((n, p) => n + (p.lessons || 0), 0);
  const practised = Object.values(state.days).reduce((n, d) => n + d.sec, 0);
  root.innerHTML = '<div class="screen"><h1>' + bi("My progress", "Tiến độ của tôi") + "</h1>" +
    '<div class="stats">' +
      stat("🔥", state.streak.count, "Day streak", "Ngày liên tiếp") +
      stat("🏆", state.streak.best, "Best streak", "Kỷ lục") +
      stat("❄️", state.streak.freezes, "Freeze days", "Ngày được nghỉ") +
      stat("📚", lessons, "Lessons", "Bài học") +
      stat("🔁", srs.totalCount(), "Review cards", "Thẻ ôn tập") +
      stat("⏱", Math.round(practised / 60), "Minutes", "Phút đã luyện") +
    "</div>" + weekStrip() +
    '<p class="tiny muted">' + bi("A freeze day keeps your streak safe if you miss a day. You earn one every 7 days (max 2).",
      "Ngày được nghỉ giữ chuỗi ngày nếu bạn lỡ một ngày. Cứ 7 ngày bạn được thêm một (tối đa 2).") + "</p>" +
    '<h3 class="section-h">' + bi("Daily goal", "Mục tiêu mỗi ngày") + "</h3>" +
    '<div class="goal-pick">' + [5, 10, 15].map(m =>
      '<button class="goal-opt' + (state.settings.goalMin === m ? " on" : "") + '" data-m="' + m + '"><b>' + m + "</b>" + bi("min", "phút") + "</button>").join("") + "</div>" +
    '<h3 class="section-h">' + bi("Speaking check", "Kiểm tra nói") + "</h3>" +
    '<label class="toggle"><input type="checkbox" id="me-rec"' + (state.settings.recognition && recSupported ? " checked" : "") + (recSupported ? "" : " disabled") + ">" +
      "<span>" + bi("Use speech recognition", "Dùng nhận diện giọng nói") + "</span></label>" +
    '<p class="tiny muted">' + (recSupported
      ? bi("Your browser sends speech to its own service to turn it into text. Turn off to self-check.", "Trình duyệt gửi giọng nói tới dịch vụ của nó để chuyển thành chữ. Tắt để tự kiểm tra.")
      : bi("Not available in this browser. You will self-check instead.", "Trình duyệt này không hỗ trợ. Bạn sẽ tự kiểm tra.")) + "</p>" +
    (ttsSupported ? "" : '<p class="feedback try">' + bi("This browser cannot speak. Try Chrome or Safari.", "Trình duyệt này không đọc được. Hãy dùng Chrome hoặc Safari.") + "</p>") +
    button({ en: "About TalkReady Canada", vi: "Giới thiệu ứng dụng", icon: "ℹ️", kind: "secondary", id: "me-about" }) +
    '<h3 class="section-h">' + bi("Privacy", "Quyền riêng tư") + "</h3>" +
    '<p class="muted">' + bi("No account. No tracking. Your progress is saved only on this phone.", "Không cần tài khoản. Không theo dõi. Tiến độ chỉ lưu trên điện thoại này.") + "</p>" +
    button({ en: "Reset all progress", vi: "Xoá toàn bộ tiến độ", kind: "danger", id: "me-reset" }) +
    '<p class="tiny muted center">TalkReady Canada · v1</p></div>';

  root.querySelectorAll(".goal-opt").forEach(b => b.onclick = () => {
    state.settings.goalMin = +b.dataset.m;
    recheckGoal();
    renderMe(root, go);
  });
  const rec = root.querySelector("#me-rec");
  rec.onchange = () => { state.settings.recognition = rec.checked; save(); };
  root.querySelector("#me-about").onclick = () => go("#/about");
  root.querySelector("#me-reset").onclick = () => {
    if (confirmBi("Delete all progress on this phone?", "Xoá toàn bộ tiến độ trên điện thoại này?")) { resetAll(); location.hash = "#/"; location.reload(); }
  };
}

function stat(icon, n, en, vi) {
  return '<div class="stat"><span class="stat-ico" aria-hidden="true">' + icon + "</span><b>" + n + "</b><span>" + bi(en, vi) + "</span></div>";
}
