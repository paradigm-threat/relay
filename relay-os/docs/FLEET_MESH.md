# LAN fleet mesh (IRC-default Relay server)

**Status:** Wiring started — `enable-fleet-mesh.sh` writes gateway-native env; gateway accepts aliases + inference-cache stub. LAN mDNS discovery and real cache store still open.  
**Focus:** **100% SI (AI)** — every mesh capability exists to make SI cheaper, closer, and always-on across the LAN.

## North star

Every clevos / Relay **server** node on a LAN **automatically** joins a **fleet mesh**. IRC is a **default** server feature (not an optional bolt-on), sitting alongside the rest of the Relay server surface (git park, hooks, catalog, SSR/bake, etc.).

LAN machines become peers that:

| Capability | Role for SI |
|------------|-------------|
| **Fleet mesh** | Discover peers; share identity / catalog / tip state without central cloud |
| **Channel mirrors + history** | Same IRC channels + CHATHISTORY on every node; SI and humans see one continuous room |
| **AI inference cache** | Cache completions / embeddings / tool results on the LAN so SI reuses work instead of re-hitting providers |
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
  B --- I[AI_inference_cache]
  C --- X[future_mesh_services]
  M --> SI[SI_agents]
  I --> SI
  X --> SI
```

## Defaults (product contract)

1. **IRC on by default** in the Relay **server** profile (gateway / whole-OS appliance / any machine that runs Relay server).
2. **Auto-mesh on LAN** — zero-touch peer discovery where safe (mDNS / local IRC / known Ergo); no “install IRC later” step for fleet nodes.
3. **Channel mirrors + history** — peers mirror relevant channels and retain history so SI panels and chat UIs are consistent offline/LAN-first.
4. **AI inference cache** — first-class mesh service: share and reuse SI inference artifacts across the fleet.
5. **SI-first** — mesh features are justified by SI latency, cost, continuity, and locality — not generic “P2P for its own sake.”

## Relationship to existing work

| Piece | How it fits |
|-------|-------------|
| Fleet `#relay` IRC sync (pub1 / mesh) | Production pattern to **generalize** to LAN/home fleets |
| Clevertree Chat / SI panels | Consumers of mirrored channels + history — see [`CHAT.md`](CHAT.md) |
| `relay-gateway` | Hosts IRC client/server hooks + future inference-cache endpoints |
| Profile **C** web | UI front door; mesh runs as **server** services under the hood |
| Profile **A** / **gateway** | Install paths that enable the full server + IRC mesh by default |

## Non-goals (this doc)

- Replacing public Ergo/fleet ops with a new protocol this phase
- Shipping a custom IRCd in CleverScript
- Making Profile C browser-only installs run a full mesh daemon without opt-in (web profile stays lean; **server** profiles default-on)

## Phase hook

See **Phase 10** in [`../PHASES.md`](../PHASES.md).
