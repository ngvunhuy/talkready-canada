# TalkReady Canada — Agent Handover (20/12/2026)

Read this first. Any agent continuing TalkReady must read this file, then
`AGENTS.md` (repo root), `docs/STANDING-CHECKS.md` (repo), `docs/BACKLOG.md`
(local planning copy), and the panel design for the area touched.

## 1. Product and users
Situational English PWA for a Vietnamese true-beginner (owner's wife, A0,
basic English, replies slowly) settling in Regina, Saskatchewan. First job:
kitchen helper at Westos Restaurant & Lounge from 01/01/2027; also applying
to bakery roles. Family use, non-commercial. Owner: Vu. Assistant role:
AI Product Director/CTO/QA over Devin (coding agent). Devin Max ended
20/12/2026; future dev may be any agent with GitHub access.

## 2. Environments
- Repo: github.com/ngvunhuy/talkready-canada (private, source of truth).
- Prod: https://talkready-canada.pages.dev/ Cloudflare Pages, auto-deploy
  from main, ~1-2 min lag. SPA fallback returns index.html 200 for missing
  paths: always JSON-parse fetched pack output.
- Verify live version: fetch `/sw.js?cb=<random>`, read VERSION const.
  Current: talkready-v76, 103 packs (20/12/2026).
- Server: Cloudflare Pages Functions `functions/api/transcribe.js`,
  Workers AI binding `AI` (wrangler.toml), model
  `@cf/openai/whisper-large-v3-turbo`. Binding attached on Production,
  verified live 19/12 (3 real samples, 0.7-1.4s). Free tier 10k
  neurons/day ≈ 214 audio-min/day. No audio stored/logged.
- Local planning repo: ~/workspace/projects/talkready-canada/ (docs,
  briefs, BACKLOG verdict log). Its paths may lag repo; briefs self-contained.
- gh CLI NOT authenticated in Muse VM; signed-out GitHub = 404 private.
  Devin work via cloud browser (signed in there). Never request GitHub
  login from owner. Admin PIN in test browser: 1234 (test only).
- Direct curl to pack JSON: Cloudflare 403 with default UA; use browser UA.

## 3. Architecture
Vanilla JS PWA, no framework, no analytics. Content is data: pack JSON in
`packs/` (index.json lists all). Audio MP3 lazy-loaded, manifest
`audio/manifest.json`, all clips loudness-normalized -16 LUFS, TP ≤ -1 dBTP
(tools/generate_audio.py --normalize, tools/check_loudness.py gate).
First visit ~1.1 MB, budget <1.5 MB. Offline-first for lesson content;
speaking check needs network for Whisper, degrades gracefully.
Storage: localStorage `talkready.v2` single key, sessionStorage
`talkready.session`, MAX_PROFILES=6, backup export/import in Me.
iOS Safari tab vs Home Screen PWA = separate localStorage; learner must
use one fixed place, preferably Home Screen icon.
Key modules: js/speech/recognition.js (session manager, fallback),
js/speech/audio.js (shared element + WebAudio), js/speech/tts.js
(releaseAudio), js/speech/keywords.js (matcher), js/ui/speak-check.js,
js/engine/steps/dialogue.js (Words First + steps), js/learning/placement.js,
js/main.js (tabs/no-tabs).

## 4. Speech stack (hard-won, do not regress)
Primary: MediaRecorder capture (audio/mp4 iOS, webm elsewhere), tap start,
auto-stop 600ms silence (v75), max 8s, live level meter, POST form
audio+prompt to /api/transcribe, matcher on transcript, "I heard:" shown.
Fallback chain: Web Speech, then "I said it ✓", then Type it. Never blocks.
WHY: iOS webkitSpeechRecognition is broken for listen-then-speak loops.
WebKit bugs 326069 (works once per tab, later silent/aborted), 321436
(audio element playback between sessions kills recognition), 331739
(stop/abort wedges capture). Two patch rounds (v70 final-only judging,
v73 session serialization) failed on real iPhone. Do not return to Web
Speech as primary on iOS.
Model audio: WebAudio primary with HTMLAudioElement fallback if context
not running within 300ms (v75, after v74 silent-audio regression).
Ting chime on pass (v75), mute toggle in Me. Result one-screen,
auto-advance 1.2s after pass, tap to stay (v75).
Matcher: ≥60% keywords, numbers/sizes/negations critical tokens,
Vietnamese-accent normalisation (final -s/-ed dropped, th→t/d, v→b/f,
final consonant dropped, l/r). No % pronunciation score, banned permanently.

## 5. Curriculum state (103 packs)
Café 1-40, Westos 1-16 (kitchen helper → order taker, real menu),
Bakery 1-14, Supermarket 1-14, Foundations 1-8 (Stage A slow ramp,
4 words/lesson), plus 911/School/health/banking/housing/job packs.
Beginner flow: Words First 5-8 (Foundations 4) → chunked dialogue
hear→reveal EN+VI → whole listen + gist → key lines → listen & pick →
build it ≤3 → say it (4s anticipation pause) + sound focus → role-play
→ SOS + permanent Study Script. Recycling ≥10 practised encounters
(phrasebook-only never counts). Role-play model answers verbatim from
pack dialogue/phrases, validator-enforced. Allergy: check manager before
remake/reassurance, never reassure first. Shared spine phrases reused
verbatim across tracks. words[] {word, vi, picture, stress, lineRef};
word must appear in dialogue/phrases; soundFocus plain letters, no IPA.
Slow ramp (wife: too hard/fast, 20/12): Stage A Foundations done;
Stage B words+chunks+pattern card, Stage C mini-dialogue, Stage D full
lessons progressively. See PANEL-DESIGN-SLOW-RAMP-2026-12-20.md.
Review: 20-card cap, WORD_SLOTS=8, never-reviewed word cards lead by
lesson recency; "Đã biết" due +3 days, absent from immediate Review;
words-known = distinct words with ≥2 successful Review recalls.
Survival task only when role-play goal reached; self-pass counts at
Supported level only. Guest parity: identical curriculum, progress not
saved, backup hidden. Simple parity: same surfaces incl Review tab.

## 6. Done (merged PRs, condensed)
Nov: base app, Café, identity/admin, simplification, M6 911+School,
Waves 1-3 (51 packs), audio pilot, P0 journey redesign, B-1/B-2/B-3,
Guest parity. 18-20/12 sprint PR #28-#39: sticky action bar + forgiving
matcher (#28 v65), Westos 16 (#29 v66), ENH-1 (#30 v67), onboarding tab
trap (#31 v68), audio normalize + mid-lesson resume (#32 v69), speech
final-only (#33 v70), Supermarket 14 (#34 v71), Bakery 14 (#35 v72),
session serialization (#36 v73), record+Whisper (#37 v74), audio/speed/
Ting/one-screen (#38 v75), Foundations 8 (#39 v76). Detail: BACKLOG.md.

## 7. Open / in progress
- PHONE-GATE (owner/wife real iPhone): model audio audible, 10 consecutive
  Words First words, 3 role-play lines, Ting, one-screen, Foundations 1
  difficulty feel. Speech/audio NOT declared fixed until this passes.
- Stage B/C slow ramp; real gist questions for 48 packs (fallback =
  longest other-speaker line); inert café phrase deletion (owner decision);
  voice blind test (Chatterbox spike; NC licences OK, non-commercial);
  Tier B server AI beyond Whisper (owner gate, no accounts/keys without
  go-ahead); P1 slot-substitution, VI fade; Wave 4 expansion (owner).
- Rate limiting on /api/transcribe is per-isolate in-memory; accepted
  (free quota hard cap). Add Cloudflare WAF rule if abuse appears.

## 8. Known/potential failure modes
- iOS audio: AudioContext suspended, silent-mode switch, Bluetooth route,
  Safari vs Home Screen storage split, mic permission per origin.
- Whisper: quota exhausted → fallback chain must engage; single-word
  accent transcripts vary, prompt bias helps; latency spikes.
- SW cache: stale version after deploy; always cache-bust verify.
- Progress: localStorage-only, no cloud sync; backup export is the
  safety net; clearing site data loses progress.
- Content: heteronyms without recorded audio banned as target words;
  cast rules (children never café-customer/workplace/complaint roles;
  Sam = 911 operator only; supervisor Alex in old packs).

## 9. Rules for any future agent
1. Merge via PR only, never push main. Before merging count "Needs your
   attention" directly on Devin review page; GitHub checks undercount.
2. QA verdict carries live SW version via cache-busted fetch. Word-card
   tests use "I said it", never "Đã biết". Speech/audio QA = many
   consecutive attempts; simulated QA never proves iPhone behaviour;
   never report fixed before PHONE-GATE.
3. Recognition/navigation never block progress. No % score. Touch ≥56px,
   verify 375x667 and 390x844. Guest+Simple parity every change.
4. One session = one sub-task. Briefs self-contained in docs/briefs/.
   Long brief paste can truncate/attach; verify start+end markers.
5. Parallel PRs bumping SW version merge sequentially, rebase+bump.
   sw_checks timing flake accepted with rationale when precache required.
6. Owner decisions are final in one sentence; do not re-nudge closed
   items. Nothing bought/submitted/sent without owner approval.
7. Vietnamese default for owner reports; conclusion first; confidence
   tags Chắc chắn / Có khả năng / Phỏng đoán.

## 10. Next steps (priority)
1. PHONE-GATE result → fix loop if audio/speech still fails.
2. Stage B chunks+patterns, Stage C mini-dialogues for Westos/Bakery.
3. Wife daily-use feedback loop before 01/01/2027 Westos start:
   Westos 1-4 mastery, SOS lines, schedule/break vocabulary.
4. Backup export from wife's phone; confirm Home Screen install.
5. Voice quality blind test; gist authoring pass; P1/P2 per ROADMAP.
