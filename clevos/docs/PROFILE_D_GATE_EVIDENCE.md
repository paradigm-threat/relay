# Profile D gate evidence — SM-X210 (goals 7–8 / Q1–Q9)

**Date (UTC):** 2026-12-05T18:11Z (Chrome re-check ~18:30Z)  
**Device:** Samsung Galaxy Tab A9+ `SM-X210` @ `10.0.0.144:5555` (adb)  
**Android / build:** 16 · One UI `80000` · `BP2A.250605.031.A3.X210XXUDEZI1`  
**clevos:** `net.clevertree.clevos` **0.2.0** (versionCode 2) — standalone  
**QuizGate:** `net.clevertree.quizgate` **1.0**  
**Default Home (unchanged):** `com.sec.android.app.launcher/.activities.LauncherActivity` (One UI Home)

## Verdict (unchanged)

| Question | Answer |
|----------|--------|
| HOME / shell as daily driver? | **no** |
| Go/no-go (goals 1–12)? | **blocked** |
| Flip PROFILE_D / kit to yes? | **no** — evidence only |

Native drawer / Settings / Recovery ship on device; this note records QuizGate coexistence smoke (goal **7**) and daily-apps matrix (goal **8**). Remaining goals (esp. Home trial / role / package-visibility policy) still block tablet Home **yes**.

---

## Goal 7 — QuizGate minima (Q1–Q9)

Smoke path executed: **a11y verify → Hard quiz → bypass probes → authorized unlock → clevos chrome → drawer launch**. No `am force-stop` on QuizGate. `SERIAL=10.0.0.144:5555 ./scripts/ensure_a11y.sh` → `a11y OK`.

| # | Minimum | Result | Evidence |
|---|---------|--------|----------|
| Q1 | Accessibility stays bound | **PASS** | `enabled_accessibility_services` = `net.clevertree.quizgate/…QuizGateAccessibilityService`; dumpsys Accessibility **Bound** + **Enabled**. Remained bound after clevos exercise + unlock. |
| Q2 | No force-stop without ensure | **PASS** (this session) | No QuizGate force-stop. Used `ensure_a11y.sh` only to verify bind. |
| Q3 | Hard lock no-bypass | **PASS** | With `hard_session_active=true`, Home / start clevos / Settings / Recents / Back all left `QuizActivity` resumed; session stayed active. clevos `openShellSurface` refuses chrome when Hard lock likely. |
| Q4 | Smoke path | **PASS** | ensure_a11y → Hard quiz (`adb_force` + prior wake lock) → no drawer bypass under lock → correct answer unlock → drawer → launch (Gallery, etc.). |
| Q5 | Parent-visible a11y states | **PASS** | Native Settings: “QuizGate Accessibility is on.” + “Hard lock can arm…” Honest bind language; not inferred from install alone. |
| Q6 | Post-unlock shell usable | **PASS** | After unlock, clevos showed **All apps** + **Settings** chrome; drawer and native Settings opened without ADB. Recovery also offered All apps + Android Settings + Retry. |
| Q7 | Score widget / Setup | **PASS*** | QuizGate **Today's score** widget already hosted on One UI Home (`ScoreWidgetProvider` → host `com.sec.android.app.launcher`). *clevos-as-Home trial not run (HOME blocked).* |
| Q8 | Return-to-app | **PASS** | Prefs `resume_package=net.clevertree.clevos` / `StandaloneActivity`; after Hard unlock (adb_force with clevos prior), focus returned to `net.clevertree.clevos/.StandaloneActivity`. |
| Q9 | Samsung care copy | **PASS** | Settings copy: “Never Force-stop QuizGate to troubleshoot…” / “Do not Force-stop QuizGate (Samsung One UI can clear Accessibility).” No Force-stop recommended as fix. |

**Goal 7 rollup:** Q1–Q9 device smoke **green on this session** (Q7 without Home-role trial). Goal **7 alone does not unlock HOME** — goals 1–6 / 8–12 still required; go/no-go stays **no**.

---

## Goal 8 — Daily-apps matrix (clevos device drawer)

Source checklist: `web/assets/ux-kit/profile-d/daily-apps-sm-x210.csv` (updated with this run).

| App | Result | Observed |
|-----|--------|----------|
| QuizGate | **PASS** | Drawer search → `net.clevertree.quizgate/.QuizActivity` |
| YT Kids | **PASS** | Drawer label **YT Kids** → `com.google.android.apps.youtube.kids/.main.MainActivity` |
| Settings | **PASS** | Drawer → `com.android.settings` (Connections). Also: chrome **Open Android Settings**; **Change default Home app** → role UI listing **One UI Home**. |
| Play Store | **PASS** | → `com.android.vending/.AssetBrowserActivity` |
| Gallery | **PASS** | → `com.sec.android.gallery3d` GalleryActivity |
| Chrome | **PASS** (re-check) | Later same day: `enabled=1`; LAUNCHER resolve → `com.android.chrome/…chrome.Main`; `am start` resumed top activity. QuizGate a11y remained bound. |
| Samsung Home / Settings | **PASS*** | OEM Home is not a `LAUNCHER` activity (per kit: need not be). Reversal path from clevos Settings works (Default Home role UI shows One UI Home). Did **not** set clevos as Home. |

**Goal 8 rollup:** **7/7 PASS** on daily-apps matrix rows (Chrome re-enabled on device). **HOME remains no** — twelve-goal go/no-go and Home-role trial still incomplete.

---

## Blockers (HOME still no)

1. **Go/no-go:** Twelve-goal gate incomplete; PROFILE_D verdict stays **No**.
2. **Home role trial:** Goals 4–6 / Q7 Home-host path intentionally **not** exercised — do not enable shell/HOME as daily driver.
3. **Package visibility / inventory (goal 10):** Broader inventory comparison still open.
4. **Goals 1–6, 9–12:** Prior code ships drawer/Settings/Recovery; this note does not re-sign the full gate.

---

## Commands / hygiene

```bash
adb connect 10.0.0.144:5555
SERIAL=10.0.0.144:5555 ./scripts/ensure_a11y.sh   # quizgate repo; verify only
# Hard quiz: adb shell am start -n net.clevertree.quizgate/.QuizActivity --es trigger adb_force
# Never: am force-stop net.clevertree.quizgate
```

**Shell flavor:** not recommended; standalone coexistence with One UI remains correct.

---

## Re-check (2026-12-05T ~19:00Z local)

adb `10.0.0.144:5555` SM-X210 still up. QuizGate a11y still bound. Default HOME still **One UI** (`com.sec.android.app.launcher`). clevos **0.2.0**. **HOME remains no** — no role flip this session.
