// Help (#/help): install, speech limits, backup, forgotten admin PIN. Read-only; Vietnamese first in Simple mode.
import { bi, biVi } from "./dom.js";
import { isSimple } from "../admin-config.js";

const SECTIONS = [
  { id: "help-install", icon: "📲", title: ["Put the app on your home screen", "Đưa ứng dụng ra màn hình chính"], steps: [
    ["Android (Chrome): tap the ⋮ menu, then “Add to Home screen” or “Install app”.", "Android (Chrome): chạm menu ⋮, rồi chọn “Thêm vào màn hình chính” hoặc “Cài đặt ứng dụng”."],
    ["iPhone or iPad (Safari): tap Share, then “Add to Home Screen”.", "iPhone hoặc iPad (Safari): chạm nút Chia sẻ, rồi chọn “Thêm vào MH chính”."],
    ["Open it once with internet. After that it works offline.", "Mở một lần khi có mạng. Sau đó dùng được khi không có mạng."],
  ] },
  { id: "help-speech", icon: "🎙️", title: ["Speaking and the microphone", "Nói và micrô"], list: [
    ["When online, your voice clip is sent to Cloudflare to transcribe and is never stored. Offline, lessons still work and you can self-check or type.", "Khi có mạng, đoạn giọng nói của bạn được gửi tới Cloudflare để chuyển thành chữ và không bao giờ lưu lại. Khi ngoại tuyến, bài học vẫn hoạt động và bạn có thể tự kiểm tra hoặc gõ chữ."],
    ["It never blocks you: after any try you can tap Try again, I said it, or Type it.", "Nó không bao giờ chặn bạn: sau mỗi lần thử, bạn có thể chọn Thử lại, Tôi đã nói, hoặc Gõ chữ."],
    ["It only listens for the key words. There is no pronunciation score.", "Ứng dụng chỉ nghe các từ chính. Không có điểm phát âm."],
  ] },
  { id: "help-voices", icon: "🔊", title: ["Make the voices sound better", "Làm giọng đọc hay hơn"],
    intro: ["The app uses the voices built into your phone. Downloading a better system voice improves every line at once.", "Ứng dụng dùng giọng đọc có sẵn trong điện thoại. Tải một giọng đọc tốt hơn của hệ thống sẽ làm mọi câu nghe hay hơn ngay."], list: [
    ["iPhone: Settings → Accessibility → Spoken Content → Voices → English. Download an Enhanced or Premium voice (a Canadian English one if listed). Then reopen the app: it uses the better voice automatically.", "iPhone: Cài đặt → Trợ năng → Nội dung được đọc → Giọng nói → Tiếng Anh. Tải một giọng Nâng cao hoặc Cao cấp (chọn giọng Anh Canada nếu có). Rồi mở lại ứng dụng: ứng dụng tự dùng giọng tốt hơn."],
    ["Android: Settings → Accessibility → Text-to-speech → Google Speech Services. Install or choose a high-quality English voice. Then reopen the app.", "Android: Cài đặt → Hỗ trợ tiếp cận → Chuyển văn bản thành giọng nói → Dịch vụ lời nói của Google. Cài hoặc chọn một giọng tiếng Anh chất lượng cao. Rồi mở lại ứng dụng."],
  ] },
  { id: "help-backup", icon: "💾", title: ["Backup: move to a new phone", "Sao lưu: chuyển sang điện thoại mới"], list: [
    ["Export backup (on Me) saves one file with every profile on this phone. Keep it private.", "Xuất bản sao lưu (ở mục Tôi) lưu một tệp chứa mọi hồ sơ trên điện thoại này. Hãy giữ kín."],
    ["Import backup (on Me, or on “Who is learning?” on a new phone) shows what is in the file first.", "Nhập bản sao lưu (ở mục Tôi, hoặc ở “Ai đang học?” trên điện thoại mới) cho xem trước nội dung tệp."],
    ["When you confirm, the file replaces all profiles and progress on this phone.", "Khi bạn đồng ý, tệp sẽ thay thế mọi hồ sơ và tiến độ trên điện thoại này."],
    ["Nothing is sent anywhere. The file stays where you save it.", "Không gửi đi đâu cả. Tệp chỉ nằm ở nơi bạn lưu."],
  ] },
  { id: "help-pin", icon: "🔑", title: ["Forgot the admin PIN?", "Quên mã PIN quản trị?"],
    intro: ["For the person who set up this phone. Learning progress is kept; only the admin settings go back to default.", "Dành cho người cài đặt điện thoại này. Tiến độ học được giữ nguyên; chỉ cài đặt quản trị trở về mặc định."], steps: [
    ["On Me, tap Export backup.", "Ở mục Tôi, chạm Xuất bản sao lưu."],
    ["Open the file in a text editor. Delete only the “adminConfig” part. Do not change anything else.", "Mở tệp bằng trình soạn văn bản. Chỉ xoá phần “adminConfig”. Không sửa gì khác."],
    ["In the browser settings, clear this site's data.", "Trong cài đặt trình duyệt, xoá dữ liệu của trang này."],
    ["Open TalkReady, tap Import backup and choose the edited file. Every profile and its progress come back, with no admin PIN.", "Mở TalkReady, chạm Nhập bản sao lưu và chọn tệp đã sửa. Mọi hồ sơ và tiến độ quay lại, không còn mã PIN quản trị."],
  ] },
];
const NOTE = ["The admin PIN is a convenience lock against accidental taps, not real security. Anyone with this phone can clear the app's data.",
  "Mã PIN quản trị chỉ là khoá tiện lợi để tránh chạm nhầm, không phải bảo mật thật. Ai có điện thoại này đều có thể xoá dữ liệu ứng dụng."];

export function renderHelp(root) {
  const t = isSimple() ? biVi : bi;
  const items = (tag, cls, rows) => "<" + tag + ' class="' + cls + '">' + rows.map(r => "<li>" + t(...r) + "</li>").join("") + "</" + tag + ">";
  root.innerHTML = '<div class="screen help">' +
    "<h1>" + t("Help", "Trợ giúp") + "</h1>" +
    SECTIONS.map(s => '<section class="card" id="' + s.id + '"><div class="label">' + s.icon + " " + t(...s.title) + "</div>" +
      (s.intro ? '<p class="tiny muted">' + t(...s.intro) + "</p>" : "") +
      (s.steps ? items("ol", "steps", s.steps) : items("ul", "help-list", s.list)) +
      (s.id === "help-pin" ? '<p class="tiny muted" id="help-pin-note">' + t(...NOTE) + "</p>" : "") + "</section>").join("") +
    "</div>";
}
