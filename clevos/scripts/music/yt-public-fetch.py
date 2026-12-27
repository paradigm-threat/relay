#!/usr/bin/env python3
"""Probe public YouTube availability and optionally download audio via yt-dlp.

Feasibility notes
-----------------
- YouTube Music library rows often share a videoId that also exists on
  youtube.com. Those can be fetched with yt-dlp when the watch page is public.
- Music-subscription / region / age-gated / removed videos fail the probe —
  treat as not publicly fetchable (no converter-site fallback).
- Prefer yt-dlp over third-party "youtube to mp3" websites (malware/ToS).
- Output lands under Music/Library/<Artist>/<Album>/ for promote/ingest parity.

Examples
--------
  # Probe struggling queue albums (deferred/failed), no download
  yt-public-fetch.py --from-queue --probe-only

  # Download first public hits for Colony
  yt-public-fetch.py --album Colony --limit 3

  # Explicit ids
  yt-public-fetch.py --ids W6qAvseaIY0,s-M-iN5BVIo --download
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from proc_watchdog import run_watched  # noqa: E402
from audio_ext import MEDIA_EXT, fix_ext  # noqa: E402
from artist_credit import dedupe_artist  # noqa: E402

HOME = Path.home()
MERGED = Path("/media/ari/HD/Music/ytm-metadata-export/library/merged")
QUEUE = HOME / ".local/share/clevos/music/album-queue.json"
OUT_ROOT = Path("/media/ari/HD/Music/Library")
LOG = HOME / ".local/share/clevos/music/yt-public-fetch.log"

SAFE = re.compile(r"[^\w\s\-&.()'\[\]]+", re.UNICODE)

# Distro yt-dlp lags YouTube changes (stale builds 403); prefer the self-updated release.
_LOCAL_YT_DLP = HOME / ".local/bin/yt-dlp"
YT_DLP = str(_LOCAL_YT_DLP) if _LOCAL_YT_DLP.is_file() else "yt-dlp"


def log(msg: str) -> None:
    line = msg.rstrip()
    print(line, flush=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


NTFS_RESERVED = re.compile(r"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])((?:\..*)?)$", re.I)
# Fields yt-dlp may put in an output path; rewritten before the filename is built.
PATH_FIELDS = "artist,creator,uploader,album,track,title"
NTFS_META_ARGS = [
    "--replace-in-metadata", PATH_FIELDS, r"^[\s.]+$", "_",
    "--replace-in-metadata", PATH_FIELDS, r"[\s.]+$", "",
    "--replace-in-metadata", PATH_FIELDS, r"(?i)^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])((?:\..*)?)$", r"\1_\2",
]


def ntfs_name(text: str) -> str:
    """One path component the HD (NTFS via fuseblk) accepts: EINVAL on trailing "."/" ",
    reserved device names, control characters and <>:"/\\|?*."""
    s = re.sub(r'[\x00-\x1f<>:"/\\|?*]+', " ", text or "").strip().rstrip(". ")
    return NTFS_RESERVED.sub(r"\1_\2", s) or "Unknown"


def slug_path(text: str) -> str:
    return ntfs_name(SAFE.sub("", text or "").strip()[:120])


def load_tracks() -> list[dict[str, Any]]:
    path = MERGED / "tracks.jsonl"
    rows = []
    with path.open(encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def artist_str(track: dict[str, Any]) -> str:
    arts = track.get("artists") or []
    if isinstance(arts, str):
        return arts
    names = []
    for a in arts:
        if isinstance(a, dict) and a.get("name"):
            names.append(str(a["name"]))
        elif isinstance(a, str):
            names.append(a)
    return dedupe_artist(", ".join(names)) if names else "Unknown"


def album_artist_for(tracks: list[dict[str, Any]]) -> str:
    """One folder per album: dominant first artist, else Various Artists."""
    from collections import Counter

    firsts = Counter(artist_str(t).split(",")[0].strip() for t in tracks)
    if not firsts:
        return "Unknown"
    top, n = firsts.most_common(1)[0]
    return top if n * 2 > len(tracks) else "Various Artists"


def tracks_for_album(
    tracks: list[dict[str, Any]], album_substr: str, *, exact: bool = False
) -> list[dict[str, Any]]:
    needle = album_substr.casefold().strip()
    out = []
    for t in tracks:
        alb = (t.get("album") or "")
        hay = alb.casefold().strip()
        hit = hay == needle if exact else (needle in hay)
        if hit and (t.get("videoId") or "").strip():
            out.append(t)
    # stable unique by videoId
    seen: set[str] = set()
    uniq = []
    for t in out:
        vid = t["videoId"].strip()
        if vid in seen:
            continue
        seen.add(vid)
        uniq.append(t)
    return uniq


def struggle_albums(queue_path: Path) -> list[str]:
    data = json.loads(queue_path.read_text(encoding="utf-8"))
    names: list[str] = []
    for a in data.get("albums") or []:
        ev = {h.get("event") for h in (a.get("history") or [])}
        if a.get("status") in ("failed", "needs_review") or ev & {
            "deferred_zero_progress",
            "deferred_low_availability",
        }:
            names.append(a.get("album") or "")
    return [n for n in names if n]


def yt_probe(video_id: str) -> dict[str, Any]:
    """Return {ok, reason, title} — oembed first (fast public check), then yt-dlp."""
    import urllib.error
    import urllib.parse
    import urllib.request

    watch = f"https://www.youtube.com/watch?v={video_id}"
    oembed = "https://www.youtube.com/oembed?" + urllib.parse.urlencode(
        {"url": watch, "format": "json"}
    )
    try:
        with urllib.request.urlopen(oembed, timeout=20) as resp:
            meta = json.loads(resp.read().decode("utf-8"))
        title = meta.get("title") or ""
        # oembed 200 ⇒ publicly embeddable (not private / not pure music-session)
        return {"ok": True, "reason": "oembed", "videoId": video_id, "title": title}
    except urllib.error.HTTPError as e:
        # 401/403 = embedding disabled, which is often still a public watch page.
        if e.code == 404:
            return {"ok": False, "reason": f"oembed HTTP {e.code}", "videoId": video_id}
    except Exception as e:
        # fall through to yt-dlp
        _ = e

    cmd = [
        YT_DLP,
        "--skip-download",
        "--ignore-no-formats-error",
        "--no-warnings",
        "--print",
        "%(title)s\t%(availability)s",
        watch,
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=90)
    except subprocess.TimeoutExpired:
        return {"ok": False, "reason": "timeout", "videoId": video_id}
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip().splitlines()
        reason = err[-1] if err else f"exit {proc.returncode}"
        return {"ok": False, "reason": reason[:240], "videoId": video_id}
    line = (proc.stdout or "").strip().splitlines()
    if not line:
        return {"ok": False, "reason": "empty probe", "videoId": video_id}
    parts = line[-1].split("\t")
    title = parts[0] if parts else ""
    availability = parts[1] if len(parts) > 1 else "public"
    blocked = {"private", "premium_only", "subscriber_only", "needs_auth", "unavailable"}
    if (availability or "").casefold() in blocked:
        return {
            "ok": False,
            "reason": f"availability={availability}",
            "videoId": video_id,
            "title": title,
        }
    return {
        "ok": True,
        "reason": availability or "yt-dlp",
        "videoId": video_id,
        "title": title,
    }


# yt-dlp prints a progress line every few hundred ms while bytes flow; ffmpeg's mp3
# encode of even an hour of audio finishes well inside this.
STALL_SECS = 240


def _yt_dlp_download(cmd: list[str], *, max_secs: float = 600, progress_files=lambda: ()) -> tuple[int, str, str]:
    code, stdout, stderr, timed_out = run_watched(
        cmd, max_secs=max_secs, stall_secs=STALL_SECS, progress_files=progress_files)
    if timed_out:
        return code, timed_out, ""
    if code == 0:
        return 0, "", stdout
    err = [ln for ln in (stderr or stdout or "").strip().splitlines() if not ln.startswith("[download]")]
    return code, (err[-1] if err else "download failed")[:240], ""


# Printed after the mp3 is in place, so one request yields both the file and its tags.
INFO_FIELDS = ("filepath", "title", "artist", "album", "duration")
INFO_PRINT = "after_move:" + "\t".join([
    "%(filepath)s", "%(track,title)s", "%(artist,creator,uploader)s", "%(album|)s", "%(duration|0)s",
])


def yt_download(
    video_id: str,
    dest_dir: Path,
    *,
    cookies_file: Path | None = None,
    js_runtime: str | None = None,
    stem: str | None = None,
    subdir: str | None = None,
    max_secs: float = 1200,
) -> dict[str, Any]:
    """Download one video's audio as mp3 into dest_dir.

    `max_secs` bounds all attempts together; each attempt is also killed after
    STALL_SECS without any output or file growth.

    cookies_file (Netscape jar from a signed-in session) and js_runtime (e.g.
    "node") are tried first when given; `stem` replaces the YouTube title in
    the filename (the "[id]" suffix is always kept so reruns can skip it).
    `subdir` is a yt-dlp template under dest_dir (e.g. "%(artist)s/%(album)s")
    for when the caller has no metadata. The result's "info" holds YouTube's
    title/artist/album/duration for the downloaded file.
    """
    dest_dir.mkdir(parents=True, exist_ok=True)
    # Note: Path.glob treats [] as a character class — match literally instead.
    pattern = "**/*.mp3" if subdir else "*.mp3"
    existing = [p for p in dest_dir.glob(pattern) if f"[{video_id}]" in p.name]
    if existing:
        return {"ok": True, "videoId": video_id, "path": str(existing[0]), "skipped": True}
    url = f"https://www.youtube.com/watch?v={video_id}"
    name = (slug_path(stem)[:180] if stem else "%(track,title).180B") + " [%(id)s].%(ext)s"
    outtmpl = str(dest_dir / subdir / name) if subdir else str(dest_dir / name)
    runtime = ["--js-runtimes", js_runtime] if js_runtime else []
    variants: list[list[str]] = []
    if cookies_file:
        variants.append(["-f", "ba/b", "--cookies", str(cookies_file), *runtime])
    variants += [
        ["-f", "ba/b", *runtime],
        ["-f", "18/ba/b", "--extractor-args", "youtube:player_client=tv_embedded", *runtime],
    ]
    if not cookies_file:
        variants.append(["-f", "ba/b", "--cookies-from-browser", "firefox"])
    attempts: list[list[str]] = []
    for extra in variants:
        attempts.append(
            [
                YT_DLP,
                "-x",
                "--audio-format",
                "mp3",
                "--audio-quality",
                "0",
                "--no-warnings",
                "--no-continue",
                "--newline",
                "--progress",
                "--print",
                INFO_PRINT,
                *NTFS_META_ARGS,
                *extra,
                "-o",
                outtmpl,
                "--no-playlist",
                url,
            ]
        )

    def partials() -> list[Path]:
        try:
            return [Path(e.path) for e in os.scandir(dest_dir) if f"[{video_id}]" in e.name]
        except OSError:
            return []

    deadline = time.monotonic() + max_secs
    last_err = "download failed"
    for cmd in attempts:
        left = deadline - time.monotonic()
        if left < 30:
            break
        code, err, out = _yt_dlp_download(cmd, max_secs=left, progress_files=partials)
        if code == 0:
            info: dict[str, str] = {}
            for line in out.splitlines():
                parts = line.split("\t")
                if len(parts) == len(INFO_FIELDS) and Path(parts[0]).suffix.lower() in MEDIA_EXT:
                    info = {k: ("" if v == "NA" else v) for k, v in zip(INFO_FIELDS, parts)}
            got = sorted(
                (p for p in dest_dir.glob(pattern) if f"[{video_id}]" in p.name),
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            path = info.get("filepath") or (str(got[0]) if got else str(dest_dir))
            if Path(path).is_file():
                # Players, the DMS and Bunny go by the extension, so it must match the bytes.
                path = str(fix_ext(path))
                if info:
                    info["filepath"] = path
            return {"ok": True, "videoId": video_id, "path": path, "info": info}
        last_err = err
        if err.startswith("timeout"):
            # A kill mid-ffmpeg leaves a truncated .mp3 that the "existing" check would accept.
            for p in dest_dir.glob("**/*" if subdir else "*"):
                if f"[{video_id}]" in p.name and p.is_file():
                    p.unlink(missing_ok=True)
        if "video unavailable" in err.casefold() or "private video" in err.casefold():
            break
    return {"ok": False, "reason": last_err, "videoId": video_id}


# ---- video downloads ---------------------------------------------------------------------------
GB = 1000 ** 3
VIDEO_MAX_BYTES = 1 * GB
SLEEP_LIST_MAX_BYTES = 3 * GB
SLEEP_PLAYLISTS = {"Baby Bedtime", "Baby Rain"}  # long calm videos are the point of these two
VIDEO_MAX_SECS = 3 * 3600
SLEEP_TITLE_SECS = 3600
VIDEO_TIERS = (720, 480)
VIDEO_SUFFIXES = {".mp4", ".mkv", ".webm", ".m4v"}
# "2 hours of learning songs" is a real compilation, so hour counts only match from 3 up.
SLEEP_TITLE_RE = re.compile(
    r"\b(?:[3-9]|[1-9]\d+)\s*\+?\s*-?(?:hours?|hrs?)\b"
    r"|\b(?:white|brown|pink)\s+noise\b"
    r"|\brain\s+sounds?\b|\bsounds?\s+of\s+rain\b"
    r"|\bsleep(?:ing)?\s+(?:music|sounds?)\b"
    r"|\b(?:black|dark)\s+screen\b",
    re.I,
)
LIVE_STATES = {"is_live", "is_upcoming", "post_live"}


def video_max_bytes(playlists: Any) -> int:
    return SLEEP_LIST_MAX_BYTES if set(playlists or ()) & SLEEP_PLAYLISTS else VIDEO_MAX_BYTES


def video_rule_skip(title: str, duration: float, live_status: str = "") -> tuple[str, str] | None:
    """(kind, reason) when a video is never wanted whatever its size, else None."""
    if live_status in LIVE_STATES:
        return "live", f"live stream ({live_status})"
    duration = float(duration or 0)
    if duration > VIDEO_MAX_SECS:
        return "length", f"{duration / 3600:.1f} h long (limit {VIDEO_MAX_SECS // 3600} h)"
    if duration > SLEEP_TITLE_SECS and SLEEP_TITLE_RE.search(title or ""):
        return "sleep", f"sleep-sounds title and {duration / 60:.0f} min long"
    return None


def pick_video_tier(sizes: dict[int, int], max_bytes: int) -> int | None:
    """Tallest tier that fits. An unknown size (0) counts as fitting; the download itself is capped."""
    for tier in sorted(sizes, reverse=True):
        if sizes[tier] <= max_bytes:
            return tier
    return None


def video_format_args(tier: int) -> list[str]:
    # `res` is the smaller side, so portrait videos get the same quality as landscape ones.
    # Plain https files come before HLS (m3u8) ones: they state their size and are usually far smaller.
    return ["-f", "bv+ba/b", "-S", f"res:{tier},vcodec:h264,proto,acodec:aac,ext:mp4:m4a"]


# -J also stores the default pick (often 1080p) at the top level, and yt-dlp reports those values
# for any later pick that has no size of its own.
STALE_PICK_KEYS = ("filesize", "filesize_approx", "tbr", "vbr", "abr", "height", "width", "vcodec", "acodec",
                   "protocol", "format", "format_id", "ext", "url", "requested_formats", "requested_downloads")


def picked_size(size: float, protocol: str, tbr: float, duration: float) -> int:
    """Bytes of a picked format; HLS has no stated size, so it is estimated from its bitrate."""
    if size and "m3u8" not in protocol:
        return int(size)
    return int(tbr * 1000 / 8 * duration)


NO_FORMATS_RE = re.compile(r"unavailable|not available|private video|removed|terminated|sign in|not a bot|"
                           r"429|too many requests|members|premiere", re.I)


def no_formats_reason(stderr: str) -> str:
    """Why YouTube offered nothing. --ignore-no-formats-error turns the real error into a warning."""
    for line in stderr.splitlines():
        if NO_FORMATS_RE.search(line):
            return re.sub(r"^WARNING:", "ERROR:", line.strip())[:240]
    return "no downloadable formats offered"


def video_probe_ok(path: Path, duration: float) -> str:
    """"" when ffprobe sees a picture and roughly the whole length, else what is wrong."""
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type:format=duration", "-of", "json", str(path)],
        capture_output=True, text=True, timeout=120, check=False)
    try:
        data = json.loads(proc.stdout or "{}")
        got = float((data.get("format") or {}).get("duration") or 0)
    except ValueError:
        return "ffprobe could not read the file"
    if not any(st.get("codec_type") == "video" for st in data.get("streams") or []):
        return "no video stream in the file"
    if duration and got < duration * 0.95 - 5:
        return f"file is cut short ({got:.0f}s of {duration:.0f}s)"
    return ""


def yt_download_video(
    video_id: str,
    dest_dir: Path,
    *,
    playlists: Any = (),
    cookies_file: Path | None = None,
    js_runtime: str | None = None,
    force: bool = False,
    dry_run: bool = False,
    staging: Path | None = None,
    max_secs: float = 7200,
) -> dict[str, Any]:
    """Download one video (up to 720p, MP4 preferred) into dest_dir, unless the rules say to skip it.

    The video is looked up once; its length, title and size are checked before any video data is
    fetched, then the download runs from that same lookup. Work happens in a staging folder on the
    same disk and only a complete, playable file is moved into dest_dir.

    Returns {ok: True, path, info, bytes, height} on success; {ok: False, skipped: True, kind, reason,
    info, bytes} for a rule skip; {ok: False, reason} for a failure. `force` ignores the rules.
    `dry_run` stops after the checks and returns {ok: True, dry_run: True, bytes, height, info}.
    """
    if dest_dir.is_dir():
        for p in dest_dir.iterdir():
            if f"[{video_id}]" in p.name and p.suffix.lower() in VIDEO_SUFFIXES:
                return {"ok": True, "videoId": video_id, "path": str(p), "existing": True,
                        "bytes": p.stat().st_size, "info": {}}
    work = (staging or dest_dir.parent / ".incoming") / video_id
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True, exist_ok=True)
    try:
        return _yt_download_video(video_id, dest_dir, work, playlists, cookies_file, js_runtime,
                                  force, dry_run, time.monotonic() + max_secs)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _yt_download_video(video_id: str, dest_dir: Path, work: Path, playlists: Any, cookies_file: Path | None,
                       js_runtime: str | None, force: bool, dry_run: bool, deadline: float) -> dict[str, Any]:
    runtime = ["--js-runtimes", js_runtime] if js_runtime else []
    lookup = [YT_DLP, "--no-playlist", *runtime]
    base = [*lookup, "--no-warnings"]
    variants: list[list[str]] = [["--cookies", str(cookies_file)]] if cookies_file else []
    variants += [[], ["--extractor-args", "youtube:player_client=tv_embedded"]]
    url = f"https://www.youtube.com/watch?v={video_id}"
    info_file = work / "info.json"
    last_err = "download failed"

    def fail(reason: str) -> dict[str, Any]:
        return {"ok": False, "videoId": video_id, "reason": reason}

    for extra in variants:
        if deadline - time.monotonic() < 30:
            break
        code, stdout, stderr, timed_out = run_watched(
            [*lookup, *extra, "--ignore-no-formats-error", "-J", url], max_secs=180, stall_secs=120)
        try:
            data = json.loads(stdout) if code == 0 else {}
        except ValueError:
            data = {}
        if not data.get("formats") and data.get("live_status") not in LIVE_STATES:
            err = [ln for ln in (stderr or "").strip().splitlines() if ln.startswith("ERROR")]
            why = timed_out or (no_formats_reason(stderr) if data else err[-1] if err else "lookup failed")[:240]
            if re.search(r"not a bot|HTTP Error 429", why, re.I):
                # On a later anonymous try this says nothing about the video, so keep the first answer.
                if extra is variants[0]:
                    last_err = why
                break
            if extra is variants[0] or not re.search(r"unavailable|private|removed", last_err, re.I):
                last_err = why
            continue
        info = {
            "title": data.get("title") or "",
            "channel": data.get("channel") or data.get("uploader") or "",
            "duration": float(data.get("duration") or 0),
            "live_status": data.get("live_status") or "",
        }
        rule = None if force else video_rule_skip(info["title"], info["duration"], info["live_status"])
        if rule:
            return {"ok": False, "skipped": True, "videoId": video_id, "kind": rule[0], "reason": rule[1],
                    "info": info, "bytes": 0}
        info_file.write_text(json.dumps({k: v for k, v in data.items() if k not in STALE_PICK_KEYS}), encoding="utf-8")
        from_info = [*base, *extra, "--load-info-json", str(info_file)]

        limit = video_max_bytes(playlists)
        sizes: dict[int, int] = {}
        heights: dict[int, int] = {}
        for tier in VIDEO_TIERS:
            code, stdout, stderr, timed_out = run_watched(
                [*from_info, *video_format_args(tier), "--simulate", "--print",
                 "%(filesize,filesize_approx|0)s\t%(height|0)s\t%(vcodec|none)s\t%(protocol|)s\t%(tbr|0)s"], max_secs=120, stall_secs=60)
            parts = (stdout.strip().splitlines() or [""])[-1].split("\t")
            if code != 0 or len(parts) != 5 or parts[2] == "none":
                continue
            sizes[tier] = picked_size(float(parts[0] or 0), parts[3], float(parts[4] or 0), info["duration"])
            heights[tier] = int(float(parts[1] or 0))
            if force or sizes[tier] <= limit:
                break
        if not sizes:
            last_err = "no video format offered"
            continue
        tier = max(sizes) if force else pick_video_tier(sizes, limit)
        if tier is None:
            small = min(sizes)
            return {"ok": False, "skipped": True, "videoId": video_id, "kind": "size", "info": info,
                    "bytes": sizes[small],
                    "reason": f"{sizes[small] / GB:.2f} GB even at {heights[small]}p (limit {limit / GB:.0f} GB)"}
        if dry_run:
            return {"ok": True, "dry_run": True, "videoId": video_id, "info": info,
                    "bytes": sizes[tier], "height": heights[tier]}

        cap = [] if force else ["--max-filesize", str(limit)]
        code, err, _out = _yt_dlp_download(
            [*from_info, *video_format_args(tier), *cap, "--merge-output-format", "mp4", "--newline", "--progress",
             "--retries", "5", "--fragment-retries", "5", "-o", str(work / "video.%(ext)s")],
            max_secs=max(60, deadline - time.monotonic()),
            progress_files=lambda: [p for p in work.iterdir() if p.is_file()])
        got = [p for p in work.iterdir() if p.stem == "video" and p.suffix.lower() in VIDEO_SUFFIXES]
        if code != 0 or not got:
            last_err = err or "yt-dlp finished without a file"
            for p in work.glob("video*"):
                p.unlink(missing_ok=True)
            continue
        bad = video_probe_ok(got[0], info["duration"])
        if bad:
            last_err = bad
            got[0].unlink(missing_ok=True)
            continue
        size = got[0].stat().st_size
        if size > limit and not force:  # --max-filesize does not cover HLS
            return {"ok": False, "skipped": True, "videoId": video_id, "kind": "size", "info": info, "bytes": size,
                    "reason": f"{size / GB:.2f} GB at {heights[tier]}p once downloaded (limit {limit / GB:.0f} GB)"}
        stem = slug_path(info["title"]).encode()[:180].decode("utf-8", "ignore").strip() or video_id
        dest_dir.mkdir(parents=True, exist_ok=True)
        final = dest_dir / f"{stem} [{video_id}]{got[0].suffix.lower()}"
        os.replace(got[0], final)
        return {"ok": True, "videoId": video_id, "path": str(final), "info": info,
                "bytes": final.stat().st_size, "height": heights[tier]}
    return fail(last_err)


def fetch_album(
    album: str,
    *,
    exact: bool = True,
    download: bool = True,
    limit: int = 0,
    out: Path | None = None,
) -> dict[str, Any]:
    """Probe/download public YouTube tracks for one album title. Returns counts."""
    tracks = load_tracks()
    selected = tracks_for_album(tracks, album, exact=exact)
    if limit and limit > 0:
        selected = selected[:limit]
    dest_root = out or OUT_ROOT
    public = blocked = downloaded = 0
    last_dir: str | None = None
    if not selected:
        log(f"youtube album={album!r} no merged video ids")
        return {
            "album": album,
            "matched": 0,
            "public": 0,
            "blocked": 0,
            "downloaded": 0,
            "dest": None,
        }
    log(f"youtube album={album!r} matched={len(selected)} download={download}")
    album_artist = album_artist_for(selected)
    consecutive_403 = 0
    for t in selected:
        vid = t["videoId"].strip()
        title = t.get("title") or vid
        probe = yt_probe(vid)
        if not probe.get("ok"):
            blocked += 1
            log(f"BLOCK {vid} | {title[:60]} | {probe.get('reason')}")
            continue
        public += 1
        log(f"PUBLIC {vid} | {probe.get('title') or title}")
        if not download:
            continue
        dest = dest_root / slug_path(album_artist) / slug_path(t.get("album") or album)
        result = yt_download(vid, dest)
        if result.get("ok"):
            downloaded += 1
            consecutive_403 = 0
            last_dir = str(dest)
            skipped = " (skip existing)" if result.get("skipped") else ""
            log(f"SAVED {vid} → {result.get('path')}{skipped}")
        else:
            log(f"FAIL_DL {vid} | {result.get('reason')}")
            if "403" in (result.get("reason") or ""):
                consecutive_403 += 1
                if consecutive_403 >= 3:
                    log("abort album: 3 consecutive HTTP 403 — cool down")
                    break
            else:
                consecutive_403 = 0
        time.sleep(2.0)
    summary = {
        "album": album,
        "matched": len(selected),
        "public": public,
        "blocked": blocked,
        "downloaded": downloaded,
        "dest": last_dir,
    }
    log(
        f"summary public={public} blocked={blocked} downloaded={downloaded} matched={len(selected)}"
    )
    return summary


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--album", action="append", default=[], help="Album title (repeatable)")
    ap.add_argument("--exact", action="store_true", help="Match album title exactly (default for single --album)")
    ap.add_argument("--from-queue", action="store_true", help="Use deferred/failed/needs_review albums")
    ap.add_argument("--ids", default="", help="Comma-separated videoIds")
    ap.add_argument("--limit", type=int, default=0, help="Max tracks to process (0=all matched)")
    ap.add_argument("--probe-only", action="store_true", help="Only check public availability")
    ap.add_argument("--download", action="store_true", help="Download public tracks (default if not probe-only)")
    ap.add_argument("--out", type=Path, default=OUT_ROOT)
    args = ap.parse_args(argv)

    do_download = args.download or not args.probe_only
    if args.probe_only:
        do_download = False

    tracks = load_tracks()
    selected: list[dict[str, Any]] = []

    if args.ids.strip():
        want = {x.strip() for x in args.ids.split(",") if x.strip()}
        by_id = {(t.get("videoId") or "").strip(): t for t in tracks}
        for vid in want:
            t = by_id.get(vid) or {"videoId": vid, "title": vid, "album": "Unknown", "artists": []}
            selected.append(t)

    album_names = list(args.album)
    if args.from_queue:
        album_names.extend(struggle_albums(QUEUE))
    exact = args.exact or (len(album_names) == 1 and not args.from_queue and not args.ids.strip())

    for name in album_names:
        selected.extend(tracks_for_album(tracks, name, exact=exact))

    # unique
    seen: set[str] = set()
    uniq: list[dict[str, Any]] = []
    for t in selected:
        vid = (t.get("videoId") or "").strip()
        if not vid or vid in seen:
            continue
        seen.add(vid)
        uniq.append(t)
    selected = uniq
    if args.limit and args.limit > 0:
        selected = selected[: args.limit]

    if not selected:
        log("no tracks selected")
        return 1

    log(f"selected={len(selected)} download={do_download}")
    public = 0
    blocked = 0
    downloaded = 0
    for t in selected:
        vid = t["videoId"].strip()
        title = t.get("title") or vid
        album = t.get("album") or "Unknown"
        artist = artist_str(t)
        probe = yt_probe(vid)
        if not probe.get("ok"):
            blocked += 1
            log(f"BLOCK {vid} | {title[:60]} | {probe.get('reason')}")
            continue
        public += 1
        log(f"PUBLIC {vid} | {probe.get('title') or title} | avail={probe.get('reason')}")
        if not do_download:
            continue
        dest = args.out / slug_path(artist.split(",")[0].strip()) / slug_path(album)
        result = yt_download(vid, dest)
        if result.get("ok"):
            downloaded += 1
            log(f"SAVED {vid} → {result.get('path')}")
        else:
            log(f"FAIL_DL {vid} | {result.get('reason')}")

    log(f"summary public={public} blocked={blocked} downloaded={downloaded}")
    return 0 if public else 2


if __name__ == "__main__":
    raise SystemExit(main())
