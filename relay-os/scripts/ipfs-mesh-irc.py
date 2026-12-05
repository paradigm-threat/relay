#!/usr/bin/env python3
"""Phase 13 — exchange Kubo multiaddrs automatically over the fleet IRC mesh channel.

  ipfs-mesh-irc.py announce   post `IPFS peer=<id> addrs=<ma,...>` (LAN/private addrs) to #relay
  ipfs-mesh-irc.py sync       read #relay CHATHISTORY; `ipfs swarm peering add` + connect other nodes
  ipfs-mesh-irc.py both       announce then sync (cron / systemd timer friendly)
  --dry-run                   print instead of connecting

Automatic counterpart to the static CLEVOS_IPFS_SWARM_PEERS list in ipfs-mesh-peers.sh.
Reads RELAY_IRC_ACCOUNT / RELAY_IRC_PASSWORD / RELAY_IRC_MESH_ADDR / RELAY_IRC_MESH_CHANNEL from the
environment or ~/.config/clevos/{relay.env,irc-mesh.env}. The gateway ignores the IPFS verb, so this
rides the same channel without a protocol change. Kubo mDNS still covers same-subnet discovery;
this adds peers reachable across subnets/VPN that mDNS cannot see.
"""
import base64
import ipaddress
import json
import os
import re
import socket
import subprocess
import sys
import time

CFG_DIR = os.path.expanduser("~/.config/clevos")
LINE_RE = re.compile(r"\bIPFS peer=(\S+) addrs=(\S+)")


def load_env():
    env = {}
    for name in ("relay.env", "irc-mesh.env"):
        path = os.path.join(CFG_DIR, name)
        if os.path.exists(path):
            for line in open(path):
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    env[k] = v
    env.update({k: v for k, v in os.environ.items() if k.startswith("RELAY_")})
    for key in ("RELAY_IRC_ACCOUNT", "RELAY_IRC_PASSWORD"):
        if not env.get(key):
            sys.exit(f"missing {key} (run scripts/ergo-local.sh register, or set fleet credentials)")
    return env


def ipfs(*args):
    return subprocess.run([os.environ.get("IPFS_BIN", "ipfs"), *args], capture_output=True, text=True, check=True).stdout


def lan_addrs():
    info = json.loads(ipfs("id"))
    out = []
    for ma in info.get("Addresses") or []:
        m = re.match(r"/ip[46]/([^/]+)/", ma)
        # certhash (webtransport/webrtc) addrs blow the 512-byte IRC line; tcp + quic suffice on a LAN
        if not m or "certhash" in ma:
            continue
        ip = ipaddress.ip_address(m.group(1))
        if ip.is_private and not ip.is_loopback and not ip.is_link_local:
            out.append(ma.split("/p2p/")[0])
    return info["ID"], sorted(set(out))


class Irc:
    def __init__(self, env):
        host, port = env.get("RELAY_IRC_MESH_ADDR", "127.0.0.1:6667").rsplit(":", 1)
        if env.get("RELAY_IRC_TLS", "0") in ("1", "true", "yes"):
            sys.exit("TLS mesh not supported by this helper yet; use the local Ergo (RELAY_IRC_TLS=0)")
        self.chan = env.get("RELAY_IRC_MESH_CHANNEL") or env.get("RELAY_FLEET_CHANNEL") or "#relay"
        acct, pw = env["RELAY_IRC_ACCOUNT"], env["RELAY_IRC_PASSWORD"]
        self.s = socket.create_connection((host, int(port)), timeout=10)
        self.f = self.s.makefile("rw", newline="\r\n", encoding="utf-8", errors="replace")
        self.send("CAP LS 302")
        self.send(f"NICK {acct}-ipfs")
        self.send(f"USER {acct} 0 * :clevos ipfs mesh")
        self.send("CAP REQ :sasl draft/chathistory batch server-time message-tags")
        auth = base64.b64encode(f"{acct}\0{acct}\0{pw}".encode()).decode()
        for line in self.lines(until=" 001 "):
            if line.startswith("AUTHENTICATE +"):
                self.send(f"AUTHENTICATE {auth}")
            elif " ACK " in line and "sasl" in line:
                self.send("AUTHENTICATE PLAIN")
            elif any(f" {c} " in line for c in ("904", "905", "906")):
                sys.exit("SASL failed")
            elif " 903 " in line:
                self.send("CAP END")
        self.send(f"JOIN {self.chan}")

    def send(self, line):
        self.f.write(line + "\r\n")
        self.f.flush()

    def lines(self, until=None, timeout=8):
        end = time.time() + timeout
        for line in self.f:
            line = line.rstrip("\r\n")
            if line.startswith("PING"):
                self.send("PONG" + line[4:])
            yield line
            if (until and until in line) or time.time() > end:
                return

    def history(self, limit=500):
        self.send(f"CHATHISTORY LATEST {self.chan} * {limit}")
        out = []
        for line in self.lines(until="BATCH -"):
            if f"PRIVMSG {self.chan} :" in line:
                out.append(line.split(f"PRIVMSG {self.chan} :", 1)[1])
        return out

    def close(self):
        self.send("QUIT :done")
        self.s.close()


def announce(irc, dry):
    peer, addrs = lan_addrs()
    if not addrs:
        print("no private-network addresses on this Kubo node; nothing to announce")
        return peer
    msg = f"IPFS peer={peer} addrs={','.join(addrs)}"
    print(("would send: " if dry else "announce: ") + msg)
    if not dry:
        irc.send(f"PRIVMSG {irc.chan} :{msg}")
    return peer


def sync(irc, own, dry):
    latest = {}
    for text in irc.history():
        m = LINE_RE.search(text)
        if m and m.group(1) != own:
            latest[m.group(1)] = m.group(2).split(",")
    if not latest:
        print("no other IPFS mesh peers announced yet")
    for peer, addrs in latest.items():
        for ma in addrs:
            target = f"{ma}/p2p/{peer}"
            if dry:
                print(f"would connect: {target}")
                continue
            bin_ = os.environ.get("IPFS_BIN", "ipfs")
            # peering keeps the peer connected (Kubo re-dials) for the daemon's lifetime
            subprocess.run([bin_, "swarm", "peering", "add", target], capture_output=True)
            r = subprocess.run([bin_, "swarm", "connect", target], capture_output=True, text=True)
            print(f"{'ok  ' if r.returncode == 0 else 'fail'} {target} {r.stderr.strip()[:120]}")
            if r.returncode == 0:
                break


def main(argv):
    ops = [a for a in argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in argv
    if not ops or ops[0] not in ("announce", "sync", "both"):
        print(__doc__)
        return 2
    irc = Irc(load_env())
    try:
        own = json.loads(ipfs("id"))["ID"]
        if ops[0] in ("announce", "both"):
            announce(irc, dry)
        if ops[0] in ("sync", "both"):
            sync(irc, own, dry)
    finally:
        irc.close()
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
