#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""IRC SYNC → ff-only git fetch for NobiServ / allowlisted edges.

Reads fleet/servers.json + channels.json from the home tip working tree.
Joins tip_sync channels on the hub Ergo; acts on SYNC/MANIFEST/RESYNC from
publish_origin only. Tip_sync traffic is SYNC (publisher) + ERR (this node) only —
no HELLO / ACK / info. Python 2.7+ / 3.x. No SI/MCP.
"""
from __future__ import print_function

import json
import os
import re
import socket
import ssl
import subprocess
import sys
import time

HUB_ROOT = os.environ.get("CLEVOS_HUB_ROOT", os.path.expanduser("~/clevos-hub"))
HOME_TIP = os.environ.get("CLEVOS_HOME_TIP", os.path.join(HUB_ROOT, "home"))
STATE_DIR = os.environ.get("CLEVOS_HUB_STATE", os.path.join(HUB_ROOT, "state"))
SERVER_ID = os.environ.get(
    "CLEVOS_SERVER_ID",
    os.uname()[1].split(".")[0].lower(),
)
GIT = os.environ.get("GIT", "git")
APPLY = os.environ.get(
    "CLEVOS_SCHEDULE_APPLY",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "schedule_apply.py"),
)
# Prefer env; else hub Ergo from servers.json
IRC_HOST = os.environ.get("CLEVOS_IRC_HOST", "")
IRC_PORT = int(os.environ.get("CLEVOS_IRC_PORT", "6697"))
IRC_TLS = os.environ.get("CLEVOS_IRC_TLS", "1") != "0"
NICK = os.environ.get("CLEVOS_IRC_NICK", SERVER_ID)
PASS = os.environ.get("CLEVOS_IRC_PASSWORD", "")
ORIGIN_ALLOW = os.environ.get("CLEVOS_SYNC_ORIGIN", "pub1")


def _read(path):
    with open(path, "rb") as f:
        return f.read()


def _write(path, data):
    d = os.dirname(path)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    with open(path, "wb") as f:
        f.write(data if isinstance(data, bytes) else data.encode("utf-8"))


def load_json(path):
    return json.loads(_read(path).decode("utf-8"))


def load_fleet():
    servers = load_json(os.path.join(HOME_TIP, "hooks/client/fleet/servers.json"))
    channels = load_json(os.path.join(HOME_TIP, "hooks/client/fleet/channels.json"))
    return servers, channels


def me_listed(servers):
    for s in servers.get("servers") or []:
        if s.get("id") == SERVER_ID:
            return s
    return None


def tip_sync_channels(channels):
    out = []
    for c in channels.get("channels") or []:
        if c.get("tip_sync"):
            out.append(c.get("name"))
    return out or ["#clevos-global"]


def hub_ergo(servers, me):
    if IRC_HOST:
        return IRC_HOST, IRC_PORT
    hub_id = servers.get("hub") or "pub1"
    for s in servers.get("servers") or []:
        if s.get("id") == hub_id and s.get("ergo"):
            host, _, port = s["ergo"].partition(":")
            return host, int(port or "6697")
    if me and me.get("ergo"):
        host, _, port = me["ergo"].partition(":")
        return host, int(port or "6697")
    return "127.0.0.1", 6667


def parse_kv(text):
    out = {}
    for m in re.finditer(r"(\w+)=([^\s]+)", text):
        out[m.group(1)] = m.group(2)
    return out


def token(s, n=80):
    """IRC-safe single token (no spaces)."""
    t = re.sub(r"\s+", "_", (s or "").strip())
    t = re.sub(r"[^\w.\-:/@+]", "", t)
    if not t:
        t = "-"
    return t[:n]


def repo_path(repo):
    """Map SYNC repo name to local bare or working tree under HUB_ROOT."""
    # home tip
    if repo in ("clevos-home", "home", "clevos-user-home"):
        return os.path.join(HUB_ROOT, "home")
    if repo in ("clevos-music", "music"):
        return os.path.join(HUB_ROOT, "tips", "clevos-music")
    # bare tip clone
    bare = os.path.join(HUB_ROOT, "repos", repo + ".git")
    if os.path.isdir(bare):
        return bare
    wt = os.path.join(HUB_ROOT, "tips", repo)
    if os.path.isdir(wt):
        return wt
    return os.path.join(HUB_ROOT, "home") if "home" in repo else None


def already_at(path, sha):
    if not path or not os.path.isdir(path):
        return False
    try:
        out = subprocess.check_output(
            [GIT, "-C", path, "rev-parse", "HEAD"],
            stderr=subprocess.STDOUT,
        )
        return out.decode("utf-8").strip().startswith(sha[:12])
    except Exception:
        return False


def _run_git(args):
    """Run git; return (ok, reason_token)."""
    try:
        p = subprocess.Popen(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        out, err = p.communicate()
    except OSError as e:
        return False, "git_missing:%s" % token(str(e), 40)
    if p.returncode == 0:
        return True, "ok"
    msg = (err or out or b"").decode("utf-8", "replace").strip().splitlines()
    tail = msg[-1] if msg else "exit_%s" % p.returncode
    low = tail.lower()
    if "not found" in low or "no such" in low:
        reason = "not_found"
    elif "non-fast-forward" in low or "not a fast-forward" in low:
        reason = "non_ff"
    elif "permission" in low or "denied" in low:
        reason = "permission"
    elif "timed out" in low or "timeout" in low:
        reason = "timeout"
    elif "could not resolve" in low or "unable to access" in low:
        reason = "remote_unreachable"
    else:
        reason = "fetch_failed"
    return False, "%s:%s" % (reason, token(tail, 60))


def ff_fetch(path, sha, branch):
    if not path:
        return "err", "no_repo_path"
    if not os.path.isdir(path):
        return "err", "no_repo_dir"
    if sha and already_at(path, sha):
        return "ok", "already"
    remote = os.environ.get("CLEVOS_GIT_REMOTE", "origin")
    ok, reason = _run_git(
        [GIT, "-C", path, "fetch", "--ff-only", remote, branch or "main"]
    )
    if not ok:
        return "err", reason
    # working tree: merge ff
    if os.path.isdir(os.path.join(path, ".git")) or os.path.isfile(
        os.path.join(path, "HEAD")
    ):
        # bare: update local branch if possible
        if os.path.isfile(os.path.join(path, "HEAD")) and not os.path.isdir(
            os.path.join(path, ".git")
        ):
            pass
        else:
            ok, reason = _run_git(
                [GIT, "-C", path, "merge", "--ff-only", "FETCH_HEAD"]
            )
            if not ok:
                return "err", reason
    if sha and not already_at(path, sha):
        # try explicit checkout of sha on working tree
        if os.path.isdir(os.path.join(path, ".git")):
            ok, reason = _run_git(
                [GIT, "-C", path, "merge", "--ff-only", sha]
            )
            if not ok:
                return "err", reason
            if not already_at(path, sha):
                return "err", "tip_mismatch"
    return "ok", "fetched"


def after_fetch():
    """Apply schedules after a successful fetch. Returns None or error reason."""
    if not os.path.isfile(APPLY):
        return None
    try:
        p = subprocess.Popen(
            [sys.executable, APPLY, "apply"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        out, err = p.communicate()
        if p.returncode != 0:
            msg = (err or out or b"apply_failed").decode("utf-8", "replace").strip()
            line = msg.splitlines()[-1] if msg else "apply_failed"
            return "apply_failed:%s" % token(line, 60)
    except Exception as e:
        return "apply_failed:%s" % token(str(e), 60)
    return None


def irc_send(sock, line):
    data = (line + "\r\n").encode("utf-8")
    sock.sendall(data)


def irc_err(sock, channels, repo, reason, sha="", via=""):
    """Post ERR to every tip_sync channel. Channel traffic: SYNC + ERR only."""
    parts = [
        "ERR",
        "repo=%s" % token(repo or "-", 40),
        "reason=%s" % token(reason, 100),
        "node=%s" % token(SERVER_ID, 40),
    ]
    if sha:
        parts.append("sha=%s" % token(sha[:12], 12))
    if via:
        parts.append("via=%s" % token(via, 20))
    text = " ".join(parts)
    for ch in channels:
        if ch:
            irc_send(sock, "PRIVMSG %s :%s" % (ch, text))


def connect(host, port):
    raw = socket.create_connection((host, port), timeout=30)
    if IRC_TLS and port != 6667:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        return ctx.wrap_socket(raw, server_hostname=host)
    return raw


def handle_line(sock, sync_chans, channel, line, publishers):
    # Strip tags
    account = None
    if line.startswith("@"):
        try:
            tags, line = line.split(" ", 1)
        except ValueError:
            return
        for part in tags[1:].split(";"):
            if part.startswith("account="):
                account = part.split("=", 1)[1]
                break

    if " PRIVMSG " not in line:
        if line.startswith("PING"):
            irc_send(sock, "PONG" + line[4:])
        return

    try:
        prefix, rest = line.split(" PRIVMSG ", 1)
        dest, text = rest.split(" :", 1)
    except ValueError:
        return
    dest = dest.strip()
    if dest.lower() != channel.lower():
        return
    text = text.strip()
    nick = prefix[1:].split("!", 1)[0] if prefix.startswith(":") else ""

    if text.startswith("SYNC "):
        kv = parse_kv(text)
        origin = (kv.get("origin") or "").split(".")[0]
        if origin != ORIGIN_ALLOW and origin not in publishers:
            return
        # Prefer account tag == origin; else nick (light edge without tags)
        who = account or nick
        if who.split(".")[0] != origin and who != ORIGIN_ALLOW:
            irc_err(
                sock,
                sync_chans,
                kv.get("repo") or "-",
                "untrusted_origin:%s" % token(who, 40),
                kv.get("sha") or "",
                "sync",
            )
            return
        repo = kv.get("repo") or ""
        sha = kv.get("sha") or ""
        branch = kv.get("branch") or "main"
        path = repo_path(repo)
        status, reason = ff_fetch(path, sha, branch)
        if status != "ok":
            irc_err(sock, sync_chans, repo, reason, sha, "sync")
            return
        apply_err = after_fetch()
        if apply_err:
            irc_err(sock, sync_chans, repo, apply_err, sha, "sync")
        return

    if text.startswith("MANIFEST "):
        kv = parse_kv(text)
        origin = (kv.get("origin") or "").split(".")[0]
        if origin != ORIGIN_ALLOW and origin not in publishers:
            return
        tips = kv.get("tips") or ""
        for tip in tips.split(","):
            if not tip or "@" not in tip:
                continue
            name_br, _, sh = tip.partition(":")
            name, _, br = name_br.partition("@")
            if not sh:
                continue
            path = repo_path(name)
            if already_at(path, sh):
                continue
            status, reason = ff_fetch(path, sh, br or "main")
            if status != "ok":
                irc_err(sock, sync_chans, name, reason, sh, "manifest")
                continue
            apply_err = after_fetch()
            if apply_err:
                irc_err(sock, sync_chans, name, apply_err, sh, "manifest")
        return

    if text.startswith("RESYNC"):
        # Silent — publisher MANIFEST/SYNC is the sync plane; no HELLO/info.
        return


def publishers_from(servers):
    out = set([ORIGIN_ALLOW])
    for s in servers.get("servers") or []:
        if s.get("publish_origin"):
            out.add(s.get("id"))
    return out


def announce_radio_loop_file(sock):
    """If house_radio wrote radio_announce.txt, PRIVMSG music channel once then clear."""
    path = os.path.join(STATE_DIR, "radio_announce.txt")
    if not os.path.isfile(path):
        return
    try:
        text = _read(path).decode("utf-8").strip()
        os.remove(path)
    except Exception:
        return
    if text:
        music = os.environ.get("CLEVOS_MUSIC_CHANNEL", "#clevos-music")
        irc_send(sock, "PRIVMSG %s :%s" % (music, text))


def main():
    if not os.path.isdir(HOME_TIP):
        sys.stderr.write("HOME_TIP missing: %s\n" % HOME_TIP)
        return 2
    servers, channels = load_fleet()
    me = me_listed(servers)
    if not me:
        print("server %s not in servers.json — idle exit" % SERVER_ID)
        return 0
    chans = tip_sync_channels(channels)
    host, port = hub_ergo(servers, me)
    pubs = publishers_from(servers)
    print("sync_fetch node=%s ergo=%s:%s chans=%s" % (SERVER_ID, host, port, chans))

    while True:
        try:
            sock = connect(host, port)
            sock.settimeout(60)
            if PASS:
                irc_send(sock, "PASS %s" % PASS)
            irc_send(sock, "NICK %s" % NICK)
            irc_send(sock, "USER %s 0 * :clevos hub sync" % NICK)
            buf = b""
            joined = False
            while True:
                try:
                    chunk = sock.recv(4096)
                except socket.timeout:
                    announce_radio_loop_file(sock)
                    irc_send(sock, "PING :keepalive")
                    continue
                if not chunk:
                    break
                buf += chunk
                while b"\n" in buf:
                    raw, buf = buf.split(b"\n", 1)
                    line = raw.decode("utf-8", "replace").rstrip("\r")
                    if not joined and " 001 " in line:
                        for ch in chans:
                            irc_send(sock, "JOIN %s" % ch)
                        music = os.environ.get("CLEVOS_MUSIC_CHANNEL", "#clevos-music")
                        irc_send(sock, "JOIN %s" % music)
                        joined = True
                    for ch in chans:
                        handle_line(sock, chans, ch, line, pubs)
                    if line.startswith("PING"):
                        irc_send(sock, "PONG" + line[4:])
                    announce_radio_loop_file(sock)
        except Exception as e:
            # Cannot PRIVMSG while disconnected; next join stays quiet (SYNC/ERR only).
            print("irc reconnect after: %s" % e)
            time.sleep(5)
    return 0


if __name__ == "__main__":
    # py2 compat for print to stderr
    try:
        sys.exit(main() or 0)
    except KeyboardInterrupt:
        sys.exit(0)
