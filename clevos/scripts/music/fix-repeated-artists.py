#!/usr/bin/env python3
"""Drop repeated YouTube artist names from catalog metas and library folders.

  fix-repeated-artists.py --dry-run
  fix-repeated-artists.py
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from artist_credit import dedupe_artist

HD = Path("/media/ari/HD")
REPOS = [
    Path("/home/ari/dev/relay/clevos-music"),
    Path("/home/ari/dev/relay/clevos-vgm"),
    Path("/home/ari/dev/relay/clevos-ocremix"),
]
QUEUE = Path.home() / ".local/share/clevos/music/ytm-dl-queue.json"
FEATURE_FILES = [
    Path("/home/ari/dev/relay/clevos-music/catalog/audio-features.jsonl"),
    Path("/home/ari/dev/relay/clevos-music/catalog/tuning-features.jsonl"),
    Path("/home/ari/dev/relay/clevos-vgm/catalog/audio-features.jsonl"),
    Path("/home/ari/dev/relay/clevos-vgm/catalog/tuning-features.jsonl"),
]


def meta_artist(text: str) -> str:
    for line in text.splitlines():
        if line.startswith("artist:"):
            value = line.split(":", 1)[1].strip()
            if len(value) >= 2 and value[0] == value[-1] == '"':
                value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
            return value
    return ""


def meta_path(text: str) -> str:
    for line in text.splitlines():
        if line.startswith("path:"):
            value = line.split(":", 1)[1].strip()
            if len(value) >= 2 and value[0] == value[-1] == '"':
                value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
            return value
    return ""


def yaml_quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def rewrite_meta(text: str, artist: str, path: str | None) -> str:
    lines = []
    for line in text.splitlines():
        if line.startswith("artist:"):
            lines.append("artist: " + yaml_quote(artist))
        elif path is not None and line.startswith("path:"):
            lines.append("path: " + yaml_quote(path))
        else:
            lines.append(line)
    return "\n".join(lines) + "\n"


def relocated(rel: str) -> str | None:
    parts = rel.split("/")
    if len(parts) < 4 or parts[0] != "Music" or parts[1] != "Library":
        return None
    folder = parts[2]
    clean = dedupe_artist(folder)
    if not clean or clean == folder:
        return None
    parts[2] = clean
    return "/".join(parts)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    moved = 0
    metas = 0
    blocked = 0
    path_map: dict[str, str] = {}
    for repo in REPOS:
        data = repo / "data"
        if not data.is_dir():
            continue
        for meta in sorted(data.glob("*/meta.yaml")):
            text = meta.read_text(encoding="utf-8")
            artist = meta_artist(text)
            clean = dedupe_artist(artist)
            rel = meta_path(text)
            new_rel = relocated(rel) if rel else None
            if clean == artist and not new_rel:
                continue
            if new_rel:
                src = HD / rel
                dest = HD / new_rel
                if src.is_file() and dest.exists() and dest.resolve() != src.resolve():
                    print(f"blocked {meta.parent.name}: {new_rel} exists")
                    blocked += 1
                    new_rel = None
                elif src.is_file():
                    print(f"move {rel} -> {new_rel}")
                    if not args.dry_run:
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        shutil.move(str(src), str(dest))
                        for parent in (src.parent, src.parent.parent):
                            try:
                                parent.rmdir()
                            except OSError:
                                break
                    path_map[rel] = new_rel
                    moved += 1
                elif dest.is_file():
                    path_map[rel] = new_rel
                else:
                    new_rel = None
            if clean != artist or new_rel:
                metas += 1
                if not args.dry_run:
                    meta.write_text(rewrite_meta(text, clean or artist, new_rel), encoding="utf-8")
    if not args.dry_run and path_map:
        for feature in FEATURE_FILES:
            if not feature.is_file():
                continue
            text = feature.read_text(encoding="utf-8")
            updated = text
            for old, new in path_map.items():
                updated = updated.replace(old, new)
            if updated != text:
                feature.write_text(updated, encoding="utf-8")
        if QUEUE.is_file():
            state = json.loads(QUEUE.read_text(encoding="utf-8"))
            for item in state.get("items") or []:
                item["artist"] = dedupe_artist(item.get("artist") or "")
                raw = item.get("path") or ""
                if raw.startswith(str(HD) + "/"):
                    rel = raw[len(str(HD)) + 1 :]
                    if rel in path_map:
                        item["path"] = str(HD / path_map[rel])
            tmp = QUEUE.with_suffix(".tmp")
            tmp.write_text(json.dumps(state, indent=1, ensure_ascii=False), encoding="utf-8")
            tmp.replace(QUEUE)
    print(f"metas {metas} moved {moved} blocked {blocked}")
    return 1 if blocked else 0


if __name__ == "__main__":
    raise SystemExit(main())
