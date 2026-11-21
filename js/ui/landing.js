// Landing page: what the app is, who it is for, one Start Learning action.
import { loadAllPacks } from "../content-loader.js";
import { state } from "../storage.js";
import { esc, bi, button } from "./dom.js";
import { avatar, guideId, characterSVG } from "./characters.js";

export async function renderLanding(root, go) {
  const packs = await loadAllPacks();
  const cast = ["ben", "chloe", "raj", "dana", "gord"];
  root.innerHTML =
    '<div class="screen landing">' +
      '<section class="hero">' +
        '<p class="eyebrow">' + bi("TalkReady Canada", "Tiếng Anh tình huống cho người Việt ở Canada") + "</p>" +
        "<h1>" + bi("Speak English at work in Canada – from day one.", "Nói tiếng Anh ở chỗ làm tại Canada – ngay từ ngày đầu.") + "</h1>" +
        avatar(guideId(), "greeting", { say: bi("Hi! I'm Mai. We'll practise real lines, out loud, 15 minutes a day.", "Chào bạn! Mình là Mai. Mình sẽ luyện câu thật, nói thành tiếng, 15 phút mỗi ngày.") }) +
        button({ en: "Start Learning", vi: "Bắt đầu học – bài quầy cà phê", icon: "▶", kind: "primary", id: "ld-start" }) +
        '<p class="tiny muted center">' + bi("Free · No sign-up · Works offline", "Miễn phí · Không cần đăng ký · Dùng được khi không có mạng") + "</p>" +
      "</section>" +
      '<section class="card"><div class="label">' + bi("Who it's for", "Dành cho ai") + "</div>" +
        "<ul class=\"ticks\">" +
          "<li>" + bi("Vietnamese newcomers starting English from zero", "Người Việt mới sang, bắt đầu tiếng Anh từ con số 0") + "</li>" +
          "<li>" + bi("People starting a job at a café counter", "Người bắt đầu làm ở quầy cà phê") + "</li>" +
          "<li>" + bi("Busy adults: short sessions, big buttons, little reading", "Người bận rộn: bài ngắn, nút lớn, ít chữ") + "</li>" +
        "</ul></section>" +
      '<section class="card"><div class="label">' + bi("How a lesson works", "Một bài học gồm gì") + "</div>" +
        '<ol class="steps">' +
          "<li><b>" + bi("Listen", "Nghe") + "</b> " + bi("to a real dialogue, normal and slow", "Nghe đoạn hội thoại thật, tốc độ thường và chậm") + "</li>" +
          "<li><b>" + bi("Practise", "Luyện") + "</b> " + bi("3–5 key chunks: pick, order, shadow, speak", "Luyện 3–5 cụm từ chính: chọn, sắp xếp, nói theo, nói") + "</li>" +
          "<li><b>" + bi("Role-play", "Đóng vai") + "</b> " + bi("with a customer – then get clear feedback", "Đóng vai với khách hàng – rồi nhận nhận xét rõ ràng") + "</li>" +
        "</ol></section>" +
      '<section class="card"><div class="label">' + bi("Meet your customers", "Gặp gỡ khách hàng") + "</div>" +
        '<div class="cast">' + cast.map(id => '<div class="cast-face">' + characterSVG(id, "greeting") + "</div>").join("") + "</div></section>" +
      '<section class="card"><div class="label">' + bi("Situations", "Tình huống") + "</div>" +
        '<div class="sit-grid">' + packs.map(p => '<div class="sit"><span aria-hidden="true">' + esc(p.icon) + "</span><span>" + bi(p.title) + "</span></div>").join("") + "</div></section>" +
      '<section class="card trust"><div class="label">' + bi("Your privacy", "Quyền riêng tư") + "</div>" +
        "<p>" + bi("No account, no ads, no tracking. Your progress and voice stay on this phone.", "Không tài khoản, không quảng cáo, không theo dõi. Tiến độ và giọng nói của bạn chỉ ở trên điện thoại này.") + "</p></section>" +
      (state.onboarded ? button({ en: "Go to my dashboard", vi: "Về trang tiến độ", kind: "secondary", id: "ld-home" }) : "") +
    "</div>";
  root.querySelector("#ld-start").onclick = () => go(state.onboarded ? "#/lesson/cafe-counter" : "#/welcome");
  const h = root.querySelector("#ld-home");
  if (h) h.onclick = () => go("#/home");
}
