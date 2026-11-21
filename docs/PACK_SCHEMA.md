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
Run `python3 tools/validate_packs.py` after editing.
