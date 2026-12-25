#!/usr/bin/env python3
"""Helper write gate and local-only indexing checks."""
from __future__ import annotations

import base64
import hashlib
import json
import os
import tempfile
import time
import unittest
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import importlib.util
import helper_write

_spec = importlib.util.spec_from_file_location("soulseek_helper", Path(__file__).with_name("soulseek-helper.py"))
helper = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(helper)


class WriteGate(unittest.TestCase):
    def test_unsigned_write_is_refused(self):
        grant = helper.write_status(None, "POST", "/library", b'{"id":"x"}')
        self.assertFalse(grant.get("can_write"))

    def test_account_write_uses_catalog_access(self):
        self.assertTrue(helper_write.account_can_write("clevertree"))
        self.assertFalse(helper_write.account_can_write("nobody"))

    def test_signed_writer_is_accepted(self):
        seed = Ed25519PrivateKey.generate()
        public = seed.public_key().public_bytes_raw()
        key_id = hashlib.sha256(public).hexdigest()[:16]
        public_b64 = base64.urlsafe_b64encode(public).decode("ascii").rstrip("=")
        body = b'{"id":"x"}'
        ts = int(time.time())
        nonce = "abc123"
        digest = hashlib.sha256(body).hexdigest()
        canon = f"RELAY-SIG-V1\nPOST\n/library\n{digest}\n{ts}\n{nonce}".encode("utf-8")
        sig = base64.urlsafe_b64encode(seed.sign(canon)).decode("ascii").rstrip("=")
        header = f'Relay-Sig keyId="{key_id}", ts="{ts}", nonce="{nonce}", sig="{sig}"'
        with tempfile.TemporaryDirectory() as tmp:
            devices = Path(tmp) / "helper-devices.json"
            devices.write_text(json.dumps({key_id: {"public_key": public_b64, "account": "clevertree", "key_id": key_id, "revoked": False}}), encoding="utf-8")
            old = helper_write.HELPER_DEVICES
            helper_write.HELPER_DEVICES = devices
            try:
                grant = helper_write.verify_write(header, "POST", "/library", body)
            finally:
                helper_write.HELPER_DEVICES = old
        self.assertTrue(grant.get("ok"))
        self.assertTrue(grant.get("can_write"))
        self.assertEqual(grant.get("account"), "clevertree")


class LocalOnly(unittest.TestCase):
    def test_public_file_omits_path(self):
        rec = helper.public_file({"id": "a", "title": "T", "sha256": "a" * 64, "source": "import"})
        self.assertNotIn("path", rec)
        self.assertEqual(rec["url"], "/file/a")

    def test_rejects_non_hash_file_ids(self):
        self.assertIsNone(helper.find_local("../etc/passwd"))
        self.assertIsNone(helper.find_local("not-a-hash"))

    def test_origin_allowlist(self):
        self.assertTrue(helper.origin_allowed(""))
        self.assertTrue(helper.origin_allowed("http://127.0.0.1:8090"))
        self.assertFalse(helper.origin_allowed("https://evil.example"))

    def test_media_path_stays_on_hdd(self):
        self.assertIsNone(helper.safe_media_path(Path("/etc/passwd")))


if __name__ == "__main__":
    unittest.main()
