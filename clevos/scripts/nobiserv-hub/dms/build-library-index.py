#!/usr/bin/env python3
"""Build tips/clevos-music/library-index.jsonl for fast clevos-dms load on NobiServ."""
from __future__ import print_function
import json
import os
import sys

TIP = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser(
    "~/dev/relay/clevos-music"
)
OUT = os.path.join(TIP, "library-index.jsonl")
DATA = os.path.join(TIP, "data")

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


n = 0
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
        out.write(json.dumps(row, ensure_ascii=False) + "\n")
        n += 1
print("wrote %s tracks=%d" % (OUT, n))
