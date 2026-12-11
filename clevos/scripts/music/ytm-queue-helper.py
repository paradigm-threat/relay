#!/usr/bin/env python3
"""Slow, automatic YouTube Music download queue (cookies from the YTM Metadata Export extension).

The queue is driven from here, not from the extension: ~/.config/clevos/ytm-queue.json
(hot-reloaded) lists priority playlists, and the helper seeds itself with every
YouTube-only catalog track in them, downloading strictly in playlist priority order.
The Chrome extension only has to keep the signed-in cookie jar fresh (and can add
extra tracks/pages ad hoc). One track at a time with yt-dlp (cookies + node JS
runtime), random gap between downloads, daily cap, exponential backoff on bot checks.

  ytm-queue-helper.py [serve] [--port 5041]       run the helper (systemd: clevos-ytm-queue)
  ytm-queue-helper.py status                      queue counts, next up, backoff
  ytm-queue-helper.py pause | resume | seed       control the running helper
  ytm-queue-helper.py priority Thumbs Casual      set priority playlists (re-seeds)
  ytm-queue-helper.py set daily_cap=80 quiet_hours=2-7 min_gap=90 max_gap=240 upload_bunny=false

Files land in /media/ari/HD/Music/YouTube/<Artist>/<Album>/<Title> [id].mp3
(excluded from Soulseek). Each download becomes `availability: local`,
`source: youtube` on data/<videoId>/meta.yaml; once an hour, if anything new
arrived, the browse index is rebuilt, audio + catalog go to Bunny and the NAS
DLNA index is refreshed.

Auth: every request needs `X-Clevos-Token` (YTM_HELPER_TOKEN in
~/.config/clevos/ytm-helper.env, generated on first run). Browser requests must
come from chrome-extension://… (exactly YTM_EXTENSION_ORIGIN when set); requests
without an Origin header (this CLI, curl) are allowed with the token.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import random
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import traceback
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from proc_watchdog import duration_cap, run_watched

HOME = Path.home()
HERE = Path(__file__).resolve().parent
REPO = Path("/home/ari/dev/relay/clevos-music")
DATA = REPO / "data"
HD = Path("/media/ari/HD")
OUT_ROOT = HD / "Music/Library"
UNKNOWN_ARTIST = "_Unknown Artist"
UNKNOWN_ALBUM = "_Unknown Album"
ENV_FILE = HOME / ".config/clevos/ytm-helper.env"
COOKIES = HOME / ".config/clevos/ytm-cookies.txt"
CONFIG = HOME / ".config/clevos/ytm-queue.json"
BROWSE = REPO / "catalog/browse.jsonl"
STATE_FILE = HOME / ".local/share/clevos/music/ytm-dl-queue.json"
LOG = HOME / ".local/share/clevos/music/ytm-queue.log"
UPLOADS_FILE = HOME / ".local/share/clevos/music/ytm-uploads.json"
OEMBED_FILE = HOME / ".local/share/clevos/music/ytm-oembed.json"
LOCAL_ROOTS = [HD / "Music", HD / "OCRemix"]
LOCAL_SKIP_DIRS = {"slskd-incomplete", "ytm-metadata-export"}
AUDIO_EXT = {".mp3", ".flac", ".m4a", ".ogg", ".opus", ".wav", ".aac", ".wma", ".aiff"}
OCR_RE = re.compile(r"\bOC ?ReMix\b|\bOCR\d{5}\b|ocremix\.org|OverClocked ReMix", re.I)
VERSION = "1.5.1"
PUBLISH_MAX_SECS = 7200
DEFAULT_PORT = 5041
DEFAULT_CONFIG: dict[str, Any] = {
    "priority_playlists": ["Thumbs", "Casual"],
    "auto_seed": True,
    "daily_cap": 120,
    "min_gap": 90,
    "max_gap": 240,
    "quiet_hours": "",
    "upload_bunny": True,
}

UPLOAD_TYPE = "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK"
# YouTube's channel for songs a user uploaded to YT Music; the real artist only exists in the
# user's Uploads library, which the extension sends to POST /uploads.
UPLOADS_CHANNEL = "music library uploads"
SIGNED_IN_COOKIES = {"SAPISID", "__Secure-3PAPISID", "LOGIN_INFO"}
PLAYABLE = ("local", "bunny", "mirror")
# yt-dlp errors that mean "YouTube is pushing back on us", not "this track is gone".
BLOCKED_RE = re.compile(r"sign in to confirm|not a bot|http error 429|too many requests|http error 403", re.I)
ORDER = [
    "title", "artist", "album", "duration_ms", "content_kind", "availability", "shelf", "source",
    "path", "origin", "content_sha256", "ipfs", "youtube_id", "ocr_id", "playlists", "account_labels",
]


def load_fetch_module():
    spec = importlib.util.spec_from_file_location("yt_public_fetch", HERE / "yt-public-fetch.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def log(msg: str) -> None:
    line = f"{datetime.now().isoformat(timespec='seconds')} {msg}"
    print(line, flush=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def load_env() -> dict[str, str]:
    env: dict[str, str] = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip()
    if not env.get("YTM_HELPER_TOKEN"):
        env["YTM_HELPER_TOKEN"] = secrets.token_urlsafe(32)
        ENV_FILE.parent.mkdir(parents=True, exist_ok=True)
        with ENV_FILE.open("a", encoding="utf-8") as handle:
            handle.write("# Paste YTM_HELPER_TOKEN into the extension popup. chmod 600. Do not commit.\n")
            handle.write(f"YTM_HELPER_TOKEN={env['YTM_HELPER_TOKEN']}\n")
        log(f"generated helper token in {ENV_FILE}")
    ENV_FILE.chmod(0o600)
    return env


def load_config() -> dict[str, Any]:
    cfg = dict(DEFAULT_CONFIG)
    if CONFIG.exists():
        cfg.update(json.loads(CONFIG.read_text(encoding="utf-8")))
    else:
        save_config(cfg)
    return cfg


def save_config(cfg: dict[str, Any]) -> None:
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    tmp.replace(CONFIG)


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


def write_meta(path: Path, fields: dict[str, Any]) -> None:
    keys = [k for k in ORDER if k in fields] + [k for k in fields if k not in ORDER]
    lines = []
    for k in keys:
        v = fields[k]
        if k == "duration_ms":
            lines.append(f"{k}: {int(v or 0)}")
        else:
            lines.append(f'{k}: "' + str(v).replace("\\", "\\\\").replace('"', '\\"') + '"')
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def split_list(v: str) -> list[str]:
    return [p.strip() for p in (v or "").split("|") if p.strip()]


def is_uploads_channel(artist: str | None) -> bool:
    return (artist or "").strip().lower() == UPLOADS_CHANNEL


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def catalog_playable(video_id: str) -> bool:
    meta = DATA / video_id / "meta.yaml"
    return meta.exists() and read_meta(meta).get("availability") in PLAYABLE


def is_ocremix(*texts: str) -> bool:
    return any(OCR_RE.search(t or "") for t in texts)


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower().replace("_", " ")
    text = re.sub(r"\[[\w-]{11}\]", " ", text)
    text = re.sub(r"[(\[](official|lyrics?|audio|video|hd|hq|visuali[sz]er|remaster)[^)\]]*[)\]]", " ", text)
    return " ".join(re.findall(r"\w+", text))


def oembed(video_id: str) -> dict[str, str]:
    """Public title/channel for a video id (no cookies, cached); {} when YouTube won't say."""
    cache = json.loads(OEMBED_FILE.read_text(encoding="utf-8")) if OEMBED_FILE.exists() else {}
    if video_id in cache:
        return cache[video_id]
    url = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(
        f"https://www.youtube.com/watch?v={video_id}", safe="")
    try:
        with urllib.request.urlopen(url, timeout=15) as res:
            data = json.loads(res.read())
        row = {"title": data.get("title", ""), "author": data.get("author_name", "")}
    except urllib.error.HTTPError as exc:
        row = {} if exc.code >= 500 else {"title": "", "author": "", "http": exc.code}
    except (OSError, ValueError):
        return {}
    if row:
        cache[video_id] = row
        OEMBED_FILE.write_text(json.dumps(cache), encoding="utf-8")
    return row


class LocalIndex:
    """Normalized titles of everything we already have: files on the HD plus playable catalog rows."""

    def __init__(self):
        self.titles: dict[str, list[tuple[str, str]]] = {}  # title -> [(context, label)]
        self.built = 0.0

    def add(self, title: str, context: str, label: str) -> None:
        t = norm(title)
        if len(t) >= 3:
            self.titles.setdefault(t, []).append((norm(context), label))

    def build(self) -> None:
        self.titles = {}
        for root in LOCAL_ROOTS:
            for dirpath, dirnames, files in os.walk(root):
                dirnames[:] = [d for d in dirnames if d not in LOCAL_SKIP_DIRS]
                rel = os.path.relpath(dirpath, HD)
                for name in files:
                    stem, ext = os.path.splitext(name)
                    if ext.lower() not in AUDIO_EXT:
                        continue
                    label = f"{rel}/{name}"
                    stem = re.sub(r"^\d{1,3}(?:[-.]\d{1,2})?[\s.\-_]+", "", stem)
                    self.add(stem, label, label)
                    if " - " in stem:
                        self.add(stem.rsplit(" - ", 1)[1], label, label)
        for meta in DATA.glob("*/meta.yaml"):
            try:
                m = read_meta(meta)
            except (OSError, UnicodeDecodeError):
                continue
            if m.get("availability") in PLAYABLE and m.get("title"):
                self.add(m["title"], f"{m.get('artist', '')} {m.get('album', '')}",
                         f"catalog {meta.parent.name} ({m['availability']})")
        self.built = time.time()
        log(f"local index: {len(self.titles)} titles")

    def match(self, item: dict, ignore: str = "") -> str | None:
        """Where we already have this track, or None. `ignore` (a video id) drops hits on its own file."""
        title, artist = item.get("title") or "", item.get("artist") or ""
        if is_ocremix(title, item.get("album") or "", artist):
            return "OC ReMix (never downloaded; the OCR archive/mirrors have it)"
        hits = [h for h in self.titles.get(norm(title), []) if not (ignore and ignore in h[1])]
        if not hits:
            return None
        a = norm(artist.split(",")[0].split(";")[0])
        if a and not is_uploads_channel(artist):
            hits = [h for h in hits if f" {a} " in f" {h[0]} "]
        elif len(norm(title)) < 10:  # artist unknown: only trust distinctive titles
            return None
        return hits[0][1] if hits else None


def write_cookie_jar(cookies: list[dict]) -> int:
    lines = ["# Netscape HTTP Cookie File", "# Written by ytm-queue-helper from the signed-in Chrome session."]
    n = 0
    for c in cookies:
        domain = c.get("domain") or ""
        if not domain or not c.get("name"):
            continue
        sub = "TRUE" if domain.startswith(".") else "FALSE"
        secure = "TRUE" if c.get("secure") else "FALSE"
        expires = int(c.get("expirationDate") or 0)
        lines.append("\t".join([domain, sub, c.get("path") or "/", secure, str(expires), c["name"], c.get("value", "")]))
        n += 1
    tmp = COOKIES.with_suffix(".tmp")
    tmp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    tmp.chmod(0o600)
    tmp.replace(COOKIES)
    return n


class Queue:
    def __init__(self):
        self.lock = threading.Lock()
        self.wake = threading.Event()
        self.local = LocalIndex()
        self.current: dict | None = None
        self.current_since = 0.0
        self.busy: tuple[str, float] | None = None  # (what, since) for long non-download work
        self.heartbeat = time.time()
        self.cfg = load_config()
        self.cfg_mtime = CONFIG.stat().st_mtime
        self.state: dict[str, Any] = {
            "items": [], "paused": False, "backoff_until": 0, "strikes": 0, "backoff_reason": "",
            "day": "", "done_today": 0, "next_at": 0, "pending_publish": False, "last_publish": 0,
            "seed_day": "",
        }
        if STATE_FILE.exists():
            self.state.update(json.loads(STATE_FILE.read_text(encoding="utf-8")))
        for item in self.state["items"]:
            if item["status"] == "downloading":
                item["status"] = "queued"
        self.uploads: dict[str, dict[str, str]] = (
            json.loads(UPLOADS_FILE.read_text(encoding="utf-8")) if UPLOADS_FILE.exists() else {}
        )
        self.fetch = load_fetch_module()

    def save(self) -> None:
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.state, indent=1, ensure_ascii=False), encoding="utf-8")
        tmp.replace(STATE_FILE)

    # ---- config / priority ----
    def reload_config(self, force: bool = False) -> None:
        mtime = CONFIG.stat().st_mtime if CONFIG.exists() else 0
        changed = force or mtime != self.cfg_mtime
        if changed:
            old = self.cfg.get("priority_playlists")
            self.cfg = load_config()
            self.cfg_mtime = CONFIG.stat().st_mtime
            log(f"config loaded: priority={self.cfg['priority_playlists']} cap={self.cfg['daily_cap']}/day "
                f"gap={self.cfg['min_gap']}-{self.cfg['max_gap']}s quiet={self.cfg['quiet_hours'] or '-'}")
            if old != self.cfg.get("priority_playlists"):
                self.state["seed_day"] = ""
        if self.cfg.get("auto_seed") and self.state.get("seed_day") != date.today().isoformat():
            self.seed()

    def seed(self) -> dict[str, int]:
        """Queue every YouTube-only catalog track that is in a priority playlist."""
        prio = set(self.cfg.get("priority_playlists") or [])
        tracks = []
        if prio and BROWSE.exists():
            with BROWSE.open(encoding="utf-8") as handle:
                for line in handle:
                    row = json.loads(line)
                    vid = row.get("youtube_id") or ""
                    pls = row.get("playlists") or []
                    if row.get("availability") != "youtube" or not vid or not prio.intersection(pls):
                        continue
                    tracks.append({
                        "videoId": vid,
                        "title": "" if row.get("title") == vid else row.get("title") or "",
                        "artist": row.get("artist") or "",
                        "album": row.get("album") or "",
                        "duration_ms": row.get("duration_ms") or 0,
                        "playlists": pls,
                    })
        counts = self.enqueue(tracks, quiet=True)
        self.state["seed_day"] = date.today().isoformat()
        with self.lock:
            self.save()
        log(f"seeded from catalog ({len(tracks)} youtube-only in {sorted(prio)}): {counts}")
        return counts

    def rank(self, item: dict) -> int:
        prio = self.cfg.get("priority_playlists") or []
        ranks = [prio.index(p) for p in item["playlists"] if p in prio]
        return min(ranks) if ranks else len(prio)

    def next_item(self) -> dict | None:
        queued = [i for i in self.state["items"] if i["status"] == "queued"]
        return min(queued, key=lambda i: (self.rank(i), i["added_at"]), default=None)

    # ---- API ----
    def enqueue(self, tracks: list[dict], quiet: bool = False) -> dict[str, int]:
        counts = {"queued": 0, "skipped_upload": 0, "skipped_playable": 0, "already_queued": 0}
        with self.lock:
            index = {i["videoId"]: i for i in self.state["items"]}
            for t in tracks:
                vid = (t.get("videoId") or "").strip()
                if not re.fullmatch(r"[\w-]{11}", vid):
                    continue
                playlists = [p for p in (t.get("playlists") or [t.get("playlist")]) if p]
                if vid in index:
                    item = index[vid]
                    item["playlists"] = list(dict.fromkeys(item["playlists"] + playlists))
                    if item["status"] == "failed" and t.get("retry"):
                        item["status"] = "queued"
                    counts["already_queued"] += 1
                    continue
                if t.get("videoType") == UPLOAD_TYPE:
                    counts["skipped_upload"] += 1
                    continue
                if catalog_playable(vid):
                    counts["skipped_playable"] += 1
                    continue
                if self.local.match(t):
                    counts["skipped_local"] = counts.get("skipped_local", 0) + 1
                    continue
                item = {
                    "videoId": vid,
                    "title": t.get("title") or "",
                    "artist": t.get("artist") or "",
                    "album": t.get("album") or "",
                    "duration_ms": int(t.get("duration_ms") or 0),
                    "playlists": playlists,
                    "status": "queued",
                    "attempts": 0,
                    "added_at": int(time.time()),
                }
                self.state["items"].append(item)
                index[vid] = item
                counts["queued"] += 1
            self.save()
        if not quiet:
            log(f"enqueue {counts}")
        self.wake.set()
        return counts

    def apply_uploads(self, tracks: list[dict]) -> dict[str, int]:
        """Remember the real artist/album of the user's uploads; fix queued and downloaded ones."""
        counts = {"received": 0, "with_artist": 0, "updated_queued": 0, "fixed_done": 0, "fix_failed": 0}
        with self.lock:
            for t in tracks:
                vid = (t.get("videoId") or "").strip()
                if not re.fullmatch(r"[\w-]{11}", vid):
                    continue
                counts["received"] += 1
                artist = (t.get("artist") or "").strip()
                if not artist or is_uploads_channel(artist):
                    continue
                counts["with_artist"] += 1
                self.uploads[vid] = {
                    "title": (t.get("title") or "").strip(),
                    "artist": artist,
                    "album": (t.get("album") or "").strip(),
                }
            UPLOADS_FILE.parent.mkdir(parents=True, exist_ok=True)
            tmp = UPLOADS_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.uploads, indent=1, ensure_ascii=False), encoding="utf-8")
            tmp.replace(UPLOADS_FILE)
            for item in self.state["items"]:
                up = self.uploads.get(item["videoId"])
                if not up:
                    continue
                if item["status"] == "queued":
                    if self.fill_from_uploads(item):
                        counts["updated_queued"] += 1
                elif item["status"] == "done":
                    try:
                        if self.refile(item, up):
                            counts["fixed_done"] += 1
                    except OSError as exc:
                        counts["fix_failed"] += 1
                        log(f"refile {item['videoId']} failed: {exc}")
            if counts["fixed_done"]:
                self.state["pending_publish"] = True
            self.save()
        log(f"uploads {counts}")
        return counts

    def skip_local(self) -> int:
        """Drop queued items we already have (by title; untitled ones are checked right before download)."""
        n = 0
        with self.lock:
            for item in self.state["items"]:
                if item["status"] != "queued":
                    continue
                self.fill_from_uploads(item)
                have = self.local.match(item) if item["title"] else None
                if have:
                    item["status"], item["reason"] = "skipped", f"have it: {have}"[:300]
                    n += 1
            if n:
                self.save()
        if n:
            log(f"skipped {n} queued tracks we already have")
        return n

    def fill_from_uploads(self, item: dict) -> bool:
        up = self.uploads.get(item["videoId"])
        if not up or (item["artist"] and not is_uploads_channel(item["artist"])):
            return False
        item["artist"] = up["artist"]
        item["album"] = up["album"] or item["album"]
        item["title"] = up["title"] or item["title"]
        return True

    def refile(self, item: dict, up: dict[str, str]) -> bool:
        """Move a download filed under "Music Library Uploads" to Artist/Album, retag, relink."""
        meta_path = DATA / item["videoId"] / "meta.yaml"
        fields: dict[str, Any] = read_meta(meta_path) if meta_path.exists() else {}
        if not is_uploads_channel(fields.get("artist")) or not fields.get("path"):
            return False
        old = HD / fields["path"]
        if not old.is_file():
            return False
        title = up["title"] or fields.get("title") or item["title"]
        first_artist = up["artist"].split(",")[0].split(";")[0].strip()
        slug = self.fetch.slug_path
        new = OUT_ROOT / slug(first_artist) / slug(up["album"] or UNKNOWN_ALBUM) / (
            f"{slug(title)[:180]} [{item['videoId']}]{old.suffix}"
        )
        new.parent.mkdir(parents=True, exist_ok=True)
        if new != old:
            shutil.move(str(old), str(new))
            for parent in (old.parent, old.parent.parent):
                try:
                    parent.rmdir()  # only succeeds once the placeholder folders are empty
                except OSError:
                    break
        try:
            import mutagen

            audio = mutagen.File(new, easy=True)
            if audio is not None:
                if audio.tags is None:
                    audio.add_tags()
                audio["title"], audio["artist"] = title, up["artist"]
                if up["album"]:
                    audio["album"] = up["album"]
                audio.save()
        except Exception as exc:  # tags are a nicety; the catalog row is what matters
            log(f"retag {item['videoId']}: {exc}")
        fields.update({
            "title": title,
            "artist": up["artist"],
            "album": up["album"] or fields.get("album", ""),
            "path": str(new.relative_to(HD)),
            "content_sha256": sha256_file(new),
        })
        write_meta(meta_path, fields)
        item.update({"title": title, "artist": up["artist"], "album": fields["album"], "path": str(new)})
        log(f"refiled {item['videoId']} -> {new}")
        return True

    def activity(self, queued: int, done_today: int) -> dict[str, Any]:
        """One user-facing state: ok (working/waiting as planned), wait (deliberately idle), bad (stuck)."""
        st, now = self.state, time.time()
        if self.current:
            secs = now - self.current_since
            title = f"{self.current['artist'] or '?'} - {self.current['title'] or self.current['videoId']}"
            if secs > self.download_cap(self.current) + 120:  # the download watchdog should have fired
                return {"code": "stalled", "level": "bad", "label": "Stalled",
                        "detail": f"download of {title} running {int(secs // 60)} min; restart clevos-ytm-queue"}
            return {"code": "downloading", "level": "ok", "label": "Downloading", "detail": title,
                    "since": int(self.current_since)}
        if self.busy:
            what, since = self.busy
            if now - since < PUBLISH_MAX_SECS + 120:
                return {"code": "busy", "level": "ok", "label": "Working", "detail": what, "since": int(since)}
            return {"code": "stalled", "level": "bad", "label": "Stalled",
                    "detail": f"{what} running {int((now - since) // 60)} min; restart clevos-ytm-queue"}
        if now - self.heartbeat > 180:
            return {"code": "stalled", "level": "bad", "label": "Stalled",
                    "detail": f"worker silent for {int((now - self.heartbeat) // 60)} min; restart clevos-ytm-queue"}
        if st["paused"]:
            if st["strikes"] >= 3:
                return {"code": "paused", "level": "bad", "label": "Paused by bot checks",
                        "detail": f"{st['backoff_reason'][:120]} — press Resume after re-saving cookies"}
            return {"code": "paused", "level": "wait", "label": "Paused", "detail": "press Resume"}
        if not COOKIES.exists():
            return {"code": "no_cookies", "level": "bad", "label": "No cookies", "detail": "save the token in the extension"}
        if st["backoff_until"] > now:
            return {"code": "backoff", "level": "bad", "label": "Backing off",
                    "detail": f"strike {st['strikes']}: {st['backoff_reason'][:120]}", "until": int(st["backoff_until"])}
        if not queued:
            return {"code": "empty", "level": "ok", "label": "All caught up", "detail": "nothing queued"}
        if done_today >= self.cfg["daily_cap"]:
            tomorrow = datetime.combine(date.today(), datetime.min.time()).timestamp() + 86400
            return {"code": "cap", "level": "wait", "label": "Daily cap reached",
                    "detail": f"{done_today}/{self.cfg['daily_cap']} today", "until": int(tomorrow)}
        if self.cfg["quiet_hours"]:
            start, end = (int(x) for x in self.cfg["quiet_hours"].split("-"))
            hour = datetime.now().hour
            if (start <= hour < end) if start < end else (hour >= start or hour < end):
                return {"code": "quiet", "level": "wait", "label": "Quiet hours", "detail": self.cfg["quiet_hours"]}
        if st["next_at"] > now:
            return {"code": "waiting", "level": "ok", "label": "Working", "detail": "next download",
                    "until": int(st["next_at"])}
        return {"code": "ready", "level": "ok", "label": "Working", "detail": "starting next download"}

    def status(self) -> dict[str, Any]:
        with self.lock:
            st = self.state
            by = {}
            for i in st["items"]:
                by[i["status"]] = by.get(i["status"], 0) + 1
            recent = sorted((i for i in st["items"] if i.get("done_at")), key=lambda i: i["done_at"])[-10:]
            prio = self.cfg.get("priority_playlists") or []
            by_playlist = {p: {"queued": 0, "done": 0} for p in prio}
            for i in st["items"]:
                for p in set(i["playlists"]) & set(prio):
                    if i["status"] in ("queued", "done"):
                        by_playlist[p][i["status"]] += 1
            queued = sorted((i for i in st["items"] if i["status"] == "queued"),
                            key=lambda i: (self.rank(i), i["added_at"]))[:5]
            done_today = st["done_today"] if st["day"] == date.today().isoformat() else 0
            finished = [i for i in st["items"] if i.get("done_at")]
            last_done = max((i for i in finished if i["status"] == "done"), key=lambda i: i["done_at"], default=None)
            last_fail = max((i for i in finished if i["status"] == "failed"), key=lambda i: i["done_at"], default=None)
            return {
                "version": VERSION,
                "activity": self.activity(by.get("queued", 0), done_today),
                "last_done": last_done and {k: last_done.get(k) for k in ("title", "artist", "done_at")},
                "last_fail": last_fail and {k: last_fail.get(k) for k in ("videoId", "title", "artist", "done_at", "reason")},
                "counts": by,
                "priority": prio,
                "by_playlist": by_playlist,
                "next_up": [{k: i.get(k) for k in ("videoId", "title", "artist")} for i in queued],
                "config": self.cfg,
                "paused": st["paused"],
                "backoff_until": st["backoff_until"],
                "backoff_reason": st["backoff_reason"],
                "strikes": st["strikes"],
                "done_today": done_today,
                "daily_cap": self.cfg["daily_cap"],
                "next_at": st["next_at"],
                "cookies_at": int(COOKIES.stat().st_mtime) if COOKIES.exists() else 0,
                "pending_publish": st["pending_publish"],
                "uploads_known": len(self.uploads),
                "recent": [
                    {k: i.get(k) for k in ("videoId", "title", "artist", "status", "reason")} for i in recent
                ],
            }

    def set_paused(self, paused: bool) -> None:
        with self.lock:
            self.state["paused"] = paused
            if not paused:
                self.state["strikes"] = 0
                self.state["backoff_until"] = 0
                self.state["backoff_reason"] = ""
            self.save()
        log("paused" if paused else "resumed")
        self.wake.set()

    # ---- worker ----
    def _blocked_until(self) -> float:
        st = self.state
        now = time.time()
        if st["paused"]:
            return now + 30
        if not COOKIES.exists():  # anonymous requests just earn "not a bot" strikes
            return now + 60
        if st["backoff_until"] > now:
            return st["backoff_until"]
        if st["day"] != date.today().isoformat():
            st["day"], st["done_today"] = date.today().isoformat(), 0
        if st["done_today"] >= self.cfg["daily_cap"]:
            tomorrow = datetime.combine(date.today(), datetime.min.time()).timestamp() + 86400
            return tomorrow + random.uniform(0, 1800)
        if self.cfg["quiet_hours"]:
            start, end = (int(x) for x in self.cfg["quiet_hours"].split("-"))
            hour = datetime.now().hour
            if (start <= hour < end) if start < end else (hour >= start or hour < end):
                return now + 600
        return max(st["next_at"], now)

    def download_cap(self, item: dict) -> float:
        return duration_cap((item.get("duration_ms") or 0) / 1000)

    def run(self) -> None:
        """Worker loop; an unexpected error fails the current track instead of killing the thread."""
        while True:
            try:
                self._run()
            except Exception as exc:
                log(f"worker error: {exc!r}\n{traceback.format_exc().rstrip()}")
                with self.lock:
                    item, self.current, self.busy = self.current, None, None
                    if item is not None:
                        item["status"], item["reason"] = "failed", f"helper error: {exc!r}"[:300]
                        item["done_at"] = int(time.time())
                        log(f"failed {item['videoId']}: helper error")
                    self.state["next_at"] = time.time() + self.cfg["min_gap"]
                    self.save()
                time.sleep(5)

    def _run(self) -> None:
        fetch = self.fetch
        node = shutil.which("node") or str(HOME / ".nvm/versions/node/v24.11.1/bin/node")
        js_runtime = f"node:{node}" if Path(node).exists() else None
        while True:
            self.heartbeat = time.time()
            try:
                self.reload_config()
            except (OSError, ValueError) as exc:
                log(f"config error, keeping previous settings: {exc}")
                self.cfg_mtime = CONFIG.stat().st_mtime if CONFIG.exists() else 0
            self.maybe_publish()
            if time.time() - self.local.built > 3600:
                self.busy = ("indexing local library", time.time())
                try:
                    self.local.build()
                    self.skip_local()
                finally:
                    self.busy, self.heartbeat = None, time.time()
            with self.lock:
                wait = self._blocked_until() - time.time()
                item = self.next_item()
            if wait > 0 or item is None:
                self.wake.wait(timeout=min(max(wait, 5), 60) if item else 60)
                self.wake.clear()
                continue
            with self.lock:
                self.fill_from_uploads(item)
            probe = dict(item)
            if not item["title"]:
                info = oembed(item["videoId"])
                time.sleep(1)
                item["title"] = probe["title"] = info.get("title", "")
                probe["artist"] = item["artist"] or info.get("author", "").removesuffix(" - Topic")
            have = "already playable in the catalog" if catalog_playable(item["videoId"]) else self.local.match(probe)
            if have:
                with self.lock:
                    item["status"], item["reason"] = "skipped", f"have it: {have}"[:300]
                    self.save()
                log(f"skip {item['videoId']} {item['title'] or '?'}: {have}")
                continue
            with self.lock:
                item["status"] = "downloading"
                item["attempts"] += 1
                self.save()
                self.current, self.current_since = item, time.time()
            known = bool(item["artist"] and item["title"])
            if known:
                artist = item["artist"].split(",")[0].split(";")[0].strip()
                dest = OUT_ROOT / fetch.slug_path(artist) / fetch.slug_path(item["album"] or UNKNOWN_ALBUM)
            else:  # catalog stub: let YouTube's own tags pick the folders and name
                dest = OUT_ROOT
            log(f"download {item['videoId']} {item['artist'] or '?'} - {item['title'] or '?'}")
            res = fetch.yt_download(
                item["videoId"], dest,
                cookies_file=COOKIES if COOKIES.exists() else None,
                js_runtime=js_runtime,
                stem=item["title"] if known else None,
                subdir=None if known else f"%(artist,creator,uploader|{UNKNOWN_ARTIST})s/%(album|{UNKNOWN_ALBUM})s",
                max_secs=self.download_cap(item),
            )
            info = res.get("info") or {}
            for key in ("title", "artist", "album"):
                if not item[key] and info.get(key):
                    item[key] = info[key]
            if not item["duration_ms"] and info.get("duration"):
                item["duration_ms"] = int(float(info["duration"]) * 1000)
            with self.lock:
                self.current = None
                self.heartbeat = time.time()
                st = self.state
                have = None
                if res.get("ok") and Path(res.get("path", "")).is_file():
                    have = self.local.match(
                        {"title": info.get("title") or item["title"], "artist": info.get("artist") or item["artist"],
                         "album": info.get("album") or item["album"]},
                        ignore=item["videoId"],
                    )
                if have:
                    Path(res["path"]).unlink()
                    item["status"], item["reason"] = "skipped", f"have it: {have}"[:300]
                    log(f"discarded {item['videoId']} {item['title']}: {have}")
                elif res.get("ok") and Path(res.get("path", "")).is_file():
                    self.link(item, Path(res["path"]))
                    item["status"], item["path"] = "done", res["path"]
                    item["done_at"] = int(time.time())
                    st["done_today"] += 1
                    st["strikes"] = 0
                    st["pending_publish"] = True
                    log(f"done {item['videoId']} -> {res['path']}")
                else:
                    reason = res.get("reason") or "download failed"
                    item["reason"] = reason
                    if BLOCKED_RE.search(reason):
                        item["status"] = "queued"
                        st["strikes"] += 1
                        delay = min(3600 * 2 ** (st["strikes"] - 1), 86400)
                        st["backoff_until"] = time.time() + delay
                        st["backoff_reason"] = reason[:200]
                        if st["strikes"] >= 3:
                            st["paused"] = True
                        log(f"blocked ({reason[:120]}); strike {st['strikes']}, backoff {delay // 3600}h"
                            + (", paused until resume" if st["paused"] else ""))
                    else:
                        item["status"] = "failed"
                        item["done_at"] = int(time.time())
                        log(f"failed {item['videoId']}: {reason[:160]}")
                st["next_at"] = time.time() + random.uniform(self.cfg["min_gap"], self.cfg["max_gap"])
                self.save()

    def link(self, item: dict, path: Path) -> None:
        meta_path = DATA / item["videoId"] / "meta.yaml"
        fields: dict[str, Any] = read_meta(meta_path) if meta_path.exists() else {}
        duration = item["duration_ms"]
        try:
            import mutagen

            audio = mutagen.File(path)
            if audio is not None and audio.info.length:
                duration = int(audio.info.length * 1000)
        except Exception:
            pass
        fields.update({
            "title": fields.get("title") if fields.get("title") not in ("", item["videoId"]) else item["title"],
            "artist": fields.get("artist") or item["artist"],
            "album": fields.get("album") or item["album"],
            "duration_ms": duration,
            "content_kind": fields.get("content_kind") or "track",
            "availability": "local",
            "shelf": "matched",
            "source": "youtube",
            "path": str(path.relative_to(HD)),
            "content_sha256": sha256_file(path),
            "ipfs": fields.get("ipfs", ""),
            "youtube_id": item["videoId"],
            "playlists": " | ".join(dict.fromkeys(split_list(fields.get("playlists", "")) + item["playlists"])),
        })
        fields.setdefault("account_labels", "")
        write_meta(meta_path, fields)

    def maybe_publish(self) -> None:
        with self.lock:
            due = self.state["pending_publish"] and time.time() - self.state["last_publish"] >= 3600
            if due:
                self.state["pending_publish"] = False
                self.state["last_publish"] = time.time()
                self.save()
        if not due:
            return
        steps = [["python3", str(HERE / "build-browse-index.py")]]
        if self.cfg.get("upload_bunny", True):
            steps.append(["python3", str(HERE / "upload-bunny.py")])
        steps += [
            ["python3", str(HERE / "upload-bunny.py"), "--catalog"],
            [str(HERE / "sync-music-to-nas.sh"), "dms-index"],
        ]
        for cmd in steps:
            name = Path(cmd[1] if cmd[0] == "python3" else cmd[0]).name
            self.busy = (f"publishing: {name}", time.time())
            try:
                rc, out, err, timed_out = run_watched(cmd, max_secs=PUBLISH_MAX_SECS, stall_secs=1800)
            finally:
                self.busy, self.heartbeat = None, time.time()
            tail = [timed_out] if timed_out else (out or err or "").strip().splitlines()[-1:] or [""]
            log(f"publish {name} rc={rc} {tail[0][:160]}")


def make_handler(queue: Queue, token: str, origin: str | None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:  # keep cookies/tokens out of logs
            pass

        def _send(self, code: int, body: Any) -> None:
            data = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _authorized(self) -> bool:
            # Web pages always send an Origin on cross-origin requests; only extensions and
            # non-browser clients (CLI) may talk to us, and all of them need the token.
            req_origin = self.headers.get("Origin") or ""
            if req_origin:
                if origin and req_origin != origin:
                    return False
                if not origin and not req_origin.startswith("chrome-extension://"):
                    return False
            return secrets.compare_digest(self.headers.get("X-Clevos-Token") or "", token)

        def _body(self) -> dict:
            n = int(self.headers.get("Content-Length") or 0)
            if n > 50 * 1024 * 1024:
                raise ValueError("body too large")
            return json.loads(self.rfile.read(n) or b"{}")

        def do_GET(self) -> None:
            if not self._authorized():
                return self._send(403, {"error": "forbidden"})
            if self.path == "/status":
                return self._send(200, queue.status())
            self._send(404, {"error": "not found"})

        def do_POST(self) -> None:
            if not self._authorized():
                return self._send(403, {"error": "forbidden"})
            try:
                body = self._body()
            except ValueError as exc:
                return self._send(400, {"error": str(exc)})
            if self.path == "/enqueue":
                return self._send(200, queue.enqueue(body.get("tracks") or []))
            if self.path == "/uploads":
                return self._send(200, queue.apply_uploads(body.get("tracks") or []))
            if self.path == "/cookies":
                cookies = body.get("cookies") or []
                names = {c.get("name") for c in cookies if "youtube.com" in (c.get("domain") or "")}
                if not names & SIGNED_IN_COOKIES:
                    log(f"rejected cookie push: {len(cookies)} cookies, no YouTube sign-in cookie")
                    return self._send(400, {"error": f"no signed-in YouTube cookies in {len(cookies)} sent; "
                                                     "check the extension's site access"})
                n = write_cookie_jar(cookies)
                log(f"cookie jar refreshed ({n} cookies)")
                queue.wake.set()
                return self._send(200, {"ok": True, "cookies": n})
            if self.path in ("/pause", "/resume"):
                queue.set_paused(self.path == "/pause")
                return self._send(200, queue.status())
            if self.path == "/seed":
                return self._send(200, queue.seed())
            if self.path == "/reload":
                queue.wake.set()
                return self._send(200, {"ok": True})
            self._send(404, {"error": "not found"})

    return Handler


def serve(port: int) -> int:
    env = load_env()
    OUT_ROOT.mkdir(parents=True, exist_ok=True)
    queue = Queue()
    threading.Thread(target=queue.run, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", port), make_handler(
        queue, env["YTM_HELPER_TOKEN"], env.get("YTM_EXTENSION_ORIGIN") or None))
    cfg = queue.cfg
    log(f"v{VERSION} listening on 127.0.0.1:{port} priority={cfg['priority_playlists']} cap={cfg['daily_cap']}/day "
        f"gap={cfg['min_gap']}-{cfg['max_gap']}s")
    server.serve_forever()
    return 0


def api(port: int, path: str, post: bool = False) -> dict:
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=b"{}" if post else None,
        headers={"X-Clevos-Token": load_env()["YTM_HELPER_TOKEN"], "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=120) as res:
        return json.loads(res.read())


def coerce(value: str) -> Any:
    if value.lower() in ("true", "false"):
        return value.lower() == "true"
    try:
        return float(value) if "." in value else int(value)
    except ValueError:
        return value


def print_status(st: dict) -> None:
    c = st["counts"]
    print(f"helper v{st.get('version', '?')}")
    print(f"queue: {c.get('queued', 0)} queued, {c.get('done', 0)} done, {c.get('failed', 0)} failed, "
          f"{c.get('skipped', 0)} skipped; today {st['done_today']}/{st['daily_cap']}")
    for p, n in st.get("by_playlist", {}).items():
        print(f"  {p}: {n['queued']} queued, {n['done']} done")
    now = time.time()
    act = st["activity"]
    until = f" until {datetime.fromtimestamp(act['until']):%a %H:%M:%S}" if act.get("until") else ""
    print(f"state: {act['label'].upper()} — {act['detail']}{until}")
    for key, word in (("last_done", "last done"), ("last_fail", "last failed")):
        if st.get(key):
            i = st[key]
            print(f"{word}: {datetime.fromtimestamp(i['done_at']):%a %H:%M} {i['artist']} - {i['title']}"
                  + (f" ({(i.get('reason') or '')[:80]})" if key == "last_fail" else ""))
    age = (now - st["cookies_at"]) / 3600 if st["cookies_at"] else None
    print("cookies: " + (f"{age:.1f} h old" if age is not None else "none yet (load the extension + save token)"))
    print(f"uploads with known artist: {st.get('uploads_known', 0)}")
    for i in st.get("next_up", []):
        print(f"  next: {i['videoId']} {i['artist']} - {i['title']}")


def ctl(argv: list[str], port: int) -> int:
    cmd, rest = argv[0], argv[1:]
    try:
        if cmd in ("priority", "set"):
            cfg = load_config()
            if cmd == "priority":
                cfg["priority_playlists"] = rest
            else:
                for kv in rest:
                    k, _, v = kv.partition("=")
                    if k not in DEFAULT_CONFIG or not _:
                        raise SystemExit(f"unknown setting {kv!r}; keys: {', '.join(DEFAULT_CONFIG)}")
                    cfg[k] = coerce(v)
            save_config(cfg)
            print(json.dumps(cfg, indent=2))
            api(port, "/reload", post=True)
            return 0
        if cmd == "status":
            print_status(api(port, "/status"))
        elif cmd in ("pause", "resume"):
            print_status(api(port, f"/{cmd}", post=True))
        elif cmd == "seed":
            print(api(port, "/seed", post=True))
        return 0
    except urllib.error.URLError as exc:
        print(f"helper not reachable on 127.0.0.1:{port} ({exc}); systemctl --user status clevos-ytm-queue")
        return 1


def main() -> int:
    argv = sys.argv[1:]
    port = DEFAULT_PORT
    if "--port" in argv:
        i = argv.index("--port")
        port = int(argv[i + 1])
        del argv[i:i + 2]
    if argv and argv[0] in ("status", "pause", "resume", "seed", "priority", "set"):
        return ctl(argv, port)
    if argv and argv[0] not in ("serve",):
        print(__doc__)
        return 2
    return serve(port)


if __name__ == "__main__":
    raise SystemExit(main())
