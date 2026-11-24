# Standing checks for every lesson pack

From the owner's real-phone test of the Café lesson (2026-11-24). Apply them to every new or revised pack; when an
older pack fails one, fix it in that pack's own PR.

| # | Check | How it is enforced |
|---|-------|--------------------|
| a | Practice and model lines are verbatim lines of the pack's own dialogue or phrases (punctuation-insensitive). A line QA flags as unnatural gets `"modelAnswer": false`, never a silent rewrite. | `tools/validate_packs.py` (model-answer rule + broken-fixture self-test) |
| b | The primary action is visible without scrolling at 375×667. Speaking steps put their controls in the sticky `.action-bar`; secondary content (model answer, hint) is collapsed until tapped. | `tests/tests.js` “owner F2”; screenshot at 375×667 in the PR |
| c | No manual reveal tap in the dialogue step: a chunk's script appears when its audio ends, and also when the audio fails. | `tests/tests.js` “owner F4” |
| d | Recognition shows the live interim transcript, starts only after playback has released the audio session, retries once on an empty result, and keeps the 3-path fallback (Try again / I said it ✓ / Type it). | `tests/tests.js` “owner F1” (mocked); real-phone check before release (PHONE-GATE) |
| e | Keywords: a correct reading that drops one filler word still passes. | Keyword audit in the PR (fillers are never keywords, see PACK_SCHEMA.md) |
