# LAN fleet mesh (IRC-default Relay server)

**Status:** IRC mesh + **M4–M6 SI routine store** live (durable disk + `/api/si-cache/*` peer HTTP + LAN lookup + curated distro seed + **backends on miss**). mDNS discover stub [`../scripts/si-cache-mdns-discover.sh`](../scripts/si-cache-mdns-discover.sh); channel-history stub `GET /api/si-cache/channel-history`. VB host-only **Ergo + SI peer HTTP smoked** (`192.168.56.101` / `.102`; needs LAN `RELAY_BIND` + M4+ binary — stock OVA still loopback/pre-M4).  
**Focus:** **100% SI** — every mesh capability exists to make SI cheaper, closer, and always-on across the LAN.  
**SI routine cache (architecture):** [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) — Fastly-like edge HIT/MISS with **routine template keys + variable slots**; product language is **SI**, not “AI.”  
**OS MCP (execution):** [`SI_OS_MCP.md`](SI_OS_MCP.md) — onboard agent and user share the same manage-my-OS tools (no private agent wiring).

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
| Clevertree Chat / console / SI panels | Consumers of mirrored channels + history; dual input + non-blocking jobs — see [`CHAT.md`](CHAT.md) |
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
- **2026-12-05 — multi-VM host-only green (ops overlay):** VirtualBox `clevos-appliance` booted with `nic2=hostonly` (`vboxnet0`). After DHCP, guest **`192.168.56.101`** (also saw `.102` when dhcpcd+netplan overlapped). **Worked from host:** ping, SSH on host-only `:22` (key), Ergo TLS `:6697`, and — with host-built M6 `relay-gateway` + temporary `RELAY_BIND=0.0.0.0:8088` — direct `GET /api/si-cache`, MCP health, and `si_cache_lookup` **HIT** (`source: distro`). **Still blocked on stock OVA:** NAT SSH `:2223` banner hang; default `RELAY_BIND=127.0.0.1:8088` (host-only `:8088` refused); packaged pre-M4 binary (no `/api/si-cache`). Reverted LAN bind after smoke; next image needs M4+ payload + optional LAN bind drop-in. Same-host Ergo 2-node remains green.
- Joining the **fleet** Ergo on pub1 needs `RELAY_IRC_ACCOUNT` / `RELAY_IRC_PASSWORD` (or CertFP) issued by fleet ops — not minted locally.
- mDNS auto-discovery of the Ergo hub (today: static `RELAY_IRC_MESH_ADDR`). SI cache HTTP peers: stub [`../scripts/si-cache-mdns-discover.sh`](../scripts/si-cache-mdns-discover.sh) (`--self` / Avahi `_clevos-si._tcp`); gateway still reads static `RELAY_SI_CACHE_PEERS`.

### `RELAY_SI_CACHE_PEERS` example (host ↔ VB guest)

Validated 2026-12-05 on host-only once the guest served M4+ routes on a LAN bind:

```bash
# Guest host-only address (vboxnet0 DHCP; example lease — check `ip -4 -br a`):
export RELAY_SI_CACHE_PEERS=http://192.168.56.101:8088
# Optional mDNS stub (prints the same env shape):
# ./scripts/si-cache-mdns-discover.sh --self 8088
# ./scripts/si-cache-mdns-discover.sh   # browse _clevos-si._tcp when Avahi is up

curl -sS "$RELAY_SI_CACHE_PEERS/api/si-cache"
curl -sS "$RELAY_SI_CACHE_PEERS/api/mcp/clevos-os?health=1"
```

Stock OVA stays loopback-only: use `ssh -L 18088:127.0.0.1:8088 clevos@192.168.56.x` after swapping in an M4+ binary, or set a systemd drop-in `Environment=RELAY_BIND=0.0.0.0:8088` for true peer HTTP. Ergo-only smoke: `openssl s_client -connect 192.168.56.x:6697`.

## Phase hook

See **Phase 10** in [`../PHASES.md`](../PHASES.md).
