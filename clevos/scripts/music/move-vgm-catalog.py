#!/usr/bin/env python3
"""Move video-game rendered / OST metas from clevos-music into clevos-vgm.

Selection: playlists include VGM, Katie VGM, or vgm+; OR the row is a local
SPC / rendered rip (album "Video Game OST", path under Video Game OST, or a
canonical rip album from vgm_identity). Skips origin:ocremix / availability:mirror.

Reassigns permanent ids in the destination tip. Does not touch audio files.

  move-vgm-catalog.py --dry-run
  move-vgm-catalog.py
"""
from __future__ import annotations

import argparse
import json
import shutil
from collections import Counter
from pathlib import Path

import music_ids
import vgm_identity

MAIN = Path("/home/ari/dev/relay/clevos-music")
VGM = Path("/home/ari/dev/relay/clevos-vgm")
VGM_PLAYLISTS = {"VGM", "Katie VGM", "vgm+"}
VGM_ALBUM = "Video Game OST"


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
    return [p.strip() for p in raw.replace("|", ",").split(",") if p.strip()]


def should_move(fields: dict[str, str]) -> bool:
    if fields.get("origin") == "ocremix" or fields.get("availability") == "mirror":
        return False
    pls = set(playlist_names(fields))
    if pls & VGM_PLAYLISTS:
        return True
    if (fields.get("album") or "").strip() == VGM_ALBUM:
        return True
    return vgm_identity.is_vgm_rip(fields)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--main", type=Path, default=MAIN)
    ap.add_argument("--vgm", type=Path, default=VGM)
    args = ap.parse_args()

    src_data = args.main / "data"
    dst_data = args.vgm / "data"
    dst_data.mkdir(parents=True, exist_ok=True)
    (args.vgm / "catalog").mkdir(parents=True, exist_ok=True)

    move: list[Path] = []
    keep = 0
    for child in sorted(src_data.iterdir()):
        meta = child / "meta.yaml"
        if not child.is_dir() or not meta.is_file():
            continue
        f = read_fields(meta)
        if should_move(f):
            move.append(child)
        else:
            keep += 1

    print(f"move={len(move)} keep_in_main={keep} dest={dst_data}", flush=True)
    if args.dry_run:
        for p in move[:15]:
            f = read_fields(p / "meta.yaml")
            print(f"  would move {p.name} album={f.get('album')!r} pls={f.get('playlists')!r}", flush=True)
        if len(move) > 15:
            print(f"  … {len(move) - 15} more", flush=True)
        return 0

    # Drop source ids; destination assigns fresh sequential ids.
    for child in move:
        dest = dst_data / child.name
        if dest.exists():
            shutil.rmtree(dest)
        shutil.move(str(child), str(dest))
        moved = dest / "meta.yaml"
        if moved.is_file():
            body = "\n".join(
                ln for ln in moved.read_text(encoding="utf-8").splitlines() if not ln.startswith("id:")
            )
            moved.write_text(body + ("\n" if body and not body.endswith("\n") else ""), encoding="utf-8")
            music_ids.write_meta_text(moved, moved.read_text(encoding="utf-8"))

    # Facet stubs for the VGM tip (counts refreshed by build-browse-index).
    pl_counts: Counter[str] = Counter()
    for child in dst_data.iterdir():
        meta = child / "meta.yaml"
        if not meta.is_file():
            continue
        f = read_fields(meta)
        for p in playlist_names(f):
            pl_counts[p] += 1
        album = (f.get("album") or "").strip()
        if album == VGM_ALBUM:
            pl_counts[VGM_ALBUM] += 1
    playlists = [{"name": n, "count": c} for n, c in pl_counts.most_common()]
    (args.vgm / "catalog" / "playlists.json").write_text(
        json.dumps({"v": 1, "playlists": playlists, "genres": [], "artists": []}, ensure_ascii=False, indent=2)
        + "\n",
        encoding="utf-8",
    )

    print(f"done moved={len(move)} next_id={music_ids.read_next_id(args.vgm)}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
