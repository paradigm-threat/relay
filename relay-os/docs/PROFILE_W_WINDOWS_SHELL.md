# Profile W — Windows shell layer (investigation)

**Status:** Investigation complete · **W3 package shipped** (2026-12-05) — test on Windows PC via SMB / forge.  
**Goal:** Run **clevos** as a shell layer on Windows. Track **W3** first (Edge/Chrome `--app=` + **clevos-tray** system tray companion).

**Install now**

| Path | Location |
|------|----------|
| Dual-forge repos | https://github.com/paradigm-threat/clevos · https://gitlab.com/clevertree/clevos |
| LAN SMB | `\\nobiserv.local\Public\Relay\clevos-windows\` (`latest\Install-Clevos.ps1`) |
| One-liner | `irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 \| iex` (after first Release tag) |
| In-shell docs | Desktop tile **Install desktop** → `/apps/install-desktop/` |

Tray + notifications: OS companion + in-shell Bell panel; updates from forge Releases only — [`DESKTOP_DISTRIBUTION.md`](DESKTOP_DISTRIBUTION.md).

## Why

Many target machines are already on Windows. A Linux-only netinst path (Profile A) does not cover them. A Windows shell layer would let SI-focused clevos ride existing hardware without a dual-boot or VM-only story.

## Comparison matrix (Win10 / Win11)

| Track | Win10 | Win11 | Effort | Risk | SI fit | Notes |
|-------|-------|-------|--------|------|--------|-------|
| **W3 — Fullscreen browser** (Edge/Chrome `--app=clevos.app`) | Good | Good | Low | Low | High | Closest to Profile C today; Explorer still runs underneath |
| **W2 — Assigned Access / kiosk** | Good | Good (multi-app kiosk) | Med | Low–Med | High for locked desks | Best for SI kiosk PCs; weak as general desktop |
| **W1 — Winlogon `Shell` replace** | Works (HKCU) | Works but more friction (Smart App Control, stricter defaults) | Med | **High** if no break-glass | High when stable | Classic Explorer replace; must ship restore path first |
| **W4 — Native tip-host as Shell** | Feasible | Feasible | High | Med | High | `relay-client-desktop`-class Win host as `Shell=` |
| **W5 — Explorer companion** | Easy | Easy | Low | Low | Med | Overlay only — not a true shell layer |
| **W6 — Soft shells** (Cairo, etc.) | Mixed | Fragile | Med | Med | Med | License + Win11 theme breaks; study only |

**Decision:** **Pursue** staged path **W3 → W2 (optional kiosk) → W1 spike** with mandatory break-glass. Defer W4 until notepad/native host story is solid on Linux. Drop W6 as primary.

## Recommended first experiment

1. **W3 smoke (same week):** Windows startup shortcut → Edge/Chrome  
   `msedge --app=https://clevos-five.vercel.app/` (or `clevos.app` when DNS lands)  
   Autostart via Startup folder; leave Explorer intact.
2. **W1 lab spike (VM only):** HKCU `Shell` = path to a launcher `.cmd` that starts Edge `--app=` **and** registers a desktop “Restore Explorer” break-glass script before changing Shell.
3. Record results; only then consider machine-wide / MDT imaging.

## Break-glass — restore Explorer

**Before** changing Shell, create `Restore-ClevosExplorer.cmd` on the Desktop (and USB):

```bat
reg delete "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /f
reg add "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /t REG_SZ /d explorer.exe /f
start explorer.exe
```

If already stuck without taskbar:

1. Ctrl+Shift+Esc → Task Manager → File → Run new task → `explorer.exe`
2. Or Win+R → `regedit` → set `Shell` back to `explorer.exe` under  
   `HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon`
3. Sign out / sign in

**Lab rule:** Never set machine `HKLM` Shell until HKCU restore is proven twice on a VM snapshot.

## Investigation tracks (detail)

| Track | Idea |
|-------|------|
| **W1 — Shell replacement** | `HKCU\...\Winlogon` `Shell` |
| **W2 — Assigned Access / kiosk** | Multi-app or single-app kiosk → Edge → clevos |
| **W3 — Fullscreen browser shell** | Autostart Chromium/Edge `--app=` |
| **W4 — Native tip-host as shell** | Win32/WinUI tip-host as Shell process |
| **W5 — Explorer companion** | Overlay without replacing Explorer |
| **W6 — Soft replacements** | Cairo / ExplorerPatcher-style — prior art only |

## Non-goals

- Rewriting the Windows kernel or Win32 subsystem
- Claiming a production Explorer replacement before break-glass is proven
- Blocking Linux Profiles A/C progress on this track

## Exit criteria

- [x] Short comparison matrix (effort, risk, Win10 vs Win11, SI fitness)
- [x] Recommended **first experiment** (W3 then W1 user-shell on VM)
- [x] Break-glass procedure documented (restore `explorer.exe` as Shell)
- [x] Decision recorded: **pursue staged W3→W1**; defer W4; drop W6 as primary ([`PHASES.md`](../PHASES.md) changelog)

## Related

- Cross-platform stack (why W3 matches Ubuntu C/A): [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md)
- Profile **C** web desktop + WM: [`../web/`](../web/)
- Profile **D** Android: [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md)
- Fleet mesh (SI): [`FLEET_MESH.md`](FLEET_MESH.md)
- Chat / SI: [`CHAT.md`](CHAT.md)
