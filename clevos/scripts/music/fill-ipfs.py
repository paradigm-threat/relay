#!/usr/bin/env python3
"""Seed local Kubo with the library folders and write per-track CIDs.

Reads an `ipfs add -r` log (`added <cid> <path>` lines) and fills `ipfs`
on each meta.yaml whose path matches. Sets mirrors.yaml ipfs_root from
the last directory CID, which is the wrapper root.
"""
from __future__ import annotations

import sys
from pathlib import Path

import music_ids  # noqa: E402

REPO = Path("/home/ari/dev/relay/clevos-music")
DATA = REPO / "data"
MIRRORS = REPO / "mirrors.yaml"
LOG = Path.home() / ".local/share/clevos/music/ipfs-add.log"
HD = "/media/ari/HD/"


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        fields[key.strip()] = value
    return fields


def write_meta(path: Path, fields: dict[str, str]) -> None:
    order = [
        "title",
        "artist",
        "album",
        "duration_ms",
        "content_kind",
        "availability",
        "shelf",
        "source",
        "path",
        "origin",
        "content_sha256",
        "ipfs",
        "youtube_id",
        "ocr_id",
        "playlists",
        "account_labels",
    ]
    # Keys this script does not know about (added by other tools) are kept, after the known ones.
    order += [k for k in fields if k not in order]
    lines = []
    for key in order:
        if key not in fields:
            continue
        value = fields[key]
        if key == "duration_ms":
            lines.append(f"{key}: {value or 0}")
        else:
            escaped = str(value).replace("\\", "\\\\").replace('"', '\\"')
            lines.append(f'{key}: "{escaped}"')
    music_ids.write_meta_text(path, "\n".join(lines) + "\n")


def main() -> int:
    if not LOG.exists():
        print(f"missing {LOG}", file=sys.stderr)
        return 1
    by_path: dict[str, str] = {}
    root = ""
    for line in LOG.read_text(encoding="utf-8", errors="replace").splitlines():
        if not line.startswith("added "):
            continue
        parts = line.split(" ", 2)
        if len(parts) < 3:
            continue
        cid, added_path = parts[1], parts[2].strip()
        rel = added_path[len(HD):] if added_path.startswith(HD) else added_path.lstrip("/")
        if rel:
            by_path[rel] = cid
        root = cid
    def lookup(rel: str) -> str:
        if rel in by_path:
            return by_path[rel]
        best = ""
        found = ""
        for key, value in by_path.items():
            if (rel == key or rel.endswith("/" + key)) and len(key) > len(best):
                best = key
                found = value
        return found

    updated = 0
    for meta_path in DATA.glob("*/meta.yaml"):
        fields = parse_meta(meta_path)
        rel = fields.get("path") or ""
        cid = lookup(rel)
        if not cid or fields.get("ipfs") == cid:
            continue
        fields["ipfs"] = cid
        write_meta(meta_path, fields)
        updated += 1
    text = MIRRORS.read_text(encoding="utf-8")
    lines = []
    for line in text.splitlines():
        if line.startswith("ipfs_root:"):
            lines.append(f'ipfs_root: "{root}"')
        else:
            lines.append(line)
    MIRRORS.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"updated {updated} ipfs fields root {root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
