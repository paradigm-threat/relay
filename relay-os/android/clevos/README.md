# clevos Android (Profile D)

**APK / store name:** **clevos** (always). Clevertree Chat is a *surface* and optional Play listing flavor, not a different product name for the main binary.

| | Value |
|--|--------|
| Display / launcher label | **clevos** |
| `applicationId` | **`net.clevertree.clevos`** |
| Optional chat listing | `net.clevertree.clevos.chat` — still branded **clevos** |
| Tip host URL | `https://clevos.app` (BuildConfig `CLEVOS_BASE_URL`) |
| **HOME / shell** | **Blocked** until [twelve-goal gate](../../docs/PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict) + [QuizGate Q1–Q9](../../docs/PROFILE_D_ANDROID.md#quizgate-minima-for-tablet-home-yes) are green |

## Ownership

**CleverTree LLC** owns the Android package namespace (`net.clevertree.*`), matching existing CleverTree apps on device (e.g. `net.clevertree.quizgate`, `chat.clevertree`). Relay remains the runtime/platform; CleverTree is the product org for store identity.

## Native shell (standalone)

Compose chrome above the tip WebView:

- **All apps** — native MAIN/LAUNCHER device drawer (not the tip stub)
- **Settings** — Android Settings / default apps / Home reverse copy + role truthfulness
- **Recovery Home** — All apps + Settings + retry when WebView/tip fails
- **QuizGate coexistence** — honest a11y bind states; Hard lock defers drawer/Settings/Recovery (no second lock system); copy never recommends Force-stop

`CLEVOS_OFFER_HOME` remains false for standalone. Shell flavor exists but is **not recommended**.

## Product flavors

| Flavor | Role |
|--------|------|
| `shell` | HOME + optional LEANBACK; tip host fullscreen — **do not daily-drive** |
| `standalone` | LAUNCHER + LEANBACK_LAUNCHER; same tip host (default deploy) |
| `chat` | LAUNCHER; starts Chat-first (`/chat/?surface=chat`) |

## Build

```bash
./gradlew :app:assembleStandaloneDebug :app:assembleStandaloneRelease
```

APKs land under `app/build/outputs/apk/standalone/{debug,release}/clevos-standalone-*.apk`.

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
