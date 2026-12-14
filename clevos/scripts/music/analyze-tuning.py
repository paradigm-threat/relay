#!/usr/bin/env python3
"""Thin wrapper: run ct-music-tuning analyze / verify-sleep / batch-retune.

Expects a release or debug binary built from clevertree-components:
  cargo build -p ct-music-dsp --features cli --release
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path("/home/ari/dev/relay/clevos-music")
COMPONENTS = Path("/home/ari/dev/clevertree-components")
DEFAULT_SIDECAR = REPO / "catalog" / "tuning-features.jsonl"


def find_bin() -> Path:
    for p in (
        COMPONENTS / "target/release/ct-music-tuning",
        COMPONENTS / "target/debug/ct-music-tuning",
        Path(shutil.which("ct-music-tuning") or ""),
    ):
        if p and p.is_file():
            return p
    sys.exit(
        "ct-music-tuning not found; build with:\n"
        "  cd /home/ari/dev/clevertree-components && "
        "cargo build -p ct-music-dsp --features cli --release"
    )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    an = sub.add_parser("analyze", help="Analyze files into sidecar")
    an.add_argument("paths", nargs="+", type=Path)
    an.add_argument("--sidecar", type=Path, default=DEFAULT_SIDECAR)
    an.add_argument("--write-tags", action="store_true")

    vs = sub.add_parser("verify-sleep", help="Verify Sleep 432 album")
    vs.add_argument("--roots", type=Path, nargs="+", required=True)
    vs.add_argument("--out", type=Path, default=REPO / "logs" / "sleep-432-verify.tsv")
    vs.add_argument("--apply-album-claim", action="store_true")
    vs.add_argument("--sidecar", type=Path, default=DEFAULT_SIDECAR)

    br = sub.add_parser("batch-retune", help="Write {id}.a432.wav into song cache")
    br.add_argument("--sidecar", type=Path, default=DEFAULT_SIDECAR)
    br.add_argument("--cache-dir", type=Path, required=True)
    br.add_argument("--force", action="store_true")
    br.add_argument("--limit", type=int, default=0)

    args = ap.parse_args()
    bin_path = find_bin()
    cmd = [str(bin_path)]
    if args.cmd == "analyze":
        cmd += ["analyze", *[str(p) for p in args.paths], "--sidecar", str(args.sidecar)]
        if args.write_tags:
            cmd.append("--write-tags")
    elif args.cmd == "verify-sleep":
        cmd += ["verify-sleep"]
        for r in args.roots:
            cmd += ["--roots", str(r)]
        cmd += ["--out", str(args.out), "--sidecar", str(args.sidecar)]
        if args.apply_album_claim:
            cmd.append("--apply-album-claim")
    elif args.cmd == "batch-retune":
        cmd += [
            "batch-retune",
            "--sidecar",
            str(args.sidecar),
            "--cache-dir",
            str(args.cache_dir),
            "--limit",
            str(args.limit),
        ]
        if args.force:
            cmd.append("--force")
    print("+", " ".join(cmd), file=sys.stderr)
    return subprocess.call(cmd)


if __name__ == "__main__":
    raise SystemExit(main())
