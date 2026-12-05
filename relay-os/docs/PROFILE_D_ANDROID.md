# Profile D — Android desktop / TV (clevos)

**Status:** Documented intent only — not built. Does not block Profile C.

## Goal

Try an **Android desktop and TV** shell under the **clevos** brand, preferably in the **clevos.app** family (same tip apps; device-class UI).

## Mimic

| Surface | Intent |
|---------|--------|
| Launcher / app drawer | Browse and launch tip apps + host Android apps where allowed |
| App viewing / loading | Same CleverScript tips as Profile C (Notepad, Movies, Chat, catalog) |
| Settings | Prefer host Android Settings; thin tip wrappers only if needed |
| TV / leanback | 10-foot layout, larger targets, D-pad friendly |

## Relationship to C

- **C** = lean **web fullscreen** on Ubuntu/desktop browsers (`clevos.app`).
- **D** = exploration for phone / tablet / TV / Android-desktop form factors.
- Same apps; different chrome conventions.

## Install flag (future)

`--profile=android-desktop` (alias `d`) — see [`NETWORK_INSTALL.md`](NETWORK_INSTALL.md).
