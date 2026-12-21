// Browser regression tests (no build step). Open tests/index.html on a local server in a FRESH browser profile,
// or run `python3 tools/run_tests.py`. Results go to #out and window.__results.
const out = document.getElementById("out");
const results = [];
const check = (name, ok, detail = "") => { results.push({ name, ok: !!ok, detail }); };

// Small seeded RNG so failures are reproducible.
const seeded = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

async function main() {
  if (localStorage.getItem("talkready.v2") && !location.search.includes("force")) {
    out.textContent = "Refusing to run: this origin already has TalkReady data. Use a fresh browser profile (tools/run_tests.py) or add ?force.";
    window.__results = { error: out.textContent };
    return;
  }
  const storage = await import("../js/storage.js");
  const { loadIndex, loadPack } = await import("../js/content-loader.js");
  const { loadExplanations } = await import("../js/learning/explanations.js");
  const { loadVariants, vary } = await import("../js/learning/variants.js");
  const { buildQuestion, keyOf, listenOptions, pickItems } = await import("../js/learning/drill.js");
  const mistakes = await import("../js/learning/mistakes.js");
  const { openItems } = await import("../js/learning/weakness.js");
  const { fullCard, shortCard } = await import("../js/learning/card.js");
  const { practiceClock, IDLE_MS } = await import("../js/practice-clock.js");
  const { addPracticeSeconds } = await import("../js/retention.js");
  const { today } = await import("../js/date.js");
  const { bi } = await import("../js/ui/dom.js");
  // Legacy regression tests below mock HTMLMediaElement.prototype.play and SR.prototype.start directly;
  // FIX-speech-3 tests at the end re-enable both production defaults (preferWebAudio=true, preferWhisper=true).
  const _audioMod = await import("../js/speech/audio.js");
  const _speakCheckMod = await import("../js/ui/speak-check.js");
  const _defaultPreferWebAudio = _audioMod.playbackMode.preferWebAudio;
  const _defaultPreferWhisper = _speakCheckMod.engineMode.preferWhisper;
  _audioMod.playbackMode.preferWebAudio = false;
  _speakCheckMod.engineMode.preferWhisper = false;
  await Promise.all([loadExplanations(), loadVariants()]);

  // ---- Drill: for every generated item, the key equals the source exercise's correct answer ----
  const idx = await loadIndex();
  let generated = 0, listenItems = 0, nearMisses = 0, bad = [];
  for (const id of idx.packs) {
    const pack = await loadPack(id);
    const sources = [];
    for (const p of pack.phrases) for (const kind of ["listenPick", "wordOrder", "speechCheck", "shadow"]) sources.push({ kind, phrase: p, key: p.en });
    for (const rp of pack.roleplays || []) rp.turns.forEach((tr, turn) => sources.push({ kind: "roleplay", phrase: tr.youPhrases[0], key: tr.youPhrases.map(p => p.en).join(" "), meta: { rp: rp.id, turn, character: rp.character } }));
    for (const s of sources) {
      // The logged wrong answer is the swapped "near" line when there is one (the reported bug), else another line.
      const wrong = (vary(s.phrase, pack, seeded(1)) || {}).en || "something else";
      const it = { key: id + "/" + s.phrase.id + "#x", packId: id, phraseId: String(s.phrase.id), kind: s.kind, type: "vocabulary", got: wrong, expected: s.key, meta: s.meta };
      for (let seed = 1; seed <= 6; seed++) {
        const rnd = seeded(seed);
        const q = buildQuestion(it, pack, rnd);
        if (!q) { bad.push(id + " " + s.kind + " " + s.phrase.id + ": no question"); continue; }
        generated++;
        if (keyOf(q) !== s.key) bad.push(id + " " + s.kind + " " + s.phrase.id + ": key “" + keyOf(q) + "” ≠ “" + s.key + "”");
        if (q.kind !== "roleplay" && q.phrase.en !== s.key) bad.push(id + " " + s.kind + ": target phrase is not the source phrase");
        if (q.near && q.near.en === s.key) bad.push(id + " " + s.kind + ": near-miss equals key");
        if (q.kind === "listenPick") {
          listenItems++;
          if (q.near) nearMisses++;
          const opts = listenOptions(q, rnd);
          const keyed = opts.filter(o => o.en === s.key);
          // The UI marks the option that IS q.phrase as correct; it must be the single option whose text is the key.
          if (keyed.length !== 1 || keyed[0] !== q.phrase) bad.push(id + " listenPick " + s.phrase.id + ": options " + JSON.stringify(opts.map(o => o.en)));
        }
      }
    }
  }
  check("drill: every generated item's key = source correct answer (" + generated + " items, " + listenItems + " listen-pick, " + nearMisses + " with a near-miss distractor)", !bad.length, bad.slice(0, 10).join("\n"));

  // ---- Drill: the reported case, end to end through the mistake log ----
  storage.startGuest();
  const tea = await loadPack("cafe-07-tea-drinks");
  const hot = tea.phraseMap["6"];
  mistakes.noteEvent({ kind: "listenPick", src: "placement", packId: tea.id, phraseId: hot.id, expected: hot.en, got: "The tea is very iced. Be careful.", meaning: hot.vi, correct: false });
  const teaItem = openItems().find(x => x.phraseId === "6" && x.packId === tea.id);
  let teaOk = !!teaItem, teaDetail = "";
  for (let seed = 1; teaItem && seed <= 30; seed++) {
    const q = buildQuestion(teaItem, tea, seeded(seed));
    const opts = listenOptions(q, seeded(seed + 100));
    const correct = opts.find(o => o === q.phrase);
    if (keyOf(q) !== hot.en || correct.en !== hot.en || opts.filter(o => o.en === hot.en).length !== 1) { teaOk = false; teaDetail = JSON.stringify({ key: keyOf(q), opts: opts.map(o => o.en) }); }
  }
  check("drill: tea mistake → key “The tea is very hot. Be careful.”, iced only as a distractor", teaOk, teaDetail);

  // ---- Drill: every logged error type is included (9 mistakes, pronunciation last) ----
  const open = ["vocabulary", "vocabulary", "grammar", "grammar", "listening", "listening", "communication", "vocabulary", "pronunciation"].map((type, k) => ({ key: "p/" + k + "#" + type, type }));
  const picked = pickItems(open, 8);
  check("drill: session includes every error type incl. pronunciation", ["vocabulary", "grammar", "listening", "communication", "pronunciation"].every(t => picked.some(x => x.type === t)), JSON.stringify(picked.map(x => x.type)));
  const nine = pickItems(open, open.length);
  check("drill: session can cover all 9 logged mistakes", nine.length === 9);

  // ---- Mistake log: typed vs heard labels ----
  const typed = mistakes.noteEvent({ kind: "speechCheck", packId: tea.id, phraseId: "1", expected: "Have a good night!", got: "Good morning", meaning: "x", pass: false, typed: true });
  const heard = mistakes.noteEvent({ kind: "speechCheck", packId: tea.id, phraseId: "2", expected: "Have a good night!", got: "good morning", meaning: "x", pass: false });
  const silent = mistakes.noteEvent({ kind: "speechCheck", packId: tea.id, phraseId: "3", expected: "Have a good night!", got: "", meaning: "x", pass: false });
  const txt = h => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent; };
  check("log: typed answer → via typed, card says “Bạn đã gõ”, never “nghe được”", typed.via === "typed" && txt(fullCard(typed)).includes("Bạn đã gõ") && !/nghe được|I heard/.test(txt(fullCard(typed))), txt(fullCard(typed)));
  check("log: recognised answer → via heard, card says heard", heard.via === "heard" && /nghe được/.test(txt(fullCard(heard))), txt(fullCard(heard)));
  check("log: no transcript → no “heard” claim", silent.via === null && !/“”/.test(txt(fullCard(silent))) && !/nghe được: “/.test(txt(shortCard(silent))), txt(fullCard(silent)));

  // ---- Bilingual labels always have a separator ----
  const jam = ["shuffled repeat|lặp lại, đảo thứ tự", "different drink|đồ uống khác", "My mistakes, explained|Lỗi của tôi và giải thích", "1 more session|thêm 1 buổi"]
    .map(s => s.split("|")).filter(([en, vi]) => !txt(bi(en, vi)).includes(en + " " + vi));
  check("bi(): EN and VI separated by a space", !jam.length, JSON.stringify(jam));

  // ---- Repair card: 8 strategies from day 1 (incl. check-and-confirm), every phrase EN + VI, cafe-13 references resolved ----
  const { loadRepairCard, repairCardHTML } = await import("../js/ui/repair-card.js");
  const rc = await loadRepairCard();
  const rcBad = rc.strategies.flatMap(s => s.items.filter(p => !p.en || !p.vi).map(() => s.id));
  check("repair card: 8 strategies incl. missing-word, show and confirm, all EN + VI", rc.strategies.length === 8 && !rcBad.length &&
    ["repeat", "slow", "point", "write", "spell", "word", "show", "confirm"].every(id => rc.strategies.some(s => s.id === id)) &&
    /How do you say this in English\?/.test(repairCardHTML()) && /Let me show you\./.test(repairCardHTML()), JSON.stringify(rcBad));

  // ---- Off-script turns (R-06): model phrase, any repair + confirm pattern, or neither ----
  const { acceptFor } = await import("../js/engine/off-script.js");
  const { judge } = await import("../js/ui/speak-check.js");
  const { keywordsFor } = await import("../js/speech/keywords.js");
  const p18 = await loadPack("cafe-18-payment-problems");
  const os18 = p18.roleplays.flatMap(r => r.turns).find(t => t.offScript);
  const kw18 = keywordsFor(os18.youPhrases), acc18 = acceptFor(os18);
  const osRes = ["Just to confirm, you would like to pay with your phone and get a receipt?", "Sorry, let me check, do you mean your phone?",
    "So, the receipt. Is that right?", "Your phone, okay.", "Do you mean cash?"].map(s => judge(kw18, [s], acc18).pass);
  check("off-script: model + repair patterns pass, bare echo or wrong item does not", JSON.stringify(osRes) === "[true,true,true,false,false]", JSON.stringify(osRes));

  // ---- Minutes: two profiles, activity on one, idle time on the other ----
  const a = storage.createProfile({ name: "Bao Hoa", avatar: null });
  const b = storage.createProfile({ name: "QA Test", avatar: null });
  const secOf = id => ((storage.profileState(id).days || {})[today()] || { sec: 0 }).sec;
  let t = 0, hash = "#/home";
  const clock = practiceClock({ who: storage.activeId, where: () => hash, visible: () => true, add: addPracticeSeconds, now: () => t });
  const run = (sec, { tap = 0 } = {}) => { for (let s = 5; s <= sec; s += 5) { t += 5000; if (tap && s % tap === 0) clock.touch(); clock.tick(5); } };
  storage.activate(b); hash = "#/lesson/cafe-counter";
  const before = { a: secOf(a), b: secOf(b) };
  clock.touch(); run(60, { tap: 10 });                 // QA Test: 60 s of lesson activity
  const mid = { a: secOf(a), b: secOf(b) };
  run(240);                                             // QA Test idles 240 s in the lesson (only the 90 s grace after the last tap counts)
  const idle = { a: secOf(a), b: secOf(b) };
  hash = "#/profiles"; clock.touch(); storage.activate(a); hash = "#/home"; // switch to Bao Hoa via the picker
  run(120); run(60, { tap: 10 });                       // Bao Hoa: page open 120 s, then taps on Today 60 s
  hash = "#/lesson/cafe-counter"; run(60);              // Bao Hoa opens a lesson but never touches it
  const after = { a: secOf(a), b: secOf(b) };
  const lines = "before " + JSON.stringify(before) + " · after 60 s QA activity " + JSON.stringify(mid) + " · after 240 s QA idle " + JSON.stringify(idle) + " · after Bao Hoa idle/browsing " + JSON.stringify(after);
  check("minutes: only the active, practising profile accrues (a=Bao Hoa, b=QA Test, seconds) " + lines,
    before.a === 0 && before.b === 0 && mid.b === 60 && mid.a === 0 && idle.b === mid.b + IDLE_MS / 1000 && idle.a === 0 && after.a === 0 && after.b === idle.b, lines);
  storage.activate(b); hash = "#/drill"; clock.touch(); run(30, { tap: 5 });
  check("minutes: drill activity counts for the active profile only", secOf(b) === idle.b + 30 && secOf(a) === 0, JSON.stringify({ a: secOf(a), b: secOf(b) }));

  // ---- Simple mode (S-1): a per-profile presentation filter; toggling never changes learning data ----
  {
    const config = await import("../js/admin-config.js");
    const raw = () => JSON.parse(localStorage.getItem("talkready.v2"));
    storage.activate(a); storage.save();
    const before = raw(), fontBefore = config.cfg("ui_font_size");
    config.setProfile(a, "simple_mode", true);
    const on = { simple: config.isSimple(), other: config.isSimple(b), font: config.cfg("ui_font_size"), fontB: config.cfg("ui_font_size", b),
      cls: document.documentElement.classList.contains("simple-mode") };
    config.setProfile(a, "ui_font_size", "standard");
    const override = config.cfg("ui_font_size");
    config.setProfile(a, "ui_font_size", undefined);
    config.setProfile(a, "simple_mode", undefined);
    const after = raw();
    check("simple mode: per-profile, Large text by default, explicit text size wins " + JSON.stringify(on),
      on.simple && !on.other && on.font === "large" && on.fontB === "standard" && on.cls && override === "standard" && fontBefore === "standard" && !config.isSimple());
    check("simple mode: on then off leaves profiles, learning data and config byte-identical",
      JSON.stringify(after.data) === JSON.stringify(before.data) && JSON.stringify(after.profiles) === JSON.stringify(before.profiles) &&
      JSON.stringify(after.admin) === JSON.stringify(before.admin) && !document.documentElement.classList.contains("simple-mode"),
      "admin before " + JSON.stringify(before.admin) + " after " + JSON.stringify(after.admin));
  }

  // ---- Simple Home (S-2): three big choices, Review only when due (no count), streak line = real streak; read-only ----
  {
    const config = await import("../js/admin-config.js");
    const srs = await import("../js/srs.js");
    const { renderHome } = await import("../js/ui/home.js");
    const raw = () => localStorage.getItem("talkready.v2");
    storage.activate(a); config.setProfile(a, "simple_mode", true);
    const el = document.createElement("div"), go = () => {};
    const ids = () => [...el.querySelectorAll("button")].map(x => x.id).join(",");
    await renderHome(el, go); // packProgress() adds empty records for loaded packs (as full Home does); snapshot after that
    storage.save(); const before = raw();
    await renderHome(el, go);
    const idle = ids(), hidden = [".today-card", ".ring", ".freeze", ".week", ".pack-list", "[data-numbers]"].filter(q => el.querySelector(q));
    const line = el.querySelector(".s-streak b").textContent;
    storage.save(); const untouched = raw() === before;
    srs.add("cafe-counter", "17"); storage.save();
    await renderHome(el, go);
    const dueIds = ids(), reviewTxt = el.querySelector("#home-review").textContent;
    let sosTo = ""; const go2 = h => { sosTo = h; }; await renderHome(el, go2); el.querySelector("#home-sos").click();
    const ccRec = JSON.stringify(storage.state.packs["cafe-counter"] || null), srsKeys = new Set(Object.keys(storage.state.srs));
    storage.state.packs["cafe-counter"] = Object.assign({}, storage.state.packs["cafe-counter"], { lessons: 1, last: today() });
    let scriptTo = ""; await renderHome(el, h => { scriptTo = h; });
    const sLink = el.querySelector('.script-link[data-script="cafe-counter"]'), sLinkTxt = sLink ? sLink.textContent : "";
    if (sLink) sLink.click();
    if (ccRec === "null") delete storage.state.packs["cafe-counter"]; else storage.state.packs["cafe-counter"] = JSON.parse(ccRec);
    for (const k of Object.keys(storage.state.srs)) if (!srsKeys.has(k)) delete storage.state.srs[k]; // the word cards Home seeded for the simulated lesson
    check("B-1 simple home: after Lesson 1 the Study Script link is on Simple Home (lesson end → Home → script: 2 taps) and opens #/script/cafe-counter " + JSON.stringify({ sLinkTxt, scriptTo }),
      !!sLink && /Đọc lại bài/.test(sLinkTxt) && scriptTo === "#/script/cafe-counter");
    srs.remove("cafe-counter", "17");
    config.setProfile(a, "simple_mode", undefined);
    await renderHome(el, go);
    const full = !!el.querySelector(".today-card") && !!el.querySelector("#home-review") && !el.querySelector("#home-sos");
    check("simple home: Continue + SOS (then the tracks card's My map link), Review appears when due with no count, full-only parts hidden " + JSON.stringify({ idle, dueIds, reviewTxt, hidden }),
      idle === "home-start,home-sos,home-map" && dueIds === "home-start,home-review,home-sos,home-map" && !/\d/.test(reviewTxt) && !hidden.length);
    check("simple home: SOS opens the general SOS card (#/sos-show), not a lesson's phrases", sosTo === "#/sos-show", sosTo);
    check("simple home: streak line shows the real streak, rendering writes no data, full Home back when off",
      line === String(storage.state.streak.count) && untouched && full, JSON.stringify({ line, streak: storage.state.streak.count, untouched, full }));
  }

  // ---- Simple Me + picker (S-3): read-only, no destructive controls, Guest/Add hidden; all reversible ----
  {
    const config = await import("../js/admin-config.js");
    const srs = await import("../js/srs.js");
    const { renderMe } = await import("../js/ui/me.js");
    const { renderPicker } = await import("../js/ui/profiles.js");
    const { renderPhrasebook } = await import("../js/ui/packs.js");
    const raw = () => localStorage.getItem("talkready.v2");
    const el = document.createElement("div"), go = () => {};
    const ids = () => [...el.querySelectorAll("button, input, a")].map(x => x.id || x.tagName).join(",");
    const BAD = [".stats", ".goal-opt", "#me-place", "#me-rec", "#me-export", "#me-import", "#me-edit", "#me-admin", "#me-reset", "#me-drill", "#me-about", ".btn.danger", "input[type=file]"];
    storage.activate(a); storage.save();
    const before = raw();
    config.setProfile(a, "simple_mode", true);
    const cfgOn = raw();
    await renderMe(el, go);
    const meIds = ids(), meBad = BAD.filter(q => el.querySelector(q));
    const lines = [el.querySelector("#me-streak b").textContent, el.querySelector("#me-done b").textContent];
    const meUntouched = (storage.save(), raw()) === cfgOn;
    renderPicker(el, go);
    const pick = { tiles: el.querySelectorAll(".pick-tile[data-id]").length, add: !!el.querySelector("#pk-add"), guest: !!el.querySelector("#pk-guest"),
      sub: !!el.querySelector(".pick-sub"), imp: !!el.querySelector("#me-import"), text: [...el.querySelectorAll(".pick-tile[data-id]")].map(t => [...t.children].filter(c => !c.classList.contains("pav")).map(c => c.textContent).join("")).join("|") };
    config.setGlobal("simple_picker_guest", false);
    renderPicker(el, go);
    const guestOff = !el.querySelector("#pk-guest");
    config.setGlobal("simple_picker_guest", undefined);
    srs.add("cafe-counter", "17");
    await renderPhrasebook(el, go, "cafe-counter");
    const kept = srs.has("cafe-counter", "17") && !el.querySelector(".add-srs");
    config.setProfile(a, "simple_mode", undefined);
    await renderPhrasebook(el, go, "cafe-counter");
    el.querySelector('.add-srs[data-id="17"]').click();
    const removedFull = !srs.has("cafe-counter", "17");
    await renderMe(el, go);
    const fullMe = ["#me-edit", "#me-admin", "#me-reset", "#me-export"].every(q => el.querySelector(q));
    renderPicker(el, go);
    const fullPick = !!el.querySelector("#pk-add") && !!el.querySelector("#pk-guest");
    storage.save();
    check("simple me: only Switch user, Review, Ting toggle, Speech check mic test, Help; no stats/goal/placement/speaking-toggle/backup/edit/admin/reset " + JSON.stringify({ meIds, meBad }),
      meIds === "me-switch,me-review,me-ting,me-mic-test,me-help" && !meBad.length);
    check("simple me: streak line = real streak, situations completed shown, rendering writes no data " + JSON.stringify(lines),
      lines[0] === String(storage.state.streak.count) && /^\d+$/.test(lines[1]) && meUntouched);
    check("simple picker: avatar + name, Add someone, no import, Guest shown by default (Guest parity) and hideable by admin " + JSON.stringify({ pick, guestOff }),
      pick.tiles === 2 && pick.add && pick.guest && !pick.sub && !pick.imp && pick.text === "Bao Hoa|QA Test" && guestOff);
    check("simple phrasebook: no + / ✓ button, review card kept (full mode still adds/removes)", kept && removedFull);
    check("simple me/picker: full Me and picker back when off; config byte-identical to before",
      fullMe && fullPick && raw() === before, JSON.stringify({ fullMe, fullPick }));
  }

  // ---- Simple Review (S-5): two big choices, mistake log collapsed (same cards as full), Numbers link at the bottom ----
  {
    const config = await import("../js/admin-config.js");
    const srs = await import("../js/srs.js");
    const { renderReview } = await import("../js/ui/review.js");
    const raw = () => localStorage.getItem("talkready.v2");
    storage.activate(a);
    if (!mistakes.learn().log.length) mistakes.noteEvent({ kind: "speechCheck", packId: "cafe-counter", phraseId: "17", expected: "x", got: "y", meaning: "z", pass: false });
    srs.add("cafe-counter", "17"); storage.save();
    const el = document.createElement("div");
    let to = ""; const go = h => { to = h; };
    await renderReview(el, go);
    const fullLog = el.querySelector(".mistake-book").outerHTML, fullHub = !el.querySelector("#rv-phrases") && !!el.querySelector("#rv-box") && !!el.querySelector(".numbers-panel [data-numbers]");
    config.setProfile(a, "simple_mode", true); storage.save();
    const before = raw();
    await renderReview(el, go);
    const btns = [...el.querySelectorAll("button")];
    const top = btns.slice(0, 2).map(b => b.id).join(","), last = btns[btns.length - 1];
    const book = el.querySelector(".mistake-book");
    const s5 = { top, closed: book && !book.open, same: book && book.outerHTML === fullLog, link: last.matches(".link[data-numbers]"),
      txt: [...el.querySelectorAll(".btn.big")].map(b => b.textContent).join("|"), noCard: !el.querySelector("#rv-box") };
    el.querySelector("#rv-drill").click(); const drillTo = to;
    last.click(); const numTo = to;
    el.querySelector("#rv-phrases").click();
    const cardFlow = !!el.querySelector("#rv-box") && !el.querySelector(".mistakes-panel");
    storage.save(); const untouched = raw() === before;
    config.setProfile(a, "simple_mode", undefined);
    srs.remove("cafe-counter", "17"); storage.save();
    check("simple review: Review phrases + Practise my mistakes on top, log collapsed and identical to full, Numbers link last " + JSON.stringify(s5),
      s5.top === "rv-phrases,rv-drill" && s5.closed && s5.same && s5.link && /Review phrases.*Ôn câu đã học.*\|.*Practise my mistakes.*Luyện lỗi của tôi/.test(s5.txt) && s5.noCard);
    check("simple review: drill button opens #/drill, Numbers link opens #/numbers, Review phrases starts the SRS cards, rendering writes no data",
      drillTo === "#/drill" && numTo === "#/numbers" && cardFlow && untouched, JSON.stringify({ drillTo, numTo, cardFlow, untouched }));
    check("simple review: full Review unchanged (cards first, Numbers entry panel, no hub)", fullHub);
  }

  // ---- Simple Situations + pack detail (S-4): compact rows, capped packs hidden, 3 big buttons; reversible ----
  {
    const config = await import("../js/admin-config.js");
    const { renderPacks, renderPack, lockedForMe } = await import("../js/ui/packs.js");
    const { loadAllPacks } = await import("../js/content-loader.js");
    const raw = () => localStorage.getItem("talkready.v2");
    const el = document.createElement("div"); let went = []; const go = h => went.push(h);
    storage.activate(a); storage.save();
    const all = await loadAllPacks(), before = raw();
    const hadPk = storage.state.packs["cafe-counter"], pkCopy = hadPk && JSON.parse(JSON.stringify(hadPk));
    storage.state.packs["cafe-counter"] = { ...(pkCopy || { roleplays: [], last: null }), lessons: 1 };
    config.setProfile(a, "simple_mode", true);
    await renderPacks(el, go);
    const rows = [...el.querySelectorAll(".pack-item[data-id]")];
    const counter = rows.find(r => r.dataset.id === "cafe-counter");
    const compact = rows.every(r => !r.querySelector(".tags, .stamp, .lock-why, .lock-ico, progress, .bar") && r.querySelector("b") && r.querySelector(".vi"));
    const allShown = rows.length === all.filter(p => config.packVisible(p.id)).length;
    config.setProfile(a, "roleplay_cap", "a0a1");
    const capped = all.filter(p => config.packVisible(p.id) && lockedForMe(p)).map(p => p.id);
    await renderPacks(el, go);
    const cappedRows = [...el.querySelectorAll(".pack-item[data-id]")].map(r => r.dataset.id);
    config.setProfile(a, "simple_mode", undefined);
    await renderPacks(el, go);
    const fullLocked = capped.every(id => el.querySelector('.pack-item.locked[data-id="' + id + '"] .lock-why'));
    config.setProfile(a, "roleplay_cap", undefined);
    config.setProfile(a, "simple_mode", true);
    config.setProfile(a, "packs_hide", ["doctor"]);
    await renderPacks(el, go);
    const hiddenGone = !el.querySelector('[data-id="doctor"]');
    config.setProfile(a, "packs_hide", undefined);
    went = [];
    await renderPack(el, go, "cafe-counter");
    const bigs = [...el.querySelectorAll(".btn.big")].map(b => b.id).join(",");
    const closed = [...el.querySelectorAll("details.s-more")].every(d => !d.open) && el.querySelector(".screen").lastElementChild.tagName === "DETAILS";
    el.querySelector("#pk-start").click(); el.querySelector("#pk-rp").click(); el.querySelector("#pk-sos").click();
    config.setProfile(a, "simple_mode", undefined);
    await renderPack(el, go, "cafe-counter");
    const fullPack = !el.querySelector(".btn.big, details.s-more") && !!el.querySelector("#pk-phrases") && !!el.querySelector("#pk-repair");
    if (hadPk) storage.state.packs["cafe-counter"] = pkCopy; else delete storage.state.packs["cafe-counter"];
    storage.save();
    check("simple situations: compact rows (icon, EN + VI title), ✓ when completed, no counts/bars/tags; all visible packs shown " + JSON.stringify({ rows: rows.length, all: all.length }),
      compact && allShown && all.length === 119 && !!counter.querySelector(".tick") && rows.filter(r => r.querySelector(".tick")).length >= 1);
    check("simple situations: packs above the admin cap hidden (full mode keeps them locked with reason); admin-hidden packs hidden " + JSON.stringify(capped),
      capped.length > 0 && !capped.some(id => cappedRows.includes(id)) && fullLocked && hiddenGone);
    check("simple pack detail: exactly Start / Role-play / SOS big buttons, tools + tips collapsed at the bottom, Start opens the lesson in 1 tap " + JSON.stringify({ bigs, went }),
      bigs === "pk-start,pk-rp,pk-sos" && closed && went[0] === "#/lesson/cafe-counter" && /^#\/roleplay\/cafe-counter\/[\w-]+$/.test(went[1]) && went[2] === "#/sos/cafe-counter");
    check("simple situations/pack: full mode pack page back when off; config byte-identical to before", fullPack && raw() === before);
  }

  // ---- Wow heroes (W-A/W-B/W-C): greeting state from saved progress only, name filled, comeback never counts days ----
  {
    const hero = await import("../js/ui/hero.js");
    const { packHero } = hero;
    await (await import("../js/ui/characters.js")).loadCharacters();
    const { renderHome } = await import("../js/ui/home.js");
    const { renderSosShow } = await import("../js/ui/packs.js");
    const { addDays } = await import("../js/date.js");
    const data = await hero.loadGreetings();
    const t = "2026-11-22", d = n => addDays(t, -n);
    const st = (days, streak = { count: 0, last: null }, packs = {}) => hero.greetingState({ days, streak, packs }, t);
    const states = {
      first: st({ [t]: { sec: 30 } }),
      daily: st({ [d(1)]: { lessons: 1 } }, { count: 1, last: d(1) }),
      milestone: st({ [d(1)]: { lessons: 1 }, [t]: { lessons: 1, goalMet: true } }, { count: 7, last: t }),
      comeback: st({ [d(3)]: { lessons: 1 } }, { count: 0, last: d(3) }),
      oneMissed: st({ [d(2)]: { lessons: 1 } }, { count: 0, last: d(2) })
    };
    check("greeting: first / daily / milestone / comeback (2+ missed days) from saved progress " + JSON.stringify(states),
      states.first === "first" && states.daily === "daily" && states.milestone === "milestone" && states.comeback === "comeback" && states.oneMissed === "daily");
    const slots = [7, 13, 21].map(h => hero.timeOfDay(h)).join(",");
    const g = hero.greetingLine({ s: { days: { [d(4)]: { lessons: 1 } }, streak: { count: 0, last: d(4) }, packs: {} }, t, hour: 9, name: { en: "Bao Hoa", vi: "Bao Hoa" }, data });
    const allComeback = Object.values(data.comeback).flat().map(x => x.en + x.vi).join(" ");
    check("greeting: name filled via {{learnerName}}, morning/day/evening slots, comeback lines have no numbers " + JSON.stringify({ slots, g }),
      slots === "morning,day,evening" && g.state === "comeback" && g.en.includes("Bao Hoa") && !/\{\{/.test(g.en + g.vi) && !/\d/.test(allComeback));
    const noHook = packHero({ title: { en: "X", vi: "X" }, hero: { character: "mai", scene: "cafe", hookEn: "Hi" } });
    const doc = await loadPack("doctor"), heroHTML = packHero(doc);
    check("pack hero: rendered from pack.hero (character + scene + hook), none without hookVi (plain header)",
      noHook === null && heroHTML.includes('data-char="drwong"') && heroHTML.includes("sc-clinic") && heroHTML.includes(doc.hero.hookVi));
    const el = document.createElement("div"); let went = "";
    await renderHome(el, h => { went = h; });
    const fullHero = el.querySelector("#home-hero"), inHero = [...fullHero.querySelectorAll("button")].map(b => b.id).join(",");
    const sos = document.createElement("div"); await renderSosShow(sos, () => {});
    const sosTxt = sos.textContent;
    check("home hero: holds only Continue; general SOS card has emergency + show-the-phone lines, not the repair card " + JSON.stringify({ inHero }),
      inHero === "home-start" && /I need help\./.test(sosTxt) && /I need an ambulance\./.test(sosTxt) && /Vietnamese interpreter/.test(sosTxt) && !/When you don't understand/.test(sosTxt));
  }

  // ---- M4-R: task outcomes, missions, audio only, comeback, weekly letter (pure functions, no saved data touched) ----
  {
    const rw = await import("../js/learning/real-world.js");
    const hc = await import("../js/ui/home-cards.js");
    const cfgm = await import("../js/admin-config.js");
    const { addDays } = await import("../js/date.js");
    const counter = await loadPack("cafe-counter"), cash = await loadPack("cafe-09-cash");
    const t = "2026-11-22";
    const s = { packs: { "cafe-counter": { lessons: 1, roleplays: ["regular"], last: "2026-11-20", rp: { regular: { last: "2026-11-20" } } },
      "cafe-09-cash": { lessons: 0, roleplays: ["x"], last: "2026-11-01", rp: { x: { last: "2026-11-01" } } } },
      learn: { items: { a: { type: "grammar", resolved: "2026-11-19" } } }, days: {} };
    const list = rw.canDoList([counter, cash], s), txt = list.map(l => l.en + l.vi).join(" ");
    check("P1-04: task line from pack data (role-play level wins); 'Things I can do' one line per task, no numbers " + JSON.stringify(list.map(l => l.en)),
      rw.taskFor(counter, counter.roleplays.find(r => r.id === "regular")).en === "You took a full latte order and took payment." &&
      list.length === 2 && list[0].en === "Take a coffee order and take payment" && !/\d|%/.test(txt));
    const m = rw.missionFor(counter, "rush");
    check("D-07: every café pack 1-14 has EN+VI missions; completion picks the role-play's mission",
      m && m.rp === "rush" && (counter.missions || []).length === 5 && (cash.missions || []).length === 1 && cash.missions[0].vi.length > 10);
    check("audio only: profile-scoped adminConfig key, off by default", cfgm.KEYS.audio_only.scope === "profile" && cfgm.KEYS.audio_only.def === false && cfgm.cfg("audio_only") === false);
    const lv = n => hc.comebackLevel({ days: { [addDays(t, -(n + 1))]: { lessons: 1 } } }, t);
    const cards = [1, 2, 3].map(l => hc.comebackCard(l, { next: counter, fresh: counter })).join(" ").replace(/3-minute|3 phút/g, "");
    check("D-06: level by gap (0/1/2-3/4+ missed) and comeback copy never shows numbers or guilt",
      [0, 1, 2, 3, 4, 8].map(lv).join("") === "012233" && hc.comebackLevel({ days: { [t]: { lessons: 1 } } }, t) === 0 && !/\d|miss|lost|streak/i.test(Object.assign(document.createElement("div"), { innerHTML: cards }).textContent));
    const r = hc.buildRecap([counter, cash], s, t);
    check("D-08: weekly letter from this profile's last 7 days; improvement is qualitative; week starts Sunday " + JSON.stringify(r && r.practised),
      hc.weekKey("2026-11-22") === "2026-11-22" && hc.weekKey("2026-11-25") === "2026-11-22" && r.scenarios === 1 && r.practised[0].en === "Take a coffee order and take payment" &&
      r.improved.type === "grammar" && !/\d/.test(r.improved.en) && hc.buildRecap([counter], { packs: {}, learn: { items: {} } }, t) === null);
  }

  // ---- #23 adaptive role-play levels: per profile per pack, offers only on tap, admin cap is a hard ceiling ----
  {
    const lvm = await import("../js/engine/roleplay-level.js");
    const config = await import("../js/admin-config.js");
    const { buildFeedback } = await import("../js/engine/roleplay-feedback.js");
    const { renderPack } = await import("../js/ui/packs.js");
    const PK = "cafe-counter", counter = await loadPack(PK);
    const db = () => JSON.parse(localStorage.getItem("talkready.v2")).data;
    const start = [lvm.rpLevel(PK, a), lvm.rpLevel(PK, b)].join("");
    storage.activate(a);
    const runsA = [lvm.recordRun(PK, true), lvm.recordRun(PK, true)];
    const upA = lvm.acceptOffer(PK, "up");
    const afterA = [lvm.rpLevel(PK, a), lvm.rpLevel(PK, b), lvm.rpLevel("cafe-09-cash", a)].join("");
    storage.activate(b);
    const runsB = [lvm.recordRun(PK, false), lvm.recordRun(PK, true), lvm.recordRun(PK, true)];
    lvm.dismissOffer(PK, "up");
    const afterDismiss = lvm.recordRun(PK, true);
    const upB = [lvm.recordRun(PK, true) === "up" && lvm.acceptOffer(PK, "up"), lvm.recordRun(PK, true), lvm.recordRun(PK, true)];
    const toThree = lvm.acceptOffer(PK, "up");
    const downB = [lvm.recordRun(PK, false), lvm.acceptOffer(PK, "down")];
    storage.save();
    const saved = db();
    check("levels: new profiles start at Supported; levels move independently per profile and per pack " + JSON.stringify({ start, runsA, upA, afterA, runsB, toThree, downB }),
      start === "11" && JSON.stringify(runsA) === '[null,"up"]' && upA === 2 && afterA === "211" && JSON.stringify(runsB) === '[null,null,"up"]' &&
      toThree === 3 && JSON.stringify(downB) === '["down",2]' && lvm.rpLevel(PK, a) === 2 && lvm.rpLevel(PK, b) === 2 &&
      saved[a].rpLevels[PK].level === 2 && saved[b].rpLevels[PK].level === 2 && !saved[a].rpLevels["cafe-09-cash"]);
    check("levels: level up offered after 2 successes in a row (not after a dismiss), level down after an unsuccessful run, never below Supported " + JSON.stringify({ afterDismiss, upB }),
      afterDismiss === null && JSON.stringify(upB) === '[2,null,"up"]' && lvm.recordRun("cafe-09-cash", false) === null);
    storage.activate(a);
    config.setProfile(a, "roleplay_cap", "a1plus");
    const capRuns = [lvm.recordRun(PK, true), lvm.recordRun(PK, true), lvm.recordRun(PK, true)];
    const capSet = lvm.setRpLevel(PK, 3, a), ceil = lvm.levelCeiling(a), ceilB = lvm.levelCeiling(b);
    const el = document.createElement("div");
    await renderPack(el, () => {}, PK);
    const l3 = el.querySelector('#pk-level [data-level="3"]'), why = el.querySelector('#pk-level [data-locked-level="3"]');
    const named = [...el.querySelectorAll("#pk-level .seg-opt")].map(x => x.textContent).join("|");
    config.setProfile(a, "roleplay_cap", "a0a1");
    const capped1 = lvm.rpLevel(PK, a);
    config.setProfile(a, "roleplay_cap", undefined);
    check("levels: admin cap is a hard ceiling (A1+ cap → Challenge locked with EN+VI reason, no level-up offer) " + JSON.stringify({ capRuns, capSet, ceil, named }),
      JSON.stringify(capRuns) === "[null,null,null]" && capSet === false && ceil === 2 && ceilB === 3 && l3 && l3.disabled && !!el.querySelector('#pk-level [data-level="2"].on') &&
      why && /^🔒 Locked: this level is Challenge/.test(why.textContent) && /Đã khoá/.test(why.textContent) && /Supported.*\|.*Standard.*\|.*Challenge/.test(named) &&
      capped1 === 1 && lvm.rpLevel(PK, a) === 2);
    config.setProfile(a, "roleplay_cap", "a0a1");
    lvm.setRpLevel(PK, 2, a);
    lvm.recordRun(PK, true); lvm.recordRun(PK, true); lvm.dismissOffer(PK, "down", a);
    config.setProfile(a, "roleplay_cap", undefined);
    const keptLv = lvm.rpLevel(PK, a), firstAfterCap = lvm.recordRun(PK, true);
    check("levels: practising under a lower cap keeps the learner's chosen level and does not count towards its level-up " + JSON.stringify({ keptLv, firstAfterCap }),
      keptLv === 2 && firstAfterCap === null);
    lvm.setRpLevel(PK, 2, a);
    config.setProfile(a, "simple_mode", true);
    await renderPack(el, () => {}, PK);
    const simpleTxt = el.textContent;
    config.setProfile(a, "simple_mode", undefined);
    check("levels: Simple mode pack page has no level UI or level names", !el.querySelector("#pk-level, [data-level]") && !/Supported|Standard|Challenge|Thử thách/.test(simpleTxt));
    const syn = { turns: [{ other: { en: "A" }, youPhrases: [] }, { other: { en: "B", vi: "b" }, natural: { en: "B fast" }, offScript: { kind: "changeMind", confirm: ["x"], fromLevel: 2 }, youPhrases: [] }] };
    const lens = [1, 2, 3].map(l => lvm.turnsAt(syn, l).length).join("");
    const lines = [1, 2, 3].map(l => lvm.otherLine(syn.turns[1], l).en).join("|");
    const allPacks = (await Promise.all(idx.packs.map(id => loadPack(id))));
    const sameTurns = allPacks.every(p => p.roleplays.every(r => [1, 2, 3].every(l => lvm.turnsAt(r, l).length === r.turns.length)));
    const oldPick = (p, pp) => p.roleplays.find(r => !pp.roleplays.includes(r.id)) || p.roleplays[pp.lessons % p.roleplays.length];
    const pps = [{ lessons: 0, roleplays: [] }, { lessons: 3, roleplays: [counter.roleplays[0].id] }, { lessons: 5, roleplays: counter.roleplays.map(r => r.id) }];
    const samePick = allPacks.every(p => pps.every(pp => [1, 2].every(l => lvm.nextRoleplay(p, pp, l) === oldPick(p, pp))));
    const l3pick = pps.map(pp => counter.roleplays.indexOf(lvm.nextRoleplay(counter, pp, 3)));
    const single = allPacks.find(p => p.roleplays.length === 1);
    check("levels: off-script turns marked fromLevel skipped below it; natural line only at Challenge; packs without these fields keep every turn; Supported/Standard pick unchanged; Challenge prefers second variants " + JSON.stringify({ lens, lines, l3pick }),
      lens === "122" && lines === "B|B|B fast" && sameTurns && samePick && l3pick.every(i => i >= 1) && (!single || lvm.nextRoleplay(single, pps[0], 3) === single.roleplays[0]));
    const rp0 = counter.roleplays[0], ok = { pass: true }, self = { self: true, pass: true }, miss = { pass: false, missing: ["latte"] };
    const fbs = [[ok, self], [ok, miss]].map(rs => buildFeedback({ ...rp0, turns: rp0.turns.slice(0, 2) }, rs).reached);
    check("levels: task outcome reached only when no reply ended missed and at least half were verified (spoken/typed; I said it is a self-pass) " + JSON.stringify(fbs), JSON.stringify(fbs) === "[true,false]");
    [a, b].forEach(id => { const st = storage.profileState(id); if (st) st.rpLevels = {}; });
    storage.save();
  }

  // ---- Voices: quality tier beats region; every character cast; Lesson 1 customer ≠ barista ----
  {
    const tts = await import("../js/speech/tts.js");
    const cfgm = await import("../js/admin-config.js");
    const chars = await (await fetch("../packs/characters.json")).json();
    const V = (name, lang, voiceURI = name, localService = true) => ({ name, lang, voiceURI, localService });
    const compactCA = V("Amélie", "en-CA", "com.apple.voice.compact.en-CA.Amelie"), enhUS = V("Samantha (Enhanced)", "en-US", "com.apple.voice.enhanced.en-US.Samantha");
    const compactCA2 = V("Nicky", "en-CA", "com.apple.voice.compact.en-CA.Nicky"), premCA = V("Evan (Premium)", "en-CA", "com.apple.voice.premium.en-CA.Evan");
    check("voices: enhanced en-US beats compact en-CA; premium en-CA beats everything; non-English dropped",
      tts.rankVoices([compactCA, enhUS, V("Thomas", "fr-FR")])[0] === enhUS && tts.rankVoices([compactCA, enhUS, premCA]).map(v => v.name)[0] === premCA.name &&
      tts.rankVoices([compactCA, enhUS, V("Thomas", "fr-FR")]).length === 2 && tts.voiceTier(V("Fred", "en-US", "com.apple.speech.synthesis.voice.Fred")) === 1 && tts.voiceTier(compactCA2) === 2);
    const order = Object.keys(chars.characters).concat(Object.keys(chars.extraVoices || {}));
    const profiles = {}; order.forEach(id => { profiles[id] = (chars.characters[id] || chars.extraVoices[id]).voice; });
    const pool = [compactCA, enhUS, V("Ava (Premium)", "en-US", "com.apple.voice.premium.en-US.Ava"), V("Daniel (Enhanced)", "en-GB", "com.apple.voice.enhanced.en-GB.Daniel"),
      V("Karen (Enhanced)", "en-AU", "com.apple.voice.enhanced.en-AU.Karen"), V("Tom (Enhanced)", "en-US", "com.apple.voice.enhanced.en-US.Tom")];
    const c = tts.buildCast(pool, { order, profiles });
    const allCast = order.every(id => c.chars[id] && c.chars[id].voice);
    const anyOrder = order.map(id => Object.assign({}, profiles[id], { prefer: ["any"] }));
    const neutral = tts.buildCast(pool, { order, profiles: Object.fromEntries(order.map((id, k) => [id, anyOrder[k]])) });
    const firstFour = order.slice(0, 4).map(id => neutral.chars[id].voice.name);
    check("casting: narrator = best voice; every character cast; distinct voices before reuse; Lesson 1 customer (ben) ≠ narrator " + JSON.stringify(firstFour),
      c.you.voice === enhUS && allCast && new Set(firstFour).size === 4 && c.chars.ben.voice !== c.you.voice && !order.some(id => c.chars[id].voice === compactCA));
    check("casting: a female character never gets a known male voice while a female/neutral one is free (chloe, priya)",
      !["chloe", "priya", "nurse"].some(id => tts.voiceGender(c.chars[id].voice) === "male"));
    check("casting: gender hint is a soft tiebreak (ben → a male voice name when one is free)", ["Daniel (Enhanced)", "Tom (Enhanced)"].includes(c.chars.ben.voice.name));
    const one = tts.buildCast([enhUS], { order, profiles });
    const audible = order.every(id => Math.abs(one.chars[id].pitch - 1) >= 0.08 || Math.abs(one.chars[id].rate - 1) >= 0.05);
    check("casting: one voice → everyone shares it but differs from the narrator by pitch ≥ 0.08 or rate ≥ 0.05", one.chars.ben.voice === enhUS && audible);
    const pick = tts.buildCast(pool, { order, profiles, narrator: "Karen (Enhanced)" });
    check("casting: admin narrator voice override wins; characters avoid it", pick.you.voice.name === "Karen (Enhanced)" && pick.chars.ben.voice.name !== "Karen (Enhanced)");
    const dupA = V("Daniel", "en-GB", "uri.daniel.a"), dupB = V("Daniel", "en-US", "uri.daniel.b");
    check("casting: narrator override by voiceURI picks the right one of two same-named voices", tts.buildCast([dupA, dupB], { narrator: "uri.daniel.b" }).you.voice === dupB);
    check("voices: tts_voice adminConfig key is global, default automatic", cfgm.KEYS.tts_voice.scope === "global" && cfgm.cfg("tts_voice") === "");
  }

  // ---- Placement offline: Start with a tier whose packs are not on the phone shows a bilingual message, never throws ----
  {
    const pl = await import("../js/learning/placement.js");
    const plui = await import("../js/learning/placement-ui.js");
    const c = await pl.loadPlacementConfig(), tiers = c.tiers;
    c.tiers = tiers.map(t => (t.id === tiers[0].id ? t : { ...t, packs: t.packs.map(id => id + "-not-cached") }));
    const v = document.createElement("div"); document.body.appendChild(v);
    let err = null;
    try { await plui.renderPlacement(v, () => {}); v.querySelector("#pl-start").click(); } catch (e) { err = String(e); }
    const msg = v.querySelector("#pl-not-ready");
    const ok = !err && !!msg && /needs the internet once/.test(msg.textContent) && /cần mạng một lần/.test(msg.textContent) &&
      !!v.querySelector("#pl-retry") && !!v.querySelector("#pl-skip") && plui.missingTiers(c, {}).length === tiers.length;
    c.tiers = tiers; v.remove();
    check("placement offline: Start with uncached tier packs shows a bilingual message (Try again / Skip), no exception", ok, err || "");

    // Offline first, then back online: Try again reloads the tier packs and the check starts.
    const realFetch = window.fetch, raw = await (await realFetch("../packs/cafe-08-food.json")).text();
    let online = false, asked = 0;
    window.fetch = (u, o) => {
      const m = /packs\/(zz-retry-[\w-]+)\.json/.exec(String(u));
      if (!m) return realFetch(u, o);
      asked++;
      if (!online) return Promise.reject(new TypeError("offline"));
      return Promise.resolve(new Response(raw.replace('"id": "cafe-08-food"', '"id": "' + m[1] + '"').replace('"id":"cafe-08-food"', '"id":"' + m[1] + '"'), { status: 200 }));
    };
    const tag = "zz-retry-" + Date.now();
    c.tiers = tiers.map(t => (t.id === tiers[0].id ? t : { ...t, packs: [tag + "-" + t.id] }));
    const r = document.createElement("div"); document.body.appendChild(r);
    const until = async f => { for (let k = 0; k < 50 && !f(); k++) await new Promise(x => setTimeout(x, 40)); return !!f(); };
    let rerr = null, offline = false, recovered = false, firstItem = "";
    try {
      await plui.renderPlacement(r, () => {}); r.querySelector("#pl-start").click();
      offline = !!r.querySelector("#pl-not-ready");
      online = true;
      r.querySelector("#pl-retry").click();
      await until(() => r.querySelector("#pl-start"));
      r.querySelector("#pl-start").click();
      recovered = await until(() => r.querySelector(".placement .counter"));
      firstItem = (r.querySelector(".placement .counter") || {}).textContent || "";
    } catch (e) { rerr = String(e); }
    window.fetch = realFetch; c.tiers = tiers; r.remove();
    check("placement offline: Try again after reconnecting reloads the tier packs and starts the check " + JSON.stringify({ offline, asked, firstItem }),
      !rerr && offline && recovered && /^1 \/ /.test(firstItem) && !r.querySelector("#pl-not-ready") && asked >= 4, rerr || "");
  }

  // ---- B-3 level-track surfaces: words known (Review recalls), café tasks performed, tasks done without help ----
  {
    const srs = await import("../js/srs.js");
    const T = await import("../js/learning/tracks.js");
    const { taskFor } = await import("../js/learning/real-world.js");
    const { loadAllPacks } = await import("../js/content-loader.js");
    const config = await import("../js/admin-config.js");
    const map = await import("../js/ui/map.js");
    const { renderHome } = await import("../js/ui/home.js");
    const all = await loadAllPacks(), cafe = all.filter(p => /^cafe-/.test(p.id));
    const ok = { attempts: [{ pass: true, typed: true, heard: "x" }] }, miss = { attempts: [{ pass: false, typed: true, heard: "zzz" }] };
    const recall = (k, r) => srs.gradeInferred(k, srs.inferGrade(r));
    const kw = (p, w) => srs.key(p.id, srs.wordCardId(w));
    const pid = storage.createProfile({ name: "B3 words", avatar: null }); storage.activate(pid);
    const S = storage.state;
    // Backlog profile: two older lessons finished before word cards existed; Home seeds their cards (srs.seedWords).
    const [P1, P2] = cafe, w1 = P1.words.map(w => w.word);
    S.packs[P1.id] = { lessons: 1, roleplays: [], last: "2026-01-02" }; S.packs[P2.id] = { lessons: 1, roleplays: [], last: "2026-01-03" };
    const seededN = srs.seedWords(all);
    const zero = T.wordsKnown(all);
    recall(kw(P1, w1[1]), ok);                                   // 1 recall
    recall(kw(P1, w1[2]), ok); recall(kw(P1, w1[2]), ok);        // 2 recalls → known
    recall(kw(P1, w1[3]), ok); recall(kw(P1, w1[3]), ok); recall(kw(P1, w1[3]), miss); // 2 recalls then a miss
    // "Đã biết" only: what the lesson does (pp.known + the card deferred 3 days), never recalled in Review.
    S.packs[P1.id].known = [w1[4]]; srs.add(P1.id, srs.wordCardId(w1[4]), { due: "2099-01-01" });
    // A lesson finished but its words never reviewed: lesson completion alone counts nothing (w1[0], w1[5..]).
    const mid = T.wordsKnown(all);
    const missed = { reps: S.srs[kw(P1, w1[3])].reps };
    recall(kw(P1, w1[3]), ok); const back = T.wordsKnown(all);
    // The same word in two lessons: known in one lesson, then in the other too → still one word.
    // The café path has no shared target today (263 entries, 263 distinct words), so a second lesson that also targets
    // one of P2's words (case and spaces differ) stands in for the future case.
    const P2w = P2.words[5].word, twin = Object.assign({}, P2, { id: "cafe-zz-twin", words: [{ word: " " + P2w.toUpperCase() + " " }] });
    const withTwin = [...all, twin], dup = { w: P2w, a: P2.id, b: twin.id };
    S.packs[twin.id] = { lessons: 1, roleplays: [] }; srs.seedWords(withTwin);
    const before = T.wordsKnown(withTwin).known;
    recall(kw(P2, P2w), ok); recall(kw(P2, P2w), ok); const dupA = T.wordsKnown(withTwin).known;
    recall(kw(twin, P2w), ok); recall(kw(twin, P2w), ok); const dupB = T.wordsKnown(withTwin).known;
    delete S.packs[twin.id];
    const known = mid.words;
    check("words known: 0 and 1 recall do not count, 2 recalls count, \"Đã biết\" only and lesson-finished-only words do not count " + JSON.stringify({ seededN, zero: zero.known, mid: mid.known, known }),
      seededN >= w1.length && zero.known === 0 && known.includes(w1[2].trim().toLowerCase()) && !known.includes(w1[1].trim().toLowerCase()) &&
      !known.includes(w1[4].trim().toLowerCase()) && !known.includes(w1[0].trim().toLowerCase()) && S.srs[kw(P1, w1[4])].reps === 0 && mid.known === 1);
    check("words known: 2 recalls then a miss steps back to 1 recall and leaves the count; the next recall brings it back " + JSON.stringify({ missed, back: back.known }),
      missed.reps === 1 && !known.includes(w1[3].trim().toLowerCase()) && back.known === 2 && back.words.includes(w1[3].trim().toLowerCase()));
    check("words known: a word that is a target in two lessons counts once; total = distinct café target words " + JSON.stringify({ dup, before, dupA, dupB, total: T.wordsKnown(cafe).total, twinTotal: T.wordsKnown(withTwin).total, allTotal: T.wordsKnown(all).total }),
      before === back.known && dupA === before + 1 && dupB === dupA && T.wordsKnown(withTwin).total === T.wordsKnown(all).total && !!S.srs[kw(twin, P2w)] && S.srs[kw(twin, P2w)].reps === 2 &&
      T.wordsKnown(cafe).total === 263 && T.wordsKnown(cafe).total === new Set(cafe.flatMap(p => (p.words || []).map(w => srs.wordCardId(w.word)))).size);
    // Pure counting from hand-built SRS state (a seeded older lesson with mixed histories, no profile).
    const fake = { srs: { [kw(P2, P2.words[0].word)]: { reps: 2 }, [kw(P2, P2.words[1].word)]: { reps: 5 }, [kw(P2, P2.words[2].word)]: { reps: 1, pend: "down" }, [kw(P2, P2.words[3].word)]: { reps: 0, known: 1 } } };
    const fk = T.wordsKnown([P2], fake);
    check("words known: seeded cards of an older lesson are counted from their SRS state (reps 2 and 5 count; 1 and 0 do not) " + JSON.stringify(fk),
      fk.known === new Set([P2.words[0].word, P2.words[1].word].map(w => w.trim().toLowerCase())).size && fk.total === new Set(P2.words.map(w => srs.wordCardId(w.word))).size);
    // First offline open: a pack that did not load still has its known cards counted; the total is not shown then.
    const P3 = cafe.find(p => p.id !== P2.id && (p.words || []).length && !P2.words.some(w => p.words.some(x => srs.wordCardId(x.word) === srs.wordCardId(w.word))));
    const off = T.wordsKnown([P2], { srs: Object.assign({ [kw(P3, P3.words[0].word)]: { reps: 3 } }, fake.srs) });
    const offHost = document.createElement("div"); offHost.innerHTML = T.tracksHTML({ words: off, tasks: [], free: 0 });
    const fullHost = document.createElement("div"); fullHost.innerHTML = T.tracksHTML(T.tracks(all));
    check("words known: packs that did not load (offline) keep their known words; the café total is hidden instead of shrinking " + JSON.stringify({ known: off.known, partial: off.partial, allPartial: T.wordsKnown(all).partial }),
      off.known === fk.known + 1 && off.partial === true && T.wordsKnown(all).partial === false &&
      !/\b(of|trong) \d+ (words|từ)/.test(offHost.textContent) && /of 456 words/.test(fullHost.textContent));

    // Survival: only role-plays whose task was reached. Lessons finished, opened, or a role-play played without reaching
    // its goal list nothing; the level line never counts lessons.
    const withRp = cafe.filter(p => (p.roleplays || []).length);
    const [R1, R2, R3] = withRp;
    const s2 = { srs: {}, packs: {} };
    for (const p of cafe) s2.packs[p.id] = { lessons: 4, roleplays: [], last: "2026-02-01" };
    const none = T.tracks(all, s2);
    s2.packs[R1.id] = { lessons: 1, roleplays: [R1.roleplays[0].id], last: "2026-02-02", rp: { [R1.roleplays[0].id]: { times: 1, last: "2026-02-02", reached: true, earned: true } } };
    s2.packs[R2.id] = { lessons: 1, roleplays: [R2.roleplays[0].id], last: "2026-02-03", rp: { [R2.roleplays[0].id]: { times: 3, last: "2026-02-03", reached: false, earned: false } } };
    s2.packs[R3.id] = { lessons: 1, roleplays: [R3.roleplays[0].id], last: "2026-02-04", rp: { [R3.roleplays[0].id]: { times: 2, last: "2026-02-04", reached: false, earned: true, free: true } } };
    const t2 = T.tracks(all, s2), want = [R3, R1].map(p => taskFor(p, p.roleplays[0]).en);
    const host = document.createElement("div"); host.innerHTML = T.tracksHTML(t2, { all: true });
    const lines = [...host.querySelectorAll(".tr-tasks li")].map(li => { const c = li.cloneNode(true); c.querySelectorAll(".vi, .tr-free").forEach(v => v.remove()); return c.textContent.replace(/^✓\s*/, "").trim(); });
    check("survival: lists only café tasks reached in a role-play (newest first); finished lessons and unreached role-plays list nothing " + JSON.stringify({ none: none.tasks.length, lines, free: t2.free }),
      none.tasks.length === 0 && none.free === 0 && JSON.stringify(lines) === JSON.stringify(want) && t2.free === 1 && host.querySelectorAll(".tr-tasks li.free").length === 1 &&
      !lines.includes(taskFor(R2, R2.roleplays[0]).en));
    check("level: done-without-help needs the task reached at Standard/Challenge with no Hint and no SOS",
      !T.unaided({ reached: true, hints: 0, sos: 0 }, 1) && T.unaided({ reached: true, hints: 0, sos: 0 }, 2) && T.unaided({ reached: true, hints: 0, sos: 0 }, 3) &&
      !T.unaided({ reached: true, hints: 1, sos: 0 }, 2) && !T.unaided({ reached: true, hints: 0, sos: 1 }, 3) && !T.unaided({ reached: false, hints: 0, sos: 0 }, 3) && !T.unaided({ reached: true, hints: 0, sos: 0, assisted: 1 }, 2));
    // Two role-plays that share one café task: one line, done without help when either variant was.
    {
      const task = { en: "B3 shared task", vi: "Việc chung" };
      const sp = { id: "cafe-b3-shared", roleplays: [{ id: "a", taskOutcome: task }, { id: "b", taskOutcome: task }] };
      const ss = { srs: {}, packs: { [sp.id]: { lessons: 1, roleplays: ["a", "b"], last: "2026-02-05", rp: {
        a: { times: 1, last: "2026-02-04", reached: true, earned: true }, b: { times: 1, last: "2026-02-05", reached: true, earned: true, free: true } } } } };
      const st = T.survivalTasks([sp], ss);
      check("survival: a task shared by two role-plays is one line, and a later unaided variant still marks it done without help " + JSON.stringify(st),
        st.length === 1 && st[0].free === true && T.tracks([sp], ss).free === 1);
    }

    // Real path: the café counter role-play played through the screen with typed answers. Supported (level 1) earns the
    // task but not "without help"; Standard (level 2) earns both; a later run that misses never takes either back.
    {
      const { runLesson } = await import("../js/engine/lesson-engine.js");
      const { setRpLevel, turnsAt } = await import("../js/engine/roleplay-level.js");
      const { buildFeedback } = await import("../js/engine/roleplay-feedback.js");
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
      const rid = storage.createProfile({ name: "B3 rp", avatar: null }); storage.activate(rid);
      storage.state.settings.recognition = false; storage.state.onboarded = true;
      const cc = all.find(p => p.id === "cafe-counter"), rp = cc.roleplays.find(r => r.id === "regular");
      const view = document.createElement("div"); document.body.append(view);
      const q = sel => view.querySelector(sel);
      async function play(level, answer, copy) {
        setRpLevel(cc.id, level);
        const turns = turnsAt(rp, level).map(x => x.tr);
        const run = runLesson(view, cc, { steps: ["roleplay"], roleplayId: rp.id, onExit() {} });
        await until(() => q("#rp-start")); q("#rp-start").click();
        for (let t = 0; t < turns.length; t++) {
          await until(() => q("#sc-type"));
          q("#sc-type").click();
          if (copy) { q("#sc-input").value = "banana banana"; q("#sc-check").click(); await until(() => q("#sc-type") && q(".model-line")); q("#sc-type").click(); }
          q("#sc-input").value = answer(turns[t]); q("#sc-check").click();
          await until(() => q("#sc-next")); q("#sc-next").click();
          if (turns[t].reply) { await until(() => q("#rp-cont")); q("#rp-cont").click(); }
        }
        await until(() => q(".rp-intro[data-outcome]"));
        const out = q(".rp-intro[data-outcome]") && q(".rp-intro[data-outcome]").dataset.outcome;
        run.destroy();
        return { out, rec: JSON.parse(JSON.stringify(storage.state.packs[cc.id].rp[rp.id])) };
      }
      const right = tr => tr.youPhrases.map(p => p.en).join(" ");
      const sup = await play(1, right), cp = await play(2, right, true), std = await play(2, right), bad = await play(2, () => "banana banana");
      const tr = T.tracks(all);
      const fbSos = buildFeedback({ ...rp, turns: rp.turns.slice(0, 2) }, [{ pass: true, attempts: 1, firstPass: true }, { pass: true, attempts: 2, sos: true }]);
      view.remove(); storage.deleteProfile(rid); storage.activate(pid);
      check("level (real path): Supported run earns the café task, not \"without help\"; a Standard run that retypes the shown model line after a miss earns the task, not \"without help\"; a Standard run with no Hint/SOS earns it; a later miss keeps both " +
        JSON.stringify({ sup, cp, std, bad: { out: bad.out, earned: bad.rec.earned, free: bad.rec.free }, tasks: tr.tasks.length, free: tr.free, sos: fbSos.sos }),
        sup.rec.earned && !sup.rec.free && cp.rec.reached === true && cp.rec.earned && !cp.rec.free && std.rec.earned && std.rec.free === true && bad.rec.reached === false && bad.rec.earned && bad.rec.free === true &&
        tr.tasks.length === 1 && tr.free === 1 && fbSos.sos === 1 && !T.unaided(fbSos, 3));
    }

    // Survival order (real path): four café tasks reached on the same day, in catalog order. Home's newest three are the
    // last three completed, newest first; a failed replay of the oldest task does not move it ahead of them.
    {
      const { runLesson } = await import("../js/engine/lesson-engine.js");
      const { setRpLevel, turnsAt } = await import("../js/engine/roleplay-level.js");
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
      const rid = storage.createProfile({ name: "B3 order", avatar: null }); storage.activate(rid);
      storage.state.settings.recognition = false; storage.state.onboarded = true;
      const view = document.createElement("div"); document.body.append(view);
      const q = sel => view.querySelector(sel);
      async function play(pk, rp, answer) {
        setRpLevel(pk.id, 1);
        const turns = turnsAt(rp, 1).map(x => x.tr);
        const run = runLesson(view, pk, { steps: ["roleplay"], roleplayId: rp.id, onExit() {} });
        await until(() => q("#rp-start")); q("#rp-start").click();
        for (let t = 0; t < turns.length; t++) {
          await until(() => q("#sc-type"));
          q("#sc-type").click(); q("#sc-input").value = answer(turns[t]); q("#sc-check").click();
          await until(() => q("#sc-next")); q("#sc-next").click();
          if (turns[t].reply) { await until(() => q("#rp-cont")); q("#rp-cont").click(); }
        }
        await until(() => q(".rp-intro[data-outcome]"));
        const out = q(".rp-intro[data-outcome]") && q(".rp-intro[data-outcome]").dataset.outcome;
        run.destroy();
        return out;
      }
      const right = tr => tr.youPhrases.map(p => p.en).join(" ");
      const homeLines = () => {
        const h = document.createElement("div"); h.innerHTML = T.tracksHTML(T.tracks(all));
        return [...h.querySelectorAll(".tr-tasks li")].map(li => { const c = li.cloneNode(true); c.querySelectorAll(".vi, .tr-free").forEach(v => v.remove()); return c.textContent.replace(/^✓\s*/, "").trim(); });
      };
      const picks = [], lines = new Set();
      for (const p of cafe) {
        const rp = (p.roleplays || [])[0], t = rp && taskFor(p, rp);
        if (t && t.en && !lines.has(t.en)) { lines.add(t.en); picks.push({ p, rp, en: t.en }); }
        if (picks.length === 4) break;
      }
      const outs = [];
      for (const k of picks) outs.push(await play(k.p, k.rp, right));
      const four = homeLines(), want = picks.slice(1).reverse().map(k => k.en);
      const missOut = await play(picks[0].p, picks[0].rp, () => "banana banana");
      const afterMiss = homeLines(), all4 = T.tracks(all).tasks.map(x => x.en);
      view.remove(); storage.deleteProfile(rid); storage.activate(pid);
      check("survival order (real path): four tasks reached the same day → Home shows the last three completed, newest first " + JSON.stringify({ outs, four, want }),
        picks.length === 4 && four.length === 3 && JSON.stringify(four) === JSON.stringify(want));
      check("survival order (real path): a failed replay of an older task does not move it ahead of newer successes " + JSON.stringify({ missOut, afterMiss, all4 }),
        JSON.stringify(afterMiss) === JSON.stringify(want) && all4.length === 4 && all4[3] === picks[0].en);
    }

    // Copy rules on every surface (Home Full + Simple, Map Full + Simple): no level claimed from lessons, no date promise,
    // no percentage, and CLB only ever as "khoảng CLB" (EN: "about CLB").
    Object.assign(S.packs, JSON.parse(JSON.stringify(s2.packs)));
    const el = document.createElement("div"), go = () => {}, texts = {}, cards = {};
    for (const simple of [false, true]) {
      config.setProfile(pid, "simple_mode", simple || undefined);
      await renderHome(el, go); texts[(simple ? "simple" : "full") + "Home"] = el.textContent; cards[(simple ? "simple" : "full") + "Home"] = !!el.querySelector("#home-tracks .tr-words") && !!el.querySelector("#home-tracks-survival") && !!el.querySelector("#home-tracks-level");
      await map.renderMap(el, go); texts[(simple ? "simple" : "full") + "Map"] = el.textContent; cards[(simple ? "simple" : "full") + "Map"] = el.querySelectorAll("#map-tracks .tr-tasks li").length;
    }
    config.setProfile(pid, "simple_mode", undefined);
    const bad = {};
    const lessonLevel = /\b\d+\s*(lessons?|bài)\b[^.]*\b(level|A1|A2|CLB|trình độ)|(level|A1|A2|trình độ)[^.]*\b\d+\s*(lessons?|bài)\b/i;
    const datePromise = /\b(will|you'll)\s+(reach|be|get)\b|\bby\s+(next|the end|\d)|\bin\s+\d+\s*(days?|weeks?|months?)|\bsẽ\s+(đạt|lên)|trong\s+\d+\s*(ngày|tuần|tháng)|\bvào\s+(tháng|tuần)\s+\d/i;
    for (const [k, t] of Object.entries(texts)) {
      const clb = [...t.matchAll(/(\S+)\s+CLB/g)].map(x => x[1]).filter(w => !/^(khoảng|about|\(khoảng|\(about)$/i.test(w));
      if (lessonLevel.test(t) || datePromise.test(t) || /%/.test(t) || clb.length || /CLB/.test(t.replace(/(khoảng|about)\s+CLB/gi, ""))) bad[k] = { lessonLevel: (t.match(lessonLevel) || [])[0], date: (t.match(datePromise) || [])[0], clb };
    }
    check("copy: the tracks card on Home + Map, Full + Simple: no level from lesson counts, no date promise, no %, CLB only as \"khoảng CLB\" " + JSON.stringify({ cards, bad }),
      !Object.keys(bad).length && cards.fullHome && cards.simpleHome && cards.fullMap === 2 && cards.simpleMap === 2 && /khoảng CLB/.test(texts.fullMap) && /khoảng CLB/.test(texts.simpleMap) &&
      /Bạn đã biết \d+ từ/.test(texts.simpleHome) && /Bạn đã biết \d+ từ/.test(texts.fullHome));

    // Guest: the same card with the same content; only saving differs.
    storage.save(); const same = JSON.stringify({ srs: S.srs, packs: S.packs });
    storage.startGuest();
    Object.assign(S, JSON.parse(same));
    await renderHome(el, go); const gHome = el.querySelector("#home-tracks").textContent;
    await map.renderMap(el, go); const gMap = el.querySelector("#map-tracks").textContent;
    storage.activate(pid);
    await renderHome(el, go); const pHome = el.querySelector("#home-tracks").textContent;
    await map.renderMap(el, go); const pMap = el.querySelector("#map-tracks").textContent;
    check("guest: Home and Map show the same tracks card with the same content as a profile with the same progress",
      gMap === pMap && gHome === pHome, JSON.stringify({ gHome: gHome.slice(0, 80), pHome: pHome.slice(0, 80) }));
    storage.deleteProfile(pid);
    storage.activate(a);
  }

  // ---- D-05 progress map (Full + Simple mode) + D-09 sound effects (admin flag, default off) ----
  {
    const config = await import("../js/admin-config.js");
    const map = await import("../js/ui/map.js");
    const { renderHome } = await import("../js/ui/home.js");
    const { renderPacks } = await import("../js/ui/packs.js");
    const { loadAllPacks } = await import("../js/content-loader.js");
    storage.activate(a);
    const S = storage.state, keep = { packs: JSON.stringify(S.packs), lit: S.mapLit };
    const visible = (await loadAllPacks()).filter(p => config.packVisible(p.id));
    S.packs["cafe-counter"] = { lessons: 1, roleplays: [], last: null }; S.mapLit = [];
    const el = document.createElement("div"); let to = ""; const go = h => { to = h; };
    const frames = async (n = 4) => { for (let k = 0; k < n; k++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
    document.body.prepend(el); window.scrollTo(0, 0);
    await map.renderMap(el, go);
    el.querySelector('[data-pack="cafe-counter"]').scrollIntoView({ block: "center" });
    await frames();
    const nodes = [...el.querySelectorAll(".map-node")], zones = [...el.querySelectorAll("#map-cafe .map-zone")].map(z => z.dataset.zone).join(",");
    const ids = nodes.map(n => n.querySelector("[data-pack]").dataset.pack);
    const street = [...el.querySelectorAll("#map-street [data-pack]")].map(b => b.dataset.pack);
    const done = el.querySelector('[data-pack="cafe-counter"]').closest(".map-node"), want = map.canDoLine(visible.find(p => p.id === "cafe-counter"));
    const states = new Set(nodes.map(n => n.className.replace(/ lit-(new|wait)/, "")));
    const m = { nodes: nodes.length, packs: visible.length, zones, street: street.length, states: [...states], lit: el.querySelectorAll(".lit-new").length };
    done.querySelector("button").click(); const opened = to;
    await map.renderMap(el, go); await frames(); const litAgain = el.querySelectorAll(".lit-new, .lit-wait").length;
    check("map: every visible pack is one node, café in 3 band zones, life packs on the Regina street, two states only " + JSON.stringify(m),
      m.nodes === m.packs && new Set(ids).size === ids.length && zones === "a0a1,a1plus,a2" && street.length && street.every(id => !/^cafe-/.test(id)) &&
      [...states].every(c => c === "map-node done" || c === "map-node todo") && !/%|★|☆|\bpoints?\b|\bstars?\b/i.test(el.textContent));
    check("map: a done node shows its taskOutcome can-do line EN+VI, opens the pack, lights up once",
      done.classList.contains("done") && done.querySelector(".mn-can .en").textContent === want.en && done.querySelector(".mn-can .vi").textContent === want.vi &&
      want.en === "Take a coffee order and take payment" && map.canDoLine(visible.find(p => p.id === "cafe-07-tea-drinks")).en === (t => (t.can || t).en)(visible.find(p => p.id === "cafe-07-tea-drinks").taskOutcome) && opened === "#/pack/cafe-counter" && m.lit === 1 && litAgain === 0 && !el.querySelectorAll(".map-node.todo .mn-can").length,
      JSON.stringify({ want, opened, lit: m.lit, litAgain }));
    // An offscreen done node (bottom of the Regina street) keeps its light-up until it is scrolled into view.
    const far = [...el.querySelectorAll("#map-street [data-pack]")].pop().dataset.pack;
    S.packs[far] = { lessons: 1, roleplays: [], last: null };
    await map.renderMap(el, go); await frames();
    const farLi = () => el.querySelector('[data-pack="' + far + '"]').closest(".map-node");
    const offscreen = farLi().getBoundingClientRect().top > innerHeight;
    const before = { cls: farLi().className, seen: S.mapLit.includes(far) };
    // Edge contact: a few pixels of the node in view is not seen.
    farLi().scrollIntoView({ block: "start" });
    window.scrollBy(0, farLi().getBoundingClientRect().top - innerHeight + 4); await frames(8);
    const r = farLi().getBoundingClientRect(), edge = { shown: Math.round(innerHeight - r.top), of: Math.round(r.height), cls: farLi().className, seen: S.mapLit.includes(far) };
    farLi().scrollIntoView({ block: "center" }); await frames(8);
    const after = { cls: farLi().className, seen: S.mapLit.includes(far) };
    window.scrollTo(0, 0);
    check("map: an offscreen new node stays unseen (no light-up spent) at the viewport edge, then lights up once half in view " + JSON.stringify({ far, offscreen, before, edge, after }),
      offscreen && /lit-wait/.test(before.cls) && !before.seen && edge.shown > 0 && edge.shown < edge.of / 2 && /lit-wait/.test(edge.cls) && !edge.seen &&
      /lit-new/.test(after.cls) && after.seen);
    const doc = visible.find(p => p.id === "doctor"), docRp = doc.roleplays.find(r => r.taskOutcome);
    const docLine = map.canDoLine(doc, { packs: { doctor: { lessons: 1, roleplays: [docRp.id] } } });
    check("map: a pack with its own taskOutcome shows that can-do line, not a role-play outcome " + JSON.stringify({ docLine }),
      docLine.en === (doc.taskOutcome.can || doc.taskOutcome).en && docLine.en !== (docRp.taskOutcome.can || docRp.taskOutcome).en);
    const fullLinks = { home: 0, packs: 0 };
    await renderHome(el, go); fullLinks.home = !!el.querySelector("#home-map"); el.querySelector("#home-map").click(); const homeTo = to;
    await renderPacks(el, go); fullLinks.packs = !!el.querySelector("#packs-map");
    config.setProfile(a, "simple_mode", true);
    const crawl = [];
    to = ""; await map.renderMap(el, go); const simpleMap = { to, shown: !!el.querySelector(".map-screen"), tracks: !!el.querySelector("#map-tracks"), nodes: el.querySelectorAll(".map-node").length };
    await renderHome(el, go); const simpleLink = !!el.querySelector("#home-map"); to = ""; if (simpleLink) el.querySelector("#home-map").click(); crawl.push("home:" + to);
    config.setProfile(a, "simple_mode", undefined);
    S.packs = JSON.parse(keep.packs); S.mapLit = keep.lit; storage.save(); el.remove();
    check("map: full Home + Situations link to #/map; Simple Home links to the same map, which renders in Simple mode (B-3) " + JSON.stringify({ fullLinks, homeTo, simpleMap, crawl }),
      fullLinks.home && fullLinks.packs && homeTo === "#/map" && simpleMap.to === "" && simpleMap.shown && simpleMap.tracks && simpleMap.nodes === m.nodes && crawl.join() === "home:#/map");

    const sfx = await import("../js/ui/sfx.js");
    const off = { def: config.KEYS.sound_fx.def, scope: config.KEYS.sound_fx.scope, now: config.cfg("sound_fx"), plays: sfx.SOUNDS.map(k => sfx.play(k)) };
    config.setGlobal("sound_fx", true);
    const on = {}, audible = {};
    // Polls the output (render-thread latency varies) until the level matches, up to 2 s; returns the last peak seen.
    const level = async (meter, ok) => { const buf = new Float32Array(meter.fftSize); let pk = 0; for (let n = 0; n < 100; n++) { await new Promise(r => setTimeout(r, 20)); meter.getFloatTimeDomainData(buf); pk = Math.max(...buf.map(Math.abs)); if (ok(pk)) break; } return +pk.toFixed(4); };
    for (const k of sfx.SOUNDS) {
      on[k] = sfx.play(k);
      const started = await sfx.lastCue(), ac = sfx.audioContext(), meter = sfx.output();
      // Sample the output while the cue plays (signal present), then after it ended (silence): audible, not just scheduled.
      const t0 = ac.currentTime, peak = await level(meter, v => v > 0.02);
      audible[k] = { started, state: ac.state, peak, after: await level(meter, v => v === 0), rendered: ac.currentTime > t0 };
    }
    const bad = ["wrong", "error", "fail", "incorrect"].map(k => sfx.play(k));
    const v = document.createElement("div"); v.id = "view"; v.innerHTML = '<div class="options"></div>'; document.body.appendChild(v);
    const duringListen = sfx.SOUNDS.map(k => sfx.play(k)); v.remove();
    config.setGlobal("sound_fx", undefined);
    check("sound fx: each cue actually plays (audio context running, tone audible at the output), recorded only after it started " + JSON.stringify(audible),
      sfx.SOUNDS.every(k => audible[k].started === true && audible[k].state === "running" && audible[k].peak > 0.02 && audible[k].after === 0 && audible[k].rendered));
    check("sound fx: global flag off by default (nothing plays); on plays exactly success/completion/attention; no wrong-answer sound; silent during listening " + JSON.stringify({ off, on, played: sfx.played }),
      off.def === false && off.scope === "global" && off.now === false && off.plays.every(x => !x) && sfx.SOUNDS.join() === "success,completion,attention" &&
      Object.values(on).every(Boolean) && bad.every(x => !x) && duringListen.every(x => !x) && sfx.played.join() === "success,completion,attention" && config.cfg("sound_fx") === false);
  }

  // ---- Pre-recorded neural audio (audio/manifest.json): audio first, system TTS fallback ----
  {
    const audio = await import("../js/speech/audio.js");
    const tts = await import("../js/speech/tts.js");
    await audio.loadManifest();
    const casting = await (await fetch("audio/casting.json")).json();
    const missing = [];
    for (const id of casting.packs) {
      const pk = await loadPack(id), has = ref => audio.hasLine({ pack: id, ref }) || missing.push(id + " " + ref);
      (pk.dialogue.lines || []).forEach((l, i) => has("d-" + i));
      pk.roleplays.forEach(rp => rp.turns.forEach((t, i) => { has("rp-" + rp.id + "-" + i); if (t.natural) has("rp-" + rp.id + "-" + i + "-natural"); if (t.reply) has("rp-" + rp.id + "-" + i + "-reply"); }));
      pk.phrases.forEach(p => has("p-" + p.id));
      pk.sosPhrases.forEach((p, i) => has("sos-" + i));
    }
    const cc = await loadPack("cafe-counter"), food = await loadPack("cafe-08-food");
    check("audio: every pack in audio/casting.json (" + casting.packs.join(", ") + ") has a file for every dialogue, phrase, role-play and SOS line; non-pilot packs have none",
      casting.packs.length === 71 && !missing.length && !audio.hasLine(audio.phraseLine(food, food.phrases[0])) && !Object.keys(audio.loadManifest && (await audio.loadManifest()).packs).some(id => !casting.packs.includes(id)), missing.join(" "));
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, played = [];
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, spoken = [];
    proto.play = function () { played.push({ src: this.src, rate: this.playbackRate }); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    if (synth) synth.speak = u => { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); };
    try {
      const r1 = await tts.speak(cc.dialogue.lines[0].en, { who: "other", rate: 0.75, line: { pack: cc.id, ref: "d-0" } });
      const r2 = await tts.speak(food.phrases[0].en, { line: audio.phraseLine(food, food.phrases[0]) });
      const ok = r1 === true && played.length === 1 && /audio\/cafe-counter\/d-0\.mp3\?h=/.test(played[0].src) && played[0].rate === 0.75 &&
        (!synth || (spoken.length === 1 && spoken[0] === tts.cleanForSpeech(food.phrases[0].en)));
      check("audio: speak() plays the file (playbackRate 0.75 for slow) and falls back to speechSynthesis for a line without audio " + JSON.stringify({ played, spoken }), ok);
    } finally {
      proto.play = realPlay;
      if (synth) synth.speak = realSpeak;
    }
  }

  // ---- Audio: watchdog, warm retry, mic cue after the recorded customer line ----
  {
    const audio = await import("../js/speech/audio.js");
    const tts = await import("../js/speech/tts.js");
    const config = await import("../js/admin-config.js");
    const sfx = await import("../js/ui/sfx.js");
    const cc = await loadPack("cafe-counter");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const proto = HTMLMediaElement.prototype, realPlay = proto.play;
    const pausedD = Object.getOwnPropertyDescriptor(proto, "paused"), timeD = Object.getOwnPropertyDescriptor(proto, "currentTime");
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, spoken = [];
    if (synth) synth.speak = u => { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); };
    const keepWd = { ...audio.watchdog };
    Object.assign(audio.watchdog, { graceMs: 100, pollMs: 100 });
    try {
      // Stuck: play() resolves but the file never progresses nor ends -> stopped, system speech instead (not a false "done").
      proto.play = function () { return Promise.resolve(); };
      const line = { pack: cc.id, ref: "d-0" }, en = cc.dialogue.lines[0].en;
      const stuck = await tts.speak(en, { who: "other", rate: 16, line });
      const stuckSpoken = spoken.slice(); spoken.length = 0;
      // Slow but progressing past the expected end: not cut off, ends normally, no system speech.
      const fake = { paused: true, t: 0 };
      Object.defineProperty(proto, "paused", { configurable: true, get: () => fake.paused });
      Object.defineProperty(proto, "currentTime", { configurable: true, get: () => (fake.t += 0.1), set() {} });
      proto.play = function () { fake.paused = false; setTimeout(() => { fake.paused = true; this.onended && this.onended(); }, 900); return Promise.resolve(); };
      const t0 = performance.now(), slow = await tts.speak(en, { who: "other", rate: 16, line }), took = performance.now() - t0;
      Object.defineProperty(proto, "paused", pausedD); Object.defineProperty(proto, "currentTime", timeD);
      check("audio watchdog: a stuck file is stopped and falls back to system speech; a slow but playing file is not cut off " + JSON.stringify({ stuck, stuckSpoken, slow, took: Math.round(took), spoken }),
        stuck === true && (!synth || stuckSpoken.length === 1) && slow === true && took >= 850 && !spoken.length && !audio.playing());

      // Stalled buffering: unpaused but stuck at time 0 -> no progress, fallback at the first check (not one poll later).
      Object.assign(audio.watchdog, { graceMs: 100, pollMs: 400 });
      const zero = { paused: true };
      Object.defineProperty(proto, "paused", { configurable: true, get: () => zero.paused });
      Object.defineProperty(proto, "currentTime", { configurable: true, get: () => 0, set() {} });
      proto.play = function () { zero.paused = false; return Promise.resolve(); };
      const firstCheck = (audio.entryFor(line).seconds / 16) * 1000 + audio.watchdog.graceMs;
      const z0 = performance.now(), stalled = await tts.speak(en, { who: "other", rate: 16, line }), zTook = performance.now() - z0;
      const stalledSpoken = spoken.slice(); spoken.length = 0;
      Object.defineProperty(proto, "paused", pausedD); Object.defineProperty(proto, "currentTime", timeD);
      Object.assign(audio.watchdog, { graceMs: 100, pollMs: 100 });
      check("audio watchdog: unpaused media stalled at time 0 counts as no progress and falls back on schedule " + JSON.stringify({ stalled, stalledSpoken, took: Math.round(zTook), firstCheck: Math.round(firstCheck) }),
        stalled === true && (!synth || stalledSpoken.length === 1) && zTook >= firstCheck - 20 && zTook < firstCheck + 300 && !audio.playing());

      // Update while an exercise is open: the line's URL is re-resolved from the new manifest at play time.
      {
        const realFetch = window.fetch, cur = await audio.loadManifest(), upd = JSON.parse(JSON.stringify(cur));
        upd.packs[cc.id].lines["d-0"].v = "0000fresh0000000";
        window.fetch = (u, o) => (/audio\/manifest\.json/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify(upd), { status: 200 })) : realFetch(u, o));
        const srcs = [];
        proto.play = function () { srcs.push(this.src); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
        await audio.playLine(line);
        audio.manifestChanged(); // what an updated worker taking over (controllerchange) runs; play does not wait for it here
        await audio.playLine(line);
        window.fetch = realFetch;
        await audio.manifestChanged();
        check("audio: after a service worker update an open exercise plays the current recording (URL re-resolved from the new manifest) " + JSON.stringify(srcs.map(x => x.split("?")[1])),
          srcs.length === 2 && srcs[0].includes("h=" + cur.packs[cc.id].lines["d-0"].v) && srcs[1].includes("h=0000fresh0000000") &&
          audio.entryFor(line).v === cur.packs[cc.id].lines["d-0"].v);
      }

      // A failed manifest refresh (HTTP error or network error) keeps the recordings it had.
      {
        const realFetch = window.fetch, had = audio.entryFor(line), kept = [];
        for (const fail of [() => Promise.resolve(new Response("", { status: 500 })), () => Promise.reject(new TypeError("offline"))]) {
          window.fetch = (u, o) => (/audio\/manifest\.json/.test(String(u)) ? fail() : realFetch(u, o));
          await audio.manifestChanged();
          kept.push(audio.entryFor(line) === had && audio.hasLine(line));
        }
        window.fetch = realFetch;
        check("audio: a failed manifest refresh (HTTP 500, network error) keeps the previous manifest, recordings still play " + JSON.stringify(kept),
          !!had && kept.length === 2 && kept.every(Boolean));
      }

      // Warm: a failed download leaves the pack un-warmed, so reopening it retries.
      const realFetch = window.fetch, calls = [];
      window.fetch = u => { calls.push(String(u)); return Promise.reject(new TypeError("offline")); };
      const first = await audio.warmPack("cafe-06-sizes-milk"), n1 = calls.length;
      window.fetch = u => { calls.push(String(u)); return Promise.resolve(new Response(new Blob(["x"]), { status: 200 })); };
      const second = await audio.warmPack("cafe-06-sizes-milk"), n2 = calls.length - n1;
      const third = await audio.warmPack("cafe-06-sizes-milk"), n3 = calls.length - n1 - n2;
      window.fetch = realFetch;
      check("audio warm: a failed pack download is retried when the pack is opened again; a complete one is not refetched " + JSON.stringify({ first, n1, second, n2, third, n3 }),
        first === false && n1 > 0 && second === true && n2 === n1 && third === undefined && n3 === 0);

      // Role-play with sound effects on: the "your turn" cue waits for the recorded customer line to end.
      let ended = 0;
      const playedSrc = [], cues = [], realPush = sfx.played.push;
      sfx.played.push = function (k) { cues.push({ k, t: performance.now() }); return realPush.call(this, k); };
      proto.play = function () { playedSrc.push(this.src); setTimeout(() => { ended = performance.now(); this.onended && this.onended(); }, 1500); return Promise.resolve(); };
      const view = document.getElementById("view") || Object.assign(document.createElement("div"), { id: "view" });
      document.body.appendChild(view);
      await import("../js/ui/motion.js");
      const { runLesson } = await import("../js/engine/lesson-engine.js");
      storage.activate(a);
      config.setGlobal("sound_fx", true);
      runLesson(view, cc, { steps: ["roleplay"], roleplayId: "regular", onExit() {} });
      await wait(100);
      view.querySelector("#rp-start").click();
      await wait(300);
      const mic = !!view.querySelector("#sc-mic"), early = cues.filter(c => c.k === "attention").length;
      await wait(2200);
      const cue = cues.filter(c => c.k === "attention"), turn1 = { ended, playedSrc: playedSrc.slice() };
      // Turn 2 mounts a new mic in the same step: no second cue.
      if (view.querySelector("#sc-self")) { view.querySelector("#sc-self").click(); await wait(50); }
      view.querySelector("#sc-done").click(); await wait(100);
      if (view.querySelector("#rp-cont")) { view.querySelector("#rp-cont").click(); await wait(100); }
      const counter2 = (view.querySelector("#lesson-body .counter") || {}).textContent || "";
      await wait(2600);
      const mic2 = !!view.querySelector('[data-state="idle"] #sc-mic'), cue2 = cues.filter(c => c.k === "attention").length;
      check("sfx: the speaking cue sounds on the first speaking turn of a step only, not on later role-play turns " + JSON.stringify({ counter2, mic2, cue2 }),
        mic2 && /2\//.test(counter2) && cue2 === 1);
      config.setGlobal("sound_fx", undefined); tts.stop(); sfx.played.push = realPush;
      view.innerHTML = ""; view.remove();
      check("sfx: in role-play the mic cue sounds once, only after the recorded customer line has ended " + JSON.stringify({ mic, playedSrc: turn1.playedSrc, early, cue: cue.map(c => Math.round(c.t - turn1.ended)) }),
        mic && turn1.playedSrc.length === 1 && /audio\/cafe-counter\/rp-regular-0\.mp3\?h=/.test(turn1.playedSrc[0]) && early === 0 && cue.length === 1 && turn1.ended > 0 && cue[0].t >= turn1.ended);
    } finally {
      proto.play = realPlay;
      Object.defineProperty(proto, "paused", pausedD); Object.defineProperty(proto, "currentTime", timeD);
      Object.assign(audio.watchdog, keepWd);
      if (synth) synth.speak = realSpeak;
    }
  }

  // ---- P0-1 listen-first dialogue + P0-3 scene card ----
  {
    const { gistFor } = await import("../js/engine/gist.js");
    const { sceneInfo, sceneCardHTML } = await import("../js/engine/scene-card.js");
    const { runLesson, LESSON_LOOP } = await import("../js/engine/lesson-engine.js");
    const config = await import("../js/admin-config.js");
    const tts = await import("../js/speech/tts.js");
    await import("../js/ui/motion.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
    const low = t => String(t).toLowerCase().replace(/\s+/g, " ");

    // Gist: authored for the 3 pilots; the fallback only uses Vietnamese that exists in the pack; null = reveal-only.
    const all = await Promise.all(idx.packs.map(id => loadPack(id)));
    const PILOTS = ["cafe-counter", "cafe-06-sizes-milk", "cafe-07-tea-drinks"];
    const noGist = [], dishonest = [];
    for (const pk of all) {
      const g = gistFor(pk);
      if (!g) { noGist.push(pk.id); continue; }
      if ((PILOTS.includes(pk.id) || pk.id.startsWith("westos-") || pk.id.startsWith("market-") || pk.id.startsWith("bakery-") || pk.id.startsWith("foundations-")) ? g.generated : !g.generated) dishonest.push(pk.id + " authored/generated mismatch");
      if (g.generated) {
        const heard = pk.dialogue.lines.map(l => l.vi), phraseVi = pk.phrases.map(p => p.vi);
        const [right, ...wrong] = g.options.map(o => o.vi);
        if (right !== pk.dialogue.lines[g.line].vi || pk.dialogue.lines[g.line].speaker !== "other") dishonest.push(pk.id + " answer");
        const n = t => " " + String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
        const inLine = (key, v) => !!n(v).trim() && pk.dialogue.lines.some(l => n(l[key]).trim() && (n(l[key]).includes(n(v)) || n(v).includes(n(l[key]))));
        const heardPhrase = v => inLine("vi", v) || pk.phrases.filter(p => p.vi === v).some(p => inLine("en", p.en));
        if (wrong.some(v => !phraseVi.includes(v) || heard.includes(v) || heardPhrase(v))) dishonest.push(pk.id + " distractor");
      }
    }
    window.__noGist = noGist;
    const rush = all.find(p => p.id === "cafe-34-rush-teamwork"), hot = rush.phrases.find(p => p.en === "Hot! Coming through!"), rushGist = gistFor(rush);
    check("gist: a phrase heard inside a longer line in English is never a distractor, even when its Vietnamese differs (cafe-34 \"Hot! Coming through!\")",
      hot && rush.dialogue.lines.some(l => /Hot! Coming through!/.test(l.en || "") && l.vi !== hot.vi) && rushGist && !rushGist.options.some(o => o.vi === hot.vi));
    // The scene card is read before she listens: it must not give away the authored gist answer (the answer, or a word
    // that sets it apart from the wrong options, e.g. "latte" in "Một ly latte" vs "Một ly trà").
    const words = t => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " ").trim().split(" ").filter(Boolean);
    // Everything she can read before the dialogue: the rendered scene card, the situation title, the pack hook, title and can-do.
    const leaks = all.filter(pk => pk.dialogue.gist).flatMap(pk => {
      const g = pk.dialogue.gist, h = pk.hero || {}, card = document.createElement("div");
      card.innerHTML = sceneCardHTML(pk);
      const texts = { sceneCard: card.textContent, situation: pk.dialogue.title.vi, situationEn: pk.dialogue.title.en, hook: h.hookVi, hookEn: h.hookEn,
        title: pk.title.vi, titleEn: pk.title.en, canDo: pk.canDo && pk.canDo.vi, canDoEn: pk.canDo && pk.canDo.en, goal: sceneInfo(pk).goal };
      const right = words(g.options[g.answer].vi), others = new Set(g.options.filter((_, k) => k !== g.answer).flatMap(o => words(o.vi)));
      const keys = [right.join(" ")].concat(right.filter(w => !others.has(w)));
      return Object.entries(texts).map(([field, t]) => {
        const hay = " " + words(t).join(" ") + " ", hits = keys.filter(w => hay.includes(" " + w + " "));
        return hits.length ? pk.id + "." + field + ": " + hits.join(", ") : "";
      }).filter(Boolean);
    });
    check("scene card: nothing shown before the dialogue (scene card, situation title, hook, title, can-do) gives away its pack's authored gist answer (" +
      all.filter(pk => pk.dialogue.gist).length + " authored)", !leaks.length, leaks.join("; "));
    const ji = sceneInfo(all.find(p => p.id === "cafe-job-interview"));
    check("scene card: the person she meets is the dialogue's other speaker, never the modelled job seeker " + JSON.stringify(ji), !/Bao Hoa/.test(ji.other) && !ji.charId);
    check("gist: authored for the 3 pilot packs; every fallback answer is a line the other speaker says and every distractor is a pack phrase not in the dialogue (" +
      all.length + " packs, reveal-only: " + (noGist.join(", ") || "none") + ")", !dishonest.length && PILOTS.every(id => !noGist.includes(id)), dishonest.join("; "));

    const proto = HTMLMediaElement.prototype, realPlay = proto.play, played = [];
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, spoken = [];
    let inTap = false;
    const plays = [], utters = [];
    proto.play = function () { played.push(this.src); plays.push({ el: this, src: this.src, inTap }); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    if (synth) synth.speak = u => { spoken.push(u.text); utters.push({ text: u.text, inTap }); setTimeout(() => u.onend && u.onend(), 5); };
    const view = Object.assign(document.createElement("div"), { id: "view" });
    document.body.appendChild(view);
    const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "css/app.css" });
    await new Promise(r => { css.onload = css.onerror = r; document.head.appendChild(css); });
    const voices = synth && Object.getOwnPropertyDescriptor(synth, "getVoices");
    // Not English, so the cast (rankVoices) never assigns this plain object to an utterance; canHear() only needs a voice to exist.
    const fakeVoice = { name: "Test voice", lang: "zz-ZZ", voiceURI: "test-zz", localService: true, default: true };
    if (synth) synth.getVoices = () => [fakeVoice];
    const enIn = (pk, el) => pk.dialogue.lines.map(l => l.en).filter(en => low(el.innerHTML).includes(low(en).replace(/[&<>"']/g, "")) || low(el.textContent).includes(low(en)));
    try {
      storage.activate(a);
      const cc = all.find(p => p.id === "cafe-counter");
      // The v53 listen-first flow, unchanged, for a pack without target words (cafe-counter's own words run the B-1 track below).
      let run = runLesson(view, Object.assign({}, cc, { words: undefined, soundFocus: undefined }), { steps: LESSON_LOOP, onExit() {} });
      const card = view.querySelector("#scene-card"), info = sceneInfo(cc);
      check("scene card: step 0 of a lesson shows place, her role, who she meets and today's goal in Vietnamese with one button; no dialogue English, no menu " + JSON.stringify(info),
        card && view.querySelector("#scene-go") && card.querySelectorAll("button").length === 1 && card.querySelector(".hero-mai") &&
        /Hôm nay: nhận order đồ uống từ Ben/.test(card.textContent) && /Nhân viên pha chế/.test(card.textContent) && /Ben · Khách/.test(card.textContent) &&
        view.querySelector("#scene-go").textContent.trim() === "Bắt đầu" && !enIn(cc, card).length && view.querySelector(".lesson").dataset.register === "scene");
      inTap = true; view.querySelector("#scene-go").click(); inTap = false; // click() dispatches synchronously: inTap marks the tap
      const lf = () => view.querySelector(".listen-first");
      const peeks = [];
      for (let i = 0; i < 6; i++) { peeks.push(enIn(cc, view.querySelector("#lesson-body")).concat(view.querySelectorAll("#lesson-body .bubble, #lesson-body .line").length ? ["bubble"] : [])); await wait(400); }
      const hearPhase = lf() && lf().dataset.phase;
      check("listen-first: phase 1 has no readable English dialogue (no transcript) while it plays; the Vietnamese situation line is on top " + JSON.stringify(peeks.flat()),
        hearPhase === "hear" && peeks.every(p => !p.length) && view.querySelector("#dlg-situation").textContent === cc.dialogue.title.vi &&
        view.querySelector("#dlg-replay") && view.querySelector(".lesson").dataset.register === "listen");
      const firstLine = plays.find(p => !p.inTap && /audio\/cafe-counter\//.test(p.src));
      check("listen-first: the scene card's start tap itself calls play() on the shared audio element (and speaks an empty utterance), so the dialogue's later auto-play is allowed on iOS " +
        JSON.stringify({ inTapPlays: plays.filter(p => p.inTap).length, inTapUtters: utters.filter(u => u.inTap).length, firstLineInTap: firstLine && firstLine.inTap }),
        plays.length && plays[0].inTap && firstLine && !firstLine.inTap && firstLine.el === plays[0].el && utters.some(u => u.inTap && u.text === ""));
      check("listen-first: a speaking indicator follows the voice, recorded audio plays for the pilot pack",
        played.some(src => /audio\/cafe-counter\/d-\d+\.mp3/.test(src)) && !!view.querySelector("#dlg-stage").dataset.speaking);
      await until(() => lf() && lf().dataset.phase === "gist");
      const g = gistFor(cc);
      const q = view.querySelector(".gist-q"), opts = [...view.querySelectorAll(".gist-opt")];
      check("listen-first: the gist question appears after playback, Vietnamese options, still no English, no score",
        lf().dataset.phase === "gist" && q && q.textContent === g.question.vi && opts.length === g.options.length && !enIn(cc, view.querySelector("#lesson-body")).length &&
        !/%|điểm|score/i.test(view.querySelector("#lesson-body").textContent));
      played.length = 0;
      const wrongBtn = opts.find(b => +b.dataset.k !== g.answer);
      wrongBtn.click();
      await until(() => played.length > 0, 3000);
      await wait(100);
      check("listen-first: a wrong pick replays the mapped line (d-" + g.line + ") and she picks again " + JSON.stringify(played),
        played.length === 1 && new RegExp("audio/cafe-counter/d-" + g.line + "\\.mp3").test(played[0]) && lf().dataset.phase === "gist" &&
        wrongBtn.disabled && opts.filter(b => !b.disabled).length === opts.length - 1 && !view.querySelector("#dlg-reveal"));
      opts.find(b => +b.dataset.k === g.answer).click();
      view.querySelector("#dlg-reveal").click();
      const shown = el => getComputedStyle(el).display !== "none";
      const revealStart = lf().dataset.phase, hiddenAtStart = [...view.querySelectorAll(".bubble")].filter(b => !shown(b)).length,
        controlsAtStart = ["#dlg-all", "#dlg-next"].filter(sel => shown(view.querySelector(sel)));
      await until(() => !view.querySelector("#dlg-next").hidden);
      const bubbles = [...view.querySelectorAll(".bubble")];
      check("listen-first: read & hear reveals the lines one by one as they replay (unplayed lines and replay-all are not displayed, with the app stylesheet); her lines are marked as hers " + JSON.stringify({ hiddenAtStart, controlsAtStart }),
        getComputedStyle(view.querySelector(".chat")).display === "flex" && getComputedStyle(bubbles[0]).display === "block" && revealStart === "reveal" && hiddenAtStart >= bubbles.length - 1 && !controlsAtStart.length && bubbles.every(shown) && shown(view.querySelector("#dlg-all")) &&
        view.querySelectorAll(".bubble.mine").length === cc.dialogue.lines.filter(l => l.speaker === "you").length && view.querySelector(".bubble.mine .mine-tag"));
      played.length = 0;
      view.querySelector('#dlg-rate .seg-opt[data-r="0.75"]').click();
      bubbles[3].click();
      await until(() => played.length > 0, 3000);
      check("listen-first: tapping a revealed line replays it " + JSON.stringify(played), new RegExp("audio/cafe-counter/(d-3|p-" + (cc.dialogue.lines[3].id || "x") + ")\\.mp3").test(played[0] || ""));
      run.destroy();

      // No self-rating gate anywhere: not in the DOM, not in any app script.
      const sw = await (await fetch("../sw.js")).text();
      const files = [...sw.matchAll(/"((?:js\/)[^"]+\.js)"/g)].map(m => m[1]).concat(["index.html"]);
      const hits = [];
      for (const f of files) { const t = await (await fetch("../" + f)).text(); if (/Did you catch it|nghe kịp không|dlg-notyet|dlg-yes/i.test(t)) hits.push(f); }
      check("listen-first: the \"Did you catch it?\" self-rating gate exists nowhere (" + files.length + " app files scanned)", files.length > 30 && !hits.length, hits.join(", "));

      // Simple mode and the admin override get the same listen-first dialogue (fallback pack, system TTS).
      const food = Object.assign({}, all.find(p => p.id === "cafe-18-payment-problems"), { words: undefined, soundFocus: undefined }); // a pack without target words
      const phases = {};
      for (const [label, simple, ovr] of [["full", undefined, undefined], ["simple", true, undefined], ["simple+override", true, true]]) {
        config.setProfile(a, "simple_mode", simple);
        config.setProfile(a, "audio_only", ovr);
        spoken.length = 0;
        run = runLesson(view, food, { steps: LESSON_LOOP, onExit() {} });
        const hasCard = !!view.querySelector("#scene-go");
        view.querySelector("#scene-go").click();
        await wait(300);
        const leak = enIn(food, view.querySelector("#lesson-body"));
        await until(() => lf() && lf().dataset.phase === "gist");
        phases[label] = { simple: config.isSimple(), hasCard, leak, phase: lf().dataset.phase, q: (view.querySelector(".gist-q") || {}).textContent, spoke: spoken.filter(Boolean).length };
        run.destroy();
      }
      config.setProfile(a, "simple_mode", undefined); config.setProfile(a, "audio_only", undefined);
      check("listen-first: Simple mode gets the same default (scene card, masked scene, gist question) as full mode " + JSON.stringify(phases),
        phases.simple.simple && !phases.full.simple && Object.values(phases).every(p => p.hasCard && !p.leak.length && p.phase === "gist" && p.q === "Bạn vừa nghe câu nào?" && p.spoke === food.dialogue.lines.length));
      check("listen-first: product default needs no admin setting (audio_only stays off by default and only affects listen-and-pick)", config.KEYS.audio_only.def === false && config.cfg("audio_only") === false);

      // No voice and no recording: no quiz on silence; a notice and a direct path to reading. With a voice: unchanged.
      const noVoice = {};
      for (const [label, list] of [["no voice", []], ["voice", [fakeVoice]]]) {
        synth.getVoices = () => list;
        spoken.length = 0; played.length = 0;
        run = runLesson(view, food, { steps: ["dialogue"], onExit() {} });
        await until(() => lf() && lf().dataset.phase !== "hear", 20000);
        const r = noVoice[label] = { phase: lf().dataset.phase, quiz: !!view.querySelector(".gist-q"), spoke: spoken.length + played.length,
          notice: /Không phát được âm thanh trên thiết bị này/.test(view.querySelector("#dlg-status").textContent) && /No audio on this device/.test(view.querySelector("#dlg-status").textContent),
          replayShown: getComputedStyle(view.querySelector("#dlg-replay")).display !== "none" };
        if (view.querySelector("#dlg-read")) {
          document.documentElement.classList.add("vi-fade");
          view.querySelector("#dlg-read").click();
          const focusable = [...view.querySelectorAll("#lesson-body :is(button, a[href], input, select, textarea, [tabindex])")].filter(el => el.getClientRects().length);
          r.dead = focusable.filter(el => el.id !== "dlg-next").map(el => el.id || el.className);
          r.lineTags = [...new Set([...view.querySelectorAll(".bubble")].map(b => b.tagName))];
          r.viShown = [...view.querySelectorAll(".bubble .vi")].every(v => getComputedStyle(v).display !== "none");
          document.documentElement.classList.remove("vi-fade");
          const bs = [...view.querySelectorAll(".bubble")];
          r.reveal = lf().dataset.phase === "reveal" && bs.length === food.dialogue.lines.length && bs.every(b => getComputedStyle(b).display !== "none") &&
            getComputedStyle(view.querySelector("#dlg-next")).display !== "none" && getComputedStyle(view.querySelector("#dlg-all")).display === "none" &&
            getComputedStyle(view.querySelector("#dlg-rate")).display === "none" && !/Chạm vào một câu/.test(view.querySelector("#lesson-body").textContent);
          bs[0].click();
          await wait(100);
          r.reveal = r.reveal && spoken.length + played.length === 0;
        }
        run.destroy();
      }
      check("listen-first: with no voice and no recording the quiz never opens on silence; a bilingual notice leads straight to reading; with a voice the flow is unchanged " + JSON.stringify(noVoice),
        noVoice["no voice"].phase === "noaudio" && !noVoice["no voice"].quiz && !noVoice["no voice"].spoke && noVoice["no voice"].notice && !noVoice["no voice"].replayShown && noVoice["no voice"].reveal === true &&
        !noVoice["no voice"].dead.length && noVoice["no voice"].lineTags.join() === "DIV" && noVoice["no voice"].viShown &&
        noVoice.voice.phase === "gist" && noVoice.voice.quiz && noVoice.voice.spoke === food.dialogue.lines.length && !noVoice.voice.notice);
    } finally {
      css.remove();
      if (synth) { if (voices) Object.defineProperty(synth, "getVoices", voices); else delete synth.getVoices; }
      proto.play = realPlay;
      if (synth) synth.speak = realSpeak;
      tts.stop();
      view.innerHTML = ""; view.remove();
    }
  }

  // ---- B-1: beginner track — Words First → chunked dialogue → whole pass → gist; Study Script; sound focus; word cards ----
  {
    const srs = await import("../js/srs.js");
    const { runLesson, LESSON_LOOP } = await import("../js/engine/lesson-engine.js");
    const { renderStudyScript, exchangesOf, wordsOf } = await import("../js/engine/steps/dialogue.js");
    const { mountFallback } = await import("../js/ui/speak-check.js");
    const { soundFocus } = await import("../js/engine/steps/speech-check.js");
    const { renderReview } = await import("../js/ui/review.js");
    const tts = await import("../js/speech/tts.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
    const low = t => String(t).toLowerCase().replace(/\s+/g, " ");
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, played = [];
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, spoken = [];
    const voices = synth && Object.getOwnPropertyDescriptor(synth, "getVoices");
    proto.play = function () { played.push(this.src); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    if (synth) { synth.speak = u => { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); }; synth.getVoices = () => [{ name: "Test voice", lang: "zz-ZZ", voiceURI: "test-zz", localService: true, default: true }]; }
    const view = Object.assign(document.createElement("div"), { id: "view" });
    document.body.appendChild(view);
    const sheets = ["css/app.css", "css/learning.css"].map(href => Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
    await Promise.all(sheets.map(l => new Promise(r => { l.onload = l.onerror = r; document.head.appendChild(l); })));
    const cc = await loadPack("cafe-counter"), food = await loadPack("cafe-08-food"), plain = Object.assign({}, await loadPack("cafe-18-payment-problems"), { words: undefined, soundFocus: undefined }); // without target words: the v53 flow
    const words = wordsOf(cc), lines = cc.dialogue.lines, ex = exchangesOf(lines);
    const inText = (t, w) => new RegExp("(^|[^a-z])" + w + "(?![a-z])", "i").test(t);
    const enShown = el => lines.map(l => l.en).filter(en => low(el.textContent).includes(low(en)));
    const state = storage.state;
    const man = await (await fetch("audio/manifest.json")).json();
    const fileOf = i => "audio/" + man.packs["cafe-counter"].lines["d-" + i].file; // identical lines share one recording
    const heardSince = n => played.slice(n).map(src => src.replace(/^.*?(audio\/)/, "$1").split("?")[0]).filter(src => !/\/w-/.test(src));
    let from = 0;
    try {
      storage.startGuest();
      state.settings.recognition = false; // forced self-check / type: the never-blocking fallback, no microphone

      // Pack WITHOUT words: the unchanged v53 flow (scene card → listen-first dialogue, no Words First, no exchanges).
      let run = runLesson(view, plain, { steps: LESSON_LOOP, onExit() {} });
      view.querySelector("#scene-go").click();
      await wait(200);
      const v53 = { step: view.querySelector(".lesson").dataset.step, phase: (view.querySelector(".listen-first") || {}).dataset?.phase,
        chunked: !!view.querySelector(".dx, .words-first"), name: view.querySelector("#lesson-step").textContent.slice(0, 4) };
      await until(() => view.querySelector(".listen-first").dataset.phase === "gist");
      v53.gist = view.querySelector(".listen-first").dataset.phase;
      run.destroy();
      check("B-1: a pack without words keeps the v53 flow (scene card → listen-first hear → gist; no Words First, no exchanges) " + JSON.stringify(v53),
        v53.step === "dialogue" && v53.phase === "hear" && !v53.chunked && v53.name === "1/8 " && v53.gist === "gist" && !plain.words);

      // Pack WITH words: scene card → Words First (one word per screen) → exchanges → whole dialogue → gist.
      run = runLesson(view, cc, { steps: LESSON_LOOP, onExit() {} });
      view.querySelector("#scene-go").click();
      const flow = { first: view.querySelector(".lesson").dataset.step, screens: [], bad: [] };
      for (let i = 0; i < words.length; i++) {
        const wf = view.querySelector(".words-first"), w = words[i];
        if (!wf) { flow.bad.push("no screen " + i); break; }
        const st = wf.querySelector(".stress");
        flow.screens.push(wf.dataset.word);
        if (wf.dataset.word !== w.word || wf.querySelector(".wf-pic").textContent !== w.picture || wf.querySelector(".wf-vi").textContent !== w.vi ||
          !st || st.textContent !== w.stress.replace(/[^A-Z]/g, "").toLowerCase() || !wf.querySelector('[data-rate="0.75"]') || !wf.querySelector("#sc-done") ||
          !wf.querySelector("#sc-type") || !wf.querySelector("#wf-known") || wf.querySelectorAll(".wf-dots i").length !== words.length ||
          view.querySelectorAll("#lesson-body .btn.primary").length > 1) flow.bad.push(w.word);
        from = played.length;
        (i % 3 === 1 ? view.querySelector("#wf-known") : view.querySelector("#sc-done")).click();
      }
      await wait(50);
      check("B-1 Words First: after the scene card, one target word per screen (picture, stressed syllable marked, Vietnamese, slow replay, Nói theo with the 3-path fallback, Đã biết), ≤8 words " + JSON.stringify(flow),
        flow.first === "words" && flow.screens.join() === words.map(w => w.word).join() && !flow.bad.length && words.length <= 8 && played.some(src => /audio\/cafe-counter\/w-coffee\.mp3/.test(src)));

      const chunks = [];
      let pop = null;
      for (let k = 0; k < ex.length; k++) {
        const lf = view.querySelector(".listen-first");
        const r = { k, step: view.querySelector(".lesson").dataset.step, phase: lf && lf.dataset.phase, ex: lf && lf.dataset.ex };
        r.hidden = !!lf && !enShown(view.querySelector("#lesson-body")).length && !view.querySelector("#lesson-body .line, #lesson-body .tw");
        r.manual = !!view.querySelector("#dx-reveal");
        await until(() => view.querySelector(".listen-first").dataset.phase === "chunk-reveal");
        r.heard = heardSince(from);
        r.want0 = ex[k].map(fileOf);
        r.revealPhase = view.querySelector(".listen-first").dataset.phase;
        r.hiddenAtStart = [...view.querySelectorAll(".wline")].filter(b => b.hidden).length;
        r.nextShown = !view.querySelector("#dx-next").hidden;
        const bs = [...view.querySelectorAll(".wline")];
        r.lines = bs.map(b => +b.dataset.i);
        r.text = bs.every(b => b.querySelector(".line").textContent === lines[+b.dataset.i].en && b.querySelector(".vi").textContent === lines[+b.dataset.i].vi);
        r.tw = [...view.querySelectorAll(".wline .tw")].map(b => b.dataset.w);
        r.want = ex[k].flatMap(i => words.filter(w => inText(lines[i].en, w.word)).map(w => w.word));
        if (!pop && r.tw.length) {
          let n = played.length;
          const b = view.querySelector(".wline .tw");
          b.click();
          await wait(50);
          const p = view.querySelector(".tw-pop"), w = words.find(x => x.word === b.dataset.w);
          pop = { word: b.dataset.w, vi: p && p.querySelector(".tw-vi").textContent === w.vi, stress: p && !!p.querySelector(".stress"), audio: played.slice(n), expanded: b.getAttribute("aria-expanded") };
          n = played.length;
          bs[0].click();
          await until(() => played.length > n, 3000);
          pop.line = heardSince(n);
        }
        chunks.push(r);
        from = played.length;
        view.querySelector("#dx-next").click();
      }
      const okChunks = chunks.every((r, k) => r.step === "dialogue" && r.phase === "chunk-hear" && +r.ex === k && r.hidden && r.heard.join() === r.want0.join() &&
        !r.manual && r.revealPhase === "chunk-reveal" && r.hiddenAtStart === 0 && r.nextShown && r.lines.join() === ex[k].join() && r.text && r.tw.slice().sort().join() === r.want.slice().sort().join());
      check("B-1 dialogue v2: " + ex.length + " exchanges (" + ex.map(e => e.join("+")).join(", ") + "); each is heard with the English hidden, then its EN + VI script appears by itself when the audio ends (no “Show the words” tap) with its target words tappable " + JSON.stringify(chunks.map(r => [r.k, r.phase, r.hidden, r.heard.join("+"), r.tw.join("+")])),
        ex.length === 8 && ex.every(e => e.length === 2) && okChunks, JSON.stringify(chunks));
      check("B-1 dialogue v2: tapping a target word plays the word (recording) and opens its VI meaning + stress popover; tapping the line replays the line " + JSON.stringify(pop),
        pop && pop.vi && pop.stress && pop.expanded === "true" && pop.audio.length === 1 && new RegExp("audio/cafe-counter/w-" + pop.word + "\\.mp3").test(pop.audio[0]) && pop.line[0] === fileOf(ex.find(e => e.some(i => words.some(w => inText(lines[i].en, w.word))))[0]));
      const integ = { phase: view.querySelector(".listen-first").dataset.phase, hidden: !enShown(view.querySelector("#lesson-body")).length && !view.querySelector("#lesson-body .line") };
      await until(() => view.querySelector(".listen-first").dataset.phase === "gist");
      integ.heard = heardSince(from).join() === lines.map((_, i) => fileOf(i)).join();
      integ.q = (view.querySelector(".gist-q") || {}).textContent;
      integ.hiddenAtGist = !enShown(view.querySelector("#lesson-body")).length;
      const right = [...view.querySelectorAll(".gist-opt")].find(b => +b.dataset.k === cc.dialogue.gist.answer);
      right.click();
      view.querySelector("#dlg-next").click();
      integ.after = view.querySelector(".lesson").dataset.step;
      run.destroy();
      check("B-1 dialogue v2: after the exchanges the whole dialogue plays once with the English hidden, then the pack's gist question, then the lesson goes on " + JSON.stringify(integ),
        integ.phase === "hear" && integ.hidden && integ.heard && integ.q === cc.dialogue.gist.question.vi && integ.hiddenAtGist && integ.after === "chunks");

      // Sound focus (Say It) + lesson completion: word cards enter review; Đã biết words start 3 days later.
      let toScript = null;
      run = runLesson(view, cc, { steps: ["speechCheck", "sos"], onExit() {}, onScript: id => { toScript = id; } });
      for (let i = 0; i < cc.chunkPhrases.length; i++) view.querySelector("#sc-done").click();
      const sf = [];
      for (let i = 0; i < cc.soundFocus.items.length; i++) {
        const box = view.querySelector(".sound-focus");
        sf.push({ word: box && box.dataset.word, target: box && box.dataset.target, tip: box && box.querySelector(".sf-tip").textContent === cc.soundFocus.tipVi,
          end: box && (box.querySelector(".sf-end b") || {}).textContent, done: !!view.querySelector("#sc-done"), noScore: !/%|điểm|score/i.test(view.querySelector("#lesson-body").textContent) });
        view.querySelector("#sc-done").click();
      }
      const afterSf = view.querySelector(".lesson").dataset.step;
      const probe = document.createElement("div");
      mountFallback(probe, { phrases: [{ en: "milk", keywords: ["milk"] }], code: "nomatch", heard: { heard: "mill", matched: [], missing: ["milk"] }, retry() {}, tryMsg: { en: "Hold the ending: milk — k.", vi: "Thử giữ âm cuối nhé: milk — k." } });
      const retryCopy = probe.querySelector(".feedback.try").textContent;
      check("B-1 sound focus: after the say-it items, one micro-task over the pack's items (milk, card, get) with the Vietnamese tip and each ending; self-pass finishes each, no score; a recognised miss names only the target " + JSON.stringify({ sf, afterSf, retryCopy }),
        sf.map(x => x.word).join() === cc.soundFocus.items.join() && sf.every(x => x.target === "final-consonants" && x.tip && x.done && x.noScore && x.end === cc.soundFocus.endings[x.word]) &&
        afterSf === "sos" && /Thử giữ âm cuối nhé: milk — k\./.test(retryCopy) && /Hold the ending/.test(retryCopy) && !!probe.querySelector("#sc-done"));
      view.querySelector("#sos-next").click();

      // Sound focus, spoken pass: the standard "I heard" readout shows the transcript beside the ending confirmation.
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition, realStart = SR && SR.prototype.start;
      const sfSpoken = { supported: !!SR };
      if (SR) {
        SR.prototype.start = function () { setTimeout(() => { const res = [{ transcript: "milk" }]; res.isFinal = true; this.onresult({ results: [res] }); this.onend(); }, 10); };
        state.settings.recognition = true;
        const sfBody = document.createElement("div");
        try {
          soundFocus(sfBody, { pack: cc, next() {}, sub() {}, setCleanup() {} });
          sfBody.querySelector("#sc-mic").click();
          await until(() => sfBody.querySelector("#sf-next"), 5000);
          Object.assign(sfSpoken, { heard: (sfBody.querySelector(".heard-text") || {}).textContent, label: (sfBody.querySelector(".heard-label") || {}).textContent,
            ok: (sfBody.querySelector(".feedback.good") || {}).textContent, next: !!sfBody.querySelector("#sf-next") });
        } finally { SR.prototype.start = realStart; state.settings.recognition = false; }
      }
      // The recognizer is bound at import, so a browser without native recognition cannot take the stub: skipped there.
      check("B-1 sound focus: a spoken pass shows the “I heard” transcript beside “Nghe rõ âm cuối rồi!” " + (sfSpoken.supported ? "" : "(skipped: no native recognition) ") + JSON.stringify(sfSpoken),
        !sfSpoken.supported || /milk/.test(sfSpoken.heard || "") && /I heard/.test(sfSpoken.label || "") && /Nghe rõ âm cuối rồi!/.test(sfSpoken.ok || "") && /I can hear the ending/.test(sfSpoken.ok || "") && sfSpoken.next);
      const known = new Set(state.packs["cafe-counter"].known || []);
      const cards = words.map(w => ({ w: w.word, c: state.srs[srs.key("cafe-counter", srs.wordCardId(w.word))] }));
      check("B-1 word cards: finishing Lesson 1 adds a review card per target word (due today; “Đã biết” words in 3 days) " + JSON.stringify({ known: [...known], due: cards.map(x => x.w + ":" + (x.c && x.c.due)) }),
        known.size > 0 && cards.every(x => x.c && (known.has(x.w) ? x.c.due > today() : x.c.due === today())));
      view.querySelector("#lesson-script").click();
      run.destroy();

      // Study Script: all 16 lines EN + VI, every target word tappable (dialogue words in the lines, all words in the word list).
      check("B-1 study script: the lesson finish card opens it", toScript === "cafe-counter");
      const page = renderStudyScript(view, cc);
      const sl = [...view.querySelectorAll(".study-script .wline")];
      const inLines = words.filter(w => lines.some(l => inText(l.en, w.word))).map(w => w.word);
      const lineTw = new Set([...view.querySelectorAll(".study-script .wline .tw")].map(b => b.dataset.w));
      const listTw = [...view.querySelectorAll(".study-script .ss-word")].map(b => b.dataset.w);
      played.length = 0;
      view.querySelector('.ss-word[data-w="milk"]').click();
      await wait(30);
      const wordAudio = played.slice();
      played.length = 0;
      const tw = view.querySelector(".study-script .wline .tw");
      tw.click();
      await wait(30);
      const ss = { lines: sl.length, text: sl.every((b, i) => b.querySelector(".line").textContent === lines[i].en && b.querySelector(".vi").textContent === lines[i].vi),
        inLines, lineTw: [...lineTw], listTw, wordAudio, pop: !!view.querySelector(".study-script .tw-pop"), noScore: !/%|điểm|score/i.test(view.textContent), play: !!view.querySelector("#ss-play") };
      const n0 = played.length;
      view.querySelector("#ss-play").click();
      await until(() => !view.querySelector("#ss-play").dataset.on, 20000);
      ss.playAll = heardSince(n0).join() === lines.map((_, i) => fileOf(i)).join();
      page.destroy();
      check("B-1 study script: renders all " + lines.length + " dialogue lines EN + VI; every target word is tappable (" + inLines.join(", ") + " in the lines; all " + words.length + " in the word list); play-all; no score " + JSON.stringify(ss),
        lines.length === 16 && ss.lines === 16 && ss.text && inLines.every(w => lineTw.has(w)) && ss.listTw.join() === words.map(w => w.word).join() &&
        /w-milk\.mp3/.test(ss.wordAudio[0] || "") && ss.pop && ss.noScore && ss.play && ss.playAll);

      // Review: word cards share the queue (and its 20 cap) with phrase cards; each is graded by the inferred-grade path.
      for (const x of cards) if (x.c) x.c.due = today();
      await renderReview(view, () => {});
      const graded = [];
      for (let n = 0; n < 40 && view.querySelector("#rv-box, .rv-reveal"); n++) {
        const wcard = view.querySelector(".rv-word");
        const k = wcard ? wcard.dataset.k : null, mode = wcard && wcard.dataset.mode;
        const pic = !!(wcard && wcard.querySelector(".wf-pic"));
        if (wcard && mode === "pick") {
          const w = words.find(x => srs.key("cafe-counter", srs.wordCardId(x.word)) === k);
          const opts = [...view.querySelectorAll(".rv-opt")];
          const wrong = opts.find(b => b.textContent !== w.vi);
          if (graded.filter(g => g.mode === "pick").length === 0) wrong.click(); // the first pick card is answered wrong: graded again, still revealed
          else opts.find(b => b.textContent === w.vi).click();
          graded.push({ k, mode, pic, opts: opts.length, noText: !wcard.querySelector(".stress") });
        } else if (wcard) {
          graded.push({ k, mode, pic, noText: !wcard.querySelector(".stress") });
          view.querySelector("#sc-done").click();
        } else if (view.querySelector("#sc-done")) view.querySelector("#sc-done").click();
        if (!view.querySelector("#rv-next")) break;
        if (wcard) {
          const w = words.find(x => srs.key("cafe-counter", srs.wordCardId(x.word)) === k), rv = view.querySelector(".rv-reveal");
          graded[graded.length - 1].revealPic = !!(rv && rv.querySelector(".wf-pic") && rv.querySelector(".wf-pic").textContent === w.picture && rv.textContent.includes(w.vi));
          graded[graded.length - 1].fb = rv ? rv.querySelector(".feedback").textContent : "";
        }
        view.querySelector("#rv-next").click();
        if (k) Object.assign(graded[graded.length - 1], { last: state.srs[k] && state.srs[k].last });
      }
      const wg = graded.filter(g => g.last);
      check("B-1 word cards in Review: say and pick-the-meaning modes alternate (picture is the say cue; on pick it is hidden until the answer, then shown with the meaning after a right or a wrong pick); both graded by the inferred-grade engine (self-pass = good, wrong pick = again) " + JSON.stringify(graded.map(g => [g.k.split("/")[1], g.mode, g.last && g.last.how, g.last && g.last.q])),
        new Set(wg.map(g => g.k)).size === words.length && graded.some(g => g.mode === "say") && graded.some(g => g.mode === "pick" && g.opts === 3) && graded.every(g => g.noText) &&
        graded.every(g => g.revealPic && g.pic === (g.mode === "say")) &&
        wg.filter(g => g.mode === "say").every(g => g.last.how === "self" && g.last.q === srs.GRADES.good) &&
        wg.filter(g => g.mode === "pick")[0].last.q === srs.GRADES.again && wg.filter(g => g.mode === "pick").slice(1).every(g => g.last.q === srs.GRADES.good));

      const wrongPick = graded.find(g => g.mode === "pick") || {};
      check("B-1 word cards in Review: the feedback after a wrong pick says what happened and points to no retry (a word card has one pick) " + JSON.stringify(wrongPick.fb),
        /Not that one/.test(wrongPick.fb || "") && /Chưa đúng/.test(wrongPick.fb || "") && !/retry|once more|try again|again|lần nữa|thử lại/i.test(wrongPick.fb || ""));

      // Live QA (v55): fresh profile → the whole Lesson 1 (every step, "I said it" on every word) → Review. The lesson's
      // word cards must reach the very first session inside the 20 cap, also behind a backlog of overdue phrase cards.
      const { addDays } = await import("../js/date.js");
      const shown = el => el && !el.hidden && !el.closest("[hidden]") && !el.disabled;
      const lesson1 = async () => {
        const seen = new Set(), clicks = [];
        const r = runLesson(view, cc, { steps: LESSON_LOOP, onExit() {} });
        for (let n = 0; n < 600 && !view.querySelector("#lesson-script"); n++) {
          const lesson = view.querySelector(".lesson");
          if (lesson) seen.add(lesson.dataset.step);
          const gist = [...view.querySelectorAll(".gist-opt")].find(b => +b.dataset.k === cc.dialogue.gist.answer);
          const el = ["#scene-go", "#dx-next", "#dlg-next"].map(q => view.querySelector(q)).find(shown) ||
            (shown(gist) && !view.querySelector("#dlg-next") ? gist : null) ||
            ["#ch-next", "#lp-next"].map(q => view.querySelector(q)).find(shown) ||
            (!view.querySelector("#lp-next") ? [...view.querySelectorAll(".listen-pick .option, .option")].find(shown) : null) ||
            (!view.querySelector("#wo-next") ? [...view.querySelectorAll("[data-t]")].find(shown) : null) ||
            ["#wo-next", "#sh-skip", "#sc-done", "#sf-next", "#sh-next", "#rp-start", "#rp-cont", "#rp-next", "#sos-next"].map(q => view.querySelector(q)).find(shown);
          if (el) { clicks.push(el.id || el.className); el.click(); }
          await wait(el ? 15 : 60);
        }
        const done = !!view.querySelector("#lesson-script");
        r.destroy();
        return { done, steps: [...seen], wfKnown: clicks.filter(c => c === "wf-known").length, last: clicks.slice(-4) };
      };
      const session = async () => {
        await renderReview(view, () => {});
        const plan = srs.dueKeys(20), keys = []; // the session's queue (word cards seeded on open included)
        for (let n = 0; n < 60 && view.querySelector("#rv-box, .rv-word"); n++) {
          const wcard = view.querySelector(".rv-word");
          keys.push(wcard ? wcard.dataset.k : "phrase");
          if (wcard && wcard.dataset.mode === "pick") view.querySelector(".rv-opt").click();
          else view.querySelector("#sc-done").click();
          if (!view.querySelector("#rv-next")) break;
          view.querySelector("#rv-next").click();
        }
        return { plan: plan.length, lead: plan.slice(0, words.length).filter(k => /\/w:/.test(k)).length, shown: keys.length, words: [...new Set(keys.filter(k => /\/w:/.test(k)).map(k => k.split(":")[1]))] };
      };
      const live = {};
      storage.startGuest();
      state.settings.recognition = false;
      srs.add("cafe-counter", cc.chunkPhrases[0].id); // the first-run hook's card
      live.fresh = await lesson1();
      live.freshReview = await session();
      storage.startGuest(); // the second profile: weeks of phrase cards waiting (overdue, older than today's word cards)
      state.settings.recognition = false;
      food.phrases.map(p => [food.id, p.id]).concat(cc.phrases.map(p => [cc.id, p.id])).slice(0, 30).forEach(([pk, id], i) => srs.add(pk, id, { due: addDays(today(), -1 - (i % 5)) }));
      const backlog = srs.dueCount();
      live.backlog = await lesson1();
      live.backlogReview = await session();
      live.backlogN = backlog;
      check("B-1 live scenario: fresh profile → whole Lesson 1 → Review shows the lesson's word cards in the first session (within the 20 cap), also behind " + backlog + " overdue phrase cards " + JSON.stringify(live),
        live.fresh.done && LESSON_LOOP.every(st => live.fresh.steps.includes(st)) && live.fresh.steps.includes("words") && live.backlog.done && backlog >= 20 &&
        live.freshReview.words.length === words.length && live.backlogReview.words.length === words.length &&
        live.freshReview.plan <= 20 && live.freshReview.plan >= words.length && live.backlogReview.plan === 20 &&
        [live.freshReview, live.backlogReview].every(x => x.lead === words.length));

      // Migration: a lesson finished before word data existed gets its word cards (new, due today, not known); nothing else changes.
      storage.startGuest();
      state.packs["cafe-counter"] = { lessons: 2, roleplays: ["regular"], last: "2026-11-01" };
      srs.add("cafe-counter", "2");
      const before = JSON.stringify(state.srs[srs.key("cafe-counter", "2")]);
      const added = srs.seedWords([cc, food]), again = srs.seedWords([cc]);
      const wc = words.map(w => state.srs[srs.key("cafe-counter", srs.wordCardId(w.word))]);
      check("B-1 migration: word cards are seeded once for already-finished lessons (due today, reps 0, not known); existing cards and progress untouched " + JSON.stringify({ added, again }),
        added === words.length && again === 0 && wc.every(c => c && c.due === today() && c.reps === 0) && !state.packs["cafe-counter"].known &&
        JSON.stringify(state.srs[srs.key("cafe-counter", "2")]) === before && state.packs["cafe-counter"].lessons === 2);
    } finally {
      sheets.forEach(l => l.remove());
      proto.play = realPlay;
      if (synth) { synth.speak = realSpeak; if (voices) Object.defineProperty(synth, "getVoices", voices); else delete synth.getVoices; }
      tts.stop();
      view.innerHTML = ""; view.remove();
    }
  }

  // ---- B-2a: Café lessons 2–14 run the beginner track from their own words/soundFocus data; Lesson 1 words recycle ----
  {
    const srs = await import("../js/srs.js");
    const config = await import("../js/admin-config.js");
    const { runLesson, LESSON_LOOP } = await import("../js/engine/lesson-engine.js");
    const { renderStudyScript, exchangesOf, wordsOf } = await import("../js/engine/steps/dialogue.js");
    const { soundFocus } = await import("../js/engine/steps/speech-check.js");
    const { renderReview } = await import("../js/ui/review.js");
    const tts = await import("../js/speech/tts.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
    const inText = (t, w) => new RegExp("(^|[^a-z])" + w + "(?![a-z])", "i").test(t);
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, played = [];
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    const voices = synth && Object.getOwnPropertyDescriptor(synth, "getVoices");
    proto.play = function () { played.push(this.src); setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    if (synth) { synth.speak = u => { setTimeout(() => u.onend && u.onend(), 5); }; synth.getVoices = () => [{ name: "Test voice", lang: "zz-ZZ", voiceURI: "test-zz", localService: true, default: true }]; }
    const view = Object.assign(document.createElement("div"), { id: "view" });
    document.body.appendChild(view);
    const sheets = ["css/app.css", "css/learning.css"].map(href => Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
    await Promise.all(sheets.map(l => new Promise(r => { l.onload = l.onerror = r; document.head.appendChild(l); })));
    const idx = await (await fetch("packs/index.json")).json();
    const cafe = idx.packs.filter(id => id.startsWith("cafe-")).slice(0, 14);
    const packs = await Promise.all(cafe.map(id => loadPack(id)));
    const raw = await Promise.all(cafe.map(async id => (await fetch("packs/" + id + ".json")).json()));
    const man = await (await fetch("audio/manifest.json")).json();
    const L1 = wordsOf(packs[0]).map(w => w.word);
    const state = storage.state;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition, realStart = SR && SR.prototype.start;
    try {
      // Data: 5–8 new words + one sound focus per lesson, in the Vietnamese-L1 priority order; word audio for the pilots.
      const shape = packs.slice(1).map(p => ({ id: p.id, n: wordsOf(p).length, sf: p.soundFocus && p.soundFocus.target,
        ok: wordsOf(p).every(w => w.vi && w.picture && /[A-Z]/.test(w.stress) && w.lineRef) && !wordsOf(p).some(w => L1.includes(w.word)) }));
      const RANK = { "final-consonants": 0, "s-endings": 1, "ed-endings": 1, "s-ed-endings": 1, "final-clusters": 2, "initial-clusters": 3, "sh-ch-j": 4, "final-l": 5, "ee-i": 6, "word-stress": 7 };
      const ranks = packs.map(p => RANK[p.soundFocus && p.soundFocus.target]);
      const noAudio = ["cafe-06-sizes-milk", "cafe-07-tea-drinks"].flatMap(id => {
        const p = packs[cafe.indexOf(id)];
        return wordsOf(p).map(w => w.word).concat(p.soundFocus.items).filter(w => !man.packs[id].lines["w-" + w.toLowerCase()]).map(w => id + ":" + w);
      });
      check("B-2a: Café lessons 2–14 (" + cafe.slice(1).join(", ") + ") each carry 5–8 new target words (vi, picture, stress, lineRef) and one sound focus, in the priority order (final sounds → -s/-ed → final clusters → initial clusters → sh/ch/j → final l → ee/i → stress); 06/07 have a recording per word " + JSON.stringify({ shape: shape.map(x => x.id + ":" + x.n + ":" + x.sf), noAudio }),
        cafe.length === 14 && cafe[1] === "cafe-06-sizes-milk" && shape.every(x => x.n >= 5 && x.n <= 8 && x.sf && x.ok) && ranks.every((r, i) => r !== undefined && (!i || r >= ranks[i - 1])) && !noAudio.length);

      // Recycling: each Lesson 1 word ≥ 10 practised encounters across lessons 1–14 (dialogue, role-plays, drills; not phrasebook-only lines), as the validator gate counts.
      const ends = packs.slice(1).flatMap(p => Object.entries((p.soundFocus || {}).endings || {}).map(([w, e]) => p.id + ":" + w + "=" + e));
      check("B-2a sound focus endings are plain letters (no IPA, no slashes) " + JSON.stringify(ends), ends.length >= 14 && ends.every(x => /=[a-z]+$/.test(x)));
      const { check: rk, keywordsFor: rkf } = await import("../js/speech/keywords.js");
      const youKw = (p, t) => rkf(t.you.map(id => p.phrases.find(x => String(x.id) === String(id))));
      const c09 = packs[4], c17 = packs[13], t09 = c09.roleplays[0].turns.find(t => t.you.includes("17")), t17 = c17.roleplays[0].turns.at(-1);
      const pay = { echo09: rk(youKw(c09, t09), [t09.other.en]).pass, echo09b: rk(youKw(c09, t09), ["Do you take cash or card?"]).pass, model09: rk(youKw(c09, t09), ["We take cash and card."]).pass, or09: rk(youKw(c09, t09), ["We take cash or card."]).pass,
        wrong17: rk(youKw(c17, t17), ["Your total is ten dollars. Cash or card?"]).pass, model17: rk(youKw(c17, t17), ["Your total is twelve fifty. Cash or card?"]).pass,
        digits17: rk(youKw(c17, t17), ["Your total is $12.50. Cash or card?"]).pass };
      check("B-2a card/cash role-play turns: echoing the customer's question or a wrong total doesn't pass, the model answer does " + JSON.stringify(pay),
        c09.id === "cafe-09-cash" && c17.id === "cafe-17-food-orders" && !pay.echo09 && !pay.echo09b && pay.model09 && pay.or09 && !pay.wrong17 && pay.model17 && pay.digits17);
      // Every level meets the cafe-17 payment turn (Challenge plays the soup role-play); cafe-09 placement (first 3 replies) still gives change.
      const { nextRoleplay, turnsAt } = await import("../js/engine/roleplay-level.js");
      const fresh = { roleplays: [], lessons: 0 };
      const reach = [1, 2, 3].map(lv => { const r = nextRoleplay(c17, fresh, lv); return [lv, r.id, turnsAt(r, lv).some(({ tr }) => [].concat(tr.you).includes("19"))]; });
      const phEn = (p, id) => (p.phrases.find(x => String(x.id) === String(id)) || {}).en || "";
      const place09 = c09.roleplays[0].turns.slice(0, 3).flatMap(t => t.you.map(id => phEn(c09, id)));
      const c15 = packs[11].words.map(w => w.word);
      check("B-2a card/cash reach + placement: cafe-17 payment turn at every role-play level, cafe-09 placement replies include giving change, cafe-15 words have no heteronym " + JSON.stringify({ reach, place09, c15 }),
        reach.every(x => x[2]) && reach[2][1] === "soup" && place09.some(e => /change|dollars back/i.test(e)) &&
        packs[11].id === "cafe-15-custom-drinks" && !c15.some(w => ["read", "lead", "live", "wind", "tear", "close", "use"].includes(w)));
      const count = (p, w) => {
        const pm = new Map(p.phrases.map(x => [String(x.id), x]));
        const en = r => r == null ? "" : typeof r === "object" ? (r.en || (pm.get(String(r.phrase)) || {}).en || "") : ((pm.get(String(r)) || {}).en || "");
        const n = t => (String(t).match(new RegExp("(?<![A-Za-z])" + w + "(?![A-Za-z])", "gi")) || []).length;
        const turns = (p.roleplays || []).flatMap(rp => rp.turns || []);
        return p.dialogue.lines.reduce((a, l) => a + n(en(l)), 0) +
          turns.reduce((a, t) => a + ["other", "natural", "reply"].reduce((b, k) => b + n(en(t[k])), 0) + [].concat(t.you == null ? [] : t.you).reduce((b, y) => b + n(en(y)), 0), 0) +
          (p.chunks || []).reduce((a, c) => a + n(en(c)), 0) + (p.listenPick || []).reduce((a, x) => a + n(en(x.phrase)), 0);
      };
      const rc = Object.fromEntries(L1.map(w => [w, raw.reduce((a, p) => a + count(p, w), 0)]));
      check("B-2a recycling: every Lesson 1 word comes back at least 10 times across Café lessons 1–14 " + JSON.stringify(rc),
        L1.length === 7 && L1.every(w => rc[w] >= 10));

      // Every lesson 2–14 opens on Words First after the scene card, in Full mode and in Simple mode.
      const opens = mode => packs.slice(1).map(p => {
        const r = runLesson(view, p, { steps: LESSON_LOOP, onExit() {} });
        const go = view.querySelector("#scene-go"); if (go) go.click();
        const wf = view.querySelector(".words-first"), res = view.querySelector(".lesson").dataset.step === "words" && !!wf && wf.dataset.word === wordsOf(p)[0].word;
        r.destroy();
        return res ? null : mode + ":" + p.id;
      }).filter(Boolean);
      storage.activate(a); config.setProfile(a, "simple_mode", true);
      const simpleOn = config.isSimple();
      const badSimple = opens("simple");
      config.setProfile(a, "simple_mode", undefined);
      storage.startGuest();
      state.settings.recognition = false;
      const badFull = opens("full");
      check("B-2a: every lesson 2–14 opens on its own Words First (first target word) after the scene card, in Simple mode and as Guest in Full mode " + JSON.stringify({ simpleOn, badSimple, badFull }),
        simpleOn && !badSimple.length && !badFull.length && !config.isSimple());

      // Lesson 3 (cafe-07, tea): Words First → exchanges heard with the English hidden, auto-revealed → whole dialogue → gist.
      const P = packs[2], pw = wordsOf(P), pl = P.dialogue.lines, pex = exchangesOf(pl);
      let run = runLesson(view, P, { steps: LESSON_LOOP, onExit() {} });
      view.querySelector("#scene-go").click();
      const flow = { first: view.querySelector(".lesson").dataset.step, screens: [] };
      for (let i = 0; i < pw.length; i++) {
        const wf = view.querySelector(".words-first");
        if (!wf) break;
        flow.screens.push(wf.dataset.word);
        (i === 0 ? view.querySelector("#wf-known") : view.querySelector("#sc-done")).click();
      }
      await wait(50);
      flow.wordAudio = played.some(src => /audio\/cafe-07-tea-drinks\/w-tea\.mp3/.test(src));
      const exs = [];
      for (let k = 0; k < pex.length; k++) {
        const lf = view.querySelector(".listen-first");
        const r = { phase: lf && lf.dataset.phase, hidden: !view.querySelector("#lesson-body .line, #lesson-body .tw"), manual: !!view.querySelector("#dx-reveal") };
        r.revealed = await until(() => view.querySelector(".listen-first").dataset.phase === "chunk-reveal");
        r.lines = [...view.querySelectorAll(".wline")].map(b => +b.dataset.i).join() === pex[k].join();
        r.tw = [...view.querySelectorAll(".wline .tw")].map(b => b.dataset.w);
        exs.push(r);
        view.querySelector("#dx-next").click();
      }
      const whole = { phase: view.querySelector(".listen-first").dataset.phase, hidden: !view.querySelector("#lesson-body .line") };
      whole.gist = await until(() => view.querySelector(".listen-first").dataset.phase === "gist");
      whole.q = (view.querySelector(".gist-q") || {}).textContent === P.dialogue.gist.question.vi;
      [...view.querySelectorAll(".gist-opt")].find(b => +b.dataset.k === P.dialogue.gist.answer).click();
      view.querySelector("#dlg-next").click();
      whole.after = view.querySelector(".lesson").dataset.step;
      run.destroy();
      const tw = new Set(exs.flatMap(r => r.tw)), inDlg = pw.filter(w => pl.some(l => inText(l.en, w.word))).map(w => w.word);
      check("B-2a lesson 3 (" + P.id + "): Words First (" + flow.screens.join(", ") + ") → " + pex.length + " exchanges heard with the English hidden, auto-revealed with the target words tappable → whole dialogue with the English hidden → gist → next step " + JSON.stringify({ flow, exs: exs.map(r => [r.phase, r.hidden, r.manual, r.revealed, r.lines, r.tw.join("+")]), whole, inDlg }),
        flow.first === "words" && flow.screens.join() === pw.map(w => w.word).join() && flow.wordAudio && pex.length > 1 &&
        exs.every(r => r.phase === "chunk-hear" && r.hidden && !r.manual && r.revealed && r.lines) && inDlg.length && inDlg.every(w => tw.has(w)) &&
        whole.phase === "hear" && whole.hidden && whole.gist && whole.q && whole.after === "chunks");

      // Say It: the pack's sound focus (-ed endings); finishing adds a word card per word; finish card → Study Script.
      let toScript = null;
      run = runLesson(view, P, { steps: ["speechCheck", "sos"], onExit() {}, onScript: id => { toScript = id; } });
      for (let i = 0; i < P.chunkPhrases.length; i++) view.querySelector("#sc-done").click();
      const sf = [];
      for (let i = 0; i < P.soundFocus.items.length; i++) {
        const box = view.querySelector(".sound-focus");
        sf.push(box ? [box.dataset.word, box.dataset.target, (box.querySelector(".sf-end b") || {}).textContent, box.querySelector(".sf-tip").textContent === P.soundFocus.tipVi] : null);
        view.querySelector("#sc-done").click();
      }
      const afterSf = view.querySelector(".lesson").dataset.step;
      view.querySelector("#sos-next").click();
      await wait(50);
      const known = new Set(state.packs[P.id].known || []);
      const cards = pw.map(w => ({ w: w.word, c: state.srs[srs.key(P.id, srs.wordCardId(w.word))] }));
      view.querySelector("#lesson-script").click();
      run.destroy();
      check("B-2a lesson 3 Say It: sound focus over " + P.soundFocus.items.join(", ") + " (ed-endings, each ending shown) then SOS; finishing adds a word card per target word (“Đã biết” in 3 days); the finish card opens the Study Script " + JSON.stringify({ sf, afterSf, known: [...known], due: cards.map(x => x.w + ":" + (x.c && x.c.due)), toScript }),
        sf.every((x, i) => x && x[0] === P.soundFocus.items[i] && x[1] === "ed-endings" && x[2] === P.soundFocus.endings[x[0]] && x[3]) && afterSf === "sos" &&
        known.has(pw[0].word) && cards.every(x => x.c && (known.has(x.w) ? x.c.due > today() : x.c.due === today())) && toScript === P.id);

      const page = renderStudyScript(view, P);
      const ss = { lines: view.querySelectorAll(".study-script .wline").length, list: [...view.querySelectorAll(".study-script .ss-word")].map(b => b.dataset.w).join(), play: !!view.querySelector("#ss-play"),
        lineTw: new Set([...view.querySelectorAll(".study-script .wline .tw")].map(b => b.dataset.w)) };
      page.destroy();
      check("B-2a lesson 3 Study Script: every dialogue line, all target words in the word list, dialogue words tappable, play-all",
        ss.lines === pl.length && ss.list === pw.map(w => w.word).join() && ss.play && inDlg.every(w => ss.lineTw.has(w)), JSON.stringify(ss));

      // Review: the lesson's word cards lead the session; pick-the-meaning cards hide the picture until answered.
      await renderReview(view, () => {});
      const plan = srs.dueKeys(20), rv = [];
      for (let n = 0; n < 40 && view.querySelector("#rv-box, .rv-word"); n++) {
        const wcard = view.querySelector(".rv-word");
        if (wcard) rv.push({ k: wcard.dataset.k, mode: wcard.dataset.mode, pic: !!wcard.querySelector(".wf-pic") });
        if (wcard && wcard.dataset.mode === "pick") view.querySelector(".rv-opt").click(); else view.querySelector("#sc-done").click();
        if (!view.querySelector("#rv-next")) break;
        view.querySelector("#rv-next").click();
      }
      const due = pw.length - known.size;
      check("B-2a lesson 3 word cards in Review: the " + due + " due word cards lead the session; picture shown on say cards, hidden on pick cards before the answer " + JSON.stringify({ plan: plan.slice(0, due + 1), rv: rv.map(x => [x.k.split("/")[1], x.mode, x.pic]) }),
        due > 0 && plan.slice(0, due).every(k => k.startsWith(P.id + "/w:")) && new Set(rv.map(x => x.k)).size === due &&
        rv.some(x => x.mode === "pick") && rv.every(x => x.pic === (x.mode === "say")));

      {
        // Sound focus matches exactly: "warm" must not pass a drill on the -ed of "warmed" (normal checks still stem).
        const { check: kc } = await import("../js/speech/keywords.js");
        const ex = { warmExact: kc(["warmed"], ["warm"], true).pass, warmedExact: kc(["warmed"], ["warmed"], true).pass,
          thankExact: kc(["thanks"], ["thank you"], true).pass, warmStem: kc(["warmed"], ["warm"]).pass };
        check("B-2a sound focus: exact match, “warm” / “thank” fail the -ed / -s drill, “warmed” passes; normal keyword checks still stem",
          !ex.warmExact && ex.warmedExact && !ex.thankExact && ex.warmStem, JSON.stringify(ex));
      }
      // A non-final sound focus (cafe-15, long ee / short i) uses its own retry and pass copy, not "Hold the ending".
      const ee = packs[11], sfc = { supported: !!SR, pack: ee.id };
      if (SR) {
        let said = "";
        SR.prototype.start = function () { setTimeout(() => { const res = [{ transcript: said }]; res.isFinal = true; this.onresult({ results: [res] }); this.onend(); }, 10); };
        state.settings.recognition = true;
        const mount = async (word, done) => {
          said = word;
          const body = document.createElement("div");
          soundFocus(body, { pack: ee, next() {}, sub() {}, setCleanup() {} });
          const box = body.querySelector(".sound-focus");
          body.querySelector("#sc-mic").click();
          await until(() => body.querySelector(done), 5000);
          return { word: box.dataset.word, target: box.dataset.target, noEnd: !box.querySelector(".sf-end"), text: (body.querySelector(done) || {}).textContent || "" };
        };
        sfc.miss = await mount("swit", ".feedback.try");
        // Every drilled word passes in turn (and none is a heteronym like "read" that word playback can't disambiguate).
        const passBox = document.createElement("div");
        sfc.ok = [];
        soundFocus(passBox, { pack: ee, next() {}, sub() {}, setCleanup() {} });
        for (const item of ee.soundFocus.items) {
          said = item;
          const w = (passBox.querySelector(".sound-focus") || {}).dataset.word;
          passBox.querySelector("#sc-mic").click();
          await until(() => passBox.querySelector("#sf-next"), 5000);
          sfc.ok.push({ item, w, text: (passBox.querySelector(".feedback.good") || {}).textContent || "" });
          passBox.querySelector("#sf-next").click();
        }
      }
      check("B-2a sound focus copy: a long-ee / short-i drill (" + ee.id + ") says “Long or short?” on a miss and “I can hear the vowel.” on a pass for every drilled word (no heteronyms), never “Hold the ending” " + (sfc.supported ? "" : "(skipped: no native recognition) ") + JSON.stringify(sfc),
        !sfc.supported || sfc.miss.word === "sweet" && sfc.miss.target === "ee-i" && sfc.miss.noEnd && /Long or short\? sweet\./.test(sfc.miss.text) && /Dài hay ngắn\? Thử lại nhé: sweet\./.test(sfc.miss.text) &&
          !/ending|âm cuối/i.test(sfc.miss.text) && sfc.ok.length === 3 && sfc.ok.every(x => x.w === x.item && /I can hear the vowel\./.test(x.text) && /Nghe rõ nguyên âm rồi!/.test(x.text)) &&
          !ee.soundFocus.items.some(w => ["read", "lead", "live", "wind", "tear", "close", "use"].includes(w)));
    } finally {
      if (SR) SR.prototype.start = realStart;
      state.settings.recognition = false;
      sheets.forEach(l => l.remove());
      proto.play = realPlay;
      if (synth) { synth.speak = realSpeak; if (voices) Object.defineProperty(synth, "getVoices", voices); else delete synth.getVoices; }
      tts.stop();
      view.innerHTML = ""; view.remove();
    }
  }

  // ---- B-2b: Café lessons 15+ carry their own words/soundFocus data and run the same beginner track; no heteronyms anywhere ----
  {
    const srs = await import("../js/srs.js");
    const config = await import("../js/admin-config.js");
    const { runLesson, LESSON_LOOP } = await import("../js/engine/lesson-engine.js");
    const { renderStudyScript, exchangesOf, wordsOf } = await import("../js/engine/steps/dialogue.js");
    const { gistFor } = await import("../js/engine/gist.js");
    const { renderReview } = await import("../js/ui/review.js");
    const tts = await import("../js/speech/tts.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
    const inText = (t, w) => new RegExp("(^|[^a-z])" + w + "(?![a-z])", "i").test(t);
    const proto = HTMLMediaElement.prototype, realPlay = proto.play;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, spoken = [];
    const voices = synth && Object.getOwnPropertyDescriptor(synth, "getVoices");
    proto.play = function () { setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    if (synth) { synth.speak = u => { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); }; synth.getVoices = () => [{ name: "Test voice", lang: "zz-ZZ", voiceURI: "test-zz", localService: true, default: true }]; }
    const view = Object.assign(document.createElement("div"), { id: "view" });
    document.body.appendChild(view);
    const idx = await (await fetch("packs/index.json")).json();
    const cafe = idx.packs.filter(id => id.startsWith("cafe-"));
    const all = await Promise.all(cafe.map(id => loadPack(id)));
    const B2B = cafe.slice(14), packs = all.slice(14);
    const man = await (await fetch("audio/manifest.json")).json();
    const HET = (await (await fetch("tools/heteronyms.json")).json()).words;
    const state = storage.state;
    try {
      const RANK = ["final-consonants", "s-endings", "ed-endings", "s-ed-endings", "final-clusters", "initial-clusters", "sh-ch-j", "final-l", "ee-i", "word-stress"];
      const shape = packs.map(p => ({ id: p.id, n: wordsOf(p).length, sf: p.soundFocus && p.soundFocus.target,
        ok: wordsOf(p).every(w => w.vi && w.picture && /[A-Z]/.test(w.stress) && w.stress.toLowerCase() === w.word.toLowerCase() && w.lineRef) }));
      const seen = new Map();
      all.forEach((p, i) => wordsOf(p).forEach(w => seen.set(w.word, (seen.get(w.word) || []).concat(i + 1))));
      const dup = [...seen].filter(([, v]) => v.length > 1);
      const ends = packs.flatMap(p => Object.entries(p.soundFocus.endings || {}).map(([w, e]) => p.id + ":" + w + "=" + e));
      check("B-2b: Café lessons 15–38 (" + B2B[0] + " … " + B2B.at(-1) + ") each carry 5–8 target words (vi, picture, stress, lineRef) and one sound focus; no word repeats an earlier lesson's; endings are plain letters " + JSON.stringify({ shape: shape.map(x => x.id + ":" + x.n + ":" + x.sf), dup, ends }),
        B2B.length === 24 && B2B[0] === "cafe-18-payment-problems" && B2B.at(-1) === "cafe-40-full-shift" && shape.every(x => x.n >= 5 && x.n <= 8 && RANK.includes(x.sf) && x.ok) && !dup.length && ends.every(x => /=[a-z]+$/.test(x)));

      // No heteronym (read, close, minute, …) is a target word or a sound-focus drill item unless the pack has recorded word audio for it.
      const het = all.flatMap(p => wordsOf(p).map(w => w.word).concat((p.soundFocus || {}).items || []).map(w => w.toLowerCase())
        .filter(w => HET.includes(w) && !((man.packs[p.id] || {}).lines || {})["w-" + w]).map(w => p.id + ":" + w));
      check("B-2b heteronyms: no target word or sound-focus drill item in any Café lesson is a heteronym without recorded audio (" + HET.length + " listed, incl. read/close/minute) " + JSON.stringify(het),
        HET.includes("read") && HET.includes("close") && !het.length && all.filter(p => wordsOf(p).length).length === cafe.length);

      // A capitalised name keeps its capital in the drill prompt (cafe-28 "Alex"); stress marks keep the word's own case.
      const { stressHTML } = await import("../js/engine/steps/dialogue.js");
      const { soundFocus } = await import("../js/engine/steps/speech-check.js");
      const html = w => { const d = document.createElement("div"); d.innerHTML = stressHTML(w); return [d.textContent, [...d.querySelectorAll("b.stress")].map(b => b.textContent).join()]; };
      const mp = all.find(p => p.id === "cafe-28-mobile-pickup"), sfBox = document.createElement("div"), shownSf = [];
      state.settings.recognition = false;
      soundFocus(sfBox, { pack: mp, next() {}, sub() {}, setCleanup() {} });
      for (let i = 0; i < mp.soundFocus.items.length; i++) {
        const wf = sfBox.querySelector(".sound-focus .wf-word");
        shownSf.push(wf ? wf.textContent : null);
        if (sfBox.querySelector("#sc-done")) sfBox.querySelector("#sc-done").click();
      }
      const caps = { sf: shownSf, alex: html({ word: "Alex", stress: "ALEX" }), sat: html({ word: "Saturday", stress: "SATurday" }), coffee: html({ word: "coffee", stress: "COFFee" }) };
      check("B-2b drill prompt keeps a name's capital: cafe-28 shows “Alex”, not “alex”; stress marks keep the word's case " + JSON.stringify(caps),
        mp.soundFocus.items.includes("Alex") && shownSf.includes("Alex") && !shownSf.includes("alex") && caps.alex.join("|") === "Alex|Alex" &&
        caps.sat.join("|") === "Saturday|Sat" && caps.coffee.join("|") === "coffee|coff");

      // Full-path recycling: every target word of lessons 1–14 meets the learner ≥10 times across all café lessons, counting only
      // lines every learner meets on a fresh profile's first pass (dialogue, chunks, the 4 listen-pick items any learner surely
      // gets, the partner's lines and replies in the role-play picked at the level that meets the word least); model answers
      // (behind Hint / a closed toggle) and phrasebook-only lines never count; a word counts only in its taught sense.
      const { nextRoleplay, turnsAt, setRpLevel } = await import("../js/engine/roleplay-level.js");
      const rawAll = await Promise.all(cafe.map(async id => (await fetch("packs/" + id + ".json")).json()));
      const SENSES = (await (await fetch("tools/recycling-senses.json")).json()).words;
      const enOf = p => { const pm = new Map((p.phrases || []).map(x => [String(x.id), x]));
        return r => r == null ? "" : typeof r === "object" ? (r.en || (pm.get(String(r.phrase)) || {}).en || "") : ((pm.get(String(r)) || {}).en || ""); };
      const firstRp = (p, lv) => { const rps = p.roleplays || []; return (lv >= 3 && rps.length > 1 ? rps.slice(1) : rps)[0] || null; };
      const rpLines = (p, lv) => { const en = enOf(p), r = firstRp(p, lv);
        return r ? r.turns.filter(t => !(t.offScript && t.offScript.fromLevel > lv))
          .flatMap(t => [en(lv >= 3 && t.natural && t.natural.en ? t.natural : t.other), en(t.reply)]).filter(Boolean) : []; };
      const practised = (p, w) => {
        const en = enOf(p);
        const nt = t => (SENSES[w] ? SENSES[w].exclude.reduce((s, e) => s.replace(new RegExp(e, "gi"), " "), t) : t)
          .match(new RegExp("(?<![A-Za-z])" + w + "(?![A-Za-z])", "gi"))?.length || 0;
        const n = r => nt(en(r));
        const lp = (p.listenPick || []).map(x => n(x.phrase)).sort((a, b) => a - b).slice(0, 4);
        return (p.dialogue ? p.dialogue.lines : []).reduce((a, l) => a + n(l), 0) + (p.chunks || []).reduce((a, c) => a + n(c), 0) +
          lp.reduce((a, b) => a + b, 0) + Math.min(...[1, 2, 3].map(lv => rpLines(p, lv).reduce((a, t) => a + nt(t), 0)));
      };
      const early = rawAll.slice(0, 14).flatMap(p => (p.words || []).map(w => w.word));
      const full = Object.fromEntries(early.map(w => [w, rawAll.reduce((a, p) => a + practised(p, w), 0)]));
      const shortWords = early.filter(w => full[w] < 10);
      const fx = await (await fetch("tests/fixtures/under-recycled.json")).json();
      const fxc = Object.fromEntries(["card", "cash"].map(w => [w, fx.packs.reduce((a, p) => a + practised(p, w), 0)]));
      const phrasebookOnly = fx.packs[1].phrases.find(x => x.id === "3");
      const withPhrasebook = fxc.cash + (phrasebookOnly.en.match(/cash/gi) || []).length;
      const two = { phrases: [{ id: "1", en: "Here is your receipt." }, { id: "2", en: "Thanks." }], dialogue: { lines: [] },
        roleplays: [{ id: "a", turns: [{ other: "2", you: ["1"] }] }, { id: "b", turns: [{ other: "2", you: ["2"] }] }] };
      check("B-2b full-path recycling: all " + early.length + " target words of lessons 1–14 reach ≥10 practised encounters across the " + cafe.length +
        " café lessons (min " + Math.min(...Object.values(full)) + "); the under-counted fixture fails (cash " + fxc.cash + " < 10, card " + fxc.card +
        "), its phrasebook-only line would wrongly lift cash to " + withPhrasebook + "; a turn only Supported/Standard play counts 0 " + JSON.stringify({ shortWords }),
        early.length === 107 && early.includes("closed") && !early.includes("close") && !shortWords.length && cafe.length === 38 &&
        fxc.cash === 9 && fxc.card === 10 && withPhrasebook === 10 && practised(two, "receipt") === 0 &&
        practised({ phrases: [{ id: "1", en: "Your receipt." }, { id: "2", en: "Receipt, please." }], roleplays: [{ id: "a", turns: [{ other: "2", you: ["1"], reply: { en: "No receipt." } }] }] }, "receipt") === 2 &&
        practised({ phrases: [], dialogue: { lines: [{ en: "See you at a quarter past eight." }, { en: "Here is a quarter." }] } }, "quarter") === 1);

      // The counted role-play lines are exactly what the engine plays on a fresh profile's first pass at every level:
      // each turn's partner line (Challenge: natural line) and reply, in a role-play run end to end (typed model answers).
      const rpPid = storage.createProfile({ name: "B2B-RP", avatar: null }); storage.activate(rpPid);
      storage.state.settings.recognition = false;
      const firstPass = [];
      for (const [k, p] of all.entries()) for (const lv of [1, 2, 3]) {
        delete storage.state.packs[p.id];
        if (!setRpLevel(p.id, lv)) { firstPass.push(p.id + "@" + lv + ":level"); continue; }
        const met = [], run = runLesson(view, p, { steps: ["roleplay"], onExit() {} });
        await until(() => view.querySelector("#rp-start")); view.querySelector("#rp-start").click();
        const rp = firstRp(rawAll[k], lv), tt = turnsAt(p.roleplays.find(r => r.id === rp.id), lv).map(x => x.tr);
        for (const tr of tt) {
          await until(() => view.querySelector("#sc-type"));
          met.push(view.querySelector(".bubble.other .line").textContent);
          view.querySelector("#sc-type").click();
          view.querySelector("#sc-input").value = tr.youPhrases.map(x => x.en).join(" ");
          view.querySelector("#sc-check").click();
          await until(() => view.querySelector("#sc-next")); view.querySelector("#sc-next").click();
          if (tr.reply) { await until(() => view.querySelector("#rp-cont")); met.push(view.querySelector(".bubble.other .line").textContent); view.querySelector("#rp-cont").click(); }
        }
        await until(() => view.querySelector(".rp-intro[data-outcome]"));
        const played = (storage.state.packs[p.id] || { roleplays: [] }).roleplays[0];
        if (played !== rp.id || JSON.stringify(met) !== JSON.stringify(rpLines(rawAll[k], lv)) || nextRoleplay(p, { roleplays: [], lessons: 0 }, lv).id !== rp.id)
          firstPass.push(p.id + "@" + lv + ":" + played + "/" + rp.id);
        run.destroy(); delete storage.state.packs[p.id]; setRpLevel(p.id, 1);
      }
      storage.deleteProfile(rpPid);
      check("B-2b recycling = first pass: in all " + all.length + " café lessons at Supported, Standard and Challenge, the role-play the engine plays on a fresh profile and the partner lines and replies it shows are exactly the counted ones " + JSON.stringify(firstPass),
        all.length === 38 && !firstPass.length);

      // Every lesson 15–38 opens on its own Words First, in Simple mode and as Guest in Full mode.
      const opens = mode => packs.map(p => {
        const r = runLesson(view, p, { steps: LESSON_LOOP, onExit() {} });
        const go = view.querySelector("#scene-go"); if (go) go.click();
        const wf = view.querySelector(".words-first"), res = view.querySelector(".lesson").dataset.step === "words" && !!wf && wf.dataset.word === wordsOf(p)[0].word;
        r.destroy();
        return res ? null : mode + ":" + p.id;
      }).filter(Boolean);
      storage.activate(a); config.setProfile(a, "simple_mode", true);
      const simpleOn = config.isSimple(), badSimple = opens("simple");
      config.setProfile(a, "simple_mode", undefined);
      storage.startGuest();
      state.settings.recognition = false;
      const badFull = opens("full");
      check("B-2b: every lesson 15–38 opens on its own Words First after the scene card, in Simple mode and as Guest in Full mode " + JSON.stringify({ badSimple, badFull }),
        simpleOn && !badSimple.length && !badFull.length && !config.isSimple());

      // Westos Pizza track (16 lessons): every westos-01..westos-16 opens on Words First in Simple mode and as Guest in Full mode.
      const westos = (await (await import("../js/content-loader.js")).loadAllPacks()).filter(p => /^westos-/.test(p.id));
      const opensW = mode => westos.map(p => {
        const r = runLesson(view, p, { steps: LESSON_LOOP, onExit() {} });
        const go = view.querySelector("#scene-go"); if (go) go.click();
        const wf = view.querySelector(".words-first"), res = view.querySelector(".lesson").dataset.step === "words" && !!wf && wf.dataset.word === wordsOf(p)[0].word;
        r.destroy();
        return res ? null : mode + ":" + p.id;
      }).filter(Boolean);
      storage.activate(a); config.setProfile(a, "simple_mode", true);
      const badWSimple = opensW("simple");
      config.setProfile(a, "simple_mode", undefined);
      storage.startGuest();
      state.settings.recognition = false;
      const badWFull = opensW("full");
      check("Westos Pizza track: all 16 lessons have words + soundFocus and open on Words First in Simple mode and as Guest in Full mode " + JSON.stringify({ count: westos.length, badWSimple, badWFull }),
        westos.length === 16 && westos.every(p => (p.words || []).length >= 5 && !!p.soundFocus) && !badWSimple.length && !badWFull.length);

      // Supermarket track (14 lessons): every market-01..market-14 opens on Words First in Simple mode and as Guest in Full mode.
      const market = (await (await import("../js/content-loader.js")).loadAllPacks()).filter(p => /^market-/.test(p.id));
      const opensM = mode => market.map(p => {
        const r = runLesson(view, p, { steps: LESSON_LOOP, onExit() {} });
        const go = view.querySelector("#scene-go"); if (go) go.click();
        const wf = view.querySelector(".words-first"), res = view.querySelector(".lesson").dataset.step === "words" && !!wf && wf.dataset.word === wordsOf(p)[0].word;
        r.destroy();
        return res ? null : mode + ":" + p.id;
      }).filter(Boolean);
      storage.activate(a); config.setProfile(a, "simple_mode", true);
      const badMSimple = opensM("simple");
      config.setProfile(a, "simple_mode", undefined);
      storage.startGuest();
      state.settings.recognition = false;
      const badMFull = opensM("full");
      check("Supermarket track: all 14 lessons have words + soundFocus and open on Words First in Simple mode and as Guest in Full mode " + JSON.stringify({ count: market.length, badMSimple, badMFull }),
        market.length === 14 && market.every(p => (p.words || []).length >= 6 && !!p.soundFocus) && !badMSimple.length && !badMFull.length);

      // Bakery track (14 lessons): every bakery-01..bakery-14 opens on Words First in Simple mode and as Guest in Full mode.
      const bakery = (await (await import("../js/content-loader.js")).loadAllPacks()).filter(p => /^bakery-/.test(p.id));
      const opensB = mode => bakery.map(p => {
        const r = runLesson(view, p, { steps: LESSON_LOOP, onExit() {} });
        const go = view.querySelector("#scene-go"); if (go) go.click();
        const wf = view.querySelector(".words-first"), res = view.querySelector(".lesson").dataset.step === "words" && !!wf && wf.dataset.word === wordsOf(p)[0].word;
        r.destroy();
        return res ? null : mode + ":" + p.id;
      }).filter(Boolean);
      storage.activate(a); config.setProfile(a, "simple_mode", true);
      const badBSimple = opensB("simple");
      config.setProfile(a, "simple_mode", undefined);
      storage.startGuest();
      state.settings.recognition = false;
      const badBFull = opensB("full");
      check("Bakery track: all 14 lessons have 6-8 words + soundFocus and open on Words First in Simple mode and as Guest in Full mode " + JSON.stringify({ count: bakery.length, badBSimple, badBFull }),
        bakery.length === 14 && bakery.every(p => (p.words || []).length >= 6 && (p.words || []).length <= 8 && !!p.soundFocus) && !badBSimple.length && !badBFull.length);
      // Lesson 15 (cafe-18): Words First (system TTS) → exchanges heard with the English hidden, auto-revealed → whole dialogue → gist → chunks.
      const P = packs[0], pw = wordsOf(P), pl = P.dialogue.lines, pex = exchangesOf(pl), g = gistFor(P);
      let run = runLesson(view, P, { steps: LESSON_LOOP, onExit() {} });
      view.querySelector("#scene-go").click();
      const flow = { first: view.querySelector(".lesson").dataset.step, screens: [] };
      for (let i = 0; i < pw.length; i++) {
        const wf = view.querySelector(".words-first");
        if (!wf) break;
        flow.screens.push(wf.dataset.word);
        (i === 0 ? view.querySelector("#wf-known") : view.querySelector("#sc-done")).click();
      }
      await wait(50);
      flow.tts = !synth || spoken.includes(pw[0].word);
      const exs = [];
      for (let k = 0; k < pex.length; k++) {
        const lf = view.querySelector(".listen-first");
        const r = { phase: lf && lf.dataset.phase, hidden: !view.querySelector("#lesson-body .line, #lesson-body .tw"), manual: !!view.querySelector("#dx-reveal") };
        r.revealed = await until(() => view.querySelector(".listen-first").dataset.phase === "chunk-reveal");
        r.lines = [...view.querySelectorAll(".wline")].map(b => +b.dataset.i).join() === pex[k].join();
        r.tw = [...view.querySelectorAll(".wline .tw")].map(b => b.dataset.w);
        exs.push(r);
        view.querySelector("#dx-next").click();
      }
      const whole = { phase: view.querySelector(".listen-first").dataset.phase, hidden: !view.querySelector("#lesson-body .line") };
      whole.gist = await until(() => view.querySelector(".listen-first").dataset.phase === "gist");
      whole.q = !!g && (view.querySelector(".gist-q") || {}).textContent === g.question.vi;
      [...view.querySelectorAll(".gist-opt")].find(b => +b.dataset.k === g.answer).click();
      view.querySelector("#dlg-next").click();
      whole.after = view.querySelector(".lesson").dataset.step;
      run.destroy();
      const tw = new Set(exs.flatMap(r => r.tw)), inDlg = pw.filter(w => pl.some(l => inText(l.en, w.word))).map(w => w.word);
      check("B-2b lesson 15 (" + P.id + "): Words First (" + flow.screens.join(", ") + ", system voice) → " + pex.length + " exchanges heard with the English hidden, auto-revealed with target words tappable → whole dialogue → gist → chunks " + JSON.stringify({ flow, exs: exs.map(r => [r.phase, r.hidden, r.revealed, r.lines]), whole }),
        flow.first === "words" && flow.screens.join() === pw.map(w => w.word).join() && flow.tts && pex.length > 1 &&
        exs.every(r => r.phase === "chunk-hear" && r.hidden && !r.manual && r.revealed && r.lines) && inDlg.length && inDlg.every(w => tw.has(w)) &&
        whole.phase === "hear" && whole.hidden && whole.gist && whole.q && whole.after === "chunks");

      // Say It ends on the pack's sound focus; finishing adds a word card per target word; Review leads with them.
      run = runLesson(view, P, { steps: ["speechCheck", "sos"], onExit() {}, onScript() {} });
      for (let i = 0; i < P.chunkPhrases.length; i++) view.querySelector("#sc-done").click();
      const sf = [];
      for (let i = 0; i < P.soundFocus.items.length; i++) {
        const box = view.querySelector(".sound-focus");
        sf.push(box ? [box.dataset.word, box.dataset.target, (box.querySelector(".sf-end b") || {}).textContent] : null);
        view.querySelector("#sc-done").click();
      }
      const afterSf = view.querySelector(".lesson").dataset.step;
      view.querySelector("#sos-next").click();
      await wait(50);
      run.destroy();
      const known = new Set(state.packs[P.id].known || []);
      const cards = pw.map(w => ({ w: w.word, c: state.srs[srs.key(P.id, srs.wordCardId(w.word))] }));
      const page = renderStudyScript(view, P);
      const ss = { lines: view.querySelectorAll(".study-script .wline").length, list: [...view.querySelectorAll(".study-script .ss-word")].map(b => b.dataset.w).join() };
      page.destroy();
      await renderReview(view, () => {});
      const plan = srs.dueKeys(20), due = pw.filter(w => !known.has(w.word)).length;
      view.innerHTML = "";
      check("B-2b lesson 15 Say It → sound focus (" + P.soundFocus.items.join(", ") + ") → SOS; finishing adds a card per target word and the " + due + " due word cards lead Review; Study Script lists every line and word " + JSON.stringify({ sf, afterSf, ss, plan: plan.slice(0, due + 1) }),
        sf.every((x, i) => x && x[0] === P.soundFocus.items[i] && x[1] === P.soundFocus.target && x[2] === P.soundFocus.endings[x[0]]) && afterSf === "sos" &&
        cards.every(x => x.c && (known.has(x.w) ? x.c.due > today() : x.c.due === today())) && due > 0 &&
        plan.slice(0, due).every(k => k.startsWith(P.id + "/w:")) && ss.lines === pl.length && ss.list === pw.map(w => w.word).join());

      // Real path, Lesson 16 (cafe-19): the whole lesson through the engine, then the Review screen. "I said it" on every word
      // → its never-reviewed word cards open the very next session inside the 20 cap, also behind overdue phrase cards;
      // "Đã biết" on every word → the words are marked known, their cards wait 3 days and today's session has none of them.
      const { addDays } = await import("../js/date.js");
      const L16 = packs[1], l16w = wordsOf(L16);
      const shown = el => el && !el.hidden && !el.closest("[hidden]") && !el.disabled;
      const fullLesson = async (pack, tapKnown) => {
        const steps = new Set(), wf = [], gst = gistFor(pack);
        const r = runLesson(view, pack, { steps: LESSON_LOOP, onExit() {}, onScript() {} });
        for (let n = 0; n < 900 && !view.querySelector("#lesson-script"); n++) {
          const lesson = view.querySelector(".lesson");
          if (lesson) steps.add(lesson.dataset.step);
          const words = view.querySelector(".words-first");
          const pick = words && view.querySelector(tapKnown ? "#wf-known" : "#sc-done");
          if (pick) { if (wf.at(-1) !== words.dataset.word) wf.push(words.dataset.word); pick.click(); await wait(15); continue; }
          if (words) { await wait(40); continue; }
          const gist = [...view.querySelectorAll(".gist-opt")].find(b => +b.dataset.k === gst.answer);
          const el = ["#scene-go", "#dx-next", "#dlg-next"].map(q => view.querySelector(q)).find(shown) ||
            (shown(gist) && !view.querySelector("#dlg-next") ? gist : null) ||
            ["#ch-next", "#lp-next"].map(q => view.querySelector(q)).find(shown) ||
            (!view.querySelector("#lp-next") ? [...view.querySelectorAll(".listen-pick .option, .option")].find(shown) : null) ||
            (!view.querySelector("#wo-next") ? [...view.querySelectorAll("[data-t]")].find(shown) : null) ||
            ["#wo-next", "#sh-skip", "#sc-done", "#sf-next", "#sh-next", "#rp-start", "#rp-cont", "#rp-next", "#sos-next"].map(q => view.querySelector(q)).find(shown);
          if (el) el.click();
          await wait(el ? 15 : 60);
        }
        const done = !!view.querySelector("#lesson-script");
        r.destroy();
        return { done, all: LESSON_LOOP.every(st => steps.has(st)) && steps.has("words"), wf: wf.join() };
      };
      // Walks the Review screen renderReview builds through to its summary; `served` = the cards it graded today (each
      // counted once, also when a missed card comes round again), `first` = the counter on its first card.
      const firstSession = async () => {
        const gradedToday = k => !!(state.srs[k] && state.srs[k].last && state.srs[k].last.d === today());
        const before = new Set(Object.keys(state.srs).filter(gradedToday));
        await renderReview(view, () => {});
        const plan = srs.dueKeys(20), keys = [];
        const first = +((((view.querySelector(".counter") || {}).textContent || "").match(/(\d+) left in this session/) || [])[1]);
        for (let n = 0; n < 80 && !view.querySelector("#rv-summary") && view.querySelector("#rv-box, .rv-word"); n++) {
          const wcard = view.querySelector(".rv-word");
          keys.push(wcard ? wcard.dataset.k : "phrase");
          if (wcard && wcard.dataset.mode === "pick") view.querySelector(".rv-opt").click();
          else view.querySelector("#sc-done").click();
          if (!(await until(() => view.querySelector("#rv-next"), 2000))) break;
          view.querySelector("#rv-next").click();
        }
        const end = view.querySelector("#rv-summary") && view.querySelector(".center-screen");
        const sum = end && view.querySelector("#rv-summary").cloneNode(true);
        if (sum) sum.querySelectorAll(".vi").forEach(x => x.remove());
        const summaryCount = sum ? (sum.textContent.match(/\d+/g) || []).reduce((a, x) => a + +x, 0) : -1; // remembered + back soon + back later
        const served = Object.keys(state.srs).filter(k => gradedToday(k) && !before.has(k));
        const res = { plan, keys, first, served, summary: !!end, summaryCount, endText: end ? end.textContent : "" };
        view.innerHTML = "";
        return res;
      };
      const l16Keys = l16w.map(w => srs.key(L16.id, srs.wordCardId(w.word)));
      const isL16Word = k => l16Keys.includes(k);

      storage.startGuest();
      state.settings.recognition = false;
      all.slice(0, 14).flatMap(p => p.phrases.map(ph => [p.id, ph.id])).slice(0, 30)
        .forEach(([pk, id], i) => srs.add(pk, id, { due: addDays(today(), -1 - (i % 5)) }));
      const said = { backlog: srs.dueCount(), lesson: await fullLesson(L16, false) };
      said.known = state.packs[L16.id].known || [];
      said.cards = l16Keys.map(k => state.srs[k] && { ...state.srs[k] });
      const s1 = await firstSession();
      said.plan = s1.plan.length; said.first = s1.keys.slice(0, l16w.length).map(k => k.split("/w:")[1] || k);
      said.screen = { counter: s1.first, served: s1.served.length, showings: s1.keys.length, summary: s1.summary, summaryCount: s1.summaryCount };
      check("B-2b real path, Lesson 16 (" + L16.id + ") with “I said it” on every word: fresh Guest with " + said.backlog + " overdue phrase cards → whole lesson through the engine → the very next Review session opens with the lesson's " + l16w.length + " never-reviewed word cards inside the 20 cap; the Review screen serves exactly 20 cards and reaches its summary, which counts those 20 " + JSON.stringify(Object.assign({}, said, { cards: undefined })),
        said.lesson.done && said.lesson.all && said.lesson.wf === l16w.map(w => w.word.toLowerCase()).join() && said.backlog >= 20 && !said.known.length &&
        said.cards.every(c => c && c.due === today() && !c.last && !c.reps) && said.plan === 20 &&
        s1.plan.slice(0, l16w.length).every(isL16Word) && s1.keys.slice(0, l16w.length).every(isL16Word) &&
        new Set(s1.keys.slice(0, l16w.length)).size === l16w.length &&
        s1.summary && s1.first === 20 && s1.served.length === 20 && s1.summaryCount === 20 && s1.served.every(k => s1.plan.includes(k)) && l16Keys.every(k => s1.served.includes(k)));

      storage.startGuest();
      state.settings.recognition = false;
      const knew = { lesson: await fullLesson(L16, true) };
      knew.known = state.packs[L16.id].known || [];
      knew.cards = l16Keys.map(k => state.srs[k] && { ...state.srs[k] });
      const s2 = await firstSession();
      knew.plan = s2.plan.length; knew.shown = s2.keys.length; knew.wordsShown = s2.keys.filter(isL16Word);
      knew.screen = { counter: s2.first, served: s2.served.length, summary: s2.summary, summaryCount: s2.summaryCount, wordsInSummary: l16w.filter(w => inText(s2.endText, w.word)).map(w => w.word) };
      check("B-2b real path, Lesson 16 (" + L16.id + ") with “Đã biết” on every word: whole lesson through the engine → every word is marked known, its card is never reviewed and due in 3 days (" + addDays(today(), 3) + "), and the next Review session, walked to its summary, serves none of them, and its summary counts only the cards it served and names none of the words " + JSON.stringify(Object.assign({}, knew, { cards: knew.cards.map(c => c && c.due) })),
        knew.lesson.done && knew.lesson.all && knew.lesson.wf === l16w.map(w => w.word.toLowerCase()).join() &&
        knew.known.slice().sort().join() === l16w.map(w => w.word.toLowerCase()).sort().join() &&
        knew.cards.every(c => c && c.due === addDays(today(), 3) && !c.last && !c.reps) &&
        knew.plan > 0 && knew.shown > 0 && !s2.plan.some(isL16Word) && !knew.wordsShown.length &&
        s2.summary && s2.first === knew.plan && s2.served.length === knew.plan && s2.summaryCount === knew.plan && !s2.served.some(isL16Word) &&
        !knew.screen.wordsInSummary.length && knew.cards.every((c, i) => !state.srs[l16Keys[i]].last));

      // QA v63 ordering defect: on a backlog profile the lesson just finished must lead Review, newest LESSON first. Word
      // cards created or seeded on one day all share `added`; sorting on it let older lessons' new words take the 8 slots.
      // Older lessons (Café 7, 8, 13a) were finished earlier the same day before lesson order was stored; Café 7 and 8 got
      // their word cards seeded already, Café 13a gets them when Review opens (after the lesson). Lesson 16 (later in the
      // curriculum) was finished earlier today too. Then Lesson 14 (cafe-17-food-orders), "I said it" on every word.
      const L17 = all.find(p => p.id === "cafe-17-food-orders"), l17w = wordsOf(L17);
      const l17Keys = l17w.map(w => srs.key(L17.id, srs.wordCardId(w.word))), isL17Word = k => l17Keys.includes(k);
      const older = ["cafe-07-tea-drinks", "cafe-08-food", "cafe-13a-first-week"].map(id => all.find(p => p.id === id));
      storage.startGuest();
      state.settings.recognition = false;
      all.slice(0, 14).flatMap(p => p.phrases.map(ph => [p.id, ph.id])).slice(0, 30)
        .forEach(([pk, id], i) => srs.add(pk, id, { due: addDays(today(), -1 - (i % 5)) }));
      older.forEach(p => { state.packs[p.id] = { lessons: 1, roleplays: [], last: today() }; });
      state.packs[L16.id] = { lessons: 1, roleplays: [], last: today(), seq: 1 };
      const seededBefore = srs.seedWords([older[0], older[1], L16]);
      const bl = { backlog: srs.dueCount(), seededBefore, lesson: await fullLesson(L17, false) };
      bl.known = state.packs[L17.id].known || [];
      bl.seq = state.packs[L17.id].seq;
      bl.cards = l17Keys.map(k => state.srs[k] && { ...state.srs[k] });
      const s3 = await firstSession();
      const freshOld = Object.entries(state.srs).filter(([k, c]) => srs.isWordCard(srs.splitKey(k)[1]) && !isL17Word(k) && !l16Keys.includes(k) && c.added === today());
      bl.seededOnOpen = wordsOf(older[2]).filter(w => state.srs[srs.key(older[2].id, srs.wordCardId(w.word))]).length;
      bl.sameDay = freshOld.length;
      bl.first = s3.keys.slice(0, l17w.length).map(k => k.split("/w:")[1] || k);
      bl.screen = { counter: s3.first, served: s3.served.length, summary: s3.summary, summaryCount: s3.summaryCount };
      check("Word-card order (QA v63): a backlog profile with older lessons' never-reviewed word cards added the same day (Café 7 and 8 seeded before, Café 13a seeded when Review opens, Lesson 16 finished earlier today) → whole Lesson 14 (" + L17.id + ") with “I said it” on every word → the very next Review session, through the Review screen, opens with its " + l17w.length + " word cards (newest lesson first, inside the 20 cap) " + JSON.stringify(Object.assign({}, bl, { cards: undefined })),
        bl.lesson.done && bl.lesson.all && bl.lesson.wf === l17w.map(w => w.word.toLowerCase()).join() && !bl.known.length && bl.seq === 2 &&
        bl.backlog >= 20 && bl.seededBefore > 0 && bl.seededOnOpen > 0 && bl.sameDay >= 8 &&
        bl.cards.every(c => c && c.due === today() && c.added === today() && !c.reps) &&
        s3.plan.length === 20 && s3.plan.slice(0, l17w.length).every(isL17Word) && s3.keys.slice(0, l17w.length).every(isL17Word) &&
        new Set(s3.keys.slice(0, l17w.length)).size === l17w.length &&
        s3.summary && s3.first === 20 && s3.served.length === 20 && s3.summaryCount === 20 && l17Keys.every(k => s3.served.includes(k)));

      // Ties: lessons finished the same day with no stored order lead by curriculum position (later lesson first), whatever
      // order their cards were seeded in; a stored completion order beats the curriculum position.
      storage.startGuest();
      state.settings.recognition = false;
      older.forEach(p => { state.packs[p.id] = { lessons: 1, roleplays: [], last: today() }; });
      srs.seedWords(older.slice(0, 2)); // Café 13a's cards are seeded by the Review screen itself, last
      const s4 = await firstSession(), tieScreen = s4.keys.slice(0, srs.WORD_SLOTS).map(k => k.split("/w:")[0]);
      check("Word-card order ties through the Review screen: same-day lessons without a stored order (Café 7, 8 seeded first, Café 13a seeded when Review opens) → the screen opens with the later lesson's (" + older[2].id + ") word cards " + JSON.stringify(tieScreen),
        wordsOf(older[2]).length >= srs.WORD_SLOTS && tieScreen.length === srs.WORD_SLOTS && tieScreen.every(id => id === older[2].id) && s4.served.length === 20);
      storage.startGuest();
      older.forEach(p => { state.packs[p.id] = { lessons: 1, roleplays: [], last: today() }; });
      srs.seedWords(older);
      const pos = k => cafe.indexOf(srs.splitKey(k)[0]);
      const tie = srs.dueKeys(20, cafe).filter(k => srs.isWordCard(srs.splitKey(k)[1])).slice(0, srs.WORD_SLOTS);
      state.packs[older[0].id].seq = srs.nextLessonSeq ? srs.nextLessonSeq() : 1; // guarded: the same test runs on main for the mutation check
      const redo = srs.dueKeys(20, cafe).slice(0, Math.min(srs.WORD_SLOTS, wordsOf(older[0]).length));
      check("Word-card order ties: same-day lessons without a stored order lead later-curriculum first (" + tie.map(k => cafe.indexOf(srs.splitKey(k)[0]) + 1).join() + "); a lesson finished later in the order (" + older[0].id + ") leads " + JSON.stringify(redo),
        tie.length === srs.WORD_SLOTS && srs.splitKey(tie[0])[0] === older[2].id && tie.every((k, i) => !i || pos(tie[i - 1]) >= pos(k)) &&
        redo.length > 0 && redo.every(k => srs.splitKey(k)[0] === older[0].id));
      // Replay: Lesson 14 finished with "I said it" (word cards due today, never reviewed), then replayed with "Đã biết" on
      // every word. The replay makes it the newest lesson, but its cards already exist: they must move to 3 days out, not
      // lead today's Review. Café 8 and 13a were finished earlier the same day, their word cards seeded.
      storage.startGuest();
      state.settings.recognition = false;
      older.slice(1).forEach(p => { state.packs[p.id] = { lessons: 1, roleplays: [], last: today() }; });
      srs.seedWords(older.slice(1));
      const rp = { first: await fullLesson(L17, false) };
      rp.afterFirst = l17Keys.map(k => state.srs[k] && state.srs[k].due);
      rp.replay = await fullLesson(L17, true);
      rp.known = state.packs[L17.id].known || [];
      rp.lessons = state.packs[L17.id].lessons;
      rp.cards = l17Keys.map(k => state.srs[k] && { due: state.srs[k].due, last: state.srs[k].last, reps: state.srs[k].reps });
      const plan5 = srs.dueKeys(20, cafe), s5 = await firstSession();
      rp.firstWords = s5.keys.slice(0, srs.WORD_SLOTS).map(k => k === "phrase" ? k : srs.splitKey(k)[0]);
      check("Word-card order on a replay (real path): Lesson 14 (" + L17.id + ") with “I said it” (word cards due today) → the same lesson replayed with “Đã biết” on every word → its word cards are marked known and due in 3 days (" + addDays(today(), 3) + "), absent from the next Review session, and do not lead it (Café 8 / 13a words do) " + JSON.stringify(Object.assign({}, rp, { cards: rp.cards.map(c => c && c.due) })),
        rp.first.done && rp.replay.done && rp.lessons === 2 && rp.afterFirst.every(d => d === today()) &&
        rp.replay.wf === l17w.map(w => w.word.toLowerCase()).join() && rp.known.slice().sort().join() === l17w.map(w => w.word.toLowerCase()).sort().join() &&
        rp.cards.every(c => c && c.due === addDays(today(), 3) && !c.last && !c.reps) &&
        !plan5.some(isL17Word) && !s5.plan.some(isL17Word) && !s5.keys.some(isL17Word) && !s5.served.some(isL17Word) && s5.summary &&
        rp.firstWords.length === srs.WORD_SLOTS && rp.firstWords.every(id => id === older[1].id || id === older[2].id));
    } finally {
      state.settings.recognition = false;
      proto.play = realPlay;
      if (synth) { synth.speak = realSpeak; if (voices) Object.defineProperty(synth, "getVoices", voices); else delete synth.getVoices; }
      tts.stop();
      view.innerHTML = ""; view.remove();
    }
  }

  // ---- P0-2: Review infers the result from performance (no self-grading); confirmation-return rule; pin; migration ----
  {
    const srs = await import("../js/srs.js");
    const { inferGrade } = await import("../js/srs.js");
    const { renderReview, firstWeekOver } = await import("../js/ui/review.js");
    const config = await import("../js/admin-config.js");
    const { addDays } = await import("../js/date.js");
    const G = srs.GRADES, day0 = today(), state = storage.state;
    const S = o => Object.assign({ pass: false, partial: false, typed: false, self: false, matched: [], missing: [] }, o);

    // Mapping table: signal -> internal grade (the learner never sees it).
    const map = {
      firstSpoken: inferGrade({ attempts: [S({ pass: true })] }), firstTyped: inferGrade({ attempts: [S({ pass: true, typed: true })] }),
      secondTry: inferGrade({ attempts: [S({ partial: true }), S({ pass: true })] }), thirdTry: inferGrade({ attempts: [S({}), S({ typed: true }), S({ pass: true, typed: true })] }),
      hint: inferGrade({ attempts: [S({ pass: true })], hint: true }), self: inferGrade({ attempts: [S({ self: true, pass: true })] }),
      selfAfterMiss: inferGrade({ attempts: [S({}), S({ self: true, pass: true })] }), partialOnly: inferGrade({ attempts: [S({ partial: true })] }),
      typedMiss: inferGrade({ attempts: [S({ typed: true })] }),
      assisted: inferGrade({ attempts: [S({ typed: true }), S({ pass: true, typed: true, assisted: true })] }),
    };
    const want = { firstSpoken: G.easy, firstTyped: G.good, secondTry: G.good, thirdTry: G.again, hint: G.again, self: G.good, selfAfterMiss: G.again, partialOnly: G.again, typedMiss: G.again, assisted: G.again };
    const mapBad = Object.keys(want).filter(k => map[k].q !== want[k]);
    check("review inference: signal → grade mapping (first-try spoken = easy, typed/second try/self-pass = good, hint/3+ tries/self after a miss/not yet = again); a self-pass is recorded as self and never easy",
      !mapBad.length && map.self.how === "self" && map.selfAfterMiss.how === "self" && map.firstTyped.how === "typed" && map.firstSpoken.firstTry && !map.secondTry.firstTry, JSON.stringify({ mapBad, map }));

    // Confirmation-return rule, both directions.
    const fresh = () => ({ ef: 2.5, reps: 0, int: 0, due: day0, added: day0 });
    const easy = map.firstSpoken, weak = map.hint, ok = map.firstTyped;
    const u1 = srs.scheduleInferred(fresh(), easy, day0), u2 = srs.scheduleInferred(u1, easy, u1.due);
    const mature = { ef: 2.5, reps: 4, int: 20, due: day0, added: "2026-01-01" };
    const m1 = srs.scheduleInferred(mature, easy, day0), m2 = srs.scheduleInferred(m1, easy, m1.due);
    const d1 = srs.scheduleInferred(mature, weak, day0), d2 = srs.scheduleInferred(d1, weak, d1.due), d2ok = srs.scheduleInferred(d1, ok, d1.due);
    const sm = q => srs.nextState(mature, q, day0);
    const cap = {
      upFirst: [u1.int, u1.pend], upConfirmed: [u2.int, u2.pend], matureUp: [m1.int, sm(G.easy).int, sm(G.good).int], matureUpConfirmed: m2.int,
      downFirst: [d1.reps, d1.int, d1.ef, d1.pend], downFull: [sm(G.again).reps, sm(G.again).int], downConfirmed: [d2.reps, d2.int, d2.pend], downThenGood: [d2ok.reps, d2ok.int, d2ok.pend],
    };
    check("review inference: confirmation-return rule caps a jump in both directions (one rung per review; the full jump only on a confirming result at the next review) " + JSON.stringify(cap),
      u1.int === 1 && u1.pend === "up" && u2.int === srs.nextState(u1, G.easy, u1.due).int && u2.int === 6 && !u2.pend &&
      m1.int === sm(G.good).int && m1.int < sm(G.easy).int && m2.int === srs.nextState(m1, G.easy, m1.due).int && m2.int > srs.nextState(m1, G.good, m1.due).int &&
      d1.reps === 3 && d1.int === 8 && d1.int > 0 && d1.ef === 2.5 && d1.pend === "down" && d1.due === addDays(day0, 8) &&
      d2.reps === 0 && d2.int === 0 && d2.due === d1.due && !d2.pend && d2ok.reps === 4 && !d2ok.pend && mature.int === 20 && !mature.pend);

    // Two scripted learner profiles, identical review sets, driven through the real Review screen.
    const proto = HTMLMediaElement.prototype, realPlay = proto.play;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    proto.play = function () { return Promise.resolve(); };
    if (synth) synth.speak = () => {};
    const view = document.createElement("div"); document.body.appendChild(view);
    const appCss = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "../css/app.css" });
    await new Promise(r => { appCss.onload = appCss.onerror = r; document.head.appendChild(appCss); });
    const ids = ["1", "2", "3", "4", "5", "6"];
    const seen = { gradeUi: [], primaries: [], nextLabels: [], pins: 0 };
    const scan = () => {
      const t = view.textContent;
      if (view.querySelector("#g-again,#g-good,#g-easy,.grades") || /How was it|Bạn nói thế nào|Chưa nhớ/.test(t) || /\bAgain\b|\bEasy\b/.test(t)) seen.gradeUi.push(t.slice(0, 80));
    };
    const typeIt = text => {
      if (view.querySelector("#sc-self")) view.querySelector("#sc-self").click();
      view.querySelector("#sc-type").click();
      view.querySelector("#sc-input").value = text;
      view.querySelector("#sc-check").click();
    };
    // policy(cardIndex, round) -> "typed" | "hint" | "miss" | "retry" | "self"
    async function runProfile(policy, rounds) {
      storage.startGuest();
      state.settings.recognition = false; // forced self-check / type: no microphone needed
      for (const id of ids) srs.add("cafe-counter", id);
      const ints = ids.map(() => []), summaries = [], retryQ = [];
      let reshows = 0, maxShown = 0;
      for (let round = 0; round < rounds; round++) {
        for (const id of ids) state.srs[srs.key("cafe-counter", id)].due = today(); // the next review date has arrived
        await renderReview(view, () => {});
        const shown = {};
        for (let n = 0; n < 60 && !view.querySelector("#rv-summary"); n++) {
          scan();
          const model = view.querySelector("#rv-box").dataset.model;
          const cardId = ids.find(x => state.srs[srs.key("cafe-counter", x)] && view.querySelector(".prompt-vi").textContent === (window.__ccPack.phraseMap[x].vi));
          if (shown[cardId]) reshows++;
          const how = shown[cardId] ? (round === 0 ? "hint" : "typed") : policy(ids.indexOf(cardId), round); // round 0: she still needs the hint when it comes round again
          shown[cardId] = (shown[cardId] || 0) + 1;
          maxShown = Math.max(maxShown, shown[cardId]);
          if (how === "hint") { view.querySelector("#rv-hint").click(); typeIt(model); }
          else if (how === "typed") typeIt(model);
          else if (how === "self") { view.querySelector("#sc-done").click(); }
          else if (how === "miss" || how === "retry") {
            typeIt("hello there");
            scan();
            if (how === "retry") { view.querySelector("#sc-type").click(); view.querySelector("#sc-input").value = model; view.querySelector("#sc-check").click(); }
            else view.querySelector("#sc-next").click();
          }
          scan();
          seen.primaries.push(view.querySelectorAll(".btn.primary").length);
          seen.nextLabels.push(view.querySelector("#rv-next") ? view.querySelector("#rv-next").textContent : "");
          if (view.querySelector("#rv-pin")) seen.pins++;
          view.querySelector("#rv-next").click();
          if (how === "retry") retryQ.push(state.srs[srs.key("cafe-counter", cardId)].last.q);
        }
        const sum = view.querySelector("#rv-summary");
        summaries.push(sum ? sum.textContent : "");
        ids.forEach((id, j) => ints[j].push(state.srs[srs.key("cafe-counter", id)].int));
      }
      return { ints, summaries, reshows, retryQ, maxShown, hows: ids.map(id => state.srs[srs.key("cafe-counter", id)].last.how) };
    }
    window.__ccPack = await loadPack("cafe-counter");
    try {
      const strong = await runProfile(() => "typed", 4);
      const weakP = await runProfile((i, r) => ["hint", "miss", "retry", "self", "hint", "miss"][(i + r) % 6], 4);
      const fin = p => p.ints.map(x => x[x.length - 1]);
      const diverge = fin(strong).every((v, j) => v > fin(weakP)[j]);
      check("review inference: two learner profiles on identical review sets diverge (strong performer's intervals grow, struggling performer's stay short) " +
        JSON.stringify({ strong: strong.ints, struggling: weakP.ints, strongSummary: strong.summaries[0], strugglingSummary: weakP.summaries[0] }),
        diverge && strong.ints.every(x => x[3] > x[0]) && weakP.ints.every(x => Math.max(...x) <= 3) &&
        /Today you remembered 6 lines well\./.test(strong.summaries[0]) && /Hôm nay bạn nhớ tốt 6 câu\./.test(strong.summaries[0]) &&
        /\d+ câu sẽ quay lại sớm/.test(weakP.summaries[0]) && !/%/.test(strong.summaries.concat(weakP.summaries).join("")));
      check("review: no self-grading UI anywhere in the Review flow; the reveal has one primary action (Next / Tiếp); no pin in the first week " + JSON.stringify({ gradeUi: seen.gradeUi.slice(0, 3), primaries: [...new Set(seen.primaries)], label: seen.nextLabels[0], pins: seen.pins }),
        !seen.gradeUi.length && seen.primaries.every(n => n === 1) && seen.nextLabels.every(l => /Next.*Tiếp/.test(l)) && seen.pins === 0 && seen.primaries.length >= 48);
      check("review: a line still due today after a miss (pinned or not) comes round once more in the same session, never endlessly; a retry after the model line was shown counts as a miss " +
        JSON.stringify({ strongReshows: strong.reshows, strugglingReshows: weakP.reshows, maxShown: weakP.maxShown, retryQ: weakP.retryQ }),
        strong.reshows === 0 && weakP.reshows > 0 && weakP.maxShown <= 2 && weakP.retryQ.length > 0 && weakP.retryQ.every(q => q === G.again));

      // Pin: full mode after the first week only; never in Simple mode; it is not a grade.
      storage.startGuest();
      state.settings.recognition = false;
      state.days[addDays(today(), -10)] = { sec: 60 };
      srs.add("cafe-counter", "1"); srs.add("cafe-counter", "2");
      Object.assign(state.srs["cafe-counter/1"], { ef: 2.5, reps: 3, int: 10, due: today() });
      Object.assign(state.srs["cafe-counter/2"], { ef: 2.5, reps: 3, int: 10, due: today() });
      const expect = srs.scheduleInferred(state.srs["cafe-counter/1"], map.firstTyped, today());
      await renderReview(view, () => {});
      const pinCard = () => ids.find(x => view.querySelector(".prompt-vi").textContent === window.__ccPack.phraseMap[x].vi);
      const firstId = pinCard();
      typeIt(view.querySelector("#rv-box").dataset.model);
      const pinFull = view.querySelector("#rv-pin");
      const pinTap = pinFull ? pinFull.getBoundingClientRect().height : 0;
      if (pinFull) pinFull.click();
      view.querySelector("#rv-next").click();
      const pc = state.srs["cafe-counter/" + firstId];
      const pinOk = pc.due === addDays(today(), 1) && pc.int === expect.int && pc.ef === expect.ef && pc.reps === expect.reps && pc.last.q === G.good && !pc.pend;
      const fullWeek = firstWeekOver();
      storage.activate(b);
      config.setProfile(b, "simple_mode", true); storage.save();
      state.days[addDays(today(), -10)] = { sec: 60 };
      srs.add("cafe-counter", "3");
      await renderReview(view, () => {});
      view.querySelector("#rv-phrases").click();
      scan();
      typeIt(view.querySelector("#rv-box").dataset.model);
      scan();
      const pinSimple = !!view.querySelector("#rv-pin"), simpleNext = view.querySelectorAll(".btn.primary").length === 1 && !!view.querySelector("#rv-next");
      view.querySelector("#rv-next").click();
      srs.remove("cafe-counter", "3"); delete state.days[addDays(today(), -10)];
      config.setProfile(b, "simple_mode", undefined); storage.save();
      check("review pin: shown in full mode after the first week (≥56px), absent in Simple mode; tapping it only brings the line back tomorrow (interval, ease, reps and inferred result unchanged) " +
        JSON.stringify({ fullWeek, pinFull: !!pinFull, pinTap, pinOk, pinSimple, simpleNext }),
        fullWeek && !!pinFull && pinTap >= 56 && pinOk && !pinSimple && simpleNext && !seen.gradeUi.length);

      // Numbers: a keyword pass with the wrong number is a miss in Review ("three days" for "two days").
      {
        const { numbersIn, numbersMatch } = await import("../js/srs.js");
        const { check: kwCheck, keywordsFor } = await import("../js/speech/keywords.js");
        const doc = await loadPack("doctor");
        const d5 = doc.phraseMap.d5;
        const T = (target, heard, extra) => inferGrade({ target, attempts: [S(Object.assign({ pass: true, typed: true, heard }, extra))] });
        const nums = {
          words: numbersIn("That's four seventy-five."), digits: numbersIn("$4.75"), which: numbersIn("Sorry, which one?"),
          threeForTwo: T(d5.en, "It started three days ago").q, twoWord: T(d5.en, "It started two days ago").q, twoDigit: T(d5.en, "It started 2 days ago").q,
          noNumber: T(d5.en, "It started days ago").q, sixForFive: T("That's five dollars, please.", "That's six dollars, please.").q,
          fiveDigit: T("That's five dollars, please.", "That's $5, please.").q, price: T("That's four seventy-five.", "That's 4.75").q,
          priceWrong: T("That's four seventy-five.", "That's four sixty-five").q, whichQ: T("Sorry, which one?", "Sorry, which one?").q,
          spokenAlt: inferGrade({ target: d5.en, attempts: [S({ pass: true, heard: "it started to days ago", transcripts: ["it started to days ago", "it started two days ago"] })] }).q,
          why: T(d5.en, "It started three days ago").why, kwPasses: kwCheck(keywordsFor([d5]), ["It started three days ago"]).pass,
          noTarget: numbersMatch("Hello there", ["Hi"]),
        };
        storage.startGuest();
        state.settings.recognition = false;
        srs.add("doctor", "d5");
        Object.assign(state.srs["doctor/d5"], { ef: 2.5, reps: 2, int: 3, due: today() });
        await renderReview(view, () => {});
        typeIt("It started three days ago");
        if (view.querySelector("#sc-next")) view.querySelector("#sc-next").click();
        const wrongMsg = /Check the number/.test(view.textContent);
        view.querySelector("#rv-next").click();
        const wrong = state.srs["doctor/d5"];
        nums.ui = { q: wrong.last.q, int: wrong.int, wrongMsg };
        storage.startGuest();
        state.settings.recognition = false;
        srs.add("doctor", "d5");
        Object.assign(state.srs["doctor/d5"], { ef: 2.5, reps: 2, int: 3, due: today() });
        await renderReview(view, () => {});
        typeIt("It started two days ago");
        view.querySelector("#rv-next").click();
        nums.uiRight = { q: state.srs["doctor/d5"].last.q, int: state.srs["doctor/d5"].int };
        check("review numbers: a keyword pass with the wrong number counts as a miss (two vs three days, five vs six dollars, 4.75 vs 4.65); the same number in words or digits counts " + JSON.stringify(nums),
          JSON.stringify(nums.words) === '["4","75"]' && JSON.stringify(nums.digits) === '["4","75"]' && Array.isArray(nums.which) && !nums.which.length && nums.kwPasses &&
          nums.threeForTwo === G.again && nums.why === "wrong-number" && nums.twoWord === G.good && nums.twoDigit === G.good && nums.noNumber === G.again &&
          nums.sixForFive === G.again && nums.fiveDigit === G.good && nums.price === G.good && nums.priceWrong === G.again && nums.whichQ === G.good &&
          nums.spokenAlt === G.easy && nums.noTarget && nums.ui.q === G.again && nums.ui.int < 3 && nums.ui.wrongMsg && nums.uiRight.q === G.good && nums.uiRight.int > 3);
      }

      // Numbers said another way still count: phone digits one by one, times ("half past three"), ordinals ("March fourth"),
      // "two hundred and ten". Every number-bearing keyword alternative in every pack, put into its line, passes the check.
      {
        const { numbersMatch } = await import("../js/srs.js");
        const { normalize } = await import("../js/speech/keywords.js");
        const ok = (t, a) => numbersMatch(t, [a]);
        const phone = "My phone number is 306-555-0142.", birth = "My date of birth is March 4, 1988.";
        const cases = {
          phoneDigits: ok(phone, "my phone number is 3065550142"), phoneWords: ok(phone, "my phone number is three zero six five five five zero one four two"),
          phoneOh: ok(phone, "my phone number is three oh six five five five oh one four two"), phoneGroups: ok(phone, "my phone number is 306 555 0142"),
          phoneWrong: !ok(phone, "my phone number is 306 555 0143"), phoneWrongWords: !ok(phone, "my phone number is three oh six five five five oh one four three"),
          halfPast: ok("The meeting is on Thursday at 3:30.", "the meeting is on thursday at half past three"),
          quarterPast: ok("So, Wednesday at 9:15. Is that right?", "so wednesday at a quarter past nine is that right"),
          nineFifteen: ok("So, Wednesday at 9:15. Is that right?", "wednesday at nine fifteen"), compact: ok("So, Wednesday at 9:15. Is that right?", "wednesday at 915"),
          quarterTo: ok("See you at 8:45.", "see you at quarter to nine"), oclock: ok("Come at 3:00.", "come at three o'clock"),
          halfWrong: !ok("The meeting is on Thursday at 3:30.", "the meeting is on thursday at half past four"),
          fourth: ok(birth, "my date of birth is march fourth 1988"), fourthOf: ok(birth, "my birthday is the fourth of march nineteen eighty eight"),
          fourthTh: ok(birth, "my date of birth is march 4th 1988"), fifthWrong: !ok(birth, "my date of birth is march fifth 1988"),
          firstMonth: ok("It's on May 1.", "it's on may first"), firstNotNumber: ok("Is this your first visit?", "is this your first visit"),
          cash: ok("I counted the cash. It's two hundred and ten dollars.", "i counted the cash it's 210 dollars"),
          cashWords: ok("I counted the cash. It's two hundred and ten dollars.", "it's two hundred ten dollars"),
          cashWrong: !ok("I counted the cash. It's two hundred and ten dollars.", "it's two hundred and twenty dollars"),
          twelveForTwo: !ok("It started two days ago.", "it started twelve days ago"),
          sixthGrade: !ok("My son has a cold. He is six.", "my son has a cold he is in sixth grade"), sixthDigit: !ok("My son has a cold. He is six.", "my son has a cold he's in 6th grade"),
          fifthDayOf: ok("My birthday is May 5.", "my birthday is the fifth day of may"), fifthDayDigit: ok("My birthday is May 5.", "my birthday is the 5th day of may"),
          sixthGradeSeptember: !ok("My son has a cold. He is six.", "my son has a cold he starts sixth grade this september"),
          fifthOfMay: ok("My birthday is May 5.", "my birthday is the fifth of may"), mayFifth: ok("My birthday is May 5.", "my birthday is may the fifth"),
          fifthMay: ok("My date of birth is May 5, 1990.", "my date of birth is 5th may 1990"), fifthMayWords: ok("My date of birth is May 5, 1990.", "my date of birth is fifth may nineteen ninety"),
          juneForMay: !ok("My date of birth is May fifth, 1990.", "my date of birth is 5th june 1990"), mayFirst: ok("My date of birth is May fifth, 1990.", "my date of birth is 5 may 1990"),
          mayVerb: ok("May I have a coffee, please?", "can i have a coffee please"), aprilForMarch: !ok(birth, "my date of birth is april 4 1988"),
          isoDate: ok("My date of birth is May fifth, 1990.", "my date of birth is 1990-05-05"), slashDate: ok("My date of birth is May fifth, 1990.", "my date of birth is 05/05/1990"),
          isoWrong: !ok("My date of birth is May fifth, 1990.", "my date of birth is 1990-06-05"), isoBirth: ok(birth, "my date of birth is 1988-03-04"),
          isoHour: !ok("My date of birth is May fifth, 1990.", "my date of birth is 1990-06-05 at 5 am"), usDate: ok(birth, "my date of birth is 03/04/1988"),
          spacedDate: ok("My date of birth is May fifth, 1990.", "my date of birth is 05 / 05 / 1990"), spacedWrong: !ok("My date of birth is May fifth, 1990.", "my date of birth is 05 / 06 / 1990"),
          newOne: ok("I can make you a new one.", "i can make you a new latte"), aMoment: ok("One moment, please.", "just a moment please"),
          aMuffin: ok("Two large lattes and one muffin. Is that right?", "two large lattes and a muffin is that right"), aLatte: ok("One medium latte with oat milk?", "a medium latte with oat milk"),
          twoSteps: !ok("One step at a time.", "two steps at a time"), nineOneOne: ok("Please make a nine-one-one call.", "please make a 911 call") && ok("Please make a nine-one-one call.", "please make a nine one one call"),
          twoForOne: !ok("One medium latte with oat milk?", "two medium lattes with oat milk"),
          sixthDayWrong: !ok("My birthday is May 5.", "my birthday is the sixth day of may"),
          ageSix: ok("My son has a cold. He is six.", "my son has a cold he is 6"), theFourthOf: ok(birth, "my date of birth is the 4th of march 1988"),
          doorCode: ok("The door code is four, two, one, seven.", "the door code is 4217 for apartment 4"),
          doorWords: ok("The door code is four, two, one, seven.", "the door code is four two one seven"),
          doorWrong: !ok("The door code is four, two, one, seven.", "the door code is 4218 for apartment 4"),
        };
        const idx2 = await loadIndex();
        const fails = [];
        let tried = 0;
        const has = (hay, n) => new RegExp("(^| )" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)").test(hay);
        for (const id of idx2.packs) {
          const pk = await loadPack(id);
          for (const p of pk.phrases) {
            const en = normalize(p.en);
            for (const g of p.keywords || []) {
              if (!Array.isArray(g)) continue;
              const alts = g.map(normalize).filter(x => /\d|zero|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred|half|quarter|fourth/.test(x));
              const base = alts.find(x => has(en, x));
              if (!base) continue;
              for (const alt of alts) {
                tried++;
                const said = en.replace(new RegExp("(^| )" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "( |$)"), "$1" + alt + "$2");
                if (!ok(p.en, said)) fails.push(id + "/" + p.id + ": " + said);
              }
            }
          }
        }
        // Keyword alternatives that are only part of the number (kept so a cut-off recognition still matches the key words)
        // do not say the number: they stay misses in Review. "nine one one" still counts for 911.
        const partial = ["cafe-counter/22: that comes to six twenty", "cafe-09-cash/11: that's four seventy", "doctor/d12: it's an emergency please call nine"];
        cases.nineOneOne = ok("It's an emergency. Please call 911.", "it's an emergency please call nine one one");
        const unexpected = fails.filter(f => !partial.includes(f));
        const bad = Object.keys(cases).filter(k => !cases[k]);
        check("review numbers: the same number said another way counts (phone digits, door codes, half/quarter past, date ordinals but not 'sixth grade', hundred and ten); every keyword alternative in the packs that says the whole number passes " +
          JSON.stringify({ bad, tried, partialMisses: fails.length - unexpected.length, unexpected: unexpected.slice(0, 8) }), !bad.length && tried > 200 && !unexpected.length && fails.length === partial.length);
      }

      // A pinned miss still due today comes round once more, then the session ends; whyDue and the summary tell the truth.
      {
        const { whyDue } = await import("../js/learning/weakness.js");
        const { reviewSummary } = await import("../js/ui/review.js");
        const pinWhy = whyDue("cafe-counter/" + firstId, pc).en;
        storage.startGuest();
        state.settings.recognition = false;
        state.days[addDays(today(), -10)] = { sec: 60 };
        srs.add("cafe-counter", "1");
        await renderReview(view, () => {});
        const showings = [];
        for (let n = 0; n < 5 && !view.querySelector("#rv-summary"); n++) {
          showings.push(view.querySelector(".prompt-vi").textContent);
          view.querySelector("#rv-hint").click();
          typeIt(view.querySelector("#rv-box").dataset.model);
          const pb = view.querySelector("#rv-pin");
          if (pb) pb.click();
          view.querySelector("#rv-next").click();
        }
        const pinnedMiss = { showings: showings.length, summary: (view.querySelector("#rv-summary") || {}).textContent || "", due: state.srs["cafe-counter/1"].due };
        storage.startGuest();
        state.settings.recognition = false;
        srs.add("cafe-counter", "1");
        Object.assign(state.srs["cafe-counter/1"], { ef: 2.5, reps: 5, int: 100, prev: 70, due: today() });
        await renderReview(view, () => {});
        view.querySelector("#rv-hint").click();
        typeIt(view.querySelector("#rv-box").dataset.model);
        view.querySelector("#rv-next").click();
        const longMiss = { int: state.srs["cafe-counter/1"].int, summary: (view.querySelector("#rv-summary") || {}).textContent || "" };
        const mixed = reviewSummary(2, 1, 1);
        check("review: a pinned miss still due today comes round once more and the session ends; a pinned card's reason uses its real 1-day gap; a long-interval miss is 'later', never 'soon' " +
          JSON.stringify({ pinWhy, pinnedMiss, longMiss, mixed }),
          pinnedMiss.showings === 2 && pinnedMiss.due === today() && /coming back soon/.test(pinnedMiss.summary) &&
          /Due again 1 day\(s\)/.test(pinWhy) && longMiss.int === 70 && /come back later/.test(longMiss.summary) && /quay lại sau/.test(longMiss.summary) &&
          !/soon|sớm/.test(longMiss.summary) && /2 lines well, and 1 line will come back soon, and 1 line will come back later/.test(mixed.en) && !/%/.test(mixed.en + mixed.vi));
      }

      // Migration: cards stored by the previous version keep their schedule until their own next review.
      storage.startGuest();
      state.settings.recognition = false;
      const old = {
        "cafe-counter/1": { ef: 2.36, reps: 5, int: 41, due: today(), added: "2026-09-01" },
        "cafe-counter/2": { ef: 2.6, reps: 2, int: 6, due: addDays(today(), 4), added: "2026-10-02" },
        "cafe-counter/3": { ef: 1.3, reps: 0, int: 0, due: addDays(today(), 1), added: "2026-11-20", later: true },
      };
      Object.assign(state.srs, JSON.parse(JSON.stringify(old)));
      await renderReview(view, () => {});
      const dueNow = srs.dueKeys(20);
      view.querySelector("#sc-done").click(); // a self-pass: one rung up at most
      view.querySelector("#rv-next").click();
      const r1 = state.srs["cafe-counter/1"];
      const untouched = JSON.stringify(state.srs["cafe-counter/2"]) === JSON.stringify(old["cafe-counter/2"]) && JSON.stringify(state.srs["cafe-counter/3"]) === JSON.stringify(old["cafe-counter/3"]);
      const migMove = { reps: r1.reps, int: r1.int, good: srs.nextState(old["cafe-counter/1"], G.good).int, how: r1.last.how };
      check("review migration: previous-version cards load intact; only the reviewed card changes, by one rung " + JSON.stringify({ dueNow, migMove }),
        dueNow.join() === "cafe-counter/1" && untouched && r1.reps === 6 && r1.int === migMove.good && migMove.how === "self");
    } finally {
      proto.play = realPlay;
      if (synth) synth.speak = realSpeak;
      view.remove(); appCss.remove();
      delete window.__ccPack;
    }

    // Migration: a store written by the previous version (SW v52 shape, no inference fields) loads byte-for-byte.
    const before = localStorage.getItem("talkready.v2");
    const pid = "00000000-0000-4000-8000-0000000000aa";
    const prevState = {
      version: 1, onboarded: true, settings: { goalMin: 15, slow: false, recognition: true, recNoticeShown: true },
      days: { "2026-11-01": { sec: 900, goalMet: true, active: true, lessons: 1, reviews: 12 }, "2026-11-22": { sec: 300, goalMet: false, active: true, lessons: 0, reviews: 20 } },
      streak: { count: 2, best: 5, last: "2026-11-22", freezes: 1, frozen: [] },
      srs: { "cafe-counter/1": { ef: 2.36, reps: 5, int: 41, due: "2026-12-20", added: "2026-09-01" }, "cafe-counter/7": { ef: 1.3, reps: 0, int: 0, due: "2026-11-22", added: "2026-11-01" },
        "cafe-06-sizes-milk/4": { ef: 2.6, reps: 2, int: 6, due: "2026-11-28", added: "2026-10-02", later: true } },
      packs: { "cafe-counter": { lessons: 3, roleplays: ["order"], last: "2026-11-22" } }, missions: {}, recap: null, mapLit: ["cafe-counter"],
      learn: { placement: null, log: [], older: { total: 0, byType: {} }, items: {} }, rpLevels: {},
    };
    const prevDb = { schema: 2, migrated: true, lastId: pid, profiles: [{ id: pid, name: "Previous", avatar: null, pin: null, created: "2026-09-01T00:00:00.000Z", lastUsed: "2026-11-22T00:00:00.000Z" }],
      data: { [pid]: prevState }, admin: { version: 1, values: {}, profiles: {}, lock: { pin: null } } };
    let migLoad = {};
    try {
      sessionStorage.removeItem("talkready.session");
      localStorage.setItem("talkready.v2", JSON.stringify(prevDb));
      const mig = await import("../js/storage.js?prev-version");
      const ms = mig.state;
      migLoad = { active: mig.activeId() === pid, srs: JSON.stringify(ms.srs) === JSON.stringify(prevState.srs), days: JSON.stringify(ms.days) === JSON.stringify(prevState.days),
        packs: JSON.stringify(ms.packs) === JSON.stringify(prevState.packs), streak: JSON.stringify(ms.streak) === JSON.stringify(prevState.streak),
        stored: JSON.stringify(JSON.parse(localStorage.getItem("talkready.v2")).data[pid].srs) === JSON.stringify(prevState.srs) };
    } finally {
      localStorage.setItem("talkready.v2", before);
    }
    check("review migration: progress stored by the previous version loads intact (schedules, days, packs, streak; nothing reset) " + JSON.stringify(migLoad),
      Object.keys(migLoad).length === 6 && Object.values(migLoad).every(Boolean));
  }

  // ---- P0-4 listen-pick kinds + P0-5 honest role-play completion ----
  {
    const { runLesson } = await import("../js/engine/lesson-engine.js");
    const { listenItems } = await import("../js/engine/steps/listen-pick.js");
    const { buildFeedback } = await import("../js/engine/roleplay-feedback.js");
    const { canDoList } = await import("../js/learning/real-world.js");
    const { nodeDone } = await import("../js/ui/map.js");
    const srs = await import("../js/srs.js");
    const { state } = storage;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 8000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(30); return fn(); };
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    proto.play = function () { return Promise.resolve(); };
    if (synth) synth.speak = () => {};
    const view = document.createElement("div"); document.body.appendChild(view);
    const all = await Promise.all(idx.packs.map(id => loadPack(id)));
    const allEn = pk => new Set(pk.phrases.concat(pk.chunkPhrases, pk.sosPhrases || []).map(p => p.en).concat(pk.dialogue.lines.map(l => l.en)).filter(Boolean));
    const optsOf = () => [...view.querySelectorAll("#lesson-body .options .option")];
    try {
      // Meaning (every published item): the options never show English.
      const leaks = [], kinds = { meaning: 0, discrimination: 0 };
      for (const pk of all) {
        listenItems(pk).forEach(it => kinds[it.kind]++);
        const run = runLesson(view, pk, { steps: ["listenPick"], onExit() {} });
        await until(() => optsOf().length);
        const box = view.querySelector("#lesson-body .options"), en = allEn(pk);
        const shown = optsOf().map(o => o.textContent.trim());
        if (box.dataset.kind !== "meaning" || view.querySelector("#lesson-body .options .lp-en") || shown.length < 2 || shown.some(t => en.has(t) || [...en].some(e => e.includes(" ") && t.includes(e))))
          leaks.push(pk.id + " " + JSON.stringify(shown));
        run.destroy();
      }
      check("listen-pick: every published pack's items are meaning items whose options show no English (" + all.length + " packs, " + JSON.stringify(kinds) + ")",
        !leaks.length && kinds.meaning > 0 && all.every(pk => (pk.listenPick || []).every(it => it.kind === "meaning")), leaks.slice(0, 5).join("\n"));

      // Discrimination: exactly the two English dialogue lines; a bad item (line not from this dialogue) or no kind falls back to meaning.
      const cc = all.find(p => p.id === "cafe-counter");
      const heard = cc.dialogue.lines.filter(l => l.id && cc.phraseMap[l.id] && l.en === cc.phraseMap[l.id].en).map(l => l.id);
      const outside = cc.phrases.find(p => !cc.dialogue.lines.some(l => l.en === p.en));
      const lpPack = (items) => Object.assign({}, cc, { listenPick: items });
      const disc = [];
      for (const seed of [0, 1, 2]) {
        const run = runLesson(view, lpPack([{ phrase: heard[seed], kind: "discrimination", options: [heard[seed], heard[seed + 1]] }]), { steps: ["listenPick"], onExit() {} });
        await until(() => optsOf().length);
        disc.push({ kind: view.querySelector("#lesson-body .options").dataset.kind, opts: optsOf().map(o => o.textContent.trim()) });
        run.destroy();
      }
      const dlg = new Set(cc.dialogue.lines.map(l => l.en));
      const items = listenItems(lpPack([{ phrase: heard[0], kind: "discrimination", options: [heard[0], outside.id] }, { phrase: heard[0] }, { phrase: heard[0], kind: "nonsense" }]));
      check("listen-pick: a discrimination item shows exactly its two English lines from the same pack's dialogue; an invalid or missing kind falls back to meaning " + JSON.stringify(disc.map(d => d.opts)),
        heard.length > 3 && !!outside && disc.every((d, k) => d.kind === "discrimination" && d.opts.length === 2 && d.opts.every(t => dlg.has(t)) &&
          d.opts.includes(cc.phraseMap[heard[k]].en) && d.opts.includes(cc.phraseMap[heard[k + 1]].en)) && items.length === 3 && items.every(it => it.kind === "meaning"));

      // Role-play, scripted through the real screen: typed answers on every turn (coworker scene, life-workplace).
      const pid = storage.createProfile({ name: "P05", avatar: null }); storage.activate(pid);
      state.settings.recognition = false;
      const wp = all.find(p => p.id === "life-workplace"), rp = wp.roleplays.find(r => r.id === "swap-saturday");
      async function playRp(answer) {
        const run = runLesson(view, wp, { steps: ["roleplay"], roleplayId: rp.id, onExit() {} });
        await until(() => view.querySelector("#rp-start")); view.querySelector("#rp-start").click();
        for (let t = 0; t < rp.turns.length; t++) {
          await until(() => view.querySelector("#sc-type"));
          view.querySelector("#sc-type").click();
          view.querySelector("#sc-input").value = answer(rp.turns[t]);
          view.querySelector("#sc-check").click();
          await until(() => view.querySelector("#sc-next")); view.querySelector("#sc-next").click();
          if (rp.turns[t].reply) { await until(() => view.querySelector("#rp-cont")); view.querySelector("#rp-cont").click(); }
        }
        await until(() => view.querySelector(".rp-intro[data-outcome]"));
        const box = view.querySelector(".rp-intro[data-outcome]");
        const out = { outcome: box.dataset.outcome, text: box.textContent, missed: [...view.querySelectorAll("#rp-missed li b")].map(b => b.textContent) };
        window.__p05 = window.__p05 || {}; window.__p05[out.outcome] = view.innerHTML;
        run.destroy();
        return out;
      }
      const youKeys = rp.turns.flatMap(tr => tr.youPhrases.map(p => srs.key(wp.id, p.id)));
      const wrong = await playRp(() => "banana banana");
      const recW = JSON.parse(JSON.stringify(state.packs[wp.id].rp[rp.id]));
      const queued = youKeys.filter(k => state.srs[k] && state.srs[k].due <= today()).length;
      const cansW = canDoList(all).map(c => c.en), doneW = nodeDone(wp);
      check("role-play: all-wrong typed answers → practise copy (no success copy, no 'customer' for a coworker), not-earned record, every missed line queued for review " +
        JSON.stringify({ outcome: wrong.outcome, missed: wrong.missed.length, queued, rec: { reached: recW.reached, earned: recW.earned }, doneW }),
        wrong.outcome === "practise" && /Mình đã đi hết cảnh\. Luyện thêm mấy câu này nhé:/.test(wrong.text) && !/Goal reached|Đạt mục tiêu!|reached the goal|đã đạt mục tiêu/i.test(wrong.text) &&
        !/customer|vị khách/i.test(wrong.text) && wrong.missed.length === rp.turns.reduce((n, tr) => n + tr.youPhrases.length, 0) && queued === youKeys.length &&
        recW.reached === false && recW.earned === false && !cansW.includes(rp.taskOutcome.can.en) && !doneW);

      const right = await playRp(tr => tr.youPhrases.map(p => p.en).join(" "));
      const recR = state.packs[wp.id].rp[rp.id];
      const cansR = canDoList(all).map(c => c.en);
      check("role-play: a fully correct typed run → earned copy stating the can-do, earned record read by the map and Things I can do " +
        JSON.stringify({ outcome: right.outcome, rec: { reached: recR.reached, earned: recR.earned, times: recR.times }, map: nodeDone(wp) }),
        right.outcome === "reached" && right.text.includes(rp.taskOutcome.vi) && right.text.includes(rp.taskOutcome.en) && !/customer|vị khách/i.test(right.text) &&
        recR.reached === true && recR.earned === true && recR.times === 2 && cansR.includes(rp.taskOutcome.can.en) && nodeDone(wp));

      // Self-passes: product decision (18/12) — count toward "reached" at Supported (level 1) only;
      // Standard (level 2) and Challenge (level 3) keep the verified rule (≥half replies verified).
      const fbSelfSup = buildFeedback(rp, rp.turns.map(() => ({ self: true, pass: true })), 1);
      const fbSelfStd = buildFeedback(rp, rp.turns.map(() => ({ self: true, pass: true })), 2);
      const fbZero = buildFeedback(rp, rp.turns.map(() => ({ pass: false, missing: ["x"] })), 1);
      check("role-play: self-passes reach the goal at Supported (level 1) only, never at Standard (level 2); zero correct turns never reach " + JSON.stringify([fbSelfSup.reached, fbSelfStd.reached, fbZero.reached]),
        fbSelfSup.reached === true && fbSelfStd.reached === false && fbZero.reached === false && ![fbSelfStd, fbZero].some(f => f.well.some(w => /reached the goal/.test(w.en))) && fbSelfStd.missed.length > 0);
      storage.deleteProfile(pid);
    } finally {
      proto.play = realPlay; if (synth) synth.speak = realSpeak;
      view.remove();
    }
  }

  // ---- PR #16 review: near-synonym distractors, drill preview, scene-correct recap, drill keeps the item kind ----
  {
    const { runLesson } = await import("../js/engine/lesson-engine.js");
    const lp = await import("../js/engine/steps/listen-pick.js");
    const { renderDrill, lpItemOf } = await import("../js/learning/drill.js");
    const { rpWellLine } = await import("../js/engine/roleplay-feedback.js");
    const config = await import("../js/admin-config.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 8000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(30); return fn(); };
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    proto.play = function () { return Promise.resolve(); };
    if (synth) synth.speak = () => {};
    const view = document.createElement("div"); document.body.appendChild(view);
    const pid = storage.createProfile({ name: "R16", avatar: null }); storage.activate(pid);
    try {
      const all = await Promise.all(idx.packs.map(id => loadPack(id)));
      const authored = all.reduce((n, pk) => n + (pk.listenPick || []).filter(it => it.options).length, 0);
      const total = all.reduce((n, pk) => n + (pk.listenPick || []).length, 0);

      // 1. "Sounds good!" (life-social s16): agreement lines never show as wrong options, in the lesson or in a drill.
      const soc = all.find(p => p.id === "life-social"), sg = soc.phraseMap.s16;
      const syn = ["s23", "s26", "s19", "s4", "s3"].map(id => soc.phraseMap[id].vi);
      const item = lp.listenItems(soc).find(x => x.target === sg);
      const lessonVi = new Set(), drillVi = new Set();
      for (let seed = 1; seed <= 40; seed++) {
        lp.listenOptions(soc, item, seeded(seed)).forEach(o => lessonVi.add(o.vi));
        const q = buildQuestion({ key: "life-social/s16#x", packId: soc.id, phraseId: "s16", kind: "listenPick", type: "vocabulary", meta: { lpKind: "meaning" } }, soc, seeded(seed));
        listenOptions(q, seeded(seed)).forEach(o => drillVi.add(o.vi));
        if (q.near || q.label) drillVi.add("near-miss label: " + JSON.stringify(q.label));
      }
      // No wrong option is shared by two authored items of a pack (it would give the second answer away).
      const shared = all.flatMap(pk => { const seen = new Map(); return (pk.listenPick || []).flatMap((it, k) => (it.options || []).filter((o, j) => j !== it.answer)
        .flatMap(o => (seen.has(o.vi) ? [pk.id + ": " + o.vi] : (seen.set(o.vi, k), [])))); });
      check("listen-pick: “Sounds good!” never offers a near-synonym (“Vâng, vậy thì tốt quá!”) as a wrong option, in lessons or drills (" + authored + "/" + total + " items have authored options) " + JSON.stringify([...lessonVi]),
        authored > 0 && !!item.options && !shared.length && lessonVi.has(sg.vi) && drillVi.has(sg.vi) && lessonVi.size === 3 && drillVi.size === 3 &&
        !syn.some(v => lessonVi.has(v) || drillVi.has(v)));

      // 2. Drill intro preview: no listen-pick answer (English or Vietnamese), with and without audio-only.
      const cc = all.find(p => p.id === "cafe-counter");
      const lpPicks = [[soc, "s16"], [soc, "s2"], [cc, "4"], [cc, "6"]];
      lpPicks.forEach(([pk, ph]) => mistakes.noteEvent({ kind: "listenPick", packId: pk.id, phraseId: ph, expected: pk.phraseMap[ph].en, got: "x", meaning: pk.phraseMap[ph].vi, replayed: true, meta: { lpKind: "meaning" } }));
      const answers = lpPicks.flatMap(([pk, ph]) => [pk.phraseMap[ph].en, pk.phraseMap[ph].vi]);
      const previews = {};
      for (const ao of [true, false]) {
        config.setProfile(pid, "audio_only", ao ? true : undefined);
        await renderDrill(view, () => {}, "listening");
        await until(() => view.querySelector(".drill-list"));
        previews[ao ? "audioOnly" : "normal"] = view.querySelector(".drill-list").textContent;
      }
      config.setProfile(pid, "audio_only", undefined);
      const leaked = Object.entries(previews).flatMap(([k, t]) => answers.filter(a => t.includes(a)).map(a => k + ": " + a));
      check("drill: the intro preview names no listen-pick answer (audio-only and normal) " + JSON.stringify(previews),
        !leaked.length && Object.values(previews).every(t => t.includes(soc.title.vi) && t.includes(cc.title.vi)), leaked.join("\n"));

      // 3. Completion recap: a reached Saturday swap credits the swap with Lily, never the pack's call-in-sick line.
      const wp = all.find(p => p.id === "life-workplace"), swap = wp.roleplays.find(r => r.id === "swap-saturday");
      const d = reached => ({ rp: swap.id, rpReached: String(reached), rpName: "Lily", rpRoleEn: "Coworker", rpRoleVi: "Đồng nghiệp" });
      const won = rpWellLine(wp, d(true)), went = rpWellLine(wp, d(false));
      const single = all.find(p => p.finishWell && p.finishWell.roleplay && p.roleplays.length === 1);
      const singleLine = single && rpWellLine(single, { rp: single.roleplays[0].id, rpReached: "true", rpName: "X", rpRoleEn: "Y", rpRoleVi: "Y" });
      check("finish recap: a reached shift swap says she swapped the Saturday shift with Lily (Coworker), not that she called in sick " + JSON.stringify([won, went]),
        won.en.includes(swap.taskOutcome.en.replace(/\.$/, "")) && won.vi.includes(swap.taskOutcome.vi.replace(/\.$/, "")) && /Lily \(Coworker\)/.test(won.en) && /Lily \(Đồng nghiệp\)/.test(won.vi) &&
        !/sick|ốm/i.test(won.en + won.vi + went.en + went.vi) && /whole scene with Lily/.test(went.en) && (!single || singleLine === single.finishWell.roleplay));

      // 4. A phrase used by both kinds: the drill re-asks the kind that was missed, and the lesson records that kind.
      const heard = cc.dialogue.lines.filter(l => l.id && cc.phraseMap[l.id] && l.en === cc.phraseMap[l.id].en).map(l => l.id);
      const [A, B] = heard;
      const both = Object.assign({}, cc, { listenPick: [{ phrase: A, kind: "meaning" }, { phrase: A, kind: "discrimination", options: [A, B] }] });
      const ask = lpKind => { const q = buildQuestion({ key: "cafe-counter/" + A + "#x", packId: cc.id, phraseId: A, kind: "listenPick", type: "listening", meta: lpKind ? { lpKind } : undefined }, both, seeded(3)); return { kind: lpItemOf(q).kind, opts: listenOptions(q, seeded(3)) }; };
      const dq = ask("discrimination"), mq = ask("meaning"), legacy = ask(null);
      const dlg = new Set(cc.dialogue.lines.map(l => l.en));
      const run = runLesson(view, Object.assign({}, both, { listenPick: [both.listenPick[1]] }), { steps: ["listenPick"], onExit() {} });
      await until(() => view.querySelectorAll("#lesson-body .options .option").length);
      const wrongBtn = [...view.querySelectorAll("#lesson-body .options .option")].find(b => b.textContent.trim() !== cc.phraseMap[A].en);
      wrongBtn.click();
      const logged = Object.values(mistakes.learn().items).find(x => x.packId === cc.id && String(x.phraseId) === String(A) && x.kind === "listenPick");
      run.destroy();
      check("drill: a phrase in both kinds is re-asked in the kind that was missed (discrimination → its two dialogue lines; meaning or unknown → Vietnamese) " + JSON.stringify({ d: dq.opts.map(o => o.en), m: mq.opts.length, logged: logged && logged.meta }),
        heard.length > 1 && dq.kind === "discrimination" && dq.opts.length === 2 && dq.opts.every(o => dlg.has(o.en)) && dq.opts.some(o => o.en === cc.phraseMap[B].en) &&
        mq.kind === "meaning" && legacy.kind === "meaning" && mq.opts.length === 3 && !!logged && logged.meta && logged.meta.lpKind === "discrimination");
    } finally {
      storage.deleteProfile(pid);
      proto.play = realPlay; if (synth) synth.speak = realSpeak;
      view.remove();
    }
  }

  // ---- G-1: Guest runs exactly the same journey as a fresh profile (Full and Simple); only saving differs ----
  {
    const srs = await import("../js/srs.js");
    const config = await import("../js/admin-config.js");
    const { runLesson, LESSON_LOOP } = await import("../js/engine/lesson-engine.js");
    const { renderReview } = await import("../js/ui/review.js");
    const { renderPlacement } = await import("../js/learning/placement-ui.js");
    const { entryHash } = await import("../js/learning/placement.js");
    const tts = await import("../js/speech/tts.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 20000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
    const shown = el => !!el && !el.hidden && !el.disabled && el.offsetParent !== null;
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, realRandom = Math.random;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    const voices = synth && Object.getOwnPropertyDescriptor(synth, "getVoices");
    proto.play = function () { setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
    if (synth) { synth.speak = u => setTimeout(() => u.onend && u.onend(), 5); synth.getVoices = () => [{ name: "Test voice", lang: "zz-ZZ", voiceURI: "test-zz", localService: true, default: true }]; }
    const view = Object.assign(document.createElement("div"), { id: "view" });
    document.body.appendChild(view);
    const sheets = ["css/app.css", "css/learning.css"].map(href => Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
    await Promise.all(sheets.map(l => new Promise(r => { l.onload = l.onerror = r; document.head.appendChild(l); })));
    const cc = await loadPack("cafe-counter");
    const state = storage.state;
    const stored = () => JSON.parse(localStorage.getItem("talkready.v2") || "{}");
    const made = [];
    // Enter the way the picker does: a new profile (created + activated) or Guest; Simple mode set the way admin sets it.
    const enter = (who, simple) => {
      if (who === "guest") storage.startGuest({ goalMin: config.cfg("goal_default_min") });
      else { const id = storage.createProfile({ name: "G1 " + made.length, avatar: null, goalMin: config.cfg("goal_default_min") }); made.push(id); storage.activate(id); }
      if (simple) config.setProfile(storage.activeId(), "simple_mode", true);
      state.settings.recognition = false; // forced self-check: the never-blocking fallback, no microphone
      return storage.activeId();
    };
    // Lesson 1 from the first screen to the wrap, then the first Review session; every screen and tap recorded in order.
    const journey = async () => {
      Math.random = seeded(11);
      const steps = [], clicks = [];
      const r = runLesson(view, cc, { steps: LESSON_LOOP, onExit() {} });
      for (let n = 0; n < 600 && !view.querySelector("#lesson-script"); n++) {
        const lesson = view.querySelector(".lesson");
        if (lesson && steps[steps.length - 1] !== lesson.dataset.step) steps.push(lesson.dataset.step);
        const gist = [...view.querySelectorAll(".gist-opt")].find(b => +b.dataset.k === cc.dialogue.gist.answer);
        const el = ["#scene-go", "#dx-next", "#dlg-next"].map(q => view.querySelector(q)).find(shown) ||
          (shown(gist) && !view.querySelector("#dlg-next") ? gist : null) ||
          ["#ch-next", "#lp-next"].map(q => view.querySelector(q)).find(shown) ||
          (!view.querySelector("#lp-next") ? [...view.querySelectorAll(".listen-pick .option, .option")].find(shown) : null) ||
          (!view.querySelector("#wo-next") ? [...view.querySelectorAll("[data-t]")].find(shown) : null) ||
          ["#wo-next", "#sh-skip", "#sc-done", "#sf-next", "#sh-next", "#rp-start", "#rp-cont", "#rp-next", "#sos-next"].map(q => view.querySelector(q)).find(shown);
        if (el) { clicks.push((lesson ? lesson.dataset.step : "") + ":" + (el.id || el.className) + ":" + el.textContent.trim().slice(0, 40)); el.click(); }
        await wait(el ? 15 : 60);
      }
      const wrap = !!view.querySelector("#lesson-review-line");
      const done = !!view.querySelector("#lesson-script");
      r.destroy();
      await renderReview(view, () => {});
      const queue = srs.dueKeys(20), cards = [];
      for (let n = 0; n < 60 && view.querySelector("#rv-box, .rv-word"); n++) {
        const wcard = view.querySelector(".rv-word");
        cards.push(wcard ? wcard.dataset.k : "phrase");
        if (wcard && wcard.dataset.mode === "pick") view.querySelector(".rv-opt").click();
        else view.querySelector("#sc-done").click();
        if (!view.querySelector("#rv-next")) break;
        view.querySelector("#rv-next").click();
      }
      Math.random = realRandom;
      view.innerHTML = "";
      return { done, wrap, steps, clicks, queue, cards, lessons: (state.packs["cafe-counter"] || {}).lessons || 0, srsN: Object.keys(state.srs).length };
    };
    // Placement with one fixed answer pattern: first option, tiles in order, "I said it", easy/hard alternating.
    const placementRun = async () => {
      Math.random = seeded(5);
      let to = null;
      await renderPlacement(view, h => { to = h; });
      await until(() => view.querySelector("#pl-start"));
      const screens = [], answers = [];
      for (let n = 0; n < 400 && !view.querySelector("#pl-go"); n++) {
        const counter = view.querySelector(".placement .counter");
        if (counter) {
          const sig = [counter.textContent, (view.querySelector(".placement h2") || {}).textContent, (view.querySelector(".prompt-vi") || {}).textContent,
            [...view.querySelectorAll(".option")].map(b => b.textContent.trim()).join("|"), [...view.querySelectorAll("[data-t]")].map(b => b.textContent).join(" ")].join(" · ");
          if (!screens.length || screens[screens.length - 1].split(" · ")[0] !== counter.textContent) screens.push(sig);
        }
        const k = screens.length;
        const el = ["#pl-start", "#pl-next", k % 2 ? "#pl-easy" : "#pl-hard", "#sc-done"].map(q => view.querySelector(q)).find(shown) ||
          (!view.querySelector("#pl-after #pl-next, .feedback") ? [...view.querySelectorAll(".option, [data-t]")].find(shown) : null);
        if (el) { answers.push(el.id || el.textContent.trim().slice(0, 30)); el.click(); }
        await wait(el ? 20 : 60);
      }
      await until(() => view.querySelector("#pl-go"));
      const rec = state.learn && state.learn.placement;
      const res = { screens, answers, recommended: rec && rec.recommended, reviewLater: rec && rec.reviewLater, start: (view.querySelector(".start-here, .placement h2") || {}).textContent,
        srs: Object.keys(state.srs).sort(), onboarded: state.onboarded, went: to };
      Math.random = realRandom;
      view.innerHTML = "";
      return res;
    };
    try {
      for (const simple of [false, true]) {
        const tag = simple ? "Simple" : "Full";
        const runs = {};
        for (const who of ["profile", "guest"]) {
          const id = enter(who, simple);
          runs[who] = { id, simple: config.isSimple(), entry: entryHash("#/", config.isSimple()), ...(await journey()) };
        }
        const P = runs.profile, G = runs.guest;
        check("G-1 " + tag + ": a fresh profile and Guest get the same mode, entry screen, Lesson 1 steps, screens and taps in the same order, and the same Review queue order " +
          JSON.stringify({ steps: G.steps, entry: [P.entry, G.entry], simple: [P.simple, G.simple], taps: [P.clicks.length, G.clicks.length], queue: G.queue.length, wrap: [P.wrap, G.wrap],
            diff: P.clicks.findIndex((c, i) => c !== G.clicks[i]), qdiff: P.queue.findIndex((k, i) => k !== G.queue[i]),
            done: [P.done, G.done], lessons: [P.lessons, G.lessons], cards: [P.cards.join() === G.cards.join(), P.cards.length, G.cards.length], lead: P.queue.slice(0, cc.words.length) }),
          P.done && G.done && P.simple === simple && G.simple === simple && P.entry === G.entry && P.entry === (simple ? "#/home" : "#/placement") &&
          P.steps.join() === G.steps.join() && P.steps.join() === ["scene", "words"].concat(LESSON_LOOP).join() &&
          P.clicks.join("\n") === G.clicks.join("\n") && P.queue.length >= cc.words.length && P.queue.length <= 20 && P.queue.join() === G.queue.join() && P.cards.join() === G.cards.join() &&
          P.queue.slice(0, cc.words.length).every(k => /\/w:/.test(k)) && P.wrap && G.wrap && P.lessons === 1 && G.lessons === 1);

        // Reload: the page goes away (its pagehide handler is save()) and a new copy of the app starts from storage, as on a phone.
        storage.activate(P.id);
        storage.save();
        const disk = stored();
        const fresh = await import("../js/storage.js?reload=" + tag + Date.now());
        fresh.autoStart();
        const back = { id: fresh.activeId() === P.id, lessons: (fresh.state.packs["cafe-counter"] || {}).lessons, cards: Object.keys(fresh.state.srs).length, want: P.srsN,
          onDisk: (disk.data[P.id].packs["cafe-counter"] || {}).lessons, simple: fresh.adminConfigData().profiles[P.id]?.simple_mode === true };
        fresh.signOut(); // retire the reloaded copy so its pagehide never writes again
        storage.startGuest(); // a fresh guest session (re-entry after reload)
        const guestDisk = stored(), again = { lessons: Object.keys(storage.state.packs).length, cards: Object.keys(storage.state.srs).length, onboarded: storage.state.onboarded,
          stored: Object.keys(guestDisk.data || {}).includes("guest") || (guestDisk.profiles || []).some(p => p.id === "guest"), cfg: config.isSimple() };
        const fresh2 = await import("../js/storage.js?reload=g" + tag + Date.now());
        fresh2.autoStart();
        const reloadGuest = { guest: fresh2.isGuest(), active: fresh2.activeId() };
        fresh2.startGuest();
        reloadGuest.lessons = Object.keys(fresh2.state.packs).length; reloadGuest.cards = Object.keys(fresh2.state.srs).length;
        reloadGuest.cfg = JSON.stringify(fresh2.adminConfigData().profiles).includes('"guest"');
        check("G-1 " + tag + ": after reload the profile keeps its finished lesson and review cards; Guest progress (and its Simple setting) was never stored and Guest starts fresh " +
          JSON.stringify({ back, again, reloadGuest }),
          back.id && back.lessons === 1 && back.onDisk === 1 && back.cards === back.want && back.cards > 0 && back.simple === simple &&
          again.lessons === 0 && again.cards === 0 && !again.onboarded && !again.stored && again.cfg === false &&
          !reloadGuest.guest && reloadGuest.active !== "guest" && reloadGuest.lessons === 0 && reloadGuest.cards === 0 && !reloadGuest.cfg);
      }

      const place = {};
      for (const who of ["profile", "guest"]) { enter(who, false); place[who] = await placementRun(); }
      const P = place.profile, G = place.guest;
      check("G-1: Guest placement asks the same questions in the same order and, for the same answers, gives the same starting lesson and review-later cards as a profile " +
        JSON.stringify({ questions: G.screens.length, recommended: [P.recommended, G.recommended], diff: P.screens.findIndex((s, i) => s !== G.screens[i]), answers: G.answers.length }),
        P.screens.length >= 8 && P.screens.join("\n") === G.screens.join("\n") && P.answers.join() === G.answers.join() && !!P.recommended && P.recommended === G.recommended &&
        JSON.stringify(P.reviewLater) === JSON.stringify(G.reviewLater) && P.srs.join() === G.srs.join() && P.start === G.start && P.onboarded && G.onboarded);

      // The practice timer gate (what the app's interval runs): a Simple Guest's time counts before first-run setup, like a Simple profile's.
      {
        const { practiceTick } = await import("../js/practice-clock.js");
        const timed = simple => {
          enter("guest", simple);
          let t = 1e6;
          const clock = practiceClock({ who: storage.activeId, where: () => "#/placement", visible: () => true, add: addPracticeSeconds, now: () => t });
          clock.touch(); t += 1000;
          practiceTick(clock, 5);
          return { onboarded: state.onboarded, simple: config.isSimple(), sec: (state.days[today()] || {}).sec || 0 };
        };
        const simpleGuest = timed(true), fullGuest = timed(false);
        check("G-1: through the practice timer gate, a Simple Guest's practice counts before first-run setup (a Full one's waits, as for a Full profile) " + JSON.stringify({ simpleGuest, fullGuest }),
          !simpleGuest.onboarded && simpleGuest.simple && simpleGuest.sec === 5 && !fullGuest.onboarded && !fullGuest.simple && fullGuest.sec === 0);
      }

      // Guest's daily goal stays in memory: no device write while Guest is active; a profile's goal is still saved.
      {
        enter("guest", false);
        const realSet = Storage.prototype.setItem;
        let writes = 0, g;
        Storage.prototype.setItem = function (k, v) { if (k === "talkready.v2") writes++; return realSet.call(this, k, v); };
        try { config.setProfile(config.GUEST, "goal_min", 5); g = { writes, goal: config.cfg("goal_min"), mem: state.settings.goalMin }; }
        finally { Storage.prototype.setItem = realSet; }
        const pid = enter("profile", false);
        config.setProfile(pid, "goal_min", 5);
        const disk = (JSON.parse(localStorage.getItem("talkready.v2")).data[pid].settings || {}).goalMin;
        check("G-1: changing Guest's daily goal writes nothing to the device (the goal lives in memory); a profile's goal is still saved " + JSON.stringify({ guest: g, profileOnDisk: disk }),
          g.writes === 0 && g.goal === 5 && g.mem === 5 && disk === 5);
        storage.deleteProfile(pid); made.splice(made.indexOf(pid), 1);
      }

      // Device setting "Guest starts in Simple mode": off by default (a new profile's default); on = every Guest session is Simple from its first screen.
      const off = { guest: (enter("guest", false), config.isSimple()), entry: entryHash("#/", config.isSimple()) };
      const disk = () => JSON.parse(localStorage.getItem("talkready.v2") || "{}");
      config.setGlobal("guest_simple_mode", true); // set while a Guest session is active
      try {
        enter("guest", false);
        const first = { simple: config.isSimple(), entry: entryHash("#/", config.isSimple()) };
        storage.save(); // a no-op for Guest
        const whileGuest = disk(); // read while Guest is active, before any profile save could rewrite the store
        config.setProfile(config.GUEST, "simple_mode", false); // admin switches this Guest session back to Full
        const backToFull = !config.isSimple() && entryHash("#/", config.isSimple()) === off.entry;
        storage.save();
        const afterOverride = disk();
        enter("guest", false);
        const nextSession = config.isSimple();
        const guestFree = d => !!d.admin && !d.admin.profiles[config.GUEST] && !(d.data || {})[config.GUEST];
        const pid = enter("profile", false);
        const profileFull = !config.isSimple() && !config.isSimple(pid);
        storage.deleteProfile(pid); made.splice(made.indexOf(pid), 1);
        check("G-1: \"Guest starts in Simple mode\" is off by default like a new profile; when on, Guest is Simple from the first screen, admin can switch the session back to Full, profiles are unaffected, and (read while Guest is active) only the device setting is stored " +
          JSON.stringify({ off, first, backToFull, nextSession, profileFull, stored: whileGuest.admin && whileGuest.admin.values }),
          off.guest === false && config.KEYS.guest_simple_mode.def === false && off.entry === "#/placement" && first.simple && first.entry === "#/home" &&
          backToFull && nextSession && profileFull && whileGuest.admin.values.guest_simple_mode === true && guestFree(whileGuest) && guestFree(afterOverride));
      } finally { config.setGlobal("guest_simple_mode", undefined); }

      // In-app way back to Full for a live Simple Guest session (Simple Me → "Switch to Full mode"), whichever setting made it Simple;
      // same session, progress intact. A Simple profile's Me has no such control (S-3).
      {
        const { renderMe } = await import("../js/ui/me.js");
        const back = async (how, onboarded) => {
          if (how === "device") config.setGlobal("guest_simple_mode", true);
          try {
            enter("guest", how === "session");
            const live = state, id = storage.activeId();
            state.onboarded = onboarded; state.packs["cafe-counter"] = { lessons: 1 }; state.streak.count = 2; addPracticeSeconds(30); // this session's progress
            const before = JSON.stringify(state);
            const gone = [];
            const go = h => { const to = entryHash(h, config.isSimple()); gone.push(to); if (to === "#/me") renderMe(view, go); }; // the app's router rule
            view.innerHTML = "";
            renderMe(view, go);
            const btn = await until(() => view.querySelector(".simple-me #me-full"));
            const r = { onboarded, simpleBefore: config.isSimple(), button: !!btn, height: btn ? Math.round(btn.getBoundingClientRect().height) : 0 };
            if (btn) btn.click();
            await until(() => !view.querySelector(".simple-me") && view.querySelector(".stats"));
            return Object.assign(r, { full: !config.isSimple(), routed: gone.join(), fullMe: !view.querySelector(".simple-me") && !!view.querySelector(".stats"),
              sameSession: storage.isGuest() && storage.activeId() === id && storage.state === live, progress: JSON.stringify(state) === before && state.packs["cafe-counter"].lessons === 1 });
          } finally { config.setGlobal("guest_simple_mode", undefined); }
        };
        // Switching back to Full from Me stays on Full Me (entryHash never intercepts tab routes).
        const viaDevice = await back("device", false), viaSession = await back("session", true);
        const pid = enter("profile", true);
        renderMe(view, () => {});
        await until(() => view.querySelector(".simple-me #me-switch"));
        const profileMe = { simple: !!view.querySelector(".simple-me"), button: !!view.querySelector("#me-full") };
        config.setProfile(pid, "simple_mode", undefined); storage.deleteProfile(pid); made.splice(made.indexOf(pid), 1);
        const ok = r => r.simpleBefore && r.button && r.height >= 56 && r.full && r.sameSession && r.progress &&
          r.routed === "#/me" && r.fullMe;
        check("G-1: a Simple Guest switches back to Full in the app (Simple Me), from the device setting and from a session setting: same session, progress intact; a Simple profile's Me has no such control " +
          JSON.stringify({ viaDevice, viaSession, profileMe }), ok(viaDevice) && ok(viaSession) && profileMe.simple && !profileMe.button);
      }
    } finally {
      Math.random = realRandom;
      sheets.forEach(l => l.remove());
      proto.play = realPlay;
      if (synth) { synth.speak = realSpeak; if (voices) Object.defineProperty(synth, "getVoices", voices); else delete synth.getVoices; }
      tts.stop();
      view.innerHTML = ""; view.remove();
      storage.startGuest();
      made.forEach(id => { config.setProfile(id, "simple_mode", undefined); storage.deleteProfile(id); });
    }
  }

  // ---- FIX-guest-backup-access: Guest never sees or triggers the device-wide backup; a profile keeps it ----
  {
    const config = await import("../js/admin-config.js");
    const { renderMe } = await import("../js/ui/me.js");
    const backup = await import("../js/ui/backup.js");
    const raw = () => localStorage.getItem("talkready.v2");
    const SEL = ["#me-export", "#me-import", "#me-file", "#me-import-box", "input[type=file]"];
    const found = el => SEL.filter(q => el.querySelector(q));
    const el = document.createElement("div"), go = () => {};
    el.hidden = true; document.body.appendChild(el);
    const until = async (f, ms = 3000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise(r => setTimeout(r, 20))) { const v = f(); if (v) return v; } return null; };
    const realURL = URL.createObjectURL, realA = HTMLAnchorElement.prototype.click, realI = HTMLInputElement.prototype.click, realText = Blob.prototype.text;
    const calls = { url: 0, download: 0, picker: 0, read: 0 }, blobs = [];
    const zero = () => Object.keys(calls).forEach(k => calls[k] = 0);
    URL.createObjectURL = function (b) { calls.url++; blobs.push(b); return realURL.call(URL, b); };
    HTMLAnchorElement.prototype.click = function () { if (this.download) { calls.download++; return; } return realA.call(this); };
    HTMLInputElement.prototype.click = function () { if (this.type === "file") { calls.picker++; return; } return realI.call(this); };
    Blob.prototype.text = function () { calls.read++; return realText.call(this); };
    const pick = (input, text) => { const dt = new DataTransfer(); dt.items.add(new File([text], "b.json", { type: "application/json" })); input.files = dt.files; input.dispatchEvent(new Event("change")); };
    let made = null;
    try {
      const pid = (storage.profiles()[0] || {}).id || (made = storage.createProfile({ name: "Backup QA", avatar: null }));
      // (a) Full Guest Me (and Simple Guest Me): no backup export or import control, no file picker
      storage.startGuest();
      await renderMe(el, go);
      const fullGuest = { simple: config.isSimple(), fullMe: !!el.querySelector(".stats"), found: found(el), controls: backup.backupControls() + backup.backupControls({ exportBtn: false }) };
      config.setGlobal("guest_simple_mode", true);
      storage.startGuest();
      await renderMe(el, go);
      const simpleGuest = { simple: config.isSimple(), found: found(el) };
      config.setGlobal("guest_simple_mode", undefined);
      storage.startGuest();
      check("guest backup: a Full Guest's Me has no backup export/import control or file picker (Simple Guest Me neither) " + JSON.stringify({ fullGuest, simpleGuest }),
        !fullGuest.simple && fullGuest.fullMe && !fullGuest.found.length && fullGuest.controls === "" && simpleGuest.simple && !simpleGuest.found.length);

      // (b) A stale profile Me (wired, import preview open) left on screen when Guest starts: every path refuses
      storage.activate(pid);
      await renderMe(el, go);
      const validFile = JSON.stringify(storage.exportBackup());
      const file = el.querySelector("#me-file"), box = el.querySelector("#me-import-box");
      pick(file, validFile);
      const preview = !!(await until(() => box.querySelector("#imp-yes")));
      const fresh = document.createElement("div");
      fresh.innerHTML = backup.backupControls(); // rendered for the profile, wired only once Guest is active
      storage.startGuest();
      const before = raw(), profilesBefore = JSON.stringify(storage.profiles());
      zero(); blobs.length = 0;
      el.querySelector("#me-export").click();
      el.querySelector("#me-import").click();
      box.querySelector("#imp-yes").click();
      pick(file, validFile);
      await new Promise(r => setTimeout(r, 100));
      const direct = { download: backup.downloadBackup(), exported: storage.exportBackup() };
      let importThrew = false;
      try { storage.importBackup(JSON.parse(validFile)); } catch (e) { importThrew = true; }
      backup.wireBackup(fresh, go);
      const unwired = !fresh.querySelector("#me-export").onclick && !fresh.querySelector("#me-import").onclick && !fresh.querySelector("#me-file").onchange;
      storage.save();
      const guard = { preview, calls: { ...calls }, direct, importThrew, unwired, guest: storage.isGuest(), noWrite: raw() === before, sameProfiles: JSON.stringify(storage.profiles()) === profilesBefore };
      check("guest backup: as Guest, export/import handlers refuse (stale screen, direct calls): no download, no file picker, no file read, no write " + JSON.stringify(guard),
        preview && !calls.url && !calls.download && !calls.picker && !calls.read && direct.download === false && direct.exported === null && importThrew && unwired &&
        guard.guest && guard.noWrite && guard.sameProfiles);

      // (c) A profile's Me still shows both controls; export downloads a valid backup of every profile; import opens the picker and previews
      storage.activate(pid);
      await renderMe(el, go);
      const both = !!el.querySelector("#me-export") && !!el.querySelector("#me-import") && !!el.querySelector("#me-file");
      zero(); blobs.length = 0;
      el.querySelector("#me-export").click();
      const parsed = blobs.length ? storage.parseBackup(await realText.call(blobs[0])) : { ok: false };
      const exp = { url: calls.url, download: calls.download, ok: parsed.ok, n: parsed.ok ? parsed.backup.profiles.length : -1, want: storage.profiles().length };
      el.querySelector("#me-import").click();
      pick(el.querySelector("#me-file"), validFile);
      const prof = { picker: calls.picker, preview: !!(await until(() => el.querySelector("#imp-sum"))) };
      el.querySelector("#imp-no").click();
      check("guest backup: a profile's Me still shows Export and Import; export downloads a valid backup of every profile; import opens the picker and previews " + JSON.stringify({ both, exp, prof }),
        both && exp.url === 1 && exp.download === 1 && exp.ok && exp.n === exp.want && prof.picker === 1 && prof.preview);
    } finally {
      URL.createObjectURL = realURL; HTMLAnchorElement.prototype.click = realA; HTMLInputElement.prototype.click = realI; Blob.prototype.text = realText;
      config.setGlobal("guest_simple_mode", undefined);
      el.remove();
      storage.startGuest();
      if (made) storage.deleteProfile(made);
    }
  }

  // ---- Owner findings 2026-11-24 (Café real-phone test): chunk auto-reveal, role-play action bar, recognition ----
  {
    const { runLesson } = await import("../js/engine/lesson-engine.js");
    const { mountSpeakCheck } = await import("../js/ui/speak-check.js");
    const rec = await import("../js/speech/recognition.js");
    const tts = await import("../js/speech/tts.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 15000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(30); return fn(); };
    const proto = HTMLMediaElement.prototype, realPlay = proto.play;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const realSR = SR && { start: SR.prototype.start, stop: SR.prototype.stop, abort: SR.prototype.abort };
    const cc = await loadPack("cafe-counter");
    const view = Object.assign(document.createElement("div"), { id: "view" });
    document.body.appendChild(view);
    const sheets = ["css/app.css", "css/learning.css"].map(href => Object.assign(document.createElement("link"), { rel: "stylesheet", href }));
    await Promise.all(sheets.map(l => new Promise(r => { l.onload = l.onerror = r; document.head.appendChild(l); })));
    const state = storage.state, recWas = state.settings.recognition;
    let audioFails = false;
    proto.play = function () {
      if (audioFails) return Promise.reject(new DOMException("blocked", "NotAllowedError"));
      setTimeout(() => this.onended && this.onended(), 20); return Promise.resolve();
    };
    if (synth) synth.speak = u => setTimeout(() => (audioFails ? u.onerror && u.onerror({ error: "synthesis-failed" }) : u.onend && u.onend()), 5);
    try {
      storage.startGuest();
      // (1) A chunk's script (EN + VI) appears by itself when its audio ends; no "Show the words" tap; replay keeps it visible.
      const chunk = async () => {
        const run = runLesson(view, cc, { steps: ["dialogue"], onExit() {} });
        await until(() => view.querySelector('.listen-first[data-phase="chunk-hear"]'));
        const lf = view.querySelector(".listen-first");
        const r = { hearHidden: !!lf && !view.querySelector("#lesson-body .wline, #lesson-body .line"), manual: !!view.querySelector("#dx-reveal") };
        r.revealed = !!(await until(() => view.querySelector('.listen-first[data-phase="chunk-reveal"]'), 8000));
        const bs = [...view.querySelectorAll(".wline")];
        r.lines = bs.length;
        r.allShown = bs.length > 0 && bs.every(b => !b.hidden && b.querySelector(".line").textContent && b.querySelector(".vi").textContent);
        r.next = !!view.querySelector("#dx-next") && !view.querySelector("#dx-next").hidden;
        const again = view.querySelector("#dx-again");
        if (again) { again.click(); await wait(10); r.replayShown = [...view.querySelectorAll(".wline")].every(b => !b.hidden); }
        run.destroy();
        return r;
      };
      const ok = await chunk();
      check("owner F4: a chunk's EN + VI script reveals automatically when its audio ends (hidden while it plays, no “Show the words” tap, replay keeps it visible) " + JSON.stringify(ok),
        ok.hearHidden && !ok.manual && ok.revealed && ok.allShown && ok.next && ok.replayShown);
      audioFails = true;
      const bad = await chunk();
      audioFails = false;
      check("owner F4: when a chunk's audio fails to play, its script still reveals (the learner is never trapped on a silent chunk) " + JSON.stringify(bad),
        bad.hearHidden && !bad.manual && bad.revealed && bad.allShown && bad.next);

      // (2) Role-play: the speak button and the ways to go on live in the sticky action bar, a direct child of the lesson body.
      state.settings.recognition = true;
      const run = runLesson(view, cc, { steps: ["roleplay"], roleplayId: "regular", onExit() {} });
      await until(() => view.querySelector("#rp-start"));
      view.querySelector("#rp-start").click();
      await until(() => view.querySelector("#rp-bar"));
      const bar = view.querySelector("#rp-bar"), body = view.querySelector("#lesson-body");
      const inBar = sel => !!bar.querySelector(sel) && !view.querySelector("#rp-box " + sel);
      const rp = { parent: bar.parentElement === body, sticky: getComputedStyle(bar).position, first: rec.supported ? inBar("#sc-mic") : inBar("#sc-done") };
      rp.idleOneTap = inBar("#sc-done") && inBar("#sc-type");
      rp.primaries = body.querySelectorAll(".btn.primary").length;
      rp.tall = [...bar.querySelectorAll(".btn")].every(b => b.getBoundingClientRect().height >= 56);
      // A typed miss makes the model answer available (Supported) — closed; at Standard/Challenge the Hint opens it.
      view.querySelector("#sc-type").click();
      view.querySelector("#sc-input").value = "banana";
      view.querySelector("#sc-check").click();
      await wait(20);
      rp.typedNext = inBar("#sc-next");
      const hb = view.querySelector("#rp-hint-btn");
      if (!view.querySelector("#rp-model-btn") && hb) hb.click();
      const mb = view.querySelector("#rp-model-btn"), mbody = view.querySelector("#rp-model-body");
      const open = () => !!mbody && !mbody.hidden && mb.getAttribute("aria-expanded") === "true";
      rp.model = { toggle: !!mb && /Câu mẫu/.test(mb.textContent) && /Model answer/.test(mb.textContent), viaHint: !!hb && !!hb.isConnected === false, open0: open() };
      if (mb) { mb.click(); rp.model.flip = open() !== rp.model.open0; mb.click(); rp.model.back = open() === rp.model.open0; }
      const hc = view.querySelector("#rp-hint-card");
      rp.hint = hc ? { clamp: getComputedStyle(hc).whiteSpace === "nowrap", tall: hc.getBoundingClientRect().height < 80 } : null;
      view.querySelector("#sc-next").click();
      await wait(30);
      rp.cont = !!(view.querySelector("#rp-cont") || view.querySelector("#rp-bar #sc-mic, #rp-bar #sc-done"));
      run.destroy();
      check("owner F2: role-play renders its primary controls (speak + one-tap I said it ✓ / Type it) in the sticky action bar; the model answer sits behind a “Câu mẫu / Model answer” toggle (closed unless the learner asked via Hint), the hint is one line " + JSON.stringify(rp),
        rp.parent && rp.sticky === "sticky" && rp.first && rp.idleOneTap && rp.primaries <= 1 && rp.tall && rp.typedNext && rp.model.toggle && rp.model.flip && rp.model.back &&
          (rp.model.viaHint ? rp.model.open0 && (!rp.hint || rp.hint.clamp && rp.hint.tall) : !rp.model.open0) && rp.cont);

      // (3) Recognition: live interim words, one automatic retry on an empty result, the stop tap keeps the words, en-CA → en-US.
      const sr = { supported: !!SR };
      if (SR) {
        const box = document.createElement("div");
        document.body.appendChild(box);
        const phrases = [cc.phrases.find(p => p.id === "2")];
        let starts = [], script = [];
        SR.prototype.start = function () { const step = script.shift() || (() => this.onend()); starts.push(this.lang); setTimeout(() => step(this), 10); };
        SR.prototype.stop = function () { setTimeout(() => this.onend && this.onend(), 5); };
        SR.prototype.abort = function () {};
        const interim = (r, t, fin = false) => { const res = [{ transcript: t }]; res.isFinal = fin; r.onresult({ results: [res] }); };
        const mount = () => { box.innerHTML = ""; return mountSpeakCheck(box, { phrases, onDone() {} }); };
        // interim words appear live, then the final result passes
        script = [r => { interim(r, "hi what can I"); setTimeout(() => { sr.live = (box.querySelector("#sc-live") || {}).textContent; interim(r, "hi what can I get for you today", true); r.onend(); }, 120); }];
        let w = mount(); box.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"]'), 5000);
        sr.livePass = !!box.querySelector('[data-state="pass"]'); w.destroy();
        // empty result → one silent automatic retry → heard
        // the retry's "say it once more" waits for the open mic too: never next to "Wait a moment"
        const cue = () => ({ sayIt: /once more|speak now/.test(box.textContent), wait: /Wait a moment/.test(box.textContent) });
        let retryPrep = null, retryOpen = null;
        starts = []; script = [r => r.onend(), r => {
          retryPrep = cue();
          setTimeout(() => { r.onstart(); setTimeout(() => { retryOpen = cue(); interim(r, "hi what can I get for you today", true); r.onend(); }, 40); }, 40);
        }];
        w = mount(); box.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 5000);
        sr.retry = { starts: starts.length, pass: !!box.querySelector('[data-state="pass"]'), prep: retryPrep, open: retryOpen,
          noPromptBeforeOpen: !!retryPrep && !retryPrep.sayIt && retryPrep.wait, promptAfterOpen: !!retryOpen && retryOpen.sayIt && !retryOpen.wait }; w.destroy();
        // empty twice → the "I didn't hear anything" card with the unchanged 3 paths, after exactly one retry
        starts = []; script = [r => r.onend(), r => r.onend()];
        w = mount(); box.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="fail"]'), 5000);
        sr.empty = { starts: starts.length, code: (box.querySelector("[data-code]") || {}).dataset?.code, paths: ["#sc-retry", "#sc-done", "#sc-type"].filter(s => box.querySelector(s)).length }; w.destroy();
        // the learner taps the pulsing button: the words already heard are kept (abort used to throw them away)
        starts = []; script = [r => interim(r, "hi what can I get for you today")];
        w = mount(); box.querySelector("#sc-mic").click();
        await until(() => /today/.test((box.querySelector("#sc-live") || {}).textContent || ""), 5000);
        box.querySelector("#sc-stop").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 5000);
        sr.stopKeeps = !!box.querySelector('[data-state="pass"]') && starts.length === 1; w.destroy();
        // "speak now" only once the mic is open: a "Getting ready…" state (no invitation to speak) covers the audio
        // release wait; words spoken right after the mic opens are kept.
        const seen = [], t0 = performance.now();
        let openAt = 0, startAt = 0;
        const mo = new MutationObserver(() => {
          const t = box.textContent;
          const st = /speak now/.test(t) ? "speak" : /Getting ready/.test(t) ? "prep" : "";
          if (st && seen[seen.length - 1]?.st !== st) seen.push({ st, at: performance.now(), stop: !!box.querySelector("#sc-stop") });
        });
        mo.observe(box, { childList: true, subtree: true, characterData: true });
        // onstart and the learner's words arrive in separate tasks: the cue must already be up when the words arrive
        // (a cue that only appears with the transcript fails).
        let cueAtSpeech = null;
        starts = []; script = [r => { startAt = performance.now(); setTimeout(() => {
          openAt = performance.now(); r.onstart();
          setTimeout(() => { cueAtSpeech = { speak: /speak now/.test(box.textContent), stop: !!box.querySelector("#sc-stop") };
            interim(r, "hi what can I get for you today", true); r.onend(); }, 40);
        }, 250); }];
        w = mount(); box.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 5000);
        mo.disconnect();
        const prep = seen.find(x => x.st === "prep"), speak = seen.find(x => x.st === "speak");
        sr.prep = { order: seen.map(x => x.st).join(">"), prepFirst: !!prep && (!speak || prep.at <= speak.at), prepNoStop: !!prep && !prep.stop,
          releasedFirst: startAt - t0 >= tts.release.settleMs, labelAfterOpen: !!speak && speak.at >= openAt, cueBeforeSpeech: !!cueAtSpeech && cueAtSpeech.speak && cueAtSpeech.stop, pass: !!box.querySelector('[data-state="pass"]') };
        w.destroy();
        // en-CA not available on this device → en-US, and the language used is recorded
        starts = []; script = [r => r.onerror({ error: "language-not-supported" }), r => { interim(r, "hi what can I get for you today", true); r.onend(); }];
        w = mount(); box.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 5000);
        sr.lang = { tried: starts.slice(), used: rec.lastLang, pass: !!box.querySelector('[data-state="pass"]') }; w.destroy();
        box.remove();
      }
      check("owner F1 (mocked recognition): “Getting ready…” until the mic opens, then “speak now” (speech right after is kept); live interim transcript, one auto-retry on an empty result, the stop tap keeps the words, en-CA then en-US recorded " + (sr.supported ? "" : "(skipped: no native recognition) ") + JSON.stringify(sr),
        !sr.supported || (/hi what can I/.test(sr.live || "") && sr.livePass && sr.retry.starts === 2 && sr.retry.pass && sr.empty.starts === 2 && sr.empty.code === "no-speech" && sr.empty.paths === 3 &&
          sr.stopKeeps && sr.prep.prepFirst && sr.prep.prepNoStop && sr.prep.releasedFirst && sr.prep.labelAfterOpen && sr.prep.cueBeforeSpeech && sr.prep.pass && sr.retry.noPromptBeforeOpen && sr.retry.promptAfterOpen && sr.lang.tried.join() === "en-CA,en-US" && sr.lang.used === "en-US" && sr.lang.pass));
    } finally {
      proto.play = realPlay; if (synth) synth.speak = realSpeak;
      if (realSR) Object.assign(SR.prototype, realSR);
      state.settings.recognition = recWas; tts.stop(); view.remove();
    }
  }

  // ---- FIX-ux: forgiving matcher rules, critical tokens, sticky action bars across steps, Supported self-pass, small bundle ----
  {
    const kw = await import("../js/speech/keywords.js");
    const { unaided } = await import("../js/learning/tracks.js");
    const { buildFeedback } = await import("../js/engine/roleplay-feedback.js");
    const { whyDue } = await import("../js/learning/weakness.js");
    const { runLesson } = await import("../js/engine/lesson-engine.js");
    const { renderReview } = await import("../js/ui/review.js");
    const { renderPlacement } = await import("../js/learning/placement-ui.js");
    const { loadPack } = await import("../js/content-loader.js");
    const srs = await import("../js/srs.js");

    // 1. Accent-confusion rules + thresholds + critical tokens
    const rSuffix = kw.check(["wings", "baked"], ["wing bake"], false, { target: "We have wings and baked goods." });
    const rTh = kw.check(["this", "with", "thank"], ["dis wit tank"], false, { target: "Thank you for this with milk." });
    const rV = kw.check(["very", "vanilla", "have"], ["bery banilla haf"], false, { target: "We have very good vanilla." });
    const rFinalC = kw.check(["cheese", "hot", "milk"], ["chee ho mil"], false, { target: "Hot milk and cheese." });
    const rLR = kw.check(["latte", "regular", "large"], ["ratte legular rarge"], false, { target: "Large regular latte." });
    const rThreeTree = kw.check(["three", "muffins"], ["tree muffin"], false, { target: "Three muffins please." });
    const rPass60 = kw.check(["coffee", "milk", "sugar", "here", "today"], ["coffee milk sugar"], false, { target: "Coffee with milk and sugar for here today." });
    const rNearMiss = kw.check(["coffee", "milk", "sugar", "here", "today"], ["coffee milk"], false, { target: "Coffee with milk and sugar for here today." });
    const rBelow40 = kw.check(["coffee", "milk", "sugar", "here", "today"], ["coffee"], false, { target: "Coffee with milk and sugar for here today." });
    const rShortOk = kw.check(["for", "here"], ["here"], false, { target: "For here?" });
    const rShortBadNum = kw.check(["two", "coffees"], ["three coffees"], false, { target: "Two coffees." });
    const rWrongNum = kw.check(["total", "twelve"], ["total fourteen"], false, { target: "That is twelve dollars." });
    const rMissNum = kw.check(["total", "twelve"], ["total dollars"], false, { target: "That is twelve dollars." });
    const rWrongSize = kw.check(["medium", "latte"], ["large latte"], false, { target: "Medium latte." });
    const rMissNeg = kw.check(["burger", "no", "onion"], ["burger onion"], false, { target: "Burger with no onion." });
    const rKeepNeg = kw.check(["burger", "no", "onion"], ["burger no onion"], false, { target: "Burger with no onion." });
    const rIdiomOne = kw.check(["moment", "check"], ["moment check"], false, { target: "One moment, let me check." });
    const rExact = kw.check(["milk"], ["mil"], true, { target: "milk" });

    check("FIX-ux matcher: accent-confusion rules (-s/-ed, th→t/d, v→b/f, final consonant drop, l/r, three→tree) pass as designed " +
      JSON.stringify({ rSuffix: rSuffix.pass, rTh: rTh.pass, rV: rV.pass, rFinalC: rFinalC.pass, rLR: rLR.pass, rThreeTree: rThreeTree.pass }),
      rSuffix.pass && rTh.pass && rV.pass && rFinalC.pass && rLR.pass && rThreeTree.pass);

    check("FIX-ux matcher: ≥60% passes, 40–59% is nearMiss, <40% fails without nearMiss, short line passes with ≥1 keyword, exact Sound Focus stays strict " +
      JSON.stringify({ p60: rPass60.pass, nm: [rNearMiss.pass, rNearMiss.nearMiss], b40: [rBelow40.pass, rBelow40.nearMiss], short: rShortOk.pass, exact: rExact.pass }),
      rPass60.pass && !rNearMiss.pass && rNearMiss.nearMiss && !rBelow40.pass && !rBelow40.nearMiss && rShortOk.pass && !rExact.pass);

    check("FIX-ux matcher: critical tokens (wrong/missing number, wrong size, missed negation) fail with specific feedback; idiomatic 'one moment' passes " +
      JSON.stringify({ shortBad: rShortBadNum.critical?.kind, wrongNum: rWrongNum.critical?.en, missNum: rMissNum.critical?.kind, size: rWrongSize.critical?.kind, missNeg: rMissNeg.critical?.kind, keepNeg: rKeepNeg.pass, idiom: rIdiomOne.pass }),
      !rShortBadNum.pass && !rWrongNum.pass && /fourteen/.test(rWrongNum.critical.en) && /twelve/.test(rWrongNum.critical.en) &&
      !rMissNum.pass && rMissNum.critical.kind === "number" && !rWrongSize.pass && rWrongSize.critical.kind === "size" &&
      !rMissNeg.pass && rMissNeg.critical.kind === "negation" && rKeepNeg.pass && rIdiomOne.pass);

    const rPricePeriod = kw.check(["four", "fifty"], ["that'll be four fifty"], false, { target: "That'll be four fifty." });
    const rPhoneDigits = kw.check(["phone number", ["306 555 0142", "three oh six five five five oh one four two"]], ["my phone number is three oh six five five five oh one four two"], false, { target: "My phone number is 306-555-0142." });
    const rHalfPast = kw.check(["meeting", ["thursday at 3:30", "thursday at half past three"]], ["the meeting is on thursday at half past three"], false, { target: "The meeting is on Thursday at 3:30." });
    const rQuarterAfter = kw.check(["quarter", "twelve"], ["a quarter after twelve"], false, { target: "It's a quarter past twelve." });
    const rWrongNegItem = kw.check(["no", "onions", "please"], ["no butter please"], false, { target: "No onions, please." });
    const rMergedQty = kw.check(["two", "lattes", "one", "mocha"], ["twenty one lattes and a mocha"], false, { target: "Two lattes and one mocha." });
    const rConvOh = kw.check(["two", "lattes", "one", "mocha"], ["oh, two lattes, one mocha"], false, { target: "Two lattes and one mocha." });
    const rAllergicAlt = kw.check(["no", ["allergies", "allergic"]], ["no, he isn't allergic"], false, { target: "No allergies." });
    const rDoesNotHave = kw.check(["no", ["allergies", "allergic"]], ["no, he does not have any allergies"], false, { target: "No, he has no allergies." });
    const rPosAllergy = kw.check(["no", ["allergies", "allergic"]], ["no, he is allergic to penicillin"], false, { target: "No, he has no allergies." });
    const rPhoneGrouped = kw.check(["778", "555", "1234"], ["778-555-1234"], false, { target: "seven seven eight, five five five, one two three four" });
    const rFourZeroFive = kw.check(["four", ["oh", "zero"], "five"], ["four zero five"], false, { target: "four oh five" });
    const rEightO5 = kw.check(["eight", ["oh", "o", "zero"], "five"], ["eight o five"], false, { target: "eight oh five" });
    const rEight05Colon = kw.check([["8:05", "eight oh five"]], ["8:05"], false, { target: "eight oh five" });
    const rPrice950 = kw.check(["total", "nine", "fifty", "receipt"], ["the total is $950 here is your receipt"], false, { target: "The total is nine fifty. Here is your receipt." });
    const rCode472 = kw.check(["order", ["472", "four seven two"]], ["order 472"], false, { target: "Order four seven two." });
    const rCode4217 = kw.check(["code", ["4217", "four two one seven"]], ["the code is 4217"], false, { target: "The code is four two one seven." });
    const rYear1990 = kw.check([["1990", "nineteen ninety"]], ["May 5, nineteen ninety"], false, { target: "May 5, 1990." });
    check("FIX-ux matcher edge cases: period-ended price, phone digits, short codes/years, half-past/quarter-after, conversational 'oh', allergy alt/denial, spoken zero/early times pass; merged quantities, $950 vs $9.50, positive allergy, and wrong negated item fail " +
      JSON.stringify({ price: rPricePeriod.pass, phone: rPhoneDigits.pass, phoneGrp: rPhoneGrouped.pass, c472: rCode472.pass, c4217: rCode4217.pass, y1990: rYear1990.pass, zero: rFourZeroFive.pass, o5: rEightO5.pass, c05: rEight05Colon.pass, half: rHalfPast.pass, qAfter: rQuarterAfter.pass, convOh: rConvOh.pass, allergic: rAllergicAlt.pass, doesNot: rDoesNotHave.pass, p950: [rPrice950.pass, rPrice950.critical?.kind], posAllergy: [rPosAllergy.pass, rPosAllergy.critical?.kind], merged: [rMergedQty.pass, rMergedQty.critical?.kind], wrongNeg: [rWrongNegItem.pass, rWrongNegItem.critical?.kind] }),
      rPricePeriod.pass && rPhoneDigits.pass && rPhoneGrouped.pass && rCode472.pass && rCode4217.pass && rYear1990.pass && rFourZeroFive.pass && rEightO5.pass && rEight05Colon.pass && rHalfPast.pass && rQuarterAfter.pass && rConvOh.pass && rAllergicAlt.pass && rDoesNotHave.pass &&
      !rPrice950.pass && rPrice950.critical?.kind === "number" &&
      !rPosAllergy.pass && rPosAllergy.critical?.kind === "negation" &&
      !rMergedQty.pass && rMergedQty.critical?.kind === "number" && !rWrongNegItem.pass && rWrongNegItem.critical?.kind === "negation");

    // 2. Supported self-pass vs Standard + Level track unaided()
    const cc = await loadPack("cafe-counter");
    const rp1 = cc.roleplays[0];
    const allSelf = rp1.turns.map(() => ({ self: true, pass: true }));
    const fbSup = buildFeedback(rp1, allSelf, 1);
    const fbStd = buildFeedback(rp1, allSelf, 2);
    check("FIX-ux tracks: Supported self-pass reaches goal (Survival) but never counts as unaided (Level); Standard self-pass does not reach " +
      JSON.stringify({ sup: fbSup.reached, std: fbStd.reached, unaidedSup: unaided(fbSup, 1), unaidedStd: unaided(fbStd, 2) }),
      fbSup.reached === true && fbStd.reached === false && unaided(fbSup, 1) === false && unaided(fbStd, 2) === false);

    // 3. Small bundle: Sarah → Ben in cafe-counter p-31, "Practised with help" copy in whyDue
    const p31 = cc.phrases.find(p => p.id === "31");
    const fakeState = { learn: { log: [{ packId: "cafe-counter", phraseId: "2", errorType: "roleplay", date: new Date().toISOString() }], older: { total: 0, byType: {} }, items: {} } };
    const wd = whyDue("cafe-counter/2", {}, fakeState);
    check("FIX-ux small bundle: cafe-counter p-31 says Ben (not Sarah), and whyDue uses 'Practised with help' copy " + JSON.stringify({ p31: p31.en, wd: wd.en }),
      /Ben/.test(p31.en) && !/Sarah/.test(p31.en) && /Ben/.test(p31.vi) && /Practised with help/.test(wd.en) && !/missed/i.test(wd.en));

    // 4. Real-path sticky action bar across every lesson step + Review + Placement
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 10000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(30); return fn(); };
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    const view = document.createElement("div"); view.className = "view"; document.body.appendChild(view);
    try {
      proto.play = function () { setTimeout(() => this.dispatchEvent(new Event("ended")), 5); return Promise.resolve(); };
      if (synth) synth.speak = u => { setTimeout(() => u.onend && u.onend(), 5); };
      const checkBar = (name, rootEl) => {
        const b = rootEl.querySelector(".action-bar");
        const btns = b ? [...b.querySelectorAll(".btn")].filter(x => !x.hidden) : [];
        return { name, has: !!b, sticky: b ? getComputedStyle(b).position : "", btns: btns.length, tall: btns.every(x => x.getBoundingClientRect().height >= 56) };
      };
      const audits = [];
      // Scene card
      let run = runLesson(view, cc, { onExit() {} });
      await until(() => view.querySelector("#scene-go"));
      audits.push(checkBar("scene", view));
      run.destroy();
      // Every individual step
      for (const stepId of ["words", "chunks", "listenPick", "wordOrder", "shadow", "speechCheck", "sos"]) {
        run = runLesson(view, cc, { steps: [stepId], noScene: true, onExit() {} });
        await until(() => view.querySelector(".action-bar"));
        if (stepId === "wordOrder") {
          // Tap tiles until #wo-next appears in #wo-bar
          for (let k = 0; k < 12; k++) {
            const t = view.querySelector("[data-t]:not([disabled])");
            if (!t) break;
            t.click();
          }
          await until(() => view.querySelector("#wo-bar .btn"));
        }
        audits.push(checkBar(stepId, view));
        run.destroy();
      }
      // Placement intro
      const pl = await renderPlacement(view, () => {});
      await until(() => view.querySelector("#pl-bar"));
      audits.push(checkBar("placement", view));
      pl.destroy();
      // Review card
      srs.add("cafe-counter", "2");
      await renderReview(view, () => {});
      await until(() => view.querySelector("#rv-bar"));
      audits.push(checkBar("review", view));
      const allSticky = audits.every(a => a.has && a.sticky === "sticky" && a.btns >= 1 && a.tall);
      check("FIX-ux sticky bars: every lesson step, Placement, and Review renders a sticky .action-bar with ≥56px buttons " + JSON.stringify(audits), allSticky);
    } finally {
      proto.play = realPlay; if (synth) synth.speak = realSpeak;
      view.remove();
    }
  }

  // ---- ENH-1: Fixes 1–6 + Enhancements 8–10 ----
  {
    const config = await import("../js/admin-config.js");
    const srs = await import("../js/srs.js");
    const { renderHome } = await import("../js/ui/home.js");
    const { renderMap } = await import("../js/ui/map.js");
    const { renderPacks, renderPack } = await import("../js/ui/packs.js");
    const { renderPicker } = await import("../js/ui/profiles.js");
    const { renderReview } = await import("../js/ui/review.js");
    const { goodSay } = await import("../js/ui/motion.js");
    const { buildFeedback, pickTakeaway } = await import("../js/engine/roleplay-feedback.js");
    const { runLesson, lessonSteps } = await import("../js/engine/lesson-engine.js");
    const { ANTICIPATION_SEC } = await import("../js/engine/steps/speech-check.js");
    const { noteEvent } = await import("../js/learning/mistakes.js");
    const { readyToReview } = await import("../js/learning/weakness.js");
    const { loadAllPacks, loadPack } = await import("../js/content-loader.js");

    const view = document.createElement("div");
    view.style.cssText = "width:375px;max-width:375px;margin:0 auto;";
    document.body.prepend(view);
    const proto = HTMLMediaElement.prototype, realPlay = proto.play;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak;
    const until = (fn, ms = 3000) => new Promise(res => {
      const t0 = performance.now();
      (function poll() { if (fn() || performance.now() - t0 > ms) return res(); setTimeout(poll, 15); })();
    });
    const prevId = storage.activeId();
    try {
      proto.play = () => Promise.resolve();
      if (synth) synth.speak = () => {};

      // Fix 1: Track headings on Home, Situations (Full + Simple), and Map (Full + Simple), consistent order: cafe, westos, market, bakery, regina.
      config.setProfile(prevId, "simple_mode", undefined);
      await renderHome(view, () => {});
      const homeOrder = [...view.querySelectorAll("[data-track]")].map(s => s.dataset.track).join(",");
      const homeW = view.querySelectorAll("#home-track-westos [data-pack]").length;
      const homeWHead = (view.querySelector("#home-track-westos .track-h") || {}).textContent || "";
      const homeM = view.querySelectorAll("#home-track-market [data-pack]").length;
      const homeMHead = (view.querySelector("#home-track-market .track-h") || {}).textContent || "";
      const homeB = view.querySelectorAll("#home-track-bakery [data-pack]").length;
      const homeBHead = (view.querySelector("#home-track-bakery .track-h") || {}).textContent || "";
      await renderMap(view, () => {});
      const mapOrder = [...view.querySelectorAll("#map-foundations, #map-cafe, #map-westos, #map-market, #map-bakery, #map-street")].map(s => s.id).join(",");
      const mapW = view.querySelectorAll("#map-westos [data-pack]").length;
      const mapM = view.querySelectorAll("#map-market [data-pack]").length;
      const mapB = view.querySelectorAll("#map-bakery [data-pack]").length;
      const mapStreetHasW = [...view.querySelectorAll("#map-street [data-pack]")].some(b => /^westos-/.test(b.dataset.pack));
      const mapStreetHasM = [...view.querySelectorAll("#map-street [data-pack]")].some(b => /^market-/.test(b.dataset.pack));
      const mapStreetHasB = [...view.querySelectorAll("#map-street [data-pack]")].some(b => /^bakery-/.test(b.dataset.pack));
      config.setProfile(prevId, "simple_mode", true);
      await renderMap(view, () => {});
      const mapSimpleW = view.querySelectorAll("#map-westos [data-pack]").length;
      const mapSimpleM = view.querySelectorAll("#map-market [data-pack]").length;
      const mapSimpleB = view.querySelectorAll("#map-bakery [data-pack]").length;
      await renderPacks(view, () => {});
      const packsSimpleOrder = [...view.querySelectorAll("[data-track]")].map(s => s.dataset.track).join(",");
      const packsSimpleW = view.querySelectorAll("#packs-track-westos [data-id]").length;
      const packsSimpleM = view.querySelectorAll("#packs-track-market [data-id]").length;
      const packsSimpleB = view.querySelectorAll("#packs-track-bakery [data-id]").length;
      config.setProfile(prevId, "simple_mode", undefined);
      check("ENH-1 Fix 1 (Westos + Supermarket + Bakery track headings): Home, Map (Full+Simple), and Situations group Westos 1–16, Supermarket 1–14, and Bakery 1–14 under labelled sections consistently " +
        JSON.stringify({ homeOrder, homeW, homeM, homeB, mapOrder, mapW, mapM, mapB, mapStreetHasW, mapStreetHasM, mapStreetHasB, mapSimpleW, mapSimpleM, mapSimpleB, packsSimpleOrder, packsSimpleW, packsSimpleM, packsSimpleB }),
        homeOrder === "foundations,cafe,westos,market,bakery,regina" && homeW === 16 && /Westos Pizza/.test(homeWHead) &&
        homeM === 14 && /Supermarket/.test(homeMHead) &&
        homeB === 14 && /Bakery/.test(homeBHead) && /Tiệm bánh/.test(homeBHead) &&
        mapOrder === "map-foundations,map-cafe,map-westos,map-market,map-bakery,map-street" && mapW === 16 && mapM === 14 && mapB === 14 && !mapStreetHasW && !mapStreetHasM && !mapStreetHasB && mapSimpleW === 16 && mapSimpleM === 14 && mapSimpleB === 14 &&
        packsSimpleOrder === "foundations,cafe,westos,market,bakery,regina" && packsSimpleW === 16 && packsSimpleM === 14 && packsSimpleB === 14);

      // Fix 2: Track-aware success copy (no café copy in Westos, Supermarket, Bakery, or Around Regina).
      const sayCafe = goodSay("cafe-counter").map(x => x[0]).join(" | ");
      const sayWestos = goodSay("westos-01").map(x => x[0]).join(" | ");
      const sayMarket = goodSay("market-01").map(x => x[0]).join(" | ");
      const sayBakery = goodSay("bakery-01").map(x => x[0]).join(" | ");
      const sayLife = goodSay("life-bus").map(x => x[0]).join(" | ");
      check("ENH-1 Fix 2 (track-aware success copy): café copy only in café packs, never in Westos, Supermarket, Bakery, or Around Regina " +
        JSON.stringify({ sayCafe, sayWestos, sayMarket, sayBakery, sayLife }),
        /caf[eé]/i.test(sayCafe) && !/caf[eé]/i.test(sayWestos) && !/caf[eé]/i.test(sayMarket) && !/caf[eé]/i.test(sayBakery) && !/caf[eé]/i.test(sayLife) && /Westos/.test(sayWestos) && /store/i.test(sayMarket) && /bakery/i.test(sayBakery));

      // Fix 3: Honest role-play feedback when SOS is used; self-pass counts at Supported only.
      const w01 = await loadPack("westos-01");
      const rp0 = w01.roleplays[0];
      const twoTurns = { ...rp0, turns: rp0.turns.slice(0, 2) };
      const fbSos = buildFeedback(twoTurns, [{ pass: true, attempts: 1, firstPass: true }, { pass: true, attempts: 1, firstPass: true, sos: true }], 1);
      const fbClean = buildFeedback(twoTurns, [{ pass: true, attempts: 1, firstPass: true }, { pass: true, attempts: 1, firstPass: true }], 1);
      const fbSelf1 = buildFeedback(twoTurns, [{ self: true, pass: true }, { self: true, pass: true }], 1);
      const fbSelf2 = buildFeedback(twoTurns, [{ self: true, pass: true }, { self: true, pass: true }], 2);
      const sosText = fbSos.well.map(w => w.en + " " + w.vi).join(" | ");
      const cleanText = fbClean.well.map(w => w.en).join(" | ");
      check("ENH-1 Fix 3 (honest role-play feedback): SOS use never claims unaided, adds SOS line to practice; self-pass counts at Supported (level 1) only " +
        JSON.stringify({ sosText, practice: fbSos.practice.length, self1: fbSelf1.reached, self2: fbSelf2.reached }),
        !/didn't need any hints|không cần gợi ý/i.test(sosText) && /didn't need any hints/i.test(cleanText) &&
        fbSos.practice.some(p => /SOS|cứu nguy/i.test(p.reason.en + p.reason.vi)) && fbSelf1.reached === true && fbSelf2.reached === false);

      // Fix 4: Step count consistency between pack intro, scene card, and in-lesson progress header.
      const expectedW = lessonSteps(w01).length;
      await renderPack(view, () => {}, "westos-01");
      const pkSteps = Number((view.querySelector("#pk-start") || {}).dataset.steps || 0);
      let run = runLesson(view, w01, { onExit() {} });
      const scnSteps = Number((view.querySelector("#scn-steps") || {}).dataset.steps || 0);
      view.querySelector("#scene-go").click();
      const hdrText = (view.querySelector("#lesson-step") || {}).textContent || "";
      run.destroy();
      const noWords = Object.assign({}, w01, { words: [] });
      const expectedNoW = lessonSteps(noWords).length;
      run = runLesson(view, noWords, { onExit() {} });
      const scnNoW = Number((view.querySelector("#scn-steps") || {}).dataset.steps || 0);
      view.querySelector("#scene-go").click();
      const hdrNoW = (view.querySelector("#lesson-step") || {}).textContent || "";
      run.destroy();
      check("ENH-1 Fix 4 (step count consistency): pack intro, scene card, and in-lesson header all match real step count " +
        JSON.stringify({ expectedW, pkSteps, scnSteps, hdrText, expectedNoW, scnNoW, hdrNoW }),
        expectedW === 9 && pkSteps === 9 && scnSteps === 9 && hdrText.startsWith("1/9") &&
        expectedNoW === 8 && scnNoW === 8 && hdrNoW.startsWith("1/8"));

      // Fix 5: Guest entry reachable with 6 saved profiles in BOTH Full and Simple picker.
      const created = [];
      try {
        while (storage.profiles().length < storage.MAX_PROFILES) {
          const id = storage.createProfile({ name: "Seed " + (storage.profiles().length + 1), avatar: "tea" });
          created.push(id);
        }
        renderPicker(view, () => {});
        const fullAdd = view.querySelector("#pk-add");
        const full6 = { count: storage.profiles().length, guest: !!view.querySelector("#pk-guest"), addDisabled: !!(fullAdd && fullAdd.disabled) };
        config.setProfile(created[0] || prevId, "simple_mode", true);
        renderPicker(view, () => {});
        const simpAdd = view.querySelector("#pk-add");
        const simple6 = { count: storage.profiles().length, guest: !!view.querySelector("#pk-guest"), addDisabled: !!(simpAdd && simpAdd.disabled) };
        config.setProfile(created[0] || prevId, "simple_mode", undefined);
        check("ENH-1 Fix 5 (Guest entry with 6 profiles): Guest button is always reachable with 6 profiles in Full and Simple picker (Add someone disabled at cap) " +
          JSON.stringify({ full6, simple6 }),
          full6.count === 6 && full6.guest && full6.addDisabled && simple6.count === 6 && simple6.guest && simple6.addDisabled);
      } finally {
        created.forEach(id => storage.deleteProfile(id));
        if (prevId && storage.profiles().some(p => p.id === prevId)) storage.activate(prevId);
      }

      // Fix 6: Sticky action bar clearance (margin-top >= 20px, border-top separator, no obscuring upward shadow).
      run = runLesson(view, w01, { steps: ["sos"], onExit() {} });
      const barEl = view.querySelector(".action-bar");
      const barCs = barEl ? getComputedStyle(barEl) : null;
      const bodyCs = getComputedStyle(view.querySelector(".lesson-body"));
      const btnH = barEl && barEl.querySelector(".btn") ? barEl.querySelector(".btn").getBoundingClientRect().height : 0;
      run.destroy();
      check("ENH-1 Fix 6 (sticky bar clearance): .action-bar has >=20px top margin, scroll-padding-bottom, and >=56px button " +
        JSON.stringify({ mt: barCs && barCs.marginTop, spb: bodyCs.scrollPaddingBottom, btnH }),
        barCs && parseFloat(barCs.marginTop) >= 20 && parseFloat(bodyCs.scrollPaddingBottom) >= 80 && btnH >= 56);

      // Enhancement 8: Anticipation pause in Say it (Full + Simple): non-blocking, tap-to-skip, no scoring.
      const testSayIt = async simpleMode => {
        config.setProfile(prevId, "simple_mode", simpleMode ? true : undefined);
        const r = runLesson(view, w01, { steps: ["speechCheck"], onExit() {} });
        const waitBtn = view.querySelector("#sc-wait");
        const duringPause = {
          shown: !!waitBtn && !waitBtn.hidden,
          sec: waitBtn ? Number(waitBtn.dataset.left) : 0,
          canSay: !!view.querySelector("#sc-done"),
          canType: !!view.querySelector("#sc-type"),
          noScore: !/%|score|điểm/i.test(view.textContent),
        };
        if (waitBtn) waitBtn.click(); // tap to skip -> reveals model immediately
        const afterSkip = { hidden: !waitBtn || waitBtn.hidden, modelShown: !!view.querySelector("#sc-model .phrase") };
        r.destroy();
        config.setProfile(prevId, "simple_mode", undefined);
        return { duringPause, afterSkip };
      };
      const antFull = await testSayIt(false);
      const antSimple = await testSayIt(true);
      check("ENH-1 Enh 8 (anticipation pause): Say it shows 4s calm countdown with tap-to-skip and non-blocking I said it / Type it in Full and Simple " +
        JSON.stringify({ antFull, antSimple }),
        ANTICIPATION_SEC >= 3 && ANTICIPATION_SEC <= 5 &&
        antFull.duringPause.shown && antFull.duringPause.sec === ANTICIPATION_SEC && antFull.duringPause.canSay && antFull.duringPause.canType && antFull.duringPause.noScore &&
        antFull.afterSkip.hidden && antFull.afterSkip.modelShown &&
        antSimple.duringPause.shown && antSimple.duringPause.canSay && antSimple.duringPause.canType && antSimple.afterSkip.modelShown);

      // Enhancement 9: One-takeaway feedback (priority: number > sound > phrase > help; clean -> null -> positive line).
      const tkNum = pickTakeaway(twoTurns, [{ pass: false, missing: ["two"] }, { pass: true, sos: true }], w01);
      const tkSnd = pickTakeaway(twoTurns, [{ pass: false, missing: ["pizzas"] }, { pass: true, sos: true }], w01);
      const tkHelp = pickTakeaway(twoTurns, [{ pass: true, firstPass: true }, { pass: true, firstPass: true, sos: true }], w01);
      const tkClean = pickTakeaway(twoTurns, [{ pass: true, firstPass: true }, { pass: true, firstPass: true }], w01);
      check("ENH-1 Enh 9 (one-takeaway feedback): picks exactly one focus point (number > sound > help) or null when clean " +
        JSON.stringify({ num: tkNum && tkNum.kind, snd: tkSnd && tkSnd.kind, help: tkHelp && tkHelp.kind, clean: tkClean }),
        tkNum && tkNum.kind === "number" && tkSnd && tkSnd.kind === "sound" && tkHelp && tkHelp.kind === "help" && tkClean === null);

      // Enhancement 10: Difficult-words "Ready to review" queue in Review (Full + Simple), positive label, cap/order intact.
      const p0 = w01.phrases[0];
      noteEvent({ kind: "speechCheck", packId: w01.id, phraseId: p0.id, expected: p0.en, got: "wrong", meaning: p0.vi, pass: false });
      noteEvent({ kind: "speechCheck", packId: w01.id, phraseId: p0.id, expected: p0.en, got: "wrong again", meaning: p0.vi, pass: false });
      const rqList = readyToReview(storage.state);
      await renderReview(view, () => {});
      const rqFull = view.querySelector("#rv-ready-queue");
      const rqFullTxt = rqFull ? rqFull.textContent : "";
      config.setProfile(prevId, "simple_mode", true);
      await renderReview(view, () => {});
      const rqSimple = view.querySelector("#rv-ready-queue");
      const rqSimpleTxt = rqSimple ? rqSimple.textContent : "";
      config.setProfile(prevId, "simple_mode", undefined);
      // Verify Review cap/order rules still hold (20-card cap, WORD_SLOTS=8, never-reviewed word cards lead).
      const dueCap = srs.dueKeys(20, (await loadAllPacks()).map(p => p.id));
      check("ENH-1 Enh 10 (difficult-words Ready to review queue): surfaces positively in Full & Simple Review, never 'wrong words', Review cap/WORD_SLOTS intact " +
        JSON.stringify({ rqCount: rqList.length, hasFull: !!rqFull, hasSimple: !!rqSimple, cap: dueCap.length, wordSlots: srs.WORD_SLOTS }),
        rqList.length >= 1 && !!rqFull && !!rqSimple && /Ready to review|Sẵn sàng ôn lại/.test(rqFullTxt) && /Ready to review|Sẵn sàng ôn lại/.test(rqSimpleTxt) &&
        !/wrong words/i.test(rqFullTxt + rqSimpleTxt) && dueCap.length <= 20 && srs.WORD_SLOTS === 8);

      // Devin Review regression guards: #/drill/ready route, simple_picker_guest=false toggle, unsupported SR anticipation pause.
      let readyTarget = "";
      await renderReview(view, h => { readyTarget = h; });
      const rbtn = view.querySelector("#rv-ready-go");
      if (rbtn) rbtn.click();
      const spId = (storage.profiles()[0] || {}).id || prevId;
      config.setProfile(spId, "simple_mode", true);
      config.setGlobal("simple_picker_guest", false);
      renderPicker(view, () => {});
      const hiddenWhenOff = !view.querySelector("#pk-guest");
      config.setGlobal("simple_picker_guest", undefined);
      config.setProfile(spId, "simple_mode", undefined);
      const SR1 = window.SpeechRecognition, SR2 = window.webkitSpeechRecognition;
      window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;
      let unsupShown = false;
      try {
        const rUnsup = runLesson(view, w01, { steps: ["speechCheck"], onExit() {} });
        const wb = view.querySelector("#sc-wait");
        unsupShown = !!wb && !wb.hidden && !!view.querySelector("#sc-done") && !!view.querySelector("#sc-type");
        rUnsup.destroy();
      } finally { window.SpeechRecognition = SR1; window.webkitSpeechRecognition = SR2; }
      check("ENH-1 review guards: #rv-ready-go -> #/drill/ready, simple_picker_guest=false hides Guest, anticipation pause runs without SpeechRecognition " +
        JSON.stringify({ readyTarget, hiddenWhenOff, unsupShown }),
        readyTarget === "#/drill/ready" && hiddenWhenOff && unsupShown);
    } finally {
      config.setProfile(prevId, "simple_mode", undefined);
      proto.play = realPlay; if (synth) synth.speak = realSpeak;
      view.remove();
    }
  }

  // ---- FIX-onboarding: never trap learner, no forced redirect, CTA above fold at 375x667, Simple Review tab parity, picker Add someone + Guest, track-neutral copy ----
  {
    const config = await import("../js/admin-config.js");
    const { entryHash } = await import("../js/learning/placement.js");
    const { renderPicker } = await import("../js/ui/profiles.js");
    const { renderLanding } = await import("../js/ui/landing.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 12000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(40); return fn(); };
    const snap = localStorage.getItem("talkready.v2");
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;left:0;top:0;width:375px;height:667px;border:0;z-index:9999;background:#fff;";
    document.body.appendChild(frame);
    try {
      // Unit check Fix 2: entryHash offers placement once on #/, never intercepts #/home #/map #/review #/packs #/me before or after Skip.
      storage.startGuest();
      const firstEntry = entryHash("#/", false);
      const beforeSkip = ["#/home", "#/map", "#/review", "#/packs", "#/me"].map(h => entryHash(h, false));
      storage.state.learn = { ...(storage.state.learn || {}), placementOffered: true };
      const afterSkipEntry = entryHash("#/", false);
      const afterSkipDeep = ["#/home", "#/map", "#/review", "#/packs", "#/me"].map(h => entryHash(h, false));
      check("FIX-onboarding Fix 2 (entryHash): offers placement once on #/, never intercepts #/home #/map #/review #/packs #/me before or after Skip " +
        JSON.stringify({ firstEntry, beforeSkip, afterSkipEntry, afterSkipDeep }),
        firstEntry === "#/placement" && afterSkipEntry === "#/home" &&
        beforeSkip.join(",") === "#/home,#/map,#/review,#/packs,#/me" &&
        afterSkipDeep.join(",") === "#/home,#/map,#/review,#/packs,#/me");

      // Unit check Fix 5: Switch picker shows Add someone + Guest in both Full and Simple mode (and admin toggle still hides Guest).
      const pEl = document.createElement("div");
      const p0 = storage.profiles()[0];
      renderPicker(pEl, () => {});
      const fullAdd = pEl.querySelector("#pk-add"), fullGuest = pEl.querySelector("#pk-guest");
      if (p0) config.setProfile(p0.id, "simple_mode", true);
      renderPicker(pEl, () => {});
      const simpleAdd = pEl.querySelector("#pk-add"), simpleGuest = pEl.querySelector("#pk-guest");
      config.setGlobal("simple_picker_guest", false);
      renderPicker(pEl, () => {});
      const simpleGuestOff = !pEl.querySelector("#pk-guest") && !!pEl.querySelector("#pk-add");
      config.setGlobal("simple_picker_guest", undefined);
      if (p0) config.setProfile(p0.id, "simple_mode", undefined);
      check("FIX-onboarding Fix 5 (picker completeness): Add someone + Guest present in Full and Simple picker, admin toggle still hides Guest " +
        JSON.stringify({ fullAdd: fullAdd && fullAdd.textContent, fullGuest: !!fullGuest, simpleAdd: simpleAdd && simpleAdd.textContent, simpleGuest: !!simpleGuest, simpleGuestOff }),
        !!fullAdd && /Add someone|Thêm người/.test(fullAdd.textContent) && !!fullGuest &&
        !!simpleAdd && /Add someone|Thêm người/.test(simpleAdd.textContent) && !!simpleGuest && simpleGuestOff);

      // Unit check Fix 6: Track-neutral landing copy mentioning workplace English, café and Westos/pizza.
      const lEl = document.createElement("div");
      await renderLanding(lEl, () => {});
      const h1Txt = (lEl.querySelector("h1") || {}).textContent || "";
      const heroTxt = (lEl.querySelector(".hero") || {}).textContent || "";
      check("FIX-onboarding Fix 6 (track-neutral landing copy): hero is workplace English mentioning café and Westos Pizza, not café-only " +
        JSON.stringify({ h1Txt }),
        !/Practise real café English/i.test(h1Txt) && /workplace English/i.test(h1Txt) && /café/i.test(heroTxt) && /Westos|pizza/i.test(heroTxt));

      // Live 375x667 app checks for Fixes 1, 2, 3, 4: fresh Guest state in real index.html.
      localStorage.removeItem("talkready.v2");
      frame.src = "../index.html#/profiles";
      const doc = () => frame.contentDocument;
      const win = () => frame.contentWindow;
      await until(() => doc() && doc().querySelector("#pk-guest"));
      doc().querySelector("#pk-guest").click();
      // First entry offers placement -> Skip -> lands on Home with tabs + welcome card.
      await until(() => doc().querySelector("#pl-skip"));
      doc().querySelector("#pl-skip").click();
      await until(() => doc().querySelector("#home-start"));
      const skipHash = win().location.hash;
      const hasWelcomeCard = !!doc().querySelector("#home-welcome");
      const homeTabsVis = win().getComputedStyle(doc().querySelector("#tabs")).display !== "none";
      // Deep links not intercepted after Skip.
      win().location.hash = "#/map";
      await until(() => doc().querySelector(".map-screen, #map-svg, .map-node, h1"));
      const mapHash = win().location.hash;
      win().location.hash = "#/review";
      await until(() => doc().querySelector("#rv-box, #rv-phrases, .review, h1"));
      const revHash = win().location.hash;
      check("FIX-onboarding Fix 2 (live after Skip): Skip lands on #/home with tabs and welcome card; #/map and #/review deep links not intercepted " +
        JSON.stringify({ skipHash, hasWelcomeCard, homeTabsVis, mapHash, revHash }),
        skipHash === "#/home" && hasWelcomeCard && homeTabsVis && mapHash === "#/map" && revHash === "#/review");

      // Fix 1 & Fix 3: Fresh Guest on #/start sees 4 tabs and #ld-start visible at 375x667 without scrolling; #/welcome also sees 4 tabs and can tap away.
      win().location.hash = "#/start";
      await until(() => doc().querySelector("#ld-start"));
      win().scrollTo(0, 0);
      await wait(80);
      const startNoTabs = doc().body.classList.contains("no-tabs");
      const tabsEl = doc().querySelector("#tabs");
      const tabsRect = tabsEl.getBoundingClientRect();
      const tabLinks = [...tabsEl.querySelectorAll("a")];
      const all4Vis = tabLinks.length === 4 && tabLinks.every(a => win().getComputedStyle(a).display !== "none" && a.getBoundingClientRect().height >= 56);
      const ctaRect = doc().querySelector("#ld-start").getBoundingClientRect();
      const ctaAboveFold = win().scrollY === 0 && ctaRect.top >= 0 && ctaRect.bottom <= 667 && ctaRect.bottom <= tabsRect.top + 2 && ctaRect.height >= 56;
      // Navigate to #/welcome and verify tabs are visible & tappable.
      win().location.hash = "#/welcome";
      await until(() => doc().querySelector("#hook-box"));
      const welcomeNoTabs = doc().body.classList.contains("no-tabs");
      const welcomeTabsVis = win().getComputedStyle(tabsEl).display !== "none";
      tabsEl.querySelector('a[data-tab="packs"]').click();
      await until(() => win().location.hash === "#/packs");
      const escapedToPacks = win().location.hash === "#/packs";
      check("FIX-onboarding Fix 1 (never trap learner): 4 tabs visible & tappable on #/start and #/welcome for fresh Guest, tapping Situations escapes " +
        JSON.stringify({ startNoTabs, all4Vis, welcomeNoTabs, welcomeTabsVis, escapedToPacks }),
        !startNoTabs && all4Vis && !welcomeNoTabs && welcomeTabsVis && escapedToPacks);
      check("FIX-onboarding Fix 3 (CTA above fold 375x667): #ld-start visible at scrollY=0 without scrolling, above tab bar, height >= 56px " +
        JSON.stringify({ top: Math.round(ctaRect.top), bottom: Math.round(ctaRect.bottom), height: Math.round(ctaRect.height), tabsTop: Math.round(tabsRect.top) }),
        ctaAboveFold);

      // Fix 4: Simple mode has Review tab visible & tappable; Simple Home / Map / Review all reachable.
      doc().documentElement.classList.add("simple-mode");
      await wait(40);
      const revTab = tabsEl.querySelector('a[data-tab="review"]');
      const revTabCs = win().getComputedStyle(revTab);
      const revTabRect = revTab.getBoundingClientRect();
      const simpleReviewTabVis = revTabCs.display !== "none" && revTabRect.width > 40 && revTabRect.height >= 56;
      revTab.click();
      await until(() => win().location.hash === "#/review");
      const simpleRevReached = win().location.hash === "#/review";
      doc().documentElement.classList.remove("simple-mode");
      check("FIX-onboarding Fix 4 (Simple Review tab parity): Review tab visible in html.simple-mode (4-col bar) and navigates to #/review " +
        JSON.stringify({ display: revTabCs.display, w: Math.round(revTabRect.width), h: Math.round(revTabRect.height), simpleRevReached }),
        simpleReviewTabVis && simpleRevReached);

      // Devin Review guards: practiceCounts after placement skip, and renderOnboarding returns destroy() handle.
      const { practiceCounts } = await import("../js/practice-clock.js");
      const { renderOnboarding } = await import("../js/ui/onboarding.js");
      storage.startGuest();
      const countsBeforeSkip = practiceCounts();
      storage.state.learn = { ...(storage.state.learn || {}), placementOffered: true };
      const countsAfterSkip = practiceCounts();
      const obEl = document.createElement("div");
      const obHandle = await renderOnboarding(obEl, () => {});
      const hasDestroy = !!obHandle && typeof obHandle.destroy === "function";
      if (hasDestroy) obHandle.destroy();
      check("FIX-onboarding review guards: practiceCounts true after placement skip (Full mode), renderOnboarding returns destroy() handle " +
        JSON.stringify({ countsBeforeSkip, countsAfterSkip, hasDestroy }),
        !countsBeforeSkip && countsAfterSkip && hasDestroy);
    } finally {
      frame.remove();
      if (snap !== null) localStorage.setItem("talkready.v2", snap); else localStorage.removeItem("talkready.v2");
    }
  }

  // ---- FIX-audio-progress: mid-lesson resume, Guest session-only resume, pagehide flush, reliable ✕ exit, audio stop, backup labels ----
  {
    const { runLesson, packProgress } = await import("../js/engine/lesson-engine.js");
    const { renderPack } = await import("../js/ui/packs.js");
    const { renderMe } = await import("../js/ui/me.js");
    const { playLine, stopAudio, loadManifest } = await import("../js/speech/audio.js");
    const { stop: stopSpeech } = await import("../js/speech/tts.js");
    const recorder = await import("../js/speech/recorder.js");
    const config = await import("../js/admin-config.js");

    const view = document.createElement("div");
    document.body.appendChild(view);
    const cafe = await loadPack("cafe-counter");
    const existing = storage.profiles();
    const pid = existing[0] ? existing[0].id : storage.createProfile({ name: "Resume Tester" }).id;
    const otherPid = existing[1] ? existing[1].id : storage.createProfile({ name: "Other Learner" }).id;
    storage.activate(pid);
    storage.clearLessonResume("cafe-counter");
    storage.state.onboarded = true;
    storage.save();

    const proto = HTMLMediaElement.prototype;
    const realPlay = proto.play, realPause = proto.pause;
    let pauseCalls = 0, playCalls = 0;
    proto.play = function () { playCalls++; return Promise.resolve(); };
    proto.pause = function () { pauseCalls++; };
    const synth = window.speechSynthesis;
    const realSpeak = synth && synth.speak, realCancel = synth && synth.cancel;
    let cancelCalls = 0;
    if (synth) { synth.speak = () => {}; synth.cancel = () => { cancelCalls++; }; }
    const realConfirm = window.confirm;
    let confirmCalls = 0;
    window.confirm = () => { confirmCalls++; return true; };

    try {
      // 1. Mid-lesson resume: persist synchronously per profile+pack on step & sub-step change, reload/re-enter offers Continue + Restart in Full & Simple.
      let exited = 0;
      const run1 = runLesson(view, cafe, { resume: true, noScene: true, onExit() { exited++; } });
      for (let g = 0; g < 16 && !(storage.getLessonResume("cafe-counter") && storage.getLessonResume("cafe-counter").step >= 1); g++) {
        const b = view.querySelector("#wf-known, #sc-done, #dl-next, #dl-done, #ch-next, .action-bar .btn.primary");
        if (!b) break;
        b.click();
      }
      // Also advance one sub-step if on chunks.
      const chNext = view.querySelector("#ch-next");
      if (chNext) chNext.click();
      const savedMid = storage.getLessonResume("cafe-counter");
      const rawMid = JSON.parse(localStorage.getItem("talkready.v2") || "{}").data?.[pid]?.resume?.["cafe-counter"];

      // 2. Lesson ✕ exits immediately without confirm dialog, stops audio, and preserves resume state.
      pauseCalls = 0; cancelCalls = 0; confirmCalls = 0;
      const closeBtn = view.querySelector("#lesson-close");
      const closeRect = closeBtn.getBoundingClientRect();
      const closeType = closeBtn.getAttribute("type");
      closeBtn.click();
      const afterCloseResume = storage.getLessonResume("cafe-counter");
      check("FIX-audio-progress (✕ exit): exits immediately with resume saved, no confirm dialog, audio stopped, >=56px touch target " +
        JSON.stringify({ exited, confirmCalls, cancelCalls, closeType, w: Math.round(closeRect.width), h: Math.round(closeRect.height), afterCloseResume }),
        exited === 1 && confirmCalls === 0 && cancelCalls >= 1 && closeType === "button" && closeRect.width >= 56 && closeRect.height >= 56 && !!afterCloseResume && afterCloseResume.step >= 1);

      // Re-entering pack in Full and Simple modes offers "Continue / Học tiếp" + "Start from the beginning / Học lại từ đầu".
      await renderPack(view, () => {}, "cafe-counter");
      const fullStart = view.querySelector("#pk-start");
      const fullRestart = view.querySelector("#pk-restart");
      const fullHasContinue = !!fullStart && fullStart.dataset.resume === "1" && /Continue/.test(fullStart.textContent) && /Học tiếp/.test(fullStart.textContent) && !!fullRestart;

      config.setProfile(pid, "simple_mode", true);
      await renderPack(view, () => {}, "cafe-counter");
      const simpStart = view.querySelector("#pk-start");
      const simpRestart = view.querySelector("#pk-restart");
      const simpHasContinue = !!simpStart && simpStart.dataset.resume === "1" && /Continue/.test(simpStart.textContent) && /Học tiếp/.test(simpStart.textContent) && !!simpRestart;
      config.setProfile(pid, "simple_mode", undefined);

      // Simulate reload by switching away & back (re-reads persisted state) and resuming the lesson.
      storage.activate(otherPid);
      storage.clearLessonResume("cafe-counter");
      const otherResume = storage.getLessonResume("cafe-counter"); // must be null (per-profile isolation)
      storage.activate(pid);
      const run2 = runLesson(view, cafe, { resume: true, onExit() {} });
      const resumedStepText = (view.querySelector("#lesson-step") || {}).textContent || "";
      const skippedScene = !view.querySelector("#scene-go");
      run2.destroy();
      check("FIX-audio-progress (mid-lesson resume + Simple parity): synchronous persistence, per-profile isolation, Continue/Restart in Full & Simple, resumes at saved step " +
        JSON.stringify({ savedMid, rawMid, otherResume, fullHasContinue, simpHasContinue, skippedScene, resumedStepText }),
        !!savedMid && savedMid.step >= 1 && !!rawMid && rawMid.step === savedMid.step && rawMid.sub === savedMid.sub &&
        otherResume === null && fullHasContinue && simpHasContinue && skippedScene && resumedStepText.startsWith((savedMid.step + 1) + "/"));

      // 3. Resume cleared on lesson finish + no double-credit.
      const lessonsBefore = packProgress("cafe-counter").lessons;
      const runFin = runLesson(view, cafe, { steps: ["chunks", "chunks"], resume: false, noScene: true, onExit() {} });
      storage.setLessonResume("cafe-counter", { step: 1, stepName: "chunks", sub: 0, total: 2 });
      for (let g = 0; g < 30 && !view.querySelector("#lesson-done"); g++) {
        const b = view.querySelector("#ch-next");
        if (!b) break;
        b.click();
      }
      const doneShown = !!view.querySelector("#lesson-done");
      const resumeAfterFin = storage.getLessonResume("cafe-counter");
      const rawAfterFin = JSON.parse(localStorage.getItem("talkready.v2") || "{}").data?.[pid]?.resume?.["cafe-counter"];
      const lessonsAfter = packProgress("cafe-counter").lessons;
      runFin.destroy();
      check("FIX-audio-progress (finish clears resume, no double-credit): resume deleted from state & localStorage, lessons incremented once " +
        JSON.stringify({ doneShown, resumeAfterFin, rawAfterFin, lessonsBefore, lessonsAfter }),
        doneShown && resumeAfterFin === null && rawAfterFin === undefined && lessonsAfter === lessonsBefore + 1);

      // 4. Guest session-only resume: resumes within session, never written to localStorage, fresh on new Guest session.
      storage.startGuest();
      storage.setLessonResume("cafe-counter", { step: 2, stepName: "listenPick", sub: 1, total: 7 });
      const guestInSession = storage.getLessonResume("cafe-counter");
      await renderPack(view, () => {}, "cafe-counter");
      const guestContinue = !!(view.querySelector("#pk-start") && view.querySelector("#pk-start").dataset.resume === "1");
      const rawDbGuest = localStorage.getItem("talkready.v2") || "";
      const noGuestInStorage = !rawDbGuest.includes('"guest"') && !rawDbGuest.includes("listenPick");
      storage.startGuest(); // new Guest session
      const guestAfterReset = storage.getLessonResume("cafe-counter");
      check("FIX-audio-progress (Guest session-only resume): resumes in session, never persisted to localStorage, cleared on fresh Guest session " +
        JSON.stringify({ guestInSession, guestContinue, noGuestInStorage, guestAfterReset }),
        !!guestInSession && guestInSession.step === 2 && guestContinue && noGuestInStorage && guestAfterReset === null);

      // 5. Pagehide + visibilitychange->hidden flush for saveSoon() pending writes.
      storage.activate(pid);
      const beforeSec = storage.state.practiceSeconds || 0;
      storage.state.practiceSeconds = beforeSec + 17;
      storage.saveSoon();
      const pendingBeforePagehide = storage.hasPendingSave();
      const storedBeforePagehide = JSON.parse(localStorage.getItem("talkready.v2") || "{}").data?.[pid]?.practiceSeconds;
      window.dispatchEvent(new Event("pagehide"));
      const pendingAfterPagehide = storage.hasPendingSave();
      const storedAfterPagehide = JSON.parse(localStorage.getItem("talkready.v2") || "{}").data?.[pid]?.practiceSeconds;

      storage.state.practiceSeconds = beforeSec + 29;
      storage.saveSoon();
      const origVis = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState") || Object.getOwnPropertyDescriptor(document, "visibilityState");
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      if (origVis) Object.defineProperty(document, "visibilityState", origVis);
      else delete document.visibilityState;
      const pendingAfterHidden = storage.hasPendingSave();
      const storedAfterHidden = JSON.parse(localStorage.getItem("talkready.v2") || "{}").data?.[pid]?.practiceSeconds;
      check("FIX-audio-progress (pagehide + visibilitychange->hidden flush): flushes pending saveSoon() writes immediately " +
        JSON.stringify({ pendingBeforePagehide, storedBeforePagehide, pendingAfterPagehide, storedAfterPagehide, pendingAfterHidden, storedAfterHidden }),
        pendingBeforePagehide && storedBeforePagehide !== beforeSec + 17 &&
        !pendingAfterPagehide && storedAfterPagehide === beforeSec + 17 &&
        !pendingAfterHidden && storedAfterHidden === beforeSec + 29);

      // 6. Audio stop on navigation / exit: stops prerecorded audio, recorder playback, and speech synthesis immediately; late play() resolves paused.
      await loadManifest();
      let resolveLate = null;
      proto.play = function () { playCalls++; return new Promise(r => { resolveLate = r; }); };
      pauseCalls = 0; cancelCalls = 0;
      const pAudio = playLine({ pack: "cafe-counter", ref: "d-0" });
      const pRec = recorder.play("blob:fake-rec");
      stopSpeech();
      if (resolveLate) resolveLate();
      await Promise.all([pAudio, pRec]);
      check("FIX-audio-progress (audio stop on exit/navigation): stop() immediately pauses audio + recorder playback and cancels TTS " +
        JSON.stringify({ pauseCalls, cancelCalls }),
        pauseCalls >= 2 && cancelCalls >= 1);

      // 7. Backup visibility on Me screen: EN+VI "Sao lưu tiến độ" + Safari/Home Screen note for saved profiles, hidden for Guest.
      renderMe(view, () => {});
      const meTxt = view.textContent || "";
      const hasBackupVi = /Sao lưu tiến độ/.test(meTxt) && /Safari/.test(meTxt) && /Màn hình chính/.test(meTxt) && !!view.querySelector("#me-export") && !!view.querySelector("#me-import");
      storage.startGuest();
      renderMe(view, () => {});
      const guestNoBackup = !view.querySelector("#me-export") && !view.querySelector("#me-import");
      storage.activate(pid);
      check("FIX-audio-progress (Me backup visibility): clear EN+VI 'Sao lưu tiến độ' + Safari/Home Screen note for saved profile, hidden for Guest " +
        JSON.stringify({ hasBackupVi, guestNoBackup }),
        hasBackupVi && guestNoBackup);

      // 8. Audio manifest integrity: all 1917 unique MP3 files across 71 packs have v/bytes/seconds/kbps metadata.
      const man = await (await fetch("../audio/manifest.json", { cache: "no-cache" })).json();
      const lines = Object.values(man.packs || {}).flatMap(p => Object.values(p.lines || {}));
      const uniqFiles = new Set(lines.map(e => e.file));
      const allNormalizedMeta = uniqFiles.size === 1917 && lines.every(e => e.v && e.bytes > 0 && e.seconds > 0 && e.kbps >= 32);
      check("FIX-audio-progress (audio manifest): 1917 normalized MP3 files across 71 packs with v/bytes/seconds/kbps metadata " +
        JSON.stringify({ packs: Object.keys(man.packs || {}).length, uniqueFiles: uniqFiles.size, allNormalizedMeta }),
        allNormalizedMeta);

      // 9. v68 QA residual 1: Guest Me & Home hero greet as Guest/Khách (never a saved profile's name).
      const { homeHero, loadGreetings } = await import("../js/ui/hero.js");
      const { renderPicker } = await import("../js/ui/profiles.js");
      await loadGreetings();
      storage.startGuest();
      renderMe(view, () => {});
      const guestMeTxt = view.textContent || "";
      const guestHeroHtml = homeHero(cafe, "");
      check("FIX-audio-progress (v68 residual 1 - Guest greeting): Guest Me & Home hero greet as Guest/Khách, never saved profile name " +
        JSON.stringify({ hasGuestMe: /Guest/.test(guestMeTxt) && /Khách/.test(guestMeTxt), noBaoHoa: !/Bao Hoa/.test(guestMeTxt + guestHeroHtml), hasGuestHero: /Guest/.test(guestHeroHtml) && /Khách/.test(guestHeroHtml) }),
        /Guest/.test(guestMeTxt) && /Khách/.test(guestMeTxt) && !/Bao Hoa/.test(guestMeTxt + guestHeroHtml) && /Guest/.test(guestHeroHtml) && /Khách/.test(guestHeroHtml));

      // 10. v68 QA residual 2: Guest landing/first hero greeting is workplace-neutral EN+VI (café + Westos Pizza), not café-only.
      const gr = await (await fetch("../packs/greetings.json", { cache: "no-cache" })).json();
      const firstLines = ["morning", "day", "evening"].flatMap(s => gr.first[s] || []);
      const heroNeutral = firstLines.length === 3 && firstLines.every(l => !/Welcome to our caf/i.test(l.en) && /café/i.test(l.en) && /Westos Pizza/i.test(l.en) && /Westos Pizza/i.test(l.vi));
      check("FIX-audio-progress (v68 residual 2 - neutral hero greeting): first-visit hero lines are workplace-neutral EN+VI (café + Westos Pizza) " +
        JSON.stringify({ count: firstLines.length, heroNeutral }),
        heroNeutral);

      // 11. v68 QA residual 3: Picker at 6-profile cap renders Add someone disabled with EN+VI limit note in Full & Simple mode.
      const addedCap = [];
      while (storage.profiles().length < storage.MAX_PROFILES) addedCap.push(storage.createProfile({ name: "Cap " + storage.profiles().length }).id);
      storage.activate(pid);
      renderPicker(view, () => {});
      const capFullAdd = view.querySelector("#pk-add"), capFullLim = view.querySelector("#pk-limit");
      const capFullOk = !!capFullAdd && capFullAdd.disabled && capFullAdd.getAttribute("aria-disabled") === "true" && /Limit reached|Đã đạt/.test(capFullAdd.textContent) && !!capFullLim;
      config.setProfile(pid, "simple_mode", true);
      renderPicker(view, () => {});
      const capSimpAdd = view.querySelector("#pk-add"), capSimpLim = view.querySelector("#pk-limit");
      const capSimpOk = !!capSimpAdd && capSimpAdd.disabled && capSimpAdd.getAttribute("aria-disabled") === "true" && /Limit reached|Đã đạt/.test(capSimpAdd.textContent) && !!capSimpLim;
      config.setProfile(pid, "simple_mode", undefined);
      addedCap.forEach(id => storage.deleteProfile(id));
      check("FIX-audio-progress (v68 residual 3 - 6-profile cap picker): #pk-add shown disabled with EN+VI limit note in Full & Simple mode " +
        JSON.stringify({ capFullOk, capSimpOk }),
        capFullOk && capSimpOk);
    } finally {
      config.setProfile(pid, "simple_mode", undefined);
      proto.play = realPlay; proto.pause = realPause;
      if (synth) { synth.speak = realSpeak; synth.cancel = realCancel; }
      window.confirm = realConfirm;
      view.remove();
    }
  }

  // ---- FIX-speech: reliable recognition (final/interim settle, all alternatives, no audio collision, iOS tap-to-talk, lang fallback, onstart timeout, onerror rescue, Me diagnostics, Words First slow help) ----
  {
    const config = await import("../js/admin-config.js");
    const rec = await import("../js/speech/recognition.js");
    const tts = await import("../js/speech/tts.js");
    const { mountSpeakCheck } = await import("../js/ui/speak-check.js");
    const { renderMe } = await import("../js/ui/me.js");
    const { runLesson } = await import("../js/engine/lesson-engine.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 6000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(20); return fn(); };
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const realSR = SR && { start: SR.prototype.start, stop: SR.prototype.stop, abort: SR.prototype.abort };
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, realPause = proto.pause;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, realCancel = synth && synth.cancel;
    const prevSettle = tts.release.settleMs;
    const prevTiming = rec.timing ? Object.assign({}, rec.timing) : null;
    const recWas = storage.state.settings.recognition;
    const view = Object.assign(document.createElement("div"), { id: "fix-speech-view" });
    document.body.appendChild(view);
    const cc = await loadPack("cafe-counter");
    try {
      storage.startGuest();
      storage.state.settings.recognition = true;
      tts.release.settleMs = 40;
      if (rec.resetLangPreference) rec.resetLangPreference();

      if (SR) {
        const box = document.createElement("div");
        const bar = document.createElement("div");
        bar.className = "action-bar";
        view.appendChild(box);
        view.appendChild(bar);
        const mkRes = (alts, isFinal) => {
          const arr = alts.map(t => ({ transcript: t, confidence: 0.9 }));
          arr.isFinal = !!isFinal;
          return arr;
        };
        let script = [], starts = [], lastRec = null;
        SR.prototype.start = function () {
          lastRec = this;
          starts.push({ lang: this.lang, maxAlternatives: this.maxAlternatives, at: performance.now() });
          const step = script.shift() || (() => this.onend && this.onend());
          setTimeout(() => step(this), 10);
        };
        SR.prototype.stop = function () { setTimeout(() => this.onend && this.onend(), 10); };
        SR.prototype.abort = function () {};
        const milkPhrase = [{ en: "milk", keywords: ["milk"] }];
        const mountMilk = () => {
          box.innerHTML = ""; bar.innerHTML = "";
          return mountSpeakCheck(box, { phrases: milkPhrase, bar, onDone() {} });
        };

        // 1. Interim wrong ("me") then final correct ("milk") passes (never aborts on first interim).
        starts = [];
        script = [r => {
          r.onstart && r.onstart();
          r.onresult({ results: [mkRes(["me"], false)] });
          setTimeout(() => {
            r.onresult({ results: [mkRes(["milk"], true)] });
            r.onend && r.onend();
          }, 120);
        }];
        let w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 3000);
        const s1 = { pass: !!box.querySelector('[data-state="pass"]'), starts: starts.length, maxAlts: starts[0]?.maxAlternatives };
        w.destroy();
        check("FIX-speech (1 - interim wrong then final correct): waits for isFinal, passes with maxAlternatives=5 " + JSON.stringify(s1),
          s1.pass && s1.starts === 1 && s1.maxAlts === 5);

        // 2. Correct word in alternative 3 passes and "I heard:" shows best alternative ("milk").
        starts = [];
        script = [r => {
          r.onstart && r.onstart();
          r.onresult({ results: [mkRes(["mill", "mick", "milk", "meek", "silk"], true)] });
          r.onend && r.onend();
        }];
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 3000);
        const heard2 = (box.querySelector(".heard-text") || {}).textContent || "";
        const s2 = { pass: !!box.querySelector('[data-state="pass"]'), heard: heard2 };
        w.destroy();
        check("FIX-speech (2 - alternative 3 passes): matches alt 3 and 'I heard:' shows best alternative 'milk' " + JSON.stringify(s2),
          s2.pass && /milk/i.test(s2.heard));

        // 3. Empty interim ("") then final ("milk") passes.
        starts = [];
        script = [r => {
          r.onstart && r.onstart();
          r.onresult({ results: [mkRes([""], false)] });
          setTimeout(() => {
            r.onresult({ results: [mkRes(["milk"], true)] });
            r.onend && r.onend();
          }, 100);
        }];
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"], [data-state="fail"]'), 3000);
        const s3 = { pass: !!box.querySelector('[data-state="pass"]'), starts: starts.length };
        w.destroy();
        check("FIX-speech (3 - empty interim then final): ignores empty interim and passes on final " + JSON.stringify(s3),
          s3.pass && s3.starts === 1);

        // 4. no-speech auto-retry once then 3-path fallback with hint.
        starts = [];
        script = [
          r => { r.onstart && r.onstart(); r.onerror({ error: "no-speech" }); r.onend && r.onend(); },
          r => { r.onstart && r.onstart(); r.onerror({ error: "no-speech" }); r.onend && r.onend(); },
        ];
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => bar.querySelector('[data-state="fail"]'), 3000);
        const s4 = {
          starts: starts.length,
          paths: ["#sc-retry", "#sc-done", "#sc-type"].filter(sel => bar.querySelector(sel)).length,
          code: (bar.querySelector("[data-code]") || {}).dataset?.code,
          hint: /Listening|Đang nghe/i.test(bar.textContent || ""),
        };
        w.destroy();
        check("FIX-speech (4 - no-speech auto-retry once then fallback): retries once, shows 3 paths + hint " + JSON.stringify(s4),
          s4.starts === 2 && s4.paths === 3 && s4.code === "no-speech" && s4.hint);

        // 5. not-allowed shows prominent tap-to-talk mic button (>=56px), no retry loop, plus I said it / Type it.
        starts = [];
        script = [r => { r.onerror({ error: "not-allowed" }); r.onend && r.onend(); }];
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => bar.querySelector('[data-state="tap-to-talk"], [data-state="fail"]'), 3000);
        const mic5 = bar.querySelector("#sc-mic");
        const s5 = {
          state: (bar.querySelector("[data-state]") || {}).dataset?.state,
          starts: starts.length,
          hasMic: !!mic5 && mic5.classList.contains("primary") && mic5.getBoundingClientRect().height >= 56,
          hasDone: !!bar.querySelector("#sc-done"),
          hasType: !!bar.querySelector("#sc-type"),
        };
        w.destroy();
        check("FIX-speech (5 - not-allowed tap-to-talk): shows prominent >=56px #sc-mic without loop + fallbacks " + JSON.stringify(s5),
          s5.state === "tap-to-talk" && s5.starts === 1 && s5.hasMic && s5.hasDone && s5.hasType);

        // 6. language-not-supported falls back en-CA -> en-US and remembers en-US for next call.
        if (rec.resetLangPreference) rec.resetLangPreference();
        starts = [];
        script = [
          r => { r.onerror({ error: "language-not-supported" }); r.onend && r.onend(); },
          r => { r.onstart && r.onstart(); r.onresult({ results: [mkRes(["milk"], true)] }); r.onend && r.onend(); },
          r => { r.onstart && r.onstart(); r.onresult({ results: [mkRes(["milk"], true)] }); r.onend && r.onend(); },
        ];
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"]'), 3000);
        w.destroy();
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"]'), 3000);
        w.destroy();
        const s6 = { tried: starts.map(x => x.lang), lastLang: rec.lastLang };
        if (rec.resetLangPreference) rec.resetLangPreference();
        check("FIX-speech (6 - language-not-supported fallback): en-CA -> en-US and remembers en-US " + JSON.stringify(s6),
          s6.tried.join(",") === "en-CA,en-US,en-US" && s6.lastLang === "en-US");

        // 7. Timeout measured from onstart (not listen() call).
        let stopCalledAt = 0, onstartAt = 0;
        const listenCallAt = performance.now();
        SR.prototype.stop = function () { stopCalledAt = performance.now(); setTimeout(() => this.onend && this.onend(), 10); };
        script = [r => {
          setTimeout(() => {
            onstartAt = performance.now();
            r.onstart && r.onstart();
          }, 180);
        }];
        await rec.listen({ maxMs: 140 }).catch(() => {});
        SR.prototype.stop = function () { setTimeout(() => this.onend && this.onend(), 10); };
        const s7 = {
          sinceListen: Math.round(stopCalledAt - listenCallAt),
          sinceStart: Math.round(stopCalledAt - onstartAt),
          defaultMaxMs: rec.timing ? rec.timing.maxMs : null,
        };
        check("FIX-speech (7 - timeout from onstart): default 12s, timer starts at onstart not listen() " + JSON.stringify(s7),
          s7.defaultMaxMs === 12000 && s7.sinceListen >= 300 && s7.sinceStart >= 120);

        // 8. onerror without onend resolves/rejects within errorGraceMs (~1s default; tested at 150ms) and maps message.
        if (rec.timing) rec.timing.errorGraceMs = 150;
        starts = [];
        script = [r => { r.onstart && r.onstart(); r.onerror({ error: "network" }); /* no onend! */ }];
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => bar.querySelector('[data-state="fail"]'), 1500);
        const s8 = {
          failed: !!bar.querySelector('[data-state="fail"]'),
          code: (bar.querySelector("[data-code]") || {}).dataset?.code,
          diagErr: rec.getLastDiag ? rec.getLastDiag()?.error : null,
        };
        if (rec.timing && prevTiming) rec.timing.errorGraceMs = prevTiming.errorGraceMs;
        w.destroy();
        check("FIX-speech (8 - onerror without onend): settles via rescue timer with mapped network error & diag " + JSON.stringify(s8),
          s8.failed && s8.code === "network" && s8.diagErr === "network");

        // 9. Playback-not-ended delays listen start (model audio plays to ended, never truncated).
        let playbackEndedAt = 0, truncated = false, armed = false;
        proto.play = function () {
          setTimeout(() => {
            playbackEndedAt = performance.now();
            this.onended && this.onended();
          }, 180);
          return Promise.resolve();
        };
        proto.pause = function () { if (armed && !playbackEndedAt) truncated = true; return realPause.apply(this, arguments); };
        if (synth) {
          synth.speak = u => {
            setTimeout(() => { playbackEndedAt = performance.now(); u.onend && u.onend(); }, 180);
          };
          synth.cancel = () => { if (armed && !playbackEndedAt) truncated = true; };
        }
        starts = [];
        script = [r => { r.onstart && r.onstart(); r.onresult({ results: [mkRes(["milk"], true)] }); r.onend && r.onend(); }];
        tts.speak("milk");
        armed = true;
        w = mountMilk();
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"]'), 3000);
        const s9 = {
          playbackEndedAt: Math.round(playbackEndedAt),
          recStartAt: Math.round(starts[0]?.at || 0),
          delayedAfterPlayback: !!playbackEndedAt && !!starts[0] && starts[0].at >= playbackEndedAt + tts.release.settleMs - 15,
          truncated,
        };
        w.destroy();
        proto.play = realPlay; proto.pause = realPause;
        if (synth) { synth.speak = realSpeak; synth.cancel = realCancel; }
        check("FIX-speech (9 - playback-not-ended delays listen): awaits playback ended + settle before rec.start() " + JSON.stringify(s9),
          s9.delayedAfterPlayback && !s9.truncated);

        // 10. Diagnostics on Me screen (Full, Simple, Guest parity) + Words First slow 0.75x replay & sound-focus hint.
        const diag = rec.getLastDiag ? rec.getLastDiag() : null;
        const diagShape = !!diag && typeof diag.lang === "string" && Array.isArray(diag.alternatives) && diag.timing && typeof diag.timing.totalMs === "number";
        const meBox = document.createElement("div");
        view.appendChild(meBox);
        renderMe(meBox, () => {});
        const meGuestFull = !!meBox.querySelector("#me-speech-diag") && !!meBox.querySelector("#me-mic-test") &&
          /Speech check/.test(meBox.textContent) && /Kiểm tra mic/.test(meBox.textContent);
        config.setProfile(config.GUEST, "simple_mode", true);
        await renderMe(meBox, () => {});
        const meGuestSimple = !!meBox.querySelector("#me-speech-diag") && !!meBox.querySelector("#me-mic-test") &&
          /Speech check/.test(meBox.textContent) && /Kiểm tra mic/.test(meBox.textContent);
        config.setProfile(config.GUEST, "simple_mode", undefined);

        // Words First single-word help on first failed attempt (0.75x replay + sound-focus hint for "milk").
        const wfRates = [];
        proto.play = function () { wfRates.push(this.playbackRate); setTimeout(() => this.onended && this.onended(), 10); return Promise.resolve(); };
        if (synth) synth.speak = u => { wfRates.push(u.rate); setTimeout(() => u.onend && u.onend(), 10); };
        const wfView = document.createElement("div");
        view.appendChild(wfView);
        const wfRun = runLesson(wfView, cc, { steps: ["words"], onExit() {} });
        await until(() => wfView.querySelector("#wf-known"), 2000);
        // Advance from coffee (index 0) to milk (index 1) so soundFocus.endings["milk"] = "k" is tested.
        while (wfView.querySelector(".words-first") && wfView.querySelector(".words-first").dataset.word !== "milk") {
          wfView.querySelector("#wf-known").click();
          await wait(20);
        }
        wfRates.length = 0;
        await until(() => wfView.querySelector("#wf-bar #sc-mic"), 2000);
        starts = [];
        script = [r => { r.onstart && r.onstart(); r.onresult({ results: [mkRes(["banana"], true)] }); r.onend && r.onend(); }];
        wfView.querySelector("#wf-bar #sc-mic").click();
        await until(() => wfView.querySelector("#wf-hint") && !wfView.querySelector("#wf-hint").hidden, 3000);
        const wfHintTxt = (wfView.querySelector("#wf-hint") || {}).textContent || "";
        const wfHelped = wfRates.some(r => Math.abs(r - 0.75) < 0.05) && /0\.75/.test(wfHintTxt) && /-k/.test(wfHintTxt);
        wfRun.destroy();
        check("FIX-speech (10 - Me diagnostics parity + Words First 0.75x help): diag recorded, Full/Simple/Guest Me panel, slow replay + sound-focus hint " +
          JSON.stringify({ diagShape, meGuestFull, meGuestSimple, wfHelped, wfRates, wfHintTxt }),
          diagShape && meGuestFull && meGuestSimple && wfHelped);

        // 11. Interim settle calls r.stop() and accepts a corrected isFinal result delivered before onend.
        starts = [];
        script = [r => {
          r.onstart && r.onstart();
          r.onresult({ results: [mkRes(["mint"], false)] });
          r.stop = () => {
            setTimeout(() => {
              r.onresult({ results: [mkRes(["milk"], true)] });
              r.onend && r.onend();
            }, 15);
          };
        }];
        const res11 = await rec.listen();
        check("FIX-speech (11 - interim stop delivers corrected final): r.stop() waits for final result before settling " + JSON.stringify(res11.transcripts),
          Array.isArray(res11.transcripts) && res11.transcripts[0] === "milk");

        // 12. Diagnostics are isolated per profile/Guest session and device writes never overwrite talkready.v2.
        const v2Before = localStorage.getItem("talkready.v2");
        const hadDiag = !!rec.getLastDiag();
        storage.startGuest();
        const guestFreshDiag = rec.getLastDiag();
        const v2After = localStorage.getItem("talkready.v2");
        check("FIX-speech (12 - diag isolation + no talkready.v2 overwrite): fresh guest sees null, v2 untouched " + JSON.stringify({ hadDiag, guestFreshDiag, v2Same: v2Before === v2After }),
          hadDiag && guestFreshDiag === null && v2Before === v2After);
      }
    } finally {
      tts.release.settleMs = prevSettle;
      if (rec.timing && prevTiming) Object.assign(rec.timing, prevTiming);
      if (rec.resetLangPreference) rec.resetLangPreference();
      proto.play = realPlay; proto.pause = realPause;
      if (synth) { synth.speak = realSpeak; synth.cancel = realCancel; }
      if (realSR) Object.assign(SR.prototype, realSR);
      storage.state.settings.recognition = recWas;
      tts.stop();
      view.remove();
    }
  }

  // ---- FIX-speech-2: serialized sessions (onend + 500ms cooldown), no auto-retry on aborted, audio src cleared + audioSession, continuous gating, 10-event diagnostics history ----
  {
    const config = await import("../js/admin-config.js");
    const rec = await import("../js/speech/recognition.js");
    const tts = await import("../js/speech/tts.js");
    const audio = await import("../js/speech/audio.js");
    const { mountSpeakCheck } = await import("../js/ui/speak-check.js");
    const { renderMe } = await import("../js/ui/me.js");
    const { runLesson } = await import("../js/engine/lesson-engine.js");
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 6000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(20); return fn(); };
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const realSR = SR && { start: SR.prototype.start, stop: SR.prototype.stop, abort: SR.prototype.abort };
    const proto = HTMLMediaElement.prototype, realPlay = proto.play, realPause = proto.pause, realLoad = proto.load;
    const synth = window.speechSynthesis, realSpeak = synth && synth.speak, realCancel = synth && synth.cancel;
    const prevSettle = tts.release.settleMs;
    const prevTiming = rec.timing ? Object.assign({}, rec.timing) : null;
    const recWas = storage.state.settings.recognition;
    const view = Object.assign(document.createElement("div"), { id: "fix-speech-2-view" });
    document.body.appendChild(view);
    const cc = await loadPack("cafe-counter");
    try {
      storage.startGuest();
      storage.state.settings.recognition = true;
      tts.release.settleMs = 30;
      if (rec.resetLangPreference) rec.resetLangPreference();
      if (rec.clearDiagHistory) rec.clearDiagHistory();

      if (SR) {
        const box = document.createElement("div");
        const bar = document.createElement("div");
        bar.className = "action-bar";
        view.appendChild(box);
        view.appendChild(bar);
        const mkRes = (alts, isFinal) => {
          const arr = alts.map(t => ({ transcript: t, confidence: 0.9 }));
          arr.isFinal = !!isFinal;
          return arr;
        };

        // 1. Delayed onend (1.5s) blocks next start until onend + 500ms cooldown (testing real defaults: 2000ms guard, 500ms cooldown).
        const defGuard = rec.timing ? rec.timing.teardownGuardMs : null;
        const defCooldown = rec.timing ? rec.timing.cooldownMs : null;
        let onendAt1 = 0, startAt2 = 0, callNum = 0;
        SR.prototype.start = function () {
          const n = ++callNum;
          if (n === 1) {
            setTimeout(() => {
              this.onstart && this.onstart();
              this.onresult({ results: [mkRes(["milk"], true)] });
              // Delayed native onend: arrives 1.5s after isFinal (long after 300ms finalGraceMs settled session 1).
              setTimeout(() => { onendAt1 = performance.now(); this.onend && this.onend(); }, 1500);
            }, 10);
          } else {
            startAt2 = performance.now();
            setTimeout(() => {
              this.onstart && this.onstart();
              this.onresult({ results: [mkRes(["coffee"], true)] });
              this.onend && this.onend();
            }, 10);
          }
        };
        SR.prototype.stop = function () { /* onend is intentionally delayed 1.5s */ };
        SR.prototype.abort = function () {};
        if (rec.waitForIdle) await rec.waitForIdle();
        const r1 = await rec.listen();
        const r2 = await rec.listen();
        const gapAfterOnend = startAt2 && onendAt1 ? Math.round(startAt2 - onendAt1) : -1;
        const t2_1 = { defGuard, defCooldown, r1: r1.transcripts[0], r2: r2.transcripts[0], gapAfterOnend, diagGap: r2.diag && r2.diag.gapSincePrevOnendMs };
        check("FIX-speech-2 (1 - delayed onend 1.5s blocks next start until onend+500ms cooldown): " + JSON.stringify(t2_1),
          defGuard === 2000 && defCooldown === 500 && r1.transcripts[0] === "milk" && r2.transcripts[0] === "coffee" &&
          gapAfterOnend >= 470 && typeof t2_1.diagGap === "number" && t2_1.diagGap >= 470);

        // Speed up cooldown for multi-iteration tests below (still non-zero so overlap is caught).
        if (rec.timing) rec.timing.cooldownMs = 50;

        // 2. 10 consecutive sessions all succeed under strict iOS-WebKit overlap simulation (overlapping start before prev onend or cooldown aborts).
        let nativeBusy = false, prevEnd = 0, overlapAborts = 0, passed10 = 0;
        const words10 = ["coffee", "milk", "sugar", "medium", "large", "small", "hot", "iced", "here", "go"];
        SR.prototype.start = function () {
          const now = performance.now();
          if (nativeBusy || (prevEnd > 0 && now - prevEnd < 40)) {
            overlapAborts++;
            setTimeout(() => { this.onerror && this.onerror({ error: "aborted" }); this.onend && this.onend(); }, 5);
            return;
          }
          nativeBusy = true;
          const idx = passed10;
          setTimeout(() => {
            this.onstart && this.onstart();
            this.onresult({ results: [mkRes([words10[idx]], true)] });
            // Simulate delayed native onend after finalGraceMs.
            setTimeout(() => { nativeBusy = false; prevEnd = performance.now(); this.onend && this.onend(); }, 60);
          }, 5);
        };
        SR.prototype.stop = function () {};
        SR.prototype.abort = function () { setTimeout(() => { nativeBusy = false; prevEnd = performance.now(); this.onend && this.onend(); }, 20); };
        if (rec.waitForIdle) await rec.waitForIdle();
        if (rec.timing) rec.timing.finalGraceMs = 20;
        for (let k = 0; k < 10; k++) {
          const res = await rec.listen().catch(() => null);
          if (res && res.transcripts && res.transcripts[0] === words10[k]) passed10++;
        }
        if (rec.timing && prevTiming) rec.timing.finalGraceMs = prevTiming.finalGraceMs;
        check("FIX-speech-2 (2 - 10 consecutive sessions all succeed without native overlap): " + JSON.stringify({ passed10, overlapAborts }),
          passed10 === 10 && overlapAborts === 0);

        // 3. Aborted-after-open does NOT auto-retry loop (stops after 1 start and shows tap-to-talk).
        let starts3 = 0;
        SR.prototype.start = function () {
          starts3++;
          setTimeout(() => {
            this.onstart && this.onstart();
            setTimeout(() => {
              this.onerror && this.onerror({ error: "aborted" });
              this.onend && this.onend();
            }, 25);
          }, 10);
        };
        SR.prototype.stop = function () { setTimeout(() => this.onend && this.onend(), 10); };
        SR.prototype.abort = function () { setTimeout(() => this.onend && this.onend(), 10); };
        box.innerHTML = ""; bar.innerHTML = "";
        let w = mountSpeakCheck(box, { phrases: [{ en: "milk", keywords: ["milk"] }], bar, onDone() {} });
        bar.querySelector("#sc-mic").click();
        await until(() => bar.querySelector('[data-state="tap-to-talk"], [data-state="fail"]'), 3000);
        await wait(150);
        const st3 = (bar.querySelector("[data-state]") || {}).dataset?.state;
        const mic3 = bar.querySelector("#sc-mic");
        w.destroy();
        check("FIX-speech-2 (3 - aborted-after-open does not auto-retry loop): " + JSON.stringify({ starts3, st3, hasMic: !!mic3 }),
          starts3 === 1 && st3 === "tap-to-talk" && !!mic3);

        // 4. destroy() during active session then immediate next listen() serializes after teardown + cooldown, and records caller-aborted.
        let s1EndAt = 0, s2StartAt = 0, seq4 = 0;
        SR.prototype.start = function () {
          const n = ++seq4;
          if (n === 1) {
            setTimeout(() => { this.onstart && this.onstart(); }, 10);
          } else {
            s2StartAt = performance.now();
            setTimeout(() => {
              this.onstart && this.onstart();
              this.onresult({ results: [mkRes(["milk"], true)] });
              this.onend && this.onend();
            }, 10);
          }
        };
        SR.prototype.abort = function () {
          setTimeout(() => { s1EndAt = performance.now(); this.onend && this.onend(); }, 200);
        };
        if (rec.waitForIdle) await rec.waitForIdle();
        if (rec.clearDiagHistory) rec.clearDiagHistory();
        box.innerHTML = ""; bar.innerHTML = "";
        w = mountSpeakCheck(box, { phrases: [{ en: "coffee", keywords: ["coffee"] }], bar, onDone() {} });
        bar.querySelector("#sc-mic").click();
        await until(() => bar.querySelector('[data-state="listening"]'), 2000);
        w.destroy();
        // Immediately start next session (simulating finish() -> onDone() -> next word).
        const r4 = await rec.listen();
        const hist4 = rec.getDiagHistory ? rec.getDiagHistory() : [];
        const callerAbortedLogged = hist4.some(e => e.callerAborted && e.error === "caller-aborted");
        const gap4 = s2StartAt && s1EndAt ? Math.round(s2StartAt - s1EndAt) : -1;
        check("FIX-speech-2 (4 - destroy during active session then immediate next listen serializes + logs caller-aborted): " +
          JSON.stringify({ gap4, ok2: r4 && r4.transcripts[0], callerAbortedLogged, histLen: hist4.length }),
          gap4 >= 35 && r4 && r4.transcripts[0] === "milk" && callerAbortedLogged);

        // 5. Audio element src cleared + load() called before r.start(), and navigator.audioSession set play-and-record -> playback.
        let loadCalls = 0, srcAtStart = "UNSET", sessionAtStart = null, sessionAfterEnd = null;
        const fakeAudioSession = { type: "playback" };
        const realAudioSessionDesc = Object.getOwnPropertyDescriptor(navigator, "audioSession");
        let audioSessionPatched = false;
        try {
          Object.defineProperty(navigator, "audioSession", { configurable: true, get: () => fakeAudioSession });
          audioSessionPatched = true;
        } catch (e) { /* read-only in some environments */ }
        proto.play = function () { setTimeout(() => this.onended && this.onended(), 25); return Promise.resolve(); };
        proto.load = function () { loadCalls++; return realLoad.apply(this, arguments); };
        SR.prototype.start = function () {
          const el = audio.audioElement ? audio.audioElement() : null;
          srcAtStart = el ? (el.getAttribute("src") || "") : "NO_GETTER";
          sessionAtStart = audioSessionPatched ? fakeAudioSession.type : "unpatched";
          setTimeout(() => {
            this.onstart && this.onstart();
            this.onresult({ results: [mkRes(["milk"], true)] });
            this.onend && this.onend();
            sessionAfterEnd = audioSessionPatched ? fakeAudioSession.type : "unpatched";
          }, 15);
        };
        await audio.loadManifest();
        await audio.playLine({ pack: "cafe-counter", ref: "d-0" });
        const elBefore = audio.audioElement ? audio.audioElement() : null;
        const hadSrcBefore = !!elBefore && !!elBefore.getAttribute("src");
        loadCalls = 0;
        box.innerHTML = ""; bar.innerHTML = "";
        w = mountSpeakCheck(box, { phrases: [{ en: "milk", keywords: ["milk"] }], bar, onDone() {} });
        bar.querySelector("#sc-mic").click();
        await until(() => box.querySelector('[data-state="pass"]'), 3000);
        w.destroy();
        proto.play = realPlay; proto.load = realLoad;
        if (audioSessionPatched) {
          if (realAudioSessionDesc) Object.defineProperty(navigator, "audioSession", realAudioSessionDesc);
          else delete navigator.audioSession;
        }
        check("FIX-speech-2 (5 - audio src cleared + load() before r.start + audioSession play-and-record/playback): " +
          JSON.stringify({ hadSrcBefore, srcAtStart, loadCalls, sessionAtStart, sessionAfterEnd }),
          hadSrcBefore && srcAtStart === "" && loadCalls >= 1 &&
          (!audioSessionPatched || (sessionAtStart === "play-and-record" && sessionAfterEnd === "playback")));

        // 6. Diagnostics history records last 10 events in order, Me panel lists them compactly EN+VI (Full & Simple), and continuous gating.
        if (rec.waitForIdle) await rec.waitForIdle();
        if (rec.clearDiagHistory) rec.clearDiagHistory();
        if (rec.timing) rec.timing.cooldownMs = 15;
        let contLog = [];
        SR.prototype.start = function () {
          contLog.push(this.continuous);
          const n = contLog.length;
          setTimeout(() => {
            this.onstart && this.onstart();
            this.onresult({ results: [mkRes(["word" + n], true)] });
            this.onend && this.onend();
          }, 5);
        };
        for (let k = 0; k < 12; k++) await rec.listen();
        const hist6 = rec.getDiagHistory ? rec.getDiagHistory() : [];
        const attempts6 = hist6.map(e => e.attempt);
        const ordered10 = hist6.length === 10 && attempts6.join(",") === "3,4,5,6,7,8,9,10,11,12" &&
          hist6.every((e, idx) => typeof e.at === "string" && typeof e.retry === "boolean" &&
            typeof e.gapSincePrevOnendMs === "number" && e.final[0] === "word" + (idx + 3));
        const meBox = document.createElement("div");
        view.appendChild(meBox);
        renderMe(meBox, () => {});
        const meFullHist = meBox.querySelectorAll("#me-diag-history .diag-hist-item").length === 10 &&
          /Recent attempts/.test(meBox.textContent) && /Các lần thử gần nhất/.test(meBox.textContent);
        config.setProfile(config.GUEST, "simple_mode", true);
        await renderMe(meBox, () => {});
        const meSimpleHist = meBox.querySelectorAll("#me-diag-history .diag-hist-item").length === 10 &&
          /Recent attempts/.test(meBox.textContent) && /Các lần thử gần nhất/.test(meBox.textContent);
        config.setProfile(config.GUEST, "simple_mode", undefined);

        // continuous=false for Words First, continuous=true for long role-play turn.
        contLog = [];
        proto.play = function () { setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
        if (synth) synth.speak = u => setTimeout(() => u.onend && u.onend(), 5);
        const wfView = document.createElement("div");
        view.appendChild(wfView);
        const wfRun = runLesson(wfView, cc, { steps: ["words"], onExit() {} });
        await until(() => wfView.querySelector("#wf-bar #sc-mic"), 2000);
        wfView.querySelector("#wf-bar #sc-mic").click();
        await until(() => contLog.length >= 1, 2000);
        const wfContinuous = contLog[0];
        wfRun.destroy();
        if (rec.waitForIdle) await rec.waitForIdle();
        contLog = [];
        const rpView = document.createElement("div");
        view.appendChild(rpView);
        const rpRun = runLesson(rpView, cc, { steps: ["roleplay"], roleplayId: "regular", onExit() {} });
        await until(() => rpView.querySelector("#rp-start"), 2000);
        rpView.querySelector("#rp-start").click();
        await until(() => rpView.querySelector("#rp-bar #sc-mic"), 2000);
        rpView.querySelector("#rp-bar #sc-mic").click();
        await until(() => contLog.length >= 1, 2000);
        const rpContinuous = contLog[0];
        rpRun.destroy();
        check("FIX-speech-2 (6 - 10-event diag history in order + Me Full/Simple EN+VI + continuous gating): " +
          JSON.stringify({ ordered10, len: hist6.length, attempts6, meFullHist, meSimpleHist, wfContinuous, rpContinuous }),
          ordered10 && meFullHist && meSimpleHist && wfContinuous === false && rpContinuous === true);
      }
    } finally {
      tts.release.settleMs = prevSettle;
      if (rec.timing && prevTiming) Object.assign(rec.timing, prevTiming);
      if (rec.resetLangPreference) rec.resetLangPreference();
      proto.play = realPlay; proto.pause = realPause; proto.load = realLoad;
      if (synth) { synth.speak = realSpeak; synth.cancel = realCancel; }
      if (realSR) Object.assign(SR.prototype, realSR);
      storage.state.settings.recognition = recWas;
      tts.stop();
      view.remove();
    }
  }

  // ---- FIX-speech-3: Record + server Whisper primary engine, silence auto-stop, live level meter, fallback chain, WebAudio playback, diagnostics, /api/transcribe integration ----
  {
    const audio = await import("../js/speech/audio.js");
    const tts = await import("../js/speech/tts.js");
    const rec = await import("../js/speech/recognition.js");
    const whisper = await import("../js/speech/whisper.js");
    const kw = await import("../js/speech/keywords.js");
    const config = await import("../js/admin-config.js");
    const { mountSpeakCheck, engineMode } = await import("../js/ui/speak-check.js");
    const { renderMe } = await import("../js/ui/me.js");
    const transcribeFn = await import("../functions/api/transcribe.js");

    const wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (fn, ms = 5000) => { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await wait(15); return fn(); };

    // Restore real production defaults for FIX-speech-3 tests.
    audio.playbackMode.preferWebAudio = true;
    engineMode.preferWhisper = true;

    const realMediaDevices = navigator.mediaDevices;
    const realMR = window.MediaRecorder;
    const realAC = window.AudioContext;
    const realWebkitAC = window.webkitAudioContext;
    const realFetch = window.fetch;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const realSR = SR && { start: SR.prototype.start, stop: SR.prototype.stop, abort: SR.prototype.abort };
    const prevSettle = tts.release.settleMs;
    const prevWhisperTiming = Object.assign({}, whisper.timing);
    const recWas = storage.state.settings.recognition;
    const view = Object.assign(document.createElement("div"), { id: "fix-speech-3-view" });
    document.body.appendChild(view);

    // Helper: install controllable mocks for getUserMedia, MediaRecorder, AudioContext analyser RMS.
    let rmsLevel = 0;
    let tracksStopped = 0;
    let ctxClosed = 0;
    let mrStarts = 0;
    class FakeMediaRecorder {
      static isTypeSupported(t) { return /audio\/(webm|mp4)/.test(t); }
      constructor(stream, opts = {}) {
        this.stream = stream;
        this.mimeType = opts.mimeType || "audio/webm";
        this.state = "inactive";
        this.ondataavailable = null;
        this.onstop = null;
        this.onerror = null;
      }
      start() { mrStarts++; this.state = "recording"; }
      stop() {
        if (this.state !== "recording") return;
        this.state = "inactive";
        setTimeout(() => {
          if (this.ondataavailable) this.ondataavailable({ data: new Blob([new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])], { type: this.mimeType }) });
          if (this.onstop) this.onstop();
        }, 5);
      }
    }
    class FakeAnalyser {
      constructor() { this.fftSize = 1024; }
      getFloatTimeDomainData(buf) { buf.fill(rmsLevel); }
    }
    class FakeAudioContext {
      constructor() { this.state = "running"; this.destination = {}; }
      resume() { this.state = "running"; return Promise.resolve(); }
      close() { this.state = "closed"; ctxClosed++; return Promise.resolve(); }
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      createAnalyser() { return new FakeAnalyser(); }
      createBuffer(ch, len, sr) { return { duration: 0.05, numberOfChannels: ch, length: len, sampleRate: sr }; }
      createBufferSource() {
        const self = this;
        return {
          buffer: null,
          playbackRate: { value: 1 },
          connect() {},
          disconnect() {},
          start() {
            if (self._onBufStart) self._onBufStart(this);
            setTimeout(() => { if (this.onended) this.onended(); }, 15);
          },
          stop() {},
        };
      }
      decodeAudioData() { return Promise.resolve({ duration: 0.05 }); }
    }
    const installMicMocks = () => {
      const fakeStream = () => ({
        getTracks: () => [{ stop() { tracksStopped++; } }],
      });
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: () => Promise.resolve(fakeStream()) },
      });
      window.MediaRecorder = FakeMediaRecorder;
      window.AudioContext = FakeAudioContext;
      window.webkitAudioContext = FakeAudioContext;
    };

    try {
      check("FIX-speech-3 (0 - production defaults preferWebAudio=true and preferWhisper=true): " +
        JSON.stringify({ _defaultPreferWebAudio, _defaultPreferWhisper }),
        _defaultPreferWebAudio === true && _defaultPreferWhisper === true);

      storage.startGuest();
      storage.state.settings.recognition = true;
      tts.release.settleMs = 10;
      rec.clearDiagHistory();

      // 1. Recorder state machine (idle -> preparing -> recording -> transcribing -> idle), level meter, tap-to-stop, track & AudioContext release.
      installMicMocks();
      whisper.timing.meterPollMs = 15;
      whisper.timing.silenceMs = 120;
      whisper.timing.minSpeechMs = 40;
      whisper.timing.noSpeechMs = 200;
      whisper.timing.maxMs = 600;
      const states1 = [];
      const levels1 = [];
      let fetchBodies = [];
      window.fetch = (u, o) => {
        if (String(u).includes("/api/transcribe")) {
          fetchBodies.push({ url: String(u), method: o && o.method, hasForm: o && o.body instanceof FormData, prompt: o && o.body instanceof FormData ? o.body.get("prompt") : null });
          return Promise.resolve(new Response(JSON.stringify({ text: "apron" }), { status: 200, headers: { "Content-Type": "application/json" } }));
        }
        return realFetch(u, o);
      };
      rmsLevel = 0.09;
      tracksStopped = 0; ctxClosed = 0;
      const p1 = whisper.listen({
        prompt: "apron",
        onState: s => states1.push(s),
        onLevel: lvl => levels1.push(lvl),
      });
      await until(() => whisper.getState() === "recording" && levels1.length >= 2, 1000);
      whisper.stop();
      const res1 = await p1;
      check("FIX-speech-3 (1 - recorder state machine, level meter, tap-to-stop, track & AudioContext release): " +
        JSON.stringify({ states1, levelsLen: levels1.length, maxLvl: Math.max(0, ...levels1), tracksStopped, ctxClosed, text: res1.text, diag: res1.diag }),
        states1.join(">") === "preparing>recording>transcribing>idle" &&
        whisper.getState() === "idle" &&
        levels1.length >= 2 && Math.max(...levels1) > 0.3 &&
        tracksStopped === 1 && ctxClosed === 1 &&
        res1.text === "apron" && res1.engine === "whisper" &&
        fetchBodies.length === 1 && fetchBodies[0].method === "POST" && fetchBodies[0].hasForm && fetchBodies[0].prompt === "apron" &&
        res1.diag.engine === "whisper" && res1.diag.httpStatus === 200 && res1.diag.rmsPeak >= 0.08);

      // 2. Silence auto-stop: speech RMS above threshold then drops to 0 -> auto-stops after silenceMs with stopReason='silence'.
      rmsLevel = 0.10;
      tracksStopped = 0;
      const p2 = whisper.listen({ prompt: "wash your hands", silenceMs: 100 });
      await until(() => whisper.getState() === "recording", 1000);
      await wait(55);
      rmsLevel = 0.0; // silence begins -> should auto-stop ~100ms later
      const res2 = await p2;
      check("FIX-speech-3 (2 - silence auto-stop triggers after speech drops to 0 and releases mic): " +
        JSON.stringify({ stopReason: res2.diag.stopReason, recMs: res2.diag.recordDurationMs, rmsPeak: res2.diag.rmsPeak, tracksStopped }),
        res2.diag.stopReason === "silence" && res2.diag.rmsPeak >= 0.09 && res2.diag.recordDurationMs >= 130 && res2.diag.recordDurationMs < 550 && tracksStopped === 1);

      // 3. Matcher (keywords.js) on Whisper transcripts incl. Vietnamese-accent variants (apron/wash/hands/milk) + no % score.
      const vCases = [
        { kws: ["apron"], target: "apron", transcripts: ["apron", "aplon", "put on your apron"], expectPass: true },
        { kws: ["wash"], target: "wash", transcripts: ["wash", "was", "wash your hands"], expectPass: true },
        { kws: ["hands"], target: "hands", transcripts: ["hands", "hand", "wash your hand"], expectPass: true },
        { kws: ["milk"], target: "milk", transcripts: ["milk", "mil", "oat milk please"], expectPass: true },
        { kws: ["milk"], target: "milk", transcripts: ["coffee"], expectPass: false },
      ];
      const vResults = vCases.map(c => c.transcripts.map(t => kw.check(c.kws, [t], false, { target: c.target }).pass === c.expectPass));
      const vAllOk = vResults.every(arr => arr.every(Boolean));
      check("FIX-speech-3 (3 - matcher passes Whisper transcripts incl. Vietnamese-accent variants apron/wash/hands/milk): " +
        JSON.stringify({ vResults }), vAllOk);

      // 4. Fallback chain on fetch failure (500 / 429 / network error) -> Web Speech fallback -> never blocks; also 3-path fallback when Web Speech unavailable/fails.
      const box4 = document.createElement("div");
      const bar4 = document.createElement("div");
      bar4.className = "action-bar";
      view.appendChild(box4); view.appendChild(bar4);
      window.fetch = (u, o) => {
        if (String(u).includes("/api/transcribe")) {
          return Promise.resolve(new Response(JSON.stringify({ error: "server_err" }), { status: 503 }));
        }
        return realFetch(u, o);
      };
      let fbWebSpeechUsed = false;
      if (SR) {
        SR.prototype.start = function () {
          fbWebSpeechUsed = true;
          setTimeout(() => {
            this.onstart && this.onstart();
            const r = [{ transcript: "wash your hands" }]; r.isFinal = true;
            this.onresult({ results: [r] });
            this.onend && this.onend();
          }, 10);
        };
        SR.prototype.stop = function () { setTimeout(() => this.onend && this.onend(), 5); };
        SR.prototype.abort = function () {};
      }
      rmsLevel = 0.08;
      let done4 = null;
      const w4 = mountSpeakCheck(box4, { phrases: [{ en: "Wash your hands", keywords: ["wash", "hands"] }], bar: bar4, onDone: r => { done4 = r; } });
      bar4.querySelector("#sc-mic").click();
      await until(() => whisper.getState() === "recording", 1000);
      await wait(45);
      rmsLevel = 0; // silence auto-stop -> POST /api/transcribe returns 503 -> falls back to Web Speech
      if (SR) {
        await until(() => box4.querySelector('[data-state="pass"]'), 4000);
        const passedViaFb = !!box4.querySelector('[data-state="pass"]') && /wash your hands/i.test(box4.textContent);
        const noPct4 = !/%/.test(box4.textContent + bar4.textContent);
        w4.destroy();
        // Now test when BOTH Whisper (network reject) AND Web Speech fail -> 3-path fallback (never blocks).
        window.fetch = (u, o) => (String(u).includes("/api/transcribe") ? Promise.reject(new TypeError("offline")) : realFetch(u, o));
        SR.prototype.start = function () { setTimeout(() => { this.onerror && this.onerror({ error: "network" }); this.onend && this.onend(); }, 10); };
        box4.innerHTML = ""; bar4.innerHTML = "";
        const w4b = mountSpeakCheck(box4, { phrases: [{ en: "milk", keywords: ["milk"] }], bar: bar4, onDone: r => { done4 = r; } });
        rmsLevel = 0.08;
        bar4.querySelector("#sc-mic").click();
        await until(() => whisper.getState() === "recording", 1000);
        await wait(45);
        rmsLevel = 0;
        await until(() => bar4.querySelector("#sc-done") && bar4.querySelector("#sc-type") && bar4.querySelector("#sc-retry"), 4000);
        const has3Paths = !!(bar4.querySelector("#sc-retry") && bar4.querySelector("#sc-done") && bar4.querySelector("#sc-type"));
        bar4.querySelector("#sc-done").click();
        w4b.destroy();
        check("FIX-speech-3 (4 - fallback chain: 503 -> Web Speech passes; fetch+WebSpeech fail -> 3-path fallback never blocks, no %): " +
          JSON.stringify({ fbWebSpeechUsed, passedViaFb, noPct4, has3Paths, selfDone: !!(done4 && done4.self) }),
          fbWebSpeechUsed && passedViaFb && noPct4 && has3Paths && !!(done4 && done4.self));
      } else {
        await until(() => bar4.querySelector("#sc-done") && bar4.querySelector("#sc-type"), 4000);
        const hasPaths = !!(bar4.querySelector("#sc-done") && bar4.querySelector("#sc-type"));
        w4.destroy();
        check("FIX-speech-3 (4 - fallback chain without native Web Speech -> 3-path fallback never blocks): " + JSON.stringify({ hasPaths }), hasPaths);
      }

      // 5. 10 consecutive Whisper attempts sequence mock + Me diagnostics (Full & Simple) + EN+VI Cloudflare privacy copy.
      rec.clearDiagHistory();
      const seq10 = ["apron", "wash", "hands", "milk", "coffee", "sugar", "medium", "large", "hot", "iced"];
      let seqIdx = 0;
      window.fetch = (u, o) => {
        if (String(u).includes("/api/transcribe")) {
          const word = seq10[seqIdx++];
          return Promise.resolve(new Response(JSON.stringify({ text: word }), { status: 200, headers: { "Content-Type": "application/json" } }));
        }
        return realFetch(u, o);
      };
      tracksStopped = 0; ctxClosed = 0;
      let seqPassed = 0;
      for (let i = 0; i < 10; i++) {
        rmsLevel = 0.08 + i * 0.005;
        const p = whisper.listen({ prompt: seq10[i], silenceMs: 40 });
        await until(() => whisper.getState() === "recording", 1000);
        await wait(45);
        rmsLevel = 0;
        const r = await p;
        if (r && r.text === seq10[i]) seqPassed++;
      }
      const hist5 = rec.getDiagHistory();
      const histOk = hist5.length === 10 && hist5.every((e, i) =>
        e.engine === "whisper" && e.ok === true && e.transcript === seq10[i] &&
        typeof e.recordDurationMs === "number" && typeof e.rmsPeak === "number" && e.rmsPeak > 0 &&
        typeof e.latencyMs === "number" && e.httpStatus === 200);
      const meBox5 = document.createElement("div");
      view.appendChild(meBox5);
      renderMe(meBox5, () => {});
      const meFullOk = meBox5.querySelectorAll("#me-diag-history .diag-hist-item").length === 10 &&
        /whisper/.test(meBox5.textContent) && /HTTP 200/.test(meBox5.textContent) &&
        /Cloudflare/.test(meBox5.textContent) && /không được lưu lại|không bao giờ được lưu lại/.test(meBox5.textContent);
      config.setProfile(config.GUEST, "simple_mode", true);
      await renderMe(meBox5, () => {});
      const meSimpleOk = meBox5.querySelectorAll("#me-diag-history .diag-hist-item").length === 10 &&
        /whisper/.test(meBox5.textContent) && /Cloudflare/.test(meBox5.textContent) && /không được lưu lại/.test(meBox5.textContent);
      config.setProfile(config.GUEST, "simple_mode", undefined);
      check("FIX-speech-3 (5 - 10 consecutive Whisper attempts all succeed, release tracks, Me Full+Simple show 10-event diagnostics + EN+VI privacy): " +
        JSON.stringify({ seqPassed, tracksStopped, ctxClosed, histOk, meFullOk, meSimpleOk }),
        seqPassed === 10 && tracksStopped === 10 && ctxClosed === 10 && histOk && meFullOk && meSimpleOk);

      // 6. WebAudio playback migration: plays via decodeAudioData + BufferSource without HTMLAudioElement, and falls back to HTMLAudioElement if decode fails.
      let waStarted = 0, waRate = 0, elPlayCalls = 0;
      const proto = HTMLMediaElement.prototype, realElPlay = proto.play;
      proto.play = function () { elPlayCalls++; setTimeout(() => this.onended && this.onended(), 5); return Promise.resolve(); };
      let failDecode = false;
      class TestPlaybackAC extends FakeAudioContext {
        createBufferSource() {
          const s = super.createBufferSource();
          const origStart = s.start.bind(s);
          s.start = function () { waStarted++; waRate = s.playbackRate.value; return origStart(); };
          return s;
        }
        decodeAudioData() {
          if (failDecode) return Promise.reject(new Error("decode-failed"));
          return Promise.resolve({ duration: 0.05 });
        }
      }
      window.AudioContext = TestPlaybackAC;
      window.webkitAudioContext = TestPlaybackAC;
      window.fetch = (u, o) => (/\.mp3/.test(String(u)) ? Promise.resolve(new Response(new Uint8Array([0, 1, 2, 3]), { status: 200 })) : realFetch(u, o));
      await audio.loadManifest();
      audio.manifestChanged(); // clear decoded cache
      await audio.loadManifest();
      const waOk1 = await audio.playLine({ pack: "cafe-counter", ref: "d-0" }, 1);
      const eng1 = audio.lastEngine();
      // Slow replay (0.75x) uses HTMLAudioElement so preservesPitch keeps natural speaker voice pitch.
      const waSlowOk = await audio.playLine({ pack: "cafe-counter", ref: "d-0" }, 0.75);
      const engSlow = audio.lastEngine();
      // Now force decodeAudioData failure on 1x -> falls back to HTMLAudioElement.
      failDecode = true;
      const waOk2 = await audio.playLine({ pack: "cafe-counter", ref: "d-1" }, 1);
      const eng2 = audio.lastEngine();
      proto.play = realElPlay;
      check("FIX-speech-3 (6 - WebAudio playback at 1x, pitch-preserving element at 0.75x, HTMLAudioElement fallback on decode error): " +
        JSON.stringify({ waOk1, eng1, waStarted, waRate, waSlowOk, engSlow, waOk2, eng2, elPlayCalls }),
        waOk1 === true && eng1 === "webaudio" && waStarted >= 1 && waRate === 1 &&
        waSlowOk === true && engSlow === "element" &&
        waOk2 === true && eng2 === "element" && elPlayCalls === 2);

      // 7. Integration test: functions/api/transcribe.js with mocked env.AI (success, AI error, oversize, wrong type, missing AI, rate-limit, non-POST).
      transcribeFn.resetRateLimit();
      const mkFormReq = (blob, prompt, extraHeaders = {}) => {
        const fd = new FormData();
        if (blob !== undefined) fd.append("audio", blob, "clip.mp4");
        if (prompt !== undefined) fd.append("prompt", prompt);
        return new Request("https://talkready.example/api/transcribe", {
          method: "POST",
          body: fd,
          headers: Object.assign({ "CF-Connecting-IP": "203.0.113.10" }, extraHeaders),
        });
      };
      let aiCalls = [];
      const goodEnv = {
        AI: {
          run: async (model, input) => {
            aiCalls.push({ model, input });
            return { text: "  wash your hands  " };
          },
        },
      };
      // 7a. Success
      const rOk = await transcribeFn.onRequestPost({ request: mkFormReq(new Blob([new Uint8Array([10, 20, 30, 40])], { type: "audio/mp4" }), "wash your hands"), env: goodEnv });
      const bOk = await rOk.json();
      const ok7a = rOk.status === 200 && bOk.text === "wash your hands" &&
        rOk.headers.get("Cache-Control") === "no-store" &&
        aiCalls.length === 1 && aiCalls[0].model === "@cf/openai/whisper-large-v3-turbo" &&
        aiCalls[0].input.language === "en" && aiCalls[0].input.initial_prompt === "wash your hands" &&
        typeof aiCalls[0].input.audio === "string" && aiCalls[0].input.audio.length > 0;
      // 7b. env.AI error -> 502; quota error -> 429; missing binding -> 503
      const rErr = await transcribeFn.onRequestPost({
        request: mkFormReq(new Blob([new Uint8Array([1, 2])], { type: "audio/webm" }), "milk"),
        env: { AI: { run: async () => { throw new Error("upstream boom"); } } },
      });
      const rQuota = await transcribeFn.onRequestPost({
        request: mkFormReq(new Blob([new Uint8Array([1, 2])], { type: "audio/webm" }), "milk"),
        env: { AI: { run: async () => { throw new Error("429 daily neuron quota exceeded"); } } },
      });
      const rNoAi = await transcribeFn.onRequestPost({
        request: mkFormReq(new Blob([new Uint8Array([1, 2])], { type: "audio/webm" }), "milk"),
        env: {},
      });
      // 7c. Oversize (> 2MB) -> 413
      const bigBuf = new Uint8Array(transcribeFn.MAX_BYTES + 16);
      const rBig = await transcribeFn.onRequestPost({
        request: mkFormReq(new Blob([bigBuf], { type: "audio/mp4" }), "apron"),
        env: goodEnv,
      });
      // 7d. Wrong MIME type (text/plain) & wrong request content-type (application/json) -> 415
      const rBadMime = await transcribeFn.onRequestPost({
        request: mkFormReq(new Blob(["hello"], { type: "text/plain" }), "apron"),
        env: goodEnv,
      });
      const rBadCt = await transcribeFn.onRequestPost({
        request: new Request("https://talkready.example/api/transcribe", { method: "POST", body: "{}", headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.11" } }),
        env: goodEnv,
      });
      // 7e. Non-POST -> 405
      const rGet = transcribeFn.onRequest({ request: new Request("https://talkready.example/api/transcribe", { method: "GET" }), env: goodEnv });
      // 7f. Rate-limit per-IP cap -> 429 with Retry-After
      transcribeFn.resetRateLimit();
      let rlStatus = 200, rlRetryAfter = null;
      for (let i = 0; i <= transcribeFn.RATE_LIMIT_MAX; i++) {
        const rr = await transcribeFn.onRequestPost({
          request: mkFormReq(new Blob([new Uint8Array([1, 2])], { type: "audio/mp4" }), "milk", { "CF-Connecting-IP": "198.51.100.77" }),
          env: goodEnv,
        });
        rlStatus = rr.status;
        rlRetryAfter = rr.headers.get("Retry-After");
      }
      transcribeFn.resetRateLimit();
      check("FIX-speech-3 (7 - /api/transcribe integration: 200 success, 502 error, 429 quota, 503 missing AI, 413 oversize, 415 wrong type, 405 GET, 429 rate-limit): " +
        JSON.stringify({ ok7a, err: rErr.status, quota: rQuota.status, noAi: rNoAi.status, big: rBig.status, badMime: rBadMime.status, badCt: rBadCt.status, get: rGet.status, rlStatus, rlRetryAfter }),
        ok7a && rErr.status === 502 && rQuota.status === 429 && rNoAi.status === 503 &&
        rBig.status === 413 && rBadMime.status === 415 && rBadCt.status === 415 &&
        rGet.status === 405 && rlStatus === 429 && Number(rlRetryAfter) >= 1);
    } finally {
      whisper.abort();
      rec.abort();
      tts.stop();
      tts.release.settleMs = prevSettle;
      Object.assign(whisper.timing, prevWhisperTiming);
      Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: realMediaDevices });
      window.MediaRecorder = realMR;
      window.AudioContext = realAC;
      window.webkitAudioContext = realWebkitAC;
      window.fetch = realFetch;
      if (realSR) Object.assign(SR.prototype, realSR);
      storage.state.settings.recognition = recWas;
      view.remove();
    }
  }

  // ---- FIX-audio-speed-ux: P0 audio fallback, Whisper speed, Ting chime, one-screen Words First ----
  {
    const audio = await import("../js/speech/audio.js");
    const whisper = await import("../js/speech/whisper.js");
    const sfx = await import("../js/ui/sfx.js");
    const storage = await import("../js/storage.js");
    const meMod = await import("../js/ui/me.js");
    const adminCfg = await import("../js/admin-config.js");
    const { mountSpeakCheck } = await import("../js/ui/speak-check.js");
    const transcribeFn = await import("../functions/api/transcribe.js");

    const realAC = window.AudioContext;
    const realWebkitAC = window.webkitAudioContext;
    const realFetch = window.fetch;
    const realElPlay = HTMLMediaElement.prototype.play;
    const realTing = storage.state.settings.ting;
    const pid = storage.activeId();
    const realSimple = adminCfg.getOverride(pid, "simple_mode");
    const view = document.createElement("div");
    view.id = "fix-aux-view";
    document.body.appendChild(view);

    try {
      // 1. P0 audio: mocked AudioContext states (running, stuck suspended >300ms, decode-error) all pick an audible path.
      let waStartCount = 0, elPlayCount = 0;
      let ctxMode = "running"; // "running" | "stuck-suspended" | "decode-error"
      class MockAudioCtx {
        constructor() {
          this.state = ctxMode === "stuck-suspended" ? "suspended" : "running";
          this.currentTime = 0;
          this.destination = {};
        }
        resume() {
          if (ctxMode === "stuck-suspended") return new Promise(() => {}); // stays suspended >300ms
          this.state = "running";
          return Promise.resolve();
        }
        decodeAudioData(_ab, ok, fail) {
          if (ctxMode === "decode-error") {
            if (fail) fail(new Error("mock decode fail"));
            return Promise.reject(new Error("mock decode fail"));
          }
          const buf = { duration: 0.05, numberOfChannels: 1, sampleRate: 16000, length: 800, getChannelData: () => new Float32Array(800) };
          if (ok) ok(buf);
          return Promise.resolve(buf);
        }
        createBufferSource() {
          const s = {
            buffer: null, playbackRate: { value: 1 }, onended: null,
            connect() {}, disconnect() {}, stop() {},
            start() { waStartCount++; setTimeout(() => { if (s.onended) s.onended(); }, 8); },
          };
          return s;
        }
        createBuffer(_ch, len, sr) { return { duration: len / sr, numberOfChannels: 1, sampleRate: sr, length: len }; }
      }
      window.AudioContext = MockAudioCtx;
      window.webkitAudioContext = MockAudioCtx;
      window.fetch = async url => {
        if (String(url).includes("/audio/")) {
          return new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02]).buffer, { status: 200 });
        }
        return realFetch(url);
      };
      HTMLMediaElement.prototype.play = function () {
        elPlayCount++;
        setTimeout(() => { this.onended && this.onended(); }, 8);
        return Promise.resolve();
      };

      // 1a. Running context -> WebAudio audible path
      audio.manifestChanged();
      await audio.loadManifest();
      ctxMode = "running";
      audio.resetAudioContext();
      const okRun = await audio.playLine({ pack: "cafe-counter", ref: "d-0" }, 1);
      const engRun = audio.lastEngine();

      // 1b. Stuck suspended (>300ms) -> automatic HTMLAudioElement fallback (audible)
      ctxMode = "stuck-suspended";
      audio.resetAudioContext();
      const elBeforeSusp = elPlayCount;
      const okSusp = await audio.playLine({ pack: "cafe-counter", ref: "d-1" }, 1);
      const engSusp = audio.lastEngine();
      const suspFellBack = elPlayCount > elBeforeSusp;

      // 1c. Decode error -> automatic HTMLAudioElement fallback (audible)
      ctxMode = "decode-error";
      audio.resetAudioContext();
      const elBeforeDec = elPlayCount;
      const okDec = await audio.playLine({ pack: "cafe-counter", ref: "d-2" }, 1);
      const engDec = audio.lastEngine();
      const decFellBack = elPlayCount > elBeforeDec;

      check("FIX-audio-speed-ux (1 - P0 audio: running->WebAudio, stuck-suspended->HTMLAudioElement, decode-error->HTMLAudioElement): " +
        JSON.stringify({ okRun, engRun, waStartCount, okSusp, engSusp, suspFellBack, okDec, engDec, decFellBack }),
        okRun === true && engRun === "webaudio" && waStartCount >= 1 &&
        okSusp === true && engSusp === "element" && suspFellBack &&
        okDec === true && engDec === "element" && decFellBack);

      // 2. P0 speed: 600ms silence auto-stop, low bitrate mono, HEAD warm endpoint, client-side silence trimming.
      const headRes = transcribeFn.onRequest({ request: new Request("https://talkready.example/api/transcribe", { method: "HEAD" }), env: {} });
      // Build a mock decoded buffer: 0.6s silence + 0.3s voice (0.25 amplitude) + 0.6s silence at 16kHz -> should trim to ~0.54s WAV.
      const sr = 16000;
      const pcm = new Float32Array(sr * 1.5);
      for (let k = Math.floor(sr * 0.6); k < Math.floor(sr * 0.9); k++) pcm[k] = 0.25 * Math.sin(k * 0.1);
      const trimCtx = {
        decodeAudioData: async () => ({ numberOfChannels: 1, sampleRate: sr, length: pcm.length, getChannelData: () => pcm }),
      };
      const origBlob = new Blob([new Uint8Array(64)], { type: "audio/webm" });
      const trimmed = await whisper.trimSilenceBlob(origBlob, { ctx: trimCtx });
      const savedMs = trimmed.trimmed ? (trimmed.origMs - trimmed.trimmedMs) : 0;
      const trimmedOk = trimmed.trimmed === true && trimmed.blob.type === "audio/wav" && savedMs >= 400 && trimmed.blob.size > 44;
      const failCtx = { decodeAudioData: async () => { throw new Error("cannot decode"); } };
      const fallbackTrim = await whisper.trimSilenceBlob(origBlob, { ctx: failCtx });
      const fallbackTrimOk = fallbackTrim.trimmed === false && fallbackTrim.blob === origBlob;

      check("FIX-audio-speed-ux (2 - P0 speed: silenceMs=600, low bitrate, HEAD 204 warm, client-side silence trim + fallback): " +
        JSON.stringify({ silenceMs: whisper.timing.silenceMs, bps: whisper.timing.audioBitsPerSecond, headStatus: headRes.status, trimmedOk, savedMs, fallbackTrimOk }),
        whisper.timing.silenceMs === 600 && whisper.timing.audioBitsPerSecond <= 32000 &&
        headRes.status === 204 && trimmedOk && fallbackTrimOk);

      // 3. P0 Ting: gentle oscillator chime on pass, mute toggle in Full + Simple Me, silent when muted.
      let tingOscStarted = 0;
      class TingMockAC {
        constructor() { this.state = "running"; this.currentTime = 0; this.destination = {}; }
        resume() { this.state = "running"; return Promise.resolve(); }
        createAnalyser() { return { connect() {} }; }
        createOscillator() {
          return {
            type: "sine", frequency: { value: 0 },
            connect() { return { connect() {} }; },
            start() { tingOscStarted++; }, stop() {},
          };
        }
        createGain() {
          return {
            gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
            connect() {},
          };
        }
      }
      window.AudioContext = TingMockAC;
      window.webkitAudioContext = TingMockAC;
      storage.state.settings.ting = true;
      const tBefore = sfx.tingPlayed.length;
      const tAccepted = sfx.playTing();
      const tPlayed = await sfx.lastTing();
      const tAfter = sfx.tingPlayed.length;
      storage.state.settings.ting = false;
      const tMuted = sfx.playTing();
      const tMutedPlayed = await sfx.lastTing();
      storage.state.settings.ting = true;

      // Full Me + Simple Me both expose #me-ting toggle and update state.settings.ting.
      adminCfg.setProfile(pid, "simple_mode", false);
      meMod.renderMe(view, () => {});
      const fullTingEl = view.querySelector("#me-ting");
      let fullToggleOk = false;
      if (fullTingEl) {
        fullTingEl.checked = false;
        fullTingEl.onchange();
        fullToggleOk = storage.state.settings.ting === false;
        fullTingEl.checked = true;
        fullTingEl.onchange();
      }
      adminCfg.setProfile(pid, "simple_mode", true);
      meMod.renderMe(view, () => {});
      const simpleTingEl = view.querySelector("#me-ting");
      let simpleToggleOk = false;
      if (simpleTingEl) {
        simpleTingEl.checked = false;
        simpleTingEl.onchange();
        simpleToggleOk = storage.state.settings.ting === false;
        simpleTingEl.checked = true;
        simpleTingEl.onchange();
      }
      adminCfg.setProfile(pid, "simple_mode", realSimple);

      check("FIX-audio-speed-ux (3 - P0 Ting: plays when enabled, silent when muted, Full+Simple Me toggle parity): " +
        JSON.stringify({ tAccepted, tPlayed, tingOscStarted, delta: tAfter - tBefore, tMuted, tMutedPlayed, fullToggleOk, simpleToggleOk }),
        tAccepted === true && tPlayed === true && tingOscStarted >= 2 && (tAfter - tBefore) === 1 &&
        tMuted === false && tMutedPlayed === false && fullToggleOk && simpleToggleOk);

      // 4. P0 one-screen Words First: compact pass banner, sticky Continue+Stay (>=56px), 1.2s auto-advance + tap-to-stay.
      const realMR = window.MediaRecorder;
      const realMD = navigator.mediaDevices;
      const cssLink = document.createElement("link");
      cssLink.rel = "stylesheet";
      cssLink.href = "../css/app.css";
      await new Promise(res => { cssLink.onload = cssLink.onerror = res; document.head.appendChild(cssLink); });
      try {
        Object.defineProperty(navigator, "mediaDevices", {
          configurable: true,
          value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
        });
        window.MediaRecorder = class {
          static isTypeSupported() { return true; }
          constructor() { this.state = "inactive"; this.mimeType = "audio/webm"; }
          start() {
            this.state = "recording";
            setTimeout(() => {
              if (this.ondataavailable) this.ondataavailable({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "audio/webm" }) });
              this.state = "inactive";
              if (this.onstop) this.onstop();
            }, 20);
          }
          stop() { this.state = "inactive"; }
        };
        window.fetch = async url => {
          if (String(url).includes("/api/transcribe")) {
            return new Response(JSON.stringify({ text: "sink" }), { status: 200, headers: { "Content-Type": "application/json" } });
          }
          return realFetch(url);
        };
        // 4a. Tap-to-stay cancels auto-advance
        view.innerHTML = '<div id="wf-t-box"></div><div class="action-bar" id="wf-t-bar"></div>';
        let stayedDone = false;
        const w1 = mountSpeakCheck(view.querySelector("#wf-t-box"), {
          phrases: [{ en: "sink", keywords: ["sink"] }],
          bar: view.querySelector("#wf-t-bar"),
          autoAdvanceMs: 300,
          autoStart: true,
          onDone: () => { stayedDone = true; },
        });
        for (let k = 0; k < 40 && !view.querySelector("#sc-stay"); k++) await new Promise(r => setTimeout(r, 25));
        const banner1 = !!view.querySelector("#wf-t-box .result-banner.good");
        const stayBtn = view.querySelector("#sc-stay");
        const nextBtn = view.querySelector("#sc-next");
        const stayH = stayBtn ? stayBtn.getBoundingClientRect().height : 0;
        const nextH = nextBtn ? nextBtn.getBoundingClientRect().height : 0;
        if (stayBtn) stayBtn.click();
        await new Promise(r => setTimeout(r, 400));
        const stayedOk = !stayedDone && view.querySelector("#wf-t-box").dataset.stayed === "1";
        w1.destroy();

        // 4b. Auto-advance fires when user does not tap Stay
        view.innerHTML = '<div id="wf-a-box"></div><div class="action-bar" id="wf-a-bar"></div>';
        let autoDone = false;
        const w2 = mountSpeakCheck(view.querySelector("#wf-a-box"), {
          phrases: [{ en: "sink", keywords: ["sink"] }],
          bar: view.querySelector("#wf-a-bar"),
          autoAdvanceMs: 80,
          autoStart: true,
          onDone: () => { autoDone = true; },
        });
        for (let k = 0; k < 40 && !autoDone; k++) await new Promise(r => setTimeout(r, 25));
        w2.destroy();

        check("FIX-audio-speed-ux (4 - P0 one-screen Words First: compact pass banner, >=56px Continue+Stay, tap-to-stay, auto-advance): " +
          JSON.stringify({ banner1, stayH, nextH, stayedOk, autoDone }),
          banner1 && stayH >= 56 && nextH >= 56 && stayedOk && autoDone);
      } finally {
        cssLink.remove();
        window.MediaRecorder = realMR;
        Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: realMD });
      }
    } finally {
      window.AudioContext = realAC;
      window.webkitAudioContext = realWebkitAC;
      window.fetch = realFetch;
      HTMLMediaElement.prototype.play = realElPlay;
      audio.resetAudioContext();
      storage.state.settings.ting = realTing;
      adminCfg.setProfile(pid, "simple_mode", realSimple);
      view.remove();
    }
  }

  // ---- Stage A Foundations: foundations-01..24 micro-lessons ----
  {
    const { loadAllPacks, loadPack } = await import("../js/content-loader.js");
    const { runLesson, lessonSteps } = await import("../js/engine/lesson-engine.js");
    const { renderHome } = await import("../js/ui/home.js");
    const { renderPacks, renderPack } = await import("../js/ui/packs.js");
    const mapMod = await import("../js/ui/map.js");
    const { TRACK_SECTIONS } = await import("../js/learning/tracks.js");
    const audio = await import("../js/speech/audio.js");
    const adminCfg = await import("../js/admin-config.js");
    const storage = await import("../js/storage.js");
    const pid = storage.activeId();
    const realSimple = adminCfg.isSimple();
    const view = document.createElement("div");
    view.style.width = "375px";
    document.body.appendChild(view);
    const cssA = document.createElement("link"); cssA.rel = "stylesheet"; cssA.href = "../css/app.css";
    const cssL = document.createElement("link"); cssL.rel = "stylesheet"; cssL.href = "../css/learning.css";
    document.head.append(cssA, cssL);
    await Promise.all([cssA, cssL].map(l => new Promise(r => { l.onload = r; l.onerror = r; setTimeout(r, 400); })));
    try {
      await audio.loadManifest();
      const all = await loadAllPacks();
      const fPacks = all.filter(p => /^foundations-/.test(p.id));
      const specOk = fPacks.length === 24 && fPacks.every(p =>
        p.stage === "A" && (p.words || []).length >= 4 && (p.words || []).length <= 6 && (p.roleplays || []).length === 0 &&
        p.patternCard && p.patternCard.pattern && p.patternCard.pattern.en && p.patternCard.pattern.vi &&
        (p.patternCard.examples || []).length >= 5 && !!p.soundFocus &&
        lessonSteps(p).join(",") === "words,pattern,chunks,listenPick" &&
        p.words.every(w => audio.hasLine({ pack: p.id, ref: "w-" + w.word.toLowerCase() })) &&
        p.phrases.every(ph => audio.hasLine({ pack: p.id, ref: "p-" + ph.id }))
      );
      check("Stage A Foundations (1 - 24 micro-lessons: 4-6 words each, soundFocus, 5-sentence patternCard EN+VI, no role-play, normalized audio): " + JSON.stringify({ count: fPacks.length, specOk }), specOk);

      const firstTrack = TRACK_SECTIONS[0] && TRACK_SECTIONS[0].id === "foundations";
      adminCfg.setProfile(pid, "simple_mode", false);
      await renderHome(view, () => {});
      const fullHomeFirst = view.querySelector(".track-group") && view.querySelector(".track-group").dataset.track === "foundations";
      await renderPacks(view, () => {});
      const fullPacksFirst = view.querySelector(".track-group") && view.querySelector(".track-group").dataset.track === "foundations";
      await mapMod.renderMap(view, () => {});
      const mapSecs = [...view.querySelectorAll(".map-screen > section[id^='map-']")].map(s => s.id);
      const mapFirst = mapSecs.indexOf("map-foundations") >= 0 && mapSecs.indexOf("map-foundations") < mapSecs.indexOf("map-cafe");
      adminCfg.setProfile(pid, "simple_mode", true);
      await renderPacks(view, () => {});
      const simplePacksFirst = view.querySelector(".track-group") && view.querySelector(".track-group").dataset.track === "foundations";
      await renderPack(view, () => {}, "foundations-01");
      const simpleNoRp = !view.querySelector("#pk-rp") && !!view.querySelector("#pk-pattern");
      adminCfg.setProfile(pid, "simple_mode", false);
      check("Stage A Foundations (2 - Foundations track heading placed first in Home, Situations, Map, Full + Simple parity): " +
        JSON.stringify({ firstTrack, fullHomeFirst, fullPacksFirst, mapFirst, simplePacksFirst, simpleNoRp }),
        firstTrack && fullHomeFirst && fullPacksFirst && mapFirst && simplePacksFirst && simpleNoRp);

      const p1 = await loadPack("foundations-01");
      let finished = false;
      const run = runLesson(view, p1, { noScene: true, onExit: () => { finished = true; } });
      await new Promise(r => setTimeout(r, 30));
      const noDaBiet = !view.querySelector("#wf-known") && !/Đã biết/.test(view.textContent);
      const hasISaidIt = !!view.querySelector("#sc-done");
      const saidH = view.querySelector("#sc-done") ? view.querySelector("#sc-done").getBoundingClientRect().height : 0;
      const noPercent = !/%/.test(view.textContent);
      // Step 1: 4 words via "I said it"
      for (let k = 0; k < 4; k++) { view.querySelector("#sc-done").click(); await new Promise(r => setTimeout(r, 20)); }
      // Step 2: Pattern card EN+VI
      const hasPatternCard = !!view.querySelector("#pattern-card") && view.querySelector("#pattern-card").textContent.includes(p1.patternCard.pattern.en) && view.querySelector("#pattern-card").textContent.includes(p1.patternCard.pattern.vi);
      const patBtnH = view.querySelector("#sc-done") ? view.querySelector("#sc-done").getBoundingClientRect().height : 0;
      for (let k = 0; k < p1.patternCard.examplePhrases.length; k++) { view.querySelector("#sc-done").click(); await new Promise(r => setTimeout(r, 20)); }
      // Step 3: Chunks (4)
      for (let k = 0; k < p1.chunkPhrases.length; k++) { view.querySelector("#ch-next").click(); await new Promise(r => setTimeout(r, 20)); }
      // Step 4: ListenPick (3)
      for (let k = 0; k < p1.listenPick.length; k++) {
        const opt = view.querySelector(".option");
        if (opt) opt.click();
        await new Promise(r => setTimeout(r, 20));
        const nxt = view.querySelector("#lp-next") || view.querySelector(".action-bar .btn.primary");
        if (nxt) nxt.click();
        await new Promise(r => setTimeout(r, 20));
      }
      const reachedFinish = !!view.querySelector(".finish") && !view.querySelector(".rp-turn");
      run.destroy();
      check("Stage A Foundations (3 - micro-lesson walkthrough: I said it not Đã biết, EN+VI pattern card, >=56px targets, no %, no role-play): " +
        JSON.stringify({ noDaBiet, hasISaidIt, saidH, noPercent, hasPatternCard, patBtnH, reachedFinish }),
        noDaBiet && hasISaidIt && saidH >= 56 && noPercent && hasPatternCard && patBtnH >= 56 && reachedFinish);
    } finally {
      cssA.remove(); cssL.remove();
      adminCfg.setProfile(pid, "simple_mode", realSimple);
      view.remove();
    }
  }

  const failed = results.filter(r => !r.ok);
  out.innerHTML = results.map(r => '<span class="' + (r.ok ? "pass" : "fail") + '">' + (r.ok ? "PASS " : "FAIL ") + "</span>" + r.name.replace(/</g, "&lt;") + (r.ok ? "" : "\n    " + r.detail.replace(/</g, "&lt;"))).join("\n") +
    "\n\n" + (results.length - failed.length) + "/" + results.length + " passed";
  window.__results = { results, failed: failed.length };
}
main().catch(e => { out.textContent = "ERROR " + e.stack; window.__results = { error: String(e.stack) }; });
