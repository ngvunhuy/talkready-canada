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

hook = idx.get("hook", {})
need(hook.get("pack") in idx["packs"], "index", "hook.pack must be a listed pack")
if errors:
    print("\n".join("ERROR " + e for e in errors)); sys.exit(1)
print("All packs valid.")
