#!/usr/bin/env python3
"""Ambient scan of game music that has no ambient flag yet. Reads local copies only, writes no audio file.

scan.py COLLECTION...   chip | vgm | ocremix | ocrpace | vgmix
Run build.sh once first. Appends one line per song to <collection>.jsonl in STATE; stop and rerun any time, finished songs are skipped.
Same measurements as analyze-audio.py / analyze_nsf_ambient.py / measure_pace.py. The AudioSet classifier can
only add evidence against a song, so outside ocremix it runs only on songs the signal alone calls fit.
"""

import argparse, collections, ctypes, fcntl, json, os, subprocess, sys, tempfile, time, zipfile

for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[k] = "1"
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
STATE = Path.home() / ".local/share/clevos/music/game-ambient"  # results, kept between runs
BIN = Path.home() / ".cache/clevos-game-ambient"  # made by build.sh
RELAY = Path.home() / "dev/relay"
HD = Path("/media/ari/HD")
sys.path.insert(0, str(HERE.parent))
import audio_features as af

CAP_S, MIN_S = 150, 20  # chip tunes loop forever; same cap and minimum as the NSF run
CHIP_EXT = {"vgm", "vgz", "gbs", "hes", "kss", "ay", "nsf", "nsfe", "spc"}
S = None


def fast_median():
    """Drop-in for the 31-wide median filters in librosa's hpss: identical numbers, about 5x faster."""
    import librosa.decompose as d

    lib = ctypes.CDLL(str(BIN / "fastmed.so"))
    p = np.ctypeslib.ndpointer(np.float32, flags="C")
    for f in (lib.med_time, lib.med_freq):
        f.argtypes = [p, ctypes.c_long, ctypes.c_long, p]
    slow = d.median_filter

    def med(x, size, mode="reflect", **k):
        if x.ndim != 2 or x.dtype != np.float32 or list(size) not in ([1, 31], [31, 1]) or mode != "reflect":
            return slow(x, size=size, mode=mode, **k)
        x = np.ascontiguousarray(x)
        o = np.empty_like(x)
        (lib.med_time if size[1] == 31 else lib.med_freq)(x, *x.shape, o)
        return o

    d.median_filter = med


def init():
    global S
    os.nice(15)
    fast_median()
    S = af.AstScorer.load(1)


def jl(p):
    return [json.loads(l) for l in open(p, encoding="utf-8") if l.strip()] if Path(p).is_file() else []


def run(cmd, **k):
    return subprocess.run(cmd, check=True, capture_output=True, timeout=300, **k)


def render(it, tmp):
    """A WAV of one chip song, at most CAP_S long."""
    src, wav = it["src"], str(Path(tmp) / "t.wav")
    if it.get("member"):
        src = str(Path(tmp) / ("m." + it["member"].rsplit(".", 1)[1].lower()))
        Path(src).write_bytes(zipfile.ZipFile(it["src"]).read(it["member"]))
    if it["format"] == "SID":
        raw = subprocess.Popen(
            [
                "gst-launch-1.0",
                "-q",
                "filesrc",
                f"location={src}",
                "!",
                "siddec",
                f"tune={it['subsong'] + 1}",
                "!",
                "audioconvert",
                "!",
                "audio/x-raw,format=S16LE,rate=44100,channels=1",
                "!",
                "fdsink",
                "fd=1",
            ],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        try:
            y = np.frombuffer(raw.stdout.read(CAP_S * 44100 * 2), np.int16)
        finally:
            raw.kill()
            raw.wait()
        # siddec never ends a tune, so cut the silence after it as Game Music Emu does.
        n = 4410
        lev = (
            np.array([np.abs(b.astype(float) - b.mean()).max() for b in y[: y.size // n * n].reshape(-1, n)])
            if y.size >= n
            else np.zeros(0)
        )
        loud = np.flatnonzero(lev > 33)
        y = y[: (loud[-1] + 10) * n] if loud.size else y[:0]
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", "44100", "-ac", "1", "-i", "-", wav],
            input=y.tobytes(),
            check=True,
            timeout=300,
        )
    elif it["format"] == "VGM":
        # The player's own core: the system library's FM emulator is 20x slower and is not what people hear.
        run([str(BIN / "render"), src, "0", str(CAP_S), wav])
    else:
        run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-nostdin",
                *(["-track_index", str(it["subsong"])] if not it.get("member") else []),
                "-i",
                src,
                "-t",
                str(CAP_S),
                wav,
            ]
        )
    return Path(wav)


def analyze(it):
    if it["collection"] == "ocrpace":  # scored before the pace rule existed: only the pace is missing
        pace = af.soft_features(Path(it["src"]))
        a = af.pace_stats(pace.pop("audio_notes"), pace["heard_s"])
        return {"id": it["id"], "path": it["path"], "_pace": {**a, **pace}, "words": {"ambient_fit": "fit"}}
    t0 = time.monotonic()
    full = it["collection"] == "ocremix" or it["collection"] == "vgm"
    with tempfile.TemporaryDirectory(prefix="amb-", dir="/dev/shm") as tmp:
        p = render(it, tmp) if it["collection"] == "chip" else Path(it["src"])
        dur = af.probe_duration(p)
        stride = af.chunk_stride(dur)
        blocks, chunks = [], []
        for i, y in enumerate(af.iter_blocks(p)):
            f = af.block_features(y)
            if f is None:
                continue
            blocks.append(f)
            if i % stride == 0:
                chunks.append(np.array(y[: af.CHUNK_S * af.SR]))
        if not blocks:
            return {**it, "failed": "silent" if dur >= 2 else "under 2 seconds", "duration_s": round(dur, 1)}
        stats = af.aggregate_blocks(blocks)
        words = af.derive_words(stats, {"chunks": 0})
        maybe = words["ambient_fit"] == "fit" and dur >= MIN_S
        pace = None
        if maybe:
            pace = af.soft_features(p)
            a = af.pace_stats(pace.pop("audio_notes"), pace["heard_s"])
            pace = {**a, **pace}
        # VGMix flags are used for its ambient list only, so a song the pace rule already drops needs no classifier.
        ast = {"chunks": 0}
        if full or (
            maybe and (it["collection"] != "vgmix" or af.soft_ambient(pace, stats["perc_ratio_p50"], it["title"])[0])
        ):
            ast = af.aggregate_ast(S.score(chunks), S.group_idx, S.labels)
            words = af.derive_words(stats, ast)
        else:
            for k in ("vocals", "casual_fit", "casual_confidence", "casual_reason"):
                words.pop(k, None)
        loud = af.measure_loudness(p) or {}
    r = {
        k: it[k]
        for k in ("id", "path", "size", "mtime", "chip_id", "track_index", "subsong", "member", "format")
        if it.get(k) is not None
    }
    if it["collection"] == "chip":
        r["render_cap_s"] = CAP_S
    r.update(
        v=af.SIGNAL_VERSION,
        signal_v=af.SIGNAL_VERSION,
        words_v=af.WORDS_VERSION,
        loudness_v=af.LOUDNESS_VERSION if loud.get("lufs_i") is not None else None,
        analyzed_at=datetime.now().isoformat(timespec="seconds"),
        duration_s=round(dur, 1),
        stats=stats,
        ast=ast,
        words=words,
        **loud,
    )
    if pace:
        r["_pace"] = pace
    r["_s"] = round(time.monotonic() - t0, 1)
    return r


def st(p):
    s = os.stat(p)
    return {"size": s.st_size, "mtime": int(s.st_mtime)}


def chip_items():
    rows = collections.defaultdict(list)
    feats = {r["id"] for r in jl(RELAY / "clevos-chip/catalog/audio-features.jsonl")}
    for r in jl(RELAY / "clevos-chip/catalog/browse.jsonl"):
        if r.get("id"):
            rows[r["path"]].append(r)
    for path, rs in rows.items():
        src = HD / "ChiptuneArchives" / path.removeprefix("files/music/chiptunes/archives/")
        rs.sort(key=lambda r: int(r["track_index"]))
        if rs[0]["format"] == "SPC":
            continue
        names = (
            [i.filename for i in zipfile.ZipFile(src).infolist() if i.filename.rsplit(".", 1)[-1].lower() in CHIP_EXT]
            if src.suffix == ".zip"
            else []
        )
        for n, r in enumerate(rs):
            if r["id"] in feats:
                continue
            it = {
                "collection": "chip",
                "id": r["id"],
                "title": r["title"],
                "format": r["format"],
                "path": path,
                "src": str(src),
                "chip_id": str(r["chip_id"]),
                "track_index": int(r["track_index"]),
                **st(src),
            }
            # Zip members are in chip-page order: every catalog title matches its member this way.
            if src.suffix == ".zip":
                if int(r["track_index"]) > len(names):
                    it["unreadable"] = "no file in the pack that a player can open"
                else:
                    it["member"] = names[int(r["track_index"]) - 1]
            else:
                it["subsong"] = int(r["url"].rsplit("#track=", 1)[1])
            yield it


def file_items(coll):
    if coll == "vgm":
        have = {r["id"] for r in jl(RELAY / "clevos-vgm/catalog/audio-features.jsonl")}
        rows = [
            (r["id"], r["title"], r["path"], HD / r["path"])
            for r in jl(RELAY / "clevos-vgm/catalog/browse.jsonl")
            if r.get("availability") == "local"
        ]
    elif coll == "ocrpace":
        have = set()
        rows = [
            (r["id"], "", r["path"], HD / "OCRemix" / os.path.basename(r["path"]))
            for r in jl(RELAY / "clevos-ocremix/catalog/audio-features.jsonl")
            if r["words"]["ambient_fit"] == "fit" and r["duration_s"] >= MIN_S
        ]
    elif coll == "ocremix":
        have = {r["path"] for r in jl(RELAY / "clevos-ocremix/catalog/audio-features.jsonl")}
        rows = [
            (r["id"], r["title"], r["path"], HD / "OCRemix" / os.path.basename(r["path"]))
            for r in jl(RELAY / "clevos-ocremix/catalog/browse.jsonl")
            if r.get("path")
        ]
    else:
        have, rows = set(), []
        for m in sorted((RELAY / "clevos-vgmix/data").glob("*/meta.yaml")):
            f = dict(
                (k.strip(), v.strip().strip('"'))
                for k, _, v in (l.partition(":") for l in m.read_text(encoding="utf-8").splitlines())
            )
            if f.get("path"):
                rows.append((m.parent.name, f.get("title") or "", f["path"], HD / "Music/VGMixArchive" / f["path"]))
    seen = set()
    for i, title, path, src in rows:
        if path in seen or i in have or path in have:
            continue
        seen.add(path)
        yield {
            "collection": coll,
            "id": i,
            "title": title,
            "path": path,
            "src": str(src),
            **(st(src) if src.is_file() else {"unreadable": "no local file"}),
        }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("collections", nargs="+")
    ap.add_argument("--workers", type=int, default=5)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--format")
    a = ap.parse_args()
    STATE.mkdir(parents=True, exist_ok=True)
    lock = open(STATE / "lock", "w")
    fcntl.flock(lock, fcntl.LOCK_EX)
    log = lambda m: print(f"{datetime.now():%H:%M:%S} {m}", flush=True)
    todo = []
    for c in a.collections:
        done = {r["id"] for r in jl(STATE / f"{c}.jsonl")}
        items = [
            i
            for i in (chip_items() if c == "chip" else file_items(c))
            if i["id"] not in done and (not a.format or i.get("format") == a.format)
        ]
        log(f"{c}: {len(done)} done, {len(items)} to do")
        todo += items[:: max(1, len(items) // a.limit)][: a.limit] if a.limit else items
    out = {c: open(STATE / f"{c}.jsonl", "a", encoding="utf-8") for c in a.collections}
    t0 = time.monotonic()
    n = 0

    def put(c, r):
        out[c].write(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n")
        out[c].flush()

    with ProcessPoolExecutor(a.workers, initializer=init) as ex:
        futs = {}
        for i in todo:
            if i.get("unreadable"):
                put(i["collection"], {"id": i["id"], "path": i["path"], "failed": i["unreadable"]})
                n += 1
            else:
                futs[ex.submit(analyze, i)] = i
        for f in as_completed(futs):
            i = futs[f]
            n += 1
            try:
                r = f.result()
            except Exception as e:
                err = getattr(e, "stderr", b"") or b""
                r = {
                    "id": i["id"],
                    "path": i["path"],
                    "failed": f"error: {e} {err.decode(errors='replace')[-200:]}".strip(),
                }
            if r.get("failed"):
                r = {k: r[k] for k in ("id", "path", "failed", "duration_s", "format") if k in r}
            put(i["collection"], r)
            if n % 20 == 0 or a.limit:
                log(
                    f"{n}/{len(todo)} eta {(time.monotonic() - t0) / n * (len(todo) - n) / 60:.0f}m {i['collection']} {r.get('_s', '')}s {r.get('failed') or r['words']['ambient_fit']} {i['title'][:50]} [{(r.get('words') or {}).get('reason', '')}]"
                )
    log("DONE")


if __name__ == "__main__":
    main()
