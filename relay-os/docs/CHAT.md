# Chat / SI (Phase 8)

**Production SI chat:** [https://clevertree.chat/](https://clevertree.chat/)  
**clevos wrapper:** `/chat/` (home tile → WM window)  
**Fullscreen SI surface:** `/chat/?surface=chat` or home `/?surface=chat`

## Role

Chat / **console** is the primary **SI** surface for clevos. CleverScript does not reimplement the chat stack; the shell **embeds / launches** Clevertree Chat (iframe wrapper + external fallback). Product copy: **SI**, never “AI.”

**Product shape:** Chat lives **inside** the one APK / product named **clevos** (shell or standalone). It is not a second OS or a second store name. Optional store flavor or shortcut may open Chat-first; same tip host; launcher label stays **clevos**. See [`VISION.md`](../VISION.md) · [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) · UX prompt [`CLEVOS_UX_CHATGPT_PROMPT.md`](CLEVOS_UX_CHATGPT_PROMPT.md).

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
| `/chat/` | Chat page; in Profile C WM opens as a window (`cv-embed` hides chrome when iframed) |
| `/chat/?surface=chat` | Fullscreen Chat (minimal clevos chrome; SI-first) |
| `/?surface=chat` | Home bootstraps into fullscreen Chat (deep link / kiosk SI mode) |

## SI routine cache expectation

Console / Chat asks (CLI-style **or** natural language — see **Console model** above) should eventually hit the **SI routine cache** before backends when the ask matches a common **routine template** (variable slots like paths may differ). Hits return **MCP tool plans** for manage-my-OS routines ([`SI_OS_MCP.md`](SI_OS_MCP.md)); architecture: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md). Settings → **SI & Fleet** may show truthful cache / mesh chips only when verified. Cache / tool work must not block the input; concurrent jobs are the default.

**M3 local console:** `/chat/` hosts a non-blocking SI console strip (`/assets/clevos-si-console.js`) that calls `POST /api/mcp/clevos-os` → `si_classify` then `si_cache_lookup` (appliance default gateway `http://127.0.0.1:8088`, matching `relay-gateway.service` `RELAY_BIND`; override with `?mcp=` or `localStorage.clevosMcpBase`). Clevertree Chat iframe remains the cloud SI surface. Do not build a parallel private host API — MCP only. See gateway `docs/CLEVOS_OS_MCP.md`.

**Mesh-history prefer:** console + `/assets/clevos-chat-prefer.js` prefer **SI cache → local mesh history (`si_mesh_history` / `GET /api/si-cache/mesh-history`) → remote backends**. The tip posts `clevos.si.prefer` to the Clevertree iframe so history hydrate keeps local mirrors ahead of pub1; Clevertree `!question` tries local OS MCP before Groq when `CLEVERTREE_SI_MCP` / loopback gateway is reachable.

## Fleet IRC expectation

When Profile **gateway** / **os** enables the SI fleet mesh (Phase 10):

- Chat should prefer **local mesh channel history**, **SI routine cache**, and peers over cold cloud-only fetches.
- IRC remains the default Relay server bus ([`FLEET_MESH.md`](FLEET_MESH.md)).
- Until mesh is live on a host, Chat still works against production `clevertree.chat` (and may still use distro-bundled cache when present).
- **Status:** local SI console + Settings chips + Clevertree prefer handshake prefer verified MCP cache / mesh history before remote backends.

## Native note

Heavy media inside Chat rooms (video) stays on **native** players per [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md).
