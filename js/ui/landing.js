// Landing page: what the app is, who it is for, one Start Learning action.
import { loadAllPacks, loadIndex, resolve } from "../content-loader.js";
import { state } from "../storage.js";
import { esc, bi, button } from "./dom.js";
import { guideId, characterSVG } from "./characters.js";
import { mountHeroDemo } from "./hero-demo.js";

// Inline café scene (back wall, menu board, shelf, counter, cup) behind the guide. No image files.
const WALL = '<svg class="hero-art" viewBox="0 0 400 270" preserveAspectRatio="xMidYMax slice" aria-hidden="true">' +
  '<rect x="22" y="58" width="104" height="84" rx="10" fill="var(--board)"/><rect x="22" y="58" width="104" height="84" rx="10" fill="none" stroke="#8b532d" stroke-width="5"/>' +
  '<g fill="#f6efe2" opacity=".85"><rect x="36" y="74" width="46" height="5" rx="2.5"/><rect x="36" y="88" width="62" height="4" rx="2"/><rect x="36" y="100" width="54" height="4" rx="2"/><rect x="36" y="112" width="66" height="4" rx="2"/><rect x="36" y="124" width="40" height="4" rx="2"/></g>' +
  '<rect x="100" y="70" width="14" height="10" rx="3" fill="#e8562a"/>' +
  '<g transform="translate(296 52)"><rect width="82" height="82" rx="41" fill="#fff6ea"/><rect x="5" y="5" width="72" height="72" rx="36" fill="#cfe4ef"/>' +
  '<path d="M41 18 l4 8 5-3 -1 9 6-4 2 4 7 1 -4 5 3 3 -11 7 1 4 -10-1 v9 h-4 v-9 l-10 1 1-4 -11-7 3-3 -4-5 7-1 2-4 6 4 -1-9 5 3z" fill="var(--primary)"/></g>' +
  '<rect x="270" y="160" width="118" height="7" rx="3" fill="#8b532d"/>' +
  '<g fill="#fffdf9" stroke="#c9b9a6" stroke-width="2"><rect x="282" y="140" width="18" height="20" rx="4"/><rect x="308" y="136" width="20" height="24" rx="4"/><rect x="336" y="142" width="16" height="18" rx="4"/></g>' +
  '<rect x="358" y="128" width="20" height="32" rx="6" fill="var(--success)"/>' +
  '<path d="M200 0 v30" stroke="#6b4a33" stroke-width="2"/><path d="M184 44 q16 -20 32 0 z" fill="#f2b84b"/>' +
  '<g fill="#a86b3f" opacity=".5"><rect x="40" y="168" width="54" height="7" rx="3"/></g>' +
  "</svg>";
const COUNTER = '<svg viewBox="0 0 400 80" preserveAspectRatio="none" aria-hidden="true">' +
  '<rect x="0" y="0" width="400" height="12" rx="4" fill="var(--wood-top)"/><rect x="0" y="10" width="400" height="70" fill="var(--wood)"/>' +
  '<g stroke="var(--wood-2)" stroke-width="3" opacity=".55"><path d="M0 34 H400"/><path d="M0 58 H400"/></g>' +
  '<g fill="var(--wood-2)" opacity=".5"><rect x="70" y="18" width="4" height="62"/><rect x="200" y="18" width="4" height="62"/><rect x="330" y="18" width="4" height="62"/></g>' +
  "</svg>";
const CUP = '<svg class="hero-cup" viewBox="0 0 48 56" aria-hidden="true">' +
  '<g class="steam" fill="none" stroke="#c9bfb2" stroke-width="2.6" stroke-linecap="round">' +
  '<path class="s1" d="M17 16 q-4 -6 0 -12"/><path class="s2" d="M26 16 q4 -6 0 -12"/></g>' +
  '<path d="M8 22 H38 L35 50 Q34 54 30 54 H16 Q12 54 11 50 Z" fill="#fff" stroke="#3a2a20" stroke-width="2"/>' +
  '<path d="M10 32 H36 L35 40 H11 Z" fill="#c8302a"/>' +
  '<path d="M38 27 q9 0 8 8 q-1 7 -10 7" fill="none" stroke="#3a2a20" stroke-width="2"/></svg>';

export async function renderLanding(root, go) {
  const packs = await loadAllPacks();
  const cast = ["ben", "chloe", "raj", "dana", "gord"];
  root.innerHTML =
    '<div class="screen landing">' +
      '<section class="hero">' +
        '<p class="eyebrow">' + bi("TalkReady Canada", "Tiếng Anh tình huống cho người Việt ở Canada") + "</p>" +
        "<h1>" + bi("Practise real café English for your job in Canada.", "Luyện tiếng Anh thật ở quầy cà phê cho công việc tại Canada.") + "</h1>" +
        '<div class="hero-scene" id="hero-scene">' +
          WALL +
          '<div class="char hero-mai" data-char="' + esc(guideId()) + '" data-mood="greeting"><div class="char-art">' + characterSVG(guideId(), "greeting") + "</div></div>" +
          '<div class="hero-counter" aria-hidden="true">' + COUNTER + "</div>" + CUP +
        "</div>" +
        '<div class="char-say hero-say">' + bi("Hi! I'm Mai. Let's practise one real café line together – right now, no sign-up.", "Chào bạn! Mình là Mai. Mình cùng luyện một câu thật ở quán cà phê nhé – ngay bây giờ, không cần đăng ký.") + "</div>" +
        '<div class="card demo" id="hero-demo"></div>' +
        button({ en: "Start the café lesson", vi: "Bắt đầu bài quầy cà phê", icon: "▶", kind: "primary", id: "ld-start" }) +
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
  const idx = await loadIndex();
  const cafe = packs.find(p => p.id === idx.hook.pack);
  const line = cafe && resolve(cafe, idx.hook.phrase);
  const demo = root.querySelector("#hero-demo");
  if (line) mountHeroDemo(demo, line, root.querySelector("#hero-scene"));
  else demo.remove();
  root.querySelector("#ld-start").onclick = () => go(state.onboarded ? "#/lesson/cafe-counter" : "#/welcome");
  const h = root.querySelector("#ld-home");
  if (h) h.onclick = () => go("#/home");
}
