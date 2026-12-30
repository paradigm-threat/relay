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
  ytm-queue-helper.py priority Thumbs Casual 'Ambient|Ambient guitar…'   priority slots (re-seeds)
  ytm-queue-helper.py set daily_cap=80 quiet_hours=2-7 min_gap=90 max_gap=240 upload_bunny=false seed_rest=true

Failures are split up: "locked" (YouTube says unavailable but oEmbed still answers: a
region/licence lock) goes to the Soulseek album finder as a single track; "gone"
(deleted, terminated account, someone else's private video) is never retried. A
background oEmbed sweep (one request per 0.6 s) pre-marks gone items in the backlog.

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
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import music_ids
import vgm_identity
import yt_category
from artist_credit import dedupe_artist
from proc_watchdog import duration_cap, run_watched

HOME = Path.home()
HERE = Path(__file__).resolve().parent
REPO = Path("/home/ari/dev/relay/clevos-music")
VGM_REPO = Path("/home/ari/dev/relay/clevos-vgm")
DATA = REPO / "data"
VGM_PLAYLISTS = {"VGM", "Katie VGM", "vgm+"}
# Game-soundtrack playlists. Fan remixes in VG Remixes are judged by title, because that list also has unrelated tracks.
GAME_PLAYLISTS = VGM_PLAYLISTS | {
    "Dragon Quest",
    "Capcombing", "Breath of Fire", "Lufia", "Konami", "SNES Mixtape", "SNESology",
    "Earthbound ' Mother ' Kirby", "Earthbound / Mother / Kirby",
    "Teenage Mutant Ninja Turtles (1990) Soundtrack", "MMX - SF +", "Brandish", "Metal Slug 5",
}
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
ALBUM_QUEUE = HOME / ".local/share/clevos/music/album-queue.json"
ALBUM_INBOX = HOME / ".local/share/clevos/music/album-queue-inbox.jsonl"
FINDER_PID = HOME / ".local/share/clevos/music/album-finder.pid"
VERSION = "1.5.4"
PUBLISH_MAX_SECS = 7200
DEFAULT_PORT = 5041
SWEEP_GAP = 0.6  # seconds between oEmbed checks of the backlog
DEFAULT_CONFIG: dict[str, Any] = {
    # Download order; a nested list is one slot of equal rank. With seed_rest, every other
    # playlist follows (most YouTube-only rows first), then rows in no playlist.
    "priority_playlists": [
        "Thumbs", "Casual", ["Ambient guitar textures, relaxing, meditative, inspiring.", "Ambient"],
        "Sleep", "Calm", "Christmas", "Biking", "Favorites",
    ],
    "seed_rest": True,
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
# ...and errors that mean it is gone for good, or only gone for us (region/licence lock).
GONE_RE = re.compile(r"account associated with this video has been terminated|video has been removed", re.I)
PRIVATE_RE = re.compile(r"\bprivate video\b", re.I)
UNAVAILABLE_RE = re.compile(r"video unavailable|not available", re.I)
ORDER = [
    "title", "artist", "album", "duration_ms", "content_kind", "availability", "shelf", "source",
    "path", "origin", "content_sha256", "ipfs", "youtube_id", "ocr_id", "playlists", "account_labels",
]


_SKIP_KINDS: dict | None = None
_SKIP_KINDS_MTIME = 0.0
_SKIP_CATS: dict | None = None
_SKIP_CATS_MTIME = 0.0


def _cached_json(path: Path, cached: dict | None, mtime: float) -> tuple[dict, float]:
    current = path.stat().st_mtime if path.is_file() else 0.0
    if cached is not None and current == mtime:
        return cached, mtime
    data = {}
    if path.is_file():
        try:
            loaded = json.loads(path.read_text(encoding="utf-8"))
            data = loaded if isinstance(loaded, dict) else {}
        except json.JSONDecodeError:
            data = {}
    return data, current


def video_skip_reason(video_id: str, playlists: list[str] | None) -> str:
    """Why the music queue must not download this id. Empty means keep it."""
    global _SKIP_KINDS, _SKIP_KINDS_MTIME, _SKIP_CATS, _SKIP_CATS_MTIME
    names = [p for p in (playlists or []) if p]
    _SKIP_KINDS, _SKIP_KINDS_MTIME = _cached_json(yt_category.KINDS, _SKIP_KINDS, _SKIP_KINDS_MTIME)
    video = {name for name, row in _SKIP_KINDS.items() if isinstance(row, dict) and row.get("kind") == "video"}
    if names and all(name in video for name in names):
        return "video playlist"
    _SKIP_CATS, _SKIP_CATS_MTIME = _cached_json(yt_category.CACHE, _SKIP_CATS, _SKIP_CATS_MTIME)
    category = yt_category.category_of(video_id, _SKIP_CATS)
    if category and not yt_category.is_music(category) and (not names or any(name in video for name in names)):
        return f"video category {category}"
    return ""


FILM_SCORE_RE = re.compile(
    r"motion picture|lost world:\s*jurassic park|jurassic park.{0,24}soundtrack|ghost in the shell",
    re.I,
)
GAME_COMPOSER_RE = re.compile(
    r"\b(Koji Kondo|Nobuo Uematsu|Yasunori Mitsuda|Hiroki Kikuta|Yuzo Koshiro|Koichi Sugiyama|"
    r"Manami Matsumae|Yoko Shimomura|Hitoshi Sakimoto|Motoi Sakuraba|Michiru Yamane|David Wise|"
    r"Grant Kirkhope|Shoji Meguro|Kenji Ito|Toby Fox|ConcernedApe)\b",
    re.I,
)
GAME_TEXT_RE = re.compile(
    r"\b("
    r"SNES|Super Nintendo|NES|Famicom|N64|Nintendo|Game Boy|GameBoy|GBA|Sega|Mega Drive|Dreamcast|"
    r"Saturn|PlayStation|PS1|PSX|PC-Engine|Mega Man|Megaman|Rockman|Castlevania|Zelda|TLoZ|OoT|"
    r"Metroid|Pokemon|Final Fantasy|Chrono|Earthbound|Mother ?[123]|Kirby|"
    r"Street Fighter|Resident Evil|Silent Hill|ActRaiser|Secret of Mana|Breath of Fire|Lufia|"
    r"Metal Slug|Brandish|Goof Troop|Magic Sword|Demon'?s Crest|Duck Hunt|Super Mario|Mario Kart|"
    r"Mario Bros|Donkey Kong|Star Fox|Contra|Dragon Quest|Dragon Warrior|Ultima|Paladin'?s Quest|"
    r"Captain Commando|Sakura Wars|Animal Crossing|Stardew|Undertale|Crysis|MechWarrior|"
    r"Three Kingdoms|Video Game|VGM|chiptune|Tetris|Yoshi|Bomberman|DuckTales|"
    r"Demon'?s Souls|Dark Souls|Bloodborne|Elden Ring|Game Soundtrack|Epona|Steel Beast|"
    r"R-Type|SimCity"
    r")\b",
    re.I,
)
SEGA_GENESIS_RE = re.compile(r"\b(Sega\s+Genesis|Mega Drive)\b", re.I)
_VGM_IDS: set[str] | None = None
_VGM_IDS_AT = 0.0
_BROWSE_ROWS: dict[str, dict] | None = None
_BROWSE_AT = 0.0
_GAME_ALBUMS = tuple(sorted(
    (name for name in vgm_identity.VGM_ALBUMS if len(name) >= 6 and name not in {"Jurassic Park", "Video Game OST"}),
    key=len,
    reverse=True,
))


def _game_text(*parts: str | None) -> str:
    text = unicodedata.normalize("NFKC", " ".join(part or "" for part in parts))
    return text.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')


def vgm_catalog_ids() -> set[str]:
    """YouTube ids whose metadata already lives in the VGM tip."""
    global _VGM_IDS, _VGM_IDS_AT
    now = time.time()
    if _VGM_IDS is not None and now - _VGM_IDS_AT < 60:
        return _VGM_IDS
    root = VGM_REPO / "data"
    ids = {path.name for path in root.iterdir() if path.is_dir()} if root.is_dir() else set()
    _VGM_IDS, _VGM_IDS_AT = ids, now
    return ids


def catalog_row(video_id: str) -> dict:
    """Browse row for a YouTube id, used when a queued stub has no album yet."""
    global _BROWSE_ROWS, _BROWSE_AT
    now = time.time()
    if _BROWSE_ROWS is None or now - _BROWSE_AT > 300:
        rows: dict[str, dict] = {}
        if BROWSE.is_file():
            with BROWSE.open(encoding="utf-8") as handle:
                for line in handle:
                    row = json.loads(line)
                    vid = row.get("youtube_id") or row.get("id") or ""
                    if vid:
                        rows[vid] = row
        _BROWSE_ROWS, _BROWSE_AT = rows, now
    return (_BROWSE_ROWS or {}).get(video_id) or {}


def vgm_skip_reason(video_id: str, playlists: list[str] | None, title: str = "",
                    artist: str = "", album: str = "") -> str:
    """Video-game songs are sourced from public rips or local renders, not this YouTube queue."""
    row = catalog_row(video_id) if video_id else {}
    text = _game_text(title or row.get("title"), artist or row.get("artist"), album or row.get("album"))
    if FILM_SCORE_RE.search(text) and not re.search(r"\b(SNES|NES|Nintendo|Game Boy|Sega)\b", text, re.I):
        return ""
    names = {p.strip() for p in (playlists or []) if p and str(p).strip()}
    if video_id and ((VGM_REPO / "data" / video_id).is_dir() or video_id in vgm_catalog_ids()):
        return "video game song"
    if names & GAME_PLAYLISTS:
        return "video game song"
    if GAME_TEXT_RE.search(text) or SEGA_GENESIS_RE.search(text) or GAME_COMPOSER_RE.search(text):
        return "video game song"
    low = text.lower()
    if any(album_name.lower() in low for album_name in _GAME_ALBUMS):
        return "video game song"
    if "VG Remixes" in names and re.search(r"\b(remix|cover|ost|theme|soundtrack)\b", text, re.I):
        return "video game song"
    if re.search(r"flashback:\s*iconic themes|from \"flashback\"", text, re.I):
        return "video game song"
    return ""


def queue_skip_reason(video_id: str, playlists: list[str] | None, title: str = "",
                      artist: str = "", album: str = "") -> str:
    return video_skip_reason(video_id, playlists) or vgm_skip_reason(video_id, playlists, title, artist, album)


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
    music_ids.write_meta_text(path, "\n".join(lines) + "\n")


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


def tip_data_for_playlists(playlists: list[str] | None) -> Path:
    """VGM-scoped tracks live in clevos-vgm; everything else in clevos-music."""
    names = {p.strip() for p in (playlists or []) if p and str(p).strip()}
    if names & VGM_PLAYLISTS:
        return VGM_REPO / "data"
    return DATA


def meta_path_for(video_id: str, playlists: list[str] | None = None) -> Path:
    """Prefer an existing meta in either tip; else choose tip from playlists."""
    main_meta = DATA / video_id / "meta.yaml"
    vgm_meta = VGM_REPO / "data" / video_id / "meta.yaml"
    if main_meta.is_file():
        return main_meta
    if vgm_meta.is_file():
        return vgm_meta
    return tip_data_for_playlists(playlists) / video_id / "meta.yaml"


def catalog_playable(video_id: str) -> bool:
    for root in (DATA, VGM_REPO / "data"):
        meta = root / video_id / "meta.yaml"
        if meta.exists() and read_meta(meta).get("availability") in PLAYABLE:
            return True
    return False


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
    row = oembed_fetch(video_id)
    if row:
        cache[video_id] = row
        OEMBED_FILE.write_text(json.dumps(cache), encoding="utf-8")
    return row


def oembed_fetch(video_id: str) -> dict[str, Any]:
    """Uncached oEmbed lookup: {title, author} on 200, {title: "", author: "", http: code} on 4xx, {} otherwise."""
    url = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(
        f"https://www.youtube.com/watch?v={video_id}", safe="")
    try:
        with urllib.request.urlopen(url, timeout=15) as res:
            data = json.loads(res.read())
        return {"title": data.get("title", ""), "author": data.get("author_name", "")}
    except urllib.error.HTTPError as exc:
        return {} if exc.code >= 500 else {"title": "", "author": "", "http": exc.code}
    except (OSError, ValueError):
        return {}


def oembed_code(row: dict[str, Any]) -> int | None:
    return row.get("http", 200) if row else None


def classify_failure(reason: str, row: dict[str, Any], own_upload: bool) -> str:
    """What a non-bot-check yt-dlp failure means: "gone", "locked" (region/licence; oEmbed still
    answers), "private" (oEmbed 403: someone's private upload) or plain "failed" (worth a look)."""
    if GONE_RE.search(reason):
        return "gone"
    if PRIVATE_RE.search(reason):
        return "failed" if own_upload else "gone"  # our own uploads download with the cookies
    if UNAVAILABLE_RE.search(reason):
        code = oembed_code(row)
        if code == 200:
            return "locked"
        if code in (401, 404):
            return "gone"
        if code == 403:
            return "failed" if own_upload else "gone"
    return "failed"


def topic_artist(author: str) -> str:
    return (author or "").strip().removesuffix(" - Topic").strip()


def soulseek_entry(item: dict[str, Any], row: dict[str, Any], reason: str = "") -> dict[str, Any] | None:
    """An album-queue.json entry (slskd-album-finder schema, kind "track") for a locked video."""
    title = item.get("title") or row.get("title") or ""
    artist = topic_artist(row.get("author", "")) or ("" if is_uploads_channel(item.get("artist")) else item.get("artist") or "")
    artist = dedupe_artist(artist)
    if not title:
        return None
    primary = re.split(r",|&|/|;", artist)[0].strip() if artist else ""
    return {
        "id": f"ytm-{item['videoId']}",
        "todo_num": 0,
        "artist": artist,
        "album": item.get("album") or "",
        "priority": "ytm-locked",
        "todo_tracks": [title],
        "status": "pending",
        "query": f"{primary} {title}".strip(),
        "chosen": None,
        "candidates": [],
        "transfers": [],
        "download_dir": None,
        "error": None,
        "history": [{"at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "event": "parsed",
                     "source": "ytm-queue-helper", "reason": reason[:160]}],
        "kind": "track",
        "title": title,
        "youtube_id": item["videoId"],
    }


def load_finder():
    spec = importlib.util.spec_from_file_location("slskd_album_finder", HERE / "slskd-album-finder.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def finder_running() -> bool:
    try:
        pid = int(FINDER_PID.read_text().strip())
        return b"slskd-album-finder" in Path(f"/proc/{pid}/cmdline").read_bytes()
    except (OSError, ValueError):
        return False


def route_to_soulseek(entries: list[dict[str, Any]]) -> int:
    """Hand tracks to the Soulseek album finder: via its inbox, merged right away when it is idle
    (a running finder rewrites album-queue.json from memory and merges the inbox itself)."""
    if not entries:
        return 0
    ALBUM_INBOX.parent.mkdir(parents=True, exist_ok=True)
    with ALBUM_INBOX.open("a", encoding="utf-8") as handle:
        handle.write("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in entries))
    if not finder_running():
        finder = load_finder()
        data = json.loads(ALBUM_QUEUE.read_text(encoding="utf-8")) if ALBUM_QUEUE.exists() else {"albums": []}
        if finder.merge_inbox(data, ALBUM_INBOX):
            finder.atomic_write_json(ALBUM_QUEUE, data)
    return len(entries)


def priority_slots(cfg: dict[str, Any]) -> list[list[str]]:
    slots = []
    for p in cfg.get("priority_playlists") or []:
        names = [p] if isinstance(p, str) else [x for x in p if x]
        if names:
            slots.append(names)
    return slots


def slot_label(slot: list[str]) -> str:
    return min(slot, key=len)


def playlist_ranks(slots: list[list[str]], sizes: dict[str, int], rest: bool = True) -> dict[str, int]:
    """Playlist -> rank: priority slots in order, then (with rest) the others, biggest first."""
    ranks: dict[str, int] = {}
    for n, slot in enumerate(slots):
        for p in slot:
            ranks.setdefault(p, n)
    if rest:
        others = sorted((p for p in sizes if p not in ranks), key=lambda p: (-sizes[p], p))
        for n, p in enumerate(others, start=len(slots)):
            ranks[p] = n
    return ranks


def priority_display(slots: list[list[str]], rest: bool, shown: int = 5) -> list[str]:
    labels = [slot_label(s) for s in slots]
    out = labels[:shown] + ([f"+{len(labels) - shown} more"] if len(labels) > shown else [])
    return out + (["rest by size"] if rest else [])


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
        for root in (DATA, VGM_REPO / "data"):
            if not root.is_dir():
                continue
            for meta in root.glob("*/meta.yaml"):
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


def carry_playlists(item: dict, have: str) -> bool:
    """Copy a skipped video's playlists onto the catalog row of the file we already own.

    `have` is what LocalIndex.match() returned. Titles can match another take, so a row whose
    album and length both differ from the video's is left alone. True when the row changed.
    """
    wanted = [p for p in item.get("playlists") or [] if p]
    if not wanted or not have:
        return False
    roots = (DATA, VGM_REPO / "data")
    found = re.match(r"catalog (\S+) \(", have)
    if found:
        paths = [root / found[1] / "meta.yaml" for root in roots]
    else:
        # Only the files that mention this name are parsed; the catalogs hold tens of thousands.
        name = Path(have).name
        paths = [p for root in roots if root.is_dir() for p in root.glob("*/meta.yaml")
                 if name in p.read_text(encoding="utf-8", errors="replace").replace('\\"', '"')]
    for path in paths:
        if not path.is_file():
            continue
        fields = read_meta(path)
        if fields.get("availability") not in PLAYABLE or (not found and fields.get("path") != have):
            continue
        album, row_album = norm(item.get("album") or ""), norm(fields.get("album") or "")
        length, row_length = int(item.get("duration_ms") or 0), int(fields.get("duration_ms") or 0)
        same_length = bool(length and row_length) and abs(length - row_length) <= 4000
        if album and row_album and album != row_album and not same_length:
            log(f"playlists not copied for {item['videoId']}: {path.parent.name} is from another album")
            return False
        old = split_list(fields.get("playlists", ""))
        merged = list(dict.fromkeys(old + wanted))
        if merged == old:
            return False
        fields["playlists"] = " | ".join(merged)
        write_meta(path, fields)
        log(f"playlists copied from {item['videoId']} to {path.parent.name}: {', '.join(merged[len(old):])}")
        return True
    return False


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
        self._ranks: dict[str, int] | None = None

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
            self._ranks = None
        if self.cfg.get("auto_seed") and (self.state.get("seed_day") != date.today().isoformat()
                                          or self.state.get("seed_key") != self.seed_key()):
            self.seed()

    def seed_key(self) -> str:
        return json.dumps([self.cfg.get("priority_playlists"), bool(self.cfg.get("seed_rest"))])

    def seed(self) -> dict[str, int]:
        """Queue every YouTube-only catalog track in a priority playlist (all of them with seed_rest)."""
        slots = priority_slots(self.cfg)
        prio = {p for slot in slots for p in slot}
        rest = bool(self.cfg.get("seed_rest"))
        tracks = []
        sizes: dict[str, int] = {}
        if (prio or rest) and BROWSE.exists():
            with BROWSE.open(encoding="utf-8") as handle:
                for line in handle:
                    row = json.loads(line)
                    vid = row.get("youtube_id") or ""
                    pls = row.get("playlists") or []
                    if row.get("availability") != "youtube" or not vid:
                        continue
                    for p in pls:
                        sizes[p] = sizes.get(p, 0) + 1
                    if not rest and not prio.intersection(pls):
                        continue
                    title = "" if row.get("title") == vid else row.get("title") or ""
                    artist = dedupe_artist(row.get("artist") or "")
                    album = row.get("album") or ""
                    if queue_skip_reason(vid, pls, title, artist, album):
                        continue
                    tracks.append({
                        "videoId": vid,
                        "title": title,
                        "artist": artist,
                        "album": album,
                        "duration_ms": row.get("duration_ms") or 0,
                        "playlists": pls,
                    })
        with self.lock:
            self.state["playlist_sizes"] = sizes
            self._ranks = None
        counts = self.enqueue(tracks, quiet=True)
        self.state["seed_day"] = date.today().isoformat()
        self.state["seed_key"] = self.seed_key()
        with self.lock:
            self.save()
        scope = "all playlists" if rest else sorted(prio)
        log(f"seeded from catalog ({len(tracks)} youtube-only, {scope}): {counts}")
        self.park_videos()
        return counts

    def park_videos(self) -> int:
        """Drop queued videos and video-game songs so the music queue does not download them."""
        with self.lock:
            pending = [
                (item, item["videoId"], list(item.get("playlists") or []), item.get("title") or "",
                 item.get("artist") or "", item.get("album") or "")
                for item in self.state["items"] if item.get("status") == "queued"
            ]
        decided = []
        for item, vid, playlists, title, artist, album in pending:
            reason = queue_skip_reason(vid, playlists, title, artist, album)
            if reason:
                decided.append((item, reason))
        n = 0
        games = 0
        with self.lock:
            for item, reason in decided:
                if item.get("status") != "queued":
                    continue
                item["status"] = "skipped"
                item["reason"] = reason
                n += 1
                if reason == "video game song":
                    games += 1
            if n:
                self.save()
        if n:
            log(f"skipped {n} queued videos or game songs ({games} video game)")
        return n

    def ranks(self) -> dict[str, int]:
        if self._ranks is None:
            self._ranks = playlist_ranks(priority_slots(self.cfg), self.state.get("playlist_sizes") or {},
                                         rest=bool(self.cfg.get("seed_rest")))
        return self._ranks

    def rank(self, item: dict) -> int:
        """Lower downloads first; rows in no playlist come last."""
        table = self.ranks()
        if not item["playlists"]:
            return len(table) + 1
        ranks = [table[p] for p in item["playlists"] if p in table]
        return min(ranks) if ranks else len(table)

    def next_item(self) -> dict | None:
        queued = [i for i in self.state["items"] if i["status"] == "queued"]
        return min(queued, key=lambda i: (self.rank(i), i["added_at"]), default=None)

    # ---- API ----
    def enqueue(self, tracks: list[dict], quiet: bool = False) -> dict[str, int]:
        counts = {"queued": 0, "skipped_upload": 0, "skipped_playable": 0, "skipped_video": 0,
                  "skipped_vgm": 0, "already_queued": 0}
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
                if t.get("videoType") == UPLOAD_TYPE or vid in self.uploads or is_uploads_channel(t.get("artist")):
                    counts["skipped_upload"] += 1
                    continue
                if catalog_playable(vid):
                    counts["skipped_playable"] += 1
                    continue
                if video_skip_reason(vid, playlists):
                    counts["skipped_video"] += 1
                    continue
                if vgm_skip_reason(vid, playlists, t.get("title") or "", t.get("artist") or "", t.get("album") or ""):
                    counts["skipped_vgm"] += 1
                    continue
                if self.local.match(t):
                    counts["skipped_local"] = counts.get("skipped_local", 0) + 1
                    continue
                item = {
                    "videoId": vid,
                    "title": t.get("title") or "",
                    "artist": dedupe_artist(t.get("artist") or ""),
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
                artist = dedupe_artist(t.get("artist") or "")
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
                have = self.local.match(self.probe_of(item)) if item["title"] else None
                if have:
                    item["status"], item["reason"] = "skipped", f"have it: {have}"[:300]
                    n += 1
                    if carry_playlists(item, have):
                        self.state["pending_publish"] = True
            if n:
                self.save()
        if n:
            log(f"skipped {n} queued tracks we already have")
        return n

    def fill_from_uploads(self, item: dict) -> bool:
        up = self.uploads.get(item["videoId"])
        if not up or (item["artist"] and not is_uploads_channel(item["artist"])):
            return False
        item["artist"] = dedupe_artist(up["artist"])
        item["album"] = up["album"] or item["album"]
        item["title"] = up["title"] or item["title"]
        return True

    def refile(self, item: dict, up: dict[str, str]) -> bool:
        """Move a download filed under "Music Library Uploads" to Artist/Album, retag, relink."""
        meta_path = meta_path_for(item["videoId"], item.get("playlists"))
        fields: dict[str, Any] = read_meta(meta_path) if meta_path.exists() else {}
        if not is_uploads_channel(fields.get("artist")) or not fields.get("path"):
            return False
        old = HD / fields["path"]
        if not old.is_file():
            return False
        title = up["title"] or fields.get("title") or item["title"]
        credit = dedupe_artist(up["artist"])
        first_artist = credit.split(",")[0].split(";")[0].strip()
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
                audio["title"], audio["artist"] = title, credit
                if up["album"]:
                    audio["album"] = up["album"]
                audio.save()
        except Exception as exc:  # tags are a nicety; the catalog row is what matters
            log(f"retag {item['videoId']}: {exc}")
        fields.update({
            "title": title,
            "artist": credit,
            "album": up["album"] or fields.get("album", ""),
            "path": str(new.relative_to(HD)),
            "content_sha256": sha256_file(new),
        })
        write_meta(meta_path, fields)
        item.update({"title": title, "artist": credit, "album": fields["album"], "path": str(new)})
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
            slots = priority_slots(self.cfg)
            by_playlist = {slot_label(s): {"queued": 0, "done": 0} for s in slots}
            for i in st["items"]:
                if i["status"] not in ("queued", "done"):
                    continue
                for s in slots:
                    if set(i["playlists"]) & set(s):
                        by_playlist[slot_label(s)][i["status"]] += 1
            sweep = {"checked": 0, "left": 0}
            for i in st["items"]:
                if "oembed" in i:
                    sweep["checked"] += 1
                elif i["status"] == "queued":
                    sweep["left"] += 1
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
                "priority": priority_display(slots, bool(self.cfg.get("seed_rest"))),
                "priority_slots": slots,
                "by_playlist": by_playlist,
                "sweep": sweep,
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
        self.reclassify()
        self.park_videos()
        self.route_locked()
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
            probe = self.probe_of(item)
            if not item["title"]:
                info = oembed(item["videoId"])
                time.sleep(1)
                item["title"] = probe["title"] = info.get("title", "")
                probe["artist"] = dedupe_artist(item["artist"] or topic_artist(info.get("author", "")))
            video_reason = queue_skip_reason(
                item["videoId"], item.get("playlists"), item.get("title") or "",
                item.get("artist") or "", item.get("album") or "",
            )
            have = "already playable in the catalog" if catalog_playable(item["videoId"]) else self.local.match(probe)
            if video_reason or have:
                reason = video_reason or f"have it: {have}"
                with self.lock:
                    item["status"], item["reason"] = "skipped", reason[:300]
                    if have and not video_reason and carry_playlists(probe, have):
                        self.state["pending_publish"] = True
                    self.save()
                log(f"skip {item['videoId']} {item['title'] or '?'}: {reason}")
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
                    item[key] = dedupe_artist(info[key]) if key == "artist" else info[key]
            item["artist"] = dedupe_artist(item.get("artist") or "")
            if not item["duration_ms"] and info.get("duration"):
                item["duration_ms"] = int(float(info["duration"]) * 1000)
            verdict, row = "failed", {}
            reason = res.get("reason") or "download failed"
            if not res.get("ok") and not BLOCKED_RE.search(reason):
                if UNAVAILABLE_RE.search(reason) and not GONE_RE.search(reason):
                    row = oembed(item["videoId"])
                verdict = classify_failure(reason, row, self.is_own_upload(item))
            with self.lock:
                self.current = None
                self.heartbeat = time.time()
                st = self.state
                have = None
                if res.get("ok") and Path(res.get("path", "")).is_file():
                    have = self.local.match(
                        {"title": info.get("title") or item["title"],
                         "artist": dedupe_artist(info.get("artist") or item["artist"]),
                         "album": info.get("album") or item["album"]},
                        ignore=item["videoId"],
                    )
                if have:
                    Path(res["path"]).unlink()
                    item["status"], item["reason"] = "skipped", f"have it: {have}"[:300]
                    if carry_playlists(item, have):
                        st["pending_publish"] = True
                    log(f"discarded {item['videoId']} {item['title']}: {have}")
                elif res.get("ok") and Path(res.get("path", "")).is_file():
                    placed = self.place_download(item, Path(res["path"]))
                    res["path"] = str(placed)
                    self.link(item, placed)
                    item["status"], item["path"] = "done", res["path"]
                    item["done_at"] = int(time.time())
                    st["done_today"] += 1
                    st["strikes"] = 0
                    st["pending_publish"] = True
                    log(f"done {item['videoId']} -> {res['path']}")
                else:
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
                        item["done_at"] = int(time.time())
                        self.settle(item, verdict, row)
                        log(f"{item['status']} {item['videoId']}: {reason[:160]}")
                st["next_at"] = time.time() + random.uniform(self.cfg["min_gap"], self.cfg["max_gap"])
                self.save()
            self.route_locked()

    @staticmethod
    def probe_of(item: dict) -> dict:
        """The item as the local-library matcher should see it (oEmbed channel as artist when unknown)."""
        probe = dict(item)
        if not probe.get("artist") and topic_artist(item.get("oembed_author", "")):
            probe["artist"] = topic_artist(item["oembed_author"])
        return probe

    def is_own_upload(self, item: dict) -> bool:
        return item["videoId"] in self.uploads or is_uploads_channel(item.get("artist"))

    def settle(self, item: dict, verdict: str, row: dict[str, Any]) -> None:
        """Record a final verdict (caller holds the lock). Locked ones wait for route_locked()."""
        item["status"] = verdict
        if row:
            item["oembed"] = oembed_code(row)
            item["title"] = item.get("title") or row.get("title", "")
            if row.get("author"):
                item["oembed_author"] = row["author"]
        if verdict == "gone":
            item["reason"] = f"gone: {item.get('reason') or 'oEmbed ' + str(item.get('oembed'))}"[:300]

    def route_locked(self) -> int:
        """Send locked items not yet routed to the Soulseek album finder (never back to YouTube)."""
        with self.lock:
            todo = [i for i in self.state["items"] if i["status"] == "locked" and not i.get("soulseek")]
        for i in todo:
            if not i.get("title") or not i.get("oembed_author"):
                row = oembed(i["videoId"])  # cached since the failure was classified
                with self.lock:
                    i["title"] = i.get("title") or row.get("title", "")
                    i["oembed_author"] = i.get("oembed_author") or row.get("author", "")
        with self.lock:
            entries = []
            for i in todo:
                row = {"title": i.get("title") or "", "author": i.get("oembed_author") or ""}
                entry = soulseek_entry(i, row, i.get("reason") or "")
                if entry:
                    entries.append((i, entry))
        if not entries:
            return 0
        try:
            route_to_soulseek([e for _, e in entries])
        except (OSError, ValueError) as exc:
            log(f"soulseek routing failed (will retry): {exc}")
            return 0
        with self.lock:
            for i, e in entries:
                i["soulseek"] = e["id"]
            self.save()
        log(f"routed {len(entries)} locked tracks to the Soulseek album finder")
        return len(entries)

    def reclassify(self) -> dict[str, int]:
        """One pass over old failures: requeue path bugs, split the rest into locked/gone/failed."""
        counts = {"requeued": 0, "locked": 0, "gone": 0}
        with self.lock:
            failed = [i for i in self.state["items"] if i["status"] == "failed"]
        for item in failed:
            reason = item.get("reason") or ""
            if "Invalid argument" in reason or "Unable to create directory" in reason:
                with self.lock:
                    item["status"] = "queued"
                    item.pop("done_at", None)
                    counts["requeued"] += 1
                continue
            if not (UNAVAILABLE_RE.search(reason) or GONE_RE.search(reason) or PRIVATE_RE.search(reason)):
                continue
            row = oembed(item["videoId"]) if UNAVAILABLE_RE.search(reason) and not GONE_RE.search(reason) else {}
            verdict = classify_failure(reason, row, self.is_own_upload(item))
            if verdict in counts:
                with self.lock:
                    self.settle(item, verdict, row)
                    counts[verdict] += 1
        with self.lock:
            self.save()
        if any(counts.values()):
            log(f"reclassified old failures: {counts}")
        return counts

    def sweep(self) -> None:
        """Background, resumable oEmbed pass over queued items: pre-mark gone ones (404), skip
        private ones (403), and give untitled stubs a title before download. 401 is left to
        yt-dlp: it can also mean "embedding disabled" on a public video."""
        checked = 0
        while True:
            with self.lock:
                todo = sorted((i for i in self.state["items"] if i["status"] == "queued" and "oembed" not in i),
                              key=lambda i: (self.rank(i), i["added_at"]))
            if not todo:
                if checked:
                    with self.lock:
                        self.save()
                    log(f"oEmbed sweep: done ({checked} checked)")
                    checked = 0
                time.sleep(600)
                continue
            for item in todo:
                row = oembed_fetch(item["videoId"])
                code = oembed_code(row)
                if code is None:  # network trouble or 5xx: try again later
                    time.sleep(60)
                    break
                with self.lock:
                    if item["status"] != "queued":
                        continue
                    item["oembed"] = code
                    if code == 200:
                        item["title"] = item["title"] or row.get("title", "")
                        item["oembed_author"] = row.get("author", "")
                    elif code == 404:  # deleted / account terminated
                        item["reason"] = "oEmbed 404"
                        self.settle(item, "gone", {})
                        item["done_at"] = int(time.time())
                    elif code == 403:  # private: in practice our own YT Music uploads
                        item["status"] = "skipped"
                        item["reason"] = "private video (oEmbed 403): own upload or someone else's private video"
                    checked += 1
                    if checked % 25 == 0:
                        self.save()
                    if checked % 500 == 0:
                        log(f"oEmbed sweep: {checked} checked")
                time.sleep(SWEEP_GAP)

    def place_download(self, item: dict, path: Path) -> Path:
        """yt-dlp files stub downloads under YouTube's artist string, repeats included."""
        credit = dedupe_artist(item.get("artist") or "")
        if not credit or not path.is_file():
            return path
        try:
            rel = path.resolve().relative_to(OUT_ROOT.resolve())
        except ValueError:
            return path
        if len(rel.parts) < 3:
            return path
        folder = rel.parts[0]
        want = self.fetch.slug_path(credit)
        if folder == want or dedupe_artist(folder) == folder:
            return path
        new = OUT_ROOT / want / rel.parts[1] / path.name
        new.parent.mkdir(parents=True, exist_ok=True)
        if new != path and not new.exists():
            shutil.move(str(path), str(new))
            for parent in (path.parent, path.parent.parent):
                try:
                    parent.rmdir()
                except OSError:
                    break
            return new
        return path

    def link(self, item: dict, path: Path) -> None:
        meta_path = meta_path_for(item["videoId"], item.get("playlists"))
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
            "artist": dedupe_artist(fields.get("artist") or item["artist"]),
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
        import analyze_queue
        analyze_queue.enqueue_id(item["videoId"])
        analyze_queue.kick_pending()

    def maybe_publish(self) -> None:
        with self.lock:
            due = self.state["pending_publish"] and time.time() - self.state["last_publish"] >= 3600
            if due:
                self.state["pending_publish"] = False
                self.state["last_publish"] = time.time()
                self.save()
        if not due:
            return
        # Scan tracks added since the last publish so browse rows carry words, tuning, and gain.
        subprocess.run(
            [str(Path.home() / ".local/share/clevos/music/audio-venv/bin/python"),
             str(HERE / "analyze-audio.py"), "--pending", "--budget", "15m", "--no-publish", "--no-commit"],
            check=False,
        )
        # Merge main + OCR + VGM + chip so TVs keep the full playlist set.
        steps = [["python3", str(HERE / "merge-browse.py")]]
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
    threading.Thread(target=queue.sweep, daemon=True).start()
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
          f"{c.get('skipped', 0)} skipped; gone {c.get('gone', 0)} · locked {c.get('locked', 0)}; "
          f"today {st['done_today']}/{st['daily_cap']}")
    print("priority: " + " › ".join(st.get("priority") or []))
    if st.get("sweep"):
        print(f"oEmbed sweep: {st['sweep']['checked']} checked, {st['sweep']['left']} left")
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
                cfg["priority_playlists"] = [p.split("|") if "|" in p else p for p in rest]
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
