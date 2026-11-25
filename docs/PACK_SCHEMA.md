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
  "finishWell": { "roleplay": { "en": "…", "vi": "…" } },   // optional; replaces a "What went well" line on the finish screen (keys: roleplay, say, dialogue, shadow, phrases); "roleplay" is used only in a pack with ONE role-play (a pack with several gets each scene's own taskOutcome line)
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
  "listenPick": [ { "phrase": "1", "kind": "meaning" } ],   // Listen-and-pick items (P0-4); see below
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

**Script = practice (validator rule, owner finding 2026-11-24).** Every role-play model answer (`turns[].you`) must be a
verbatim line of the same pack — one of its `phrases` or `dialogue.lines` — compared without punctuation or case. A phrase
may carry `"modelAnswer": false` when QA found its English unnatural: it stays in the pack for the record (published English
is never rewritten silently) but no role-play may use it as a model answer. Exercised on `tests/fixtures/broken-model-answer.json`.

**Keywords: one dropped filler word must still pass.** `keywords` name the words that carry the meaning. A correct reading
that drops one filler word (a, the, please, so, just, now, okay, …) must still pass, so fillers are never keywords.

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

## `listenPick` (P0-4)

One item per Listen-and-pick question. The learner hears `phrase` and picks an answer; options are rendered
strictly by `kind`, so the step can only be passed by listening:

| kind | question | options |
|---|---|---|
| `meaning` (default) | "What does it mean?" | Vietnamese and/or pictures, never English. Without `options` the engine uses the phrase's `vi` plus two other pack phrases' `vi` |
| `discrimination` | "Which line did you hear?" | exactly two English lines, both from this pack's `dialogue.lines` (heard and read in the reveal) |

```json
"listenPick": [
  { "phrase": "4", "kind": "meaning" },
  { "phrase": "4", "kind": "meaning", "options": [{ "vi": "Một ly latte", "icon": "☕" }, { "vi": "Một ly trà", "icon": "🍵" }], "answer": 0 },
  { "phrase": "4", "kind": "discrimination", "options": ["4", "9"] }
]
```

An item with a missing or unknown `kind`, or a discrimination item that breaks its rule, is shown as a meaning item.
A pack without `listenPick` uses its `chunks` as meaning items. The validator fails a meaning item with English
options and a discrimination item whose options are not two different lines of the same pack's dialogue.
When the pack holds another line a Vietnamese speaker could read as the same meaning (e.g. "Sounds good!" next to
"Vâng, vậy thì tốt quá!"), give the item authored `options` (answer = the phrase's own `vi`, distractors clearly
different). Drills re-ask such an item with exactly these options. The validator also fails authored options that
repeat a `vi` or whose answer is not the phrase's `vi`.
Classification is metadata only: never rewrite a published phrase to make an item fit.

## Role-play outcome (P0-5)

A role-play always runs to the end. At the end the engine computes the outcome from the turns: the task is
**reached** when no reply ended missed (spoken/typed keywords not found) and at least half the replies were
verified (spoken or typed with the key words). "I said it" is a self-pass: not a miss, not verified. Reached → the
`taskOutcome` is shown and recorded as earned (`rp.<id>.earned`), which the map and "Things I can do" read.
Not reached → "Mình đã đi hết cảnh. Luyện thêm mấy câu này nhé:" with every reply that was not verified, queued for
review. The finish card names the role-play's own counterpart (`role`, else the character's role).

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

## Beginner words (`words`, `soundFocus`, B-1, optional)

A pack with `words` runs the beginner track; packs without it keep the listen-first flow above unchanged.

```json
"words": [ { "word": "coffee", "vi": "cà phê", "picture": "☕", "stress": "COFFee", "lineRef": "20" } ],
"soundFocus": { "target": "final-consonants", "titleVi": "Âm cuối", "titleEn": "Final sounds", "tipVi": "…",
  "items": ["milk", "card", "get"], "endings": { "milk": "k", "card": "d", "get": "t" } }
```

- `words` (1–8): `word`, `vi`, `stress` required. `stress` is the word with the stressed syllable in UPPERCASE ("COFFee",
  "thirTEEN"). `picture` is an emoji. `lineRef` is a phrase id or `d-<dialogue line index>` whose English contains the word.
  Every word must appear (whole word) in the pack's dialogue or phrases.
- `soundFocus`: one per pack. `items` are pack words or words of the dialogue; `endings` (optional) names each item's
  final sound for the feedback line as plain lowercase letters (`"s"`, `"z"`, `"ft"`), no IPA and no slashes
  (every pack, Lesson 1 included). No heteronym (`read`, `close`, `minute`, … — the list is `tools/heteronyms.json`) may be a target word or a soundFocus item unless the pack has recorded word audio `w-<word>` that fixes the pronunciation (word playback has no context); the validator rejects it. The retry/pass copy defaults to final sounds ("Hold the
  ending: …", "I can hear the ending."); a pack with another `target` sets `tryEn`/`tryVi`/`passEn`/`passVi`
  (`{tail}` = the word). Café lessons follow the Vietnamese-L1 priority order, cycled: `final-consonants` → `s-endings`/`ed-endings`/
  `s-ed-endings` → `final-clusters` → `initial-clusters` → `sh-ch-j` → `final-l` → `ee-i` → `word-stress`, then again.
  It is a priority order, not a strict sequence: adjacent targets may appear in either order when the lesson's own
  words dictate it (e.g. Lesson 20 `ee-i` before Lesson 21 `final-l`).
- Recycling (B-2a, full path B-2b): `tools/validate_packs.py` (`practised()`) fails if any target word of café lessons
  1–14 has fewer than 10 practised encounters across ALL café packs in `index.json` order, counting only what every
  learner meets on a fresh profile's FIRST pass: every dialogue line, every chunk, the 4 lowest-count listen-pick items
  (the step samples 4), and in the role-play the engine picks first (`nextRoleplay` with no progress: Supported/Standard
  the first role-play, Challenge the second) at the level that meets the word least, each turn's partner line (Challenge:
  `natural`) and `reply`; off-script turns from their `fromLevel`. Later visits may play other role-plays; that only adds.
  Model answers (`turns[].you`) never count: on a successful speaking path without Hint they stay behind a closed toggle at
  every level. Phrasebook-only lines never count. A word counts only in the sense its lesson teaches:
  `tools/recycling-senses.json` lists the other senses removed first. Example, `quarter` (Lesson 5, the coin): coin uses
  ("Here is a quarter") and price uses ("two dollars and a quarter" = the coin's 25-cent value) count; clock uses
  ("a quarter past eight", "a quarter to seven") are the time sense and are removed.
  `tests/fixtures/under-recycled.json` proves the gate fires; `tests.js` plays every café role-play at each level on a
  fresh profile and checks the lines shown equal the counted ones.
- Lesson: scene card → Words First (one word per screen: picture, audio, stressed spelling, Vietnamese, "Nói theo";
  "Đã biết" skips) → the dialogue exchange by exchange (hear with the English hidden, then reveal line by line with the
  target words tappable) → the whole dialogue once with the English hidden → the gist question → … → Say it + one
  sound-focus micro-task. Exchanges: consecutive lines up to a speaker-pair boundary (pairs of lines when speakers alternate).
- Study Script (`#/script/<pack>`): the whole dialogue, EN + VI, words tappable, play-all; from the lesson finish card,
  the pack page and (after the lesson) the pack's card on Home and the map.
- Review: each word becomes a word card (`<pack>/w:<word>`) when the lesson is finished (or on the next launch for lessons
  finished earlier). Rule (PR #18, with its exception): never-reviewed word cards lead the very next Review session
  (newest lesson first, at most 8; "newest" = the lesson completion order `packs[<pack>].seq`, then the completion day
  `packs[<pack>].last`, then the later position in `packs/index.json`, never the card's day-level `added`, so cards
  seeded for older lessons sort behind the lesson just finished) inside the shared 20-card cap, so a phrase backlog cannot hide them, EXCEPT words the
  learner tapped "Đã biết": those are marked known (`packs[<pack>].known`), their cards are due in 3 days (also on a replay: a card that already
  exists is pushed to 3 days out, never brought forward), and they are absent from today's session (only cards due on or before today are planned; overdue cards are included). "Nói theo / I said it" does not mark a word known.
  A brief restating this rule must keep the exception; `tests.js` drives Lesson 16 both ways through the engine. Audio: `tools/generate_audio.py` writes `w-<word>` clips for words and sound-focus items.
