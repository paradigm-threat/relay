#!/usr/bin/env python3
"""Match audio file extensions to the real container/codec (ffprobe).

Browser/site downloaders happily save AAC-in-MP4 as "Song.mp3", and some
rips have no extension at all. Players, the DMS and the Bunny MIME guess all
go by the extension, so the Library keeps it honest:

  audio_ext.py scan [ROOT] [--json OUT]     report mismatches (default: Music/Library)
  audio_ext.py fix PATH...                  rename files whose extension is wrong

Renames never re-encode. If the corrected name is taken by identical bytes the
mislabelled copy is dropped; different bytes get a " (2)" style name.
Importers call `fix_ext(path)` right after a file lands.
"""
from __future__ import annotations

import concurrent.futures as cf
import hashlib
import json
import os
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

LIBRARY = Path("/media/ari/HD/Music/Library")

# Extensions we treat as "this name already claims a media type" (replaced, not appended to).
MEDIA_EXT = {
    ".mp3", ".mp2", ".m4a", ".m4b", ".mp4", ".m4v", ".mov", ".aac", ".flac", ".ogg", ".oga", ".opus",
    ".ogv", ".webm", ".mka", ".mkv", ".wav", ".aif", ".aiff", ".wma", ".wmv", ".ape", ".wv", ".ac3",
    ".dts", ".avi", ".flv", ".mpg", ".mpeg", ".3gp", ".amr",
}
# Never probed: art, text, archives, databases.
SKIP_EXT = {
    ".jpg", ".jpeg", ".png", ".gif", ".bmp", ".webp", ".tif", ".tiff", ".txt", ".nfo", ".cue", ".log",
    ".m3u", ".m3u8", ".pls", ".rar", ".zip", ".7z", ".xml", ".json", ".sqlite", ".db", ".pdf", ".sfv",
    ".md5", ".ini", ".url", ".accurip", ".lrc", ".yaml", ".html", ".htm", ".ds_store", ".tmp", ".part",
}
_EXT_RE = re.compile(r"\.[A-Za-z0-9]{1,5}$")


def current_ext(name: str) -> str:
    """The name's media extension, or "" when it has none ("07 Mindfields", "Mr. Brightside")."""
    m = _EXT_RE.search(name)
    return m.group().lower() if m and m.group().lower() in MEDIA_EXT | SKIP_EXT else ""


def probe(path: Path) -> dict | None:
    """{"format": "mp3", "audio": [...codecs], "video": bool} or None if ffprobe sees no audio."""
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-of", "json", "-show_entries",
             "format=format_name:stream=codec_type,codec_name:stream_disposition=attached_pic", str(path)],
            capture_output=True, text=True, timeout=120,
        )
        data = json.loads(proc.stdout or "{}")
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError):
        return None
    streams = data.get("streams") or []
    audio = [s.get("codec_name", "") for s in streams if s.get("codec_type") == "audio"]
    if not audio:
        return None
    video = any(s.get("codec_type") == "video" and not (s.get("disposition") or {}).get("attached_pic")
                and s.get("codec_name") not in ("mjpeg", "png", "bmp", "gif") for s in streams)
    return {"format": (data.get("format") or {}).get("format_name", ""), "audio": audio, "video": video}


def expected_ext(info: dict) -> tuple[str, set[str]] | None:
    """(preferred extension, every extension that is also correct) for a probe result."""
    fmt, codec, video = info["format"], info["audio"][0], info["video"]
    if fmt == "mp3":
        return (".mp2", {".mp2", ".mp3"}) if codec == "mp2" else (".mp3", {".mp3"})
    if "mp4" in fmt.split(","):
        return (".mp4", {".mp4", ".m4v", ".mov"}) if video else (".m4a", {".m4a", ".m4b"})
    if fmt == "ogg":
        if video:
            return ".ogv", {".ogv", ".ogg"}
        return (".opus", {".opus", ".ogg"}) if codec == "opus" else (".ogg", {".ogg", ".oga"})
    if fmt == "matroska,webm":
        if video:
            return ".mkv", {".mkv", ".webm"}
        return (".webm", {".webm", ".mka"}) if codec in ("opus", "vorbis") else (".mka", {".mka"})
    simple = {
        "flac": ".flac", "wav": ".wav", "aac": ".aac", "ape": ".ape", "wv": ".wv", "ac3": ".ac3",
        "dts": ".dts", "avi": ".avi", "flv": ".flv", "amr": ".amr",
    }
    if fmt in simple:
        return simple[fmt], {simple[fmt]}
    if fmt == "aiff":
        return ".aiff", {".aiff", ".aif"}
    if fmt == "asf":
        return (".wmv", {".wmv", ".asf"}) if video else (".wma", {".wma", ".asf"})
    if fmt in ("mpeg", "mpegts"):
        return (".mpg", {".mpg", ".mpeg", ".ts"}) if video else (".mp2", {".mp2", ".mpg", ".mpeg", ".mp3"})
    return None


def correct_name(name: str, info: dict) -> str | None:
    """Corrected file name, or None when the current one is already right (or the format is unknown)."""
    want = expected_ext(info)
    if not want:
        return None
    ext = current_ext(name)
    if ext in want[1]:
        return None
    if ext in MEDIA_EXT:
        return name[: -len(ext)] + want[0]
    return name + want[0]


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def same_bytes(a: Path, b: Path) -> bool:
    return a.stat().st_size == b.stat().st_size and _sha256(a) == _sha256(b)


def rename_target(path: Path, name: str) -> tuple[Path, bool]:
    """(destination, is_duplicate): a free name, or an existing file with identical bytes."""
    dest = path.with_name(name)
    stem, ext = dest.name[: -len(Path(name).suffix)], Path(name).suffix
    n = 2
    while dest.exists() and dest != path:
        if same_bytes(path, dest):
            return dest, True
        dest = path.with_name(f"{stem} ({n}){ext}")
        n += 1
    return dest, False


def fix_ext(path: Path | str, *, info: dict | None = None) -> Path:
    """Rename `path` so its extension matches its contents; returns the (possibly new) path."""
    path = Path(path)
    info = info or probe(path)
    name = correct_name(path.name, info) if info else None
    if not name:
        return path
    dest, dup = rename_target(path, name)
    if dup:
        path.unlink()
    else:
        os.rename(path, dest)
    return dest


def scan(root: Path, workers: int = 16) -> list[dict]:
    """Every probe-able file under root: {"path", "info", "name"} (name None when already right)."""
    files = [Path(d) / f for d, _, fs in os.walk(root) for f in fs
             if current_ext(f) not in SKIP_EXT and not f.startswith(".")]

    def one(p: Path) -> dict:
        info = probe(p)
        return {"path": str(p), "info": info, "name": correct_name(p.name, info) if info else None}

    with cf.ThreadPoolExecutor(workers) as ex:
        return list(ex.map(one, files))


def fix_tree(root: Path | str) -> list[tuple[Path, Path]]:
    """fix_ext every mislabelled file under root; returns [(old, new)]."""
    return [(Path(r["path"]), fix_ext(r["path"], info=r["info"])) for r in scan(Path(root)) if r["name"]]


def main(argv: list[str]) -> int:
    if argv[:1] == ["fix"]:
        for p in argv[1:]:
            new = fix_ext(p)
            print(f"{p} -> {new}" if str(new) != p else f"ok {p}")
        return 0
    if argv[:1] != ["scan"]:
        print(__doc__, file=sys.stderr)
        return 2
    args = argv[1:]
    out = Path(args.pop(args.index("--json") + 1)) if "--json" in args else None
    args = [a for a in args if a != "--json"]
    root = Path(args[0]) if args else LIBRARY
    rows = scan(root)
    bad = [r for r in rows if r["name"]]
    kinds = Counter(f"{current_ext(Path(r['path']).name) or '(none)'} -> {Path(r['name']).suffix} "
                    f"({r['info']['format']}/{r['info']['audio'][0]}{'+video' if r['info']['video'] else ''})"
                    for r in bad)
    unknown = [r for r in rows if not r["info"] and current_ext(Path(r["path"]).name) in MEDIA_EXT]
    print(f"probed {len(rows)} files under {root}: {len(bad)} mismatched, {len(unknown)} unreadable media")
    for k, n in kinds.most_common():
        print(f"  {n:6d}  {k}")
    for r in unknown[:20]:
        print(f"  unreadable: {r['path']}")
    if out:
        out.write_text(json.dumps(rows, indent=0, ensure_ascii=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
