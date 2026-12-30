#!/usr/bin/env python3
"""Upload local music bytes to the private clevos-music Bunny zone.

Remote name is the content sha256 plus the file extension. The thin repo
keeps links only. Credentials stay in ~/.config/clevos/bunny-music.env.

  upload-bunny.py            upload track bytes listed in data/*/meta.yaml
  upload-bunny.py --catalog  publish catalog/browse.jsonl + playlists.json + featured.json only
  upload-bunny.py --path REL upload one catalog-relative file (Add to library)
  upload-bunny.py --index F  upload "local" rows of a clevos-dms library index
                             (covers --scan folder rows that have no meta.yaml)
  upload-bunny.py --video REL --to alena/ID.mp4   upload one video to the separate video zone
  upload-bunny.py --video-link alena/ID.mp4       print a signed link that works for 6 hours

Videos use their own zone, credentials (~/.config/clevos/bunny-video.env) and upload log.
yt-video-queue.py calls upload_video() for the whole queue.

Rows with availability "mirror", an origin, or an ocr_id (OC ReMix) are skipped here:
upload-mirrors.py copies OC ReMix, VGMix and game-music files under their catalog paths.
"""
from __future__ import annotations

import base64
import hashlib
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import quote

HD = Path("/media/ari/HD")
REPO = Path("/home/ari/dev/relay/clevos-music")
VGM_REPO = Path("/home/ari/dev/relay/clevos-vgm")
DATA = REPO / "data"
# Local/bunny rows in both tips share the same Bunny zone.
DATA_ROOTS = (DATA, VGM_REPO / "data")
ENV = Path.home() / ".config/clevos/bunny-music.env"
LEDGER = Path.home() / ".local/share/clevos/music/bunny-uploaded.txt"
VIDEO_ENV = Path.home() / ".config/clevos/bunny-video.env"
VIDEO_LEDGER = Path.home() / ".local/share/clevos/music/bunny-video-uploaded.txt"
VIDEO_TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mkv": "video/x-matroska"}


def load_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line or line.lstrip().startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        out[key.strip()] = value.strip()
    return out


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        fields[key.strip()] = value.strip().strip('"')
    return fields


def put_file(host: str, zone: str, password: str, remote: str, src: Path) -> None:
    url = f"https://{host}/{zone}/{remote}"
    header = Path.home() / ".config/clevos/bunny-upload.headers"
    header.write_text(f"AccessKey: {password}\nContent-Type: application/octet-stream\n", encoding="utf-8")
    header.chmod(0o600)
    proc = subprocess.run(
        [
            "curl",
            "-sS",
            "-f",
            "--retry",
            "3",
            "--retry-delay",
            "2",
            "-X",
            "PUT",
            "-H",
            f"@{header}",
            "--data-binary",
            f"@{src}",
            url,
        ],
        check=False,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip().splitlines()
        raise RuntimeError(detail[-1] if detail else f"curl {proc.returncode}")


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def video_done() -> set[str]:
    if not VIDEO_LEDGER.exists():
        return set()
    return {ln.split("\t")[0] for ln in VIDEO_LEDGER.read_text(encoding="utf-8").splitlines() if ln.strip()}


def upload_video(env: dict[str, str], remote: str, src: Path, sha256: str = "", max_secs: int = 6 * 3600) -> None:
    """Stream one file from disk to the video zone. Bunny checks the sha256 and refuses a damaged upload."""
    sha256 = sha256 or file_sha256(src)
    url = f"https://{env['BUNNY_STORAGE_REGION_HOST']}/{env['BUNNY_STORAGE_ZONE']}/{quote(remote, safe='/')}"
    headers = (f"AccessKey: {env['BUNNY_STORAGE_PASSWORD']}\nChecksum: {sha256.upper()}\n"
               f"Content-Type: {VIDEO_TYPES.get(src.suffix.lower(), 'application/octet-stream')}\n")
    # The key goes in on stdin, so it is never in the process list or a temp file.
    proc = subprocess.run(
        ["curl", "-sS", "-f", "--retry", "3", "--retry-delay", "5", "--speed-limit", "1000", "--speed-time", "180",
         "--max-time", str(max_secs), "-H", "@-", "-T", str(src).replace("\\", "\\\\"), "-g", url],
        input=headers, check=False, capture_output=True, text=True)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip().splitlines()
        raise RuntimeError(detail[-1] if detail else f"curl {proc.returncode}")
    VIDEO_LEDGER.parent.mkdir(parents=True, exist_ok=True)
    with VIDEO_LEDGER.open("a", encoding="utf-8") as handle:
        handle.write(f"{remote}\t{src.stat().st_size}\t{sha256}\n")


def video_link(env: dict[str, str], remote: str, valid_secs: int = 6 * 3600, now: float | None = None) -> str:
    """Signed link for the video pull zone; without a valid token the zone answers 403."""
    path = "/" + quote(remote, safe="/")
    expires = int((time.time() if now is None else now) + valid_secs)
    digest = hashlib.sha256(f"{env['BUNNY_CDN_TOKEN_KEY']}{path}{expires}".encode()).digest()
    token = base64.urlsafe_b64encode(digest).decode().rstrip("=")
    return f"https://{env['BUNNY_CDN_HOST']}{path}?token={token}&expires={expires}"


def purge_cdn(cdn_host: str, remote: str) -> str:
    """Drop the pull zone's cached copy (30-day max-age), via the logged-in `bunny` CLI."""
    bunny = shutil.which("bunny") or str(Path.home() / ".bunny/bin/bunny")
    if not Path(bunny).exists():
        return "purge skipped (bunny CLI not installed)"
    url = quote(f"https://{cdn_host}/{remote}", safe="")
    proc = subprocess.run(
        [bunny, "api", "POST", f"/purge?url={url}&async=false"],
        check=False, capture_output=True, text=True, timeout=120,
    )
    out = f"{proc.stdout}\n{proc.stderr}"
    if proc.returncode != 0 or "Not logged in" in out:
        return "purge FAILED (run `bunny login`); CDN may serve a stale copy"
    return "purged"


def track_paths(argv: list[str]):
    """Catalog-relative paths whose bytes belong on Bunny."""
    if "--path" in argv:
        rel = argv[argv.index("--path") + 1]
        if rel:
            yield rel
        return
    if "--index" in argv:
        index = Path(argv[argv.index("--index") + 1])
        for line in index.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            # Mirror rows (OC ReMix) stay on their public mirrors.
            if row.get("availability") == "local" and row.get("path"):
                yield row["path"]
        return
    for root in DATA_ROOTS:
        if not root.is_dir():
            continue
        for meta_path in sorted(root.glob("*/meta.yaml")):
            fields = parse_meta(meta_path)
            # Mirror files go up under their catalog paths with upload-mirrors.py, not here.
            if fields.get("availability") == "mirror" or fields.get("origin") or fields.get("ocr_id"):
                continue
            rel = fields.get("path") or ""
            if fields.get("content_sha256") and rel:
                yield rel


def main() -> int:
    args = sys.argv[1:]
    if "--video-link" in args:
        print(video_link(load_env(VIDEO_ENV), args[args.index("--video-link") + 1]))
        return 0
    if "--video" in args:
        rel, remote = args[args.index("--video") + 1], args[args.index("--to") + 1]
        if remote in video_done():
            print(f"already uploaded {remote}")
            return 0
        upload_video(load_env(VIDEO_ENV), remote, HD / rel)
        print(f"uploaded {remote}")
        return 0
    env = load_env(ENV)
    host = env["BUNNY_STORAGE_REGION_HOST"]
    zone = env["BUNNY_STORAGE_ZONE"]
    password = env["BUNNY_STORAGE_PASSWORD"]
    if "--catalog" in sys.argv[1:]:
        for name in ("browse.jsonl", "playlists.json", "featured.json"):
            put_file(host, zone, password, f"catalog/{name}", REPO / "catalog" / name)
            purge = purge_cdn(env["BUNNY_CDN_HOST"], f"catalog/{name}")
            print(f"published catalog/{name} ({purge})", flush=True)
        return 0
    done: set[str] = set()
    if LEDGER.exists():
        done = {line.strip() for line in LEDGER.read_text(encoding="utf-8").splitlines() if line.strip()}
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    uploaded = 0
    skipped = 0
    failed = 0
    for rel in track_paths(sys.argv[1:]):
        # Ledger is the catalog path. The pull zone URL is origin + "/" + path.
        if rel in done:
            skipped += 1
            continue
        src = HD / rel
        if not src.is_file():
            print(f"missing {rel}", flush=True)
            continue
        remote = quote(rel, safe="/")
        try:
            put_file(host, zone, password, remote, src)
        except (RuntimeError, OSError) as exc:
            failed += 1
            print(f"fail {remote} {exc}", flush=True)
            continue
        with LEDGER.open("a", encoding="utf-8") as handle:
            handle.write(rel + "\n")
        done.add(rel)
        uploaded += 1
        if uploaded % 50 == 0:
            print(f"uploaded {uploaded}", flush=True)
    print(f"uploaded {uploaded} skipped {skipped} failed {failed}", flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
