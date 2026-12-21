# IPFS file service (clevos)

**Status:** Phase 13 · **Default: on** · SI curation blob policy Phase **16**  
**Related:** [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · [`FINDER.md`](FINDER.md) · [`FINDER_SEARCH.md`](FINDER_SEARCH.md) (hosted list API / Finder place) · [`SI_OS_CURATION.md`](SI_OS_CURATION.md) · desktop Kubo sidecar in `relay-client-desktop`

## Behavior

| Mode | Default | Spec |
|------|---------|------|
| **Local** | On | Kubo (or `IPFS_BIN`) starts with desktop/OS host; HTTP API + gateway resolve `ipfs://` / CID pointers |
| **Remote / LAN** | On | Node may announce/serve pinned CIDs to peers (thin share; full mesh stays Phase 10) |
| **Master toggle** | On | Settings → “IPFS file service”; off → HTTP/CDN only; pointer files still readable |

Env overrides:

| Variable | Meaning |
|----------|---------|
| `RELAY_DESKTOP_IPFS=0` | Force disable auto-start |
| `RELAY_DESKTOP_IPFS=1` | Force enable (legacy) |
| `CLEVOS_IPFS_REMOTE=0` | Disable LAN/remote announce (mDNS off) |
| `CLEVOS_IPFS_SWARM_PEERS` | Fleet peer multiaddrs (`…/p2p/<PeerID>`, space/comma separated) kept connected via Kubo `Peering.Peers` |
| `IPFS_BIN` | Path to `ipfs` CLI |
| `RELAY_IPFS_GATEWAY` | Gateway URL (default `http://127.0.0.1:8080`) |

Desktop: `relay-client-desktop` starts Kubo **by default** unless disabled. Settings UI persists prefs in `localStorage` (`clevos.ipfs.*`) for Profile C / host bridge.

## Pointer format

Binary never enters git. After `ipfs add`:

```json
{
  "cid": "bafy…",
  "name": "clip.mp4",
  "size": 1234567,
  "mime": "video/mp4",
  "ipfs": "ipfs://bafy…"
}
```

Convention: `assets/<name>.ipfs.json` (or `<path>.ipfs.json` beside logical path).

Helper: [`scripts/ipfs-add-asset.sh`](../scripts/ipfs-add-asset.sh) → writes pointer → stage pointer only.

**SI curation:** when SI auto-saves binaries into a curated git tree (default **daily** file-history), it **must** follow this pointer path — git history stores CID metadata, not blobs. Policy + worker plan: [`SI_OS_CURATION.md`](SI_OS_CURATION.md) (C4). Console topic **File history** · twofold path [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md).

## Install

```bash
./scripts/install-ipfs.sh          # checks PATH / IPFS_BIN
./scripts/enable-ipfs-lan.sh       # flags remote/LAN share in ~/.config/clevos/relay.env, then runs ipfs-mesh-peers.sh apply
```

## LAN announce to fleet peers

[`scripts/ipfs-mesh-peers.sh`](../scripts/ipfs-mesh-peers.sh) wires Kubo to the fleet mesh without a registry:

```bash
scripts/ipfs-mesh-peers.sh self     # this node's LAN multiaddrs (skips docker/libvirt bridges)
# on each other node, add those lines to CLEVOS_IPFS_SWARM_PEERS in ~/.config/clevos/relay.env, then:
scripts/ipfs-mesh-peers.sh apply    # mDNS on + Peering.Peers := CLEVOS_IPFS_SWARM_PEERS; dials now if daemon is up
scripts/ipfs-mesh-peers.sh status
```

Same-subnet nodes also find each other via Kubo mDNS with no list. `Peering.Peers` keeps listed peers connected (Kubo re-dials) across subnets/VLANs. Exchanging multiaddrs automatically over the IRC mesh (`#relay` presence) is Phase 10 work; until then the list is static.

Profile A/B/C install notes ensure `ipfs` on PATH or document Kubo install. Gateway profile may pin shared fleet assets later.

## Music sync

The music apps use IPFS as the second route to a song, after the local cache, the catalog CDN and LAN peers. Each local track in `clevos-music` carries `content_sha256`, an `ipfs` CIDv1 and `size_bytes`. The CID only says where to look: every file is verified against the sha256 before it is kept. The fleet does not pin the library (`fleet_pin_ipfs: false`); players that opt in seed what they fetched. Desktop players probe the local Kubo API (`CT_IPFS_API`, default `http://127.0.0.1:5001`). Seeding is off by default because the full library is about 31 GB. LAN rules, device auth and control: [`MUSIC_SYNC.md`](https://gitlab.com/clevertree/clevertree-components/-/blob/main/docs/MUSIC_SYNC.md) and [`MUSIC_CONTROL.md`](https://gitlab.com/clevertree/clevertree-components/-/blob/main/docs/MUSIC_CONTROL.md) in clevertree-components.

## Finder: hosted list API (planned)

Until IPFS trees browse like a local FS, the OS/gateway should expose **currently hosted / pinned** items so Finder can use IPFS like a file server place and search can include them. Contract sketch: `GET /api/ipfs/hosted` — see [`FINDER_SEARCH.md`](FINDER_SEARCH.md) Pass **D**. Pointer files (`.ipfs.json`) remain the git-side source of truth for assets in tips.
