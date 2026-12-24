"""python3 -m unittest scripts/music/test_artist_credit.py"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from artist_credit import dedupe_artist


class DedupeArtistTest(unittest.TestCase):
    def test_youtube_repeats_the_same_composer(self):
        self.assertEqual(
            dedupe_artist("Nobuo Uematsu, Nobuo Uematsu, Nobuo Uematsu"),
            "Nobuo Uematsu",
        )

    def test_keeps_distinct_names_and_first_spelling(self):
        self.assertEqual(
            dedupe_artist("Kings Of Convenience, Kings of Convenience"),
            "Kings Of Convenience",
        )
        self.assertEqual(
            dedupe_artist("Seatbelts, Yoko Kanno, yoko kanno"),
            "Seatbelts, Yoko Kanno",
        )

    def test_does_not_split_ampersand_credits(self):
        self.assertEqual(
            dedupe_artist("Gregory Alper & Jeehun Hwang, Gregory Alper & Jeehun Hwang"),
            "Gregory Alper & Jeehun Hwang",
        )

    def test_strips_topic_suffix(self):
        self.assertEqual(dedupe_artist("Side Liner - Topic"), "Side Liner")

    def test_leaves_a_single_credit_alone(self):
        self.assertEqual(dedupe_artist("Nobuo Uematsu"), "Nobuo Uematsu")
        self.assertEqual(dedupe_artist(""), "")


if __name__ == "__main__":
    unittest.main()
