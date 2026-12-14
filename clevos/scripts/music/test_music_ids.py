#!/usr/bin/env python3
"""python3 -m unittest clevos/scripts/music/test_music_ids.py"""
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import music_ids  # noqa: E402


def make_repo(root: Path, name: str = "clevos-test") -> Path:
    repo = root / name
    (repo / "data").mkdir(parents=True)
    return repo


def put_meta(repo: Path, key: str, text: str) -> Path:
    p = repo / "data" / key / "meta.yaml"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")
    return p


class Refs(unittest.TestCase):
    def test_roundtrip(self):
        self.assertEqual(music_ids.make_ref("clevos-music", 42), "clevos-music:42")
        self.assertEqual(music_ids.parse_ref("clevos-ocremix:7"), ("clevos-ocremix", 7))

    def test_rejects_bad_refs(self):
        for bad in ["", "x", "clevos-music:0", "clevos-music:-1", "Clevos:1", "a:b", "a:1:2"]:
            with self.assertRaises(ValueError, msg=bad):
                music_ids.parse_ref(bad)


class Text(unittest.TestCase):
    def test_parse_accepts_quoted_legacy(self):
        self.assertEqual(music_ids.parse_id_text('title: "x"\nid: "12"\n'), 12)
        self.assertEqual(music_ids.parse_id_text("id: 5\n"), 5)
        self.assertIsNone(music_ids.parse_id_text('title: "x"\nid: 0\n'))
        self.assertIsNone(music_ids.parse_id_text('title: "id: 9"\n'))

    def test_stamp_replaces_and_puts_first(self):
        out = music_ids.stamp_text('title: "x"\nid: "3"\nartist: "y"\n', 9)
        self.assertEqual(out, 'id: 9\ntitle: "x"\nartist: "y"\n')


class Allocation(unittest.TestCase):
    def test_sequential_from_one(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            self.assertEqual(music_ids.allocate(repo, 3), [1, 2, 3])
            self.assertEqual(music_ids.allocate(repo), [4])
            self.assertEqual((repo / "catalog" / "next_id").read_text().strip(), "5")

    def test_missing_next_id_resumes_after_max(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            put_meta(repo, "a", "id: 17\ntitle: \"a\"\n")
            self.assertEqual(music_ids.allocate(repo), [18])

    def test_threads_never_collide(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            got: list[int] = []
            lock = threading.Lock()

            def work():
                for _ in range(20):
                    n = music_ids.allocate(repo)[0]
                    with lock:
                        got.append(n)

            ts = [threading.Thread(target=work) for _ in range(6)]
            [t.start() for t in ts]
            [t.join() for t in ts]
            self.assertEqual(sorted(got), list(range(1, 121)))


class WriteMeta(unittest.TestCase):
    def test_new_meta_gets_next_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            p = repo / "data" / "abc" / "meta.yaml"
            self.assertEqual(music_ids.write_meta_text(p, 'title: "t"\n'), 1)
            self.assertTrue(p.read_text().startswith("id: 1\n"))

    def test_rewrite_keeps_permanent_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            p = repo / "data" / "abc" / "meta.yaml"
            music_ids.write_meta_text(p, 'title: "t"\n')
            music_ids.write_meta_text(repo / "data" / "zzz" / "meta.yaml", 'title: "z"\n')
            music_ids.write_meta_text(p, 'title: "renamed"\n')
            self.assertEqual(music_ids.parse_id_text(p.read_text()), 1)
            self.assertIn('title: "renamed"', p.read_text())
            self.assertEqual(music_ids.read_next_id(repo), 3)

    def test_existing_id_beats_text_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            p = put_meta(repo, "abc", "id: 4\ntitle: \"t\"\n")
            music_ids.write_meta_text(p, 'id: "99"\ntitle: "t2"\n')
            self.assertEqual(music_ids.parse_id_text(p.read_text()), 4)

    def test_adopted_id_advances_next_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            p = repo / "data" / "abc" / "meta.yaml"
            music_ids.write_meta_text(p, "id: 10\ntitle: \"t\"\n")
            self.assertEqual(music_ids.allocate(repo), [11])


class SiteIds(unittest.TestCase):
    def _repo(self, tmp):
        repo = make_repo(Path(tmp), "clevos-ocremix")
        (repo / "catalog").mkdir()
        (repo / "catalog" / "id_source").write_text("ocr_id\n")
        return repo

    def test_site_number(self):
        self.assertEqual(music_ids.site_number('ocr_id: "OCR00776"\n', "ocr_id"), 776)
        self.assertIsNone(music_ids.site_number('title: "x"\n', "ocr_id"))
        self.assertIsNone(music_ids.site_number('ocr_id: "OCR00000"\n', "ocr_id"))

    def test_new_entry_takes_site_number_and_skips_gaps(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self._repo(tmp)
            a = repo / "data" / "ocr-OCR00005" / "meta.yaml"
            self.assertEqual(music_ids.write_meta_text(a, 'ocr_id: "OCR00005"\n'), 5)
            # numbers 1-4 stay unused; the allocator continues above the highest id
            plain = repo / "data" / "other" / "meta.yaml"
            self.assertEqual(music_ids.write_meta_text(plain, 'title: "no ocr"\n'), 6)
            lower = repo / "data" / "ocr-OCR00003" / "meta.yaml"
            self.assertEqual(music_ids.write_meta_text(lower, 'ocr_id: "OCR00003"\n'), 3)
            self.assertEqual(music_ids.read_next_id(repo), 7)

    def test_conflicting_site_number_falls_back_to_allocator(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self._repo(tmp)
            first = repo / "data" / "ocr-OCR00010" / "meta.yaml"
            second = repo / "data" / "dupYoutube1" / "meta.yaml"
            self.assertEqual(music_ids.write_meta_text(first, 'ocr_id: "OCR00010"\n'), 10)
            self.assertEqual(music_ids.write_meta_text(second, 'ocr_id: "OCR00010"\n'), 11)
            self.assertEqual(music_ids.write_meta_text(first, 'ocr_id: "OCR00010"\ntitle: "t"\n'), 10)

    def test_repo_without_id_source_ignores_ocr_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = make_repo(Path(tmp))
            p = repo / "data" / "k" / "meta.yaml"
            self.assertEqual(music_ids.write_meta_text(p, 'ocr_id: "OCR00500"\n'), 1)


class Resolve(unittest.TestCase):
    def test_resolve_via_meta_and_browse(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            repo = make_repo(root, "clevos-music")
            put_meta(repo, "k1", 'id: 1\ntitle: "One"\nartist: "A"\n')
            put_meta(repo, "k2", 'id: 2\ntitle: "Two"\nartist: "B"\n')
            hit = music_ids.resolve("clevos-music:2", root)
            self.assertEqual((hit["key"], hit["title"]), ("k2", "Two"))
            self.assertIsNone(music_ids.resolve("clevos-music:3", root))
            (repo / "catalog").mkdir()
            (repo / "catalog" / "browse.jsonl").write_text(
                json.dumps({"_meta": True}) + "\n"
                + json.dumps({"id": "k1", "pid": 1, "ref": "clevos-music:1", "title": "One"}) + "\n"
                + json.dumps({"id": "kx", "pid": 1, "ref": "clevos-ocremix:1", "title": "Other repo"}) + "\n"
            )
            self.assertEqual(music_ids.resolve("clevos-music:1", root)["key"], "k1")


if __name__ == "__main__":
    unittest.main()
