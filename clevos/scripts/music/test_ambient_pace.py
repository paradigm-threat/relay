#!/usr/bin/env python3
"""~/.local/share/clevos/music/audio-venv/bin/python -m unittest clevos/scripts/music/test_ambient_pace.py"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_features as af  # noqa: E402

SR = af.SR


def tone_notes(rate: float, secs: float = 20.0, level: float = 0.2) -> np.ndarray:
    """Soft decaying notes at a steady rate, each a different pitch from the one before."""
    y = np.zeros(int(secs * SR), dtype=np.float64)
    size = int(min(0.6, 1.5 / rate) * SR)
    t = np.arange(size) / SR
    shape = np.minimum(1, t / 0.01) * np.exp(-3 * t * rate / 1.5) * np.minimum(1, (size - np.arange(size)) / 400)
    for k in range(int(secs * rate)):
        start = int(k * SR / rate)
        f = 330.0 * 2 ** ([0, 4, 7, 11, 14][k % 5] / 12)
        n = min(size, y.size - start)
        y[start:start + n] += level * (shape * (np.sin(2 * np.pi * f * t) + 0.4 * np.sin(4 * np.pi * f * t)))[:n]
    return y.astype(np.float32)


def vibrato_pad(secs: float = 20.0) -> np.ndarray:
    t = np.arange(int(secs * SR)) / SR
    return sum(0.08 * np.sin(2 * np.pi * f * t + 2.0 * np.sin(2 * np.pi * 5.5 * t)) for f in (330.0, 415.0, 494.0)).astype(np.float32)


def drums(secs: float = 20.0, level: float = 0.7, every: float = 0.5) -> np.ndarray:
    rng = np.random.default_rng(3)
    y = np.zeros(int(secs * SR), dtype=np.float32)
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    hit = np.sin(2 * np.pi * 70 * t) * np.exp(-25 * t) + 0.6 * rng.standard_normal(n) * np.exp(-60 * t)
    for start in range(0, y.size - n, int(every * SR)):
        y[start:start + n] += (level * hit).astype(np.float32)
    return y


def pace(**kw) -> dict:
    return {"note_rate": 3.0, "note_rate_busy": 4.0, "fast_run_s": 1.0, "hit_rate": 0.0, "hit_cover": 0.0, "kick_db": -99.0, **kw}


class NoteDensity(unittest.TestCase):
    def rate(self, y):
        return len(af.note_onsets(y)[0]) / (y.size / SR)

    def test_vibrato_in_a_held_chord_is_not_notes(self):
        self.assertLess(self.rate(vibrato_pad()), 0.5)

    def test_known_rates_are_recovered(self):
        for want in (2, 5, 10):
            with self.subTest(rate=want):
                self.assertAlmostEqual(self.rate(tone_notes(want)), want, delta=0.15 * want)

    def test_playback_level_does_not_matter(self):
        self.assertAlmostEqual(self.rate(tone_notes(5, level=0.3)), self.rate(tone_notes(5, level=0.01)), delta=0.3)

    def test_silence_and_empty_input(self):
        self.assertEqual(len(af.note_onsets(np.zeros(SR * 4, dtype=np.float32))[0]), 0)
        self.assertEqual(af.pace_stats([], 30)["note_rate_busy"], 0.0)

    def test_busy_passage_shows_when_the_average_is_slow(self):
        times = np.concatenate([np.arange(0, 80, 1.0), np.arange(80, 100, 0.1)])
        got = af.pace_stats(times, 100)
        self.assertLess(got["note_rate"], 3.0)
        self.assertGreater(got["note_rate_busy"], af.PACE_MAX_BUSY)
        self.assertAlmostEqual(got["fast_run_s"], 19.9, delta=0.2)


class Drums(unittest.TestCase):
    def cover(self, y):
        return af.hit_stats(af.drum_hits(y), y.size / SR)["hit_cover"]

    def test_loud_drums_cover_the_song_and_buried_ones_do_not(self):
        self.assertGreater(self.cover(vibrato_pad() + drums()), 0.9)
        self.assertLess(self.cover(vibrato_pad() + drums(level=0.01)), 0.1)
        self.assertEqual(self.cover(vibrato_pad()), 0.0)

    def test_soft_or_sparse_percussion_is_allowed(self):
        self.assertTrue(af.soft_ambient(pace(hit_cover=0.9, hit_rate=1.0), 0.04)[0])
        self.assertTrue(af.soft_ambient(pace(hit_cover=0.2, hit_rate=0.2), 0.15)[0])

    def test_a_slow_song_with_heavy_drums_fails(self):
        keep, why = af.soft_ambient(pace(note_rate=1.0, note_rate_busy=1.5, hit_cover=0.9, hit_rate=1.5), 0.12)
        self.assertFalse(keep)
        self.assertIn("drums", why[0])

    def test_a_heavy_low_end_lowers_the_drum_limit(self):
        self.assertFalse(af.soft_ambient(pace(hit_cover=0.9, hit_rate=1.5, kick_db=12.0), 0.075)[0])
        self.assertTrue(af.soft_ambient(pace(hit_cover=0.9, hit_rate=1.5, kick_db=2.0), 0.075)[0])


class Rule(unittest.TestCase):
    def test_pace_limits(self):
        self.assertTrue(af.soft_ambient(pace(note_rate_busy=af.PACE_MAX_BUSY), 0.02)[0])
        self.assertFalse(af.soft_ambient(pace(note_rate_busy=af.PACE_MAX_BUSY + 0.25), 0.02)[0])
        self.assertFalse(af.soft_ambient(pace(fast_run_s=af.PACE_MAX_RUN_S + 1), 0.02)[0])

    def test_action_titles(self):
        for title in ("Battle with Magus", "Mini-Boss", "Boss 3", "Fortress (Hurry Up)", "The Dreadful Fight", "BATTLE 2"):
            with self.subTest(title=title):
                self.assertTrue(af.action_title(title))

    def test_titles_that_only_look_like_action(self):
        for title in ("After the Battle", "Room Before Boss", "Before the Final Battle", "Bossa Nova", "Embossed", "Track 12", "Castle", "", None):
            with self.subTest(title=title):
                self.assertEqual(af.action_title(title), "")


class ReferenceSongs(unittest.TestCase):
    """Recorded measurements of two Chrono Trigger songs named by the user."""

    FOREST = {"note_rate": 4.72, "note_rate_busy": 6.0, "fast_run_s": 3.39, "hit_rate": 0.58, "hit_cover": 0.417, "kick_db": -2.5}
    MAGUS = {"note_rate": 4.72, "note_rate_busy": 8.25, "fast_run_s": 2.77, "hit_rate": 1.21, "hit_cover": 0.634, "kick_db": 1.2}

    def test_secret_of_the_forest_qualifies(self):
        self.assertEqual(af.soft_ambient(self.FOREST, 0.033, "Secret of the Forest"), (True, []))

    def test_battle_with_magus_fails_on_sound_alone(self):
        keep, why = af.soft_ambient(self.MAGUS, 0.097, "Track 12")
        self.assertFalse(keep)
        self.assertTrue(any("drums" in w for w in why))

    def test_battle_with_magus_also_fails_on_title(self):
        self.assertIn("action title (battle)", af.soft_ambient(self.MAGUS, 0.097, "Battle with Magus")[1])


if __name__ == "__main__":
    unittest.main()
