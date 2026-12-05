# Profile D — Android desktop / TV (clevos)

**Status:** Buildable **standalone** APK (`net.clevertree.clevos`) ships tip-host WebView → https://clevos.app. Chat flavor remains available. **HOME / shell transition = blocked** until the [Shell transition gate](#shell-transition-gate-yes-verdict) is fully green. Does not block Profile C.

## Goal

Try an **Android desktop and TV** shell under the **clevos** brand, preferably in the **clevos.app** family (same tip apps; device-class UI).

## Product shape (locked)

**One APK named clevos**, not a separate Clevertree Chat OS. Store title and launcher label: **clevos**. `applicationId` = `net.clevertree.clevos` (CleverTree LLC package ownership; optional listing `net.clevertree.clevos.chat` still displays as clevos).

| Flavor / entry | Manifest | Behavior |
|----------------|----------|----------|
| `shell` | `HOME` and/or `LEANBACK_LAUNCHER` | Device home / TV leanback; tip host fullscreen — **do not recommend until gate passes** |
| `standalone` | `LAUNCHER` | Normal **clevos** icon → same tip host (home or last SI surface) — **current safe path** |
| `chat` (optional store flavor) | `LAUNCHER` only, no home role | Opens fullscreen Chat surface; still the **clevos** app |

Same codebase and tip host. A second Play listing is optional packaging (`applicationIdSuffix`), not a rename or fork.

```mermaid
flowchart TB
  apk[clevos_APK]
  apk --> launcher{role}
  launcher -->|HOME_LEANBACK| shell[Shell_HomeActivity]
  launcher -->|LAUNCHER| stand[Standalone_MainActivity]
  launcher -->|chat_flavor| chatAct[ChatFirst_Activity]
  shell --> tips[Tip_host_CS_shell]
  stand --> tips
  chatAct --> chat[Fullscreen_Chat]
  tips --> chat
  tips --> apps[Notepad_Finder_Settings]
```

Scaffold layout: [`../android/clevos/`](../android/clevos/). ChatGPT brief for remaining native shell chrome (drawer, Settings, recovery, TV): [`CLEVOS_UX_CHATGPT_PROMPT_PROFILE_D.md`](CLEVOS_UX_CHATGPT_PROMPT_PROFILE_D.md).

## Mimic

| Surface | Intent |
|---------|--------|
| Launcher / app drawer | Browse and launch tip apps **and** host Android apps (native drawer — tip “All apps” stub alone does **not** count) |
| App viewing / loading | Same CleverScript tips as Profile C (Notepad, Movies, Chat, catalog) |
| Settings | Prefer host Android Settings; thin tip wrappers only if needed |
| TV / leanback | 10-foot layout, larger targets, D-pad friendly |
| Chat | Fullscreen SI via tip `/chat/?surface=chat` or Chat-first activity |

## Relationship to C

- **C** = lean **web fullscreen** on Ubuntu/desktop browsers (`clevos.app` / clevos-five).
- **D** = exploration for phone / tablet / TV / Android-desktop form factors.
- Same apps; different chrome conventions; **same one-app product decision**.

## UX phases (fold into kit v0 / v1 / v2)

| Phase | Ship | Tablet Home? |
|-------|------|----------------|
| **v0** Web C | Shared tip desktop | N/A |
| **v1** Android standalone | LAUNCHER tip host; coexist with One UI | **No** — keep OEM Home |
| **v2** HOME / TV | Opt-in system Home **only after** gate below | **Yes** only when every checkbox is green |

See UX-SPEC §8 in the clevos UX kits for acceptance language.

## Shell transition gate (yes verdict)

**Go/no-go:** Until all items below pass on the target tablet (Samsung Galaxy Tab A9+ / SM-X210 unless noted), the answer to “can clevos replace the OEM Home shell?” is **no**. Standalone coexistence with One UI remains the correct posture.

Tip-park **All apps** stubs discover tip apps only — they are **not** a substitute for a native device drawer.

UX-kit detail (still **HOME = no** until evidence): [`../web/assets/ux-kit/spec/PROFILE-D-ANDROID.md`](../web/assets/ux-kit/spec/PROFILE-D-ANDROID.md) §7–§11 · gate CSVs in [`../web/assets/ux-kit/profile-d/`](../web/assets/ux-kit/profile-d/).

| # | Goal | Done when |
|---|------|-----------|
| 1 | **Device app drawer (hard)** | Native list of every installed `MAIN`/`LAUNCHER` app; tap launches via package launch intent |
| 2 | **Always-reachable All apps** | Dock / Desktop / Home opens the **device** drawer in one action; tip failure cannot hide it |
| 3 | **Settings escape hatch** | Open Android Settings (default apps / Home role) from clevos without ADB |
| 4 | **Opt-in Home only** | FL-02: system role picker; never silent default; declined consent does not restrict standalone |
| 5 | **Reversible Home** | Samsung / OEM launcher stays installed; parent switches Home back in under a minute via Settings |
| 6 | **Role truthfulness** | UI reports actual Home role (granted / denied / changed externally); no fake “you are Home” |
| 7 | **QuizGate coexistence** | All [QuizGate minima](#quizgate-minima-for-tablet-home-yes) below pass on SM-X210 (a11y bind, Hard lock no-bypass, smoke path, parent-visible states, widget/return-to-app) |
| 8 | **Daily-apps QA matrix** | Seeded SM-X210 checklist executed with evidence (`profile-d/daily-apps-sm-x210.csv`): QuizGate, YT Kids, Settings, Play Store, Gallery, Chrome, Samsung Home/Settings — each launches from the clevos **device** drawer |
| 9 | **Recovery Home** | If tip host / WebView fails, shell still offers All apps + Settings + retry (UX-SPEC ER-02 / v2); recovery must **not** bypass an active QuizGate Hard lock |
| 10 | **Package visibility** | Manifest `<queries>` (broader visibility only if justified) so the drawer is complete on Android 11+; Play/policy stance documented |
| 11 | **Copy accuracy** | Consent + reverse-Home copy match real behavior (Samsung **Settings → Apps → Default apps → Home app** + generic path); **never** recommend Force-stopping QuizGate; reverse/Help copy aligned with kit `copy-deck-additions.json` |
| 12 | **Explicit go/no-go** | This gate stays the blocker in phase docs; **HOME transition = blocked** until 1–11 are checked off |

**Current verdict (tablet):** **No** — native drawer / Settings / Recovery / QuizGate status chrome ship in `android/clevos` standalone, but the twelve-goal gate (including **Q1–Q9** device evidence on SM-X210) is **not** signed off. Do not enable or recommend `shell` / HOME as daily driver.

**ADB spot-check (2026-12-05):** SM-X210 `10.0.0.144:5555` — `net.clevertree.clevos` **0.2.0** installed; Home role holder remains **`com.sec.android.app.launcher`** (Samsung). **HOME still no** — do not flip.

### QuizGate minima (for tablet Home yes)

QuizGate (`net.clevertree.quizgate`) does **not** define a separate “OS replacement” product gate; the parent tablet (SM-X210) **requires** these behaviors to remain true before clevos Home can be judged **yes**. Source of truth for QuizGate itself: `/home/ari/dev/tablet/quizgate` (`README.md`, `AGENTS.md`, `docs/ACCESSIBILITY.md`, `docs/WIDGET.md`, `docs/PLAY_STORE.md`).

| # | Minimum | Pass when |
|---|---------|-----------|
| Q1 | **Accessibility stays bound** | After clevos install/update **and** any Home trial, QuizGate Accessibility remains in `enabled_accessibility_services` and Hard lock can arm |
| Q2 | **No force-stop without ensure** | Install/test paths use `adb install -r` + `am start`; never `am force-stop` / Settings Force stop on QuizGate without immediately running `SERIAL=<id> ./scripts/ensure_a11y.sh` and verifying bind |
| Q3 | **Hard lock no-bypass** | While a scheduled Hard quiz is active, Home / Back / Recents / clevos drawer / Settings / Recovery must **not** dismiss or circumvent confine; QuizGate owns enforcement (no second lock system in clevos) |
| Q4 | **Smoke path** | On device: **install → `ensure_a11y` → open Hard quiz → (no drawer bypass under lock) → authorized unlock → open drawer → launch a permitted app** |
| Q5 | **Parent-visible a11y states** | If Accessibility is off, bind failed, interrupted, or unknown, clevos shows honest parent-facing status (kit §7); do **not** infer “bound” from installed/enabled alone |
| Q6 | **Post-unlock shell usable** | After authorized unlock (incl. Chat fullscreen), native All apps + Settings escape are reachable again without ADB |
| Q7 | **Score widget / Setup path** | With clevos as Home (trial), QuizGate **Today's score** widget can still be pinned **or** Setup → next-quiz countdown remains usable; document whichever path works on SM-X210 |
| Q8 | **Return-to-app** | After Hard unlock, QuizGate’s return-to-previous-app behavior still works when the previous surface was clevos (usage-stats / launcher resolve) |
| Q9 | **Samsung care copy** | Parent-facing clevos copy never presents Force stop as QuizGate troubleshooting (One UI can clear Accessibility) |

Gate goal **7** is green only when **Q1–Q9** pass. Goals **1–6**, **8–11** remain required for full tablet Home yes; failing any QuizGate minimum keeps the tablet verdict at **no**.

## Install flag (future)

`--profile=android-desktop` (alias `d`) — see [`NETWORK_INSTALL.md`](NETWORK_INSTALL.md).
