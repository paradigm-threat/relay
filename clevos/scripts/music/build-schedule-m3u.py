#!/usr/bin/env python3
"""Build the day-schedule M3Us (sleep / ambient / casual / christmas / biking) from the music catalog.

Reads clevos-music catalog/browse.jsonl and writes
hooks/client/playlists/{sleep,ambient,casual,christmas,biking}.m3u with #EXT-RANDOM (and
#EXT-CROSSFADE:<seconds> for slots in CROSSFADE). Only
natively playable rows are listed: "local" (Bunny URL) and "mirror" (OC ReMix public mirror URL). Each file
ends with a SomaFM stream so a slot is never silent while the library is thin
(the player queues streams after the finite tracks).

Christmas is the YTM takeout `Christmas` facet (canonical house Christmas). Also writes a
one-release redirect stub christmas-library.m3u that nests christmas.m3u.

Also writes somafm.m3u: every SomaFM channel in order (Groove Salad first, then by
listeners), so a player's next/prev changes station.

Also writes logs/schedule-missing.tsv: YouTube-only rows still to mirror.

  build-schedule-m3u.py            write the M3Us + missing report
  build-schedule-m3u.py --publish  also PUT the M3Us to Bunny playlists/

Re-run both after mirroring audio; the CDN files grow and clients need no change.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import urllib.request
from pathlib import Path
from urllib.parse import quote

REPO = Path("/home/ari/dev/relay/clevos-music")
CATALOG = REPO / "catalog/browse.jsonl"
PLAYLISTS = REPO / "hooks/client/playlists"
MISSING = REPO / "logs/schedule-missing.tsv"
UPLOADER = Path(__file__).with_name("upload-bunny.py")
DEFAULT_BUNNY = "https://clevos-music.b-cdn.net"
PLAYABLE = ("local", "mirror")

# name -> (catalog playlist facet, SomaFM fallback title, stream URL); no stream = the list loops
# Sleep is locked to the six Powerthoughts “432 Hz Miracle Sleep” locals — never a SomaFM
# fallback (streams were randomly winning overnight and replacing the album).
SLEEP_ONLY_IDS = frozenset(
    {
        "YCJV-dKj_W8",
        "ZjSA9XMIZvs",
        "9pkiNbJ2OWA",
        "IJAF5uzYiFs",
        "cjzp_BBIQKk",
        "DxvQXOF3x7U",
    }
)
SLOTS = {
    "sleep": ("Sleep", None, None),
    "ambient": (
        "Ambient guitar textures, relaxing, meditative, inspiring.",
        "SomaFM Deep Space One",
        "https://ice2.somafm.com/deepspaceone-128-mp3",
    ),
    "casual": ("Casual", "SomaFM Groove Salad", "https://ice2.somafm.com/groovesalad-128-mp3"),
    "christmas": ("Christmas", None, None),
    "winters": ("Winters", None, None),
    "biking": ("Biking", "SomaFM Beat Blender", "https://ice2.somafm.com/beatblender-128-mp3"),
}

# name -> seconds to crossfade between tracks (#EXT-CROSSFADE); unlisted or 0 = off. Players can
# still crossfade every song with their own Fade button.
CROSSFADE: dict[str, int] = {}

SOMAFM_CHANNELS = "https://somafm.com/channels.json"
SOMAFM_FIRST = "groovesalad"


def build_somafm() -> tuple[list[str], int]:
    """Every SomaFM channel as a stream entry, in order (no shuffle) so next/prev changes station.

    Groove Salad first (the casual slot's default), then by current listeners.
    """
    with urllib.request.urlopen(SOMAFM_CHANNELS, timeout=60) as resp:
        channels = json.load(resp)["channels"]
    channels.sort(key=lambda c: (c["id"] != SOMAFM_FIRST, -int(c.get("listeners") or 0)))
    lines = ["#EXTM3U"]
    for c in channels:
        pls = next((p["url"] for p in c.get("playlists", []) if p.get("format") == "mp3"), None)
        stream = None
        if pls:
            with urllib.request.urlopen(pls, timeout=30) as resp:
                for line in resp.read().decode("utf-8", "replace").splitlines():
                    if line.lower().startswith("file1="):
                        stream = line.split("=", 1)[1].strip()
                        break
        if not stream:
            continue
        lines.append(f"#EXTINF:-1,SomaFM: {c['title']} ({c.get('genre', '').replace('|', ', ')})")
        lines.append(stream)
    return lines, (len(lines) - 1) // 2


def load_rows(source: str) -> tuple[list[dict], str]:
    if source.startswith(("http://", "https://")):
        with urllib.request.urlopen(source, timeout=60) as resp:
            text = resp.read().decode("utf-8")
    else:
        text = Path(source).read_text(encoding="utf-8")
    rows: list[dict] = []
    bunny = DEFAULT_BUNNY
    for line in text.splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        if row.get("_meta"):
            bunny = row.get("bunny") or bunny
            continue
        rows.append(row)
    return rows, bunny.rstrip("/")


def track_url(row: dict, bunny: str) -> str:
    if row.get("url"):
        return row["url"]
    return bunny + "/" + quote(row["path"], safe="/")


def label(row: dict) -> str:
    title = row.get("title") or Path(row.get("path") or "").stem or row.get("id", "")
    artist = row.get("artist") or ""
    text = f"{artist} — {title}" if artist else title
    return text.replace("\n", " ").strip()


def _load_features_file(src: Path, out: dict[str, dict]) -> None:
    if not src.is_file():
        return
    for line in src.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        if rec.get("id"):
            out[rec["id"]] = rec


def load_features(path: Path | None = None) -> dict[str, dict]:
    """id → audio-features record (words + loudness). Merges OCR sidecar / OCR repo."""
    out: dict[str, dict] = {}
    if path is not None:
        _load_features_file(path, out)
        return out
    _load_features_file(REPO / "catalog/audio-features.jsonl", out)
    _load_features_file(REPO / "catalog/audio-features-ocremix.jsonl", out)
    ocr = Path("/home/ari/dev/relay/clevos-ocremix/catalog/audio-features.jsonl")
    _load_features_file(ocr, out)
    return out


def allow_slot(slot: str, words: dict | None) -> bool:
    """YTM membership is the candidate pool. Unscanned tracks stay until the first analysis."""
    if not words:
        return True
    if slot == "ambient":
        return words.get("ambient_fit") == "fit"
    if slot == "casual":
        return words.get("casual_fit") != "too_ambient"
    return True


def promote_to_ambient(words: dict | None) -> bool:
    """Casual tracks that measure as calm background join Ambient once the scan says fit."""
    if not words:
        return False
    return words.get("casual_fit") == "too_ambient" and words.get("ambient_fit") == "fit"


def build(rows: list[dict], bunny: str, features: dict[str, dict] | None = None) -> tuple[dict[str, list[str]], list[str], dict[str, tuple[int, int]]]:
    features = features if features is not None else load_features()
    files: dict[str, list[str]] = {}
    missing: list[str] = []
    counts: dict[str, tuple[int, int]] = {}
    casual_facet = SLOTS["casual"][0]
    for name, (facet, soma_title, soma_url) in SLOTS.items():
        tagged = [r for r in rows if facet in (r.get("playlists") or [])]
        if name == "sleep":
            tagged = [
                r
                for r in tagged
                if (r.get("youtube_id") or r.get("id") or "") in SLEEP_ONLY_IDS
                or (r.get("id") or "") in SLEEP_ONLY_IDS
            ]
        playable = [r for r in tagged if r.get("availability") in PLAYABLE and (r.get("url") or r.get("path"))]
        # YTM thumbs-down (2026-12-17): keep out of house Christmas.
        if name == "christmas":
            ban = {"o tannenbaum", "traditions of christmas", "good king wenceslas"}
            playable = [r for r in playable if (r.get("title") or "").strip().lower() not in ban]
        if name in ("ambient", "casual"):
            playable = [r for r in playable if allow_slot(name, (features.get(r["id"]) or {}).get("words"))]
        if name == "ambient":
            have = {r["id"] for r in playable}
            for row in rows:
                if row["id"] in have:
                    continue
                if casual_facet not in (row.get("playlists") or []):
                    continue
                if row.get("availability") not in PLAYABLE or not (row.get("url") or row.get("path")):
                    continue
                if promote_to_ambient((features.get(row["id"]) or {}).get("words")):
                    playable.append(row)
        playable.sort(key=lambda r: (r.get("artist") or "", r.get("album") or "", r.get("path") or ""))
        lines = ["#EXTM3U", "#EXT-RANDOM"]
        if CROSSFADE.get(name):
            lines.append(f"#EXT-CROSSFADE:{CROSSFADE[name]}")
        for row in playable:
            secs = int((row.get("duration_ms") or 0) / 1000)
            lines.append(f"#EXTINF:{secs if secs > 0 else -1},{label(row)}")
            gain = (features.get(row["id"]) or {}).get("loudness_gain_db")
            if isinstance(gain, (int, float)):
                lines.append(f"#EXT-LOUDNESS:{float(gain):.2f}")
            lines.append(track_url(row, bunny))
        if soma_url:
            lines.append(f"#EXTINF:-1,{soma_title}")
            lines.append(soma_url)
        files[name] = lines
        counts[name] = (len(playable), len(tagged))
        for row in tagged:
            if row.get("availability") == "youtube":
                missing.append("\t".join([name, facet, row.get("youtube_id") or row.get("id", ""), label(row)]))
    return files, missing, counts


def publish(names: list[str]) -> None:
    spec = importlib.util.spec_from_file_location("upload_bunny", UPLOADER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    env = mod.load_env(mod.ENV)
    for name in names:
        mod.put_file(
            env["BUNNY_STORAGE_REGION_HOST"],
            env["BUNNY_STORAGE_ZONE"],
            env["BUNNY_STORAGE_PASSWORD"],
            f"playlists/{name}.m3u",
            PLAYLISTS / f"{name}.m3u",
        )
        purge = mod.purge_cdn(env["BUNNY_CDN_HOST"], f"playlists/{name}.m3u")
        print(f"published playlists/{name}.m3u ({purge})", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--catalog", default=str(CATALOG), help="browse.jsonl path or URL")
    ap.add_argument("--publish", action="store_true", help="upload the M3Us to Bunny playlists/")
    args = ap.parse_args()
    rows, bunny = load_rows(args.catalog)
    files, missing, counts = build(rows, bunny)
    files["somafm"], n_soma = build_somafm()
    print(f"somafm: {n_soma} channels")
    PLAYLISTS.mkdir(parents=True, exist_ok=True)
    for name, lines in files.items():
        (PLAYLISTS / f"{name}.m3u").write_text("\n".join(lines) + "\n", encoding="utf-8")
    # One-release alias for old christmas-library CDN clients.
    stub = [
        "#EXTM3U",
        "#EXT-RANDOM",
        "# Stub — SoT is playlists/christmas.m3u (YTM Christmas).",
        '#EXTINF:-1 type="playlist",Christmas',
        f"{bunny.rstrip('/')}/playlists/christmas.m3u",
        "",
    ]
    (PLAYLISTS / "christmas-library.m3u").write_text("\n".join(stub), encoding="utf-8")
    MISSING.parent.mkdir(parents=True, exist_ok=True)
    MISSING.write_text("slot\tfacet\tyoutube_id\tlabel\n" + "\n".join(missing) + "\n", encoding="utf-8")
    for name, (playable, total) in counts.items():
        print(f"{name}: {playable} playable / {total} tagged, {total - playable} youtube-only")
    print(f"missing report: {MISSING}")
    if args.publish:
        publish(list(files) + ["christmas-library"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
