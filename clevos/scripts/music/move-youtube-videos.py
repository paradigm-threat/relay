#!/usr/bin/env python3
"""Move non-music YouTube rows out of the music catalogs into youtube-videos.

A row moves when its YouTube category is known and is not Music, or when it is
already content_kind video. An unclassified row stays and is listed. A Music
row stays even when the same id also has a file under Videos/Youtube; that file
still gets its own youtube-videos row.

  move-youtube-videos.py --dry-run
  move-youtube-videos.py
  move-youtube-videos.py --files
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import music_ids
import yt_category

MAIN = Path("/home/ari/dev/relay/clevos-music")
VGM = Path("/home/ari/dev/relay/clevos-vgm")
DEST = Path("/home/ari/dev/relay/youtube-videos")
HD = Path("/media/ari/HD")
VIDEO_ROOT = HD / "Videos/Youtube"
AUDIO_ROOT = HD / "Videos/Youtube-audio"
UPLOADS_ROOT = HD / "Videos/Personal/YouTube Uploads/Ari Asulin"
NAS = "ari@10.0.0.109"
NAS_PUBLIC = "/share/CACHEDEV1_DATA/Public"
ID_RE = re.compile(r"\[([A-Za-z0-9_-]{11})\]")
VIDEO_EXT = {".webm", ".mkv", ".mp4", ".m4v"}


def read_fields(meta: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in meta.read_text(encoding="utf-8", errors="replace").splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        out[key.strip()] = value
    return out


def playlist_names(fields: dict[str, str]) -> list[str]:
    raw = fields.get("playlists") or ""
    return [p.strip() for p in raw.split("|") if p.strip()]


def quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def write_fields(path: Path, fields: dict[str, str]) -> None:
    order = [
        "id", "title", "artist", "album", "duration_ms", "content_kind", "availability", "shelf",
        "source", "path", "content_sha256", "ipfs", "youtube_id", "playlists", "account_labels",
    ]
    lines = []
    seen = set()
    for key in order:
        if key in fields:
            lines.append(f"{key}: {quote(str(fields[key]))}" if key != "id" else f"id: {fields[key]}")
            seen.add(key)
    for key, value in fields.items():
        if key not in seen:
            lines.append(f"{key}: {quote(str(value))}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def load_kinds() -> dict:
    if not yt_category.KINDS.is_file():
        return {}
    return json.loads(yt_category.KINDS.read_text(encoding="utf-8"))


def video_playlists(kinds: dict) -> set[str]:
    return {name for name, row in kinds.items() if row.get("kind") == "video"}


def decision(fields: dict[str, str], category: str, kinds: dict) -> str:
    """Return move, keep, or unclassified.

    Category Music stays. A non-Music category moves when the row is on a video
    playlist, or on no playlist. A non-Music row that lives only on music
    playlists stays, because YouTube often files soundtracks outside Music.
    """
    if (fields.get("content_kind") or "") == "video":
        return "move"
    names = playlist_names(fields)
    video = video_playlists(kinds)
    on_video = any(name in video for name in names)
    if category and yt_category.is_music(category):
        return "keep"
    if category:
        if on_video or not names:
            return "move"
        return "keep"
    if names and all(name in video for name in names):
        return "move"
    if fields.get("youtube_id") or len(fields.get("_key", "")) == 11:
        return "unclassified"
    return "keep"


def index_videos(root: Path) -> dict[str, Path]:
    found: dict[str, Path] = {}
    if not root.is_dir():
        return found
    for path in root.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in VIDEO_EXT:
            continue
        match = ID_RE.search(path.name)
        if match and match.group(1) not in found:
            found[match.group(1)] = path
    return found


def iter_metas(repo: Path):
    data = repo / "data"
    if not data.is_dir():
        return
    for child in sorted(data.iterdir()):
        meta = child / "meta.yaml"
        if child.is_dir() and meta.is_file():
            fields = read_fields(meta)
            fields["_key"] = child.name
            yield child, fields


def plan(cache: dict, kinds: dict) -> dict:
    nas = index_videos(VIDEO_ROOT)
    moves = []
    unclassified = []
    copies = []
    stay_strip = []
    seen = set()
    for repo in (MAIN, VGM):
        for child, fields in iter_metas(repo):
            vid = fields.get("youtube_id") or (child.name if len(child.name) == 11 else "")
            category = yt_category.category_of(vid, cache) if vid else ""
            verdict = decision(fields, category, kinds)
            if verdict == "move":
                moves.append((repo, child, fields, category))
                seen.add(child.name)
            elif verdict == "unclassified":
                unclassified.append((repo.name, child.name, fields.get("title") or ""))
            else:
                names = playlist_names(fields)
                dropped = [n for n in names if n in video_playlists(kinds)]
                if dropped:
                    stay_strip.append((repo, child, fields, dropped))
                if vid and vid in nas and yt_category.is_music(category):
                    copies.append(vid)
    for vid in nas:
        if vid in seen or vid in copies:
            continue
        if not any((repo / "data" / vid / "meta.yaml").is_file() for repo in (MAIN, VGM)):
            copies.append(vid)
    return {"moves": moves, "unclassified": unclassified, "copies": copies, "stay_strip": stay_strip, "nas": nas}


def ensure_repo() -> None:
    DEST.mkdir(parents=True, exist_ok=True)
    (DEST / "data").mkdir(exist_ok=True)
    (DEST / "catalog").mkdir(exist_ok=True)
    next_id = DEST / "catalog" / "next_id"
    if not next_id.is_file():
        next_id.write_text("1\n", encoding="utf-8")
    search = DEST / "search.yaml"
    if not search.is_file():
        search.write_text(
            "plugin: sqlite\ncollections:\n  index:\n    sources:\n      - type: meta_yaml\n"
            "        glob: data/**/meta.yaml\n    idFields: [_meta_dir, path, youtube_id, id]\n"
            "    ftsFields: [title, artist, album, playlists, account_labels]\n"
            "    filterFields: [id, content_kind, availability, artist, album, path, youtube_id, shelf, source, account_labels]\n"
            "    sortFields: [path, title, artist]\n",
            encoding="utf-8",
        )
    mirrors = DEST / "mirrors.yaml"
    if not mirrors.is_file():
        mirrors.write_text(
            "# Video records store a path relative to /media/ari/HD.\n"
            "http: http://127.0.0.1:8091\n"
            "bunny: \"\"\n"
            "ipfs_root: \"\"\n",
            encoding="utf-8",
        )
    readme = DEST / "README.md"
    if not readme.is_file():
        readme.write_text(
            "# youtube-videos\n\n"
            "Thin catalog for YouTube video playlists. Plaintext `data/<id>/meta.yaml` only.\n"
            "Video files stay on disk under `/media/ari/HD/Videos/Youtube` and "
            "`/media/ari/HD/Videos/Personal/YouTube Uploads`. This repo is not merged into the music browse catalog.\n",
            encoding="utf-8",
        )
    src_hooks = VGM / "hooks"
    dst_hooks = DEST / "hooks"
    if src_hooks.is_dir() and not dst_hooks.exists():
        shutil.copytree(src_hooks, dst_hooks)
    mcp = DEST / "mcp.yaml"
    if not mcp.is_file():
        mcp.write_text(
            "name: youtube-videos\nversion: \"0.1.0\"\ntools:\n"
            "  search_site:\n    description: Search the YouTube video catalog. Read only.\n"
            "    aliases: [search]\n    via: query\n    collection: index\n"
            "  read_track:\n    description: Read one video record. Pass path data/<id>/meta.yaml. Read only.\n"
            "    aliases: [fetch]\n    via: git_read\n",
            encoding="utf-8",
        )


def video_fields(fields: dict[str, str], category: str, nas: dict[str, Path]) -> dict[str, str]:
    out = {k: v for k, v in fields.items() if not k.startswith("_")}
    out.pop("id", None)
    out["content_kind"] = "video"
    vid = out.get("youtube_id") or fields.get("_key") or ""
    if vid in nas:
        rel = nas[vid].relative_to(HD).as_posix()
        out["path"] = rel
        out["availability"] = "local"
        out["shelf"] = "matched"
    elif (out.get("content_kind") == "video") and out.get("path"):
        pass
    elif not out.get("path"):
        out["availability"] = out.get("availability") or "youtube"
    if category and not out.get("album"):
        out["album"] = category
    return out


def apply_catalog(planned: dict, cache: dict) -> None:
    ensure_repo()
    nas = planned["nas"]
    for repo, child, fields, category in planned["moves"]:
        dest = DEST / "data" / child.name
        if dest.exists():
            shutil.rmtree(dest)
        body = video_fields(fields, category, nas)
        write_fields(dest / "meta.yaml", body)
        music_ids.write_meta_text(dest / "meta.yaml", (dest / "meta.yaml").read_text(encoding="utf-8"))
        shutil.rmtree(child)
    for vid in planned["copies"]:
        dest = DEST / "data" / vid
        if (dest / "meta.yaml").is_file():
            continue
        path = nas.get(vid)
        fields = {
            "title": path.stem if path else vid,
            "artist": "",
            "album": "",
            "duration_ms": "0",
            "content_kind": "video",
            "availability": "local" if path else "youtube",
            "shelf": "matched" if path else "youtube-only",
            "source": "youtube",
            "path": path.relative_to(HD).as_posix() if path else "",
            "content_sha256": "",
            "ipfs": "",
            "youtube_id": vid,
            "playlists": "",
            "account_labels": "",
        }
        # Prefer title/channel from the category cache when the music row stayed or is absent.
        cached = cache.get(vid) or {}
        fields["title"] = cached.get("title") or fields["title"]
        fields["artist"] = cached.get("channel") or ""
        write_fields(dest / "meta.yaml", fields)
        music_ids.write_meta_text(dest / "meta.yaml", (dest / "meta.yaml").read_text(encoding="utf-8"))
    kinds = load_kinds()
    video = video_playlists(kinds)
    for repo, child, fields, dropped in planned["stay_strip"]:
        if not (child / "meta.yaml").is_file():
            continue
        kept = [n for n in playlist_names(fields) if n not in video]
        fields = read_fields(child / "meta.yaml")
        fields["playlists"] = " | ".join(kept)
        write_fields(child / "meta.yaml", fields)
    # Refresh paths for rows already in the video repo once local files exist.
    for child, fields in iter_metas(DEST):
        vid = fields.get("youtube_id") or ""
        if vid in nas:
            fields["path"] = nas[vid].relative_to(HD).as_posix()
            fields["availability"] = "local"
            write_fields(child / "meta.yaml", fields)


def find_audio(video_id: str) -> list[Path]:
    root = HD / "Music/Library"
    if not root.is_dir():
        return []
    return [p for p in root.rglob(f"*[[]{video_id}[]]*") if p.is_file()]


def move_takeout() -> list[tuple[str, str]]:
    moved = []
    for child, fields in list(iter_metas(DEST)):
        if fields.get("source") != "takeout" or not fields.get("path"):
            continue
        src = HD / fields["path"]
        if not src.is_file():
            continue
        dest = UPLOADS_ROOT / src.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if src.resolve() != dest.resolve():
            shutil.move(str(src), str(dest))
        fields["path"] = dest.relative_to(HD).as_posix()
        write_fields(child / "meta.yaml", fields)
        moved.append((str(src), str(dest)))
        parent = src.parent
        for folder in (parent, parent.parent):
            try:
                folder.rmdir()
            except OSError:
                break
    return moved


def move_audio(ids: set[str]) -> list[str]:
    moved = []
    for vid in sorted(ids):
        for src in find_audio(vid):
            dest = AUDIO_ROOT / src.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.exists():
                dest = AUDIO_ROOT / f"{src.stem}-{vid}{src.suffix}"
            shutil.move(str(src), str(dest))
            moved.append(str(dest))
            parent = src.parent
            for folder in (parent, parent.parent):
                try:
                    folder.rmdir()
                except OSError:
                    break
    return moved


def nas_move_takeout_and_audio(takeout_names: list[str], audio_ids: set[str]) -> None:
    names = " ".join(json.dumps(n) for n in takeout_names)
    ids = " ".join(sorted(audio_ids))
    script = f"""
set -e
PUB={NAS_PUBLIC}
UPLOADS="$HOME/Videos/Personal/YouTube Uploads/Ari Asulin"
mkdir -p "$UPLOADS" "$PUB/Videos/Youtube-audio"
# Takeout videos currently sitting in the music library.
find "$PUB/Music/Library" -type f \\( -iname '*.mp4' -o -iname '*.mkv' -o -iname '*.webm' -o -iname '*.m4v' \\) | while read -r f; do
  base=$(basename "$f")
  mv "$f" "$UPLOADS/$base"
done
# Drop emptied folders later; remove mp3 extracts for moved video ids.
for id in {ids}; do
  find "$PUB/Music/Library" -type f -name "*\\[$id\\]*" -exec mv {{}} "$PUB/Videos/Youtube-audio/" \\;
done
find "$PUB/Music/Library" -type d -empty -delete || true
"""
    subprocess.run(["ssh", "-o", "BatchMode=yes", NAS, "bash", "-s"], input=script, text=True, check=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--files", action="store_true", help="move takeout videos and mp3 extracts after the catalog move")
    args = ap.parse_args()
    cache = yt_category.load_cache()
    kinds = load_kinds()
    planned = plan(cache, kinds)
    print(
        f"move={len(planned['moves'])} unclassified={len(planned['unclassified'])} "
        f"video_copies={len(planned['copies'])} strip_playlists={len(planned['stay_strip'])} "
        f"nas_files={len(planned['nas'])}",
        flush=True,
    )
    for repo, child, fields, category in planned["moves"][:12]:
        print(f"  move {repo.name}:{child.name} {category or '-'} {(fields.get('title') or '')[:60]}", flush=True)
    for row in planned["unclassified"][:12]:
        print(f"  unclassified {row[0]}:{row[1]} {row[2][:60]}", flush=True)
    if args.dry_run:
        return 0
    if not args.files:
        apply_catalog(planned, cache)
        print(f"catalog moved, next_id={music_ids.read_next_id(DEST)}", flush=True)
        return 0

    moved_ids = set()
    for child, fields in iter_metas(DEST):
        vid = fields.get("youtube_id") or ""
        if vid:
            moved_ids.add(vid)
    takeout = move_takeout()
    audio = move_audio(moved_ids)
    nas_move_takeout_and_audio([Path(dst).name for _, dst in takeout], moved_ids)
    print(f"takeout_moved={len(takeout)} audio_moved={len(audio)}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
