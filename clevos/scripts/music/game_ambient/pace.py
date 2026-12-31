#!/usr/bin/env python3
"""Final pace rows for the scanned chip songs: exact note logs for Game Boy and VGM, the audio's own rate for the rest.

Rerun any time; exact figures are kept in exact.jsonl. Writes ambient-pace.jsonl (new rows only).
"""

import json, os, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import notes, scan

af = scan.af
EXACT = scan.STATE / "exact.jsonl"
FIELDS = ("note_rate", "note_rate_busy", "fast_run_s", "hit_rate", "hit_cover", "kick_db")


def main():
    os.nice(15)
    recs = [r for r in scan.jl(scan.STATE / "chip.jsonl") if r.get("_pace")]
    have = {r["id"]: r for r in scan.jl(EXACT)}
    todo = [r for r in recs if r["format"] in ("GBS", "VGM") and r["id"] not in have]
    with ThreadPoolExecutor(4) as ex, EXACT.open("a") as fh:

        def one(r):
            try:
                return {"id": r["id"], **notes.of(r, r["_pace"]["heard_s"])}
            except Exception as e:
                return {"id": r["id"], "error": str(e)[:200]}

        for x in ex.map(one, todo):
            have[x["id"]] = x
            fh.write(json.dumps(x) + "\n")
    out = []
    for r in recs:
        if r["words"]["ambient_fit"] != "fit":
            continue
        p, x = r["_pace"], have.get(r["id"]) or {}
        # Same fallback as the NES run: a log that hears under half of the audio's notes is missing a sound chip.
        exact = "note_rate" in x and x["note_rate"] >= 0.5 * p["note_rate"]
        out.append(
            {
                "id": r["id"],
                "pace_v": af.PACE_VERSION,
                "format": r["format"],
                "source": "emulator" if exact else "audio",
                **{k: (x if exact and k in x else p)[k] for k in FIELDS},
            }
        )
    (scan.STATE / "ambient-pace.jsonl").write_text("".join(json.dumps(r) + "\n" for r in out))
    print(
        len(out),
        "pace rows,",
        sum(r["source"] == "emulator" for r in out),
        "exact,",
        sum("error" in x for x in have.values()),
        "note log errors",
    )


if __name__ == "__main__":
    main()
