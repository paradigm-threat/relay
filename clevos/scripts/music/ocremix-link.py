#!/usr/bin/env python3
"""Link OverClocked ReMix tracks in clevos-music to OCR's public download mirrors.

We never host or upload OCR audio. A linked row stores the mirror-relative
`path` plus `origin: ocremix`; hosts live once in clevos-music/mirrors.yaml.

Pipeline (all steps cached under ~/.local/share/clevos/music/ocremix/):
  1. Candidate rows: playlist "OCRemixes (All)" (+ --playlist), plus rows whose
     title already names an OC ReMix.
  2. oEmbed title -> OCR number ("OC ReMix #2011: ..." / "OCR00940: ...").
  3. ocremix.org/remix/OCRnnnnn (one request per --page-delay seconds):
     title, remixers, primary game, duration, jukebox YouTube id, mirror URLs.
  4. 2-byte Range probe per mirror; link if at least one serves audio.
  5. Rewrite meta.yaml in place (unknown keys and order preserved).

--all-site walks every OCR number 1..max on ocremix.org instead: numbers no row
carries as ocr_id are linked onto data/<jukebox youtube id>/ when that row exists,
else created as data/<youtube id or ocr-OCRnnnnn>/; every mirror row with an
ocr_id gets "OCRemixes (All)". Report: report-all-site.md.

Examples:
  ocremix-link.py --dry-run --limit 20
  ocremix-link.py                     # full run, resumable
  ocremix-link.py --refresh-mirrors   # re-probe mirrors of linked rows
  ocremix-link.py --all-site --dry-run --limit 50
  ocremix-link.py --all-site          # max OCR number read from ocremix.org/remixes/
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import music_ids  # noqa: E402
from artist_credit import dedupe_artist  # noqa: E402

MAIN_REPO = Path("/home/ari/dev/relay/clevos-music")
OCR_REPO = Path(os.environ.get("CLEVOS_OCREMIX_REPO", "/home/ari/dev/relay/clevos-ocremix"))


def resolve_repo(explicit: Path | None = None) -> Path:
    """Prefer clevos-ocremix once it holds tracks; otherwise the main catalog (pre-cutover)."""
    if explicit is not None:
        return explicit
    if any((OCR_REPO / "data").glob("*/meta.yaml")):
        return OCR_REPO
    return MAIN_REPO


REPO = resolve_repo()
DATA = REPO / "data"
BROWSE = REPO / "catalog" / "browse.jsonl"
CACHE = Path.home() / ".local/share/clevos/music/ocremix"
OEMBED_CACHE = CACHE / "oembed.jsonl"
PAGES = CACHE / "pages"
REPORT = CACHE / "report.md"
REPORT_ALL = CACHE / "report-all-site.md"
LOG = CACHE / "ocremix-link.log"

DEFAULT_PLAYLISTS = ["OCRemixes (All)"]
UA = "clevos-music-linker/1.0 (personal library; polite crawl)"
OCR_TITLE_RE = re.compile(
    r"OC\s*ReMix\s*#\s*(\d{1,5})|\bOCR\s*(\d{5})\b|\(#(\d{1,5})\)\s*$", re.I
)
# OC ReMix album tracks ("Humans + Gears: 1-01 ... (Xenogears / OC ReMix)") live under /album/.
OCR_ALBUM_RE = re.compile(r"\d-\d{2} .*\(.*OC ReMix\)\s*$", re.I)
PATH_RE = re.compile(r"https?://([^/\"<>]+)/(files/music/remixes/[^\"<>]+\.mp3)", re.I)
NEW_KEYS_AFTER = {"origin": "path", "ocr_id": "youtube_id"}


def log(msg: str) -> None:
    print(msg, flush=True)
    CACHE.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%dT%H:%M:%S ") + msg + "\n")


# ---------------------------------------------------------------- meta.yaml

def yaml_quote(value: str) -> str:
    text = "".join(ch for ch in (value or "") if ch >= " " and ch != "\x7f")
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def read_meta(path: Path) -> list[tuple[str, str]]:
    """Ordered (key, raw_value) pairs; raw keeps quoting so untouched keys round-trip."""
    pairs = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        pairs.append((k.strip(), v.strip()))
    return pairs


def unquote(raw: str) -> str:
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] == '"':
        return raw[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    return raw


def write_meta(path: Path, pairs: list[tuple[str, str]], updates: dict[str, str]) -> None:
    keys = [k for k, _ in pairs]
    out = [(k, v) for k, v in pairs]
    for k, val in updates.items():
        raw = str(int(val or 0)) if k == "duration_ms" else yaml_quote(str(val))
        if k in keys:
            out[keys.index(k)] = (k, raw)
            continue
        anchor = NEW_KEYS_AFTER.get(k)
        idx = keys.index(anchor) + 1 if anchor in keys else len(out)
        out.insert(idx, (k, raw))
        keys.insert(idx, k)
    music_ids.write_meta_text(path, "".join(f"{k}: {v}\n" for k, v in out))


# ---------------------------------------------------------------- HTTP

def http_get(url: str, *, headers: dict | None = None, timeout: int = 30) -> tuple[int, bytes]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, b""
    except Exception:
        return 0, b""


def load_oembed_cache() -> dict[str, dict]:
    cache = {}
    if OEMBED_CACHE.is_file():
        for line in OEMBED_CACHE.open(encoding="utf-8"):
            if line.strip():
                row = json.loads(line)
                cache[row["id"]] = row
    return cache


def oembed(vid: str) -> dict:
    url = "https://www.youtube.com/oembed?" + urllib.parse.urlencode(
        {"url": f"https://www.youtube.com/watch?v={vid}", "format": "json"}
    )
    code, body = http_get(url, timeout=20)
    row = {"id": vid, "status": code}
    if code == 200:
        try:
            meta = json.loads(body)
            row["title"] = meta.get("title") or ""
            row["author"] = meta.get("author_name") or ""
        except ValueError:
            row["status"] = 0
    return row


def ocr_number(title: str) -> str | None:
    m = OCR_TITLE_RE.search(title or "")
    if not m:
        return None
    return "OCR%05d" % int(next(g for g in m.groups() if g))


# ---------------------------------------------------------------- remix page

def strip_tags(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def parse_page(doc: str) -> dict:
    out: dict = {"mirrors": [], "path": ""}
    h1 = re.search(r"<h1>(.*?)</h1>", doc, re.S)
    if h1:
        inner = h1.group(1)
        game = re.search(r'<a href="/game/[^"]*">(.*?)</a>', inner, re.S)
        out["game"] = strip_tags(game.group(1)) if game else ""
        title = re.search(r'</a>\s*"(.*?)"\s*<span', inner, re.S)
        out["title"] = strip_tags(title.group(1)) if title else ""
        dur = re.search(r'class="subtext">\s*(\d+):(\d{2})(?::(\d{2}))?', inner)
        if dur:
            a, b, c = dur.groups()
            secs = int(a) * 3600 + int(b) * 60 + int(c) if c else int(a) * 60 + int(b)
            out["duration_ms"] = secs * 1000
    by = re.search(r"<h2>By (.*?)</h2>", doc, re.S)
    out["artists"] = (
        [strip_tags(a) for a in re.findall(r'<a href="/artist/[^"]*">(.*?)</a>', by.group(1), re.S)]
        if by
        else []
    )
    yt = re.search(r'class="jukebox-items">.*?data-preview="[^"]*?v=([A-Za-z0-9_-]{11})', doc, re.S)
    out["youtube_id"] = yt.group(1) if yt else ""
    modal = re.search(r'id="modalDownload".*?</ul>', doc, re.S)
    for host, rel in PATH_RE.findall(modal.group(0) if modal else doc):
        rel = html.unescape(rel)
        out["mirrors"].append("https://" + host)
        out["path"] = out["path"] or rel
    return out


def fetch_page(ocr: str, delay: float) -> dict:
    """Raw HTML is cached (gzip) so parser fixes never refetch from ocremix.org."""
    import gzip

    cached = PAGES / f"{ocr}.html.gz"
    gone = PAGES / f"{ocr}.404"
    if gone.is_file():
        return {"ocr": ocr, "status": 404}
    if not cached.is_file():
        time.sleep(delay)
        code, body = http_get(
            f"https://ocremix.org/remix/{ocr}",
            headers={"Accept": "text/html,application/xhtml+xml"},
        )
        PAGES.mkdir(parents=True, exist_ok=True)
        if code == 404:
            gone.touch()
        if code != 200:
            return {"ocr": ocr, "status": code}
        cached.write_bytes(gzip.compress(body))
    doc = gzip.decompress(cached.read_bytes()).decode("utf-8", errors="replace")
    return {"ocr": ocr, "status": 200, **parse_page(doc)}


def probe(host: str, rel: str) -> bool:
    url = host + "/" + urllib.parse.quote(rel)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Range": "bytes=0-1"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            ctype = resp.headers.get("Content-Type", "")
            return resp.status in (200, 206) and ctype.startswith("audio/")
    except Exception:
        return False


def live_mirrors(page: dict) -> list[str]:
    hosts = page.get("mirrors") or []
    with cf.ThreadPoolExecutor(max_workers=len(hosts) or 1) as ex:
        ok = list(ex.map(lambda h: probe(h, page["path"]), hosts))
    return [h for h, good in zip(hosts, ok) if good]


# ---------------------------------------------------------------- candidates

def candidates(playlists: list[str]) -> list[dict]:
    rows = []
    with BROWSE.open(encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            if r.get("_meta"):
                continue
            in_pl = bool(set(r.get("playlists") or []) & set(playlists))
            if in_pl or ocr_number(r.get("title") or ""):
                if r.get("youtube_id") or in_pl:
                    rows.append(r)
    return rows


# ---------------------------------------------------------------- --all-site

def latest_ocr() -> int:
    code, body = http_get(
        "https://ocremix.org/remixes/", headers={"Accept": "text/html,application/xhtml+xml"}
    )
    nums = [int(n) for n in re.findall(r"OCR(\d{5})", body.decode("utf-8", errors="replace"))]
    if code != 200 or not nums:
        raise SystemExit(f"could not read latest OCR number (HTTP {code}); pass --max")
    return max(nums)


def add_playlist(raw: str, name: str) -> str | None:
    """New '|'-joined value, or None when `name` is already there."""
    names = [p.strip() for p in unquote(raw or "").split("|") if p.strip()]
    if name in names:
        return None
    return " | ".join(names + [name])


def all_site(args: argparse.Namespace) -> int:
    playlist = DEFAULT_PLAYLISTS[0]
    top = args.max or latest_ocr()
    log(f"all-site max=OCR{top:05d} dry_run={args.dry_run} cached_only={args.cached_only}")

    by_ocr: dict[str, list[str]] = {}
    stats = {"numbers": top, "already_present": 0, "linked_existing": 0, "created": 0,
             "page_404": 0, "fetch_error": 0, "no_mirror_path": 0, "mirrors_dead": 0,
             "uncached_skipped": 0, "playlist_added": 0}
    problems: list[str] = []

    for meta_path in sorted(DATA.glob("*/meta.yaml")):
        pairs = read_meta(meta_path)
        cur = {k: unquote(v) for k, v in pairs}
        ocr = cur.get("ocr_id")
        if not ocr:
            continue
        by_ocr.setdefault(ocr, []).append(meta_path.parent.name)
        if cur.get("availability") != "mirror":
            continue
        pl = add_playlist(cur.get("playlists", ""), playlist)
        if pl is not None:
            stats["playlist_added"] += 1
            if not args.dry_run:
                write_meta(meta_path, pairs, {"playlists": pl})

    missing = [f"OCR{n:05d}" for n in range(1, top + 1) if f"OCR{n:05d}" not in by_ocr]
    stats["already_present"] = top - len(missing)
    if args.limit:
        missing = missing[: args.limit]
    log(f"present={stats['already_present']} missing={len(missing)} playlist_added={stats['playlist_added']}")

    for i, ocr in enumerate(missing, 1):
        if args.cached_only and not (PAGES / f"{ocr}.html.gz").is_file() and not (PAGES / f"{ocr}.404").is_file():
            stats["uncached_skipped"] += 1
            continue
        page = fetch_page(ocr, args.page_delay)
        status = page.get("status")
        if status != 200:
            key = "page_404" if status == 404 else "fetch_error"
            stats[key] += 1
            problems.append(f"{key}: {ocr} HTTP {status}")
            continue
        if not page.get("path"):
            stats["no_mirror_path"] += 1
            problems.append(f"no_mirror_path: {ocr}")
            continue
        live = live_mirrors(page)
        if not live:
            stats["mirrors_dead"] += 1
            problems.append(f"mirrors_dead: {ocr} {page['path']}")
            continue

        vid = page.get("youtube_id") or ""
        mirror = {"availability": "mirror", "shelf": "matched", "source": "ocremix",
                  "path": page["path"], "origin": "ocremix"}
        existing = DATA / vid / "meta.yaml" if vid else None
        pairs = read_meta(existing) if existing and existing.is_file() else None
        cur = {k: unquote(v) for k, v in pairs} if pairs is not None else {}
        if pairs is not None and cur.get("ocr_id") in ("", None, ocr):
            updates: dict[str, str] = {"ocr_id": ocr}
            if not cur.get("title") or cur.get("title") == vid:
                updates["title"] = page.get("title") or ""
            if not cur.get("artist") and page.get("artists"):
                updates["artist"] = ", ".join(page["artists"])
            if not cur.get("album") and page.get("game"):
                updates["album"] = page["game"]
            if not int(cur.get("duration_ms") or 0) and page.get("duration_ms"):
                updates["duration_ms"] = page["duration_ms"]
            if cur.get("availability") not in ("local", "bunny"):
                updates.update(mirror)
            pl = add_playlist(cur.get("playlists", ""), playlist)
            if pl is not None:
                updates["playlists"] = pl
            meta_path, key = existing, "linked_existing"
        else:
            # A youtube-id dir that already carries another ocr_id stays untouched.
            tid = vid if vid and pairs is None else f"ocr-{ocr}"
            meta_path, key, pairs = DATA / tid / "meta.yaml", "created", []
            updates = {
                "title": page.get("title") or ocr,
                "artist": dedupe_artist(", ".join(page.get("artists") or [])),
                "album": page.get("game") or "",
                "duration_ms": page.get("duration_ms") or 0,
                "content_kind": "track",
                **mirror,
                "content_sha256": "",
                "ipfs": "",
                "youtube_id": vid,
                "ocr_id": ocr,
                "playlists": playlist,
            }
        stats[key] += 1
        if not args.dry_run:
            meta_path.parent.mkdir(parents=True, exist_ok=True)
            write_meta(meta_path, pairs, updates)
        if args.dry_run or i % 50 == 0:
            log(f"[{i}/{len(missing)}] {key} {ocr} {meta_path.parent.name} live={len(live)} "
                f"{page.get('game', '')} — {page.get('title', '')}")

    log(("DRY " if args.dry_run else "") + "all-site summary " + " ".join(f"{k}={v}" for k, v in stats.items()))
    if not args.dry_run:
        REPORT_ALL.write_text(
            "# OC ReMix full-site report\n\n"
            + time.strftime("%Y-%m-%d %H:%M\n\n")
            + f"Latest remix on ocremix.org: OCR{top:05d}\n\n"
            + "".join(f"- {k}: {v}\n" for k, v in stats.items())
            + "\n## Skipped\n\n"
            + "".join(f"- {p}\n" for p in problems),
            encoding="utf-8",
        )
        log(f"report: {REPORT_ALL}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--playlist", action="append", default=[], help="Extra playlist title to scan")
    ap.add_argument("--only-playlist", action="store_true", help="Skip title-pattern candidates")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--page-delay", type=float, default=2.0, help="Seconds between ocremix.org requests")
    ap.add_argument("--refresh-mirrors", action="store_true", help="Re-probe rows already linked")
    ap.add_argument("--all-site", action="store_true", help="Cover every OCR number on ocremix.org")
    ap.add_argument("--max", type=int, default=0, help="--all-site: highest OCR number (default: read live)")
    ap.add_argument("--cached-only", action="store_true", help="--all-site: never fetch uncached pages")
    ap.add_argument("--repo", type=Path, default=None, help="catalog tip (default: clevos-ocremix if populated)")
    args = ap.parse_args()
    global REPO, DATA, BROWSE
    REPO = resolve_repo(args.repo)
    DATA = REPO / "data"
    BROWSE = REPO / "catalog" / "browse.jsonl"
    log(f"repo={REPO}")
    if args.all_site:
        return all_site(args)

    playlists = DEFAULT_PLAYLISTS + args.playlist
    rows = candidates(playlists)
    if args.only_playlist:
        rows = [r for r in rows if set(r.get("playlists") or []) & set(playlists)]
    if not args.refresh_mirrors:
        rows = [r for r in rows if r.get("availability") != "mirror"]
    if args.limit:
        rows = rows[: args.limit]
    log(f"candidates={len(rows)} playlists={playlists} dry_run={args.dry_run}")

    # Step 2: oEmbed (cached, small thread pool — YouTube tolerates this fine)
    cache = load_oembed_cache()
    need = [r["youtube_id"] or r["id"] for r in rows if (r["youtube_id"] or r["id"]) not in cache]
    if need:
        log(f"oembed fetch {len(need)}")
        CACHE.mkdir(parents=True, exist_ok=True)
        with OEMBED_CACHE.open("a", encoding="utf-8") as out, cf.ThreadPoolExecutor(4) as ex:
            for i, row in enumerate(ex.map(oembed, need), 1):
                cache[row["id"]] = row
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                if i % 250 == 0:
                    log(f"  oembed {i}/{len(need)}")

    stats = {"linked": 0, "ocr_tag_only": 0, "no_ocr_number": 0, "ocr_album_track": 0, "oembed_dead": 0,
             "page_missing": 0, "no_mirror_path": 0, "mirrors_dead": 0, "yt_mismatch": 0}
    problems: list[str] = []
    for i, r in enumerate(rows, 1):
        vid = r.get("youtube_id") or r["id"]
        meta_path = DATA / r["id"] / "meta.yaml"
        if not meta_path.is_file():
            continue
        em = cache.get(vid) or {}
        ocr = ocr_number(r.get("title") or "") or ocr_number(em.get("title") or "")
        if not ocr:
            if em.get("status") != 200:
                key = "oembed_dead"
            elif OCR_ALBUM_RE.search(em.get("title") or ""):
                key = "ocr_album_track"
            else:
                key = "no_ocr_number"
            stats[key] += 1
            problems.append(f"{key}: {vid} {em.get('title', '')!r}")
            continue
        page = fetch_page(ocr, args.page_delay)
        if page.get("status") != 200:
            stats["page_missing"] += 1
            problems.append(f"page_missing: {vid} {ocr} HTTP {page.get('status')}")
            continue
        if not page.get("path"):
            stats["no_mirror_path"] += 1
            problems.append(f"no_mirror_path: {vid} {ocr}")
            continue
        if page.get("youtube_id") and page["youtube_id"] != vid:
            stats["yt_mismatch"] += 1
            problems.append(f"yt_mismatch: ours={vid} page={page['youtube_id']} {ocr}")
        live = live_mirrors(page)
        if not live:
            stats["mirrors_dead"] += 1
            problems.append(f"mirrors_dead: {vid} {ocr} {page['path']}")
            continue

        pairs = read_meta(meta_path)
        cur = {k: unquote(v) for k, v in pairs}
        updates: dict[str, str] = {"ocr_id": ocr}
        blank_title = not cur.get("title") or cur.get("title") == vid
        if blank_title and page.get("title"):
            updates["title"] = page["title"]
        if not cur.get("artist") and page.get("artists"):
            updates["artist"] = ", ".join(page["artists"])
        if not cur.get("album") and page.get("game"):
            updates["album"] = page["game"]
        if not int(cur.get("duration_ms") or 0) and page.get("duration_ms"):
            updates["duration_ms"] = page["duration_ms"]
        if cur.get("availability") in ("local", "bunny"):
            # Our own file wins; just tag the OCR id.
            stats["ocr_tag_only"] += 1
        else:
            updates.update(
                availability="mirror",
                origin="ocremix",
                source="ocremix",
                shelf="matched",
                path=page["path"],
            )
            stats["linked"] += 1
        if not args.dry_run:
            write_meta(meta_path, pairs, updates)
        if args.dry_run or i % 100 == 0:
            log(f"[{i}/{len(rows)}] {ocr} {vid} live={len(live)} {page.get('game', '')} — {page.get('title', '')}")

    summary = " ".join(f"{k}={v}" for k, v in stats.items())
    log(("DRY " if args.dry_run else "") + "summary " + summary)
    if not args.dry_run:
        REPORT.write_text(
            "# OC ReMix link report\n\n"
            + time.strftime("%Y-%m-%d %H:%M\n\n")
            + "".join(f"- {k}: {v}\n" for k, v in stats.items())
            + "\n## Problems\n\n"
            + "".join(f"- {p}\n" for p in problems),
            encoding="utf-8",
        )
        log(f"report: {REPORT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
