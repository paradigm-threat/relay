#!/usr/bin/env python3
"""Build clevos-music plaintext records from takeout/Music + shared YTM merge.

Playlist membership and library-song IDs prefer
`Music/ytm-metadata-export/library/merged` (ari + robobrow). Filter later with
`account_labels`. Reads tags and hashes. Does not move, rename, or retag audio.
Writes data/<id>/meta.yaml into the thin repo and a local stats report.

For a non-destructive robobrow/ari playlist sync without rehashing files, use
`sync-merged-accounts.py`.
"""
from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import music_ids
from artist_credit import dedupe_artist

try:
    from mutagen import File as mutagen_file
except ImportError:
    mutagen_file = None

HD = "/media/ari/HD"
TAKEOUT = os.path.join(
    HD,
    "Backup/ari/GoogleTakeout/Backup/takeout-20261203/extracted/Takeout/YouTube and YouTube Music",
)
# Shared ari+robobrow YTM merge (preferred for playlists / library songs).
MERGED_YTM = os.path.join(HD, "Music/ytm-metadata-export/library/merged")
MUSIC_DIR = os.path.join(HD, "Music")
UPLOADS = os.path.join(TAKEOUT, "music (library and uploads)")
PLAYLISTS = os.path.join(TAKEOUT, "playlists")
VIDEOS = os.path.join(TAKEOUT, "videos")
REPO = "/home/ari/dev/relay/clevos-music"
DATA = os.path.join(REPO, "data")
STATS = os.path.expanduser("~/.local/share/clevos/music/stats.md")
AUDIO = {".mp3", ".flac", ".ogg", ".m4a", ".wav", ".opus"}
VIDEO = {".mp4", ".mkv", ".webm", ".mov"}
SKIP_DIR_NAMES = {"ytm-metadata-export", ".git", "slskd-downloads", "slskd-incomplete"}


def norm(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (value or "").lower()).strip()


def parse_duration_ms(raw: str) -> int | None:
    text = (raw or "").strip()
    if not text:
        return None
    if re.fullmatch(r"\d+", text):
        return int(text)
    total = 0.0
    found = False
    for amount, unit in re.findall(r"(\d+(?:\.\d+)?)(h|m|s)", text):
        found = True
        n = float(amount)
        if unit == "h":
            total += n * 3600
        elif unit == "m":
            total += n * 60
        else:
            total += n
    if not found:
        return None
    return int(total * 1000)


def yaml_quote(value: str) -> str:
    text = "".join(ch for ch in (value or "") if ch >= " " and ch != "\x7f" and not ("\x80" <= ch <= "\x9f"))
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def read_meta(path: str) -> dict:
    fields = {}
    if not os.path.isfile(path):
        return fields
    with open(path, encoding="utf-8", errors="replace") as handle:
        for line in handle:
            if ":" not in line:
                continue
            key, value = line.split(":", 1)
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] == '"':
                value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
            fields[key.strip()] = value
    return fields


# Set by other tools (ocremix-link.py); an ingest without a file must not undo them.
MIRROR_KEYS = ("availability", "shelf", "source", "path", "origin")


def write_meta(track_id: str, fields: dict) -> None:
    folder = os.path.join(DATA, track_id)
    os.makedirs(folder, exist_ok=True)
    meta_path = os.path.join(folder, "meta.yaml")
    old = read_meta(meta_path)
    fields = dict(fields)
    if old.get("availability") == "mirror" and fields.get("availability") not in ("local", "bunny"):
        for key in MIRROR_KEYS:
            fields[key] = old.get(key, "")
        for key in ("title", "artist", "album", "duration_ms"):
            if not fields.get(key) and old.get(key):
                fields[key] = old[key]
    order = [
        "title",
        "artist",
        "album",
        "duration_ms",
        "content_kind",
        "availability",
        "shelf",
        "source",
        "path",
        "origin",
        "content_sha256",
        "ipfs",
        "youtube_id",
        "ocr_id",
        "playlists",
        "account_labels",
    ]
    for key, val in old.items():
        if key not in fields and (key not in order or key == "ocr_id"):
            fields[key] = val
    lines = []
    for key in order:
        val = fields.get(key, "")
        if key in ("origin", "ocr_id") and not val:
            continue
        if key == "duration_ms":
            lines.append(f"{key}: {int(val or 0)}")
        else:
            lines.append(f"{key}: {yaml_quote(str(val or ''))}")
    for key, val in fields.items():
        if key not in order:
            lines.append(f"{key}: {yaml_quote(str(val or ''))}")
    music_ids.write_meta_text(meta_path, "\n".join(lines) + "\n")


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        while True:
            chunk = handle.read(1024 * 1024)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def read_tags(path: str) -> tuple[str, str, str, int | None]:
    if mutagen_file is None:
        return "", "", "", None
    try:
        audio = mutagen_file(path, easy=True)
    except Exception:
        return "", "", "", None
    if audio is None:
        return "", "", "", None
    def first(key: str) -> str:
        vals = audio.get(key) or []
        return str(vals[0]).strip() if vals else ""
    title = first("title")
    artist = first("artist")
    album = first("album")
    length = None
    try:
        if audio.info and audio.info.length:
            length = int(float(audio.info.length) * 1000)
    except Exception:
        length = None
    return title, artist, album, length


def load_uploads() -> list[dict]:
    path = os.path.join(UPLOADS, "music uploads metadata.csv")
    rows = []
    with open(path, newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            artists = [row.get("Artist Name 1") or "", row.get("Artist Name 2") or ""]
            rows.append(
                {
                    "title": (row.get("Song Title") or "").strip(),
                    "album": (row.get("Album Title") or "").strip(),
                    "artist": dedupe_artist(", ".join(a for a in artists if a.strip())),
                    "duration_ms": parse_duration_ms(row.get("Duration") or ""),
                    "key": norm(row.get("Song Title") or ""),
                }
            )
    return rows


def load_merged_tables() -> (
    tuple[dict[str, list[dict]], dict[str, list[str]], dict[str, list[str]]] | None
):
    """library-by-title, video->playlists, video->account_labels from merged JSONL."""
    tracks_path = os.path.join(MERGED_YTM, "tracks.jsonl")
    items_path = os.path.join(MERGED_YTM, "playlist_items.jsonl")
    if not (os.path.isfile(tracks_path) and os.path.isfile(items_path)):
        return None
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from merged_ytm import load_merged, video_account_labels, video_playlist_map

    data = load_merged(Path(MERGED_YTM), labels=("ari", "robobrow"))
    by_title: dict[str, list[dict]] = defaultdict(list)
    for row in data["tracks"]:
        title = (row.get("title") or "").strip()
        vid = (row.get("videoId") or "").strip()
        if not title or not vid:
            continue
        artists = []
        for a in row.get("artists") or []:
            if isinstance(a, dict) and a.get("name"):
                artists.append(str(a["name"]))
        item = {
            "video_id": vid,
            "title": title,
            "album": (row.get("album") or "").strip(),
            "artist": dedupe_artist(", ".join(artists)),
            "key": norm(title),
            "account_labels": list(row.get("accountLabels") or []),
        }
        by_title[item["key"]].append(item)
    pl_map = video_playlist_map(data["playlist_items"])
    label_map = video_account_labels(data["tracks"], data["playlist_items"])
    print(
        f"merged ytm tracks_titled={sum(len(v) for v in by_title.values())} "
        f"playlist_videos={len(pl_map)} labels={data['labels']}",
        flush=True,
    )
    return by_title, pl_map, label_map


def load_library_songs() -> dict[str, list[dict]]:
    merged = load_merged_tables()
    if merged:
        return merged[0]
    path = os.path.join(UPLOADS, "music library songs.csv")
    by_title: dict[str, list[dict]] = defaultdict(list)
    with open(path, newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            artists = []
            for i in range(1, 30):
                name = (row.get(f"Artist Name {i}") or "").strip()
                if name:
                    artists.append(name)
            item = {
                "video_id": (row.get("Video ID") or "").strip(),
                "title": (row.get("Song Title") or "").strip(),
                "album": (row.get("Album Title") or "").strip(),
                "artist": dedupe_artist(", ".join(artists)),
                "key": norm(row.get("Song Title") or ""),
                "account_labels": ["ari"],
            }
            if item["key"] and item["video_id"]:
                by_title[item["key"]].append(item)
    return by_title


def load_playlists() -> tuple[
    dict[str, list[str]], dict[str, str], list[tuple[str, str, int]], dict[str, list[str]]
]:
    """video_id -> playlist titles, title -> id, counts, video_id -> account_labels."""
    merged = load_merged_tables()
    if merged:
        _by_title, video_playlists, label_map = merged
        title_to_id: dict[str, str] = {}
        counts_map: dict[str, int] = defaultdict(int)
        for _vid, titles in video_playlists.items():
            for t in titles:
                counts_map[t] += 1
        pl_path = os.path.join(MERGED_YTM, "playlists.jsonl")
        if os.path.isfile(pl_path):
            for line in open(pl_path, encoding="utf-8"):
                line = line.strip()
                if not line:
                    continue
                row = json.loads(line)
                title = (row.get("title") or "").strip()
                pid = (row.get("playlistId") or "").strip()
                if title and pid:
                    title_to_id[title] = pid
        counts = [(t, title_to_id.get(t, ""), n) for t, n in sorted(counts_map.items())]
        return video_playlists, title_to_id, counts, label_map

    meta_path = os.path.join(PLAYLISTS, "playlists.csv")
    playlists = []
    with open(meta_path, newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            title = (row.get("Playlist Title (Original)") or "").strip()
            pid = (row.get("Playlist ID") or "").strip()
            if title and pid:
                playlists.append((title, pid))
    files = [name for name in os.listdir(PLAYLISTS) if name.endswith("-videos.csv")]
    video_playlists = defaultdict(list)
    counts = []
    used_files = set()
    for title, pid in playlists:
        match = None
        exact = f"{title}-videos.csv"
        if exact in files:
            match = exact
        else:
            for name in files:
                file_stem = name[: -len("-videos.csv")]
                if title.startswith(file_stem) or file_stem.startswith(title[:40]):
                    match = name
                    break
        if not match or match in used_files:
            counts.append((title, pid, 0))
            continue
        used_files.add(match)
        n = 0
        with open(os.path.join(PLAYLISTS, match), newline="", encoding="utf-8") as handle:
            for row in csv.DictReader(handle):
                vid = (row.get("Video ID") or "").strip()
                if not vid:
                    continue
                n += 1
                if title not in video_playlists[vid]:
                    video_playlists[vid].append(title)
        counts.append((title, pid, n))
    label_map = {vid: ["ari"] for vid in video_playlists}
    return video_playlists, {title: pid for title, pid in playlists}, counts, label_map


def walk_files() -> list[tuple[str, str, str]]:
    """(abs path, rel path from HD, source)."""
    found = []

    def add_tree(root: str, source: str, allowed: set[str] | None) -> None:
        if not os.path.isdir(root):
            return
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIR_NAMES and not d.startswith(".")]
            for name in filenames:
                ext = os.path.splitext(name)[1].lower()
                if allowed is not None and ext not in allowed and ext != "":
                    continue
                if allowed is not None and ext == "" and source != "takeout":
                    continue
                if name.endswith(".csv"):
                    continue
                full = os.path.join(dirpath, name)
                if not os.path.isfile(full):
                    continue
                rel = os.path.relpath(full, HD)
                found.append((full, rel, source))

    add_tree(UPLOADS, "takeout", AUDIO | {""})
    add_tree(VIDEOS, "takeout-video", VIDEO)
    add_tree(MUSIC_DIR, "music", AUDIO)
    return found


def main() -> int:
    print("loading takeout tables", flush=True)
    uploads = load_uploads()
    uploads_by_title: dict[str, list[dict]] = defaultdict(list)
    for row in uploads:
        if row["key"]:
            uploads_by_title[row["key"]].append(row)
    library = load_library_songs()
    video_playlists, _playlist_ids, playlist_counts, account_label_map = load_playlists()
    files = walk_files()
    print(
        f"files {len(files)} uploads {len(uploads)} playlist ids {len(video_playlists)} "
        f"account_labeled={len(account_label_map)}",
        flush=True,
    )

    os.makedirs(os.path.dirname(STATS), exist_ok=True)
    if os.path.isdir(DATA):
        for root, dirs, names in os.walk(DATA, topdown=False):
            for name in names:
                os.remove(os.path.join(root, name))
            for name in dirs:
                os.rmdir(os.path.join(root, name))

    seen_sha: dict[str, str] = {}
    used_video_ids: set[str] = set()
    shelf_counts: Counter[str] = Counter()
    source_counts: Counter[str] = Counter()
    ext_counts: Counter[str] = Counter()
    ext_bytes: Counter[str] = Counter()
    source_bytes: Counter[str] = Counter()
    tag_missing = Counter()
    extensionless = 0
    matched_takeout_music = 0
    records = 0
    enqueued_analysis = 0

    for index, (full, rel, source) in enumerate(files, start=1):
        if index % 500 == 0:
            print(f"hashed {index}", flush=True)
        ext = os.path.splitext(full)[1].lower() or "(none)"
        try:
            size = os.path.getsize(full)
            digest = sha256_file(full)
        except OSError as exc:
            print(f"skip {rel}: {exc}", file=sys.stderr)
            continue
        title, artist, album, duration_ms = ("", "", "", None)
        if ext in AUDIO:
            title, artist, album, duration_ms = read_tags(full)
        if not title:
            title = os.path.splitext(os.path.basename(full))[0]
            filename_only = True
        else:
            filename_only = False
        key = norm(title)
        upload = None
        if key and key in uploads_by_title:
            cands = uploads_by_title[key]
            upload = cands[0]
            if duration_ms and len(cands) > 1:
                for cand in cands:
                    if cand["duration_ms"] and abs(cand["duration_ms"] - duration_ms) < 2000:
                        upload = cand
                        break
        lib = None
        if key and key in library:
            cands = [c for c in library[key] if c["video_id"] not in used_video_ids]
            if cands:
                lib = cands[0]
        if upload:
            if not artist:
                artist = upload["artist"]
            if not album:
                album = upload["album"]
            if not duration_ms:
                duration_ms = upload["duration_ms"]
        if lib:
            if not artist:
                artist = lib["artist"]
            if not album:
                album = lib["album"]
        kind = "video" if source == "takeout-video" else "track"
        if digest in seen_sha:
            shelf = "duplicate"
            track_id = f"{digest}-{shelf_counts['duplicate'] + 1}"
        elif lib:
            shelf = "matched"
            track_id = lib["video_id"]
            used_video_ids.add(lib["video_id"])
        elif upload and source == "takeout":
            shelf = "matched" if not filename_only else "weak-tags"
            track_id = digest
        elif source == "music":
            shelf = "local-album" if artist or not filename_only else "weak-tags"
            track_id = digest
        elif ext == "(none)":
            shelf = "unidentified"
            track_id = digest
        else:
            shelf = "weak-tags" if filename_only or not artist else "matched"
            track_id = digest
        if ext == "(none)":
            extensionless += 1
            if shelf == "matched":
                shelf = "unidentified"
        if not artist:
            tag_missing["artist"] += 1
        if filename_only:
            tag_missing["title"] += 1
        if not album:
            tag_missing["album"] += 1
        if not duration_ms:
            tag_missing["duration"] += 1
        playlists = ""
        youtube_id = ""
        account_labels = ""
        if lib:
            youtube_id = lib["video_id"]
            playlists = " | ".join(video_playlists.get(youtube_id, []))
            labs = list(lib.get("account_labels") or []) or account_label_map.get(youtube_id, [])
            account_labels = " | ".join(labs)
        if source == "music" and upload:
            matched_takeout_music += 1
        seen_sha.setdefault(digest, track_id)
        rel_posix = rel.replace(os.sep, "/")
        old_meta = read_meta(os.path.join(DATA, track_id, "meta.yaml"))
        write_meta(
            track_id,
            {
                "title": title,
                "artist": artist,
                "album": album,
                "duration_ms": duration_ms or 0,
                "content_kind": kind,
                "availability": "local",
                "shelf": shelf,
                "source": "music" if source == "music" else "takeout",
                "path": rel_posix,
                "content_sha256": digest,
                "ipfs": "",
                "youtube_id": youtube_id,
                "playlists": playlists,
                "account_labels": account_labels,
            },
        )
        if old_meta.get("content_sha256") != digest or old_meta.get("path") != rel_posix:
            import analyze_queue
            analyze_queue.enqueue_id(track_id)
            enqueued_analysis += 1
        records += 1
        shelf_counts[shelf] += 1
        src_key = "music" if source == "music" else "takeout"
        source_counts[src_key] += 1
        source_bytes[src_key] += size
        ext_counts[ext] += 1
        ext_bytes[ext] += size

    youtube_only = 0
    for vid, titles in video_playlists.items():
        if vid in used_video_ids:
            continue
        write_meta(
            vid,
            {
                "title": "",
                "artist": "",
                "album": "",
                "duration_ms": 0,
                "content_kind": "track",
                "availability": "youtube",
                "shelf": "youtube-only",
                "source": "playlist",
                "path": "",
                "content_sha256": "",
                "ipfs": "",
                "youtube_id": vid,
                "playlists": " | ".join(titles),
                "account_labels": " | ".join(account_label_map.get(vid, [])),
            },
        )
        youtube_only += 1
        shelf_counts["youtube-only"] += 1
        source_counts["playlist"] += 1
        records += 1

    playlist_with_file = sum(1 for vid in video_playlists if vid in used_video_ids)
    lines = [
        "# Music library stats",
        "",
        "Local report. Not committed. Bytes were not moved or retagged.",
        "",
        f"- Records written: {records}",
        f"- Files hashed: {sum(ext_counts.values())}",
        f"- YouTube-only playlist rows: {youtube_only}",
        f"- Playlist video ids that matched a file: {playlist_with_file}",
        f"- `~/Music` files that also matched a takeout upload title: {matched_takeout_music}",
        f"- Extensionless files: {extensionless}",
        f"- Duplicate files (same sha256): {shelf_counts['duplicate']}",
        "",
        "## By format",
        "",
    ]
    for ext, count in ext_counts.most_common():
        lines.append(f"- `{ext}`: {count} files, {ext_bytes[ext]} bytes")
    lines += ["", "## By source", ""]
    for src, count in source_counts.most_common():
        lines.append(f"- {src}: {count} records, {source_bytes[src]} bytes")
    lines += ["", "## By shelf", ""]
    for shelf, count in shelf_counts.most_common():
        lines.append(f"- {shelf}: {count}")
    lines += [
        "",
        "## Tag gaps (files)",
        "",
        f"- Title taken from the filename: {tag_missing['title']}",
        f"- Artist empty: {tag_missing['artist']}",
        f"- Album empty: {tag_missing['album']}",
        f"- Duration unknown: {tag_missing['duration']}",
        "",
        "## Playlists",
        "",
    ]
    for title, pid, count in sorted(playlist_counts, key=lambda row: -row[2]):
        lines.append(f"- {title} (`{pid}`): {count} rows")
    lines += [
        "",
        "## Layout",
        "",
        "Files stayed where they were. `path` is relative to `/media/ari/HD`.",
        "A later dry-run may propose `Music/library/<Artist>/<Album>/<nn> - <Title>.<ext>`.",
        "That rename is not applied.",
        "",
    ]
    os.makedirs(os.path.dirname(STATS), exist_ok=True)
    with open(STATS, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))
    if enqueued_analysis:
        import analyze_queue
        analyze_queue.kick_pending()
        print(f"queued {enqueued_analysis} tracks for analysis", flush=True)
    print(f"wrote {records} records -> {DATA}", flush=True)
    print(f"stats -> {STATS}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
