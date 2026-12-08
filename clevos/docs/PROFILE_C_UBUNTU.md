# Profile C on Ubuntu — fullscreen + host apps

**Status:** U1 launcher + host bridge (2026-12-06)  
**Bare minimum:** see Ubuntu apps → launch them → Exit to Ubuntu GNOME.

## Model

GNOME stays underneath (Steam Big Picture / Windows W3.1 pattern). ClevOS is a Chromium/Chrome `--app=` fullscreen window over your normal session — not a cage/Weston DE replace.

| Need | How |
|------|-----|
| Fullscreen shell | `gtk-launch clevos` / `clevos-ubuntu-open` → `https://clevos.app/` |
| See Device apps | Host bridge `GET http://127.0.0.1:8765/apps` |
| Launch Cursor / Chrome | All apps → Device → tile → `POST /launch` → `gtk-launch` |
| Exit to Ubuntu | Status/Settings **Exit to Ubuntu**, Super, Alt+F4, or close window |

```mermaid
flowchart LR
  gnome[Ubuntu_GNOME]
  open[clevos_ubuntu_open]
  tip[clevos_SPA]
  bridge[host_bridge_8765]
  apps[desktop_apps]
  gnome --> open --> tip
  tip --> bridge --> apps
  tip -->|Exit| gnome
```

## Install

**Forge one-liner (Profile C):**

```bash
curl -fsSL https://github.com/paradigm-threat/clevos/releases/latest/download/install-clevos-desktop.sh | bash
gtk-launch clevos
```

**From a clevos checkout** (same U1 contract):

```bash
cd /path/to/clevos
./scripts/install-web-launcher.sh
gtk-launch clevos
# or: clevos-ubuntu-open
```

Both paths install fullscreen open + host bridge `:8765`. Autostart is **opt-in** (`CLEVOS_AUTOSTART=1`).

| Artifact | Location |
|----------|----------|
| Launcher | `~/.local/share/applications/clevos.desktop` |
| Open script | `~/.local/bin/clevos-ubuntu-open` / `clevos` |
| Bridge | user unit `clevos-host-bridge.service` → `:8765` |
| Remote login chrome | `GET/POST http://127.0.0.1:8765/remote-login` |

Optional login gear session (still GNOME + autostart clevos — **not** cage):

```bash
./scripts/install-clevos-session.sh
# log out → gear → Ubuntu  or  ClevOS (GNOME)
```

Daily switch preferred: open/close clevos without logging out.

**User home tip** (portable experience): `./scripts/ensure-user-home-repo.sh` — see [`USER_HOME_REPO.md`](USER_HOME_REPO.md).

### Env

| Var | Meaning |
|-----|---------|
| `RELAY_WEB_URL` | Override URL (default `https://clevos.app/`; local `http://127.0.0.1:8090/`) |
| `CLEVOS_FULLSCREEN=0` | Windowed |
| `CLEVOS_BRIDGE_PORT` | Bridge port (default `8765`) |
| `CLEVOS_AUTOSTART=1` | Install copies launcher to `~/.config/autostart/` |
| `CLEVOS_SKIP_BRIDGE=1` | Do not start bridge from open script |

## Smoke checklist

1. `curl -fsS http://127.0.0.1:8765/health` → `ok`
2. `curl -fsS 'http://127.0.0.1:8765/apps?q=cursor'` lists Cursor; `q=chrome` lists Chrome
3. `clevos-ubuntu-open` (or dock **clevos**) → fullscreen SPA
4. All apps → Device → Cursor and Chrome → real GNOME windows
5. **Exit to Ubuntu** / Super → normal desktop back (no logout required)

## Local tip develop

```bash
./scripts/run-clevos-local.sh
RELAY_WEB_URL=http://127.0.0.1:8090/ clevos-ubuntu-open
```

Park SPA at clevos.app talks to the loopback bridge (CORS + Private Network Access headers). If the browser blocks the public→loopback fetch, use the local URL above.

## Not this profile

- Cage / Weston-only session (blocks host apps)
- Replacing mutter as default GDM session without opt-in
- Profile A appliance image ([`IMAGE.md`](IMAGE.md))
