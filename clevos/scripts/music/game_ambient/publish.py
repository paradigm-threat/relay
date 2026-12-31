#!/usr/bin/env python3
"""Merge finished scans into catalog checkouts and write their coverage reports. Uploads and commits nothing.

publish.py chip REPO | ocremix REPO | vgmix REPO     REPO is the checkout to write to

chip     adds to catalog/audio-features.jsonl and catalog/ambient-pace.jsonl; build-catalog.py applies the rule
others   write catalog/ambience.json, which build-library-playlists.py turns into ambient.m3u, and the untracked
         catalog/audio-features.jsonl
all      write catalog/analysis-coverage.json
"""

import collections, json, re, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import scan

af, jl = scan.af, scan.jl
MIN_S = scan.MIN_S
RULE = {"signal_v": af.SIGNAL_VERSION, "words_v": af.WORDS_VERSION, "pace_v": af.PACE_VERSION, "min_s": MIN_S}


def dump(path, rows):
    path.write_text("".join(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n" for r in rows), encoding="utf-8")


def doc(path, value, **k):
    path.write_text(json.dumps(value, ensure_ascii=False, sort_keys=True, **k) + "\n", encoding="utf-8")


def clean(r):
    return {k: v for k, v in r.items() if not k.startswith("_")}


def rows_of(repo):
    out = {}
    for m in sorted((repo / "data").glob("*/meta.yaml")):
        f = {}
        for line in m.read_text(encoding="utf-8").splitlines():
            k, sep, v = line.partition(":")
            v = v.strip()
            if sep and k.isidentifier():
                try:
                    f[k] = str(json.loads(v)) if v.startswith('"') else v
                except ValueError:
                    f[k] = v.strip('"')
        out[m.parent.name] = f
    return out


def verdict(rec, pace, title):
    """(fit | borderline | unfit, why) after every part of the rule."""
    fit = rec["words"]["ambient_fit"]
    if fit != "fit":
        return fit, rec["words"].get("reason") or ""
    if rec["duration_s"] < MIN_S:
        return "borderline", f"shorter than {MIN_S} s"
    if not pace:
        return "borderline", "pace not measured"
    keep, why = af.soft_ambient(pace, rec["stats"]["perc_ratio_p50"], title)
    return ("fit", "") if keep else ("borderline", "; ".join(why))


def summary(rows, recs, failed, results):
    why = collections.Counter(failed.get(i, "not scanned") for i in rows if i not in recs)
    return {
        "catalog_tracks": len(rows),
        "classified_tracks": sum(i in recs for i in rows),
        "results": dict(collections.Counter(results[i][0] for i in rows if i in results)),
        "unclassified_tracks": sum(why.values()),
        "unclassified_reasons": dict(why),
    }


def why_failed(r):
    if "FM sound isn't supported" in r["failed"]:
        return "uses a sound chip the player cannot emulate"
    return "error" if r["failed"].startswith("error") else r["failed"]


def chip(repo):
    import subprocess

    subprocess.run([sys.executable, str(Path(__file__).parent / "pace.py")], check=True)
    cat = repo / "catalog"
    rows = rows_of(repo)
    recs = {r["id"]: r for r in jl(cat / "audio-features.jsonl")}
    pace = {r["id"]: r for r in jl(cat / "ambient-pace.jsonl")}
    new = jl(scan.STATE / "chip.jsonl")
    failed = {r["id"]: why_failed(r) for r in new if "failed" in r}
    failed.update((r["id"], why_failed(r)) for r in jl(scan.STATE / "spc.jsonl") if "failed" in r)
    # SPC dumps the earlier run left out without a record: every one of them renders under 2 s of sound.
    failed.update(
        (i, "under 2 seconds")
        for i, f in rows.items()
        if f.get("format") == "SPC" and i not in recs and i not in failed
    )
    add = [clean(r) for r in new if "stats" in r and r["id"] not in recs]
    addp = [r for r in jl(scan.STATE / "ambient-pace.jsonl") if r["id"] not in pace]
    for name, more in (("audio-features.jsonl", add), ("ambient-pace.jsonl", addp)):
        with (cat / name).open("a", encoding="utf-8") as fh:
            fh.writelines(json.dumps(r, ensure_ascii=False, sort_keys=name[1] == "u") + "\n" for r in more)
    recs.update((r["id"], r) for r in add)
    pace.update((r["id"], r) for r in addp)
    over = json.loads((cat / "ambient-overrides.json").read_text())
    res = {i: verdict(r, pace.get(i), song_title(rows[i])) for i, r in recs.items()}
    res.update({i: ("fit", "") for i in over["always"]})
    res.update({i: ("borderline", "listed under never") for i in over["never"]})
    by = collections.defaultdict(dict)
    for i, f in rows.items():
        by[f["system"]][i] = f
    doc(
        cat / "analysis-coverage.json",
        {
            "ambience": {
                "rule": RULE,
                "platforms": {s: summary(x, recs, failed, res) for s, x in by.items()},
                "total": summary(rows, recs, failed, res),
            }
        },
        indent=1,
    )
    return rows, recs, pace, res, failed


def song_title(fields):
    """The song's own title. A game or album name in the catalog title is not part of the title rule."""
    title = fields.get("title") or ""
    game = fields.get("game") or ""
    # Only a separated prefix counts: "Submarine Attack - Game Over". "Gauntlet Scherzo" stays one title.
    if game and title.startswith(game + " - "):
        rest = title[len(game) + 3:].strip()
        if rest:
            title = rest
    return own_title(title)


def own_title(t):
    """Some OC ReMix rows are named: Game "Song" OC ReMix. The game's name must not count as an action title."""
    t = t.replace('\\"', '"')
    m = re.search(r"""\s["'](.+)["'] OC ReMix$""", t)
    return m.group(1) if m else t


def library(name, repo):
    cat = repo / "catalog"
    rows = rows_of(repo)
    old = jl(scan.RELAY / f"clevos-{name}/catalog/audio-features.jsonl")
    new = jl(scan.STATE / f"{name}.jsonl")
    pace = {
        r["path"]: r["_pace"]
        for r in new + jl(scan.STATE / "ocrpace.jsonl" if name == "ocremix" else "")
        if r.get("_pace")
    }
    bad = {r["path"]: why_failed(r) for r in new if "failed" in r}
    by_path = {r["path"]: r for r in [*new, *old] if "stats" in r}
    own = {r["id"]: r for r in old}
    recs = {
        i: own.get(i) or {**clean(by_path[f["path"]]), "id": i}
        for i, f in rows.items()
        if i in own or f.get("path") in by_path
    }
    failed = {
        i: bad.get(f.get("path"), "no audio file known" if not f.get("path") else "not scanned")
        for i, f in rows.items()
        if i not in recs
    }
    # Rows that share a file share its verdict; an action word in any of their titles counts.
    names = collections.defaultdict(list)
    for i, f in rows.items():
        names[f.get("path")].append(song_title(f))
    res = {}
    for i, r in recs.items():
        p = rows[i]["path"]
        rs = [verdict(r, pace.get(p), t) for t in names[p]]
        res[i] = next((x for x in rs if x[0] != "fit"), rs[0])
    dump(cat / "audio-features.jsonl", [recs[i] for i in sorted(recs)])
    doc(
        cat / "ambience.json",
        {
            "version": 1,
            "rule": RULE,
            "tracks": {i: {"fit": f, **({"why": w} if w else {})} for i, (f, w) in res.items()},
        },
        indent=0,
        separators=(",", ":"),
    )
    doc(cat / "analysis-coverage.json", {"ambience": {"rule": RULE, **summary(rows, recs, failed, res)}}, indent=1)
    return rows, recs, pace, res, failed


if __name__ == "__main__":
    what, repo = sys.argv[1], Path(sys.argv[2]).resolve()
    out = chip(repo) if what == "chip" else library(what, repo)
    print(json.dumps(json.loads((repo / "catalog/analysis-coverage.json").read_text())["ambience"], indent=1))
