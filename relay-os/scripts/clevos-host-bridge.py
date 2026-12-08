#!/usr/bin/env python3
"""clevos host bridge — list/launch Ubuntu .desktop apps for Profile C SPA.

Loopback only (127.0.0.1). Bare minimum: Device apps drawer + Exit to Ubuntu.
"""
from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

DEFAULT_PORT = 8765
PENDING_FIRE = {"id": ""}
# Remote Clevertree / MCP login chrome (SPA writes after IRC mcp_auth_complete).
REMOTE_LOGIN: dict = {
    "logged_in": False,
    "subject": "",
    "role": "",
    "api_base": "",
    "updated_at": "",
}
ALLOWED_ORIGINS = {
    "https://clevos.app",
    "https://clevos.relaygateway.net",
    "https://clevos-five.vercel.app",
    "http://127.0.0.1:8090",
    "http://localhost:8090",
    "http://127.0.0.1:8080",
    "http://localhost:8080",
    "null",
}


def desktop_dirs() -> list[Path]:
    home = Path.home()
    dirs = [
        home / ".local/share/applications",
        Path("/usr/share/applications"),
        Path("/usr/local/share/applications"),
        Path("/var/lib/snapd/desktop/applications"),
        Path("/var/lib/flatpak/exports/share/applications"),
        home / ".local/share/flatpak/exports/share/applications",
    ]
    extra = os.environ.get("XDG_DATA_DIRS", "")
    for part in extra.split(":"):
        if part:
            dirs.append(Path(part) / "applications")
    seen: set[str] = set()
    out: list[Path] = []
    for d in dirs:
        key = str(d)
        if key in seen:
            continue
        seen.add(key)
        if d.is_dir():
            out.append(d)
    return out


def parse_desktop(path: Path) -> dict | None:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    in_entry = False
    fields: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            in_entry = line == "[Desktop Entry]"
            continue
        if not in_entry or "=" not in line:
            continue
        key, _, val = line.partition("=")
        key = key.strip()
        if key in fields:
            continue
        fields[key] = val.strip()
    if fields.get("Type", "Application") != "Application":
        return None
    if fields.get("NoDisplay", "").lower() == "true":
        return None
    if fields.get("Hidden", "").lower() == "true":
        return None
    name = fields.get("Name")
    if not name:
        return None
    desktop_id = path.name
    icon = fields.get("Icon", "")
    return {
        "id": desktop_id,
        "title": name,
        "subtitle": "Device",
        "icon": icon_url(icon),
        "native": desktop_id,
        "nativeHref": f"native:desktop:{desktop_id}",
        "source": "device",
        "exec": fields.get("Exec", ""),
        "terminal": fields.get("Terminal", "").lower() == "true",
    }


def icon_url(icon: str) -> str:
    if not icon:
        return "/assets/ux-kit/assets/icons/apps.svg"
    if icon.startswith("/") and Path(icon).is_file():
        return f"/host-icon?path={icon}"
    # Themed name — SPA uses generic tile; bridge may later resolve via gtk
    return "/assets/ux-kit/assets/icons/apps.svg"


def list_apps(query: str = "") -> list[dict]:
    by_id: dict[str, dict] = {}
    for d in desktop_dirs():
        for path in sorted(d.glob("*.desktop")):
            app = parse_desktop(path)
            if not app:
                continue
            # Prefer user-local over system when same id
            if app["id"] not in by_id:
                by_id[app["id"]] = app
    apps = list(by_id.values())
    apps.sort(key=lambda a: a["title"].lower())
    q = (query or "").strip().lower()
    if q:
        apps = [
            a
            for a in apps
            if q in a["title"].lower()
            or q in a["id"].lower()
            or q in (a.get("exec") or "").lower()
        ]
    # Drop internal exec from API payload
    for a in apps:
        a.pop("exec", None)
        a.pop("terminal", None)
    return apps


def find_desktop_path(desktop_id: str) -> Path | None:
    name = desktop_id if desktop_id.endswith(".desktop") else f"{desktop_id}.desktop"
    for d in desktop_dirs():
        p = d / name
        if p.is_file():
            return p
    return None


def launch_app(desktop_id: str) -> tuple[bool, str]:
    path = find_desktop_path(desktop_id)
    if not path:
        return False, f"not found: {desktop_id}"
    # gtk-launch wants id without path; prefer gio for full path
    try:
        if subprocess.call(["gtk-launch", path.name], start_new_session=True) == 0:
            return True, "gtk-launch"
    except FileNotFoundError:
        pass
    try:
        r = subprocess.run(
            ["gio", "launch", str(path)],
            start_new_session=True,
            capture_output=True,
            text=True,
        )
        if r.returncode == 0:
            return True, "gio"
    except FileNotFoundError:
        pass
    try:
        subprocess.Popen(
            ["xdg-open", str(path)],
            start_new_session=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return True, "xdg-open"
    except OSError as e:
        return False, str(e)


def exit_to_ubuntu() -> tuple[bool, str]:
    pid_file = Path(os.environ.get("XDG_RUNTIME_DIR", "/tmp")) / "clevos-browser.pid"
    if pid_file.is_file():
        try:
            pid = int(pid_file.read_text().strip())
            os.kill(pid, signal.SIGTERM)
            return True, f"signaled {pid}"
        except (ValueError, ProcessLookupError, PermissionError) as e:
            return False, str(e)
    # Best-effort: close Chromium/Chrome app windows titled via WM — skip
    return False, "no browser pid (use Super / Alt+F4 / close window)"


DEBUG_LOG_PATH = Path(
    os.environ.get(
        "CLEVOS_DEBUG_LOG",
        str(Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local/state")) / "clevos" / "debug.jsonl"),
    )
)
DEBUG_RING: list[dict] = []
DEBUG_RING_MAX = 2000


def _append_debug(entries: list, meta: dict | None = None) -> int:
    DEBUG_LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with DEBUG_LOG_PATH.open("a", encoding="utf-8") as fh:
        for e in entries:
            if not isinstance(e, dict):
                continue
            row = dict(e)
            if meta:
                row.setdefault("_meta", meta)
            DEBUG_RING.append(row)
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
            n += 1
    if len(DEBUG_RING) > DEBUG_RING_MAX:
        del DEBUG_RING[: len(DEBUG_RING) - DEBUG_RING_MAX]
    return n


class Handler(BaseHTTPRequestHandler):
    server_version = "clevos-host-bridge/0.2"

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _origin_ok(self) -> str | None:
        origin = self.headers.get("Origin", "")
        if not origin:
            return "*"
        if origin in ALLOWED_ORIGINS:
            return origin
        # Allow any localhost / 127.0.0.1 port for local tip serve
        try:
            u = urlparse(origin)
            if u.hostname in ("127.0.0.1", "localhost"):
                return origin
        except Exception:
            pass
        return None

    def _cors(self) -> bool:
        allowed = self._origin_ok()
        if allowed is None:
            return False
        self.send_header("Access-Control-Allow-Origin", allowed)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type, Access-Control-Request-Private-Network",
        )
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Vary", "Origin")
        return True

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        if not self._cors():
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _json(self, code: int, obj: object) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        if not self._cors():
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        if path == "/health":
            self._json(
                200,
                {
                    "ok": True,
                    "service": "clevos-host-bridge",
                    "remote_login": bool(REMOTE_LOGIN.get("logged_in")),
                },
            )
            return
        if path == "/remote-login":
            self._json(
                200,
                {
                    "ok": True,
                    "logged_in": bool(REMOTE_LOGIN.get("logged_in")),
                    "subject": REMOTE_LOGIN.get("subject") or "",
                    "role": REMOTE_LOGIN.get("role") or "",
                    "api_base": REMOTE_LOGIN.get("api_base") or "",
                    "updated_at": REMOTE_LOGIN.get("updated_at") or "",
                },
            )
            return
        if path == "/schedule/pending":
            self._json(200, {"ok": True, "id": PENDING_FIRE.get("id") or ""})
            return
        if path == "/apps":
            from urllib.parse import parse_qs

            qs = parse_qs(parsed.query)
            q = (qs.get("q") or qs.get("query") or [""])[0]
            apps = list_apps(q)
            self._json(200, {"ok": True, "apps": apps, "count": len(apps)})
            return
        if path == "/debug/logs":
            from urllib.parse import parse_qs

            qs = parse_qs(parsed.query)
            try:
                limit = int((qs.get("limit") or ["200"])[0])
            except ValueError:
                limit = 200
            limit = max(1, min(limit, 1000))
            level = ((qs.get("level") or [""])[0] or "").lower()
            rows = list(DEBUG_RING)
            if level:
                order = {"debug": 0, "info": 1, "warn": 2, "error": 3}
                min_l = order.get(level, 0)
                rows = [r for r in rows if order.get(str(r.get("level") or "debug"), 0) >= min_l]
            self._json(
                200,
                {
                    "ok": True,
                    "count": len(rows[-limit:]),
                    "path": str(DEBUG_LOG_PATH),
                    "entries": rows[-limit:],
                },
            )
            return
        if path == "/host-icon":
            from urllib.parse import parse_qs

            qs = parse_qs(parsed.query)
            raw = (qs.get("path") or [""])[0]
            icon_path = Path(unquote(raw))
            if not icon_path.is_file() or not str(icon_path).startswith("/"):
                self.send_error(404)
                return
            data = icon_path.read_bytes()
            ctype = "image/png"
            if icon_path.suffix.lower() == ".svg":
                ctype = "image/svg+xml"
            elif icon_path.suffix.lower() in (".jpg", ".jpeg"):
                ctype = "image/jpeg"
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            body = json.loads(raw.decode("utf-8") or "{}")
        except json.JSONDecodeError:
            self._json(400, {"ok": False, "error": "invalid json"})
            return
        if path == "/launch":
            desktop_id = str(body.get("id") or body.get("native") or "").strip()
            if desktop_id.startswith("native:desktop:"):
                desktop_id = desktop_id[len("native:desktop:") :]
            if not desktop_id:
                self._json(400, {"ok": False, "error": "missing id"})
                return
            ok, how = launch_app(desktop_id)
            _append_debug(
                [
                    {
                        "level": "info" if ok else "warn",
                        "scope": "bridge",
                        "msg": "launch",
                        "data": {"id": desktop_id, "ok": ok, "via": how},
                    }
                ]
            )
            self._json(200 if ok else 404, {"ok": ok, "via": how, "id": desktop_id})
            return
        if path == "/debug/log":
            entries = body.get("entries") if isinstance(body.get("entries"), list) else []
            if not entries and isinstance(body.get("entry"), dict):
                entries = [body["entry"]]
            meta = {
                "source": str(body.get("source") or "client")[:80],
                "href": str(body.get("href") or "")[:300],
                "userAgent": str(body.get("userAgent") or "")[:160],
            }
            n = _append_debug(entries, meta)
            self._json(200, {"ok": True, "accepted": n, "path": str(DEBUG_LOG_PATH)})
            return
        if path == "/exit":
            ok, msg = exit_to_ubuntu()
            self._json(200, {"ok": ok, "message": msg})
            return
        if path == "/remote-login":
            # SPA posts after IRC-gated MCP auth; Bearer stays in browser memory only.
            logged_in = bool(body.get("logged_in"))
            if not logged_in:
                REMOTE_LOGIN.update(
                    {
                        "logged_in": False,
                        "subject": "",
                        "role": "",
                        "api_base": "",
                        "updated_at": "",
                    }
                )
            else:
                from datetime import datetime, timezone

                REMOTE_LOGIN.update(
                    {
                        "logged_in": True,
                        "subject": str(body.get("subject") or "")[:120],
                        "role": str(body.get("role") or "")[:40],
                        "api_base": str(body.get("api_base") or "")[:200],
                        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    }
                )
            self._json(
                200,
                {
                    "ok": True,
                    "logged_in": bool(REMOTE_LOGIN.get("logged_in")),
                    "subject": REMOTE_LOGIN.get("subject") or "",
                },
            )
            return
        if path == "/schedule":
            entries = body.get("entries") if isinstance(body.get("entries"), list) else []
            ok, msg = write_user_timers(entries)
            self._json(200, {"ok": ok, "message": msg, "count": len(entries)})
            return
        if path == "/schedule/fire":
            qs = parse_qs(parsed.query)
            sid = str(body.get("id") or (qs.get("id") or [""])[0]).strip()
            if not sid:
                self._json(400, {"ok": False, "error": "missing id"})
                return
            PENDING_FIRE["id"] = sid
            self._json(200, {"ok": True, "id": sid})
            return
        if path == "/schedule/ack":
            sid = str(body.get("id") or "").strip()
            if PENDING_FIRE.get("id") == sid:
                PENDING_FIRE["id"] = ""
            self._json(200, {"ok": True})
            return
        self._json(404, {"ok": False, "error": "not found"})


def write_user_timers(entries: list) -> tuple[bool, str]:
    """One systemd --user timer per wall-clock entry. The timer only records a fire."""
    import re

    unit_dir = Path.home() / ".config" / "systemd" / "user"
    unit_dir.mkdir(parents=True, exist_ok=True)
    for old in unit_dir.glob("clevos-schedule-*.timer"):
        old.unlink()
    for old in unit_dir.glob("clevos-schedule-*.service"):
        old.unlink()
    wrote = 0
    timers: list[str] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        sid = str(entry.get("id") or "").strip()
        at = str(entry.get("at") or "").strip()
        if not sid or not re.fullmatch(r"\d{2}:\d{2}", at):
            continue
        safe = re.sub(r"[^A-Za-z0-9_-]", "-", sid)[:80]
        service = unit_dir / f"clevos-schedule-{safe}.service"
        timer = unit_dir / f"clevos-schedule-{safe}.timer"
        service.write_text(
            "\n".join(
                [
                    "[Unit]",
                    "Description=ClevOS schedule fire",
                    "",
                    "[Service]",
                    "Type=oneshot",
                    "ExecStart=/usr/bin/curl -sS -X POST "
                    f"http://127.0.0.1:8765/schedule/fire?id={quote(sid, safe='')}",
                    "",
                ]
            ),
            encoding="utf-8",
        )
        timer.write_text(
            "\n".join(
                [
                    "[Unit]",
                    "Description=ClevOS schedule",
                    "",
                    "[Timer]",
                    f"OnCalendar=*-*-* {at}:00",
                    "Persistent=true",
                    "",
                    "[Install]",
                    "WantedBy=timers.target",
                    "",
                ]
            ),
            encoding="utf-8",
        )
        wrote += 1
        timers.append(timer.name)
    try:
        subprocess.run(["systemctl", "--user", "daemon-reload"], check=False, timeout=10)
        for name in timers:
            subprocess.run(
                ["systemctl", "--user", "enable", "--now", name],
                check=False,
                timeout=10,
            )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return False, f"wrote {wrote} timers; systemctl: {exc}"
    return True, f"wrote {wrote} timers"


def main() -> int:
    ap = argparse.ArgumentParser(description="clevos Ubuntu host bridge")
    ap.add_argument("--port", type=int, default=int(os.environ.get("CLEVOS_BRIDGE_PORT", DEFAULT_PORT)))
    ap.add_argument("--host", default="127.0.0.1")
    args = ap.parse_args()
    httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"clevos-host-bridge on http://{args.host}:{args.port}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
