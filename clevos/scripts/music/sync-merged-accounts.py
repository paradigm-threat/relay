#!/usr/bin/env python3
"""Sync clevos-music metas from library/merged (ari + robobrow).

Non-destructive: updates playlists/account_labels on existing youtube_id rows
and adds missing youtube-only tracks. Does not delete Library/Soulseek metas.

Filter: --labels ari,robobrow (default both).
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import music_ids  # noqa: E402
from artist_credit import dedupe_artist  # noqa: E402

from merged_ytm import (  # noqa: E402
    MERGED,
    format_labels,
    format_playlists,
    load_merged,
    tracks_by_id,
    video_account_labels,
    video_playlist_map,
)

REPO = Path("/home/ari/dev/relay/clevos-music")
DATA = REPO / "data"

META_ORDER = [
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
# Written only when set, so plain rows keep the original 15-key shape.
OPTIONAL_KEYS = {"origin", "ocr_id"}


def yaml_quote(value: str) -> str:
    text = "".join(
        ch
        for ch in (value or "")
        if ch >= " " and ch != "\x7f" and not ("\x80" <= ch <= "\x9f")
    )
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        fields[key.strip()] = value
    return fields


def write_meta(track_id: str, fields: dict) -> None:
    """Known keys in META_ORDER, then any other keys (e.g. added by other tools) kept as-is."""
    folder = DATA / track_id
    folder.mkdir(parents=True, exist_ok=True)
    lines = []
    for key in META_ORDER:
        val = fields.get(key, "")
        if key in OPTIONAL_KEYS and not val:
            continue
        if key == "duration_ms":
            lines.append(f"{key}: {int(val or 0)}")
        else:
            lines.append(f"{key}: {yaml_quote(str(val or ''))}")
    for key, val in fields.items():
        if key not in META_ORDER:
            lines.append(f"{key}: {yaml_quote(str(val or ''))}")
    music_ids.write_meta_text(folder / "meta.yaml", "\n".join(lines) + "\n")


def artists_str(track: dict) -> str:
    arts = track.get("artists") or []
    names = []
    for a in arts:
        if isinstance(a, dict) and a.get("name"):
            names.append(str(a["name"]))
        elif isinstance(a, str) and a.strip():
            names.append(a.strip())
    return dedupe_artist(", ".join(names))


def split_pipe(raw: str) -> list[str]:
    if not raw:
        return []
    return [p.strip() for p in re.split(r"\s*\|\s*", raw) if p.strip()]


def union_pipe(existing: str, add: list[str]) -> str:
    seen = set()
    out: list[str] = []
    for part in split_pipe(existing) + list(add):
        if part not in seen:
            seen.add(part)
            out.append(part)
    return " | ".join(out)


def index_existing() -> tuple[dict[str, Path], dict[str, Path]]:
    """youtube_id -> meta path; also dir-name youtube ids."""
    by_yt: dict[str, Path] = {}
    by_dir: dict[str, Path] = {}
    if not DATA.is_dir():
        return by_yt, by_dir
    for child in DATA.iterdir():
        if not child.is_dir():
            continue
        meta = child / "meta.yaml"
        if not meta.is_file():
            continue
        by_dir[child.name] = meta
        fields = parse_meta(meta)
        yt = (fields.get("youtube_id") or "").strip()
        if yt:
            by_yt.setdefault(yt, meta)
        if re.fullmatch(r"[\w-]{11}", child.name):
            by_yt.setdefault(child.name, meta)
    return by_yt, by_dir


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--merged",
        type=Path,
        default=MERGED,
        help="Path to library/merged",
    )
    ap.add_argument(
        "--labels",
        default="ari,robobrow",
        help="Comma-separated accountLabels filter (default ari,robobrow)",
    )
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    labels = [x.strip() for x in args.labels.split(",") if x.strip()]
    data = load_merged(args.merged, labels=labels)
    print(
        f"merged={args.merged} labels={labels} "
        f"tracks={len(data['tracks'])} playlists={len(data['playlists'])} "
        f"items={len(data['playlist_items'])}",
        flush=True,
    )
    if data.get("summary"):
        print("summary", data["summary"], flush=True)

    pl_map = video_playlist_map(data["playlist_items"])
    label_map = video_account_labels(data["tracks"], data["playlist_items"])
    track_map = tracks_by_id(data["tracks"])
    by_yt, _by_dir = index_existing()

    updated = 0
    created = 0
    skipped = 0

    all_vids = sorted(set(pl_map) | set(label_map) | set(track_map))
    for vid in all_vids:
        track = track_map.get(vid) or {}
        titles = pl_map.get(vid) or []
        labs = label_map.get(vid) or labels_of_fallback(track)
        meta_path = by_yt.get(vid)
        if meta_path and meta_path.is_file():
            fields = parse_meta(meta_path)
            new_pl = union_pipe(fields.get("playlists") or "", titles)
            new_labs = union_pipe(fields.get("account_labels") or "", labs)
            changed = (
                new_pl != (fields.get("playlists") or "")
                or new_labs != (fields.get("account_labels") or "")
            )
            # Fill empty identity from merged track when present
            if track.get("title") and not (fields.get("title") or "").strip():
                fields["title"] = track["title"]
                changed = True
            if track.get("album") and not (fields.get("album") or "").strip():
                fields["album"] = track["album"]
                changed = True
            art = artists_str(track)
            if art and not (fields.get("artist") or "").strip():
                fields["artist"] = art
                changed = True
            if not (fields.get("youtube_id") or "").strip():
                fields["youtube_id"] = vid
                changed = True
            if not changed:
                skipped += 1
                continue
            fields["playlists"] = new_pl
            fields["account_labels"] = new_labs
            if not args.dry_run:
                write_meta(meta_path.parent.name, fields)
            updated += 1
            continue

        # New youtube-only row
        title = track.get("title") or ""
        album = track.get("album") or ""
        artist = artists_str(track)
        fields = {
            "title": title or "",
            "artist": artist,
            "album": album or "",
            "duration_ms": 0,
            "content_kind": "track",
            "availability": "youtube",
            "shelf": "youtube-only",
            "source": "playlist",
            "path": "",
            "content_sha256": "",
            "ipfs": "",
            "youtube_id": vid,
            "playlists": format_playlists(titles),
            "account_labels": format_labels(labs),
        }
        if not args.dry_run:
            write_meta(vid, fields)
        created += 1

    print(
        f"{'DRY ' if args.dry_run else ''}updated={updated} created={created} unchanged={skipped}",
        flush=True,
    )
    return 0


def labels_of_fallback(track: dict) -> list[str]:
    labs = track.get("accountLabels")
    if isinstance(labs, list):
        return [str(x) for x in labs if x]
    return []


if __name__ == "__main__":
    raise SystemExit(main())
