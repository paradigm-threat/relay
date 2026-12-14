#!/usr/bin/env python3
"""Resolve a permanent track address.

  track-ref.py clevos-music:42            print the track's fields as JSON
  track-ref.py clevos-ocremix:776 --root ~/dev/relay

`<repo>:<id>` is enough to find any track: `<repo>` is the tip name, `<id>` is the `id:` in that
tip's data/<key>/meta.yaml (shown as `pid` / `ref` in browse.jsonl).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import music_ids


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ref")
    ap.add_argument("--root", type=Path, default=Path("/home/ari/dev/relay"), help="directory holding the repo checkouts")
    args = ap.parse_args()
    try:
        hit = music_ids.resolve(args.ref, args.root)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 2
    if hit is None:
        print(f"not found: {args.ref}", file=sys.stderr)
        return 1
    print(json.dumps(hit, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
