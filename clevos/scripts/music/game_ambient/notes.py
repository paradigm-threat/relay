"""Exact busy-note figures for GBS and VGM songs, by measure_pace.py's NES rules."""

import subprocess, sys, tempfile, zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np
import audio_features as af

TRACE = str(Path.home() / ".cache/clevos-game-ambient/chip_trace")
AUDIBLE, MERGE_S, ECHO_S = 0.12, 0.035, 0.4
UNPITCHED = {"GBS": {3}, "VGM": {6, 10}}


def exact(src, track, secs, fmt):
    out = subprocess.run(
        [TRACE, src, str(track), str(secs)], capture_output=True, text=True, check=True, timeout=300
    ).stdout
    raw = sorted(tuple(map(float, l.split())) for l in out.splitlines() if l)
    if not raw:
        return {"note_rate": 0.0, "note_rate_busy": 0.0, "fast_run_s": 0.0}
    floor = AUDIBLE * np.percentile([r[2] for r in raw], 95)
    keep = []
    for t, v, lev, p in raw:
        if lev < floor:
            continue
        echo = False
        if v not in UNPITCHED[fmt]:
            for t2, v2, lev2, p2 in reversed(keep):
                if t - t2 > ECHO_S:
                    break
                if v2 != v and v2 not in UNPITCHED[fmt] and abs(p - p2) < 0.5 and t - t2 > 0.03 and lev <= lev2 * 1.05:
                    echo = True
                    break
        if not echo:
            keep.append((t, v, lev, p))
    times = []
    for t, *_ in keep:
        if not times or t - times[-1] > MERGE_S:
            times.append(t)
    return af.pace_stats(times, secs)


def of(rec, secs):
    src = "/media/ari/HD/ChiptuneArchives/" + rec["path"].removeprefix("files/music/chiptunes/archives/")
    if not rec.get("member"):
        return exact(src, rec["subsong"], secs, rec["format"])
    with tempfile.NamedTemporaryFile(dir="/dev/shm", suffix=".vgz") as t:
        t.write(zipfile.ZipFile(src).read(rec["member"]))
        t.flush()
        return exact(t.name, 0, secs, rec["format"])
