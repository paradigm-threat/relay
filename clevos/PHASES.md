# clevos — Phase Plan (living)

**Status:** Phases 0–7 + 11 + 12 done; Phase **8** Chat + **M2/M3** SI MCP/console + **twofold** Cache A/B; Phase **W** investigation complete; Phase **13** GitFS host + KVM guest green — VB in-guest remount blocked on SSH hang; Phase **10** same-host mesh green, multi-VM/fleet blocked (VB `:2223` + creds); Phase **9** qcow2/OVA green — netinst/`--firmware` bare-metal left; Phase **14** performance & concurrency started (docs + WM/`@relay/jobs`); Phase **15** Finder search/FS **started** (Pass A+B landed; C–E planned); Phase **16** SI OS curation **C1–C5 + Desktop** (dual-root shell+Desktop, Settings UI + scheduler + IPFS pointer policy + hit-rate stats). User click-test: [`docs/USER_TEST_CHECKLIST.md`](docs/USER_TEST_CHECKLIST.md)  
**Last updated:** 2026-12-05  
**How to use:** Check off steps as they land. Update **Status**, **Exit criteria**, and **Last updated** every phase change. Do not skip exit criteria.

**Brand:** **clevos** = CleverTree OS. **Production park:** [clevos.app](https://clevos.app).  
**UX preference:** Profile **C — web fullscreen** (clevos-shell / `tips/clevos-home`).  
**Product focus:** **100% SI** — IRC + LAN fleet mesh + **SI routine cache** are **default Relay server** features. Product language: **SI**, never “AI.” SI also **curates** OS git history offline-first ([`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md)).

**Related:** plan `ClevOS Web Apps` · [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) · [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) · [`docs/SI_CACHE_STORAGE.md`](docs/SI_CACHE_STORAGE.md) · [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md) · [`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md) · [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md) · [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) · [`docs/FINDER.md`](docs/FINDER.md) · [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md) · [`docs/KEYBOARD.md`](docs/KEYBOARD.md) · sibling crates under `/home/ari/dev/relay/`

---

## Apps roadmap

| App | Tip / source | Status |
|-----|--------------|--------|
| ClevOS Shell (home) | [`tips/clevos-home`](tips/clevos-home) | Phase **12** — default client hook + chrome/ |
| Notepad | Native OS + WASM CE ([`native/clevos-notepad`](native/clevos-notepad)) | Phase **11** (kit/static = preview stub) |
| Movie Player | `fan-edits` / flashbackrepository.org | **wired** ([MOVIES.md](tips/clevos-home/MOVIES.md)) |
| Chat / console | `/console/` + `/si-chat/` (+ `?surface=chat`); topics `[[t:N]]` on one channel — never iframe clevertree.chat | **Phase 8** — SI surface: CLI + natural language; non-blocking jobs; topics ([`docs/CHAT.md`](docs/CHAT.md)) |
| Finder / Settings / All apps | [`tips/clevos-stubs`](tips/clevos-stubs) + home `finder/` | Phase **15** — Pass A landed; search/index planned ([`docs/FINDER.md`](docs/FINDER.md)) |
| UX kit | [`web/assets/ux-kit`](web/assets/ux-kit) (+ tip `assets/ux-kit/`) | **updated** (complete kit; park needs tip republish) |
| Catalog tips | Any tip via `apps.json` | ongoing |
| Web park | **clevos.app** → home | Vercel live: [clevos-five.vercel.app](https://clevos-five.vercel.app); custom domain pending ([park notes](docs/CLEVOS_APP_PARK.md)) |
| Fleet mesh | IRC default + channel mirrors/history + SI routine cache + OS MCP | Phase 10 — [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) · [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) · [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md) · stopgap [`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md) |
| SI OS curation | Git history policy + git routine cache + IPFS blob pointers | Phase **16** — [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md) |
| Android desktop / TV | Profile **D** | standalone APK `net.clevertree.clevos` ([`android/clevos`](android/clevos)) |
| Windows shell layer | Profile **W** — W3.1 Big Picture fullscreen | shipped — [`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md) |

---

## Recommended stack (locked unless we revisit)

| Piece | Choice | Why |
|-------|--------|-----|
| Kernel / ABI | Mainline Linux via **Debian** or **Ubuntu LTS** | Old hardware, VB, Chrome/Cursor |
| Preferred UX | **clevos web** Profile C + **clevos.app** | Visible tip OS without reinstall |
| Tip styles | **themed-styler** | One engine |
| SI spine | **IRC** on Relay server | Default bus for chat + mesh |
| LAN fleet | Auto mesh + SI routine / inference cache | SI locality / cost |
| Heavy apps | Chrome, Cursor, Flatpak | Optional cost |
| VM test | **KVM/virt-manager** + netinst; VirtualBox for OVA sharing | Native, fast; VB when another PC needs an appliance |

**Not default:** Domicile/Chromium-as-compositor, custom kernel, OS-in-CleverScript.  
**Server default:** IRC + fleet mesh services (see Phase 10).

---

## Install profiles

| Profile | Reinstall? | Role |
|---------|------------|------|
| **C — Web fullscreen** (`web`) | **No** | **Preferred** — clevos.app / `:8090`; Ubuntu host bridge for Device apps |
| **B — IDE only** (`ide`) | **No** | Native tip-host |
| **A — Whole OS** (`os`) | Netinst | Lean session appliance |
| **D — Android desktop/TV** (`android-desktop`) | Device | **Native-first** Compose shell; WebView only as SI/video Settings alternates; **HOME blocked** until [Shell transition gate](docs/PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict) is green |
| **W — Windows shell** (`windows-shell`) | No (Win host) | **W3.1** Steam-style fullscreen + tray; Explorer underneath |
| **gateway** | **No** | Relay **server** — light mesh default / publisher optional — [`docs/PROFILE_GATEWAY.md`](docs/PROFILE_GATEWAY.md) |

### Profile D — Android desktop / TV (intent)

**Native-first** Android/TV under **ClevOS** (Compose Nova / leanback, native weather/drawer/Settings). Tip-host WebView as OS desktop is **forbidden**. SI and video default **native**; Clevertree room WebView SI and WebView theater remain **Settings alternates**. Design SoT: [`tips/clevos-home/assets/ux-kit/surfaces/`](tips/clevos-home/assets/ux-kit/surfaces/). One-to-one: [`docs/ANDROID_ONE_TO_ONE.md`](docs/ANDROID_ONE_TO_ONE.md).

**Tablet Home yes-verdict:** **No** until every item in the [Shell transition gate](docs/PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict) passes **and** QuizGate minima are green. Do not recommend `shell` / HOME as daily driver before that gate is green.

See [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md), shell UX prompt [`docs/CLEVOS_UX_CHATGPT_PROMPT_PROFILE_D.md`](docs/CLEVOS_UX_CHATGPT_PROMPT_PROFILE_D.md), and [`VISION.md`](VISION.md).

Details: [`docs/NETWORK_INSTALL.md`](docs/NETWORK_INSTALL.md), [`docs/INSTALL_EXISTING_UBUNTU.md`](docs/INSTALL_EXISTING_UBUNTU.md), [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md).

### Profile C — Ubuntu host (U1)

**Fullscreen + host bridge** shipped: `clevos-ubuntu-open` / dock **clevos** → `--start-fullscreen` on GNOME; `clevos-host-bridge` lists/launches `.desktop` apps (Cursor, Chrome); **Exit to Ubuntu**. Optional GDM **ClevOS (GNOME)** session = GNOME + autostart (cage deferred). — [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md).

### Profile W — Windows shell layer

**W3.1 Big Picture fullscreen** shipped: Steam-style Edge/Chrome `--start-fullscreen`, tray, tip SPA apps, client-hook wallpaper, receiver mode. Explorer stays underneath (not Android HOME). W1 Shell replace remains lab-only — [`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md).

---

## North star (short)

Lean Linux + **clevos** tip desktop, **100% SI-focused**. CleverScript = orchestration / light UI; **native components** (OS binary / WASM CE) for heavy surfaces (Notepad, video). Relay **server** = IRC + LAN fleet mesh + **SI routine cache**. **SI curates** git-native desktop history (offline-first routine cache; IPFS for binaries). themed-styler = primary tip styler. Chrome/Cursor optional.

---

## Phase index

| Phase | Name | Status |
|-------|------|--------|
| **0** | Docs & budgets | `done` |
| **1** | Styler — one canonical crate | `done` |
| **2** | Styler — modularize / kill orphans | `done` |
| **3** | Styler — features, cfg, binary size | `done` |
| **4** | Styler — thin runtime + desktop dedupe | `done` |
| **5** | Styler — regression + docs cleanup | `done` |
| **6** | Visible clevos shell (Profile C) | `done` |
| **7** | Starter apps + bootstrap | `done` |
| **8** | App roadmap (Chat / SI, catalog icons) | `done` (Chat); Finder continues in Phase **15** |
| **9** | Branded lean image (optional) | `in progress` — `scripts/image/`: one provision script for qcow2 / OVA / netinst; KVM + VirtualBox OVA boot to the Weston kiosk; gateway + Ergo mesh + IPFS + GitFS on first boot; old-laptop + real server-ISO netinst left |
| **10** | SI fleet mesh (IRC default, SI routine cache) | `in progress` — local Ergo + 2-node same-host mesh OK; inference_cache stub armed; routine-template architecture documented; LAN/fleet + real cache store still open |
| **D** | Android desktop/TV | `standalone live` · HOME blocked on transition gate |
| **U** | Ubuntu Profile C host | `U1` — fullscreen + host bridge Device apps + Exit |
| **W** | Windows Big Picture fullscreen | `W3.1` — fullscreen + wallpaper + receiver; W1 lab-only |
| **11** | Native components / Notepad dual-ship | `done` |
| **12** | Shell hook + unified FS + live reload | `done` — desktop in-window reload; desktop renders clevos-home (text, colors, layout; icons still unpainted) |
| **13** | Git desktop + GitFS + IPFS default | `in progress` — IPFS LAN/mesh announce done; GitFS = native read-only `clevos-gitfs` (host smoke OK); OS-image mount smoke left |
| **14** | Performance & concurrency | `started` — [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md); WM iframe isolation; `@relay/jobs` cooperative API |
| **15** | Finder — menus, search, FS/IPFS | `started` — Pass A landed; docs for B–E ([`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md)) |
| **16** | SI OS curation (git history + offline cache) | **C1–C5 + Desktop** — seed **24**, Settings History curation, dual-root shell+Desktop commits, daily/idle scheduler, pointer-only binaries, `si_cache_stats` hit-rate ([`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md) · smoke [`scripts/si-curation-local-smoke.sh`](scripts/si-curation-local-smoke.sh)); home-wide still deferred |

---

## Phase 0 — Docs & budgets

**Goal:** Shared written contracts so later work does not thrash.

### Steps

- [x] Write [`VISION.md`](VISION.md) (lean OS, CS tip-only, styler primary for tips, host DE features stay, recommended stack; **prefer web fullscreen**)
- [x] Record lean-base criteria: [`docs/LEAN_BUDGETS.md`](docs/LEAN_BUDGETS.md)
- [x] Baseline size numbers in LEAN_BUDGETS.md
- [x] Draft **VirtualBox test recipe**: [`docs/VIRTUALBOX.md`](docs/VIRTUALBOX.md)
- [x] Draft **network install** outline: [`docs/NETWORK_INSTALL.md`](docs/NETWORK_INSTALL.md) (`web` / `ide` / `os` / `gateway`)
- [x] Document existing Ubuntu paths: [`docs/INSTALL_EXISTING_UBUNTU.md`](docs/INSTALL_EXISTING_UBUNTU.md)
- [x] Stub [`scripts/install.sh`](scripts/install.sh); [`README.md`](README.md) points at PHASES.md

### Exit criteria

- [x] VISION.md present
- [x] Budgets written with baselines + measurement method
- [x] VB + network-install outline present (bootstrap stub)
- [x] PHASES.md linked from VISION.md

---

## Phase 1 — Styler: one canonical crate

**Principle:** One canonical crate; stop vendored snapshot drift.

### Steps

- [x] Diff gateway 1.2.10 vs standalone 1.2.11
- [x] Port `css_for_web_system`, `viewport_width`, `prefix_css_selectors` (+ tests) into standalone
- [x] Document product canonical = gateway path (CI-safe): [`docs/STYLER_CANONICAL.md`](docs/STYLER_CANONICAL.md)
- [x] Keep `relay-runtime` on `../relay-gateway/themed-styler`; standalone is publish mirror (no second product dep)
- [x] Confirm gateway + standalone `css_for_web_system` tests pass; `cargo check -p relay-runtime`

### Exit criteria

- [x] One tree for product builds (gateway vendored)
- [x] Standalone no longer missing product APIs
- [x] Drift rule documented

---

## Phase 2 — Styler: modularize / kill orphans

**Principle:** Finish modularization or delete orphans; single Tailwind/units/resolve path.

### Steps

- [x] Inventory orphans (`tailwind`, `theme`, `android`, `web`, `wasm`, `units`, `shorthands`, `tests`)
- [x] **Delete** orphans in gateway + standalone (~1.6k LOC dead parallel code) — full extract-from-`lib.rs` deferred
- [x] Confirm one live resolve path remains in `lib.rs`
- [x] Re-verify `css_for_web_system` tests + `relay-runtime` check

### Exit criteria

- [x] No unreferenced orphan style modules
- [x] Choice documented: delete orphans now; split `lib.rs` later if needed (not required for Phase 2)

---

## Phase 3 — Styler: features, cfg, binary size

**Principle:** Feature/cfg matrix for embeds; size budgets; no always-on native deps.

### Steps

- [x] Features: default core, `wasm`, `android`, `ios`, `ffi`
- [x] Gate `jni` + `android_logger`; remove unused `libc`; drop `staticlib`
- [x] crate-type `rlib`+`cdylib`; gate `ffi` / `ios_ffi` modules
- [x] Enable wasm-pack `wasm-opt = true`
- [x] Document matrix in [`docs/STYLER_CANONICAL.md`](docs/STYLER_CANONICAL.md)
- [ ] Re-measure release WASM vs Phase 0 baselines after next full wasm rebuild (deferred to Phase 5/6 if costly)

### Exit criteria

- [x] Default desktop/runtime check has no android_logger/jni/libc
- [x] Feature matrix documented
- [ ] Fresh release WASM size number (optional follow-up)

---

## Phase 4 — Styler: thin runtime + desktop dedupe

**Principle:** Thin `style_resolve`; move shared length/shorthand into styler.

### Steps

- [x] Add themed-styler `length` module (`REM_BASE`, `parse_length_px`, `format_px`) in gateway + standalone
- [x] `desktop_style.rs` uses styler length helpers (UA defaults / shorthand expand stay host-side)
- [x] Platform split unchanged in `style_resolve`
- [x] `cargo test` desktop_style + style_resolve (18) green

### Exit criteria

- [x] rem/em/px parse not duplicated
- [x] Desktop normalize + style_resolve tests pass
- [x] Contracts unchanged

---

## Phase 5 — Styler: regression + docs cleanup

**Principle:** Preserve contracts; doc/cleanup; one mental model.

### Steps

- [x] Goldens: `css_for_web_system` + `web_dual_theme_css_emits_html_dark_and_light_prefixes` + className retained (`style_resolve` suite)
- [x] Android flat / no className covered by existing `style_resolution_removes_classname_on_android`
- [x] Desktop normalize covered by desktop style_resolution_* tests
- [x] Canonical docs: [`docs/STYLER_CANONICAL.md`](docs/STYLER_CANONICAL.md) + VISION (one styler, web fullscreen preferred)
- [ ] Optional later: archive legacy ThemedStylerBridge narrative in runtime docs (non-blocking)

### Exit criteria

- [x] Goldens green locally (18/18 style_resolve + styler system CSS)
- [x] One styler mental model documented for OS
- [x] No second tip CSS stack recommended

---

## Phase 6 — Visible clevos shell (Profile C)

**Goal:** Fullscreen **clevos-home** with two icons on this Ubuntu box.

### Steps

- [x] Scaffold [`tips/clevos-home`](tips/clevos-home) (CleverScript + static `index.html` preview)
- [x] `apps.json` icon grid (Notepad, Movies)
- [x] [`scripts/run-clevos-local.sh`](scripts/run-clevos-local.sh) serves `:8090`
- [x] ClevOS desktop launcher → home URL
- [x] VM host tooling: `scripts/vm/` (setup-host, create-smoke-vm, guest-smoke-c); Ubuntu 24.04.5.1 desktop ISO in `~/VMs/iso`
- [x] Profile C smoke in KVM guest — sudo-free QEMU/KVM live session, Firefox kiosk → clevos-five: home, Finder, Settings, dock hide/restore, maximize OK; theme iframe desync found + fixed ([`docs/VM_USER_KVM.md`](docs/VM_USER_KVM.md))
- [x] Profile C smoke in **installed** libvirt guest — `create-smoke-vm.sh --autoinstall` (unattended 24.04.5 desktop → GDM autologin → Firefox kiosk clevos-five); Finder / Settings / theme / maximize / dock restore pass ([`docs/VIRTUALBOX.md`](docs/VIRTUALBOX.md#runs))
- [x] VirtualBox guest — `scripts/vm/import-to-virtualbox.sh` copies the installed KVM guest → `clevos-smoke-vb`; boots to the Profile C kiosk (VBoxVGA; VMSVGA freezes on this KVM-backed host)
- [ ] Netinst guest (Phase 9 — `clevos-provision.sh` path exists; server-ISO guest not run yet)
- [ ] User click-test in virt-manager / VirtualBox ([checklist](docs/USER_TEST_CHECKLIST.md))
- [x] Measure idle RSS in VM — live session 2.09 GiB used (Firefox ≈ 527 MiB); installed guest (GNOME Wayland + Firefox kiosk) **1.6 GiB used** of 6 GiB (Firefox 475 MiB, gnome-shell 390 MiB)

### Exit criteria

- [x] Home URL shows two icons locally
- [x] Launcher / runbook documented

---

## Phase 7 — Starter apps + bootstrap

### Steps

- [x] [`tips/clevos-notepad`](tips/clevos-notepad) (CS + static preview)
- [x] Movies icon → fan-edits ([MOVIES.md](tips/clevos-home/MOVIES.md))
- [x] [`scripts/install.sh --profile=web`](scripts/install.sh) clevos-branded
- [x] Draft park catalog [`catalog/clevos-home.json`](catalog/clevos-home.json) + [`docs/CLEVOS_APP_PARK.md`](docs/CLEVOS_APP_PARK.md)
- [ ] Real apt/HTTP package publish
- [ ] Live DNS for clevos.app (ops) — **blocked on owner**: registered 2026-12-05 at Namecheap w/ Vercel NS, not in `clevertrees-projects` ([park notes](docs/CLEVOS_APP_PARK.md))

### Exit criteria

- [x] Notepad opens from home icon (`/notepad/` on `:8090`)
- [x] Movies opens fan-edits production URL
- [x] Profile C runbook works without Ubuntu reinstall
- [x] Unified `web/` deploy tree + sync/run scripts

---

## Phase 8 — App roadmap tips (SI)

**Goal:** More tip apps; **SI Chat**; catalog-driven icons.

### Steps

- [x] Clevertree Chat / SI tip wrapper on home (`/chat/` → clevertree.chat)
- [ ] Grow `apps.json` from catalog list
- [x] Finder hybrid scaffold (Phase 12) — continued build in Phase **15** ([`docs/FINDER.md`](docs/FINDER.md))
- [x] Document Chat ↔ fleet IRC ([`docs/CHAT.md`](docs/CHAT.md), [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md))

### Exit criteria

- [x] Chat / SI reachable from clevos home
- [x] Home remains generic launcher

---

## Phase 9 — Branded lean image (optional)

### Steps

**Doc:** [`docs/IMAGE.md`](docs/IMAGE.md) · scripts: [`scripts/image/`](scripts/image)

- [x] Installer image / OVA defaulting to chosen session + Relay services — `build-appliance.sh` (Ubuntu 26.04 minimal cloud image + cloud-init, QEMU/KVM, no sudo) → compressed qcow2; `export-ova.sh` → VirtualBox OVA. Session: tty1 autologin → Weston kiosk-shell → Firefox on local tip host `:8090`
- [x] Keep **netinst + bootstrap** path as first-class — the image build runs the same `clevos-provision.sh` a fresh Ubuntu Server 26.04 / existing box runs (`curl …/clevos-provision.sh | sudo bash -s -- --payload …`)
- [x] Same Linux ABI; Flatpak/Chrome/Cursor installable (stock Ubuntu 26.04 userland; Firefox from Mozilla deb, no snap)
- [x] Per-clone identity: `--seal` + `clevos-firstboot.service` (hostname `clevos-<id>`, ssh keys, Ergo db, IPFS peer id)
- [x] Server defaults on: `relay-gateway` (IRC mesh on), `clevos-ergo` (loopback + LAN TLS :6697), mesh account minted on first boot, `clevos-ipfs`, `clevos-gitfs`
- [x] Document minimum hardware from measured budgets (2 cores / 2 GiB / 8 GiB; idle 1.0 GiB used with kiosk)
- [x] Publish artifacts for another PC over HTTP — `publish.sh --serve` (SHA256SUMS + index + netinst one-liner)
- [x] Image boots to the lean session on KVM **and** the OVA on VirtualBox 7.2.6 (initramfs forced — cloud images boot initrd-less and panicked on VB SATA)
- [ ] Old-laptop test box (`--firmware`) + real server-ISO / netboot install run
- [ ] Optional PXE

### Exit criteria

- Image/OVA boots to lean session on VB and a designated old-laptop test box
- Tip host + gateway present; **IRC + mesh defaults on** for server/appliance profiles; heavy apps optional
- Network install path still documented and tested

---

## Phase 10 — SI fleet mesh (IRC default + routine cache)

**Goal:** Relay **server** installs treat **IRC as a default service** alongside other server features. LAN machines **automatically** form a fleet mesh for SI. **SI routine cache** answers common OS (then general) asks immediately on template HIT — Fastly-like edge pattern with **routine template keys + variable slots** ([`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md)). Console / Chat accepts **CLI-style and natural language** (SI classifies); work is **non-blocking** concurrent jobs — [`docs/CHAT.md`](docs/CHAT.md).

**Contract:** [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) · [`docs/PROFILE_GATEWAY.md`](docs/PROFILE_GATEWAY.md) · [`docs/SERVER_PORTS.md`](docs/SERVER_PORTS.md) · [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) · [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md) · [`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md) · [`docs/CHAT.md`](docs/CHAT.md)

### Steps

- [x] Document SI-first fleet mesh vision (VISION + FLEET_MESH)
- [x] Document SI routine cache architecture (template keys, slots, edge HIT/MISS, distro promotion) — [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md)
- [x] Document SI cache **storage** (token asymmetry → plans not megaprompts; git references vs tip-local/LAN/IPFS; routine vs chat; Profile C vs full-OS toolchain) — [`docs/SI_CACHE_STORAGE.md`](docs/SI_CACHE_STORAGE.md)
- [x] Document OS MCP tool surface (agent = user access; demo manage-my-OS catalog) — [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md); build milestones M0–M5 in SI_ROUTINE_CACHE
- [x] Document **onboard SI stopgap** (Grokbot-class; scheduled IRC + MCP; admin-channel LAN backend; MCP-only remote; local CLI) — [`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md)
- [x] Document console model — dual input (CLI + natural language; SI classifies) + non-blocking concurrent jobs — [`docs/CHAT.md`](docs/CHAT.md)
- [x] `install.sh --profile=gateway` documents IRC defaults + [`scripts/enable-fleet-mesh.sh`](scripts/enable-fleet-mesh.sh) env stub
- [x] Document server light mesh vs publisher full (Linode live / Rackspace retired) — [`docs/PROFILE_GATEWAY.md`](docs/PROFILE_GATEWAY.md) · [`docs/SERVER_PORTS.md`](docs/SERVER_PORTS.md)
- [x] Wire enable-fleet-mesh → gateway env names (`RELAY_IRC_MESH`, channel aliases, inference stub)
- [x] Gateway: `RELAY_IRC_ENABLED` / `RELAY_FLEET_CHANNEL` aliases + `inference_cache` stub module
- [x] Channel **mirrors + history** stub (same-host): `GET /api/si-cache/channel-history` (+ mesh-history); multi-machine still open
- [x] **M1:** seed SI routine cache + `/api/mcp/clevos-os` (classify/lookup/put + OS stubs; confirm-gated destructive stubs) — template id + slots, not exact prompt only
- [x] **M2:** destructive OS tools **execute** only with `confirm: true` (simulated default; `RELAY_OS_MCP_REAL_EXEC=1` for host) — HIT never silent-executes
- [x] **M4:** SI routine durable store + `/api/si-cache/*` peer HTTP + LAN lookup + IRC `SI_CACHE WARM`/`INVALIDATE` (`RELAY_INFERENCE_CACHE` / `RELAY_SI_CACHE` / `RELAY_SI_CACHE_PEERS`)
- [x] **M5:** Seed / promote **basic OS routine** catalog into OS distribution repo (privacy-redacted; curated demo first) — [`si-cache/`](si-cache/) + tip/payload; gateway `RELAY_SI_SEED_PATH`
- [x] **M6:** Built-in backends on miss (local OS planner + optional `RELAY_SI_BACKEND_URL`; auto put; HIT `source: backend`) — no end-user API keys; MCP stubs `os_fs_*` / `os_net_port_owner`
- [x] **Twofold console cache:** Cache A topic curation (`si_curate_topics` / outbox / overlay) + Cache B OS plans / jobs; Unorganized topic; live SI panel Approve; fixtures — [`docs/SI_TWOFOLD_CACHE.md`](docs/SI_TWOFOLD_CACHE.md)
- [ ] Extensible mesh service registry (future features plug in without new install modes)
- [x] Local Ergo IRCd without sudo/secrets: [`scripts/ergo-local.sh`](scripts/ergo-local.sh) (install/start/register/unit) — gateway SASL-joins `#relay`
- [x] Same-host two-node smoke: second gateway joins with its own account; node A lists B in `/internal/irc/status`
- [x] Late joiner learns earlier nodes: gateway answers a live `RESYNC` with `HELLO` (5s rate limit); re-smoke shows A↔B in both `nodes` maps
- [ ] Multi-VM / two-laptop smoke: peer joins mesh without manual IRC config — **partial** (VB host-only: Ergo `:6697` + SSH OK; SI peer HTTP **HIT**; appliance now ships M4–M6 + `RELAY_BIND=0.0.0.0:8088` — see [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md)); same-host 2-node remains green
- [x] **M3:** Wire Chat / SI tips to prefer **routine cache** via local SI console (`clevos-si-console.js`: classify → lookup → mesh history, non-blocking; Clevertree Chat iframe + `clevos-chat-prefer.js`). Settings SI & Fleet chips wired when MCP health verifies; Clevertree `!question` prefers local OS MCP before remote backends.
- [x] LAN mDNS peer discovery **stub**: [`scripts/si-cache-mdns-discover.sh`](scripts/si-cache-mdns-discover.sh) (`_clevos-si._tcp` / `--self`); env auto-wire [`scripts/enable-si-cache-peers.sh`](scripts/enable-si-cache-peers.sh) merges mDNS + static `RELAY_SI_CACHE_PEERS` (does not wipe static); peer smoke [`scripts/si-cache-peer-smoke.sh`](scripts/si-cache-peer-smoke.sh)

### Exit criteria

- Fresh **gateway** / **os** bootstrap → IRC mesh **on** without a separate “enable IRC” step
- Two LAN nodes mirror at least one channel + retain history for SI
- SI routine cache HIT visible for a repeated ask with **different slot values** (e.g. two packages, same `os.pkg.install` template) and/or across peers
- OS actions available only via MCP tools the user can also call ([`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md))
- Profile **C** web-only path stays lean (no mandatory mesh daemon; may still use distro-bundled cache)
- Profile **D** `HOME=yes` remains **no** (shell transition gate unchanged)

---

## Phase 11 — Native components / Notepad dual-ship

**Goal:** Heavy surfaces ship as **native** (OS binary and/or web custom element + WASM). CleverScript only orchestrates.

**Contract:** [`docs/NATIVE_COMPONENTS.md`](docs/NATIVE_COMPONENTS.md)

### Steps

- [x] Document native vs CleverScript split (VISION + NATIVE_COMPONENTS + Movies policy)
- [x] Scaffold [`native/clevos-notepad`](native/clevos-notepad) Rust core
- [x] OS binary `clevos-notepad` + `.desktop` / [`scripts/install-native-notepad.sh`](scripts/install-native-notepad.sh)
- [x] WASM + `<clevos-notepad>` custom element; replace textarea stub in web notepad
- [x] `apps.json` `native` / `nativeHref`; WM prefers `clevosHost.launchNative` when present

### Exit criteria

- [x] Same editor core builds as Linux binary and WASM
- [x] Profile C notepad page uses `<clevos-notepad>` (WASM), not a CS-only editor
- [x] OS can launch `clevos-notepad` via desktop entry / `native:` contract
- [x] Movies remain on native players (no CS video rewrite)

---

## Phase 12 — Shell hook + unified FS + live reload

**Goal:** clevos is the **default client-hook** OS route; tip FS + user overlay; static fallback; live CS edit → re-run hook.

**Contract:** [`docs/SHELL_HOOK.md`](docs/SHELL_HOOK.md) · keyboard templates [`docs/KEYBOARD.md`](docs/KEYBOARD.md)

### Steps

- [x] Document shell hook, overlay, fallback, live reload
- [x] Tip layout: `hooks/client/chrome/`, `apps/`, `assets/`, `fallback/`, `.gitignore`
- [x] Static fallback glue (`clevos-fallback.js`) + last-good banner
- [x] Live reload MVP (`clevos-live-reload.js`) for local tip serve
- [x] Finder hybrid scaffold (CS chrome + virtualized list CE)
- [x] Host preset remote hook env template + install Profile C/B notes
- [x] Desktop tip-host: BFS module load + `clevos-desktop-watch.sh` restart loop
- [x] In-window module-map invalidate without process restart (`relay-client-desktop --live`, `TipBundle`/`TipReloader`, last-good on error)
- [x] Desktop renders stock clevos-home: tip in CleverScript subset + `theme.yaml`; desktop host resolves `@clevertree/style`; painter glyph position / blending / text inheritance fixed (`relay-runtime-desktop/tests/clevos_home.rs`, [screenshot](docs/img/clevos-home-desktop.png))
- [x] Switchable WM keyboard templates (`clevos` / `windows` / `ubuntu`) + Settings picker + `localStorage` ([`docs/KEYBOARD.md`](docs/KEYBOARD.md))
- [ ] Desktop `<img>` painting (tile + dock icons), font weight, borders

### Exit criteria

- [x] Docs describe default route + fallback contract
- [x] Local tip host path documented (`--repo tips/clevos-home`, preset env)
- [x] Hook failure path documented + static shell recoverable
- [x] Live reload script polls tip paths when enabled

---

## Phase 13 — Git desktop + GitFS + IPFS default

**Goal:** Desktop/overlay are git repos with tip rules; GitFS on full OS; IPFS on by default for binaries (local + remote toggles).

**Contract:** [`docs/GIT_DESKTOP.md`](docs/GIT_DESKTOP.md) · [`docs/IPFS.md`](docs/IPFS.md)

### Steps

- [x] Repo-rules template + `init-git-desktop.sh` + overlay ensure script
- [x] `gitfs-mount.sh` for Profiles A/B (no-op / instruct if gitfs missing)
- [x] `ipfs-add-asset.sh` + pointer format
- [x] Desktop Kubo **default on** (`relay-client-desktop`); Settings toggles
- [x] Install.sh notes for IPFS + GitFS
- [x] `install-ipfs.sh` + `enable-ipfs-lan.sh` + GitFS package notes
- [x] GitFS decision: native read-only Rust mount [`native/clevos-gitfs`](native/clevos-gitfs) (`fuser` + `git2`, 1.2 MiB, `HEAD/` · `branches/` · `tags/`, subdir scoping); `install-native-gitfs.sh`; `gitfs-mount.sh` prefers it; host mount smoke OK
- [x] Ship `clevos-gitfs` in the OS image (Phase 9 appliance: `/usr/local/bin/clevos-gitfs` + fuse3; mount smoke OK in the KVM guest)
- [x] LAN remote announce wired to fleet mesh peers (Kubo swarm): mDNS + static peering (`ipfs-mesh-peers.sh`) and automatic multiaddr exchange over `#relay` ([`scripts/ipfs-mesh-irc.py`](scripts/ipfs-mesh-irc.py))

### Exit criteria

- [x] Fresh desktop init → git repo + ignore/pre-commit rules
- [x] Binary add path writes `.ipfs.json` pointer only
- [x] IPFS settings UI (master / local / remote) default on
- [ ] Full OS mount smoke on VB with GitFS — **blocked** on VB `:2223` SSH hang; KVM guest GitFS already OK ([`docs/IMAGE.md`](docs/IMAGE.md)); host `clevos-gitfs` re-smoke OK 2026-12-05

---

## Phase U — Ubuntu Profile C host (fullscreen + Device apps)

**Goal:** Usable clevos on existing Ubuntu — fullscreen SPA, launch real host apps, exit to GNOME.

- [x] `clevos-ubuntu-open.sh` + dock launcher → `https://clevos.app/` `--start-fullscreen`
- [x] `clevos-host-bridge.py` list/launch `.desktop` (Cursor, Chrome smoke)
- [x] All apps Device section + `clevosHost.launchNative` + Exit to Ubuntu
- [x] Optional GDM **ClevOS (GNOME)** session (GNOME + autostart; cage deferred)
- [x] Docs: [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md)

## Phase W — Windows Big Picture fullscreen (W3.1)

**Goal:** Steam-style exclusive fullscreen clevos on Windows without replacing Explorer.

**Contract:** [`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md)

### Steps

- [x] Investigation matrix + break-glass (W1 lab)
- [x] W3 package (tray + `--app=`)
- [x] **W3.1** `--start-fullscreen` default + tray Open fullscreen/windowed
- [x] Client-hook wallpaper (Horizon / Mesh / Slate) + Settings
- [x] Receiver mode Settings/status + tray MCP bridge
- [ ] Optional: gamepad Big Picture map; W2 Assigned Access

### Exit criteria

- [x] Fullscreen launch documented + packaged (`clevos` ≥ 0.2.0)
- [x] Tip apps usable on `https://clevos.app/` from Windows path
- [x] No production Explorer replacement claim

---

## Phase 14 — Performance & concurrency

**Goal:** Document and land near-term wins for Profile C rendering / iframe WM, CleverScript cooperative jobs, and a virt spectrum that is not “classic VM only” — without blocking SI backends or appliance shipping.

**Contract:** [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) · SI non-blocking console [`docs/CHAT.md`](docs/CHAT.md) · runtime [`PERF_FEATURE_FLAGS.md`](../relay-runtime/docs/PERF_FEATURE_FLAGS.md) · `@relay/jobs`

### Steps

- [x] Write [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) — prioritized bottlenecks, rendering map, threading today/gaps, CS multi-thread roadmap, containers/microVM/KVM/appliance
- [x] Cross-link VISION / LEAN_BUDGETS / CHAT / PHASES
- [x] WM near-term: iframe `pointer-events: none` while interacting; rAF geometry; lazy iframes
- [x] Runtime near-term: `@relay/jobs` cooperative enqueue + `RELAY_PERF_CS_JOBS_YIELD` / `RELAY_PERF_CS_WORKERS` flags
- [x] Tip adoption: shell `openApp` WM-ready retries use `@relay/jobs.schedule` (non-blocking)
- [ ] Measure Profile C idle + drag jank on KVM guest; update LEAN_BUDGETS if needed
- [ ] CS worker isolates (Phase B in PERFORMANCE.md) behind `RELAY_PERF_CS_WORKERS`
- [ ] Evaluate Firecracker/cloud-hypervisor for headless gateway/SI density (not Profile C chrome)

### Exit criteria

- [x] PERFORMANCE.md + VISION link published
- [x] WM interact isolation shipped in tip + `web/` via sync
- [x] `@relay/jobs` loadable + unit tests green
- [x] At least one tip path uses jobs for deferred work (`get.jsx` WM-ready retry)
- [ ] Worker isolates documented as optional flag path (implementation may follow)

---

## Phase 15 — Finder: associations, search, FS / IPFS

**Goal:** Continue building Finder as a **real filesystem** surface: Pass A open/menus (in flight), then local search+index, history/tombstones, network/IPFS hosted list, deeper native FS.

**Contract:** [`docs/FINDER.md`](docs/FINDER.md) · [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md) · associations skeleton in [`docs/NATIVE_COMPONENTS.md`](docs/NATIVE_COMPONENTS.md) · IPFS [`docs/IPFS.md`](docs/IPFS.md) · GitFS [`docs/GIT_DESKTOP.md`](docs/GIT_DESKTOP.md)

### Passes

| Pass | Focus | Status |
|------|-------|--------|
| **A** | Context menus, click mode, MIME / Open with… | **landed** — do not fork open paths |
| **B** | Local search + on-device index | **landed** (Profile C IndexedDB + search UI; host crawl = Pass E) |
| **C** | Search history + deleted tombstones | planned |
| **D** | LAN auto-search; `GET /api/ipfs/hosted` + Finder IPFS place | planned |
| **E** | Deeper native FS / host bridge / picker | planned |

### Steps

- [x] Architecture docs: [`docs/FINDER.md`](docs/FINDER.md) · [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md); VISION / IPFS / GitFS / park cross-links
- [x] **Pass A:** associations + context menus + Settings click mode (`feat(finder)` open UX)
- [x] **Pass B:** index store + crawler + Finder search UI (reuse list CE + Pass A open)
- [ ] **Pass C:** tombstones + “show deleted” + retention setting
- [ ] **Pass D:** OS/gateway hosted-list API; Finder place; optional LAN query scope
- [ ] **Pass E:** host FS list/watch bridge; Finder as attach/picker for Notepad/Chat

### Exit criteria

- [x] Pass A: open text file → Notepad; click mode persists; Open with… works (shipped; park tip republish may lag)
- [x] Pass B: local name search returns indexed hits without full-tree walk per keystroke
- [ ] Pass C: deleted name still findable via tombstone (retention honored)
- [ ] Pass D: Finder lists currently hosted IPFS pins via API when Kubo up
- [ ] Docs stay authoritative as passes land (update this phase + FINDER_SEARCH checklist)

---

## Phase 16 — SI OS curation (git history + offline-first cache)

**Goal:** **SI curates the OS** — decides when/how/how often to save into the local filesystem as **git commits** (user rules, frequency, topics). Default **daily** reasoned commits with topic/branch batching (meaningful history, not per-file archives). Binaries stay on **IPFS** with pointers in git. Seed **git + Finder + curation** routines so basic ops and hands-off auto-curation work **offline / local / LAN by default**.

**Contract:** [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md) · twofold Console [`docs/SI_TWOFOLD_CACHE.md`](docs/SI_TWOFOLD_CACHE.md) · catalog [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) · MCP [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md) · [`docs/GIT_DESKTOP.md`](docs/GIT_DESKTOP.md) · [`docs/IPFS.md`](docs/IPFS.md) · [`docs/FINDER.md`](docs/FINDER.md) · [`docs/CHAT.md`](docs/CHAT.md)

### Steps (C0–C5)

- [x] **C0 — Docs:** policy model, commit cadence, allowlists, IPFS blob pointers, offline cache growth; VISION / PHASES / cross-links
- [x] **C1 — Seed git routines:** distro/seed JSON for `os.git.*`; MCP `os_git_*` stubs; console HIT offline
- [x] **C2 — Curation rules MCP:** `si_curation_get_rules` / `put_rules` / `run_once`; default **`cadence: daily`**; Console topics Finder + File history; seed **24**
- [x] **C2b — Curation rules UI:** Settings → History curation (cadence / allow-deny / quiet hours / run once) via MCP
- [x] **C3 — Shell-overlay + Desktop auto-commit:** `si_curation_run_once` commits dirty allowlisted git roots (`~/.clevos/shell` + `~/Desktop` / `$CLEVOS_DESKTOP`; skip non-git Desktop); host `os_git_*` for shell primary; local smoke [`scripts/si-curation-local-smoke.sh`](scripts/si-curation-local-smoke.sh)
- [x] **C3b — Schedule daemon:** background daily (+ optional idle) tick (`RELAY_SI_CURATION_SCHEDULER`, default on)
- [x] **C4 — IPFS blob policy:** worker skips raw binaries (`.ipfs.json` OK); tip pre-commit agrees; Finder `ipfs` badge
- [x] **C5 — Offline hit-rate:** `si_cache_stats` hit_rate / offline_ready / source breakdown + Settings chip

### Exit criteria

- [x] Cold appliance HIT on basic git asks without network (seed only) — C1
- [x] User can enable SI auto-curation with persisted rules in Settings; console stays non-blocking
- [x] Real daily/idle worker commits allowlisted dirty shell-overlay trees with reasoned messages
- [x] No raw binary blobs in curated shell-overlay history (IPFS pointers only)
- [x] Hit-rate / offline-ready exposed; backends remain available but metrics flag local/LAN readiness
- [x] Profile **D** `HOME=yes` remains **no**
- [x] Desktop curation widen (alongside shell overlay; skip until Desktop is a rules-init git repo)
- [ ] Home-wide / Documents curation — deferred

---

## Open preference (optional)

Default stack above stands unless you override:

- **Ubuntu LTS** (easier COSMIC/Pop overlap, Cursor `.deb`) vs **Debian** (leaner/purist netinst) — recommend **Ubuntu 24.04 netinst** first for VB + app binaries; Debian as alternate doc.

---

## Changelog

| Date | Change |
|------|--------|
| 2026-12-05 | Initial phase plan from vision + themed-styler refactor principles |
| 2026-12-05 | Locked recommended stack; VirtualBox + network install in Phases 0/6/7/9 |
| 2026-12-05 | Install profiles: A whole OS, B IDE-only (no reinstall), C web/gateway |
| 2026-12-05 | Phase 0 done — VISION, budgets, VB, network install, prefer web fullscreen; start Phase 1 |
| 2026-12-05 | Phase 1 done — product styler = gateway tree; standalone gained system CSS APIs |
| 2026-12-05 | Phase 2 done — deleted ~1.6k LOC orphan styler modules |
| 2026-12-05 | Phase 3 done — feature-gated android/ffi; dropped libc/staticlib; wasm-opt on |
| 2026-12-05 | Phase 4 done — styler `length` module; desktop_style uses it |
| 2026-12-05 | Phase 5 done — style_resolve goldens green; styler canonical docs |
| 2026-12-05 | Phase 6/7 started web-first — desktop launcher + install-web-launcher.sh |
| 2026-12-05 | Rebrand **clevos**; clevos-home + notepad tips; Movies→fan-edits; park notes clevos.app; Profile D documented |
| 2026-12-05 | Phase 6/7 exit — local two-icon home visible via run-clevos-local.sh |
| 2026-12-05 | Unified `web/` for Vercel; Profile D doc; UX-kit drop zone; notepad at `/notepad/` |
| 2026-12-05 | Phase 10 planned — IRC default on Relay server; LAN fleet mesh; channel mirrors/history; AI inference cache; 100% SI focus |
| 2026-12-05 | UX kit landed — home/notepad restyle; Chat/Finder/Settings/Apps stubs; all badges + Soon chips |
| 2026-12-05 | Desktop WM — apps open as resizable / maximizable / hidable windows with dock restore |
| 2026-12-05 | Phase **W** planned — investigate Windows shell layer / Explorer (`explorer.exe`) replace for clevos |
| 2026-12-05 | Phase **11** — native components principle; Notepad = OS binary + WASM CE; video stays native |
| 2026-12-05 | Phase **8** — Chat wrapper → clevertree.chat; CHAT.md fleet IRC note |
| 2026-12-05 | Phase **W** investigation done — matrix + break-glass; pursue W3→W1; defer W4; drop W6 primary |
| 2026-12-05 | Phase **12** — shell hook / overlay / live reload / Finder hybrid scaffold |
| 2026-12-05 | Phase **13** — git desktop + GitFS script + IPFS default-on + Settings |
| 2026-12-05 | Phase **10** wiring — gateway IRC aliases + inference_cache stub; enable-fleet-mesh aligned |
| 2026-12-05 | Prod deploy clevos-five; preset-hook env; desktop-watch; IPFS/GitFS install helpers |
| 2026-12-05 | VM test default → KVM/libvirt (VirtualBox 7.2.6 secondary for OVA); `scripts/vm/*`; ISO downloaded |
| 2026-12-05 | Sudo-free QEMU/KVM path + QMP driver; Profile C smoke passed in guest; theme iframe sync fix |
| 2026-12-05 | Phase 10 local Ergo + 2-node same-host mesh; Phase 12 desktop in-window live reload; Phase 13 IPFS multiaddr exchange over IRC; clevos.app RDAP check |
| 2026-12-05 | Libvirt `--autoinstall` smoke VM (installed guest, zero clicks) green; installed-guest idle RSS; `ipfs-mesh-peers.sh` static peering + mDNS |
| 2026-12-05 | Gateway RESYNC→HELLO (late joiner learns peers); native read-only `clevos-gitfs` (GitFS decision); desktop renders clevos-home (CS-subset tip + theme, style module, painter fixes); VirtualBox copy of smoke guest; `USER_TEST_CHECKLIST.md` |
| 2026-12-05 | Product: one clevos app (Chat = SI surface / optional flavor); Profile D Android scaffold; `?surface=chat` fullscreen |
| 2026-12-05 | Phase **9** started — `scripts/image/` appliance build (cloud image + cloud-init, no sudo) → qcow2 + OVA; shared `clevos-provision.sh` for netinst/existing boxes; Weston kiosk (cage 0.2.1 aborts on Firefox 161); first-boot identity + Ergo mesh account; KVM smoke + VirtualBox OVA boot green ([`docs/IMAGE.md`](docs/IMAGE.md)) |
| 2026-12-05 | Profile D native shell chrome (device drawer / Settings / Recovery + QuizGate Q1–Q9 status/no-bypass) in `android/clevos` standalone **0.2.0**; UX kit v2 tip-published; **HOME still no** until twelve-goal + Q1–Q9 evidence |
| 2026-12-05 | SI routine cache vision — Fastly-like edge HIT/MISS with routine templates + slots; [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md); product language **SI** (not “AI”); Phase 10 + VISION + fleet/Chat cross-links |
| 2026-12-05 | SI OS MCP + build milestones — manage-my-OS demo catalog; agent=user MCP contract [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md); M0–M5 in SI_ROUTINE_CACHE; Phase 10 steps refined |
| 2026-12-05 | **M1** SI seed cache + `POST /api/mcp/clevos-os` in relay-gateway (14 demo routines; classify → lookup HIT; confirm-gated destructive stubs) |
| 2026-12-05 | Console model locked — dual input (CLI + natural language; SI classifies → cache/backends) + non-blocking concurrent jobs (not a REPL); [`docs/CHAT.md`](docs/CHAT.md); Profile D HOME unchanged |
| 2026-12-05 | Console / Fleet **topics** — topic rail + `[[t:N]]` on `#console` / `#clevos-fleet` (multiple chats, one channel); indexes `clevos-topics-*.json`; [`docs/CHAT.md`](docs/CHAT.md) |
| 2026-12-05 | **M2** confirm-gated destructive execute (simulated default; `RELAY_OS_MCP_REAL_EXEC=1` for host) + **M3** local SI console on `/chat/` (`clevos-si-console.js` → classify/lookup); HOME still **no** |
| 2026-12-05 | Profile D Chrome daily-apps row **PASS** on re-check (enabled=1); goal 8 matrix 7/7; **HOME still no**. Phase 10 multi-VM + Phase 9 bare-metal `--firmware` deferred |
| 2026-12-05 | VB appliance SSH `:2223` banner hang documented (no multi-VM / VB GitFS evidence); Ergo loopback re-up; host `clevos-gitfs` remount smoke OK; KVM guest GitFS/mesh remain prior green |
| 2026-12-05 | **M4** SI durable store + `/api/si-cache/*` LAN peer HTTP + IRC `SI_CACHE WARM`/`INVALIDATE`; Settings SI & Fleet chips; multi-VM still blocked (VB NAT-only); HOME still **no** |
| 2026-12-05 | **M5** curated SI demo seed in [`si-cache/`](si-cache/) + tip/`web/si-cache` + payload; gateway loads `RELAY_SI_SEED_PATH` (embed fallback); distro put redacts home/PII; backends still deferred; HOME still **no** |
| 2026-12-05 | **M6** backends on miss (builtin OS planner → put → HIT `source: backend`); MCP `os_fs_*` / `os_net_port_owner`; mDNS discover + channel-history stubs; HOME still **no** |
| 2026-12-05 | Appliance LAN SI: `RELAY_BIND=0.0.0.0:8088` + M4–M6 payload/`si-cache` seed in OVA; VB refresh docs; HOME still **no** |
| 2026-12-05 | Phase **14** started — [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md); WM iframe isolation + rAF; `@relay/jobs` cooperative API in relay-runtime; VISION/CHAT cross-links |
| 2026-12-05 | Host↔VB SI peer **HIT `lan`** (guest `.103`); `enable-si-cache-peers.sh` + `si-cache-peer-smoke.sh`; LAN bind firewall notes; validate MCP host-only PASS; Profile D HOME still **no** (SM-X210 Samsung launcher) |
| 2026-12-05 | Phase **15** started — Finder search/FS docs ([`docs/FINDER.md`](docs/FINDER.md) · [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md)); Pass A landed; Passes B–E planned (index, tombstones, IPFS hosted list, native FS) |
| 2026-12-05 | WM keyboard templates — `clevos` / `windows` / `ubuntu` chords; Settings picker; [`docs/KEYBOARD.md`](docs/KEYBOARD.md) |
| 2026-12-05 | Phase **16** SI OS curation docs (C0) — [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md); git routine seed catalog in SI_ROUTINE_CACHE / SI_OS_MCP; VISION + Git/IPFS/Finder cross-links; C1–C5 planned |
| 2026-12-05 | Phase **16 C1** — seed `os.git.*` (G1–G7) in `si-cache/` + gateway embed; MCP `os_git_*` stubs (confirm-gated mutators); offline HIT `source: distro`; HOME still **no** |
| 2026-12-05 | SI cache storage docs — token asymmetry validated; git=references / plans-not-prompts; routine vs chat; OSS preprocessor vs native `os_*` MCP; [`docs/SI_CACHE_STORAGE.md`](docs/SI_CACHE_STORAGE.md); HOME still **no** |
| 2026-12-06 | Twofold SI cache — Cache A curation + Cache B OS plans; outbox/overlay/jobs MCP; Unorganized topic; live panel Approve; HF licensing lock; fixtures — [`docs/SI_TWOFOLD_CACHE.md`](docs/SI_TWOFOLD_CACHE.md); HOME still **no** |
| 2026-12-06 | Finder + File history console topics; seed 24 (`os.fs.find`, `os.curation.*`); C2 `si_curation_*` MCP with **daily** default; HOME still **no** |
| 2026-12-06 | **C3 shell-overlay:** `si_curation_run_once` commits `~/.clevos/shell`; path_allow locked; local smoke `scripts/si-curation-local-smoke.sh` PASS; `enable-fleet-mesh.sh` wires `CLEVOS_SHELL_OVERLAY` / `RELAY_SI_CURATION_REPO` |
| 2026-12-06 | **C2b–C5:** Settings History curation UI; scheduler daemon; pointer-only binary skip; `si_cache_stats` hit_rate/offline_ready + curation counters |
| 2026-12-06 | Phase **U1** Ubuntu Profile C — fullscreen launcher + host bridge Device apps (Cursor/Chrome) + Exit to Ubuntu; optional GDM ClevOS (GNOME); [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md) |
| 2026-12-06 | **Three-surface UX** — validated kit v1.1.1 → `ux-kit/surfaces/`; templates `android-tv` / `android-device` / `web-default`; TipHost `?profile=`; theme.yaml + STYLER; display **ClevOS**; Philips TV hygiene uninstall; HOME still **no** |
| 2026-12-06 | **Icon kit v1** — selected **A-M01 Relay C**; web favicons/PWA + Android adaptive/monochrome + TV banner; [`docs/CLEVOS_ICON_KIT.md`](docs/CLEVOS_ICON_KIT.md) |
| 2026-12-06 | **Profile D native-first** — Compose Nova/TV home; tip-host WebView desktop forbidden; SI + video WebView as Settings alternates only; [`docs/ANDROID_ONE_TO_ONE.md`](docs/ANDROID_ONE_TO_ONE.md) · [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md) |
| 2026-12-06 | **Onboard SI stopgap** — server-unavailable continuity via Grokbot-class agent; admin IRC auth; LAN backend via default channel feed; remote **MCP only**; local CLI — [`docs/SI_ONBOARD_STOPGAP.md`](docs/SI_ONBOARD_STOPGAP.md) |
| 2026-12-06 | **Onboard SI MVP** — `si-onboard-agent.mjs` tick + `/api/si/plan` planner, user timer units, Settings chip, chat-prefer mount, [`scripts/si-onboard-smoke.sh`](scripts/si-onboard-smoke.sh) |
