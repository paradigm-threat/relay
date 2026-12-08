# Chat / Console / SI (Phase 8 + UX v2)

**Brand:** **clevos** = CleverTree OS. Product language: **SI**, never “AI.”  
**Room UI:** vendored Clevertree Chat component — `CleverTreeRoom.mount` from [`tips/clevos-home/assets/clevertree-room/`](../tips/clevos-home/assets/clevertree-room/) (sync: [`scripts/sync-clevertree-room.sh`](../scripts/sync-clevertree-room.sh)). **Never** iframe `https://clevertree.chat/`.  
**Console (this computer):** `/console/` — private **local IRC** context + SI panel (`panel.md`) + MCP status + **topics**  
**Chat (fleet / people):** `/si-chat/` (legacy `/chat/` redirects here) — **fleet IRC** context + **topics**  
**Fullscreen fleet SI:** `/?surface=chat` or `/si-chat/?surface=chat`

## Role

**Same UI, different buses.** Console and Chat both mount the Clevertree room shell (transcript + composer) via [`clevos-room-mount.js`](../tips/clevos-home/assets/clevos-room-mount.js) (`mountWithTopics`). CleverScript does not reimplement chat chrome. The shell does not own bubbles or the composer.

| Surface | Badge | Bus | Channel | Sysinfo widgets |
|---------|-------|-----|---------|-----------------|
| **Console** | This computer | Private **local** IRC (loopback Ergo) → OS SI bot → MCP | `#console` | **Local host only** |
| **Chat** | Fleet | Fleet / pub IRC mesh | `#clevos-fleet` | **Never** (off-host / unavailable) |

**Local-host affinity:** system info components read variables on **this** machine only. Fail closed on fleet rooms or unknown context (`data-clevos-room-context`).

**Product shape:** both live inside the one APK / product **clevos**. See [`VISION.md`](../VISION.md) · [`FLEET_MESH.md`](FLEET_MESH.md) · UX [`CLEVOS_UX_CHATGPT_PROMPT_V2.md`](CLEVOS_UX_CHATGPT_PROMPT_V2.md) · kit [`../web/assets/ux-kit/spec/UX-SPEC.md`](../web/assets/ux-kit/spec/UX-SPEC.md).

**Server unavailable:** Console can stay alive via an **onboard agent** (e.g. Grokbot) with a scheduled IRC + MCP loop; admin-channel peers may be driven **only** through each host’s MCP (local CLI on that machine). See [`SI_ONBOARD_STOPGAP.md`](SI_ONBOARD_STOPGAP.md).

**Profile D (Android):** SI panel is **native by default** (`clevos.si.renderer=native`). Clevertree room **WebView SI** remains a **Settings alternate** only — do not treat room WebView as the unmarked default inside clevos. Standalone Clevertree Chat (`chat.clevertree`) is a separate product. One-to-one harness: [`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md).

## Topics (locked — same as online Clevertree)

**One IRC channel, many topic chats.** Topics are **not** separate WebSockets or channels. They are context-tag slices `[[t:N]]` on the same bus/channel (Clevertree `docs/context-tags.md`; vendored [`context-tags.js`](../tips/clevos-home/assets/clevertree-room/context-tags.js)).

| Piece | Role |
|-------|------|
| Index | [`clevos-topics-console.json`](../tips/clevos-home/assets/clevos-topics-console.json) · [`clevos-topics-fleet.json`](../tips/clevos-home/assets/clevos-topics-fleet.json) (`schema: clevertree.chat-topics.v1`, id **0** = general) |
| Rail UI | [`clevos-topics.js`](../tips/clevos-home/assets/clevos-topics.js) — chat-list look; selecting a topic remounts the room with that `topicId` |
| Mount | `clevosRoomMount.mountWithTopics({ roomEl, railEl, context, channel })` passes `topicId`, `topics[]`, `context.topicId` so compose auto-tags and log filter defaults to **active** |
| Deep link | `?topic=<slug>` or `?topicId=<n>`; panel `clevos://local/<slug>` → `clevosRoomMount.selectTopic` / `clevos:select-topic` |
| Memory | `localStorage` keys `clevos.console.topicId` / `clevos.fleet.topicId` |

**UX:** the topic rail looks like **multiple chats**. Switching topics filters the transcript and tags new sends — it does not open a second IRC channel. Room chrome may still offer logAttr “all / untagged / t:N” like online.

**Console default topics:** general, system-health, files, **finder** (id **7** — search/find), **file-history** (id **8** — git + daily curation), packages, updates, power, **unorganized** (id **6** — uncognized / non-OS backlog; track everything, cache OS only).  
**Fleet default topics:** general, help, mesh, announce.

**Twofold SI path:** new Console lines → sanitized outbox delta → `si_curate_topics` (Cache A) → local annotation overlay → OS `si_job_plan` (Cache B) or unresolved. Compose auto-tags `[[t:N]]` when filtered; SI replies must include the same tag. Topic switch and destructive OS plans need SI panel **Approve** (`confirm: true`). File-history defaults to **daily** reasoned commits ([`SI_OS_CURATION.md`](SI_OS_CURATION.md)). Architecture: [`SI_TWOFOLD_CACHE.md`](SI_TWOFOLD_CACHE.md).

## Console model (locked)

The console is **one input surface** (the room composer) that accepts **both**:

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
| `/console/` | **Console** — topic rail + local room mount, SI panel from `/assets/ux-kit/console/panel.md`, `clevos-sysinfo.js`, MCP **status** strip (no second composer) |
| `/console/?topic=files` | Same Console channel, Files topic slice |
| `/si-chat/` | **Fleet Chat** — topic rail + fleet badge; no local sysinfo |
| `/si-chat/?topic=mesh` | Fleet channel, Mesh topic slice |
| `/chat/` | Legacy redirect → `/si-chat/` |
| `/?surface=chat` | Home bootstraps into fullscreen fleet Chat |

**WM:** apps mount as in-document components ([`clevos-app-mounts.js`](../tips/clevos-home/assets/clevos-app-mounts.js)) — not iframes. External catalog entries (Movies) open in a new browser tab.

**Taskbar (UX v2):** every open WM app (Notepad, Console, …) stays listed while running or minimized; click restores. Pins: Console, Desktop, All apps + Notifications.

## SI routine cache expectation

Console / Chat asks (CLI-style **or** natural language — see **Console model** above) should eventually hit the **SI routine cache** before backends when the ask matches a common **routine template** (variable slots like paths may differ). Hits return **MCP tool plans** for manage-my-OS routines ([`SI_OS_MCP.md`](SI_OS_MCP.md)); architecture: [`SI_ROUTINE_CACHE.md`](SI_ROUTINE_CACHE.md). Settings → **SI & Fleet** may show truthful cache / mesh chips only when verified. Cache / tool work must not block the input; concurrent jobs are the default.

**M3 + UX v2 Console:** `/console/` mounts `CleverTreeRoom` with local-only mirrors (no pub1 fallback). MCP status strip (`clevos-si-console.js`) probes `POST /api/mcp/clevos-os` health (appliance default gateway `http://127.0.0.1:8088`; override with `?mcp=` or `localStorage.clevosMcpBase`). Local IRC transport for Console is the product bus (Ergo loopback — [`FLEET_MESH.md`](FLEET_MESH.md)); a Clevertree-compatible visitor HTTP/WSS adapter onto that Ergo is a follow-on — until bound, show honest offline / reconnect states and keep MCP status on-host. Do not fall back by iframing fleet. Do not build a parallel private host API — MCP only.

## Fleet IRC expectation

When Profile **gateway** / **os** enables the SI fleet mesh (Phase 10):

- Chat should prefer **local mesh channel history**, **SI routine cache**, and peers over cold cloud-only fetches.
- IRC remains the default Relay server bus ([`FLEET_MESH.md`](FLEET_MESH.md)).
- Fleet Chat mounts the same room component with production `apiBase` / mirrors (`api.clevertree.chat` / pub1).
- **Status:** MCP status strip + Settings chips prefer verified MCP cache / mesh history before remote backends.

## Native note

Heavy media inside Chat rooms (video) stays on **native** players per [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md).
