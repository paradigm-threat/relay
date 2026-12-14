#!/usr/bin/env python3
"""Merge main + OCR browse indexes into one published catalog for Bunny.

Builds each repo's browse.jsonl / playlists.json (via build-browse-index.py), then
writes a combined browse into the main catalog (main wins on id clash). Facet
counts are summed. Schedule M3Us keep using absolute URLs, so OCR playback does
not depend on this merge — the merge keeps library search/facets complete.

  merge-browse.py                  build both, merge into clevos-music/catalog/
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
    ap.add_argument("--skip-build", action="store_true", help="do not rebuild either browse first")
    ap.add_argument("--out", type=Path, default=None, help="output catalog dir (default: main/catalog)")
    args = ap.parse_args()

    if not args.skip_build:
        for repo in (args.main, args.ocr):
            if not (repo / "data").is_dir():
                print(f"skip build (no data/): {repo}", flush=True)
                continue
            print(f"building browse for {repo}", flush=True)
            subprocess.run(
                [sys.executable, str(BUILD), "--repo", str(repo)],
                check=True,
            )

    main_meta, main_rows = load_rows(args.main / "catalog" / "browse.jsonl")
    ocr_meta, ocr_rows = load_rows(args.ocr / "catalog" / "browse.jsonl")
    by_id: dict[str, dict] = {}
    for row in ocr_rows:
        tid = row.get("id")
        if tid:
            by_id[tid] = row
    # Main wins on collision; the losing row's permanent ref is kept as `alt_refs` so
    # <repo>:<id> addresses from either tip still resolve in the merged browse.
    for row in main_rows:
        tid = row.get("id")
        if tid:
            loser = by_id.get(tid)
            if loser and loser.get("ref") and loser.get("ref") != row.get("ref"):
                row = {**row, "alt_refs": [*row.get("alt_refs", []), loser["ref"]]}
            by_id[tid] = row

    out_dir = args.out or (args.main / "catalog")
    out_dir.mkdir(parents=True, exist_ok=True)
    browse_path = out_dir / "browse.jsonl"
    bunny = (main_meta or {}).get("bunny") or (ocr_meta or {}).get("bunny") or "https://clevos-music.b-cdn.net"
    with browse_path.open("w", encoding="utf-8") as out:
        out.write(json.dumps({"_meta": True, "bunny": bunny, "v": 1, "merged": ["clevos-music", "clevos-ocremix"]}) + "\n")
        for row in by_id.values():
            out.write(json.dumps(row, ensure_ascii=False) + "\n")

    main_pl = {}
    ocr_pl = {}
    mp = args.main / "catalog" / "playlists.json"
    op = args.ocr / "catalog" / "playlists.json"
    if mp.is_file():
        main_pl = json.loads(mp.read_text(encoding="utf-8"))
    if op.is_file():
        ocr_pl = json.loads(op.read_text(encoding="utf-8"))
    playlists = merge_facets(main_pl.get("playlists") or [], ocr_pl.get("playlists") or [])
    genres = merge_facets(main_pl.get("genres") or [], ocr_pl.get("genres") or [])
    artists = merge_facets(main_pl.get("artists") or [], ocr_pl.get("artists") or [])
    (out_dir / "playlists.json").write_text(
        json.dumps(
            {"v": 1, "bunny": bunny, "playlists": playlists, "genres": genres, "artists": artists},
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        f"merged browse={browse_path} tracks={len(by_id)} "
        f"(main={len(main_rows)} ocr={len(ocr_rows)} facets={len(playlists)})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
