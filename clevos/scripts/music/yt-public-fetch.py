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
