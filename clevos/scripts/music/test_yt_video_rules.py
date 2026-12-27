#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_yt_video_rules.py"""
from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("yt_public_fetch", HERE / "yt-public-fetch.py")
fetch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch)

VID = "abcdefghijk"
MIN = 60
HOUR = 3600


class RuleTest(unittest.TestCase):
    def test_anything_over_three_hours_is_skipped(self):
        self.assertEqual(fetch.video_rule_skip("Underwater Sleep", 484 * MIN)[0], "length")
        self.assertIsNone(fetch.video_rule_skip("Learning marathon", 3 * HOUR))

    def test_sleep_titles_are_skipped_only_over_an_hour(self):
        for title in ("White Noise for Babies", "Gentle Rain Sounds", "Sleep Music | Black Screen",
                      "8 Hours of Calm", "10 hrs fan"):
            self.assertEqual(fetch.video_rule_skip(title, 90 * MIN)[0], "sleep", title)
            self.assertIsNone(fetch.video_rule_skip(title, 59 * MIN), title)

    def test_long_learning_compilations_are_kept(self):
        for title in ("2 Hours of Toddler Learning Videos", "1 Hour Nursery Rhymes", "Sleep Easy This Christmas"):
            self.assertIsNone(fetch.video_rule_skip(title, 150 * MIN), title)

    def test_live_and_upcoming_are_skipped_but_past_streams_are_not(self):
        for state in ("is_live", "is_upcoming", "post_live"):
            self.assertEqual(fetch.video_rule_skip("x", 0, state)[0], "live")
        self.assertIsNone(fetch.video_rule_skip("x", 600, "was_live"))

    def test_size_limit_depends_on_playlist(self):
        self.assertEqual(fetch.video_max_bytes(["Toddler Christmas"]), 1 * fetch.GB)
        self.assertEqual(fetch.video_max_bytes(["Toddler Time", "Baby Rain"]), 3 * fetch.GB)

    def test_tier_falls_back_to_480_then_none(self):
        self.assertEqual(fetch.pick_video_tier({720: 5, 480: 3}, 10), 720)
        self.assertEqual(fetch.pick_video_tier({720: 50, 480: 3}, 10), 480)
        self.assertIsNone(fetch.pick_video_tier({720: 50, 480: 30}, 10))
        self.assertEqual(fetch.pick_video_tier({720: 0}, 10), 720)


class SizeTest(unittest.TestCase):
    def test_hls_size_comes_from_its_own_bitrate(self):
        self.assertEqual(fetch.picked_size(145e6, "m3u8_native+https", 800, 1000), 100_000_000)
        self.assertEqual(fetch.picked_size(0, "m3u8_native", 800, 1000), 100_000_000)
        self.assertEqual(fetch.picked_size(5, "https+https", 800, 1000), 5)


class DownloadTest(unittest.TestCase):
    """yt-dlp is replaced by a stand-in; the flow around it is what is tested."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dest = Path(self.tmp.name) / "ToddlerLearn"
        self.sizes = {720: 100, 480: 50}
        self.info = {"title": "Colors & Shapes: 100% Fun?", "duration": 300, "channel": "C",
                     "live_status": "not_live", "formats": [{}]}
        self.calls: list[list[str]] = []
        self.write = True

    def tearDown(self):
        self.tmp.cleanup()

    def fake(self, cmd, *, max_secs, stall_secs, progress_files=lambda: ()):
        self.calls.append(cmd)
        if "-J" in cmd:
            return 0, json.dumps(self.info), "", ""
        tier = int(cmd[cmd.index("-S") + 1].split(",")[0].split(":")[1])
        if "--simulate" in cmd:
            return 0, f"{self.sizes[tier]}\t{tier}\tavc1\thttps+https\t100\n", "", ""
        if self.write:
            Path(cmd[cmd.index("-o") + 1].replace("%(ext)s", "mp4")).write_bytes(b"x" * 10)
        return 0, "", "", ""

    def run_it(self, **kw):
        with mock.patch.object(fetch, "run_watched", self.fake), \
                mock.patch.object(fetch, "video_probe_ok", lambda *_: ""):
            return fetch.yt_download_video(VID, self.dest, **kw)

    def downloads(self):
        return [c for c in self.calls if "-J" not in c and "--simulate" not in c]

    def test_success_moves_the_file_and_clears_staging(self):
        res = self.run_it()
        self.assertTrue(res["ok"])
        self.assertTrue(Path(res["path"]).is_file())
        self.assertTrue(res["path"].endswith(f"[{VID}].mp4"))
        self.assertFalse((self.dest.parent / ".incoming" / VID).exists())
        self.assertTrue(self.run_it()["existing"])

    def test_too_big_at_both_sizes_never_downloads(self):
        self.sizes = {720: 5 * fetch.GB, 480: 2 * fetch.GB}
        res = self.run_it()
        self.assertEqual((res["skipped"], res["kind"]), (True, "size"))
        self.assertEqual(self.downloads(), [])
        self.assertFalse(self.dest.exists())

    def test_480_is_used_when_720_is_too_big(self):
        self.sizes = {720: 5 * fetch.GB, 480: 10}
        self.assertEqual(self.run_it()["height"], 480)

    def test_force_ignores_the_rules(self):
        self.info["duration"] = 8 * HOUR
        self.sizes = {720: 5 * fetch.GB, 480: 10}
        self.assertEqual(self.run_it()["kind"], "length")
        res = self.run_it(force=True)
        self.assertEqual((res["ok"], res["height"]), (True, 720))

    def test_lookup_file_drops_the_default_picks_size(self):
        self.info["filesize_approx"] = 9 * fetch.GB
        seen = []
        real = self.fake

        def spy(cmd, **kw):
            if "--load-info-json" in cmd:
                seen.append(json.loads(Path(cmd[cmd.index("--load-info-json") + 1]).read_text()))
            return real(cmd, **kw)

        self.fake = spy
        self.assertTrue(self.run_it()["ok"])
        self.assertTrue(seen and all("filesize_approx" not in d and d["formats"] for d in seen))

    def test_dry_run_downloads_nothing(self):
        self.assertTrue(self.run_it(dry_run=True)["dry_run"])
        self.assertEqual(self.downloads(), [])

    def test_hidden_reasons_are_reported(self):
        self.info = {"title": "", "formats": []}
        for warning in ("WARNING: [youtube] Video unavailable. This video is no longer available because the "
                        "YouTube account associated with this video has been terminated.",
                        "WARNING: [youtube] Sign in to confirm you're not a bot"):
            with mock.patch.object(fetch, "run_watched",
                                   lambda *_a, w=warning, **_k: (0, json.dumps(self.info), w + "\n", "")):
                res = fetch.yt_download_video(VID, self.dest)
            self.assertFalse(res["ok"])
            self.assertEqual(res["reason"], warning.replace("WARNING", "ERROR"))

    def test_no_file_is_a_failure_not_a_success(self):
        self.write = False
        res = self.run_it()
        self.assertFalse(res["ok"])
        self.assertNotIn("skipped", res)


if __name__ == "__main__":
    unittest.main()
