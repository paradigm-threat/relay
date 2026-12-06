# ClevOS UX — ChatGPT surfaces kit prompt (archive)

**Product display name:** **ClevOS** (not `clevos`, not `CLEVOS`). Package/URLs stay lowercase (`net.clevertree.clevos`, `https://clevos.app`).

**Deliverable received:** `clevos-ux-kits-surfaces-v1.1.1.zip` → staged in tip  
[`tips/clevos-home/assets/ux-kit/surfaces/`](../tips/clevos-home/assets/ux-kit/surfaces/).

## Locked kits

| Kit id | Metaphor |
|--------|----------|
| `android-tv` | Leanback home with vertical + in-row horizontal scroll |
| `android-device` | Nova-like launcher (icon grid, weather widget, hotseat, drawer) |
| `web-default` | Profile C web desktop + in-page WM |

## Required kit contents (validated v1.1.1)

- `MATRIX.md`, per-kit `SPEC.md` / Console matrix C01–C06
- Shared tokens + `STYLER.md` → theme.yaml / StyleContext map
- Favicons, weather.svg, brand lockups, light/dark mockups
- Interactive HTML prototypes with `?theme=` / scenario query params

## Implementation map

| Kit | Client hook |
|-----|-------------|
| `android-tv` | `hooks/client/templates/android-tv/` |
| `android-device` | `hooks/client/templates/android-device/` |
| `web-default` | `hooks/client/templates/web-default/` + evolved `get.jsx` |

Profile select: `?profile=android-tv|android-device|web-default` (Android TipHost appends automatically). Theme: `clevos.theme` + themed-styler `hooks/client/theme.yaml`.

Icon-brand grid: surfaces kit brand marks + `assets/brand/web/` favicons satisfy the mark/favicon requirement until a separate icon-kit zip arrives.
