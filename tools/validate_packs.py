#!/usr/bin/env python3
"""Validate every content pack listed in packs/index.json (mirrors js/content-loader.js rules).
Usage: python3 tools/validate_packs.py"""
import json, os, subprocess, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent / "packs"
errors = []

def need(cond, pack, msg):
    if not cond: errors.append(f"{pack}: {msg}")

def ref_ok(pmap, ref):
    if isinstance(ref, (str, int)): return str(ref) in pmap
    if isinstance(ref, dict): return ("phrase" in ref and str(ref["phrase"]) in pmap) or bool(ref.get("en"))
    return False

def ref_en(pmap, ref):
    if isinstance(ref, (str, int)): return (pmap.get(str(ref)) or {}).get("en")
    if isinstance(ref, dict): return ref.get("en") or (pmap.get(str(ref.get("phrase"))) or {}).get("en")
    return None

# P0-4 listen-and-pick items (mirrors js/engine/steps/listen-pick.js). meaning (default): options are pictures and/or
# Vietnamese, never English; discrimination: exactly two English lines, both from this pack's dialogue (heard + read in the reveal).
def listen_pick_errors(p, pmap):
    out, lp = [], p.get("listenPick")
    if lp is None: return out
    if not isinstance(lp, list) or not lp: return ["listenPick must be a non-empty list"]
    heard = {ref_en(pmap, l) for l in p.get("dialogue", {}).get("lines", [])} - {None}
    used = {}
    for k, it in enumerate(lp):
        where = f"listenPick[{k}]"
        if not isinstance(it, dict): out.append(f"{where} must be an object"); continue
        kind = it.get("kind", "meaning")
        if kind not in ("meaning", "discrimination"): out.append(f"{where}: kind must be meaning or discrimination"); continue
        if not ref_ok(pmap, it.get("phrase")): out.append(f"{where}: bad phrase {it.get('phrase')!r}")
        opts = it.get("options")
        if kind == "meaning":
            if opts is None: continue
            if not isinstance(opts, list) or not 2 <= len(opts) <= 4: out.append(f"{where}: meaning options must be a list of 2-4"); continue
            if any(not isinstance(o, dict) or o.get("en") or "phrase" in o for o in opts): out.append(f"{where}: a meaning item must not have English options (use vi and/or icon)")
            elif any(not (o.get("vi") or o.get("icon")) for o in opts): out.append(f"{where}: every meaning option needs vi or icon")
            if not (isinstance(it.get("answer"), int) and 0 <= it["answer"] < len(opts)): out.append(f"{where}: answer must index options"); continue
            vis = [o.get("vi") for o in opts if isinstance(o, dict) and o.get("vi")]
            if len(set(vis)) != len(vis): out.append(f"{where}: two meaning options share the same Vietnamese")
            tvi = (pmap.get(str(it.get("phrase"))) or {}).get("vi")
            ans = opts[it["answer"]]
            if tvi and isinstance(ans, dict) and ans.get("vi") and ans["vi"] != tvi: out.append(f"{where}: the answer option's vi must be the heard phrase's vi")
            # A wrong option shared by two items gives the answer away once the first is revealed.
            for j, o in enumerate(opts):
                v = isinstance(o, dict) and o.get("vi")
                if j == it["answer"] or not v: continue
                if v in used: out.append(f"{where}: wrong option {v!r} is also a wrong option of listenPick[{used[v]}]")
                used[v] = k
        else:
            ens = [ref_en(pmap, o) for o in opts] if isinstance(opts, list) else []
            if len(ens) != 2 or None in ens or ens[0] == ens[1]: out.append(f"{where}: a discrimination item needs exactly two different English lines"); continue
            if ref_en(pmap, it.get("phrase")) not in ens: out.append(f"{where}: the heard phrase must be one of the two options")
            if not all(e in heard for e in ens): out.append(f"{where}: discrimination options must be lines from this pack's dialogue")
    return out

def _lp_self_test():
    pm = {"1": {"en": "A latte, please.", "vi": "Một ly latte"}, "2": {"en": "A large, please."}, "3": {"en": "Not in the dialogue."}}
    base = {"dialogue": {"lines": [{"phrase": "1"}, {"en": "A large, please."}]}}
    case = lambda items: listen_pick_errors(dict(base, listenPick=items), pm)
    good = [{"phrase": "1", "kind": "meaning"}, {"phrase": "1"}, {"phrase": "1", "kind": "meaning", "options": [{"vi": "Một ly latte", "icon": "☕"}, {"vi": "Một ly trà"}], "answer": 0},
            {"phrase": "1", "kind": "discrimination", "options": ["1", "2"]}]
    bad = [{"phrase": "1", "kind": "meaning", "options": [{"en": "A latte"}, {"vi": "x"}], "answer": 0}, {"phrase": "1", "kind": "meaning", "options": ["1", "2"], "answer": 0},
           {"phrase": "1", "kind": "discrimination", "options": ["1", "3"]}, {"phrase": "1", "kind": "discrimination", "options": ["1"]}, {"phrase": "1", "kind": "other"},
           {"phrase": "1", "kind": "meaning", "options": [{"vi": "Một ly trà"}, {"vi": "Một ly latte"}], "answer": 0},
           {"phrase": "1", "kind": "meaning", "options": [{"vi": "Một ly latte"}, {"vi": "Một ly latte"}], "answer": 0}]
    assert not case(good), case(good)
    assert all(case([b]) for b in bad), [case([b]) for b in bad]
    pm["2"]["vi"] = "Một ly lớn"
    shared = lambda d: {"phrase": "1", "kind": "meaning", "options": [{"vi": "Một ly latte"}, {"vi": d}], "answer": 0}
    assert case([shared("Một ly trà"), dict(shared("Một ly trà"), phrase="2", options=[{"vi": "Một ly lớn"}, {"vi": "Một ly trà"}], answer=0)])
    assert not case([shared("Một ly trà"), dict(shared("x"), phrase="2", options=[{"vi": "Một ly lớn"}, {"vi": "Bánh"}], answer=0)])
_lp_self_test()

# Script = practice (owner finding 2026-11-24): a role-play model answer is a VERBATIM line of the same pack (phrase or
# dialogue line, punctuation-insensitive) and never a phrase marked "modelAnswer": false (kept for the record, flagged in QA).
def canon(t): return " ".join("".join(c if c.isalnum() or c == "'" else " " for c in (t or "").lower().replace("\u2019", "'")).split())

def model_answer_errors(p, pmap):
    lines = {canon(ref_en(pmap, l)) for l in p.get("dialogue", {}).get("lines", [])} | {canon(x.get("en")) for x in p.get("phrases", [])}
    out = []
    for rp in p.get("roleplays", []):
        for ti, t in enumerate(rp.get("turns", [])):
            for r in ([t.get("you")] if not isinstance(t.get("you"), list) else t["you"]):
                where = f"roleplay {rp.get('id')} turn {ti}"
                en = ref_en(pmap, r)
                if en and canon(en) not in lines: out.append(f"{where}: model answer “{en}” is not a verbatim line of this pack's dialogue or phrases")
                ph = pmap.get(str(r if not isinstance(r, dict) else r.get("phrase")))
                if ph and ph.get("modelAnswer") is False: out.append(f"{where}: phrase {ph['id']} “{ph['en']}” is marked modelAnswer: false")
    return out

def _model_self_test():
    fx = json.loads((ROOT.parent / "tests" / "fixtures" / "broken-model-answer.json").read_text())
    errs = model_answer_errors(fx, {str(x["id"]): x for x in fx["phrases"]})
    assert any("“Good morning! What can I get started for you?” is marked modelAnswer: false" in e for e in errs), errs
    assert any("“Morning! What can I get you?” is not a verbatim line" in e for e in errs), errs
    assert len(errs) == 2, errs  # the verbatim answers (phrase ref, dialogue line, other punctuation) pass
    return len(errs)

model_count = {"answers": 0, "fixture": _model_self_test()}

idx = json.loads((ROOT / "index.json").read_text())
lp_count = {"meaning": 0, "discrimination": 0, "packs": 0}
for pid in idx["packs"]:
    f = ROOT / f"{pid}.json"
    if not f.exists(): errors.append(f"{pid}: file missing"); continue
    p = json.loads(f.read_text())
    need(p.get("id") == pid, pid, "id must match file name")
    for k in ("title", "canDo"):
        need(isinstance(p.get(k), dict) and p[k].get("en") and p[k].get("vi"), pid, f"{k} needs en + vi")
    for k, w in (p.get("finishWell") or {}).items():
        need(k in ("roleplay", "say", "dialogue", "shadow", "phrases"), pid, f"finishWell: unknown key {k}")
        need(isinstance(w, dict) and w.get("en") and w.get("vi"), pid, f"finishWell.{k} needs en + vi")
    pmap = {str(x["id"]): x for x in p.get("phrases", [])}
    need(pmap, pid, "no phrases")
    for x in p.get("phrases", []): need(x.get("en") and x.get("vi"), pid, f"phrase {x.get('id')} needs en + vi")
    if p.get("sections"):
        sids = {s_.get("id") for s_ in p["sections"]}
        for x in p.get("phrases", []): need(x.get("section") in sids, pid, f"phrase {x.get('id')} needs a section (the phrasebook only lists phrases in a section)")
    for l in p.get("dialogue", {}).get("lines", []):
        need(ref_ok(pmap, l), pid, f"bad dialogue line {l}")
        if l.get("en"): need(l.get("vi"), pid, f"dialogue line needs vi: {l['en']}")
    need(p.get("dialogue", {}).get("lines"), pid, "dialogue.lines missing")
    g = p.get("dialogue", {}).get("gist")  # optional listen-first meaning question
    if g is not None:
        opts, n = g.get("options"), len(p.get("dialogue", {}).get("lines", []))
        need(isinstance(g.get("question"), dict) and g["question"].get("vi"), pid, "dialogue.gist.question.vi missing")
        need(isinstance(opts, list) and 2 <= len(opts) <= 4 and all(isinstance(o, dict) and o.get("vi") for o in opts), pid, "dialogue.gist.options: 2-4 options with vi")
        need(isinstance(g.get("answer"), int) and isinstance(opts, list) and 0 <= g["answer"] < len(opts), pid, "dialogue.gist.answer must index options")
        need(isinstance(g.get("line"), int) and 0 <= g["line"] < n, pid, "dialogue.gist.line must index dialogue.lines")
        if isinstance(opts, list): need(len({o.get("vi") for o in opts if isinstance(o, dict)}) == len(opts), pid, "dialogue.gist.options must differ")
    sc = p.get("sceneCard")  # optional step-0 scene card text (Vietnamese)
    if sc is not None:
        for k in ("place", "goal"):
            if k in sc: need(isinstance(sc[k], dict) and sc[k].get("vi"), pid, f"sceneCard.{k}.vi missing")
    need(3 <= len(p.get("chunks", [])) <= 5, pid, "chunks must have 3-5 items")
    for c in p.get("chunks", []): need(ref_ok(pmap, c), pid, f"bad chunk {c}")
    for e in listen_pick_errors(p, pmap): errors.append(f"{pid}: {e}")
    lp_kinds = [(x.get("kind") or "meaning") if isinstance(x, dict) else "?" for x in (p.get("listenPick") or [])]
    lp_count["meaning"] += lp_kinds.count("meaning"); lp_count["discrimination"] += lp_kinds.count("discrimination"); lp_count["packs"] += bool(lp_kinds)
    if p.get("stage") == "A":
        need(not p.get("roleplays"), pid, "Stage A micro-lessons must have no roleplays")
        need(4 <= len(p.get("words") or []) <= 6, pid, "Stage A micro-lessons must have 4-6 words")
        pc = p.get("patternCard")
        need(isinstance(pc, dict) and isinstance(pc.get("pattern"), dict) and pc["pattern"].get("en") and pc["pattern"].get("vi"), pid, "Stage A patternCard.pattern needs en + vi")
        if isinstance(pc, dict):
            if pc.get("tip") is not None: need(isinstance(pc["tip"], dict) and pc["tip"].get("en") and pc["tip"].get("vi"), pid, "patternCard.tip needs en + vi")
            need(isinstance(pc.get("examples"), list) and pc["examples"], pid, "Stage A patternCard.examples missing")
            for ex in pc.get("examples") or []: need(ref_ok(pmap, ex), pid, f"bad patternCard example {ex}")
    else:
        need(p.get("roleplays"), pid, "no roleplays")
    for rp in p.get("roleplays", []):
        need(rp.get("id") and rp.get("goal") and rp.get("turns"), pid, f"roleplay {rp.get('id')} needs id, goal, turns")
        if rp.get("role") is not None: need(isinstance(rp["role"], dict) and rp["role"].get("en") and rp["role"].get("vi"), pid, f"roleplay {rp.get('id')}: role needs en + vi")
        for t in rp.get("turns", []):
            need(t.get("other", {}).get("en"), pid, f"roleplay {rp.get('id')}: turn needs other.en")
            need(t.get("other", {}).get("vi"), pid, f"roleplay {rp.get('id')}: turn needs other.vi")
            for r in ([t.get("you")] if not isinstance(t.get("you"), list) else t["you"]): need(ref_ok(pmap, r), pid, f"roleplay {rp.get('id')}: bad answer {r}")
            model_count["answers"] += len([t.get("you")] if not isinstance(t.get("you"), list) else t["you"])
    for e in model_answer_errors(p, pmap): errors.append(f"{pid}: {e}")
    # P1-04 task outcome (pack level or per role-play) and D-07 real-world missions: full EN + VI.
    def task_ok(t): return isinstance(t, dict) and t.get("en") and t.get("vi") and (t.get("can") is None or (t["can"].get("en") and t["can"].get("vi")))
    if p.get("taskOutcome") is not None: need(task_ok(p["taskOutcome"]), pid, "taskOutcome needs en + vi (and can.en + can.vi)")
    for rp in p.get("roleplays", []):
        if rp.get("taskOutcome") is not None: need(task_ok(rp["taskOutcome"]), pid, f"roleplay {rp.get('id')}: taskOutcome needs en + vi")
    if pid.startswith("cafe-"): need(p.get("taskOutcome") or all(rp.get("taskOutcome") for rp in p.get("roleplays", [])), pid, "café packs need a taskOutcome")
    mids = [m.get("id") for m in p.get("missions", [])]
    need(len(set(mids)) == len(mids), pid, "mission ids must be unique")
    rpids = {rp.get("id") for rp in p.get("roleplays", [])}
    for m in p.get("missions", []):
        need(m.get("id") and m.get("en") and m.get("vi"), pid, f"mission {m.get('id')} needs id, en, vi")
        need(m.get("rp") is None or m["rp"] in rpids, pid, f"mission {m.get('id')}: unknown role-play {m.get('rp')}")
    need(p.get("sos", {}).get("phrases"), pid, "sos.phrases missing")
    for r in p.get("sos", {}).get("phrases", []): need(ref_ok(pmap, r), pid, f"bad sos ref {r}")
    print(f"{pid}: {len(pmap)} phrases, {len(p.get('chunks', []))} chunks, {len(p.get('roleplays', []))} role-plays")

print(f"model answers: {model_count['answers']} role-play answers are verbatim pack lines (rule self-test: broken fixture caught {model_count['fixture']} errors)")
print(f"listen-pick: {lp_count['meaning']} meaning + {lp_count['discrimination']} discrimination items in {lp_count['packs']} packs (rules self-test passed)")

# Repair card (packs/repair-card.json): every strategy needs en + vi; pack references must resolve.
rc = json.loads((ROOT / "repair-card.json").read_text())
for k in ("title", "intro"):
    need(rc.get(k, {}).get("en") and rc[k].get("vi"), "repair-card", f"{k} needs en + vi")
need(rc.get("strategies"), "repair-card", "no strategies")
for s in rc.get("strategies", []):
    sid = s.get("id")
    need(sid and s.get("label", {}).get("en") and s["label"].get("vi"), "repair-card", f"strategy {sid} needs id + label en/vi")
    need(s.get("phrases"), "repair-card", f"strategy {sid} has no phrases")
    if s.get("tip"): need(s["tip"].get("en") and s["tip"].get("vi"), "repair-card", f"strategy {sid} tip needs en + vi")
    for r in s.get("phrases", []):
        if r.get("pack"):
            pf = ROOT / f"{r['pack']}.json"
            ok = r["pack"] in idx["packs"] and pf.exists() and str(r.get("phrase")) in {str(x["id"]) for x in json.loads(pf.read_text())["phrases"]}
            need(ok, "repair-card", f"strategy {sid}: bad reference {r}")
        else: need(r.get("en") and r.get("vi"), "repair-card", f"strategy {sid}: phrase needs en + vi")
print(f"repair-card: {len(rc.get('strategies', []))} strategies")

# Numbers drill (packs/numbers-drill.json, R-02): all copy bilingual, data complete; values are generated at run time.
nd = json.loads((ROOT / "numbers-drill.json").read_text())
bil = lambda o: isinstance(o, dict) and o.get("en") and o.get("vi")
for k in ("title", "intro", "rulesTitle", "canDo"): need(bil(nd.get(k)), "numbers", f"{k} needs en + vi")
for k, c in nd.get("copy", {}).items(): need(bil(c), "numbers", f"copy.{k} needs en + vi")
need(set(nd.get("modes", {})) == {"listen", "say"}, "numbers", "modes must be listen + say")
for k, m in nd.get("modes", {}).items():
    need(bil(m) and bil(m.get("about")) and bil(m.get("prompt")), "numbers", f"mode {k} needs en/vi, about, prompt")
need(nd.get("rules"), "numbers", "rules missing")
for r in nd.get("rules", []): need(bil(r) and r.get("written") and r.get("say"), "numbers", f"rule {r.get('id')} needs en/vi + written + say")
cats = nd.get("categories", {})
need(set(cats) >= {"money", "time", "phone", "qty"}, "numbers", "needs money, time, phone, qty")
for k, c in cats.items():
    need(bil(c.get("label")), "numbers", f"category {k} label needs en + vi")
    for f in c.get("frames", []) + [f for kd in c.get("kinds", []) for f in kd.get("frames", [])]:
        need(bil(f) and "{spoken}" in f["en"].lower() and "{written}" in f["vi"], "numbers", f"category {k}: frame needs en {{spoken}} + vi {{written}}")
need(all(x in nd.get("roundPlan", []) for x in ("money", "time", "phone", "qty")), "numbers", "roundPlan must cover every category")
need(nd.get("unlockAfter") in idx["packs"] and nd.get("placeAfter") in idx["packs"], "numbers", "unlockAfter/placeAfter must be listed packs")
need(len(nd.get("words", {}).get("ones", [])) == 20 and len(nd["words"].get("tens", [])) == 10, "numbers", "words.ones needs 0-19, words.tens 10 entries")
print(f"numbers: {len(cats)} categories, {len(nd.get('rules', []))} rules")

# Off-script role-play turns (R-06): A1+/A2 only (café 15–40, First week, Job interview, Supermarket, Bus & train, Doctor, Pharmacy). The model answer must pass the same
# keyword rule the app uses: one repair + confirm pattern from the repair card plus one of the turn's confirm words.
import re
STOP = set(("a an the to of and or in on at for is are am be my your our it this that you me i we can could would "
  "do does did have has had please just let oh eh isn't it's that's i'm i'll there's don't sorry okay ok yes no").split(" "))
def norm(t):
    t = t.lower().replace("’", "'").replace("‘", "'").replace("$", " ")
    t = re.sub(r"[^a-z0-9'.\s-]", " ", t); t = re.sub(r"(\D)\.|\.(\D|$)", r"\1 \2", t)
    return re.sub(r"\s+", " ", t.replace("-", " ")).strip()
stem = lambda w: re.sub(r"(ing|ed|es|s)$", "", w) if len(w) > 4 else w
def kw_pass(keywords, text):
    text = norm(text); toks = text.split(" ")
    def one(alts):
        for a in (alts if isinstance(alts, list) else [alts]):
            n = norm(str(a))
            if n and ((" " + text + " ").find(" " + n + " ") >= 0 if " " in n else any(t == n or stem(t) == stem(n) for t in toks)): return True
        return False
    hit = sum(1 for k in keywords if one(k)); n = len(keywords)
    return hit >= (n if n <= 2 else -(-n * 6 // 10))
bil2 = lambda o: isinstance(o, dict) and o.get("en") and o.get("vi")
osc = rc.get("offScript", {})
need(bil2(osc.get("label")) and bil2(osc.get("tip")), "repair-card", "offScript needs bilingual label + tip")
KINDS = {k for k, v in osc.get("kinds", {}).items() if bil2(v)}
need(KINDS >= {"changeMind", "twoInOne", "offMenu"}, "repair-card", "offScript.kinds needs changeMind, twoInOne, offMenu (en + vi)")
patterns = [x["keywords"] for s in rc.get("strategies", []) for x in s.get("phrases", []) if isinstance(x, dict) and x.get("keywords")]
need(len(patterns) >= 2, "repair-card", "needs at least two repair + confirm patterns with keywords")
def a1plus(pid):
    m = re.match(r"cafe-(\d+)", pid)
    return pid in ("cafe-13a-first-week", "cafe-job-interview", "supermarket", "transit", "doctor", "life-pharmacy", "life-phone-calls") or bool(m and 15 <= int(m.group(1)) <= 40 and not pid.startswith("cafe-13a"))
os_turns = os_packs = variants = 0
for pid in idx["packs"]:
    f = ROOT / f"{pid}.json"
    if not f.exists(): continue
    p = json.loads(f.read_text()); pmap = {str(x["id"]): x for x in p.get("phrases", [])}
    rps = p.get("roleplays", []); n_os = 0
    need(len({r.get("id") for r in rps}) == len(rps), pid, "role-play ids must be unique")
    for ri, rp in enumerate(rps):
        need(any(not (t.get("offScript") or {}).get("fromLevel") for t in rp.get("turns", [])), pid, f"{rp.get('id')}: needs at least one turn at the Supported level")
        if ri:
            variants += 1
            need(bil2(rp.get("title")) and bil2(rp.get("goal")), pid, f"variant {rp.get('id')} needs bilingual title + goal")
            need(rp.get("character") and rp.get("character") != rps[0].get("character"), pid, f"variant {rp.get('id')} needs a different character")
        for ti, t in enumerate(rp.get("turns", [])):
            if ri: need(t.get("hint", {}).get("vi"), pid, f"{rp.get('id')} turn {ti + 1}: hint.vi missing")
            if t.get("natural") is not None: need(isinstance(t["natural"], dict) and t["natural"].get("en"), pid, f"{rp.get('id')} turn {ti + 1}: natural needs en (vi optional)")
            o = t.get("offScript")
            if not o: continue
            need(o.get("fromLevel") in (None, 2, 3), pid, f"{rp.get('id')} turn {ti + 1}: offScript.fromLevel must be 2 or 3")
            n_os += 1; where = f"{rp.get('id')} turn {ti + 1}"
            need(a1plus(pid), pid, f"{where}: off-script turns are A1+/A2 only (café 15–40, First week, Job interview, Supermarket, Bus & train, Doctor, Pharmacy)")
            need(o.get("kind") in KINDS, pid, f"{where}: offScript.kind must be one of {sorted(KINDS)}")
            need(isinstance(o.get("confirm"), list) and o["confirm"], pid, f"{where}: offScript.confirm words missing")
            need(bil2(t.get("reply")), pid, f"{where}: reply needs en + vi")
            need(t.get("hint", {}).get("vi"), pid, f"{where}: hint.vi missing")
            words = [w for c in o.get("confirm", []) for w in (c if isinstance(c, list) else [c])]
            for r in (t.get("you") if isinstance(t.get("you"), list) else [t.get("you")]):
                ph = pmap.get(str(r))
                if not ph: continue
                need(any(kw_pass(k + [words], ph["en"]) for k in patterns), pid, f"{where}: model answer {r} must use a repair + confirm pattern and a confirm word")
    if n_os: os_turns += n_os; os_packs += 1
    if a1plus(pid):
        need(n_os >= 1, pid, "needs at least one off-script role-play turn (R-06)")
        if pid != "cafe-13a-first-week": need(len(rps) >= 2, pid, "needs a second role-play variant (R-06)")
print(f"off-script: {os_turns} turns in {os_packs} packs, {variants} role-play variants")

# Hero headers (W-B): optional; when present, a known character + scene and a bilingual hook (hookVi required).
CAST = set(json.loads((ROOT / "characters.json").read_text())["characters"])
# Character voice profiles (optional): pitch/rate within a natural range, a gender hint, an optional device voice name.
CHARS = json.loads((ROOT / "characters.json").read_text())
def voice_ok(cid, v):
    if v is None: return
    need(isinstance(v, dict), "characters", f"{cid}: voice must be an object")
    if not isinstance(v, dict): return
    need(set(v) <= {"pitch", "rate", "prefer", "voiceName"}, "characters", f"{cid}: unknown voice keys {sorted(set(v) - {'pitch', 'rate', 'prefer', 'voiceName'})}")
    for k, lo, hi in (("pitch", 0.8, 1.4), ("rate", 0.85, 1.15)):
        if k in v: need(isinstance(v[k], (int, float)) and lo <= v[k] <= hi, "characters", f"{cid}: voice.{k} must be {lo}-{hi}")
    if "prefer" in v: need(isinstance(v["prefer"], list) and v["prefer"] and set(v["prefer"]) <= {"female", "male", "any"}, "characters", f"{cid}: voice.prefer must list female/male/any")
    if "voiceName" in v: need(isinstance(v["voiceName"], str), "characters", f"{cid}: voice.voiceName must be a string")
for cid, c in CHARS["characters"].items(): voice_ok(cid, c.get("voice"))
for cid, c in (CHARS.get("extraVoices") or {}).items():
    need(cid not in CAST, "characters", f"extraVoices.{cid} duplicates a character")
    voice_ok(cid, (c or {}).get("voice"))
print(f"characters: {len(CAST)} cast, {sum(1 for c in CHARS['characters'].values() if c.get('voice'))} with a voice, {len(CHARS.get('extraVoices') or {})} voice-only")
SCENES = {"cafe", "clinic", "phone", "school", "store", "bus", "home"}
heroes = 0
for pid in idx["packs"]:
    f = ROOT / f"{pid}.json"
    if not f.exists(): continue
    p = json.loads(f.read_text()); h = p.get("hero")
    if h is None: continue
    heroes += 1
    need(isinstance(h, dict), pid, "hero must be an object")
    if not isinstance(h, dict): continue
    need(h.get("hookVi"), pid, "hero.hookVi is required when hero is present")
    need(h.get("hookEn"), pid, "hero.hookEn missing")
    need(h.get("character") in CAST, pid, f"hero.character {h.get('character')!r} is not in characters.json")
    need(h.get("scene") in SCENES, pid, f"hero.scene must be one of {sorted(SCENES)}")
    if "phrase" in h: need(str(h["phrase"]) in {str(x["id"]) for x in p["phrases"]}, pid, "hero.phrase must be a phrase id")
print(f"heroes: {heroes} packs")

# Home greetings (W-A): every state x time slot bilingual; milestones 7/14/30; comeback never counts days.
gr = json.loads((ROOT / "greetings.json").read_text())
need(bil(gr.get("nameFallback")), "greetings", "nameFallback needs en + vi")
for st in ("first", "daily", "comeback"):
    for slot in ("morning", "day", "evening"):
        lines = (gr.get(st) or {}).get(slot) or []
        need(lines and all(bil(x) for x in lines), "greetings", f"{st}.{slot} needs bilingual lines")
        if st == "comeback": need(not any(re.search(r"\d", x["en"] + x["vi"]) for x in lines), "greetings", f"comeback.{slot}: no numbers")
for k in ("7", "14", "30"): need(bil((gr.get("milestones") or {}).get(k)), "greetings", f"milestone {k} needs en + vi")

# General SOS card (Home SOS): bilingual sections; references point at real phrases.
sc = json.loads((ROOT / "sos-card.json").read_text())
need(bil(sc.get("title")), "sos-card", "title needs en + vi")
for s in sc.get("sections", []):
    need(bil(s.get("label")) and s.get("phrases"), "sos-card", f"section {s.get('id')} needs label + phrases")
    for r in s.get("phrases", []):
        pf = ROOT / f"{r.get('pack')}.json"
        need(r.get("pack") in idx["packs"] and pf.exists() and str(r.get("phrase")) in {str(x["id"]) for x in json.loads(pf.read_text())["phrases"]}, "sos-card", f"bad reference {r}")
print(f"sos-card: {len(sc.get('sections', []))} sections")

# Pre-recorded audio (tools/generate_audio.py): every line of a voiced pack has a current file (no stale audio after an EN edit).
mf = pathlib.Path(os.environ.get("TALKREADY_MANIFEST") or ROOT.parent / "audio" / "manifest.json")
man = {}  # without a manifest no word has recorded audio: the heteronym gate below treats every listed word as unproven
need(mf.exists(), "audio", f"{mf} missing: recorded word audio cannot be checked, so the heteronym gate would be blind")
if mf.exists():
    sys.path.insert(0, str(ROOT.parent / "tools"))
    import generate_audio as ga
    man, casting = json.loads(mf.read_text()), json.loads(ga.CASTING.read_text())
    for apid in casting.get("packs", []):
        need(apid in man.get("packs", {}) and man["packs"][apid].get("lines"), "audio", f"{apid} is configured for audio (audio/casting.json) but missing from the manifest (run tools/generate_audio.py)")
    for apid in man.get("packs", {}):
        need(apid in casting.get("packs", []), "audio", f"manifest pack {apid} is not configured in audio/casting.json")
    for apid, ap in man.get("packs", {}).items():
        need(apid in idx["packs"], "audio", f"manifest pack {apid} is not listed")
        pk = json.loads((ROOT / f"{apid}.json").read_text())
        want = {}
        for ref, who, en in ga.lines_for(pk, casting):
            c, text = casting["characters"].get(who), ga.clean(en)
            if not c: errors.append(f"audio {apid}: {ref} speaker {who} has no voice"); continue
            if not re.search(r"[A-Za-z0-9]", text): continue
            rate = casting["fastTalk"]["rate"] if ga.is_fast(en, casting) else c.get("rate", "+0%")
            want[ref] = ga.digest(text, c["voice"], rate, c.get("pitch", "+0Hz"))
        got = ap.get("lines", {})
        for ref, h in want.items():
            e = got.get(ref)
            need(e and e.get("hash") == h, "audio", f"{apid} {ref}: audio missing or out of date (run tools/generate_audio.py)")
            if e: need((mf.parent / e["file"]).exists(), "audio", f"{apid} {ref}: file {e['file']} missing")
        for ref in got: need(ref in want, "audio", f"{apid} {ref}: no such line any more (run tools/generate_audio.py)")
    print(f"audio: {sum(len(p.get('lines', {})) for p in man.get('packs', {}).values())} lines in {len(man.get('packs', {}))} packs")

# B-1 beginner words (`words`, `soundFocus`): optional; when present every word is taught by a line of this pack.
HETERONYMS = set(json.loads((ROOT.parent / "tools" / "heteronyms.json").read_text())["words"])
def words_errors(p, pmap, recorded=()):
    out = []
    ws, sf = p.get("words"), p.get("soundFocus")
    if ws is None and sf is None: return out
    lines = p.get("dialogue", {}).get("lines", [])
    dlg = [ref_en(pmap, l) or "" for l in lines]
    texts = dlg + [x.get("en", "") for x in p.get("phrases", [])]
    has = lambda t, w: re.search(r"(?<![A-Za-z])" + re.escape(w) + r"(?![A-Za-z])", t, re.I) is not None
    ids = set()
    if ws is not None:
        if not isinstance(ws, list) or not 1 <= len(ws) <= 8: return ["words must be a list of 1-8 entries"]
        for k, w in enumerate(ws):
            where = f"words[{k}]"
            if not isinstance(w, dict) or not all(isinstance(w.get(x), str) and w.get(x).strip() for x in ("word", "vi", "stress")):
                out.append(f"{where}: needs word, vi and stress"); continue
            wid = w["word"].strip().lower()
            if wid in ids: out.append(f"{where}: duplicate word {wid!r}")
            ids.add(wid)
            if w["stress"].lower() != w["word"].lower() or not re.search(r"[A-Z]", w["stress"]):
                out.append(f"{where}: stress must be the word with the stressed syllable in UPPERCASE ({w['stress']!r})")
            if wid in HETERONYMS and "w-" + wid not in recorded: out.append(f"{where}: {wid!r} has two pronunciations; not a target word without recorded audio (w-{wid})")
            if not any(has(t, w["word"]) for t in texts): out.append(f"{where}: {w['word']!r} is not in this pack's dialogue or phrases")
            if "picture" in w: need(isinstance(w["picture"], str) and w["picture"].strip(), p["id"], f"{where}: picture must be an emoji or icon string")
            ref = str(w.get("lineRef", ""))
            m = re.fullmatch(r"d-(\d+)", ref)
            line = dlg[int(m.group(1))] if m and int(m.group(1)) < len(dlg) else (pmap.get(ref) or {}).get("en")
            if not line: out.append(f"{where}: lineRef {ref!r} must be a phrase id or d-<dialogue line>")
            elif not has(line, w["word"]): out.append(f"{where}: lineRef {ref!r} does not contain {w['word']!r}")
    if sf is not None:
        if not isinstance(sf, dict): return out + ["soundFocus must be an object"]
        for x in ("target", "titleVi", "titleEn", "tipVi"):
            if not (isinstance(sf.get(x), str) and sf[x].strip()): out.append(f"soundFocus.{x} missing")
        items = sf.get("items")
        if not isinstance(items, list) or not items: out.append("soundFocus.items must be a non-empty list"); items = []
        for it in items:
            if not isinstance(it, str) or not (it.lower() in ids or any(has(t, it) for t in dlg)):
                out.append(f"soundFocus item {it!r} must be a pack word or a word of the dialogue")
            elif it.lower() in HETERONYMS and "w-" + it.lower() not in recorded:
                out.append(f"soundFocus item {it!r} has two pronunciations; not a drill item without recorded audio (w-{it.lower()})")
        if sf.get("target") == "word-stress":
            for it in items:
                if isinstance(it, str) and it.lower() not in ids: out.append(f"soundFocus item {it!r}: word-stress items must be pack words (their stress marks the bold syllable)")
        for k in (sf.get("endings") or {}): 
            if k not in items: out.append(f"soundFocus.endings.{k} is not an item")
    return out
n_words = n_sf = 0
for pid in idx["packs"]:
    f = ROOT / f"{pid}.json"
    if not f.exists(): continue
    p = json.loads(f.read_text()); pmap = {str(x["id"]): x for x in p.get("phrases", [])}
    for e in words_errors(p, pmap, man.get("packs", {}).get(pid, {}).get("lines", {})): errors.append(f"{pid}: {e}")
    n_words += len(p.get("words") or []); n_sf += 1 if p.get("soundFocus") else 0
_het = {"id": "fx", "phrases": [{"id": "1", "en": "Please read the sign. We close at nine."}], "dialogue": {"lines": [{"speaker": "you", "phrase": "1"}]},
        "words": [{"word": "read", "vi": "đọc", "stress": "READ", "lineRef": "1"}], "soundFocus": {"target": "final-consonants", "titleVi": "x", "titleEn": "x", "tipVi": "x", "items": ["close"]}}
_het_errs = [e for e in words_errors(_het, {"1": _het["phrases"][0]}) if "two pronunciations" in e]
need(len(_het_errs) == 2, "words", f"heteronym self-test: expected 'read' (word) and 'close' (drill) rejected, got {_het_errs}")
# Self-test: with the audio manifest absent, validation must fail, never pass with the word checks skipped.
_no_manifest = "skipped (child run)"
if not os.environ.get("TALKREADY_MANIFEST"):
    _r = subprocess.run([sys.executable, __file__], capture_output=True, text=True,
                        env={**os.environ, "TALKREADY_MANIFEST": str(ROOT.parent / "audio" / "no-such-manifest.json")})
    need(_r.returncode != 0 and "manifest.json missing" in _r.stdout, "words", f"no-manifest self-test: validation must fail without audio/manifest.json (exit {_r.returncode})")
    _no_manifest = f"fails (exit {_r.returncode})"
print(f"words: {n_words} target words, {n_sf} sound-focus packs; heteronyms: {len(HETERONYMS)} listed, fixture: {len(_het_errs)} rejected; without audio manifest: {_no_manifest}")

# Recycling (B-2a, full path B-2b): every target word of café lessons 1-RECYCLE_FROM comes back at least RECYCLE_MIN times
# across the whole café path in Home order, counted as whole words in lines EVERY learner meets in a full lesson on a
# fresh profile's first pass: all dialogue lines; all chunks; the listen-pick items a learner is sure to get (the step
# samples LP_SAMPLE, so the LP_SAMPLE lowest-count items); and, in the role-play the engine picks on that first pass
# (first_roleplay = nextRoleplay with no progress) at the level that meets the word least, the partner's line (Challenge:
# the natural line) and the partner's reply. Off-script turns count only from their level. Model answers (turns[].you)
# never count: on a successful speaking path without Hint they stay behind a closed toggle at every level. Phrasebook-only
# lines never count. A word counts only in the sense its lesson teaches: tools/recycling-senses.json removes other senses
# ("a quarter past eight" is not the 25-cent coin) before counting.
RECYCLE_FROM, RECYCLE_MIN, LP_SAMPLE = 14, 10, 4
SENSES = json.loads((ROOT.parent / "tools" / "recycling-senses.json").read_text())["words"]

def first_roleplay(p, lv):
    """nextRoleplay(pack, {roleplays: [], lessons: 0}, lv) in js/engine/roleplay-level.js."""
    rps = p.get("roleplays", [])
    pool = rps[1:] if lv >= 3 and len(rps) > 1 else rps
    return pool[0] if pool else None

def roleplay_lines(p, lv):
    """What a learner meets in that role-play at level lv on a successful speaking path without Hint."""
    pmap = {str(x["id"]): x for x in p.get("phrases", [])}
    rp, out = first_roleplay(p, lv), []
    for t in (rp or {}).get("turns", []):
        if (t.get("offScript") or {}).get("fromLevel", 0) > lv: continue
        nat = t.get("natural") if lv >= 3 and isinstance(t.get("natural"), dict) and t["natural"].get("en") else None
        out += [x for x in (ref_en(pmap, nat or t.get("other")), ref_en(pmap, t.get("reply"))) if x]
    return out

def practised(p, word):
    pmap = {str(x["id"]): x for x in p.get("phrases", [])}
    rx = re.compile(r"(?<![A-Za-z])" + re.escape(word) + r"(?![A-Za-z])", re.I)
    def n_text(t):
        for e in SENSES.get(word, {}).get("exclude", []): t = re.sub(e, " ", t, flags=re.I)
        return len(rx.findall(t))
    n = lambda r: n_text(ref_en(pmap, r) or "")
    lp = sorted(n(x.get("phrase")) for x in p.get("listenPick", []))
    return {"dialogue": sum(n(l) for l in p.get("dialogue", {}).get("lines", [])),
            "roleplays": min(sum(n_text(t) for t in roleplay_lines(p, lv)) for lv in (1, 2, 3)),
            "drills": sum(n(c) for c in p.get("chunks", [])) + sum(lp[:LP_SAMPLE])}

def recycling_errors(packs, words=None, minimum=RECYCLE_MIN):
    words = words if words is not None else [(1, x["word"]) for x in packs[0].get("words") or []]
    counts, errs = {}, []
    for lesson, w in words:
        tot = {}
        for p in packs:
            for k, v in practised(p, w).items(): tot[k] = tot.get(k, 0) + v
        counts[w] = tot
        if sum(tot.values()) < minimum:
            errs.append(f"lesson {lesson} word {w!r}: {sum(tot.values())} encounters in lessons 1-{len(packs)}, needs {minimum} ({tot})")
    return counts, errs

def _recycle_self_test():
    fx = json.loads((ROOT.parent / "tests" / "fixtures" / "under-recycled.json").read_text())
    _, errs = recycling_errors(fx["packs"])
    assert len(errs) == 1 and "'cash': 9 encounters" in errs[0], errs  # a phrasebook-only line would make it 10
    # A turn only in the first role-play never reaches Challenge (it plays the second): not counted.
    two = {"phrases": [{"id": "1", "en": "Here is your receipt."}, {"id": "2", "en": "Thanks."}],
           "roleplays": [{"id": "a", "turns": [{"other": "2", "you": ["1"]}]}, {"id": "b", "turns": [{"other": "2", "you": ["2"]}]}]}
    assert practised(two, "receipt")["roleplays"] == 0
    # A model answer is behind Hint / a closed toggle: never counted. The partner's line and reply are.
    hid = {"phrases": [{"id": "1", "en": "Here is your receipt."}, {"id": "2", "en": "Thanks, receipt please."}],
           "roleplays": [{"id": "a", "turns": [{"other": "2", "you": ["1"], "reply": {"en": "No receipt, thanks."}}]}]}
    assert practised(hid, "receipt")["roleplays"] == 2
    # Another sense of the word does not count: clock-time "quarter" is not the coin.
    tm = {"dialogue": {"lines": [{"speaker": "other", "en": "See you at a quarter past eight."}, {"speaker": "other", "en": "Here is a quarter."}]}}
    assert practised(tm, "quarter")["dialogue"] == 1
    return len(errs)

cafe = [pid for pid in idx["packs"] if pid.startswith("cafe-")]
cafe_packs = [json.loads((ROOT / f"{pid}.json").read_text()) for pid in cafe]
rc_words = [(i + 1, w["word"]) for i, p in enumerate(cafe_packs[:RECYCLE_FROM]) for w in p.get("words") or []]
rc_counts, rc_errs = recycling_errors(cafe_packs, rc_words)
errors.extend(f"recycling: {e}" for e in rc_errs)
_tot = {w: sum(c.values()) for w, c in rc_counts.items()}
print(f"recycling: {len(_tot)} words of café lessons 1-{RECYCLE_FROM} across {len(cafe)} café lessons (practised encounters only), "
      f"min {min(_tot.values())} (need {RECYCLE_MIN}), lowest: " + ", ".join(f"{w} {n}" for w, n in sorted(_tot.items(), key=lambda x: x[1])[:6])
      + f"; fixture: {_recycle_self_test()} under-count caught, Challenge-unreachable turn, model answers and other senses not counted")

WESTOS_RECYCLE_FROM = 12
westos = [pid for pid in idx["packs"] if pid.startswith("westos-")]
if westos:
    westos_packs = [json.loads((ROOT / f"{pid}.json").read_text()) for pid in westos]
    w_words = [(i + 1, w["word"]) for i, p in enumerate(westos_packs[:WESTOS_RECYCLE_FROM]) for w in p.get("words") or []]
    w_counts, w_errs = recycling_errors(westos_packs, w_words)
    errors.extend(f"westos recycling: {e}" for e in w_errs)
    _wtot = {w: sum(c.values()) for w, c in w_counts.items()}
    print(f"westos recycling: {len(_wtot)} words of westos lessons 1-{WESTOS_RECYCLE_FROM} across {len(westos)} westos lessons (practised encounters only), "
          f"min {min(_wtot.values())} (need {RECYCLE_MIN}), lowest: " + ", ".join(f"{w} {n}" for w, n in sorted(_wtot.items(), key=lambda x: x[1])[:6]))

MARKET_RECYCLE_FROM = 14
market = [pid for pid in idx["packs"] if pid.startswith("market-")]
if market:
    market_packs = [json.loads((ROOT / f"{pid}.json").read_text()) for pid in market]
    m_words = [(i + 1, w["word"]) for i, p in enumerate(market_packs[:MARKET_RECYCLE_FROM]) for w in p.get("words") or []]
    m_counts, m_errs = recycling_errors(market_packs, m_words)
    errors.extend(f"market recycling: {e}" for e in m_errs)
    _mtot = {w: sum(c.values()) for w, c in m_counts.items()}
    print(f"market recycling: {len(_mtot)} words of market lessons 1-{MARKET_RECYCLE_FROM} across {len(market)} market lessons (practised encounters only), "
          f"min {min(_mtot.values())} (need {RECYCLE_MIN}), lowest: " + ", ".join(f"{w} {n}" for w, n in sorted(_mtot.items(), key=lambda x: x[1])[:6]))

BAKERY_RECYCLE_FROM = 14
bakery = [pid for pid in idx["packs"] if pid.startswith("bakery-")]
if bakery:
    bakery_packs = [json.loads((ROOT / f"{pid}.json").read_text()) for pid in bakery]
    b_words = [(i + 1, w["word"]) for i, p in enumerate(bakery_packs[:BAKERY_RECYCLE_FROM]) for w in p.get("words") or []]
    b_counts, b_errs = recycling_errors(bakery_packs, b_words)
    errors.extend(f"bakery recycling: {e}" for e in b_errs)
    _btot = {w: sum(c.values()) for w, c in b_counts.items()}
    print(f"bakery recycling: {len(_btot)} words of bakery lessons 1-{BAKERY_RECYCLE_FROM} across {len(bakery)} bakery lessons (practised encounters only), "
          f"min {min(_btot.values())} (need {RECYCLE_MIN}), lowest: " + ", ".join(f"{w} {n}" for w, n in sorted(_btot.items(), key=lambda x: x[1])[:6]))
foundations = [pid for pid in idx["packs"] if pid.startswith("foundations-")]
if foundations:
    f_packs = [json.loads((ROOT / f"{pid}.json").read_text()) for pid in foundations]
    other_packs = [json.loads((ROOT / f"{pid}.json").read_text()) for pid in idx["packs"] if not pid.startswith("foundations-")]
    f_words = [(i + 1, w["word"]) for i, p in enumerate(f_packs) for w in p.get("words") or []]
    f_counts, f_errs = recycling_errors(f_packs + other_packs, f_words, minimum=RECYCLE_MIN)
    errors.extend(f"foundations recycling: {e}" for e in f_errs)
    for _, w in f_words:
        in_other = sum(sum(practised(p, w).values()) for p in other_packs)
        need(in_other >= 1, "foundations recycling", f"word {w!r} must recycle into at least one existing track pack")
    _ftot = {w: sum(c.values()) for w, c in f_counts.items()}
    print(f"foundations recycling: {len(_ftot)} words of foundations 1-{len(foundations)} across all tracks (practised encounters only), "
          f"min {min(_ftot.values())} (need {RECYCLE_MIN}), lowest: " + ", ".join(f"{w} {n}" for w, n in sorted(_ftot.items(), key=lambda x: x[1])[:6]))
hook = idx.get("hook", {})
need(hook.get("pack") in idx["packs"], "index", "hook.pack must be a listed pack")
if errors:
    print("\n".join("ERROR " + e for e in errors)); sys.exit(1)
print("All packs valid.")
