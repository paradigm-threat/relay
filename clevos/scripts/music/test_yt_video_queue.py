#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_yt_video_queue.py"""
from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("yt_video_queue", HERE / "yt-video-queue.py")
q = importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)

NOW = 1_800_000_000.0
GB = q.fetch.GB


def item(vid: str, *playlists: str, **kw) -> dict:
    return {"id": vid, "title": vid, "playlists": list(playlists), "status": "queued", "reason": "",
            "upload": "", "attempts": 0, "seq": 0, "duration": 0, **kw}


def state_with(*items: dict) -> dict:
    return {**q.empty_state(), "items": {it["id"]: it for it in items}}


class OrderTest(unittest.TestCase):
    def test_toddler_then_baby_and_alena_then_the_rest(self):
        st = state_with(item("d", "Saturn"), item("c", "Alena Flower Girl"), item("b", "Baby Rain"),
                        item("a", "Toddler Time"), item("e", "eqc"))
        self.assertEqual([it["id"] for it in q.ordered(st["items"])], ["a", "c", "b", "e", "d"])
        self.assertEqual(q.next_item(st, NOW)["id"], "a")

    def test_an_item_waiting_to_retry_does_not_block_the_queue(self):
        st = state_with(item("a", "Toddler Time", retry_at=NOW + 60), item("b", "Saturn"))
        self.assertEqual(q.next_item(st, NOW)["id"], "b")

    def test_catalog_and_bunny_folder(self):
        self.assertEqual(q.repo_for(["Watch later", "Toddler Time"]), q.ALENA_REPO)
        self.assertEqual(q.repo_for(["Watch later"]), q.OTHER_REPO)
        self.assertEqual(q.remote_for(["Baby Rain"], "x", ".MP4"), "alena/x.mp4")
        self.assertEqual(q.remote_for(["Saturn"], "x", ".webm"), "youtube/x.webm")

    def test_existing_folder_names_are_reused(self):
        have = ["BabyBedTime", "ToddlerLearn"]
        self.assertEqual(q.folder_for("Toddler Learn", have), "ToddlerLearn")
        self.assertEqual(q.folder_for("Baby Bedtime", have), "BabyBedTime")
        self.assertEqual(q.folder_for("Toddler Time", have), "Toddler Time")
        self.assertNotIn("/", q.folder_for("Thanks/Giving", have))


class SettleTest(unittest.TestCase):
    def settle(self, res, it=None, oembed=None):
        it = it or item("a", "Toddler Time")
        st = state_with(it)
        return q.settle(st, it, res, NOW, oembed=lambda _v: oembed or {}), it, st

    def test_done_records_file_and_counts_toward_the_day(self):
        status, it, st = self.settle({"ok": True, "path": str(q.HD / "Videos/Youtube/T/a.mp4"), "bytes": 5})
        self.assertEqual((status, it["path"], st["done_today"]), ("done", "Videos/Youtube/T/a.mp4", 1))
        self.assertTrue(NOW + 45 <= st["next_at"] <= NOW + 120)

    def test_skip_keeps_the_reason(self):
        status, it, _ = self.settle({"ok": False, "skipped": True, "kind": "size", "reason": "2 GB", "bytes": 9})
        self.assertEqual((status, it["kind"], it["reason"]), ("skipped", "size", "2 GB"))

    def test_bot_check_backs_off_and_third_one_pauses(self):
        it = item("a", "Toddler Time")
        st = state_with(it)
        res = {"ok": False, "reason": "ERROR: Sign in to confirm you're not a bot"}
        for strikes, hours in ((1, 1), (2, 2), (3, 4)):
            self.assertEqual(q.settle(st, it, res, NOW), "queued")
            self.assertEqual((st["strikes"], st["backoff_until"]), (strikes, NOW + 3600 * hours))
        self.assertTrue(st["paused"])
        self.assertEqual(it["attempts"], 0)

    def test_age_check_is_about_the_video_not_a_strike(self):
        status, _, st = self.settle({"ok": False, "reason": "ERROR: Sign in to confirm your age"})
        self.assertEqual((status, st["strikes"], st["backoff_until"]), ("failed", 0, 0))

    def test_blocked_video_lets_the_next_one_go_first(self):
        a, b = item("a", "Toddler Time"), item("b", "Saturn")
        st = state_with(a, b)
        q.settle(st, a, {"ok": False, "reason": "HTTP Error 403: Forbidden"}, NOW)
        self.assertEqual(q.next_item(st, NOW + 3600)["id"], "b")

    def test_network_trouble_is_not_held_against_the_video(self):
        status, it, st = self.settle({"ok": False, "reason": "Temporary failure in name resolution"})
        self.assertEqual((status, it["attempts"], st["backoff_until"]), ("queued", 0, NOW + 600))

    def test_removed_video_is_gone(self):
        status, _, _ = self.settle({"ok": False, "reason": "ERROR: Video unavailable"}, oembed={"http": 404})
        self.assertEqual(status, "gone")

    def test_other_failures_retry_three_times(self):
        it = item("a", "Toddler Time")
        st = state_with(it)
        got = [q.settle(st, it, {"ok": False, "reason": "odd"}, NOW, oembed=lambda _v: {}) for _ in range(3)]
        self.assertEqual(got, ["queued", "queued", "failed"])


class WaitTest(unittest.TestCase):
    def test_reasons_to_wait(self):
        st = q.empty_state()
        self.assertLessEqual(q.wait_until(st, NOW, 500)[0], NOW)
        self.assertIn("not mounted", q.wait_until(st, NOW, 0)[1])
        self.assertIn("GB free", q.wait_until(st, NOW, 199)[1])
        self.assertIn("daily limit", q.wait_until(
            {**st, "day": q.date.today().isoformat(), "done_today": 400}, NOW, 500)[1])
        self.assertEqual(q.wait_until({**st, "paused": True}, NOW, 500)[1], "paused")


class UploadTest(unittest.TestCase):
    def test_same_limits_as_downloads(self):
        base = {"path": "Videos/Youtube/x.mp4", "status": "done"}
        self.assertIn("limit 1 GB", q.upload_skip(item("a", "Toddler Time", bytes=2 * GB, **base)))
        self.assertEqual(q.upload_skip(item("a", "Baby Rain", bytes=2 * GB, **base)), "")
        self.assertIn("h long", q.upload_skip(item("a", "Baby Rain", bytes=1, duration=30000, **base)))
        self.assertEqual(q.upload_skip(item("a", "Toddler Time", bytes=2 * GB, allow=True, **base)), "")

    def test_signed_link(self):
        env = {"BUNNY_CDN_TOKEN_KEY": "key", "BUNNY_CDN_HOST": "v.example"}
        link = q.bunny.video_link(env, "alena/a b.mp4", valid_secs=10, now=100)
        self.assertTrue(link.startswith("https://v.example/alena/a%20b.mp4?token="))
        self.assertTrue(link.endswith("&expires=110"))
        self.assertNotIn("=", link.split("token=")[1].split("&")[0])


class RecordTest(unittest.TestCase):
    def test_video_replaces_sound_only_copy_and_keeps_its_id(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(q, "ALENA_REPO", Path(tmp)):
            meta = Path(tmp) / "data/a/meta.yaml"
            meta.parent.mkdir(parents=True)
            (Path(tmp) / "catalog").mkdir()
            meta.write_text('id: 7\ntitle: ""\npath: "Videos/Youtube-audio/a.mp3"\nplaylists: "Toddler Time | Mix"\n')
            it = item("a", "Toddler Time", status="done", path="Videos/Youtube/Toddler Time/a.mp4")
            it["status"] = "done"
            q.record(it, {"title": 'Say "Hi"', "channel": "C", "duration": 61.5}, "abc")
            got = q.catalog.read_fields(meta)
        self.assertEqual((got["id"], got["title"], got["duration_ms"]), ("7", 'Say "Hi"', "61500"))
        self.assertEqual(got["path"], "Videos/Youtube/Toddler Time/a.mp4")
        self.assertEqual(got["audio_path"], "Videos/Youtube-audio/a.mp3")
        self.assertEqual((got["playlists"], got["content_sha256"]), ("Toddler Time | Mix", "abc"))


if __name__ == "__main__":
    unittest.main()
