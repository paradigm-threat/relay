# Keyboard shortcut templates (Profile C WM)

**Status:** landed (shell / WM) · Phase **12** chrome + Profile C  
**Related:** [`SHELL_HOOK.md`](SHELL_HOOK.md) · [`PERFORMANCE.md`](PERFORMANCE.md) · [`../VISION.md`](../VISION.md) · [`../PHASES.md`](../PHASES.md)

Switchable **window-management chord templates** for the Profile C iframe WM (`clevosWM`). Templates mirror common **Windows** and **Ubuntu / GNOME** window chords where the browser can receive them.

## Persistence & Settings UI

| Item | Value |
|------|--------|
| Storage key | `localStorage.clevos.keyboard.template` |
| Default ID | `clevos` |
| Registry | [`../tips/clevos-home/assets/clevos-keyboard-templates.js`](../tips/clevos-home/assets/clevos-keyboard-templates.js) (synced → `web/assets/`) |
| Settings | **Settings → Keyboard shortcuts** select (`[data-keyboard-template]`) |
| Event | `clevos:keyboard-template` `{ detail: { id, template } }` |

Change the template in Settings (or set the storage key). The active shell picks it up immediately for subsequent keydowns.

## Template IDs

| ID | Label | Inspiration |
|----|-------|-------------|
| `clevos` | clevos (default) | Escape hide + Alt close/cycle + Meta snap |
| `windows` | Windows-like | Win/Meta+arrows, Alt+F4, Alt+Tab, Win+D / Win+M |
| `ubuntu` | Ubuntu / GNOME-inspired | Super/Meta tile, Super+H hide, Alt+F4, Alt+Tab, Ctrl+Super+D |

**Note:** Host OS / browser often steal **Alt+Tab**, **Meta+Tab**, and some Super chords before the page sees them. Chords still map when the event reaches the shell (kiosk / focused app iframe parent).

## Chord → WM action map

Actions call `window.clevosWM` APIs. Missing APIs log a stub via `console.debug` and no-op.

| Action | WM API | Behavior |
|--------|--------|----------|
| `minimize` | `dismissFocused` / `minimize` | Hide focused window |
| `close` | `close` | Close focused |
| `toggleMaximize` / `maximize` | `toggleMaximize` | Max ↔ restore geometry |
| `restore` | `restoreOrUnmaximize` | Unmaximize, else minimize |
| `snapLeft` / `snapRight` | `snapLeft` / `snapRight` | Dock half-width left/right |
| `switchWindow` / `switchWindowReverse` | `cycleFocus(false\|true)` | Cycle open windows |
| `showDesktop` / `minimizeAll` | `showDesktop` | Minimize all |
| `moveLeft`…`moveDown` | `nudge` | Nudge focused ±40px (GNOME “move” stand-in) |

### `clevos` (default)

| Chord | Action |
|-------|--------|
| `Escape` | minimize |
| `Alt+F4` | close |
| `Alt+Tab` / `Alt+Shift+Tab` | switch / reverse |
| `Meta+ArrowUp` | toggleMaximize |
| `Meta+ArrowDown` | restore |
| `Meta+ArrowLeft` / `Right` | snapLeft / snapRight |
| `Meta+D` | showDesktop |

### `windows`

| Chord | Action |
|-------|--------|
| `Meta+ArrowLeft` / `Right` | snapLeft / snapRight |
| `Meta+ArrowUp` | toggleMaximize |
| `Meta+ArrowDown` | restore |
| `Alt+F4` | close |
| `Alt+Tab` / `Alt+Shift+Tab` | switch / reverse |
| `Meta+D` | showDesktop |
| `Meta+M` | minimizeAll |
| `Escape` | minimize |

### `ubuntu`

| Chord | Action |
|-------|--------|
| `Meta+ArrowLeft` / `Right` | snapLeft / snapRight |
| `Meta+ArrowUp` | toggleMaximize |
| `Meta+ArrowDown` | restore |
| `Meta+H` | minimize |
| `Alt+F4` | close |
| `Alt+Tab` / `Alt+Shift+Tab` | switch / reverse |
| `Ctrl+Meta+D` | showDesktop |
| `Meta+Shift+Arrows` | move nudge |

`Meta` = Windows key / Super (and Cmd on macOS browsers).

## Implementation notes

- Keydown is handled in **capture** phase by `clevosKeyboard` so chrome wins over iframe focus when events bubble to the parent. Editable fields (`input` / `textarea` / contenteditable) are ignored except `Escape`.
- If the keyboard script is absent, `clevos-wm.js` keeps an Escape → `dismissFocused` fallback.
- Tip load: static `index.html` / `settings/index.html` script tags; CleverScript shell injects the same asset from `hooks/client/get.jsx`.
- Park: tip republish required for https://clevos.app to serve the new asset — [`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md).
