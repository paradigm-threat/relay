#!/usr/bin/env python3
"""Fill the Relay featured radio rotation with the OC ReMix and VGMix songs on the NAS.

Reads a featured radio input (featured.json, playlists/*.m3u and its clearance
file), keeps every song already in it, and writes a new input beside it with
playlists/ocremix.m3u and playlists/vgmix.m3u filled in. relay-gateway's
edge/tools/featured-radio.py shuffles all of it as one list.

Only complete copies count: a song is written when the NAS file has the same
size as the local one. Songs are matched by file, so a remix that both libraries
list is written once, under OC ReMix. Nothing is copied, uploaded or started.

  build-featured-radio.py --base DIR --base-clearance FILE --out DIR
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import unquote

HERE = Path(__file__).resolve().parent
LOCAL = Path(os.environ.get("LOCAL_HD", "/media/ari/HD"))
HOST = os.environ.get("NAS_HOST", "ari@10.0.0.109")
PUBLIC = os.environ.get("NAS_PUBLIC", "/share/CACHEDEV1_DATA/Public")
FOLDERS = {"ocremix": "OCRemix", "vgmix": "Music/VGMixArchive"}

spec = importlib.util.spec_from_file_location("library_playlists", HERE / "build-library-playlists.py")
library = importlib.util.module_from_spec(spec)
spec.loader.exec_module(library)


def local_files(folder: str) -> dict[str, int]:
    root = LOCAL / folder
    return {f"{folder}/{p.relative_to(root)}": p.stat().st_size for p in root.rglob("*.mp3")}


def nas_files(folder: str) -> dict[str, int]:
    command = f"cd '{PUBLIC}' && find '{folder}' -type f -name '*.mp3' -exec stat -c '%s %n' {{}} +"
    out = subprocess.run(["ssh", "-o", "BatchMode=yes", HOST, command], check=True, capture_output=True, text=True)
    return {name: int(size) for size, name in (line.split(" ", 1) for line in out.stdout.splitlines())}


def duration_ms(path: str) -> int:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                          str(LOCAL / path)], capture_output=True, text=True).stdout.strip()
    try:
        return round(float(out) * 1000)
    except ValueError:
        return 0


def digest(path: str) -> str:
    with (LOCAL / path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def same_audio(files: dict[str, int]) -> dict[str, str]:
    """Map each byte-identical copy to the first path that holds it."""
    sizes: dict[int, list[str]] = {}
    for path, size in files.items():
        sizes.setdefault(size, []).append(path)
    first: dict[str, str] = {}
    copies = {}
    for group in sizes.values():
        if len(group) > 1:
            for path in group:
                kept = first.setdefault(digest(path), path)
                if kept != path:
                    copies[path] = kept
    return copies


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", type=Path, required=True, help="current featured input")
    ap.add_argument("--base-clearance", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()

    featured = json.loads((args.base / "featured.json").read_text())
    clearance = json.loads(args.base_clearance.read_text())
    names = [row["id"] for row in featured["featured"]]
    lists = {name: (args.base / "playlists" / f"{name}.m3u").read_text() for name in names}
    before = len(clearance["tracks"])

    wanted: dict[str, tuple[str, str]] = {}
    for lib, load in (("ocremix", library.ocremix_songs), ("vgmix", library.vgmix_songs)):
        repo = library.REPOS[lib]
        songs, absent = load(repo, library.load_rows(repo))
        ocremix = library.mirror_value(library.REPOS["ocremix"], "ocremix").rstrip("/") + "/"
        for song in songs:
            # The OC ReMix copy is one flat folder; VGMix keeps the archive's paths.
            url = unquote(song["url"])
            if url.startswith(ocremix):
                path = f"{FOLDERS['ocremix']}/{url.rsplit('/', 1)[1]}"
            else:
                base = library.mirror_value(repo, "playlist_base").rstrip("/") + "/"
                path = f"{FOLDERS['vgmix']}/{url.removeprefix(base)}"
            label = f"{song['artist']} — {song['title']}" if song["artist"] else song["title"]
            wanted.setdefault(path, (lib, re.sub(r"\s+", " ", label).strip()[:240] or Path(path).stem[:240]))
        print(f"{lib}: {len(songs)} songs in the catalog, {len(absent)} rows without audio")

    local = {path: size for folder in FOLDERS.values() for path, size in local_files(folder).items()}
    nas = {path: size for folder in FOLDERS.values() for path, size in nas_files(folder).items()}
    ready = [path for path in wanted if path in local and nas.get(path) == local[path]]
    copies = same_audio({path: local[path] for path in ready})
    ready = [path for path in ready if path not in copies]
    with ThreadPoolExecutor(6) as pool:
        lengths = dict(zip(ready, pool.map(duration_ms, ready)))

    entries: dict[str, list[str]] = {lib: ["#EXTM3U"] for lib in FOLDERS}
    unplayable = 0
    for path in ready:
        if not 1000 <= lengths[path] <= 86_400_000:
            unplayable += 1
            continue
        lib, title = wanted[path]
        entries[lib] += [f"#EXTINF:{round(lengths[path] / 1000)},{title}", path]
        clearance["tracks"][path] = {
            "id": f"{lib}-{hashlib.sha256(path.encode()).hexdigest()[:20]}",
            "title": title, "file": path, "duration_ms": lengths[path],
        }
    for lib, lines in entries.items():
        lists[lib] = "\n".join(lines) + "\n"
        if lib not in names:
            featured["featured"].append({"id": lib})

    (args.out / "featured/playlists").mkdir(parents=True, exist_ok=True)
    (args.out / "featured/featured.json").write_text(json.dumps(featured, indent=2) + "\n")
    for name, text in lists.items():
        (args.out / "featured/playlists" / f"{name}.m3u").write_text(text)
    (args.out / "clearance.json").write_text(json.dumps(clearance, ensure_ascii=False, indent=0) + "\n")

    counts = {lib: (len(lines) - 1) // 2 for lib, lines in entries.items()}
    total = before + sum(counts.values())
    print(f"existing: {before} songs ({before / total:.2%})")
    for lib, count in counts.items():
        print(f"{lib}: {count} songs ({count / total:.2%})")
    print(f"left out: {len(wanted) - len(ready) - len(copies)} not complete on the NAS, "
          f"{len(copies)} identical copies, {unplayable} without a usable length")
    print(f"total: {total} songs")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
