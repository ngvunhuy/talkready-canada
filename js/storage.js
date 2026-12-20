// Local profiles and their progress. Everything lives in one localStorage entry (talkready.v2),
// so every write — including a backup import — is a single atomic setItem. Nothing is ever sent anywhere.
// `state` is always the ACTIVE profile's data; engine modules read and write it as before.
const V1 = "talkready.v1";
const KEY = "talkready.v2";
const DEVICE_KEY = "talkready.device.v1";
const SESSION = "talkready.session"; // active profile for this app session (PIN already entered)
export const SCHEMA = 2;
export const MAX_PROFILES = 6;
export const BACKUP_APP = "talkready-canada";

function defaults() {
  return {
    version: 1,
    onboarded: false,
    settings: { goalMin: 15, slow: false, recognition: true, ting: true },
    days: {},        // "YYYY-MM-DD" -> { sec, goalMet, active, lessons, reviews }
    streak: { count: 0, best: 0, last: null, freezes: 1, frozen: [] },
    srs: {},         // "packId/phraseId" -> { ef, reps, int, due, added }
    packs: {},       // packId -> { lessons, roleplays: [ids], last, seq (lesson completion order) }
    missions: {}, // D-07: "packId/missionId" -> day marked Done in real life
    recap: null, // D-08: { week, day } of the last weekly letter shown
    mapLit: [], // D-05: pack ids whose map node already played its light-up (full-mode map only)
    learn: { placement: null, log: [], older: { total: 0, byType: {} }, items: {} }, // js/learning/: starting point, mistake log, drill items
    rpLevels: {},    // packId -> { level: 1|2|3, wins } (js/engine/roleplay-level.js)
    resume: {},      // packId -> { step, stepName, sub, total, updated } (in-progress mid-lesson position)
  };
}

function merge(base, saved) {
  if (!saved || typeof saved !== "object") return base;
  for (const k of Object.keys(base)) {
    if (saved[k] === undefined) continue;
    if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) {
      base[k] = merge(base[k], saved[k]);
      for (const extra of Object.keys(saved[k])) if (!(extra in base[k])) base[k][extra] = saved[k][extra];
    } else {
      base[k] = saved[k];
    }
  }
  return base;
}

const clone = o => JSON.parse(JSON.stringify(o));
const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
// Admin configuration (per device). Only js/admin-config.js reads or writes its contents.
export const emptyAdmin = () => ({ version: 1, values: {}, profiles: {}, lock: { pin: null } });
const emptyDb = () => ({ schema: SCHEMA, migrated: true, lastId: null, profiles: [], data: {}, admin: emptyAdmin() });
const isObj = o => !!o && typeof o === "object" && !Array.isArray(o);
function cleanAdmin(a) {
  if (!isObj(a)) return emptyAdmin();
  const profiles = {};
  if (isObj(a.profiles)) for (const id of Object.keys(a.profiles)) if (isObj(a.profiles[id])) profiles[id] = a.profiles[id];
  const pin = isObj(a.lock) && /^\d{4,6}$/.test(a.lock.pin || "") ? a.lock.pin : null;
  return { version: typeof a.version === "number" ? a.version : 1, values: isObj(a.values) ? a.values : {}, profiles, lock: { pin } };
}
const now = () => new Date().toISOString();

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

function readDb() {
  const d = parse(localStorage.getItem(KEY));
  if (!(d && d.schema === SCHEMA && Array.isArray(d.profiles) && d.data && typeof d.data === "object")) return null;
  d.admin = cleanAdmin(d.admin); // stores written before admin mode have no config yet
  return d;
}

function writeDb(d) { localStorage.setItem(KEY, JSON.stringify(d)); } // throws if storage is full

const hasProgress = s => !!s && typeof s === "object" &&
  !!(s.onboarded || Object.keys(s.days || {}).length || Object.keys(s.srs || {}).length || Object.keys(s.packs || {}).length);

// ---- startup: load v2, or hold v1 data until the learner answers the migration prompt ----
let db = readDb();
let pendingV1 = null;
if (db) {
  if (localStorage.getItem(V1) !== null) localStorage.removeItem(V1); // left over from an interrupted migration
} else {
  const v1 = parse(localStorage.getItem(V1));
  if (hasProgress(v1)) {
    pendingV1 = merge(defaults(), v1);
    db = emptyDb();
    db.migrated = false; // nothing is written until migration completes
  } else {
    db = emptyDb();
    try { writeDb(db); localStorage.removeItem(V1); } catch (e) { /* private mode */ }
  }
}

let active = null; // { id, guest }
let guestConfig = {}; // admin overrides for the guest session (e.g. Simple mode): memory only, dropped with the session
let deviceMem = {}; // device-local state (e.g. working speech lang, last speech diag) during Guest session: memory only
export const state = defaults();

function replaceState(next) {
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, next);
}

// ---- profile queries ----
export const profiles = () => db.profiles.slice();
export const getProfile = id => db.profiles.find(p => p.id === id) || null;
export const activeProfile = () => (active && !active.guest ? getProfile(active.id) : null);
export const isGuest = () => !!(active && active.guest);
export const hasActive = () => !!active;
export const activeId = () => (active ? active.id : null); // "guest" for the guest session
export const needsMigration = () => !!pendingV1;
export const lastUsedId = () => db.lastId;
export function migrationPreview() { return pendingV1 ? clone(pendingV1) : null; }
export function profileState(id) { return active && active.id === id ? state : db.data[id] || null; }

// ---- role-play level (per profile, per pack); profileId defaults to the active profile ----
const levelOwner = profileId => (profileId === undefined || (active && active.id === profileId) ? state : db.data[profileId] || null);
export function rpLevelRec(packId, profileId) {
  const s = levelOwner(profileId);
  return s && s.rpLevels && s.rpLevels[packId] ? clone(s.rpLevels[packId]) : null;
}
export function setRpLevelRec(packId, rec, profileId) {
  const s = levelOwner(profileId);
  if (!s) return;
  s.rpLevels = s.rpLevels || {};
  s.rpLevels[packId] = { level: rec.level, wins: rec.wins || 0 };
  if (s === state) save(); else persist();
}

// ---- mid-lesson resume (per profile + pack); Guest keeps it in session memory only ----
export function getLessonResume(packId) {
  const r = state.resume && state.resume[packId];
  return r && typeof r === "object" && Number.isInteger(r.step) ? clone(r) : null;
}
export function setLessonResume(packId, rec) {
  if (!packId || !rec || !Number.isInteger(rec.step)) return;
  state.resume = state.resume || {};
  state.resume[packId] = {
    step: rec.step,
    stepName: rec.stepName || null,
    sub: Number.isInteger(rec.sub) && rec.sub > 0 ? rec.sub : 0,
    total: Number.isInteger(rec.total) ? rec.total : 0,
    rpId: rec.rpId || null,
    rpReached: typeof rec.rpReached === "boolean" ? rec.rpReached : null,
    updated: now(),
  };
  save();
}
export function clearLessonResume(packId) {
  if (!state.resume || !(packId in state.resume)) return;
  delete state.resume[packId];
  save();
}

// ---- device-local preferences & per-profile diagnostics (stored outside talkready.v2 so writes never clobber progress; Guest stays in memory) ----
function readDeviceStore() {
  try {
    const d = parse(localStorage.getItem(DEVICE_KEY));
    return isObj(d) ? d : {};
  } catch (e) { return {}; }
}
function writeDeviceStore(d) {
  try { localStorage.setItem(DEVICE_KEY, JSON.stringify(d)); } catch (e) { /* storage full or private mode */ }
}
export function getDevice(key) {
  if (isGuest()) return key in deviceMem ? clone(deviceMem[key]) : null;
  const d = readDeviceStore();
  return key in d ? clone(d[key]) : null;
}
export function setDevice(key, val) {
  const drop = val === undefined || val === null;
  if (isGuest()) {
    if (drop) delete deviceMem[key]; else deviceMem[key] = clone(val);
    return;
  }
  const d = readDeviceStore();
  if (drop) delete d[key]; else d[key] = clone(val);
  writeDeviceStore(d);
}
export function getProfileDevice(key) {
  if (!active) return null;
  if (active.guest) {
    const gk = "p:" + key;
    return gk in deviceMem ? clone(deviceMem[gk]) : null;
  }
  const d = readDeviceStore();
  const bag = isObj(d.byProfile) && isObj(d.byProfile[active.id]) ? d.byProfile[active.id] : null;
  return bag && key in bag ? clone(bag[key]) : null;
}
export function setProfileDevice(key, val) {
  if (!active) return;
  const drop = val === undefined || val === null;
  if (active.guest) {
    const gk = "p:" + key;
    if (drop) delete deviceMem[gk]; else deviceMem[gk] = clone(val);
    return;
  }
  const d = readDeviceStore();
  if (!isObj(d.byProfile)) d.byProfile = {};
  if (!isObj(d.byProfile[active.id])) d.byProfile[active.id] = {};
  if (drop) delete d.byProfile[active.id][key]; else d.byProfile[active.id][key] = clone(val);
  writeDeviceStore(d);
}

// ---- saving ----
let timer = null;
export function save() {
  clearTimeout(timer);
  timer = null;
  if (!active || active.guest) return; // guest progress is never stored
  db.data[active.id] = state;
  try { writeDb(db); } catch (e) { /* storage full or private mode */ }
}

// Batch frequent writes (e.g. the practice timer). Flushed immediately on pagehide / visibilitychange->hidden.
export function saveSoon() {
  if (!timer) timer = setTimeout(save, 5000);
}
export function hasPendingSave() { return timer !== null; }
export function flushSave() { if (timer !== null) save(); }

// Clears the active profile's progress (keeps its settings).
export function resetAll() {
  const fresh = defaults();
  fresh.onboarded = true;
  fresh.settings = state.settings;
  replaceState(fresh);
  save();
}

// ---- switching ----
function leave() {
  save();
  if (active && !active.guest) db.data[active.id] = clone(state);
  active = null;
  guestConfig = {};
  deviceMem = {};
  replaceState(defaults());
  try { sessionStorage.removeItem(SESSION); } catch (e) { /* ignore */ }
}

export function activate(id) {
  const p = getProfile(id);
  if (!p) return false;
  if (active && active.id === id) return true;
  leave();
  replaceState(merge(defaults(), clone(db.data[id] || {})));
  active = { id, guest: false };
  p.lastUsed = now();
  db.lastId = id;
  try { sessionStorage.setItem(SESSION, id); } catch (e) { /* ignore */ }
  save();
  return true;
}

export function startGuest({ goalMin } = {}) {
  leave();
  active = { id: "guest", guest: true };
  if (goalMin) state.settings.goalMin = goalMin;
}

export function signOut() { leave(); }

// With exactly one profile and no PIN, continue straight into it.
export function autoStart() {
  if (active || pendingV1) return;
  let sid = null;
  try { sid = sessionStorage.getItem(SESSION); } catch (e) { /* ignore */ }
  if (sid && getProfile(sid)) { activate(sid); return; }
  if (db.profiles.length === 1 && !db.profiles[0].pin) activate(db.profiles[0].id);
}

// ---- profile management ----
const cleanName = n => String(n || "").trim().slice(0, 24);

export function createProfile({ name, avatar, goalMin }) {
  if (db.profiles.length >= MAX_PROFILES) throw new Error("max profiles");
  const n = cleanName(name);
  if (!n) throw new Error("name required");
  const id = uuid();
  const t = now();
  db.profiles.push({ id, name: n, avatar, pin: null, created: t, lastUsed: t });
  db.data[id] = defaults();
  if (goalMin) db.data[id].settings.goalMin = goalMin;
  writeDb(db);
  return id;
}

export function updateProfile(id, patch) {
  const p = getProfile(id);
  if (!p) return;
  if ("name" in patch && cleanName(patch.name)) p.name = cleanName(patch.name);
  if ("avatar" in patch) p.avatar = patch.avatar;
  if ("pin" in patch) p.pin = /^\d{4}$/.test(patch.pin || "") ? patch.pin : null;
  save();
  if (!active || active.guest) writeDb(db);
}

export const checkPin = (id, pin) => { const p = getProfile(id); return !!p && (!p.pin || p.pin === pin); };

export function deleteProfile(id) {
  if (active && active.id === id) { clearTimeout(timer); timer = null; active = null; replaceState(defaults()); try { sessionStorage.removeItem(SESSION); } catch (e) { /* ignore */ } }
  db.profiles = db.profiles.filter(p => p.id !== id);
  delete db.data[id];
  delete db.admin.profiles[id];
  if (db.lastId === id) db.lastId = null;
  const d = readDeviceStore();
  if (isObj(d.byProfile) && id in d.byProfile) { delete d.byProfile[id]; writeDeviceStore(d); }
  save();
  writeDb(db);
}

// ---- admin mode ----
function persist() {
  if (active && !active.guest) db.data[active.id] = state;
  try { writeDb(db); } catch (e) { /* storage full or private mode */ }
}

export const adminConfigData = () => db.admin;
export const guestOverrides = () => (active && active.guest ? guestConfig : null);
export function writeAdminConfig(next) { db.admin = cleanAdmin(next); persist(); }

// Sets a saved profile's (or the live Guest session's) daily goal (the same value the learner picks on the Me page).
export function setProfileGoal(id, min) {
  const s = profileState(id);
  if (!s || !(getProfile(id) || (active && active.guest && active.id === id))) return;
  s.settings = s.settings || {};
  s.settings.goalMin = min;
  if (active && active.guest && active.id === id) return; // Guest's goal stays in memory, like the rest of Guest's state
  persist();
}

// Clears one profile's progress; keeps its name, avatar, PIN and settings.
export function resetProfileProgress(id) {
  if (!getProfile(id)) return;
  if (active && active.id === id) return resetAll();
  const fresh = defaults();
  fresh.onboarded = true;
  fresh.settings = merge(defaults().settings, (db.data[id] || {}).settings);
  db.data[id] = fresh;
  persist();
}

// Deletes every profile, all progress and the admin configuration on this device.
export function wipeAllData() {
  clearTimeout(timer); timer = null;
  active = null;
  pendingV1 = null;
  deviceMem = {};
  replaceState(defaults());
  db = emptyDb();
  try { sessionStorage.removeItem(SESSION); } catch (e) { /* ignore */ }
  localStorage.removeItem(V1);
  localStorage.removeItem(KEY);
  localStorage.removeItem(DEVICE_KEY);
}

// ---- migration v1 -> v2 (runs once; the completion flag and the data are written together) ----
export function completeMigration({ name, avatar }) {
  if (!pendingV1) return null;
  const n = cleanName(name);
  if (!n) throw new Error("name required");
  const id = uuid();
  const t = now();
  const next = { schema: SCHEMA, migrated: true, migratedAt: t, lastId: id,
    profiles: [{ id, name: n, avatar, pin: null, created: t, lastUsed: t }], data: { [id]: pendingV1 }, admin: cleanAdmin(db.admin) };
  writeDb(next); // if this throws, v1 is untouched and the prompt shows again
  db = next;
  pendingV1 = null;
  localStorage.removeItem(V1);
  activate(id);
  return id;
}

// ---- backup ----
// Device-wide (every profile, PIN-protected ones too): refused for Guest.
export function exportBackup() {
  if (active && active.guest) return null;
  save();
  return {
    app: BACKUP_APP, schemaVersion: SCHEMA, exportedAt: now(),
    profiles: db.profiles.map(p => ({ ...p, state: profileState(p.id) || defaults() })),
    adminConfig: clone(db.admin),
  };
}

// Returns { ok: true, backup } or { ok: false, error: { en, vi } }.
export function parseBackup(text) {
  const bad = (en, vi) => ({ ok: false, error: { en, vi } });
  const b = parse(text);
  if (!b || typeof b !== "object") return bad("This file is not a TalkReady backup.", "Tệp này không phải bản sao lưu TalkReady.");
  if (b.app !== BACKUP_APP) return bad("This file is not a TalkReady backup.", "Tệp này không phải bản sao lưu TalkReady.");
  if (b.schemaVersion !== SCHEMA) return bad("This backup version (" + b.schemaVersion + ") is not supported by this app.", "Phiên bản sao lưu (" + b.schemaVersion + ") không được hỗ trợ.");
  const ps = b.profiles;
  const ids = new Set();
  if (!Array.isArray(ps) || ps.length > MAX_PROFILES || !ps.every(p => p && typeof p.id === "string" && p.id &&
    !ids.has(p.id) && ids.add(p.id) && cleanName(p.name) && p.state && typeof p.state === "object")) {
    return bad("This backup file is damaged.", "Tệp sao lưu bị hỏng.");
  }
  if (b.adminConfig !== undefined && !isObj(b.adminConfig)) return bad("This backup file is damaged.", "Tệp sao lưu bị hỏng.");
  return { ok: true, backup: b };
}

// Replaces all profiles atomically. If the write fails, the current data stays untouched.
export function importBackup(b) {
  if (active && active.guest) throw new Error("guest");
  const next = emptyDb();
  for (const p of b.profiles) {
    next.profiles.push({ id: p.id, name: cleanName(p.name), avatar: p.avatar || null, pin: /^\d{4}$/.test(p.pin || "") ? p.pin : null,
      created: p.created || now(), lastUsed: p.lastUsed || p.created || now() });
    next.data[p.id] = merge(defaults(), clone(p.state));
  }
  // Older backups have no admin config: keep this device's one.
  next.admin = cleanAdmin(clone(b.adminConfig || db.admin));
  for (const id of Object.keys(next.admin.profiles)) if (!next.data[id]) delete next.admin.profiles[id];
  clearTimeout(timer); timer = null;
  writeDb(next); // throws on failure, before anything in memory changes
  db = next;
  active = null;
  replaceState(defaults());
  try { sessionStorage.removeItem(SESSION); } catch (e) { /* ignore */ }
  localStorage.removeItem(V1);
}

autoStart();

window.addEventListener("pagehide", flushSave);
window.addEventListener("beforeunload", flushSave);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSave(); });
