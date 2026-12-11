#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_audio_ext.py"""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from audio_ext import correct_name, fix_ext  # noqa: E402

MP4_AAC = {"format": "mov,mp4,m4a,3gp,3g2,mj2", "audio": ["aac"], "video": False}
MP3 = {"format": "mp3", "audio": ["mp3"], "video": False}


class CorrectName(unittest.TestCase):
    def test_aac_named_mp3(self):
        self.assertEqual(correct_name("06 - Sleep.mp3", MP4_AAC), "06 - Sleep.m4a")

    def test_already_right(self):
        self.assertIsNone(correct_name("a.MP3", MP3))
        self.assertIsNone(correct_name("a.m4a", MP4_AAC))
        self.assertIsNone(correct_name("a.ogg", {"format": "ogg", "audio": ["opus"], "video": False}))

    def test_missing_extension_is_appended(self):
        self.assertEqual(correct_name("07 Mindfields", MP3), "07 Mindfields.mp3")
        self.assertEqual(correct_name("Mr. Brightside", MP3), "Mr. Brightside.mp3")

    def test_video_keeps_video_extension(self):
        video = dict(MP4_AAC, video=True)
        self.assertIsNone(correct_name("clip.mp4", video))
        self.assertEqual(correct_name("clip.m4a", video), "clip.mp4")

    def test_unknown_format_left_alone(self):
        self.assertIsNone(correct_name("x.mp3", {"format": "tta", "audio": ["tta"], "video": False}))


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "needs ffmpeg")
class FixExt(unittest.TestCase):
    def test_renames_and_dedupes(self):
        with tempfile.TemporaryDirectory() as d:
            src = Path(d) / "song.mp3"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=d=0.3", "-c:a", "aac",
                            "-f", "mp4", str(src)], check=True)
            copy = Path(d) / "copy.mp3"
            shutil.copy(src, copy)
            fixed = fix_ext(src)
            self.assertEqual(fixed.name, "song.m4a")
            self.assertFalse(src.exists())
            self.assertEqual(fix_ext(fixed), fixed)
            # Identical bytes already at the corrected name: the mislabelled copy goes away.
            copy.rename(Path(d) / "song.mp3")
            self.assertEqual(fix_ext(Path(d) / "song.mp3"), fixed)
            self.assertEqual(sorted(p.name for p in Path(d).iterdir()), ["song.m4a"])


if __name__ == "__main__":
    unittest.main()
