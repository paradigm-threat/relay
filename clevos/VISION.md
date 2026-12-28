# ClevOS — Clever Tree OS

**Living phases:** [`PHASES.md`](PHASES.md) (update as work proceeds).

**Brand:** **ClevOS** = **Clever Tree OS** (display name; also written CleverTree OS in technical titles). Technical ids stay lowercase (`clevos`, `net.clevertree.clevos`, `clevos.app`). Company/site brand stays **Clevertree**. Formerly “Relay OS”; checkout path is `clevos`.

**Mission role:** Clever Tree OS is the first solution-shaped piece of the planned public SI utility — free for the public forever; fees only for private use. Clevertree LLC incubates the work; the umbrella nonprofit is a goal, not current status. It runs on the same **SI inference-based curation** as the Relay network (WebSocket-linked peers, public channels). The largest cost barrier remains lack of competition in inference backends. Shared SoT: [`../clevertree-llc-plan/00-mission.md`](../clevertree-llc-plan/00-mission.md).

**Production web:** **[clevos.app](https://clevos.app)** — Profile C fullscreen (home tip + apps). Local: `http://127.0.0.1:8090/` (`web/`). Deploy: Vercel project **clevos**; DNS attach when domain is ready.

## North star

clevos is a **lean, high-compat Linux desktop** that installs and feels fast on **old laptops by default**. Under the hood it is mainline Linux (Ubuntu/Debian). CleverScript does **not** rewrite the OS internals.

**Product focus: 100% SI.** The desktop and tip apps exist so **SI** (system intelligence) is always reachable — chat / **console**, panels, **routine cache**, and fleet memory — not a generic Linux distro with intelligence bolted on. In product language always say **SI**, never “AI.”

- **OS session** must be fast and light.
- **CleverScript tip apps** may be slower (orchestration language by design).
- **Chrome, Cursor, Flatpaks** run as normal Linux apps (optional cost).
- **Console vs Chat:** same Clevertree room UI; **Console** talks to **this computer** over private **local IRC** `#console` (+ SI panel / local sysinfo); **Chat** talks to **people / fleet** over fleet IRC `#clevos-fleet`. **Topics** (`[[t:N]]`) = multiple chats per channel. Dual input (CLI + natural language); **non-blocking** jobs. Details: [`docs/CHAT.md`](docs/CHAT.md).
- **SI routine cache** is a **core OS capability**: common asks (starting with **basic OS routines** — “help me manage my OS”) resolve by **routine template + variable slots** so answers return **immediately** when the scenario matches — even if filenames/paths differ. Cached answers are **compact MCP tool plans** (not megaprompt transcripts). The onboard agent and the user share one MCP surface ([`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md)). Console uses a **twofold** path: Cache A curates topics from sanitized log deltas (local overlay; IRC append-only); Cache B looks up OS plans — never cache chat logs as HITs ([`docs/SI_TWOFOLD_CACHE.md`](docs/SI_TWOFOLD_CACHE.md)). Track every ask (Unorganized if unknown); **cache OS action plans only** for now. Uncached OS asks hit **built-in backends** (no user API keys), then put plans. Git holds **references** / curated seed (**24** routines); bulky blobs live tip-local / LAN / IPFS ([`docs/SI_CACHE_STORAGE.md`](docs/SI_CACHE_STORAGE.md)). Fastly **AI** Accelerator is an external citation only. Contract: [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md).
- **SI curates the OS** — among other jobs, decides **when / how / how often** to save into the local filesystem as **git commits**, driven by **user rules**, frequency, and topics. Default cadence is **daily** with **reasoned** commit messages and topic/branch batching (meaningful history, not a per-file archive). Console topics **Finder** and **File history** are first-class. Users automate allowlists (text vs binary). **Binaries** stay on **IPFS** while git stores pointers. Offline / local / LAN is the default once the cache is rich; external LLM backends optional. Conversational chrome stays out of git. Contract: [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md).
- **Relay server** (on every LAN box that runs it) defaults to **IRC + fleet mesh** so peers share channels, history, and **SI routine / inference cache** automatically.
- **Onboard SI stopgap** — when the Relay server / cloud backends are unavailable, clevos can still run SI from an **onboard agent** (e.g. Grokbot): scheduled IRC + MCP event handling, admin-channel authorization, and LAN backend for peers present on admin IRC. **Remote commands only via MCP**; all CLI execution stays **local** on the target host ([`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md)).

## Fleet mesh (Relay server default)

LAN computers running Relay **server** features act as an **automatic fleet mesh**:

| Default service | Purpose |
|-----------------|---------|
| **IRC** | Always-on bus (not optional) — same spine as production `#relay` mesh |
| **Channel mirrors + history** | Peers mirror rooms; CHATHISTORY / local retain for SI continuity |
| **SI routine / inference cache** | Edge-style HIT for common SI asks; share completions / tool plans across the LAN + distro repo |
| **Future mesh services** | Anything we add later plugs into the same peer fabric |

Profile **C** stays the lean **web** front door. Profile **gateway** / **A** enable the full server stack (IRC mesh on by default). Details: [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) · [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) · stopgap [`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md).

## Preferred UX: Profile C — web fullscreen (clevos.app)

Daily driver: **fullscreen browser → clevos-shell tip (`tips/clevos-home`) → tip apps**. No DE replacement. Default client hook: `hooks/client/get.jsx` ([`docs/SHELL_HOOK.md`](docs/SHELL_HOOK.md)). Switchable WM keyboard templates (clevos / Windows / Ubuntu-like): [`docs/KEYBOARD.md`](docs/KEYBOARD.md).

- Local: kiosk / launcher → gateway or static tip server; **static `web/` fallback** if the hook fails.
- Production: park **clevos.app** → shell tip / static shell.
- **Ubuntu:** GNOME underneath + host bridge for Device apps (Cursor, Chrome) + **Exit to Ubuntu** — [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md).
- **Git-first:** desktop + shell overlay are git repos; full OS uses **GitFS** ([`docs/GIT_DESKTOP.md`](docs/GIT_DESKTOP.md)).
- **IPFS on by default** for binaries (CID pointers in git) ([`docs/IPFS.md`](docs/IPFS.md)).

## Apps roadmap

| App | Tip / source | Status |
|-----|--------------|--------|
| ClevOS Shell (home) | [`tips/clevos-home`](tips/clevos-home) | Phase 12 — default client hook |
| Notepad | Native OS binary + web CE/WASM ([`native/clevos-notepad`](native/clevos-notepad)) | Phase 11 (CS/static = preview stub) |
| Movie Player | `fan-edits` (Flashback) | **Native** players only (ExternalPlay / TheaterPlayer) |
| Chat / console | `/chat/` → clevertree.chat (SI; CLI + natural language; non-blocking) | Phase 8 — [`docs/CHAT.md`](docs/CHAT.md) |
| Finder | Hybrid list CE + associations | Phase **15** — search/index, history, IPFS hosted list ([`docs/FINDER.md`](docs/FINDER.md) · [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md)) |
| Catalog tips | Any Relay tip | Home via `apps.json` / catalog |
| Web park | **clevos.app** → home | Park when DNS/catalog ready |
| Fleet mesh / IRC / SI cache | Relay server defaults | Phase 10 — [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) · [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) |
| SI OS curation | Git history + git routine cache + IPFS blobs | Phase **16** — [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md) |
| Android desktop / TV | Profile **D** | Documented; try after C |
| Windows shell layer | Profile **W** | **W3.1** Steam-style fullscreen + tray (Explorer underneath) — [`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md) |
| Ubuntu host shell | Profile **C** | Fullscreen + host bridge Device apps; Exit to Ubuntu — [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md) |

Home is a **generic launcher** (`apps.json`) — not hard-coded forever to two apps.

## What CleverScript is for

**Orchestration, layout, SI chrome, light UI, and wiring** — same **git-repo-as-app** model as web/Android. User desktop is a git repo by default; binaries tracked as **IPFS** CIDs, not git blobs.

Not for: compositor, DRM, stock panel/dock, system daemons, rewriting Flutter/Iced/JS DE chrome, **or heavy latency-sensitive surfaces** (full text editors, video pipelines).

**Native components** own those heavy surfaces — OS binaries and/or web custom elements + WASM. See [`docs/NATIVE_COMPONENTS.md`](docs/NATIVE_COMPONENTS.md).

## What themed-styler is for

**Primary styler for clevos tip / web UI surfaces** (all platforms). Host DE themes stay separate.

## Cross-platform UI — experience parity (locked)

**Ambition:** one authoring model (CleverScript tips + themed-styler + park natives) that competes with **Flutter / React Native** as a stop for shipping the **same app** across web, desktop tip-host, and native mobile — not a second CSS stack per OS, and not a pixel lab.

**Done means recognition, not pixels.** Someone who only ever designed and QA’d the **web / responsive** version of a tip should look at the **native** Android (or iOS / desktop tip-host) build — not WebView — and say *that is the interface I designed*. Hierarchy, affordances, navigation, spacing intent, theme tokens, interaction flow, and performance *feel* for that mode (phone vs desktop) match. Subpixel fonts, exact scroll physics, and bit-identical frames are **non-goals**.

| Do | Don’t |
|----|--------|
| Same tip + same resolve SoT on every host | Fork layouts per OS “because native” |
| Match **rendering mode** (mobile vs desktop breakpoints / density) | Demand identical pixels across engines |
| Improve host painters over time toward recognition | Block ship on pixel diffs |
| Keep heavy surfaces as natives with a shared CS API | Reimplement editors/video in CleverScript for “parity” |

**Hosts stay pluggable** (browser / Skia tip-host / Android Compose+Views). Profile **D** is **native-first** — not park-in-WebView; WebView only as Settings **alternates** for video and SI ([`docs/ANDROID_ONE_TO_ONE.md`](docs/ANDROID_ONE_TO_ONE.md)). Full briefing: [`docs/CROSS_PLATFORM_STACK.md`](docs/CROSS_PLATFORM_STACK.md). Detail: [`relay-runtime/docs/STYLE_RESOLUTION.md`](../relay-runtime/docs/STYLE_RESOLUTION.md) · [`docs/STYLER_CANONICAL.md`](docs/STYLER_CANONICAL.md) · [`relay-runtime/docs/ANDROID_WEB_TEST.md`](../relay-runtime/docs/ANDROID_WEB_TEST.md).

## Install profiles

| Profile | Reinstall? | Role |
|---------|------------|------|
| **C — Web fullscreen** (`web`) | No | **Preferred** — clevos.app / local kiosk; Ubuntu host bridge Device apps |
| **B — IDE only** (`ide`) | No | Native tip-host window |
| **A — Whole OS** (`os`) | Netinst default | Appliance / VB image |
| **D — Android desktop/TV** (`android-desktop`) | Device-dependent | **Native-first** Compose shell (Nova / TV); WebView only as SI/video alternates |
| **W — Windows shell** (`windows-shell`) | No (existing Windows) | W3.1 Big Picture fullscreen — dual-forge `clevos` + tray ([`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md)) |
| **gateway** | No | Relay **server** — **light mesh** by default, **publisher full** optional ([`docs/PROFILE_GATEWAY.md`](docs/PROFILE_GATEWAY.md) · [`docs/SERVER_PORTS.md`](docs/SERVER_PORTS.md)) |

### Product shape — one clevos app (locked)

**Ship one product binary / APK named clevos** that runs as fullscreen **OS shell** or **standalone** window. **Clevertree Chat** is the primary SI surface *inside* clevos (fullscreen mode / deep link / optional store **flavor**)—not a second app name, architecture, or competing OS. Launcher and store title stay **clevos**.

| Mode | Meaning |
|------|---------|
| Shell | Home / leanback / kiosk; owns launcher chrome + tip apps |
| Standalone | Normal launcher icon → same tip host |
| Chat-first | Default route / shortcut = fullscreen Chat; shell apps still reachable |

Two store listings are a **distribution** choice only (`BUILD_FLAVOR=chat`), same codebase. Do **not** maintain two divergent products. See [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md) · [`docs/CHAT.md`](docs/CHAT.md).

### Profile D — Android desktop / TV (intent)

**Native-first** Android desktop/TV under **ClevOS**: Compose Nova (device) / leanback (TV) home from UX kits, native weather, native drawer/Settings/Recovery. Same tip apps as first-class launches. **Does not replace Profile C.**

**WebView policy:** forbidden as OS tip-host/desktop. **Allowed only** as Settings alternates — **SI panel** (native default / WebView alternate) and **video** (native default / WebView alternate). See [`docs/ANDROID_ONE_TO_ONE.md`](docs/ANDROID_ONE_TO_ONE.md) · [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md).

**One APK** (`net.clevertree.clevos`, display **ClevOS**): flavors `shell` | `standalone` | optional `chat`. **HOME blocked** until gate + QuizGate Q1–Q9 are green. Scaffold: [`android/clevos/`](android/clevos/).

### Profile W — Windows shell layer

**W3.1 Big Picture fullscreen** (Steam-style `--app=` + `--start-fullscreen`, tray, tip apps, client-hook wallpaper, receiver mode). Explorer remains underneath — **not** Android-style HOME/Shell replace. W1 Shell replace stays lab-only. See [`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md).

### Profile gateway — server / mesh node

Headless Relay **server** (Linode-proven; Rackspace Spot retired). **Default = light mesh node** (git + HTTP + IRC edge). **Optional = publisher full node** (Ergo hub, park sites, SSR, mail/IPFS seed). Same stack hosts websites, IRC, IPFS, SI/MCP, and tip theater/cast paths. See [`docs/PROFILE_GATEWAY.md`](docs/PROFILE_GATEWAY.md) · [`docs/SERVER_PORTS.md`](docs/SERVER_PORTS.md) · live `pub1` / `mesh1` / `mesh2`.

## Recommended stack

| Piece | Choice |
|-------|--------|
| Base | Ubuntu 24.04+ / Debian; mainline Linux |
| Session (whole-OS profile A) | COSMIC if packaged; else niri/labwc + waybar |
| Preferred app UX | **clevos web** (Profile C) + **clevos.app** |
| SI / chat spine | IRC (default on Relay server) + Clevertree Chat / console (dual input, non-blocking) |
| LAN fleet | Auto mesh: channel mirrors, history, SI routine / inference cache |
| Styles | themed-styler (experience recognition across hosts — not pixels) |
| Heavy apps | Chrome / Cursor as clients |
| Test | VirtualBox + netinst + HTTP bootstrap (+ multi-VM mesh later) |

## Performance posture

See [`docs/LEAN_BUDGETS.md`](docs/LEAN_BUDGETS.md) (numeric budgets) and [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) (bottlenecks, rendering, virt/microVM spectrum, CleverScript concurrency roadmap). Chromium is fine as an **app** (and for Profile C); it must not be mandatory **compositor chrome**.

- **Tips stay cooperative:** long CleverScript work yields via `@relay/jobs` / host helpers — not a single-thread REPL freeze. SI console is already **non-blocking** ([`docs/CHAT.md`](docs/CHAT.md)).
- **VM-like speed ≠ only classic VMs:** prefer bare metal / containers / KVM / microVMs by workload; full appliance VMs still win for shareable kiosk images.

## Non-goals

- OS-in-CleverScript; rewrite host DE chrome in Flutter/Iced/JS; second tip CSS stack; custom kernel; Chromium-as-compositor as default session; flagship-only defaults; **pixel-identical** cross-engine frames.
- Competing with Flutter/RN is about **shared tip authoring + experience recognition** (§ Cross-platform UI), not adopting those frameworks for the shell.

## Related siblings

- `relay-runtime` — CleverScript + VNode + style_resolve  
- `relay-gateway` — Git-native server / local peer; **IRC mesh** + SI routine cache (stub → store)  
- Fleet mesh doc — [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md)  
- SI routine cache — [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md)  
- SI cache storage (tiers, plans-not-prompts, toolchain) — [`docs/SI_CACHE_STORAGE.md`](docs/SI_CACHE_STORAGE.md)  
- SI OS MCP (manage-my-OS tools; agent = user access) — [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md)  
- SI OS curation (git history + offline-first cache) — [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md)  
- Performance & concurrency — [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md)  
- Cross-platform stack / Windows vs Ubuntu / sizes — [`docs/CROSS_PLATFORM_STACK.md`](docs/CROSS_PLATFORM_STACK.md)  
- Server / light mesh vs publisher — [`docs/PROFILE_GATEWAY.md`](docs/PROFILE_GATEWAY.md) · [`docs/SERVER_PORTS.md`](docs/SERVER_PORTS.md)  
- Shell hook / FS — [`docs/SHELL_HOOK.md`](docs/SHELL_HOOK.md)  
- Keyboard shortcut templates — [`docs/KEYBOARD.md`](docs/KEYBOARD.md)  
- Git desktop / GitFS — [`docs/GIT_DESKTOP.md`](docs/GIT_DESKTOP.md)  
- IPFS — [`docs/IPFS.md`](docs/IPFS.md)  
- Finder / search / FS index — [`docs/FINDER.md`](docs/FINDER.md) · [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md)  
- `relay-client-web` — Web shell (fullscreen / preset hook)  
- `fan-edits` — Movie Player tip (Flashback)  
- `themed-styler` — style engine  
