// Registry of lesson steps. Each step: { title: {en, vi}, render(body, ctx) } and calls ctx.next() when done.
import dialogue, { wordsFirst } from "./dialogue.js";
import pattern from "./pattern.js";
import chunks from "./chunks.js";
import listenPick from "./listen-pick.js";
import wordOrder from "./word-order.js";
import shadow from "./shadow.js";
import speechCheck from "./speech-check.js";
import roleplay from "./roleplay.js";
import sos from "./sos.js";

export const STEPS = { words: wordsFirst, pattern, dialogue, chunks, listenPick, wordOrder, shadow, speechCheck, roleplay, sos };
