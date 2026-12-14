#!/usr/bin/env python3
"""Promote completed slskd downloads into the shared Music/Library tree.

Downloads land in Music/slskd-downloads (excluded from shares). This moves
completed album-queue items into:

  /media/ari/HD/Music/Library/<Artist>/<Album>/

…then triggers an slskd share rescan so they seed on Soulseek.

  slskd-promote-library.py --rescan-only   rescan shares (e.g. after editing slskd.yml)

Creds: ~/.config/clevos/slskd.env (SLSKD_API_KEY).
Queue: ~/.local/share/clevos/music/album-queue.json
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from audio_ext import fix_tree  # noqa: E402

MUSIC = Path("/media/ari/HD/Music")
DOWNLOADS = MUSIC / "slskd-downloads"
LIBRARY = MUSIC / "Library"
QUEUE = Path.home() / ".local/share/clevos/music/album-queue.json"
ENV_FILE = Path.home() / ".config/clevos/slskd.env"
API_BASE = os.environ.get("SLSKD_BASE", "http://127.0.0.1:5030").rstrip("/")
AUDIO_EXT = {".flac", ".mp3", ".m4a", ".ogg", ".wav", ".aiff", ".aif", ".wma", ".ape", ".wv"}


def load_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def safe_name(s: str, max_len: int = 120) -> str:
    s = re.sub(r'[\\/:*?"<>|]+', " - ", s or "").strip()
    s = re.sub(r"\s+", " ", s)
    return (s or "Unknown")[:max_len].rstrip(" .")


def primary_artist(artist: str) -> str:
    parts = [p.strip() for p in re.split(r",|&|/", artist or "") if p.strip()]
    return parts[0] if parts else (artist or "Unknown").strip()


def audio_count(path: Path) -> int:
    return sum(1 for p in path.rglob("*") if p.is_file() and p.suffix.lower() in AUDIO_EXT)


def promote(queue: dict[str, Any]) -> list[dict[str, Any]]:
    LIBRARY.mkdir(parents=True, exist_ok=True)
    moved: list[dict[str, Any]] = []
    for album in queue.get("albums", []):
        if album.get("status") != "completed":
            continue
        src = Path(album.get("download_dir") or "")
        if not src.is_dir() or not str(src).startswith(str(DOWNLOADS)):
            continue
        artist = primary_artist(album.get("artist") or "")
        title = album.get("album") or src.name
        dest = LIBRARY / safe_name(artist) / safe_name(title)
        if dest.exists() and album.get("kind") == "track":
            # A single track joins the album folder we already have.
            for f in [p for p in src.rglob("*") if p.is_file() and p.suffix.lower() in AUDIO_EXT]:
                if not (dest / f.name).exists():
                    shutil.move(str(f), str(dest / f.name))
            try:
                src.rmdir()  # only when nothing else was downloaded alongside it
            except OSError:
                pass
            album["download_dir"] = str(dest)
            album["library_path"] = str(dest)
            album.setdefault("history", []).append({"event": "promoted_to_library", "path": str(dest)})
            moved.append({"artist": artist, "album": title, "dest": str(dest), "audio": audio_count(dest)})
            continue
        if dest.exists():
            album["download_dir"] = str(dest)
            album["library_path"] = str(dest)
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dest))
        for old, new in fix_tree(dest):
            print(f"  ext {old.name} -> {new.name}")
        album["download_dir"] = str(dest)
        album["library_path"] = str(dest)
        album.setdefault("history", []).append(
            {"event": "promoted_to_library", "path": str(dest)}
        )
        moved.append(
            {
                "artist": artist,
                "album": title,
                "dest": str(dest),
                "audio": audio_count(dest),
            }
        )
    return moved


def rescan(api_key: str) -> dict[str, Any]:
    req = urllib.request.Request(
        API_BASE + "/api/v0/shares",
        data=b"{}",
        headers={
            "X-API-Key": api_key,
            "Accept": "application/json",
            "Content-Type": "application/json",
        },
        method="PUT",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        resp.read()
    shares: dict[str, Any] = {}
    # A full scan of the takeout library (~9k files) takes minutes on the HDD.
    seen_scanning = False
    for i in range(1200):
        req2 = urllib.request.Request(
            API_BASE + "/api/v0/application",
            headers={"X-API-Key": api_key, "Accept": "application/json"},
        )
        with urllib.request.urlopen(req2, timeout=60) as resp:
            app = json.loads(resp.read().decode())
        shares = app.get("shares") or {}
        seen_scanning = seen_scanning or bool(shares.get("scanning"))
        # The scan starts a moment after the PUT; "ready" before that is the old cache.
        if shares.get("ready") and not shares.get("scanning") and (seen_scanning or i >= 20):
            stats = (app.get("user") or {}).get("statistics") or {}
            return {"shares": shares, "stats": stats}
        time.sleep(0.5)
    return {"shares": shares, "stats": {}}


def main() -> int:
    env = load_env(ENV_FILE)
    api_key = env.get("SLSKD_API_KEY") or os.environ.get("SLSKD_API_KEY")
    if not api_key:
        print("missing SLSKD_API_KEY in", ENV_FILE, file=sys.stderr)
        return 2
    if "--rescan-only" in sys.argv[1:]:
        return report_rescan(api_key)
    if not QUEUE.is_file():
        print("missing queue", QUEUE, file=sys.stderr)
        return 2
    queue = json.loads(QUEUE.read_text(encoding="utf-8"))
    moved = promote(queue)
    QUEUE.write_text(json.dumps(queue, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"promoted {len(moved)} album(s) → {LIBRARY}")
    for m in moved:
        print(f"  + {m['artist']} — {m['album']} ({m['audio']} audio)")
    enqueue_promoted(moved)
    return report_rescan(api_key)


def enqueue_promoted(moved: list[dict[str, Any]]) -> None:
    """Queue new library files for the shared analysis pass (id is resolved once browse knows the path)."""
    import analyze_queue

    hd = Path("/media/ari/HD")
    n = 0
    for item in moved:
        dest = Path(item["dest"])
        if not dest.is_dir():
            continue
        for f in dest.rglob("*"):
            if f.is_file() and f.suffix.lower() in AUDIO_EXT:
                try:
                    rel = f.relative_to(hd).as_posix()
                except ValueError:
                    continue
                analyze_queue.enqueue_path(rel)
                n += 1
    if n:
        analyze_queue.kick_pending()
        print(f"queued {n} file(s) for analysis")


def report_rescan(api_key: str) -> int:
    try:
        out = rescan(api_key)
    except urllib.error.URLError as e:
        print("rescan failed:", e, file=sys.stderr)
        return 1
    s = out.get("shares") or {}
    print(
        f"share scan ready dirs={s.get('directories')} files={s.get('files')} "
        f"stats={out.get('stats')}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
