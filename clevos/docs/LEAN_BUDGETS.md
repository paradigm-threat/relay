# Lean budgets (Phase 0 baselines)

Architecture / bottleneck narrative: [`PERFORMANCE.md`](PERFORMANCE.md).  
Distribution / profile size orientation: [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md) § Distribution size.  
Measurement method: record on bare metal when possible; note VirtualBox overhead separately in Phase 6.

## OS session (profiles A / host DE)

| Metric | Target (aspirational) | Notes |
|--------|----------------------|--------|
| Idle RSS (session: compositor + panel + portals) | **≤ 800 MiB** preferred; hard fail if **> 1.5 GiB** on 4 GiB machine | Exclude Chrome/Cursor |
| Idle CPU | **< 3%** single core sustained at idle | After settle 60s |
| Cold login → usable shell | **≤ 8 s** on mid SSD / VB VDI | Exclude tip app start |
| GPU | Works on **llvmpipe / basic VMSVGA**; no hard dependency on discrete GPU | Old laptops + VB |
| Mandatory Chromium-shell compositor | **Forbidden** as default | Chromium OK as app / profile C |

## Tip / web host (not OS chrome)

| Artifact | Baseline (2026-12-05) | Budget direction |
|----------|----------------------|------------------|
| `relay-runtime/pkg/relay_runtime_bg.wasm` | **~231 KiB** (236 849 B) | Do not regress >10% without waiver; prefer shrink after styler feature-gate |
| `relay-client-web/.../relay_runtime_bg.wasm` | **~1.6 MiB** (1 699 829 B) | Likely unoptimized/debug embed — track release build separately |
| Standalone `themed_styler_bg.wasm` | **~378 KiB** (387 094 B) | Must **not** ship as second product artifact (POLICY); size still informs styler bloat |
| `librelay_runtime.so` aarch64 Android release | **~3.5 MiB** (3 627 768 B) | Track; Phase 3 feature-gates should not grow desktop embeds |
| `librelay_runtime.so` x86_64 Android release | **~3.4 MiB** (3 613 552 B) | Same |

**POLICY:** one WASM for product web path (runtime embeds styler). No separate themed-styler WASM in parked embed.

## Profile C (clevos web fullscreen) on existing Ubuntu

| Metric | Target |
|--------|--------|
| Extra daemons beyond browser + tip static servers | Prefer **python http.server** / gateway only when needed |
| Fullscreen | `clevos-web-fullscreen` `.desktop` or `https://clevos.app/` |
| Idle with servers stopped | Same as stock Ubuntu |

## Profile gateway / A (Relay server + SI fleet mesh)

| Metric | Target |
|--------|--------|
| IRC | **On by default** with server profile (Phase 10) |
| Mesh idle cost | Prefer light local IRC + cache; measure before locking RSS |
| Light mesh VM | Nanode-class **~1 GiB** RAM proven (`mesh1`/`mesh2`) — [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md). Keep **`RELAY_FEAT_PIPER=0`**, **`RELAY_SSR_MAX_CONCURRENT=1`**, **`RELAY_INSTALL_IPFS=0`**, IRC edge-only |
| Publisher VM | **≥4 GiB** (`pub1` `g6-standard-2`) for Ergo + SSR bake |
| NobiServ hub | TS-X41 **1 GiB**: gateway-slim (`blobd`/`clevos-dms`/`ergo`/radio/sync) only; DMS streams `library-index.jsonl`; dual-run `:8201` until QDMS cutover; optional `CLEVOS_DMS_LIBRARY=0` House-only |
| AI inference cache | Disk-backed; share hits across LAN peers |

Profile **C** must not require mesh daemons. See [`FLEET_MESH.md`](FLEET_MESH.md) · [`SERVER_PORTS.md`](SERVER_PORTS.md).

## Profile D (Android desktop/TV)

Budgets TBD when exploration starts; must not regress Profile C lean defaults.

## How to re-measure

```bash
# WASM
ls -la ../relay-runtime/pkg/relay_runtime_bg.wasm

# Session idle (on target DE) — example
ps -o rss=,comm= -C cosmic-comp,gnome-shell,waybar 2>/dev/null
```

Update this file when Phase 3/5/6 land new numbers. Mark waivers with date + reason.
