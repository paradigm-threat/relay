#!/usr/bin/env python3
"""Merge main + OCR + VGM + chip browse indexes into one published catalog for Bunny.

Builds each repo's browse.jsonl / playlists.json (via build-browse-index.py), then
writes a combined browse into the main catalog (main wins on id clash). Facet
counts are summed. Schedule M3Us keep using absolute URLs, so OCR/VGM playback does
not depend on this merge — the merge keeps library search/facets complete.

  merge-browse.py                  build all tips, merge into clevos-music/catalog/
  merge-browse.py --skip-build     merge existing browse files only
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAIN = Path("/home/ari/dev/relay/clevos-music")
OCR = Path("/home/ari/dev/relay/clevos-ocremix")
VGM = Path("/home/ari/dev/relay/clevos-vgm")
CHIP = Path("/home/ari/dev/relay/clevos-chip")
BUILD = HERE / "build-browse-index.py"


def load_rows(path: Path) -> tuple[dict | None, list[dict]]:
    meta = None
    rows: list[dict] = []
    if not path.is_file():
        return None, rows
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            if row.get("_meta"):
                meta = row
                continue
            rows.append(row)
    return meta, rows


def merge_facets(*facet_lists: list[dict]) -> list[dict]:
    counts: Counter[str] = Counter()
    for facets in facet_lists:
        for f in facets:
            name = f.get("name") or ""
            if len(name) < 2:
                continue
            counts[name] += int(f.get("count") or 0)
    return [{"name": n, "count": c} for n, c in counts.most_common()]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--main", type=Path, default=MAIN)
    ap.add_argument("--ocr", type=Path, default=OCR)
    ap.add_argument("--vgm", type=Path, default=VGM)
    ap.add_argument("--chip", type=Path, default=CHIP)
    ap.add_argument("--skip-build", action="store_true", help="do not rebuild tip browses first")
    ap.add_argument("--out", type=Path, default=None, help="output catalog dir (default: main/catalog)")
    args = ap.parse_args()

    tips = [
        ("clevos-music", args.main),
        ("clevos-ocremix", args.ocr),
        ("clevos-vgm", args.vgm),
        ("clevos-chip", args.chip),
    ]
    if not args.skip_build:
        for _name, repo in tips:
            if not (repo / "data").is_dir():
                print(f"skip build (no data/): {repo}", flush=True)
                continue
            print(f"building browse for {repo}", flush=True)
            subprocess.run(
                [sys.executable, str(BUILD), "--repo", str(repo)],
                check=True,
            )

    tip_rows: list[tuple[str, dict | None, list[dict]]] = []
    for name, repo in tips:
        meta, rows = load_rows(repo / "catalog" / "browse.jsonl")
        tip_rows.append((name, meta, rows))

    by_id: dict[str, dict] = {}
    # Merge order: OCR, then VGM, then main last (main wins). Losers keep alt_refs.
    for name, _meta, rows in tip_rows:
        if name == "clevos-music":
            continue
        for row in rows:
            tid = row.get("id")
            if not tid:
                continue
            loser = by_id.get(tid)
            if loser and loser.get("ref") and loser.get("ref") != row.get("ref"):
                row = {**row, "alt_refs": [*row.get("alt_refs", []), loser["ref"]]}
            by_id[tid] = row
    for row in tip_rows[0][2]:  # main
        tid = row.get("id")
        if not tid:
            continue
        loser = by_id.get(tid)
        if loser and loser.get("ref") and loser.get("ref") != row.get("ref"):
            row = {**row, "alt_refs": [*row.get("alt_refs", []), loser["ref"]]}
        by_id[tid] = row

    out_dir = args.out or (args.main / "catalog")
    out_dir.mkdir(parents=True, exist_ok=True)
    browse_path = out_dir / "browse.jsonl"
    bunny = "https://clevos-music.b-cdn.net"
    for _name, meta, _rows in tip_rows:
        if meta and meta.get("bunny"):
            bunny = meta["bunny"]
            break
    merged_names = [n for n, _m, rows in tip_rows if rows or (Path({
        "clevos-music": args.main, "clevos-ocremix": args.ocr, "clevos-vgm": args.vgm, "clevos-chip": args.chip
    }[n]) / "data").is_dir()]
    with browse_path.open("w", encoding="utf-8") as out:
        out.write(json.dumps({"_meta": True, "bunny": bunny, "v": 1, "merged": merged_names}) + "\n")
        for row in by_id.values():
            out.write(json.dumps(row, ensure_ascii=False) + "\n")

    facet_lists_pl: list[list[dict]] = []
    facet_lists_gen: list[list[dict]] = []
    facet_lists_art: list[list[dict]] = []
    for name, repo in tips:
        pp = repo / "catalog" / "playlists.json"
        if not pp.is_file():
            continue
        doc = json.loads(pp.read_text(encoding="utf-8"))
        facet_lists_pl.append(doc.get("playlists") or [])
        facet_lists_gen.append(doc.get("genres") or [])
        facet_lists_art.append(doc.get("artists") or [])
    playlists = merge_facets(*facet_lists_pl)
    genres = merge_facets(*facet_lists_gen)
    artists = merge_facets(*facet_lists_art)
    (out_dir / "playlists.json").write_text(
        json.dumps(
            {"v": 1, "bunny": bunny, "playlists": playlists, "genres": genres, "artists": artists},
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    counts = " ".join(f"{n}={len(rows)}" for n, _m, rows in tip_rows)
    print(f"merged browse={browse_path} tracks={len(by_id)} ({counts} facets={len(playlists)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
