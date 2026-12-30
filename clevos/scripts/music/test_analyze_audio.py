#!/usr/bin/env python3
"""~/.local/share/clevos/music/audio-venv/bin/python -m unittest clevos/scripts/music/test_analyze_audio.py"""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_features as af  # noqa: E402

SR = af.SR
BLOCK = af.BLOCK_S * SR
rng = np.random.default_rng(7)


def pad(n: int) -> np.ndarray:
    """Soft sustained chord with a slow swell: no beat, little bass."""
    t = np.arange(n) / SR
    swell = 0.6 + 0.4 * np.sin(2 * np.pi * 0.05 * t)
    tone = sum(np.sin(2 * np.pi * f * t) for f in (440.0, 554.4, 659.3)) / 3
    return (0.08 * swell * tone + 0.002 * rng.standard_normal(n)).astype(np.float32)


def clicks(n: int, bpm: float = 120.0) -> np.ndarray:
    """Noise-burst hits on every beat, like a hi-hat/snare pattern."""
    y = np.zeros(n, dtype=np.float32)
    hit = (rng.standard_normal(int(0.03 * SR)) * np.exp(-np.linspace(0, 8, int(0.03 * SR)))).astype(np.float32)
    step = int(SR * 60 / bpm)
    for start in range(0, n - hit.size, step):
        y[start:start + hit.size] += 0.5 * hit
    return y


def kicks(n: int, bpm: float = 120.0) -> np.ndarray:
    """50 Hz decaying thump on every beat."""
    y = np.zeros(n, dtype=np.float32)
    k = int(0.25 * SR)
    t = np.arange(k) / SR
    thump = (np.sin(2 * np.pi * 50 * t) * np.exp(-t * 18)).astype(np.float32)
    step = int(SR * 60 / bpm)
    for start in range(0, n - k, step):
        y[start:start + k] += 0.7 * thump
    return y


def track(blocks: list[np.ndarray]) -> dict:
    feats = [af.block_features(b) for b in blocks]
    return af.aggregate_blocks([f for f in feats if f is not None])


class SignalFeatures(unittest.TestCase):
    def test_click_track_is_a_steady_beat(self):
        stats = track([pad(BLOCK) + clicks(BLOCK)] * 2)
        self.assertEqual(stats["steady_frac"], 1.0)
        self.assertAlmostEqual(stats["tempo"] / 120.0, 1.0, delta=0.05)
        self.assertIn(af.derive_words(stats, {})["beat"], ("steady", "driving"))
        self.assertEqual(af.derive_words(stats, {})["ambient_fit"], "unfit")

    def test_pad_has_no_beat(self):
        stats = track([pad(BLOCK)] * 2)
        self.assertEqual(stats["steady_frac"], 0.0)
        words = af.derive_words(stats, {})
        self.assertEqual(words["beat"], "none")
        self.assertEqual(words["ambient_fit"], "fit", words["reason"])

    def test_kick_on_the_beat_is_rhythmic_bass(self):
        stats = track([pad(BLOCK) + kicks(BLOCK)] * 2)
        self.assertGreater(stats["low_ratio_p50"], af.BASS_RHYTHMIC_LOW)
        self.assertGreater(stats["bass_pulse_p50"], af.BASS_RHYTHMIC_PULSE)
        self.assertEqual(af.derive_words(stats, {})["bass"], "rhythmic")

    def test_drum_section_shows_in_steady_share(self):
        calm = pad(BLOCK)
        stats = track([calm, calm, calm, calm + clicks(BLOCK)])
        self.assertEqual(stats["steady_frac"], 0.25)

    def test_silence_is_skipped(self):
        self.assertIsNone(af.block_features(np.zeros(BLOCK, dtype=np.float32)))
        self.assertEqual(af.aggregate_blocks([])["blocks"], 0)
        self.assertEqual(af.derive_words({"blocks": 0}, {})["ambient_fit"], "borderline")


def calm_stats(**over) -> dict:
    stats = {"blocks": 6, "steady_frac": 0.0, "tempo": 80.0, "perc_ratio_p50": 0.03, "low_ratio_p50": 0.08,
             "bass_pulse_p50": 0.1, "loud_db_p50": -28.0, "onset_rate_p50": 1.0}
    stats.update(over)
    return stats


def ast(**fracs) -> dict:
    return {g: {"mean": f, "max": f, "frac": f} for g, f in fracs.items()}


class Words(unittest.TestCase):
    def test_calm_instrumental_fits(self):
        self.assertEqual(af.derive_words(calm_stats(), {}),
                         {"beat": "none", "bass": "soft", "vocals": "instrumental", "energy": "calm",
                          "ambient_fit": "fit", "reason": "", "casual_fit": "too_ambient",
                          "casual_confidence": "high", "casual_reason": "no beat, calm, instrumental"})

    def test_casual_fit(self):
        def cf(stats, a=None):
            return af.derive_words(stats, a or {})
        # Slow light percussion is still background music, but less certain.
        w = cf(calm_stats(steady_frac=0.12, tempo=80))
        self.assertEqual((w["casual_fit"], w["casual_confidence"]), ("too_ambient", "medium"))
        self.assertIn("light, slow percussion", w["casual_reason"])
        # Anything with a real beat, vocals, a pulsing bass or energy belongs in Casual.
        self.assertEqual(cf(calm_stats(steady_frac=0.12, tempo=120))["casual_fit"], "fit")
        self.assertEqual(cf(calm_stats(), ast(drums=0.6))["casual_fit"], "fit")
        self.assertEqual(cf(calm_stats(), ast(vocals=0.5))["casual_fit"], "fit")
        self.assertEqual(cf(calm_stats(low_ratio_p50=0.3, bass_pulse_p50=0.6))["casual_fit"], "fit")
        loud_pulse = calm_stats(loud_db_p50=-10, pulse_p50=0.6, perc_ratio_p50=0.2, steady_frac=0.12, tempo=90)
        self.assertEqual(cf(loud_pulse)["casual_fit"], "fit")
        # AudioSet's ambient/new-age labels are mentioned when present.
        self.assertIn("ambient/new-age in 50%", cf(calm_stats(), ast(ambient=0.5))["casual_reason"])
        self.assertEqual(af.derive_words({"blocks": 0}, {})["casual_fit"], "fit")

    def test_light_percussion_is_allowed_but_flagged_borderline(self):
        w = af.derive_words(calm_stats(steady_frac=0.12), {})
        self.assertEqual(w["beat"], "light")
        self.assertEqual(w["ambient_fit"], "borderline")

    def test_drums_from_audioset_alone_make_a_beat(self):
        w = af.derive_words(calm_stats(), ast(drums=0.6))
        self.assertEqual(w["beat"], "steady")
        self.assertEqual(w["ambient_fit"], "unfit")

    def test_driving(self):
        w = af.derive_words(calm_stats(steady_frac=0.8, tempo=128, perc_ratio_p50=0.35, loud_db_p50=-10), {})
        self.assertEqual((w["beat"], w["energy"]), ("driving", "high"))

    def test_vocals_and_speech(self):
        self.assertEqual(af.derive_words(calm_stats(), ast(vocals=0.5))["vocals"], "vocal")
        w = af.derive_words(calm_stats(), ast(speech=0.6, vocals=0.1))
        self.assertEqual(w["vocals"], "speech")
        self.assertIn("speech in 60%", w["reason"])
        self.assertEqual(af.derive_words(calm_stats(), ast(vocals=0.1))["ambient_fit"], "borderline")

    def test_bass_levels(self):
        self.assertEqual(af.derive_words(calm_stats(low_ratio_p50=0.01), {})["bass"], "none")
        self.assertEqual(af.derive_words(calm_stats(low_ratio_p50=0.5), {})["bass"], "heavy")
        self.assertEqual(af.derive_words(calm_stats(low_ratio_p50=0.3, bass_pulse_p50=0.6), {})["bass"], "rhythmic")

    def test_bass_alone_is_not_unfit(self):
        self.assertEqual(af.derive_words(calm_stats(low_ratio_p50=0.5), {})["ambient_fit"], "fit")
        w = af.derive_words(calm_stats(low_ratio_p50=0.3, bass_pulse_p50=0.6), {})
        self.assertEqual((w["ambient_fit"], w["reason"]), ("borderline", "rhythmic bass"))
        w = af.derive_words(calm_stats(low_ratio_p50=0.3, bass_pulse_p50=0.6), ast(drums=0.6))
        self.assertEqual(w["ambient_fit"], "unfit")

    def test_king_crab_battle_is_not_ambient(self):
        """Estradasphere — King Crab Battle: orchestra, no drum-kit lock, dense attacks.

        Stored stats from catalog/audio-features.jsonl (NVKo6AiKAIk). The old scan called
        this too_ambient / borderline because AudioSet never locked onto a drum kit.
        """
        stats = {
            "blocks": 17, "steady_frac": 0.0588, "tempo": 98.7,
            "perc_ratio_p50": 0.2062, "low_ratio_p50": 0.4331, "bass_pulse_p50": 0.1648,
            "loud_db_p50": -10.933, "onset_rate_p50": 3.6, "pulse_p50": 0.2557,
        }
        ast = {"drums": {"best": [0.001, 0.009, 0.047, 0.077, 0.004]}}
        w = af.derive_words(stats, ast)
        self.assertEqual(w["ambient_fit"], "unfit", w["reason"])
        self.assertNotEqual(w["casual_fit"], "too_ambient")

    def test_loud_drone_is_calm(self):
        w = af.derive_words(calm_stats(loud_db_p50=-11, pulse_p50=0.07, perc_ratio_p50=0.02), {})
        self.assertEqual((w["energy"], w["ambient_fit"]), ("calm", "fit"))

    def test_chunk_scores_use_current_threshold(self):
        scores = np.zeros((4, 3), dtype=np.float32)
        scores[:, 1] = [0.9, 0.001, 0.002, 0.4]
        out = af.aggregate_ast(scores, {"vocals": [1, 2]}, ["a", "b", "c"])
        self.assertEqual(out["vocals"]["best"], [0.9, 0.001, 0.002, 0.4])
        self.assertEqual(af._frac(out, "vocals"), 0.5)
        self.assertEqual(out["top"][0][0], "b")

    def test_misfit_score_orders_worst_first(self):
        calm = {"stats": calm_stats(), "ast": {}}
        loud = {"stats": calm_stats(steady_frac=0.9, loud_db_p50=-10), "ast": ast(vocals=0.8)}
        self.assertGreater(af.misfit_score(loud), af.misfit_score(calm))


class Loudness(unittest.TestCase):
    def test_gain_toward_target(self):
        # Desired +6, but max boost is 3 and headroom under -3/−2 safety from peak -10 is 5 → 3.
        self.assertEqual(af.loudness_gain_db(-22.0, -10.0), af.MAX_BOOST_DB)
        # Peak -6 → headroom (-3 - -6 - 2) = 1 dB only.
        self.assertEqual(af.loudness_gain_db(-22.0, -6.0), 1.0)
        # Already near full scale: never boost, even if integrated loudness is low.
        self.assertEqual(af.loudness_gain_db(-30.0, -0.2), 0.0)
        self.assertEqual(af.loudness_gain_db(-30.0, -4.0), 0.0)  # headroom after safety is ≤ 0
        # No measured peak → never boost (safe default).
        self.assertEqual(af.loudness_gain_db(-40.0, None), 0.0)
        # Hot masters come down; the peak ceiling does not undo a cut.
        self.assertEqual(af.loudness_gain_db(-10.0, -0.1), -6.0)
        self.assertEqual(af.loudness_gain_db(None, None), 0.0)

    def test_parse_ebur128_summary(self):
        sample = """
[Parsed_ebur128_0 @ 0x1] Summary:
  Integrated loudness:
    I:         -20.5 LUFS
    Threshold: -30.6 LUFS
  True peak:
    Peak:       -1.4 dBFS
"""
        self.assertEqual(af.parse_ebur128(sample), (-20.5, -1.4))


class Queue(unittest.TestCase):
    def test_tiers(self):
        import analyze_queue as aq
        self.assertEqual(aq.work_tier(None, pending=True, changed=False, signal_v=3), 0)
        self.assertEqual(aq.work_tier(None, pending=False, changed=False, signal_v=3), 1)
        self.assertEqual(aq.work_tier({"v": 2}, pending=False, changed=False, signal_v=3), 2)
        self.assertEqual(aq.work_tier({"signal_v": 3}, pending=False, changed=True, signal_v=3), 2)
        self.assertEqual(aq.work_tier({"signal_v": 3, "lufs_i": -18}, pending=False, changed=False, signal_v=3), 3)
        fresh = {"signal_v": 3, "lufs_i": -16.0, "tuning_class": "440", "analyzed_at": "2020-01-01"}
        self.assertEqual(aq.work_tier(fresh, pending=False, changed=False, signal_v=3), 4)


class ScheduleGate(unittest.TestCase):
    def test_ambient_is_screened_and_casual_keeps_every_track(self):
        import importlib.util
        path = Path(__file__).with_name("build-schedule-m3u.py")
        spec = importlib.util.spec_from_file_location("sched", path)
        sched = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(sched)
        rows = [
            {"id": "fit", "playlists": ["Ambient guitar textures, relaxing, meditative, inspiring."],
             "availability": "local", "url": "https://cdn/fit.mp3", "artist": "A", "album": "", "path": "a", "duration_ms": 1000},
            {"id": "crab", "playlists": ["Casual"],
             "availability": "local", "url": "https://cdn/crab.mp3", "artist": "E", "album": "", "path": "c", "duration_ms": 1000, "title": "King Crab Battle"},
            {"id": "new", "playlists": ["Ambient guitar textures, relaxing, meditative, inspiring."],
             "availability": "local", "url": "https://cdn/new.mp3", "artist": "N", "album": "", "path": "n", "duration_ms": 1000},
            {"id": "pad", "playlists": ["Casual"],
             "availability": "local", "url": "https://cdn/pad.mp3", "artist": "P", "album": "", "path": "p", "duration_ms": 1000},
        ]
        features = {
            "fit": {"words": {"ambient_fit": "fit", "casual_fit": "too_ambient"}, "loudness_gain_db": -2.5},
            "crab": {"words": {"ambient_fit": "unfit", "casual_fit": "fit"}},
            "pad": {"words": {"ambient_fit": "fit", "casual_fit": "too_ambient"}, "loudness_gain_db": 1.0},
        }
        files, _, counts = sched.build(rows, "https://cdn", features)
        ambient = "\n".join(files["ambient"])
        casual = "\n".join(files["casual"])
        self.assertIn("fit.mp3", ambient)
        self.assertIn("new.mp3", ambient)
        self.assertIn("pad.mp3", ambient)
        self.assertNotIn("crab.mp3", ambient)
        self.assertIn("crab.mp3", casual)
        self.assertIn("pad.mp3", casual)  # calm tracks are in both lists
        self.assertIn("#EXT-LOUDNESS:-2.50", ambient)
        self.assertEqual(counts["ambient"][0], 3)


class Scheduling(unittest.TestCase):
    def test_chunk_stride(self):
        self.assertEqual(af.chunk_stride(90), 1)  # 3 blocks: score them all
        self.assertEqual(af.chunk_stride(180), 3)  # 6 blocks: 2 chunks
        self.assertEqual(af.chunk_stride(600), 4)  # every 2 min
        self.assertEqual(af.chunk_stride(7200), 6)  # 240 blocks capped at 40 chunks

    def test_gate(self):
        idle = af.IDLE_MIN_MS
        self.assertEqual(af.gate_open(3, 0, 1.0, True), (True, "night window"))
        self.assertTrue(af.gate_open(14, idle, 1.0, True)[0])
        self.assertEqual(af.gate_open(14, idle - 1, 1.0, True), (False, "user active"))
        self.assertEqual(af.gate_open(14, None, 1.0, True), (False, "idle time unknown"))
        self.assertFalse(af.gate_open(3, idle, 9.0, True)[0])
        self.assertEqual(af.gate_open(3, idle, 1.0, False), (False, "HD not mounted"))
        self.assertFalse(af.gate_open(7, 0, 1.0, True)[0])


@unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
class Tags(unittest.TestCase):
    WORDS = {"beat": "light", "bass": "soft", "vocals": "instrumental", "energy": "calm", "ambient_fit": "fit"}

    def roundtrip(self, name: str, codec: list[str]):
        import mutagen

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / name
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=d=2", "-metadata", "title=Keep Me",
                            "-metadata", "artist=Someone", *codec, str(p)], check=True)
            self.assertTrue(af.write_tags(p, self.WORDS))
            self.assertEqual(af.read_tags(p), self.WORDS)
            self.assertTrue(af.write_tags(p, dict(self.WORDS, beat="steady")))
            self.assertEqual(af.read_tags(p)["beat"], "steady")
            easy = mutagen.File(str(p), easy=True)
            self.assertEqual(easy["title"], ["Keep Me"])
            self.assertEqual(easy["artist"], ["Someone"])

    def test_mp3(self):
        self.roundtrip("a.mp3", ["-c:a", "libmp3lame", "-f", "mp3"])

    def test_m4a_named_mp3(self):
        self.roundtrip("b.mp3", ["-c:a", "aac", "-f", "mp4"])

    def test_flac(self):
        self.roundtrip("c.flac", ["-c:a", "flac"])


if __name__ == "__main__":
    unittest.main()
