# ClevOS client-hook surface templates

| Id | Shell |
|----|-------|
| `web-default` | Desktop WM + taskbar (Profile C) |
| `android-device` | Nova-like grid, weather widget, hotseat |
| `android-tv` | Leanback rows with horizontal overflow |

Selected by `hooks/client/get.jsx` via `resolveProfile.jsx` (`?profile=`, `data-clevos-profile`, or UA).

Kit reference: [`../../assets/ux-kit/surfaces/`](../../assets/ux-kit/surfaces/). Theme: [`../theme.yaml`](../theme.yaml) + [`../../assets/ux-kit/STYLER.md`](../../assets/ux-kit/STYLER.md).
