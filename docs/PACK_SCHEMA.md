# Content pack schema (v1)

A pack is one JSON file in `packs/<id>.json`, listed in `packs/index.json`.
The lesson engine reads only these fields; it has no pack-specific code.

```jsonc
{
  "schemaVersion": 1,
  "id": "supermarket",                 // must match the file name
  "version": 1,
  "status": "complete" | "starter",
  "icon": "🛒",
  "title": { "en": "Supermarket", "vi": "Siêu thị" },
  "canDo": { "en": "I can …", "vi": "Tôi có thể …" },
  "finishWell": { "roleplay": { "en": "…", "vi": "…" } },   // optional; replaces a "What went well" line on the finish screen (keys: roleplay, say, dialogue, shadow, phrases)
  "hero": { "character": "priya", "scene": "store", "hookEn": "…", "hookVi": "…", "phrase": "s1" },   // optional header on the situation page: a characters.json id, scene (cafe, clinic, phone, school, store, bus, home), one-line story hook (hookVi required). phrase = "phrase of the day" replayed on the finish screen (default: first chunk). No hero = plain header
  "roles": {                           // who the learner is, who they talk to
    "you":   { "en": "Shopper", "vi": "Người mua" },
    "other": { "en": "Cashier", "vi": "Thu ngân" }
  },
  "sections": [ { "id": "find", "en": "Finding things", "vi": "Tìm đồ" } ],   // optional, for the phrasebook
  "phrases": [
    { "id": "1", "n": 1, "section": "find", "en": "Excuse me, where is the milk?", "vi": "…",
      "keywords": ["where", "milk"] }  // optional; otherwise picked automatically
  ],
  "notes": [ { "en": "Canada tip…", "vi": "…" } ],                         // optional
  "dialogue": {
    "title": { "en": "…", "vi": "…" },
    "lines": [
      { "speaker": "other", "en": "Hi!", "vi": "Chào!" },                  // inline line
      { "speaker": "you", "phrase": "1" }                                  // or a phrase reference
    ],
    "gist": {                                                              // optional: the one meaning question after the learner first hears the scene
      "question": { "vi": "Ben vừa gọi gì?" },
      "options": [{ "vi": "Một ly latte", "icon": "☕" }, { "vi": "Một ly trà", "icon": "🍵" }],   // 2–4 options, Vietnamese (+ optional picture emoji)
      "answer": 0,                                                         // index into options
      "line": 2                                                            // dialogue line replayed after a wrong pick
    }
  },
  "sceneCard": { "place": { "vi": "Quầy cà phê" }, "goal": { "vi": "Hôm nay: nhận order latte từ Ben." } },   // optional step-0 text; default place = title.vi, goal = canDo.vi
  "chunks": ["1", "4", "7"],          // 3–5 phrase ids: the key phrases of the lesson
  "roleplays": [
    {
      "id": "checkout", "icon": "🧾",
      "title": { "en": "…", "vi": "…" },
      "goal":  { "en": "Pay and get a receipt.", "vi": "…" },
      "turns": [
        { "other": { "en": "Do you need a bag?", "vi": "…" }, "you": ["5"], "hint": { "vi": "…" } }
      ]
    }
  ],
  "sos": { "title": { "en": "When you're stuck", "vi": "…" }, "phrases": ["9", "10"] }
}
```

A role-play may set `"role": { "en": "Trainee", "vi": "Nhân viên đang học việc" }` to replace the
character's default `characters.json` role under the avatar in that role-play only (e.g. a character who is a
customer elsewhere but a new coworker here).

Phrase references can be an id string (`"5"`), `{ "phrase": "5" }`, or an inline `{ "en", "vi" }` object.

### Off-script turns and variants (R-06, A1+/A2 only: café 15–40, First week, Job interview, Supermarket, Bus & train, Doctor, Pharmacy)

```jsonc
{ "other": { "en": "Oh, wait — bacon and egg, not egg and cheese.", "vi": "…" },
  "you": ["16"],                                   // model: "Just to confirm, you would like bacon and egg?"
  "hint": { "vi": "…" },
  "offScript": { "kind": "changeMind", "confirm": ["bacon"] },   // changeMind | twoInOne | offMenu
  "reply": { "en": "Yes, bacon and egg, please.", "vi": "…" } }  // customer answers the check, then the role-play goes on
```

- The model phrase must use a repair + confirm pattern ("Sorry, let me check — do you mean…?", "Just to confirm, you would like…?").
- The turn also passes when the learner says ANY pattern from `packs/repair-card.json` (phrases with `keywords`) plus one `confirm` word.
- A1+ packs need at least one off-script turn and (café 15–40) a second role-play with a different `character`; extra role-plays open at `#/roleplay/<pack>/<id>`.
- Optional `"offScript": { …, "fromLevel": 2 }` leaves the turn out at the Supported role-play level (it is played from Standard, or 3 = Challenge only).

### Role-play levels (#23)

Each profile has a level per pack: 1 Supported (model answer after each try), 2 Standard (hint + model answer only on tap),
3 Challenge (Hint only after the first try; prefers the pack's second role-plays in lessons; natural-speed lines).
An optional turn field `"natural": { "en": "…", "vi": "…" }` is the other person's line at natural speed (vi optional,
defaults to `other.vi`); it replaces `other` at Challenge and is spoken at 1×. Packs without these fields work at every level.
Run `python3 tools/validate_packs.py` after editing.

## `taskOutcome` (optional, P1-04)

The real-world task the learner achieved, shown at the end of a role-play and listed on Me under
"Things I can do". Put it on the pack, or on a role-play when one pack has several different tasks
(role-play level wins). Never a score.

```json
"taskOutcome": {
  "en": "You took a full latte order and took payment.",
  "vi": "Bạn đã nhận trọn một order latte và tính tiền.",
  "can": { "en": "Take a coffee order and take payment", "vi": "Nhận order cà phê và tính tiền" }
}
```

## `missions` (optional, D-07)

One small real-world task per scenario, shown on the pack page and on the completion screens only.
Self-marked Done, stored per profile, never gates anything. `rp` (optional) ties a mission to a role-play.

```json
"missions": [
  { "id": "size", "rp": "regular", "en": "This week, … Tap Done when you did it.", "vi": "Tuần này, … Làm xong thì chạm Xong." }
]
```

## Character voices (packs/characters.json)

Each character may carry an optional, additive `voice` profile used by the text-to-speech casting (js/speech/tts.js):

```jsonc
"ben": { "name": "Ben", "role": { … }, …, "voice": { "pitch": 0.9, "rate": 0.95, "prefer": ["male"], "voiceName": "" } }
```

- `pitch` 0.8–1.4, `rate` 0.85–1.15 (multiplies the app speed). Keep values natural; children higher pitch, slightly slower.
- `prefer`: `female`, `male` or `any`; a soft tiebreak only (matched on common device voice names, ignored when unsure).
- `voiceName`: optional exact device voice name; "" = automatic.
- Speaking ids that have no avatar (e.g. `jake`) go in top-level `extraVoices: { id: { voice: { … } } }`.

Casting: voices are ranked by quality tier first (enhanced/premium/neural/Google, then plain, then compact), region second
(en-CA, en-US, en-GB, other English). The narrator ("you") gets the best voice (or the admin `tts_voice` pick); characters get
distinct voices in cast order until the pool runs out, then share one with a different pitch/rate. Dialogue lines with
`speaker: "other"` use `dialogue.character`; role-plays use the role-play's `character`.

## Listen-first dialogue

Every lesson opens with the scene card (`sceneCard`, or `title.vi` / `roles` / `canDo.vi` when absent), then the dialogue step runs in three phases:
hear the whole scene with no English in the DOM (only `dialogue.title.vi` as the situation line), one meaning question, then the
lines are revealed as they replay. Without `dialogue.gist` the engine builds a fallback from pack data only: "Bạn vừa nghe câu nào?"
with the Vietnamese of the other speaker's longest line as the answer and the Vietnamese of two pack phrases that are not in the
dialogue as distractors. If a pack has no such line or fewer than two such phrases, it gets no question and goes straight to the reveal.
