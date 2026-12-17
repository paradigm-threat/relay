#!/usr/bin/env python3
"""Rebuild Flashback lobby album M3Us from clevos-music catalog tags.

Writes hooks/client/playlists/public-domain.m3u (Flashback Classical) and
refreshes lobby.m3u nesting absolute Bunny URLs. Christmas is owned by
build-schedule-m3u.py from the YTM takeout `Christmas` facet → christmas.m3u
(do not rebuild Christmas here).

Tags:
  Flashback Classical → public-domain.m3u
"""
from __future__ import annotations

import argparse
import re
from pathlib import Path
from urllib.parse import quote

REPO = Path("/home/ari/dev/relay/clevos-music")
DATA = REPO / "data"
PLAYLISTS = REPO / "hooks/client/playlists"
MIRRORS = REPO / "mirrors.yaml"

# Stable lobby order (filename / path substrings, first match wins).
CLASSICAL_ORDER = [
    "01-mozart-eine-kleine-nachtmusik-i",
    "02-mozart-eine-kleine-nachtmusik-ii",
    "03-mozart-eine-kleine-nachtmusik-iii",
    "04-mozart-eine-kleine-nachtmusik-iv",
    "05-mozart-symphony-40-i",
    "08-mozart-piano-concerto-21-ii",
    "09-mozart-clarinet-concerto-ii",
    "10-mozart-ave-verum-corpus",
    "11-bach-air-on-the-g-string",
    "12-bach-brandenburg-3-i",
    "13-handel-water-music-hornpipe",
]


def load_bunny_origin() -> str:
    for line in MIRRORS.read_text(encoding="utf-8").splitlines():
        if line.strip().startswith("bunny:"):
            return line.split(":", 1)[1].strip().strip("\"'")
    return "https://clevos-music.b-cdn.net"


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        fields[key.strip()] = value.strip().strip('"')
    return fields


def has_playlist(fields: dict[str, str], name: str) -> bool:
    raw = fields.get("playlists") or ""
    parts = [p.strip() for p in re.split(r"\s*\|\s*", raw) if p.strip()]
    if name in parts:
        return True
    return name in raw.split()


def collect(tag: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for meta in DATA.glob("*/meta.yaml"):
        fields = parse_meta(meta)
        if not has_playlist(fields, tag):
            continue
        if not fields.get("path"):
            continue
        fields["_id"] = meta.parent.name
        out.append(fields)
    return out


def order_rows(rows: list[dict[str, str]], keys: list[str]) -> list[dict[str, str]]:
    remaining = list(rows)
    ordered: list[dict[str, str]] = []
    for key in keys:
        key_l = key.lower().replace("_", " ")
        found = None
        for row in remaining:
            blob = (row.get("path") or "").lower().replace("_", " ")
            title = (row.get("title") or "").lower().replace("_", " ")
            if key.lower() in (row.get("path") or "") or key_l in blob or key_l in title:
                found = row
                break
        if found:
            ordered.append(found)
            remaining.remove(found)
    ordered.extend(remaining)
    return ordered


def write_album_m3u(path: Path, rows: list[dict[str, str]], bunny: str) -> None:
    lines = ["#EXTM3U", "#EXT-RANDOM"]
    for row in rows:
        title = row.get("title") or Path(row["path"]).name
        artist = row.get("artist") or ""
        label = f"{artist} — {title}" if artist else title
        rel = row["path"]
        url = bunny.rstrip("/") + "/" + quote(rel, safe="/")
        lines.append(f"#EXTINF:-1,{label}")
        lines.append(url)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def ensure_somafm_stub() -> None:
    PLAYLISTS.mkdir(parents=True, exist_ok=True)
    somafm = PLAYLISTS / "somafm.m3u"
    if somafm.is_file():
        return
    somafm.write_text(
        "\n".join(
            [
                "#EXTM3U",
                "#EXT-RANDOM",
                "#EXTINF:-1,Deep Space One",
                "https://ice2.somafm.com/deepspaceone-128-mp3",
                "#EXTINF:-1,Secret Agent",
                "https://ice2.somafm.com/secretagent-128-mp3",
                "#EXTINF:-1,Christmas Lounge",
                "https://ice2.somafm.com/christmas-128-mp3",
                "#EXTINF:-1,Illinois Street Lounge",
                "https://ice2.somafm.com/illstreet-128-mp3",
                "#EXTINF:-1,Groove Salad",
                "https://ice2.somafm.com/groovesalad-128-mp3",
                "#EXTINF:-1,Groove Salad 2",
                "https://ice2.somafm.com/groovesalad2-128-mp3",
                "#EXTINF:-1,Groove Salad Classic",
                "https://ice2.somafm.com/gsclassic-128-mp3",
                "#EXTINF:-1,Suburbs of Goa",
                "https://ice2.somafm.com/suburbsofgoa-128-mp3",
                "",
            ]
        ),
        encoding="utf-8",
    )


def write_lobby(bunny: str) -> None:
    PLAYLISTS.mkdir(parents=True, exist_ok=True)
    (PLAYLISTS / "lobby.m3u").write_text(
        "\n".join(
            [
                "#EXTM3U",
                "#EXT-RANDOM",
                '#EXTINF:-1 type="playlist",Public domain',
                f"{bunny.rstrip('/')}/playlists/public-domain.m3u",
                '#EXTINF:-1 type="playlist",Christmas',
                f"{bunny.rstrip('/')}/playlists/christmas.m3u",
                '#EXTINF:-1 type="playlist",SomaFM',
                f"{bunny.rstrip('/')}/playlists/somafm.m3u",
                "",
            ]
        ),
        encoding="utf-8",
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.parse_args()
    bunny = load_bunny_origin()
    ensure_somafm_stub()
    classical = order_rows(collect("Flashback Classical"), CLASSICAL_ORDER)
    write_album_m3u(PLAYLISTS / "public-domain.m3u", classical, bunny)
    write_lobby(bunny)
    print(f"classical={len(classical)} christmas=deferred-to-schedule bunny={bunny}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
