# Scheduler

**Status:** One wall-clock component. OS clocks underneath. Client wiring is the last phase.  
**Related:** [`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md) · [`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`PROFILE_D_ANDROID.md`](PROFILE_D_ANDROID.md) · [`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md)

Apps in the shell get a single component, `ct-schedule`. It is the only wall-clock surface. `@relay/jobs.schedule` stays a cooperative yield for in-hook retries and does not register OS alarms. The Phase 16 curation daemon (C3b, `RELAY_SI_CURATION_SCHEDULER`) stays an internal worker for git history. It does not gain a Markdown tag or its own OS alarm list. A later pass moves its 02:00 fire onto this registrar.

The clock is the OS scheduler. CleverScript decides what the fire means.

### `@relay/schedule` (Rust helper)

Shared parse / hostname / registrar I/O lives in **`@relay/schedule`** (`relay-runtime`). The client hook [`hooks/client/schedule.jsx`](../tips/clevos-home/hooks/client/schedule.jsx) (`applyDaySchedule`, called from `get.jsx`) is the **final desider**: it loads `fleet/automation.json` and the schedule file named by this device's assignment, keeps OS clocks only for `mode=local` on this computer name, and calls `replace()`. A row without `path` uses `schedules.day.path`, which defaults to `hooks/client/schedules/day.md`. Optional per-block `hosts="a,b"` on `<ct-schedule>` further gates edges (also available as `filterForHost` / `replace(..., { hosts })`). `@relay/jobs.schedule` stays cooperative only and never registers alarms.

## Component

Dropped into Markdown. It wraps the thing it runs. The attribute names the action. The parent does not know it is a playlist.

```markdown
<ct-schedule at="10:00" action="play">
  <ct-playlist src="https://music.youtube.com/playlist?list=PLdYCrt6hIRKaZUFPKC7JHDRRH0FcALzPe" title="Casual"></ct-playlist>
</ct-schedule>
```

| Attribute | Meaning |
|-----------|---------|
| `at` | Local `HH:MM`, daily. |
| `action` | Child action to call. The day desk uses `play`. |
| `stop` | Optional local `HH:MM` that calls `stop` on the same children. Omitted or empty means this entry does not stop itself. |

On fire, the schedule calls `invokeAction(child, action)` on each element child. `invokeAction` is the only parent-to-child call. The child published `element.clevosActions[name]`. A missing action is a contained error.

`ct-playlist` `play` stops every other playlist first ([`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md)). That is how the next start cuts the previous one when `stop` is empty.

## Containment

Markdown today keeps children only for `ct-affirm` and force-closes every other `ct-*` tag (`ct-builtins.js`). Container tags are a set: `ct-affirm` and `ct-schedule`. Nested allowlisted tags stay real DOM children.

CleverScript JSX already nests children on normal elements. Park-native builders used to drop them: `tryBuildParkNative` returned the built element and did not append `v.Element.children`. After a builder returns, those children are appended the same way ordinary tags append children. Builder argument order stays `(props, invokeHandler, onAfterInvoke)`.

## OS clocks

One registrar. Implementations replace the entry list for a document. They do not stack a second timer.

### Android

`AlarmManager.setAlarmClock` is the system scheduler. It wakes the device for a wall-clock edge. The manifest declares:

- `SCHEDULE_EXACT_ALARM`
- `USE_EXACT_ALARM`
- `RECEIVE_BOOT_COMPLETED` (recompute the next edge)
- `WAKE_LOCK`
- `POST_NOTIFICATIONS`
- `FOREGROUND_SERVICE`
- `FOREGROUND_SERVICE_MEDIA_PLAYBACK`

Package visibility includes `com.google.android.apps.youtube.music`, `com.google.android.youtube`, and `com.google.android.youtube.tv`.

Before the first register, the shell requests exact-alarm access with `ACTION_REQUEST_SCHEDULE_EXACT_ALARM`. `USE_EXACT_ALARM` is the clock-role grant. Play review treats it as alarm-clock and calendar only, which matches a shell whose schedule is a visible day clock. Sideloaded and appliance builds hold it either way.

Battery-optimization exemption is not a scheduler permission and is not requested.

The receiver stores the next edge only. On fire it filters the block's `ct-playlist` children to native sources, applies `pick`, and hands the result to the music component (`chat.clevertree.components`, contract in `clevertree-components/android/PLAY_TARGET.md`): an explicit `PLAY` intent to its `MediaSessionService`, falling back to the `clevertree://component/ct-music?src=…&autoplay=1` activity deep link. The receiver does not open YouTube.

Catch-up: on boot and app start the slot whose edge is the most recent before now plays once (deduplicated per edge).

#### Fleet sync (Android)

The phone is a fleet schedule node like NobiServ. Its server id is a device-local pref (Settings → Fleet schedule, or `clevos://fleet?server=<id>`), defaulting to a slug of the device name.

- `MeshSyncService` (foreground, `dataSync`) is the Kotlin port of `scripts/nobiserv-hub/sync_fetch.py`. If the id is listed in `fleet/servers.json`, it connects with TLS to the hub Ergo and joins the `tip_sync` channels from `fleet/channels.json` (`#clevos-global`). It acts on `SYNC` / `MANIFEST` for the home tip only when the server-stamped `account` tag is the publish origin (`pub1`). Instead of `git fetch` it fetches `automation.json` and the assigned schedule file over HTTPS from `CLEVOS_BASE_URL`. Failures post `ERR repo= reason= node=` on the channel. It also re-syncs on start and on every reconnect.
- `ScheduleReconciler` is the port of `schedule_apply.py`: fingerprint = sha256(server, mode, path, day text, key-sorted automation). Same fingerprint is a no-op; a change writes `schedule_applied.json` / `active_plan.json` in app storage and calls `ScheduleClock.register` (replace). Unassigned (or a mode other than `local`) strips: alarm cancelled, plan cleared. Fetch or parse failures keep the last-good plan; network errors never strip.
- `DaySchedule` reads the applied plan, falling back to the bundled schedule file only when nothing was ever applied.

Shell flavor appliance: with `foreground_component = ct-music`, `ShellHomeActivity` (HOME) brings the player back about 1 s after every resume (boot, Home press, player closed or killed). If the player's service is not running, it relaunches through the deep link for the live slot. A long press on that brief screen keeps the normal ClevOS home for 10 minutes. No player installed → normal home.

If the exact-alarm grant is missing, the shell shows one permission gate and waits. It does not start a second clock. `setAndAllowWhileIdle` drifts under Doze. WorkManager and JobScheduler are deferrable and miss a 10:00 cut. A foreground-service timer runs only while the process lives and would be a second scheduler. Those APIs are not used.

### Linux

One systemd user timer, rewritten by the host bridge (`scripts/clevos-host-bridge.py`, `127.0.0.1:8765`) whenever the mounted schedules change. Several `OnCalendar=` lines, one unit. The timer starts the shell fire for that id. No cron. No `setInterval` as the source of truth.

### Windows

Task Scheduler, one `ClevOS` folder, daily triggers at the same local times. Profile W is an Edge/Chrome fullscreen shell ([`PROFILE_W_WINDOWS_SHELL.md`](PROFILE_W_WINDOWS_SHELL.md)), so the page cannot create tasks. The Windows install/tray helper (outside this repo, `Install-Clevos.ps1`) is the registrar and calls the same fire URL. There is no Windows client-hook template yet. `web-default` is what that shell loads.

### Browser with no host

The same `ct-schedule` elements evaluate while the document is mounted, through the host bridge when it exists. A bare tab has no OS alarm. That mode is the same component with an empty registrar, not a fallback poller shipped as the clock.

## Default desktop

`hooks/client/schedules/day.md` is the default desk, mounted by `web-default`, `android-device`, and `android-tv`. `stop` is left off. An assignment row may name a different file. `living-room` uses `hooks/client/schedules/living-room.md`: today's calendar movie stack at 15:00. `music-phone` keeps `day.md`. `host_priority` in the same automation file is `living-room`, then `music-phone`, then `oneplus-7t`.

Named playlists from the Dec 3 takeout (exact title, not Casual2 or the DKC casual lists), plus SomaFM alternates when `pick="random"`, plus a CDN library M3U per block:

| Local time | Pool |
|------------|------|
| 10:00 | Ambient library M3U **or** Ambient YT **or** SomaFM Deep Space One **or** Drone Zone |
| 13:00 | Casual library M3U **or** Casual YT **or** SomaFM all-channels M3U (starts on Groove Salad; next/prev changes station) |
| 19:00 | Ambient library M3U **or** Ambient YT **or** Deep Space One **or** Drone Zone |
| 23:00 | Sleep library M3U, Sleep YT |

Sleep (from 23:00) continues through the morning until Ambient at 10:00.

### Native-playable children

Native nodes (Android ClevOS, NobiServ broadcast) filter children to natively playable sources (CDN `.m3u`, `.pls`, stream URLs; never YouTube) **before** `pick`. Web/YouTube hosts keep their behavior. The CDN child is listed first so a web fire that plays every child still ends on the YouTube/SomaFM child.

`playlists/somafm.m3u` (same script) lists every SomaFM channel as a stream entry, Groove Salad first and then by listeners, unshuffled, so next/prev on a player walks the stations.

The library M3Us (`https://clevos-music.b-cdn.net/playlists/{sleep,ambient,casual}.m3u`) are built by `scripts/music/build-schedule-m3u.py` from the clevos-music catalog: `local` rows only, `#EXT-RANDOM`, and a trailing SomaFM stream (Drone Zone / Deep Space One / Groove Salad) so a slot is never silent while the library is thin. A slot listed in the script's `CROSSFADE` map also gets `#EXT-CROSSFADE:<seconds>`; the players crossfade its tracks by that much (nested playlists inherit it; `#EXT-CROSSFADE:0` turns it off), and each player's Fade button can instead crossfade every song by its own seconds. `logs/schedule-missing.tsv` lists YouTube-only rows still to mirror. Re-run with `--publish` after mirroring audio; clients need no change.

### Changing the schedule remotely

1. Edit the schedule file for that device (`day.md`, or the row's `path`) or a server's row in `hooks/client/fleet/automation.json` (`local`, a `path`, or remove the row to strip). Commit.
2. Publish the tip ([`CLEVOS_APP_PARK.md`](CLEVOS_APP_PARK.md) §1: forge push + pub1 fetch).
3. Announce on the tip_sync bus from pub1: `ssh root@pub1.relaygateway.net 'python3 - clevos-home main' < scripts/nobiserv-hub/announce_tip_sync.py`. The relay-gateway mesh only announces on its own `#relay`; this posts the same `SYNC` line on `#clevos-global` with pub1's account.

Fleet automation (`hooks/client/fleet/automation.json`) assigns each server `broadcast` (NobiServ RTP) or `local` (on-device play), and may name that server's schedule file. See [`NOBISERV_HUB.md`](NOBISERV_HUB.md). Devices apply the published tip. The copy on `clevos.app` is what they fetch.

A test fire uses the same host fire URL the OS alarm uses. It does not use a private timer. Casual’s `play` runs, Ambient receives `stop`, and YouTube Music opens `https://music.youtube.com/playlist?list=PLdYCrt6hIRKaZUFPKC7JHDRRH0FcALzPe`.
