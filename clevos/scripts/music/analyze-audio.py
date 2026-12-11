#!/usr/bin/env python3
"""Analyze local library tracks for beat / bass / vocals / energy / ambient_fit, a batch at a time.

Results go to clevos-music catalog/audio-features.jsonl (keyed by catalog id). Tracks on the
Ambient/Calm/Sleep playlists go first, then the rest shortest first. A track is re-analyzed only
when its size, mtime or the analysis version changes.

  analyze-audio.py --batch --budget 50m --gate   timer mode: only while idle or 01-07, then
                                                 rebuild browse.jsonl, publish catalog, one local commit
  analyze-audio.py --playlists Ambient --limit 20 --no-publish --no-commit   manual runs
  analyze-audio.py --rederive                     recompute words + report from stored stats only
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
import audio_features as af  # noqa: E402

HD = Path("/media/ari/HD")
OCREMIX = HD / "OCRemix"
REPO = Path("/home/ari/dev/relay/clevos-music")
BROWSE = REPO / "catalog/browse.jsonl"
FEATURES = REPO / "catalog/audio-features.jsonl"
REPORT = REPO / "logs/ambient-review.tsv"
CASUAL_REPORT = REPO / "logs/casual-review.tsv"
STATE = Path.home() / ".local/state/clevos"
LOCK = STATE / "analyze-audio.lock"
PRIORITY = ["Ambient guitar textures, relaxing, meditative, inspiring.", "Ambient", "Calm", "Sleep"]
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


def load_features() -> dict[str, dict]:
    out: dict[str, dict] = {}
    if FEATURES.exists():
        with FEATURES.open(encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    rec = json.loads(line)
                    out[rec["id"]] = rec
    return out


def save_features(recs: dict[str, dict]) -> None:
    tmp = FEATURES.with_suffix(".jsonl.tmp")
    with tmp.open("w", encoding="utf-8") as fh:
        for key in sorted(recs):
            fh.write(json.dumps(recs[key], ensure_ascii=False, sort_keys=True) + "\n")
    tmp.replace(FEATURES)


def order(rows: list[dict], playlists: list[str] | None) -> list[dict]:
    rank = {name: i for i, name in enumerate(playlists or PRIORITY)}

    def key(row: dict):
        hits = [rank[p] for p in row.get("playlists") or [] if p in rank]
        return (min(hits) if hits else len(rank), row.get("duration_ms") or 0, row["id"])

    rows = sorted(rows, key=key)
    if playlists:
        rows = [r for r in rows if set(r.get("playlists") or []) & set(playlists)]
    return rows


def mirror_source(row: dict) -> Path | str | None:
    """Local OC ReMix copy when present, else the first public mirror that answers."""
    local = OCREMIX / Path(row["path"]).name
    if local.is_file():
        return local
    for url in row.get("mirror_urls") or [row["url"]]:
        if af.probe_duration(url) > 0:
            return url
    return None


def stale(row: dict, rec: dict | None, st: os.stat_result) -> bool:
    return (
        rec is None
        or rec.get("v") != af.ANALYSIS_VERSION
        or rec.get("size") != st.st_size
        or rec.get("mtime") != int(st.st_mtime)
        or rec.get("path") != row["path"]
    )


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
    subprocess.run(["python3", str(HERE / "build-browse-index.py")], check=True,
                   stdout=subprocess.DEVNULL)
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
        files = ["catalog/audio-features.jsonl"]
        subprocess.run(["git", "-C", str(REPO), "add", "--", *files], check=True)
        staged = subprocess.run(["git", "-C", str(REPO), "diff", "--cached", "--quiet", "--", *files])
        if staged.returncode:
            msg = (f"chore(catalog): audio features batch ({n_new} tracks, {n_done}/{n_total} done)" if n_new
                   else f"chore(catalog): rederive audio feature words ({n_done}/{n_total} done)")
            subprocess.run(["git", "-C", str(REPO), "commit", "-q", "-m", msg, "--", *files], check=True)
            log(f"committed: {msg}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--batch", action="store_true", help="publish + commit at the end (timer mode)")
    ap.add_argument("--budget", default="50m", help="stop starting new tracks after this long (e.g. 50m, 2h)")
    ap.add_argument("--gate", action="store_true", help="only run while idle / at night; re-checked per track")
    ap.add_argument("--playlists", help="comma-separated playlist names to restrict to")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--rederive", action="store_true", help="recompute words from stored stats, no audio")
    ap.add_argument("--write-tags", action="store_true", help="write CT_* tags into the audio files")
    ap.add_argument("--include-mirror", action="store_true",
                    help="also analyze OC ReMix mirror rows by streaming their public URL")
    ap.add_argument("--no-publish", action="store_true")
    ap.add_argument("--no-commit", action="store_true")
    args = ap.parse_args()

    STATE.mkdir(parents=True, exist_ok=True)
    lock = LOCK.open("w")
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
    if args.rederive:
        for rec in recs.values():
            rec["words"] = af.derive_words(rec["stats"], rec["ast"])
        save_features(recs)
        totals, amb = write_report(rows, recs)
        log(f"rederived {len(recs)}; all {totals}; ambient {amb}; report {REPORT}")
        if args.batch:
            done = sum(1 for r in rows if r["id"] in recs)
            publish_and_commit(0, done, len(rows), not args.no_publish, not args.no_commit)
        return 0

    playlists = [p.strip() for p in args.playlists.split(",")] if args.playlists else None
    queue = order(rows, playlists)
    budget = parse_budget(args.budget)
    started = time.monotonic()
    scorer = None
    new = 0
    for row in queue:
        mirror = row.get("availability") == "mirror"
        if mirror:
            # Streamed from the public mirror; no local bytes, so only path + version mark it fresh.
            if not args.include_mirror:
                continue
            rec = recs.get(row["id"])
            if (rec and rec.get("v") == af.ANALYSIS_VERSION and rec.get("path") == row["path"]
                    and (rec.get("stats") or {}).get("blocks")):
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
            if not stale(row, recs.get(row["id"]), st):
                continue
        if time.monotonic() - started >= budget:
            log("budget used up")
            break
        if args.gate:
            ok, why = gate()
            if not ok:
                log(f"gate closed ({why}); stopping")
                break
        if scorer is None:
            scorer = af.AstScorer.load(args.threads)
        t0 = time.monotonic()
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
        recs[row["id"]] = {
            "id": row["id"], "path": row["path"],
            "size": st.st_size if st else None, "mtime": int(st.st_mtime) if st else None,
            "v": af.ANALYSIS_VERSION, "analyzed_at": datetime.now().isoformat(timespec="seconds"),
            **res, "words": words,
        }
        new += 1
        log(f"{new:4d} {time.monotonic() - t0:5.1f}s {res['duration_s'] / 60:5.1f}m "
            f"{words['ambient_fit']:10s} {words['beat']}/{words['bass']}/{words['vocals']} "
            f"{row.get('artist') or ''} - {row.get('title') or ''}  [{words['reason']}]")
        if new % SAVE_EVERY == 0:
            save_features(recs)
        if args.limit and new >= args.limit:
            break

    if new:
        save_features(recs)
    totals, amb = write_report(rows, recs)
    done = sum(1 for r in rows if r["id"] in recs)
    log(f"analyzed {new} this run; {done}/{len(rows)} local+mirror tracks done; all {totals}; ambient {amb}")
    if new and args.batch:
        publish_and_commit(new, done, len(rows), not args.no_publish, not args.no_commit)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
