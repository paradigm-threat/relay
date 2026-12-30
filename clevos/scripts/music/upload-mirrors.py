#!/usr/bin/env python3
"""Copy catalog audio to our own mirrors under the catalog `path`. Never deletes.

  upload-mirrors.py ocremix|vgmix|chip|spc bunny|linode            copy new and changed files
  upload-mirrors.py ocremix bunny --check                          compare names, sizes and checksums only
  upload-mirrors.py vgmix bunny --limit 4                          use at most 4 MiB/s

Run again to resume. Keys stay in ~/.config/clevos/*.env. Bunny rejects a damaged upload because each
one carries its SHA-256. Linode copies go through rclone and are compared by MD5.
"""
from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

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


class Bunny:
    def __init__(self) -> None:
        e = env("bunny-music.env")
        self.host = e["BUNNY_STORAGE_REGION_HOST"].removeprefix("https://").strip("/")
        self.zone, self.key = e["BUNNY_STORAGE_ZONE"], e["BUNNY_STORAGE_PASSWORD"]

    def request(self, method: str, path: str, body=None, headers=None) -> tuple[int, bytes]:
        con = http.client.HTTPSConnection(self.host, timeout=300)
        try:
            con.request(method, f"/{self.zone}/{quote(path, safe='/')}", body, {"AccessKey": self.key, **(headers or {})})
            reply = con.getresponse()
            return reply.status, reply.read()
        finally:
            con.close()

    def listing(self, folder: str) -> dict[str, tuple[int, str]]:
        status, body = self.request("GET", folder.rstrip("/") + "/")
        if status == 404:
            return {}
        if status != 200:
            raise SystemExit(f"error: Bunny listing of {folder} failed ({status})")
        return {o["ObjectName"]: (o["Length"], (o.get("Checksum") or "").upper())
                for o in json.loads(body) if not o["IsDirectory"]}


class Paced:
    """File reader that shares one speed limit between all uploads."""
    lock, ready = threading.Lock(), 0.0

    def __init__(self, handle, rate: float) -> None:
        self.handle, self.rate = handle, rate

    def read(self, size: int = -1) -> bytes:
        data = self.handle.read(65536 if size < 0 else min(size, 65536))
        if data and self.rate:
            with Paced.lock:
                at = max(time.time(), Paced.ready)
                Paced.ready = at + len(data) / self.rate
            time.sleep(max(0.0, at - time.time()))
        return data


def sha256(path: Path) -> str:
    with path.open("rb") as fh:
        return hashlib.file_digest(fh, "sha256").hexdigest().upper()


def to_bunny(root: Path, prefix: str, paths: list[str], check: bool, limit: float) -> int:
    bunny = Bunny()
    have = {d: bunny.listing(d) for d in {os.path.dirname(prefix + p) for p in paths}}
    count = {"same": 0, "copied": 0, "different": 0}

    def one(rel: str) -> None:
        src, remote = root / rel, prefix + rel
        size, digest = src.stat().st_size, sha256(src)
        if have[os.path.dirname(remote)].get(os.path.basename(remote)) == (size, digest):
            count["same"] += 1
            return
        error: object = "missing or different"
        for wait in () if check else (3, 6, 12, 24, 48):
            try:
                with src.open("rb") as fh:
                    status, _ = bunny.request("PUT", remote, Paced(fh, limit * 2**20),
                                              {"Checksum": digest, "Content-Length": str(size)})
                if status == 201:
                    count["copied"] += 1
                    return
                error = status
            except OSError as exc:
                error = exc
            time.sleep(wait)
        count["different"] += 1
        print(f"FAIL {remote}: {error}", flush=True)

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(one, paths))
    print(f"bunny: {len(paths)} files, {count}")
    return count["different"]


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
    ap.add_argument("host", choices=["bunny", "linode"])
    ap.add_argument("--check", action="store_true", help="compare only, upload nothing")
    ap.add_argument("--limit", type=float, default=0, help="MiB per second (default: no limit)")
    args = ap.parse_args()
    root, prefix, key_file = COLLECTIONS[args.collection]
    paths = wanted(args.collection)
    absent = [p for p in paths if not (root / p).is_file()]
    for rel in absent:
        print(f"no local file: {rel}", file=sys.stderr)
    paths = [p for p in paths if p not in set(absent)]
    if args.host == "bunny":
        bad = to_bunny(root, prefix, paths, args.check, args.limit)
    else:
        bad = to_linode(root, prefix, paths, args.check, args.limit, key_file)
    return 1 if bad or absent else 0


if __name__ == "__main__":
    raise SystemExit(main())
