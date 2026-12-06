# Install clevos on existing Ubuntu (no reinstall)

## Preferred: Profile C — web fullscreen + host apps

GNOME stays underneath. See [`PROFILE_C_UBUNTU.md`](PROFILE_C_UBUNTU.md) for bare-minimum acceptance (Device apps + Exit to Ubuntu).

### Install launcher + host bridge

```bash
cd /home/ari/dev/relay/relay-os
./scripts/install-web-launcher.sh
gtk-launch clevos
# or: clevos-ubuntu-open
```

| Piece | Role |
|-------|------|
| Fullscreen app | Chromium/Chrome `--app=https://clevos.app/` `--start-fullscreen` |
| Host bridge | `127.0.0.1:8765` — list/launch Ubuntu `.desktop` apps (Cursor, Chrome, …) |
| Exit | Status/Settings **Exit to Ubuntu**, Super, Alt+F4, close window |

| URL | App |
|-----|-----|
| https://clevos.app/ | Production Profile C SPA |
| http://127.0.0.1:8090/ | Local tip (`./scripts/run-clevos-local.sh`) |

```bash
# Local tip in fullscreen
RELAY_WEB_URL=http://127.0.0.1:8090/ clevos-ubuntu-open
# Windowed
CLEVOS_FULLSCREEN=0 clevos-ubuntu-open
```

### Optional: GDM session (still GNOME)

```bash
./scripts/install-clevos-session.sh
```

Log out → gear → **Ubuntu** or **ClevOS (GNOME)**. Session is GNOME + clevos autostart (not cage). Daily use: open/close clevos without logout.

### Preset hook (relay-client-web WASM)

```bash
export RELAY_PUBLIC_PRESET_REMOTE_HOOK=http://127.0.0.1:8090
# run relay-client-web with that env — loads hooks/client/get.jsx fullscreen
```

## Profile B — IDE only

```bash
./scripts/install.sh --profile=ide
```

## Profile D — Android desktop/TV

Not installable on Ubuntu — see [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md).
