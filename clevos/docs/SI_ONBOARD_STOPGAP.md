# Onboard SI stopgap (server unavailable)

**Status:** Product contract + **MVP shipped** (MCP tick agent, loopback planner, Settings chip, smoke). Full IRC `#console` / Grokbot model still deferred.  
**Product language:** **SI** (system intelligence), never “AI” in clevos / Relay product copy.  
**Example onboard app:** **Grokbot** (or any local agent that speaks IRC + MCP). Names below use “onboard agent” generically.  
**Related:** [`FLEET_MESH.md`](FLEET_MESH.md) · [`CHAT.md`](CHAT.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md) · [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · [`SCHEDULER.md`](SCHEDULER.md) · [`../VISION.md`](../VISION.md)

---

## Problem

A Clever OS box must keep working when:

| Outage | Example |
|--------|---------|
| No public Relay / Ergo / park | WAN or VPS down |
| No cloud LLM backends | Provider outage or offline LAN |
| Local `relay-gateway` thin / restarting | Cache/MCP cold; mesh peers still reachable |

Users still need Console / Chat continuity, topic curation, and manage-my-OS plans. The stopgap is an **onboard agent app** that runs entirely on a machine the admin trusts — no dependency on a central SI server.

---

## North star (stopgap)

**clevos can run SI entirely from an onboard app** (e.g. Grokbot) that:

1. **Schedules** wake/poll cycles to answer **IRC** traffic and **MCP endpoint** events.
2. Speaks only on **authorized admin** IRC contexts (same admin channels / nick policy as the fleet).
3. May act as the **LAN SI backend** for every peer that is **currently connected with admin over IRC**.
4. Discovers work by **monitoring each peer’s default channel feed** (Console `#console` and/or fleet admin rooms — see below).
5. Issues **remote commands only via that peer’s MCP endpoint** (`/api/mcp/clevos-os`).
6. Never shells into peers: **all CLI / host execution stays local** on the machine whose MCP is called.

When the full Relay server + mesh cache path is healthy, this agent is optional. When the server path is degraded, the agent is the continuity layer.

```mermaid
flowchart TB
  subgraph lan [LAN]
    AdminHost[Admin_host_with_onboard_agent]
    PeerA[Peer_A_clevos]
    PeerB[Peer_B_clevos]
  end
  IRC[Admin_IRC_channels]
  AdminHost -->|scheduled_run| IRC
  PeerA -->|default_channel_feed| IRC
  PeerB -->|default_channel_feed| IRC
  AdminHost -->|monitor_feed| IRC
  AdminHost -->|MCP_only_remote| PeerA
  AdminHost -->|MCP_only_remote| PeerB
  PeerA -->|local_CLI_exec| LocalA[Host_shell_on_A]
  PeerB -->|local_CLI_exec| LocalB[Host_shell_on_B]
```

---

## Actors

| Actor | Role |
|-------|------|
| **Onboard agent** (Grokbot-class) | Local process or tip-hosted bot: schedule → read IRC → plan → MCP `tools/call` → optional IRC reply |
| **Admin host** | Machine where the agent runs; holds admin nick / SASL / CertFP; may also be a normal clevos peer |
| **Peer** | Any LAN clevos / Relay node joined to the same **admin IRC** context and exposing local MCP |
| **Relay server** | Preferred path when up (Ergo mesh, SI cache, gateway). Stopgap does **not** require it for basic Console continuity on the admin host |

---

## Authorization (locked)

Remote SI help is **admin-gated**. The onboard agent may drive a peer only when **all** hold:

| Gate | Rule |
|------|------|
| **Same admin IRC** | Peer nick is present on the shared **admin** channel(s) (or PM policy that mirrors admin), not merely on public `#clevos-fleet` |
| **Live presence** | Peer is **currently connected** to that IRC (no stale directory of “once-seen” LAN IPs) |
| **MCP reachability** | Agent can POST to the peer’s OS MCP base (loopback on that peer, or trusted LAN bind — [`FLEET_MESH.md`](FLEET_MESH.md) § LAN bind exposure) |
| **Confirm policy** | Destructive tools still need `confirm: true` on the peer MCP — HIT never silent-executes ([`SI_OS_MCP.md`](SI_OS_MCP.md)) |

**Non-admin** users on Chat remain read/speak per channel modes; they do **not** unlock remote MCP drive of other machines.

Suggested admin rooms (product names; map to Ergo config later):

| Context | Channel (illustrative) | Who |
|---------|------------------------|-----|
| This computer | `#console` | Local OS SI + onboard agent for **this** host |
| Admin fleet | `#clevos-admin` (or moderated admin slice) | Admins + SI bridges only (`+m` / ACL) |
| People / fleet | `#clevos-fleet` | Humans; **not** a remote-exec bus |

Exact channel names follow existing Chat / Console contracts ([`CHAT.md`](CHAT.md)); the stopgap must not invent a second private host API.

---

## Scheduled run

The onboard agent uses a **scheduled run** (OS clock / host bridge / user service — not a busy-wait in the browser tab) to:

| Tick | Work |
|------|------|
| **IRC** | Poll / drain default channel feeds for admin-authorized peers; pick up asks tagged for this computer or `@si` / bot nick |
| **MCP events** | Probe health (`GET …/clevos-os?health=1`), pending jobs / panel snapshot where exposed, and any local outbox the agent is responsible for |
| **Reply** | Post short SI replies on the same IRC bus (with `[[t:N]]` when Console topics apply) |

Scheduling should reuse the one wall-clock registrar story where possible ([`SCHEDULER.md`](SCHEDULER.md)) or a dedicated user unit for the agent binary — **not** a second invent-your-own poller inside CleverScript as the source of truth.

On the admin host, a degraded gateway still allows:

- Local `#console` + onboard agent ↔ local MCP (loopback)
- Agent-as-LAN-backend for peers that stay up even if a VPS “server” is gone

---

## LAN SI backend (onboard agent)

While the preferred path is peer SI routine cache + built-in backends on each gateway ([`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md)), the stopgap allows **one admin-hosted agent** to supply the **inference / planning backend** for **every LAN peer currently on admin IRC**:

1. **Discover** peers from IRC presence (admin channel NAMES / WHO / mesh HELLO — presence-first, not raw ARP).
2. **Monitor** each peer’s **default channel feed** (that peer’s `#console` mirror and/or admin room traffic addressed to that host).
3. **Classify / plan** on the admin host (onboard model or local rules + seed).
4. **Execute remotely only via MCP** — `tools/call` against `http://<peer>:8088/api/mcp/clevos-os` (or the peer’s configured MCP base).
5. **Never** open SSH, `rsh`, raw shell pipes, or agent-side `nmcli`/`apt` against another host.

### Safety: local CLI only

| Allowed | Forbidden |
|---------|-----------|
| MCP tool on peer → peer gateway runs host exec **locally** (`RELAY_OS_MCP_REAL_EXEC` etc.) | Agent runs shell commands on peer over IRC text |
| Confirm-gated destructive MCP on peer | Auto shell from chat “yes” without MCP confirm |
| Read-only MCP across LAN for status | Exposing peer MCP on untrusted Wi‑Fi without firewall allowlist |

**Rationale:** IRC is the **control / presence** bus. MCP is the **only** remote command channel. Host mutation stays inside the peer’s own process boundary so audit, confirm, and path allowlists remain those of that machine ([`SI_OS_MCP.md`](SI_OS_MCP.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md)).

```mermaid
sequenceDiagram
  participant User
  participant IRC as Admin_IRC
  participant Agent as Onboard_agent
  participant MCP as Peer_MCP
  participant Host as Peer_local_CLI
  User->>IRC: ask_on_peer_console
  Agent->>IRC: scheduled_read_feed
  Agent->>Agent: plan_SI
  Agent->>MCP: tools_call
  MCP->>Host: local_exec_only
  Host-->>MCP: result
  MCP-->>Agent: tool_result
  Agent->>IRC: reply_tagged
```

---

## What stays local vs what may be remote

| Concern | Where it runs |
|---------|----------------|
| IRC speak / listen | Admin host agent + each peer’s IRC client |
| Cache A topic curation / overlay | Prefer **each peer** (privacy; twofold Console — [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md)) |
| Cache B plan HIT | Peer local → LAN SI peers → **onboard agent backend** as stopgap fill |
| Destructive / pkg / power / fs mutate | **Only** on the target peer via its MCP |
| Cloud LLM | Optional; stopgap assumes **onboard** model first |

---

## Relationship to full mesh (not a replacement)

| Full Relay server path | Onboard stopgap |
|------------------------|-----------------|
| Ergo + `relay-gateway` mesh defaults | Agent works if peers still have local IRC + MCP |
| `/api/si-cache/*` LAN HIT | Agent may **fill** MISS as backend; still put plans through MCP/`si_cache_put` where policy allows |
| Distro seed **24** routines | Still preferred first HIT on each peer before calling the agent |
| Pub1 / VPS | Not required for LAN admin continuity |

When the server returns, prefer mesh cache and built-in backends again; keep the onboard agent as cold-spare or admin assistant.

---

## Non-goals

- Replacing MCP with IRC-encoded shell scripts
- Letting any `#clevos-fleet` nick remote-drive machines
- Running peer CLI from the admin host’s shell over the network
- Requiring Grok/xAI specifically — **Grokbot** is an example shape; any onboard agent that meets IRC + MCP + schedule + admin ACL qualifies
- Shipping a second undocumented host API “for the bot only”

---

## Implementation status

### Shipped (MVP)

| Piece | Path |
|-------|------|
| Agent tick (MCP-only) | [`../scripts/si-onboard-agent.mjs`](../scripts/si-onboard-agent.mjs) — `--once` / `--serve` / `--install-user-timer` |
| Loopback planner | `POST http://127.0.0.1:18087/api/si/plan` (set peer `RELAY_SI_BACKEND_URL=http://127.0.0.1:18087`) |
| User timer units | [`../scripts/systemd/clevos-si-onboard.service`](../scripts/systemd/clevos-si-onboard.service) · [`.timer`](../scripts/systemd/clevos-si-onboard.timer) |
| Smoke | [`../scripts/si-onboard-smoke.sh`](../scripts/si-onboard-smoke.sh) |
| Settings chip | **Onboard SI** in Settings → SI & Fleet (`clevos-settings.js`; probe `/health`) |
| Chat prefer local | `clevos-chat-prefer.js` mounted from Chat / `clevos-app-mounts.js` |

```bash
# One tick against local MCP
CLEVOS_SI_ONBOARD_PEERS=http://127.0.0.1:8088 node scripts/si-onboard-agent.mjs --once

# Planner + periodic ticks (peers may point RELAY_SI_BACKEND_URL here)
node scripts/si-onboard-agent.mjs --serve

# Optional user timer
node scripts/si-onboard-agent.mjs --install-user-timer

# Smoke (spawns temp gateway if needed)
./scripts/si-onboard-smoke.sh
```

**MVP feed:** peer `si_outbox_delta` + jobs/panel via MCP (not a full `#console` IRC client yet). Destructive jobs stay **propose-only**; set `CLEVOS_SI_ONBOARD_AUTO_APPROVE_READONLY=1` only for ready non-confirm HITs.

### Deferred (follow-on)

1. Full IRC client watching `#console` / `#clevos-admin` presence (mesh-history today is `#relay` control).
2. Real Grok/xAI (or other) model inside the agent — v0 uses peer classify/plan + `/api/si/plan` stub.
3. MCP LAN auth / SASL presence allowlist enforcement inside gateway.
4. Auto-approve of destructive remote MCP calls (**never** for this stopgap).

---

## Verify

| Check | Expect |
|-------|--------|
| `./scripts/si-onboard-smoke.sh` | Agent tick green; shutdown without confirm → `confirm_required`; planner `/health` + `/api/si/plan` OK |
| Server / WAN down; local Ergo + MCP up | Console still usable; `--serve` arms Settings **Onboard SI** chip |
| Peer MCP in `CLEVOS_SI_ONBOARD_PEERS` | Agent plans via that peer’s MCP only; CLI stays on peer |
| Destructive without confirm | `confirm_required`; no host exec |
| Non-admin nick on fleet channel | Cannot drive peer MCP through the agent (ACL follow-on) |
