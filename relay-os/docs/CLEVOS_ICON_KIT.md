# ClevOS icon kit

**Selected mark:** **A-M01 Relay C** (from `clevos-icon-kit-v1.zip`). Do not mix with B-M15 / C-M12.

| Location | Role |
|----------|------|
| [`tips/clevos-home/assets/ux-kit/icon-kit/`](../tips/clevos-home/assets/ux-kit/icon-kit/) | Full archived kit + boards |
| [`tips/clevos-home/assets/ux-kit/assets/brand/`](../tips/clevos-home/assets/ux-kit/assets/brand/) | Production marks, lockups, `web/` favicons/PWA, store 512 |
| `android/clevos/app/src/main/res/` | Adaptive mipmaps, monochrome (API 33), TV banner densities |

Park head links: favicon.ico + theme SVG, apple-touch, `site.webmanifest`. Theme toggle swaps `mark-{light\|dark}.svg` via `clevos-theme.js`.

Android: `android:icon="@mipmap/ic_launcher"`, `android:banner="@drawable/clevos_banner"`. Display label **ClevOS**.
