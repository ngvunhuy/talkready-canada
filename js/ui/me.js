// Progress and settings. All data lives only in this browser.
import { state, save, resetAll, activeProfile, isGuest } from "../storage.js";
import { backupControls, wireBackup } from "./backup.js";
import { profileAvatar } from "./profiles.js";
import * as srs from "../srs.js";
import { recheckGoal, toMinutes, totalPracticeSeconds } from "../retention.js";
import { supported as recSupported, listen as listenRec, stop as stopRec, getLastDiag, getDiagHistory } from "../speech/recognition.js";
import * as whisper from "../speech/whisper.js";
import { supported as ttsSupported, releaseAudio, isAudioReadyForMic, prepareAudioForMic } from "../speech/tts.js";
import { goalRing, weekStrip } from "./home.js";
import { goalProgress } from "../retention.js";
import { esc, bi, biVi, button, confirmBi } from "./dom.js";
import { canDoList, canDoHTML } from "../learning/real-world.js";
import { cfg, isSimple, packVisible, setProfile, GUEST } from "../admin-config.js";
import { lockedForMe } from "./packs.js";
import { suggestedStart } from "../learning/placement.js";
import { loadAllPacks } from "../content-loader.js";
import { openItems } from "../learning/weakness.js";

export function renderMe(root, go) {
  if (isSimple()) return renderSimpleMe(root, go);
  const speechCapable = whisper.isSupported() || recSupported;
  const recOn = speechCapable && cfg("speech_recognition_enabled");
  const lessons = Object.values(state.packs).reduce((n, p) => n + (p.lessons || 0), 0);
  const me = activeProfile();
  root.innerHTML = '<div class="screen">' + profileCard(me) + '<h1>' + bi("My progress", "Tiến độ của tôi") + "</h1>" +
    '<div class="stats">' +
      stat("🔥", state.streak.count, "Day streak", "Ngày liên tiếp") +
      stat("🏆", state.streak.best, "Best streak", "Kỷ lục") +
      stat("❄️", state.streak.freezes, "Freeze days", "Ngày được nghỉ") +
      stat("📚", lessons, "Lessons", "Bài học") +
      stat("🔁", srs.totalCount(), "Review cards in total", "Tổng số thẻ ôn tập") +
      stat("⏱", toMinutes(totalPracticeSeconds()), "Total minutes", "Tổng số phút đã luyện") +
    "</div>" + weekStrip() + '<div id="me-cando-slot"></div>' +
    '<p class="tiny muted">' + bi("A freeze day keeps your streak safe if you miss a day. You earn one every 7 days (max 2).",
      "Ngày được nghỉ giữ chuỗi ngày nếu bạn lỡ một ngày. Cứ 7 ngày bạn được thêm một (tối đa 2).") + "</p>" +
    '<h3 class="section-h">' + bi("Daily goal", "Mục tiêu mỗi ngày") + "</h3>" +
    '<div class="goal-pick">' + [5, 10, 15].map(m =>
      '<button class="goal-opt' + (state.settings.goalMin === m ? " on" : "") + '" data-m="' + m + '"><b>' + m + "</b>" + bi("min", "phút") + "</button>").join("") + "</div>" +
    '<h3 class="section-h">' + bi("Where should I start?", "Nên bắt đầu từ đâu?") + "</h3>" +
    '<p class="tiny muted" id="me-suggest" hidden></p>' +
    button({ en: "Check my level again", vi: "Xem lại nên bắt đầu từ đâu", icon: "🧭", kind: "secondary", id: "me-place" }) +
    (openItems().length ? button({ en: "Practise my mistakes", vi: "Luyện lại lỗi của tôi", icon: "🎯", kind: "secondary", id: "me-drill" }) : "") +
    '<h3 class="section-h">' + bi("Speaking check", "Kiểm tra nói") + "</h3>" +
    '<label class="toggle"><input type="checkbox" id="me-rec"' + (state.settings.recognition && recOn ? " checked" : "") + (recOn ? "" : " disabled") + ">" +
      "<span>" + bi("Use speech recognition", "Dùng nhận diện giọng nói") + "</span></label>" +
    '<label class="toggle" style="margin-top:8px"><input type="checkbox" id="me-ting"' + (state.settings.ting !== false ? " checked" : "") + ">" +
      "<span>" + bi("Correct-answer chime (“Ting”)", "Âm báo “Ting” khi nói đúng") + "</span></label>" +
    '<p class="tiny muted">' + (!cfg("speech_recognition_enabled")
      ? bi("Turned off in admin mode. You will self-check.", "Đã tắt trong chế độ quản trị. Bạn sẽ tự kiểm tra.")
      : speechCapable ? bi("Your voice clip is sent to Cloudflare to turn into text and is never stored. Turn off to self-check.", "Đoạn giọng nói của bạn được gửi tới Cloudflare để chuyển thành chữ và không bao giờ được lưu lại. Tắt để tự kiểm tra.")
      : bi("Not available in this browser. You will self-check instead.", "Trình duyệt này không hỗ trợ. Bạn sẽ tự kiểm tra.")) + "</p>" +
    (ttsSupported ? "" : '<p class="feedback try">' + bi("This browser cannot speak. Try Chrome or Safari.", "Trình duyệt này không đọc được. Hãy dùng Chrome hoặc Safari.") + "</p>") +
    speechCheckCard(false) +
    button({ en: "Help", vi: "Trợ giúp", icon: "❓", kind: "secondary", id: "me-help" }) +
    button({ en: "About TalkReady Canada", vi: "Giới thiệu ứng dụng", icon: "ℹ️", kind: "secondary", id: "me-about" }) +
    '<h3 class="section-h">' + bi("Privacy", "Quyền riêng tư") + "</h3>" +
    '<p class="muted">' + (isGuest() ? bi("No account. No tracking. Guest mode: progress is not saved.", "Không cần tài khoản. Không theo dõi. Chế độ khách: tiến độ không được lưu.")
      : bi("No account. No tracking. Your progress is saved only on this phone.", "Không cần tài khoản. Không theo dõi. Tiến độ chỉ lưu trên điện thoại này.")) + "</p>" +
    (isGuest() ? "" : '<h3 class="section-h" id="me-backup-h">' + bi("Backup progress", "Sao lưu tiến độ") + "</h3>" +
      '<p class="tiny muted">' + bi("Save all profiles to one file on this phone (no account, no cloud). Use it to move progress between Safari and the Home Screen app, or to a new phone.",
        "Lưu toàn bộ hồ sơ vào một tệp trên điện thoại này (không tài khoản, không đám mây). Dùng để chuyển tiến độ giữa Safari và ứng dụng trên Màn hình chính, hoặc sang điện thoại mới.") + "</p>" +
      backupControls() +
      button({ en: "Reset this profile's progress", vi: "Xoá tiến độ của hồ sơ này", kind: "danger", id: "me-reset" })) +
    '<h3 class="section-h">' + bi("Admin mode", "Chế độ quản trị") + "</h3>" +
    button({ en: "Admin mode", vi: "Chế độ quản trị", icon: "🛠️", kind: "secondary", id: "me-admin" }) +
    '<p class="tiny muted center">TalkReady Canada · v2</p></div>';

  loadAllPacks().then(packs => {
    const slot = root.querySelector("#me-cando-slot");
    if (slot) slot.outerHTML = canDoHTML(canDoList(packs));
    const start = suggestedStart(packs.filter(p => packVisible(p.id) && !lockedForMe(p)));
    const sug = root.querySelector("#me-suggest");
    if (sug && start) {
      sug.innerHTML = bi("Suggested start: ", "Gợi ý bắt đầu: ") + '<a class="link" href="#/pack/' + esc(start.id) + '">' + esc(start.title.en) + "</a>";
      sug.hidden = false;
    }
  });
  root.querySelectorAll(".goal-opt").forEach(b => b.onclick = () => {
    state.settings.goalMin = +b.dataset.m;
    recheckGoal();
    renderMe(root, go);
  });
  const rec = root.querySelector("#me-rec");
  rec.onchange = () => { state.settings.recognition = rec.checked; save(); };
  const ting = root.querySelector("#me-ting");
  if (ting) ting.onchange = () => { state.settings.ting = ting.checked; save(); };
  wireSpeechCheck(root, false);
  root.querySelector("#me-about").onclick = () => go("#/about");
  root.querySelector("#me-help").onclick = () => go("#/help");
  root.querySelector("#me-place").onclick = () => go("#/placement");
  const drill = root.querySelector("#me-drill");
  if (drill) drill.onclick = () => go("#/drill");
  root.querySelector("#me-admin").onclick = () => go("#/admin");
  root.querySelector("#me-switch").onclick = () => go("#/profiles");
  const edit = root.querySelector("#me-edit");
  if (edit) edit.onclick = () => go("#/profile/edit");
  const reset = root.querySelector("#me-reset");
  if (reset) reset.onclick = () => {
    if (confirmBi("Delete all progress for " + me.name + "?", "Xoá toàn bộ tiến độ của " + me.name + "?")) { resetAll(); location.hash = "#/"; location.reload(); }
  };
  if (!isGuest()) wireBackup(root, go);
}

// Simple Me: who I am, switch user, Review, two achievement lines, Help. Read-only: no settings,
// no backup, no edit, no admin, no reset; nothing here can change or delete learning data.
// Guest only: a way back to Full mode for this session (a profile is switched back by admin, without losing anything).
async function renderSimpleMe(root, go) {
  const packs = await loadAllPacks();
  const done = packs.filter(p => {
    const rec = state.packs[p.id];
    if (!rec) return false;
    return p.roleplays.length ? (rec.roleplays || []).length >= p.roleplays.length : rec.lessons > 0; // same rule as the ✓ on Home
  }).length;
  const n = state.streak.count;
  root.innerHTML = '<div class="screen simple-me">' + profileCard(activeProfile(), { simple: true }) +
    button({ en: "Review", vi: "Ôn tập", icon: "🔁", kind: "secondary big", id: "me-review", viFirst: true }) +
    '<section class="card s-achieve">' +
      '<p id="me-streak"><span aria-hidden="true">🔥</span> <b>' + n + "</b> " + biVi("day streak", "ngày liên tiếp") + "</p>" +
      '<p id="me-done"><span aria-hidden="true">🏆</span> <b>' + done + "</b> " + biVi(done === 1 ? "situation completed" : "situations completed", "tình huống đã hoàn thành") + "</p>" +
    "</section>" + canDoHTML(canDoList(packs)) +
    '<label class="toggle" style="margin:12px 0"><input type="checkbox" id="me-ting"' + (state.settings.ting !== false ? " checked" : "") + ">" +
      "<span>" + biVi("Correct-answer chime (“Ting”)", "Âm báo “Ting” khi nói đúng") + "</span></label>" +
    speechCheckCard(true) +
    button({ en: "Help", vi: "Trợ giúp", icon: "❓", kind: "secondary", id: "me-help", viFirst: true }) +
    (isGuest() ? button({ en: "Switch to Full mode", vi: "Chuyển sang chế độ đầy đủ", icon: "↩️", kind: "secondary", id: "me-full", viFirst: true }) : "") +
    "</div>";
  root.querySelector("#me-switch").onclick = () => go("#/profiles");
  root.querySelector("#me-review").onclick = () => go("#/review");
  const ting = root.querySelector("#me-ting");
  if (ting) ting.onchange = () => { state.settings.ting = ting.checked; save(); };
  wireSpeechCheck(root, true);
  root.querySelector("#me-help").onclick = () => go("#/help");
  const full = root.querySelector("#me-full");
  if (full) full.onclick = () => { setProfile(GUEST, "simple_mode", false); go("#/me"); }; // this session only; its progress stays. Re-routed, so Full's first-run rules apply
}

function profileCard(p, { simple = false } = {}) {
  if (isGuest() || !p) {
    return '<section class="card me-profile"><span class="pav lg guest-ico" aria-hidden="true">👤</span><div>' +
      '<div class="me-name">' + bi("Guest", "Khách") + "</div>" +
      '<div class="tiny muted">' + bi("Progress is not saved after you leave.", "Tiến độ không được lưu sau khi bạn rời đi.") + "</div></div></section>" +
      button({ en: "Switch user", vi: "Đổi người dùng", icon: "🔄", kind: "secondary", id: "me-switch" });
  }
  return '<section class="card me-profile">' + profileAvatar(p, "lg") + "<div>" +
    '<div class="me-name">' + esc(p.name) + "</div>" +
    '<div class="tiny muted">' + (p.pin ? "🔒 " + bi("PIN on", "Có mã PIN") : bi("Saved on this phone", "Lưu trên điện thoại này")) + "</div></div></section>" +
    (simple ? button({ en: "Switch user", vi: "Đổi người dùng", icon: "🔄", kind: "secondary", id: "me-switch", viFirst: true }) :
    '<div class="row2">' + button({ en: "Switch user", vi: "Đổi người dùng", icon: "🔄", kind: "secondary", id: "me-switch" }) +
    button({ en: "Edit profile", vi: "Sửa hồ sơ", icon: "✏️", kind: "secondary", id: "me-edit" }) + "</div>");
}

function stat(icon, n, en, vi) {
  return '<div class="stat"><span class="stat-ico" aria-hidden="true">' + icon + "</span><b>" + n + "</b><span>" + bi(en, vi) + "</span></div>";
}

function shortTime(iso) {
  if (!iso || typeof iso !== "string") return "—";
  const m = /T(\d\d:\d\d:\d\d)/.exec(iso);
  return m ? m[1] : iso.slice(0, 19);
}

function statusBadge(d, t) {
  if (d.ok) return '<span class="diag-ok">✓ OK</span>';
  if (d.callerAborted || d.error === "caller-aborted") {
    return '<span class="diag-abort">⏹ ' + t("caller-aborted", "đã huỷ") + "</span>";
  }
  return '<span class="diag-err">⚠ ' + esc(d.error || "error") + "</span>";
}

function fmtRms(v) {
  return typeof v === "number" ? v.toFixed(3) : "—";
}

function fmtHttp(v) {
  if (typeof v !== "number") return "—";
  return v === 0 ? "offline/net" : "HTTP " + v;
}

function diagHistoryHTML(hist, viFirst) {
  if (!Array.isArray(hist) || !hist.length) return "";
  const t = viFirst ? biVi : bi;
  const ms = v => (typeof v === "number" ? v + "ms" : "—");
  const rows = hist.map(e => {
    const eng = e.engine || "webspeech";
    const tm = e.timing || {};
    const text = e.transcript || (e.final && e.final[0]) || (e.alternatives && e.alternatives[0]) || (e.interim && e.interim[0]) || "—";
    const retryTag = e.retry ? ' <span class="diag-tag">' + t("retry", "thử lại") + "</span>" : "";
    const meta = eng === "whisper"
      ? esc(shortTime(e.at)) + " · rec " + ms(e.recordDurationMs) + " · rms " + fmtRms(e.rmsPeak) + " · lat " + ms(e.latencyMs) + " · " + esc(fmtHttp(e.httpStatus))
      : esc(shortTime(e.at)) + " · <code>" + esc(e.lang || "—") + "</code> · gap " + ms(typeof e.gapSincePrevOnendMs === "number" ? e.gapSincePrevOnendMs : tm.gapSincePrevOnendMs) + " · " + ms(tm.totalMs);
    return '<li class="diag-hist-item" data-attempt="' + esc(String(e.attempt || "")) + '" data-engine="' + esc(eng) + '">' +
      '<div class="diag-hist-top"><b>#' + esc(String(e.attempt || "?")) + '</b> <span class="diag-eng">' + esc(eng) + "</span> " + statusBadge(e, t) + retryTag +
        ' <span class="diag-meta">' + meta + "</span></div>" +
      '<div class="diag-hist-txt">' + esc(text) + "</div></li>";
  }).join("");
  return '<div class="diag-history" id="me-diag-history">' +
    '<div class="diag-hist-head">' + t("Recent attempts (" + hist.length + "/10)", "Các lần thử gần nhất (" + hist.length + "/10)") + "</div>" +
    '<ol class="diag-hist-list">' + rows + "</ol></div>";
}

function diagHTML(d, viFirst) {
  const t = viFirst ? biVi : bi;
  const hist = getDiagHistory();
  if (!d && !hist.length) return '<p class="tiny muted" id="me-diag-empty">' + t("No speech check recorded yet.", "Chưa có kết quả kiểm tra mic nào.") + "</p>";
  const cur = d || hist[hist.length - 1];
  const eng = cur.engine || "webspeech";
  const tm = cur.timing || {};
  const gap = typeof cur.gapSincePrevOnendMs === "number" ? cur.gapSincePrevOnendMs : tm.gapSincePrevOnendMs;
  const ms = v => (typeof v === "number" ? v + "ms" : "—");
  const list = arr => (Array.isArray(arr) && arr.length ? arr.map(esc).join(" · ") : "—");
  const retryTag = cur.retry ? ' <span class="diag-tag">' + t("retry", "thử lại") + "</span>" : "";
  if (eng === "whisper") {
    return '<dl class="diag-list">' +
      "<div><dt>" + t("Engine", "Bộ nhận diện") + '</dt><dd><span class="diag-eng">whisper</span> ' + statusBadge(cur, t) + " · " + esc(fmtHttp(cur.httpStatus)) + "</dd></div>" +
      "<div><dt>" + t("Transcript", "Nội dung nghe") + "</dt><dd>" + esc(cur.transcript || (cur.final && cur.final[0]) || "—") + "</dd></div>" +
      "<div><dt>" + t("Audio", "Âm thanh") + "</dt><dd>rec " + ms(cur.recordDurationMs) + " · rms " + fmtRms(cur.rmsPeak) + " · lat " + ms(cur.latencyMs) + "</dd></div>" +
      "</dl>" + diagHistoryHTML(hist, viFirst);
  }
  return '<dl class="diag-list">' +
    "<div><dt>" + t("Status", "Trạng thái") + '</dt><dd><span class="diag-eng">' + esc(eng) + "</span> " + statusBadge(cur, t) + retryTag + " · <code>" + esc(cur.lang || "—") + "</code></dd></div>" +
    "<div><dt>" + t("Final", "Kết quả cuối") + "</dt><dd>" + list(cur.final) + "</dd></div>" +
    "<div><dt>" + t("Interim", "Tạm nghe") + "</dt><dd>" + list(cur.interim) + "</dd></div>" +
    "<div><dt>" + t("Alternatives", "Các phương án") + "</dt><dd>" + list(cur.alternatives) + "</dd></div>" +
    "<div><dt>" + t("Timing", "Thời gian") + "</dt><dd>gap " + ms(gap) + " · open " + ms(tm.startToOpenMs) + " · 1st " + ms(tm.openToFirstResultMs) + " · total " + ms(tm.totalMs) + "</dd></div>" +
    "</dl>" + diagHistoryHTML(hist, viFirst);
}

function speechCheckCard(viFirst) {
  const t = viFirst ? biVi : bi;
  return '<section class="card speech-diag" id="me-speech-diag">' +
    '<div class="label">🎤 ' + t("Speech check", "Kiểm tra mic") + "</div>" +
    '<div id="me-diag-body" aria-live="polite">' + diagHTML(getLastDiag(), viFirst) + "</div>" +
    button({ en: "Test mic (5s)", vi: "Thử mic (5 giây)", icon: "🎤", kind: "secondary", id: "me-mic-test", viFirst }) +
    '<p class="tiny muted" id="me-speech-privacy">' + t("Voice is sent to Cloudflare to transcribe and is not stored. Progress stays on this phone.", "Giọng nói được gửi tới Cloudflare để chuyển thành chữ và không được lưu lại. Tiến độ chỉ lưu trên điện thoại này.") + "</p>" +
    "</section>";
}

function wireSpeechCheck(root, viFirst) {
  const btn = root.querySelector("#me-mic-test");
  const out = root.querySelector("#me-diag-body");
  if (!btn || !out) return;
  const t = viFirst ? biVi : bi;
  let running = false, testRun = 0;
  const setLabel = active => {
    const txt = btn.querySelector(".btn-txt");
    if (txt) txt.innerHTML = active ? t("Stop test", "Dừng thử") : t("Test mic (5s)", "Thử mic (5 giây)");
  };
  prepareAudioForMic();
  btn.onclick = async () => {
    if (running) { testRun++; whisper.stop(); stopRec(); return; }
    const hasWhisper = whisper.isSupported();
    if (!hasWhisper && !recSupported) {
      out.innerHTML = '<p class="feedback try">' + t("Speech recognition is not supported in this browser.", "Trình duyệt này không hỗ trợ nhận diện giọng nói.") + "</p>";
      return;
    }
    const my = ++testRun;
    running = true;
    setLabel(true);
    out.innerHTML = '<p class="tiny muted">' + t("Getting ready…", "Đang chuẩn bị…") + "</p>";
    if (!isAudioReadyForMic()) {
      await releaseAudio();
      if (!root.contains(btn) || my !== testRun) {
        if (my === testRun) running = false;
        if (root.contains(btn) && my !== testRun) { running = false; setLabel(false); out.innerHTML = diagHTML(getLastDiag(), viFirst); }
        return;
      }
    }
    let needFallback = !hasWhisper;
    if (hasWhisper) {
      try {
        await whisper.listen({
          maxMs: 5000,
          onOpen: () => {
            if (!root.contains(out) || my !== testRun) return;
            out.innerHTML = '<p class="feedback">' + t("Listening (5s)… speak now", "Đang nghe (5 giây)… hãy nói") + "</p>" +
              '<div class="level-wrap"><div class="level-meter" id="me-meter" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="level-bar" id="me-meter-bar"></div></div></div>';
          },
          onLevel: level => {
            if (!root.contains(out) || my !== testRun) return;
            const pct = Math.max(4, Math.min(100, Math.round(level * 100)));
            const m = out.querySelector("#me-meter"), b = out.querySelector("#me-meter-bar");
            if (m) m.setAttribute("aria-valuenow", String(pct));
            if (b) b.style.width = pct + "%";
          },
          onTranscribing: () => {
            if (!root.contains(out) || my !== testRun) return;
            out.innerHTML = '<p class="tiny muted">' + t("Checking what you said…", "Đang kiểm tra câu nói…") + "</p>";
          },
        });
      } catch (e) {
        if (e && e.fallbackable && recSupported) needFallback = true;
      }
    }
    if (needFallback && recSupported && root.contains(btn) && my === testRun) {
      try {
        await listenRec({
          maxMs: 5000,
          onOpen: lang => {
            if (!root.contains(out) || my !== testRun) return;
            out.innerHTML = '<p class="feedback">' + t("Listening (5s)… speak now (" + esc(lang) + ")", "Đang nghe (5 giây)… hãy nói (" + esc(lang) + ")") + "</p>";
          },
          onInterim: text => {
            if (!root.contains(out) || my !== testRun) return;
            out.innerHTML = '<p class="feedback">' + t("I heard:", "Mình nghe được:") + " “" + esc(text) + "”</p>";
          },
        });
      } catch (e) { /* diagnostic already recorded in recognition.js */ }
    }
    if (my !== testRun) {
      running = false;
      if (root.contains(btn)) { setLabel(false); out.innerHTML = diagHTML(getLastDiag(), viFirst); }
      return;
    }
    running = false;
    if (!root.contains(btn)) return;
    setLabel(false);
    out.innerHTML = diagHTML(getLastDiag(), viFirst);
  };
}
