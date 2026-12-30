#!/usr/bin/env python3
"""Local Music helper for Soulseek search, device handoff, and local-only files.

slskd stays on this PC. Players talk to this helper. The slskd API key and Bunny
password never leave the host.

  soulseek-helper.py [serve] [--port 5042]
  soulseek-helper.py status

Auth: loopback requests are accepted. Other clients need X-Clevos-Token
(SOULSEEK_HELPER_TOKEN in ~/.config/clevos/soulseek-helper.env).
"""
from __future__ import annotations

import ctypes
import hashlib
import json
import os
import pwd
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, unquote, urlparse
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import helper_write  # noqa: E402
import music_ids  # noqa: E402

HOME = Path(os.environ.get("CLEVOS_HOME") or pwd.getpwuid(os.getuid()).pw_dir)
HD = Path("/media/ari/HD")
MUSIC = HD / "Music"
DOWNLOADS = MUSIC / "slskd-downloads"
LOCAL_ROOT = MUSIC / "local-only"
LIBRARY = MUSIC / "Library"
INDEX = HOME / ".local/share/clevos/music/local-files.json"
BROWSE = Path("/home/ari/dev/relay/clevos-music/catalog/browse.jsonl")
REPO = Path("/home/ari/dev/relay/clevos-music")
ENV_FILE = HOME / ".config/clevos/soulseek-helper.env"
SLSKD_ENV = HOME / ".config/clevos/slskd.env"
WRITE_ENV = HOME / ".config/clevos/music-library.env"
SLSKD = os.environ.get("SLSKD_BASE", "http://127.0.0.1:5030").rstrip("/")
AUDIO_EXT = {".flac", ".mp3", ".m4a", ".aac", ".ogg", ".wav", ".aiff", ".aif"}
CHIP_EXT = {".spc", ".nsf", ".nsfe", ".gbs", ".vgm", ".vgz", ".gym", ".hes", ".kss", ".sap", ".ay", ".sid"}
ARCHIVE_EXT = {".rsn", ".zip", ".7z", ".rar"}
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
LOCK = threading.Lock()
MAX_BODY = 256 * 1024 * 1024
MAX_QUERY = 200
ALLOWED_ORIGINS = (
    "http://127.0.0.1",
    "http://localhost",
    "http://10.0.0.187",
    "https://127.0.0.1",
    "https://clevos.app",
    "https://www.clevos.app",
    "https://clevos.relaygateway.net",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
)
MIRROR_FILES = (
    Path("/home/ari/dev/relay/clevos-chip/mirrors.yaml"),
    Path("/home/ari/dev/relay/clevos-ocremix/mirrors.yaml"),
)
MAX_MIRROR_BYTES = 64 * 1024 * 1024


def load_env(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def ensure_token() -> str:
    env = load_env(ENV_FILE)
    token = env.get("SOULSEEK_HELPER_TOKEN") or os.environ.get("SOULSEEK_HELPER_TOKEN") or ""
    if token:
        return token
    token = secrets.token_urlsafe(32)
    ENV_FILE.parent.mkdir(parents=True, exist_ok=True)
    ENV_FILE.write_text(f"SOULSEEK_HELPER_TOKEN={token}\n", encoding="utf-8")
    ENV_FILE.chmod(0o600)
    return token


def mirror_hosts() -> list[str]:
    hosts: list[str] = []
    for path in MIRROR_FILES:
        if not path.is_file():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            raw = line.strip()
            if raw.startswith("- "):
                host = raw[2:].strip().strip("\"'").rstrip("/")
                if host.startswith("http") and host not in hosts:
                    hosts.append(host)
    return hosts


def mirror_candidates(url: str) -> list[str]:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("mirror url required")
    hosts = mirror_hosts()
    allowed = {urlparse(host).hostname for host in hosts}
    if parsed.hostname not in allowed:
        raise ValueError("host is not a catalog mirror")
    path = parsed.path or "/"
    query = f"?{parsed.query}" if parsed.query else ""
    ordered = [url.split("#", 1)[0]]
    for host in hosts:
        candidate = host.rstrip("/") + path + query
        if candidate not in ordered:
            ordered.append(candidate)
    return ordered


def fetch_mirror(url: str) -> tuple[bytes, str]:
    last_error = "mirror fetch failed"
    for candidate in mirror_candidates(url):
        req = Request(candidate, headers={"User-Agent": "clevos-music-helper/1.0"})
        try:
            with urlopen(req, timeout=30) as resp:
                data = resp.read(MAX_MIRROR_BYTES + 1)
                if len(data) > MAX_MIRROR_BYTES:
                    raise ValueError("mirror file too large")
                ctype = resp.headers.get("Content-Type") or "application/octet-stream"
                return data, ctype.split(";")[0].strip()
        except (HTTPError, URLError, TimeoutError, ValueError) as exc:
            last_error = str(exc)
            continue
    raise FileNotFoundError(last_error)


def origin_allowed(origin: str) -> bool:
    raw = (origin or "").strip()
    if not raw or raw == "null":
        return True
    return any(raw == prefix or raw.startswith(prefix + ":") or raw.startswith(prefix + "/") for prefix in ALLOWED_ORIGINS)


def safe_media_path(path: Path) -> Path | None:
    try:
        resolved = path.resolve()
        root = HD.resolve()
    except OSError:
        return None
    if not resolved.is_file():
        return None
    if resolved == root or root in resolved.parents:
        return resolved
    return None


def write_status(header: str | None, method: str, path: str, body: bytes) -> dict[str, Any]:
    return helper_write.verify_write(header, method, path, body)


def slskd_key() -> str:
    env = load_env(SLSKD_ENV)
    return env.get("SLSKD_API_KEY") or os.environ.get("SLSKD_API_KEY") or ""


def slskd(method: str, path: str, body: Any | None = None, timeout: float = 60) -> Any:
    key = slskd_key()
    if not key:
        raise RuntimeError("slskd API key missing")
    data = None
    headers = {"X-API-Key": key, "Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = Request(SLSKD + path, data=data, headers=headers, method=method)
    try:
        with urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            return json.loads(raw.decode("utf-8")) if raw else None
    except HTTPError as e:
        raise RuntimeError(f"slskd HTTP {e.code}") from e
    except URLError as e:
        raise RuntimeError("slskd unreachable") from e


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def load_index() -> dict[str, Any]:
    if not INDEX.is_file():
        return {"files": []}
    try:
        data = json.loads(INDEX.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return {"files": []}
    if not isinstance(data, dict) or not isinstance(data.get("files"), list):
        return {"files": []}
    return data


def save_index(data: dict[str, Any]) -> None:
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    tmp = INDEX.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    tmp.replace(INDEX)


CATALOG_LOCK = threading.Lock()
CATALOG_CACHE: dict[str, Any] = {"stamp": None, "rows": {}}


def catalog_by_hash() -> dict[str, dict[str, Any]]:
    """Library rows by sha256, re-read only when the catalog file changes. Do not modify the result."""
    with CATALOG_LOCK:
        try:
            st = BROWSE.stat()
        except OSError:
            return {}
        stamp = (str(BROWSE), st.st_mtime_ns, st.st_size)
        if CATALOG_CACHE["stamp"] != stamp:
            CATALOG_CACHE.update(rows=read_catalog_by_hash(), stamp=stamp)
        return CATALOG_CACHE["rows"]


def read_catalog_by_hash() -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for line in BROWSE.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        sha = str(row.get("sha256") or "").lower()
        if SHA_RE.match(sha):
            out[sha] = row
    return out


def library_path_for(row: dict[str, Any]) -> Path | None:
    for key in ("path", "local_path"):
        rel = str(row.get(key) or "").strip()
        if not rel:
            continue
        p = HD / rel
        if p.is_file():
            return p
    return None


def public_file(rec: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": rec.get("id"),
        "title": rec.get("title") or "",
        "artist": rec.get("artist") or "",
        "album": rec.get("album") or "",
        "sha256": rec.get("sha256") or "",
        "size_bytes": rec.get("size_bytes") or 0,
        "duration_ms": rec.get("duration_ms") or 0,
        "source": rec.get("source") or "",
        "catalog": bool(rec.get("catalog")),
        "ref": rec.get("ref") or "",
        "url": f"/file/{rec.get('id')}",
        "ext": Path(str(rec.get("path") or "")).suffix.lower(),
    }


def remember_file(path: Path, source: str, title: str = "", artist: str = "", album: str = "") -> dict[str, Any]:
    sha = sha256_file(path)
    catalog = catalog_by_hash().get(sha)
    LOCAL_ROOT.mkdir(parents=True, exist_ok=True)
    dest = LOCAL_ROOT / f"{sha}{path.suffix.lower() or '.mp3'}"
    if path.resolve() != dest.resolve():
        if not dest.exists():
            shutil.copy2(path, dest)
        path = dest
    rec = {
        "id": sha,
        "title": title or path.stem,
        "artist": artist,
        "album": album,
        "sha256": sha,
        "size_bytes": path.stat().st_size,
        "duration_ms": 0,
        "source": source,
        "path": str(path),
        "catalog": bool(catalog),
        "ref": (catalog or {}).get("ref") or "",
    }
    with LOCK:
        data = load_index()
        files = [f for f in data["files"] if f.get("sha256") != sha]
        if not catalog:
            files.append(rec)
        data["files"] = files
        save_index(data)
    if catalog:
        rec["url"] = catalog.get("url") or ""
        rec["title"] = catalog.get("title") or rec["title"]
        rec["artist"] = catalog.get("artist") or rec["artist"]
        rec["album"] = catalog.get("album") or rec["album"]
    return rec


def find_local(file_id: str) -> dict[str, Any] | None:
    sha = (file_id or "").lower()
    if not SHA_RE.match(sha):
        return None
    data = load_index()
    for rec in data["files"]:
        if rec.get("id") == sha or rec.get("sha256") == sha:
            path = safe_media_path(Path(str(rec.get("path") or "")))
            if path:
                rec = dict(rec)
                rec["path"] = str(path)
                return rec
    catalog = catalog_by_hash().get(sha)
    if catalog:
        path = library_path_for(catalog)
        safe = safe_media_path(path) if path else None
        if safe:
            return {
                "id": sha,
                "path": str(safe),
                "sha256": sha,
                "catalog": True,
                "title": catalog.get("title") or "",
                "artist": catalog.get("artist") or "",
            }
    return None


def status() -> dict[str, Any]:
    logged_in = False
    shares: dict[str, Any] = {}
    err = ""
    try:
        app = slskd("GET", "/api/v0/application") or {}
        server = app.get("server") or {}
        logged_in = bool(server.get("isLoggedIn"))
        shares = app.get("shares") or {}
    except RuntimeError as e:
        err = str(e)
    local_only = [public_file(f) for f in load_index()["files"] if not f.get("catalog")]
    return {
        "ok": not err,
        "helper": True,
        "soulseek_authenticated": logged_in,
        "soulseek_error": err,
        "shares": {
            "ready": bool(shares.get("ready") or shares.get("scanPending") is False),
            "directories": shares.get("directories") or shares.get("directoryCount"),
            "files": shares.get("files") or shares.get("fileCount"),
        },
        "can_write": False,
        "write_account": "",
        "local_only": len(local_only),
    }


def search(query: str) -> dict[str, Any]:
    sid = str(uuid.uuid4())
    slskd("POST", "/api/v0/searches", {"id": sid, "searchText": query, "timeout": 15000})
    deadline = time.time() + 20
    body: dict[str, Any] = {}
    while time.time() < deadline:
        body = slskd("GET", f"/api/v0/searches/{sid}?includeResponses=true") or {}
        if body.get("isComplete"):
            break
        time.sleep(1)
    hits = []
    catalog = catalog_by_hash()
    for resp in body.get("responses") or []:
        user = resp.get("username") or ""
        for f in resp.get("files") or []:
            name = f.get("filename") or f.get("fileName") or ""
            unix = name.replace("\\", "/")
            ext = Path(unix).suffix.lower()
            if ext not in AUDIO_EXT:
                continue
            hits.append({
                "username": user,
                "filename": name,
                "size": f.get("size") or 0,
                "bitRate": f.get("bitRate") or f.get("bitrate") or 0,
                "title": Path(unix).stem,
            })
            if len(hits) >= 80:
                break
        if len(hits) >= 80:
            break
    return {"id": sid, "query": query, "hits": hits, "catalog_hashes": len(catalog)}


def start_download(username: str, filename: str, size: int) -> dict[str, Any]:
    slskd(
        "POST",
        f"/api/v0/transfers/downloads/{quote(username, safe='')}",
        [{"filename": filename, "size": size}],
    )
    return {"ok": True, "username": username, "filename": filename}


def transfers() -> list[dict[str, Any]]:
    data = slskd("GET", "/api/v0/transfers/downloads") or []
    out = []
    if not isinstance(data, list):
        return out
    for user in data:
        username = user.get("username") or ""
        for d in user.get("directories") or []:
            for f in d.get("files") or []:
                out.append({
                    "username": username,
                    "filename": f.get("filename") or "",
                    "state": f.get("state") or "",
                    "percent": f.get("percentComplete") or 0,
                    "size": f.get("size") or 0,
                })
    return out


def transfer_complete(username: str, filename: str) -> bool:
    for row in transfers():
        if row.get("username") == username and row.get("filename") == filename:
            state = str(row.get("state") or "").lower()
            if "complet" in state or float(row.get("percent") or 0) >= 100:
                return True
            return False
    return False


def finish_download(username: str, filename: str) -> dict[str, Any]:
    name = Path(filename.replace("\\", "/")).name
    matches = list(DOWNLOADS.rglob(name)) if DOWNLOADS.is_dir() else []
    if not matches:
        raise FileNotFoundError("download is not complete")
    path = max(matches, key=lambda p: p.stat().st_mtime)
    if path.stat().st_size <= 0 or path.name.endswith(".part"):
        raise FileNotFoundError("download is incomplete")
    if not transfer_complete(username, filename) and path.stat().st_size <= 0:
        raise FileNotFoundError("download is incomplete")
    rec = remember_file(path, "soulseek", title=path.stem)
    rec["username"] = username
    rec["filename"] = filename
    catalog = catalog_by_hash().get(rec["sha256"])
    return public_file(rec) | {"catalog_track": catalog, "catalog": bool(catalog)}


def _safe_member(name: str) -> str:
    cleaned = name.replace("\\", "/").lstrip("/")
    parts = [p for p in cleaned.split("/") if p and p != "."]
    if not parts or any(p == ".." for p in parts):
        raise ValueError("archive entry escapes the playlist folder")
    return "/".join(parts)


def _extract_archive(path: Path, dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    ext = path.suffix.lower()
    if ext == ".zip":
        import zipfile
        with zipfile.ZipFile(path) as zf:
            if len(zf.infolist()) > 512:
                raise ValueError("archive has too many entries")
            total = 0
            for info in zf.infolist():
                if info.is_dir():
                    continue
                rel = _safe_member(info.filename)
                total += info.file_size
                if total > 64 * 1024 * 1024:
                    raise ValueError("archive expands too large")
                target = dest / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(zf.read(info))
        return
    cmd = None
    if ext in {".rsn", ".rar"} and shutil.which("unrar"):
        cmd = ["unrar", "x", "-o+", "-idq", str(path), str(dest)]
    elif shutil.which("7z"):
        cmd = ["7z", "x", "-y", f"-o{dest}", str(path)]
    if not cmd:
        raise ValueError("could not extract archive")
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise ValueError("could not extract archive")
    root = dest.resolve()
    for child in dest.rglob("*"):
        if root not in child.resolve().parents and child.resolve() != root:
            raise ValueError("archive entry escapes the playlist folder")


class GmeInfo(ctypes.Structure):
    _fields_ = [
        ("length", ctypes.c_int),
        ("intro_length", ctypes.c_int),
        ("loop_length", ctypes.c_int),
        ("play_length", ctypes.c_int),
        ("reserved", ctypes.c_int * 12),
        ("system", ctypes.c_char_p),
        ("game", ctypes.c_char_p),
        ("song", ctypes.c_char_p),
        ("author", ctypes.c_char_p),
        ("copyright", ctypes.c_char_p),
        ("comment", ctypes.c_char_p),
        ("dumper", ctypes.c_char_p),
        ("strings", ctypes.c_char_p * 9),
    ]


def chip_listing(path: Path) -> list[dict[str, Any]]:
    try:
        lib = ctypes.cdll.LoadLibrary("libgme.so.0")
    except OSError:
        return [{"index": 0, "title": path.stem, "artist": "", "album": ""}]
    lib.gme_open_file.argtypes = [ctypes.c_char_p, ctypes.POINTER(ctypes.c_void_p), ctypes.c_int]
    lib.gme_open_file.restype = ctypes.c_char_p
    lib.gme_track_count.argtypes = [ctypes.c_void_p]
    lib.gme_track_count.restype = ctypes.c_int
    lib.gme_track_info.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.POINTER(GmeInfo)), ctypes.c_int]
    lib.gme_track_info.restype = ctypes.c_char_p
    lib.gme_free_info.argtypes = [ctypes.POINTER(GmeInfo)]
    lib.gme_delete.argtypes = [ctypes.c_void_p]
    emu = ctypes.c_void_p()
    err = lib.gme_open_file(str(path).encode(), ctypes.byref(emu), -1)
    if err or not emu:
        return [{"index": 0, "title": path.stem, "artist": "", "album": ""}]
    rows: list[dict[str, Any]] = []
    try:
        count = max(1, int(lib.gme_track_count(emu)))
        for index in range(count):
            info = ctypes.POINTER(GmeInfo)()
            title, artist, album = path.stem, "", ""
            if not lib.gme_track_info(emu, ctypes.byref(info), index) and info:
                song = info.contents.song.decode("utf-8", "replace").strip() if info.contents.song else ""
                title = song or (f"{path.stem} ({index + 1})" if count > 1 else path.stem)
                artist = info.contents.author.decode("utf-8", "replace").strip() if info.contents.author else ""
                album = info.contents.game.decode("utf-8", "replace").strip() if info.contents.game else ""
                lib.gme_free_info(info)
            rows.append({"index": index, "title": title, "artist": artist, "album": album, "tracks": count})
    finally:
        lib.gme_delete(emu)
    return rows


def expand_bytes(filename: str, blob: bytes) -> dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext not in CHIP_EXT and ext not in ARCHIVE_EXT:
        raise ValueError("unsupported game music type")
    LOCAL_ROOT.mkdir(parents=True, exist_ok=True)
    tmp = LOCAL_ROOT / f"expand-{uuid.uuid4().hex}{ext}"
    tmp.write_bytes(blob)
    playlist = Path(filename).stem
    tracks: list[dict[str, Any]] = []
    try:
        sources: list[Path] = []
        if ext in ARCHIVE_EXT:
            extracted = LOCAL_ROOT / f"playlist-{uuid.uuid4().hex}"
            _extract_archive(tmp, extracted)
            sources = sorted(p for p in extracted.rglob("*") if p.suffix.lower() in CHIP_EXT)
        else:
            sources = [tmp]
        if not sources:
            raise ValueError("archive contains no game-music tracks")
        for source in sources:
            rec = remember_file(source, "import", title=source.stem, album=playlist)
            listing = chip_listing(Path(rec["path"]))
            ext = Path(rec["path"]).suffix.lower() or ".spc"
            for info in listing:
                url = f"/file/{rec['id']}/audio{ext}"
                if info.get("tracks", 1) > 1 or info["index"] > 0:
                    url += f"#track={info['index']}"
                tracks.append(public_file(rec) | {
                    "id": url,
                    "title": info["title"] or rec.get("title") or source.stem,
                    "artist": info["artist"] or rec.get("artist") or "",
                    "album": info["album"] or playlist,
                    "url": url,
                    "playlists": [playlist],
                    "ext": ext,
                })
    finally:
        if tmp.exists():
            tmp.unlink()
    return {"playlist": playlist, "tracks": tracks}


def import_bytes(filename: str, blob: bytes) -> dict[str, Any]:
    ext = Path(filename).suffix.lower()
    if ext not in AUDIO_EXT and ext not in CHIP_EXT and ext not in ARCHIVE_EXT:
        raise ValueError("unsupported audio type")
    LOCAL_ROOT.mkdir(parents=True, exist_ok=True)
    tmp = LOCAL_ROOT / f"import-{uuid.uuid4().hex}{ext}"
    tmp.write_bytes(blob)
    try:
        rec = remember_file(tmp, "import", title=Path(filename).stem)
    finally:
        if tmp.exists():
            tmp.unlink()
    return public_file(rec) | {"catalog_track": catalog_by_hash().get(rec["sha256"])}


def rescan_shares() -> None:
    try:
        slskd("PUT", "/api/v0/shares")
    except RuntimeError:
        subprocess.run(["python3", str(HERE / "slskd-promote-library.py"), "--rescan-only"], check=False)


def add_to_library(file_id: str) -> dict[str, Any]:
    rec = find_local(file_id)
    if not rec:
        raise FileNotFoundError("local file missing")
    path = Path(rec["path"])
    sha = rec.get("sha256") or sha256_file(path)
    catalog = catalog_by_hash().get(sha)
    if catalog:
        with LOCK:
            data = load_index()
            data["files"] = [f for f in data["files"] if f.get("sha256") != sha]
            save_index(data)
        return {"ok": True, "duplicate": True, "ref": catalog.get("ref"), "track": catalog}
    artist = rec.get("artist") or "_Unknown Artist"
    album = rec.get("album") or "_Unknown Album"
    title = rec.get("title") or path.stem
    dest_dir = LIBRARY / artist / album
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{title}{path.suffix.lower()}"
    if path.resolve() != dest.resolve():
        shutil.copy2(path, dest)
    rel = str(dest.relative_to(HD))
    key = sha
    meta_path = REPO / "data" / key / "meta.yaml"
    fields = {
        "title": title,
        "artist": artist,
        "album": album,
        "duration_ms": str(int(rec.get("duration_ms") or 0)),
        "content_kind": "track",
        "availability": "local",
        "shelf": "matched",
        "source": rec.get("source") or "local",
        "path": rel,
        "content_sha256": sha,
        "size_bytes": str(dest.stat().st_size),
    }
    lines = [f'{k}: "{str(v).replace(chr(34), "")}"' if k != "duration_ms" else f"duration_ms: {v}" for k, v in fields.items()]
    music_ids.write_meta_text(meta_path, "\n".join(lines) + "\n")
    subprocess.run(["python3", str(HERE / "hash-tracks.py"), "--apply"], check=False)
    subprocess.run(["python3", str(HERE / "merge-browse.py")], check=False)
    uploaded = False
    if fields.get("availability") != "mirror":
        up = subprocess.run(["python3", str(HERE / "upload-bunny.py"), "--path", rel], check=False)
        cat = subprocess.run(["python3", str(HERE / "upload-bunny.py"), "--catalog"], check=False)
        uploaded = up.returncode == 0 and cat.returncode == 0
    rescan_shares()
    with LOCK:
        data = load_index()
        data["files"] = [f for f in data["files"] if f.get("sha256") != sha]
        save_index(data)
    return {"ok": True, "duplicate": False, "sha256": sha, "path": rel, "uploaded": uploaded}


def make_handler(token: str):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def _cors(self) -> None:
            origin = self.headers.get("Origin") or ""
            if origin_allowed(origin) and origin:
                self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Clevos-Token, Authorization")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            if (self.headers.get("Access-Control-Request-Private-Network") or "").lower() == "true":
                self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Vary", "Origin")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")

        def _json(self, code: int, payload: Any) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self._cors()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _loopback(self) -> bool:
            host = self.client_address[0]
            return host in {"127.0.0.1", "::1"}

        def _auth(self) -> bool:
            if self._loopback():
                return True
            got = self.headers.get("X-Clevos-Token") or ""
            return secrets.compare_digest(got, token)

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if not self._auth():
                return self._json(401, {"error": "token required"})
            parsed = urlparse(self.path)
            if parsed.path == "/status":
                payload = status()
                grant = write_status(self.headers.get("Authorization"), "GET", "/status", b"")
                payload["can_write"] = bool(grant.get("can_write"))
                payload["write_account"] = grant.get("account") or ""
                payload["paired"] = bool(grant.get("ok"))
                return self._json(200, payload)
            if parsed.path == "/local":
                files = [public_file(f) for f in load_index()["files"] if not f.get("catalog")]
                return self._json(200, {"files": files})
            if parsed.path == "/transfers":
                try:
                    return self._json(200, {"transfers": transfers()})
                except RuntimeError as e:
                    return self._json(503, {"error": str(e)})
            if parsed.path.startswith("/have/"):
                sha = parsed.path.split("/", 2)[-1].lower()
                if not SHA_RE.match(sha):
                    return self._json(400, {"error": "sha256 required"})
                row = catalog_by_hash().get(sha)
                path = library_path_for(row) if row else None
                local = find_local(sha)
                return self._json(200, {
                    "sha256": sha,
                    "library": bool(path),
                    "local": bool(local),
                    "catalog": bool(row),
                    "ref": (row or {}).get("ref") or "",
                })
            if parsed.path == "/mirror":
                target = parse_qs(parsed.query).get("url", [""])[0]
                try:
                    data, ctype = fetch_mirror(target)
                except ValueError as e:
                    return self._json(400, {"error": str(e)})
                except FileNotFoundError as e:
                    return self._json(502, {"error": str(e)})
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", ctype or "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            if parsed.path.startswith("/file/"):
                rec = find_local(unquote(parsed.path.split("/")[2]))
                if not rec or not Path(rec["path"]).is_file():
                    return self._json(404, {"error": "missing"})
                path = safe_media_path(Path(rec["path"]))
                if not path:
                    return self._json(404, {"error": "missing"})
                size = path.stat().st_size
                self.send_response(200)
                self._cors()
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(size))
                self.end_headers()
                with path.open("rb") as fh:
                    shutil.copyfileobj(fh, self.wfile)
                return
            return self._json(404, {"error": "not found"})

        def do_POST(self) -> None:  # noqa: N802
            if not self._auth():
                return self._json(401, {"error": "token required"})
            length = int(self.headers.get("Content-Length") or 0)
            if length < 0 or length > MAX_BODY:
                return self._json(413, {"error": "request too large"})
            raw = self.rfile.read(length) if length else b""
            parsed = urlparse(self.path)
            if parsed.path == "/search":
                try:
                    body = json.loads(raw.decode("utf-8") or "{}")
                    q = str(body.get("q") or "").strip()
                    if not q:
                        return self._json(400, {"error": "q required"})
                    if len(q) > MAX_QUERY:
                        return self._json(400, {"error": "q too long"})
                    return self._json(200, search(q))
                except RuntimeError as e:
                    return self._json(503, {"error": str(e)})
            if parsed.path == "/download":
                try:
                    body = json.loads(raw.decode("utf-8") or "{}")
                    return self._json(200, start_download(str(body.get("username") or ""), str(body.get("filename") or ""), int(body.get("size") or 0)))
                except (RuntimeError, ValueError) as e:
                    return self._json(400, {"error": str(e)})
            if parsed.path == "/finish":
                try:
                    body = json.loads(raw.decode("utf-8") or "{}")
                    return self._json(200, finish_download(str(body.get("username") or ""), str(body.get("filename") or "")))
                except FileNotFoundError as e:
                    return self._json(409, {"error": str(e)})
            if parsed.path == "/import":
                name = parse_qs(parsed.query).get("name", ["import.mp3"])[0]
                if not raw:
                    return self._json(400, {"error": "empty import"})
                try:
                    return self._json(200, import_bytes(name, raw))
                except ValueError as e:
                    return self._json(400, {"error": str(e)})
            if parsed.path == "/expand":
                name = parse_qs(parsed.query).get("name", ["import.spc"])[0]
                if not raw:
                    return self._json(400, {"error": "empty import"})
                try:
                    return self._json(200, expand_bytes(name, raw))
                except ValueError as e:
                    return self._json(400, {"error": str(e)})
            if parsed.path in {"/pair/start", "/pair/status"}:
                code, payload = helper_write.pair_proxy("/api" + parsed.path, raw)
                return self._json(code, payload)
            if parsed.path == "/library":
                grant = write_status(self.headers.get("Authorization"), "POST", "/library", raw)
                if not grant.get("can_write"):
                    return self._json(403, {"error": "write access required"})
                try:
                    body = json.loads(raw.decode("utf-8") or "{}")
                    return self._json(200, add_to_library(str(body.get("id") or "")))
                except FileNotFoundError as e:
                    return self._json(404, {"error": str(e)})
            return self._json(404, {"error": "not found"})

    return Handler


def serve(port: int) -> int:
    token = ensure_token()
    if ENV_FILE.is_file():
        ENV_FILE.chmod(0o600)
    LOCAL_ROOT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("0.0.0.0", port), make_handler(token))
    print(f"soulseek-helper on {port}", flush=True)
    server.serve_forever()
    return 0


def main() -> int:
    args = sys.argv[1:]
    if args and args[0] == "status":
        print(json.dumps(status(), indent=2))
        return 0
    port = 5042
    if "--port" in args:
        port = int(args[args.index("--port") + 1])
    return serve(port)


if __name__ == "__main__":
    raise SystemExit(main())
