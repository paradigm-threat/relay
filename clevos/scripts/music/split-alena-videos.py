#!/usr/bin/env python3
"""Move Alena's rows out of youtube-videos into the private alena-videos catalog.

A row moves when one of its playlists starts with Toddler or Baby or is Alena Flower Girl, or when it
is on no playlist but its file sits in a Toddler*/Baby* folder. Music-catalog rows are never touched.
youtube-videos is backed up to ~/.local/share/clevos/music/backups/ first. Safe to repeat.

  split-alena-videos.py --dry-run
  split-alena-videos.py
"""
from __future__ import annotations

import importlib.util
import shutil
import subprocess
import sys
import tarfile
import time
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("yt_video_queue", HERE / "yt-video-queue.py")
queue = importlib.util.module_from_spec(spec)
spec.loader.exec_module(queue)
catalog, SRC, DEST = queue.catalog, queue.OTHER_REPO, queue.ALENA_REPO

README = """# alena-videos

Private catalog of Alena's YouTube playlists: the Toddler and Baby playlists and Alena Flower Girl.
Plaintext `data/<youtube id>/meta.yaml` only; no video files are stored in git.

- `path` is relative to `/media/ari/HD`.
- `bunny_path` is the file's name in the private Bunny video zone. That zone needs signed links
  (`clevos/scripts/music/upload-bunny.py --video-link <bunny_path>`).
- `audio_path` is the older sound-only copy, where there is one.

Downloads are run by `clevos/scripts/music/yt-video-queue.py`. Other video playlists are in
`youtube-videos`. This catalog is not part of the music browse catalog.
"""


def belongs(fields: dict[str, str]) -> str:
    names = catalog.playlist_names(fields)
    if queue.is_alena(names):
        return "playlist"
    parts = (fields.get("path") or "").split("/")
    if not names and parts[:2] == ["Videos", "Youtube"] and len(parts) > 3 and parts[2].startswith(("Toddler", "Baby")):
        return "folder"
    return ""


def scaffold() -> None:
    (DEST / "data").mkdir(parents=True, exist_ok=True)
    (DEST / "catalog").mkdir(exist_ok=True)
    if not (DEST / "catalog/next_id").is_file():
        (DEST / "catalog/next_id").write_text("1\n", encoding="utf-8")
    for name in ("search.yaml", "mirrors.yaml", "mcp.yaml"):
        text = (SRC / name).read_text(encoding="utf-8").replace("youtube-videos", "alena-videos")
        if not (DEST / name).is_file():
            (DEST / name).write_text(text, encoding="utf-8")
    if not (DEST / "hooks").exists():
        shutil.copytree(SRC / "hooks", DEST / "hooks")
    if not (DEST / "README.md").is_file():
        (DEST / "README.md").write_text(README, encoding="utf-8")
    if not (DEST / ".gitignore").is_file():
        # Records only: a stray video, cookie or credentials file must not be committable.
        (DEST / ".gitignore").write_text("*.lock\n*.tmp\n*.env\n*cookies*\n*.mp4\n*.mkv\n*.webm\n*.m4v\n*.mp3\n",
                                         encoding="utf-8")
    if not (DEST / ".git").is_dir():
        subprocess.run(["git", "init", "-q", "-b", "main", str(DEST)], check=True)


def main() -> int:
    rows = [(child, fields, belongs(fields)) for child, fields in catalog.iter_metas(SRC)]
    moving = [(c, f) for c, f, why in rows if why]
    print(f"{len(rows)} rows, moving {len(moving)}: {dict(Counter(w for *_, w in rows if w))}")
    if "--dry-run" in sys.argv or not moving:
        return 0
    backup = queue.STATE_DIR / "backups" / f"youtube-videos-{time.strftime('%Y%m%d-%H%M%S')}.tar.gz"
    backup.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(backup, "w:gz") as tar:
        tar.add(SRC, arcname=SRC.name)
    print(f"backup {backup}")
    scaffold()
    for child, fields in moving:
        meta = DEST / "data" / child.name / "meta.yaml"
        if not meta.is_file():
            body = {k: v for k, v in fields.items() if k not in ("id", "_key")}
            catalog.write_fields(meta.with_suffix(".tmp"), body)
            text = meta.with_suffix(".tmp").read_text(encoding="utf-8")
            meta.with_suffix(".tmp").unlink()
            queue.music_ids.write_meta_text(meta, text)
        got = catalog.read_fields(meta)
        if any(got.get(k, "") != v for k, v in fields.items() if k not in ("id", "_key")):
            print(f"kept in both, copy differs: {child.name}")
            continue
        shutil.rmtree(child)
    left = sum(1 for _ in catalog.iter_metas(SRC))
    print(f"alena-videos {sum(1 for _ in catalog.iter_metas(DEST))} rows, youtube-videos {left} rows")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
