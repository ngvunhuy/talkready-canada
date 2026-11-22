// Explanation cards for classified mistakes: short form at the moment of the mistake, full form in Review.
import { esc, bi, listenRow } from "../ui/dom.js";
import { template, typeInfo, fill } from "./explanations.js";

const slots = e => ({ got: e.got, expected: e.expected, meaning: e.meaning });
// Label for the learner's answer: typed answers are never shown as "heard".
const GOT_LABEL = { typed: { en: "You typed", vi: "Bạn đã gõ" }, heard: { en: "I heard", vi: "Mình nghe được" } };
const gotLabel = e => GOT_LABEL[e.via] || { en: "Your answer", vi: "Câu của bạn" };

// Short card: type, simple Vietnamese, the correct natural English.
export function shortCard(e) {
  if (!e) return "";
  const t = typeInfo(e.errorType);
  const tp = template(e.explanationId);
  return '<div class="card explain short" data-type="' + esc(e.errorType) + '">' +
    '<div class="label">' + t.icon + " " + bi(t.en, t.vi) + "</div>" +
    (tp ? '<p class="vi-main">' + esc(fill(tp.short.vi, slots(e))) + "</p>" : "") +
    '<p class="model">' + esc(e.expected) + "</p>" + listenRow(e.expected) + "</div>";
}

// Full card for the review area.
export function fullCard(e, opts = {}) {
  const t = typeInfo(e.errorType);
  const tp = template(e.explanationId);
  return '<div class="card explain full" data-type="' + esc(e.errorType) + '">' +
    '<div class="label">' + t.icon + " " + bi(t.en, t.vi) + (opts.status ? ' <span class="tag">' + bi(opts.status) + "</span>" : "") + "</div>" +
    (tp ? '<p class="vi-main">' + esc(fill(tp.full.vi, slots(e))) + '</p><p class="tiny muted">' + esc(fill(tp.full.en, slots(e))) + "</p>" : "") +
    '<div class="label">' + bi("Natural English", "Tiếng Anh tự nhiên") + "</div>" +
    '<p class="model">' + esc(e.expected) + "</p>" + listenRow(e.expected) +
    (e.got ? '<p class="tiny muted">' + bi(gotLabel(e)) + ": “" + esc(e.got) + "”</p>" : "") + "</div>";
}
