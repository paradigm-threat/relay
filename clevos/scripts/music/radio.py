#!/usr/bin/env python3
"""Manage the public Internet-radio registry that ships with the music apps.

Source of truth lives next to featured.yaml in the clevos-music repo (radio/):

  stations.yaml   hand-edited stations (free, public, unauthenticated streams only)
  somafm.yaml     generated from https://somafm.com/channels.json (sync-somafm)
  groups.yaml     station categories, in display order
  lists.yaml      the playlists to publish (which groups/stations go in which list)
  status.json     last probe results per stream URL (generated, committed)

Commands:

  radio.py check                  validate the registry files (no network)
  radio.py sync-somafm            refresh radio/somafm.yaml from SomaFM's channel API
  radio.py probe [--id ID ...]    fetch every stream, record reachability/codec/CORS in status.json
  radio.py build                  pick the first working stream per station, write
                                    hooks/client/playlists/radio-*.m3u and catalog/radio.json
  radio.py report                 print a table of stations and what the probe found
  radio.py publish [--dry-run]    PUT the radio M3Us (radio-*.m3u, somafm.m3u), catalog/radio.json and
                                    catalog/featured.json to the Bunny zone and purge the CDN copies.
                                    Touches only those files: other playlists and the browse catalog are
                                    published by their own scripts. Run `build` and build-featured.py first.

A stream "passes" only when all of these hold (see probe_one):
  - https URL, no userinfo, no query token (no `key=`, `token=`, `auth=` ...)
  - HTTP 200 after redirects, audio/* (or application/ogg) content type
  - at least ~48 KB of audio arrives within the timeout without any credential
  - ffmpeg decodes the sample without error
Stations with `cors: none` still play in the native apps; the web player falls back to
non-CORS playback for them (no visualizer).
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import urlparse

import yaml

REPO = Path("/home/ari/dev/relay/clevos-music")
RADIO = REPO / "radio"
PLAYLISTS = REPO / "hooks/client/playlists"
CATALOG = REPO / "catalog"
STATIONS = RADIO / "stations.yaml"
SOMAFM = RADIO / "somafm.yaml"
GROUPS = RADIO / "groups.yaml"
LISTS = RADIO / "lists.yaml"
STATUS = RADIO / "status.json"
OUT_JSON = CATALOG / "radio.json"

UA = "Mozilla/5.0 (X11; Linux x86_64) clevertree-radio-probe/1"
TEST_ORIGIN = "https://clevertree.example"  # any foreign origin: proves ACAO is "*" or an allow-list echo
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
TOKEN_RE = re.compile(r"[?&](key|token|apikey|api_key|auth|listenkey|listen_key|jwt|sig|signature)=", re.I)
MIN_BYTES = 48 * 1024
PROBE_SECONDS = 12.0
AUDIO_TYPES = ("audio/", "application/ogg", "application/octet-stream", "binary/octet-stream")

# SomaFM genre (first token of `genre`) -> our group id. Anything unlisted lands in `eclectic`.
SOMA_GROUP = {
    "ambient": "ambient", "chill": "ambient", "downtempo": "ambient", "lounge": "retro", "bossanova": "jazz", "tiki": "retro",
    "spacemusic": "ambient", "drone": "ambient", "healing": "ambient", "sleep": "ambient",
    "electronic": "electronic", "dance": "electronic", "techno": "electronic", "house": "electronic",
    "dubstep": "electronic", "idm": "electronic", "drumnbass": "electronic", "trance": "electronic",
    "jazz": "jazz", "soul": "jazz", "funk": "jazz", "blues": "jazz",
    "classical": "classical",
    "rock": "rock", "metal": "rock", "indie": "rock", "alternative": "rock", "punk": "rock",
    "reggae": "world", "world": "world", "folk": "world", "americana": "world", "country": "world",
    "celtic": "world", "bluegrass": "world", "latin": "world",
    "80s": "retro", "70s": "retro", "oldies": "retro", "easy": "retro", "exotica": "retro",
    "holiday": "holiday", "christmas": "holiday",
    "pop": "eclectic", "synthpop": "eclectic", "hiphop": "eclectic",
}
# Channels whose genre tag points to the wrong shelf.
SOMA_GROUP_BY_ID = {"u80s": "retro", "poptron": "eclectic"}
# Spoken-word / emergency-scanner channels: not music, so not in a music app's radio lists.
SOMA_SKIP = {"scanner", "sfinsf"}


# ------------------------------------------------------------------ io

def load_yaml(path: Path) -> dict:
    if not path.is_file():
        return {}
    return yaml.safe_load(path.read_text(encoding="utf-8")) or {}


def load_status() -> dict:
    if STATUS.is_file():
        return json.loads(STATUS.read_text(encoding="utf-8"))
    return {"v": 1, "streams": {}}


def all_stations(include_skipped: bool = False) -> list[dict]:
    """Registry stations. A station with a `skip: <reason>` key stays documented but is never probed or published."""
    out = list(load_yaml(STATIONS).get("stations") or [])
    out += list(load_yaml(SOMAFM).get("stations") or [])
    return out if include_skipped else [s for s in out if not s.get("skip")]


def http_get(url: str, timeout: float = 20.0) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


# ------------------------------------------------------------------ check

def check() -> int:
    errors: list[str] = []
    groups = [g["id"] for g in load_yaml(GROUPS).get("groups") or []]
    if not groups:
        errors.append("groups.yaml: no groups")
    seen: set[str] = set()
    stations = all_stations(include_skipped=True)
    for i, s in enumerate(stations):
        sid = str(s.get("id") or "")
        where = f"station[{i}] {sid or '?'}"
        if not ID_RE.match(sid):
            errors.append(f"{where}: id must be lowercase letters, digits, '-'")
        if sid in seen:
            errors.append(f"{where}: duplicate id")
        seen.add(sid)
        for key in ("name", "group", "country", "homepage", "operator"):
            if not str(s.get(key) or "").strip():
                errors.append(f"{where}: {key} is required")
        if s.get("group") not in groups:
            errors.append(f"{where}: unknown group {s.get('group')!r}")
        streams = s.get("streams") or []
        if not streams:
            errors.append(f"{where}: needs at least one stream")
        for u in streams:
            p = urlparse(str(u))
            if p.scheme != "https":
                errors.append(f"{where}: stream must be https: {u}")
            if p.username or p.password:
                errors.append(f"{where}: stream has credentials in the URL: {u}")
            if TOKEN_RE.search(str(u)):
                errors.append(f"{where}: stream looks token-gated: {u}")
        if not str(s.get("homepage") or "").startswith("https://"):
            errors.append(f"{where}: homepage must be https")
    lists = load_yaml(LISTS).get("lists") or []
    lseen: set[str] = set()
    for i, l in enumerate(lists):
        lid = str(l.get("id") or "")
        if not ID_RE.match(lid) or lid in lseen:
            errors.append(f"lists[{i}] {lid or '?'}: bad or duplicate id")
        lseen.add(lid)
        for g in l.get("groups") or []:
            if g not in groups:
                errors.append(f"lists[{i}] {lid}: unknown group {g!r}")
        for sid in l.get("stations") or []:
            if sid not in seen:
                errors.append(f"lists[{i}] {lid}: unknown station {sid!r}")
    for e in errors:
        print(f"error: {e}", file=sys.stderr)
    print(f"{len(stations)} stations, {len(groups)} groups, {len(lists)} lists, {len(errors)} errors")
    return 1 if errors else 0


# ------------------------------------------------------------------ somafm

def parse_pls(text: str) -> list[str]:
    urls = []
    for line in text.splitlines():
        m = re.match(r"\s*File\d+\s*=\s*(\S+)", line, re.I)
        if m:
            urls.append(m.group(1).strip())
    return urls


def sync_somafm() -> int:
    channels = json.loads(http_get("https://somafm.com/channels.json"))["channels"]
    stations = []
    for ch in sorted(channels, key=lambda c: c["title"].lower()):
        cid = ch["id"]
        if cid in SOMA_SKIP:
            continue
        genres = [g for g in re.split(r"[|,]", ch.get("genre") or "") if g]
        group = SOMA_GROUP_BY_ID.get(cid) or SOMA_GROUP.get((genres[0] if genres else "").lower(), "eclectic")
        if cid in ("christmas", "xmasrocks", "xmasinfrisko", "deptstore", "specials", "holly", "jollysoul"):
            group = "holiday" if cid != "specials" else group
        streams: list[str] = []
        for fmt in ("mp3", "aac", "aacp"):
            for pl in ch.get("playlists") or []:
                if pl.get("format") != fmt or pl.get("quality") != "highest":
                    continue
                try:
                    urls = parse_pls(http_get(pl["url"]).decode("utf-8", "replace"))
                except Exception as e:  # network hiccup: skip this format, probe will flag a station with no streams
                    print(f"warn: {cid} {fmt}: {e}", file=sys.stderr)
                    continue
                # The .pls rotates its server order on every fetch; sort so re-syncs do not churn the
                # file, and keep two mirrors per format (enough fallback, polite to SomaFM).
                for u in sorted(u.replace("http://", "https://", 1) for u in urls)[:2]:
                    if u not in streams:
                        streams.append(u)
        stations.append({
            "id": f"somafm-{cid}",
            "name": f"SomaFM {ch['title']}",
            "group": group,
            "country": "US",
            "tags": genres + ["listener-supported", "commercial-free"],
            "homepage": f"https://somafm.com/{cid}/",
            "operator": "SomaFM (listener-supported, commercial-free)",
            "description": ch.get("description", ""),
            "streams": streams,
        })
    header = (
        "# Generated by `radio.py sync-somafm` from https://somafm.com/channels.json. Do not edit by hand;\n"
        "# re-run the command to refresh. SomaFM publishes these playlists for third-party players.\n"
    )
    SOMAFM.write_text(header + yaml.safe_dump({"stations": stations}, sort_keys=False, allow_unicode=True, width=120), encoding="utf-8")
    print(f"wrote {SOMAFM} ({len(stations)} channels)")
    return 0


# ------------------------------------------------------------------ probe

class _NoRedirectLimit(urllib.request.HTTPRedirectHandler):
    max_redirections = 6


def sniff(buf: bytes) -> str:
    """Container/codec guess from the first audio bytes (ID3 tags skipped)."""
    if buf[:3] == b"ID3" and len(buf) > 10:
        size = (buf[6] << 21) | (buf[7] << 14) | (buf[8] << 7) | buf[9]
        buf = buf[10 + size:]
    for i in range(0, min(len(buf) - 4, 4096)):
        b0, b1 = buf[i], buf[i + 1]
        if b0 == 0xFF and (b1 & 0xF6) == 0xF0:
            return "aac"
        if b0 == 0xFF and (b1 & 0xE0) == 0xE0 and (b1 & 0x06) != 0:
            return "mp3"
    if buf[:4] == b"OggS":
        return "ogg"
    if buf[:4] == b"fLaC":
        return "flac"
    return ""


def ffprobe(path: str) -> dict:
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
             "stream=codec_name,profile,sample_rate,channels,bit_rate", "-of", "json", path],
            capture_output=True, text=True, timeout=20,
        )
        streams = json.loads(out.stdout or "{}").get("streams") or []
        return streams[0] if streams else {}
    except Exception:
        return {}


def ffdecode(path: str) -> bool:
    """Decode the sample to raw PCM; at least half a second must come out."""
    try:
        out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-t", "4", "-f", "s16le", "-ac", "2", "-ar", "44100", "-"],
                             capture_output=True, timeout=30)
        # The sample starts mid-stream, so the first frame can be partial: warnings on stderr are fine.
        return out.returncode == 0 and len(out.stdout) >= 44100 * 4 // 2
    except Exception:
        return False


def probe_one(url: str) -> dict:
    rec: dict = {"checked": int(time.time()), "ok": False}
    t0 = time.time()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Origin": TEST_ORIGIN, "Accept": "*/*"})
        opener = urllib.request.build_opener(_NoRedirectLimit)
        with opener.open(req, timeout=PROBE_SECONDS) as r:
            rec["status"] = r.status
            rec["final_url"] = r.geturl()
            ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            rec["content_type"] = ctype
            acao = r.headers.get("Access-Control-Allow-Origin") or ""
            rec["cors"] = "any" if acao == "*" else ("origin" if acao == TEST_ORIGIN else ("other" if acao else "none"))
            name = r.headers.get("icy-name") or ""
            if name:
                rec["icy_name"] = name.strip()[:80]
            br = r.headers.get("icy-br") or ""
            if br.split(",")[0].strip().isdigit():
                rec["icy_kbps"] = int(br.split(",")[0].strip())
            rec["icy_metaint"] = bool(r.headers.get("icy-metaint"))
            if not ctype.startswith(AUDIO_TYPES):
                rec["error"] = f"content-type {ctype or 'missing'}"
                return rec
            chunks, got = [], 0
            while got < MIN_BYTES and time.time() - t0 < PROBE_SECONDS:
                b = r.read(8192)
                if not b:
                    break
                chunks.append(b)
                got += len(b)
            data = b"".join(chunks)
            rec["bytes"] = got
            rec["ttfb_ms"] = int((time.time() - t0) * 1000)
            if got < MIN_BYTES:
                rec["error"] = f"only {got} bytes"
                return rec
    except urllib.error.HTTPError as e:
        rec["status"] = e.code
        rec["error"] = f"http {e.code}"
        return rec
    except Exception as e:
        rec["error"] = f"{type(e).__name__}: {e}"[:160]
        return rec
    rec["sniff"] = sniff(data)
    with tempfile.NamedTemporaryFile(suffix=".bin", delete=False) as f:
        f.write(data)
        tmp = f.name
    try:
        info = ffprobe(tmp)
        rec["codec"] = info.get("codec_name") or rec["sniff"]
        if info.get("profile"):
            rec["profile"] = info["profile"]
        if info.get("sample_rate"):
            rec["sample_rate"] = int(info["sample_rate"])
        rec["decodes"] = ffdecode(tmp)
    finally:
        Path(tmp).unlink(missing_ok=True)
    if not rec["decodes"]:
        rec["error"] = "ffmpeg could not decode the sample"
        return rec
    # Content-Type audio/aacp is how HE-AAC (SBR) streams announce themselves; the native Rust
    # decoder is AAC-LC only, so build prefers MP3 and the report calls this out.
    rec["he_aac"] = rec["codec"] == "aac" and ("aacp" in rec["content_type"] or "he" in (rec.get("profile") or "").lower())
    rec["ok"] = True
    return rec


def probe(only: list[str], workers: int) -> int:
    status = load_status()
    streams = status.setdefault("streams", {})
    jobs: list[str] = []
    for s in all_stations():
        if only and s["id"] not in only:
            continue
        for u in s.get("streams") or []:
            if u not in jobs:
                jobs.append(u)
    print(f"probing {len(jobs)} streams with {workers} workers")
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(probe_one, u): u for u in jobs}
        for n, fut in enumerate(as_completed(futs), 1):
            u = futs[fut]
            streams[u] = fut.result()
            r = streams[u]
            mark = "ok  " if r["ok"] else "FAIL"
            print(f"[{n}/{len(jobs)}] {mark} {r.get('codec', '-'):5} cors={r.get('cors', '-'):6} {u}  {r.get('error', '')}")
    status["generated"] = int(time.time())
    STATUS.write_text(json.dumps(status, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    ok = sum(1 for u in jobs if streams[u]["ok"])
    print(f"{ok}/{len(jobs)} streams pass; wrote {STATUS}")
    return 0


# ------------------------------------------------------------------ build / report

def pick_stream(station: dict, streams: dict) -> tuple[str, dict] | None:
    """First passing stream, preferring MP3 and AAC-LC over HE-AAC so every native decoder can play it."""
    ok = [(u, streams[u]) for u in station.get("streams") or [] if streams.get(u, {}).get("ok")]
    if not ok:
        return None
    def rank(item: tuple[str, dict]) -> int:
        r = item[1]
        if r.get("codec") == "mp3":
            return 0
        if r.get("codec") == "aac" and not r.get("he_aac"):
            return 1
        return 2
    best = min(ok, key=rank)  # min is stable, so yaml order breaks ties
    return best


def build() -> int:
    if check() != 0:
        return 1
    status = load_status()["streams"]
    groups = load_yaml(GROUPS)["groups"]
    lists = load_yaml(LISTS).get("lists") or []
    playable: list[dict] = []
    dropped: list[str] = []
    for s in all_stations():
        pick = pick_stream(s, status)
        if not pick:
            dropped.append(s["id"])
            continue
        url, rec = pick
        playable.append({
            "id": s["id"], "name": s["name"], "group": s["group"], "country": s["country"],
            "tags": s.get("tags") or [], "homepage": s["homepage"], "operator": s["operator"],
            "url": url, "codec": rec.get("codec"), "kbps": rec.get("icy_kbps"),
            "cors": rec.get("cors"), "heAac": bool(rec.get("he_aac")),
            "alternates": [u for u in s.get("streams") or [] if u != url and status.get(u, {}).get("ok")],
        })
    order = {g["id"]: i for i, g in enumerate(groups)}
    playable.sort(key=lambda p: (order.get(p["group"], 99), p["name"].lower()))
    out_lists = []
    PLAYLISTS.mkdir(parents=True, exist_ok=True)
    for l in lists:
        gids = set(l.get("groups") or [])
        sids = list(l.get("stations") or [])
        if l.get("all"):
            members = list(playable)
        else:
            by_id = {p["id"]: p for p in playable}
            members = [p for p in playable if p["group"] in gids]
            members += [by_id[i] for i in sids if i in by_id and by_id[i] not in members]
        if l.get("source"):
            members = [p for p in members if p["id"].startswith(l["source"] + "-")]
        if not members:
            continue
        lines = ["#EXTM3U"]
        if l.get("shuffle"):
            lines.append("#EXT-RANDOM")
        for p in members:
            lines.append(f"#EXTINF:-1,{p['name']} ({', '.join(p['tags'][:2]) or p['group']})")
            lines.append(p["url"])
        (PLAYLISTS / f"{l['id']}.m3u").write_text("\n".join(lines) + "\n", encoding="utf-8")
        out_lists.append({"id": l["id"], "title": l["title"], "description": l.get("description", ""),
                          "m3u": f"playlists/{l['id']}.m3u", "count": len(members)})
        print(f"{l['id']}: {len(members)} stations")
    doc = {"v": 1, "generated": int(time.time()),
           "groups": [{"id": g["id"], "title": g["title"], "count": sum(1 for p in playable if p["group"] == g["id"])} for g in groups],
           "lists": out_lists, "stations": playable}
    CATALOG.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT_JSON}: {len(playable)} playable stations")
    if dropped:
        print(f"dropped (no passing stream): {', '.join(dropped)}", file=sys.stderr)
    return 0


def report() -> int:
    status = load_status()["streams"]
    for s in all_stations():
        pick = pick_stream(s, status)
        if pick:
            u, r = pick
            print(f"OK   {s['id']:32} {r.get('codec', '-'):5} {str(r.get('icy_kbps') or ''):4} cors={r.get('cors'):6} {u}")
        else:
            why = "; ".join(f"{status.get(u, {}).get('error', 'not probed')}" for u in s.get("streams") or [])
            print(f"DEAD {s['id']:32} {why}")
    return 0


def publish(dry_run: bool) -> int:
    """Upload the radio files to Bunny through upload-bunny.py's put_file/purge_cdn (same credentials, same purge)."""
    import importlib.util

    files = [(f"playlists/{p.name}", p) for p in sorted(PLAYLISTS.glob("radio-*.m3u"))]
    files.append(("playlists/somafm.m3u", PLAYLISTS / "somafm.m3u"))
    files += [("catalog/radio.json", OUT_JSON), ("catalog/featured.json", CATALOG / "featured.json")]
    missing = [r for r, p in files if not p.is_file()]
    if missing:
        print(f"missing: {', '.join(missing)} (run build first)", file=sys.stderr)
        return 1
    if dry_run:
        for remote, p in files:
            print(f"would publish {remote} ({p.stat().st_size} bytes)")
        return 0
    spec = importlib.util.spec_from_file_location("upload_bunny", Path(__file__).with_name("upload-bunny.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    env = mod.load_env(mod.ENV)
    for remote, p in files:
        mod.put_file(env["BUNNY_STORAGE_REGION_HOST"], env["BUNNY_STORAGE_ZONE"], env["BUNNY_STORAGE_PASSWORD"], remote, p)
        print(f"published {remote} ({mod.purge_cdn(env['BUNNY_CDN_HOST'], remote)})", flush=True)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    pp = sub.add_parser("publish")
    pp.add_argument("--dry-run", action="store_true")
    sub.add_parser("check")
    sub.add_parser("sync-somafm")
    p = sub.add_parser("probe")
    p.add_argument("--id", action="append", default=[], help="only this station id (repeatable)")
    p.add_argument("--workers", type=int, default=24)
    sub.add_parser("build")
    sub.add_parser("report")
    args = ap.parse_args()
    if args.cmd == "check":
        return check()
    if args.cmd == "sync-somafm":
        return sync_somafm()
    if args.cmd == "probe":
        return probe(args.id, args.workers)
    if args.cmd == "build":
        return build()
    if args.cmd == "publish":
        return publish(args.dry_run)
    return report()


if __name__ == "__main__":
    sys.exit(main())
