#!/usr/bin/env python3
"""Move origin:ocremix meta.yaml trees from clevos-music into clevos-ocremix.

Keeps main-repo rows that are local/bunny and only carry ocr_id (none expected).
Also moves catalog/audio-features-ocremix.jsonl → clevos-ocremix/catalog/audio-features.jsonl
when present. Does not touch HD/OCRemix audio files.

  move-ocremix-catalog.py --dry-run
  move-ocremix-catalog.py
"""
from __future__ import annotations

import argparse
import shutil
from pathlib import Path

import music_ids

MAIN = Path("/home/ari/dev/relay/clevos-music")
OCR = Path("/home/ari/dev/relay/clevos-ocremix")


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


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--main", type=Path, default=MAIN)
    ap.add_argument("--ocr", type=Path, default=OCR)
    args = ap.parse_args()

    src_data = args.main / "data"
    dst_data = args.ocr / "data"
    dst_data.mkdir(parents=True, exist_ok=True)
    (args.ocr / "catalog").mkdir(parents=True, exist_ok=True)

    move: list[Path] = []
    keep = 0
    for child in sorted(src_data.iterdir()):
        meta = child / "meta.yaml"
        if not child.is_dir() or not meta.is_file():
            continue
        f = read_fields(meta)
        if f.get("origin") == "ocremix" or f.get("availability") == "mirror":
            move.append(child)
        else:
            keep += 1

    print(f"move={len(move)} keep_in_main={keep} dest={dst_data}", flush=True)
    if args.dry_run:
        for p in move[:10]:
            print(f"  would move {p.name}", flush=True)
        if len(move) > 10:
            print(f"  … {len(move) - 10} more", flush=True)
        return 0

    for child in move:
        dest = dst_data / child.name
        if dest.exists():
            shutil.rmtree(dest)
        shutil.move(str(child), str(dest))
        # Ids are per repo: drop the source repo's id and take the next one in the destination.
        moved = dest / "meta.yaml"
        if moved.is_file():
            body = "\n".join(ln for ln in moved.read_text(encoding="utf-8").splitlines() if not ln.startswith("id:"))
            moved.write_text(body + "\n", encoding="utf-8")
            music_ids.write_meta_text(moved, body + "\n")

    side = args.main / "catalog" / "audio-features-ocremix.jsonl"
    if side.is_file():
        target = args.ocr / "catalog" / "audio-features.jsonl"
        if args.dry_run:
            print(f"would move features → {target}", flush=True)
        else:
            shutil.move(str(side), str(target))
            print(f"moved features → {target}", flush=True)

    print(f"done moved={len(move)}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
