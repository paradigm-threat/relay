#!/usr/bin/env python3
"""Report clevos-dms library rows that have no reachable bytes.

  check-library-bytes.py INDEX [--root DIR] [--out FILE]

A "local"/"bunny" row is reachable when DIR/path is a file (DIR = the DMS
--music-files root, if checked on the NAS) or the Bunny origin returns 200.
Mirror rows are reachable when any mirror_urls entry answers. Exits 1 when
anything is unreachable so it can gate a sync.
"""
import argparse
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

ap = argparse.ArgumentParser()
ap.add_argument("index")
ap.add_argument("--root", default=None)
ap.add_argument("--out", default=None, help="write unreachable paths here")
args = ap.parse_args()

bunny = "https://clevos-music.b-cdn.net"
rows = []
with open(args.index, encoding="utf-8") as f:
    for line in f:
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("_meta"):
            bunny = (row.get("bunny") or bunny).rstrip("/")
            continue
        rows.append(row)


def urls_for(row):
    if row.get("availability") == "mirror":
        return row.get("mirror_urls") or []
    path = row.get("path") or ""
    return [bunny + "/" + quote(path.lstrip("/"))] if path else []


def head_ok(url):
    code = subprocess.run(
        ["curl", "-s", "-o", "/dev/null", "-I", "-L", "-w", "%{http_code}", "-m", "15", url],
        capture_output=True, text=True,
    ).stdout
    return code == "200"


def reachable(row):
    path = row.get("path") or ""
    if args.root and path and os.path.isfile(os.path.join(args.root, path)):
        return True
    return any(head_ok(u) for u in urls_for(row))


with ThreadPoolExecutor(24) as pool:
    ok = list(pool.map(reachable, rows))
bad = [r for r, good in zip(rows, ok) if not good]
print("rows=%d reachable=%d unreachable=%d" % (len(rows), len(rows) - len(bad), len(bad)))
for row in bad[:20]:
    print("  %s  %s" % (row.get("id", ""), row.get("path") or "(no path)"))
if args.out:
    with open(args.out, "w", encoding="utf-8") as f:
        f.write("\n".join(r.get("path") or r.get("id", "") for r in bad) + "\n")
sys.exit(1 if bad else 0)
