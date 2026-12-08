# Themed-styler integration · v1.1
Source of truth: `tokens/tokens.json`; CSS companion `tokens/tokens.css`. **Proposed adapter contract, not verified against the production CleverTree themed-styler API:** the prior kit contains no StyleContext implementation or theme.yaml schema. Map the proposed YAML keys below to the real styler registration API before merging. Do not create a second theme authority.

## Color map
| JSON token | CSS variable | Proposed theme.yaml / StyleContext path |
|---|---|---|
| `color.<mode>.canvas` | `--canvas` | `themes.<mode>.colors.canvas` |
| `color.<mode>.surface` | `--surface` | `themes.<mode>.colors.surface` |
| `color.<mode>.surfaceRaised` | `--surfaceRaised` | `themes.<mode>.colors.surfaceRaised` |
| `color.<mode>.border` | `--border` | `themes.<mode>.colors.border` |
| `color.<mode>.text` | `--text` | `themes.<mode>.colors.text` |
| `color.<mode>.muted` | `--muted` | `themes.<mode>.colors.muted` |
| `color.<mode>.accent` | `--accent` | `themes.<mode>.colors.accent` |
| `color.<mode>.accentSoft` | `--accentSoft` | `themes.<mode>.colors.accentSoft` |
| `color.<mode>.onAccent` | `--onAccent` | `themes.<mode>.colors.onAccent` |
| `color.<mode>.danger` | `--danger` | `themes.<mode>.colors.danger` |
| `color.<mode>.success` | `--success` | `themes.<mode>.colors.success` |
| `color.<mode>.warning` | `--warning` | `themes.<mode>.colors.warning` |
| `color.<mode>.focus` | `--focus` | `themes.<mode>.colors.focus` |
| `color.<mode>.borderStrong` | `--borderStrong` | `themes.<mode>.colors.borderStrong` |

| JSON token | CSS variable | Proposed theme.yaml key |
|---|---|---|
| font.ui / font.mono | --font-ui / --font-mono | typography.ui / typography.mono |
| font.size.xs/sm/body/heading/hero | --font-small/label/body/heading/hero | typography.size.xs/sm/body/heading/hero |
| radius.lg | --radius | geometry.radius.lg |
| size.statusBar / taskbar / touchTarget / taskbarTarget / panelPreferred | --status-height / --taskbar-height / --touch / --task-target / --panel-width | geometry.statusBar/taskbar/touchTarget/taskbarTarget/panelPreferred |
| motion.standardMs / reducedMotionMs | --motion (ms) | motion.standardMs/reducedMotionMs |
| elevation.<mode> | --shadow | themes.<mode>.shadow |
| font.weight, space, remaining radius/size, breakpoint, motion.quickMs/easing | JSON-only in baseline; expose where needed | typography.weight, geometry.space/radius/size, breakpoints, motion.quickMs/easing |

## Example theme.yaml (adapter input, proposed)
```yaml
version: 1
mode: dark
storageKey: clevos.theme
themes:
  light:
    colors:
      canvas: "#F1F5F9"
      surface: "#FFFFFF"
      surfaceRaised: "#E8F0F6"
      border: "#CBD5E1"
      text: "#0F172A"
      muted: "#475569"
      accent: "#0369A1"
      accentSoft: "#E0F2FE"
      onAccent: "#FFFFFF"
      danger: "#B91C1C"
      success: "#166534"
      warning: "#92400E"
      focus: "#0369A1"
      borderStrong: "#64748B"
    shadow: "0 12px 36px #0f172a18"
    wallpaper: horizon-light
    iconMode: light
  dark:
    colors:
      canvas: "#0B1220"
      surface: "#172233"
      surfaceRaised: "#233247"
      border: "#334155"
      text: "#F1F5F9"
      muted: "#94A3B8"
      accent: "#7DD3FC"
      accentSoft: "#164E63"
      onAccent: "#082F49"
      danger: "#FCA5A5"
      success: "#86EFAC"
      warning: "#FCD34D"
      focus: "#7DD3FC"
      borderStrong: "#8293AA"
    shadow: "0 12px 36px #0005"
    wallpaper: horizon-dark
    iconMode: dark
typography:
  ui: system-ui, sans-serif
  mono: ui-monospace, monospace
  size: {xs: 16, sm: 18, body: 20, heading: 28, hero: 40}
geometry:
  statusBar: 56
  taskbar: 80
  touchTarget: 56
  taskbarTarget: 64
  panelPreferred: 360
  radius: {lg: 12}
motion: {standardMs: 140, reducedMotionMs: 0}
```

## Integration sequence
1. Resolve saved preference or system color scheme; accept only light/dark. Publish one StyleContext value containing mode, resolved colors, typography, geometry, motion and asset variant. Initialize before first paint (recovered shell reads the same safe preference).
2. Set `document.documentElement.dataset.theme = mode` and `color-scheme` atomically. The shared CSS resolves chrome, surfaces, text, focus and status. Bind themed-styler components to the same resolved semantic colors; never hardcode dark chrome or duplicate preference in room state.
3. Choose `wallpapers/horizon-<mode>-<surface>.svg` or Mesh counterpart, `app-tiles/<name>-<mode>.svg`, `brand/mark-<mode>-96.png`. Inline SVGs use `currentColor`; if external monochrome images are required use the theme-specific filter/mask. Favicon is a fixed high-contrast brand asset (not a theme switch). No wallpaper transparency behind text.
4. Pass mode to embedded room through trusted integration or same-origin StyleContext; native/WASM surfaces subscribe to host theme without reload. Never pass local system data to fleet Chat. Preserve focus, drafts, scroll, task state and local IRC session on switch. On unsupported style assets fall back to token-colored surfaces and text labels.
5. Test light/dark at all breakpoints, high contrast, reduced motion, keyboard focus and native recovery. Existing prototype sets `data-theme` and changes asset filenames; it does not invoke a production styler.
