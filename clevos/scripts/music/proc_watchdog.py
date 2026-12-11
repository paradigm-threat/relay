"""Run a command with a wall-clock cap and a no-progress watchdog.

Output goes to temp files (never pipes, so a chatty child can't deadlock on a full
pipe buffer). "Progress" is any growth in the child's stdout/stderr or in the size of
the files returned by `progress_files()`; if nothing grows for `stall_secs`, or the
whole run exceeds `max_secs`, the child's entire process group (yt-dlp + ffmpeg) is
terminated, then killed.
"""
from __future__ import annotations

import os
import signal
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Callable, Iterable


def duration_cap(duration_s: float, *, floor: float = 600, per_audio_sec: float = 2.0,
                 ceiling: float = 3600, unknown: float = 1200) -> float:
    """Overall time budget for downloading + converting `duration_s` seconds of audio."""
    if not duration_s or duration_s <= 0:
        return unknown
    return max(floor, min(ceiling, floor + per_audio_sec * duration_s))


def _size(paths: Iterable[Path]) -> int:
    total = 0
    for p in paths:
        try:
            total += p.stat().st_size
        except OSError:
            pass
    return total


def _kill_group(proc: subprocess.Popen, grace: float = 10) -> None:
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sig)
        except (ProcessLookupError, PermissionError):
            return
        try:
            proc.wait(timeout=grace)
            return
        except subprocess.TimeoutExpired:
            continue


def run_watched(
    cmd: list[str],
    *,
    max_secs: float,
    stall_secs: float,
    progress_files: Callable[[], Iterable[Path]] = lambda: (),
    poll: float = 2.0,
) -> tuple[int, str, str, str]:
    """Return (returncode, stdout, stderr, timeout_reason); timeout_reason is "" unless killed."""
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        proc = subprocess.Popen(cmd, stdout=out, stderr=err, stdin=subprocess.DEVNULL,
                                start_new_session=True)
        start = last_change = time.monotonic()
        last = (-1, -1, -1)
        reason = ""
        try:
            while True:
                try:
                    proc.wait(timeout=poll)
                    break
                except subprocess.TimeoutExpired:
                    pass
                now = time.monotonic()
                cur = (os.fstat(out.fileno()).st_size, os.fstat(err.fileno()).st_size,
                       _size(progress_files()))
                if cur != last:
                    last, last_change = cur, now
                if now - start > max_secs:
                    reason = f"timeout: still running after {int(now - start)}s (cap {int(max_secs)}s)"
                elif now - last_change > stall_secs:
                    reason = f"timeout: no progress for {int(now - last_change)}s"
                if reason:
                    _kill_group(proc)
                    break
        finally:
            if proc.poll() is None:
                _kill_group(proc, grace=2)
        out.seek(0)
        err.seek(0)
        stdout = out.read().decode("utf-8", "replace")
        stderr = err.read().decode("utf-8", "replace")
    return (proc.returncode if not reason else 124), stdout, stderr, reason
