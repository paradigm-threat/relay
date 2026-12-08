# clevos performance & concurrency

**Status:** living architecture note (2026-12-05)  
**Budgets:** [`LEAN_BUDGETS.md`](LEAN_BUDGETS.md)  
**Runtime flags:** [`relay-runtime/docs/PERF_FEATURE_FLAGS.md`](../../relay-runtime/docs/PERF_FEATURE_FLAGS.md)  
**SI console (non-blocking):** [`CHAT.md`](CHAT.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) · [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md)  
**Vision posture:** [`../VISION.md`](../VISION.md) § Performance posture

This doc covers **Profile C** (web SPA + iframe WM), CleverScript tip hooks, **Profile D** native Android/TV shell (Compose; WebView only as SI/video alternates), appliance **Weston/Firefox kiosk**, and when **virt / containers / microVMs** beat classic full VMs — without treating VMs as the only path to “VM-like” isolation or speed.

---

## 1. Prioritized bottlenecks

| P | Area | Why it hurts | Near-term mitigation | Architectural bet |
|---|------|--------------|----------------------|-------------------|
| **P0** | **Iframe WM compositing** | Each app is a full document; drag/resize hit-tests into iframes; multiple Chromium content processes | `is-interacting` → `pointer-events: none` on iframes; rAF geometry; lazy iframes ([`clevos-wm.js`](../tips/clevos-home/assets/clevos-wm.js)) | Fewer live iframes (park CE shells); GPU compositor path on appliance; optional same-origin CE instead of iframe for trusted tips |
| **P0** | **CleverScript single-thread** | wasm32 + JS glue = one event loop; `async`/`await` are **sync passthrough**; long CS walks freeze chrome | `@relay/jobs` cooperative yield; keep heavy work in Rust/`@relay/*`; SI console already non-blocking ([`CHAT.md`](CHAT.md)) | CS workers (isolated WASM instances / native threads) + message passing; no SharedArrayBuffer shared heap by default |
| **P1** | **JS shell chrome** | Theme / WM / SI console run as page JS beside WASM tips | Keep chrome thin; avoid reflow storms; theme via `storage` sync not CSS injection into Chat | Native tip-host (Profile B) or appliance compositor chrome outside Firefox |
| **P1** | **Gateway SSR / MCP** | SSR workers can starve accept queue; SI backends on miss add latency | Coalesce + timeout + `ssr_cancel`; `RELAY_SSR_MAX_CONCURRENT`; routine-cache HIT first | Durable SI cache + mesh warm; backends never block console input |
| **P2** | **GitFS / IPFS** | FUSE + Kubo cold paths on appliance boot; large CID fetch stalls Finder | Badge/metadata first; virtualized Finder list; IPFS default-on but non-blocking startup | Local blob cache; microVM sidecar for Kubo; CID prefetch on LAN mesh |
| **P2** | **Android native shell** | Compose home + optional alternate WebView SI/video | Native SI default; WebView SI/video only when user selects alternate; no tip-host WebView desktop | Keep alternates off hot path; measure both SI renderers ([`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md)) |
| **P3** | **Appliance kiosk (Weston + Firefox)** | Full browser as session chrome; llvmpipe on old GPUs | Lean budgets; no Chromium-as-compositor for Profile A DE | Cage/Weston + lighter engine **or** virtio-GPU passthrough in guest |

---

## 2. Rendering paths (what actually paints)

```
Profile C (clevos.app / :8090)
  browser document
    ├─ CleverScript tip (relay-runtime WASM) → VNode → JS patch DOM   [shell chrome]
    ├─ clevos-wm.js → .cv-win → iframe per app
    │     ├─ /finder/   hybrid CS chrome + virtualized list CE
    │     ├─ /notepad/  <clevos-notepad> WASM CE
    │     └─ /chat/     Clevertree iframe + SI console strip
    └─ native CE / WASM for heavy surfaces (never full editors in CS)

Profile D (Android)
  Compose Nova / TV home + native weather/drawer/Settings
    ├─ SI: native renderer (default) or WebView SI (Settings alternate)
    └─ Video: native player (default) or WebView theater (Settings alternate)

Profile A appliance
  Weston (or DE) → Firefox --kiosk → Profile C stack
```

**Rules of thumb**

- CleverScript = orchestration / light UI only ([`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md)).
- One product WASM for tips (runtime embeds styler) — see lean budgets.
- Renderer isolation: app iframes stay sandboxed; during WM interact, iframes must not steal pointers.

---

## 3. Modern threading — today vs gaps

| Layer | Today | Gap |
|-------|-------|-----|
| **SI console** | Non-blocking job enqueue (`clevos-si-console.js`); twofold outbox → Cache A topics → Cache B plans; panel Approve/Cancel without freezing input | Settings curation UI (C2b); full SI scheduler UI (priority) |
| **Gateway** | Tokio async + `relay-ssr` worker threads + `ssr_cancel`; peer/mesh `thread::spawn` / `spawn_blocking` | Backends-on-miss must stay off the UI path (agent work elsewhere) |
| **relay-runtime wasm32** | Single-threaded WASM; `setInterval`; cooperative `@relay/jobs` via `setTimeout` | True worker isolates; Atomics/SAB explicitly **out** until COOP/COEP + threat model |
| **relay-runtime native** | `Rc`/`RefCell` interpreter; SSR cancel thread-local; `@relay/jobs` FIFO + `drain` | OS-thread CS workers behind `RELAY_PERF_CS_WORKERS` |
| **Desktop tip-host** | Watcher thread → winit tip reload | Off-main parse/analyze of tip bundles |
| **Browser WM** | Main thread JS; rAF drag/resize | OffscreenCanvas / worker for future CE canvases only |

**Product language:** keep saying **SI**, never “AI.” Console concurrency is documented in [`CHAT.md`](CHAT.md) — do not regress to a wait-for-reply REPL.

---

## 4. CleverScript multi-thread roadmap (OS-level)

CleverScript must support **modern multi-threaded patterns** at the OS product layer without pretending JS-style shared-memory threads are free.

### Phase A — shipped / near-term (cooperative)

- `@relay/jobs`: `enqueue` / `schedule` / `cancel` / `list` / `status` / `drain` / `capabilities`
- wasm: yield via `setTimeout`; native: queue + `drain_pending` (host pumps after hooks)
- Flags: `RELAY_PERF_CS_JOBS_YIELD` (default on), `RELAY_PERF_CS_WORKERS` (default off, reserved)
- Tip guidance: long loops → cancel checks (`RELAY_PERF_CS_CANCEL_IN_LOOPS`); avoid O(n²) `concat`

### Phase B — workers (message passing)

- Spawn **isolated** CleverScript instances (extra WASM module **or** native `std::thread` + channel)
- Jobs receive/return **JSON-shaped Values** only — no live VNode / DOM handles across workers
- Renderer stays on the UI isolate; workers do catalog walks, search prep, SI classify helpers

### Phase C — hardware-friendly parallelism (optional)

- Native: rayon/`spawn_blocking` for Rust `@relay/*` hot paths (already the right place for CPU work)
- GPU compositing for appliance session (virtio-GPU / native compositor) — **not** CS
- SharedArrayBuffer: **only** if a future CE explicitly needs it, with COOP/COEP and no tip-shared mutable heap by default

### Shared-memory caveats (locked)

| Do | Don't |
|----|-------|
| Message-pass plain data between isolates | Share `RefCell` / VDOM across threads |
| Put CPU in Rust host helpers | Spin CS `while` waiting on a worker |
| Mirror SI console non-blocking UX | Block tip render on MCP/backends |

---

## 5. VM-like performance without “classic VM only”

Classic type-2 VMs (VirtualBox appliances) still win for **shareable OVA**, Windows host testing, and break-glass demos — but they are not the only path to isolation + near-native speed. New silicon (nested virt, better IOMMU, Apple Virtualization.framework, widespread KVM) makes **thin virt** attractive again.

| Option | Isolation | Perf | When it wins for clevos |
|--------|-----------|------|-------------------------|
| **Bare metal / Profile C on host** | Process | Best | Daily driver on existing Ubuntu |
| **Containers (Podman/Docker)** | Kernel namespaces | Near-native | CI, gateway sidecars, Kubo/IPFS, Ergo — **not** a full GUI session |
| **MicroVMs (Firecracker / cloud-hypervisor)** | Hardware virt, tiny device model | Near-native boot + density | Fleet SI cache nodes, untrusted tip SSR, multi-tenant MCP — **no** full desktop |
| **KVM/QEMU (libvirt)** | Full virt | Excellent with virtio + host CPU | Default **test/smoke** guest ([`VM_USER_KVM.md`](VM_USER_KVM.md)); Profile A image bring-up |
| **Apple Virtualization.framework / UTM** | Full / light virt | Strong on Apple Silicon | macOS contributor hosts |
| **Full appliance VM (OVA / qcow2 desktop)** | Full virt + DE/kiosk | Good enough; VB slower | Shipping a **clickable appliance**, VB share to Windows, Weston+Firefox kiosk image ([`IMAGE.md`](IMAGE.md), [`VIRTUALBOX.md`](VIRTUALBOX.md)) |

**Recommendation**

1. **Dev/test:** KVM first (already default).  
2. **Density / SI edge:** containers or Firecracker for headless Relay services — not for Profile C chrome.  
3. **Ship appliance:** keep qcow2/OVA; treat VB as distribution, KVM as truth.  
4. Do **not** wait on a virt redesign for SPA/WM/CS wins above.

---

## 6. Near-term vs architectural bets

### Near-term (do now / doing)

1. WM iframe isolation + rAF drag/resize + lazy iframes  
2. `@relay/jobs` cooperative API + docs/flags  
3. Keep SI console non-blocking; cache → mesh → backends  
4. Honor lean WASM budgets; native CE for Notepad/Finder/video  
5. Gateway SSR cancel + concurrency caps  

### Architectural (bet, don’t block daily ship)

1. CS worker isolates (`RELAY_PERF_CS_WORKERS`)  
2. GPU-friendly appliance session (virtio-GPU / lighter kiosk engine)  
3. Firecracker/cloud-hypervisor for headless SI/gateway fleet  
4. Fewer iframes — trusted tips as custom elements in one document  
5. Optional Profile B native tip-host as low-RAM daily path — **experience recognition** vs web for the same mode, not pixel match ([`../VISION.md`](../VISION.md) § Cross-platform UI)

---

## 7. Cross-links

| Doc | Role |
|-----|------|
| [`LEAN_BUDGETS.md`](LEAN_BUDGETS.md) | Numeric idle/WASM budgets |
| [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md) | Profiles, painters, distribution sizes, Windows vs Ubuntu |
| [`PROFILE_GATEWAY.md`](PROFILE_GATEWAY.md) · [`SERVER_PORTS.md`](SERVER_PORTS.md) | Server light mesh / publisher; port matrix |
| [`CHAT.md`](CHAT.md) · [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md) | Non-blocking SI console (twofold Cache A/B) |
| [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) | CS vs native split |
| [`VM_USER_KVM.md`](VM_USER_KVM.md) / [`VIRTUALBOX.md`](VIRTUALBOX.md) | Guest recipes |
| [`IMAGE.md`](IMAGE.md) | Appliance / Weston kiosk |
| [`../PHASES.md`](../PHASES.md) | Phase **14** performance & concurrency |
| Runtime CLEVERSCRIPT / PERF flags | Language + `RELAY_PERF_*` |

---

## Changelog

| Date | Change |
|------|--------|
| 2026-12-05 | Initial PERFORMANCE.md — bottlenecks, virt spectrum, threading, CS jobs roadmap; WM interact isolation + `@relay/jobs` landed |
