# Chat / Console / SI (Phase 8 + UX v2)

**Brand:** **clevos** = CleverTree OS. Product language: **SI**, never “AI.”  
**Room UI:** Clevertree Chat ([https://clevertree.chat/](https://clevertree.chat/)) — one chrome for both buses.  
**Console (this computer):** `/console/` — private **local IRC** context + SI panel (`panel.md`) + MCP  
**Chat (fleet / people):** `/si-chat/` (and legacy `/chat/`) — **fleet IRC** context  
**Fullscreen fleet SI:** `/?surface=chat` or `/si-chat/?surface=chat`

## Role

**Same UI, different buses.** Console and Chat both mount the Clevertree room shell (SI panel + transcript + composer). CleverScript does not reimplement chat chrome.

| Surface | Badge | Bus | Sysinfo widgets |
|---------|-------|-----|-----------------|
| **Console** | This computer | Private **local** IRC (loopback Ergo) → OS SI bot → MCP | **Local host only** |
| **Chat** | Fleet | Fleet / pub IRC mesh | **Never** (off-host / unavailable) |

**Local-host affinity:** system info components read variables on **this** machine only. Fail closed on fleet rooms or unknown context (`data-clevos-room-context`).

**Product shape:** both live inside the one APK / product **clevos**. See [`VISION.md`](../VISION.md) · [`FLEET_MESH.md`](FLEET_MESH.md) · UX [`CLEVOS_UX_CHATGPT_PROMPT_V2.md`](CLEVOS_UX_CHATGPT_PROMPT_V2.md) · kit [`../web/assets/ux-kit/spec/UX-SPEC.md`](../web/assets/ux-kit/spec/UX-SPEC.md).

## Console model (locked)

The console is **one input surface** that accepts **both**:

| Input style | Examples | Who decides |
|-------------|----------|-------------|
| **Command-line style** | `os_pkg_install firefox`, slash/tools, structured args | **SI** classifies and routes |
| **Plain spoken / natural language** | “Install Firefox”, “shut down”, free-form OS asks | **SI** classifies and routes |

**SI** figures out which form the user typed and how to run it: `si_classify` → routine-cache lookup (`si_cache_lookup`) and/or backends / MCP tool plans ([`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md) · [`SI_OS_MCP.md`](SI_OS_MCP.md)). There is no separate “CLI mode” vs “chat mode” the user must pick. Product language stays **SI**, never “AI.”

**Non-blocking (not a REPL):** the console does **not** wait for one reply before accepting the next message. The user may keep sending commands and asks while prior work is still running. **SI** queues, schedules, and sorts jobs in a modern concurrent style (overlapping work, progress per job) — **not** a single-threaded wait-for-reply REPL. Tip CleverScript mirrors this with cooperative `@relay/jobs` (see [`PERFORMANCE.md`](PERFORMANCE.md)).

**MCP contract:** every OS action SI can take is an MCP tool the user can call too (agent = user access). No private host APIs.

## Surfaces

| URL | Behavior |
|-----|----------|
| `/console/` | **Console** — local room context, SI panel from `/assets/ux-kit/console/panel.md`, `clevos-sysinfo.js`, SI console strip → MCP |
| `/si-chat/` | **Fleet Chat** — fleet badge; no local sysinfo |
| `/chat/` | Legacy alias path (prefer `/si-chat/` / `/console/`) |
| `/?surface=chat` | Home bootstraps into fullscreen fleet Chat |

**Taskbar (UX v2):** every open WM app (Notepad, Console, …) stays listed while running or minimized; click restores. Pins: Console, Desktop, All apps + Notifications.

## SI routine cache expectation

Console / Chat asks (CLI-style **or** natural language — see **Console model** above) should eventually hit the **SI routine cache** before backends when the ask matches a common **routine template** (variable slots like paths may differ). Hits return **MCP tool plans** for manage-my-OS routines ([`SI_OS_MCP.md`](SI_OS_MCP.md)); architecture: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md). Settings → **SI & Fleet** may show truthful cache / mesh chips only when verified. Cache / tool work must not block the input; concurrent jobs are the default.

**M3 + UX v2 Console:** `/console/` (and fleet `/si-chat/`) host a non-blocking SI console strip (`/assets/clevos-si-console.js`) that calls `POST /api/mcp/clevos-os` → `si_classify` then `si_cache_lookup` (appliance default gateway `http://127.0.0.1:8088`; override with `?mcp=` or `localStorage.clevosMcpBase`). Clevertree Chat iframe remains the shared room UI. Local IRC transport for Console is the product bus (Ergo loopback — [`FLEET_MESH.md`](FLEET_MESH.md)); until bound, MCP strip + local SI panel still work on-host. Do not build a parallel private host API — MCP only.

**Mesh-history prefer:** console + `/assets/clevos-chat-prefer.js` prefer **SI cache → local mesh history (`si_mesh_history` / `GET /api/si-cache/mesh-history`) → remote backends**. The tip posts `clevos.si.prefer` to the Clevertree iframe so history hydrate keeps local mirrors ahead of pub1; Clevertree `!question` tries local OS MCP before Groq when `CLEVERTREE_SI_MCP` / loopback gateway is reachable.

## Fleet IRC expectation

When Profile **gateway** / **os** enables the SI fleet mesh (Phase 10):

- Chat should prefer **local mesh channel history**, **SI routine cache**, and peers over cold cloud-only fetches.
- IRC remains the default Relay server bus ([`FLEET_MESH.md`](FLEET_MESH.md)).
- Until mesh is live on a host, Chat still works against production `clevertree.chat` (and may still use distro-bundled cache when present).
- **Status:** local SI console + Settings chips + Clevertree prefer handshake prefer verified MCP cache / mesh history before remote backends.

## Native note

Heavy media inside Chat rooms (video) stays on **native** players per [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md).
