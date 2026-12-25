# TalkReady Canada

**Situational English for absolute beginners starting a new life and a first job in Canada.**

Live demo: https://talkready-canada.pages.dev/

TalkReady Canada is a mobile-first progressive web app that teaches practical spoken English to Vietnamese newcomers at pre-CLB to CLB 1 level. Instead of grammar drills and vocabulary lists, every lesson is built around a real situation a newcomer faces in Regina, Saskatchewan: a first shift in a restaurant kitchen, a bakery counter, a supermarket aisle, a school office, a clinic, a landlord, a bus stop.

I built it for a member of my own family who arrived in Canada in November 2026 with almost no English and was preparing to start her first Canadian job. That constraint shaped every product decision in this repository.

## Why this exists

Most language apps assume the learner already reads English, owns a recent phone, has reliable data, and tolerates being scored. A true beginner settling in a new country has none of those advantages. TalkReady is designed around the opposite assumptions:

- **Never block the learner.** Speech recognition can fail, the network can drop, the answer can be wrong. The lesson always continues.
- **No percentage pronunciation scores.** A beginner who sees "42%" stops speaking. Feedback is encouraging, specific, and shows exactly what the app heard.
- **Vietnamese support everywhere it helps**, fading as the learner grows.
- **Offline-first.** Lessons, audio and progress work without a connection after the first visit.
- **Big touch targets, one clear action per screen**, tested at 375x667.

## What is inside

119 lessons across six tracks:

| Track | Lessons | Focus |
| --- | ---: | --- |
| Foundations | 24 | Sounds, greetings, numbers, money, time, home, food, health, winter clothing, directions, one grammar pattern per lesson |
| Cafe | 38 | Counter service, orders, payment, problems |
| Restaurant Kitchen | 16 | Kitchen helper to order taker: toppings, sizes, tickets, phone orders, allergy escalation |
| Bakery | 14 | Products, quantities, freshness, counter service |
| Supermarket | 14 | Aisles, prices, sizes, stock questions, checkout |
| Daily Life | 13 | School, healthcare, housing, banking, transit, safety, job interviews |

Each lesson follows the same beginner-safe flow: words first with pictures and Vietnamese meanings, a chunked dialogue heard before the text is revealed, key lines, listening choices, sentence building, guided speaking with a pause to think, role-play, and SOS survival lines the learner can keep.

Target vocabulary is deliberately recycled at least ten times across lessons, and shared "spine" phrases repeat verbatim across tracks so encounters accumulate instead of resetting.

## Speaking practice, and a real platform bug

Speaking checks record the learner and transcribe with Whisper (`@cf/openai/whisper-large-v3-turbo`) through a Cloudflare Pages Function, then a forgiving keyword matcher judges the transcript. The matcher understands common Vietnamese-accent patterns, such as dropped final consonants and plural endings, while treating numbers, sizes and negations as critical tokens that must be right.

This architecture exists because of a platform defect I diagnosed during real-device testing: on iOS Safari, `webkitSpeechRecognition` works once per tab and then returns silent audio, especially after an `<audio>` element plays between sessions, which is exactly the listen-then-speak loop a language app needs (WebKit bugs 326069, 321436, 331739). The fix was to stop depending on it: record with `MediaRecorder`, transcribe server-side, and keep Web Speech only as a fallback, followed by "I said it" self-pass and typing. Recognition failure can never trap the learner.

## Tech stack

- Vanilla JavaScript PWA, no framework, no analytics, no tracking
- Data-driven curriculum: lesson packs as JSON, validated by scripts in `tools/`
- Pre-recorded model audio, loudness-normalized to about -16 LUFS, lazy-loaded per lesson
- Cloudflare Pages hosting, Pages Functions for the transcription endpoint
- Cloudflare Workers AI for Whisper transcription
- Service worker precache for offline lessons; first visit stays under 1.5 MB
- Progress in `localStorage` with export and import backup; guest mode has full curriculum parity

## Run locally

The app is static. Serve the repository root with any static server:

```bash
npx serve .
```

The speaking check calls `/api/transcribe`, which needs the Cloudflare Pages Function and a Workers AI binding. Without it, the app degrades gracefully to the fallback speaking options, by design.

## Product and engineering notes

- Curriculum, UX and acceptance criteria are documented in `docs/`, including panel design reviews run from multiple specialist perspectives before each track was built.
- Every change ships through a pull request with automated checks, a content validator, and live QA against the deployed build.
- Speech and audio fixes are only accepted after many consecutive attempts on a real iPhone, not simulated QA. That rule was written after simulated tests passed while the real device failed.

## Roadmap

- Slower beginner ramp: word, chunk, mini-dialogue, then full lessons
- More daily-life vocabulary and listening discrimination practice
- Real gist questions across older packs
- Voice quality blind test with the actual learner

## License

Source code is released under the MIT License, see [LICENSE](LICENSE). Lesson content, audio and artwork are all rights reserved unless stated otherwise.

## Author

Built by Vu Nguyen, a data and analytics leader with 15+ years of experience, now based in Regina, Saskatchewan, as a practical AI product for his family and a portfolio of end-to-end product, curriculum and engineering work.
