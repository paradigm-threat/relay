# Profile D — Android desktop / TV (ClevOS)

**Status:** **Native-first** APK (`net.clevertree.clevos`) — Compose home (Nova / TV leanback), native drawer / Settings / Recovery / QuizGate chrome. **HOME / shell transition = blocked** until the [Shell transition gate](#shell-transition-gate-yes-verdict) is fully green. Does not block Profile C.

**Not** a tip-host WebView of `clevos.app`. See [`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md).

## Goal

Ship an **Android desktop and TV** shell under the **ClevOS** brand: same tip apps and SI as the park family, **native** chrome and layout (kit SoT), device-class input (touch vs D-pad).

## Product shape (locked)

**One APK named ClevOS** (display); package `net.clevertree.clevos`. Not a separate Clevertree Chat OS. Optional listing `net.clevertree.clevos.chat` still displays as ClevOS.

### Native shell + WebView alternates (locked)

| Surface | Implementation |
|---------|----------------|
| Home (phone/tablet) | Compose **Nova-like** launcher from surfaces kit |
| Home (TV) | Compose **leanback** rows — same features, layout/input differ |
| Weather | **Native** (required) |
| Map | Native when available; otherwise disabled |
| Device drawer / Settings / Recovery / QuizGate | Native Compose overlays |
| **SI panel** | **Native default**; WebView SI = Settings **alternate** |
| **Video** | **Native default**; WebView theater = Settings **alternate** |
| Tip-host WebView as OS desktop | **Forbidden** |

Prefs: `clevos.si.renderer`, `clevos.video.player` ∈ `{native, webview}`.

**TV hygiene:** before install on any lab TV (Philips `10.0.0.228:5555` primary), uninstall old `net.clevertree.clevos*` / `app.clevos*` / Relay client IDs — **never** uninstall QuizGate (`net.clevertree.quizgate`) or sibling CleverTree apps.

| Flavor / entry | Manifest | Behavior |
|----------------|----------|----------|
| `shell` | `HOME` and/or `LEANBACK_LAUNCHER` | Native home — **do not recommend until gate passes** |
| `standalone` | `LAUNCHER` + leanback launcher | Native home (default deploy) |
| `chat` (optional) | `LAUNCHER` | Chat-first entry into SI surface; still **clevos** |

```mermaid
flowchart TB
  apk[clevos_APK]
  apk --> home{device_class}
  home -->|phone_tablet| nova[Compose_NovaHome]
  home -->|tv| tvHome[Compose_TvHome]
  nova --> weather[Native_Weather]
  tvHome --> weather
  nova --> settings[NativeSettings]
  settings -->|si_pref| siNative[SI_native_default]
  settings -->|si_pref| siWv[SI_WebView_alternate]
  settings -->|video_pref| vidNative[Video_native]
  settings -->|video_pref| vidWv[Video_WebView_alternate]
```

Scaffold: [`../android/clevos/`](../android/clevos/). Design kits: [`CLEVOS_UX_CHATGPT_PROMPT_SURFACES.md`](CLEVOS_UX_CHATGPT_PROMPT_SURFACES.md). One-to-one: [`ANDROID_ONE_TO_ONE.md`](ANDROID_ONE_TO_ONE.md).

## Mimic

| Surface | Intent |
|---------|--------|
| Launcher / app drawer | Tip apps on home + **native** installed-apps drawer |
| Weather | Native widget/card per kit |
| Settings | Native bridges + renderer prefs (SI / video) |
| TV / leanback | 10-foot layout, D-pad; same features as device |
| Chat / Console SI | Native SI default; WebView SI optional |

## Relationship to C

- **C** = lean **web fullscreen** on Ubuntu/desktop browsers (`clevos.app`).
- **D** = **native** phone / tablet / TV shell; same product brand; not park-in-WebView.

## UX phases

| Phase | Ship | Tablet Home? |
|-------|------|----------------|
| **v0** Web C | Shared tip desktop | N/A |
| **v1** Android standalone | Native Compose home + native chrome | **No** — keep OEM Home |
| **v2** HOME / TV | Opt-in system Home **only after** gate below | **Yes** only when every checkbox is green |

## Shell transition gate (yes verdict)

**Go/no-go:** Until all items below pass on the target tablet (Samsung Galaxy Tab A9+ / SM-X210 unless noted), the answer to “can clevos replace the OEM Home shell?” is **no**. Standalone coexistence with One UI remains the correct posture.

| # | Goal | Done when |
|---|------|-----------|
| 1 | **Device app drawer (hard)** | Native list of every installed `MAIN`/`LAUNCHER` app; tap launches via package launch intent |
| 2 | **Always-reachable All apps** | Dock / Desktop / Home opens the **device** drawer in one action; tip failure cannot hide it |
| 3 | **Settings escape hatch** | Open Android Settings (default apps / Home role) from clevos without ADB |
| 4 | **Opt-in Home only** | FL-02: system role picker; never silent default; declined consent does not restrict standalone |
| 5 | **Reversible Home** | Samsung / OEM launcher stays installed; parent switches Home back in under a minute via Settings |
| 6 | **Role truthfulness** | UI reports actual Home role (granted / denied / changed externally); no fake “you are Home” |
| 7 | **QuizGate coexistence** | All [QuizGate minima](#quizgate-minima-for-tablet-home-yes) below pass on SM-X210 |
| 8 | **Daily-apps QA matrix** | Seeded SM-X210 checklist with evidence |
| 9 | **Recovery Home** | If workspace/native tip surfaces fail, shell still offers All apps + Settings + retry; must **not** bypass QuizGate Hard lock |
| 10 | **Package visibility** | Manifest `<queries>` complete on Android 11+ |
| 11 | **Copy accuracy** | Consent + reverse-Home copy match real OEM paths; never recommend Force-stopping QuizGate |
| 12 | **Explicit go/no-go** | **HOME transition = blocked** until 1–11 are checked off |

**Current verdict (tablet):** **No** — native drawer / Settings / Recovery / QuizGate chrome ship; twelve-goal + **Q1–Q9** evidence not signed off. Do not enable `shell` / HOME as daily driver.

**ADB spot-check (2026-12-05):** SM-X210 — Home role holder remains Samsung launcher. **HOME still no**.

### QuizGate minima (for tablet Home yes)

| # | Minimum | Pass when |
|---|---------|-----------|
| Q1 | **Accessibility stays bound** | After clevos install/update, QuizGate a11y remains enabled and Hard lock can arm |
| Q2 | **No force-stop without ensure** | `adb install -r` + `am start`; never force-stop QuizGate without `ensure_a11y` |
| Q3 | **Hard lock no-bypass** | Hard quiz active → Home / Back / Recents / drawer / Settings / Recovery must not circumvent |
| Q4 | **Smoke path** | install → ensure_a11y → Hard quiz → no bypass → unlock → drawer → launch app |
| Q5 | **Parent-visible a11y states** | Honest status when a11y off / bind failed / unknown |
| Q6 | **Post-unlock shell usable** | All apps + Settings reachable after unlock |
| Q7 | **Score widget / Setup path** | QuizGate score widget or Setup countdown usable under Home trial |
| Q8 | **Return-to-app** | After Hard unlock, return-to-previous-app still works |
| Q9 | **Samsung care copy** | Never present Force stop as QuizGate troubleshooting |

## Install flag (future)

`--profile=android-desktop` (alias `d`) — see [`NETWORK_INSTALL.md`](NETWORK_INSTALL.md).
