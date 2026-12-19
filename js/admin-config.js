// adminConfig: the single, versioned configuration object for this device, set in admin mode.
// The engine and screens read it only through cfg(); admin controls write it only through setGlobal()/setProfile().
// Keys are flat snake_case with typed values and defaults in code, so they can map 1:1 onto a server remote-config.
// Stored inside talkready.v2 (so backups include it); per-profile overrides only where a key allows it.
import { adminConfigData, writeAdminConfig, activeProfile, activeId as sessionId, guestOverrides, profileState, setProfileGoal, profiles } from "./storage.js";

export const CONFIG_VERSION = 1;

// scope: "global" = device-wide; "profile" = per profile only; "both" = device default + optional per-profile override.
export const KEYS = {
  packs_hidden:               { type: "string[]", def: [], scope: "global" },
  packs_show:                 { type: "string[]", def: [], scope: "profile" }, // shown for this profile even if hidden globally
  packs_hide:                 { type: "string[]", def: [], scope: "profile" }, // hidden for this profile even if shown globally
  goal_default_min:           { type: "number", def: 15, values: [5, 10, 15], scope: "global" },
  goal_min:                   { type: "number", def: 15, values: [5, 10, 15], scope: "profile", profileSetting: true },
  roleplay_cap:               { type: "string", def: "all", values: ["a0a1", "a1plus", "all"], scope: "both" },
  vi_support:                 { type: "string", def: "full", values: ["full", "reduced", "minimal"], scope: "both" },
  hints_enabled:              { type: "boolean", def: true, scope: "global" },
  sos_always_visible:         { type: "boolean", def: false, scope: "global" },
  speech_recognition_enabled: { type: "boolean", def: true, scope: "global" },
  sound_fx:                   { type: "boolean", def: false, scope: "global" }, // D-09: 3 small sounds (success, completion, attention); off by default
  tts_rate_default:           { type: "number", def: 1, values: [0.75, 1], scope: "global" },
  tts_voice:                  { type: "string", def: "", scope: "global" }, // narrator voice name; "" = automatic best voice
  ui_font_size:               { type: "string", def: "standard", values: ["standard", "large"], scope: "both", simpleDef: "large" },
  ui_language:                { type: "string", def: "en", values: ["en", "vi"], scope: "global" },
  // Simple mode: a presentation filter (fewer tabs, VI-first tab labels, no landing page, Large text by default).
  // Never touches learning data; turning it off removes the key, so the config is exactly as before.
  simple_mode:                { type: "boolean", def: false, scope: "profile" },
  audio_only:                 { type: "boolean", def: false, scope: "profile" }, // admin override (product default off): hide English in listen-and-pick + drills until answered. The dialogue step is always listen-first.
  simple_picker_guest:        { type: "boolean", def: true,  scope: "global" }, // show Guest on the Simple picker (Guest parity: never hidden by default)
  guest_simple_mode:          { type: "boolean", def: false, scope: "global" }, // every Guest session starts in Simple mode (a device setting, not progress); off = same default as a new profile
};

function valid(key, v) {
  const k = KEYS[key];
  if (!k) return false;
  if (k.type === "string[]") return Array.isArray(v) && v.every(x => typeof x === "string");
  if (typeof v !== k.type) return false;
  return !k.values || k.values.includes(v);
}

const listeners = new Set();
export const onConfigChange = fn => listeners.add(fn);
const data = () => adminConfigData();
function commit(next) { next.version = CONFIG_VERSION; writeAdminConfig(next); listeners.forEach(fn => fn()); }
const copy = o => JSON.parse(JSON.stringify(o));
// The guest session is configured like a profile under this id; its overrides live in memory only (never stored).
export const GUEST = "guest";
const activeId = () => { const p = activeProfile(); return p ? p.id : sessionId() === GUEST && guestOverrides() ? GUEST : null; };
const overridesOf = id => (id === GUEST ? guestOverrides() : data().profiles[id]);
function writeOverrides(profileId, change) {
  if (profileId === GUEST) {
    const o = guestOverrides();
    if (o) { change(o); listeners.forEach(fn => fn()); }
    return;
  }
  const next = copy(data());
  const o = next.profiles[profileId] || (next.profiles[profileId] = {});
  change(o);
  if (!Object.keys(o).length) delete next.profiles[profileId]; // removing the last override restores the exact previous config
  commit(next);
}

export function getGlobal(key) {
  const v = data().values[key];
  return valid(key, v) ? v : copy(KEYS[key].def);
}

export function getOverride(profileId, key) {
  if (KEYS[key].profileSetting) {
    const s = profileState(profileId);
    const v = s && s.settings && s.settings.goalMin;
    return valid(key, v) ? v : undefined;
  }
  const o = overridesOf(profileId);
  return o && valid(key, o[key]) ? o[key] : undefined;
}

// The one accessor: effective value for a profile (default: the active one).
// Keys with simpleDef use it as the profile's default in Simple mode (an explicit per-profile override still wins).
export function cfg(key, profileId = activeId()) {
  const k = KEYS[key];
  if (!k) throw new Error("Unknown config key " + key);
  if (k.scope !== "global" && profileId) {
    const o = getOverride(profileId, key);
    if (o !== undefined) return o;
    if (key === "simple_mode" && profileId === GUEST) return getGlobal("guest_simple_mode");
    if (k.simpleDef !== undefined && isSimple(profileId)) return copy(k.simpleDef);
  }
  return k.scope === "profile" ? copy(k.def) : getGlobal(key);
}

export const isSimple = (profileId = activeId()) => cfg("simple_mode", profileId) === true;
// What simple_mode is with no override: Guest follows the device's "Guest starts in Simple mode"; a profile starts in Full.
export const simpleDefault = profileId => profileId === GUEST && getGlobal("guest_simple_mode") === true;
// The profile picker is device-wide: it is Simple while any saved profile is in Simple mode.
export const simplePicker = () => profiles().some(p => isSimple(p.id));

// value === undefined removes the device value (back to the code default).
export function setGlobal(key, value) {
  if (!KEYS[key] || KEYS[key].scope === "profile" || (value !== undefined && !valid(key, value))) throw new Error("Bad config value for " + key);
  const next = copy(data());
  if (value === undefined) delete next.values[key]; else next.values[key] = value;
  commit(next);
}

// value === undefined removes the profile's override.
export function setProfile(profileId, key, value) {
  const k = KEYS[key];
  if (!k || k.scope === "global" || (value !== undefined && !valid(key, value))) throw new Error("Bad config value for " + key);
  if (k.profileSetting) { setProfileGoal(profileId, value); listeners.forEach(fn => fn()); return; }
  writeOverrides(profileId, o => { if (value === undefined) delete o[key]; else o[key] = value; });
}

// ---- pack visibility ----
export function packVisible(packId, profileId = activeId()) {
  if (profileId) {
    if (cfg("packs_hide", profileId).includes(packId)) return false;
    if (cfg("packs_show", profileId).includes(packId)) return true;
  }
  return !getGlobal("packs_hidden").includes(packId);
}

// Per-profile visibility override for one pack: "show" | "hide" | undefined (follow the device setting).
export function packOverride(profileId, packId) {
  return cfg("packs_hide", profileId).includes(packId) ? "hide" : cfg("packs_show", profileId).includes(packId) ? "show" : undefined;
}

export function setPackOverride(profileId, packId, mode) {
  const show = cfg("packs_show", profileId).filter(id => id !== packId);
  const hide = cfg("packs_hide", profileId).filter(id => id !== packId);
  if (mode === "show") show.push(packId);
  if (mode === "hide") hide.push(packId);
  writeOverrides(profileId, o => { o.packs_show = show; o.packs_hide = hide; });
}

export function setPackHidden(packId, hidden) {
  const list = getGlobal("packs_hidden").filter(id => id !== packId);
  if (hidden) list.push(packId);
  setGlobal("packs_hidden", list);
}

// ---- admin lock (a convenience lock, not security) ----
export const adminPinSet = () => !!data().lock.pin;
export const checkAdminPin = pin => !!data().lock.pin && data().lock.pin === pin;
export function setAdminPin(pin) {
  if (!/^\d{4,6}$/.test(pin)) throw new Error("PIN must be 4-6 digits");
  const next = copy(data());
  next.lock = { pin };
  commit(next);
}

// ---- app-wide presentation: applied on start and after every change ----
export function applyConfig() {
  const html = document.documentElement;
  const vi = cfg("vi_support");
  html.classList.toggle("font-large", cfg("ui_font_size") === "large");
  html.classList.toggle("simple-mode", isSimple());
  html.classList.toggle("ui-vi-first", cfg("ui_language") === "vi");
  html.classList.toggle("vi-reduced", vi === "reduced");
  html.classList.toggle("vi-minimal", vi === "minimal");
  html.classList.toggle("vi-fade", vi !== "full");
  html.lang = cfg("ui_language") === "vi" ? "vi" : "en";
}
onConfigChange(applyConfig);
