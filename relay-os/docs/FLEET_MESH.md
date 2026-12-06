# LAN fleet mesh (IRC-default Relay server)

**Status:** IRC mesh + **M4–M6 SI routine store** live (durable disk + `/api/si-cache/*` peer HTTP + LAN lookup + curated distro seed + **backends on miss**). mDNS discover stub [`../scripts/si-cache-mdns-discover.sh`](../scripts/si-cache-mdns-discover.sh); env merge [`../scripts/enable-si-cache-peers.sh`](../scripts/enable-si-cache-peers.sh) (keeps static `RELAY_SI_CACHE_PEERS`); peer smoke [`../scripts/si-cache-peer-smoke.sh`](../scripts/si-cache-peer-smoke.sh). Channel-history stub `GET /api/si-cache/channel-history`. Appliance binds gateway **`0.0.0.0:8088`** so host-only peers can HIT SI/MCP (exposes on every NIC — prefer host-only / trusted LAN + firewall).
**Focus:** **100% SI** — every mesh capability exists to make SI cheaper, closer, and always-on across the LAN.  
**SI routine cache (architecture):** [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) — Fastly-like edge HIT/MISS with **routine template keys + variable slots**; product language is **SI**, not “AI.”  
**OS MCP (execution):** [`SI_OS_MCP.md`](SI_OS_MCP.md) — onboard agent and user share the same manage-my-OS tools (no private agent wiring).  
**Public / VPS server roles** (light mesh vs publisher full, Linode live + Rackspace retired): [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · ports [`SERVER_PORTS.md`](SERVER_PORTS.md).

## North star

Every clevos / Relay **server** node on a LAN **automatically** joins a **fleet mesh**. IRC is a **default** server feature (not an optional bolt-on), sitting alongside the rest of the Relay server surface (git park, hooks, catalog, SSR/bake, etc.).

LAN machines become peers that:

| Capability | Role for SI |
|------------|-------------|
| **Fleet mesh** | Discover peers; share identity / catalog / tip state without central cloud |
| **Channel mirrors + history** | Same IRC channels + CHATHISTORY on every node; SI and humans see one continuous room |
| **SI routine / inference cache** | Edge-style HIT for common SI asks (OS routine templates first); cache completions / tool plans on the LAN + promote common entries to the OS distribution repo — [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) |
| **Extensible mesh services** | Anything we add later (media index, bake cache, translation memory, …) rides the same peer bus |

```mermaid
flowchart LR
  subgraph lan [LAN]
    A[clevos_or_gateway_A]
    B[clevos_or_gateway_B]
    C[clevos_or_gateway_C]
  end
  A <-->|IRC_default_bus| B
  B <-->|IRC_default_bus| C
  A --- M[channel_mirrors_history]
  B --- I[SI_routine_cache]
  C --- X[future_mesh_services]
  M --> SI[SI_agents]
  I --> SI
  X --> SI
```

## Defaults (product contract)

1. **IRC on by default** in the Relay **server** profile (gateway / whole-OS appliance / any machine that runs Relay server).
2. **Auto-mesh on LAN** — zero-touch peer discovery where safe (mDNS / local IRC / known Ergo); no “install IRC later” step for fleet nodes.
3. **Channel mirrors + history** — peers mirror relevant channels and retain history so SI panels and chat UIs are consistent offline/LAN-first.
4. **SI routine / inference cache** — first-class mesh service: share and reuse SI artifacts across the fleet; prefer **routine template + slots** for OS asks so variable paths still HIT.
5. **SI-first** — mesh features are justified by SI latency, cost, continuity, and locality — not generic “P2P for its own sake.”

## Relationship to existing work

| Piece | How it fits |
|-------|-------------|
| Fleet `#relay` IRC sync (pub1 / mesh) | Production pattern to **generalize** to LAN/home fleets |
| Clevertree Chat / Console / SI panels | **Same room UI**, two buses: **Console** = private local IRC `#console` (this host + OS SI bot + MCP); **Chat** = fleet IRC `#clevos-fleet`. **Topics** (`[[t:N]]`) = multiple chats per channel — [`CHAT.md`](CHAT.md). Dual input + non-blocking jobs. Sysinfo widgets are local-host only. |
| `relay-gateway` | Hosts IRC client/server hooks + SI cache MCP + `/api/si-cache/*` peer HTTP (M4) |
| Profile **C** web | UI front door; mesh runs as **server** services under the hood |
| Profile **A** / **gateway** | Install paths that enable the full server + IRC mesh by default |

## Non-goals (this doc)

- Replacing public Ergo/fleet ops with a new protocol this phase
- Shipping a custom IRCd in CleverScript
- Making Profile C browser-only installs run a full mesh daemon without opt-in (web profile stays lean; **server** profiles default-on)

## Local Ergo (no sudo, no fleet secrets)

A single box (or a LAN hub) runs its own Ergo IRCd; the gateway's existing SASL mesh client joins it with a locally-minted account. Fleet/pub1 credentials are **not** needed for this.

```bash
scripts/ergo-local.sh install     # Ergo 2.19.1 release (sha256-verified) → ~/.local/opt/ergo; config + db in ~/.local/state/clevos/ergo
scripts/ergo-local.sh start       # loopback 127.0.0.1:6667 (CLEVOS_ERGO_LAN=1 adds self-signed TLS :6697 on all NICs)
scripts/ergo-local.sh register    # NickServ account = hostname; writes ~/.config/clevos/irc-mesh.env (0600, never commit)
scripts/ergo-local.sh unit        # optional: systemd --user service clevos-ergo
scripts/enable-fleet-mesh.sh      # RELAY_IRC_MESH=1, #relay, 127.0.0.1:6667, TLS off, SI cache fleet arm

set -a; . ~/.config/clevos/relay.env; . ~/.config/clevos/irc-mesh.env; set +a
relay-gateway serve --repo <bare-repos-dir> --bind 127.0.0.1:8088
curl -s http://127.0.0.1:8088/internal/irc/status     # loopback-only: connected, nodes, events
```

Ubuntu's `ergo` apt package is an unrelated quantum-chemistry program — do not install it; the script pulls `ergochat/ergo` releases.

### Smoke — 2026-12-05 (one host, two gateway nodes)

| Check | Result |
|-------|--------|
| Ergo 2.19.1 up on loopback, history on (in-memory, 2048 lines/channel) | OK |
| Gateway (`e10b429`, release build) SASL → local Ergo, joins `#relay` | OK — `irc_mesh: joined account=paradigm channel=#relay` |
| Node HELLO / RESYNC posted; CHATHISTORY replays them to a late joiner | OK |
| Second node (`paradigm-b`, own account) joins; node A lists it in `nodes` | OK — `{"paradigm-b": {"role": "replica", ...}}` |
| Node B learns node A | OK (re-run same day) — gateway now answers any live `RESYNC` from another node with `HELLO` (rate-limited to one per 5s; replayed HELLOs are dropped by `collapse_replay`, so a late joiner needs the live answer). B's `nodes` = `{"paradigm": {"role": "replica", ...}}` within 1s of joining |
| Kubo multiaddr exchange over `#relay` (`scripts/ipfs-mesh-irc.py`) | OK — node B reads node A's `IPFS peer=… addrs=…` from history and would dial it |

### Still open (needs a second physical/VM node or fleet creds)

- Real two-machine LAN mesh: point node B's `RELAY_IRC_MESH_ADDR` at node A's Ergo (`CLEVOS_ERGO_LAN=1` → TLS :6697) or federate per-node Ergos. Requires a second box/VM with the gateway installed.
- **2026-12-05 — multi-VM host-only:** VirtualBox `clevos-appliance` with `nic2=hostonly` (`vboxnet0`). Guest lease **`192.168.56.103`** (earlier `.101`/`.102`). **Worked from host:** ping; SI/MCP on `:8088`; **PUT on guest → host MCP lookup `HIT` `source=lan`** with `RELAY_SI_CACHE_PEERS=http://192.168.56.103:8088` ([`si-cache-peer-smoke.sh`](../scripts/si-cache-peer-smoke.sh)). `validate-clevos-os-mcp.mjs` **PASS** on host-only. **Still open:** NAT SSH `:2223` hang; host-only SSH key for this lease; KVM `:2222` not running this session. Same-host Ergo 2-node remains green.
- Joining the **fleet** Ergo on pub1 needs `RELAY_IRC_ACCOUNT` / `RELAY_IRC_PASSWORD` (or CertFP) issued by fleet ops — not minted locally.
- mDNS auto-discovery of the Ergo hub (today: static `RELAY_IRC_MESH_ADDR`). SI cache HTTP peers: discover stub + [`enable-si-cache-peers.sh`](../scripts/enable-si-cache-peers.sh) merges mDNS browse into env **without wiping** static `RELAY_SI_CACHE_PEERS`.

### LAN bind exposure (hardening)

Appliance `RELAY_BIND=0.0.0.0:8088` serves **`/api/si-cache/*`** and **`/api/mcp/clevos-os`** on **every** NIC. Treat as **trusted host-only / lab LAN only**:

| Control | Guidance |
|---------|----------|
| Prefer host-only | VirtualBox `nic2=hostonly` (`vboxnet0`); do not bridge SI to untrusted Wi‑Fi |
| Loopback-only | systemd drop-in `Environment=RELAY_BIND=127.0.0.1:8088` when peers are not needed |
| Host firewall allowlist | e.g. `ufw allow from 192.168.56.0/24 to any port 8088 proto tcp` and deny 8088 from other zones; or `iptables -A INPUT -i vboxnet0 -p tcp --dport 8088 -j ACCEPT` then drop elsewhere |
| Peer list | Static + mDNS via `enable-si-cache-peers.sh` — still no gateway request IP allowlist (proposed later) |
| Destructive MCP | Still **confirm-gated** (`confirm: true`); HIT never silent-executes — smoke: `node ../relay-gateway/scripts/validate-clevos-os-mcp.mjs http://192.168.56.x:8088` |

### `RELAY_SI_CACHE_PEERS` example (host ↔ VB guest)

Validated 2026-12-05 (guest **`.103`**) — put on guest, lookup HIT `lan` on host:

```bash
# Guest host-only address (vboxnet0 DHCP — confirm with ping/nmap; lease moves):
export RELAY_SI_CACHE_PEERS=http://192.168.56.103:8088
# Merge into env (keeps any existing static peers; optional Avahi browse):
# ./scripts/enable-si-cache-peers.sh --no-mdns "$RELAY_SI_CACHE_PEERS"
# ./scripts/enable-si-cache-peers.sh   # also browse _clevos-si._tcp
# One-shot smoke (spawns local gateway on :19088):
# ./scripts/si-cache-peer-smoke.sh "$RELAY_SI_CACHE_PEERS"

curl -sS "$RELAY_SI_CACHE_PEERS/api/si-cache"
curl -sS "$RELAY_SI_CACHE_PEERS/api/mcp/clevos-os?health=1"
```

Current appliance OVA ships M4–M6 + `RELAY_BIND=0.0.0.0:8088` — host can `curl http://192.168.56.x:8088/api/si-cache` directly on host-only. Ergo-only: `openssl s_client -connect 192.168.56.x:6697`.

## Phase hook

See **Phase 10** in [`../PHASES.md`](../PHASES.md).
