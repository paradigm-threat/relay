#!/usr/bin/env python3
"""Download linked OC ReMix tracks from the public mirrors into a local copy.

Reads data/*/meta.yaml rows with `origin: ocremix` and saves each mirror file to

  /media/ari/HD/OCRemix/<File>.mp3

That folder sits outside ~/Music on purpose: ingest.py never sees it, so these
files never get a content_sha256 and upload-bunny.py never uploads them. The
catalog row stays `availability: mirror`; clevos-dms on NobiServ prefers the
synced copy (Public/OCRemix/) and falls back to the mirrors.

  ocremix-download.py [--limit N] [--dry-run] [--delay SEC]

Re-runnable: finished files are skipped, partial ones resume from .part.
"""
from __future__ import annotations

import argparse
import os
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import quote

MAIN_REPO = Path("/home/ari/dev/relay/clevos-music")
OCR_REPO = Path(os.environ.get("CLEVOS_OCREMIX_REPO", "/home/ari/dev/relay/clevos-ocremix"))
DEST = Path("/media/ari/HD/OCRemix")
LOG = Path.home() / ".local/share/clevos/music/ocremix/download.log"
UA = "clevos-music-linker/1.0 (personal library; polite crawl)"


def resolve_repo(explicit: Path | None = None) -> Path:
    if explicit is not None:
        return explicit
    if any((OCR_REPO / "data").glob("*/meta.yaml")):
        return OCR_REPO
    return MAIN_REPO


REPO = resolve_repo()


def read_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        fields[key.strip()] = value
    return fields


def mirror_origins() -> list[str]:
    hosts: list[str] = []
    active = False
    for line in (REPO / "mirrors.yaml").read_text(encoding="utf-8").splitlines():
        if line.startswith("ocremix:"):
            active = True
            continue
        if active:
            item = line.strip()
            if item.startswith("- "):
                hosts.append(item[2:].strip().strip("\"'").rstrip("/"))
            elif item and not item.startswith("#"):
                break
    return hosts


def log(msg: str) -> None:
    line = f"{time.strftime('%Y-%m-%dT%H:%M:%S')} {msg}"
    print(line, flush=True)
    with LOG.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def fetch(url: str, dest: Path) -> int:
    """Download url to dest (resuming dest.part); returns bytes in the final file."""
    part = dest.with_name(dest.name + ".part")
    have = part.stat().st_size if part.exists() else 0
    headers = {"User-Agent": UA}
    if have:
        headers["Range"] = f"bytes={have}-"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=60) as resp:
        ctype = resp.headers.get("Content-Type", "")
        if not ctype.startswith("audio/") and ctype != "application/octet-stream":
            raise RuntimeError(f"not audio ({ctype})")
        if have and resp.status != 206:
            have = 0
        expected = int(resp.headers.get("Content-Length") or 0) + have
        with part.open("ab" if have else "wb") as out:
            while True:
                chunk = resp.read(256 * 1024)
                if not chunk:
                    break
                out.write(chunk)
    size = part.stat().st_size
    if expected and size != expected:
        raise RuntimeError(f"short download {size}/{expected}")
    part.rename(dest)
    return size


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--delay", type=float, default=0.5, help="Pause between downloads (seconds)")
    ap.add_argument("--repo", type=Path, default=None, help="catalog tip (default: clevos-ocremix if populated)")
    args = ap.parse_args()

    global REPO
    REPO = resolve_repo(args.repo)
    log(f"repo={REPO}")

    hosts = mirror_origins()
    if not hosts:
        raise SystemExit("no ocremix mirrors in mirrors.yaml")
    DEST.mkdir(parents=True, exist_ok=True)
    LOG.parent.mkdir(parents=True, exist_ok=True)

    paths: dict[str, str] = {}
    for meta in sorted((REPO / "data").glob("*/meta.yaml")):
        f = read_meta(meta)
        if f.get("origin") == "ocremix" and f.get("path"):
            paths.setdefault(f["path"], meta.parent.name)
    todo = [p for p in sorted(paths) if not (DEST / Path(p).name).is_file()]
    log(f"linked={len(paths)} present={len(paths) - len(todo)} todo={len(todo)} dest={DEST}")
    if args.limit:
        todo = todo[: args.limit]
    if args.dry_run:
        for p in todo[:20]:
            log(f"would fetch {p}")
        return 0

    done = failed = 0
    total_bytes = 0
    for i, rel in enumerate(todo, 1):
        dest = DEST / Path(rel).name
        for host in hosts:
            try:
                total_bytes += fetch(f"{host}/{quote(rel, safe='/')}", dest)
                done += 1
                break
            except (urllib.error.URLError, OSError, RuntimeError) as exc:
                log(f"retry {rel} via next mirror ({host}: {exc})")
        else:
            failed += 1
            log(f"FAIL {rel}")
        if i % 50 == 0:
            log(f"progress {i}/{len(todo)} ok={done} fail={failed} {total_bytes / 1e9:.2f} GB")
        time.sleep(args.delay)
    log(f"done ok={done} fail={failed} {total_bytes / 1e9:.2f} GB")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
