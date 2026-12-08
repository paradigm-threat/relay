# Desktop distribution (clevos)

**Product repos (dual-forge):**  
GitHub [`paradigm-threat/clevos`](https://github.com/paradigm-threat/clevos) · GitLab [`clevertree/clevos`](https://gitlab.com/clevertree/clevos)

Canonical detail + scripts live in that repo. This page is the clevos pointer.

## One-liners

```powershell
# Windows — Profile W3
irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 | iex
```

```bash
# Linux — Profile C (fullscreen + host bridge :8765)
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
# Smoke: curl -fsS http://127.0.0.1:8765/health && gtk-launch clevos
```

Equivalent from a clevos tree: [`./scripts/install-web-launcher.sh`](../scripts/install-web-launcher.sh) — same U1 contract ([`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md)).

LAN: `\\nobiserv.local\Public\Relay\clevos-windows\`

In-shell instructions tile: **/apps/install-desktop/** on the clevos desktop (“Install desktop — click here for instructions”).

## System tray + notifications

| Layer | Role |
|-------|------|
| **OS system tray** | `clevos-tray` companion (build with `--features native-tray` when system libs available; CI Release builds include it). **W3.1:** Open fullscreen / windowed; Enter/Leave receiver mode (MCP). |
| **In-shell panel** | Status bar **Bell** → notification list; launch-time forge update check via `clevos-notifications.js` |
| **Fullscreen** | Default on (`CLEVOS_FULLSCREEN=1`, `--start-fullscreen`). Exit: Settings → Exit to Ubuntu / F11 / Alt+F4 / tray Quit. GNOME/Explorer stays underneath. |
| **Host bridge** | Linux Profile C: Device apps + remote-login chrome on `:8765` |

Update checks: **GitHub + GitLab `clevos` Releases only**.

## Winget / others

Later appendix — see [`../../../clevos/docs/DESKTOP_DISTRIBUTION.md`](../../../clevos/docs/DESKTOP_DISTRIBUTION.md) when cloned beside relay. Prefer forge one-liners for W3 / Profile C.

## Related

[`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md) · [`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md) · [`USER_HOME_REPO.md`](USER_HOME_REPO.md) · [`CROSS_PLATFORM_STACK.md`](CROSS_PLATFORM_STACK.md)
