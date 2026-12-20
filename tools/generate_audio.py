#!/usr/bin/env python3
"""Generate pre-recorded neural audio for content packs (Microsoft neural voices via edge-tts).

Reads packs/*.json + audio/casting.json, writes audio/<packId>/<lineRef>.mp3 and audio/manifest.json.
Only lines whose (text + voice + rate + pitch) hash changed are regenerated; files for removed lines are deleted.
Each entry's "v" is the hash of the file's bytes: the app requests audio/<file>?h=<v>, so a file re-rendered with new
bytes (--force, another engine) gets a new URL and the service worker never serves the old cached copy.
Packs stay the source of truth: text is cleaned only for the generator (stage directions in parentheses dropped).

lineRef scheme (stable, derived from pack structure):
  p-<phraseId>            phrase (learner model line, narrator voice)
  d-<index>               dialogue line <index> (speaker "other" = dialogue.character, "you" = narrator)
  rp-<roleplayId>-<turn>  role-play partner line for turn <turn> (role-play character)
  rp-<roleplayId>-<turn>-natural  Challenge-level natural-speed partner line (if the turn has one)
  rp-<roleplayId>-<turn>-reply  partner reply after the learner's answer (if the turn has one)
  sos-<index>             SOS card phrase <index> (narrator)
  w-<word>                target word / sound-focus word (narrator)

Usage: pip install edge-tts   (ffmpeg/ffprobe needed for durations and transcoding)
       python3 tools/generate_audio.py [--pack ID ...] [--force] [--dry-run]
"""
import argparse, asyncio, hashlib, json, pathlib, re, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
PACKS, AUDIO = ROOT / "packs", ROOT / "audio"
CASTING, MANIFEST = AUDIO / "casting.json", AUDIO / "manifest.json"


def clean(text):
    t = re.sub(r"\([^)]*\)", " ", str(text))        # stage directions: "(You call back.)", "(Beep)"
    t = re.sub(r"([?.!])\s/\s", r"\1 ", t)            # "Anything else with that? / Anything else?": two sentences
    t = re.sub(r"\s/\s", " or ", t)                    # "a pastry / muffin": alternatives
    t = re.sub(r"\s[-–]\s", ", ", t)
    t = re.sub(r"[“”\"]", "", t)
    return re.sub(r"\s+", " ", t).strip()


def resolve(pmap, ref):
    if isinstance(ref, (str, int)): return pmap.get(str(ref))
    if isinstance(ref, dict) and "phrase" in ref:
        base = pmap.get(str(ref["phrase"]))
        return {**base, **{k: v for k, v in ref.items() if k != "phrase"}} if base else None
    return ref


def lines_for(pack, casting):
    """Yield (lineRef, speakerId, en) for every speakable EN line in a pack."""
    pmap = {str(p["id"]): p for p in pack["phrases"]}
    pid = pack.get("id", "")
    learner = next((v for pre, v in (casting.get("learnerByPrefix") or {}).items() if pid.startswith(pre)), casting["learner"])
    for p in pack["phrases"]:
        yield "p-" + str(p["id"]), learner, p["en"]
    dlg = pack.get("dialogue") or {}
    for i, l in enumerate(dlg.get("lines", [])):
        x = resolve(pmap, l)
        if x and x.get("en"):
            yield f"d-{i}", learner if l.get("speaker") == "you" else dlg.get("character"), x["en"]
    for rp in pack.get("roleplays", []):
        for t, turn in enumerate(rp.get("turns", [])):
            for key, suffix in (("other", ""), ("natural", "-natural"), ("reply", "-reply")):
                x = resolve(pmap, turn.get(key)) if turn.get(key) is not None else None
                if x and x.get("en"):
                    yield f"rp-{rp['id']}-{t}{suffix}", rp.get("character"), x["en"]
    for i, ref in enumerate((pack.get("sos") or {}).get("phrases", [])):
        x = resolve(pmap, ref)
        if x and x.get("en"):
            yield f"sos-{i}", learner, x["en"]
    # B-1 target words and sound-focus drill words: one clip each (narrator).
    seen = set()
    for w in [x.get("word", "") for x in pack.get("words") or []] + list((pack.get("soundFocus") or {}).get("items") or []):
        wid = str(w).strip().lower()
        if wid and wid not in seen:
            seen.add(wid)
            yield f"w-{wid}", learner, str(w).strip()


def is_fast(en, casting):
    n = casting["fastTalk"]["minRunLetters"]
    return re.search(r"[A-Za-z]{%d,}" % n, en) is not None


def digest(text, voice, rate, pitch):
    return hashlib.sha256("\n".join([text, voice, rate, pitch]).encode()).hexdigest()[:16]


def content(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def probe_seconds(path):
    if not shutil.which("ffprobe"): return None
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True).stdout.strip()
    return round(float(out), 2) if out else None


def probe_sample_rate(path):
    if not shutil.which("ffprobe"): return 24000
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True).stdout.strip()
    return int(out) if out.isdigit() else 24000


LOUDNORM_I = -16.0
LOUDNORM_TP = -2.5  # headroom so post-MP3 inter-sample true peak stays <= -1.0 dBTP


def normalize(path, kbps=48):
    """Two-pass EBU R128 loudness normalization to -16 LUFS with true peak <= -1 dBTP (works on short word clips too)."""
    if not shutil.which("ffmpeg"): return
    sr = probe_sample_rate(path)
    p1 = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                        capture_output=True, text=True)
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", p1.stderr, re.S)
    if not m: return
    stats = json.loads(m.group(0))
    try:
        in_i, in_tp = float(stats["input_i"]), float(stats["input_tp"])
    except (KeyError, ValueError):
        return
    if not (-70.0 <= in_i <= 0.0): return
    gain = LOUDNORM_I - in_i
    if in_tp + gain <= LOUDNORM_TP:
        af = f"volume={gain:.2f}dB"
    else:
        lim = 10 ** (LOUDNORM_TP / 20.0)
        af = f"volume={gain:.2f}dB,alimiter=limit={lim:.4f}:attack=0.5:release=50:level=disabled"
    tmp = path.with_suffix(".tmp.mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-af", af,
                    "-ar", str(sr), "-ac", "1", "-b:a", f"{kbps}k", str(tmp)], check=True)
    tmp.replace(path)


def transcode(path, kbps):
    tmp = path.with_suffix(".tmp.mp3")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-ac", "1", "-b:a", f"{kbps}k", str(tmp)], check=True)
    tmp.replace(path)


async def synth(text, voice, rate, pitch, out, sem, tries=4):
    import edge_tts
    async with sem:
        for k in range(tries):
            try:
                await edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).save(str(out))
                if out.exists() and out.stat().st_size > 0: return
            except Exception as e:  # network hiccups: retry, then fail loudly (never substitute another voice)
                err = e
                await asyncio.sleep(1.5 * (k + 1))
        raise RuntimeError(f"edge-tts failed for {out.name} ({voice}): {err}")


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--pack", action="append", help="limit to these pack ids (default: casting.json packs)")
    ap.add_argument("--force", action="store_true", help="regenerate every line")
    ap.add_argument("--normalize", action="store_true", help="loudness-normalize existing MP3s and refresh manifest without re-synthesizing")
    ap.add_argument("--dry-run", action="store_true", help="list what would be generated")
    args = ap.parse_args()

    casting = json.loads(CASTING.read_text())
    chars = json.loads((PACKS / "characters.json").read_text())["characters"]
    cast = casting["characters"]
    for cid in cast:
        if cid not in chars: sys.exit(f"casting.json: unknown character id {cid}")
    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {"schemaVersion": 1, "packs": {}}
    limit_bytes = casting["size"]["maxPackMB"] * 1024 * 1024
    kbps_small = casting["size"]["transcodeKbps"]
    pack_ids = args.pack or casting["packs"]
    sem = asyncio.Semaphore(6)
    report = []

    for pid in pack_ids:
        pack = json.loads((PACKS / f"{pid}.json").read_text())
        old = manifest["packs"].get(pid, {})
        old_lines = old.get("lines", {})
        kbps = old.get("kbps")                    # None = edge-tts native (48 kbps mono)
        out_dir = AUDIO / pid
        out_dir.mkdir(parents=True, exist_ok=True)
        lines, by_hash, jobs = {}, {}, []
        for ref, who, en in lines_for(pack, casting):
            if who not in cast: sys.exit(f"{pid} {ref}: speaker {who!r} has no voice in audio/casting.json")
            text = clean(en)
            if not re.search(r"[A-Za-z0-9]", text): continue   # nothing left to say
            c = cast[who]
            rate = casting["fastTalk"]["rate"] if is_fast(en, casting) else c.get("rate", "+0%")
            pitch = c.get("pitch", "+0Hz")
            h = digest(text, c["voice"], rate, pitch)
            entry = {"pack": pid, "lineRef": ref, "file": f"{pid}/{ref}.mp3", "character": who,
                     "voice": c["voice"], "rate": rate, "pitch": pitch, "hash": h}
            if h in by_hash:                      # identical audio already made for another line: share the file
                entry["file"] = by_hash[h]["file"]
            else:
                by_hash[h] = entry
                path = AUDIO / entry["file"]
                prev = old_lines.get(ref)
                fresh = prev and prev.get("hash") == h and prev.get("file") == entry["file"] and path.exists()
                if args.force or not fresh: jobs.append((text, entry, path))
                else: entry.update({k: prev[k] for k in ("seconds", "bytes", "kbps") if k in prev})
            lines[ref] = entry
        print(f"{pid}: {len(lines)} lines, {len(by_hash)} files, {len(jobs)} to generate")
        if args.dry_run:
            for text, e, _ in jobs: print(f"  {e['lineRef']:<22} {e['character']:<6} {e['voice']:<20} {e['rate']:>5}  {text}")
            continue
        await asyncio.gather(*(synth(t, e["voice"], e["rate"], e["pitch"], p, sem) for t, e, p in jobs))
        norm_targets = [(e, AUDIO / e["file"]) for e in by_hash.values()] if args.normalize else [(e, p) for _, e, p in jobs]
        if norm_targets:
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=6) as pool:
                list(pool.map(lambda ep: normalize(ep[1], kbps or 48), norm_targets))
            for e, _ in norm_targets:
                e["kbps"] = kbps or 48
        # Remove files no longer referenced.
        keep = {e["file"] for e in lines.values()}
        for f in out_dir.glob("*.mp3"):
            if f"{pid}/{f.name}" not in keep: f.unlink()
        files = {e["file"]: e for e in by_hash.values()}
        total = sum((AUDIO / f).stat().st_size for f in files)
        before = None
        if not kbps and total > limit_bytes and shutil.which("ffmpeg"):
            before, kbps = total, kbps_small
            for f, e in files.items():
                transcode(AUDIO / f, kbps); e["kbps"] = kbps
            total = sum((AUDIO / f).stat().st_size for f in files)
        for f, e in files.items():
            e["bytes"], e["v"] = (AUDIO / f).stat().st_size, content(AUDIO / f)
            if args.normalize or e.get("seconds") is None or any(e is j[1] for j in jobs): e["seconds"] = probe_seconds(AUDIO / f)
        for e in lines.values():                 # shared-file lines copy the owner's size/duration
            o = files[e["file"]]
            e.update({"bytes": o["bytes"], "v": o["v"], "seconds": o["seconds"], "kbps": o.get("kbps")})
        compact = {ref: {k: e[k] for k in ("file", "hash", "v", "seconds", "bytes", "kbps") if e.get(k) is not None} for ref, e in lines.items()}
        seconds = round(sum(e["seconds"] or 0 for e in files.values()), 1)
        manifest["packs"][pid] = {"kbps": kbps, "files": len(files), "bytes": total, "seconds": seconds,
                                  **({"bytesBeforeTranscode": before} if before else old.get("bytesBeforeTranscode") and {"bytesBeforeTranscode": old["bytesBeforeTranscode"]} or {}),
                                  "lines": compact}
        report.append((pid, len(files), len(lines), total, seconds, before, kbps or 48))

    if args.dry_run: return
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"\n{'pack':<22}{'files':>6}{'lines':>6}{'MB':>8}{'min':>7}{'kbps':>6}  before transcode")
    for pid, nf, nl, b, s, before, k in report:
        print(f"{pid:<22}{nf:>6}{nl:>6}{b / 1048576:>8.2f}{s / 60:>7.1f}{k:>6}  {'%.2f MB' % (before / 1048576) if before else '-'}")


if __name__ == "__main__":
    asyncio.run(main())
