#!/usr/bin/env python3
"""Link YouTube Music uploads in playlists to the takeout files we already have.

Playlists reference uploads by video id; the takeout lists upload files by
title/artist/album/duration only. A signed-in export from the YTM Metadata
Export extension ("Export all my playlists") supplies the missing
videoId -> title mapping.

  link-uploads.py EXPORT.json [--dry-run]

For every catalog row `data/<videoId>/` with availability youtube, the export
title is matched to a local file row (title, then duration within 3 s, then
artist). On a unique match the video-id row takes over the file (path,
content_sha256, availability local) and the duplicate sha-keyed row is removed,
its playlists/account_labels merged in. Unmatched youtube rows with no title
get title/artist/album from the export. Links are appended to
~/.local/share/clevos/music/upload-links.jsonl.
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

import music_ids  # noqa: E402
from artist_credit import dedupe_artist  # noqa: E402

REPO = Path("/home/ari/dev/relay/clevos-music")
DATA = REPO / "data"
LINKS = Path.home() / ".local/share/clevos/music/upload-links.jsonl"
ORDER = [
    "title", "artist", "album", "duration_ms", "content_kind", "availability", "shelf", "source",
    "path", "origin", "content_sha256", "ipfs", "youtube_id", "ocr_id", "playlists", "account_labels",
]


def read_meta(path: Path) -> dict[str, str]:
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
    keys = [k for k in ORDER if k in fields] + [k for k in fields if k not in ORDER]
    lines = []
    for k in keys:
        v = fields[k]
        if k == "duration_ms":
            lines.append(f"{k}: {v or 0}")
        else:
            lines.append(f'{k}: "' + str(v).replace("\\", "\\\\").replace('"', '\\"') + '"')
    music_ids.write_meta_text(path, "\n".join(lines) + "\n")


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\.(mp3|flac|m4a|ogg|wav)$", "", s)
    s = re.sub(r"^\d{1,3}(?:[-.]\d{1,3})?[\s.\-_]+", "", s.strip())
    return re.sub(r"[^a-z0-9]+", "", s)


def split_list(v: str) -> list[str]:
    return [p.strip() for p in (v or "").split("|") if p.strip()]


def duration_ms(track: dict) -> int:
    if track.get("durationSeconds"):
        return int(float(track["durationSeconds"]) * 1000)
    parts = str(track.get("duration") or "").split(":")
    if all(p.isdigit() for p in parts) and parts != [""]:
        secs = 0
        for p in parts:
            secs = secs * 60 + int(p)
        return secs * 1000
    return 0


def load_export(path: Path) -> dict[str, dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    tracks: dict[str, dict] = {}
    # "Export all my playlists" nests tracks per playlist; "Export current page" has them top-level.
    groups = [pl.get("tracks") or [] for pl in data.get("playlists") or []] + [data.get("tracks") or []]
    for group in groups:
        for t in group:
            vid = t.get("videoId")
            if not vid or not t.get("title"):
                continue
            tracks.setdefault(vid, {
                "title": t["title"],
                "artist": dedupe_artist(", ".join(a.get("name", "") for a in t.get("artists") or [] if a.get("name"))),
                "album": (t.get("album") or {}).get("name") or "",
                "duration_ms": duration_ms(t),
            })
    return tracks


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export", type=Path)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    export = load_export(args.export)
    rows = {p.parent.name: read_meta(p) for p in DATA.glob("*/meta.yaml")}
    files_by_title: dict[str, list[str]] = defaultdict(list)
    for rid, f in rows.items():
        if f.get("availability") in ("local", "bunny") and f.get("path") and not f.get("youtube_id"):
            key = norm(f.get("title")) or norm(Path(f["path"]).name)
            if key:
                files_by_title[key].append(rid)

    stats: Counter[str] = Counter()
    used: set[str] = set()
    links = []
    for vid, t in sorted(export.items()):
        row = rows.get(vid)
        if row is None or row.get("availability") != "youtube":
            continue
        # ocremix-link.py owns these rows (public mirrors); avoid racing its writes.
        if "OCRemixes (All)" in split_list(row.get("playlists")):
            stats["skipped_ocremix"] += 1
            continue
        stats["youtube_rows_in_export"] += 1
        cands = [c for c in files_by_title.get(norm(t["title"]), []) if c not in used]
        if cands and t["duration_ms"]:
            timed = [c for c in cands
                     if abs(int(rows[c].get("duration_ms") or 0) - t["duration_ms"]) <= 3000]
            cands = timed or [c for c in cands if not int(rows[c].get("duration_ms") or 0)]
        if len(cands) > 1 and t["artist"]:
            artist = norm(t["artist"])
            by_artist = [c for c in cands if artist and artist in norm(rows[c].get("artist"))]
            cands = by_artist or cands
        if len(cands) == 1:
            fid = cands[0]
            used.add(fid)
            stats["linked"] += 1
            links.append({"video_id": vid, "file_id": fid, "path": rows[fid]["path"], "title": t["title"]})
            if args.dry_run:
                continue
            frow = rows[fid]
            merged = dict(row)
            for k in ("title", "artist", "album"):
                merged[k] = frow.get(k) or t[k] or row.get(k, "")
            merged["duration_ms"] = frow.get("duration_ms") or str(t["duration_ms"] or row.get("duration_ms") or 0)
            for k in ("availability", "path", "content_sha256", "ipfs", "source"):
                if frow.get(k):
                    merged[k] = frow[k]
            merged["shelf"] = "matched"
            merged["youtube_id"] = vid
            for k in ("playlists", "account_labels"):
                merged[k] = " | ".join(dict.fromkeys(split_list(row.get(k)) + split_list(frow.get(k))))
            write_meta(DATA / vid / "meta.yaml", merged)
            shutil.rmtree(DATA / fid)
        else:
            stats["ambiguous" if cands else "no_file"] += 1
            if not row.get("title") or row.get("title") == vid:
                stats["titled_from_export"] += 1
                if not args.dry_run:
                    for k in ("title", "artist", "album"):
                        if t[k] and not row.get(k) or (k == "title" and row.get(k) == vid):
                            row[k] = t[k]
                    if t["duration_ms"] and not int(row.get("duration_ms") or 0):
                        row["duration_ms"] = str(t["duration_ms"])
                    write_meta(DATA / vid / "meta.yaml", row)

    if not args.dry_run and links:
        LINKS.parent.mkdir(parents=True, exist_ok=True)
        with LINKS.open("a", encoding="utf-8") as out:
            for link in links:
                out.write(json.dumps(link, ensure_ascii=False) + "\n")
    print(json.dumps({"export_tracks": len(export), **stats}, indent=2))
    for link in links[:15]:
        print(f"  {link['video_id']} <- {link['path'][-70:]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
