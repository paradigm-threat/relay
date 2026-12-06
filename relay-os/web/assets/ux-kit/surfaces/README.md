# ClevOS · Surface UX kits v1.1.1
CleverTree OS · CleverTree LLC · Android package `net.clevertree.clevos` · park https://clevos.app

Three presentation profiles, one chassis. Open each kit's `index.html` in a browser (no server or network needed), or serve the extracted directory with `python -m http.server 8000`. Screenshots are in each profile's `mockups/`; `SPEC.md` describes its native/host handoff. Shared assets, original v2 specs, tokens, contracts, and copy are under `shared/`. Keep the folder structure intact.

| Profile | Home | Console default | Device apps |
|---|---|---|---|
| android-tv | Vertically scrolling leanback home + horizontally scrolling icon rows | Built-in entry + icon → fullscreen shared room, remote-first | Native TV launchable activity inventory on home and drawer |
| android-device | Wallpaper icon grid, weather home widget, persistent hotseat/task dock | Icon → fullscreen shared room; optional home entry | Native installed activity drawer |
| web-default | Responsive workspace launcher | Wide embedded shared room; compact/medium fullscreen task | Only when verified bridge provides inventory |

These are visual/interaction prototypes, not Android APKs, IRC clients or production hooks. Device names/icons and weather/system readings are illustrative, not live. No device gate has passed as a result. No external brand assets were fetched; v2 assets were reused. The live park could not be retrieved during preparation. The native drawer, recovery, role picker, weather provider, and keyboard are engineering handoff items. Browser screenshots represent CSS pixels, not certified device dp. No production app code is changed.

## Explore
Use theme button, app tiles, All apps tabs and search, Console suggestions, composer, minimize/restore, alerts, Settings and recovery. URL parameters: `?theme=light`, `?screen=console|chat|drawer|settings|notifications|recovery|notepad`, `?scenario=minimized|multi|job|empty`, `?weather=stale|unavailable`, `?host=1` (web capability demo), `?console=app|embedded`. TV arrow keys emulate directional movement, Enter activates, Escape is Back; actual remote/IME validation remains mandatory. Screenshot states may be opened directly. See shared architecture and per-profile inventories.

## v1.1.1 changelog
ClevOS capitalization.

## v1.1 changelog / acceptance checklist
- [x] Root [MATRIX.md](MATRIX.md) indexes every original and new light/dark screen, including C01–C06 per kit and viewport.
- [x] [shared/STYLER.md](shared/STYLER.md) maps tokens and CSS to a proposed StyleContext/theme.yaml adapter, including atomic asset switching. Production API schema not available in baseline; integration must be verified.
- [x] Favicon ICO (16/32/48), PNGs (16/32/48), Apple touch 180; retained brand marks; added weather.svg, all-apps.svg alias, light/dark weather tiles.
- [x] Console composer focus, explicit approval, offline draft/error and return-home light/dark captures; previous open and job-running states retained.
- [x] TV horizontal Workspace/Device rows with D-pad scroll, vertical overflow, a11y notes.
- [x] Android classic wallpaper home, weather widget, hotseat, All apps; phone/tablet mockups refreshed.
- [x] All 12 requested named docs; updated per-kit specs, inventories and galleries.
- [x] Original tokens, wallpapers, brand marks, HTML prototypes and prior screenshot paths retained. HOME/LEANBACK_HOME remain blocked.

Preview new states using `?scenario=typing`, `?scenario=approval`, `?screen=console&consoleState=offline`, `?scenario=return-home`; combine with `&theme=light` or dark. Type “Clear temporary files” and Send to demonstrate the approval branch; Cancel does nothing, Approve starts a simulated nonblocking job. No actions execute. TV use Left/Right within a row, Up/Down between regions.
