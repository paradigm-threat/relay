#!/usr/bin/env python3
"""Re-render local VGM library tracks from SPC packs (loop once + fade, force 432 Hz).

Pipeline per matched track:
  1. spc_render --loops 1 --fade-ms … → WAV (intro + one loop when tagged; else ID666 length)
  2. ffmpeg asetrate 432/440 (stereo-safe speed-coupled retune)
  3. ffmpeg → FLAC (or MP3), replace Music/Library file, refresh tip meta

  spc-rerender-library.py --status
  spc-rerender-library.py --extract-rsn
  spc-rerender-library.py --game "Chrono Trigger" --limit 5
  spc-rerender-library.py --all --jobs 2
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import vgm_identity

MUSIC = Path("/media/ari/HD/Music")
LIBRARY = MUSIC / "Library"
DOWNLOADS = MUSIC / "slskd-downloads"
PACKS = MUSIC / "spc-packs"
RENDERS = MUSIC / "spc-renders"
STATE = Path.home() / ".local/state/clevos/spc-rerender.json"
VGM_REPO = Path("/home/ari/dev/relay/clevos-vgm")
BROWSE = VGM_REPO / "catalog/browse.jsonl"
SPC_RENDER = Path(os.environ.get("SPC_RENDER", Path.home() / ".local/bin/spc_render"))
FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
UNRAR = shutil.which("unrar") or "unrar"

# Library artist folder → substrings that identify SPC pack folders / RSN names.
GAME_MAP: list[tuple[str, list[str]]] = [
    ("Chrono Trigger", ["chrono trigger"]),
    ("Final Fantasy VI", ["final fantasy vi", "final fantasy iii", "ff3", "ff6"]),
    ("Final Fantasy V", ["final fantasy v"]),
    ("Final Fantasy IV", ["final fantasy iv", "final fantasy ii"]),
    ("Super Mario RPG", ["super mario rpg", "mario rpg"]),
    ("Diddy's Kong Quest", ["donkey kong country 2", "dkc2", "diddy"]),
    ("Dixie Kong's Double Trouble!", ["donkey kong country 3", "dkc3", "dixie"]),
    ("Donkey Kong Country 1", ["donkey kong country", "dkc1", "[dkc]"]),
    ("Mega Man X", ["mega man x", "rockman x", "megaman x"]),
    ("Mega Man X2", ["mega man x2", "rockman x2", "megaman x2"]),
    ("Mega Man X3", ["mega man x3", "rockman x3", "megaman x3"]),
    ("Super Metroid", ["super metroid"]),
    ("Zelda - A Link to the Past", ["link to the past", "kamigami no triforce", "alttp"]),
    ("Yoshi's Island", ["yoshi", "yoshi's island"]),
    ("Contra 3 - The Alien Wars", ["contra 3", "alien wars", "contra iii"]),
    ("Zombies Ate My Neighbors", ["zombies ate"]),
    ("Rockman & Forte", ["rockman & forte", "mega man & bass", "rockman and forte"]),
    ("Earthworm Jim 2", ["earthworm jim 2"]),
]

FADE_MS = 8000
LOOPS = 1
RATE = 44100


def log(msg: str) -> None:
    print(f"{time.strftime('%H:%M:%S')} {msg}", flush=True)


# Library shorthand → SPC dump title fragments (Zelda / DKC takeout names especially).
TITLE_ALIASES: dict[str, list[str]] = {
    "dark world": ["dark golden land", "dark world"],
    "dark world dungeon": ["dungeon of shadows", "dark world dungeon"],
    "hyrule castle": ["majestic castle", "hyrule castle"],
    "sanctuary dungeon": ["safety in the sanctuary", "sanctuary"],
    "triforce chamber": ["power of the gods", "triforce"],
    "credits": ["staff roll", "epilogue", "credits", "donkey kong rescued"],
    "kakariko village": ["kakariko village"],
    # DKC2 informal takeout stems (after dkc2_ strip)
    "jungle": ["klomp s romp", "klomps romp"],
    "ice": ["in a snow bound land", "snow bound"],
    "lava": ["hot head bop"],
    "haunted": ["haunted chase"],
    "brambles": ["stickerbrush symphony", "stickerbush symphony"],
    "wasp hive": ["flight of the zinger"],
    "swamp": ["bayou boogie"],
    "mine": ["mining melancholy"],
    "rambi rumble theme": ["run rambi run"],
    "rambi rumble": ["run rambi run"],
    "ship deck": ["jib jig"],
    "ship deck 2": ["lockjaw s saga", "lockjaws saga"],
    "ship hold": ["krook s march", "krooks march"],
    "rigging": ["snakey chantey"],
    "roller coaster": ["disco train"],
    "castle": ["crocodile cacophony", "stronghold showdown"],
    "cranky": ["cranky s conga", "crankys conga"],
    "swanky": ["swanky s swing", "swankys swing"],
    "wrinkly": ["school house harmony"],
    "klubba": ["klubba s reveille", "klubbas reveille"],
    "krool": ["k rool returns", "crocodile cacophony"],
    "big boss": ["boss bossanova"],
    "enchanted wood": ["forest interlude"],
    "island map": ["welcome to crocodile isle"],
    # Super Mario RPG leftovers / truncated takeout stems
    "fight against an armed boss": ["fight against an armed boss"],
    "fight against a somewhat st": ["fight against a somewhat stronger monster"],
    "fight against smithy who l": [
        "fight against smithy who likes transforming",
        "fight against smithy who likes",
    ],
    "seeing dreams through the": [
        "seeing dreams through the window of the stars",
        "seeing dreams through the window",
    ],
    "lets do the fluff": ["lets do the fluff fluff", "fluff fluff"],
    # Mega Man X leftovers
    "cast of characters roll": ["cast roll"],
    "credits roll": ["staff roll"],
    "epilogue screen": ["ending"],
    "maverick battle": ["boss 1", "boss 2", "boss"],
    "prologue stage": ["opening stage"],
    "reploid battle": ["zero"],
    # Chrono Trigger
    "frogs theme": ["kaerus theme", "kaeru", "frog"],
    "frog s theme": ["kaerus theme", "kaeru", "frog"],
    # Final Fantasy VI truncated / informal stems
    "hurry faster": ["hurry", "save them"],
    "staff roll": ["ending theme", "ending theme 1", "ending theme 2"],
    "don of the slums": ["slam shuffle", "johnny c bad"],
    "you can hear the cry of th": ["epitaph", "rest in peace"],
}

# Ambiguous short stems scoped to a library game (Stage N, Intro, Ending, …).
GAME_TITLE_ALIASES: dict[str, dict[str, list[str]]] = {
    "Super Metroid": {
        "intro": ["opening destruction of the space colony", "theme of super metroid"],
        "battle 1": ["mini boss confrontation"],
        "battle 2": ["big boss confrontation 2"],
        "brinstar 1": ["brinstar overgrown with vegetation"],
        "brinstar 2": ["brinstar red soil swampy"],
        "crateria surface": ["planet zebes arrival on crateria"],
        "maridia 1": ["maridia rocky underwater"],
        "maridia 2": ["maridia drifting sand underwater"],
        "norfair 2": ["norfair ancient ruins"],
    },
    "Contra 3 - The Alien Wars": {
        "stage 1": ["point of entry"],
        "stage 2": ["neo kobe steel factory", "neo kobe"],
        "stage 3": ["road warriors"],
        "stage 4": ["invasion"],
        "stage 5": ["tearing up the turnpike", "no mans land"],
        "stage 6": ["red falcons revenge", "red falcon"],
        "stage 6b second mini boss": ["ground zero", "final gauntlet part 1"],
        "stage 6c third mini boss": ["final gauntlet part 2"],
        "stage 6d the last battle": ["final gauntlet part 3"],
        "boss theme": ["ground zero"],
        "ending": ["mission accomplished", "cease fire"],
    },
}


def norm_title(s: str) -> str:
    s = s.lower()
    s = re.sub(r"\.(spc|mp3|flac|wav|ogg)$", "", s)
    s = re.sub(r"^[0-9]+[-_.\s]+", "", s)  # leading track no
    s = re.sub(r"\([^)]*\)", " ", s)
    s = re.sub(r"\[[^\]]*\]", " ", s)
    s = s.replace("'", "").replace("'", "")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def title_targets(stem: str, game: str | None = None) -> list[str]:
    raw = re.sub(r"\.spc$", "", stem, flags=re.I)
    # Strip common dump prefixes: "Final Fantasy III [Relm]" / "Final Fantasy VI [as1] [102_NARSHE]"
    raw = re.sub(
        r"^(final fantasy\s*(iii|iv|v|vi|4|5|6)|ff[456]|chrono trigger|mega ?man x\d*|rockman[^]]*|donkey kong[^]]*|super metroid[^]]*)\s*",
        "",
        raw,
        flags=re.I,
    )
    raw = re.sub(r"^\[as1\]\s*", "", raw, flags=re.I)
    # Takeout DKC names: "dkc2 jungle.spc" / "dkc2 big boss.spc"
    raw = re.sub(r"^dkc[123]\s+", "", raw, flags=re.I)
    # Modland-style: "contra iii the alien wars - point of entry"
    raw = re.sub(r"^contra\s*(iii|3|iii:)?\s*(the\s+alien\s+wars)?\s*-?\s*", "", raw, flags=re.I)
    raw = re.sub(r"^mega\s*man\s*x3?\s*-?\s*", "", raw, flags=re.I)
    # Underscored codes → words: 102_NARSHE → narshe
    code = re.sub(r"^\d+[_\-\s]+", "", raw)
    code = code.replace("_", " ")
    base = norm_title(raw)
    out = []
    for candidate in (base, norm_title(code)):
        if candidate and candidate not in out:
            out.append(candidate)
    for alias in TITLE_ALIASES.get(base, []):
        n = norm_title(alias)
        if n and n not in out:
            out.append(n)
    if game:
        for alias in GAME_TITLE_ALIASES.get(game, {}).get(base, []):
            n = norm_title(alias)
            if n and n not in out:
                out.append(n)
    return out


def spc_embedded_song(spc: Path) -> str:
    """Read ID666/GME song tag via spc_render --info."""
    try:
        proc = subprocess.run(
            [str(SPC_RENDER), "--info", str(spc)],
            capture_output=True, text=True, check=False, timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired):
        return ""
    for line in (proc.stdout or "").splitlines():
        if line.startswith("song="):
            return line[5:].strip()
    return ""


def load_state() -> dict:
    if STATE.is_file():
        return json.loads(STATE.read_text())
    return {"done": {}, "failed": {}}


def save_state(st: dict) -> None:
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(st, indent=2, sort_keys=True) + "\n")


def extract_rsn() -> int:
    """Extract .rsn/.rar SPC packs into PACKS/<stem>/."""
    PACKS.mkdir(parents=True, exist_ok=True)
    n = 0
    for path in list(DOWNLOADS.rglob("*.rsn")) + list(DOWNLOADS.rglob("*.RSN")):
        dest = PACKS / path.stem
        if dest.is_dir() and any(dest.rglob("*.spc")):
            log(f"skip extract (exists): {dest.name}")
            continue
        dest.mkdir(parents=True, exist_ok=True)
        log(f"extract {path} → {dest}")
        # RSN is RAR; unrar x
        proc = subprocess.run(
            [UNRAR, "x", "-o+", str(path), str(dest) + "/"],
            capture_output=True, text=True, check=False,
        )
        if proc.returncode != 0:
            log(f"  unrar failed: {(proc.stderr or proc.stdout)[-300:]}")
            continue
        n += 1
        log(f"  spcs={len(list(dest.rglob('*.spc')))}")
    return n


def discover_spc_roots() -> dict[str, list[Path]]:
    """Map library game name → list of SPC files."""
    roots: list[Path] = []
    incomplete = MUSIC / "slskd-incomplete"
    if DOWNLOADS.is_dir():
        roots.append(DOWNLOADS)
    if PACKS.is_dir():
        roots.append(PACKS)
    if incomplete.is_dir():
        roots.append(incomplete)
    by_game: dict[str, list[Path]] = {g: [] for g, _ in GAME_MAP}
    for root in roots:
        for spc in list(root.rglob("*.spc")) + list(root.rglob("*.SPC")):
            try:
                if spc.stat().st_size < 100:
                    continue  # incomplete Soulseek placeholders
            except OSError:
                continue
            blob = str(spc).lower()
            for game, keys in GAME_MAP:
                # Avoid DKC1 matching DKC2/3 paths
                if game.startswith("Donkey Kong Country 1"):
                    if re.search(r"country\s*2|country\s*3|dkc2|dkc3|diddy|dixie", blob):
                        continue
                if game == "Mega Man X":
                    if re.search(r"mega man x[23]|rockman x[23]|megaman x[23]", blob):
                        continue
                if game == "Final Fantasy V" and re.search(r"final fantasy vi|ff6|ffvi", blob):
                    continue
                if game == "Final Fantasy IV" and re.search(r"final fantasy v[^i]|ff5|ffv\b", blob):
                    continue
                if any(k in blob for k in keys):
                    by_game[game].append(spc)
                    break
    return by_game


def library_game_dirs(game: str) -> list[Path]:
    """Resolve library folder(s) for a catalog game name (punctuation may differ)."""
    exact = LIBRARY / game
    cands: list[Path] = []
    if exact.is_dir():
        cands.append(exact)
    else:
        key = norm_title(game)
        for p in LIBRARY.iterdir() if LIBRARY.is_dir() else []:
            if p.is_dir() and norm_title(p.name) == key:
                cands.append(p)
    return cands


def library_tracks(game: str) -> list[Path]:
    """Find rendered rip files under the game folder or the composer/album folder."""
    audio = {".mp3", ".flac", ".ogg", ".m4a", ".wav"}
    found: list[Path] = []
    seen: set[Path] = set()

    def add_dir(folder: Path) -> None:
        if not folder.is_dir():
            return
        for p in sorted(folder.iterdir()):
            if p.suffix.lower() in audio and p.is_file() and p not in seen:
                seen.add(p)
                found.append(p)

    for base in library_game_dirs(game):
        add_dir(base / "Video Game OST")
        add_dir(base / vgm_identity.album_for(game))
        add_dir(base)
    artist = vgm_identity.artist_for(game)
    album = vgm_identity.album_for(game)
    if artist and artist != game:
        add_dir(LIBRARY / artist / album)
    return found


def _tokens(s: str) -> set[str]:
    stop = {"the", "a", "of", "and", "to", "in", "theme", "song", "music", "stage"}
    return {t for t in s.split() if len(t) > 1 and t not in stop}


def spc_candidate_titles(spc: Path, cache: dict[Path, list[str]], game: str | None = None) -> list[str]:
    if spc in cache:
        return cache[spc]
    cands = [norm_title(t) for t in title_targets(spc.stem, game) if norm_title(t)]
    embedded = spc_embedded_song(spc)
    if embedded:
        n = norm_title(embedded)
        # Strip leading track numbers in tags: "1.16 - The Phantom Train"
        n2 = norm_title(re.sub(r"^\d+(\.\d+)?\s*-?\s*", "", embedded))
        for x in (n, n2):
            if x and x not in cands:
                cands.append(x)
    cache[spc] = cands
    return cands


def best_spc_match(
    lib: Path, spcs: list[Path], cache: dict[Path, list[str]], game: str | None = None
) -> tuple[Path | None, float]:
    targets = title_targets(lib.stem, game)
    best: Path | None = None
    best_key = (-1.0, 1, 9999)  # score, variant_penalty, name_len
    for spc in spcs:
        cands = spc_candidate_titles(spc, cache, game)
        if not cands:
            continue
        score = 0.0
        for cand in cands:
            for target in targets:
                if not target:
                    continue
                if cand == target:
                    score = max(score, 1.0)
                    continue
                s = SequenceMatcher(None, target, cand).ratio()
                if target in cand or cand in target:
                    s = max(s, 0.92)
                ta, tb = _tokens(target), _tokens(cand)
                if ta and tb:
                    inter = ta & tb
                    if not inter:
                        s = min(s, 0.55)
                    else:
                        # Prefer shared distinctive tokens (Jaccard) so
                        # "armed boss" does not steal "somewhat stronger".
                        jacc = len(inter) / len(ta | tb)
                        if jacc < 0.35 and s < 0.95:
                            s = min(s, 0.68)
                        s = max(s, min(0.99, 0.55 + 0.5 * jacc))
                score = max(score, s)
        variant = 1 if re.search(
            r"\((slow|fast|storm|variation|unused|beta|early)\)|_slow|_fast",
            spc.stem,
            re.I,
        ) else 0
        key = (score, -variant, -len(cands[0]))
        if key > best_key:
            best_key = key
            best = spc
    return best, float(best_key[0]) if best else 0.0


def tip_meta_for_path(rel_path: str) -> Path | None:
    """Find clevos-vgm meta whose path field matches library relative path."""
    needle = rel_path.replace("\\", "/")
    needle_flac = str(Path(needle).with_suffix(".flac"))
    needle_mp3 = str(Path(needle).with_suffix(".mp3"))
    data = VGM_REPO / "data"
    if not data.is_dir():
        return None
    for meta in data.glob("*/meta.yaml"):
        try:
            text = meta.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        m = re.search(r'(?m)^path:\s*["\']?([^"\'\n]+)["\']?\s*$', text)
        if not m:
            continue
        p = m.group(1).replace("\\", "/")
        if p in {needle, needle_flac, needle_mp3}:
            return meta
    return None


def update_meta_path(meta: Path, new_rel: str, *, sha: str | None = None) -> None:
    text = meta.read_text(encoding="utf-8")
    text2 = re.sub(r'(?m)^path:\s*.*$', f'path: "{new_rel}"', text, count=1)
    if sha:
        if re.search(r"(?m)^content_sha256:\s*", text2):
            text2 = re.sub(
                r"(?m)^content_sha256:\s*.*$", f'content_sha256: "{sha}"', text2, count=1
            )
        else:
            text2 = text2.rstrip() + f'\ncontent_sha256: "{sha}"\n'
    if "spc_render:" not in text2:
        text2 = text2.rstrip() + (
            "\nspc_render:\n"
            "  loops: 1\n"
            "  fade_ms: 8000\n"
            "  tuning: 432\n"
            "  source_a4: 440\n"
        )
    meta.write_text(text2, encoding="utf-8")


def sha256_file(path: Path) -> str:
    import hashlib
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


@dataclass
class Job:
    game: str
    lib: Path
    spc: Path
    score: float


def render_one(job: Job, *, dry: bool, keep_wav: bool) -> dict:
    rel_mp3 = str(job.lib.relative_to(MUSIC))
    out_flac = job.lib.with_suffix(".flac")
    rel_flac = str(out_flac.relative_to(MUSIC))
    work = Path(tempfile.mkdtemp(prefix="spc-rerender-"))
    try:
        wav = work / "render.wav"
        a432 = work / "a432.wav"
        cmd = [
            str(SPC_RENDER),
            "--loops", str(LOOPS),
            "--fade-ms", str(FADE_MS),
            "--rate", str(RATE),
            str(job.spc),
            str(wav),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not wav.is_file():
            return {
                "ok": False,
                "game": job.game,
                "lib": str(job.lib),
                "spc": str(job.spc),
                "error": (proc.stderr or proc.stdout or "render failed")[-500:],
            }
        # Force 432 assuming source A4=440 (stereo-safe).
        af = f"asetrate={RATE}*432/440,aresample={RATE}"
        proc2 = subprocess.run(
            [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav), "-af", af, str(a432)],
            capture_output=True, text=True, check=False,
        )
        if proc2.returncode != 0 or not a432.is_file():
            return {"ok": False, "lib": str(job.lib), "error": f"432 retune: {proc2.stderr[-300:]}"}
        if dry:
            return {
                "ok": True, "dry": True, "game": job.game,
                "lib": str(job.lib), "spc": str(job.spc), "score": job.score,
                "render_log": (proc.stderr or "")[-200:],
            }
        # Encode FLAC
        proc3 = subprocess.run(
            [
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(a432),
                "-c:a", "flac",
                "-metadata", f"artist={vgm_identity.artist_for(job.game)}",
                "-metadata", f"album={vgm_identity.album_for(job.game)}",
                "-metadata", f"title={job.lib.stem}",
                "-metadata", "comment=spc_render loops=1 fade_ms=8000 a4=432 (from 440)",
                str(out_flac),
            ],
            capture_output=True, text=True, check=False,
        )
        if proc3.returncode != 0 or not out_flac.is_file():
            return {"ok": False, "lib": str(job.lib), "error": f"flac: {proc3.stderr[-300:]}"}
        sha = sha256_file(out_flac)
        # Remove old lossy file if different path
        if job.lib.resolve() != out_flac.resolve() and job.lib.is_file():
            job.lib.unlink()
        meta = tip_meta_for_path(rel_mp3) or tip_meta_for_path(rel_flac)
        if meta and meta.is_file():
            update_meta_path(meta, rel_flac, sha=sha)
        if keep_wav:
            dest = RENDERS / job.game
            dest.mkdir(parents=True, exist_ok=True)
            shutil.copy2(a432, dest / (job.lib.stem + ".a432.wav"))
        return {
            "ok": True,
            "game": job.game,
            "lib": str(out_flac),
            "spc": str(job.spc),
            "score": job.score,
            "sha256": sha,
            "meta": str(meta) if meta else None,
            "render_log": (proc.stderr or "").strip().splitlines()[-1] if proc.stderr else "",
        }
    finally:
        shutil.rmtree(work, ignore_errors=True)


def state_key(path: Path) -> str:
    """Stable id across .mp3 → .flac replacement."""
    try:
        rel = path.resolve().relative_to(MUSIC.resolve())
    except Exception:
        rel = path
    return str(Path(rel).with_suffix("")).replace("\\", "/")


def plan_jobs(game_filter: str | None, min_score: float, st: dict, *, force: bool) -> list[Job]:
    by = discover_spc_roots()
    jobs: list[Job] = []
    done = st.get("done", {})
    for game, spcs in by.items():
        if game_filter and game_filter.lower() not in game.lower():
            continue
        if not spcs:
            continue
        libs = library_tracks(game)
        if not libs:
            log(f"{game}: no library tracks")
            continue
        used: set[Path] = set()
        matched = 0
        cache: dict[Path, list[str]] = {}
        for lib in libs:
            if not force and state_key(lib) in done:
                continue
            spc, score = best_spc_match(lib, [s for s in spcs if s not in used], cache, game)
            if not spc or score < min_score:
                log(f"  no match ({score:.2f}): {game} / {lib.name}")
                continue
            used.add(spc)
            jobs.append(Job(game=game, lib=lib, spc=spc, score=score))
            matched += 1
        log(f"{game}: queued {matched}/{len(libs)} (spcs={len(spcs)})")
    return jobs


def status() -> None:
    by = discover_spc_roots()
    print("SPC inventory:")
    for game, spcs in by.items():
        libs = library_tracks(game)
        print(f"  {game}: spcs={len(spcs)} library={len(libs)}")
    st = load_state()
    print(f"state done={len(st.get('done', {}))} failed={len(st.get('failed', {}))}")
    rsn = list(DOWNLOADS.rglob("*.rsn"))
    print(f"rsn packs waiting: {len(rsn)}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--extract-rsn", action="store_true")
    ap.add_argument("--all", action="store_true", help="render all matched games")
    ap.add_argument("--game", help="substring filter on library game name")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--min-score", type=float, default=0.72)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--keep-wav", action="store_true")
    ap.add_argument("--force", action="store_true", help="re-render even if already in state")
    args = ap.parse_args()

    if not SPC_RENDER.is_file():
        sys.exit(f"spc_render missing: {SPC_RENDER}")

    if args.status:
        status()
        return 0
    if args.extract_rsn:
        log(f"extracted {extract_rsn()} rsn packs")
        return 0
    if not (args.all or args.game):
        ap.print_help()
        return 2

    if any(DOWNLOADS.rglob("*.rsn")):
        extract_rsn()

    st = load_state()
    # Migrate legacy absolute-path keys → extensionless relative keys.
    migrated = {}
    for k, v in list(st.get("done", {}).items()):
        nk = state_key(Path(v.get("out") or k))
        migrated[nk] = v
    st["done"] = migrated

    jobs = plan_jobs(args.game, args.min_score, st, force=args.force)
    if args.limit:
        jobs = jobs[: args.limit]
    log(f"jobs={len(jobs)} dry={args.dry_run}")
    if not jobs:
        return 0

    ok = fail = 0
    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futs = {
            pool.submit(render_one, j, dry=args.dry_run, keep_wav=args.keep_wav): j
            for j in jobs
        }
        for fut in as_completed(futs):
            j = futs[fut]
            try:
                res = fut.result()
            except Exception as e:
                res = {"ok": False, "lib": str(j.lib), "error": str(e)}
            sk = state_key(j.lib)
            if res.get("ok"):
                ok += 1
                if not args.dry_run:
                    st.setdefault("done", {})[sk] = {
                        "out": res.get("lib"),
                        "spc": res.get("spc"),
                        "score": res.get("score"),
                        "sha256": res.get("sha256"),
                        "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                    }
                    st.get("failed", {}).pop(sk, None)
                log(f"OK {j.game}: {j.lib.name} ← {Path(res.get('spc','')).name} ({res.get('score',0):.2f}) {res.get('render_log','')}")
            else:
                fail += 1
                st.setdefault("failed", {})[sk] = res.get("error", "fail")
                log(f"FAIL {j.game}: {j.lib.name}: {res.get('error')}")
            if not args.dry_run:
                save_state(st)
    log(f"done ok={ok} fail={fail}")
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
