#!/usr/bin/env python3
"""Drive the smoke VM over QMP: screenshots and keyboard input.

  qmp.py shot OUT.png          screendump (PPM -> PNG if Pillow/ImageMagick present)
  qmp.py keys ctrl-alt-t ret   send key chords (QEMU qcode names joined by '-')
  qmp.py type 'some text'      type ASCII text
  qmp.py click X Y [button]    absolute click (CLEVOS_VM_RES=WxH, default 1024x640)
  qmp.py cmd query-status      raw QMP command
"""
import json
import os
import shutil
import socket
import subprocess
import sys
import time

SOCK = os.path.join(os.environ.get("CLEVOS_VM_DIR", os.path.expanduser("~/VMs/clevos-smoke")), "qmp.sock")

SHIFTED = {'~': 'grave_accent', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7',
           '*': '8', '(': '9', ')': '0', '_': 'minus', '+': 'equal', '{': 'bracket_left',
           '}': 'bracket_right', '|': 'backslash', ':': 'semicolon', '"': 'apostrophe', '<': 'comma',
           '>': 'dot', '?': 'slash'}
PLAIN = {'`': 'grave_accent', '-': 'minus', '=': 'equal', '[': 'bracket_left', ']': 'bracket_right',
         '\\': 'backslash', ';': 'semicolon', "'": 'apostrophe', ',': 'comma', '.': 'dot', '/': 'slash',
         ' ': 'spc', '\n': 'ret', '\t': 'tab'}


class QMP:
    def __init__(self, path=SOCK):
        self.s = socket.socket(socket.AF_UNIX)
        self.s.connect(path)
        self.f = self.s.makefile("rw")
        self._read()
        self.cmd("qmp_capabilities")

    def _read(self):
        while True:
            msg = json.loads(self.f.readline())
            if "event" not in msg:
                return msg

    def cmd(self, name, **args):
        self.f.write(json.dumps({"execute": name, "arguments": args}) + "\n")
        self.f.flush()
        r = self._read()
        if "error" in r:
            raise RuntimeError(r["error"])
        return r.get("return")

    def chord(self, combo, hold=80):
        keys = [{"type": "qcode", "data": k} for k in combo.split("-")]
        self.cmd("send-key", keys=keys, **{"hold-time": hold})

    def click(self, x, y, width, height, button="left"):
        """Absolute click via usb-tablet; x/y in guest screen pixels."""
        ax = {"type": "abs", "data": {"axis": "x", "value": int(x * 32767 / width)}}
        ay = {"type": "abs", "data": {"axis": "y", "value": int(y * 32767 / height)}}
        self.cmd("input-send-event", events=[ax, ay])
        time.sleep(0.05)
        for down in (True, False):
            self.cmd("input-send-event", events=[{"type": "btn", "data": {"down": down, "button": button}}])
            time.sleep(0.05)

    def type(self, text, delay=0.03):
        for ch in text:
            if ch.isalpha() and ch.isupper():
                combo = "shift-" + ch.lower()
            elif ch.isalnum():
                combo = ch
            elif ch in SHIFTED:
                combo = "shift-" + SHIFTED[ch]
            elif ch in PLAIN:
                combo = PLAIN[ch]
            else:
                raise ValueError(f"unsupported char {ch!r}")
            self.chord(combo, hold=30)
            time.sleep(delay)


def shot(q, out):
    ppm = os.path.abspath(out) + ".ppm" if out.endswith(".png") else os.path.abspath(out)
    q.cmd("screendump", filename=ppm)
    if not out.endswith(".png"):
        return
    try:
        from PIL import Image
        Image.open(ppm).save(out)
    except ImportError:
        conv = shutil.which("magick") or shutil.which("convert")
        if not conv:
            print(f"left PPM at {ppm} (no Pillow/ImageMagick)")
            return
        subprocess.run([conv, ppm, out], check=True)
    os.remove(ppm)


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    q = QMP()
    op, rest = argv[1], argv[2:]
    if op == "shot":
        shot(q, rest[0])
    elif op == "keys":
        for combo in rest:
            q.chord(combo)
            time.sleep(0.15)
    elif op == "click":
        w, h = (int(v) for v in os.environ.get("CLEVOS_VM_RES", "1024x640").split("x"))
        q.click(int(rest[0]), int(rest[1]), w, h, *(rest[2:3] or ["left"]))
    elif op == "type":
        q.type(" ".join(rest))
    elif op == "cmd":
        print(json.dumps(q.cmd(rest[0], **(json.loads(rest[1]) if len(rest) > 1 else {})), indent=2))
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
