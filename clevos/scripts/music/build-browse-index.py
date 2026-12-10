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


def load_mirror_origins(repo: Path) -> dict[str, list[str]]:
    """List-valued keys in mirrors.yaml (`ocremix:` then `  - https://host`) are public mirror sets."""
    origins: dict[str, list[str]] = {}
    mirrors = repo / "mirrors.yaml"
    if not mirrors.is_file():
        return origins
    current = None
    for line in mirrors.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "\t")):
            key, _, value = line.partition(":")
            current = key.strip() if not value.strip() else None
            if current:
                origins[current] = []
        elif current and line.strip().startswith("- "):
            origins[current].append(line.strip()[2:].strip().strip("\"'").rstrip("/"))
    return origins


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        key, value = line.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        fields[key.strip()] = value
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
    mirror_origins = load_mirror_origins(repo)
    ledger = load_ledger()
    pl_counts: Counter[str] = Counter()
    n = 0
    playable = 0
    mirrored = 0

    metas = [
        (child.name, parse_meta(child / "meta.yaml"))
        for child in sorted(data.iterdir())
        if child.is_dir() and (child / "meta.yaml").is_file()
    ]
    # Older ingests dropped a trailing apostrophe ("Hurtin" vs YTM "Hurtin'"); merge onto the YTM title.
    all_names = {p for _, f in metas for p in split_playlists(f.get("playlists") or "")}
    canonical = {
        n.rstrip("'"): n for n in all_names if n.endswith("'") and len(n.rstrip("'")) >= 2
    }

    def canon(name: str) -> str:
        return canonical.get(name.rstrip("'"), name)

    browse_path = out_dir / "browse.jsonl"
    with browse_path.open("w", encoding="utf-8") as out:
        out.write(json.dumps({"_meta": True, "bunny": bunny, "v": 1}) + "\n")
        for name, f in metas:
            if f.get("content_kind") == "video":
                continue
            rel = f.get("path") or ""
            yt = f.get("youtube_id") or ""
            if not yt and re.fullmatch(r"[\w-]{11}", name):
                yt = name
            pls = list(dict.fromkeys(canon(p) for p in split_playlists(f.get("playlists") or "")))
            for p in pls:
                pl_counts[p] += 1
            account_labels = split_playlists(f.get("account_labels") or "")
            url = ""
            mirror_urls: list[str] = []
            origin = f.get("origin") or ""
            if rel and f.get("availability") == "mirror" and mirror_origins.get(origin):
                mirror_urls = [bunny_url(host, rel) for host in mirror_origins[origin]]
                url = mirror_urls[0]
                playable += 1
                mirrored += 1
            elif rel and (rel in ledger or rel.startswith("Music/")):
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
            if mirror_urls:
                row["origin"] = origin
                row["mirror_urls"] = mirror_urls
            if f.get("ocr_id"):
                row["ocr_id"] = f["ocr_id"]
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            n += 1

    facets = [
        {"name": name, "count": count}
        for name, count in pl_counts.most_common()
        if len(name) >= 2
    ]
    (out_dir / "playlists.json").write_text(
        json.dumps({"v": 1, "bunny": bunny, "playlists": facets}, ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf-8",
    )
    print(
        f"wrote {browse_path} tracks={n} playable_url={playable} mirror={mirrored} facets={len(facets)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
