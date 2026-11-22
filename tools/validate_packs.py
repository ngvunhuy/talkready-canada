#!/usr/bin/env python3
"""Validate every content pack listed in packs/index.json (mirrors js/content-loader.js rules).
Usage: python3 tools/validate_packs.py"""
import json, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent / "packs"
errors = []

def need(cond, pack, msg):
    if not cond: errors.append(f"{pack}: {msg}")

def ref_ok(pmap, ref):
    if isinstance(ref, (str, int)): return str(ref) in pmap
    if isinstance(ref, dict): return ("phrase" in ref and str(ref["phrase"]) in pmap) or bool(ref.get("en"))
    return False

idx = json.loads((ROOT / "index.json").read_text())
for pid in idx["packs"]:
    f = ROOT / f"{pid}.json"
    if not f.exists(): errors.append(f"{pid}: file missing"); continue
    p = json.loads(f.read_text())
    need(p.get("id") == pid, pid, "id must match file name")
    for k in ("title", "canDo"):
        need(isinstance(p.get(k), dict) and p[k].get("en") and p[k].get("vi"), pid, f"{k} needs en + vi")
    pmap = {str(x["id"]): x for x in p.get("phrases", [])}
    need(pmap, pid, "no phrases")
    for x in p.get("phrases", []): need(x.get("en") and x.get("vi"), pid, f"phrase {x.get('id')} needs en + vi")
    for l in p.get("dialogue", {}).get("lines", []):
        need(ref_ok(pmap, l), pid, f"bad dialogue line {l}")
        if l.get("en"): need(l.get("vi"), pid, f"dialogue line needs vi: {l['en']}")
    need(p.get("dialogue", {}).get("lines"), pid, "dialogue.lines missing")
    need(3 <= len(p.get("chunks", [])) <= 5, pid, "chunks must have 3-5 items")
    for c in p.get("chunks", []): need(ref_ok(pmap, c), pid, f"bad chunk {c}")
    need(p.get("roleplays"), pid, "no roleplays")
    for rp in p.get("roleplays", []):
        need(rp.get("id") and rp.get("goal") and rp.get("turns"), pid, f"roleplay {rp.get('id')} needs id, goal, turns")
        for t in rp.get("turns", []):
            need(t.get("other", {}).get("en"), pid, f"roleplay {rp.get('id')}: turn needs other.en")
            need(t.get("other", {}).get("vi"), pid, f"roleplay {rp.get('id')}: turn needs other.vi")
            for r in ([t.get("you")] if not isinstance(t.get("you"), list) else t["you"]): need(ref_ok(pmap, r), pid, f"roleplay {rp.get('id')}: bad answer {r}")
    need(p.get("sos", {}).get("phrases"), pid, "sos.phrases missing")
    for r in p.get("sos", {}).get("phrases", []): need(ref_ok(pmap, r), pid, f"bad sos ref {r}")
    print(f"{pid}: {len(pmap)} phrases, {len(p.get('chunks', []))} chunks, {len(p.get('roleplays', []))} role-plays")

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

hook = idx.get("hook", {})
need(hook.get("pack") in idx["packs"], "index", "hook.pack must be a listed pack")
if errors:
    print("\n".join("ERROR " + e for e in errors)); sys.exit(1)
print("All packs valid.")
