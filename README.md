# TalkReady Canada

Situational English role-play PWA for Vietnamese absolute beginners in Canada.
Static HTML/CSS/JS (ES modules). No backend, no sign-up, no analytics. Works offline after the first visit.

## Run locally

```sh
python3 -m http.server 8080      # any static server works
# open http://localhost:8080
```

Service workers need `https://` or `localhost`.

## Architecture

| Module | Path | Job |
|---|---|---|
| Content packs | `packs/*.json`, `packs/index.json` | All situation content (data only) |
| Content loader | `js/content-loader.js` | Fetch, validate, resolve phrase references |
| Lesson engine | `js/engine/lesson-engine.js` | Runs the fixed loop for any pack |
| Lesson steps | `js/engine/steps/*.js` | dialogue → chunks → listen-and-pick → word-order → shadow → speech check → role-play → SOS |
| SRS | `js/srs.js` | SM-2-lite review queue |
| Retention | `js/retention.js` | Daily goal (5/10/15 min), streak, freeze days |
| Storage | `js/storage.js` | One `localStorage` key: `talkready.v1` |
| Speech adapters | `js/speech/` | TTS, recognition, keyword spotting, recorder |
| Role-play feedback | `js/engine/roleplay-feedback.js` | What went well + at most 3 practice points (no scores) |
| Characters | `packs/characters.json`, `js/ui/characters.js` | Original inline-SVG anime characters; moods: greeting, listening, happy, sorry, rush |
| UI | `js/ui/`, `css/app.css` | Landing, dashboard, screens and shared widgets |
| Offline | `sw.js`, `manifest.webmanifest` | Precaches the app + the packs its data files point to (first lesson, placement, SOS and repair cards); other packs are cached when first opened |

Characters: a pack sets `dialogue.character`, and each role-play sets `character`, `mood` and optional per-turn `mood`. To add a persona, add an entry to `packs/characters.json` (colours, hair style, accessory).

Speech rules: recognition only where the browser supports it; keyword spotting; always shows “I heard: …”; never a percentage score; self-check fallback.

## Add a situation

1. Create `packs/<id>.json` (see [docs/PACK_SCHEMA.md](docs/PACK_SCHEMA.md)).
2. Add `<id>` to `packs/index.json`.
3. Run `python3 tools/validate_packs.py`.
4. Bump `VERSION` in `sw.js` so installed apps fetch the new files.

No code changes needed.

## Deploy

Any static host. Upload the repo root as-is.

- **GitHub Pages:** Settings → Pages → Deploy from branch → `main` / root.
- **Netlify / Cloudflare Pages:** no build command, publish directory `/`.

On a phone, open the URL, then “Add to Home Screen” to install.
