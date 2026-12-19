// Admin mode (#/admin): per-profile stats, the adminConfig controls and the danger zone.
// The admin PIN is a convenience lock for a shared family phone, not security. Unlock lasts 10 minutes or until the app closes.
import * as store from "../storage.js";
import * as config from "../admin-config.js";
import { cfg, KEYS } from "../admin-config.js";
import { loadAllPacks } from "../content-loader.js";
import { toMinutes } from "../retention.js";
import { today, daysBetween } from "../date.js";
import { packLevel, LEVELS, CAPS } from "../levels.js";
import { pinPad, profileAvatar } from "./profiles.js";
import { esc, bi, button } from "./dom.js";
import { weakestType } from "../learning/weakness.js";
import { loadExplanations, typeInfo } from "../learning/explanations.js";
import { englishVoices, onVoices, speak } from "../speech/tts.js";

const UNLOCK_MS = 10 * 60 * 1000;
let unlockedUntil = 0; // in memory only: closing the app locks admin mode again
let lockTimer = null;

export const adminUnlocked = () => Date.now() < unlockedUntil;
export function lockAdmin() { unlockedUntil = 0; clearTimeout(lockTimer); }

function unlock(go) {
  unlockedUntil = Date.now() + UNLOCK_MS;
  clearTimeout(lockTimer);
  lockTimer = setTimeout(() => { unlockedUntil = 0; if (location.hash.startsWith("#/admin")) go("#/admin"); }, UNLOCK_MS);
}

const LOCK_NOTE = ["The admin PIN is only a convenience lock so learners don't change settings by accident. It is not security: anyone with this phone can clear the app's data.",
  "Mã PIN quản trị chỉ là khoá tiện lợi để người học không vô tình đổi cài đặt. Đây không phải bảo mật: ai có điện thoại này đều có thể xoá dữ liệu ứng dụng."];

export async function renderAdmin(root, go, sub, arg) {
  await loadExplanations().catch(() => {});
  if (!config.adminPinSet()) return renderSetAdminPin(root, go);
  if (!adminUnlocked()) return renderAdminPin(root, go);
  if (sub === "config") return renderConfig(root, go, arg || null);
  if (sub === "danger") return renderDanger(root, go);
  return renderDashboard(root, go);
}

// ---- PIN ----
function pinScreen(root, titleEn, titleVi, subEn, subVi) {
  root.innerHTML = '<div class="screen admin pin-screen center">' +
    '<div class="big-emoji" aria-hidden="true">🛠️</div>' +
    '<h2 id="ap-title">' + bi(titleEn, titleVi) + "</h2>" +
    '<p class="muted" id="ap-sub">' + bi(subEn, subVi) + "</p>" +
    '<div id="pin-pad"></div>' +
    '<p class="tiny muted pin-note">' + bi(...LOCK_NOTE) + "</p>" +
    '<button class="link" id="ap-back">' + bi("Back", "Quay lại") + "</button></div>";
  root.querySelector("#ap-back").onclick = () => go("#/me");
}

function renderSetAdminPin(root, go) {
  pinScreen(root, "Set an admin PIN", "Đặt mã PIN quản trị", "4 to 6 digits, then OK", "4 đến 6 số, rồi bấm OK");
  let first = null;
  const title = root.querySelector("#ap-title");
  const pad = pinPad(root.querySelector("#pin-pad"), pin => {
    if (!first) { first = pin; title.innerHTML = bi("Type the admin PIN again", "Nhập lại mã PIN quản trị"); pad.reset(); return; }
    if (pin !== first) {
      first = null;
      title.innerHTML = bi("Set an admin PIN", "Đặt mã PIN quản trị");
      return pad.reset("The two PINs were different. Start again.", "Hai mã PIN không giống nhau. Hãy làm lại.");
    }
    config.setAdminPin(pin);
    unlock(go);
    go("#/admin");
  }, { min: 4, max: 6 });
}

function renderAdminPin(root, go) {
  pinScreen(root, "Admin mode", "Chế độ quản trị", "Enter the admin PIN, then OK", "Nhập mã PIN quản trị, rồi bấm OK");
  const pad = pinPad(root.querySelector("#pin-pad"), pin => {
    if (config.checkAdminPin(pin)) { unlock(go); go(location.hash); }
    else pad.reset("That PIN does not match. Try again.", "Mã PIN không đúng. Hãy thử lại.");
  }, { min: 4, max: 6 });
}

function header(active) {
  const mins = Math.max(1, Math.ceil((unlockedUntil - Date.now()) / 60000));
  const tab = (id, hash, en, vi) => '<button class="seg-opt' + (active === id ? " on" : "") + '" data-go="' + hash + '">' + bi(en, vi) + "</button>";
  return '<div class="admin-head"><h1>🛠️ ' + bi("Admin mode", "Chế độ quản trị") + "</h1>" +
    '<p class="tiny muted">' + bi("Unlocked for " + mins + " more min, or until the app closes.", "Mở khoá thêm " + mins + " phút, hoặc đến khi đóng ứng dụng.") + "</p>" +
    '<div class="seg admin-nav">' + tab("dash", "#/admin", "Profiles", "Hồ sơ") + tab("config", "#/admin/config", "Settings", "Cài đặt") +
      tab("danger", "#/admin/danger", "Danger zone", "Vùng nguy hiểm") + "</div></div>";
}

function wireHeader(root, go) {
  root.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(b.dataset.go));
  const lk = root.querySelector("#ad-lock");
  if (lk) lk.onclick = () => { lockAdmin(); go("#/me"); };
}

// ---- dashboard ----
const isActiveDay = r => !!r && (r.goalMet || r.active || r.lessons > 0 || r.reviews > 0);

// Read-only view of a streak as of today (the stored one is only updated when that profile opens the app).
function streakToday(s) {
  const st = s.streak || {};
  if (!st.last || !st.count) return 0;
  const missed = daysBetween(st.last, today()) - 1;
  return missed > 0 && (st.freezes || 0) < missed ? 0 : st.count;
}

// Weakest area: the most frequent error type in this profile's mistake log (js/learning/), with its count.
function weakestArea(s) {
  const top = weakestType(s);
  if (!top) return null;
  const t = typeInfo(top.type);
  return { en: t.en + " · " + top.count + (top.count === 1 ? " mistake" : " mistakes"), vi: t.vi + " · " + top.count + " lỗi" };
}

export function profileStats(id) {
  const s = store.profileState(id) || {};
  const days = s.days || {};
  const packs = Object.values(s.packs || {});
  const lastActive = Object.keys(days).filter(k => isActiveDay(days[k]) || days[k].sec > 0).sort().pop() || null;
  return {
    lastActive,
    streak: streakToday(s),
    minutes: toMinutes(Object.values(days).reduce((n, d) => n + (d.sec || 0), 0)),
    lessons: packs.reduce((n, p) => n + (p.lessons || 0), 0),
    roleplays: packs.reduce((n, p) => n + (p.rp ? Object.values(p.rp).reduce((t, r) => t + (r.times || 1), 0) : (p.roleplays || []).length), 0),
    weakest: weakestArea(s),
  };
}

function renderDashboard(root, go) {
  const ps = store.profiles();
  const row = (en, vi, v, id) => '<div class="kv"><span>' + bi(en, vi) + '</span><b' + (id ? ' data-stat="' + id + '"' : "") + ">" + v + "</b></div>";
  root.innerHTML = '<div class="screen admin">' + header("dash") +
    (ps.length ? "" : '<p class="muted">' + bi("No saved profiles yet. Guest progress is never stored.", "Chưa có hồ sơ nào được lưu. Tiến độ của khách không được lưu.") + "</p>") +
    ps.map(p => {
      const st = profileStats(p.id);
      return '<section class="card admin-prof" data-prof="' + esc(p.id) + '"><div class="me-profile">' + profileAvatar(p, "lg") +
        '<div><div class="me-name">' + esc(p.name) + "</div>" +
        '<div class="tiny muted">' + bi("Last active: " + (st.lastActive || "no practice yet"), "Hoạt động gần nhất: " + (st.lastActive || "chưa luyện tập")) + "</div></div></div>" +
        '<div class="kv-list">' +
          row("Day streak", "Ngày liên tiếp", st.streak, "streak") +
          row("Total minutes", "Tổng số phút", st.minutes, "minutes") +
          row("Lessons completed", "Bài học đã xong", st.lessons, "lessons") +
          row("Role-plays completed", "Lượt đóng vai đã xong", st.roleplays, "roleplays") +
        "</div>" +
        '<div class="weak"><span class="label">' + bi("Weakest area", "Phần yếu nhất") + "</span>" +
          (st.weakest ? "<b>" + bi(st.weakest) + "</b>" : '<span class="muted" data-stat="weakest">' + bi("Not enough data yet", "Chưa đủ dữ liệu") + "</span>") + "</div>" +
        button({ en: "Settings for " + p.name, vi: "Cài đặt cho " + p.name, icon: "⚙️", kind: "secondary", attrs: 'data-go="#/admin/config/' + esc(p.id) + '"' }) +
        "</section>";
    }).join("") +
    (store.isGuest() ? button({ en: "Settings for Guest (this session)", vi: "Cài đặt cho khách (phiên này)", icon: "⚙️", kind: "secondary", attrs: 'data-go="#/admin/config/' + config.GUEST + '"' }) : "") +
    button({ en: "Lock admin mode now", vi: "Khoá chế độ quản trị ngay", icon: "🔒", kind: "secondary", id: "ad-lock" }) +
    '<p class="tiny muted">' + bi(...LOCK_NOTE) + "</p></div>";
  wireHeader(root, go);
}

// ---- configuration ----
const seg = (name, opts, cur) => '<div class="seg" role="radiogroup" data-key="' + name + '">' + opts.map(([v, en, vi]) =>
  '<button class="seg-opt' + (String(v) === String(cur) ? " on" : "") + '" role="radio" aria-checked="' + (String(v) === String(cur)) + '" data-v="' + esc(String(v)) + '">' + bi(en, vi) + "</button>").join("") + "</div>";
const toggle = (key, on, en, vi) => '<label class="toggle"><input type="checkbox" data-flag="' + key + '"' + (on ? " checked" : "") + "><span>" + bi(en, vi) + "</span></label>";
const h = (en, vi) => '<h3 class="section-h">' + bi(en, vi) + "</h3>";
const note = (en, vi) => '<p class="tiny muted">' + bi(en, vi) + "</p>";
const CAP_OPTS = Object.entries(CAPS).map(([k, c]) => [k, c.en, c.vi]);
const FONT_OPTS = [["standard", "Standard", "Tiêu chuẩn"], ["large", "Large", "Lớn"]];
const VI_OPTS = [["full", "Full VI", "Đầy đủ"], ["reduced", "Reduced VI", "Giảm bớt"], ["minimal", "Minimal VI", "Tối thiểu"]];
const VI_NOTE = ["Full: all Vietnamese shown. Reduced: translations under English lines start hidden (tap a card to show). Minimal: also hides Vietnamese under headings and buttons. Vietnamese prompts and warnings always stay.",
  "Đầy đủ: hiện toàn bộ tiếng Việt. Giảm bớt: bản dịch dưới câu tiếng Anh bị ẩn lúc đầu (chạm thẻ để xem). Tối thiểu: ẩn thêm tiếng Việt dưới tiêu đề và nút. Câu đề bài và cảnh báo tiếng Việt luôn hiện."];
const optLabel = (opts, v) => { const o = opts.find(x => String(x[0]) === String(v)); return o ? { en: o[1], vi: o[2] } : { en: String(v), vi: String(v) }; };

async function renderConfig(root, go, pid) {
  const ps = store.profiles();
  const guest = store.isGuest() ? { id: config.GUEST, name: "Guest" } : null; // this session only, like its progress
  const prof = pid ? (guest && pid === guest.id ? guest : store.getProfile(pid)) : null;
  if (pid && !prof) return go("#/admin/config");
  const packs = await loadAllPacks();
  const scopes = '<div class="seg scope-pick">' +
    '<button class="seg-opt' + (prof ? "" : " on") + '" data-go="#/admin/config">' + bi("This phone (all)", "Cả điện thoại") + "</button>" +
    ps.concat(guest ? [guest] : []).map(p => '<button class="seg-opt' + (prof && prof.id === p.id ? " on" : "") + '" data-go="#/admin/config/' + esc(p.id) + '">' + esc(p.name) + "</button>").join("") + "</div>";
  const lvl = p => '<span class="tag soft">' + LEVELS[packLevel(p)].en + "</span>";
  let body;
  if (!prof) {
    body = note("These apply to every profile on this phone right away. Pick a name above for that person's own settings.",
        "Áp dụng ngay cho mọi hồ sơ trên điện thoại này. Chọn một tên ở trên để cài riêng cho người đó.") +
      h("Situations shown on Home", "Tình huống hiện ở Trang chính") +
      '<div class="pack-toggles">' + packs.map(p => '<label class="toggle"><input type="checkbox" data-pack="' + esc(p.id) + '"' +
        (config.getGlobal("packs_hidden").includes(p.id) ? "" : " checked") + "><span>" + esc(p.icon) + " " + bi(p.title) + "</span>" + lvl(p) + "</label>").join("") + "</div>" +
      h("Daily goal for new profiles", "Mục tiêu mỗi ngày cho hồ sơ mới") +
      seg("goal_default_min", KEYS.goal_default_min.values.map(m => [m, m + " min", m + " phút"]), cfg("goal_default_min")) +
      h("Role-play level limit (default)", "Giới hạn cấp độ đóng vai (mặc định)") +
      seg("roleplay_cap", CAP_OPTS, config.getGlobal("roleplay_cap")) +
      note("Higher scenarios stay visible with a lock and the reason.", "Tình huống cấp cao hơn vẫn hiện, có khoá và lý do.") +
      h("Vietnamese support (default)", "Hỗ trợ tiếng Việt (mặc định)") +
      seg("vi_support", VI_OPTS, config.getGlobal("vi_support")) + note(...VI_NOTE) +
      h("Features", "Tính năng") +
      toggle("hints_enabled", cfg("hints_enabled"), "Hints in lessons", "Gợi ý trong bài học") +
      toggle("sos_always_visible", cfg("sos_always_visible"), "SOS card always visible in lessons", "Thẻ cứu nguy luôn hiện trong bài học") +
      toggle("sound_fx", cfg("sound_fx"), "Sound effects", "Hiệu ứng âm thanh") +
      note("Off by default. Three soft sounds only: a correct answer, a finished lesson, your turn to speak. Never a sound for a mistake, never during listening.",
        "Mặc định tắt. Chỉ ba âm nhẹ: trả lời đúng, xong bài học, đến lượt bạn nói. Không bao giờ có âm khi sai, không bao giờ khi đang nghe.") +
      toggle("speech_recognition_enabled", cfg("speech_recognition_enabled"), "Speech recognition steps", "Các bước nhận diện giọng nói") +
      note("Off = everyone self-checks; no audio goes to the browser's speech service.", "Tắt = mọi người tự kiểm tra; không gửi âm thanh tới dịch vụ giọng nói của trình duyệt.") +
      h("Voice speed (default)", "Tốc độ giọng đọc (mặc định)") +
      seg("tts_rate_default", [[0.75, "0.75× slower", "0.75× chậm hơn"], [1, "1× normal", "1× bình thường"]], cfg("tts_rate_default")) +
      h("Narrator voice", "Giọng đọc chính") +
      '<div class="voice-pick"><select id="ad-voice" aria-label="Narrator voice / Giọng đọc chính"></select>' +
        button({ en: "Test", vi: "Nghe thử", icon: "🔊", kind: "secondary", id: "ad-voice-test" }) + "</div>" +
      note("Automatic picks the best English voice on this phone. Each character still gets their own voice and pitch.",
        "Tự động chọn giọng tiếng Anh tốt nhất trên điện thoại này. Mỗi nhân vật vẫn có giọng và độ cao riêng.") +
      h("Text size", "Cỡ chữ") +
      seg("ui_font_size", FONT_OPTS, config.getGlobal("ui_font_size")) +
      h("App language", "Ngôn ngữ ứng dụng") +
      seg("ui_language", [["en", "EN first", "Tiếng Anh trước"], ["vi", "VI first", "Tiếng Việt trước"]], cfg("ui_language")) +
      h("Simple mode", "Chế độ đơn giản") +
      '<label class="toggle"><input type="checkbox" id="ad-sguest" data-flag="simple_picker_guest"' + (cfg("simple_picker_guest") ? " checked" : "") + "><span>" +
        bi("Show Guest on the Simple profile picker", "Hiện Khách ở màn chọn hồ sơ đơn giản") + "</span></label>" +
      note("The picker is simple while any profile uses Simple mode. Guest is shown there by default so learners can always try the app; turn off to hide Guest.",
        "Màn chọn hồ sơ ở dạng đơn giản khi có hồ sơ dùng Chế độ đơn giản. Khách mặc định được hiện để người học luôn vào thử được; tắt mục này để ẩn Khách.") +
      '<label class="toggle"><input type="checkbox" id="ad-gsimple" data-gflag="guest_simple_mode"' + (config.getGlobal("guest_simple_mode") ? " checked" : "") + "><span>" +
        bi("Guest starts in Simple mode", "Khách bắt đầu ở Chế độ đơn giản") + "</span></label>" +
      note("Off by default, like a new profile. Applies from the first screen of every Guest session. Only the view changes; Guest progress is still never saved.",
        "Mặc định tắt, giống hồ sơ mới. Áp dụng từ màn hình đầu tiên của mỗi phiên khách. Chỉ đổi giao diện; tiến độ của khách vẫn không bao giờ được lưu.");
  } else {
    const ovr = k => config.getOverride(prof.id, k);
    const capDef = optLabel(CAP_OPTS, config.getGlobal("roleplay_cap")), viDef = optLabel(VI_OPTS, config.getGlobal("vi_support"));
    const fontDef = optLabel(FONT_OPTS, config.getGlobal("ui_font_size"));
    body = note("Only for " + prof.name + ". \"Same as phone\" follows the settings for all profiles.",
        "Chỉ cho " + prof.name + ". \"Như cả điện thoại\" theo cài đặt chung.") +
      (prof === guest ? note("Guest settings last for this guest session only, like Guest progress.", "Cài đặt cho khách chỉ giữ trong phiên khách này, giống tiến độ của khách.") : "") +
      h("Simple mode", "Chế độ đơn giản") +
      '<label class="toggle"><input type="checkbox" id="ad-simple" data-pflag="simple_mode"' + (config.isSimple(prof.id) ? " checked" : "") + "><span>" +
        "Chế độ đơn giản / Simple mode</span></label>" +
      note("3 tabs (Review opens from Today), Vietnamese-first tab labels, large text, no welcome page. Only changes what " + prof.name + " sees: lessons, progress and review cards stay exactly the same.",
        "3 thẻ (Ôn tập mở từ Hôm nay), nhãn tiếng Việt trước, chữ lớn, bỏ trang giới thiệu. Chỉ đổi giao diện " + prof.name + " nhìn thấy: bài học, tiến độ và thẻ ôn tập giữ nguyên.") +
      h("Listening", "Nghe") +
      note("Product default for every profile, including Simple mode: each lesson opens with the scene card, then " + prof.name + " hears the whole conversation with the English hidden, " +
        "answers one meaning question (no score), and only then reads the lines. This has no switch.",
        "Mặc định của ứng dụng cho mọi hồ sơ, kể cả Chế độ đơn giản: mỗi bài mở bằng thẻ bối cảnh, rồi " + prof.name + " nghe cả đoạn hội thoại khi chữ tiếng Anh bị ẩn, " +
        "trả lời một câu hỏi về ý nghĩa (không chấm điểm), sau đó mới đọc. Không có công tắc cho phần này.") +
      h("Override: listen and pick", "Ghi đè: nghe rồi chọn") +
      seg("audio_only", [["", "Product default: English shown", "Mặc định: hiện chữ tiếng Anh"], ["true", "Override: hide English until answered", "Ghi đè: ẩn chữ tới khi trả lời"]], ovr("audio_only") === true ? "true" : "") +
      note("Product default: the listen-and-pick step and drills show the English options. The override hides them until " + prof.name + " answers; the Vietnamese stays. " + prof.name + " never sees this setting.",
        "Mặc định: bước nghe rồi chọn và bài luyện hiện chữ tiếng Anh. Ghi đè sẽ ẩn chữ cho tới khi " + prof.name + " trả lời; tiếng Việt vẫn hiện. " + prof.name + " không thấy cài đặt này.") +
      h("Daily goal", "Mục tiêu mỗi ngày") +
      seg("goal_min", KEYS.goal_min.values.map(m => [m, m + " min", m + " phút"]), cfg("goal_min", prof.id)) +
      h("Role-play level limit", "Giới hạn cấp độ đóng vai") +
      seg("roleplay_cap", [["", "Same as phone (" + capDef.en + ")", "Như cả điện thoại (" + capDef.vi + ")"]].concat(CAP_OPTS), ovr("roleplay_cap") || "") +
      h("Vietnamese support", "Hỗ trợ tiếng Việt") +
      seg("vi_support", [["", "Same as phone (" + viDef.en + ")", "Như cả điện thoại (" + viDef.vi + ")"]].concat(VI_OPTS), ovr("vi_support") || "") + note(...VI_NOTE) +
      h("Text size", "Cỡ chữ") +
      seg("ui_font_size", [config.isSimple(prof.id) ? ["", "Simple mode default (Large)", "Mặc định chế độ đơn giản (Lớn)"]
        : ["", "Same as phone (" + fontDef.en + ")", "Như cả điện thoại (" + fontDef.vi + ")"]].concat(FONT_OPTS), ovr("ui_font_size") || "") +
      h("Situations on Home for " + prof.name, "Tình huống ở Trang chính cho " + prof.name) +
      '<div class="pack-ovr">' + packs.map(p => {
        const dev = config.getGlobal("packs_hidden").includes(p.id) ? ["hidden", "đang ẩn"] : ["shown", "đang hiện"];
        const o = config.packOverride(prof.id, p.id) || "";
        return '<div class="ovr-row"><div class="ovr-name">' + esc(p.icon) + " " + bi(p.title) + lvl(p) + "</div>" +
          '<div class="seg small" data-ovr="' + esc(p.id) + '">' + [["", "Phone (" + dev[0] + ")", "Chung (" + dev[1] + ")"], ["show", "Show", "Hiện"], ["hide", "Hide", "Ẩn"]].map(([v, en, vi]) =>
            '<button class="seg-opt' + (v === o ? " on" : "") + '" data-v="' + v + '">' + bi(en, vi) + "</button>").join("") + "</div></div>";
      }).join("") + "</div>";
  }
  root.innerHTML = '<div class="screen admin">' + header("config") + scopes + body +
    '<p class="tiny muted">' + bi("Changes apply immediately and are saved on this phone only.", "Thay đổi áp dụng ngay và chỉ lưu trên điện thoại này.") + "</p></div>";
  wireHeader(root, go);
  const rerender = () => { const y = window.scrollY; renderConfig(root, go, pid).then(() => window.scrollTo(0, y)); };
  const typed = (key, raw) => KEYS[key].type === "number" ? +raw : KEYS[key].type === "boolean" ? raw === "true" : raw;
  const vs = root.querySelector("#ad-voice");
  if (vs) {
    const fill = () => {
      if (!vs.isConnected) return;
      const cur = config.getGlobal("tts_voice"), list = englishVoices();
      vs.innerHTML = '<option value="">' + esc("Automatic / Tự động") + "</option>" +
        list.map(v => '<option value="' + esc(v.id) + '"' + (v.id === cur || v.name === cur ? " selected" : "") + ">" + esc(v.name + " (" + v.lang + ")") + "</option>").join("") +
        (cur && !list.some(v => v.id === cur || v.name === cur) ? '<option value="' + esc(cur) + '" selected>' + esc(cur + " (not on this phone / không có trên máy)") + "</option>" : "");
    };
    fill();
    onVoices(fill);
    vs.onchange = () => config.setGlobal("tts_voice", vs.value || undefined);
    const p0 = packs[0], line = p0 && p0.phrases && p0.phrases[0];
    root.querySelector("#ad-voice-test").onclick = () => line && speak(line.en, { who: "you" });
  }
  root.querySelectorAll(".seg[data-key] .seg-opt").forEach(b => b.onclick = () => {
    const key = b.parentElement.dataset.key;
    if (prof) config.setProfile(prof.id, key, b.dataset.v === "" ? undefined : typed(key, b.dataset.v));
    else config.setGlobal(key, typed(key, b.dataset.v));
    rerender();
  });
  root.querySelectorAll("[data-flag]").forEach(i => i.onchange = () => config.setGlobal(i.dataset.flag, i.checked));
  root.querySelectorAll("[data-gflag]").forEach(i => i.onchange = () => config.setGlobal(i.dataset.gflag, i.checked || undefined)); // off = key removed
  root.querySelectorAll("[data-pflag]").forEach(i => i.onchange = () => { config.setProfile(prof.id, i.dataset.pflag, i.checked === config.simpleDefault(prof.id) ? undefined : i.checked); rerender(); });
  root.querySelectorAll("input[data-pack]").forEach(i => i.onchange = () => config.setPackHidden(i.dataset.pack, !i.checked));
  root.querySelectorAll("[data-ovr] .seg-opt").forEach(b => b.onclick = () => {
    config.setPackOverride(prof.id, b.parentElement.dataset.ovr, b.dataset.v || undefined);
    rerender();
  });
}

// ---- danger zone ----
function renderDanger(root, go) {
  const ps = store.profiles();
  root.innerHTML = '<div class="screen admin">' + header("danger") +
    '<p class="muted">' + bi("These cannot be undone unless you have a backup file (Me → Export backup).",
      "Không thể hoàn tác nếu bạn không có tệp sao lưu (Tôi → Xuất bản sao lưu).") + "</p>" +
    h("Reset one profile's progress", "Xoá tiến độ của một hồ sơ") +
    note("Deletes that person's streak, minutes, lessons, role-plays and review cards. Keeps their name, avatar, PIN and settings.",
      "Xoá chuỗi ngày, số phút, bài học, đóng vai và thẻ ôn tập của người đó. Giữ tên, hình đại diện, mã PIN và cài đặt.") +
    (ps.length ? ps.map(p => '<div class="danger-row">' +
      button({ en: "Reset " + p.name + "'s progress", vi: "Xoá tiến độ của " + p.name, kind: "danger", attrs: 'data-reset="' + esc(p.id) + '"' }) +
      '<div class="card danger-box" data-box="' + esc(p.id) + '" hidden><p><b>' + bi("Delete all progress for " + p.name + "?", "Xoá toàn bộ tiến độ của " + p.name + "?") + "</b></p>" +
        button({ en: "Yes, reset " + p.name, vi: "Có, xoá tiến độ của " + p.name, kind: "danger", attrs: 'data-reset-yes="' + esc(p.id) + '"' }) +
        button({ en: "Cancel", vi: "Huỷ", kind: "secondary", attrs: "data-cancel" }) + "</div></div>").join("")
      : note("No saved profiles.", "Chưa có hồ sơ nào.")) +
    '<p class="feedback good" id="dz-done" hidden></p>' +
    h("Reset ALL data on this phone", "Xoá TOÀN BỘ dữ liệu trên điện thoại này") +
    note("Deletes every profile, all progress, all settings, the admin PIN and this configuration. The app starts like new.",
      "Xoá mọi hồ sơ, toàn bộ tiến độ, mọi cài đặt, mã PIN quản trị và cấu hình này. Ứng dụng sẽ như mới cài.") +
    button({ en: "Reset ALL data", vi: "Xoá TOÀN BỘ dữ liệu", kind: "danger", id: "dz-all" }) +
    '<div class="card danger-box" id="dz-all-1" hidden><p><b>' + bi("Delete everything on this phone?", "Xoá mọi thứ trên điện thoại này?") + "</b></p>" +
      note("All " + ps.length + " profile(s) and their progress will be gone.", "Toàn bộ " + ps.length + " hồ sơ và tiến độ sẽ mất.") +
      button({ en: "Continue", vi: "Tiếp tục", kind: "danger", id: "dz-all-next" }) +
      button({ en: "Cancel", vi: "Huỷ", kind: "secondary", attrs: "data-cancel" }) + "</div>" +
    '<div class="card danger-box" id="dz-all-2" hidden><p><b>' + bi("Last check: this cannot be undone. Delete ALL data?", "Kiểm tra lần cuối: không thể hoàn tác. Xoá TOÀN BỘ dữ liệu?") + "</b></p>" +
      button({ en: "Yes, delete ALL data", vi: "Có, xoá TOÀN BỘ dữ liệu", kind: "danger", id: "dz-all-yes" }) +
      button({ en: "Cancel", vi: "Huỷ", kind: "secondary", attrs: "data-cancel" }) + "</div>" +
    "</div>";
  wireHeader(root, go);
  const show = el => { el.hidden = false; el.scrollIntoView({ block: "center" }); };
  root.querySelectorAll("[data-cancel]").forEach(b => b.onclick = () => { b.closest(".danger-box").hidden = true; });
  root.querySelectorAll("[data-reset]").forEach(b => b.onclick = () => show(root.querySelector('[data-box="' + b.dataset.reset + '"]')));
  root.querySelectorAll("[data-reset-yes]").forEach(b => b.onclick = () => {
    const p = store.getProfile(b.dataset.resetYes);
    store.resetProfileProgress(p.id);
    b.closest(".danger-box").hidden = true;
    const done = root.querySelector("#dz-done");
    done.innerHTML = bi(p.name + "'s progress was reset.", "Đã xoá tiến độ của " + p.name + ".");
    show(done);
  });
  root.querySelector("#dz-all").onclick = () => show(root.querySelector("#dz-all-1"));
  root.querySelector("#dz-all-next").onclick = () => { root.querySelector("#dz-all-1").hidden = true; show(root.querySelector("#dz-all-2")); };
  root.querySelector("#dz-all-yes").onclick = () => {
    store.wipeAllData();
    lockAdmin();
    location.hash = "#/";
    location.reload();
  };
}
