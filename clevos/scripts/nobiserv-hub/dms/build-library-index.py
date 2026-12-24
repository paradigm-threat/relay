#!/usr/bin/env python3
"""Build tips/clevos-music/library-index.jsonl for fast clevos-dms load on NobiServ.

  build-library-index.py [TIP] [--scan LOCAL_DIR:NAS_REL_PREFIX ...]

Rows come from TIP/catalog/browse.jsonl (run build-browse-index.py first): it
already has playlist arrays with canonical names and mirror_urls for public
mirror tracks (availability "mirror", e.g. OC ReMix).

--scan adds audio files from a curated folder (e.g. Music/Library) that are not
in the catalog tip. LOCAL_DIR must mirror NAS_REL_PREFIX under the DMS
--music-files root so `path` resolves on the NAS.
"""
from __future__ import print_function
import argparse
import hashlib
import json
import os
import re

ap = argparse.ArgumentParser()
ap.add_argument("tip", nargs="?", default=os.path.expanduser("~/dev/relay/clevos-music"))
ap.add_argument("--scan", action="append", default=[], metavar="LOCAL_DIR:NAS_REL_PREFIX")
ap.add_argument("--out", default=None, help="Output path (default TIP/library-index.jsonl)")
args = ap.parse_args()

TIP = args.tip
OUT = args.out or os.path.join(TIP, "library-index.jsonl")
BROWSE = os.path.join(TIP, "catalog", "browse.jsonl")
PLAYABLE = ("local", "bunny", "mirror")
AUDIO_EXT = {".mp3", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wav"}
YT_ID_SUFFIX = re.compile(r"\s*\[[A-Za-z0-9_-]{11}\]$")
TRACK_NO_PREFIX = re.compile(r"^\d{1,3}(?:[-.]\d{1,3})?[\s.\-_]+")

bunny = "https://clevos-music.b-cdn.net"
mirrors = os.path.join(TIP, "mirrors.yaml")
if os.path.isfile(mirrors):
    for line in open(mirrors, "r", encoding="utf-8", errors="replace"):
        if line.strip().startswith("bunny:"):
            bunny = line.split(":", 1)[1].strip().strip("\"'")


def read_tags(path):
    try:
        import mutagen
    except ImportError:
        return {}
    try:
        f = mutagen.File(path, easy=True)
    except Exception:
        return {}
    if f is None:
        return {}
    out = {}
    for key in ("title", "artist", "album", "albumartist", "genre"):
        v = (f.tags or {}).get(key) if f.tags else None
        if v:
            out[key] = str(v[0]).strip()
    if getattr(f, "info", None) and getattr(f.info, "length", None):
        out["duration_ms"] = int(f.info.length * 1000)
    return out


def scan_rows(local_dir, prefix, seen_paths):
    """Artist/Album/<file> layout; folder names win for grouping, tags for titles."""
    for root, dirs, files in os.walk(local_dir):
        dirs.sort()
        for name in sorted(files):
            if os.path.splitext(name)[1].lower() not in AUDIO_EXT:
                continue
            full = os.path.join(root, name)
            rel = os.path.relpath(full, local_dir)
            nas_path = "/".join([prefix.strip("/")] + rel.split(os.sep))
            if nas_path in seen_paths:
                continue
            parts = rel.split(os.sep)
            folder_artist = parts[0] if len(parts) >= 3 else ""
            folder_album = parts[-2] if len(parts) >= 2 else ""
            tags = read_tags(full)
            stem = YT_ID_SUFFIX.sub("", os.path.splitext(name)[0])
            title = tags.get("title") or TRACK_NO_PREFIX.sub("", stem) or stem
            row = {
                "id": "lib-" + hashlib.sha1(nas_path.encode("utf-8")).hexdigest()[:24],
                "title": title,
                "artist": folder_artist or tags.get("albumartist") or tags.get("artist") or "",
                "album": folder_album or tags.get("album") or "",
                "path": nas_path,
                "availability": "local",
                "playlists": ["Curated Library"],
                "duration_ms": tags.get("duration_ms", 0),
            }
            genre = tags.get("genre") or ""
            if genre:
                row["genres"] = [genre]
            yield row


if not os.path.isfile(BROWSE):
    raise SystemExit("missing %s — run clevos/scripts/music/build-browse-index.py" % BROWSE)

n = 0
seen_paths = set()
with open(OUT, "w", encoding="utf-8") as out:
    out.write(json.dumps({"_meta": True, "bunny": bunny}) + "\n")
    with open(BROWSE, "r", encoding="utf-8") as src:
        for line in src:
            f = json.loads(line)
            if f.get("_meta") or f.get("content_kind") == "video":
                continue
            avail = f.get("availability", "")
            if avail not in PLAYABLE:
                continue
            if avail == "mirror" and not f.get("mirror_urls"):
                continue
            row = {
                "id": f["id"],
                "title": f.get("title") or f["id"],
                "artist": f.get("artist") or "",
                "album": f.get("album") or "",
                "path": f.get("path") or "",
                "availability": avail,
                "playlists": f.get("playlists") or [],
                "duration_ms": int(f.get("duration_ms") or 0),
            }
            genres = f.get("genres") or []
            if genres:
                row["genres"] = genres
            if f.get("mirror_urls"):
                row["mirror_urls"] = f["mirror_urls"]
            if f.get("origin") == "ocremix" and row["path"]:
                # ocremix-download.py copy, synced to Public/OCRemix; dms checks it exists first.
                row["local_path"] = "OCRemix/" + row["path"].rsplit("/", 1)[-1]
            if row["path"]:
                seen_paths.add(row["path"])
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            n += 1
    scanned = 0
    for spec in args.scan:
        local_dir, _, prefix = spec.partition(":")
        for row in scan_rows(os.path.expanduser(local_dir), prefix or "", seen_paths):
            seen_paths.add(row["path"])
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            scanned += 1
print("wrote %s tracks=%d scanned=%d" % (OUT, n + scanned, scanned))
