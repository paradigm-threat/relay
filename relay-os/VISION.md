# clevos — CleverScript OS

**Living phases:** [`PHASES.md`](PHASES.md) (update as work proceeds).

**Brand:** **clevos** = CleverScript OS (formerly “Relay OS”). Checkout path may still be `relay-os`.

**Production web:** **[clevos.app](https://clevos.app)** — Profile C fullscreen (home tip + apps). Local: `http://127.0.0.1:8090/` (`web/`). Deploy: Vercel project **clevos**; DNS attach when domain is ready.

## North star

clevos is a **lean, high-compat Linux desktop** that installs and feels fast on **old laptops by default**. Under the hood it is mainline Linux (Ubuntu/Debian). CleverScript does **not** rewrite the OS internals.

- **OS session** must be fast and light.
- **CleverScript tip apps** may be slower (orchestration language by design).
- **Chrome, Cursor, Flatpaks** run as normal Linux apps (optional cost).

## Preferred UX: Profile C — web fullscreen (clevos.app)

Daily driver: **fullscreen browser → clevos-home tip → tip apps**. No DE replacement.

- Local: kiosk / launcher → gateway or static tip server.
- Production: park **clevos.app** → **clevos-home**.

## Apps roadmap

| App | Tip / source | Status |
|-----|--------------|--------|
| ClevOS Home | [`tips/clevos-home`](tips/clevos-home) | Phase 6 |
| Notepad | [`tips/clevos-notepad`](tips/clevos-notepad) | Phase 7 |
| Movie Player | `fan-edits` (Flashback) | Wire icon; ExternalPlay path |
| Chat | Clevertree Chat ± tip | Phase 8 |
| Catalog tips | Any Relay tip | Home via `apps.json` / catalog |
| Web park | **clevos.app** → home | Park when DNS/catalog ready |
| Android desktop / TV | Profile **D** | Documented; try after C |

Home is a **generic launcher** (`apps.json`) — not hard-coded forever to two apps.

## What CleverScript is for

**Only front-facing user scripts and tip apps** — same git-repo-as-app model as web/Android.

Not for: compositor, DRM, stock panel/dock, system daemons, or rewriting Flutter/Iced/JS DE chrome.

## What themed-styler is for

**Primary styler for clevos tip / web UI surfaces** (all platforms). Host DE themes stay separate.

## Install profiles

| Profile | Reinstall? | Role |
|---------|------------|------|
| **C — Web fullscreen** (`web`) | No | **Preferred** — clevos.app / local kiosk |
| **B — IDE only** (`ide`) | No | Native tip-host window |
| **A — Whole OS** (`os`) | Netinst default | Appliance / VB image |
| **D — Android desktop/TV** (`android-desktop`) | Device-dependent | Later — Android shell mimic under clevos |
| **gateway** | No | Local gateway only |

### Profile D — Android desktop / TV (intent)

Try an **Android desktop (and TV)** experience under the **clevos** brand: launcher / app drawer, app viewing & loading (tip apps + host Android apps where allowed), typical Settings (prefer host settings; thin tip wrappers only if needed), and a TV/leanback layout variant. Same tip apps (Notepad, Movies, Chat, catalog) appear as first-class apps. **Does not replace Profile C**; exploration after C is solid. Prefer association with the **clevos.app** family (device-class shell or Android client loading the same tips).

## Recommended stack

| Piece | Choice |
|-------|--------|
| Base | Ubuntu 24.04+ / Debian; mainline Linux |
| Session (whole-OS profile A) | COSMIC if packaged; else niri/labwc + waybar |
| Preferred app UX | **clevos web** (Profile C) + **clevos.app** |
| Styles | themed-styler |
| Heavy apps | Chrome / Cursor as clients |
| Test | VirtualBox + netinst + HTTP bootstrap |

## Performance posture

See [`docs/LEAN_BUDGETS.md`](docs/LEAN_BUDGETS.md). Chromium is fine as an **app** (and for Profile C); it must not be mandatory **compositor chrome**.

## Non-goals

- OS-in-CleverScript; strip Flutter/JS from host DE; second tip CSS stack; custom kernel; Chromium-as-compositor as default session; flagship-only defaults.

## Related siblings

- `relay-runtime` — CleverScript + VNode + style_resolve  
- `relay-gateway` — Git-native server / local peer  
- `relay-client-web` — Web shell (fullscreen / preset hook)  
- `fan-edits` — Movie Player tip (Flashback)  
- `themed-styler` — style engine  
