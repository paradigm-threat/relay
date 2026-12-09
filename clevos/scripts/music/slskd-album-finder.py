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
SECTION_RE = re.compile(r"^##\s+\d+\.\s+From\s+(\w+)\s*$")
ARTIST_RE = re.compile(r"^-\s*Artist:\s+(.+)\s*$")
TRACK_RE = re.compile(r"^-\s*\[.\]\s+(.+?)\s+[—–-]\s+`")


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


def load_or_bootstrap(queue_path: Path, todo_path: Path) -> dict[str, Any]:
    parsed = parse_todo(todo_path)
    if queue_path.is_file():
        data = json.loads(queue_path.read_text(encoding="utf-8"))
        by_id = {a["id"]: a for a in data.get("albums", [])}
        # merge any new albums from todo without wiping state
        albums = []
        seen = set()
        for a in parsed:
            if a["id"] in by_id:
                old = by_id[a["id"]]
                # refresh static fields
                old["todo_tracks"] = a["todo_tracks"]
                old["artist"] = a["artist"] or old.get("artist")
                old["album"] = a["album"]
                old["priority"] = a["priority"]
                old["query"] = a["query"] or old.get("query")
                albums.append(old)
            else:
                albums.append(a)
            seen.add(a["id"])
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


def detect_completed_on_disk(data: dict[str, Any], downloads: Path) -> int:
    if not downloads.is_dir():
        return 0
    dirs = [p for p in downloads.iterdir() if p.is_dir()]
    marked = 0
    for album in data["albums"]:
        if album.get("status") == "completed":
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
    todo_n = len(album.get("todo_tracks") or [])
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
    name = album["album"].casefold()
    chosen_folder = ((album.get("chosen") or {}).get("folder") or "").replace("\\", "/")
    leaf = chosen_folder.split("/")[-1].casefold() if chosen_folder else ""
    for d in downloads.iterdir():
        if not d.is_dir():
            continue
        dn = d.name.casefold()
        if name in dn or (leaf and leaf in dn):
            audio = [f for f in d.rglob("*") if f.is_file() and f.suffix.casefold() in AUDIO_EXT]
            if audio:
                return str(d)
    return None


# ---------------------------------------------------------------------------
# Main loop
# ---------------------------------------------------------------------------

def save(queue_path: Path, data: dict[str, Any]) -> None:
    atomic_write_json(queue_path, data)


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
        return "failed"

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
        return "needs_review"

    audio_files = [f for f in best["files"] if is_audio(f["filename"])]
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
        return "failed"

    album["status"] = "queued"
    append_history(album, "enqueued", user=best["user"], files=len(audio_files))
    save(queue_path, data)

    # poll until done
    album["status"] = "downloading"
    save(queue_path, data)
    poll = float(cfg.get("poll_sec") or 15)
    stalled = 0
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
            avg = sum(t.get("percent") or 0 for t in transfers) / len(transfers)
            states: dict[str, int] = {}
            for t in transfers:
                st = t.get("state") or "?"
                states[st] = states.get(st, 0) + 1
            print(f"   progress avg={avg:.0f}% states={states}")
            if avg == last_pct:
                stalled += 1
            else:
                stalled = 0
                last_pct = avg
        save(queue_path, data)

        done, failed = transfers_terminal(transfers)
        # also check disk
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
            return album["status"]

        # if transfers vanished but files on disk, complete
        if not transfers and album.get("download_dir"):
            album["status"] = "completed"
            append_history(album, "completed_from_disk")
            save(queue_path, data)
            return "completed"

        if stalled > 40:  # ~10 min with no percent change
            album["status"] = "failed"
            album["error"] = "download stalled"
            append_history(album, "stalled")
            save(queue_path, data)
            return "failed"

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
    args = ap.parse_args(argv)

    env = load_env(ENV_FILE)
    api_key = env.get("SLSKD_API_KEY") or os.environ.get("SLSKD_API_KEY")
    if not api_key and not args.bootstrap_only:
        print("missing SLSKD_API_KEY in", ENV_FILE, file=sys.stderr)
        return 2

    data = load_or_bootstrap(args.queue, args.todo)
    if args.delay is not None:
        data["config"]["delay_sec"] = args.delay
    marked = detect_completed_on_disk(data, DOWNLOADS)
    save(args.queue, data)
    print(f"queue: {args.queue} albums={len(data['albums'])} marked_completed_on_disk={marked}")

    if args.bootstrap_only:
        return 0

    api = Slskd(API_BASE, api_key)
    if not api.logged_in():
        print("slskd is not logged in", file=sys.stderr)
        return 3

    resume_active(api, data, args.queue)

    # Finish any still-downloading album before starting new searches
    for album in data["albums"]:
        if album.get("status") == "downloading":
            print(f"resuming download watch: {album['album']}")
            # wait loop only
            cfg = data["config"]
            while album.get("status") == "downloading":
                transfers = match_album_transfers(album, api.downloads())
                album["transfers"] = transfers
                done, failed = transfers_terminal(transfers)
                ddir = find_download_dir(album, DOWNLOADS)
                if ddir:
                    album["download_dir"] = ddir
                save(args.queue, data)
                if done and transfers:
                    album["status"] = "failed" if failed else "completed"
                    append_history(album, "completed" if not failed else "failed")
                    save(args.queue, data)
                    break
                if ddir and not transfers:
                    album["status"] = "completed"
                    save(args.queue, data)
                    break
                time.sleep(float(cfg.get("poll_sec") or 15))

    searched = 0
    for album in data["albums"]:
        if args.limit and searched >= args.limit:
            print(f"limit {args.limit} reached")
            break
        if album.get("status") not in ("pending",):
            continue
        process_album(api, data, album, args.queue, dry_run=args.dry_run)
        searched += 1
        # delay before next search
        if args.limit and searched >= args.limit:
            break
        delay = float(data["config"].get("delay_sec") or 45)
        if delay > 0 and album.get("status") != "pending":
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
