#!/usr/bin/env python3
"""Host member of #clevos-music on the local Ergo.

One IRC line per song. Other nicks may type. This process acts only when
~/.local/share/clevos/music/rules.md says the host accepts that request.
Loopback may post notices and take player commands. The LAN may read the
same lines, because a browser cannot open an IRC socket.
"""
from __future__ import annotations

import json
import re
import socket
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

CHANNEL = "#clevos-music"
NICK = "clevos-music"
IRC_ADDR = ("127.0.0.1", 6667)
HTTP_PORT = 8766
RULES = Path.home() / ".local/share/clevos/music/rules.md"
RTP = "rtp://239.255.77.89:5010"

PENDING: dict[str, str] = {"cmd": ""}
LINES: deque[str] = deque(maxlen=200)
SUBS: list[deque[str]] = []
LOCK = threading.Lock()
IRC: dict[str, socket.socket | None] = {"sock": None}


def rules() -> dict[str, bool]:
    try:
        text = RULES.read_text(encoding="utf-8").lower()
    except OSError:
        text = ""
    return {
        "broadcast": "accepts a request to broadcast" in text,
        "player": "accepts player requests" in text,
    }


def classify(line: str) -> str:
    allow = rules()
    low = line.lower()
    if allow["broadcast"] and any(
        phrase in low for phrase in ("broadcast", "listen", "hear what is playing")
    ):
        return "broadcast"
    if not allow["player"]:
        return ""
    if re.search(r"\b(skip|next)\b", low):
        return "next"
    if re.search(r"\bstop\b", low):
        return "stop"
    if re.search(r"\bplay\b", low):
        return "play"
    return ""


def publish(line: str) -> None:
    with LOCK:
        LINES.append(line)
        for sub in SUBS:
            sub.append(line)


def send_irc(text: str) -> None:
    sock = IRC.get("sock")
    if sock is None:
        return
    clean = text.replace("\r", " ").replace("\n", " ")[:400]
    try:
        sock.sendall(f"PRIVMSG {CHANNEL} :{clean}\r\n".encode("utf-8", "replace"))
    except OSError:
        return
    publish(f"{NICK}: {clean}")


def set_pending(cmd: str) -> None:
    with LOCK:
        PENDING["cmd"] = cmd


def irc_loop() -> None:
    while True:
        try:
            sock = socket.create_connection(IRC_ADDR, timeout=10)
            sock.settimeout(1.0)
            IRC["sock"] = sock
            sock.sendall(
                f"NICK {NICK}\r\nUSER {NICK} 0 * :clevos music\r\n".encode()
            )
            buf = ""
            joined = False
            while True:
                try:
                    chunk = sock.recv(4096)
                except socket.timeout:
                    chunk = b""
                if chunk == b"" and sock.fileno() < 0:
                    break
                if chunk:
                    buf += chunk.decode("utf-8", "replace")
                while "\n" in buf:
                    raw, buf = buf.split("\n", 1)
                    line = raw.strip("\r")
                    if line.startswith("PING"):
                        sock.sendall(("PONG " + line[5:] + "\r\n").encode())
                        continue
                    if not joined and " 001 " in line:
                        sock.sendall(f"JOIN {CHANNEL}\r\n".encode())
                        joined = True
                    if "PRIVMSG" not in line or CHANNEL not in line:
                        continue
                    try:
                        prefix, rest = line.split(" PRIVMSG ", 1)
                        nick = prefix.split("!")[0].lstrip(":")
                        _target, text = rest.split(" :", 1)
                    except ValueError:
                        continue
                    if nick == NICK:
                        continue
                    publish(f"{nick}: {text}")
                    cmd = classify(text)
                    if not cmd:
                        continue
                    if cmd == "broadcast":
                        set_pending("broadcast")
                        send_irc(f"broadcasting {RTP}")
                    else:
                        set_pending(cmd)
        except OSError:
            IRC["sock"] = None
            time.sleep(2)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        return

    def _json(self, code: int, obj: dict) -> None:
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _local(self) -> bool:
        return self.client_address[0] in {"127.0.0.1", "::1"}

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        path = urlparse(self.path).path.rstrip("/") or "/"
        if path == "/health":
            self._json(200, {"ok": True, "channel": CHANNEL})
            return
        if path == "/rules":
            try:
                text = RULES.read_text(encoding="utf-8")
            except OSError:
                text = ""
            self._json(200, {"ok": True, "text": text, "allow": rules()})
            return
        if path == "/pending":
            if not self._local():
                self._json(403, {"ok": False})
                return
            with LOCK:
                cmd = PENDING.get("cmd") or ""
            self._json(200, {"ok": True, "cmd": cmd})
            return
        if path == "/events":
            sub: deque[str] = deque()
            with LOCK:
                for old in LINES:
                    sub.append(old)
                SUBS.append(sub)
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            try:
                while True:
                    while sub:
                        line = sub.popleft()
                        self.wfile.write(f"data: {line}\n\n".encode())
                    self.wfile.flush()
                    time.sleep(0.5)
            except OSError:
                pass
            finally:
                with LOCK:
                    if sub in SUBS:
                        SUBS.remove(sub)
            return
        self._json(404, {"ok": False})

    def do_POST(self) -> None:
        if not self._local():
            self._json(403, {"ok": False})
            return
        path = urlparse(self.path).path.rstrip("/") or "/"
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        try:
            body = json.loads(raw.decode() or "{}")
        except json.JSONDecodeError:
            self._json(400, {"ok": False})
            return
        if path == "/notice":
            title = str(body.get("title") or "").strip()
            how = str(body.get("how") or "playing").strip()
            if not title:
                self._json(400, {"ok": False, "error": "missing title"})
                return
            send_irc(f"{title} — {how}")
            self._json(200, {"ok": True})
            return
        if path == "/ack":
            cmd = str(body.get("cmd") or "")
            with LOCK:
                if PENDING.get("cmd") == cmd:
                    PENDING["cmd"] = ""
            self._json(200, {"ok": True})
            return
        self._json(404, {"ok": False})


def main() -> int:
    threading.Thread(target=irc_loop, daemon=True).start()
    httpd = ThreadingHTTPServer(("0.0.0.0", HTTP_PORT), Handler)
    print(f"clevos music channel on :{HTTP_PORT} irc {CHANNEL}", flush=True)
    httpd.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
