# Desktop distribution (clevos)

**Product repos (dual-forge):**  
GitHub [`paradigm-threat/clevos`](https://github.com/paradigm-threat/clevos) · GitLab [`clevertree/clevos`](https://gitlab.com/clevertree/clevos)

Canonical detail + scripts live in that repo. This page is the relay-os pointer.

## One-liners

```powershell
# Windows
irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 | iex
```

```bash
# Linux / macOS
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
```

LAN: `\\nobiserv.local\Public\Relay\clevos-windows\`

In-shell instructions tile: **/apps/install-desktop/** on the clevos desktop (“Install desktop — click here for instructions”).

## System tray + notifications

| Layer | Role |
|-------|------|
| **OS system tray** | `clevos-tray` companion (build with `--features native-tray` when system libs available; CI Release builds include it). **W3.1:** Open fullscreen / windowed; Enter/Leave receiver mode (MCP). |
| **In-shell panel** | Status bar **Bell** → notification list; launch-time forge update check via `clevos-notifications.js` |
| **Fullscreen** | Default on (`CLEVOS_FULLSCREEN=1`, `--start-fullscreen`). Exit: F11 / Alt+F4 / tray Quit. Explorer stays underneath. |

Update checks: **GitHub + GitLab `clevos` Releases only**.

## Winget / others

Later appendix — see [`../../../clevos/docs/DESKTOP_DISTRIBUTION.md`](../../../clevos/docs/DESKTOP_DISTRIBUTION.md) when cloned beside relay. Prefer forge one-liners for W3.

## Related

[`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md) · [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md)
