#!/usr/bin/env python3
"""Publisher side of the tip_sync bus: post SYNC for a tip on #clevos-global.

The relay-gateway mesh announces SYNC only on its own channel (#relay, +i).
Edges listed in fleet/servers.json (NobiServ sync_fetch.py, ClevOS MeshSyncService)
listen on the tip_sync channels from fleet/channels.json instead. Run this on the
publish_origin (pub1) after the tip bare repo has moved:

  ssh root@pub1.relaygateway.net 'python3 - clevos-home main' < announce_tip_sync.py

It signs in with the node's own fleet account (RELAY_IRC_ACCOUNT / RELAY_IRC_PASSWORD
from /opt/relay/irc-mesh.env), so edges see the server-stamped account tag = origin.
"""
from __future__ import annotations

import base64
import os
import socket
import subprocess
import sys
import time

ENV = os.environ.get("RELAY_IRC_ENV", "/opt/relay/irc-mesh.env")
DATA = os.environ.get("RELAY_REPO_PATH", "/opt/relay/data")
CHANNELS = os.environ.get("CLEVOS_TIP_SYNC_CHANNELS", "#clevos-global").split(",")
ORIGIN = os.environ.get("RELAY_NODE_FQDN", "pub1.relaygateway.net")


def load_env(path: str) -> dict[str, str]:
    out: dict[str, str] = {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"')
    return out


def tip(repo: str, branch: str) -> tuple[str, str]:
    git = ["git", "--git-dir", os.path.join(DATA, repo + ".git")]
    sha = subprocess.check_output(git + ["rev-parse", "refs/heads/" + branch], text=True).strip()
    try:
        prev = subprocess.check_output(git + ["rev-parse", sha + "^"], text=True, stderr=subprocess.DEVNULL).strip()
    except subprocess.CalledProcessError:
        prev = "-"
    return sha, prev


def main() -> int:
    repo = sys.argv[1] if len(sys.argv) > 1 else "clevos-home"
    branch = sys.argv[2] if len(sys.argv) > 2 else "main"
    env = load_env(ENV)
    account, password = env["RELAY_IRC_ACCOUNT"], env["RELAY_IRC_PASSWORD"]
    host, _, port = env.get("RELAY_IRC_MESH_ADDR", "127.0.0.1:6667").partition(":")
    sha, prev = tip(repo, branch)
    line = f"SYNC repo={repo} branch={branch} sha={sha} prev={prev} origin={ORIGIN} seq={int(time.time())}"

    sock = socket.create_connection((host, int(port or 6667)), timeout=20)
    buf = b""

    def send(text: str) -> None:
        sock.sendall((text + "\r\n").encode("utf-8"))

    def wait_for(*needles: str, timeout: float = 20, required: bool = True) -> str:
        nonlocal buf
        deadline = time.time() + timeout
        while time.time() < deadline:
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                text = raw.decode("utf-8", "replace").rstrip("\r")
                if text.startswith("PING"):
                    send("PONG" + text[4:])
                if any(n in text for n in needles):
                    return text
            sock.settimeout(max(0.1, deadline - time.time()))
            try:
                chunk = sock.recv(4096)
            except socket.timeout:
                break
            if not chunk:
                break
            buf += chunk
        if required:
            raise SystemExit(f"irc: timed out waiting for {needles}")
        return ""

    send("CAP REQ :sasl")
    send(f"NICK {account}")
    send(f"USER {account} 0 * :tip sync announce")
    wait_for("ACK :sasl", "ACK sasl")
    send("AUTHENTICATE PLAIN")
    wait_for("AUTHENTICATE +")
    send("AUTHENTICATE " + base64.b64encode(f"{account}\0{account}\0{password}".encode()).decode())
    result = wait_for(" 903 ", " 904 ", " 902 ")
    if " 903 " not in result:
        raise SystemExit("irc: sasl failed")
    send("CAP END")
    wait_for(" 001 ")
    for ch in CHANNELS:
        send(f"JOIN {ch}")
        # A multiclient session that is already in the channel gets no reply to JOIN.
        wait_for(" 366 ", timeout=3, required=False)
        send(f"PRIVMSG {ch} :{line}")
    time.sleep(1)
    send("QUIT :announced")
    sock.close()
    print(f"{','.join(CHANNELS)} {line}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
