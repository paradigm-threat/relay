# clevos (Clever Tree OS)

Planning, bootstrap stubs, and starter **tip apps** for **clevos** — the OS piece of Clevertree’s planned **public SI utility** (free for the public forever; fees only for private use; SI inference-based curation + Relay mesh). Clevertree LLC operates the work today; the umbrella nonprofit is a goal, not a formed entity. Mission: [`../clevertree-llc-plan/00-mission.md`](../clevertree-llc-plan/00-mission.md).

- **Vision:** [`VISION.md`](VISION.md)
- **Phases:** [`PHASES.md`](PHASES.md)
- **Production park:** [clevos.app](https://clevos.app) → `clevos-home`
- **Preferred UX:** Profile C web fullscreen — `./scripts/install.sh --profile=web`
- **SI focus:** Relay **server** profiles default to **IRC + LAN fleet mesh** (channel mirrors, history, SI routine cache) — [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) · [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) · twofold Console [`docs/SI_TWOFOLD_CACHE.md`](docs/SI_TWOFOLD_CACHE.md) · SI OS curation [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md)

## Tips in this tree

| Tip | Path |
|-----|------|
| OS home (icons) | [`tips/clevos-home`](tips/clevos-home) |
| Notepad | [`tips/clevos-notepad`](tips/clevos-notepad) |
| Stub apps (Chat / Finder / Settings / All apps) | [`tips/clevos-stubs`](tips/clevos-stubs) |
| Movies | sibling [`fan-edits`](../fan-edits) (wired from home `apps.json`) |
| UX kit | [`web/assets/ux-kit`](web/assets/ux-kit) (mirrored in tip `assets/ux-kit/`) |

## See something (local / Ubuntu)

```bash
./scripts/install-web-launcher.sh   # launcher + host bridge (Device apps)
gtk-launch clevos                   # fullscreen → clevos.app (GNOME underneath)
# Local tip:
./scripts/run-clevos-local.sh
RELAY_WEB_URL=http://127.0.0.1:8090/ clevos-ubuntu-open
```

Ubuntu details: [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md) — Exit to Ubuntu / Super; All apps → Device launches Cursor & Chrome.

## Docs

| Doc | Purpose |
|-----|---------|
| [`docs/LEAN_BUDGETS.md`](docs/LEAN_BUDGETS.md) | Idle/size budgets |
| [`docs/NETWORK_INSTALL.md`](docs/NETWORK_INSTALL.md) | Profiles incl. C / D |
| [`docs/INSTALL_EXISTING_UBUNTU.md`](docs/INSTALL_EXISTING_UBUNTU.md) | No-reinstall paths |
| [`docs/PROFILE_C_UBUNTU.md`](docs/PROFILE_C_UBUNTU.md) | Ubuntu fullscreen + host bridge + Exit |
| [`docs/VIRTUALBOX.md`](docs/VIRTUALBOX.md) | VM recipe |
| [`docs/USER_TEST_CHECKLIST.md`](docs/USER_TEST_CHECKLIST.md) | Open virt-manager / VirtualBox, start smoke VM, click-test |
| [`docs/CLEVOS_APP_PARK.md`](docs/CLEVOS_APP_PARK.md) | clevos.app park notes |
| [`docs/PROFILE_D_ANDROID.md`](docs/PROFILE_D_ANDROID.md) | Profile D Android desktop/TV |
| [`docs/PROFILE_W_WINDOWS_SHELL.md`](docs/PROFILE_W_WINDOWS_SHELL.md) | Profile W — Windows shell / Explorer replace (investigate) |
| [`docs/FLEET_MESH.md`](docs/FLEET_MESH.md) | IRC default + LAN SI fleet mesh |
| [`docs/SI_ROUTINE_CACHE.md`](docs/SI_ROUTINE_CACHE.md) | SI routine cache — template keys, slots, edge HIT/MISS |
| [`docs/SI_TWOFOLD_CACHE.md`](docs/SI_TWOFOLD_CACHE.md) | Twofold Console — Cache A topics + Cache B OS plans |
| [`docs/SI_CACHE_STORAGE.md`](docs/SI_CACHE_STORAGE.md) | Storage tiers — cache plans not megaprompts; git stays lean |
| [`docs/SI_OS_MCP.md`](docs/SI_OS_MCP.md) | OS MCP tools (agent = user); manage-my-OS surface |
| [`docs/SI_OS_CURATION.md`](docs/SI_OS_CURATION.md) | SI curates OS git history (daily default); offline-first + IPFS blobs |
| [`docs/NATIVE_COMPONENTS.md`](docs/NATIVE_COMPONENTS.md) | Native vs CleverScript; Notepad dual-ship |
| [`docs/FINDER.md`](docs/FINDER.md) | Finder hybrid + Pass A–E overview |
| [`docs/FINDER_SEARCH.md`](docs/FINDER_SEARCH.md) | Search index, tombstones, IPFS hosted list |
| [`docs/KEYBOARD.md`](docs/KEYBOARD.md) | WM shortcut templates (clevos / Windows / Ubuntu) |
| [`docs/SHELL_HOOK.md`](docs/SHELL_HOOK.md) | Default client hook + overlay / live reload |
| [`docs/CHAT.md`](docs/CHAT.md) | Console + Fleet Chat (same room UI, topics/`[[t:N]]`, `?surface=chat`) |
| [`docs/CLEVOS_UX_CHATGPT_PROMPT.md`](docs/CLEVOS_UX_CHATGPT_PROMPT.md) | Prompt to flush out multi-surface UX |
| [`android/clevos/`](android/clevos/) | Profile D APK **clevos** (`app.clevos`) flavors scaffold |
| [`scripts/build-notepad-wasm.sh`](scripts/build-notepad-wasm.sh) | Notepad WASM, built from `clevertree-components` (`ct-notepad-core`) |
| [`scripts/build-inbox-wasm.sh`](scripts/build-inbox-wasm.sh) | Inbox WASM, built from `clevertree-components` (`ct-inbox-core`) |
| [`native/clevos-gitfs`](native/clevos-gitfs) | Read-only GitFS FUSE mount (Phase 13) |
| [`docs/STYLER_CANONICAL.md`](docs/STYLER_CANONICAL.md) | themed-styler source of truth |
| [`web/`](web/) | Static deploy root (home + notepad) |
| [`web/assets/ux-kit/`](web/assets/ux-kit/) | Drop zone for UX kit zip |

## CI (GitHub Actions)

Workflow: [`.github/workflows/clevos.yml`](../.github/workflows/clevos.yml) on `paradigm-threat/relay` (path filter `clevos/**`).

| Job | Checks |
|-----|--------|
| **shell / tip / a11y** | tip JSON, no clevertree.chat iframes, `check_chrome_a11y.py`, `sync-web.sh` parity, `bash -n` scripts |
| **si-cache / seed parity** | seed count=24, tip/web/canonical hash equality, fixture JSON load, `run-tag-autotag.mjs` |
| **native crates** | `clevos-gitfs` check/test |

Manual: **Actions → clevos → Run workflow**.

## Chrome a11y regressions

Opaque headers / WCAG token contrast (catches glass status bars that hide title text):

```bash
./scripts/test-chrome-a11y.sh
# or: python3 ./scripts/check_chrome_a11y.py
# playwright: (from relay-client-web) npm run test:e2e:clevos-chrome
```
