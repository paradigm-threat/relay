#!/usr/bin/env python3
"""Copy catalog audio to our Linode mirrors under the catalog `path`. Never deletes.

  upload-mirrors.py ocremix|vgmix|chip|spc linode                  copy new and changed files
  upload-mirrors.py ocremix linode --check                         compare names, sizes and checksums only
  upload-mirrors.py vgmix linode --limit 4                         use at most 4 MiB/s

Run again to resume. Keys stay in ~/.config/clevos/*.env. Copies go through rclone and are compared by MD5.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HD = Path("/media/ari/HD")
TIPS = Path("/home/ari/dev/relay")
CONFIG = Path.home() / ".config/clevos"
CACHE = "Cache-Control: public, max-age=31536000, immutable"
# collection -> (local folder, remote folder, Linode key file)
COLLECTIONS = {
    "ocremix": (HD / "OCRemix", "files/music/remixes/", "linode-game-music.env"),
    "chip": (HD / "ChiptuneArchives", "files/music/chiptunes/archives/", "linode-game-music.env"),
    "spc": (HD, "", "linode-game-music.env"),
    "vgmix": (HD / "Music/VGMixArchive", "", "linode-vgmix.env"),
}


def jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def wanted(name: str) -> list[str]:
    """Paths below the remote folder, taken from the catalog so stray local files are never uploaded."""
    if name == "vgmix":
        paths = [f"{d}/{p.name}" for d in ("vgmix1", "vgmix2x") for p in (COLLECTIONS[name][0] / d).glob("*.mp3")]
    elif name == "spc":
        paths = (TIPS / "clevos-vgm/catalog/linode-paths.txt").read_text(encoding="utf-8").splitlines()
    else:
        file = "clevos-chip/catalog/packs.jsonl" if name == "chip" else "clevos-ocremix/catalog/browse.jsonl"
        paths = [r.get("path") or "" for r in jsonl(TIPS / file)]
    prefix = COLLECTIONS[name][1]
    return sorted({p.removeprefix(prefix) for p in paths if p})


def env(name: str) -> dict[str, str]:
    out = {}
    for line in (CONFIG / name).read_text(encoding="utf-8").splitlines():
        key, sep, value = line.removeprefix("export ").partition("=")
        if sep and not key.startswith("#"):
            out[key.strip()] = value.strip().strip("\"'")
    return out


def to_linode(root: Path, prefix: str, paths: list[str], check: bool, limit: float, key_file: str) -> int:
    e = env(key_file)
    # E3 buckets reject ACL headers, so none are set.
    remote = {**os.environ, "RCLONE_CONFIG": "/dev/null", "RCLONE_CONFIG_L_TYPE": "s3", "RCLONE_CONFIG_L_PROVIDER": "Linode",
              "RCLONE_CONFIG_L_REGION": "us-iad-2", "RCLONE_CONFIG_L_NO_CHECK_BUCKET": "true",
              "RCLONE_CONFIG_L_ENDPOINT": e["LINODE_OBJ_ENDPOINT"].removeprefix("https://"),
              "RCLONE_CONFIG_L_ACCESS_KEY_ID": e["LINODE_OBJ_ACCESS_KEY"],
              "RCLONE_CONFIG_L_SECRET_ACCESS_KEY": e["LINODE_OBJ_SECRET_KEY"]}
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".txt") as listed:
        listed.write("".join(f"{p}\n" for p in paths))
        listed.flush()
        base = [str(root), f"l:{e['LINODE_OBJ_BUCKET']}/{prefix}", "--files-from-raw", listed.name]
        if check:
            cmd = ["rclone", "check", *base, "--one-way"]
        else:
            cmd = ["rclone", "copy", *base, "--header-upload", CACHE, "--retries", "5", "--stats", "30s", "--stats-one-line", "-v"]
            if limit:
                cmd += ["--bwlimit", f"{limit}M"]
        return subprocess.run(cmd, env=remote, check=False).returncode


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("collection", choices=COLLECTIONS)
    ap.add_argument("host", choices=["linode"])
    ap.add_argument("--check", action="store_true", help="compare only, upload nothing")
    ap.add_argument("--limit", type=float, default=0, help="MiB per second (default: no limit)")
    args = ap.parse_args()
    root, prefix, key_file = COLLECTIONS[args.collection]
    paths = wanted(args.collection)
    absent = [p for p in paths if not (root / p).is_file()]
    for rel in absent:
        print(f"no local file: {rel}", file=sys.stderr)
    paths = [p for p in paths if p not in set(absent)]
    bad = to_linode(root, prefix, paths, args.check, args.limit, key_file)
    return 1 if bad or absent else 0


if __name__ == "__main__":
    raise SystemExit(main())
