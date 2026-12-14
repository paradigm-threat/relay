# Music: future plans

Nothing here is built. The data model, MCP tools and Filter rules it depends on exist (see [`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md) and the `clevos-music-taste` README).

## Enable The Filter

A button labelled **Enable The Filter** in the music UI. Always the same caps. It sets `enabled: true` in the user's taste profile (`set_filter_profile`) and applies the chosen preset to the song list on screen, showing each song's reason on hover. Open design points:

- Where the button sits (player queue, shelf header, playlist page).
- A visible "Filter on" state with a one-tap off.
- Preset picker for condense / expand and inclusive / exclusive, plus a threshold control.
- Evaluate through `apply_filter` for presets. Evaluate inline rules on the device, never on the gateway by default.

## Follow flow

Following a user adds them to `filter_follows` so their likes feed The Filter.

- Find users from a playlist or review page, or by name.
- Per-user weight slider (0 mutes). Show how many songs a follow would add or remove before confirming.
- Followed users' likes and dislikes are public, since this repo is public. Say so in the UI.
- Needs accounts. Until then everyone is `house`, so following is only useful once a second user exists.

## YouTube Radio-like features

Expand mode is the base: a seed song or playlist plus the likes of followed users gives an endless queue.

- Radio from a song: seed with one ref, pull neighbors from audio features and followed users' pools.
- Skip and thumb-down feed back into the queue immediately (local), and reach the taste repo in the next hourly batch.
- "Because you liked" and "liked by people you follow" rows on the home shelf.
- Repeat-avoidance window and a cap on how many songs one followed user can contribute in a row.
- Offline-friendly: queue only refs that have a local, Bunny or mirror source.
