#!/usr/bin/env python3
"""Slow download queue for the YouTube video playlists: Toddler first, then Baby and Alena, then the rest.

  yt-video-queue.py seed            add every video-playlist video from the catalogs (safe to repeat)
  yt-video-queue.py status          one-screen summary
  yt-video-queue.py pause | resume  resume also clears a back-off
  yt-video-queue.py allow ID ...    download these even if a size/length rule skipped them
  yt-video-queue.py report          per-playlist table, also saved next to the queue file
  yt-video-queue.py dry-run [N]     what is queued, plus a live size check of the first N videos
  yt-video-queue.py run [N]         work the queue in the foreground, stopping after N videos
  yt-video-queue.py serve           what the clevos-yt-video.service user service runs

Which videos are skipped is decided in yt-public-fetch.py (video_rule_skip, video_max_bytes).
Files are stored once under Videos/Youtube/<first playlist>/. Rows on Alena's playlists live in the
alena-videos catalog, the others in youtube-videos. Finished videos are copied to the private Bunny
video zone by upload-bunny.py. This queue is separate from the music queue (ytm-queue-helper.py) and
shares only its cookies and failure rules.
"""
from __future__ import annotations

import fcntl
import importlib.util
import json
import os
import random
import re
import shutil
import subprocess
import sys
import threading
import time
import traceback
from collections import Counter
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import music_ids  # noqa: E402


def load_script(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


fetch = load_script("yt_public_fetch", "yt-public-fetch.py")
helper = load_script("ytm_queue_helper", "ytm-queue-helper.py")
bunny = load_script("upload_bunny", "upload-bunny.py")
catalog = load_script("move_youtube_videos", "move-youtube-videos.py")

HOME = Path.home()
RELAY = Path("/home/ari/dev/relay")
HD = Path("/media/ari/HD")
VIDEO_ROOT = HD / "Videos/Youtube"
ALENA_REPO = RELAY / "alena-videos"
OTHER_REPO = RELAY / "youtube-videos"
MUSIC_REPOS = (RELAY / "clevos-music", RELAY / "clevos-vgm")
STATE_DIR = HOME / ".local/share/clevos/music"
STATE = STATE_DIR / "yt-video-queue.json"
LOG = STATE_DIR / "yt-video-queue.log"
REPORT = STATE_DIR / "yt-video-report.md"
COOKIES = HOME / ".config/clevos/ytm-cookies.txt"
OWN_COOKIES = HOME / ".config/clevos/yt-video-cookies.txt"

SETTINGS = {"daily_cap": 400, "min_gap": 45, "max_gap": 120, "min_free_gb": 200}
MAX_ATTEMPTS = 3
RETRY_SECS = 6 * 3600
SYNC_FIRST_SECS, SYNC_SECS = 600, 6 * 3600
NET_RE = re.compile(r"name resolution|getaddrinfo|network is unreachable|connection (?:refused|reset|aborted)"
                    r"|failed to establish|no route to host", re.I)
AGE_RE = re.compile(r"confirm your age|age.restricted", re.I)  # about one video, not about us
MAX_BLOCKS = 5
RECORD_LOCK = threading.Lock()  # both service threads update the same meta.yaml


def log(msg: str) -> None:
    line = f"{datetime.now().isoformat(timespec='seconds')} {msg}"
    print(line, flush=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


# ---- playlists and order -----------------------------------------------------------------------
def disk_free_gb() -> float:
    """Free space on the media disk; 0 while it is not mounted, which holds the queue."""
    return shutil.disk_usage(HD).free / 1e9 if os.path.ismount(HD) else 0


def is_alena(names: Any) -> bool:
    return any(n.startswith(("Toddler", "Baby")) or n == "Alena Flower Girl" for n in names)


def playlist_rank(name: str) -> tuple[int, str]:
    group = 0 if name.startswith("Toddler") else 1 if is_alena([name]) else 2
    return group, name.casefold()


def squash(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.casefold())


def folder_for(playlist: str, existing: list[str]) -> str:
    """Reuse a folder such as `ToddlerLearn` for "Toddler Learn"; otherwise the playlist's own name."""
    for name in existing:
        if squash(name) == squash(playlist):
            return name
    return fetch.ntfs_name(playlist).strip() or "Other"


def video_folders() -> list[str]:
    return sorted(p.name for p in VIDEO_ROOT.iterdir() if p.is_dir()) if VIDEO_ROOT.is_dir() else []


def repo_for(playlists: list[str]) -> Path:
    return ALENA_REPO if is_alena(playlists) else OTHER_REPO


def remote_for(playlists: list[str], video_id: str, suffix: str) -> str:
    return f"{'alena' if is_alena(playlists) else 'youtube'}/{video_id}{suffix.lower()}"


# ---- state -------------------------------------------------------------------------------------
def empty_state() -> dict[str, Any]:
    return {"paused": False, "strikes": 0, "backoff_until": 0, "backoff_reason": "", "next_at": 0,
            "day": "", "done_today": 0, "items": {}}


@contextmanager
def state(write: bool = True):
    """The queue file under a lock, so the CLI and both service threads never overwrite each other."""
    STATE.parent.mkdir(parents=True, exist_ok=True)
    with open(STATE.with_suffix(".lock"), "a+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        st = empty_state()
        if STATE.exists():
            st.update(json.loads(STATE.read_text(encoding="utf-8")))
        yield st
        if write:
            tmp = STATE.with_suffix(".tmp")
            tmp.write_text(json.dumps(st, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            os.replace(tmp, STATE)


def ordered(items: dict[str, dict]) -> list[dict]:
    return sorted(items.values(), key=lambda it: (playlist_rank(it["playlists"][0]), it.get("seq", 0)))


def next_item(st: dict, now: float) -> dict | None:
    for it in ordered(st["items"]):
        if it["status"] == "queued" and it.get("retry_at", 0) <= now:
            return it
    return None


# ---- seed --------------------------------------------------------------------------------------
def seed() -> Counter:
    wanted = catalog.video_playlists(catalog.load_kinds())
    if not wanted:
        raise SystemExit("no video playlists known; run classify-playlists.py first")
    on_disk = catalog.index_videos(VIDEO_ROOT)
    found: dict[str, dict] = {}
    seq = 0
    for repo in (ALENA_REPO, OTHER_REPO, *MUSIC_REPOS):
        for child, fields in catalog.iter_metas(repo):
            names = [n for n in catalog.playlist_names(fields) if n in wanted]
            vid = fields.get("youtube_id") or (child.name if len(child.name) == 11 else "")
            if not names or not vid:
                continue
            seq += 1
            row = found.setdefault(vid, {"id": vid, "title": "", "playlists": [], "seq": seq, "duration": 0})
            row["playlists"] = sorted(set(row["playlists"]) | set(names), key=playlist_rank)
            row["title"] = row["title"] or fields.get("title") or ""
            row["duration"] = row["duration"] or int(fields.get("duration_ms") or 0) / 1000
    # Alena's files that are on no playlist: nothing to download, but they get a Bunny copy too.
    # They are listed under their folder name, such as BabyMTV.
    for child, fields in catalog.iter_metas(ALENA_REPO):
        vid = fields.get("youtube_id") or child.name
        if vid not in found and vid in on_disk and not catalog.playlist_names(fields):
            seq += 1
            found[vid] = {"id": vid, "title": fields.get("title") or "", "playlists": [on_disk[vid].parent.name],
                          "seq": seq, "duration": int(fields.get("duration_ms") or 0) / 1000}
    count: Counter = Counter()
    with state() as st:
        for vid, row in found.items():
            old = st["items"].get(vid)
            if old:
                old["playlists"] = row["playlists"]
                count["kept"] += 1
                item = old
            else:
                item = {**row, "status": "queued", "reason": "", "upload": "", "attempts": 0}
                st["items"][vid] = item
                count["added"] += 1
            if vid in on_disk and item["status"] != "done":
                item.update(status="done", path=on_disk[vid].relative_to(HD).as_posix(),
                            bytes=on_disk[vid].stat().st_size, had=True, reason="")
                count["already on disk"] += 1
    return count


# ---- catalog -----------------------------------------------------------------------------------
def record(item: dict, info: dict, sha: str = "") -> None:
    """Write what we learned into the video catalog. A song in the music catalog keeps its own entry."""
    with RECORD_LOCK:
        _record(item, info, sha)


def _record(item: dict, info: dict, sha: str) -> None:
    repo = repo_for(item["playlists"])
    meta = repo / "data" / item["id"] / "meta.yaml"
    if meta.is_file():
        fields = catalog.read_fields(meta)
    else:
        fields = {"title": "", "artist": "", "album": "", "duration_ms": "0", "content_kind": "video",
                  "availability": "youtube", "shelf": "youtube-only", "source": "youtube", "path": "",
                  "content_sha256": "", "ipfs": "", "youtube_id": item["id"],
                  "playlists": " | ".join(item["playlists"]), "account_labels": ""}
    fields["youtube_id"] = item["id"]
    if info.get("title") and fields.get("title") in (None, "", item["id"]):
        fields["title"] = info["title"]
    if info.get("channel") and not fields.get("artist"):
        fields["artist"] = info["channel"]
    if info.get("duration") and int(fields.get("duration_ms") or 0) == 0:
        fields["duration_ms"] = str(int(info["duration"] * 1000))
    if item["status"] == "done" and item.get("path"):
        old = fields.get("path") or ""
        if old and old != item["path"] and Path(old).suffix.lower() not in fetch.VIDEO_SUFFIXES:
            fields["audio_path"] = old  # the sound-only copy we had before the video
        fields.update(path=item["path"], availability="local", shelf="matched", content_kind="video")
        if sha:
            fields["content_sha256"] = sha
    if item.get("upload") == "done":
        fields["bunny_path"] = item["remote"]
    fields.pop("_key", None)
    body = meta.with_suffix(".tmp")
    catalog.write_fields(body, fields)
    text = body.read_text(encoding="utf-8")
    body.unlink()
    music_ids.write_meta_text(meta, text)


def sync_alena_repo() -> None:
    """Commit new catalog records and push them to GitLab (origin) and Fleet (fleet, publicly readable).

    Only alena-videos has remotes; video files are never in it.
    """
    if not (ALENA_REPO / ".git").is_dir():
        return
    git = ["git", "-C", str(ALENA_REPO)]
    subprocess.run([*git, "add", "--", "data", "catalog/next_id"], check=False, capture_output=True)
    if subprocess.run([*git, "diff", "--cached", "--quiet"], check=False).returncode:
        subprocess.run([*git, "commit", "-q", "-m", "chore: record downloaded videos"], check=False, capture_output=True)
    remotes = subprocess.run([*git, "remote"], check=False, capture_output=True, text=True).stdout.split()
    for remote in remotes:
        try:
            push = subprocess.run([*git, "push", "-q", remote, "main"], check=False, capture_output=True, text=True,
                                  timeout=300, env={**os.environ, "GIT_SSH_COMMAND": "ssh -o BatchMode=yes"})
            failed = (push.stderr or "failed").strip()[-200:] if push.returncode else ""
            if failed:
                # Fleet's own mesh sync can move the branch first, so a "rejected" push may have worked.
                tips = [subprocess.run([*git, *args], check=False, capture_output=True, text=True,
                                       timeout=60).stdout.split()[:1]
                        for args in (("ls-remote", remote, "refs/heads/main"), ("rev-parse", "main"))]
                failed = "" if tips[0] and tips[0] == tips[1] else failed
            if failed:
                # Fleet's own mesh sync can move the branch first, so a "rejected" push may have worked.
                tips = [subprocess.run([*git, *args], check=False, capture_output=True, text=True,
                                       timeout=60).stdout.split()[:1]
                        for args in (("ls-remote", remote, "refs/heads/main"), ("rev-parse", "main"))]
                failed = "" if tips[0] and tips[0] == tips[1] else failed
        except subprocess.TimeoutExpired:
            failed = "timed out"
        log(f"alena-videos push to {remote} failed: {failed}" if failed else f"alena-videos catalog pushed to {remote}")


# ---- downloads ---------------------------------------------------------------------------------
def js_runtime() -> str | None:
    node = shutil.which("node") or str(HOME / ".nvm/versions/node/v24.11.1/bin/node")
    return f"node:{node}" if Path(node).exists() else None


def cookies() -> Path | None:
    """Our own copy of the shared cookies, renewed when the browser extension exports newer ones.

    yt-dlp rewrites its cookie file after every run, so two queues must not share one file.
    """
    if not COOKIES.exists():
        return None
    if not OWN_COOKIES.exists() or OWN_COOKIES.stat().st_mtime < COOKIES.stat().st_mtime:
        tmp = OWN_COOKIES.with_suffix(".tmp")
        tmp.touch(mode=0o600)
        tmp.write_bytes(COOKIES.read_bytes())
        os.replace(tmp, OWN_COOKIES)
    return OWN_COOKIES


def wait_until(st: dict, now: float, free_gb: float) -> tuple[float, str]:
    """(time to try again, why) - the time is in the past when a download may start now."""
    if st["paused"]:
        return now + 30, "paused"
    if not free_gb:
        return now + 60, "the media disk is not mounted"
    if free_gb < SETTINGS["min_free_gb"]:
        return now + 600, f"only {free_gb:.0f} GB free (keeping {SETTINGS['min_free_gb']} GB)"
    if st["backoff_until"] > now:
        return st["backoff_until"], f"back-off: {st['backoff_reason']}"
    if st["day"] == date.today().isoformat() and st["done_today"] >= SETTINGS["daily_cap"]:
        tomorrow = datetime.combine(date.today() + timedelta(days=1), datetime.min.time()).timestamp()
        return tomorrow, f"daily limit of {SETTINGS['daily_cap']} reached"
    return st["next_at"], "gap between videos"


def settle(st: dict, item: dict, res: dict, now: float, oembed=None) -> str:
    """Apply one download result to the queue. Returns the item's new status."""
    st["next_at"] = now + random.uniform(SETTINGS["min_gap"], SETTINGS["max_gap"])
    info = res.get("info") or {}
    if info.get("title"):
        item["title"] = info["title"]
    if info.get("duration"):
        item["duration"] = info["duration"]
    reason = res.get("reason") or ""
    if res.get("ok"):
        st["strikes"] = 0
        st["done_today"] += 1
        item.update(status="done", reason="", bytes=res["bytes"], height=res.get("height", 0),
                    path=Path(res["path"]).relative_to(HD).as_posix(), done_at=int(now))
    elif res.get("skipped"):
        st["strikes"] = 0
        item.update(status="skipped", kind=res["kind"], reason=reason, bytes=res.get("bytes", 0))
    elif AGE_RE.search(reason):
        item.update(status="failed", reason=reason[:240])
    elif helper.BLOCKED_RE.search(reason):
        # Try a different video after the back-off, so one bad video cannot use up all three strikes.
        item["blocks"] = item.get("blocks", 0) + 1
        st["strikes"] += 1
        st["backoff_until"] = now + min(3600 * 2 ** (st["strikes"] - 1), 86400)
        st["backoff_reason"] = reason[:200]
        st["paused"] = st["strikes"] >= 3
        item["retry_at"] = now + RETRY_SECS
        item["status"] = "queued" if item["blocks"] < MAX_BLOCKS else "failed"
        item["reason"] = reason[:240]
    elif NET_RE.search(reason):
        st["backoff_until"], st["backoff_reason"] = now + 600, reason[:200]
        item["status"] = "queued"
    else:
        verdict = helper.classify_failure(reason, (oembed or helper.oembed_fetch)(item["id"]), False)
        item["attempts"] = item.get("attempts", 0) + 1
        item["reason"] = reason[:240]
        if verdict == "failed" and item["attempts"] < MAX_ATTEMPTS:
            item.update(status="queued", retry_at=now + RETRY_SECS)
        else:
            item["status"] = verdict
    return item["status"]


def download_one(vid: str) -> str:
    with state() as st:
        item = st["items"][vid]
        item["status"] = "downloading"
        if st["day"] != date.today().isoformat():
            st["day"], st["done_today"] = date.today().isoformat(), 0
        item = dict(item)
    dest = VIDEO_ROOT / folder_for(item["playlists"][0], video_folders())
    try:
        res = fetch.yt_download_video(
            vid, dest, playlists=item["playlists"], cookies_file=cookies(),
            js_runtime=js_runtime(), force=bool(item.get("allow")), staging=VIDEO_ROOT / ".incoming")
    except Exception as exc:  # noqa: BLE001 - one bad video must not stop the queue
        log(f"error {vid}: {exc!r}\n{traceback.format_exc().rstrip()}")
        res = {"ok": False, "reason": f"script error: {exc!r}"}
    sha = bunny.file_sha256(Path(res["path"])) if res.get("ok") else ""
    with state() as st:
        item = st["items"][vid]
        status = settle(st, item, res, time.time())
        if sha:
            item["sha256"] = sha
        if st["paused"]:
            log("paused after 3 refusals from YouTube; refresh the cookies, then run: yt-video-queue.py resume")
        item = dict(item)
    if status in ("done", "skipped"):
        record(item, res.get("info") or {}, sha)
    size = f" {item.get('bytes', 0) / 1e6:.0f} MB" if item.get("bytes") else ""
    log(f"{status} {vid} [{item['playlists'][0]}] {item['title'][:70]}{size}"
        + (f" - {res.get('reason')}" if res.get("reason") else ""))
    return status


# ---- uploads -----------------------------------------------------------------------------------
def upload_skip(item: dict) -> str:
    """Why a file we already have stays off Bunny (same limits as downloads), or ""."""
    if item.get("allow"):
        return ""
    rule = fetch.video_rule_skip(item.get("title") or Path(item["path"]).stem, item.get("duration") or 0)
    if rule:
        return rule[1]
    limit = fetch.video_max_bytes(item["playlists"])
    if item.get("bytes", 0) > limit:
        return f"{item['bytes'] / fetch.GB:.2f} GB (limit {limit / fetch.GB:.0f} GB)"
    return ""


def next_upload(st: dict, now: float) -> dict | None:
    for it in ordered(st["items"]):
        if it["status"] == "done" and it.get("upload", "") in ("", "retry") and it.get("upload_at", 0) <= now:
            return it
    return None


def file_seconds(path: Path) -> float:
    proc = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                          capture_output=True, text=True, check=False, timeout=120)
    try:
        return float(proc.stdout.strip())
    except ValueError:
        return 0


def upload_one(env: dict[str, str], vid: str) -> str:
    with state(write=False) as st:
        item = dict(st["items"][vid])
    src = HD / item["path"]
    sha = item.get("sha256") or ""
    result, why = "done", ""
    remote = remote_for(item["playlists"], vid, src.suffix)
    started = time.time()
    if not src.is_file():
        result, why = "missing", "file is no longer on disk"
    else:
        item["bytes"] = src.stat().st_size
        item["duration"] = item.get("duration") or file_seconds(src)
        why = upload_skip(item)
        if why:
            result = "skipped"
        elif remote not in bunny.video_done():
            try:
                sha = sha or bunny.file_sha256(src)
                bunny.upload_video(env, remote, src, sha)
            except (RuntimeError, OSError) as exc:
                result, why = "retry", str(exc)[:200]
    with state() as st:
        live = st["items"][vid]
        live.update(upload=result, upload_reason=why, bytes=item.get("bytes", 0), duration=item.get("duration", 0))
        if sha:
            live["sha256"] = sha
        if result == "done":
            live["remote"] = remote
        elif result == "retry":
            live["upload_at"] = time.time() + 900
        item = dict(live)
    if result == "done":
        record(item, {}, sha)
    secs = max(time.time() - started, 0.1)
    log(f"upload {result} {vid} {item.get('bytes', 0) / 1e6:.0f} MB in {secs:.0f}s" + (f" - {why}" if why else ""))
    return result


def upload_loop(stop: threading.Event) -> None:
    while not stop.is_set():
        try:
            if not bunny.VIDEO_ENV.exists():
                stop.wait(60)
                continue
            with state(write=False) as st:
                item = None if st["paused"] or not disk_free_gb() else next_upload(st, time.time())
            if not item:
                stop.wait(20)
                continue
            if upload_one(bunny.load_env(bunny.VIDEO_ENV), item["id"]) == "retry":
                stop.wait(60)
        except Exception as exc:  # noqa: BLE001
            log(f"upload error: {exc!r}\n{traceback.format_exc().rstrip()}")
            stop.wait(60)


# ---- running -----------------------------------------------------------------------------------
def recover() -> None:
    with state() as st:
        for it in st["items"].values():
            if it["status"] == "downloading":
                it["status"] = "queued"
    if disk_free_gb():
        shutil.rmtree(VIDEO_ROOT / ".incoming", ignore_errors=True)


def work(limit: int = 0) -> None:
    """Download until `limit` videos were handled (0 = keep serving)."""
    handled, said, drained = 0, "", False
    sync_at = time.time() + SYNC_FIRST_SECS  # soon after a start, because this machine is off at night
    while not limit or handled < limit:
        now = time.time()
        with state(write=False) as st:
            when, why = wait_until(st, now, disk_free_gb())
            item = next_item(st, now)
            left = sum(it["status"] == "queued" or (it["status"] == "done" and it.get("upload", "") in ("", "retry"))
                       for it in st["items"].values())
        if not limit and (now >= sync_at or (not left and not drained)):
            report()
            sync_alena_repo()
            sync_at = now + SYNC_SECS
        drained = not left
        if when > now:
            if why != said and why != "gap between videos":
                log(f"waiting: {why}")
            said = why
            time.sleep(min(when - now, 15))
            continue
        if not item:
            if limit:
                return
            time.sleep(30)
            continue
        said = ""
        download_one(item["id"])
        handled += 1


# ---- reporting ---------------------------------------------------------------------------------
def status() -> None:
    with state(write=False) as st:
        items = list(st["items"].values())
        when, why = wait_until(st, time.time(), disk_free_gb())
    count = Counter(it["status"] for it in items)
    up = Counter(it.get("upload") or "waiting" for it in items if it["status"] == "done")
    print(f"{len(items)} videos: " + ", ".join(f"{v} {k}" for k, v in count.most_common()))
    print("uploads: " + ", ".join(f"{v} {k}" for k, v in up.most_common()))
    print(f"downloaded today: {st['done_today'] if st['day'] == date.today().isoformat() else 0}"
          f" of {SETTINGS['daily_cap']}; free: {disk_free_gb():.0f} GB")
    if when > time.time():
        print(f"next: {datetime.fromtimestamp(when).strftime('%a %H:%M:%S')} ({why})")
    for it in items:
        if it["status"] == "downloading":
            print(f"now: {it['id']} [{it['playlists'][0]}] {it['title'][:70]}")


def report() -> str:
    with state(write=False) as st:
        items = ordered(st["items"])
    names = sorted({n for it in items for n in it["playlists"]}, key=playlist_rank)
    lines = [f"# YouTube video playlists, {datetime.now().strftime('%Y-%m-%d %H:%M')}", "",
             "A video on several playlists is counted in each; the total row counts it once.", "",
             "| Playlist | Videos | Saved | On Bunny | Skipped | Gone | Region-locked | Failed | Waiting |",
             "|---|---|---|---|---|---|---|---|---|"]

    def row(label: str, rows: list[dict]) -> str:
        c = Counter(it["status"] for it in rows)
        up = sum(it.get("upload") == "done" for it in rows)
        return (f"| {label} | {len(rows)} | {c['done']} | {up} | {c['skipped']} | {c['gone']} | {c['locked']} | "
                f"{c['failed']} | {c['queued'] + c['downloading']} |")

    lines += [row(n, [it for it in items if n in it["playlists"]]) for n in names] + [row("**All**", items)]
    for title, pick, why in (
        ("Skipped by the size and length rules", lambda it: it["status"] == "skipped", "reason"),
        ("Saved here but kept off Bunny", lambda it: it.get("upload") == "skipped", "upload_reason"),
        ("Failed", lambda it: it["status"] == "failed", "reason"),
        ("No longer available", lambda it: it["status"] in ("gone", "locked"), "reason"),
    ):
        rows = [it for it in items if pick(it)]
        if rows:
            lines += ["", f"## {title} ({len(rows)})", ""]
            lines += [f"- `{it['id']}` {it.get('title') or '(no title)'} [{it['playlists'][0]}]: {it.get(why, '')}"
                      for it in rows]
    text = "\n".join(lines) + "\n"
    REPORT.write_text(text, encoding="utf-8")
    return text


def dry_run(check: int) -> None:
    with state(write=False) as st:
        items = ordered(st["items"])
    todo = [it for it in items if it["status"] == "queued"]
    print(f"{len(items)} videos, {len(todo)} to download, {len(items) - len(todo)} already settled; order:")
    for name, n in Counter(it["playlists"][0] for it in todo).items():
        print(f"  {n:4} {name} -> {folder_for(name, video_folders())}/ ({repo_for([name]).name})")
    total = 0
    for it in todo[:check]:
        res = fetch.yt_download_video(
            it["id"], VIDEO_ROOT / folder_for(it["playlists"][0], video_folders()), playlists=it["playlists"],
            cookies_file=cookies(), js_runtime=js_runtime(), dry_run=True,
            staging=VIDEO_ROOT / ".incoming-dry")
        total += res.get("bytes", 0) if res.get("ok") else 0
        verdict = f"{res['bytes'] / 1e6:.0f} MB at {res.get('height', 0)}p" if res.get("ok") else res.get("reason", "")
        print(f"  {it['id']} {((res.get('info') or {}).get('title') or it['title'])[:60]}: {verdict}", flush=True)
        time.sleep(random.uniform(3, 8))
    if check:
        shutil.rmtree(VIDEO_ROOT / ".incoming-dry", ignore_errors=True)
        print(f"checked {min(check, len(todo))}: {total / 1e6:.0f} MB to download")


def main(argv: list[str]) -> int:
    cmd, args = (argv[0] if argv else "status"), argv[1:]
    if cmd == "seed":
        print(", ".join(f"{v} {k}" for k, v in seed().items()) or "nothing found")
    elif cmd in ("pause", "resume"):
        with state() as st:
            st["paused"] = cmd == "pause"
            if cmd == "resume":
                st.update(strikes=0, backoff_until=0, backoff_reason="")
        log(f"{cmd}d")
    elif cmd == "allow":
        with state() as st:
            for vid in args:
                it = st["items"].get(vid)
                if not it:
                    print(f"{vid}: not in the queue")
                    continue
                it["allow"] = True
                if it["status"] == "done":
                    it["upload"] = "" if it.get("upload") == "skipped" else it.get("upload", "")
                else:
                    it.update(status="queued", retry_at=0, attempts=0)
                print(f"{vid}: allowed ({it['title'][:60]})")
    elif cmd == "report":
        print(report())
    elif cmd == "status":
        status()
    elif cmd == "dry-run":
        dry_run(int(args[0]) if args else 0)
    elif cmd in ("run", "serve"):
        with open(STATE_DIR / "yt-video-queue.worker.lock", "a+") as only:
            try:
                fcntl.flock(only, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise SystemExit("the queue is already running (clevos-yt-video.service?)")
            recover()
            stop = threading.Event()
            up = threading.Thread(target=upload_loop, args=(stop,), daemon=True)
            if cmd == "serve":
                log("service started")
                up.start()
            work(int(args[0]) if cmd == "run" and args else 0)
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
