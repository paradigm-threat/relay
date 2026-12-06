# ChatGPT prompt — Profile D Android desktop / TV shell (gate)

Copy everything inside the fenced block below into ChatGPT (or similar). This prompt is **additive** to the multi-surface chassis brief in [`CLEVOS_UX_CHATGPT_PROMPT.md`](CLEVOS_UX_CHATGPT_PROMPT.md). Do **not** reopen product vision or redesign Profile C tip apps — focus on **native Android shell chrome** still required for the twelve-goal Shell transition gate.

**Canonical gate:** [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict) · UX-SPEC §8 v2 · `PHASES.md` Profile D.

**Current verdict (locked):** HOME / launcher replaceability = **no**. Tablet Home yes-verdict = **no** until a **native device app drawer** and every gate item pass.

---

````
You are a senior product designer + Android shell UX architect for **clevos** (CleverTree LLC). Design the **complete Android desktop + TV/leanback shell chrome** needed so Profile D can eventually pass the Shell transition gate. Be concrete: screen inventory, component specs, interaction flows, empty/error/recovery states, light/dark, and phone / tablet / TV breakpoints. Prefer one coherent shell IA — not a pile of disconnected mock screens.

## Product identity (locked)

- **Brand / store / launcher label:** always **clevos** (never “Clevertree Chat OS”).
- **Owner:** CleverTree LLC · **package:** `net.clevertree.clevos` (optional chat flavor `net.clevertree.clevos.chat` still displays as clevos).
- **Production tip park:** https://clevos.app (same CleverScript tips as Profile C web).
- **North star:** lean SI desktop — Chat is why the chassis exists; the Android shell must never strand users without device apps or Settings.

## What already exists — do not reinvent

### Shipped Android scaffold (`android/clevos/`)
- One APK, flavors: **standalone** (safe daily path), **shell** (HOME/LEANBACK — do not recommend until gate green), **chat** (chat-first entry).
- **Native-first:** Compose Nova / TV home — **not** park WebView as OS desktop. Tip-host WebView forbidden for home/drawer/Settings/Recovery.
- WebView allowed **only** as Settings **alternates**: SI panel (native default / WebView alternate) and video (native default / WebView alternate). Prefs `clevos.si.renderer`, `clevos.video.player`.
- Native device drawer, Settings, Recovery, QuizGate coexistence already in scaffold. Deep links `clevos://surface/…` and `clevos://chat`.
- Design SoT remains UX kits under `assets/ux-kit/surfaces/` — implement recognition in Compose, do not redesign kits.

### Profile C / UX kit already covered (reuse, don’t redesign)
Chassis IA, Desktop, SI Chat fullscreen/windowed, dock/tasks, Finder/Notepad/Movies tiles, window chrome, status chips, welcome, Chat iframe recovery, live-reload containment, IPFS Settings toggles, light/dark tokens, wallpapers, app tiles, and brand marks live under:

| Path | Use |
|------|-----|
| `web/assets/ux-kit/spec/UX-SPEC.md` | Canonical IA, flows FL-01/FL-02, ER-02, TV-01, §8 phases |
| `web/assets/ux-kit/spec/copy-deck.json` | Existing strings (Home consent, recovery, nav labels) |
| `web/assets/ux-kit/tokens/tokens.json` + `tokens.css` | Visual system |
| `web/assets/ux-kit/assets/app-tiles/*` | Tip app tiles (light/dark) |
| `web/assets/ux-kit/assets/brand/*` | Wordmark / mark |
| `web/assets/ux-kit/assets/icons/*` | Line icons (apps, settings, home, recovery, tv, device, …) |
| Mirrored in | `tips/clevos-home/assets/ux-kit/` and `tips/clevos-shell/assets/ux-kit/` |

**Visual direction (mandatory):** slate/sky — cool slate canvases (`#F1F5F9` light / `#0B1220` dark), sky accent (`#0369A1` light / `#7DD3FC` dark), low decoration, calm Horizon/Mesh wallpapers. **Reject** generic AI aesthetics: purple-on-white / purple-indigo gradients, warm cream + terracotta serif looks, neon glow stacks, dashboard card farms, emoji chrome.

Breakpoints from tokens: compact `<600`, medium `600–1023`, expanded `≥1024`; TV is by input/device profile (D-pad / leanback), not width alone. Touch targets ≥48dp; status bar ~48; dock ~64.

## Non-negotiable gate language

Until **all twelve goals** below are green on the target tablet (Samsung Galaxy Tab A9+ / SM-X210 unless noted):

- Answer to “can clevos replace OEM Home?” = **no**
- Tablet Home yes-verdict = **no**
- Do **not** recommend enabling `shell` / HOME as daily driver
- Standalone coexistence with One UI remains correct

Tip-park All apps discovering tip apps only is **not** a substitute for a native device drawer.

### Twelve-goal Shell transition gate (design must make each checkable)

| # | Goal | UX must specify |
|---|------|-----------------|
| 1 | **Device app drawer (hard)** | Native UI listing every installed `MAIN`/`LAUNCHER` app; tap → package launch intent |
| 2 | **Always-reachable All apps** | One action from Dock / Desktop / Home opens the **device** drawer; tip/WebView failure cannot hide it |
| 3 | **Settings escape hatch** | Open Android Settings (default apps / Home role) from clevos without ADB |
| 4 | **Opt-in Home only** | FL-02: system role picker; never silent default; decline must not restrict standalone |
| 5 | **Reversible Home** | OEM launcher stays installed; parent reverses Home in &lt;1 min via Settings path you design |
| 6 | **Role truthfulness** | UI reports actual Home role (granted / denied / changed externally); never fake “you are Home” |
| 7 | **QuizGate coexistence** | Spec Hard-lock overlay coexistence with the clevos shell (what parents **see** while Hard lock is up); what parents see if Accessibility **drops** or **fails to bind**; smoke checklist string: **install → `ensure_a11y` → open Hard quiz → open drawer**. `ensure_a11y` = the real CleverTree/QuizGate Accessibility ensure step (do not invent a designer-only ritual). Engineering owns actual bind — UX designs parent-visible states + checklist only |
| 8 | **Daily-apps QA matrix** | Seeded SM-X210 checklist (not a blank template): starter rows for **QuizGate**, **YT Kids**, **Settings**, **Play Store**, **Gallery**, **Chrome**, **Samsung Home/Settings** — leave blank rows for more packages. Each row: launch from clevos drawer → expected result |
| 9 | **Recovery Home** | If tip host / WebView fails: still offer All apps + Settings + retry (ER-02 / v2) — **native**, not tip-dependent |
| 10 | **Package visibility** | UX notes for incomplete lists; point Play policy / `<queries>` at engineering handoff — design assumes Android 11+ query constraints, do not fake “designed green” |
| 11 | **Copy accuracy** | Consent + Settings copy aligned with `copy-deck.json`; reverse-Home copy must name **concrete paths** — Samsung: **Settings → Apps → Default apps → Home app**; plus a **generic Android** default-Home path. Not abstract “Settings” alone |
| 12 | **Explicit go/no-go** | Spec treats HOME as blocked until 1–11 pass; no “ship Home first” framing |

## Scope of this brief (what to invent)

Design **remaining Android shell UX/UI** for Profile D completeness — especially anything not fully specified as **native** chrome in prior ChatGPT/UX-kit work:

### A. Native device app drawer (priority)
- Full drawer UX: search, A–Z / recent sections, folders/pins if justified, empty/permission-incomplete states, alphabet scrubber on tablet, grid vs list density per breakpoint.
- Distinction: **Workspace / tip apps** (clevos tiles) vs **Device apps** (installed Android packages) — tabs, sections, or unified list with clear badges.
- Always-reachable entry points: dock All apps affordance, Desktop gesture/button, Home (when role granted), recovery shell, leanback drawer equivalent.
- Launch feedback, missing activity, disabled package.
- **Work profile / dual apps (explicit):** **Supported in v2** = primary-user `MAIN`/`LAUNCHER` apps only. **Unsupported** = work-profile apps, dual-app clones, managed-profile packages — do not list or promise them; show incomplete/unsupported honestly if the OS surfaces them.
- TV/leanback: 10-foot grid, D-pad focus rings, Back dismiss, no hover-only controls.

### B. Fully featured Settings (chassis + Android bridges)
Expand beyond tip Settings stubs into a complete **Settings information architecture** with screen-by-screen specs:

1. **Appearance** — System / Light / Dark; wallpaper (Horizon/Mesh); motion / reduced motion  
2. **Startup & Home** — Desktop vs Chat vs last workspace; Set as Home (FL-02); role status; Open Android default-apps / Home settings; **reverse-Home copy with concrete paths** (Samsung: Settings → Apps → Default apps → Home app; plus generic Android equivalent) — not vague “open Settings”
3. **SI & Fleet** — Chat entry, mesh status, and (when verified) SI routine-cache capability as truthful chips only (no fake inference). Architecture: `docs/SI_ROUTINE_CACHE.md`. Product copy: **SI**, never “AI.”  
4. **Files & IPFS** — master / local / remote toggles (defaults on); Kubo missing states  
5. **Apps & drawer** — open device drawer; refresh installed apps; package-visibility help  
6. **Notifications** (shell-relevant) — what clevos may surface vs defer to system; quiet hours if any; do not invent a second notification OS  
7. **Display & multitasking** — phone fullscreen tasks vs tablet optional windows vs TV fullscreen; task restore expectations  
8. **Developer** — live CS reload, diagnostics, recovered-shell toggles  
9. **About clevos** — version, package id, licenses, open-source, park URL  

Prefer **host Android Settings** deep-links for system concerns (Home role, notifications permission, display); use thin clevos wrappers only where chassis preferences live. Spec every row: label, description, control type, destination (in-app vs `ACTION_*` Intent).

### C. Other shell chrome still needed for a desktop/TV experience
Specify complete patterns (states + layout) for:

- **Status bar / system overlay coexistence** — brand wordmark, clock, theme, consolidated status on compact; inset/cutout; immersive vs showing system bars when Home.
- **Window / task chrome on Android** — when windows exist (expanded tablet/desktop form) vs fullscreen tasks (phone/TV); hide-to-dock; Back stack rules (never trap root standalone Back).
- **Dock / running tasks** — focused / running / hidden / pinned; All apps pin that cannot disappear when WebView dies.
- **Notifications & alerts** — Home-consent prompts, role-changed-externally banners, recovery toasts; no spam after denial.
- **Multitasking / recents** — how clevos tasks appear in Android Recents; singleTask expectations; chat-first vs desktop. **Must not strand the user with no path to All apps** after Chat fullscreen or after Hard lock unlock — always-reachable drawer / recovery escape remains available.
- **TV leanback shell** — first-run (TV-01), leanback drawer, focus workspace, Back from iframe focus escape, OEM HOME vs LEANBACK_LAUNCHER distinction.
- **Recovery Home (native)** — minimal static surface: clevos mark, Retry tip host, **All apps**, **Android Settings**, optional diagnostics; works with WebView dead/offline.
- **Consent & role surfaces** — S27–S29 quality: Home consent, role management, device apps; truthful states from gate #6/#11; reverse-Home strings use the concrete Samsung + generic paths from goal 11.
- **Daily-apps QA matrix (seeded)** — SM-X210 starter rows: QuizGate, YT Kids, Settings, Play Store, Gallery, Chrome, Samsung Home/Settings; blank rows for more packages. Also include the QuizGate smoke string: install → `ensure_a11y` → open Hard quiz → open drawer.

### Out of scope
- Redesigning Clevertree Chat rooms/messages.
- Inventing a second product name or forking tip apps for Android.
- Claiming HOME is ready; shipping guidance must keep standalone as the safe path.
- Linux Profile A, Windows Profile W, or gateway server UX.

## Deliverables I need (structured, handoff-ready)

1. **Screen inventory** — extend UX-SPEC S25–S31; add IDs for native drawer, recovery Home, Settings index + every subsection, TV leanback drawer, role banners, incomplete package-visibility states. Mark each **v1 standalone** vs **v2 HOME/TV (gate-blocked)**.
2. **Component specs** — drawer row/tile (tip-tile reuse vs system icon + **light/dark** treatment), search field, section headers, Settings row patterns, role status chip, recovery actions, dock All-apps control (native vs tip), Hard-lock overlay coexistence with shell chrome. Include light/dark and compact/medium/expanded/TV variants.
3. **Interaction flows** (step-by-step): open drawer from dock; launch QuizGate from drawer; QuizGate smoke (install → `ensure_a11y` → Hard quiz → open drawer); Accessibility drop / bind-fail parent-visible states; Chat fullscreen or Hard unlock → still reach All apps; WebView crash → recovery → All apps → Settings → reverse Home (concrete Samsung + generic paths); opt-in Home grant/deny/external change; TV leanback open drawer + Back; Settings → Startup & Home → system picker.
4. **Copy deck additions** — short strings for drawer empty/incomplete, recovery Home, Settings sections, role truthfulness, package visibility help, QuizGate Accessibility-drop / Hard-lock coexistence parent-facing copy. **Reverse-Home** must spell: Samsung **Settings → Apps → Default apps → Home app** and a generic Android default-Home path. Align consent with existing `copy-deck.json`; brand always **clevos**; nav label **SI Chat**; attribute Clevertree Chat only inside host.
5. **Asset map** — map every new UI element to existing ux-kit paths (`assets/icons/apps.svg`, `settings-*` tiles, `recovery.svg`, `home.svg`, `tv.svg`, `device.svg`, brand marks, tokens). If drawer rows reuse tip tiles vs system icons, specify **light/dark tile treatment** for those rows. List **only** gaps that need new SVGs (do not invent a new brand system).
6. **Compose / Android handoff notes** — current stack is AppCompat + WebView; recommend **Jetpack Compose** (or Material 3 Views) for **native** shell overlays (drawer, recovery, Settings bridges) sitting above/beside the tip WebView. Call out Activities/flavors: `StandaloneActivity`, `ShellHomeActivity` (enabled only when gate green), `ChatFirstActivity`. Point at engineering handoff for `CLEVOS_OFFER_HOME`, `<queries>` / package visibility, and real Accessibility bind / `ensure_a11y` — do not fake designed-green for those. Tip failure / Chat fullscreen / Hard lock unlock must not remove All apps / Settings.
7. **Gate traceability matrix** — one row per goal 1–12 mapping to screens/components/flows in your spec.
8. **Open questions** — ranked, only where product judgment remains; default recommendations welcome.

## Constraints reminder

- One product binary named clevos; shell / standalone / chat-first are modes, not separate apps.
- CleverScript = orchestration/light UI; native for drawer, recovery, and system Intents.
- Accessibility: TalkBack on phone/tablet; D-pad / 10-foot on TV; visible focus; WCAG AA contrast against tokens.
- Respect system bars, keyboard insets, reduced motion (`tokens.motion`).

Start with: (1) native app drawer IA + always-reachable entry points, (2) full Settings IA including Startup & Home escape hatches, (3) recovery Home, then expand to TV leanback and the gate traceability matrix. Keep HOME = **no** until the twelve-goal gate is green.
````

---

**Related:** [`CLEVOS_UX_CHATGPT_PROMPT.md`](CLEVOS_UX_CHATGPT_PROMPT.md) (multi-surface / Profile C chassis) · [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) · UX-SPEC §8 in `web/assets/ux-kit/spec/UX-SPEC.md` · live park https://clevos.app
