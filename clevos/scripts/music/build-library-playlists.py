#!/usr/bin/env python3
"""Build the featured playlists of the OC ReMix and VGMix library repos.

Each repo gets, under hooks/client/playlists/:

  featured.m3u          one nested playlist per game          -> games/<Game>.m3u
  genres.m3u, ...       the same for every other usable field -> genres/<Genre>.m3u
  ambient.m3u           the calm songs in catalog/ambience.json, games with the most remixes first

Every one of those top-level lists reaches 100% of the repo's playable songs. Songs that lack a field
go in a "No <field> listed" playlist, and a song that names several games is in each game's playlist.
The build fails when a list misses a song. Catalog rows that share one audio file are one song.

  build-library-playlists.py ocremix             write the playlists
  build-library-playlists.py ocremix --site-meta refresh catalog/site-meta.jsonl from cached pages first
  build-library-playlists.py ocremix --check     verify the files on disk, write nothing
  build-library-playlists.py ocremix --publish   also upload to Bunny playlists/<library>/

OC ReMix fields come from ocremix.org pages already cached by ocremix-link.py; nothing is fetched.
VGMix songs link to `vgmix_play:` in the repo's mirrors.yaml, filled with the song's play_id. Hosts in the
`vgmix:` list hold the same files by path and go in `#EXT-CT-MIRROR` lines as fallbacks. Nothing is
fetched here either. A file without a play_id is left out, because its archive path is not a link.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import importlib.util
import json
import re
import shutil
import sys
import unicodedata
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
RELAY = Path("/home/ari/dev/relay")
REPOS = {"ocremix": RELAY / "clevos-ocremix", "vgmix": RELAY / "clevos-vgmix"}
PAGES = Path.home() / ".local/share/clevos/music/ocremix/pages"
LEDGERS = Path.home() / ".local/share/clevos/music"

# field -> (top-level list, folder, name of the playlist for songs without the field)
FIELDS = {
    "game": ("featured", "games", "No game listed"),
    "genre": ("genres", "genres", "No genre listed"),
    "system": ("systems", "systems", "No system listed"),
    "mood": ("moods", "moods", "No mood listed"),
    "instrument": ("instruments", "instruments", "No instrument listed"),
    "tier": ("tiers", "tiers", "No tier listed"),
    "site": ("sites", "sites", "No site listed"),
    "year": ("years", "years", "No year listed"),
    "artist": ("artists", "artists", "No artist listed"),
}
LIBRARY_FIELDS = {
    "ocremix": ("game", "genre", "system", "mood", "instrument", "year", "artist"),
    "vgmix": ("game", "tier", "site", "year", "artist"),
}
# Game titles that contain a comma; every other comma or semicolon separates games.
ONE_GAME = {"King's Quest VI: Heir Today, Gone Tomorrow"}
# ocremix.org's system codes, spelled out.
SYSTEMS = {
    "32X": "Sega 32X", "3DS": "Nintendo 3DS", "AMIGA": "Amiga", "APLII": "Apple II", "ARC": "Arcade",
    "C64": "Commodore 64", "CDI": "Philips CD-i", "CPC": "Amstrad CPC", "DC": "Dreamcast", "GB": "Game Boy",
    "GBA": "Game Boy Advance", "GBC": "Game Boy Color", "GCN": "GameCube", "GEN": "Sega Genesis",
    "GG": "Game Gear", "IOS": "iOS", "JAG": "Atari Jaguar", "MAC": "Mac", "N64": "Nintendo 64",
    "NDS": "Nintendo DS", "NG": "Neo Geo", "NGAGE": "N-Gage", "NGCD": "Neo Geo CD", "PC88": "PC-88",
    "PICO": "Sega Pico", "PS1": "PlayStation", "PS2": "PlayStation 2", "PS3": "PlayStation 3",
    "PS4": "PlayStation 4", "PS5": "PlayStation 5", "SAT": "Sega Saturn", "SCD": "Sega CD",
    "SMS": "Sega Master System", "SPEC": "ZX Spectrum", "ST": "Atari ST", "SWCH2": "Nintendo Switch 2",
    "SWTCH": "Nintendo Switch", "TG16": "TurboGrafx-16", "TGCD": "TurboGrafx-CD", "VB": "Virtual Boy",
    "VITA": "PlayStation Vita", "WII": "Wii", "WIIU": "Wii U", "WIN": "Windows", "X68K": "Sharp X68000",
    "XB360": "Xbox 360", "XBONE": "Xbox One", "XBOX": "Xbox",
}


def parse_meta(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, raw = line.partition(":")
        if not sep or not key.isidentifier():
            continue
        raw = raw.strip()
        try:
            out[key] = str(json.loads(raw)) if raw.startswith('"') else raw
        except json.JSONDecodeError:
            out[key] = raw.strip('"')
    return out


def load_rows(repo: Path) -> list[dict[str, str]]:
    rows = []
    for meta in sorted(repo.glob("data/*/meta.yaml")):
        fields = parse_meta(meta)
        fields["_key"] = meta.parent.name
        rows.append(fields)
    return rows


def mirror_value(repo: Path, key: str) -> str:
    """Scalar value of `key`, or the first item when it is a list."""
    lines = (repo / "mirrors.yaml").read_text(encoding="utf-8").splitlines()
    for i, line in enumerate(lines):
        if not line.startswith(f"{key}:"):
            continue
        value = line.split(":", 1)[1].strip().strip("\"'")
        if not value and i + 1 < len(lines) and lines[i + 1].strip().startswith("- "):
            value = lines[i + 1].strip()[2:].strip().strip("\"'")
        return value.rstrip("/")
    return ""


def mirror_list(repo: Path, key: str) -> list[str]:
    """Every host in the list `key`; empty when `key` is missing or a single value."""
    hosts, inside = [], False
    for line in (repo / "mirrors.yaml").read_text(encoding="utf-8").splitlines():
        if line.startswith(f"{key}:"):
            inside = not line.split(":", 1)[1].strip()
        elif inside and line.strip().startswith("- "):
            hosts.append(line.strip()[2:].strip().strip("\"'").rstrip("/"))
        elif line.strip() and not line.lstrip().startswith("#"):
            inside = False
    return hosts


def audio_url(base: str, path: str) -> str:
    return f"{base}/{quote(path, safe='/')}"


# ---------- OC ReMix site fields ----------

def text_of(fragment: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", fragment))).strip()


def parse_site_page(doc: str) -> dict:
    head = re.search(r"<h1>(.*?)</h1>", doc, re.S)
    game = re.search(r'<a href="/game/[^"]*">(.*?)</a>', head.group(1), re.S) if head else None
    primary = re.search(r"<strong>Primary Game</strong>(.*?)</div>", doc, re.S)
    system = re.search(r'<a href="/system/[^"]*"[^>]*>(.*?)</a>', primary.group(1), re.S) if primary else None
    posted = re.search(r"Posted\s+(\d{4})-\d\d-\d\d", doc)
    tags: dict[str, list[str]] = defaultdict(list)
    for title in re.findall(r'href="/tag/[^"]+" title="([^"]*)"', doc):
        parts = [p.strip() for p in html.unescape(title).split(">")]
        if len(parts) > 1 and parts[-1] not in tags[parts[0]]:
            tags[parts[0]].append(parts[-1])
    return {
        "game": text_of(game.group(1)) if game else "",
        "system": text_of(system.group(1)) if system else "",
        "year": posted.group(1) if posted else "",
        "genre": tags["Genre"],
        "mood": tags["Mood"],
        "instrument": tags["Instrumentation"],
    }


def write_site_meta(repo: Path, rows: list[dict[str, str]]) -> None:
    ids = sorted({r["ocr_id"] for r in rows if r.get("ocr_id")})
    lines = []
    for ocr in ids:
        page = PAGES / f"{ocr}.html.gz"
        if not page.is_file():
            print(f"no cached page: {ocr}", file=sys.stderr)
            continue
        doc = gzip.decompress(page.read_bytes()).decode("utf-8", errors="replace")
        lines.append(json.dumps({"ocr_id": ocr, **parse_site_page(doc)}, ensure_ascii=False))
    (repo / "catalog/site-meta.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"site-meta: {len(lines)} of {len(ids)} songs")


def load_jsonl(path: Path, key: str) -> dict[str, dict]:
    if not path.is_file():
        return {}
    return {r[key]: r for r in map(json.loads, filter(str.strip, path.read_text(encoding="utf-8").splitlines()))}


# ---------- songs ----------

def split_games(value: str) -> list[str]:
    if value in ONE_GAME:
        return [value]
    return [p.strip() for p in re.split(r"[,;]\s+", value) if p.strip()]


def ocremix_songs(repo: Path, rows: list[dict[str, str]]) -> tuple[list[dict], list[dict]]:
    base = mirror_value(repo, "ocremix")
    site = load_jsonl(repo / "catalog/site-meta.jsonl", "ocr_id")
    gains = load_jsonl(repo / "catalog/audio-features.jsonl", "id")
    songs: dict[str, dict] = {}
    for r in sorted(rows, key=lambda r: int(r.get("id") or 0)):
        url = audio_url(base, r["path"])
        meta = site.get(r.get("ocr_id", ""), {})
        song = songs.setdefault(url, {
            "url": url, "title": r.get("title", ""), "artist": r.get("artist", ""),
            "secs": round(int(r.get("duration_ms") or 0) / 1000), "gain": None,
            "game": [meta["game"]] if meta.get("game") else [],
            "system": [SYSTEMS.get(meta["system"], meta["system"])] if meta.get("system") else [],
            "year": [meta["year"]] if meta.get("year") else [],
            "genre": meta.get("genre") or [], "mood": meta.get("mood") or [],
            "instrument": meta.get("instrument") or [],
        })
        song.setdefault("ids", []).append(r["_key"])
        if song["gain"] is None:
            song["gain"] = (gains.get(r["_key"]) or {}).get("loudness_gain_db")
    return list(songs.values()), []


def vgmix_songs(repo: Path, rows: list[dict[str, str]]) -> tuple[list[dict], list[dict]]:
    pattern = mirror_value(repo, "vgmix_play")
    if "{play_id}" not in pattern:
        raise SystemExit("error: mirrors.yaml needs vgmix_play: with {play_id} in it")
    # A few rows share another row's file but carry no play_id of their own.
    play_ids = {r["path"]: r["play_id"] for r in rows if r.get("path") and r.get("play_id")}
    hosts = mirror_list(repo, "vgmix")
    ocr_repo = REPOS["ocremix"]
    ocr_base = mirror_value(ocr_repo, "ocremix")
    ocr = {r["ocr_id"]: r["path"] for r in load_rows(ocr_repo) if r.get("ocr_id")}
    songs: dict[str, dict] = {}
    absent = []
    for r in sorted(rows, key=lambda r: int(r.get("id") or 0)):
        hosted = re.search(r"ocremix\.org/remix/(OCR\d+)", r.get("hosted_url", ""))
        if r.get("path") in play_ids:
            play = pattern.replace("{play_id}", quote(play_ids[r["path"]], safe=""))
            # The play link comes first unless the host list gives it another place.
            links = [play if host == pattern else audio_url(host, r["path"]) for host in hosts]
            url, *mirrors = links if play in links else [play, *links]
            song_id = play  # keeps songs with the same title and artist in order whichever host is first
        elif hosted and hosted.group(1) in ocr:
            url = song_id = audio_url(ocr_base, ocr[hosted.group(1)])
            mirrors = []  # players know which hosts share OC ReMix paths
        else:
            absent.append(r)
            continue
        song = songs.setdefault(url, {
            "id": song_id, "url": url, "title": r.get("title", ""), "artist": r.get("artist", ""),
            "secs": round(int(r.get("duration_ms") or 0) / 1000), "gain": None,
            "mirrors": mirrors, "game": [], "tier": [], "site": [], "year": [],
        })
        # Rows sharing one file can name different games or sites; the song belongs to all of them.
        for field, values in (("game", split_games(r.get("game", ""))), ("tier", [r.get("tier", "")]),
                              ("site", [r.get("vgmix_site", "")]), ("year", [r.get("year", "")])):
            song[field] += [v for v in values if v and v not in song[field]]
        song.setdefault("ids", []).append(r["_key"])
    return list(songs.values()), absent


# ---------- playlists ----------

def fold(name: str) -> str:
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", name).casefold())


def slug(name: str) -> str:
    """Readable file name: players show it as the playlist title."""
    plain = unicodedata.normalize("NFKD", name.replace("&", " and ")).encode("ascii", "ignore").decode()
    plain = re.sub(r"['`]", "", plain)
    plain = re.sub(r"[^A-Za-z0-9]+", "-", plain).strip("-")[:100].strip("-")
    return plain or "list-" + hashlib.sha256(name.encode()).hexdigest()[:8]


def entry(song: dict) -> list[str]:
    label = f"{song['artist']} — {song['title']}" if song["artist"] else song["title"]
    lines = [f"#EXTINF:{song['secs'] or -1},{re.sub(r'[\r\n]+', ' ', label).strip()}"]
    if song["gain"] is not None:
        lines.append(f"#EXT-LOUDNESS:{float(song['gain']):.2f}")
    # Players that do not know this line skip it and use the link below it.
    lines += [f"#EXT-CT-MIRROR:{url}" for url in song.get("mirrors", [])]
    return [*lines, song["url"]]


def build(library: str, songs: list[dict]) -> dict[str, str]:
    """Relative file path -> M3U text."""
    files: dict[str, str] = {}
    for field in LIBRARY_FIELDS[library]:
        top, folder, missing = FIELDS[field]
        groups: dict[str, list[dict]] = defaultdict(list)
        names: dict[str, Counter] = defaultdict(Counter)
        rest = []
        for song in songs:
            values = [song["artist"]] if field == "artist" and song["artist"] else song.get(field) or []
            keys = {}
            for v in values:
                keys.setdefault(fold(v) or v, v)
            for key, v in keys.items():
                groups[key].append(song)
                names[key][v] += 1
            if not keys:
                rest.append(song)
        titled = sorted(((names[k].most_common(1)[0][0], g) for k, g in groups.items()), key=lambda x: x[0].casefold())
        if rest:
            titled.append((missing, rest))
        used: set[str] = set()
        index = ["#EXTM3U"]
        for name, group in titled:
            stem = base = slug(name)
            n = 2
            while stem.lower() in used:
                stem, n = f"{base}-{n}", n + 1
            used.add(stem.lower())
            group.sort(key=lambda s: (s["title"].casefold(), s["artist"].casefold(), s.get("id", s["url"])))
            body = ["#EXTM3U", f"#PLAYLIST:{name}"]
            for song in group:
                body += entry(song)
            files[f"{folder}/{stem}.m3u"] = "\n".join(body) + "\n"
            index += [f'#EXTINF:-1 type="playlist",{name}', f"{folder}/{stem}.m3u"]
        files[f"{top}.m3u"] = "\n".join(index) + "\n"
    return files


def build_ambient(repo: Path, songs: list[dict]) -> dict[str, str]:
    """ambient.m3u from the flags in catalog/ambience.json; nothing when the repo has none.

    The game with the most remixes comes first, then titles A to Z: neither site publishes play counts here.
    """
    path = repo / "catalog/ambience.json"
    if not path.is_file():
        return {}
    tracks = json.loads(path.read_text(encoding="utf-8"))["tracks"]
    remixes = Counter(fold(g) for s in songs for g in s["game"])

    def order(song: dict) -> tuple:
        game = max(song["game"], key=lambda g: (remixes[fold(g)], g), default="")
        return -remixes[fold(game)], game.casefold(), song["title"].casefold(), song["artist"].casefold(), song["url"]

    body = ["#EXTM3U", "#PLAYLIST:Ambient"]
    for song in sorted((s for s in songs if any(tracks.get(i, {}).get("fit") == "fit" for i in s["ids"])), key=order):
        body += entry(song)
    return {"ambient.m3u": "\n".join(body) + "\n"}


def urls_in(text: str) -> list[str]:
    return [ln.strip() for ln in text.splitlines() if ln.strip() and not ln.startswith("#")]


def verify(library: str, songs: list[dict], files: dict[str, str]) -> list[str]:
    """Follow every top-level list through its nested playlists and compare with the catalog."""
    errors = []
    want = {s["url"] for s in songs}
    for field in LIBRARY_FIELDS[library]:
        top = FIELDS[field][0] + ".m3u"
        nested = urls_in(files.get(top, ""))
        absent = [n for n in nested if n not in files]
        got = {u for n in nested for u in urls_in(files.get(n, ""))}
        print(f"  {top:16} {len(nested):5} playlists  {len(got & want):5}/{len(want)} songs")
        if absent:
            errors.append(f"{top}: {len(absent)} listed playlists do not exist")
        if got != want:
            errors.append(f"{top}: missing {len(want - got)} songs, {len(got - want)} unknown")
    # A game's playlist must hold every song that names the game.
    by_game: dict[str, set[str]] = defaultdict(set)
    for s in songs:
        for g in s["game"]:
            by_game[fold(g)].add(s["url"])
    listed = {fold(m.group(1)): set(urls_in(t)) for p, t in files.items()
              if p.startswith("games/") and (m := re.search(r"^#PLAYLIST:(.*)$", t, re.M))}
    short = [g for g, urls in by_game.items() if listed.get(g) != urls]
    if short:
        errors.append(f"{len(short)} game playlists are incomplete: {short[:5]}")
    return errors


def read_files(root: Path) -> dict[str, str]:
    return {str(p.relative_to(root)): p.read_text(encoding="utf-8") for p in root.rglob("*.m3u")}


def write_files(library: str, root: Path, files: dict[str, str]) -> None:
    for field in LIBRARY_FIELDS[library]:
        shutil.rmtree(root / FIELDS[field][1], ignore_errors=True)
    for rel, text in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


def publish(library: str, root: Path, files: dict[str, str]) -> int:
    """Upload new and changed files: nested playlists first, so a list never points at a missing one."""
    spec = importlib.util.spec_from_file_location("upload_bunny", HERE / "upload-bunny.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    env = mod.load_env(mod.ENV)
    ledger = LEDGERS / f"playlists-{library}.json"
    done = json.loads(ledger.read_text(encoding="utf-8")) if ledger.is_file() else {}
    sums = {rel: hashlib.sha256(text.encode()).hexdigest() for rel, text in files.items()}
    todo = [rel for rel in files if done.get(rel) != sums[rel]]

    def put(rel: str) -> tuple[str, str]:
        remote = f"playlists/{library}/{rel}"
        try:
            mod.put_file(env["BUNNY_STORAGE_REGION_HOST"], env["BUNNY_STORAGE_ZONE"],
                         env["BUNNY_STORAGE_PASSWORD"], remote, root / rel)
            if rel in done or "/" not in rel:
                state = mod.purge_cdn(env["BUNNY_CDN_HOST"], remote)
                if state != "purged":
                    return rel, state
        except (RuntimeError, OSError) as exc:
            return rel, str(exc)
        return rel, ""

    failed = 0
    for batch in ([r for r in todo if "/" in r], [r for r in todo if "/" not in r]):
        if failed:
            print("top-level lists not published because a nested playlist failed", file=sys.stderr)
            break
        with ThreadPoolExecutor(max_workers=8) as pool:
            for n, (rel, error) in enumerate(pool.map(put, batch), 1):
                if error:
                    failed += 1
                    print(f"fail {rel}: {error}", file=sys.stderr, flush=True)
                else:
                    done[rel] = sums[rel]
                if n % 500 == 0:
                    print(f"  uploaded {n}/{len(batch)}", flush=True)
        ledger.write_text(json.dumps(done, indent=0, sort_keys=True), encoding="utf-8")
    print(f"published {len(todo) - failed} files, unchanged {len(files) - len(todo)}, failed {failed}")
    return 1 if failed else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("library", choices=sorted(REPOS))
    ap.add_argument("--repo", type=Path, help="repo checkout (default: the relay sibling)")
    ap.add_argument("--site-meta", action="store_true", help="ocremix: rebuild catalog/site-meta.jsonl first")
    ap.add_argument("--check", action="store_true", help="verify the files on disk")
    ap.add_argument("--publish", action="store_true", help="upload to Bunny playlists/<library>/")
    args = ap.parse_args()
    repo = args.repo or REPOS[args.library]
    root = repo / "hooks/client/playlists"
    rows = load_rows(repo)
    if args.site_meta and args.library == "ocremix":
        write_site_meta(repo, rows)
    songs, absent = (ocremix_songs if args.library == "ocremix" else vgmix_songs)(repo, rows)
    print(f"{args.library}: {len(rows)} catalog rows, {len(songs)} songs, {len(absent)} rows without any audio file")
    ambient = build_ambient(repo, songs)
    files = read_files(root) if args.check else {**build(args.library, songs), **ambient}
    errors = verify(args.library, songs, files)
    print(f"  {'ambient.m3u':16} {len(urls_in(''.join(ambient.values()))):5} songs")
    if files.get("ambient.m3u") != ambient.get("ambient.m3u"):
        errors.append("ambient.m3u does not match catalog/ambience.json")
    for e in errors:
        print(f"error: {e}", file=sys.stderr)
    if errors:
        return 1
    if args.check:
        return 0
    write_files(args.library, root, files)
    print(f"wrote {len(files)} playlists to {root}")
    return publish(args.library, root, files) if args.publish else 0


if __name__ == "__main__":
    sys.exit(main())
