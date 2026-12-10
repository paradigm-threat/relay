#!/usr/bin/env python3
"""Build tips/clevos-music/library-index.jsonl for fast clevos-dms load on NobiServ.

  build-library-index.py [TIP] [--scan LOCAL_DIR:NAS_REL_PREFIX ...]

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
DATA = os.path.join(TIP, "data")
AUDIO_EXT = {".mp3", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wav"}
YT_ID_SUFFIX = re.compile(r"\s*\[[A-Za-z0-9_-]{11}\]$")
TRACK_NO_PREFIX = re.compile(r"^\d{1,3}(?:[-.]\d{1,3})?[\s.\-_]+")

bunny = "https://clevos-music.b-cdn.net"
mirrors = os.path.join(TIP, "mirrors.yaml")
if os.path.isfile(mirrors):
    for line in open(mirrors, "r", encoding="utf-8", errors="replace"):
        if line.strip().startswith("bunny:"):
            bunny = line.split(":", 1)[1].strip().strip("\"'")


def unquote(s):
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in "\"'":
        return s[1:-1]
    return s


def parse_meta(path):
    fields = {}
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or ":" not in line:
                continue
            k, v = line.split(":", 1)
            fields[k.strip()] = unquote(v)
    return fields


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
    for key in ("title", "artist", "album", "albumartist"):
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
            yield {
                "id": "lib-" + hashlib.sha1(nas_path.encode("utf-8")).hexdigest()[:24],
                "title": title,
                "artist": folder_artist or tags.get("albumartist") or tags.get("artist") or "",
                "album": folder_album or tags.get("album") or "",
                "path": nas_path,
                "availability": "local",
                "playlists": ["Curated Library"],
                "duration_ms": tags.get("duration_ms", 0),
            }


n = 0
seen_paths = set()
with open(OUT, "w", encoding="utf-8") as out:
    out.write(json.dumps({"_meta": True, "bunny": bunny}) + "\n")
    for name in sorted(os.listdir(DATA)):
        meta = os.path.join(DATA, name, "meta.yaml")
        if not os.path.isfile(meta):
            continue
        f = parse_meta(meta)
        if f.get("content_kind") == "video":
            continue
        avail = f.get("availability", "")
        if avail not in ("local", "bunny"):
            continue
        pls = [p for p in f.get("playlists", "").split() if p]
        row = {
            "id": name,
            "title": f.get("title") or name,
            "artist": f.get("artist") or "",
            "album": f.get("album") or "",
            "path": f.get("path") or "",
            "availability": avail,
            "playlists": pls,
            "duration_ms": int(f.get("duration_ms") or 0),
        }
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
