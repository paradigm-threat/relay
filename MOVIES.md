# Movies icon → fan-edits

The **Movies** tile on clevos-home opens the **fan-edits** (Flashback Repository) tip.

| Item | Value |
|------|--------|
| Tip checkout | `/home/ari/dev/fan-edits` |
| Catalog name | `fan-edits` |
| Production site | https://flashbackrepository.org/ |
| Client hook | `hooks/client/get.jsx` |

## Playback reality

- In-browser **TheaterPlayer** is often disabled in fan-edits (tab stability).
- Park hosts commonly inject **ExternalPlay** / VLC rather than an in-page theater.
- clevos does **not** rewrite the player in Phase 7 — the icon only **opens** the existing tip.

## Native components policy

Video / media are **native platform components** on web and mobile (and OS hosts). CleverScript tips only provide chrome, playlists, and SI panels — never a full CS video pipeline. See [`../../docs/NATIVE_COMPONENTS.md`](../../docs/NATIVE_COMPONENTS.md).

Update `apps.json` `href` for local fan-edits serving if you run that tip on a LAN URL.
