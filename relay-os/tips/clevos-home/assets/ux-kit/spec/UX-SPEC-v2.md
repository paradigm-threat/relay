# clevos · UX kit evolution 2.0

Design handoff · proposed, not a live runtime audit. Brand: clevos / Clevertree Operating System. SI means system intelligence. The prior kit's slate/sky palette, mark, Horizon wallpaper, app icon language, responsive profiles, Finder/Notepad/Settings and app-owned recovery stay intact. This revision supersedes its Chat-first navigation and dock contracts; the original Profile D release gates remain unverified and unchanged. The source archive is named v2 but its core UX-SPEC and tokens are v1; the existing Profile D extension is retained as reference.

## 1. IA — Console is the primary SI entry

```mermaid
flowchart TD
  D[Desktop: apps only] <--> T[Persistent taskbar: Console / Desktop / All apps / running tasks / Notifications]
  T <--> C[Console · This computer]
  D --> F[Chat · Fleet]
  T <--> F
  T <--> N[Notifications]
  N --> C
  N --> S[Settings]
  C --> R[Shared Clevertree Chat room UI: SI panel / transcript / composer]
  F --> R
  R -->|Console context| L[Private local IRC · loopback Ergo]
  R -->|Chat context| M[Fleet IRC · LAN / public mesh]
  L <--> B[This computer SI bot]
  B <--> P[Local MCP tools · user and SI]
  P --> H[Local OS variables / host actions / panel.md]
  M <--> G[People and fleet SI]
```

The two room instances share the same UI implementation, not the same transcript, channel, draft, renderer authority or connection. Never switch a local room into a fleet room in place; open/focus the other app. The Console connection badge is “This computer”; Chat is “Fleet.” Local IRC is private to the host, not merely a channel name. No terminal-only app, compositor, extra chat stack or hardware telemetry across the fleet. The shell mounts existing room UI, supplies connection context and retains app tasks; it does not own bubbles, composer, accounts or room internals. 100% SI is the product north star, not a claim of current service availability.

Navigation: Console always pinned and first; Desktop shows home without destroying tasks; All apps opens searchable drawer; Chat launches from home/drawer and appears in taskbar when loaded. Default proposed ordinary first launch: Desktop with prominent Console tile, then open Console; Settings offers Console or Desktop or last workspace. Existing explicit routes win. Console first-run always shows SI panel; future reopen preference is per room. At compact width, same room stacks panel above conversation, never a second app. Panel scrolls with content or collapses; composer remains reachable above taskbar and keyboard. Expanded room split only when room content >= 960px; at 200% zoom reflow to one column.

## 2. Taskbar — open, minimize, restore

Single bottom strip, fixed in shell work area; 80px desktop, 88px compact, plus OS safe inset. 64px minimum task targets, 56px other actions. Left pins Console / Desktop / All apps; middle running tasks; right Notifications. A running pinned Console changes state in place, never duplicates. Every loaded shell app has a task record until explicitly closed. On narrow screens running entries scroll horizontally in an independently labeled region, with a visible “Open apps (n)” disclosure listing all tasks; pins and bell stay reachable. At 320px or large text, two rows within the same strip (pins + bell then running region), height grows rather than shrinking targets. Do not pretend native external app intents remain running unless lifecycle evidence is available.

| State | Visual | Activation |
|---|---|---|
| Pinned, not open | icon + name + pin label/icon | open app |
| Focused | accent border, strong bottom rule, “Active” | keep focused (no accidental hide) |
| Running visible, unfocused | neutral surface + “Open” | raise/focus |
| Minimized or Desktop-hidden | outlined marker + “Minimized” or “Hidden” | restore and focus |
| Closed | remove unpinned entry; pin remains | opens new task |

Notepad path: Desktop > Notepad > type a note > Minimize (not Close) > Desktop or previous visible task; Notepad remains with “Minimized” > click task entry > same note and bounds > close asks app to Save / Discard / Cancel if dirty. Desktop hides presentations without changing each task's prior bounds or closing any. Other open apps remain discoverable; focus is unique. Restore does not relaunch unless process is lost; in that case say “Reopening Notepad” and restore only recoverable state. No guarantee of unsaved content after process death. Context menu optional: Restore, Minimize, Close; all actions available without right click. Taskbar button labels include app and state; announcement on minimize/restore; focus returns to task entry on minimize and to title/content on restore. Keyboard Tab and Enter/Space; Esc closes overlays; no hover-only controls. Multiple instances if supported appear separately with distinct document titles; grouping later.

## 3. First-run Console and jobs

Fresh install reads bundled default `panel.md` (see file). The live file is local and writable only via authorized local MCP; exact widget placeholder syntax is proposed and must map to existing room renderer allowlist. Expanded view: SI panel (280–400px) + topic rail (chat-list of [[t:N]] slices on one IRC channel) + transcript/composer. Topic rail is required product chrome (not a widget sidebar). Room header identifies local context even when panel hidden. Panel has “Hide SI panel” and the same header exposes “Show SI panel” afterward. Hide retains content and drafts. Panel file changes update in place, preserve scroll/focus, announce meaningful changes only. If missing or malformed use bundled read-only welcome and display a recovery action. No remote widget loading, arbitrary scripts, HTML or local file URLs. 

User types plain language or CLI-style text (e.g., `uptime`). SI classifies intent and returns a message or a job chip. Queued → Working → Waiting for your approval (if consequential) → Finished / Failed / Cancelled / Interrupted. Composer never locks for a job; correlation ID associates replies, cards and notices. Approval states show action, scope, consequence and explicit Approve / Cancel; approval binds tool + arguments + host + expiry and is enforced server-side, not by chat text. Read-only tools may run under current authorization; both human and bot use the same MCP policy. No shell bypass or fleet tool invocation of local MCP. Cancellation only shown if supported; reconnect reconciles jobs instead of duplicating them. Unknown outcome says “Check whether this finished before trying again.”

Connection states: Connecting to this computer / Connected to this computer / Cannot connect to this computer / Reconnecting. Offline Internet alone does not prove local IRC unavailable or SI processing available. No local transport on a device: clear “Console is not available on this device yet” + Settings / Retry, never silently fall back to fleet. No automatic re-send on failure. Fleet Chat inherits the existing room UI, badge and connection states, and has no local widgets or host-action affordances. Local context does not imply Internet-free SI inference; disclose actual processing capability separately if known.

## 4. Notifications and tray

Bell opens an anchored panel on desktop, a full-width sheet above taskbar on compact. Header Notifications and Close; unread count is a number plus accessible label. Rows: icon + title + plain description + time + “New” if unread + explicit destination button + Dismiss. Opening panel does not mark all read. Opening a row or Mark as read changes read state; dismiss removes from list, optionally undo via polite status. Empty: “You're all caught up.” No alerts for every transient job update; completion, actionable failure, update available. Deduplicate by stable event ID. Deep-link to exact Console job or Settings section; if gone, show safe destination and “This item is no longer available.” No focus stealing, forced modal, or auto-open. Critical confirmation stays in Console; notification may point there but cannot approve. New notices polite, critical current-context errors assertive only when necessary. Time localized, absolute date accessible. Keep unread until explicit read/dismiss; proposed local retention 30 days for read notices, no auto-delete unread in MVP. No cross-bus content in notice payload without consent.

In-shell status: connection state belongs to room header; Settings owns service details and updates; top chrome only brand and optional clock. Native `clevos-tray` belongs to host OS and may surface update alerts independently; same update event ID where integration exists, no invented Android shade. In-shell dismissal does not imply OS tray dismissal; if parity bridge unavailable both remain independent. Native alert opens authorized Settings route, not an automatic install. Android notifications remain OS-owned and Profile D recovery/QuizGate boundaries remain intact.

## 5. Local system info

Each metric has icon/compact chip/card variants; icon-only requires accessible name and is not the default. Default panel summary plus CPU, memory, disk; “Show more system details” opens local expanded health view in the same room. Gallery includes load, battery and network. Values always labeled with unit and sampling time; no invented health thresholds. CPU usage %, load 1/5/15 minute averages with core count if supplied, memory used/total, disk available/total for named local volume, battery % and charging, network connection state (not assumed Internet reachability). Loading “Checking…”, stale “Last checked [time]” plus cached local value, unsupported “Not available on this device”, error “Couldn't read this information” + Retry. Off-host is checked before reading data/cache: “Only on this computer” with no value, timestamp, cached value or retry that accesses peer. Never fetch peer stats, forward metric payloads, include values in fleet transcript or sync panel.md to fleet. Markdown widgets allowlisted by trusted renderer, not by message author. Local context derives from verified host binding and room transport; fail closed if unknown. No hardware widgets on desktop wallpaper in v2. Sample data in mockups is explicitly illustrative.

## 6. Screen inventory / annotations

| ID | Screen | Brief and behavior | Responsive |
|---|---|---|---|
| A | Desktop | existing Horizon wallpaper, clevos mark, primary Console tile with “Talk to this computer”; other large labeled tiles; no stats | 2 columns compact, 3–5 wide |
| B1–B4 | Taskbar | Notepad open, minimized, multiple apps, restore; stable task entries and distinct labels | running disclosure at compact, fixed strip |
| C1–C4 | Notifications | populated (update, finished, error), empty, read and dismiss, deep links | anchored panel / sheet |
| D | Console | same room UI; local badge, SI panel open, transcript, job chips, composer | stack/collapse panel; composer reachable |
| E | Chat | same room UI with Fleet badge, people and fleet SI; panel contains room welcome only | same breakpoints |
| F | Status/tray | shell connection/notification vs host tray diagram, Settings update route | no second native shade |
| G | Widget gallery | six local metrics in icon/chip/card variants and all unavailable states | wrapping cards |
| H | Fresh Console | exact panel.md outline, topic rail (general + OS topics), no fake conversation | same room; accessible panel + topic switch |

Every mockup supports dark/light. The browser prototype has a scenario selector outside the shell for inspection; not a product control. Supporting apps are illustrative placeholders, not redesigned internals.

## 7. Accessibility and token delta

Preserve v1 colors except new strong functional border token (light #64748B, dark #8293AA). v1 body 16 → 20px, small 14 → 18, xs 12 → 16, heading 24 → 28, hero 48 → 40 for less vertical dominance. System stack and mono unchanged. Line height 1.5 body / 1.25 headings. Dock 64 → taskbar 80 (compact 88); touch 48 → 56, task targets 64; status 48 → 56; icon 24 → 28, tile 40 → 48. SI panel 320/360/440; 3px focus ring + 3px offset. Preserve radii, spacing and elevation; reduce motion 180 → 140ms and honor reduced motion. Use solid surfaces behind text and controls, not wallpaper transparency. 4.5:1 minimum normal text, 3:1 meaningful graphics and control boundaries; aim 7:1 primary body text. Support browser zoom 200%, text scale, forced colors, keyboard, screen reader, D-pad and touch; no clipped labels or keyboard-obscured composer. Test mounted room composer focus and native insets; the mockup alone cannot establish accessibility compliance.

## 8. Phased MVP

1. Visual kit now: preserve brand, adopt taskbar, two clearly labeled rooms, first-run panel, notices, widget state gallery and copy. Validate with older/low-vision users: find Console, minimize/restore Notepad, open completion notice, distinguish fleet from local. Target unassisted completion, no lost tasks or accidental close.
2. Shell MVP: task registry and keyboard focus, room adapter and lifecycle, notification list/deep links, accessibility tests. Keep Profile D HOME/TV gate blocked pending existing validation.
3. Local runtime MVP: package and configure loopback Ergo, authenticated private channel, local bot and MCP permissions, local Markdown renderer/allowlist, reconnection/job reconciliation and real metrics. Do not label connected or local until verified. Native tray event bridge optional after in-shell behavior.
4. Later: opt-in wallpaper/app embeds (never default), more widgets, grouping, tray parity and optional remote fleet work not involving host-affinity violations.

## 9. Remaining product judgments

- Default startup Desktop with prominent Console versus opening Console immediately after install; recommended Desktop for recognition, test with target users. Console remains first pin either way.
- Panel reopen preference after first use: recommend remember visibility per local room; first fresh open always expanded.
- Notification retention and read/dismiss cross-device behavior: recommend local-only 30-day read retention, no sync until explicit policy.
- Whether compact running-app disclosure is always visible or only under overflow: recommend always visible when tasks exist; test large text.

No unresolved architectural alternatives: shared room UI, local Ergo vs fleet IRC, MCP-only host actions, strict local affinity, no wallpaper stats, no compositor and native tray separation are locked.
