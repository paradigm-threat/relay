# Install the clevos desktop app

Click paths below for Windows, Linux, or macOS. Updates are published only on **GitHub** and **GitLab** `clevos` Releases — the tray companion and this shell will recommend an update when a newer release appears there.

| Forge | Releases |
|-------|----------|
| GitHub | https://github.com/paradigm-threat/clevos/releases |
| GitLab | https://gitlab.com/clevertree/clevos/-/releases |

Lab share (LAN): `\\nobiserv.local\Public\Relay\clevos-windows\`

---

## Windows (PowerShell)

After a Release is published:

```powershell
irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 | iex
```

Or from the LAN share: open `\\nobiserv.local\Public\Relay\clevos-windows\latest\` and run **Install-Clevos.ps1** (Run with PowerShell).

This installs Startup + Start Menu shortcuts and opens Edge/Chrome with `--app=https://clevos.app/`. If `clevos-tray.exe` is in the package, it also starts the **system tray** companion (update checks + notifications).

Break-glass (Explorer shell): `Restore-ClevosExplorer.cmd` in the same folder.

---

## Linux

```bash
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
```

Or clone https://github.com/paradigm-threat/clevos and run `scripts/linux/install-clevos-desktop.sh`.

---

## macOS

```bash
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
```

Prefer `scripts/macos/install-clevos-desktop.sh` from a clone for LaunchAgent wiring. Hardware test when the macOS tray binary is on Releases.

---

## What you get

- Web OS at https://clevos.app/ in an app window
- Optional **OS system tray** (`clevos-tray`) with Open / Check for updates / Quit
- **In-shell notifications** (bell in the status bar) including desktop update alerts
- Update checks: **GitHub + GitLab only**
