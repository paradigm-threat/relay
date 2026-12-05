# clevos (CleverScript OS)

Planning, bootstrap stubs, and starter **tip apps** for **clevos**.

- **Vision:** [`VISION.md`](VISION.md)
- **Phases:** [`PHASES.md`](PHASES.md)
- **Production park:** [clevos.app](https://clevos.app) → `clevos-home`
- **Preferred UX:** Profile C web fullscreen — `./scripts/install.sh --profile=web`

## Tips in this tree

| Tip | Path |
|-----|------|
| OS home (icons) | [`tips/clevos-home`](tips/clevos-home) |
| Notepad | [`tips/clevos-notepad`](tips/clevos-notepad) |
| Movies | sibling [`fan-edits`](../fan-edits) (wired from home `apps.json`) |

## See something (local)

```bash
./scripts/run-clevos-local.sh
# then open the printed URLs, or:
./scripts/install-web-launcher.sh
gtk-launch clevos-web-fullscreen
```

## Docs

| Doc | Purpose |
|-----|---------|
| [`docs/LEAN_BUDGETS.md`](docs/LEAN_BUDGETS.md) | Idle/size budgets |
| [`docs/NETWORK_INSTALL.md`](docs/NETWORK_INSTALL.md) | Profiles incl. C / D |
| [`docs/INSTALL_EXISTING_UBUNTU.md`](docs/INSTALL_EXISTING_UBUNTU.md) | No-reinstall paths |
| [`docs/VIRTUALBOX.md`](docs/VIRTUALBOX.md) | VM recipe |
| [`docs/CLEVOS_APP_PARK.md`](docs/CLEVOS_APP_PARK.md) | clevos.app park notes |
| [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md) | Profile D Android desktop/TV |
| [`docs/STYLER_CANONICAL.md`](docs/STYLER_CANONICAL.md) | themed-styler source of truth |
| [`web/`](web/) | Static deploy root (home + notepad) |
| [`web/assets/ux-kit/`](web/assets/ux-kit/) | Drop zone for UX kit zip |
