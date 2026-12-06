# clevos — UX kit (v2 evolution)

**clevos** = **CleverTree OS**. Kit v2 adds Console (local IRC), taskbar, notifications, and local-only sysinfo widgets. Slate/sky brand language retained.

## Start here
- Open `index.html` (v2 gallery) or `index-v2.html`.
- Read `spec/UX-SPEC.md` (v2) · default Console SI notes in `console/panel.md` / `spec/panel.md`.
- Open `prototype/index.html` for the older interactive chassis if needed.
- Use `spec/copy-deck.json` for UI text, `tokens/tokens.json` and `tokens/tokens.css` for theming, and `implementation/` for proposed integration metadata and workspace state.

## Asset inventory
- 61 individual editable SVG line icons plus a symbol sprite; 24×24 grid, 1.65 stroke, currentColor. Inline or recolor for use in image elements.
- 14 themed app-tile SVGs (7 icons × 2 themes).
- Light/dark brand mark and lockup SVGs; 48, 96, 192, 512 and 1024 px PNG mark exports per theme; Android adaptive foreground/background layers (proposed, not APK resources).
- 12 wallpaper variants, each SVG + PNG: Horizon (default) and Mesh (alternate), light/dark, desktop 1920×1080, mobile 1080×1920, TV 3840×2160.
- 25 PNG screen mockups and a contact sheet. Gallery links to all screens.

## Prototype scope
A locally runnable, dependency-free HTML/CSS/JS demonstration of the chassis. The desktop screen selector can open different examples; on mobile use the gallery's direct screen links. Try SI → sample message → Desktop → Finder → SI. The prototype simulates messages, file rows, service statuses, IPFS settings and Home consent. No real SI, file, Git, IPFS, fleet, native player, Android role or authentication integration is wired. Window drag/resize is illustrative; this is not a full production window manager. No actual app is installed or published. The spec describes the production contracts, including behaviors not fully prototyped. TV focus is illustrative, not a tested D-pad implementation.

## QA / handoff
25 browser-rendered PNGs were generated and the desktop and mobile Chat previews were visually inspected. Full automated interaction testing did not finish in this environment; validate production state preservation, embedding, accessibility, Android lifecycle and provider permissions before shipping. All assets are local and editable; no network access is required except for the explicit external Chat link. `manifest.json` lists files with SHA-256 hashes.


## Profile D v2 extension

[Android / TV shell specification](spec/PROFILE-D-ANDROID.md) · [Profile D prototype](profile-d/index.html) · [QA and handoff files](profile-d/README.md). HOME remains NO-GO.

---

## Wired into Profile C (relay-os)

- Served from `web/assets/ux-kit/` (local + Vercel) and mirrored to `tips/clevos-home/assets/ux-kit/` (park tip) and `tips/clevos-shell/assets/ux-kit/`.
- Shell uses `tokens/tokens.css` (`--cv-*` bridge + kit natives), app tiles at `assets/app-tiles/*-dark.svg`, brand mark at `assets/brand/mark-dark.svg`, line icons at `assets/icons/`.
- Shared chrome: `/assets/clevos-shell.css`, `/assets/clevos-theme.js`, `/assets/clevos-wm.js`.
- Local overlays retained on kit upgrades: `--cv-*` bridge in `tokens/tokens.css`, SPA shell notes in `spec/UX-SPEC.md` (clevosWM / get.jsx).

## Brand mark

Production mark: **A-M01 Relay C** (see [`icon-kit/`](icon-kit/) · [`assets/brand/SELECTED.md`](assets/brand/SELECTED.md)).
