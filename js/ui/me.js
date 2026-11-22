// Progress and settings. All data lives only in this browser.
import { state, save, resetAll, activeProfile, isGuest, profiles, exportBackup, parseBackup, importBackup } from "../storage.js";
import { profileAvatar } from "./profiles.js";
import * as srs from "../srs.js";
import { recheckGoal, toMinutes, totalPracticeSeconds } from "../retention.js";
import { supported as recSupported } from "../speech/recognition.js";
import { supported as ttsSupported } from "../speech/tts.js";
import { goalRing, weekStrip } from "./home.js";
import { goalProgress } from "../retention.js";
import { esc, bi, button, confirmBi } from "./dom.js";
import { today } from "../date.js";

export function renderMe(root, go) {
  const lessons = Object.values(state.packs).reduce((n, p) => n + (p.lessons || 0), 0);
  const me = activeProfile();
  root.innerHTML = '<div class="screen">' + profileCard(me) + '<h1>' + bi("My progress", "Tiến độ của tôi") + "</h1>" +
    '<div class="stats">' +
      stat("🔥", state.streak.count, "Day streak", "Ngày liên tiếp") +
      stat("🏆", state.streak.best, "Best streak", "Kỷ lục") +
      stat("❄️", state.streak.freezes, "Freeze days", "Ngày được nghỉ") +
      stat("📚", lessons, "Lessons", "Bài học") +
      stat("🔁", srs.totalCount(), "Review cards", "Thẻ ôn tập") +
      stat("⏱", toMinutes(totalPracticeSeconds()), "Total minutes", "Tổng số phút đã luyện") +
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
    '<h3 class="section-h">' + bi("Backup", "Sao lưu") + "</h3>" +
    '<p class="tiny muted">' + bi("One file with every profile on this phone. Keep it private. Use it to move to a new phone.",
      "Một tệp chứa mọi hồ sơ trên điện thoại này. Hãy giữ kín. Dùng để chuyển sang điện thoại mới.") + "</p>" +
    button({ en: "Export backup", vi: "Xuất bản sao lưu", icon: "⬇️", kind: "secondary", id: "me-export" }) +
    button({ en: "Import backup", vi: "Nhập bản sao lưu", icon: "⬆️", kind: "secondary", id: "me-import" }) +
    '<input type="file" id="me-file" accept="application/json,.json" hidden>' +
    '<div id="me-import-box" class="card import-box" hidden></div>' +
    (isGuest() ? "" : button({ en: "Reset this profile's progress", vi: "Xoá tiến độ của hồ sơ này", kind: "danger", id: "me-reset" })) +
    '<p class="tiny muted center">TalkReady Canada · v2</p></div>';

  root.querySelectorAll(".goal-opt").forEach(b => b.onclick = () => {
    state.settings.goalMin = +b.dataset.m;
    recheckGoal();
    renderMe(root, go);
  });
  const rec = root.querySelector("#me-rec");
  rec.onchange = () => { state.settings.recognition = rec.checked; save(); };
  root.querySelector("#me-about").onclick = () => go("#/about");
  root.querySelector("#me-switch").onclick = () => go("#/profiles");
  const edit = root.querySelector("#me-edit");
  if (edit) edit.onclick = () => go("#/profile/edit");
  const reset = root.querySelector("#me-reset");
  if (reset) reset.onclick = () => {
    if (confirmBi("Delete all progress for " + me.name + "?", "Xoá toàn bộ tiến độ của " + me.name + "?")) { resetAll(); location.hash = "#/"; location.reload(); }
  };
  root.querySelector("#me-export").onclick = downloadBackup;
  wireImport(root, go);
}

function profileCard(p) {
  if (!p) {
    return '<section class="card me-profile"><span class="pav lg guest-ico" aria-hidden="true">👤</span><div>' +
      '<div class="me-name">' + bi("Guest", "Khách") + "</div>" +
      '<div class="tiny muted">' + bi("Progress is not saved after you leave.", "Tiến độ không được lưu sau khi bạn rời đi.") + "</div></div></section>" +
      button({ en: "Switch user", vi: "Đổi người dùng", icon: "🔄", kind: "secondary", id: "me-switch" });
  }
  return '<section class="card me-profile">' + profileAvatar(p, "lg") + "<div>" +
    '<div class="me-name">' + esc(p.name) + "</div>" +
    '<div class="tiny muted">' + (p.pin ? "🔒 " + bi("PIN on", "Có mã PIN") : bi("Saved on this phone", "Lưu trên điện thoại này")) + "</div></div></section>" +
    '<div class="row2">' + button({ en: "Switch user", vi: "Đổi người dùng", icon: "🔄", kind: "secondary", id: "me-switch" }) +
    button({ en: "Edit profile", vi: "Sửa hồ sơ", icon: "✏️", kind: "secondary", id: "me-edit" }) + "</div>";
}

function downloadBackup() {
  const blob = new Blob([JSON.stringify(exportBackup(), null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "talkready-backup-" + today() + ".json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function wireImport(root, go) {
  const file = root.querySelector("#me-file");
  const box = root.querySelector("#me-import-box");
  root.querySelector("#me-import").onclick = () => { file.value = ""; file.click(); };
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    const res = parseBackup(await f.text());
    box.hidden = false;
    if (!res.ok) {
      box.innerHTML = '<p class="feedback try">' + bi(res.error) + "</p>" +
        '<p class="tiny muted">' + bi("Nothing was changed.", "Không có gì bị thay đổi.") + "</p>";
      return;
    }
    const b = res.backup;
    const cur = profiles();
    const when = String(b.exportedAt || "").slice(0, 10);
    box.innerHTML = "<p><b>" + bi("Replace everything on this phone?", "Thay thế mọi thứ trên điện thoại này?") + "</b></p>" +
      '<p id="imp-sum">' + bi("Now on this phone: " + cur.length + " profile(s). From the backup" + (when ? " (" + when + ")" : "") + ": " + b.profiles.length + " profile(s).",
        "Hiện có: " + cur.length + " hồ sơ. Từ bản sao lưu" + (when ? " (" + when + ")" : "") + ": " + b.profiles.length + " hồ sơ.") + "</p>" +
      '<p class="tiny muted">' + esc(b.profiles.map(p => p.name).join(", ")) + "</p>" +
      '<p class="tiny muted">' + bi("All current profiles and progress will be replaced.", "Toàn bộ hồ sơ và tiến độ hiện tại sẽ bị thay thế.") + "</p>" +
      button({ en: "Yes, replace with backup", vi: "Có, thay bằng bản sao lưu", kind: "danger", id: "imp-yes" }) +
      button({ en: "Cancel", vi: "Huỷ", kind: "secondary", id: "imp-no" });
    box.scrollIntoView({ block: "center" });
    box.querySelector("#imp-no").onclick = () => { box.hidden = true; };
    box.querySelector("#imp-yes").onclick = () => {
      try { importBackup(b); } catch (e) {
        box.innerHTML = '<p class="feedback try">' + bi("Import failed. Your old data was not changed.", "Nhập thất bại. Dữ liệu cũ không bị thay đổi.") + "</p>";
        return;
      }
      go("#/home");
    };
  };
}

function stat(icon, n, en, vi) {
  return '<div class="stat"><span class="stat-ico" aria-hidden="true">' + icon + "</span><b>" + n + "</b><span>" + bi(en, vi) + "</span></div>";
}
