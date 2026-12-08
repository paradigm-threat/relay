# Shared IA and renderer contract

```
                         verified native/host capabilities
                           |                  |
Desktop / Home <---- persistent Task strip ----> All apps
   |  |                  |     |                    |-- Workspace tips
   |  Weather            |     Notifications        `-- Device activities (capability gated)
   |                     |     |-- Console job
   |                     |     `-- Settings update
   |                     |
   +-- Console presentation -- shared Clevertree room UI -- Chat presentation
             |                    transcript / SI panel /          |
             |                    topics / composer                |
             v                                                     v
       local IRC #console                                     fleet IRC
       loopback Ergo                                          people / fleet SI
       OS SI bot -> local MCP                                 no host sysinfo
       local panel.md + sysinfo
```

Console is a session, not a window. Renderer owns placement, not protocol or room internals. `app` = launcher icon + task, `home-entry` = home affordance + app/task, `embedded` = real room on home plus expand affordance. An embedded view and expanded view share one logical Console task and transcript, draft, scroll position, SI panel and jobs. Never instantiate a second chatbot. Use existing topic rail as a collapsible selector on limited screens. Fresh session opens local SI panel by default; hidden state is a user preference. Fleet connection and identity remain separate. Local host widgets fail closed outside verified local context, including pure web without a local adapter. Never treat a browser's network/device hints as local OS readings. Weather is a separate location-scoped component, not sysinfo, permitted on home and in approved room Markdown; do not confuse city with host affinity.

## Component contracts
- Task registry: stable task ID, app ID, presentation, lifecycle (closed/open/hidden), focused, pin, last focus, restore route. One Console pin doubles as active/running task; pins survive close. A task is registered on successful mount; minimized stays in registry; close removes it. Desktop hides active tasks without destroying. Re-select restores; active selection focuses rather than closing. Overflow has labeled scroll or task list; never silently clip. External package launches are not tracked as running unless verified. On crash, keep recoverable state and offer reopen, not fabricated running status.
- App icon: Workspace uses existing light/dark SVG, label always visible, device icon from native activity metadata (sample initials only in prototype). No artificial brand logos. Missing activity: refresh or App info. Disabled: explain and link host App info; don't silently launch alternatives. Drawer inventory = loading / ready / incomplete / empty / no matches / query error; never replace Device list with Workspace on error. Separate tabs and scope.
- Room: connection label This computer / Fleet; status only from adapter (connecting, connected, interrupted, unavailable, unknown); no false Live badge. Same bubbles and composer; SI panel can hide/show; user draft survives placement, keyboard, Back and tasks. Local health only when authorized adapter verified; otherwise “Only on this computer” or “System information unavailable.” Consequential MCP requests need explicit confirmation, cancel and truthful outcome. Job states queued, working, finished, failed, canceled; nonblocking transcript + notification; never promise cancellation succeeded until acknowledged. Focus moves to composer only by deliberate action.
- Weather: icon + temperature + condition + city + high/low + update time; one action Forecast. Ready/stale/offline/no location/permission denied/provider error. Manual city first-class; permission optional; no inferred location, no automatic permission on launch. Label saved observation and its age, suppress data after configured expiration. Forecast view provides daily list, not a chart farm. Store only selected city and cached forecast as allowed; provider/license and refresh TTL TBD. No background polling assumption. Screen reader reads full units and condition. TV uses one focus stop for forecast; phone widget scales or hides secondary details at large text.
- Notification entry: labeled unread count; newest first; each row title, plain detail, time, unread marker, destination and dismiss; empty “You’re all caught up.” Dismiss does not cancel job. Failed navigation offers retry. No Android shade imitation; host `clevos-tray` separate. Dedupe by event ID.
- Recovery: independent bundled shell with All apps, Settings, Retry; gate/protection respected. Web last-good hook must be validated and bundled fallback always reachable. Chat iframe failure is scoped to Chat: “Chat couldn’t open here.” Open in browser (explicit action; retain workspace). Retry bounded, preserve recoverable user data.
- A11y: contrast WCAG AA target 4.5:1 normal text, 3:1 large text and nontext indicators; validate real rendered state; never rely on color alone. 56dp touch defaults, 64dp task targets, TV 64dp/4dp focus. Text scaling/reflow; no hover-only commands; accessible names, current/selected states, live regions for job outcomes without chatter; dialog initial focus, trap, return; logical keyboard order. Reduced motion no parallax or forced transitions. Solid text backing, not wallpaper transparency.

## Flows
1. Home → Notepad → type → Minimize → task remains labeled Minimized → select → same document and cursor → close (confirm unsaved changes if required).
2. Console entry → same session, SI open → check health → job working → Home / other task → notification finished → Console job anchor; retain draft and topic.
3. Chat → fleet room → local widget request → only-on-this-computer placeholder → Console via pin, never cross-host readings.
4. Drawer → search or browse → select activity → host verifies launch → return restores opener/focus; missing/disabled → refresh / App info.
5. Renderer failure → native or bundled recovery → All apps/Settings work independently → retry → restored or stays safe.
6. Weather → choose city or consent → forecast → Back returns focus; offline → saved observation/time or unavailable; retry.

## Delivery order
P0 shared contracts, native safety/drawer, task persistence, Console placement and local adapter; P1 remote and touch room behavior, notification routing, weather provider; P2 validated Android role eligibility and OEM testing; P3 optional desktop host overlays, wallpaper widget customization and supported tablet windowing. HOME and LEANBACK_HOME stay off until all applicable twelve goals and target TV evidence pass.

## Ranked open decisions
1. Critical: verified local IRC/MCP bridge and protection signals; no fabricated capabilities.
2. Critical: native device activity query completeness, Android role and TV launcher compatibility; prove on targets.
3. High: Console embedded placement default on wide web, user override and session preservation; confirm panel collapse preference persistence.
4. High: weather provider, privacy model, cache lifetime and units; choose manually entered city default.
5. Medium: tablet window support only where actual host provides it; home pages/pin customization scope after basic drawer.
