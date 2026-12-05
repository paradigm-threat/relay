# clevos — Phase Plan (living)

**Status:** Phases 0–7 (Profile C home + starter apps) complete for local visible shell; Phase 8+ next  
**Last updated:** 2026-12-05  
**How to use:** Check off steps as they land. Update **Status**, **Exit criteria**, and **Last updated** every phase change. Do not skip exit criteria.

**Brand:** **clevos** = CleverScript OS. **Production park:** [clevos.app](https://clevos.app).  
**UX preference:** Profile **C — web fullscreen** (clevos-home icons).

**Related:** plan `ClevOS Web Apps` · sibling crates under `/home/ari/dev/relay/`

---

## Apps roadmap

| App | Tip / source | Status |
|-----|--------------|--------|
| ClevOS Home | [`tips/clevos-home`](tips/clevos-home) | **done** (Phase 6) |
| Notepad | [`tips/clevos-notepad`](tips/clevos-notepad) | **done** (Phase 7) |
| Movie Player | `fan-edits` / flashbackrepository.org | **wired** ([MOVIES.md](tips/clevos-home/MOVIES.md)) |
| Chat | Clevertree Chat ± tip | Phase 8 |
| Catalog tips | Any tip via `apps.json` | ongoing |
| Web park | **clevos.app** → home | Vercel live: [clevos-five.vercel.app](https://clevos-five.vercel.app); custom domain pending ([park notes](docs/CLEVOS_APP_PARK.md)) |
| Android desktop / TV | Profile **D** | documented intent |

---

## Recommended stack (locked unless we revisit)

| Piece | Choice | Why |
|-------|--------|-----|
| Kernel / ABI | Mainline Linux via **Debian** or **Ubuntu LTS** | Old hardware, VB, Chrome/Cursor |
| Preferred UX | **clevos web** Profile C + **clevos.app** | Visible tip OS without reinstall |
| Tip styles | **themed-styler** | One engine |
| Heavy apps | Chrome, Cursor, Flatpak | Optional cost |
| VM test | **VirtualBox** + netinst | Multi-machine |

**Not default:** Domicile/Chromium-as-compositor, custom kernel, OS-in-CleverScript.

---

## Install profiles

| Profile | Reinstall? | Role |
|---------|------------|------|
| **C — Web fullscreen** (`web`) | **No** | **Preferred** — clevos.app / `:8090` home |
| **B — IDE only** (`ide`) | **No** | Native tip-host |
| **A — Whole OS** (`os`) | Netinst | Lean session appliance |
| **D — Android desktop/TV** (`android-desktop`) | Device | Later — Android shell under clevos |
| **gateway** | **No** | Local gateway |

### Profile D — Android desktop / TV (intent)

Mimic common Android shell (launcher/drawer, app loading, typical Settings, TV leanback) under **clevos**; same tip apps. Not built yet — see [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md) and [`VISION.md`](VISION.md).

Details: [`docs/NETWORK_INSTALL.md`](docs/NETWORK_INSTALL.md), [`docs/INSTALL_EXISTING_UBUNTU.md`](docs/INSTALL_EXISTING_UBUNTU.md).

---

## North star (short)

Lean Linux + **clevos** tip desktop. CleverScript = front-facing tip apps only. themed-styler = primary tip styler. Chrome/Cursor optional.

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
| **8** | App roadmap (Chat, catalog icons) | `not started` |
| **9** | Branded lean image (optional) | `not started` |
| **D** | Android desktop/TV | `documented` |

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
- [ ] VirtualBox netinst guest (deferred Phase 9)
- [ ] Measure idle RSS on VB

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
- [ ] Live DNS for clevos.app (ops)

### Exit criteria

- [x] Notepad opens from home icon (`/notepad/` on `:8090`)
- [x] Movies opens fan-edits production URL
- [x] Profile C runbook works without Ubuntu reinstall
- [x] Unified `web/` deploy tree + sync/run scripts

---

## Phase 8 — App roadmap tips

**Goal:** More tip apps; Chat; catalog-driven icons.

### Steps

- [ ] Clevertree Chat integration / tip wrapper
- [ ] Grow `apps.json` from catalog list
- [ ] Optional Finder-like tip

### Exit criteria

- Chat reachable from clevos home
- Home remains generic launcher

---

## Phase 9 — Branded lean image (optional)

### Steps

- [ ] Immutable or installer image / OVA defaulting to chosen session + Relay services
- [ ] Keep **netinst + bootstrap** path as first-class (not ISO-only)
- [ ] Same Linux ABI; Flatpak/Chrome/Cursor installable
- [ ] Document minimum hardware from measured budgets
- [ ] Publish artifacts for another PC (HTTP + optional PXE later)

### Exit criteria

- Image/OVA boots to lean session on VB and a designated old-laptop test box
- Tip host + gateway present; heavy apps optional
- Network install path still documented and tested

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
