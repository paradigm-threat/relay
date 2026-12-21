#!/usr/bin/env python3
"""Content addresses for every local track in the music catalog.

Each `availability: local` track gets, in its `data/<key>/meta.yaml`:
  content_sha256  the file's sha256 (the universal check; apps verify every download against it)
  ipfs            CIDv1 of the file (`ipfs add --cid-version 1`, the options the existing CIDs used)
  size_bytes      file size

Existing values are never rewritten: a mismatch is reported (`--verify N` re-hashes a sample, or
`--verify all`). Missing values are filled. Missing CIDs are made with `ipfs add` (which also seeds
local Kubo) or, with `--hash-only`, computed without storing blocks. Only the three keys are touched,
as single-line edits, so the rest of each meta.yaml is left as it was. Resumable: a second run only
does what is still missing. See docs/MUSIC_SYNC.md.

  hash-tracks.py                    dry run: counts and what would change
  hash-tracks.py --apply            write meta.yaml fields
  hash-tracks.py --apply --verify 200
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

REPO = Path("/home/ari/dev/relay/clevos-music")
MEDIA = Path("/media/ari/HD")
REPORT = Path.home() / ".local/share/clevos/music/hash-report.json"
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
CID_RE = re.compile(r"^(baf[a-z2-7]{50,}|Qm[1-9A-HJ-NP-Za-km-z]{44})$")
FIELD_RE = re.compile(r'^([A-Za-z0-9_]+):\s*(.*)$')


def unquote(v: str) -> str:
    v = v.strip()
    if len(v) >= 2 and v[0] == v[-1] == '"':
        v = v[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    return v


def read_meta(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = FIELD_RE.match(line)
        if m:
            out[m.group(1)] = unquote(m.group(2))
    return out


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as fh:
        while chunk := fh.read(1 << 20):
            h.update(chunk)
    return h.hexdigest()


def ipfs_cid(p: Path, ipfs_bin: str, store: bool) -> str:
    cmd = [ipfs_bin, "add", "-q", "--cid-version", "1"]
    if not store:
        cmd.append("-n")
    cmd.append(str(p))
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[:200] or "ipfs add failed")
    lines = [ln for ln in r.stdout.splitlines() if ln.strip()]
    if not lines:
        raise RuntimeError("ipfs add printed nothing")
    return lines[-1].strip()


def patch_meta(path: Path, updates: dict[str, str]) -> None:
    """Set `key: value` lines in place; a new key goes right after the closest preceding key."""
    lines = path.read_text(encoding="utf-8").splitlines()
    order = ["content_sha256", "ipfs", "size_bytes"]

    def fmt(k: str, v: str) -> str:
        return f"{k}: {v}" if k == "size_bytes" else f'{k}: "{v}"'

    for key, value in updates.items():
        idx = next((i for i, ln in enumerate(lines) if re.match(rf"^{key}:", ln)), None)
        if idx is not None:
            lines[idx] = fmt(key, value)
            continue
        at = None
        for prev in reversed(order[: order.index(key)]):
            at = next((i for i, ln in enumerate(lines) if re.match(rf"^{prev}:", ln)), None)
            if at is not None:
                break
        if at is None:
            at = next((i for i, ln in enumerate(lines) if re.match(r"^path:", ln)), len(lines) - 1)
        lines.insert(at + 1, fmt(key, value))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def seed(args) -> int:
    """Add to local Kubo every local track whose CID is not pinned there yet, so the IPFS rung can serve it."""
    r = subprocess.run([args.ipfs, "pin", "ls", "--type=recursive", "-q"], capture_output=True, text=True)
    if r.returncode != 0:
        print("ipfs pin ls failed (is the daemon up?):", r.stderr.strip()[:200], file=sys.stderr)
        return 2
    pinned = set(r.stdout.split())
    todo = []
    for meta in sorted((args.repo / "data").glob("*/meta.yaml")):
        f = read_meta(meta)
        file = args.media / f.get("path", "")
        if f.get("availability") == "local" and CID_RE.match(f.get("ipfs", "")) and f["ipfs"] not in pinned and file.is_file():
            todo.append((f["ipfs"], file))
    print(f"{len(todo)} tracks not pinned in Kubo", flush=True)
    if args.limit:
        todo = todo[: args.limit]
    bad = 0
    for i, (cid, file) in enumerate(todo, 1):
        try:
            got = ipfs_cid(file, args.ipfs, store=True)
            if got != cid:
                bad += 1
                print(f"cid differs for {file}: stored {cid} got {got}", flush=True)
        except Exception as e:  # noqa: BLE001
            bad += 1
            print(f"{file}: {e}", flush=True)
        if i % 50 == 0:
            print(f"  seeded {i}/{len(todo)}", flush=True)
    print(f"seeded {len(todo) - bad}; problems {bad}")
    return 1 if bad else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", type=Path, default=REPO)
    ap.add_argument("--media", type=Path, default=MEDIA)
    ap.add_argument("--apply", action="store_true", help="write meta.yaml (default is a dry run)")
    ap.add_argument("--verify", default="0", help="re-hash N random tracks (or 'all') and report mismatches")
    ap.add_argument("--hash-only", action="store_true", help="compute missing CIDs without storing blocks in Kubo")
    ap.add_argument("--seed", action="store_true", help="add every file whose CID is not pinned in local Kubo (slow; run niced)")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int, default=0, help="stop after N tracks that need work")
    ap.add_argument("--ipfs", default="ipfs")
    args = ap.parse_args()

    if args.seed:
        return seed(args)

    rows = []
    for meta in sorted((args.repo / "data").glob("*/meta.yaml")):
        f = read_meta(meta)
        if f.get("availability") != "local" or not f.get("path"):
            continue
        rows.append((meta, f, args.media / f["path"]))
    print(f"{len(rows)} local tracks")

    gone = [r for r in rows if not r[2].is_file()]
    present = [r for r in rows if r[2].is_file()]
    print(f"{len(present)} files present, {len(gone)} missing on {args.media}")

    verify_set: set[Path] = set()
    if args.verify == "all":
        verify_set = {r[0] for r in present}
    elif args.verify.isdigit() and int(args.verify) > 0:
        pool = [r[0] for r in present if SHA_RE.match(r[1].get("content_sha256", ""))]
        verify_set = set(random.sample(pool, min(int(args.verify), len(pool))))

    work = []
    for meta, f, file in present:
        need = {}
        if not SHA_RE.match(f.get("content_sha256", "")):
            need["sha"] = True
        if not CID_RE.match(f.get("ipfs", "")):
            need["cid"] = True
        if not f.get("size_bytes", "").isdigit() or int(f["size_bytes"]) != file.stat().st_size:
            need["size"] = True
        if meta in verify_set:
            need["verify"] = True
        if need:
            work.append((meta, f, file, need))
    print("to do: " + ", ".join(f"{k}={sum(1 for w in work if k in w[3])}" for k in ("sha", "cid", "size", "verify")))
    if args.limit:
        work = work[: args.limit]
    todo_bytes = sum(w[2].stat().st_size for w in work if "cid" in w[3] or "sha" in w[3])
    print(f"{len(work)} tracks need work, {todo_bytes / 1e9:.1f} GB to read")
    if not args.apply:
        print("dry run; pass --apply to write")
        return 0

    report = {"mismatch_sha": [], "mismatch_cid": [], "errors": [], "updated": 0}

    def do(item):
        meta, f, file, need = item
        upd: dict[str, str] = {}
        issues: list[tuple[str, str]] = []
        have_sha = f.get("content_sha256", "")
        if "sha" in need or "verify" in need:
            got = sha256_file(file)
            if SHA_RE.match(have_sha) and got != have_sha:
                issues.append(("mismatch_sha", f"{meta.parent.name} stored={have_sha} actual={got}"))
            elif not SHA_RE.match(have_sha):
                upd["content_sha256"] = got
        if "cid" in need:
            upd["ipfs"] = ipfs_cid(file, args.ipfs, store=not args.hash_only)
        elif "verify" in need:
            got = ipfs_cid(file, args.ipfs, store=False)
            if got != f.get("ipfs"):
                issues.append(("mismatch_cid", f"{meta.parent.name} stored={f.get('ipfs')} actual={got}"))
        if "size" in need:
            upd["size_bytes"] = str(file.stat().st_size)
        return meta, upd, issues

    done = 0
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {pool.submit(do, w): w for w in work}
        for fut in as_completed(futs):
            w = futs[fut]
            try:
                meta, upd, issues = fut.result()
            except Exception as e:  # noqa: BLE001 - report and keep going
                report["errors"].append(f"{w[0].parent.name}: {e}")
                continue
            for kind, msg in issues:
                report[kind].append(msg)
            if upd:
                patch_meta(meta, upd)
                report["updated"] += 1
            done += 1
            if done % 100 == 0:
                print(f"  {done}/{len(work)}", flush=True)
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(
        f"updated {report['updated']}; sha mismatches {len(report['mismatch_sha'])}; "
        f"cid mismatches {len(report['mismatch_cid'])}; errors {len(report['errors'])}; report {REPORT}"
    )
    return 1 if report["mismatch_sha"] or report["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
