# Server ports & services (canonical matrix)

**Status:** living — aligned with Linode fleet install + clevos appliance (2026-12-05)  
**Product roles:** [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · fleet ops [`../../relay-gateway/docs/RELAY_INFRA_OPS.md`](../../relay-gateway/docs/RELAY_INFRA_OPS.md) · Linode install [`../../relay-gateway/docs/DEPLOY_LINODE.md`](../../relay-gateway/docs/DEPLOY_LINODE.md)

One place for **what listens where**. Prefer this over hunting IMAGE / DEPLOY / MESH docs for port numbers.

## Legend

| Exposure | Meaning |
|----------|---------|
| **Public** | Open in cloud firewall / UFW for internet or WAN mesh peers |
| **LAN** | Bound on all NICs; firewall to trusted LAN / host-only only |
| **Loopback** | `127.0.0.1` only — never expose |
| **Optional** | Feature-flag / install-time (`RELAY_INSTALL_*`, `RELAY_FEAT_*`) |

---

## Port matrix

| Port | Proto | Exposure | Service | Light mesh | Publisher | Appliance (A) notes |
|------|-------|----------|---------|------------|-----------|---------------------|
| **22** | TCP | Public | SSH (admin only; not git remotes) | Yes | Yes | Lab NAT may map host `2222`/`2223` |
| **25** | TCP | Public (opt) | OpenSMTPD inbound mail | No | Optional (`RELAY_FEAT_INBOUND_MAIL`) | Off |
| **80** | TCP | Public | Caddy HTTP → ACME / redirect | Yes (fleet) | Yes | Off (no public Caddy on kiosk) |
| **443** | TCP | Public | Caddy TLS → gateway `:8080` | Yes | Yes | Off |
| **4001** | TCP+UDP | Public / LAN | Kubo swarm (`relay-ipfs` / `clevos-ipfs`) | Optional† | Optional† | **On** by default |
| **5001** | TCP | Loopback | Kubo HTTP API | If IPFS | If IPFS | On with IPFS |
| **5588** | TCP | Public (opt) | LibreTranslate | Optional | Optional | Off |
| **5590** | TCP | Public (opt) | Piper TTS HTTP | Optional (fleet feature) | Optional | Off |
| **6667** | TCP | Loopback | Ergo plaintext (local chat-edge) | Edge→pub | Hub | On (`clevos-ergo`) |
| **6697** | TCP | Public / LAN | Ergo TLS + CertFP | Clients dial **pub** | **Hub** | LAN TLS on appliance |
| **7780** | TCP | Loopback (ops laptop) | `relay-ops` Fleet UI | — | — | Not on VM |
| **8080** | TCP | Public / loopback | `relay-gateway` HTTP (fleet default) | Yes | Yes | Appliance uses **8088** |
| **8081** | TCP | Loopback | Kubo gateway (must not collide with 8080) | If IPFS | If IPFS | If IPFS |
| **8088** | TCP | LAN / loopback | `relay-gateway` SI/MCP (appliance) | Home LAN | N/A (use 8080+Caddy) | **`0.0.0.0:8088`** default |
| **8090** | TCP | Loopback / LAN | Tip static host (`clevos-web`) | Optional | Optional | **On** (kiosk URL) |
| **8099** | TCP | Loopback / build host | irc-agent emit; `publish.sh --serve` | Ops | Ops | Build host only |
| **9418** | TCP | Public | `relay-git-proxy` (`git://`) | Yes | Yes | When gateway/git on |
| **9419** | TCP | Loopback | Stock `git daemon` behind proxy | Yes | Yes | With git stack |

† **Fleet:** Kubo **off** by default on `install`/`update`; set `RELAY_INSTALL_IPFS=1`. **Appliance / desktop clevos:** IPFS **on** by default (`lowpower` profile).

---

## systemd units (names)

### Production Linode fleet (`/opt/relay`)

| Unit | Role |
|------|------|
| `relay-gateway.service` | HTTP tip host, park TLS plugin, SI/MCP APIs, mesh sync |
| `relay-git-daemon.service` | Bare-repo `git daemon` (loopback) |
| `relay-git-proxy.service` | Public `git://` on **9418** |
| `relay-ipfs.service` | Kubo (optional) |
| `relay-ipfs-pin-catalog.timer` | Catalog pin refresh (if IPFS) |
| Caddy | **80/443** → `:8080` |
| Ergo + chat-edge + irc-agent | **Publisher** hub; mesh nodes `--edge-only` |
| OpenSMTPD | Optional inbound mail (**pub1**) |
| LibreTranslate / Piper | Optional language / TTS |

### clevos appliance (Profile A)

| Unit | Role |
|------|------|
| `relay-gateway.service` | Bind **`RELAY_BIND`** (default `0.0.0.0:8088`) |
| `clevos-web.service` | Tip host `:8090` |
| `clevos-ergo.service` | IRC hub `:6667` + LAN `:6697` |
| `clevos-mesh-register.service` | First-boot NickServ = hostname |
| `clevos-ipfs.service` | Kubo swarm |
| `clevos-firstboot.service` | Identity seal / keys |
| `clevos-gitfs` + fuse helpers | Git desktop mounts |

---

## Firewall cheat sheets

### Light mesh node (Nanode-class / edge)

```text
Allow: 22, 80, 443, 8080 (or Caddy-only 80/443), 9418
Allow: 4001/tcp+udp if RELAY_INSTALL_IPFS=1
Allow: 5590 if Piper
Deny / do not run: Ergo hub public :6697 (dial publisher instead)
```

### Publisher full node

```text
Allow: everything on light mesh, plus:
  6697/tcp   (Ergo TLS hub — fleet clients + CertFP)
  25/tcp     if inbound mail
  4001       recommended if this node is IPFS seed for the fleet
```

### Appliance on trusted LAN / host-only

```text
Prefer host-only NIC for: 8088 (SI/MCP), 6697 (Ergo TLS)
Loopback: 6667, 5001, 8081, 8090 (or LAN only if intentional)
Do not expose 8088 to the public internet without auth (M1 is open demo)
```

---

## Related

- Role definitions: [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md)
- LAN SI bind warnings: [`FLEET_MESH.md`](FLEET_MESH.md)
- Appliance smoke: [`IMAGE.md`](IMAGE.md)
- IRC topology: [`../../relay-gateway/docs/MESH_IRC.md`](../../relay-gateway/docs/MESH_IRC.md)
- Mail: [`../../relay-gateway/docs/MAIL_INBOUND.md`](../../relay-gateway/docs/MAIL_INBOUND.md)
