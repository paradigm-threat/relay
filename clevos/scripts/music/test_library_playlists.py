"""python3 -m unittest scripts/music/test_library_playlists.py"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
PLAY = "https://vgmixarchive.com/play/"


def load(name: str):
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), HERE / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def add_row(repo: Path, key: str, **fields: str) -> None:
    folder = repo / "data" / key
    folder.mkdir(parents=True)
    text = "".join(f"{k}: {v}\n" if k == "id" else f"{k}: {json.dumps(v)}\n" for k, v in fields.items())
    (folder / "meta.yaml").write_text(text, encoding="utf-8")


class LibraryLinksTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.vgmix = Path(tmp.name) / "clevos-vgmix"
        self.ocr = Path(tmp.name) / "clevos-ocremix"
        for repo in (self.vgmix, self.ocr):
            (repo / "data").mkdir(parents=True)
        (self.vgmix / "mirrors.yaml").write_text(f'vgmix_play: "{PLAY}{{play_id}}"\n', encoding="utf-8")
        (self.ocr / "mirrors.yaml").write_text("ocremix:\n  - https://ocr.test\n", encoding="utf-8")
        song = {"availability": "mirror", "origin": "vgmix", "artist": "A", "vgmix_site": "VGMix 2"}
        add_row(self.vgmix, "one", id="1", title="One", path="vgmix2x/One_(X).mp3", play_id="abc123", game="X", **song)
        # Same file, listed again without its own play_id.
        add_row(self.vgmix, "twin", id="2", title="One", path="vgmix2x/One_(X).mp3", game="Y", **song)
        add_row(self.vgmix, "no-id", id="3", title="No id", path="vgmix2x/No_id_(X).mp3", game="X", **song)
        add_row(self.vgmix, "gone", id="4", title="Gone", availability="missing", game="X")
        add_row(self.vgmix, "moved", id="5", title="Moved", availability="missing", game="X",
                hosted_url="https://ocremix.org/remix/OCR00001")
        add_row(self.ocr, "ocr", id="1", title="Moved", availability="mirror", origin="ocremix", ocr_id="OCR00001",
                path="files/a b.mp3")

    def vgmix_songs(self):
        mod = load("build-library-playlists")
        with mock.patch.dict(mod.REPOS, {"ocremix": self.ocr}):
            return mod, *mod.vgmix_songs(self.vgmix, mod.load_rows(self.vgmix))

    def browse(self, repo: Path) -> dict[str, dict]:
        mod = load("build-browse-index")
        out = repo / "out"
        with mock.patch.object(sys, "argv", ["x", "--repo", str(repo), "--out", str(out)]), \
                contextlib.redirect_stdout(io.StringIO()):
            mod.main()
        rows = map(json.loads, (out / "browse.jsonl").read_text(encoding="utf-8").splitlines())
        return {r["id"]: r for r in rows if "id" in r}

    def test_playlists_use_play_ids_and_leave_out_songs_without_one(self):
        mod, songs, absent = self.vgmix_songs()
        self.assertEqual([s["url"] for s in songs], [PLAY + "abc123", "https://ocr.test/files/a%20b.mp3"])
        self.assertEqual(songs[0]["game"], ["X", "Y"])
        self.assertEqual({r["_key"] for r in absent}, {"no-id", "gone"})
        with contextlib.redirect_stdout(io.StringIO()):
            files = mod.build("vgmix", songs)
            self.assertEqual(mod.verify("vgmix", songs, files), [])
        self.assertNotIn("vgmix2x", "".join(files.values()))
        self.assertNotIn("#EXT-CT-MIRROR", "".join(files.values()))

    def test_playlists_list_path_hosts_as_fallbacks_only(self):
        with (self.vgmix / "mirrors.yaml").open("a", encoding="utf-8") as fh:
            fh.write("vgmix:\n  # copies\n  - https://a.test\n  - https://b.test/\nother: x\n")
        mod, songs, _ = self.vgmix_songs()
        self.assertEqual(mod.entry(songs[0])[1:], [
            "#EXT-CT-MIRROR:https://a.test/vgmix2x/One_%28X%29.mp3",
            "#EXT-CT-MIRROR:https://b.test/vgmix2x/One_%28X%29.mp3", PLAY + "abc123"])
        self.assertEqual(mod.entry(songs[1])[1:], ["https://ocr.test/files/a%20b.mp3"])
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(mod.verify("vgmix", songs, mod.build("vgmix", songs)), [])

    def test_ambient_list_uses_the_flags_and_puts_the_most_remixed_game_first(self):
        song = {"availability": "mirror", "origin": "vgmix", "artist": "A", "vgmix_site": "VGMix 2"}
        add_row(self.vgmix, "rare", id="6", title="Rare", path="vgmix2x/r.mp3", play_id="r1", game="Rare Game", **song)
        add_row(self.vgmix, "loud", id="7", title="Loud", path="vgmix2x/l.mp3", play_id="l1", game="X", **song)
        mod, songs, _ = self.vgmix_songs()
        self.assertEqual(mod.build_ambient(self.vgmix, songs), {})
        (self.vgmix / "catalog").mkdir()
        flags = {"rare": "fit", "twin": "fit", "loud": "borderline"}  # "twin" shares the file of "one"
        (self.vgmix / "catalog/ambience.json").write_text(
            json.dumps({"tracks": {k: {"fit": v} for k, v in flags.items()}}), encoding="utf-8")
        text = mod.build_ambient(self.vgmix, songs)["ambient.m3u"]
        self.assertEqual(mod.urls_in(text), [PLAY + "abc123", PLAY + "r1"])

    def test_playlists_need_the_link_pattern(self):
        (self.vgmix / "mirrors.yaml").write_text("vgmix:\n  - https://vgmixarchive.com\n", encoding="utf-8")
        with self.assertRaises(SystemExit):
            self.vgmix_songs()

    def test_browse_rows_keep_the_play_link_first(self):
        with (self.vgmix / "mirrors.yaml").open("a", encoding="utf-8") as fh:
            fh.write("vgmix:\n  - https://a.test\n")
        rows = self.browse(self.vgmix)
        self.assertEqual(rows["one"]["url"], PLAY + "abc123")
        self.assertEqual(rows["one"]["mirror_urls"], [PLAY + "abc123", "https://a.test/vgmix2x/One_%28X%29.mp3"])
        for key in ("twin", "no-id", "gone"):
            self.assertEqual(rows[key]["url"], "")
            self.assertNotIn("mirror_urls", rows[key])

    def test_the_host_list_can_put_our_copy_before_the_play_link(self):
        with (self.vgmix / "mirrors.yaml").open("a", encoding="utf-8") as fh:
            fh.write(f"vgmix:\n  - https://a.test\n  - {PLAY}{{play_id}}\n  - https://b.test\n")
        first, last = (f"https://{host}.test/vgmix2x/One_%28X%29.mp3" for host in "ab")
        mod, songs, _ = self.vgmix_songs()
        self.assertEqual(mod.entry(songs[0])[1:], [f"#EXT-CT-MIRROR:{PLAY}abc123", f"#EXT-CT-MIRROR:{last}", first])
        self.assertEqual(songs[1]["url"], "https://ocr.test/files/a%20b.mp3")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(mod.verify("vgmix", songs, mod.build("vgmix", songs)), [])
        rows = self.browse(self.vgmix)
        self.assertEqual(rows["one"]["url"], first)
        self.assertEqual(rows["one"]["mirror_urls"], [first, PLAY + "abc123", last])
        for key in ("twin", "no-id", "gone"):
            self.assertEqual(rows[key]["url"], "")

    def test_songs_with_one_title_keep_their_order_when_the_first_host_changes(self):
        song = {"availability": "mirror", "origin": "vgmix", "artist": "A", "vgmix_site": "VGMix 2", "game": "Z"}
        add_row(self.vgmix, "same1", id="8", title="Same", path="vgmix2x/a.mp3", play_id="zz", **song)
        add_row(self.vgmix, "same2", id="9", title="Same", path="vgmix2x/b.mp3", play_id="aa", **song)
        with (self.vgmix / "mirrors.yaml").open("a", encoding="utf-8") as fh:
            fh.write(f"vgmix:\n  - https://a.test\n  - {PLAY}{{play_id}}\n")
        mod, songs, _ = self.vgmix_songs()
        games = next(t for p, t in mod.build("vgmix", songs).items() if p.startswith("games/") and "/b.mp3" in t)
        self.assertLess(games.index("/b.mp3"), games.index("/a.mp3"))

    def test_library_files_with_a_linode_copy_list_it_second(self):
        (self.ocr / "mirrors.yaml").write_text("bunny: https://b.test\nlinode: https://l.test\n", encoding="utf-8")
        (self.ocr / "catalog").mkdir()
        (self.ocr / "catalog/linode-paths.txt").write_text("Music/a b.flac\n", encoding="utf-8")
        for key, path in (("both", "Music/a b.flac"), ("bunny-only", "Music/c.flac")):
            add_row(self.ocr, key, title=key, availability="local", path=path)
        rows = self.browse(self.ocr)
        self.assertEqual(rows["both"]["mirror_urls"], ["https://b.test/Music/a%20b.flac", "https://l.test/Music/a%20b.flac"])
        self.assertNotIn("origin", rows["both"])
        self.assertNotIn("mirror_urls", rows["bunny-only"])

    def test_other_mirror_rows_still_use_their_path(self):
        self.assertEqual(self.browse(self.ocr)["ocr"]["url"], "https://ocr.test/files/a%20b.mp3")


if __name__ == "__main__":
    unittest.main()
