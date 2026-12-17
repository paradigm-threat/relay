#!/usr/bin/env python3
"""Import NAS movie libraries into the clevos-movies thin tip.

Scans NobiServ Public/Videos (same libraries / skip / dedupe rules as
generate_movie_playlists.py). Falls back to HD All Movies.m3u when NAS is down.

Writes data/<key>/meta.yaml only — never stages video binaries.

  import-nas-movies.py              scan + write metas
  import-nas-movies.py --dry-run    print counts only
  import-nas-movies.py --m3u-only   force M3U fallback
  import-nas-movies.py --deep --libs "General Movies,Horror and SciFi,Other Movies,Christmas"
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import os
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import unquote

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import movies_paths as mp  # noqa: E402

REPO = Path("/home/ari/dev/relay/clevos-movies")
DATA = REPO / "data"
CATALOG = REPO / "catalog"
NEXT_ID = CATALOG / "next_id"
PLAYLISTS_JSON = CATALOG / "playlists.json"
M3U_FALLBACK = Path("/media/ari/HD/Videos/Movies/Playlists/All Movies.m3u")
PLAYLIST_GEN = Path("/media/ari/HD/Videos/Movies/Playlists/generate_movie_playlists.py")
DEFAULT_DEEP_LIBS = (
    "General Movies",
    "Horror and SciFi",
    "Other Movies",
    "Christmas",
)

META_ORDER = (
    "id",
    "title",
    "year",
    "content_kind",
    "availability",
    "origin",
    "shelf",
    "source",
    "library",
    "collection",
    "path",
    "playlists",
    "bytes",
)

YEAR_PAREN_RE = re.compile(r"\((19|20)\d{2}\)\s*$")
TRAILING_X_RE = re.compile(r"\s+x$", re.I)


def log(msg: str) -> None:
    print(msg, flush=True)


def clean_title_fix(title: str) -> str:
    """Drop orphaned ' x' left by quality-token stripping (e.g. x264 → x)."""
    t = (title or "").strip()
    t = TRAILING_X_RE.sub("", t).strip()
    t = re.sub(r"\s{2,}", " ", t)
    return t or "Unknown"


def load_playlist_gen():
    spec = importlib.util.spec_from_file_location("movie_playlists", PLAYLIST_GEN)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"cannot load {PLAYLIST_GEN}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def find_nas_root() -> Path | None:
    """Prefer live mounts listed in tip mirrors.yaml (local_mounts / on_nas)."""
    origins = mp.load_list_origins(REPO / "mirrors.yaml")
    candidates = [Path(p) for p in origins.get("local_mounts", []) + origins.get("on_nas", [])]
    for p in candidates:
        if p.is_dir() and (p / "General Movies").is_dir():
            return p
    return None


def storage_key(title: str, year: int | None, relpath: str) -> str:
    """Stable opaque key from title+year; fall back to path hash."""
    base = re.sub(r"[^a-z0-9]+", "-", (title or "unknown").lower()).strip("-")[:48] or "movie"
    y = str(year or 0)
    digest = hashlib.sha1(f"{title}|{year or 0}|{relpath}".encode()).hexdigest()[:10]
    return f"{base}-{y}-{digest}"


def yaml_quote(v: object) -> str:
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, int) and not isinstance(v, bool):
        return str(v)
    if v is None:
        return '""'
    s = str(v).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{s}"'


def write_meta(path: Path, fields: dict) -> None:
    keys = [k for k in META_ORDER if k in fields] + [k for k in fields if k not in META_ORDER]
    lines = [f"{k}: {yaml_quote(fields[k])}" for k in keys]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def parse_meta_file(meta: Path) -> dict:
    fields: dict = {}
    for line in meta.read_text(encoding="utf-8", errors="replace").splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        v = v.strip()
        if len(v) >= 2 and v[0] == v[-1] == '"':
            v = v[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        elif k.strip() in ("id", "year", "bytes"):
            try:
                v = int(v)
            except ValueError:
                pass
        fields[k.strip()] = v
    fields["_key"] = meta.parent.name
    return fields


def read_existing() -> tuple[dict[str, int], dict[str, dict]]:
    """storage_key → id, and norm_key(title|year) → meta fields (for in-place updates)."""
    by_key: dict[str, int] = {}
    by_norm: dict[str, dict] = {}
    if not DATA.is_dir():
        return by_key, by_norm
    for meta in DATA.glob("*/meta.yaml"):
        fields = parse_meta_file(meta)
        mid = fields.get("id")
        if not isinstance(mid, int):
            continue
        by_key[fields["_key"]] = mid
        title = clean_title_fix(str(fields.get("title") or ""))
        year = fields.get("year") or 0
        try:
            year_i = int(year) or None
        except (TypeError, ValueError):
            year_i = None
        # Local norm (same rules as playlist gen) — filled once mod is available in write_catalog
        by_norm[f"{title.lower()}|{year_i or 0}"] = fields
    return by_key, by_norm


def next_id_value(existing: dict[str, int]) -> int:
    tip = 1
    if NEXT_ID.is_file():
        tip = int(NEXT_ID.read_text(encoding="utf-8").strip() or "1")
    if existing:
        tip = max(tip, max(existing.values()) + 1)
    return tip


def availability_for(relpath: str) -> str:
    # Canonical bytes live on NAS Public/Videos. "local" only when a tip mount sees the file.
    if mp.first_existing_local(REPO, relpath) is not None:
        return "local"
    return "mirror"


def parse_m3u(path: Path) -> list[dict]:
    """Parse All Movies.m3u into inventory-shaped dicts (no size when unknown)."""
    movies: list[dict] = []
    title = ""
    year = None
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        s = line.strip()
        if s.startswith("#EXTINF:"):
            disp = s.split(",", 1)[-1].strip()
            year = None
            m = YEAR_PAREN_RE.search(disp)
            if m:
                year = int(m.group(0)[1:5])
                title = YEAR_PAREN_RE.sub("", disp).strip()
            else:
                title = disp
            continue
        if not s or s.startswith("#"):
            continue
        if s.startswith("smb://"):
            # smb://host/public/Videos/<relpath>
            marker = "/Videos/"
            idx = s.find(marker)
            if idx < 0:
                marker = "/videos/"
                idx = s.lower().find(marker)
            if idx < 0:
                continue
            rel = unquote(s[idx + len(marker) :])
        else:
            rel = unquote(s)
        parts = rel.split("/")
        library = parts[0] if parts else ""
        collection = parts[1] if len(parts) > 2 else None
        movies.append(
            {
                "title": title or Path(rel).stem,
                "year": year,
                "relpath": rel,
                "size": 0,
                "library": library,
                "collection": collection,
                "folder": Path(rel).parent.name if "/" in rel else library,
                "tags": [library] if library else [],
            }
        )
        title = ""
        year = None
    return movies


def invent_from_nas(mod, libs: list[str] | None = None) -> tuple[list[dict], list[dict]]:
    root = find_nas_root()
    if root is None:
        raise FileNotFoundError("NAS Videos root not mounted")
    # Point the playlist module at the live root
    mod.ROOT = root
    use = libs or list(mod.LIBRARIES)
    movies: list[dict] = []
    for lib in use:
        movies.extend(mod.scan_library(lib))
    for rec in movies:
        rec["title"] = clean_title_fix(rec.get("title") or "")
        rec["tags"] = mod.assign_tags(rec)
    deduped = mod.dedup_movies(movies)
    return movies, deduped


def invent_deep_files(mod, libs: list[str]) -> tuple[list[dict], list[dict]]:
    """One candidate per video file (year from filename). Avoids sequel clustering drops."""
    root = find_nas_root()
    if root is None:
        raise FileNotFoundError("NAS Videos root not mounted")
    mod.ROOT = root
    movies: list[dict] = []
    for lib in libs:
        lib_path = root / lib
        if not lib_path.is_dir():
            log(f"MISSING library: {lib}")
            continue
        log(f"Deep-scanning {lib}...")
        vids = mod.walk_videos(str(lib_path))
        kept = 0
        for path, size in vids:
            if size < mod.MIN_KEEP:
                continue
            bn = os.path.basename(path)
            if mod.is_junk_file(bn):
                continue
            if mod.EPISODE_RE.search(bn):
                continue
            parent = os.path.basename(os.path.dirname(path))
            collection = None
            if parent and parent != lib:
                if mod.name_looks_like_collection(parent):
                    collection = mod.collection_label(parent)
                else:
                    collection = parent
            rec = mod.movie_record(path, size, lib, collection, bn)
            rec["title"] = clean_title_fix(rec.get("title") or "")
            rec["tags"] = mod.assign_tags(rec)
            movies.append(rec)
            kept += 1
        log(f"  [{lib}] deep files kept={kept} (walked={len(vids)})")
    deduped = mod.dedup_movies(movies)
    return movies, deduped


def invent_from_m3u(mod) -> tuple[list[dict], list[dict]]:
    if not M3U_FALLBACK.is_file():
        raise FileNotFoundError(f"missing {M3U_FALLBACK}")
    movies = parse_m3u(M3U_FALLBACK)
    # Enrich tags via assign_tags when fields are present
    for rec in movies:
        if "tags" not in rec or len(rec["tags"]) <= 1:
            try:
                rec["tags"] = mod.assign_tags(rec)
            except Exception:  # noqa: BLE001
                rec["tags"] = [rec.get("library") or "Movies"]
    deduped = mod.dedup_movies(movies) if hasattr(mod, "dedup_movies") else movies
    return movies, deduped


def write_catalog(movies: list[dict], *, dry_run: bool, mod) -> dict:
    by_key, by_norm_raw = read_existing()
    # Rebuild by_norm with playlist-gen norm_key for stable matching
    by_norm: dict[str, dict] = {}
    for fields in by_norm_raw.values():
        title = clean_title_fix(str(fields.get("title") or ""))
        year = fields.get("year") or 0
        try:
            year_i = int(year) or None
        except (TypeError, ValueError):
            year_i = None
        by_norm[mod.norm_key(title, year_i)] = fields

    next_id = next_id_value(by_key)
    written = 0
    updated = 0
    skipped_smaller = 0
    facet = Counter()

    for rec in movies:
        title = clean_title_fix(rec.get("title") or "Unknown")
        year = rec.get("year")
        rel = rec["relpath"].replace("\\", "/")
        size = int(rec.get("size") or 0)
        nkey = mod.norm_key(title, year)

        tags = rec.get("tags") or []
        if not tags and rec.get("library"):
            tags = [rec["library"]]
        playlists = "|".join(t for t in tags if t)
        for t in tags:
            facet[t] += 1

        prev = by_norm.get(nkey)
        if prev:
            # Same title+year: keep larger file; reuse storage dir + id
            prev_bytes = int(prev.get("bytes") or 0)
            if size < prev_bytes:
                skipped_smaller += 1
                continue
            key = prev["_key"]
            pid = int(prev["id"])
            is_new = False
        else:
            key = storage_key(title, year, rel)
            while key in by_key:
                key = f"{key}-x"
            pid = next_id
            next_id += 1
            is_new = True

        fields = {
            "id": pid,
            "title": title,
            "year": int(year) if year else 0,
            "content_kind": "movie",
            "availability": availability_for(rel),
            "origin": "nas",
            "shelf": "nas",
            "source": "nas",
            "library": rec.get("library") or "",
            "collection": rec.get("collection") or "",
            "path": rel,
            "playlists": playlists,
            "bytes": size,
        }
        meta_path = DATA / key / "meta.yaml"
        if dry_run:
            written += 1 if is_new else 0
            updated += 0 if is_new else 1
            continue
        write_meta(meta_path, fields)
        by_key[key] = pid
        by_norm[nkey] = {**fields, "_key": key}
        if is_new:
            written += 1
        else:
            updated += 1

    if not dry_run:
        NEXT_ID.parent.mkdir(parents=True, exist_ok=True)
        NEXT_ID.write_text(str(next_id) + "\n", encoding="utf-8")
        # Facets from full tip, not just this batch
        facet = Counter()
        for meta in DATA.glob("*/meta.yaml"):
            for line in meta.read_text(encoding="utf-8", errors="replace").splitlines():
                if line.startswith("playlists:"):
                    raw = line.split(":", 1)[1].strip().strip('"')
                    for t in raw.split("|"):
                        if t.strip():
                            facet[t.strip()] += 1
                    break
        PLAYLISTS_JSON.write_text(
            json.dumps(
                {
                    "v": 1,
                    "playlists": [{"name": n, "count": c} for n, c in facet.most_common()],
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
    return {
        "written": written,
        "updated": updated,
        "skipped_smaller": skipped_smaller,
        "next_id": next_id,
        "facets": len(facet),
        "total": len(movies),
        "tip_metas": sum(1 for _ in DATA.glob("*/meta.yaml")) if DATA.is_dir() else 0,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--m3u-only", action="store_true", help="skip NAS scan; use All Movies.m3u")
    ap.add_argument(
        "--deep",
        action="store_true",
        help="per-file walk (keeps sequels that folder clustering drops)",
    )
    ap.add_argument(
        "--libs",
        default="",
        help="comma-separated library folders (default: all, or deep defaults)",
    )
    args = ap.parse_args()

    if not PLAYLIST_GEN.is_file():
        log(f"error: playlist generator missing: {PLAYLIST_GEN}")
        return 1
    mod = load_playlist_gen()

    libs = [x.strip() for x in args.libs.split(",") if x.strip()]
    if args.deep and not libs:
        libs = list(DEFAULT_DEEP_LIBS)

    inventoried = 0
    source = "nas"
    try:
        if args.m3u_only:
            raise FileNotFoundError("forced m3u")
        if args.deep:
            raw, movies = invent_deep_files(mod, libs)
            source = "nas-deep"
        else:
            raw, movies = invent_from_nas(mod, libs or None)
        inventoried = len(raw)
    except FileNotFoundError as exc:
        log(f"NAS unavailable ({exc}); falling back to {M3U_FALLBACK}")
        source = "m3u"
        raw, movies = invent_from_m3u(mod)
        inventoried = len(raw)

    log(f"source={source} inventoried={inventoried} deduped={len(movies)}")
    stats = write_catalog(movies, dry_run=args.dry_run, mod=mod)
    log(
        f"{'dry-run ' if args.dry_run else ''}"
        f"written={stats['written']} updated={stats['updated']} "
        f"skipped_smaller={stats['skipped_smaller']} "
        f"batch={stats['total']} tip_metas={stats['tip_metas']} "
        f"next_id={stats['next_id']} facets={stats['facets']}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
