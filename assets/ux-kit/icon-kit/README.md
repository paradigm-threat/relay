# ClevOS — icon kit v1

CleverTree LLC · https://clevos.app · Android package `net.clevertree.clevos`

**Display name and wordmark: ClevOS.** Domain, package, resource identifiers and ZIP filename stay lowercase. The reference files are from the ClevOS-capitalized surface kit v1.1.1, retained for comparison. SI means system intelligence. CleverScript is the tip language, not the OS brand.

## Review first

Open `index.html` locally. `comparison-board.png` has 20 candidates and two explicitly rejected directions; `finalist-board.png` compares the three selected directions, actual-pixel favicons, simulated launcher masks and TV banners. All three finalists have independently usable production assets. A is the design recommendation, not a claim of user approval.

| Candidate | Web favicon | Android adaptive | Android TV | Tradeoff |
|---|---|---|---|---|
| A / M01 Relay C (recommended) | Strong angular C, compact directional detail | Distinct central mark, no fragile thin lines | Heritage silhouette and ClevOS lockup | Interior chevron must remain separated at tiny sizes |
| B / M15 Mesh aperture | Hexagonal C with one endpoint | Simple stroke and central node | Clear geometry, connected-system story | Could read as a network or infrastructure brand |
| C / M12 Workspace port | Window/port reads as a computing shell | Bold orthogonal contours | Immediately suggests an OS workspace | More generic and can resemble an E |

Choose a single candidate across all surfaces. Do not rotate finalists by platform. A evolves the supplied angular C mark. B emphasizes local/fleet connectivity; C emphasizes the desktop. The exploration includes abstract C, relay, tree, node, window, home, console and typographic directions, including two symbol-plus-wordmark lockups (M19/M20). R01/R02 are boundaries, never shipping assets.

## Asset inventory per finalist

- `artwork/`: editable SVG symbol, tile, horizontal/stacked lockup, wordmark, monochrome and transparent PNGs (48, 96, 192, 512, 1024). Wordmarks are outlined, so rendering does not require the source font. SVG geometry is editable by node; no font files included.
- `web/`: theme-aware SVG favicons, 16/32/48 PNGs, multi-resolution ICO, 180px Apple touch, 192/512 PWA icons and maskable variants, manifest and head snippet.
- `android/`: adaptive SVG masters and 432px PNG layers, Android vector drawable resources, background color, API 26 adaptive and API 33 monochrome variants, legacy mipmaps (48/72/96/144/192px). Merge resources into the existing app; preserve package and current activity declarations.
- `android-tv/`: opaque light/dark 320x180 and 640x360 banners plus SVG originals, legacy square mipmaps (80/120/160/240/320), banner density variants (160x90 through 640x360), TV adaptive launcher XML referencing shared phone layers, manifest overlay snippet. Merge shared Android resources first, then TV-specific resources. Static banners are provided rather than adaptive banners; no HOME or LEANBACK_HOME role is implied. Keep the existing leanback activity/filter and Profile D gate policy.
- `store/`: 512x512 RGBA Play icon. Platform adds its own mask/shadow; artwork has no baked-in outer corner treatment.
- `previews/`: circle, squircle and rounded-square adaptive mask simulations, not actual OEM screenshots.

## Usage rules

Canvas light #F1F5F9, dark #0B1220. Mark light #0369A1, dark #7DD3FC. Text dark #0B1220 on light, light #F1F5F9 on dark. Prefer full-color lockups on these solid backgrounds; use monochrome for constrained surfaces. Do not tint the mark purple, add gradients/glow, add a bubble, distort aspect ratio or place over busy wallpaper. Use symbol alone below 64 CSS px and a wordmark when naming is necessary. Reserve clear space around standalone artwork of at least one stroke width; preserve built-in banner and icon padding. Use the platform-provided focus ring outside the mark on TV. Icons that launch the product need accessible name ClevOS; decorative duplicates should be hidden from assistive technology.

## Implementation checklist

1. Select A, B or C; copy only that finalist's assets into production.
2. Web: copy `web/` to a public icon directory; adjust head URLs and manifest start URL/scope for the deployed park. Test dark/light tabs, install surface, pinned icons and cache invalidation. The sample manifest intentionally leaves scope/start_url to the integrator.
3. Phone/tablet: merge `android/res/`, apply icon and display label from snippet to existing manifest, retain native app identity. Verify API 25 legacy fallback, API 26+ masks and API 33+ themed icon.
4. TV: merge `android-tv/res/` as a TV flavor overlay after shared resources, use TV icon and banner references. Confirm installed launcher tile and banner on Android TV and Google TV at viewing distance. Do not grant launcher role based on this artwork.
5. Store: upload the selected 512 PNG; inspect Play preview. Validate actual builds, app discovery and store review separately.
6. Validate small-size legibility, screen-reader names, visual contrast, and native launcher masks. Complete clearance/trademark review before public launch; no trademark availability search performed.

## References

- Android adaptive icons: https://developer.android.com/develop/ui/compose/system/icon_design_adaptive
- TV app icon design: https://developer.android.com/design/ui/tv/guides/system/tv-app-icon-guidelines
- TV app quality: https://developer.android.com/develop/adaptive-apps/quality-guidelines/tv-app-quality
- Google Play preview assets: https://support.google.com/googleplay/android-developer/answer/9866151

Design assets are ready for integration review, not a compiled APK or store-approved release. No actual device or OEM tests were performed. TV icon dimensions are addressed with opaque 320x180 banners including the app name and 160px xhdpi launcher icon fallback. Phone adaptive art uses 108dp canvas and centered foreground, checked in simulated masks. Actual brand and platform approvals remain with the owner.
