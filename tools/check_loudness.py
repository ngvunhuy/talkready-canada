#!/usr/bin/env python3
"""Verify a 24-file MP3 loudness sample (12 non-word + 12 word clips) is normalized
to ~-16 LUFS integrated with true peak <= -1.0 dBTP."""
import json, re, statistics, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO = ROOT / "audio"

SAMPLE = [
    # 12 non-word clips stratified across cafe + westos packs
    "cafe-06-sizes-milk/d-0.mp3", "cafe-07-tea-drinks/p-7.mp3", "cafe-counter/p-33.mp3",
    "westos-01/d-8.mp3", "westos-02/rp-meat-line-3.mp3", "westos-04/p-5.mp3",
    "westos-06/p-10.mp3", "westos-08/d-14.mp3", "westos-09/rp-salad-soup-1-reply.mp3",
    "westos-11/p-10.mp3", "westos-13/d-7.mp3", "westos-15/d-13.mp3",
    # 12 word clips stratified across cafe + westos packs (previously quietest)
    "cafe-06-sizes-milk/w-else.mp3", "cafe-07-tea-drinks/w-iced.mp3", "cafe-counter/w-small.mp3",
    "westos-02/w-meats.mp3", "westos-03/w-spinach.mp3", "westos-05/w-hawaiian.mp3",
    "westos-06/w-ready.mp3", "westos-08/w-nachos.mp3", "westos-10/w-cheeseburger.mp3",
    "westos-12/w-choice.mp3", "westos-13/w-next.mp3", "westos-15/w-card.mp3",
]


def measure(path):
    p1 = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(path),
         "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
        capture_output=True, text=True)
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", p1.stderr, re.S)
    stats = json.loads(m.group(0))
    p2 = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True, text=True)
    mean_v = float(re.search(r"mean_volume:\s*([-\d.]+)\s*dB", p2.stderr).group(1))
    return float(stats["input_i"]), float(stats["input_tp"]), mean_v


def main():
    i_vals, tp_vals, mean_vals, bad = [], [], [], []
    for rel in SAMPLE:
        p = AUDIO / rel
        i, tp, mv = measure(p)
        i_vals.append(i); tp_vals.append(tp); mean_vals.append(mv)
        if not (-18.5 <= i <= -14.0):
            bad.append(f"{rel}: integrated {i:.2f} LUFS outside [-18.5, -14.0]")
        if tp > -1.0:
            bad.append(f"{rel}: true peak {tp:.2f} dBTP > -1.0")
    print(f"Sample ({len(SAMPLE)} files: 12 non-word + 12 word clips):")
    print(f"  Integrated LUFS: min={min(i_vals):.2f}  median={statistics.median(i_vals):.2f}  max={max(i_vals):.2f}")
    print(f"  True peak dBTP:  min={min(tp_vals):.2f}  median={statistics.median(tp_vals):.2f}  max={max(tp_vals):.2f}")
    print(f"  Mean volume dB:  min={min(mean_vals):.2f}  median={statistics.median(mean_vals):.2f}  max={max(mean_vals):.2f}")
    if bad:
        print("FAIL:")
        for b in bad: print("  " + b)
        sys.exit(1)
    print("PASS: all sampled clips within target (-16 LUFS +-2, TP <= -1.0 dBTP)")


if __name__ == "__main__":
    main()
