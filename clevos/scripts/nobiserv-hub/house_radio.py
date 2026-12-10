#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""NobiServ house radio — broadcast mode from active_plan.json.

Picks playable sources (prefer SomaFM .pls / http streams). ffmpeg → RTP.
Python 2.7+ / 3.x. Catch-up: on start, play the block that should be live now.
"""
from __future__ import print_function

import json
import os
import random
import re
import signal
import subprocess
import sys
import time
from datetime import datetime

try:
    from urllib.request import urlopen
except ImportError:
    from urllib2 import urlopen

HUB_ROOT = os.environ.get("CLEVOS_HUB_ROOT", os.path.expanduser("~/clevos-hub"))
STATE_DIR = os.environ.get("CLEVOS_HUB_STATE", os.path.join(HUB_ROOT, "state"))
RTP_URL = os.environ.get("CLEVOS_RADIO_RTP", "rtp://239.255.77.90:5011")
# Dedicated audio group — do not collide with Watch Together video 239.255.77.89:5010
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")


def _read(path):
    with open(path, "rb") as f:
        return f.read()


def load_plan():
    path = os.path.join(STATE_DIR, "active_plan.json")
    if not os.path.isfile(path):
        return None
    return json.loads(_read(path).decode("utf-8"))


def minutes_now():
    n = datetime.now()
    return n.hour * 60 + n.minute


def parse_at(at):
    h, m = at.split(":")
    return int(h) * 60 + int(m)


def active_block(blocks):
    if not blocks:
        return None
    now = minutes_now()
    ordered = sorted(blocks, key=lambda b: parse_at(b["at"]))
    current = ordered[-1]
    for b in ordered:
        if parse_at(b["at"]) <= now:
            current = b
    return current


def resolve_stream(src):
    """Return a direct ffmpeg-friendly URL; prefer SomaFM/http over YT Music."""
    low = src.lower()
    if "youtube.com" in low or "youtu.be" in low:
        return None
    if low.endswith(".pls") or "somafm.com" in low:
        try:
            raw = urlopen(src, timeout=20).read().decode("utf-8", "replace")
        except Exception as e:
            print("pls fetch failed: %s" % e)
            return None
        for line in raw.splitlines():
            if line.lower().startswith("file") and "=" in line:
                url = line.split("=", 1)[1].strip()
                if url.startswith("http"):
                    return url
        return None
    if low.endswith(".m3u"):
        # Broadcast wants one endless input: prefer the M3U's stream entry.
        try:
            raw = urlopen(src, timeout=20).read().decode("utf-8", "replace")
        except Exception as e:
            print("m3u fetch failed: %s" % e)
            return None
        urls = [l.strip() for l in raw.splitlines() if l.strip().startswith("http")]
        streams = [u for u in urls if "somafm.com" in u.lower()]
        return (streams or urls or [None])[0]
    if src.startswith("http://") or src.startswith("https://"):
        return src
    if os.path.isfile(src):
        return src
    return None


def pick_playlist(block):
    pls = list(block.get("playlists") or [])
    if not pls:
        return None
    pick = block.get("pick") or "first"
    if pick == "random":
        random.shuffle(pls)
    for p in pls:
        url = resolve_stream(p.get("src") or "")
        if url:
            return p.get("title") or "stream", url
    # fallback: first somafm-looking even if order preserved
    for p in pls:
        if "somafm" in (p.get("src") or "").lower():
            url = resolve_stream(p["src"])
            if url:
                return p.get("title") or "stream", url
    return None


def rtp_dest():
    # rtp://239.x.x.x:port → ffmpeg rtp://ip:port
    m = re.match(r"rtp://([^:/]+):(\d+)", RTP_URL)
    if not m:
        return "239.255.77.90", 5011
    return m.group(1), int(m.group(2))


def start_ffmpeg(url):
    ip, port = rtp_dest()
    cmd = [
        FFMPEG,
        "-re",
        "-i",
        url,
        "-vn",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        "-f",
        "rtp",
        "rtp://%s:%d" % (ip, port),
    ]
    print("ffmpeg:", " ".join(cmd))
    devnull = open(os.devnull, "wb")
    return subprocess.Popen(cmd, stdout=devnull, stderr=devnull)


def announce(title, src):
    path = os.path.join(STATE_DIR, "radio_announce.txt")
    line = "broadcasting %s %s (%s)\n" % (RTP_URL, title, src)
    with open(path, "wb") as f:
        f.write(line.encode("utf-8"))
    # IRC bot picks this up if running
    print(line.strip())


def main():
    stop = {"v": False}

    def _sig(_s, _f):
        stop["v"] = True

    signal.signal(signal.SIGINT, _sig)
    signal.signal(signal.SIGTERM, _sig)

    proc = None
    current_key = None
    while not stop["v"]:
        plan = load_plan()
        if not plan or plan.get("mode") != "broadcast":
            if proc and proc.poll() is None:
                proc.terminate()
                proc = None
            current_key = None
            time.sleep(5)
            continue
        block = active_block(plan.get("blocks") or [])
        if not block:
            time.sleep(5)
            continue
        picked = pick_playlist(block)
        if not picked:
            print("no playable source for block %s" % block.get("at"))
            time.sleep(30)
            continue
        title, url = picked
        key = "%s|%s|%s" % (block.get("at"), title, url)
        if key != current_key or (proc and proc.poll() is not None):
            if proc and proc.poll() is None:
                proc.terminate()
                for _ in range(50):
                    if proc.poll() is not None:
                        break
                    time.sleep(0.1)
                if proc.poll() is None:
                    proc.kill()
            announce(title, url)
            proc = start_ffmpeg(url)
            current_key = key
        time.sleep(3)
    if proc and proc.poll() is None:
        proc.terminate()
    return 0


if __name__ == "__main__":
    sys.exit(main() or 0)
