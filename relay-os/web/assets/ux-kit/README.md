# clevos — experience kit / v1.0

**Start:** extract the ZIP, then open `preview/index.html` in a browser. Open `preview/icons.html` for searchable line/filled icons, theme switching and 24/48 previews. Both work offline. All artwork is original to clevos; no external logos, movie artwork, fonts or network dependencies are bundled.

### Files
- `tokens/tokens.json` — semantic light/dark colors, type, spacing, radii, shadows, motion and target sizes; `tokens/tokens.css` — equivalent CSS variables (`--cv-*`).
- `icons/svg/{24,48}/` and `icons/png/{24,48}/` — 66 canonical functions × 2 styles × 2 sizes, in each format. Names are `<function>-<line|filled>`. See `icons/manifest.json` for categories and semantic aliases. SVG uses currentColor when inlined; PNG is transparent with fixed #142334 ink. Use SVG for automatic theming. Filled directional glyphs use a bolder mark where a silhouette is inappropriate.
- `app-icons/` — six 512 px transparent PNGs and scalable SVGs; rounded 22% corners, consistent sky/slate palette, shared icon geometry.
- `screens/` — six layouts in light and dark, each as vector SVG and PNG (desktop 1440 × 900; TV 1920 × 1080). Static concepts, not working controls.

### Visual rules
Use slate backgrounds and clear surface boundaries; reserve sky for focus, selected items and primary actions. Muted text is still readable; danger/success use text or icons as well as color. Use system-ui (body 14/21, title 20/28, heading 28/36); Notepad uses the mono stack at 15/24. Build on a 4 px rhythm, using 8/12/16/24 px for most gaps. Controls radius 8, panels 12, windows 16, app badges 24 at ~112 px display. Use borders first, shadows only for raised windows/overlays. Line icons use a 1.85 px stroke on the 24-unit grid; 48-unit SVG doubles geometry for the same proportions.

### Behavior and accessibility
Keep launch, search, status and window controls in predictable locations. Use line icons for neutral actions, filled for selection; accompany unfamiliar icons with accessible labels. Focus ring: 2 px with 3 px offset. Minimum touch target 44 × 44 px (compact pointer-only desktop controls 32 px); on TV use at least 88 px targets, a visible D-pad focus ring, no hover dependency and 5% safe margins. At narrow widths, collapse sidebar into a drawer, maximize app windows, reduce the grid to 2–4 columns and hide nonessential status details. Avoid hover-only actions. Animate opacity/translation in 100–220 ms; honor reduced motion with instant transitions. Check keyboard navigation, contrast and screen reader behavior in implementation.

### Scope and assumptions
The live URL could not be inspected, so this kit is based on the provided brief, not an audit of existing clevos. Installed/planned states, sample content, shortcuts, status, date/time and local-file behavior are illustrative; validate against implementation. Movie posters are abstract original placeholders. Profile D is a concept, not a claimed existing feature. No implementation or runtime integration is included.

---

## Wired into Profile C

- Tokens + app icons drive **clevos-home** and **notepad** at deploy root `web/`.
- Stub routes: `/chat/`, `/finder/`, `/settings/`, `/apps/` (clearly labeled).
- Shared chrome: `/assets/clevos-shell.css`, `/assets/clevos-theme.js`.
- TV leanback screens are reference-only (Profile D later).
