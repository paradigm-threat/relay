"""Offline tests for build-featured-radio.py."""
import importlib.util
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, main, mock

spec = importlib.util.spec_from_file_location("featured_radio_build", Path(__file__).with_name("build-featured-radio.py"))
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


def rows(repo):
    """Catalog rows as both repos store them; VGMix rows also carry a play_id, never used as a path."""
    if repo == build.library.REPOS["ocremix"]:
        return [{"id": "1", "title": "Title", "path": "files/remixes/a b.mp3"}]
    return [{"id": "1", "title": "At OC ReMix", "hosted_url": "https://ocremix.org/remix/OCR00001"}] + [
        {"id": "2", "title": "Title", "artist": "Artist", "play_id": "x", "path": f"vgmix1/{name}.mp3"}
        for name in ("c", "copy", "partial")]


class BuildTest(TestCase):
    def test_keeps_existing_songs_and_adds_only_complete_unique_files(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            base = root / "base"
            (base / "playlists").mkdir(parents=True)
            (base / "featured.json").write_text(json.dumps({"featured": [{"id": "own"}, {"id": "vgmix"}]}))
            (base / "playlists/own.m3u").write_text("#EXTM3U\nown.mp3\n")
            (base / "playlists/vgmix.m3u").write_text("#EXTM3U\n")
            kept = {"id": "own", "title": "Own", "file": "own.mp3", "duration_ms": 5000}
            (root / "clearance.json").write_text(json.dumps({"schema": "s", "tracks": {"own.mp3": kept}}))
            audio = {"OCRemix/a b.mp3": b"aaaa", "Music/VGMixArchive/vgmix1/c.mp3": b"cc",
                     "Music/VGMixArchive/vgmix1/copy.mp3": b"cc", "Music/VGMixArchive/vgmix1/partial.mp3": b"ppp"}
            for name, data in audio.items():
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_bytes(data)
            nas = {name: len(data) for name, data in audio.items()}
            nas["Music/VGMixArchive/vgmix1/partial.mp3"] = 1
            with mock.patch.multiple(build, LOCAL=root, duration_ms=lambda path: 60_000,
                                     nas_files=lambda folder: {k: v for k, v in nas.items() if k.startswith(folder)}), \
                 mock.patch.object(build.library, "load_rows", rows), \
                 mock.patch.object(sys, "argv", ["x", "--base", str(base), "--base-clearance",
                                                 str(root / "clearance.json"), "--out", str(root / "out")]):
                build.main()
            tracks = json.loads((root / "out/clearance.json").read_text())["tracks"]
            self.assertEqual(tracks["own.mp3"], kept)
            self.assertEqual(set(tracks), {"own.mp3", "OCRemix/a b.mp3", "Music/VGMixArchive/vgmix1/c.mp3"})
            self.assertEqual([row["id"] for row in json.loads((root / "out/featured/featured.json").read_text())["featured"]],
                             ["own", "vgmix", "ocremix"])


if __name__ == "__main__":
    main()
