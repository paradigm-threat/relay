# Profile gateway — Relay server / mesh node

**Status:** product orientation (2026-12-05) — vocabulary locked to **light mesh** (default) vs **publisher full** (optional)  
**Install flag:** `--profile=gateway` ([`NETWORK_INSTALL.md`](NETWORK_INSTALL.md))  
**Ports:** [`SERVER_PORTS.md`](SERVER_PORTS.md) · **Fleet ops:** [`../../relay-gateway/docs/RELAY_INFRA_OPS.md`](../../relay-gateway/docs/RELAY_INFRA_OPS.md) · **Linode:** [`../../relay-gateway/docs/DEPLOY_LINODE.md`](../../relay-gateway/docs/DEPLOY_LINODE.md) · **IRC:** [`../../relay-gateway/docs/MESH_IRC.md`](../../relay-gateway/docs/MESH_IRC.md) · **LAN mesh:** [`FLEET_MESH.md`](FLEET_MESH.md)

This is the **server version** of clevos / Relay: a headless (or home-server) Ubuntu box that joins the SI fleet, hosts tips/sites, and runs the shared service stack. It is **not** Profile C (browser UI only) and **not** Profile A’s Weston+Firefox kiosk—though A embeds a **local** gateway for LAN SI.

---

## Intent

| Goal | Meaning |
|------|---------|
| **Default = light mesh node** | Join fleet IRC + git ff-only peers + SI routine cache; proxy chat to publisher; small RAM (Nanode-class) |
| **Optional = publisher full node** | Origin of truth: Ergo hub, park/TLS sites, SSR bake, catalog `publish_origin`, mail MX, fat git/IPFS seed |
| **One stack** | Same binaries (`relay-gateway`, git proxy, optional Kubo) — role is **config + which daemons run**, not a second product |
| **Open for “everything we’re into”** | Websites, IRC networks, IPFS files, SI/MCP, TTS/translate, inbound mail, share/cast receiver paths |

**Product language:** say **SI**, never “AI.”

---

## Light mesh vs publisher full (glossary)

Live fleet JSON uses `role: mesh` | `role: publisher` ([`ops/fleet.json`](../../relay-gateway/ops/fleet.json)). Docs historically also say **edge**, **replica**, **master**. Map them:

| Product term | `fleet.json` / ops | Typical size | What it runs |
|--------------|-------------------|--------------|--------------|
| **Light mesh node** (default) | `role: mesh` (+ often listed in `RELAY_MASTER_PEER_LIST` for git) | ~1 GiB Nanode | Gateway HTTP, git:// peer, IRC **edge** (`--edge-only`), Caddy; **no** Ergo hub; chat `/chat/*` → publisher |
| **Publisher full node** | `role: publisher` | ≥4 GiB (`g6-standard-2`) | Everything on light **plus** Ergo hub `:6697`, chat-edge primary, SSR bake queue, park ACME sites, optional mail `:25`, preferred IPFS seed |
| **Master** (env) | In `RELAY_MASTER_PEER_LIST` | — | Full mesh HTTP control + shared secrets; **today** pub1+mesh1+mesh2 are all listed |
| **Edge** (`RELAY_NODE_ROLE=edge`) | Conceptual | — | Non-origin Relay; git client of publishers/masters |
| **Appliance gateway** | Profile A / home LAN | 2–4 GiB guest | Local Ergo + IPFS + `RELAY_BIND=:8088` — **LAN light/full hybrid**, not public fleet DNS |

```mermaid
flowchart TB
  subgraph pub [Publisher_full]
    ergo[Ergo_6697]
    gw1[relay_gateway_8080]
    git1[git_9418]
    park[Caddy_park_TLS]
    ergo --> gw1
  end
  subgraph mesh [Light_mesh]
    gw2[relay_gateway_8080]
    git2[git_9418]
    edge[irc_edge_only]
    gw2 --> edge
    edge -->|"TLS_chat"| ergo
  end
  git2 <-->|"git_fetch"| git1
  clients[Fleet_clients] -->|"6697_CertFP"| ergo
  browsers[HTTPS_users] --> park
  park --> gw1
```

**Default new server install = light mesh** unless you explicitly promote it to publisher (Ergo hub + `publish_origin` + fleet DNS).

---

## What the stack hosts

| Capability | How | Light | Publisher |
|------------|-----|-------|-----------|
| **Websites / parked tips** | Catalog `domains[]` + `.relay.yaml` park TLS; Caddy **80/443** → `:8080` | Serves mirrors / edge HTTP | **Origin** park + ACME (e.g. `clevos.app` on pub1) |
| **Static multi-site** | Off-box builds → Caddy ([`DEPLOY_WEB_AND_CI.md`](../../relay-gateway/docs/DEPLOY_WEB_AND_CI.md)) | Possible | Typical |
| **IRC network** | Ergo + irc-agent; channels `#relay` (SYNC), `#logs`, product rooms | Edge proxy to pub | **Hub** TLS **6697** + CertFP |
| **Git tip mesh** | `git://HOST:9418/repo.git` only (SSH = admin) | ff-only fetch | Origin + peer fetch |
| **IPFS files** | Kubo swarm **4001**; API **5001** loopback | Opt-in on fleet | Opt-in; recommended seed |
| **SI routine cache / MCP** | `/api/si-cache/*`, `/api/mcp/clevos-os` | Yes | Yes |
| **Webcast / theater / cast** | Product tips (Flashback theater, video CE); appliance **receiver mode** for share/cast/sync ([`SI_OS_MCP.md`](SI_OS_MCP.md)) — **no** separate “webcast daemon” port yet | Edge can host tip HTTP | Same + heavier SSR |
| **TTS / translate** | Piper **5590**, LibreTranslate **5588** | Optional | Optional |
| **Inbound mail** | OpenSMTPD **25** → Maildir / relay-ops Inbox | No | Optional on pub |

---

## Live reference fleet (Linode / Akamai)

Proven production shape (do not invent a second cloud story):

| Node | FQDN | Role | Size / region (2026-12) |
|------|------|------|-------------------------|
| **pub1** | `pub1.relaygateway.net` | **Publisher full** | `g6-standard-2` 4 GB, us-iad |
| **mesh1** | `mesh1.relaygateway.net` | **Light mesh** | `g6-nanode-1` 1 GB, us-ord |
| **mesh2** | `mesh2.relaygateway.net` | **Light mesh** | `g6-nanode-1` 1 GB, sg-sin-2 |

- **Ingress:** `fleet.relaygateway.net` **A → pub1 only** (Nanodes are not multi-A behind fleet).
- **Cost ballpark:** ~$34/mo for the three-node set ([`RELAY_INFRA_OPS.md`](../../relay-gateway/docs/RELAY_INFRA_OPS.md)).
- **Ops:** `./scripts/relay-fleet.sh`, `relay-ops` UI `:7780` on the operator laptop.
- **IaC:** `relay-gateway/terraform/linode-relay/`.

### Historical — Rackspace (retired)

| Fact | Detail |
|------|--------|
| **Rackspace Spot** | K8s + VMs (`iad1`/`ord1`/`hkg1`/`dfw1`) used for vision GPU / CPU benches — **retired 2026-11-26**; terraform removed; do **not** redeploy |
| **Archive** | [`clevertree-llc-plan/abandoned/09-rackspace-spot-vision-prototype.md`](../../clevertree-llc-plan/abandoned/09-rackspace-spot-vision-prototype.md) |
| **AI path now** | Metered providers on **Linode pub1** CPU — not Spot GPUs |
| **Legacy Linode names** | `atlanta1`/`atlanta2`/`atlanta3`/`jp-osa` retired; prefer `pub1`/`mesh1`/`mesh2` |
| **DNS leftovers** | Old Spot hostnames may still resolve via Vercel catch-all — **not** live compute |

Lessons kept from that era: **small edge replicas + one fat publisher**, IRC nicks = short hostnames, git over **9418**, secrets in `relay.env`, CertFP to the hub.

---

## Install paths

| Path | When | Doc / script |
|------|------|----------------|
| **Linode fleet (production)** | Public mesh / publisher | [`DEPLOY_LINODE.md`](../../relay-gateway/docs/DEPLOY_LINODE.md) · `pack-linode-deploy.sh` · `install.sh` |
| **Self-hosted tarball** | Any Ubuntu 22.04/24.04 VPS | [`DEPLOY_SELF_HOSTED.md`](../../relay-gateway/docs/DEPLOY_SELF_HOSTED.md) |
| **Terraform first boot** | New pub/mesh VM | [`RELAY_INFRA_OPS.md`](../../relay-gateway/docs/RELAY_INFRA_OPS.md) · `relay-master-deploy.sh` |
| **Home / LAN gateway** | `--profile=gateway` on existing Ubuntu | [`NETWORK_INSTALL.md`](NETWORK_INSTALL.md) · [`scripts/enable-fleet-mesh.sh`](../scripts/enable-fleet-mesh.sh) (stub → full Linode parity still open) |
| **Appliance embeds gateway** | Profile A image | [`IMAGE.md`](IMAGE.md) — kiosk UI + local Ergo/IPFS/SI |

### Promote light → publisher (checklist)

1. Size up RAM (≥4 GiB recommended; cgroup caps on gateway assume headroom for SSR).
2. Install / enable **Ergo hub** + chat-edge primary; set `CHAT_PRIMARY_FQDN` / `RELAY_CHAT_PRIMARY_FQDN` to this host.
3. Point catalog **`publish_origin`** at this FQDN; mesh nodes use `--edge-only` and Caddy `/chat/*` → here.
4. Open **6697** (and **25** if mail); keep **9418** reachable to peers.
5. Optionally `RELAY_INSTALL_IPFS=1` and treat this node as pin seed.
6. Move **fleet** DNS A record if this node becomes public ingress.
7. Align `RELAY_MASTER_PEER_LIST` + mesh secrets on every peer ([`SECRETS_POLICY.md`](../../relay-gateway/docs/SECRETS_POLICY.md)).

### Demote / stay light

- Do **not** run public Ergo; set edge-only + `CHAT_PRIMARY_FQDN=pub1…`.
- Skip inbound mail and heavy SSR bake.
- Nanode 1 GiB is enough for git+HTTP edge (tested).

---

## Standard open ports (summary)

Full matrix: [`SERVER_PORTS.md`](SERVER_PORTS.md).

**Always (fleet node):** **22**, **80/443** (Caddy), **8080** (or Caddy-only), **9418**.  
**IPFS:** **4001** tcp+udp (API/gateway loopback).  
**Publisher:** **6697**; optional **25**, **5590**, **5588**.  
**Appliance LAN:** **8088**, **6697** (trusted NIC only).

Normative content sync: **`git://HOST:9418/{repo}.git`** — never `git@` for tip mesh.

---

## Security / exposure notes

- Appliance **`0.0.0.0:8088`** exposes SI/MCP on every NIC — **trusted host-only / lab LAN**; prefer firewall allowlist ([`FLEET_MESH.md`](FLEET_MESH.md)).
- MCP destructive tools stay **confirm-gated**; cache HIT never silent-executes.
- `relay.env` is **root:root 600**; mesh secrets rotate together across peers.
- Public park domains terminate TLS at Caddy/park plugin; operator APIs on **node FQDN** (`/api/status`, `/api/config`).

---

## Gaps / follow-ons

| Gap | Notes |
|-----|-------|
| `install.sh --profile=gateway` | Still a **stub** toward Linode-equivalent home install |
| Unify `RELAY_NODE_ROLE` vs `fleet.json` roles | Documented mapping above; env not fully single-sourced |
| Terraform firewall | May omit **4001** / **6697** vs docs — verify when changing IaC |
| Webcast daemon | Theater/cast are tip + receiver MCP today — no dedicated media SFU port list yet |
| Kubo default | Fleet off / appliance on — operators must not assume pins after bare `update` |
| Multi-VM LAN fleet join | Partial (VB SSH hang; CertFP issuance for home Ergo) |

---

## Related

- Stack briefing: [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md)
- Vision profiles: [`../VISION.md`](../VISION.md)
- Phase 10 mesh: [`../PHASES.md`](../PHASES.md)
- clevos.app park on pub1: [`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md)
- SI cache / MCP: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · gateway [`../../relay-gateway/docs/CLEVOS_OS_MCP.md`](../../relay-gateway/docs/CLEVOS_OS_MCP.md)
- IPFS product: [`IPFS.md`](IPFS.md)

## Changelog

| Date | Change |
|------|--------|
| 2026-12-05 | Initial Profile gateway doc — light mesh default, publisher optional, Linode live + Rackspace retired |
