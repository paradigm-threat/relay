# YTM Metadata Export

Chrome/Edge **Manifest V3** extension that exports rich **metadata** from YouTube Music (playlists, albums, artists, library). It does **not** download audio itself; the optional download queue delegates to a local helper (below).

Uses the same InnerTube `WEB_REMIX` browse API the site uses, with your signed-in session cookies.

## Install (unpacked)

1. Open `chrome://extensions` (or `edge://extensions`)
2. Enable **Developer mode**
3. **Load unpacked** → select this folder: `ytm-metadata-export`
4. Open [music.youtube.com](https://music.youtube.com) and **sign in**
5. Click the extension icon to open the side panel (it stays open while you browse)

## What you can export

### Export all my playlists
- Every playlist in **Library → Playlists** (full track lists, with continuations)
- Optional: **Liked Songs** (`LM`)
- Optional: library **albums** and **artists** lists
- Optional **deep-fetch**: browse every unique album/artist ID found on tracks (slower, richer)

### Export current page
Works on a playlist, album (`/browse/MPRE…`), or artist (`/channel/UC…`) page.

## Download queue (v1.2, optional)

The side panel's **Download queue** section hands public tracks to the local ClevOS helper
(`clevos/scripts/music/ytm-queue-helper.py`, systemd user unit `clevos-ytm-queue.service`,
listening on `127.0.0.1:5041`). The extension itself still never downloads audio; the helper
runs yt-dlp slowly (90–240 s apart, 120/day, backs off on "not a bot"/429/403) with cookies
pushed from this Chrome session every 6 h.

What gets downloaded, in which order, and how fast is controlled by the helper, not the
extension (`~/.config/clevos/ytm-queue.json`, or `ytm-queue-helper.py priority|set|pause|resume|status`),
so changing priorities never needs an extension reload. The helper seeds itself from the
catalog's YouTube-only tracks in the priority playlists (default: Thumbs, then Casual).

1. Paste the token from `~/.config/clevos/ytm-helper.env` (`YTM_HELPER_TOKEN=`) and click **Save**.
   This is the only required step: it pushes cookies now and every 6 h.
2. Optional: **Queue this page** (playlist/album/artist) or **Queue all my playlists** to add
   tracks outside the priority playlists (they download after the priority ones).
3. Your own uploads and tracks already playable in the ClevOS catalog are skipped.
   Badge shows queued count, `zz` while paused/backing off.

Files land in `/media/ari/HD/Music/YouTube/<artist>/<album>/` (not shared on Soulseek) and are
added to the catalog with `source: youtube`. See `clevos/docs/MUSIC_LIBRARY.md`.

## Output fields

**JSON** includes nested playlist/album/artist objects plus a flat `tracksFlat` array.

Per track (when available):

| Field | Source |
|---|---|
| `videoId`, `url` | InnerTube item / watch endpoint |
| `setVideoId` | Playlist item id |
| `title` | Track title |
| `artists[]` `{name,id}` | Artist browse links |
| `album` `{name,id}` | Album browse link |
| `year`, `plays` | Subtitle runs |
| `duration`, `durationSeconds` | Fixed column |
| `isExplicit`, `badges` | Badge renderers |
| `likeStatus` | Like button state |
| `videoType` | Menu payload hint |
| `thumbnails[]` | Image URLs |
| `isAvailable` | Grey-out policy |

Playlist/album headers add title, description, author, subtitle, thumbnails, canonical URL. Deep artist fetch adds description/top songs/album shelves when present.

**CSV** is one row per track (playlist title, artists, album ids, duration, urls, etc.).

## Notes

- You must be **signed in** for library playlists. The extension signs InnerTube calls with `SAPISIDHASH` from your session cookies.
- Reload the extension after updates (`chrome://extensions` → reload), then refresh the YTM tab.
- Large libraries + deep-fetch can take several minutes; leave the YTM tab open.
- Verified against a signed-in library: **119 playlists** listed; full **Biking** playlist export returned **354** tracks across 4 API pages.
- Metadata export for personal cataloging only — respect YouTube’s terms and copyright for any further use.
