# ClevOS Android (Profile D)

**Native-first** Android/TV shell. Tip-host WebView as the OS desktop is **forbidden**.

| | Value |
|--|--------|
| Display / launcher label | **ClevOS** |
| `applicationId` | **`net.clevertree.clevos`** |
| Optional chat listing | `net.clevertree.clevos.chat` — still branded **ClevOS** |
| Home UI | Compose **Nova** (`android-device`) / **leanback** (`android-tv`) — not park WebView |
| Production tip park | `https://clevos.app` — used for tip apps / WebView **alternates**, not cold-start home |
| **HOME / shell** | **Blocked** until [twelve-goal gate](../../docs/PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict) + [QuizGate Q1–Q9](../../docs/PROFILE_D_ANDROID.md#quizgate-minima-for-tablet-home-yes) are green |

Policy: [`docs/ANDROID_ONE_TO_ONE.md`](../../docs/ANDROID_ONE_TO_ONE.md) · [`docs/PROFILE_D_ANDROID.md`](../../docs/PROFILE_D_ANDROID.md).

## Ownership

**CleverTree LLC** owns `net.clevertree.*`. Relay remains the runtime/platform.

## Architecture

```
TipHostActivity
  ├─ Compose home (NovaHomeScreen | TvHomeScreen)
  ├─ Native WeatherView (required)
  ├─ MapView (port or feature-flag off)
  ├─ Native Settings / drawer / Recovery (never WebView)
  └─ Settings alternates only:
       ├─ SI panel: native (default) | WebView room SI
       └─ Video: native (default) | WebView theater
```

Prefs: `clevos.si.renderer` = `native` | `webview`; `clevos.video.player` = `native` | `webview`.

## Product flavors

| Flavor | Role |
|--------|------|
| `shell` | HOME + optional LEANBACK — **do not daily-drive** until gate green |
| `standalone` | LAUNCHER + LEANBACK_LAUNCHER; native home (default deploy) |
| `chat` | LAUNCHER; Chat-first surface |

`CLEVOS_OFFER_HOME` remains false for standalone. Shell flavor exists but is **not recommended**.

## Build

```bash
./gradlew :app:assembleStandaloneDebug :app:assembleStandaloneRelease
```

APKs: `app/build/outputs/apk/standalone/{debug,release}/clevos-standalone-*.apk`.

## Deploy

```bash
./scripts/deploy-devices.sh
```

Uninstalls prior **clevos/Relay** package IDs only (never QuizGate), installs standalone release (falls back to debug), launches on each connected `adb` device.

## QuizGate smoke (goal 7 / Q4)

On SM-X210 after deploy:

1. `adb install -r` (this script) — **no** `am force-stop net.clevertree.quizgate`
2. `SERIAL=<tablet> /home/ari/dev/tablet/quizgate/scripts/ensure_a11y.sh`
3. Open Hard quiz → confirm drawer/Settings/Recovery do **not** bypass
4. Authorized unlock → All apps + Settings reachable → launch a permitted app from the device drawer
