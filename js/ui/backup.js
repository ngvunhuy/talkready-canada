// Backup: export every profile to one JSON file; import validates, previews and replaces atomically.
import { profiles, exportBackup, parseBackup, importBackup } from "../storage.js";
import { today } from "../date.js";
import { esc, bi, button } from "./dom.js";

export function backupControls({ exportBtn = true } = {}) {
  return (exportBtn ? button({ en: "Export backup", vi: "Xuất bản sao lưu", icon: "⬇️", kind: "secondary", id: "me-export" }) : "") +
    button({ en: "Import backup", vi: "Nhập bản sao lưu", icon: "⬆️", kind: "secondary", id: "me-import" }) +
    '<input type="file" id="me-file" accept="application/json,.json" hidden>' +
    '<div id="me-import-box" class="card import-box" hidden></div>';
}

export function wireBackup(root, go) {
  const ex = root.querySelector("#me-export");
  if (ex) ex.onclick = downloadBackup;
  wireImport(root, go);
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
