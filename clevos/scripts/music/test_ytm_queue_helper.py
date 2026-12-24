#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_ytm_queue_helper.py"""
from __future__ import annotations

import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))


def load(name: str, file: str):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


helper = load("ytm_queue_helper", "ytm-queue-helper.py")
finder = load("slskd_album_finder", "slskd-album-finder.py")

UNAVAILABLE = "ERROR: [youtube] 5vFO5C7T7PU: Video unavailable. This video is not available"
TERMINATED = ("ERROR: [youtube] gSYdMbKZzsE: Video unavailable. This video is no longer available because "
              "the YouTube account associated with this video has been terminated.")
PRIVATE = "ERROR: [youtube] x9WZSwUOvAw: Private video. If the owner of this video has granted you access, please sign in."
OK_ROW = {"title": "A Seagull's Tale", "author": "Gandalf - Topic"}


class ClassifyFailureTest(unittest.TestCase):
    def test_unavailable_but_oembed_answers_is_locked(self):
        self.assertEqual(helper.classify_failure(UNAVAILABLE, OK_ROW, False), "locked")

    def test_unavailable_and_oembed_404_or_401_is_gone(self):
        for code in (404, 401):
            row = {"title": "", "author": "", "http": code}
            self.assertEqual(helper.classify_failure(UNAVAILABLE, row, False), "gone")

    def test_terminated_account_is_gone_without_oembed(self):
        self.assertEqual(helper.classify_failure(TERMINATED, {}, False), "gone")
        self.assertEqual(helper.classify_failure("ERROR: This video has been removed by the uploader", {}, False), "gone")

    def test_private_video_is_gone_unless_it_is_our_upload(self):
        self.assertEqual(helper.classify_failure(PRIVATE, {}, False), "gone")
        self.assertEqual(helper.classify_failure(PRIVATE, {}, True), "failed")

    def test_unknown_oembed_or_other_errors_stay_failed(self):
        self.assertEqual(helper.classify_failure(UNAVAILABLE, {}, False), "failed")
        self.assertEqual(helper.classify_failure("ERROR: Unable to create directory", {}, False), "failed")

    def test_bot_checks_are_not_gone(self):
        self.assertTrue(helper.BLOCKED_RE.search("Sign in to confirm you're not a bot"))
        self.assertFalse(helper.BLOCKED_RE.search(PRIVATE))


class PriorityTest(unittest.TestCase):
    def setUp(self):
        self.slots = helper.priority_slots(helper.DEFAULT_CONFIG)

    def test_default_has_ambient_slot(self):
        self.assertEqual(self.slots[:2], [["Thumbs"], ["Casual"]])
        self.assertIn("Ambient", self.slots[2])
        self.assertEqual(self.slots[-1], ["Favorites"])

    def test_ranks_slots_then_rest_by_size(self):
        sizes = {"Casual": 1000, "Ambient": 264, "Other": 396, "Tiny": 3, "Big": 900}
        ranks = helper.playlist_ranks(self.slots, sizes)
        self.assertEqual(ranks["Thumbs"], 0)
        self.assertEqual(ranks["Ambient"], ranks["Ambient guitar textures, relaxing, meditative, inspiring."])
        n = len(self.slots)
        self.assertEqual((ranks["Big"], ranks["Other"], ranks["Tiny"]), (n, n + 1, n + 2))
        self.assertNotIn("Big", helper.playlist_ranks(self.slots, sizes, rest=False))

    def test_queue_rank_orders_no_playlist_last(self):
        q = SimpleNamespace(ranks=lambda: {"Thumbs": 0, "Casual": 1, "Big": 2})
        rank = lambda pls: helper.Queue.rank(q, {"playlists": pls})  # noqa: E731
        self.assertEqual(rank(["Big", "Casual"]), 1)
        self.assertEqual(rank(["Unknown"]), 3)
        self.assertEqual(rank([]), 4)

    def test_display_truncates(self):
        shown = helper.priority_display(self.slots, True)
        self.assertEqual(shown[:3], ["Thumbs", "Casual", "Ambient"])
        self.assertEqual(shown[-2:], [f"+{len(self.slots) - 5} more", "rest by size"])
        self.assertEqual(helper.priority_display([["Thumbs"], ["Casual"]], False), ["Thumbs", "Casual"])


class VideoGameSkipTest(unittest.TestCase):
    def test_game_playlist_and_title_are_skipped(self):
        self.assertEqual(helper.vgm_skip_reason("aaaaaaaaaaa", ["VGM"], "Ocean Song"), "video game song")
        self.assertEqual(
            helper.vgm_skip_reason("bbbbbbbbbbb", ["Intense"], "ActRaiser (SNES) - Opening"),
            "video game song",
        )
        self.assertEqual(
            helper.vgm_skip_reason("ccccccccccc", ["Relax"], "Lightning’s Theme (Final Fantasy XIII)"),
            "video game song",
        )

    def test_ordinary_songs_and_film_scores_stay(self):
        self.assertEqual(helper.vgm_skip_reason("ddddddddddd", ["Katie"], "Genesis - Mama", "Genesis"), "")
        self.assertEqual(
            helper.vgm_skip_reason(
                "eeeeeeeeeee", ["VGM"], 'Malcolm\'s Journey (From "The Lost World: Jurassic Park" Soundtrack)',
            ),
            "",
        )
        self.assertEqual(
            helper.vgm_skip_reason("fffffffffff", ["VG Remixes", "Time lapse"], "Crystal Skies - Nigel Stanford - 4k TimeLapse"),
            "",
        )
        self.assertEqual(
            helper.vgm_skip_reason(
                "ggggggggggg", ["Teenage Mutant Ninja Turtles (1990) Soundtrack"],
                "Hidden Turtles", "John DuPrez", "Teenage Mutant Ninja Turtles Original 1990 Motion Picture Soundtrack",
            ),
            "",
        )
        self.assertEqual(
            helper.vgm_skip_reason("hhhhhhhhhhh", ["Barbarbar"], "Return to Slumber", "SIE Sound Team",
                                   "Demon's Souls Original Soundtrack"),
            "video game song",
        )
        self.assertEqual(
            helper.vgm_skip_reason("iiiiiiiiiii", ["Biking"], "Chain Reaction", "", "SimCity 4 (Original Soundtrack)"),
            "video game song",
        )
        self.assertEqual(
            helper.vgm_skip_reason("jjjjjjjjjjj", ["VG Remixes"], "R-Type Final - Original soundtrack"),
            "video game song",
        )


class SoulseekRoutingTest(unittest.TestCase):
    def item(self, **kw):
        base = {"videoId": "5vFO5C7T7PU", "title": "", "artist": "", "album": "", "playlists": ["Casual"]}
        return {**base, **kw}

    def test_entry_uses_topic_author_and_catalog_album(self):
        e = helper.soulseek_entry(self.item(album="Echoes of Light"), OK_ROW, UNAVAILABLE)
        self.assertEqual((e["id"], e["kind"], e["status"]), ("ytm-5vFO5C7T7PU", "track", "pending"))
        self.assertEqual((e["artist"], e["album"], e["todo_tracks"]), ("Gandalf", "Echoes of Light", ["A Seagull's Tale"]))
        self.assertEqual(e["query"], "Gandalf A Seagull's Tale")
        for key in ("chosen", "candidates", "transfers", "download_dir", "error", "history", "priority"):
            self.assertIn(key, e)

    def test_entry_needs_a_title(self):
        self.assertIsNone(helper.soulseek_entry(self.item(), {"title": "", "author": "X - Topic"}))

    def test_route_merges_into_idle_finder_queue_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            saved = helper.ALBUM_QUEUE, helper.ALBUM_INBOX, helper.FINDER_PID
            helper.ALBUM_QUEUE, helper.ALBUM_INBOX, helper.FINDER_PID = tmp / "q.json", tmp / "inbox.jsonl", tmp / "pid"
            try:
                helper.ALBUM_QUEUE.write_text(json.dumps({"config": {}, "albums": [{"id": "thumbs-1-x"}]}))
                entry = helper.soulseek_entry(self.item(), OK_ROW)
                helper.route_to_soulseek([entry])
                helper.route_to_soulseek([entry])
                ids = [a["id"] for a in json.loads(helper.ALBUM_QUEUE.read_text())["albums"]]
                self.assertEqual(ids, ["thumbs-1-x", "ytm-5vFO5C7T7PU"])
                self.assertFalse(helper.ALBUM_INBOX.exists())
            finally:
                helper.ALBUM_QUEUE, helper.ALBUM_INBOX, helper.FINDER_PID = saved

    def test_settle_marks_gone_with_reason(self):
        item = self.item(reason=TERMINATED, status="downloading")
        helper.Queue.settle(None, item, "gone", {})
        self.assertEqual(item["status"], "gone")
        self.assertTrue(item["reason"].startswith("gone: "))
        item = self.item(reason=UNAVAILABLE)
        helper.Queue.settle(None, item, "locked", OK_ROW)
        self.assertEqual((item["status"], item["oembed"], item["oembed_author"]), ("locked", 200, "Gandalf - Topic"))
        self.assertEqual(item["title"], "A Seagull's Tale")

    def test_probe_uses_topic_channel_as_artist(self):
        probe = helper.Queue.probe_of(self.item(title="Dust", oembed_author="Ott - Topic"))
        self.assertEqual(probe["artist"], "Ott")


class FinderTrackTest(unittest.TestCase):
    def track(self):
        return helper.soulseek_entry({"videoId": "abcdefghijk", "title": "Circuit Boarding", "artist": "",
                                      "album": "", "playlists": []}, {"title": "", "author": "Bluetech - Topic"})

    def test_bootstrap_keeps_routed_tracks(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            todo = tmp / "todo.md"
            todo.write_text("## 1. From Thumbs\n\n### 1. Some Album\n- Artist: Someone\n", encoding="utf-8")
            queue = tmp / "q.json"
            queue.write_text(json.dumps({"albums": [self.track()]}), encoding="utf-8")
            data = finder.load_or_bootstrap(queue, todo)
            self.assertEqual([a["id"] for a in data["albums"]], ["thumbs-1-some-album", "ytm-abcdefghijk"])

    def test_merge_inbox_dedupes(self):
        with tempfile.TemporaryDirectory() as tmp:
            inbox = Path(tmp) / "inbox.jsonl"
            line = json.dumps(self.track()) + "\n"
            inbox.write_text(line + line + "not json\n", encoding="utf-8")
            data = {"albums": []}
            self.assertEqual(finder.merge_inbox(data, inbox), 1)
            self.assertEqual(finder.merge_inbox(data, inbox), 0)

    def test_tracks_never_fall_back_to_youtube_or_disk_guesses(self):
        t = self.track()
        self.assertIsNone(finder.try_youtube_fallback({"albums": [t]}, t, Path("/nonexistent/q.json")))
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp) / "Anything"
            d.mkdir()
            (d / "01 song.mp3").write_bytes(b"x")
            self.assertEqual(finder.detect_completed_on_disk({"albums": [t]}, Path(tmp)), 0)
            self.assertIsNone(finder.find_download_dir(t, Path(tmp)))

    def test_track_picks_one_file_and_scores_without_count_penalty(self):
        t = self.track()
        files = [{"filename": f"@@u\\Bluetech\\Prima Materia\\{n:02d} {name}.mp3", "size": 5_000_000 + n}
                 for n, name in enumerate(["Intro", "Circuit Boarding", "Dust", "Aya", "Om", "Rain"])]
        files.append({"filename": "@@u\\Bluetech\\Prima Materia\\02 Circuit Boarding.flac", "size": 30_000_000})
        self.assertEqual([finder.basename(f["filename"]) for f in finder.track_files(t, files, True)],
                         ["02 Circuit Boarding.flac"])
        folder = {"user": "u", "folder": "@@u\\Bluetech\\Prima Materia", "files": files, "free": 1, "speed": 0}
        self.assertGreaterEqual(finder.score_folder(t, folder, True), 8)


if __name__ == "__main__":
    unittest.main()
