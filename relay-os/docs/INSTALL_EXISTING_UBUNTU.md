# Install clevos on existing Ubuntu (no reinstall)

## Preferred: Profile C — web fullscreen

### Local (see something now)

```bash
cd /home/ari/dev/relay/relay-os
./scripts/run-clevos-local.sh
./scripts/install-web-launcher.sh
gtk-launch clevos-web-fullscreen
# or open http://127.0.0.1:8090/
```

| URL | App |
|-----|-----|
| http://127.0.0.1:8090/ | **clevos** home (icons) |
| http://127.0.0.1:8090/notepad/ | **Notepad** |
| https://flashbackrepository.org/ | **Movies** (fan-edits) |

Production: `RELAY_WEB_URL=https://clevos.app/ gtk-launch clevos-web-fullscreen` (after DNS attach)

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

Not installable yet — intent documented in [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md).
