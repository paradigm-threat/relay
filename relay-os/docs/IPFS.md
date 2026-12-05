# IPFS file service (clevos)

**Status:** Phase 13 · **Default: on**  
**Related:** [`GIT_DESKTOP.md`](GIT_DESKTOP.md) · desktop Kubo sidecar in `relay-client-desktop`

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
| `CLEVOS_IPFS_REMOTE=0` | Disable LAN/remote announce |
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

## Install

```bash
./scripts/install-ipfs.sh          # checks PATH / IPFS_BIN
./scripts/enable-ipfs-lan.sh       # flags remote/LAN share in ~/.config/clevos/relay.env
```

Profile A/B/C install notes ensure `ipfs` on PATH or document Kubo install. Gateway profile may pin shared fleet assets later.
