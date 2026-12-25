#!/usr/bin/env python3
"""Upload local music bytes to the private clevos-music Bunny zone.

Remote name is the content sha256 plus the file extension. The thin repo
keeps links only. Credentials stay in ~/.config/clevos/bunny-music.env.

  upload-bunny.py            upload track bytes listed in data/*/meta.yaml
  upload-bunny.py --catalog  publish catalog/browse.jsonl + playlists.json + featured.json only
  upload-bunny.py --path REL upload one catalog-relative file (Add to library)
  upload-bunny.py --index F  upload "local" rows of a clevos-dms library index
                             (covers --scan folder rows that have no meta.yaml)

Rows with availability "mirror", an origin, or an ocr_id (OC ReMix) are never
uploaded; their local copies live in /media/ari/HD/OCRemix.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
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
            # Public-mirror tracks (OC ReMix) are hosted locally and on their mirrors, never on Bunny.
            if fields.get("availability") == "mirror" or fields.get("origin") or fields.get("ocr_id"):
                continue
            rel = fields.get("path") or ""
            if fields.get("content_sha256") and rel:
                yield rel


def main() -> int:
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
