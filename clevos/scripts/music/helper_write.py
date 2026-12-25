"""Relay Write check for the Music host helper.

Players sign Add to library with Relay-Sig. The helper looks up the paired
device, then catalog owners/writers and fleet.manage. Bunny and slskd secrets
stay on the host.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import pwd
import time
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

SCHEME = "Relay-Sig"
CANON = "RELAY-SIG-V1"
MAX_SKEW = 300
NONCES: dict[tuple[str, str], float] = {}

HOME = Path(os.environ.get("CLEVOS_HOME") or pwd.getpwuid(os.getuid()).pw_dir)
CATALOG = Path("/home/ari/dev/relay/relay-master/catalog/repos/clevos-music.json")
PERMS = Path("/home/ari/dev/relay/relay-master/catalog/permissions.json")
HELPER_DEVICES = HOME / ".local/share/clevos/music/helper-devices.json"
GATEWAY = os.environ.get("RELAY_GATEWAY", "https://pub1.relaygateway.net").rstrip("/")
LOCAL_GATEWAY = os.environ.get("RELAY_GATEWAY_LOCAL", "http://127.0.0.1:8088").rstrip("/")


def devices_path() -> Path:
    env = os.environ.get("CLEVOS_DEVICES_STATE_PATH")
    if env:
        return Path(env)
    system = Path("/opt/relay/state/devices.json")
    if system.is_file() or Path("/opt/relay/state").is_dir():
        return system
    state = Path(os.environ.get("XDG_STATE_HOME") or (HOME / ".local/state"))
    return state / "relay-ops/devices.json"


def b64url_decode(text: str) -> bytes:
    pad = "=" * ((4 - len(text) % 4) % 4)
    return base64.urlsafe_b64decode(text + pad)


def parse_header(header: str) -> dict[str, Any] | None:
    raw = (header or "").strip()
    if not raw.startswith(SCHEME):
        return None
    out: dict[str, Any] = {}
    for part in raw[len(SCHEME) :].split(","):
        if "=" not in part:
            return None
        key, value = part.split("=", 1)
        value = value.strip()
        if not (value.startswith('"') and value.endswith('"')):
            return None
        out[key.strip()] = value[1:-1]
    try:
        ts = int(out["ts"])
        nonce = out["nonce"]
        sig = b64url_decode(out["sig"])
        key_id = out["keyId"]
    except (KeyError, ValueError):
        return None
    if not nonce or len(nonce) > 64 or not nonce.isalnum():
        return None
    return {"keyId": key_id, "ts": ts, "nonce": nonce, "sig": sig}


def canonical(method: str, path: str, body: bytes, ts: int, nonce: str) -> bytes:
    digest = hashlib.sha256(body).hexdigest()
    return f"{CANON}\n{method.upper()}\n{path}\n{digest}\n{ts}\n{nonce}".encode("utf-8")


def key_id_for(public_key: bytes) -> str:
    return hashlib.sha256(public_key).hexdigest()[:16]


def load_devices() -> dict[str, Any]:
    out: dict[str, Any] = {}
    path = devices_path()
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            devices = data.get("devices") if isinstance(data, dict) else None
            if isinstance(devices, dict):
                out.update(devices)
        except (OSError, json.JSONDecodeError):
            pass
    if HELPER_DEVICES.is_file():
        try:
            extra = json.loads(HELPER_DEVICES.read_text(encoding="utf-8"))
            if isinstance(extra, dict):
                for key, row in extra.items():
                    if key not in out and isinstance(row, dict):
                        out[key] = row
        except (OSError, json.JSONDecodeError):
            pass
    return out


def remember_paired(public_key: str, account: str, key_id: str) -> None:
    if not public_key or not account or not key_id:
        return
    data: dict[str, Any] = {}
    if HELPER_DEVICES.is_file():
        try:
            loaded = json.loads(HELPER_DEVICES.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                data = loaded
        except (OSError, json.JSONDecodeError):
            data = {}
    data[key_id] = {"public_key": public_key, "account": account, "key_id": key_id, "revoked": False}
    HELPER_DEVICES.parent.mkdir(parents=True, exist_ok=True)
    HELPER_DEVICES.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    HELPER_DEVICES.chmod(0o600)


def load_access() -> dict[str, Any]:
    try:
        data = json.loads(CATALOG.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"owners": [], "writers": []}
    access = data.get("access") if isinstance(data, dict) else {}
    return access if isinstance(access, dict) else {"owners": [], "writers": []}


def fleet_manage(account: str) -> bool:
    try:
        data = json.loads(PERMS.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    users = data.get("users") if isinstance(data, dict) else {}
    row = users.get(account) if isinstance(users, dict) else None
    grants = row.get("grants") if isinstance(row, dict) else []
    return isinstance(grants, list) and "fleet.manage" in grants


def account_can_write(account: str) -> bool:
    acct = (account or "").strip().lower()
    if not acct:
        return False
    if fleet_manage(acct) or fleet_manage(account):
        return True
    access = load_access()
    owners = [str(x).strip().lower() for x in (access.get("owners") or [])]
    writers = [str(x).strip().lower() for x in (access.get("writers") or [])]
    return acct in owners or acct in writers


def verify_write(header: str | None, method: str, path: str, body: bytes) -> dict[str, Any]:
    parsed = parse_header(header or "")
    if not parsed:
        return {"ok": False, "can_write": False, "error": "Relay-Sig required"}
    now = int(time.time())
    if abs(now - parsed["ts"]) > MAX_SKEW:
        return {"ok": False, "can_write": False, "error": "stale Relay-Sig"}
    devices = load_devices()
    dev = devices.get(parsed["keyId"])
    if not isinstance(dev, dict) or dev.get("revoked"):
        return {"ok": False, "can_write": False, "error": "unknown device"}
    try:
        pk = b64url_decode(str(dev.get("public_key") or ""))
    except Exception:
        return {"ok": False, "can_write": False, "error": "bad device key"}
    if key_id_for(pk) != parsed["keyId"]:
        return {"ok": False, "can_write": False, "error": "keyId mismatch"}
    try:
        Ed25519PublicKey.from_public_bytes(pk).verify(parsed["sig"], canonical(method, path, body, parsed["ts"], parsed["nonce"]))
    except (InvalidSignature, ValueError):
        return {"ok": False, "can_write": False, "error": "bad signature"}
    stamp = (parsed["keyId"], parsed["nonce"])
    horizon = time.time()
    for key, exp in list(NONCES.items()):
        if exp < horizon:
            NONCES.pop(key, None)
    if stamp in NONCES:
        return {"ok": False, "can_write": False, "error": "replayed Relay-Sig"}
    NONCES[stamp] = horizon + 2 * MAX_SKEW
    account = str(dev.get("account") or "")
    writable = account_can_write(account)
    return {"ok": True, "can_write": writable, "account": account, "key_id": parsed["keyId"]}


def gateway_base() -> str:
    for base in (LOCAL_GATEWAY, GATEWAY):
        try:
            req = Request(base + "/api/pair/status", data=b"{}", method="POST", headers={"Content-Type": "application/json"})
            urlopen(req, timeout=2)
            return base
        except HTTPError:
            return base
        except URLError:
            continue
        except Exception:
            continue
    return GATEWAY


def pair_proxy(path: str, body: bytes) -> tuple[int, dict[str, Any]]:
    base = gateway_base()
    req = Request(base + path, data=body or b"{}", method="POST", headers={"Content-Type": "application/json", "Accept": "application/json"})
    try:
        with urlopen(req, timeout=15) as resp:
            raw = resp.read()
            payload = json.loads(raw.decode("utf-8") or "{}")
            if path == "/api/pair/status" and payload.get("state") == "approved":
                try:
                    asked = json.loads(body.decode("utf-8") or "{}")
                except json.JSONDecodeError:
                    asked = {}
                remember_paired(str(asked.get("public_key") or ""), str(payload.get("account") or ""), str(payload.get("key_id") or ""))
            return resp.status, payload
    except HTTPError as e:
        raw = e.read() if e.fp else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            payload = {"error": f"HTTP {e.code}"}
        return e.code, payload
    except URLError:
        return 503, {"error": "pairing gateway unreachable"}
