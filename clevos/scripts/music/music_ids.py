"""Permanent numeric track ids for the thin music catalogs.

Every `data/<key>/meta.yaml` carries `id: <int>`, starting at 1, assigned once and never reused.
A song anywhere in Relay is addressed as `<repo>:<id>` (for example `clevos-music:42`).
Directory names under `data/` stay opaque storage keys (YouTube id, sha256, `ocr-OCR...`).

Repos may opt in to site-assigned ids: `catalog/id_source` containing `ocr_id` makes a track take the
number from that field (`OCR00776` -> 776) when it is not already in use, so the id matches the site
and numbers the site skips stay unused. A second entry for the same number (for example a YouTube-id
dir and a sha256 dir for one remix) falls back to the allocator. Explicit ids never conflict with an
existing id and always keep `catalog/next_id` above every id in the repo.

`<repo>/catalog/next_id` holds the next id to hand out. All writers allocate through this module
under a file lock, so the id and the `meta.yaml` that carries it land in the same commit. The
server-side pre-receive hook (`hooks/server/pre-receive.cs`) rejects pushes that break the rules;
`assign-ids.py --verify` audits a whole checkout.
"""
from __future__ import annotations

import fcntl
import os
import re
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

ID_KEY = "id"
NEXT_ID_REL = Path("catalog") / "next_id"
LOCK_REL = Path("catalog") / "next_id.lock"
REF_RE = re.compile(r"^([a-z0-9][a-z0-9-]*):([1-9][0-9]*)$")
_ID_LINE = re.compile(r"^id:\s*\"?([0-9]+)\"?\s*$")


def make_ref(repo: str, track_id: int) -> str:
    if track_id < 1:
        raise ValueError(f"track id must be >= 1, got {track_id}")
    return f"{repo}:{int(track_id)}"


def parse_ref(ref: str) -> tuple[str, int]:
    m = REF_RE.match((ref or "").strip())
    if not m:
        raise ValueError(f"not a <repo>:<id> ref: {ref!r}")
    return m.group(1), int(m.group(2))


def repo_of_meta(meta_path: Path | str) -> Path:
    """`<repo>/data/<key>/meta.yaml` -> `<repo>`."""
    return Path(meta_path).resolve().parents[2]


def parse_id_text(text: str) -> int | None:
    """Permanent id from meta.yaml text (accepts quoted legacy form), else None."""
    for line in text.splitlines():
        m = _ID_LINE.match(line.strip())
        if m:
            n = int(m.group(1))
            return n if n >= 1 else None
    return None


def stamp_text(text: str, track_id: int) -> str:
    """meta.yaml text with exactly one `id: N` line, first."""
    body = [ln for ln in text.splitlines() if not re.match(r"^id\s*:", ln)]
    return "\n".join([f"{ID_KEY}: {int(track_id)}", *body]) + "\n"


@contextmanager
def _locked(repo: Path) -> Iterator[None]:
    lock_path = repo / LOCK_REL
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock_path, "a+") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def scan_max_id(repo: Path) -> int:
    top = 0
    for meta in (repo / "data").glob("*/meta.yaml"):
        n = parse_id_text(meta.read_text(encoding="utf-8", errors="replace"))
        if n and n > top:
            top = n
    return top


def used_ids(repo: Path, ignore: Path | None = None) -> set[int]:
    ignore_r = ignore.resolve() if ignore else None
    out: set[int] = set()
    for meta in (repo / "data").glob("*/meta.yaml"):
        if ignore_r is not None and meta.resolve() == ignore_r:
            continue
        n = parse_id_text(meta.read_text(encoding="utf-8", errors="replace"))
        if n:
            out.add(n)
    return out


def read_id_source(repo: Path) -> str | None:
    """Field whose digits are the preferred id (catalog/id_source), e.g. `ocr_id`."""
    path = repo / "catalog" / "id_source"
    if not path.is_file():
        return None
    name = path.read_text(encoding="utf-8").strip()
    return name or None


def site_number(text: str, field: str) -> int | None:
    """`ocr_id: "OCR00776"` -> 776. None when the field is absent or has no positive number."""
    for line in text.splitlines():
        if line.startswith(field + ":"):
            digits = re.sub(r"\D", "", line.split(":", 1)[1])
            if digits:
                n = int(digits)
                return n if n >= 1 else None
    return None


def read_next_id(repo: Path) -> int:
    path = repo / NEXT_ID_REL
    if path.is_file():
        try:
            return max(1, int(path.read_text(encoding="utf-8").strip()))
        except ValueError:
            pass
    return scan_max_id(repo) + 1


def _write_next_id(repo: Path, value: int) -> None:
    path = repo / NEXT_ID_REL
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(f"{int(value)}\n", encoding="utf-8")
    os.replace(tmp, path)


def _allocate_unlocked(repo: Path, count: int) -> list[int]:
    start = read_next_id(repo)
    _write_next_id(repo, start + count)
    return list(range(start, start + count))


def _raise_unlocked(repo: Path, at_least: int) -> None:
    if read_next_id(repo) < at_least:
        _write_next_id(repo, at_least)


def allocate(repo: Path | str, count: int = 1) -> list[int]:
    """Reserve `count` consecutive ids. next_id only ever moves forward."""
    repo = Path(repo)
    with _locked(repo):
        return _allocate_unlocked(repo, count)


def raise_next_id(repo: Path | str, at_least: int) -> None:
    """Make sure next_id is >= at_least (used by backfill and adopt flows)."""
    repo = Path(repo)
    with _locked(repo):
        _raise_unlocked(repo, at_least)


def claim(repo: Path | str, wanted: int, ignore: Path | None = None) -> bool:
    """Take a specific id (for site-assigned numbers) if nothing else in the repo carries it."""
    repo = Path(repo)
    with _locked(repo):
        if wanted in used_ids(repo, ignore):
            return False
        _raise_unlocked(repo, wanted + 1)
        return True


def write_meta_text(meta_path: Path | str, text: str) -> int:
    """Write meta.yaml text, keeping the permanent id.

    Precedence: id already on disk (permanent) > a valid unused id in `text` > the repo's site
    number (`catalog/id_source`) when unused > a fresh allocation. Returns the id the file carries.
    """
    meta_path = Path(meta_path)
    repo = repo_of_meta(meta_path)
    with _locked(repo):
        existing: int | None = None
        if meta_path.is_file():
            existing = parse_id_text(meta_path.read_text(encoding="utf-8", errors="replace"))
        track_id = existing
        if track_id is None:
            source = read_id_source(repo)
            taken: set[int] | None = None
            candidates = [parse_id_text(text)]
            if source:
                candidates.append(site_number(text, source))
            for wanted in candidates:
                if not wanted:
                    continue
                if taken is None:
                    taken = used_ids(repo, meta_path)
                if wanted not in taken:
                    track_id = wanted
                    _raise_unlocked(repo, wanted + 1)
                    break
        if track_id is None:
            track_id = _allocate_unlocked(repo, 1)[0]
        meta_path.parent.mkdir(parents=True, exist_ok=True)
        meta_path.write_text(stamp_text(text, track_id), encoding="utf-8")
    return track_id


def resolve(ref: str, repos_root: Path | str) -> dict | None:
    """Locate the track behind `<repo>:<id>`; returns the meta.yaml fields plus `key`/`ref`.

    `repos_root` is the directory that holds the repo checkouts (e.g. ~/dev/relay).
    Uses `catalog/browse.jsonl` rows (`pid`) when present, otherwise scans meta.yaml files.
    """
    import json

    repo_name, track_id = parse_ref(ref)
    repo = Path(repos_root) / repo_name
    browse = repo / "catalog" / "browse.jsonl"
    if browse.is_file():
        with browse.open(encoding="utf-8") as fh:
            for line in fh:
                if '"pid"' not in line:
                    continue
                row = json.loads(line)
                if row.get("pid") == track_id and row.get("ref") == ref:
                    return {**row, "key": row.get("id", ""), "ref": ref}
    for meta in (repo / "data").glob("*/meta.yaml"):
        text = meta.read_text(encoding="utf-8", errors="replace")
        if parse_id_text(text) == track_id:
            fields: dict[str, str] = {}
            for ln in text.splitlines():
                if ":" in ln:
                    k, v = ln.split(":", 1)
                    v = v.strip()
                    if len(v) >= 2 and v[0] == v[-1] == '"':
                        v = v[1:-1].replace('\\"', '"').replace("\\\\", "\\")
                    fields[k.strip()] = v
            fields.pop(ID_KEY, None)
            return {**fields, "id": meta.parent.name, "key": meta.parent.name, "pid": track_id, "ref": ref}
    return None
