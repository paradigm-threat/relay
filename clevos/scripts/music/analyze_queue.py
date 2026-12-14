"""Pending-analysis queue shared by ingest, downloads, and analyze-audio.

Stdlib only, so tools outside the audio venv can enqueue a track without importing librosa.
"""
from __future__ import annotations

import subprocess
from pathlib import Path

STATE = Path.home() / ".local/state/clevos"
PENDING_IDS = STATE / "analyze-pending.txt"
PENDING_PATHS = STATE / "analyze-pending-paths.txt"
AUDIO_PY = Path.home() / ".local/share/clevos/music/audio-venv/bin/python"
ANALYZE = Path(__file__).with_name("analyze-audio.py")


def _append(path: Path, line: str) -> None:
    text = line.strip()
    if not text:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as fh:
        fh.write(text + "\n")


def enqueue_id(track_id: str) -> None:
    _append(PENDING_IDS, track_id)


def enqueue_path(rel_path: str) -> None:
    """Library path relative to /media/ari/HD, resolved to an id once browse knows it."""
    _append(PENDING_PATHS, rel_path.replace("\\", "/"))


def read_lines(path: Path) -> list[str]:
    if not path.is_file():
        return []
    return [ln.strip() for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]


def write_lines(path: Path, lines: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(f"{ln}\n" for ln in lines), encoding="utf-8")


def resolve_pending(rows: list[dict]) -> tuple[list[str], list[str]]:
    """Return (pending ids that match a row, path lines still unresolved)."""
    by_id = {r["id"]: r for r in rows}
    by_path = {r.get("path") or "": r["id"] for r in rows if r.get("path")}
    ids: list[str] = []
    seen: set[str] = set()
    for tid in read_lines(PENDING_IDS):
        if tid in by_id and tid not in seen:
            ids.append(tid)
            seen.add(tid)
    unresolved: list[str] = []
    for rel in read_lines(PENDING_PATHS):
        tid = by_path.get(rel)
        if tid and tid not in seen:
            ids.append(tid)
            seen.add(tid)
        elif not tid:
            unresolved.append(rel)
    return ids, unresolved


def save_pending(remaining_ids: list[str], unresolved_paths: list[str]) -> None:
    write_lines(PENDING_IDS, remaining_ids)
    write_lines(PENDING_PATHS, unresolved_paths)


def work_tier(rec: dict | None, *, pending: bool, changed: bool, signal_v: int) -> int:
    """0 pending, 1 never analyzed, 2 version/file change, 3 missing loudness or tuning, 4 age revisit."""
    if pending:
        return 0
    if rec is None:
        return 1
    if changed or rec.get("signal_v", rec.get("v")) != signal_v:
        return 2
    if rec.get("lufs_i") is None or not rec.get("tuning_class"):
        return 3
    return 4


def kick_pending(budget: str = "15m") -> None:
    """Start an ungated drain if the audio venv exists. A running batch holds the lock and this exits."""
    if not AUDIO_PY.is_file():
        return
    subprocess.Popen(
        [str(AUDIO_PY), str(ANALYZE), "--pending", "--budget", budget, "--no-publish", "--no-commit"],
        start_new_session=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
