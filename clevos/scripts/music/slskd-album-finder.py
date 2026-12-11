#!/usr/bin/env python3
"""Slowly find albums from album-todo.md via slskd and track queue status in JSON.

One album at a time. Weak matches become needs_review. Resume-safe.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

HOME = Path.home()
TODO_MD = HOME / ".local/share/clevos/music/album-todo.md"
QUEUE_JSON = HOME / ".local/share/clevos/music/album-queue.json"
INBOX_JSONL = HOME / ".local/share/clevos/music/album-queue-inbox.jsonl"
ENV_FILE = HOME / ".config/clevos/slskd.env"
DOWNLOADS = Path("/media/ari/HD/Music/slskd-downloads")
API_BASE = "http://127.0.0.1:5030"

AUDIO_EXT = {".flac", ".mp3", ".m4a", ".ogg", ".wav", ".aiff", ".aif", ".wma", ".ape", ".wv"}
JUNK_EXT = {".jpg", ".jpeg", ".png", ".gif", ".txt", ".nfo", ".m3u", ".m3u8", ".cue", ".log", ".pdf"}

DEFAULT_CONFIG = {
    "delay_sec": 45,
    "search_timeout_ms": 20000,
    "poll_sec": 15,
    "min_score": 8,
    "prefer_flac": True,
    "min_track_overlap": 0.5,
    # ~3 min at poll_sec=15: 0% Queued/Requested with no bytes → defer to end of queue
    "zero_progress_defer_polls": 12,
    # ~10 min stuck at same nonzero % → fail (peer died mid-transfer)
    "stall_fail_polls": 40,
}


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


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


def slugify(text: str) -> str:
    s = text.casefold()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")[:80] or "album"


def norm_title(text: str) -> str:
    s = text.casefold()
    s = re.sub(r"^\d{1,3}[\s.\-_]+", "", s)
    s = re.sub(r"\.[a-z0-9]{2,4}$", "", s)
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def tokens(text: str) -> set[str]:
    return {t for t in re.split(r"[^a-z0-9]+", text.casefold()) if len(t) > 2}


def primary_artist(artist: str) -> str:
    parts = [p.strip() for p in re.split(r",|&|/", artist) if p.strip()]
    return parts[0] if parts else artist.strip()


# ---------------------------------------------------------------------------
# Parse album-todo.md
# ---------------------------------------------------------------------------

HEADING_RE = re.compile(r"^###\s+(\d+)\.\s+(.+)\s*$")
# Playlist names may include spaces / punctuation (e.g. "2014 - 2018", "Classics & Religious").
SECTION_RE = re.compile(r"^##\s+\d+\.\s+From\s+(.+?)\s*$")
ARTIST_RE = re.compile(r"^-\s*Artist:\s+(.+)\s*$")
TRACK_RE = re.compile(r"^-\s*\[.\]\s+(.+?)\s+[—–-]\s+`")


def album_match_key(album: dict[str, Any]) -> tuple[str, str]:
    """Stable key across todo renumbering: (album-slug, primary-artist-slug)."""
    return (
        slugify(album.get("album") or ""),
        slugify(primary_artist(album.get("artist") or "")),
    )


def parse_todo(path: Path) -> list[dict[str, Any]]:
    if not path.is_file():
        raise FileNotFoundError(path)
    albums: list[dict[str, Any]] = []
    priority = "Unknown"
    current: dict[str, Any] | None = None

    def finish() -> None:
        nonlocal current
        if current:
            albums.append(current)
            current = None

    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        sec = SECTION_RE.match(line)
        if sec:
            finish()
            priority = sec.group(1)
            continue
        if line.startswith("## ") and "From " not in line:
            # stop before singles section
            if "no album" in line.casefold() or "singles" in line.casefold():
                finish()
                break
            continue
        head = HEADING_RE.match(line)
        if head:
            finish()
            num, album = head.group(1), head.group(2).strip()
            current = {
                "id": f"{priority.casefold()}-{num}-{slugify(album)}",
                "todo_num": int(num),
                "artist": "",
                "album": album,
                "priority": priority,
                "todo_tracks": [],
                "status": "pending",
                "query": "",
                "chosen": None,
                "candidates": [],
                "transfers": [],
                "download_dir": None,
                "error": None,
                "history": [{"at": utc_now(), "event": "parsed"}],
            }
            continue
        if not current:
            continue
        art = ARTIST_RE.match(line)
        if art:
            current["artist"] = art.group(1).strip()
            primary = primary_artist(current["artist"])
            current["query"] = f"{primary} {current['album']}".strip()
            continue
        tr = TRACK_RE.match(line)
        if tr:
            current["todo_tracks"].append(tr.group(1).strip())
    finish()
    return albums


# ---------------------------------------------------------------------------
# Queue JSON
# ---------------------------------------------------------------------------

def atomic_write_json(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data["updated_at"] = utc_now()
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(path)


def is_track(album: dict[str, Any]) -> bool:
    """A single wanted track (kind "track"), e.g. a region-locked YouTube video."""
    return album.get("kind") == "track"


def merge_inbox(data: dict[str, Any], inbox: Path = INBOX_JSONL) -> int:
    """Append entries other tools dropped in the inbox (one JSON object per line); consumes it."""
    if not inbox.is_file():
        return 0
    taken = inbox.with_suffix(".merging")
    inbox.replace(taken)  # writers append to a fresh inbox from here on
    have = {a.get("id") for a in data.get("albums", [])}
    added = 0
    for line in taken.read_text(encoding="utf-8").splitlines():
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if not isinstance(entry, dict) or not entry.get("id") or entry["id"] in have:
            continue
        data.setdefault("albums", []).append(entry)
        have.add(entry["id"])
        added += 1
    taken.unlink()
    return added


def load_or_bootstrap(queue_path: Path, todo_path: Path) -> dict[str, Any]:
    parsed = parse_todo(todo_path)
    if queue_path.is_file():
        data = json.loads(queue_path.read_text(encoding="utf-8"))
        by_id = {a["id"]: a for a in data.get("albums", [])}
        by_key: dict[tuple[str, str], dict[str, Any]] = {}
        for a in data.get("albums", []):
            by_key.setdefault(album_match_key(a), a)
        # merge any new albums from todo without wiping state.
        # Prefer id match; fall back to album+artist so renumbered todos keep status.
        albums = []
        used_old: set[int] = set()
        for a in parsed:
            old = by_id.get(a["id"])
            if old is None:
                old = by_key.get(album_match_key(a))
            if old is not None and id(old) not in used_old:
                used_old.add(id(old))
                old["id"] = a["id"]  # follow current todo numbering
                old["todo_num"] = a["todo_num"]
                old["todo_tracks"] = a["todo_tracks"]
                old["artist"] = a["artist"] or old.get("artist")
                old["album"] = a["album"]
                old["priority"] = a["priority"]
                old["query"] = a["query"] or old.get("query")
                albums.append(old)
            else:
                albums.append(a)
        # Single tracks routed in by ytm-queue-helper are not in the todo; keep them.
        albums += [a for a in data.get("albums", []) if is_track(a) and id(a) not in used_old]
        data["albums"] = albums
        data.setdefault("config", dict(DEFAULT_CONFIG))
        for k, v in DEFAULT_CONFIG.items():
            data["config"].setdefault(k, v)
        return data

    return {
        "updated_at": utc_now(),
        "config": dict(DEFAULT_CONFIG),
        "albums": parsed,
    }


def transfers_zero_queued(transfers: list[dict[str, Any]]) -> bool:
    """True when every transfer is still 0% and only waiting (not InProgress)."""
    if not transfers:
        return False
    avg = sum(float(t.get("percent") or 0) for t in transfers) / len(transfers)
    if avg > 0:
        return False
    return all(
        any(tok in (t.get("state") or "") for tok in ("Queued", "Requested", "Initializing"))
        for t in transfers
    )


def is_low_availability(album: dict[str, Any]) -> bool:
    """Peer queue stall / enqueue timeout / transfer fail — retry later."""
    if album.get("status") == "failed":
        return True  # retry peer/enqueue failures after fresher albums
    if album.get("status") != "downloading":
        return False
    return transfers_zero_queued(album.get("transfers") or [])


def defer_album_to_end(
    data: dict[str, Any],
    album: dict[str, Any],
    *,
    reason: str = "deferred_low_availability",
) -> None:
    """Reset album to pending and move it to the end of the queue list."""
    album["status"] = "pending"
    album["error"] = None
    album["transfers"] = []
    album["chosen"] = None
    album["candidates"] = []
    append_history(album, reason)
    albums = data.get("albums") or []
    data["albums"] = [a for a in albums if a is not album] + [album]


def defer_low_availability(data: dict[str, Any]) -> list[str]:
    """Move low-availability albums to pending at end of queue. Returns titles moved."""
    moved: list[str] = []
    # Snapshot first — defer_album_to_end mutates list order.
    targets = [a for a in list(data.get("albums") or []) if is_low_availability(a)]
    for album in targets:
        defer_album_to_end(data, album, reason="deferred_low_availability")
        moved.append(album.get("album") or album.get("id") or "?")
    return moved


def detect_completed_on_disk(data: dict[str, Any], downloads: Path) -> int:
    if not downloads.is_dir():
        return 0
    dirs = [p for p in downloads.iterdir() if p.is_dir()]
    marked = 0
    for album in data["albums"]:
        if album.get("status") == "completed" or is_track(album):
            continue
        name = album["album"].casefold()
        hit = None
        for d in dirs:
            dn = d.name.casefold()
            if name in dn or slugify(album["album"]) in slugify(d.name):
                # require at least one audio file
                audio = [f for f in d.rglob("*") if f.is_file() and f.suffix.casefold() in AUDIO_EXT]
                if audio:
                    hit = d
                    break
        if hit:
            album["status"] = "completed"
            album["download_dir"] = str(hit)
            album["error"] = None
            album.setdefault("history", []).append({"at": utc_now(), "event": "detected_on_disk"})
            marked += 1
    return marked


def append_history(album: dict[str, Any], event: str, **extra: Any) -> None:
    entry = {"at": utc_now(), "event": event}
    entry.update(extra)
    album.setdefault("history", []).append(entry)


# ---------------------------------------------------------------------------
# slskd API
# ---------------------------------------------------------------------------

class Slskd:
    def __init__(self, base: str, api_key: str) -> None:
        self.base = base.rstrip("/")
        self.api_key = api_key

    def _req(self, method: str, path: str, body: Any | None = None, timeout: float = 60) -> Any:
        data = None
        headers = {"X-API-Key": self.api_key, "Accept": "application/json"}
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        req = Request(self.base + path, data=data, headers=headers, method=method)
        try:
            with urlopen(req, timeout=timeout) as resp:
                raw = resp.read()
                if not raw:
                    return None
                return json.loads(raw.decode("utf-8"))
        except HTTPError as e:
            err_body = e.read().decode("utf-8", "replace")
            raise RuntimeError(f"HTTP {e.code} {path}: {err_body[:500]}") from e
        except URLError as e:
            raise RuntimeError(f"slskd unreachable: {e}") from e

    def logged_in(self) -> bool:
        app = self._req("GET", "/api/v0/application")
        return bool(app and app.get("server", {}).get("isLoggedIn"))

    def search(self, query: str, timeout_ms: int) -> dict[str, Any]:
        sid = str(uuid.uuid4())
        try:
            self._req(
                "POST",
                "/api/v0/searches",
                {"id": sid, "searchText": query, "timeout": timeout_ms},
            )
        except RuntimeError as e:
            # POST may return error text when disconnected
            raise
        # poll
        deadline = time.time() + (timeout_ms / 1000.0) + 25
        body: dict[str, Any] = {}
        while time.time() < deadline:
            body = self._req("GET", f"/api/v0/searches/{sid}?includeResponses=true") or {}
            if body.get("isComplete"):
                break
            time.sleep(1)
        if not body.get("isComplete"):
            # use whatever we have
            body = self._req("GET", f"/api/v0/searches/{sid}?includeResponses=true") or body
        return body

    def enqueue(self, username: str, files: list[dict[str, Any]]) -> Any:
        return self._req(
            "POST",
            f"/api/v0/transfers/downloads/{quote(username, safe='')}",
            files,
        )

    def downloads(self) -> list[dict[str, Any]]:
        data = self._req("GET", "/api/v0/transfers/downloads")
        return data if isinstance(data, list) else []

    def cancel_download(self, username: str, transfer_id: str, *, remove: bool = True) -> None:
        """Best-effort cancel of a single download transfer."""
        q = "remove=true" if remove else "remove=false"
        path = f"/api/v0/transfers/downloads/{quote(username, safe='')}/{quote(transfer_id, safe='')}?{q}"
        try:
            self._req("DELETE", path)
        except RuntimeError:
            pass

    def cancel_album_transfers(self, transfers: list[dict[str, Any]]) -> int:
        n = 0
        for t in transfers:
            tid = t.get("id")
            user = t.get("username") or t.get("user")
            if not tid or not user:
                continue
            self.cancel_download(str(user), str(tid), remove=True)
            n += 1
        return n


# ---------------------------------------------------------------------------
# Scoring
# ---------------------------------------------------------------------------

def folder_of(filename: str) -> str:
    n = filename.replace("/", "\\")
    parts = n.split("\\")
    return "\\".join(parts[:-1]) if len(parts) > 1 else ""


def basename(filename: str) -> str:
    n = filename.replace("/", "\\")
    return n.split("\\")[-1]


def is_audio(filename: str) -> bool:
    return Path(basename(filename)).suffix.casefold() in AUDIO_EXT


def collect_folders(search: dict[str, Any]) -> list[dict[str, Any]]:
    folders: dict[tuple[str, str], dict[str, Any]] = {}
    for resp in search.get("responses") or []:
        user = resp.get("username") or "?"
        free = resp.get("freeUploadSlots")
        if free is None and "hasFreeUploadSlot" in resp:
            free = 1 if resp.get("hasFreeUploadSlot") else 0
        speed = resp.get("uploadSpeed") or 0
        queue = resp.get("queueLength")
        for f in resp.get("files") or []:
            name = f.get("filename") or ""
            if not name or not is_audio(name):
                continue
            parent = folder_of(name)
            key = (user, parent.casefold())
            slot = folders.get(key)
            if not slot:
                slot = {
                    "user": user,
                    "folder": parent,
                    "free": free,
                    "speed": speed,
                    "queue": queue,
                    "files": [],
                }
                folders[key] = slot
            slot["files"].append({"filename": name, "size": f.get("size") or 0})
            # keep best speed seen
            if speed and speed > (slot["speed"] or 0):
                slot["speed"] = speed
    # dedupe files by basename keeping largest
    out = []
    for slot in folders.values():
        by_base: dict[str, dict[str, Any]] = {}
        for f in slot["files"]:
            b = basename(f["filename"]).casefold()
            if b not in by_base or f["size"] > by_base[b]["size"]:
                by_base[b] = f
        slot["files"] = list(by_base.values())
        out.append(slot)
    return out


def track_overlap(todo_tracks: list[str], files: list[dict[str, Any]]) -> float:
    if not todo_tracks:
        # no track list — treat as ok if we have a few audio files
        return 1.0 if len(files) >= 3 else (0.5 if files else 0.0)
    todo_norms = [norm_title(t) for t in todo_tracks]
    file_norms = [norm_title(basename(f["filename"])) for f in files]
    hits = 0
    for t in todo_norms:
        t_tok = tokens(t)
        if not t_tok:
            continue
        for fn in file_norms:
            f_tok = tokens(fn)
            if not f_tok:
                continue
            # require majority of track tokens in filename
            if len(t_tok & f_tok) >= max(1, (len(t_tok) + 1) // 2):
                hits += 1
                break
    return hits / len(todo_tracks)


def score_folder(album: dict[str, Any], folder: dict[str, Any], prefer_flac: bool) -> float:
    path = (folder["folder"] + "\\" + folder["user"]).casefold()
    artist = primary_artist(album.get("artist") or "").casefold()
    album_name = (album.get("album") or "").casefold()
    score = 0.0

    for tok in tokens(album_name):
        if tok in path:
            score += 2
    for tok in tokens(artist):
        if tok in path:
            score += 1.5

    files = folder["files"]
    n = len(files)
    # A track can sit in any album folder; only an album cares about the track count.
    todo_n = 0 if is_track(album) else len(album.get("todo_tracks") or [])
    overlap = track_overlap(album.get("todo_tracks") or [], files)
    score += overlap * 10

    if todo_n:
        # prefer track count close to todo list (or a bit more for full albums)
        ratio = n / max(todo_n, 1)
        if 0.8 <= ratio <= 2.5:
            score += 3
        elif ratio > 4:
            score -= 4  # art dumps / mega folders
        elif ratio < 0.4:
            score -= 2
    else:
        if 5 <= n <= 25:
            score += 2

    flac = sum(1 for f in files if basename(f["filename"]).casefold().endswith(".flac"))
    if prefer_flac and flac:
        score += min(3, flac / max(n, 1) * 3)

    if (folder.get("free") or 0) > 0:
        score += 1
    speed = folder.get("speed") or 0
    if speed >= 5_000_000:
        score += 2
    elif speed >= 1_000_000:
        score += 1

    folder["_score"] = score
    folder["_overlap"] = overlap
    return score


def track_files(album: dict[str, Any], files: list[dict[str, Any]], prefer_flac: bool) -> list[dict[str, Any]]:
    """The one file in a folder that is the wanted track (best format, then largest)."""
    title = (album.get("todo_tracks") or [album.get("title") or ""])[0]
    hits = [f for f in files if track_overlap([title], [f]) >= 1]
    hits.sort(key=lambda f: (prefer_flac and basename(f["filename"]).casefold().endswith(".flac"),
                             f.get("size") or 0), reverse=True)
    return hits[:1]


def pick_folder(
    album: dict[str, Any], search: dict[str, Any], min_score: float, min_overlap: float, prefer_flac: bool
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    folders = collect_folders(search)
    ranked = []
    for f in folders:
        score_folder(album, f, prefer_flac)
        ranked.append(f)
    ranked.sort(key=lambda f: (f.get("_score") or 0, f.get("speed") or 0), reverse=True)
    top = []
    for f in ranked[:5]:
        top.append(
            {
                "user": f["user"],
                "folder": f["folder"],
                "files": len(f["files"]),
                "score": round(f.get("_score") or 0, 2),
                "overlap": round(f.get("_overlap") or 0, 2),
                "speed": f.get("speed") or 0,
            }
        )
    if not ranked:
        return None, top
    best = ranked[0]
    if (best.get("_score") or 0) < min_score:
        return None, top
    if (best.get("_overlap") or 0) < min_overlap and album.get("todo_tracks"):
        return None, top
    return best, top


# ---------------------------------------------------------------------------
# Transfer tracking
# ---------------------------------------------------------------------------

def flatten_downloads(downloads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    files = []
    for u in downloads:
        for d in u.get("directories") or []:
            for f in d.get("files") or []:
                files.append(f)
    return files


def match_album_transfers(album: dict[str, Any], downloads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    chosen = album.get("chosen") or {}
    user = (chosen.get("user") or "").casefold()
    folder = (chosen.get("folder") or "").casefold().replace("/", "\\")
    out = []
    for f in flatten_downloads(downloads):
        fn = (f.get("filename") or "").replace("/", "\\")
        un = (f.get("username") or "").casefold()
        if user and un != user:
            continue
        if folder and folder not in fn.casefold():
            # also match by basename list
            names = {basename(x["filename"]).casefold() for x in (chosen.get("file_list") or [])}
            if names and basename(fn).casefold() not in names:
                continue
            if not names:
                continue
        out.append(
            {
                "id": f.get("id"),
                "username": f.get("username"),
                "filename": f.get("filename"),
                "state": f.get("state"),
                "percent": f.get("percentComplete") or 0,
                "size": f.get("size") or 0,
                "bytesTransferred": f.get("bytesTransferred") or 0,
            }
        )
    return out


def transfers_terminal(transfers: list[dict[str, Any]]) -> tuple[bool, bool]:
    """Return (all_done, any_failed)."""
    if not transfers:
        return False, False
    done = 0
    failed = 0
    for t in transfers:
        st = t.get("state") or ""
        if "Completed" in st and "Succeeded" in st:
            done += 1
        elif any(x in st for x in ("Completed", "Errored", "Cancelled", "Failed")) and "Succeeded" not in st:
            failed += 1
            done += 1  # finished somehow
        elif "Completed, Succeeded" in st:
            done += 1
    all_done = done >= len(transfers)
    any_failed = failed > 0 and done >= len(transfers)
    # also succeed if all succeeded
    all_ok = all(("Succeeded" in (t.get("state") or "")) for t in transfers)
    return all_done or all_ok, (failed > 0 and not all_ok)


def find_download_dir(album: dict[str, Any], downloads: Path) -> str | None:
    if not downloads.is_dir():
        return None
    # A track's album name says nothing about which download folder holds it.
    name = "" if is_track(album) else album["album"].casefold()
    chosen_folder = ((album.get("chosen") or {}).get("folder") or "").replace("\\", "/")
    leaf = chosen_folder.split("/")[-1].casefold() if chosen_folder else ""
    for d in downloads.iterdir():
        if not d.is_dir():
            continue
        dn = d.name.casefold()
        if (name and name in dn) or (leaf and leaf in dn):
            audio = [f for f in d.rglob("*") if f.is_file() and f.suffix.casefold() in AUDIO_EXT]
            if audio:
                return str(d)
    return None


# ---------------------------------------------------------------------------
# Main loop
# ---------------------------------------------------------------------------

def save(queue_path: Path, data: dict[str, Any]) -> None:
    atomic_write_json(queue_path, data)


_YT_MOD: Any = None


def youtube_fetch():
    """Lazy-load yt-public-fetch (hyphenated filename)."""
    global _YT_MOD
    if _YT_MOD is None:
        import importlib.util

        path = Path(__file__).with_name("yt-public-fetch.py")
        spec = importlib.util.spec_from_file_location("yt_public_fetch", path)
        if spec is None or spec.loader is None:
            raise RuntimeError(f"cannot load {path}")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _YT_MOD = mod
    return _YT_MOD


def youtube_already(album: dict[str, Any]) -> bool:
    """Skip only if we already saved files, or a recent empty attempt (cooldown)."""
    now = datetime.now(timezone.utc)
    for h in reversed(album.get("history") or []):
        if h.get("event") != "youtube_fallback":
            continue
        if int(h.get("downloaded") or 0) > 0:
            return True
        # cooldown empty/403 attempts so we don't hammer YouTube every restart
        at = h.get("at") or ""
        try:
            ts = datetime.strptime(at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            if (now - ts).total_seconds() < 24 * 3600:
                return True
        except ValueError:
            return True
        break
    return False


def try_youtube_fallback(
    data: dict[str, Any], album: dict[str, Any], queue_path: Path, *, force: bool = False
) -> str | None:
    """Public YouTube download when Soulseek missed or stalled. Returns 'completed' if files saved."""
    if is_track(album):  # routed here because YouTube won't serve it
        return None
    if not force and youtube_already(album):
        return None
    title = album.get("album") or ""
    # Cap huge compilations — probing 100 tracks gets us rate-limited fast.
    todo_n = len(album.get("todo_tracks") or [])
    limit = 25 if todo_n > 25 else 0
    print(f"   youtube fallback: {title}" + (f" (limit={limit})" if limit else ""))
    try:
        stats = youtube_fetch().fetch_album(
            title, exact=True, download=True, limit=limit or 0
        )
    except Exception as e:
        append_history(album, "youtube_fallback", error=str(e)[:240], downloaded=0)
        save(queue_path, data)
        print(f"   youtube error: {e}")
        return None
    append_history(
        album,
        "youtube_fallback",
        matched=stats.get("matched"),
        public=stats.get("public"),
        blocked=stats.get("blocked"),
        downloaded=stats.get("downloaded"),
    )
    downloaded = int(stats.get("downloaded") or 0)
    if downloaded > 0:
        album["status"] = "completed"
        album["error"] = None
        if stats.get("dest"):
            album["download_dir"] = stats["dest"]
            album["library_path"] = stats["dest"]
        print(
            f"   youtube saved {downloaded}/{stats.get('matched')} → {stats.get('dest')}"
        )
    else:
        print(
            f"   youtube none (matched={stats.get('matched')} public={stats.get('public')} "
            f"blocked={stats.get('blocked')}) — retry after 24h"
        )
    save(queue_path, data)
    return "completed" if downloaded > 0 else None


def process_album(
    api: Slskd,
    data: dict[str, Any],
    album: dict[str, Any],
    queue_path: Path,
    *,
    dry_run: bool,
) -> str:
    cfg = data["config"]
    print(f"\n== {album['priority']}: {album['artist']} — {album['album']} [{album['status']}]")

    if not api.logged_in():
        album["status"] = "failed"
        album["error"] = "slskd not logged in"
        append_history(album, "error", detail="not logged in")
        save(queue_path, data)
        raise SystemExit("slskd not logged in — fix credentials and restart")

    album["status"] = "searching"
    album["error"] = None
    append_history(album, "searching", query=album.get("query"))
    save(queue_path, data)

    query = album.get("query") or f"{primary_artist(album.get('artist') or '')} {album['album']}"
    print(f"   search: {query}")
    try:
        result = api.search(query, int(cfg["search_timeout_ms"]))
    except RuntimeError as e:
        album["status"] = "failed"
        album["error"] = str(e)
        append_history(album, "search_failed", detail=str(e))
        save(queue_path, data)
        return try_youtube_fallback(data, album, queue_path) or "failed"

    print(
        f"   results: files={result.get('fileCount')} responses={result.get('responseCount')} "
        f"state={result.get('state')}"
    )
    best, top = pick_folder(
        album,
        result,
        float(cfg["min_score"]),
        float(cfg["min_track_overlap"]),
        bool(cfg["prefer_flac"]),
    )
    album["candidates"] = top
    if not best:
        album["status"] = "needs_review"
        album["error"] = "no folder met score/overlap threshold"
        append_history(album, "needs_review", candidates=len(top))
        save(queue_path, data)
        print(f"   needs_review (top={top[:3]})")
        return try_youtube_fallback(data, album, queue_path) or "needs_review"

    audio_files = [f for f in best["files"] if is_audio(f["filename"])]
    if is_track(album):
        audio_files = track_files(album, audio_files, bool(cfg["prefer_flac"]))
    album["chosen"] = {
        "user": best["user"],
        "folder": best["folder"],
        "files": len(audio_files),
        "score": round(best.get("_score") or 0, 2),
        "overlap": round(best.get("_overlap") or 0, 2),
        "file_list": audio_files,
    }
    print(
        f"   chosen: {best['user']} :: {best['folder'][-90:]} "
        f"({len(audio_files)} audio, score={best.get('_score'):.1f}, overlap={best.get('_overlap'):.2f})"
    )

    if dry_run:
        # Keep pending so a live run can still enqueue this match.
        album["status"] = "pending"
        album["error"] = None
        append_history(album, "dry_run", chosen_user=best["user"], files=len(audio_files))
        save(queue_path, data)
        print("   dry-run: not enqueued (left pending)")
        return "dry_run"

    try:
        api.enqueue(best["user"], audio_files)
    except RuntimeError as e:
        album["status"] = "failed"
        album["error"] = f"enqueue failed: {e}"
        append_history(album, "enqueue_failed", detail=str(e))
        save(queue_path, data)
        return try_youtube_fallback(data, album, queue_path) or "failed"

    album["status"] = "queued"
    append_history(album, "enqueued", user=best["user"], files=len(audio_files))
    save(queue_path, data)

    album["status"] = "downloading"
    save(queue_path, data)
    return watch_download(api, data, album, queue_path)


def watch_download(
    api: Slskd,
    data: dict[str, Any],
    album: dict[str, Any],
    queue_path: Path,
) -> str:
    """Poll transfers until complete, fail, or auto-defer on 0% queue stall."""
    cfg = data["config"]
    poll = float(cfg.get("poll_sec") or 15)
    zero_limit = int(cfg.get("zero_progress_defer_polls") or 12)
    stall_limit = int(cfg.get("stall_fail_polls") or 40)
    stalled = 0
    zero_queued = 0
    last_pct = -1.0
    while True:
        try:
            transfers = match_album_transfers(album, api.downloads())
        except RuntimeError as e:
            album["error"] = str(e)
            save(queue_path, data)
            time.sleep(poll)
            continue
        album["transfers"] = transfers
        if transfers:
            avg = sum(float(t.get("percent") or 0) for t in transfers) / len(transfers)
            states: dict[str, int] = {}
            for t in transfers:
                st = t.get("state") or "?"
                states[st] = states.get(st, 0) + 1
            print(f"   progress avg={avg:.0f}% states={states}")
            if transfers_zero_queued(transfers):
                zero_queued += 1
            else:
                zero_queued = 0
            if avg == last_pct:
                stalled += 1
            else:
                stalled = 0
                last_pct = avg
        save(queue_path, data)

        done, failed = transfers_terminal(transfers)
        ddir = find_download_dir(album, DOWNLOADS)
        if ddir:
            album["download_dir"] = ddir

        if done and transfers:
            if failed:
                album["status"] = "failed"
                album["error"] = "one or more transfers failed"
                append_history(album, "failed")
            else:
                album["status"] = "completed"
                album["error"] = None
                if not album.get("download_dir"):
                    album["download_dir"] = find_download_dir(album, DOWNLOADS)
                append_history(album, "completed")
            save(queue_path, data)
            print(f"   done: {album['status']} dir={album.get('download_dir')}")
            if album["status"] == "failed":
                return try_youtube_fallback(data, album, queue_path) or "failed"
            return album["status"]

        if not transfers and album.get("download_dir"):
            album["status"] = "completed"
            append_history(album, "completed_from_disk")
            save(queue_path, data)
            return "completed"

        # 0% stuck in remote/local queue → defer to end (retry later)
        if zero_queued > zero_limit:
            cancelled = api.cancel_album_transfers(transfers)
            mins = (zero_limit * poll) / 60.0
            print(
                f"   deferred: 0% queued ~{mins:.0f}m "
                f"(cancelled={cancelled}) → youtube fallback"
            )
            if try_youtube_fallback(data, album, queue_path) == "completed":
                return "completed"
            defer_album_to_end(data, album, reason="deferred_zero_progress")
            save(queue_path, data)
            print("   deferred → end of queue")
            return "deferred"

        # Progressed but frozen mid-transfer → fail (not a peer-queue issue)
        if stalled > stall_limit and not transfers_zero_queued(transfers):
            album["status"] = "failed"
            album["error"] = "download stalled"
            append_history(album, "stalled")
            save(queue_path, data)
            print("   done: failed (stalled mid-transfer)")
            return try_youtube_fallback(data, album, queue_path) or "failed"

        time.sleep(poll)


def resume_active(api: Slskd, data: dict[str, Any], queue_path: Path) -> None:
    """Refresh queued/downloading albums from live transfers."""
    try:
        downloads = api.downloads()
    except RuntimeError:
        return
    for album in data["albums"]:
        if album.get("status") not in ("queued", "downloading"):
            continue
        transfers = match_album_transfers(album, downloads)
        album["transfers"] = transfers
        done, failed = transfers_terminal(transfers)
        ddir = find_download_dir(album, DOWNLOADS)
        if ddir:
            album["download_dir"] = ddir
        if done and transfers:
            album["status"] = "failed" if failed else "completed"
            append_history(album, "resumed_terminal", status=album["status"])
        elif transfers:
            album["status"] = "downloading"
        save(queue_path, data)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Slowly find albums via slskd")
    ap.add_argument("--todo", type=Path, default=TODO_MD)
    ap.add_argument("--queue", type=Path, default=QUEUE_JSON)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="Max albums to search this run (0=all)")
    ap.add_argument("--delay", type=float, default=None, help="Override delay_sec between albums")
    ap.add_argument("--bootstrap-only", action="store_true", help="Parse todo + write JSON and exit")
    ap.add_argument(
        "--defer-low-avail",
        action="store_true",
        help="Requeue failed/stalled low-availability albums at end of queue",
    )
    ap.add_argument(
        "--youtube-retry",
        action="store_true",
        help="Retry YouTube fallback for all Soulseek misses (ignores cooldown), then exit",
    )
    args = ap.parse_args(argv)

    env = load_env(ENV_FILE)
    api_key = env.get("SLSKD_API_KEY") or os.environ.get("SLSKD_API_KEY")
    if not api_key and not args.bootstrap_only:
        print("missing SLSKD_API_KEY in", ENV_FILE, file=sys.stderr)
        return 2

    data = load_or_bootstrap(args.queue, args.todo)
    inboxed = merge_inbox(data)
    if args.delay is not None:
        data["config"]["delay_sec"] = args.delay
    marked = detect_completed_on_disk(data, DOWNLOADS)
    if args.defer_low_avail:
        moved = defer_low_availability(data)
        print(f"deferred_low_avail={len(moved)}: {', '.join(moved[:12])}{'…' if len(moved) > 12 else ''}")
    save(args.queue, data)
    print(f"queue: {args.queue} albums={len(data['albums'])} marked_completed_on_disk={marked} inbox={inboxed}")

    if args.bootstrap_only:
        return 0

    if args.youtube_retry:
        for album in list(data["albums"]):
            hist = {h.get("event") for h in (album.get("history") or [])}
            deferred = bool(hist & {"deferred_zero_progress", "deferred_low_availability"})
            if album.get("status") in ("needs_review", "failed") or (
                album.get("status") == "pending" and deferred
            ):
                print(f"youtube retry: {album.get('album')}")
                try_youtube_fallback(data, album, args.queue, force=True)
        counts: dict[str, int] = {}
        for a in data["albums"]:
            counts[a.get("status") or "?"] = counts.get(a.get("status") or "?", 0) + 1
        print("\nsummary:", counts)
        return 0

    api = Slskd(API_BASE, api_key)
    if not api.logged_in():
        print("slskd is not logged in", file=sys.stderr)
        return 3

    resume_active(api, data, args.queue)

    # Finish any still-downloading album before starting new searches
    # (uses same auto-defer rules as a fresh download)
    for album in list(data["albums"]):
        if album.get("status") == "downloading":
            print(f"resuming download watch: {album['album']}")
            watch_download(api, data, album, args.queue)

    # Soulseek misses already on disk: try public YouTube once each
    if not args.dry_run:
        for album in list(data["albums"]):
            if youtube_already(album):
                continue
            hist = {h.get("event") for h in (album.get("history") or [])}
            deferred = bool(hist & {"deferred_zero_progress", "deferred_low_availability"})
            if album.get("status") in ("needs_review", "failed") or (
                album.get("status") == "pending" and deferred
            ):
                print(f"youtube backfill: {album.get('album')}")
                try_youtube_fallback(data, album, args.queue)

    searched = 0
    # Re-read list each round so deferred albums (moved to end) are not skipped oddly
    for album in data["albums"]:
        if merge_inbox(data):  # tracks routed in while we run land at the end of this list
            save(args.queue, data)
        if args.limit and searched >= args.limit:
            print(f"limit {args.limit} reached")
            break
        if album.get("status") not in ("pending",):
            continue
        process_album(api, data, album, args.queue, dry_run=args.dry_run)
        searched += 1
        if args.limit and searched >= args.limit:
            break
        delay = float(data["config"].get("delay_sec") or 45)
        # Still delay after deferred (status back to pending) so we don't hammer searches
        if delay > 0 and album.get("status") != "searching":
            print(f"   sleeping {delay:.0f}s before next album…")
            time.sleep(delay)

    # summary
    counts: dict[str, int] = {}
    for a in data["albums"]:
        st = a.get("status") or "?"
        counts[st] = counts.get(st, 0) + 1
    print("\nsummary:", counts)
    print("queue written:", args.queue)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
