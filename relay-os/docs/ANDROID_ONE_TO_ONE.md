# Android one-to-one — Profile D (`net.clevertree.clevos`)

**Status:** Policy locked · harness + native shell in progress  
**Related:** [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`VISION.md`](../VISION.md) · relay-runtime [`ANDROID_WEB_TEST.md`](../../relay-runtime/docs/ANDROID_WEB_TEST.md)

## Product posture

ClevOS on Android/TV is **native-first** (Jetpack Compose shell + park native components). Experience **recognition** vs web/design kits — not pixel clone, not “park in a WebView.”

Standalone **Clevertree Chat** (`chat.clevertree`) is a **separate** product and may keep its room WebView. That is not the clevos OS shell.

## WebView policy (locked)

| Role | Rule |
|------|------|
| Home / launcher / drawer / Recovery / Settings chrome | **Native only** — never tip-host WebView loading `clevos.app` as the desktop |
| **SI panel renderer** | **Native default** on all APK flavors; **WebView SI** = Settings **alternate** (keep Clevertree room SI; do not delete) |
| **Video player** | **Native default**; **WebView theater** = Settings **alternate** (only when alternate-to-native) |
| Prefs | `clevos.si.renderer` = `native` \| `webview`; `clevos.video.player` = `native` \| `webview` |

WebView is allowed **only** as an alternate implementation of a native component (video, SI). Not for the OS shell.

## One-to-one harness

| Lane | What | How |
|------|------|-----|
| Native Markdown | `@clevertree/markdown` / md2ast → Android Views | relay-runtime `ANDROID_WEB_TEST` + MD fixture hook; `RELAY_PERF_MD_*` |
| SI native (default) | Panel + findings tabs | Compose/CS in clevos; recognition vs kit/room design |
| SI WebView (alternate) | Same fixtures when pref=`webview` | Embedded Clevertree room; Chat `test_si_share_tabs.js` still useful |

On device: **Settings → SI panel renderer / Video player** → reopen Console/SI → compare without rebuild.

## Design SoT

UX kits (do not redo): `tips/clevos-home/assets/ux-kit/surfaces/android-device/`, `android-tv/`, brand **A-M01**. Phone/tablet vs TV = **layout + input**; same functionality.

## Weather location (safe coarse)

One-shot `ACCESS_COARSE_LOCATION` / Approximate only; coords **snapped to 0.1°** before persist and Open-Meteo. Denial keeps manual city. No FINE, no background, no IP geolocation default.
