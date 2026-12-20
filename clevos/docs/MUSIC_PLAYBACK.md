# Music playback

**Status:** Contract locked. External YouTube Music handoff is specified here. Client wiring is the last phase.  
**Related:** [`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md) · [`SCHEDULER.md`](SCHEDULER.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md)

The playlist engine owns the queue and the handoff. Each OS supplies a local player and an external launch. CleverScript owns chrome, the queue description, and `play` / `stop` actions. It does not decode audio.

## Queue

A queue is an ordered list of catalog rows ([`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md)). Default construction keeps `availability` in `local`, `bunny`, or `mirror` (public mirror such as OC ReMix, tried in `mirror_urls` order). YouTube-only and missing rows are excluded unless the caller turns that filter off. The player default never includes them.

Mixed queue: local file, local file, YouTube id, Bunny URL. The engine plays the first two in the platform player, hands the third to the YouTube app, and after return plays the Bunny URL in the platform player.

`handoff_state` is a link row, not a media blob:

| Field | Meaning |
|-------|---------|
| `track_id` | Catalog id. |
| `queue_index` | Index in the current queue. |
| `started_at` | Wall time the external app was opened. Persisted so a killed process can still decide. |
| `duration_ms` | From the catalog row when known. |
| `mirrors` | `path`, `ipfs`, `youtube_id`, plus the current `mirrors.yaml` origins. |

## What `play` does

`ct-playlist` publishes `clevosActions.play` and `clevosActions.stop`. Parents, including `ct-schedule`, call those only through `invokeAction` ([`SCHEDULER.md`](SCHEDULER.md)). The schedule does not know the child is a playlist.

`play` is exclusive:

1. `invokeAction(other, "stop")` on every other playlist element.
2. Stop the media controller’s current session.
3. Start this item.

For a `https://music.youtube.com/playlist?list=ID` source, step 3 opens the YouTube Music app. It does not embed an iframe. On Android the package is `com.google.android.apps.youtube.music` when it is installed. Ubuntu uses the default handler for that URL. Android TV prefers YouTube Music, then the leanback YouTube app.

For a single YouTube video, step 3 opens the default YouTube app at `https://www.youtube.com/watch?v=ID`. Same rule: premium account lives in the installed app, not in an iframe. Android already has the handoff shape in `playExternal` / `AndroidRoom.openExternal`.

For a `path`, Bunny URL, or public mirror URL, step 3 uses the platform player (web audio/video element, Android Media3, Linux player). Natural end advances the queue. On the web, a track kept offline plays from its Cache Storage copy (`ct-music-cache-v1`) through a `blob:` URL, and everything else streams from the network ([`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md#web-library-sheet)).

A SomaFM-style station is an item in that same playlist. The entry is the station playlist (`.pls`) or the stream URL. A stream does not end. Optional `length` on the entry (`#EXTINF:-1 length="4h",Groove Salad`) or on the `ct-playlist` element is a wall-clock cap. When it elapses, the queue advances to the next item. No `length` means the station plays until skip, stop, or the next playlist.

Opening the next YouTube Music playlist replaces the previous one in that app. That is the auto-stop for back-to-back external items when `stop` is omitted on the schedule.

## Return

YouTube does not notify us when a video ends. The contract is a heuristic.

On resume, if elapsed time since `started_at` covers `duration_ms` (small slack), mark the item done and continue. If the user comes back early, stay on that item. If the process was killed, `started_at` is still on disk. A later session-listener can replace the heuristic. v1 does not depend on one.

A whole YouTube Music playlist is one handoff. When ClevOS is in front again, the queue resumes after that block.

## Callback shape

`play`, `stop`, playback ended, and external return all carry:

```json
{
  "track_id": "dQw4w9WgXcQ",
  "action": "play",
  "mirrors": {
    "path": "Backup/.../Example.mp3",
    "ipfs": "",
    "youtube_id": "dQw4w9WgXcQ",
    "http": "http://127.0.0.1:8091",
    "bunny": ""
  }
}
```

Resolution order is in [`MUSIC_LIBRARY.md`](MUSIC_LIBRARY.md). Clients do not invent a second URL table.
