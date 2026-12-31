#!/usr/bin/env python3
"""Build clevos-music catalog/featured.json from the hand-edited featured.yaml.

  build-featured.py           write catalog/featured.json (published by upload-bunny.py --catalog)
  build-featured.py --check   validate only; exit 1 on a bad entry

featured.json (v1):
  {"v": 1, "featured": [
    {"id": "casual", "title": "Casual", "kind": "facet", "facet": "Casual",
     "m3u": "https://clevos-music.b-cdn.net/playlists/casual.m3u", "count": 1642},
    {"id": "somafm", "title": "SomaFM", "kind": "m3u",
     "m3u": "https://clevos-music.b-cdn.net/playlists/somafm.m3u", "count": 46}]}

kind is "facet" when the entry names a catalog playlist (clients open its tracks), else "m3u"
(clients play the list). count is the facet's track count from playlists.json, or the number of
entries in the local M3U (distinct songs for a library's list of playlists). crossfade (seconds) is copied when set.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import yaml

REPO = Path("/home/ari/dev/relay/clevos-music")
SOURCE = REPO / "featured.yaml"
OUT = REPO / "catalog/featured.json"
FACETS = REPO / "catalog/playlists.json"
PLAYLISTS = REPO / "hooks/client/playlists"
# Library repos whose lists build-library-playlists.py publishes under playlists/<name>/.
LIBRARIES = {"ocremix": REPO.parent / "clevos-ocremix", "vgmix": REPO.parent / "clevos-vgmix"}
DEFAULT_BUNNY = "https://clevos-music.b-cdn.net"
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def m3u_urls(path: Path) -> list[str]:
    if not path.is_file():
        return []
    return [ln.strip() for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]


def m3u_count(rel: str) -> int:
    """Entries in the local copy; a library list of playlists counts the distinct songs they reach."""
    parts = rel.split("/")
    if parts[0] != "playlists":
        return 0
    if len(parts) == 3 and parts[1] in LIBRARIES:
        root = LIBRARIES[parts[1]] / "hooks/client/playlists"
        return len({u for nested in m3u_urls(root / parts[2]) for u in m3u_urls(root / nested)})
    if parts[1] == "free-games":  # built by clevos-vgm/scripts/build-free-games.py
        return len(m3u_urls(REPO.parent / "clevos-vgm/hooks/client" / rel))
    return len(m3u_urls(PLAYLISTS / parts[-1]))


def build(source: dict, facets: dict) -> tuple[list[dict], list[str]]:
    bunny = (facets.get("bunny") or DEFAULT_BUNNY).rstrip("/")
    counts = {f["name"]: int(f.get("count") or 0) for f in facets.get("playlists") or []}
    out: list[dict] = []
    errors: list[str] = []
    seen: set[str] = set()
    for i, e in enumerate(source.get("featured") or []):
        fid = str(e.get("id") or "").strip()
        title = str(e.get("title") or "").strip()
        facet = str(e.get("facet") or "").strip()
        m3u = str(e.get("m3u") or "").strip()
        where = f"featured[{i}] {fid or '?'}"
        if not ID_RE.match(fid):
            errors.append(f"{where}: id must be lowercase letters, digits, '-'")
        if fid in seen:
            errors.append(f"{where}: duplicate id")
        seen.add(fid)
        if not title:
            errors.append(f"{where}: title is required")
        if not facet and not m3u:
            errors.append(f"{where}: needs a facet or an m3u")
        if facet and facet not in counts:
            errors.append(f"{where}: no catalog playlist named {facet!r}")
        row: dict = {"id": fid, "title": title, "kind": "facet" if facet else "m3u"}
        if facet:
            row["facet"] = facet
        if m3u:
            row["m3u"] = m3u if m3u.startswith(("http://", "https://")) else f"{bunny}/{m3u.lstrip('/')}"
        row["count"] = counts.get(facet, 0) if facet else m3u_count(m3u)
        if e.get("crossfade"):
            row["crossfade"] = int(e["crossfade"])
        out.append(row)
    return out, errors


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="validate only")
    args = ap.parse_args()
    source = yaml.safe_load(SOURCE.read_text(encoding="utf-8")) or {}
    facets = json.loads(FACETS.read_text(encoding="utf-8"))
    rows, errors = build(source, facets)
    for err in errors:
        print(f"error: {err}", file=sys.stderr)
    if errors:
        return 1
    for r in rows:
        print(f"{r['id']}: {r['kind']} {r.get('facet') or r.get('m3u')} ({r['count']})")
    if not args.check:
        OUT.write_text(json.dumps({"v": 1, "featured": rows}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"wrote {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
