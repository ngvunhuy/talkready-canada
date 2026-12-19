// Profile picker, add-profile form, PIN entry, migration prompt and profile editing.
// The PIN is only a convenience lock against accidental taps, never a security feature.
import * as store from "../storage.js";
import { reconcileStreak, toMinutes } from "../retention.js";
import { esc, bi, biVi, button } from "./dom.js";
import { characterSVG, getCharacter } from "./characters.js";
import { backupControls, wireBackup } from "./backup.js";
import { cfg, simplePicker } from "../admin-config.js";

export const COLORS = ["#d62828", "#1f7a4d", "#2b6cb0", "#8e44ad", "#d97706", "#0f766e"];
const CHARS = ["mai", "ben", "chloe", "raj", "dana", "priya", "leo", "nora", "omar", "lucie"];
const DEFAULT_AVATAR = "color:0";

export const PIN_NOTE = ["The PIN only stops accidental taps on the wrong profile. It is not a security feature.",
  "Mã PIN chỉ để tránh bấm nhầm hồ sơ. Đây không phải tính năng bảo mật."];

function initials(name) {
  const w = String(name || "?").trim().split(/\s+/).filter(Boolean);
  const first = s => Array.from(s)[0] || "";
  return (first(w[0] || "?") + (w.length > 1 ? first(w[w.length - 1]) : "")).toUpperCase();
}

// Avatar markup for a profile (or a raw avatar value with a name for the initials).
export function avatarMarkup(avatar, name, cls = "") {
  const v = String(avatar || DEFAULT_AVATAR);
  if (v.startsWith("char:") && getCharacter(v.slice(5))) {
    return '<span class="pav char ' + cls + '" aria-hidden="true">' + characterSVG(v.slice(5), "happy").replace('viewBox="0 0 200 200"', 'viewBox="40 24 120 120"') + "</span>";
  }
  const c = COLORS[+v.slice(6)] || COLORS[0];
  return '<span class="pav ' + cls + '" style="background:' + c + '" aria-hidden="true">' + esc(initials(name)) + "</span>";
}
export const profileAvatar = (p, cls) => p ? avatarMarkup(p.avatar, p.name, cls) : "";

function avatarPicker(value, name) {
  const opts = COLORS.map((_, i) => "color:" + i).concat(CHARS.filter(getCharacter).map(id => "char:" + id));
  return '<div class="av-pick" role="radiogroup" aria-label="Avatar">' + opts.map(o =>
    '<button type="button" class="av-opt' + (o === value ? " on" : "") + '" role="radio" aria-checked="' + (o === value) + '" data-av="' + o + '">' +
    avatarMarkup(o, name) + "</button>").join("") + "</div>";
}

// Wires the name field + avatar grid; returns a getter for the current values.
function wireProfileForm(root, initial) {
  let av = initial.avatar || DEFAULT_AVATAR;
  const input = root.querySelector("#pf-name");
  const grid = root.querySelector("#pf-av");
  const draw = () => {
    grid.innerHTML = avatarPicker(av, input.value || "?");
    grid.querySelectorAll(".av-opt").forEach(b => b.onclick = () => { av = b.dataset.av; draw(); });
  };
  input.addEventListener("input", draw);
  draw();
  return () => ({ name: input.value.trim(), avatar: av });
}

const formFields = (name, labelEn, labelVi) =>
  '<label class="field"><span class="field-l">' + bi(labelEn, labelVi) + "</span>" +
  '<input id="pf-name" type="text" maxlength="24" autocomplete="off" autocapitalize="words" value="' + esc(name) + '"></label>' +
  '<div class="field-l">' + bi("Pick an avatar", "Chọn hình đại diện") + "</div><div id=\"pf-av\"></div>" +
  '<p class="feedback try" id="pf-err" hidden>' + bi("Please type a name.", "Vui lòng nhập tên.") + "</p>";

export function enterProfile(id, go) {
  store.activate(id);
  reconcileStreak();
  go("#/");
}

// ---- picker ----
export function renderPicker(root, go) {
  if (simplePicker()) return renderSimplePicker(root, go);
  const ps = store.profiles();
  const cur = store.activeProfile();
  const last = store.lastUsedId();
  const full = ps.length >= store.MAX_PROFILES;
  root.innerHTML = '<div class="screen picker">' +
    "<h1>" + bi("Who is learning?", "Ai đang học?") + "</h1>" +
    (ps.length ? "" : '<p class="muted">' + bi("Make a profile so your progress is saved on this phone. No account needed.",
      "Tạo hồ sơ để lưu tiến độ trên điện thoại này. Không cần tài khoản.") + "</p>") +
    '<div class="pick-grid">' +
    ps.map(p => '<button class="pick-tile' + (cur && cur.id === p.id ? " current" : "") + '" data-id="' + esc(p.id) + '">' +
      profileAvatar(p, "lg") + '<b class="pick-name">' + esc(p.name) + "</b>" +
      (p.pin ? '<span class="pick-sub">🔒 ' + bi("PIN", "Mã PIN") + "</span>"
        : p.id === last ? '<span class="pick-sub">' + bi("Last used", "Dùng gần nhất") + "</span>" : "") + "</button>").join("") +
    '<button type="button" class="pick-tile add' + (full ? " disabled" : "") + '" id="pk-add"' + (full ? ' disabled aria-disabled="true"' : "") + '>' +
      '<span class="pav lg add-ico" aria-hidden="true">+</span><b class="pick-name">' + bi("Add someone", "Thêm người") + "</b>" +
      (full ? '<span class="pick-sub">' + bi("Limit reached (6/6)", "Đã đạt tối đa (6/6)") + "</span>" : "") + "</button>" +
    '<button class="pick-tile guest' + (store.isGuest() ? " current" : "") + '" id="pk-guest"><span class="pav lg guest-ico" aria-hidden="true">👤</span><b class="pick-name">' +
      bi("Guest", "Khách") + '</b><span class="pick-sub">' + bi("Not saved", "Không lưu") + "</span></button>" +
    "</div>" +
    (full ? '<p class="tiny muted" id="pk-limit">' + bi("This phone has reached the 6-profile limit.", "Điện thoại này đã đạt giới hạn 6 hồ sơ.") + "</p>" : "") +
    '<p class="tiny muted">' + bi("Profiles are saved only on this phone.", "Hồ sơ chỉ được lưu trên điện thoại này.") + "</p>" +
    (ps.length || store.isGuest() ? "" : '<h3 class="section-h">' + bi("New phone?", "Điện thoại mới?") + "</h3>" + backupControls({ exportBtn: false })) +
    "</div>";
  root.querySelectorAll(".pick-tile[data-id]").forEach(b => b.onclick = () => {
    const p = store.getProfile(b.dataset.id);
    if (cur && cur.id === p.id) return go("#/home");
    if (p.pin) return go("#/profiles/pin/" + p.id);
    enterProfile(p.id, go);
  });
  if (!ps.length && !store.isGuest()) wireBackup(root, go);
  const add = root.querySelector("#pk-add");
  if (add && !full) add.onclick = () => go("#/profiles/new");
  root.querySelector("#pk-guest").onclick = () => {
    if (!store.isGuest()) store.startGuest({ goalMin: cfg("goal_default_min") });
    go("#/");
  };
}

// Simple picker: avatar + name, Add someone (up to MAX_PROFILES), no backup import, Guest shown by default
// (admin can hide via simple_picker_guest). A profile without a PIN opens straight to Home.
function renderSimplePicker(root, go) {
  const ps = store.profiles();
  const cur = store.activeProfile();
  const guest = cfg("simple_picker_guest");
  const full = ps.length >= store.MAX_PROFILES;
  root.innerHTML = '<div class="screen picker simple-picker">' +
    "<h1>" + biVi("Who is learning?", "Ai đang học?") + "</h1>" +
    '<div class="pick-grid">' +
    ps.map(p => '<button class="pick-tile' + (cur && cur.id === p.id ? " current" : "") + '" data-id="' + esc(p.id) + '">' +
      profileAvatar(p, "lg") + '<b class="pick-name">' + esc(p.name) + "</b></button>").join("") +
    '<button type="button" class="pick-tile add' + (full ? " disabled" : "") + '" id="pk-add"' + (full ? ' disabled aria-disabled="true"' : "") + '>' +
      '<span class="pav lg add-ico" aria-hidden="true">+</span><b class="pick-name">' + biVi("Add someone", "Thêm người") + "</b>" +
      (full ? '<span class="pick-sub">' + biVi("Limit reached (6/6)", "Đã đạt tối đa (6/6)") + "</span>" : "") + "</button>" +
    (guest ? '<button class="pick-tile guest' + (store.isGuest() ? " current" : "") + '" id="pk-guest"><span class="pav lg guest-ico" aria-hidden="true">👤</span><b class="pick-name">' +
      biVi("Guest", "Khách") + "</b></button>" : "") +
    "</div>" +
    (full ? '<p class="tiny muted" id="pk-limit">' + biVi("This phone has reached the 6-profile limit.", "Điện thoại này đã đạt giới hạn 6 hồ sơ.") + "</p>" : "") +
    "</div>";
  root.querySelectorAll(".pick-tile[data-id]").forEach(b => b.onclick = () => {
    const p = store.getProfile(b.dataset.id);
    if (cur && cur.id === p.id) return go("#/home");
    if (p.pin) return go("#/profiles/pin/" + p.id);
    enterProfile(p.id, go);
  });
  const add = root.querySelector("#pk-add");
  if (add && !full) add.onclick = () => go("#/profiles/new");
  const g = root.querySelector("#pk-guest");
  if (g) g.onclick = () => {
    if (!store.isGuest()) store.startGuest({ goalMin: cfg("goal_default_min") });
    go("#/");
  };
}

// ---- add profile ----
export function renderNewProfile(root, go) {
  if (store.profiles().length >= store.MAX_PROFILES) return go("#/profiles");
  root.innerHTML = '<div class="screen">' +
    "<h1>" + bi("Add profile", "Thêm hồ sơ") + "</h1>" + formFields("", "Name", "Tên") +
    button({ en: "Create profile", vi: "Tạo hồ sơ", kind: "primary", id: "pf-save" }) +
    '<button class="link" id="pf-cancel">' + bi("Cancel", "Huỷ") + "</button></div>";
  const get = wireProfileForm(root, {});
  root.querySelector("#pf-cancel").onclick = () => go("#/profiles");
  root.querySelector("#pf-save").onclick = () => {
    const v = get();
    if (!v.name) { root.querySelector("#pf-err").hidden = false; return; }
    enterProfile(store.createProfile({ ...v, goalMin: cfg("goal_default_min") }), go);
  };
}

// ---- migration v1 -> v2 ----
export function renderMigrate(root, go) {
  const s = store.migrationPreview();
  if (!s) return go("#/home");
  const lessons = Object.values(s.packs).reduce((n, p) => n + (p.lessons || 0), 0);
  const mins = toMinutes(Object.values(s.days).reduce((n, d) => n + (d.sec || 0), 0));
  root.innerHTML = '<div class="screen migrate">' +
    '<p class="eyebrow">' + bi("New: profiles", "Mới: hồ sơ") + "</p>" +
    "<h1>" + bi("Who has been learning on this phone?", "Ai đã học trên điện thoại này?") + "</h1>" +
    '<p class="muted">' + bi("Your progress will move into this person's profile. Nothing is lost.",
      "Tiến độ sẽ được chuyển vào hồ sơ của người này. Không mất gì cả.") + "</p>" +
    '<div class="card mig-sum"><div class="label">' + bi("Progress kept", "Tiến độ được giữ") + "</div>" +
      '<div class="mig-grid">' +
        '<div><b id="mig-streak">' + s.streak.count + "</b>" + bi("Day streak", "Ngày liên tiếp") + "</div>" +
        '<div><b id="mig-min">' + mins + "</b>" + bi("Minutes", "Phút") + "</div>" +
        '<div><b id="mig-lessons">' + lessons + "</b>" + bi("Lessons", "Bài học") + "</div>" +
        '<div><b id="mig-srs">' + Object.keys(s.srs).length + "</b>" + bi("Review cards", "Thẻ ôn tập") + "</div>" +
      "</div></div>" +
    formFields("Mai Anh", "Name", "Tên") +
    '<p class="feedback try" id="mig-fail" hidden>' + bi("Could not save. Please try again.", "Không lưu được. Vui lòng thử lại.") + "</p>" +
    button({ en: "Save and continue", vi: "Lưu và tiếp tục", kind: "primary", id: "pf-save" }) +
    '<p class="tiny muted">' + bi("You can add other people later from the Me page.", "Bạn có thể thêm người khác sau ở trang Tôi.") + "</p></div>";
  const get = wireProfileForm(root, { avatar: "char:mai" });
  root.querySelector("#pf-save").onclick = () => {
    const v = get();
    if (!v.name) { root.querySelector("#pf-err").hidden = false; return; }
    try { store.completeMigration(v); } catch (e) { root.querySelector("#mig-fail").hidden = false; return; }
    reconcileStreak();
    go("#/home");
  };
}

// ---- PIN pad ----
// Profile PINs are exactly 4 digits; the admin PIN allows 4-6 and is confirmed with OK.
export function pinPad(el, onDone, { min = 4, max = 4 } = {}) {
  let v = "";
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", min < max ? "OK" : "", "0", "⌫"];
  el.innerHTML = '<div class="pin-dots" aria-hidden="true">' + "<i></i>".repeat(max) + "</div>" +
    '<p class="pin-msg" aria-live="polite"></p>' +
    '<div class="pin-keys">' + keys.map(k => k ? '<button type="button" class="pin-key' + (k === "OK" ? " ok" : "") + '" data-k="' + k + '"' +
      (k === "⌫" ? ' aria-label="Delete / Xoá"' : k === "OK" ? ' aria-label="OK / Xong"' : "") + ">" + k + "</button>" : "<span></span>").join("") + "</div>";
  const dots = el.querySelectorAll(".pin-dots i");
  const draw = () => dots.forEach((d, i) => d.classList.toggle("on", i < v.length));
  const submit = () => { const done = v; setTimeout(() => onDone(done), 120); };
  const press = k => {
    if (k === "⌫") v = v.slice(0, -1);
    else if (k === "OK") { if (v.length >= min) submit(); return; }
    else if (v.length < max) v += k;
    draw();
    if (v.length === max && k !== "⌫") submit();
  };
  el.querySelectorAll(".pin-key").forEach(b => b.onclick = () => press(b.dataset.k));
  const onKey = e => {
    if (!el.isConnected) return document.removeEventListener("keydown", onKey);
    if (/^\d$/.test(e.key)) press(e.key); else if (e.key === "Backspace") press("⌫"); else if (e.key === "Enter" && min < max) press("OK");
  };
  document.addEventListener("keydown", onKey);
  return {
    reset(msgEn, msgVi) {
      v = ""; draw();
      el.querySelector(".pin-msg").innerHTML = msgEn ? bi(msgEn, msgVi) : "";
      if (msgEn) { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); }
    },
  };
}

// ---- PIN entry before opening a profile ----
export function renderPinEntry(root, go, id) {
  const p = store.getProfile(id);
  if (!p) return go("#/profiles");
  if (!p.pin) return enterProfile(id, go);
  root.innerHTML = '<div class="screen pin-screen center">' +
    profileAvatar(p, "xl") + "<h2>" + esc(p.name) + "</h2>" +
    '<p class="muted">' + bi("Enter your 4-digit PIN", "Nhập mã PIN 4 số") + "</p>" +
    '<div id="pin-pad"></div>' +
    '<p class="tiny muted pin-note">' + bi(...PIN_NOTE) + "</p>" +
    '<button class="link" id="pin-forgot">' + bi("Forgot PIN?", "Quên mã PIN?") + "</button>" +
    '<div id="pin-forgot-box" class="card" hidden><p>' + bi("Because the PIN is only a lock against accidental taps, you can remove it and open this profile.",
      "Vì mã PIN chỉ để tránh bấm nhầm, bạn có thể bỏ mã PIN và mở hồ sơ này.") + "</p>" +
      button({ en: "Remove PIN and open", vi: "Bỏ mã PIN và mở", kind: "danger", id: "pin-remove" }) + "</div>" +
    '<button class="link" id="pin-back">' + bi("Back to profiles", "Quay lại danh sách hồ sơ") + "</button></div>";
  const pad = pinPad(root.querySelector("#pin-pad"), pin => {
    if (store.checkPin(id, pin)) enterProfile(id, go);
    else pad.reset("That PIN does not match. Try again.", "Mã PIN không đúng. Hãy thử lại.");
  });
  if (simplePicker()) root.querySelector("#pin-forgot").remove(); // Simple: no PIN bypass into another profile
  else root.querySelector("#pin-forgot").onclick = () => { root.querySelector("#pin-forgot-box").hidden = false; };
  root.querySelector("#pin-remove").onclick = () => { store.updateProfile(id, { pin: null }); enterProfile(id, go); };
  root.querySelector("#pin-back").onclick = () => go("#/profiles");
}

// ---- edit the active profile (Me page) ----
export function renderEditProfile(root, go) {
  const p = store.activeProfile();
  if (!p) return go("#/me");
  root.innerHTML = '<div class="screen">' +
    "<h1>" + bi("Edit profile", "Sửa hồ sơ") + "</h1>" + formFields(p.name, "Name", "Tên") +
    button({ en: "Save changes", vi: "Lưu thay đổi", kind: "primary", id: "pf-save" }) +
    '<h3 class="section-h">' + bi("PIN lock", "Khoá bằng mã PIN") + "</h3>" +
    '<p class="muted">' + (p.pin ? bi("This profile has a PIN.", "Hồ sơ này có mã PIN.") : bi("No PIN set.", "Chưa đặt mã PIN.")) + "</p>" +
    '<p class="tiny muted">' + bi(...PIN_NOTE) + "</p>" +
    button({ en: p.pin ? "Change PIN" : "Set a PIN", vi: p.pin ? "Đổi mã PIN" : "Đặt mã PIN", icon: "🔒", kind: "secondary", id: "pf-pin" }) +
    (p.pin ? button({ en: "Remove PIN", vi: "Bỏ mã PIN", kind: "secondary", id: "pf-nopin" }) : "") +
    '<h3 class="section-h">' + bi("Delete profile", "Xoá hồ sơ") + "</h3>" +
    button({ en: "Delete this profile", vi: "Xoá hồ sơ này", kind: "danger", id: "pf-del" }) +
    '<div id="pf-del-box" class="card danger-box" hidden>' +
      "<p><b>" + bi("Delete " + p.name + " and all their progress?", "Xoá " + p.name + " và toàn bộ tiến độ?") + "</b></p>" +
      '<p class="tiny muted">' + bi("This cannot be undone unless you have a backup file.", "Không thể hoàn tác nếu bạn không có tệp sao lưu.") + "</p>" +
      button({ en: "Yes, delete forever", vi: "Có, xoá vĩnh viễn", kind: "danger", id: "pf-del2" }) +
      button({ en: "Cancel", vi: "Huỷ", kind: "secondary", id: "pf-del-no" }) +
    "</div></div>";
  const get = wireProfileForm(root, p);
  root.querySelector("#pf-save").onclick = () => {
    const v = get();
    if (!v.name) { root.querySelector("#pf-err").hidden = false; return; }
    store.updateProfile(p.id, v);
    go("#/me");
  };
  root.querySelector("#pf-pin").onclick = () => go("#/profile/pin");
  const np = root.querySelector("#pf-nopin");
  if (np) np.onclick = () => { store.updateProfile(p.id, { pin: null }); renderEditProfile(root, go); };
  const box = root.querySelector("#pf-del-box");
  root.querySelector("#pf-del").onclick = () => { box.hidden = false; box.scrollIntoView({ block: "center" }); };
  root.querySelector("#pf-del-no").onclick = () => { box.hidden = true; };
  root.querySelector("#pf-del2").onclick = () => { store.deleteProfile(p.id); go("#/home"); };
}

// ---- set / change the PIN: type it twice ----
export function renderSetPin(root, go) {
  const p = store.activeProfile();
  if (!p) return go("#/me");
  root.innerHTML = '<div class="screen pin-screen center">' +
    profileAvatar(p, "xl") + '<h2 id="sp-title">' + bi("Choose a 4-digit PIN", "Chọn mã PIN 4 số") + "</h2>" +
    '<div id="pin-pad"></div><p class="tiny muted pin-note">' + bi(...PIN_NOTE) + "</p>" +
    '<button class="link" id="sp-cancel">' + bi("Cancel", "Huỷ") + "</button></div>";
  let first = null;
  const title = root.querySelector("#sp-title");
  const pad = pinPad(root.querySelector("#pin-pad"), pin => {
    if (!first) { first = pin; title.innerHTML = bi("Type the PIN again", "Nhập lại mã PIN"); pad.reset(); return; }
    if (pin !== first) {
      first = null;
      title.innerHTML = bi("Choose a 4-digit PIN", "Chọn mã PIN 4 số");
      return pad.reset("The two PINs were different. Start again.", "Hai mã PIN không giống nhau. Hãy làm lại.");
    }
    store.updateProfile(p.id, { pin });
    go("#/profile/edit");
  });
  root.querySelector("#sp-cancel").onclick = () => go("#/profile/edit");
}
