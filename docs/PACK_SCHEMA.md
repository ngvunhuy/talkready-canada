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
    ]
  },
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

Phrase references can be an id string (`"5"`), `{ "phrase": "5" }`, or an inline `{ "en", "vi" }` object.

### Off-script turns and variants (R-06, A1+ only: café 15–28 and First week)

```jsonc
{ "other": { "en": "Oh, wait — bacon and egg, not egg and cheese.", "vi": "…" },
  "you": ["16"],                                   // model: "Just to confirm, you would like bacon and egg?"
  "hint": { "vi": "…" },
  "offScript": { "kind": "changeMind", "confirm": ["bacon"] },   // changeMind | twoInOne | offMenu
  "reply": { "en": "Yes, bacon and egg, please.", "vi": "…" } }  // customer answers the check, then the role-play goes on
```

- The model phrase must use a repair + confirm pattern ("Sorry, let me check — do you mean…?", "Just to confirm, you would like…?").
- The turn also passes when the learner says ANY pattern from `packs/repair-card.json` (phrases with `keywords`) plus one `confirm` word.
- A1+ packs need at least one off-script turn and (café 15–28) a second role-play with a different `character`; extra role-plays open at `#/roleplay/<pack>/<id>`.
Run `python3 tools/validate_packs.py` after editing.
