#!/usr/bin/env python3
"""Analyze every local library track: ambient/casual words, 432 Hz tuning, loudness gain.

Results go to clevos-music catalog/audio-features.jsonl (keyed by catalog id). New files are
queued by ingest and the downloaders (`--pending`, no idle gate). The timer walks pending, then
never-analyzed, then version/file changes, then tracks missing loudness or tuning, then the
oldest analysis so the library is revisited. Words and loudness_gain_db are refreshed from
stored stats when WORDS_VERSION / LOUDNESS_VERSION change, without decoding again.

  analyze-audio.py --batch --budget 50m --gate   timer: idle or 01-07, then browse + schedule M3Us
  analyze-audio.py --pending --budget 15m        drain ids added since the last ingest/download
  analyze-audio.py --rederive                     recompute words + loudness gains from stored stats
  analyze-audio.py --write-tags                   also write CT_* tags into the audio files

Runs in ~/.local/share/clevos/music/audio-venv (librosa, transformers, torch CPU, mutagen).
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import analyze_queue as aq  # noqa: E402
import audio_features as af  # noqa: E402

HD = Path("/media/ari/HD")
OCREMIX = HD / "OCRemix"
REPO = Path("/home/ari/dev/relay/clevos-music")
VGM_REPO = Path("/home/ari/dev/relay/clevos-vgm")
BROWSE = REPO / "catalog/browse.jsonl"
FEATURES = REPO / "catalog/audio-features.jsonl"
FEATURES_VGM = VGM_REPO / "catalog/audio-features.jsonl"
# Mirror/OCR runs write here so they can proceed without contending with the main library lock.
FEATURES_MIRROR = REPO / "catalog/audio-features-ocremix.jsonl"
REPORT = REPO / "logs/ambient-review.tsv"
CASUAL_REPORT = REPO / "logs/casual-review.tsv"
STATE = Path.home() / ".local/state/clevos"
LOCK = STATE / "analyze-audio.lock"
LOCK_MIRROR = STATE / "analyze-audio-mirror.lock"
COMPONENTS = Path("/home/ari/dev/clevertree-components")
TUNING_SIDECAR = REPO / "catalog/tuning-features.jsonl"
TUNING_SIDECAR_VGM = VGM_REPO / "catalog/tuning-features.jsonl"
AMBIENT = {"Ambient guitar textures, relaxing, meditative, inspiring.", "Ambient"}
SAVE_EVERY = 10


def log(msg: str) -> None:
    print(f"{datetime.now():%H:%M:%S} {msg}", flush=True)


def parse_budget(text: str) -> float:
    text = text.strip().lower()
    mult = {"s": 1, "m": 60, "h": 3600}.get(text[-1:], None)
    return float(text[:-1]) * mult if mult else float(text) * 60


def load_rows() -> list[dict]:
    rows = []
    with BROWSE.open(encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                row = json.loads(line)
                if row.get("_meta") or not row.get("path"):
                    continue
                if row.get("availability") == "local" or (row.get("availability") == "mirror" and row.get("url")):
                    rows.append(row)
    return rows


def _load_features_file(path: Path, out: dict[str, dict]) -> None:
    if not path.is_file():
        return
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                rec = json.loads(line)
                out[rec["id"]] = rec


def load_features() -> dict[str, dict]:
    out: dict[str, dict] = {}
    _load_features_file(FEATURES, out)
    # VGM tip features (storage-key ids) after the clevos-vgm cutover.
    if FEATURES != FEATURES_MIRROR:
        _load_features_file(FEATURES_VGM, out)
    return out


def _feature_tip_path(track_id: str) -> Path:
    if (VGM_REPO / "data" / track_id / "meta.yaml").is_file():
        return FEATURES_VGM
    return FEATURES


def save_features(recs: dict[str, dict]) -> None:
    # Partition by tip so VGM analyses do not re-pollute the main features file.
    by_path: dict[Path, dict[str, dict]] = {FEATURES: {}, FEATURES_VGM: {}}
    if FEATURES == FEATURES_MIRROR:
        by_path = {FEATURES: dict(recs)}
    else:
        for key, rec in recs.items():
            by_path[_feature_tip_path(key)][key] = rec
        # Preserve any existing OCR-sidecar-only path when not partitioning.
    for path, subset in by_path.items():
        if FEATURES == FEATURES_MIRROR and path != FEATURES:
            continue
        if path == FEATURES_VGM and not subset and not path.is_file():
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".jsonl.tmp")
        with tmp.open("w", encoding="utf-8") as fh:
            for key in sorted(subset):
                fh.write(json.dumps(subset[key], ensure_ascii=False, sort_keys=True) + "\n")
        tmp.replace(path)


def order(rows: list[dict], recs: dict[str, dict], pending_ids: list[str], playlists: list[str] | None) -> list[dict]:
    """Pending, never analyzed, stale signal, missing loudness/tuning, then oldest analyzed_at."""
    pending = set(pending_ids)
    if playlists:
        rows = [r for r in rows if set(r.get("playlists") or []) & set(playlists)]

    def key(row: dict):
        rec = recs.get(row["id"])
        changed = False
        if rec and row.get("availability") != "mirror":
            try:
                st = (HD / row["path"]).stat()
            except OSError:
                st = None
            if st is not None:
                changed = rec.get("size") != st.st_size or rec.get("mtime") != int(st.st_mtime) or rec.get("path") != row["path"]
        tier = aq.work_tier(rec, pending=row["id"] in pending, changed=changed, signal_v=af.SIGNAL_VERSION)
        analyzed = (rec or {}).get("analyzed_at") or ""
        return (tier, analyzed, row.get("duration_ms") or 0, row["id"])

    return sorted(rows, key=key)


def mirror_source(row: dict) -> Path | str | None:
    """Local OC ReMix copy when present, else the first public mirror that answers."""
    local = OCREMIX / Path(row["path"]).name
    if local.is_file():
        return local
    for url in row.get("mirror_urls") or [row["url"]]:
        if af.probe_duration(url) > 0:
            return url
    return None


def signal_stale(row: dict, rec: dict | None, st: os.stat_result | None) -> bool:
    if rec is None:
        return True
    if rec.get("signal_v", rec.get("v")) != af.SIGNAL_VERSION:
        return True
    if rec.get("lufs_i") is None or not rec.get("tuning_class"):
        return True
    if st is None:
        return rec.get("path") != row["path"]
    return rec.get("size") != st.st_size or rec.get("mtime") != int(st.st_mtime) or rec.get("path") != row["path"]


def tuning_bin() -> Path | None:
    for p in (COMPONENTS / "target/release/ct-music-tuning", COMPONENTS / "target/debug/ct-music-tuning"):
        if p.is_file():
            return p
    return None


def analyze_tuning(path: Path | str, track_id: str) -> dict:
    """ct-music-tuning stdout → tuning_* fields. Empty when the binary is missing or the file fails."""
    bin_path = tuning_bin()
    if bin_path is None:
        return {}
    sidecar = TUNING_SIDECAR_VGM if _feature_tip_path(track_id) == FEATURES_VGM else TUNING_SIDECAR
    sidecar.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run(
        [str(bin_path), "analyze", str(path), "--id", track_id, "--sidecar", str(sidecar)],
        capture_output=True, text=True, check=False,
    )
    line = next((ln for ln in (proc.stdout or "").splitlines() if ln.startswith(track_id + "\t")), "")
    if not line:
        return {}
    # id, path, A4=.., class=.., conf=.., poor=..
    parts = line.split("\t")
    out: dict = {}
    for part in parts:
        if part.startswith("A4="):
            try:
                out["tuning_a4"] = round(float(part[3:]), 2)
            except ValueError:
                pass
        elif part.startswith("class="):
            out["tuning_class"] = part[6:]
        elif part.startswith("conf="):
            try:
                out["tuning_conf"] = round(float(part[5:]), 3)
            except ValueError:
                pass
        elif part.startswith("poor="):
            out["tuning_poor"] = part[5:].lower() == "true"
    return out


def write_report(rows: list[dict], recs: dict[str, dict]) -> tuple[dict, dict]:
    totals: dict[str, int] = {}
    amb: dict[str, int] = {}
    lines = []
    for row in rows:
        rec = recs.get(row["id"])
        if not rec:
            continue
        words = rec["words"]
        totals[words["ambient_fit"]] = totals.get(words["ambient_fit"], 0) + 1
        if not set(row.get("playlists") or []) & AMBIENT:
            continue
        amb[words["ambient_fit"]] = amb.get(words["ambient_fit"], 0) + 1
        if words["ambient_fit"] == "fit":
            continue
        st, ast = rec["stats"], rec["ast"]
        lines.append((
            words["ambient_fit"] != "unfit", -af.misfit_score(rec),
            "\t".join([
                words["ambient_fit"], words["reason"], words["beat"], words["bass"], words["vocals"],
                words["energy"], f"{st.get('tempo', 0):.0f}", f"{st.get('steady_frac', 0):.2f}",
                f"{af._frac(ast, 'drums'):.2f}", f"{af._frac(ast, 'vocals'):.2f}",
                f"{af._frac(ast, 'speech'):.2f}", f"{st.get('loud_db_p50', 0):.1f}",
                row.get("artist") or "", row.get("title") or "", row["id"], row["path"],
            ]),
        ))
    lines.sort(key=lambda t: (t[0], t[1]))
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    header = ("ambient_fit\treason\tbeat\tbass\tvocals\tenergy\ttempo\tsteady_frac\tdrums_frac"
              "\tvocals_frac\tspeech_frac\tloud_db\tartist\ttitle\tid\tpath")
    REPORT.write_text(header + "\n" + "".join(t[2] + "\n" for t in lines), encoding="utf-8")
    write_casual_report(rows, recs)
    return totals, amb


def write_casual_report(rows: list[dict], recs: dict[str, dict]) -> dict:
    """Casual tracks that sound like ambient background music, most ambient first."""
    counts: dict[str, int] = {}
    lines = []
    for row in rows:
        rec = recs.get(row["id"])
        if not rec or "Casual" not in (row.get("playlists") or []):
            continue
        words = rec["words"]
        cf = words.get("casual_fit", "fit")
        counts[cf] = counts.get(cf, 0) + 1
        if cf != "too_ambient":
            continue
        st, ast = rec["stats"], rec["ast"]
        also = ",".join(p for p in ("Ambient", "Calm", "Sleep") if p in (row.get("playlists") or [])
                        or (p == "Ambient" and set(row.get("playlists") or []) & AMBIENT))
        lines.append((
            words.get("casual_confidence") != "high", af.misfit_score(rec) - af._frac(ast, "ambient"),
            "\t".join([
                words.get("casual_confidence", ""), words.get("casual_reason", ""), words["ambient_fit"],
                words["beat"], words["bass"], words["energy"], f"{st.get('tempo', 0):.0f}",
                f"{st.get('loud_db_p50', 0):.1f}", f"{af._frac(ast, 'ambient'):.2f}", also,
                row.get("artist") or "", row.get("title") or "", row["id"], row["path"],
            ]),
        ))
    lines.sort(key=lambda t: (t[0], t[1]))
    header = ("confidence\treason\tambient_fit\tbeat\tbass\tenergy\ttempo\tloud_db\tambient_frac"
              "\talready_on\tartist\ttitle\tid\tpath")
    CASUAL_REPORT.write_text(header + "\n" + "".join(t[2] + "\n" for t in lines), encoding="utf-8")
    return counts


def publish_and_commit(n_new: int, n_done: int, n_total: int, publish: bool, commit: bool) -> None:
    ocr_repo = Path("/home/ari/dev/relay/clevos-ocremix")
    vgm_repo = Path("/home/ari/dev/relay/clevos-vgm")
    # After cutover, OCR features live in the OCR tip; keep the sidecar in sync for merge.
    if FEATURES == FEATURES_MIRROR and FEATURES.is_file() and any((ocr_repo / "data").glob("*/meta.yaml")):
        dest = ocr_repo / "catalog" / "audio-features.jsonl"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(FEATURES.read_bytes())
    # Prefer full three-tip merge whenever OCR or VGM tips have data.
    if any((ocr_repo / "data").glob("*/meta.yaml")) or any((vgm_repo / "data").glob("*/meta.yaml")):
        subprocess.run(["python3", str(HERE / "merge-browse.py")], check=True)
    else:
        subprocess.run(["python3", str(HERE / "build-browse-index.py")], check=True,
                       stdout=subprocess.DEVNULL)
    sched = ["python3", str(HERE / "build-schedule-m3u.py")]
    if publish:
        sched.append("--publish")
    subprocess.run(sched, check=False)
    if publish:
        subprocess.run(["python3", str(HERE / "upload-bunny.py"), "--catalog"], check=False)
        code = (
            "import importlib.util,sys;from pathlib import Path\n"
            f"s=importlib.util.spec_from_file_location('ub','{HERE / 'upload-bunny.py'}');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\n"
            "e=m.load_env(m.ENV)\n"
            f"m.put_file(e['BUNNY_STORAGE_REGION_HOST'],e['BUNNY_STORAGE_ZONE'],e['BUNNY_STORAGE_PASSWORD'],'catalog/audio-features.jsonl',Path('{FEATURES}'))\n"
            "print('published catalog/audio-features.jsonl ('+m.purge_cdn(e['BUNNY_CDN_HOST'],'catalog/audio-features.jsonl')+')')\n"
        )
        subprocess.run(["python3", "-c", code], check=False)
    if commit:
        # browse.jsonl is gitignored (published to Bunny); playlists.json belongs to the catalog builds.
        for tip, files in (
            (REPO, ["catalog/audio-features.jsonl", "catalog/tuning-features.jsonl"]),
            (vgm_repo, ["catalog/audio-features.jsonl", "catalog/tuning-features.jsonl"]),
        ):
            existing = [f for f in files if (tip / f).is_file()]
            if not existing:
                continue
            subprocess.run(["git", "-C", str(tip), "add", "--", *existing], check=True)
            staged = subprocess.run(["git", "-C", str(tip), "diff", "--cached", "--quiet", "--", *existing])
            if staged.returncode:
                msg = (f"chore(catalog): audio features batch ({n_new} tracks, {n_done}/{n_total} done)" if n_new
                       else f"chore(catalog): rederive audio feature words ({n_done}/{n_total} done)")
                subprocess.run(["git", "-C", str(tip), "commit", "-q", "-m", msg, "--", *existing], check=True)
                log(f"committed {tip.name}: {msg}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--batch", action="store_true", help="rebuild browse + schedule M3Us, publish + commit")
    ap.add_argument("--pending", action="store_true", help="only ids queued by ingest/download (no idle gate)")
    ap.add_argument("--budget", default="50m", help="stop starting new tracks after this long (e.g. 50m, 2h)")
    ap.add_argument("--gate", action="store_true", help="only run while idle / at night; re-checked per track")
    ap.add_argument("--playlists", help="comma-separated playlist names to restrict to")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--rederive", action="store_true", help="recompute words from stored stats, no audio")
    ap.add_argument("--write-tags", action="store_true", help="write CT_* tags into the audio files")
    ap.add_argument("--include-mirror", action="store_true",
                    help="also analyze OC ReMix mirror rows by streaming their public URL")
    ap.add_argument("--features", type=Path, default=None,
                    help="audio-features.jsonl path (default: catalog file, or *-ocremix.jsonl with --include-mirror)")
    ap.add_argument("--no-publish", action="store_true")
    ap.add_argument("--no-commit", action="store_true")
    args = ap.parse_args()

    global FEATURES
    if args.features:
        FEATURES = args.features
    elif args.include_mirror:
        FEATURES = FEATURES_MIRROR

    STATE.mkdir(parents=True, exist_ok=True)
    lock_path = LOCK_MIRROR if args.include_mirror else LOCK
    lock = lock_path.open("w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log("another run holds the lock; exiting")
        return 0

    def gate() -> tuple[bool, str]:
        return af.gate_open(datetime.now().hour, af.desktop_idle_ms(), os.getloadavg()[0], HD.is_mount())

    if args.gate:
        ok, why = gate()
        if not ok:
            log(f"gate closed ({why}); nothing to do")
            return 0
        log(f"gate open ({why})")

    rows = load_rows()
    recs = load_features()
    rederived = 0
    loudness_fixed = 0
    for rec in recs.values():
        if args.rederive or rec.get("words_v") != af.WORDS_VERSION:
            rec["words"] = af.derive_words(rec.get("stats") or {}, rec.get("ast") or {})
            rec["words_v"] = af.WORDS_VERSION
            rederived += 1
        if args.rederive or rec.get("loudness_v") != af.LOUDNESS_VERSION:
            if af.apply_loudness_fields(rec):
                loudness_fixed += 1
            elif rec.get("lufs_i") is not None:
                rec["loudness_v"] = af.LOUDNESS_VERSION
    if rederived or loudness_fixed:
        save_features(recs)
        if rederived:
            log(f"refreshed words on {rederived} tracks (words_v {af.WORDS_VERSION})")
        if loudness_fixed:
            log(f"refreshed loudness gains on {loudness_fixed} tracks (loudness_v {af.LOUDNESS_VERSION})")
    if args.rederive:
        totals, amb = write_report(rows, recs)
        log(f"rederived {len(recs)}; all {totals}; ambient {amb}; report {REPORT}")
        if args.batch:
            done = sum(1 for r in rows if r["id"] in recs)
            publish_and_commit(0, done, len(rows), not args.no_publish, not args.no_commit)
        return 0

    pending_ids, unresolved_paths = aq.resolve_pending(rows)
    if args.pending and not pending_ids:
        log("pending queue empty")
        aq.save_pending([], unresolved_paths)
        return 0
    playlists = [p.strip() for p in args.playlists.split(",")] if args.playlists else None
    if playlists and "Ambient" in playlists:
        # Long YTM facet name contains commas; expand the short alias.
        playlists = sorted(set(playlists) | AMBIENT)
    queue = order(rows, recs, pending_ids if not playlists else [], playlists)
    pending_set = set(pending_ids)
    budget = parse_budget(args.budget)
    started = time.monotonic()
    scorer = None
    new = 0
    done_ids: set[str] = set()
    for row in queue:
        if args.pending and row["id"] not in pending_set:
            continue
        mirror = row.get("availability") == "mirror"
        if mirror:
            if not args.include_mirror:
                continue
            src, st = mirror_source(row), None
            if src is None:
                log(f"no reachable copy of {row['path']}")
                continue
        else:
            src = HD / row["path"]
            try:
                st = src.stat()
            except OSError:
                continue
        # Fresh rows sit at the back of the queue and are revisited oldest-first.
        # Skip only when this run is draining pending and the row is not pending
        # (handled above). A current signal is still decoded once it reaches the front.
        if time.monotonic() - started >= budget:
            log("budget used up")
            break
        if args.gate:
            ok, why = gate()
            if not ok:
                log(f"gate closed ({why}); stopping")
                break
        rec = recs.get(row["id"])
        changed = bool(st and rec and (
            rec.get("size") != st.st_size or rec.get("mtime") != int(st.st_mtime) or rec.get("path") != row["path"]
        ))
        have_signal = bool(rec and (rec.get("stats") or {}).get("blocks")
                           and rec.get("signal_v", rec.get("v")) == af.SIGNAL_VERSION and not changed)
        # A current decode only needs loudness + tuning filled in. A full revisit re-decodes.
        revisit = have_signal and rec.get("lufs_i") is not None and rec.get("tuning_class") and row["id"] not in pending_set
        t0 = time.monotonic()
        if have_signal and not revisit:
            res = {"duration_s": rec.get("duration_s"), "stats": rec["stats"], "ast": rec.get("ast") or {}}
            words = rec.get("words") or af.derive_words(res["stats"], res["ast"])
            tuning = rec.get("tuning_class") and {"tuning_a4": rec.get("tuning_a4"), "tuning_class": rec.get("tuning_class"),
                                                  "tuning_conf": rec.get("tuning_conf"), "tuning_poor": rec.get("tuning_poor")} or analyze_tuning(src, row["id"])
            loud = {"lufs_i": rec.get("lufs_i"), "true_peak_dbtp": rec.get("true_peak_dbtp"),
                    "loudness_gain_db": rec.get("loudness_gain_db")} if rec.get("lufs_i") is not None else af.measure_loudness(src)
        else:
            if scorer is None:
                scorer = af.AstScorer.load(args.threads)
            try:
                res = af.analyze_file(src, scorer)
            except Exception as exc:  # one bad file must not end the batch
                log(f"fail {row['path']}: {exc}")
                continue
            if not res["stats"].get("blocks"):
                log(f"fail {row['path']}: no audio decoded")
                continue
            words = af.derive_words(res["stats"], res["ast"])
            if args.write_tags and not mirror:
                try:
                    af.write_tags(src, words)
                    st = src.stat()
                except Exception as exc:
                    log(f"tag write failed {row['path']}: {exc}")
            tuning = analyze_tuning(src, row["id"])
            loud = af.measure_loudness(src)
        if not loud:
            log(f"fail {row['path']}: no loudness")
            loud = {}
        recs[row["id"]] = {
            "id": row["id"], "path": row["path"],
            "size": st.st_size if st else None, "mtime": int(st.st_mtime) if st else None,
            "v": af.SIGNAL_VERSION, "signal_v": af.SIGNAL_VERSION, "words_v": af.WORDS_VERSION,
            "loudness_v": af.LOUDNESS_VERSION if loud.get("lufs_i") is not None else None,
            "analyzed_at": datetime.now().isoformat(timespec="seconds"),
            **{k: rec[k] for k in ("duration_s",) if rec and "duration_s" not in res},
            **res, "words": words, **{k: v for k, v in tuning.items() if v is not None}, **loud,
        }
        done_ids.add(row["id"])
        new += 1
        gain = loud.get("loudness_gain_db")
        gain_s = f" {gain:+.1f}dB" if gain is not None else ""
        tune = tuning.get("tuning_class") or "-"
        dur_m = (res.get("duration_s") or 0) / 60
        log(f"{new:4d} {time.monotonic() - t0:5.1f}s {dur_m:5.1f}m "
            f"{words['ambient_fit']:10s} {words['beat']}/{words['bass']}/{words['vocals']} "
            f"tune={tune}{gain_s} "
            f"{row.get('artist') or ''} - {row.get('title') or ''}  [{words['reason']}]")
        if new % SAVE_EVERY == 0:
            save_features(recs)
        if args.limit and new >= args.limit:
            break

    if new:
        save_features(recs)
    left = [i for i in pending_ids if i not in done_ids]
    aq.save_pending(left, unresolved_paths)
    totals, amb = write_report(rows, recs)
    done = sum(1 for r in rows if r["id"] in recs)
    log(f"analyzed {new} this run; {done}/{len(rows)} local+mirror tracks done; all {totals}; ambient {amb}")
    if (new or rederived) and args.batch:
        publish_and_commit(new, done, len(rows), not args.no_publish, not args.no_commit)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
