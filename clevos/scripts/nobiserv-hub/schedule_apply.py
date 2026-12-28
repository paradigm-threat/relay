#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Terraform-like reconcile of day.md + automation.json for this server.

Python 2.7+ / 3.x. Writes applied state under HUB_STATE.
Modes: broadcast (house RTP) | local (on-device ct-schedule only).
"""
from __future__ import print_function

import hashlib
import json
import os
import re
import sys

try:
    import configparser
except ImportError:
    import ConfigParser as configparser  # noqa: N813

HUB_ROOT = os.environ.get(
    "CLEVOS_HUB_ROOT",
    os.path.expanduser("~/clevos-hub"),
)
HOME_TIP = os.environ.get(
    "CLEVOS_HOME_TIP",
    os.path.join(HUB_ROOT, "home"),
)
STATE_DIR = os.environ.get(
    "CLEVOS_HUB_STATE",
    os.path.join(HUB_ROOT, "state"),
)
SERVER_ID = os.environ.get(
    "CLEVOS_SERVER_ID",
    os.uname()[1].split(".")[0].lower(),
)


def _read(path):
    with open(path, "rb") as f:
        return f.read()


def _write(path, data):
    d = os.path.dirname(path)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    with open(path, "wb") as f:
        f.write(data if isinstance(data, bytes) else data.encode("utf-8"))


def load_json(path):
    return json.loads(_read(path).decode("utf-8"))


def parse_day_md(text):
    """Return list of {at, pick, playlists:[{title,src}]}."""
    blocks = []
    for m in re.finditer(
        r'<ct-schedule\s+([^>]*)>(.*?)</ct-schedule>',
        text,
        re.I | re.S,
    ):
        attrs = m.group(1)
        body = m.group(2)
        at_m = re.search(r'at="([^"]+)"', attrs)
        pick_m = re.search(r'pick="([^"]+)"', attrs)
        playlists = []
        for pm in re.finditer(
            r'<ct-playlist\s+([^>]*)>\s*</ct-playlist>',
            body,
            re.I,
        ):
            a = pm.group(1)
            title = re.search(r'title="([^"]*)"', a)
            src = re.search(r'src="([^"]*)"', a)
            playlists.append(
                {
                    "title": title.group(1) if title else "",
                    "src": src.group(1) if src else "",
                }
            )
        blocks.append(
            {
                "at": at_m.group(1) if at_m else "",
                "pick": pick_m.group(1) if pick_m else "first",
                "playlists": playlists,
            }
        )
    return blocks


def _slug(raw):
    text = (raw or "").strip().lower()
    out = []
    dash = False
    for ch in text:
        if ("a" <= ch <= "z") or ("0" <= ch <= "9"):
            out.append(ch)
            dash = False
        elif out and not dash:
            out.append("-")
            dash = True
    return "".join(out).strip("-")[:40]


def assignment_for(automation, server_id):
    schedules = automation.get("schedules") or {}
    day = schedules.get("day") or {}
    default_path = day.get("path") or "hooks/client/schedules/day.md"
    path = default_path
    mode = None
    want = _slug(server_id)
    for row in day.get("assignments") or []:
        if _slug(row.get("server") or "") == want:
            mode = row.get("mode") or "local"
            path = row.get("path") or default_path
            break
    return path, mode


def fingerprint(parts):
    h = hashlib.sha256()
    for p in parts:
        h.update(p if isinstance(p, bytes) else p.encode("utf-8"))
        h.update(b"\0")
    return h.hexdigest()


def apply():
    auto_path = os.path.join(HOME_TIP, "hooks/client/fleet/automation.json")
    if not os.path.isfile(auto_path):
        print("no automation.json at %s — strip" % auto_path)
        strip()
        return 0

    automation = load_json(auto_path)
    rel_path, mode = assignment_for(automation, SERVER_ID)
    stamp_path = os.path.join(STATE_DIR, "schedule_applied.json")

    if mode is None:
        print("server %s not assigned — strip" % SERVER_ID)
        strip()
        return 0

    day_path = os.path.join(HOME_TIP, rel_path)
    day_text = _read(day_path).decode("utf-8")
    blocks = parse_day_md(day_text)
    fp = fingerprint(
        [
            SERVER_ID,
            mode,
            rel_path,
            day_text,
            json.dumps(automation, sort_keys=True),
        ]
    )

    desired = {
        "server": SERVER_ID,
        "mode": mode,
        "schedule_path": rel_path,
        "fingerprint": fp,
        "blocks": blocks,
    }

    prev = {}
    if os.path.isfile(stamp_path):
        try:
            prev = load_json(stamp_path)
        except Exception:
            prev = {}

    if prev.get("fingerprint") == fp:
        print("schedule already applied (%s %s)" % (SERVER_ID, mode))
        return 0

    plan_path = os.path.join(STATE_DIR, "active_plan.json")
    _write(plan_path, json.dumps(desired, indent=2, sort_keys=True) + "\n")
    _write(stamp_path, json.dumps(desired, indent=2, sort_keys=True) + "\n")

    # Signal house-radio / local OS hooks
    flag = os.path.join(STATE_DIR, "schedule_reload")
    _write(flag, fp + "\n")
    print("applied schedule for %s mode=%s blocks=%d" % (SERVER_ID, mode, len(blocks)))
    return 0


def strip():
    stamp_path = os.path.join(STATE_DIR, "schedule_applied.json")
    plan_path = os.path.join(STATE_DIR, "active_plan.json")
    for p in (stamp_path, plan_path):
        if os.path.isfile(p):
            os.remove(p)
    flag = os.path.join(STATE_DIR, "schedule_reload")
    _write(flag, "strip\n")
    print("stripped managed schedule for %s" % SERVER_ID)
    return 0


def main(argv):
    cmd = argv[1] if len(argv) > 1 else "apply"
    if cmd == "apply":
        return apply()
    if cmd == "strip":
        return strip()
    if cmd == "show":
        plan = os.path.join(STATE_DIR, "active_plan.json")
        if os.path.isfile(plan):
            sys.stdout.write(_read(plan).decode("utf-8"))
        else:
            print("no active plan")
        return 0
    sys.stderr.write("usage: schedule_apply.py [apply|strip|show]\n")
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv) or 0)
