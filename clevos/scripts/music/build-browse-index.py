#!/usr/bin/env python3
"""Build clevos-music catalog/browse.jsonl + playlists.json for the SI library browser.

Reads data/*/meta.yaml. Marks play url when the path is on the Bunny ledger
(or under Music/ lobby paths). Playlist facets split on `|`.
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import quote

import music_ids
from artist_credit import dedupe_artist

REPO = Path("/home/ari/dev/relay/clevos-music")
MIRRORS = REPO / "mirrors.yaml"
LEDGER = Path.home() / ".local/share/clevos/music/bunny-uploaded.txt"
# Words from analyze-audio.py (catalog/audio-features.jsonl), copied onto rows for filtering.
AUDIO_WORDS = ("beat", "bass", "vocals", "energy", "ambient_fit", "casual_fit")
AUDIO_NUMBERS = ("loudness_gain_db", "lufs_i", "true_peak_dbtp", "tuning_a4", "tuning_conf")
AUDIO_TEXT = ("tuning_class",)


def _audio_words_from_file(path: Path, out: dict[str, dict]) -> None:
    if not path.is_file():
        return
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            rec = json.loads(line)
            words = rec.get("words") or {}
            row = {k: words[k] for k in AUDIO_WORDS if words.get(k)}
            for k in AUDIO_NUMBERS:
                if rec.get(k) is not None:
                    row[k] = rec[k]
            for k in AUDIO_TEXT:
                if rec.get(k):
                    row[k] = rec[k]
            if "tuning_poor" in rec:
                row["tuning_poor"] = bool(rec["tuning_poor"])
            if row and rec.get("id"):
                out[rec["id"]] = row


def load_audio_words(catalog: Path) -> dict[str, dict]:
    """Merge tip features with OCR/VGM sidecars when building the main catalog (later wins)."""
    out: dict[str, dict] = {}
    _audio_words_from_file(catalog / "audio-features.jsonl", out)
    _audio_words_from_file(catalog / "audio-features-ocremix.jsonl", out)
    ocr_feats = Path("/home/ari/dev/relay/clevos-ocremix/catalog/audio-features.jsonl")
    if ocr_feats.resolve() != (catalog / "audio-features.jsonl").resolve():
        _audio_words_from_file(ocr_feats, out)
    vgm_feats = Path("/home/ari/dev/relay/clevos-vgm/catalog/audio-features.jsonl")
    if vgm_feats.resolve() != (catalog / "audio-features.jsonl").resolve():
        _audio_words_from_file(vgm_feats, out)
    return out


def _tuning_from_file(path: Path, out: dict[str, dict]) -> None:
    if not path.is_file():
        return
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            rec = json.loads(line)
            tid = rec.get("id")
            if not tid:
                continue
            row: dict = {}
            if rec.get("estimated_a4_hz") is not None:
                row["tuning_a4"] = float(rec["estimated_a4_hz"])
            if rec.get("class"):
                row["tuning_class"] = str(rec["class"])
            if "poor_candidate" in rec:
                row["tuning_poor"] = bool(rec["poor_candidate"])
            if rec.get("confidence") is not None:
                row["tuning_conf"] = float(rec["confidence"])
            if rec.get("method"):
                row["tuning_method"] = str(rec["method"])
            if row:
                out[tid] = row


def load_tuning_features(catalog: Path) -> dict[str, dict]:
    """Fields from ct-music-tuning → Track.extra (tuning_a4 / class / poor / conf)."""
    out: dict[str, dict] = {}
    _tuning_from_file(catalog / "tuning-features.jsonl", out)
    vgm_tuning = Path("/home/ari/dev/relay/clevos-vgm/catalog/tuning-features.jsonl")
    if vgm_tuning.resolve() != (catalog / "tuning-features.jsonl").resolve():
        _tuning_from_file(vgm_tuning, out)
    return out


def load_bunny_origin(repo: Path) -> str:
    mirrors = repo / "mirrors.yaml"
    if mirrors.is_file():
        for line in mirrors.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("bunny:"):
                return line.split(":", 1)[1].strip().strip("\"'")
    return "https://clevos-music.b-cdn.net"


def load_mirror_origins(repo: Path) -> dict[str, list[str]]:
    """List-valued keys in mirrors.yaml (`ocremix:` then `  - https://host`) are public mirror sets."""
    origins: dict[str, list[str]] = {}
    mirrors = repo / "mirrors.yaml"
    if not mirrors.is_file():
        return origins
    current = None
    for line in mirrors.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "\t")):
            key, _, value = line.partition(":")
            current = key.strip() if not value.strip() else None
            if current:
                origins[current] = []
        elif current and line.strip().startswith("- "):
            origins[current].append(line.strip()[2:].strip().strip("\"'").rstrip("/"))
    return origins


def parse_meta(path: Path) -> dict[str, str]:
    fields: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        key, value = line.split(":", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] == '"':
            value = value[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        fields[key.strip()] = value
    return fields


def split_playlists(raw: str) -> list[str]:
    raw = (raw or "").strip()
    if not raw:
        return []
    if "|" in raw:
        parts = [p.strip() for p in re.split(r"\s*\|\s*", raw) if p.strip()]
    elif " " not in raw:
        parts = [raw]
    else:
        # Keep multi-word YouTube titles as one facet when no pipes
        parts = [raw]
    seen: set[str] = set()
    out: list[str] = []
    for p in parts:
        if p in seen or p in ("|", "-", "&"):
            continue
        seen.add(p)
        out.append(p)
    return out


def load_ledger() -> set[str]:
    if not LEDGER.is_file():
        return set()
    return {ln.strip() for ln in LEDGER.read_text(encoding="utf-8").splitlines() if ln.strip()}


def load_play_patterns(repo: Path) -> dict[str, str]:
    """`<origin>_play:` in mirrors.yaml is a link pattern holding {play_id}, for hosts that do not serve `path`."""
    patterns: dict[str, str] = {}
    mirrors = repo / "mirrors.yaml"
    if not mirrors.is_file():
        return patterns
    for line in mirrors.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition(":")
        if sep and key.endswith("_play") and "{play_id}" in value:
            patterns[key.removesuffix("_play")] = value.strip().strip("\"'")
    return patterns


def load_linode_copies(repo: Path) -> tuple[str, set[str]]:
    """`linode:` host and the paths in catalog/linode-paths.txt: library files that also have a Linode copy."""
    listed = repo / "catalog/linode-paths.txt"
    mirrors = repo / "mirrors.yaml"
    if not listed.is_file() or not mirrors.is_file():
        return "", set()
    for line in mirrors.read_text(encoding="utf-8").splitlines():
        if line.startswith("linode:"):
            host = line.split(":", 1)[1].strip().strip("\"'")
            return host, set(filter(None, listed.read_text(encoding="utf-8").splitlines()))
    return "", set()


def play_url(pattern: str, play_id: str) -> str:
    """Empty when the song has no play id: its path is not a link on that host."""
    return pattern.replace("{play_id}", quote(play_id, safe="")) if play_id else ""


def bunny_url(origin: str, rel: str) -> str:
    return origin.rstrip("/") + "/" + quote(rel, safe="/")


ARCHIVE_EXT = (".rsn", ".zip", ".7z", ".rar")


def chip_play_url(url: str, fields: dict[str, str]) -> str:
    """Chip playlist rows play a pack or dump plus a track fragment."""
    raw = (fields.get("track_index") or "").strip()
    if not url or not raw.isdigit():
        return url
    index = int(raw)
    if index < 1:
        return url
    path = (fields.get("path") or "").lower()
    # Archive song lists are 1-based. Bare chip files use the 0-based GME subsong.
    fragment = index if path.endswith(ARCHIVE_EXT) else index - 1
    return f"{url}#track={fragment}"


GENRE_ALIASES = {
    "soundtracks": "Soundtrack",
    "ost": "Soundtrack",
    "original soundtrack": "Soundtrack",
    "score": "Soundtrack",
    "film score": "Soundtrack",
    "game": "Video Game",
    "games": "Video Game",
    "video game music": "Video Game",
    "vgm": "Video Game",
    "game soundtrack": "Video Game",
    "game music": "Video Game",
    "game soundtrack remix": "Video Game",
    "gamecube game": "Video Game",
    "wii": "Video Game",
    "snes": "Video Game",
    "mega man": "Video Game",
    "c64 remix": "Chiptune",
    "complete movie soundtrack the samael version": "Soundtrack",
    "general film music": "Soundtrack",
    "sound clip": "Soundtrack",
    "avantgarde": "Avant-Garde",
    "alternrock": "Alternative",
    "alt. rock": "Alternative",
    "christmas music1": "Christmas",
    "psychadelic": "Psychedelic",
    "psychadelic trance": "Psychedelic Trance",
    "psy trance": "Psychedelic Trance",
    "psytrance - psyhop": "Psychedelic Trance",
    "psytrance - psybient": "Psychedelic Trance",
    "goa": "Psychedelic Trance",
    "melodic idm": "IDM",
    "wubstep": "Dubstep",
    "euro-techno": "Techno",
    "experimental techno": "Techno",
    "experimental electro": "Electronic",
    "pops": "Pop",
    "symphony": "Classical",
    "orchestral": "Classical",
    "national folk": "Folk",
    "ethnic": "World",
    "chillout": "Downtempo",
    "christian gangsta rap": "Hip-Hop",
    "hip hop": "Hip-Hop",
    "hiphop": "Hip-Hop",
    "hip-hop": "Hip-Hop",
    "rap": "Hip-Hop",
    "r&b": "R&B",
    "rnb": "R&B",
    "rhythm and blues": "R&B",
    "electronica": "Electronic",
    "electro": "Electronic",
    "edm": "Electronic",
    "classic rock": "Rock",
    "alt rock": "Alternative",
    "alternative rock": "Alternative",
    "alt": "Alternative",
    "christmas music": "Christmas",
    "holiday": "Christmas",
    "new age": "New Age",
    "newage": "New Age",
    "anime": "Anime",
    "j-pop": "J-Pop",
    "jpop": "J-Pop",
    "k-pop": "K-Pop",
    "kpop": "K-Pop",
    "drum & bass": "Drum and Bass",
    "drum n bass": "Drum and Bass",
    "dnb": "Drum and Bass",
}
GENRE_JUNK = {"", "genre", "other", "others", "unknown", "misc", "none", "null", "n/a", "-",
              "default", "music", "various", "general", "<unknown>", "unknown genre",
              "bv", "trash", "remix", "dsp", "beat", "dream", "shpongle", "weather report",
              "ous tribute", "www.goodweatherforairstrikes.com"}
GENRE_KEEP_CASE = {"R&B", "J-Pop", "K-Pop", "EDM", "IDM", "UK Garage"}


def _id3v1_name(code: int) -> str:
    try:
        from mutagen.id3 import TCON
        names = TCON.GENRES
    except Exception:  # pragma: no cover - mutagen missing
        return ""
    return names[code] if 0 <= code < len(names) else ""


def normalize_genres(values: list[str]) -> list[str]:
    """Trim, split, alias and title-case raw genre tags; drop junk; keep order, no dupes."""
    out: list[str] = []
    for raw in values:
        for part in re.split(r"\s*[;/,|]\s*|\x00", raw or ""):
            part = part.strip().strip("\"'").strip()
            m = re.fullmatch(r"\(?(\d{1,3})\)?(.*)", part)
            if m:
                part = m.group(2).strip() or _id3v1_name(int(m.group(1)))
            key = re.sub(r"\s+", " ", part).lower()
            # Shift-JIS / cp1252 tags decoded as latin-1 leave C1 control chars; not a real genre.
            if key in GENRE_JUNK or len(key) < 2 or re.search(r"[\x00-\x1f\x7f-\x9f]", key):
                continue
            name = GENRE_ALIASES.get(key)
            if not name:
                keep = next((k for k in GENRE_KEEP_CASE if k.lower() == key), None)
                name = keep or " ".join(w[:1].upper() + w[1:] for w in key.split(" "))
            if name not in out:
                out.append(name)
    return out


TAG_CACHE = Path.home() / ".local/share/clevos/music/tag-cache.json"


def read_tags(path: Path) -> dict[str, list[str]]:
    import mutagen

    try:
        f = mutagen.File(path, easy=True)
    except Exception:
        return {}
    if not f or not f.tags:
        return {}
    tags: dict[str, list[str]] = {}
    for key in ("genre", "artist", "album", "albumartist"):
        try:
            vals = [str(v) for v in (f.tags.get(key) or []) if str(v).strip()]
        except Exception:
            vals = []
        if vals:
            tags[key] = vals
    return tags


def load_tag_cache(metas: list[tuple[str, dict[str, str]]], media_root: Path) -> dict[str, dict]:
    """sha256 -> tags for local rows; reads only files not already cached."""
    cache: dict[str, dict] = {}
    if TAG_CACHE.is_file():
        try:
            cache = json.loads(TAG_CACHE.read_text(encoding="utf-8"))
        except ValueError:
            cache = {}
    todo = []
    for _, f in metas:
        sha, rel = f.get("content_sha256") or "", f.get("path") or ""
        if f.get("availability") == "local" and sha and rel and sha not in cache:
            todo.append((sha, media_root / rel))
    if todo and not media_root.is_dir():
        print(f"warning: media root {media_root} missing; {len(todo)} untagged rows skipped")
        return cache
    if todo:
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=8) as pool:
            for (sha, p), tags in zip(todo, pool.map(lambda t: read_tags(t[1]) if t[1].is_file() else None, todo)):
                if tags is not None:
                    cache[sha] = tags
        TAG_CACHE.parent.mkdir(parents=True, exist_ok=True)
        TAG_CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        print(f"read tags for {len(todo)} files (cache {len(cache)})")
    return cache


def popularity_key(catalog: Path):
    """Sort key for repos with catalog/popularity.json, else None. Players keep row order in playlists.

    Most popular game first, then its most popular songs, then track number.
    """
    path = catalog / "popularity.json"
    if not path.is_file():
        return None
    doc = json.loads(path.read_text(encoding="utf-8"))
    chips, songs = doc.get("chips") or {}, doc.get("songs") or {}

    def key(item: tuple[str, dict]) -> tuple:
        name, f = item
        chip = f.get("chip_id") or ""
        track = str(f.get("track_index") or "")
        return (
            -(chips.get(chip, {}).get("remixes") or 0),
            (f.get("game") or "").lower(),
            chip,
            -(songs.get(name) or 0),
            int(track) if track.isdigit() else 0,
            name,
        )

    return key


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", type=Path, default=REPO)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--media-root", type=Path, default=Path("/media/ari/HD"),
                    help="root that local meta.yaml paths are relative to (for genre/artist tags)")
    args = ap.parse_args()
    repo: Path = args.repo
    data = repo / "data"
    out_dir = args.out or (repo / "catalog")
    out_dir.mkdir(parents=True, exist_ok=True)

    bunny = load_bunny_origin(repo)
    mirror_origins = load_mirror_origins(repo)
    play_patterns = load_play_patterns(repo)
    linode, linode_paths = load_linode_copies(repo)
    ledger = load_ledger()
    pl_counts: Counter[str] = Counter()
    n = 0
    playable = 0
    mirrored = 0

    metas = [
        (child.name, parse_meta(child / "meta.yaml"))
        for child in sorted(data.iterdir())
        if child.is_dir() and (child / "meta.yaml").is_file()
    ]
    order = popularity_key(repo / "catalog")
    if order:
        metas.sort(key=order)
    # Older ingests dropped a trailing apostrophe ("Hurtin" vs YTM "Hurtin'"); merge onto the YTM title.
    all_names = {p for _, f in metas for p in split_playlists(f.get("playlists") or "")}
    canonical = {
        n.rstrip("'"): n for n in all_names if n.endswith("'") and len(n.rstrip("'")) >= 2
    }

    def canon(name: str) -> str:
        return canonical.get(name.rstrip("'"), name)

    tag_cache = load_tag_cache(metas, args.media_root)
    audio_words = load_audio_words(repo / "catalog")
    tuning_feats = load_tuning_features(repo / "catalog")
    genre_counts: Counter[str] = Counter()
    artist_counts: Counter[str] = Counter()
    tagged = 0

    browse_path = out_dir / "browse.jsonl"
    with browse_path.open("w", encoding="utf-8") as out:
        out.write(json.dumps({"_meta": True, "bunny": bunny, "v": 1}) + "\n")
        for name, f in metas:
            if f.get("content_kind") == "video":
                continue
            rel = f.get("path") or ""
            yt = f.get("youtube_id") or ""
            if not yt and re.fullmatch(r"[\w-]{11}", name):
                yt = name
            pls = list(dict.fromkeys(canon(p) for p in split_playlists(f.get("playlists") or "")))
            for p in pls:
                pl_counts[p] += 1
            account_labels = split_playlists(f.get("account_labels") or "")
            url = ""
            mirror_urls: list[str] = []
            origin = f.get("origin") or ""
            availability = f.get("availability") or ""
            if availability == "mirror" and origin in play_patterns:
                url = play_url(play_patterns[origin], f.get("play_id") or "")
                if url:
                    # Listed hosts serve the archive's own file paths. The play link comes first unless
                    # the list gives it another place.
                    links = [url if host == play_patterns[origin] else bunny_url(host, rel)
                             for host in mirror_origins.get(origin, []) if rel]
                    mirror_urls = links if url in links else [url, *links]
                    url = mirror_urls[0]
                    playable += 1
                    mirrored += 1
            elif rel and availability == "mirror" and mirror_origins.get(origin):
                mirror_urls = [chip_play_url(bunny_url(host, rel), f) for host in mirror_origins[origin]]
                if f.get("backup_path"):  # the same song in a format every browser plays; tried last
                    mirror_urls += [bunny_url(host, f["backup_path"]) for host in mirror_origins[origin]]
                url = mirror_urls[0]
                playable += 1
                mirrored += 1
            elif rel and availability in ("local", "bunny") and (rel in ledger or rel.startswith("Music/")):
                url = bunny_url(bunny, rel)
                if linode and rel in linode_paths:
                    mirror_urls = [url, bunny_url(linode, rel)]
                playable += 1
            try:
                duration_ms = int(f.get("duration_ms") or 0)
            except ValueError:
                duration_ms = 0
            tags = tag_cache.get(f.get("content_sha256") or "", {}) if f.get("availability") == "local" else {}
            artist = dedupe_artist(f.get("artist") or (tags.get("artist") or [""])[0])
            album = f.get("album") or (tags.get("album") or [""])[0]
            album_artist = (tags.get("albumartist") or [""])[0].strip()
            genres = normalize_genres(tags.get("genre") or [])
            if genres:
                tagged += 1
            genre_counts.update(genres)
            if album_artist or artist:
                artist_counts[album_artist or artist] += 1
            row = {
                "id": name,
                "title": f.get("title") or name,
                "artist": artist,
                "album": album,
                "duration_ms": duration_ms,
                "playlists": pls,
                "account_labels": account_labels,
                "availability": f.get("availability") or "",
                "youtube_id": yt,
                "path": rel,
                "content_kind": f.get("content_kind") or "track",
                "url": url,
                "genres": genres,
            }
            # Content address for sync (docs/MUSIC_SYNC.md): lets an app match a cached or peer-held file
            # and verify it. Only rows whose file exists on the HDD carry them.
            if f.get("availability") == "local":
                if re.fullmatch(r"[0-9a-f]{64}", f.get("content_sha256") or ""):
                    row["sha256"] = f["content_sha256"]
                if f.get("ipfs"):
                    row["ipfs"] = f["ipfs"]
                if (f.get("size_bytes") or "").isdigit():
                    row["size"] = int(f["size_bytes"])
            # Permanent id: `id` above stays the storage key; `pid` + `ref` are the permanent address.
            pid = music_ids.parse_id_text("id: " + str(f.get("id") or ""))
            if pid:
                row["pid"] = pid
                row["ref"] = music_ids.make_ref(repo.resolve().name, pid)
            if album_artist and album_artist != artist:
                row["album_artist"] = album_artist
            if mirror_urls:
                if origin:
                    row["origin"] = origin
                row["mirror_urls"] = mirror_urls
            if f.get("ocr_id"):
                row["ocr_id"] = f["ocr_id"]
            if f.get("chip_id"):
                row["chip_id"] = f["chip_id"]
            if f.get("track_index"):
                row["track_index"] = f["track_index"]
            if f.get("format"):
                row["format"] = f["format"]
            if f.get("game"):
                row["game"] = f["game"]
            # Openly licensed songs: players show these as the song's credit.
            for key in ("license", "license_url", "source_url"):
                if f.get(key):
                    row[key] = f[key]
            row.update(audio_words.get(name, {}))
            # Sidecar fills tuning fields the audio-features record does not have yet.
            for key, val in tuning_feats.get(name, {}).items():
                row.setdefault(key, val)
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            n += 1

    facets = [
        {"name": name, "count": count}
        for name, count in pl_counts.most_common()
        if len(name) >= 2
    ]
    (out_dir / "playlists.json").write_text(
        json.dumps(
            {
                "v": 1,
                "bunny": bunny,
                "playlists": facets,
                "genres": [{"name": g, "count": c} for g, c in genre_counts.most_common()],
                "artists": [{"name": a, "count": c} for a, c in artist_counts.most_common()],
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(
        f"wrote {browse_path} tracks={n} playable_url={playable} mirror={mirrored} facets={len(facets)}"
    )
    print(f"genres: {tagged}/{n} rows tagged, {len(genre_counts)} genres, {len(artist_counts)} artists")
    print("top genres: " + ", ".join(f"{g} ({c})" for g, c in genre_counts.most_common(30)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
