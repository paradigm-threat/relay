# clevos — UX architecture & implementation specification
**Version 1.0 · proposed · Web C → Android standalone → HOME/TV**

## Product contract
clevos (CleverScript OS) is a lean SI desktop. One binary, one product and one tip host; Clevertree Chat is the embedded intelligence surface, not a second app or codebase. Chat is why the chassis exists. Store/APK label is always **clevos**, including the optional `app.clevos.chat` flavor. The desktop supports SI with files, tools and fleet context. No generic dashboard, chat rewrite, compositor, DRM or heavy editor/video logic in CleverScript. The live park URL provided is https://clevos-five.vercel.app; clevos.app is not attached yet per the brief. This kit is a design proposal based on the supplied requirements, not a source-code or live runtime audit.

## 1. Information architecture and navigation
| Layer | Responsibility |
|---|---|
| Platform integration | Standalone launcher, device Home, TV leanback, kiosk |
| Shared workspace | Tasks, window metadata, theme, startup, capability states, recovery |
| Primary surfaces | Desktop and fullscreen SI Chat |
| App presentations | Windowed or fullscreen task according to available capabilities |
| Supporting tips | Finder, Notepad, Movies, Settings, All apps |
| Services | Git, GitFS, IPFS, fleet relay, live reload |

Shell is device integration; standalone is launch integration; chat-first is startup preference. They are orthogonal, not distinct product identities. Desktop and SI have permanent navigation anchors: clevos wordmark returns to Desktop, SI Chat returns to fullscreen Chat, Desktop control always exits SI. Dock is running-task switcher, with optional pins; All apps handles discovery. Status chips inspect actual service health; Settings changes preferences. Shell survives app failure. Chat's internal rooms, messages and accounts are owned by Clevertree Chat.

| Route | Contract |
|---|---|
| `/` | Desktop workspace (SPA shell; dock/desktop stay mounted) |
| `/?surface=chat` | Fullscreen SI **inside** the shell (WM maximize; no document unload) |
| `/chat/?surface=chat` | Standalone chat document (deep link / embed host); prefer shell surface when already on `/` |
| `/chat/` | Window **iframe** host content (opened via `clevosWM`, not a top-level navigation) |
| `/notepad/` | Specialized Notepad iframe host |
| Other app routes | Iframe-hosted application content for the window manager |

Launcher tiles and dock pins must not use top-level `<a href>` / `location` navigations for in-OS apps. External absolute URLs (e.g. Movies) may open as external WM windows or new tabs deliberately. Escape / browser Back dismiss or hide-to-dock; they must not leave the OS shell document. For normal launcher entry without explicit route, honor startup preference; explicit route/shortcut wins. Maintain one active Chat host per workspace by default; change presentation without remounting if possible. Verify embedded session restoration, drafts, and lifecycle instead of claiming guaranteed continuity.

### Profiles
C: fullscreen browser preferred daily driver; B: native tip drawing; A: Linux appliance, GitFS read-only mount, desktop git/IPFS; D: one APK, HOME/LEANBACK + LAUNCHER; W: fullscreen browser first, Explorer replacement lab only; gateway: relay, no UI product. Shared state and tokens, platform-specific presentation. No codebase split.

## 2. Core flows
### FL-01 First launch, standalone
1. Initialize static host and preferences independently of optional services.
2. General entry first launch: Welcome to clevos; primary Open SI Chat, secondary Explore Desktop. Explicit chat-first link skips welcome.
3. Enter chosen surface immediately. Recommended subsequent default: Chat; expose startup Desktop/Chat/last workspace. No mandatory infrastructure wizard or chassis account.
4. Return to chosen surface on subsequent ordinary launches; explicit route overrides. No automatic Home request.

### FL-02 Device Home consent (v2)
1. Standalone is already usable. Settings > Startup & Home > Set as Home, or dismissible contextual prompt.
2. Explain what pressing Android Home changes, installed apps remain accessible, and how to reverse.
3. Invoke system role picker/settings. Handle denied, unavailable, granted and changed externally; query actual role.
4. Default Home landing recommendation: Desktop with prominent SI; allow explicit chat-first preference. Do not repeatedly prompt after denial. Provide Android Settings access and app drawer.

### SI-01 Chat-first workday
Launch fullscreen Chat → ask SI in existing Chat (CLI-style **or** natural language; SI classifies) → may send further asks while prior jobs still run (non-blocking console) → Desktop → Finder (last location/root) → locate file → Copy path/CID or open → SI Chat → same conversation if supported → Desktop → Finder retains position. No automatic transfer of local file contents. Future Send to SI requires supported interface and explicit selection/destination disclosure. Browser external fallback retains shell independently; no guarantee external browser conversation state matches iframe. Product copy: **SI**, never “AI.”

### SI-02 Fullscreen and window
Status SI Chat always fullscreen; desktop Chat tile focuses window on expanded screens and opens fullscreen on compact/TV. Expand window → fullscreen same host; Desktop/restore → prior desktop and geometry. Hide retains task, close dismisses presentation without signing out. If persistent host impossible, supported restoration, clear loading state; document limitation. No second chat stack.

### WM-01 Shell workday
Desktop → Finder → Notepad above Finder → drag/resize → hide to dock → SI fullscreen → Desktop → restore Notepad → toggle theme. Preserve task state and unsaved data when supported; app owns save/discard/cancel. Focus raises window; maximize fills work area, restore restores geometry; keep titlebar on-screen; resize respects minimum; Show Desktop hides presentation, doesn't kill tasks. Dock distinguishes focused/running/hidden/pinned; context menu Restore, Hide, Close, Pin. Phone/TV use fullscreen tasks, not miniature windows.

### FS-01 IPFS pointer
Finder opens `reference.pdf.ipfs.json` → validate schema/CID → check verified accessible cache → resolve via local Kubo first if enabled → remote configured provider if enabled → native viewer/download. Preserve pointer on failure. Invalid pointer: Inspect pointer. No provider: Settings or Retry. CID unavailable: Copy CID/Retry. IPFS off: no new resolution; independently accessible local content may remain usable (policy decision). Do not enable disabled remote or rewrite CID. Remote requests may disclose CID to provider. Binaries never committed to Git. GitFS mounted tree read-only; use Copy if permitted. Display intended filename with IPFS badge; raw pointer in details. Finder virtualized list; no full filesystem promise on browser. Locations: Workspace, Desktop, Tips, Recent, permitted Device files; optional IPFS advanced view.

### ER-01 Chat recovery
Connecting to SI → trusted origin-validated readiness handshake if supported → ready or timeout. Iframe load alone is not reliable proof of rendered content. Keep Open in browser available; unconfirmed timeout must not be described as confirmed embedding policy. Retry / Open in browser / Desktop. No X-Frame/CSP bypass. Production Chat until actual mesh history support. Offline history and inference are separate capabilities.

### ER-02 Runtime recovery
Per-slot error: replace failed slot only. Update failure: validate in isolation, retain last-good, show Recovered / View error / Retry. Hook failure: static recovered shell independent of the failed hook, with SI, Finder, Notepad, Settings only if independently reachable, Retry desktop, diagnostics, Disable live reload. Process death: restore task metadata where supported; apps own unsaved data. Offline web launch only guaranteed with locally cached host/assets; no fake local inference.

### TV-01 Leanback first run
Launch from TV launcher → SI receives focus → Select opens fullscreen Chat or Desktop → D-pad navigation → Back restores prior focus. Large targets, text, explicit focus, no hover controls or drag/resize. Device HOME role distinct from leanback launch; not all TVs support replacement. Remote-friendly input and escape from iframe focus; no mandatory phone pairing.

## 3. Visual system
Desktop hierarchy: clevos brand, SI Chat primary tile, supporting tiles, quiet status and task dock. Fullscreen SI: slim host chrome, clevos and Desktop visible, content entirely app-owned; no chassis prompt competing with actual Chat. Proposed brand mark is open C plus forward chevron; no claim it is existing approved logo. Slate/sky, crisp, low decoration. Wallpaper calm and contrast-safe with optional mesh topology. Use system UI and monospace for paths/CIDs/code. Tokens in `tokens/`; use semantic colors. UI spacing 4/8/12/16/24/32/48/64; radii 4/8/12/16; status 48px, dock 64px, touch targets >=48dp. Focus must be visible (2px offset), contrast verify WCAG AA before release, no color-only states, keyboard/D-pad logical traversal; respect reduced motion, system bars and keyboard insets. App surfaces adapt without host remount. Responsive: compact <600px, medium 600–1023px, expanded >=1024px; TV determined by input/device profile, not width. Desktop large display supports windows; tablet optional; phone and TV fullscreen.

## 4. Component contracts
| Pattern | States / behavior |
|---|---|
| Status bar | Wordmark, surface switch, clock, theme, consolidated status on compact |
| SI entry | Primary accent; Open / Continue based on known state, not fabricated conversation state |
| Tile | Available, Soon/stub, device unsupported; avoid dead-end empty windows |
| Dock | Focused, running, hidden, pinned; text/accessible labels, indicators |
| Window | Icon/title, dirty indicator, hide, maximize/restore, close, app content slot; hit targets |
| Live | Off, Watching, Applying, Recovered |
| IPFS | Off, Connecting, Local, Remote, Unavailable; configuration distinct from reachability |
| Mesh | Off, Discovering, Connected, Disconnected; not evidence of inference |
| SI | Connecting, Remote, Local mesh when actually supported, Unavailable |
| Network | Online, Offline, Unknown |
| Finder rows | filename, storage badge, git status, availability; keyboard selection and virtualized data |
| Dialog | clear title, reason, primary recovery, secondary cancel; restore focus |
| Error boundary | scope error, retain navigation, retry, diagnostics |

Settings sections: Appearance (System/Light/Dark, wallpaper, motion); Startup & Home; SI & Fleet (Chat/console: CLI + natural language, SI classifies; non-blocking concurrent jobs — not a wait-for-reply REPL; mesh + SI routine-cache chips when verified — see `docs/CHAT.md`, `docs/SI_ROUTINE_CACHE.md`; product copy: SI not “AI”); Files & IPFS; Developer; About clevos. Theme changes immediately in chassis; notify hosted apps only via supported contract, never inject CSS into remote Chat. IPFS master/local/remote default on, master preserves child choices, child disabled when master off. Runtime statuses separate. Kubo missing does not prevent startup. All apps stub v0; v2 drawer includes Workspace apps and permitted launchable Device apps. Notepad is native/WASM; Movies native players; Finder virtualized; CleverScript orchestrates only.

## 5. Screen inventory
| ID | Screen/state | Phase |
|---|---|---|
| S01 | Welcome | v0 |
| S02 | Desktop | v0 |
| S03 | Fullscreen SI | v0 |
| S04 | Windowed SI | v0 |
| S05 | Generic window chrome | v0 |
| S06 | Dock / tasks | v0 |
| S07 | Finder workspace | v0 |
| S08 | Finder file details | v0 |
| S09 | IPFS resolution / error | v0 |
| S10 | Notepad host | v0 |
| S11 | Movies host | v0 |
| S12 | All apps stub | v0 |
| S13–S19 | Settings index, appearance, startup, IPFS, SI/fleet, developer, about | v0 |
| S20 | Status popover | v0 |
| S21 | Chat recovery | v0 |
| S22–S24 | Tip error, live reload recovery, static recovered shell | v0 |
| S25–S26 | Android fullscreen task / file access | v1 |
| S27–S29 | Home consent, role management, device apps | v2 |
| S30–S31 | TV first run / focus workspace | v2 |

## 6. Copy deck
See `copy-deck.json` for implementation strings. Brand always clevos. Use SI Chat label for navigation; Clevertree Chat inside host attribution only. Explain cause only if known, use action verbs. No fictional status.

## 7. Ranked open questions
1. Critical: exact embeddable production Chat entry route; readiness and identity integration.
2. Critical: host persistence, session/draft restoration and browser/native lifecycle.
3. High: first-launch general entry choice vs immediate SI (recommend choice only general entry).
4. High: supported file-to-SI sharing, explicit privacy boundaries.
5. High: fleet memory scope, history permissions/retention vs inference cache.
6. High: cached file access with IPFS master off (recommend independently accessible files allowed).
7. Medium: default device Home landing (recommend Desktop, opt-in SI).
8. Medium: pointer display naming (recommend intended filename + inspect raw).
9. Medium: persisted workspace metadata vs app-owned document data.
10. Lower: on-demand SI panels only after continuity works.

## 8. Release phases and acceptance
**v0 Web C:** shared surfaces and route equivalence, window management/dock, responsive compact, light/dark, startup preference, Finder pointer recovery, live reload containment, static fallback, Chat external recovery; no false fleet capability. Acceptance: SI/Desktop one action each; preserve tasks on switch; no silent unsaved loss; failed tip doesn't break shell; pointer survives resolution failure; iframe never strands user.

**v1 Android standalone:** one APK clevos, shared tip host, launcher shortcut, adaptive fullscreen task, lifecycle, Back, keyboard/insets, permitted document picker/native playback, touch accessibility, verify WebView auth/embedding and fallback. Acceptance: process recreation restores metadata where supported, no false local file access, root Back normal, SI/desktop always reachable.

**v2 HOME/TV:** opt-in system Home role only after the Profile D Shell transition gate is green ([`docs/PROFILE_D_ANDROID.md`](../../../../docs/PROFILE_D_ANDROID.md#shell-transition-gate-yes-verdict)). Requires a **native** installed-apps drawer (tip All-apps stub does not count), always-reachable All apps from dock/Desktop, Android Settings escape hatch, reversible Home with OEM launcher still installed, truthful Home-role reporting, recovery Home (All apps + Settings + retry if tip/WebView fails), correct package visibility, accurate consent copy, QuizGate Accessibility coexistence after install/Home trial, and a written daily-apps QA matrix on the target tablet (SM-X210). TV: leanback entry, D-pad focus/Back, OEM support checks. Acceptance: declined consent does not restrict standalone; role accurately reported; failure still provides essentials; every matrix app launches from the device drawer; all visible essential actions D-pad reachable on TV. **Until the gate is green, tablet Home yes-verdict = no.**


**Defer:** persistent side panels, local mesh history and inference, cross-device state sync, semantic file search, automated SI file actions, broad tip marketplace, Linux appliance onboarding, Windows shell replacement. Track time to SI, successful restoration and recovery without inspecting message contents.

## 9. Host contract and safeguards
Platform adapter → shared host → CleverScript chassis → embedded Chat/specialized native apps → shared service adapters. Proposed events: host activate/setAppearance/restoreContext/shareFileReference (future); Chat ready/contextChanged/requestExternalOpen/requestDesktop (optional). Validate origins and message schemas; no secrets, tokens, document contents or messages in generic workspace state. Capabilities reflect runtime reality. See implementation JSON and TypeScript. This kit's prototype is offline and simulated, not connected to the production Chat service, native editors, IPFS, Android or fleet.
