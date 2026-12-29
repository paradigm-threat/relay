#!/usr/bin/env python3
"""Backfill and audit permanent track ids on the thin music catalogs.

  assign-ids.py                         backfill clevos-music, clevos-ocremix, clevos-vgm, and clevos-chip
  assign-ids.py --repo PATH [--repo ..] only these checkouts
  assign-ids.py --dry-run               report what would change
  assign-ids.py --verify                audit only: every meta.yaml has a unique id < catalog/next_id

Backfill numbers metas that have no id yet. Order is first-added commit time, then directory key,
so a re-run only appends ids for new tracks. Existing ids are never changed. `catalog/next_id`
ends up one past the highest id. Directory names are not touched.

A repo with `catalog/id_source` (clevos-ocremix: `ocr_id`) takes the site's own number first
(`OCR00776` -> 776, so numbers the site skips stay unused). When two entries carry the same site
number, the `ocr-OCR...` dir wins, then a YouTube-id dir, then the rest; the others are allocated
above the highest id like any other track.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

import music_ids

DEFAULT_REPOS = [
    Path("/home/ari/dev/relay/clevos-music"),
    Path("/home/ari/dev/relay/clevos-ocremix"),
    Path("/home/ari/dev/relay/clevos-vgm"),
    Path("/home/ari/dev/relay/clevos-chip"),
]


def first_added(repo: Path) -> dict[str, int]:
    """data key -> unix time of the commit that first added its meta.yaml (empty when no history)."""
    proc = subprocess.run(
        ["git", "-C", str(repo), "log", "--diff-filter=A", "--no-renames", "--format=@%ct", "--name-only", "--", "data"],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        return {}
    out: dict[str, int] = {}
    stamp = 0
    for line in proc.stdout.splitlines():
        if line.startswith("@"):
            stamp = int(line[1:])
        elif line.startswith("data/") and line.endswith("/meta.yaml"):
            key = line.split("/")[1]
            if key not in out or stamp < out[key]:
                out[key] = stamp
    return out


def collect(repo: Path) -> list[tuple[str, Path, str, int | None]]:
    rows = []
    for meta in sorted((repo / "data").glob("*/meta.yaml")):
        text = meta.read_text(encoding="utf-8", errors="replace")
        rows.append((meta.parent.name, meta, text, music_ids.parse_id_text(text)))
    return rows


def verify(repo: Path) -> int:
    rows = collect(repo)
    next_id = music_ids.read_next_id(repo)
    seen: dict[int, str] = {}
    problems: list[str] = []
    for key, _, _, rid in rows:
        if rid is None:
            problems.append(f"missing id: {key}")
        elif rid in seen:
            problems.append(f"duplicate id {rid}: {seen[rid]} and {key}")
        elif rid >= next_id:
            problems.append(f"id {rid} >= next_id {next_id}: {key}")
        else:
            seen[rid] = key
    print(f"{repo.name}: tracks={len(rows)} ids={len(seen)} next_id={next_id} problems={len(problems)}")
    for p in problems[:20]:
        print("  " + p)
    return 1 if problems else 0


def site_preference(key: str) -> int:
    """Which duplicate keeps the site number: ocr-OCR... dir, then YouTube-id dir, then the rest."""
    if key.startswith("ocr-"):
        return 0
    if re.fullmatch(r"[\w-]{11}", key):
        return 1
    return 2


def backfill(repo: Path, dry_run: bool) -> int:
    rows = collect(repo)
    todo = [r for r in rows if r[3] is None]
    taken = {r[3] for r in rows if r[3]}
    source = music_ids.read_id_source(repo)
    added = first_added(repo)

    site: dict[str, int] = {}
    if source:
        for key, _, text, _ in sorted(todo, key=lambda r: (site_preference(r[0]), r[0])):
            n = music_ids.site_number(text, source)
            if n and n not in taken:
                site[key] = n
                taken.add(n)
    rest = [r for r in todo if r[0] not in site]
    rest.sort(key=lambda r: (added.get(r[0], 1 << 62), r[0]))
    top = max(taken, default=0)
    start = max(music_ids.read_next_id(repo), top + 1)
    print(
        f"{repo.name}: tracks={len(rows)} have_id={len(rows) - len(todo)} "
        f"site_ids({source or '-'})={len(site)} allocate={len(rest)} first_alloc={start}"
    )
    if dry_run:
        return 0
    for key, meta, text, _ in todo:
        if key in site:
            meta.write_text(music_ids.stamp_text(text, site[key]), encoding="utf-8")
    music_ids.raise_next_id(repo, top + 1)
    if rest:
        ids = music_ids.allocate(repo, len(rest))
        for (key, meta, text, _), rid in zip(rest, ids):
            meta.write_text(music_ids.stamp_text(text, rid), encoding="utf-8")
        print(f"{repo.name}: allocated {ids[0]}..{ids[-1]}")
    print(f"{repo.name}: next_id={music_ids.read_next_id(repo)}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", action="append", type=Path)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()
    repos = args.repo or [r for r in DEFAULT_REPOS if (r / "data").is_dir()]
    rc = 0
    for repo in repos:
        if args.verify:
            rc |= verify(repo)
        else:
            rc |= backfill(repo, args.dry_run)
            if not args.dry_run:
                rc |= verify(repo)
    return rc


if __name__ == "__main__":
    sys.exit(main())
