# Profile W — Windows shell layer

**Status:** **W3.1 Big Picture fullscreen** (2026-12-06) — Steam-style exclusive fullscreen; Explorer stays underneath.  
**Goal:** Run **clevos** as an immersive desktop surface on Windows without replacing Explorer (not Android-style HOME).

**Install now**

| Path | Location |
|------|----------|
| Dual-forge repos | https://github.com/paradigm-threat/clevos · https://gitlab.com/clevertree/clevos |
| LAN SMB | `\\nobiserv.local\Public\Relay\clevos-windows\` (`latest\Install-Clevos.ps1`) |
| One-liner | `irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 \| iex` (after Release tag) |
| In-shell docs | Desktop tile **Install desktop** → `/apps/install-desktop/` |

Package **v0.2.0+**: Edge/Chrome `--app=` **+** `--start-fullscreen` (default); tray Open fullscreen / windowed; receiver MCP menu. Exit: **F11** / **Alt+F4** / tray Quit. Set `CLEVOS_FULLSCREEN=0` or `Install-Clevos.ps1 -Windowed` for windowed.

## Why

Many machines are already on Windows. W3.1 gives a Steam Big Picture–like takeover of the display for Profile C SPA (`https://clevos.app/`) without Winlogon Shell risk.

## Tracks

| Track | Role |
|-------|------|
| **W3.1 — Big Picture fullscreen** | **Current** — immersive browser + tray; tip apps + wallpaper + receiver |
| **W3 — App window** | Superseded by W3.1 defaults |
| **W2 — Assigned Access** | Optional locked desks later |
| **W1 — Winlogon `Shell` replace** | Lab-only + break-glass; **not** daily driver |
| **W4 — Native tip-host** | Deferred |

**Decision:** Ship **W3.1**; keep **W1 lab-only**; do **not** pursue Android-like Explorer replacement for v1 Windows.

## W3.1 smoke checklist (Windows PC)

1. Install from forge/SMB → Start Menu **clevos** → Edge/Chrome opens **fullscreen** to `https://clevos.app/`.
2. Desktop tiles open SPA windows (`#win=…`); Escape hides to dock (Finder, Chat/`si-chat`, Settings, Apps, Notepad; Movies may be external).
3. Settings → Appearance → wallpaper Horizon / Mesh / Slate; desktop background updates.
4. Settings → Receiver mode toggle; status chip shows Receiver on/off. Tray Enter/Leave receiver when gateway MCP is up (`CLEVOS_MCP_BASE`, default `http://127.0.0.1:8080`).
5. Alt+Tab / tray Quit returns to Explorer; `Restore-ClevosExplorer.cmd` unused for W3.1 (Shell never changed).

## Break-glass — restore Explorer (W1 lab only)

**Before** changing Shell, create `Restore-ClevosExplorer.cmd` on the Desktop (and USB):

```bat
reg delete "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /f
reg add "HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon" /v Shell /t REG_SZ /d explorer.exe /f
start explorer.exe
```

**Lab rule:** Never set machine `HKLM` Shell until HKCU restore is proven twice on a VM snapshot.

## Non-goals (this phase)

- Replacing Explorer / Winlogon Shell as production default
- Native Start Menu app enumeration (use tip SPA apps)
- Full gamepad Big Picture redesign

## Related

- Distribution: [`DESKTOP_DISTRIBUTION.md`](DESKTOP_DISTRIBUTION.md)
- Cross-platform: [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md)
- SI receiver MCP: [`SI_OS_MCP.md`](SI_OS_MCP.md)
- Profile C SPA: `https://clevos.app/`
