# Install the clevos desktop app

This Notepad file lives on your clevos Desktop. Follow the steps for your computer. Updates come only from **GitHub** and **GitLab** `clevos` Releases.

| Forge | Releases |
|-------|----------|
| GitHub | https://github.com/paradigm-threat/clevos/releases |
| GitLab | https://gitlab.com/clevertree/clevos/-/releases |

Lab share (LAN): `\\nobiserv.local\Public\Relay\clevos-windows\`

---

## Windows (PowerShell)

```powershell
irm https://github.com/paradigm-threat/clevos/releases/latest/download/install.ps1 | iex
```

Or open `\\nobiserv.local\Public\Relay\clevos-windows\latest\` and run **Install-Clevos.ps1**.

---

## Linux

```bash
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
```

---

## macOS

```bash
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
```

---

## What you get

- Web OS at https://clevos.app/ in an app window
- Optional **OS system tray** (`clevos-tray`) with Open / Check for updates / Quit
- **In-shell notifications** on the taskbar
- Update checks: **GitHub + GitLab only**
