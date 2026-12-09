#!/usr/bin/env python3
"""Build clevos-music catalog/browse.jsonl + playlists.json for the SI library browser.

Reads data/*/meta.yaml. Marks play url when the path is on the Bunny ledger
(or under Music/ lobby paths). Playlist facets split on `|`.
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import quote

REPO = Path("/home/ari/dev/relay/clevos-music")
MIRRORS = REPO / "mirrors.yaml"
LEDGER = Path.home() / ".local/share/clevos/music/bunny-uploaded.txt"


def load_bunny_origin(repo: Path) -> str:
    mirrors = repo / "mirrors.yaml"
    if mirrors.is_file():
        for line in mirrors.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("bunny:"):
                return line.split(":", 1)[1].strip().strip("\"'")
    return "https://clevos-music.b-cdn.net"


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        key, value = line.split(":", 1)
        fields[key.strip()] = value.strip().strip('"').strip("'")
    return fields


def split_playlists(raw: str) -> list[str]:
    raw = (raw or "").strip()
    if not raw:
        return []
    if "|" in raw:
        parts = [p.strip() for p in re.split(r"\s*\|\s*", raw) if p.strip()]
    elif " " not in raw:
        parts = [raw]
    else:
        # Keep multi-word YouTube titles as one facet when no pipes
        parts = [raw]
    seen: set[str] = set()
    out: list[str] = []
    for p in parts:
        if p in seen or p in ("|", "-", "&"):
            continue
        seen.add(p)
        out.append(p)
    return out


def load_ledger() -> set[str]:
    if not LEDGER.is_file():
        return set()
    return {ln.strip() for ln in LEDGER.read_text(encoding="utf-8").splitlines() if ln.strip()}


def bunny_url(origin: str, rel: str) -> str:
    return origin.rstrip("/") + "/" + quote(rel, safe="/")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", type=Path, default=REPO)
    ap.add_argument("--out", type=Path, default=None)
    args = ap.parse_args()
    repo: Path = args.repo
    data = repo / "data"
    out_dir = args.out or (repo / "catalog")
    out_dir.mkdir(parents=True, exist_ok=True)

    bunny = load_bunny_origin(repo)
    ledger = load_ledger()
    pl_counts: Counter[str] = Counter()
    n = 0
    playable = 0

    browse_path = out_dir / "browse.jsonl"
    with browse_path.open("w", encoding="utf-8") as out:
        out.write(json.dumps({"_meta": True, "bunny": bunny, "v": 1}) + "\n")
        for child in sorted(data.iterdir()):
            if not child.is_dir():
                continue
            meta = child / "meta.yaml"
            if not meta.is_file():
                continue
            f = parse_meta(meta)
            if f.get("content_kind") == "video":
                continue
            name = child.name
            rel = f.get("path") or ""
            yt = f.get("youtube_id") or ""
            if not yt and re.fullmatch(r"[\w-]{11}", name):
                yt = name
            pls = split_playlists(f.get("playlists") or "")
            for p in pls:
                pl_counts[p] += 1
            account_labels = split_playlists(f.get("account_labels") or "")
            url = ""
            if rel and (rel in ledger or rel.startswith("Music/")):
                url = bunny_url(bunny, rel)
                playable += 1
            try:
                duration_ms = int(f.get("duration_ms") or 0)
            except ValueError:
                duration_ms = 0
            row = {
                "id": name,
                "title": f.get("title") or name,
                "artist": f.get("artist") or "",
                "album": f.get("album") or "",
                "duration_ms": duration_ms,
                "playlists": pls,
                "account_labels": account_labels,
                "availability": f.get("availability") or "",
                "youtube_id": yt,
                "path": rel,
                "content_kind": f.get("content_kind") or "track",
                "url": url,
            }
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            n += 1

    facets = [
        {"name": name, "count": count}
        for name, count in pl_counts.most_common()
        if count >= 2 and len(name) >= 2
    ]
    (out_dir / "playlists.json").write_text(
        json.dumps({"v": 1, "bunny": bunny, "playlists": facets}, ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf-8",
    )
    print(f"wrote {browse_path} tracks={n} playable_url={playable} facets={len(facets)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
