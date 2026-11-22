// Error taxonomy and the per-profile mistake log. Classification is rule-based and runs only on this device.
// Log entry: { id, date, packId, scenarioId, exerciseKind, errorType, expected, got, via, explanationId, phraseId, item, src }.
// via: how `got` was given — "heard" (recognition returned a transcript), "typed", or "picked" (tapped option / tiles).
import { state, save } from "../storage.js";
import * as srs from "../srs.js";
import { today } from "../date.js";
import { templateId } from "./explanations.js";

export const TYPES = ["pronunciation", "grammar", "vocabulary", "listening", "communication"];
export const LOG_CAP = 500;

export function learn() {
  if (!state.learn || typeof state.learn !== "object") state.learn = {};
  const l = state.learn;
  if (!Array.isArray(l.log)) l.log = [];
  if (!l.older || typeof l.older !== "object") l.older = { total: 0, byType: {} };
  if (!l.older.byType) l.older.byType = {};
  if (!l.items || typeof l.items !== "object") l.items = {};
  if (l.placement === undefined) l.placement = null;
  return l;
}

// The rules. ev.kind is the exercise kind; returns an error type, or null when it is not a mistake.
//  pronunciation: keyword not heard in say-it / shadow (recognition transcript only; self-check and typed answers never are)
//  vocabulary:    say-it answered by typing, with the key words missing (wrong word choice)
//  grammar:       word-order answer in the wrong order
//  vocabulary:    listen-and-pick wrong without replaying (picked a line with another meaning)
//  listening:     listen-and-pick wrong after replaying the audio
//  communication: role-play turn needed a hint or SOS, or its goal line was not said
//  listening:     numbers drill, picked the wrong written number after hearing it (numbersListen)
//  pronunciation: numbers drill, the key number words were not said or typed (numbersSay; self-check never is)
export function classify(ev) {
  switch (ev.kind) {
    case "speechCheck": case "shadow": return ev.self || ev.pass ? null : ev.typed ? "vocabulary" : "pronunciation";
    case "wordOrder": return ev.correct ? null : "grammar";
    case "listenPick": return ev.correct ? null : ev.replayed ? "listening" : "vocabulary";
    case "numbersListen": return ev.correct ? null : "listening";
    case "numbersSay": return ev.self || ev.pass ? null : "pronunciation";
    case "roleplay": return ev.hint || ev.sos || (!ev.self && !ev.pass) ? "communication" : null;
    default: return null;
  }
}

export const itemKey = (packId, phraseId, type) => packId + "/" + phraseId + "#" + type;

// "heard" only when speech recognition actually returned a transcript.
export function viaOf(ev) {
  if (ev.kind === "listenPick" || ev.kind === "wordOrder" || ev.kind === "numbersListen") return "picked";
  if (ev.typed) return "typed";
  return ev.got ? "heard" : null;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Classifies an exercise event and logs it. Returns the log entry (with .meaning for the card) or null.
// ev: { kind, packId, scenarioId?, phraseId, expected, got, meaning?, src?, meta?, srs?: false, ...rule fields }
export function noteEvent(ev) {
  const type = classify(ev);
  if (!type) return null;
  const l = learn();
  const e = {
    id: uid(), date: new Date().toISOString(), packId: ev.packId, scenarioId: ev.scenarioId || ev.packId,
    exerciseKind: ev.kind, errorType: type, expected: ev.expected || "", got: ev.got || "",
    via: viaOf(ev), explanationId: templateId(type, ev.kind), phraseId: ev.phraseId != null ? String(ev.phraseId) : null, src: ev.src || "lesson",
  };
  if (ev.meaning) e.meaning = ev.meaning;
  e.item = e.phraseId ? itemKey(e.packId, e.phraseId, type) : null;
  l.log.push(e);
  while (l.log.length > LOG_CAP) {
    const old = l.log.shift();
    l.older.total = (l.older.total || 0) + 1;
    l.older.byType[old.errorType] = (l.older.byType[old.errorType] || 0) + 1;
    if (!l.older.since || old.date < l.older.since) l.older.since = old.date;
  }
  if (e.item) {
    const it = l.items[e.item] || (l.items[e.item] = { packId: e.packId, phraseId: e.phraseId, type, kind: ev.kind, first: e.date, misses: 0, drills: 0, okSessions: [], resolved: null });
    it.misses++;
    it.last = e.date;
    it.kind = ev.kind;
    it.expected = e.expected;
    if (ev.meta) it.meta = ev.meta;
    it.okSessions = []; // a new miss means it is not fixed yet
    it.resolved = null;
    if (ev.srs !== false) srs.lapse(e.packId, e.phraseId); // generated items (numbers drill) have no phrase card
  }
  save();
  return e;
}

// A drill answer for one item. Resolved only after correct answers in two DIFFERENT drill sessions.
// Returns "resolved" | "once" | "open".
export function noteDrillResult(key, sessionId, correct) {
  const it = learn().items[key];
  if (!it) return "open";
  it.drills = (it.drills || 0) + 1;
  if (!correct) { it.okSessions = []; it.resolved = null; save(); return "open"; }
  if (!it.okSessions.includes(sessionId)) it.okSessions.push(sessionId);
  if (it.okSessions.length >= 2 && !it.resolved) it.resolved = today();
  save();
  return it.resolved ? "resolved" : "once";
}

export const recentMistakes = (n = 30) => learn().log.slice(-n).reverse();
export const itemOf = e => (e && e.item ? learn().items[e.item] || null : null);
