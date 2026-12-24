#!/usr/bin/env python3
"""YouTube category lookup and the video-vs-music rule.

Category Music stays in the music catalogs, including fan uploads that have no
track tags. Any other known category is a video. A failed or private lookup is
unclassified and must not be moved on category alone.

  yt_category.py VIDEO_ID
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HOME = Path.home()
CACHE = HOME / ".local/share/clevos/music/yt-categories.json"
KINDS = HOME / ".local/share/clevos/music/playlist-kinds.json"
COOKIES = HOME / ".config/clevos/ytm-cookies.txt"
PLAYER = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false"


def normalize(raw) -> str:
    if isinstance(raw, list):
        raw = raw[0] if raw else ""
    text = str(raw or "").strip()
    if text in ("", "NA", "None", "none"):
        return ""
    if text.startswith("[") and text.endswith("]"):
        inner = text.strip("[]").strip().strip("'\"")
        return inner
    return text


def is_music(category: str) -> bool:
    return normalize(category) == "Music"


def load_cache(path: Path = CACHE) -> dict:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {}
    return data if isinstance(data, dict) else {}


def save_cache(cache: dict, path: Path = CACHE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(cache, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    tmp.replace(path)


def cookie_header(path: Path = COOKIES) -> str:
    if not path.is_file():
        return ""
    parts = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) >= 7 and "youtube.com" in cols[0]:
            parts.append(f"{cols[5]}={cols[6]}")
    return "; ".join(parts)


def innertube(video_id: str) -> dict:
    body = json.dumps({
        "context": {"client": {"clientName": "WEB", "clientVersion": "2.20241201.00.00", "hl": "en", "gl": "US"}},
        "videoId": video_id,
    }).encode()
    headers = {"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"}
    cookie = cookie_header()
    if cookie:
        headers["Cookie"] = cookie
    req = urllib.request.Request(PLAYER, data=body, headers=headers)
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = json.load(resp)
    micro = (data.get("microformat") or {}).get("playerMicroformatRenderer") or {}
    details = data.get("videoDetails") or {}
    status = (data.get("playabilityStatus") or {}).get("status") or ""
    return {
        "category": normalize(micro.get("category")),
        "title": details.get("title") or "",
        "channel": details.get("author") or "",
        "status": status,
        "via": "innertube",
    }


def ytdlp(video_id: str) -> dict:
    cmd = [
        "yt-dlp", "--skip-download", "--ignore-no-formats-error", "--no-warnings",
        "--print", "%(categories)s\t%(title)s\t%(channel)s",
        f"https://www.youtube.com/watch?v={video_id}",
    ]
    if COOKIES.is_file():
        cmd[1:1] = ["--cookies", str(COOKIES)]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
    line = (proc.stdout or "").strip().splitlines()
    if proc.returncode != 0 or not line:
        err = (proc.stderr or proc.stdout or "yt-dlp failed").strip().splitlines()
        return {"category": "", "title": "", "channel": "", "status": err[-1][:160] if err else "yt-dlp failed", "via": "yt-dlp"}
    cat, title, channel = (line[-1].split("\t") + ["", "", ""])[:3]
    return {"category": normalize(cat), "title": title, "channel": channel, "status": "OK", "via": "yt-dlp"}


def lookup(video_id: str) -> dict:
    row = {"category": "", "title": "", "channel": "", "status": "", "via": ""}
    try:
        row = innertube(video_id)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, KeyError) as exc:
        row["status"] = str(exc)[:160]
    if row.get("category"):
        return row
    try:
        fallback = ytdlp(video_id)
    except (subprocess.TimeoutExpired, OSError) as exc:
        fallback = {"category": "", "title": "", "channel": "", "status": str(exc)[:160], "via": "yt-dlp"}
    if fallback.get("category"):
        return fallback
    if not row.get("status"):
        row["status"] = fallback.get("status") or "no category"
    row["via"] = row.get("via") or fallback.get("via") or ""
    return row


def category_of(video_id: str, cache: dict | None = None) -> str:
    cache = load_cache() if cache is None else cache
    row = cache.get(video_id) or {}
    return normalize(row.get("category"))


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: yt_category.py VIDEO_ID", file=sys.stderr)
        return 2
    print(json.dumps(lookup(sys.argv[1]), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
