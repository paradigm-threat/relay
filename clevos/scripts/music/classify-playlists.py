#!/usr/bin/env python3
"""Look up YouTube categories for playlist videos and write playlist kinds.

A playlist is video when fewer than half of its successfully classified videos
are category Music. Failed lookups do not count. A playlist with fewer than
three successful lookups stays unknown.

  classify-playlists.py
  classify-playlists.py --limit 20
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import yt_category

SOURCES = [
    Path("/media/ari/HD/Music/ytm-metadata-export/library/sources/ari.asulin@gmail.com/takeout-20261203/playlists"),
    Path("/media/ari/HD/Music/ytm-metadata-export/library/sources/ktkinkel@gmail.com/robobrow-takeout-20261209/playlists"),
]
REPOS = [Path("/home/ari/dev/relay/clevos-music"), Path("/home/ari/dev/relay/clevos-vgm")]
NAS_LIST = Path("/tmp/nas-yt-files.txt")
REPORT = Path.home() / ".local/share/clevos/music/playlist-classify.json"


def playlist_ids() -> dict[str, list[str]]:
    found: dict[str, list[str]] = {}
    for root in SOURCES:
        listing = root / "playlists.csv"
        if not listing.is_file():
            continue
        titles: dict[str, str] = {}
        with listing.open(encoding="utf-8-sig", newline="") as handle:
            for row in csv.DictReader(handle):
                pid = (row.get("Playlist ID") or "").strip()
                title = (row.get("Playlist Title (Original)") or "").strip()
                if pid and title:
                    titles[title] = pid
        by_guess = {title.replace("'", "_"): title for title in titles}
        by_guess.update({title: title for title in titles})
        for path in sorted(root.glob("*-videos.csv")):
            guess = path.name[: -len("-videos.csv")]
            title = by_guess.get(guess) or by_guess.get(guess.replace("_", "'")) or guess.replace("_", "'")
            ids = found.setdefault(title, [])
            with path.open(encoding="utf-8-sig", newline="") as handle:
                for row in csv.DictReader(handle):
                    vid = (row.get("Video ID") or "").strip()
                    if vid and vid not in ids:
                        ids.append(vid)
    return found


def catalog_ids() -> set[str]:
    ids: set[str] = set()
    for repo in REPOS:
        data = repo / "data"
        if not data.is_dir():
            continue
        for meta in data.glob("*/meta.yaml"):
            yid = ""
            for line in meta.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.startswith("youtube_id:"):
                    yid = line.split(":", 1)[1].strip().strip('"')
                    break
            if yid:
                ids.add(yid)
            elif len(meta.parent.name) == 11:
                ids.add(meta.parent.name)
    return ids


def nas_ids() -> set[str]:
    import re
    ids: set[str] = set()
    if not NAS_LIST.is_file():
        return ids
    for line in NAS_LIST.read_text(encoding="utf-8", errors="replace").splitlines():
        match = re.search(r"\[([A-Za-z0-9_-]{11})\]\.[^.]+$", line.rsplit("/", 1)[-1])
        if match:
            ids.add(match.group(1))
    return ids


def refresh_nas_list() -> None:
    import subprocess
    proc = subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "ari@10.0.0.109",
         "find /share/CACHEDEV1_DATA/Public/Videos/Youtube -type f \\( -iname '*.webm' -o -iname '*.mkv' -o -iname '*.mp4' -o -iname '*.m4v' -o -iname '*.srt' \\)"],
        capture_output=True, text=True, timeout=60,
    )
    if proc.returncode == 0:
        NAS_LIST.write_text(proc.stdout, encoding="utf-8")


MUSIC_TITLE = __import__("re").compile(
    r"\b(ost|soundtrack|mixtape|lyric|theme|lullaby)\b| - .*(remix|mix)\b",
    __import__("re").I,
)
VIDEO_TITLE = __import__("re").compile(
    r"speed ?run|playthrough|walkthrough|longplay|gameplay",
    __import__("re").I,
)


def musicish(category: str, title: str) -> bool:
    """YouTube often files soundtrack uploads outside Music. Those stay music."""
    if yt_category.is_music(category):
        return True
    if VIDEO_TITLE.search(title or ""):
        return False
    if category == "Gaming" and MUSIC_TITLE.search(title or ""):
        return True
    if category in {"People & Blogs", "Entertainment", "Film & Animation", "Gaming"} and MUSIC_TITLE.search(title or ""):
        return True
    return False


def kind_for(ids: list[str], cache: dict) -> dict:
    music = video = unknown = 0
    for vid in ids:
        row = cache.get(vid) or {}
        cat = yt_category.category_of(vid, cache)
        if not cat:
            unknown += 1
        elif musicish(cat, row.get("title") or ""):
            music += 1
        else:
            video += 1
    known = music + video
    # A soundtrack playlist can be mostly miscategorized and still be music.
    music_titles = 0
    for vid in ids:
        title = (cache.get(vid) or {}).get("title") or ""
        if MUSIC_TITLE.search(title):
            music_titles += 1
    if known < 3:
        kind = "unknown"
    elif music_titles >= max(3, len(ids) // 3):
        kind = "music"
    elif music / known < 0.5:
        kind = "video"
    else:
        kind = "music"
    return {"kind": kind, "music": music, "video": video, "unknown": unknown, "count": len(ids)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--retry-unknown", action="store_true")
    args = ap.parse_args()

    refresh_nas_list()
    playlists = playlist_ids()
    wanted = set(catalog_ids()) | nas_ids()
    for ids in playlists.values():
        wanted.update(ids)
    cache = yt_category.load_cache()
    todo = []
    for vid in sorted(wanted):
        row = cache.get(vid) or {}
        if row.get("category") and not args.retry_unknown:
            continue
        if row.get("category") == "" and row.get("checked") and not args.retry_unknown:
            continue
        todo.append(vid)
    if args.limit:
        todo = todo[: args.limit]
    print(f"lookup {len(todo)} of {len(wanted)} ids, cached {len(cache)}", flush=True)

    done = 0
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {pool.submit(yt_category.lookup, vid): vid for vid in todo}
        for fut in as_completed(futures):
            vid = futures[fut]
            try:
                row = fut.result()
            except Exception as exc:  # keep the sweep going
                row = {"category": "", "title": "", "channel": "", "status": str(exc)[:160], "via": ""}
            row["checked"] = int(time.time())
            cache[vid] = row
            done += 1
            if done % 50 == 0 or done == len(todo):
                yt_category.save_cache(cache)
                print(f"  {done}/{len(todo)}", flush=True)

    yt_category.save_cache(cache)
    kinds = {title: kind_for(ids, cache) for title, ids in sorted(playlists.items())}
    yt_category.KINDS.parent.mkdir(parents=True, exist_ok=True)
    yt_category.KINDS.write_text(json.dumps(kinds, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    summary = {
        "ids": len(wanted),
        "classified": sum(1 for vid in wanted if yt_category.category_of(vid, cache)),
        "music": sum(1 for vid in wanted if yt_category.is_music(yt_category.category_of(vid, cache))),
        "video": sum(1 for vid in wanted if (cat := yt_category.category_of(vid, cache)) and not yt_category.is_music(cat)),
        "unknown": sum(1 for vid in wanted if not yt_category.category_of(vid, cache)),
        "playlists": {k: sum(1 for row in kinds.values() if row["kind"] == k) for k in ("music", "video", "unknown")},
    }
    REPORT.write_text(json.dumps({"summary": summary, "playlists": kinds}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2), flush=True)
    for title, row in kinds.items():
        if row["kind"] != "music":
            print(f"{row['kind']:8} {title} music={row['music']} video={row['video']} unknown={row['unknown']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
