#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_proc_watchdog.py"""
from __future__ import annotations

import importlib.util
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from proc_watchdog import duration_cap, run_watched  # noqa: E402


def load_fetch():
    spec = importlib.util.spec_from_file_location("yt_public_fetch", HERE / "yt-public-fetch.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class RunWatchedTest(unittest.TestCase):
    def test_completes_normally(self):
        rc, out, err, reason = run_watched(["sh", "-c", "echo hi; echo oops >&2"], max_secs=10, stall_secs=5, poll=0.1)
        self.assertEqual((rc, out, err, reason), (0, "hi\n", "oops\n", ""))

    def test_kills_silent_child(self):
        t0 = time.monotonic()
        rc, _, _, reason = run_watched(["sleep", "30"], max_secs=60, stall_secs=1, poll=0.2)
        self.assertLess(time.monotonic() - t0, 10)
        self.assertEqual(rc, 124)
        self.assertIn("no progress", reason)

    def test_output_counts_as_progress_until_wall_clock_cap(self):
        rc, out, _, reason = run_watched(
            ["sh", "-c", "while true; do echo tick; sleep 0.2; done"], max_secs=2, stall_secs=1, poll=0.2)
        self.assertEqual(rc, 124)
        self.assertIn("still running", reason)
        self.assertIn("tick", out)

    def test_growing_file_counts_as_progress(self):
        with tempfile.TemporaryDirectory() as tmp:
            part = Path(tmp) / "x.part"
            rc, _, _, reason = run_watched(
                ["sh", "-c", f"for i in 1 2 3 4 5 6 7 8; do echo x >> '{part}'; sleep 0.3; done"],
                max_secs=30, stall_secs=1, progress_files=lambda: [part], poll=0.2)
            self.assertEqual((rc, reason), (0, ""))

    def test_kills_whole_process_group(self):
        with tempfile.TemporaryDirectory() as tmp:
            pidfile = Path(tmp) / "child.pid"
            run_watched(["sh", "-c", f"sleep 60 & echo $! > '{pidfile}'; wait"], max_secs=60, stall_secs=1, poll=0.2)
            pid = int(pidfile.read_text())
            time.sleep(0.2)
            with self.assertRaises(ProcessLookupError):
                os.kill(pid, 0)


class CapsTest(unittest.TestCase):
    def test_duration_cap(self):
        self.assertEqual(duration_cap(0), 1200)
        self.assertEqual(duration_cap(200), 1000)
        self.assertEqual(duration_cap(10), 620)
        self.assertEqual(duration_cap(5 * 3600), 3600)

    def test_slug_path_drops_trailing_dots_for_ntfs(self):
        slug = load_fetch().slug_path
        self.assertEqual(slug("Ritornano Quelli Di..."), "Ritornano Quelli Di")
        self.assertEqual(slug("..."), "Unknown")
        self.assertEqual(slug("Vol. 2"), "Vol. 2")
        self.assertFalse(slug("a" * 119 + " .x").endswith((" ", ".")))


if __name__ == "__main__":
    unittest.main()
