#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_move_youtube_videos.py"""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load():
    spec = importlib.util.spec_from_file_location("move_youtube_videos", HERE / "move-youtube-videos.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


move = load()
KINDS = {
    "Toddler Learn": {"kind": "video"},
    "Hi, Alena": {"kind": "music"},
    "VGM": {"kind": "music"},
}


class DecisionTest(unittest.TestCase):
    def test_non_music_category_moves(self):
        fields = {"youtube_id": "abcdefghijk", "playlists": "Toddler Learn", "content_kind": "track"}
        self.assertEqual(move.decision(fields, "Education", KINDS), "move")

    def test_miscategorized_soundtrack_on_music_playlist_stays(self):
        fields = {"youtube_id": "abcdefghijk", "playlists": "VGM", "content_kind": "track"}
        self.assertEqual(move.decision(fields, "Gaming", KINDS), "keep")

    def test_music_game_ost_stays(self):
        fields = {"youtube_id": "abcdefghijk", "playlists": "VGM", "content_kind": "track"}
        self.assertEqual(move.decision(fields, "Music", KINDS), "keep")

    def test_takeout_video_moves(self):
        fields = {"content_kind": "video", "source": "takeout", "playlists": ""}
        self.assertEqual(move.decision(fields, "", KINDS), "move")

    def test_unclassified_music_playlist_stays_reported(self):
        fields = {"youtube_id": "abcdefghijk", "playlists": "Hi, Alena", "content_kind": "track", "_key": "abcdefghijk"}
        self.assertEqual(move.decision(fields, "", KINDS), "unclassified")

    def test_unclassified_video_playlist_stub_moves(self):
        fields = {"youtube_id": "abcdefghijk", "playlists": "Toddler Learn", "content_kind": "track"}
        self.assertEqual(move.decision(fields, "", KINDS), "move")


if __name__ == "__main__":
    unittest.main()
