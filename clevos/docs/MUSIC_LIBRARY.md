# Music library

**Status:** Contract locked. Catalog is a thin Relay repo. Audio stays off git.  
**Related:** [`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md) · [`SCHEDULER.md`](SCHEDULER.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`IPFS.md`](IPFS.md) · gateway [`QUERY_CLEVERSCRIPT.md`](../../relay-gateway/docs/QUERY_CLEVERSCRIPT.md) · [`RELAY_IPFS.md`](../../relay-gateway/docs/RELAY_IPFS.md) · [`MIGRATION_THIN_REPOS.md`](../../relay-gateway/docs/MIGRATION_THIN_REPOS.md)

The personal library used by Clever Tree products (ClevOS and the same tip on web). Seeded from the shared YouTube Music merge (`ytm-metadata-export/library/merged`, accounts **ari** + **robobrow**) plus albums already on this machine. Filter with `account_labels` (`ari` | `robobrow`). Search includes songs that have no file. Player queues hide those unless the filter is turned off.

## Source of truth

The personal library catalog is the git repo **`clevos-music`** at `/home/ari/dev/relay/clevos-music` (SSD). OverClocked ReMix metadata is a second thin tip **`clevos-ocremix`** at `/home/ari/dev/relay/clevos-ocremix`. Video game rendered / original soundtrack metadata is a third tip **`clevos-vgm`** at `/home/ari/dev/relay/clevos-vgm`. Original chip dumps are a fourth tip **`clevos-chip`** at `/home/ari/dev/relay/clevos-chip`. All are text only. Mesh nodes mirror those repos as bare clones. They do not mirror the audio. Published `browse.jsonl` on Bunny is the merge of these tips (see OC ReMix, VGM, and chip dumps below).

On commit, the Relay gateway reads `data/**/meta.yaml` and `search.yaml` and rebuilds SQLite (`RELAY_SEARCH_DB` or `{repo}/.relay_search.db`). QUERY and MCP only read that store. CleverScript does not open SQLite:

```js
import { search } from '@relay/search/sqlite'
```

Object filters match only keys listed in `search.yaml` `filterFields`. Any other key returns no rows. Fields that callbacks need, and that are not filters, still travel on the document.

Audio bytes live on the HDD. The reviewed library root is `/media/ari/HD/Music/library`. The rest is in `~/Music` (`/media/ari/HD/Music`). `meta.yaml` `path` is relative to whichever root `mirrors.yaml` `http` is serving. Nothing in this repo, and nothing in `clevos-music`, stores the bytes.

Catalog tier is **`hosted`** with `allow_binary_files: false`, `fleet_pin_ipfs: false`, `max_ipfs_bytes: 0`. The hosted profile’s 512-file cap is overridden on this record: one `meta.yaml` per track is the indexer layout, and the library is thousands of tracks. `max_repo_bytes` stays a text-only budget. Fleet Kubo does not pin the library. `GET /ipfs/{cid}` on the gateway is capped (100 MB) and is not how songs are fetched.

## Record

One file per track: `data/<track_id>/meta.yaml`.

Stable `track_id` is the YouTube video id when one is known, otherwise the sha256 of the file. A track may carry both (`youtube_id` plus `content_sha256`).

```yaml
title: Example
artist: Someone
album: Somewhere
duration_ms: 212000
content_kind: track
availability: local
shelf: matched
source: takeout
path: Music/Library/.../Example.mp3
content_sha256: ""
ipfs: ""
youtube_id: ""
playlists: Casual
```

| Field | Role |
|-------|------|
| `title`, `artist`, `album` | Identity. FTS. |
| `duration_ms` | Match key with the normalized title. |
| `content_kind` | `track` (songs) or `video` (takeout `videos/`, not mixed into the song shelf). |
| `availability` | `local` (file on disk), `bunny` (uploaded), `mirror` (public mirror hosts plus our own Linode and Bunny copies), `youtube` (video id, no file), `missing` (id known, no file, no playable URL). |
| `shelf` | Review bucket. Not a genre. |
| `source` | `takeout`, `music`, `playlist`, or `ocremix`. |
| `path` | Relative to the HTTP mirror root, or to each `origin` mirror when `availability` is `mirror`. Empty when there is no file. |
| `origin` | Only with `availability: mirror`. Names a list in `mirrors.yaml` (e.g. `ocremix`). |
| `content_sha256` | Dedup key for upload. |
| `ipfs` | CID once local Kubo has added the file. Empty until then. |
| `youtube_id` | Set for library songs and playlist-only rows. |
| `ocr_id` | OverClocked ReMix id (`OCR02011`) when the YouTube upload is an OC ReMix. Also set on `local`/`bunny` rows, which keep their own bytes. |
| `playlists` | Playlist titles (`\|`-separated) so FTS can find them. |
| `account_labels` | `ari` and/or `robobrow` (`\|`-separated). Filter the shared YTM merge. |

`search.yaml`:

- `ftsFields`: `title`, `artist`, `album`, `playlists`, `account_labels`
- `filterFields`: `content_kind`, `availability`, `artist`, `album`, `path`, `youtube_id`, `shelf`, `source`, `origin`, `ocr_id`, `account_labels`
- `sortFields`: `path`, `title`, `artist`

Default player filter is available only: `availability` `$in` `["local", "bunny", "mirror"]`. Search UI can drop that filter. Queues never do, unless the caller asks.

## Mirrors

Origins are named once, in `mirrors.yaml`, so a host change does not rewrite every track:

```yaml
http: http://127.0.0.1:8091
bunny: "https://clevos-music.b-cdn.net"
ipfs_root: ""
ocremix:
  - https://iterations.org
  - https://clevos-game-music.us-iad-18.linodeobjects.com
  - https://clevos-music.b-cdn.net
  - https://ocr.blueblue.fr
  - https://ocrmirror.org
```

| Key | Meaning |
|-----|---------|
| `http` | File mirror. Local test is a static server on `127.0.0.1:8091` rooted at `/media/ari/HD` so `path` resolves. Port 8090 is the clevos web preview on this machine. This stands in for Bunny. |
| `bunny` | Private pull-zone origin. Empty until upload. Never `flashback-std` / `flashbackrepository.b-cdn.net`. |
| `ocremix` (list) | Hosts that serve OC ReMix files by path, in the order to try them: the public mirror that is the first choice, our Linode copy, our Bunny copy, then the other public mirrors. A key holding a list is a mirror `origin`; rows point at it with `origin: ocremix` and `path: files/music/remixes/<File>.mp3`. |
| `vgmix_play`, `vgmix` (in `clevos-vgmix`) | The `vgmix` list holds the hosts in the order players try them. Our Linode and Bunny copies serve `path`; the entry equal to `vgmix_play` is the VGMix Archive link, filled with the row's `play_id`. If the list leaves that link out, it comes first. Moving one line changes the first host. |
| `linode` (in `clevos-vgm`) | Second host for the library files listed in `catalog/linode-paths.txt` (songs rendered from SPC files). |
| `ipfs_root` | Directory CID from `ipfs add -r` of the seeded folder on local Kubo (`~/.ipfs` → `/media/ari/HD/ipfs-kubo`). |

A callback resolves a row in this order:

1. `youtube_id` set and the action is an external playlist or video handoff → YouTube Music / YouTube app ([`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md)).
2. `availability: mirror` → each host in `mirrors.yaml[origin]` + `"/" + path` (percent-encoded), in order. The first that answers with audio wins; the next is the fallback.
3. `path` set and `http` or `bunny` set → `origin + "/" + path`. Prefer `http` while it is the localhost test. Prefer `bunny` only when the client is told to.
4. `ipfs` set → local Kubo gateway for that CID. Not the fleet cache.
5. Otherwise the row is not playable.

Every OS and app callback carries `track_id` plus the mirror fields from the QUERY row (`path`, `ipfs`, `youtube_id`, and the current `mirrors.yaml` origins). Schedule fire, `play`, `stop`, playback ended, external-player return, upload finished, and pin finished all use that shape. The APK, the web shell, and the Linux host do not keep a private copy of the URL.

`catalog/browse.jsonl` (from `build-browse-index.py`) resolves this ahead of time: every playable row gets `url`, and mirror rows also get `origin` and `mirror_urls`. The NobiServ DLNA server (`clevos-dms`) builds its index from that file and streams mirror rows through itself with Range pass-through, failing over down `mirror_urls`.

### Our copies on Linode and Bunny

| Collection | Linode bucket | Bunny | Path |
|---|---|---|---|
| OC ReMix | `clevos-game-music` | `clevos-music` | `files/music/remixes/` |
| Chip packs | `clevos-game-music` | `clevos-music` | `files/music/chiptunes/archives/` |
| Songs rendered from SPC | `clevos-game-music` | `clevos-music` | `Music/Library/` |
| VGMix | `clevos-vgmix` | `clevos-music` | `vgmix1/`, `vgmix2x/` |

A link is `https://<bucket>.us-iad-18.linodeobjects.com/`, then `path` with each part URL-encoded. `scripts/music/upload-mirrors.py <collection> linode` copies new or changed files and never deletes; add `--check` to compare names, sizes and checksums without uploading. Bunny still holds the earlier copies of OC ReMix, VGMix and chip packs, and players use those as a later backup.

Players try the row's own link, then its `mirror_urls`, then any other host known to hold the same path (`mirrors.rs` in `ct-music-core`). An M3U entry lists extra addresses in `#EXT-CT-MIRROR:<url>` lines above its link; other players skip those lines. When a host is added or renamed, change `mirrors.yaml` and `mirrors.rs` together.

### OC ReMix

OCR metadata lives in its own thin tip **`clevos-ocremix`** (`/home/ari/dev/relay/clevos-ocremix`), not in `clevos-music`, so ~5k remix rows do not flood the main catalog git history. Audio still never goes in git.

`clevos/scripts/music/ocremix-link.py` (and `ocremix-download.py`) default to `clevos-ocremix` once that repo has `data/*/meta.yaml`; override with `--repo` or `CLEVOS_OCREMIX_REPO`. Linking YouTube OCR uploads (playlist "OCRemixes (All)" by default) reads the OCR number from the oEmbed title, fetches `https://ocremix.org/remix/OCRnnnnn` politely (cached under `~/.local/share/clevos/music/ocremix/`), range-probes the mirrors, and writes `availability: mirror`, `origin: ocremix`, `path`, `ocr_id`. `--dry-run`, `--limit N`, and `report.md` cover review.

A full local copy is kept too: `ocremix-download.py` saves every linked file to `/media/ari/HD/OCRemix/<File>.mp3` (outside `~/Music`, so ingest never turns them into `local` rows), and `sync-music-to-nas.sh ocremix` copies it to `Public/OCRemix` on NobiServ. The browse/NAS index gives each OC ReMix row `local_path: OCRemix/<File>.mp3`; `clevos-dms` serves that file when present and falls back to the mirrors. The catalog row stays `availability: mirror`. OC ReMix files are never uploaded to Bunny: `upload-bunny.py` skips any row with `availability: mirror`, an `origin`, or an `ocr_id`.

`--all-site` fills "OCRemixes (All)" from the whole ocremix.org catalog (OCR00001 up to the newest number on `/remixes/`). An OCR number no row carries as `ocr_id` is linked onto `data/<jukebox youtube id>/` when that row exists, otherwise created as `data/<youtube id>/` or `data/ocr-OCRnnnnn/` (`source: ocremix`, `availability: mirror`). Every mirror row with an `ocr_id` gains the playlist. Removed (404) remixes and remixes with no live mirror are skipped and listed in `report-all-site.md`. `--cached-only` never fetches.

**Featured lists.** `build-library-playlists.py ocremix --site-meta --publish` writes one M3U per game, genre, system, mood, instrument, year and artist in the repo's `hooks/client/playlists/`, plus a top-level list of each kind (`featured.m3u` is the per-game one), and uploads them to `playlists/ocremix/`. Each top-level list must reach every song or the build fails. The same script covers `vgmix` (by game, tier, site, year and artist). VGMix Archive does not serve the archive's file paths, so those links come from `vgmix_play:` in its `mirrors.yaml` plus the row's `play_id`; `build-browse-index.py` uses the same pattern, and a row without a `play_id` gets no link. Players use that link as the song's identity whichever host is first, so ratings and saved queues survive a change of host; it must stay in every playlist entry. The archive sends no CORS headers, so a song that falls back to it plays in the web player without the visualizer, loudness levelling, crossfade or offline copies. Analysis and other bulk work must read the local copy. The rows in Featured come from `clevos-music/featured.yaml`.

**Featured radio on NobiServ.** `sync-music-to-nas.sh vgmix` copies the VGMix archive to `Public/Music/VGMixArchive` with a rate limit and no index refresh. `build-featured-radio.py` then fills the `ocremix` and `vgmix` lists of the Relay featured radio (`relay-gateway/edge/tools/featured-radio.py`) with every song whose NAS copy is complete, keeping the songs already in the rotation. The worker shuffles all lists as one, with no time slots. `nobiserv-hub/featured_radio.sh` runs it on the NAS, on loopback unless `CLEVOS_FEATURED_RADIO_BIND` is set; the stream opens only while `featured-radio/on-air` exists. LANcast lists stop at 512 songs, so this rotation cannot be a LANcast list.

**Publish merge.** `merge-browse.py` builds browse for main, OCR, VGM, and chip tips and writes one combined `clevos-music/catalog/browse.jsonl` (+ facet union in `playlists.json`) for Bunny. Main wins on id clash. The YTM download queue and the NAS DMS index both publish that merged catalog, so TVs see every playlist. Schedule M3Us already mix absolute OCR mirror URLs with Bunny library URLs, so playlist cross-linking does not need a second catalog URL in the players. Analysis of OCR uses `analyze-audio.py --include-mirror` (reads `/media/ari/HD/OCRemix` when present) and writes `catalog/audio-features-ocremix.jsonl` (moved to `clevos-ocremix/catalog/audio-features.jsonl` at cutover).

### Video game rendered / VGM

Original / rendered game soundtrack metadata lives in **`clevos-vgm`**, not in `clevos-music`, so VGM playlist stubs and the local SPC rip corpus do not flood the main tip. This is **not** OC ReMix and **not** fan remix playlists (`VG Remixes` stays elsewhere). Rip albums use the game title, and a single composer credit when that credit is solid. They stay separate from commercial soundtrack albums.

Audio model matches main: `local` / `bunny` / `youtube` under `/media/ari/HD/Music/...`. Rows upload to the shared Bunny zone `https://clevos-music.b-cdn.net` (same as `clevos-music`). Cutover: `clevos/scripts/music/move-vgm-catalog.py` (playlists `VGM`, `Katie VGM`, `vgm+`, or a local SPC / rendered rip). Permanent refs are `clevos-vgm:<id>`. YTM downloads whose playlists are VGM-scoped write `meta.yaml` into `clevos-vgm`.

### Chip dumps

Original game-music dumps live in **`clevos-chip`**. Rows are `availability: mirror` with `origin: ocremix` and a path under `files/music/chiptunes/archives/`. Hosts are listed once in that repo’s `mirrors.yaml`. Pack checks live in `catalog/packs.jsonl`. Browse URLs append `#track=N` so a playlist row plays one song from the dump. Each song is on `Chiptunes`, its platform (`NES`, `SNES`, `Sega Genesis`, and the rest), its game, and its dump format. A game that exists on more than one platform, or whose title is already a playlist in another catalog, uses `Game (Platform)`. The packs are also on Linode and Bunny (see [Our copies](#our-copies-on-linode-and-bunny)); a local copy is in `/media/ari/HD/ChiptuneArchives`. Formats the current decoder cannot play stay in the pack index only.

Quiet chip songs are also on `All Ambient`, and on their platform's own list (`SNES Ambient`, `NES Ambient`, `Game Boy Ambient` and so on) when it has at least 10 of them. The library's own `Ambient` never includes chip songs. A song has to pass the measured ambient fit and then `soft_ambient()` in `scripts/music/audio_features.py`, which leaves out rapid notes, prominent drums, and battle or boss words in the song title, not in the game name. Exceptions by song id live in that repo's `catalog/ambient-overrides.json`. Commodore 64 songs are measured too, and join the lists once the players can play them.

**Ambient flags for game music.** `scripts/music/game_ambient/` measures chip songs, OC ReMix and VGMix from the local copies, and writes no audio and no file tags. Run `build.sh` once, then `scan.py chip ocremix ocrpace vgmix` (stop and restart any time), then `publish.py <collection> <repo checkout>`, which writes the flags and `catalog/analysis-coverage.json`. After that `build-catalog.py --playlists-only` updates the chip lists, and `build-library-playlists.py` writes one `ambient.m3u` each for OC ReMix and VGMix, never mixed with the chip lists.

### YouTube videos

Video playlists live in two thin repos, not in the music catalogs. **`alena-videos`** (`/home/ari/dev/relay/alena-videos`, private on GitLab, no GitHub copy, published to Fleet where anyone can read the catalog) holds the playlists starting with `Toddler` or `Baby` plus `Alena Flower Girl`. **`youtube-videos`** (`/home/ari/dev/relay/youtube-videos`, local only) holds the others. `split-alena-videos.py` did the split and can be repeated. A row moves there when YouTube's category is known and is not `Music`, or when it is already a takeout video. Category `Music` stays in the music repos, including fan game-soundtrack uploads. Files are under `/media/ari/HD/Videos/Youtube` (playlist downloads, mirrored on the NAS at `Public/Videos/Youtube`) and `/media/ari/HD/Videos/Takeout`. The music download queue skips a video whose category is not `Music`, and skips a track whose playlists are all video playlists. This catalog is not merged into `browse.jsonl`. Video-game songs are skipped too: those come from public soundtrack sources or local renders, and the queue does not download them from YouTube.

**Video downloads.** `clevos/scripts/music/yt-video-queue.py` (systemd user unit `clevos-yt-video.service`) downloads every video on the video playlists: Toddler first, then Baby and Alena Flower Girl, then the rest. It is separate from the music queue below and shares only its cookies and failure rules.

| Command | Does |
|---------|------|
| `seed` | Adds videos from the catalogs. Safe to repeat after new playlists are imported. |
| `status`, `report` | Summary; per-playlist table, also saved to `~/.local/share/clevos/music/yt-video-report.md` |
| `pause`, `resume` | `resume` also clears a back-off |
| `allow <id>` | Downloads a video even though a rule skipped it |
| `dry-run [N]` | Shows the order, and looks up the size of the first N without downloading |

Rules (in `yt-public-fetch.py`): up to 720p, H.264/AAC MP4 preferred. The limit is 1 GB, trying 480p before skipping; `Baby Bedtime` and `Baby Rain` get 3 GB. Always skipped: live streams, anything over 3 hours, and anything over 1 hour with a sleep-sounds title ("8 hours", "white noise", "rain sounds", "sleep music", "black screen"). Hour counts match from 3 up, so "2 Hours of Learning Videos" is kept. Pace: at most 400 downloads a day, 45 to 120 seconds apart. It backs off when YouTube refuses, pauses after three refusals in a row, and holds while the disk has under 200 GB free or is not mounted.

A video is stored once, under `/media/ari/HD/Videos/Youtube/<first playlist>/`, and its row lists all its playlists. `audio_path` keeps the older sound-only copy where there was one.

**Video copies on Bunny.** Finished videos, and playlist videos we already had within the same limits, go to the storage zone `clevos-video`, separate from `clevos-music`. Names are `alena/<id>.<ext>` and `youtube/<id>.<ext>`, recorded as `bunny_path`. The zone refuses links without a valid signature; `upload-bunny.py --video-link <bunny_path>` prints one that works for 6 hours. Credentials are in `~/.config/clevos/bunny-video.env`, the upload log in `~/.local/share/clevos/music/bunny-video-uploaded.txt`. The service commits `alena-videos` records and pushes them to GitLab and Fleet 10 minutes after it starts, every 6 hours, and when the queue is finished. Alena's files that are on no playlist are uploaded too, listed under their folder name.

### YouTube download queue

`clevos/scripts/music/ytm-queue-helper.py` (systemd user unit `clevos-ytm-queue.service`, `127.0.0.1:5041`) slowly turns `availability: youtube` rows into local files. It is driven from the host, not from the browser. `~/.config/clevos/ytm-queue.json` is hot-reloaded, and its `priority_playlists` (default `Thumbs`, then `Casual`) are seeded from `catalog/browse.jsonl` once a day and whenever the list changes. Downloads go strictly in priority order, then in the order they were queued. Control it with `ytm-queue-helper.py status | pause | resume | seed | priority A B | set key=value` (`daily_cap`, `min_gap`, `max_gap`, `quiet_hours`, `upload_bunny`, `auto_seed`).

The YTM Metadata Export extension (`clevos/tools/ytm-metadata-export`, v1.3) only pushes the signed-in Chrome cookies every 6 h (and can add extra pages ad hoc), so priorities never need an extension reload. The helper does nothing until a cookie jar exists. Defaults are one track at a time, 90–240 s apart, at most 120 a day. A "not a bot", 429, or 403 answer backs off 1 h, then 2 h, then pauses until `resume`. Uploads (`MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK`), rows that are already playable, and video-game songs are skipped.

Files land in `/media/ari/HD/Music/Library/<Artist>/<Album>/<Title> [id].mp3`. Stub rows with no title take YouTube's own tags. Repeated names in YouTube's artist list are collapsed to one credit (`Nobuo Uematsu`, not the same name three times), and a stub download filed under the repeated folder is moved to the cleaned artist folder. This folder is excluded from the Soulseek shares. Each download writes `availability: local`, `shelf: matched`, `source: youtube` to `data/<videoId>/meta.yaml` (under `clevos-vgm` when playlists include `VGM` / `Katie VGM` / `vgm+`, otherwise `clevos-music`) and keeps its playlists. At most once an hour it rebuilds browse, uploads audio and catalog to Bunny, and refreshes the NAS DLNA index. State is in `~/.local/share/clevos/music/ytm-dl-queue.json`, and the log is `ytm-queue.log` next to it.

Songs you uploaded to YouTube Music belong, on YouTube, to the placeholder channel "Music Library Uploads", so their stub downloads would be filed under that name. The real artist and album live only in your Uploads library. Every 6 h (from any open music.youtube.com tab), and on the side panel's "Sync upload info" button, the extension sends that list to `POST /uploads`. The helper keeps it in `ytm-uploads.json`, uses it for queued uploads, and refiles past downloads that still say "Music Library Uploads": it moves the file to `<Artist>/<Album>/`, writes ID3 title/artist/album, updates `meta.yaml` (path and sha256), and republishes within the hour. The old Bunny object at the placeholder path is left in place, and nothing references it.

It never downloads what we already have. Anything that names an OC ReMix (title, album, or channel) is skipped outright, because `/media/ari/HD/OCRemix` and the OCR mirrors cover it. Everything else is matched by normalized title (plus the first artist as a whole word when known; titles under 10 characters need the artist) against audio files under `/media/ari/HD/Music` and `/media/ari/HD/OCRemix` and against catalog rows that are already `local`, `bunny`, or `mirror`. The index is rebuilt hourly, and each rebuild marks matching queued items `skipped` with the match in `reason`. Untitled stubs get their title from YouTube oEmbed (cached in `ytm-oembed.json`) just before download, and a finished download whose tags match is deleted rather than linked.

## Content addresses and sync

Each local track also carries `content_sha256`, `ipfs` (CIDv1) and `size_bytes`, filled by `scripts/music/hash-tracks.py` and never rewritten once set. Players check every download against the sha256, show per-song availability, and fetch missing songs from LAN peers or IPFS. The catalog record's `access` block (`owners`, `writers`) decides who may write or control. See [`MUSIC_SYNC.md`](https://gitlab.com/clevertree/clevertree-components/-/blob/main/docs/MUSIC_SYNC.md) and [`MUSIC_CONTROL.md`](https://gitlab.com/clevertree/clevertree-components/-/blob/main/docs/MUSIC_CONTROL.md) in clevertree-components and [`IPFS.md`](IPFS.md#music-sync).

## Shelves

Review buckets, separate from YouTube playlists. No automatic genre pass.

| Shelf | When |
|-------|------|
| `matched` | File and takeout row agree (normalized title, artist, duration). |
| `weak-tags` | File present, artist or title missing, or filename-only. |
| `local-album` | Under `~/Music`, not in the takeout. |
| `youtube-only` | Playlist video id, no file. `availability: youtube`. |
| `duplicate` | Same `content_sha256`, or same normalized title + duration. |
| `unidentified` | Extensionless or odd one-off files. |

Optional facets, imported as playlist-like labels when a file is in that bucket: `ChristmasWinter`, `SummerAction`, `Rest`. They are not shelves.

Original YouTube playlists stay categories. `playlists.csv` supplies Playlist ID, title, visibility, and video order. A category can launch as `https://music.youtube.com/playlist?list=PLAYLIST_ID`.

## Identity and matching

The upload tables came from Ari's December 3, 2026 Google export and are kept in:

`/media/ari/HD/Documents/Ari/Account Data/ari.asulin@gmail.com/YouTube/` (upload lists, playlists and history). The audio itself is in `/media/ari/HD/Music/Library`.

The export had 8,704 uploads (8,550 mp3, 139 flac, 1 m4a, 1 ogg, 11 with no extension), now in `Music/Library`, plus videos, now in `Videos/Personal/YouTube Uploads`. The October extract is a second copy of the same uploads. It is a duplicate-source note, not a second library.

`~/Music` is about 5 GB of albums (AKIRA, Donkey Kong Country Returns, Mannheim Steamroller, Numberblocks, Tori Amos, and the rest).

Soulseek (slskd) seeds the whole collection: `~/Music` as `[Music]` (which includes `Music/Library`) and the local OC ReMix copy `/media/ari/HD/OCRemix` as `[OC ReMix]` (free to redistribute). `slskd-downloads`, `slskd-incomplete`, and `local-only` are excluded. After editing shares in `~/.config/slskd/slskd.yml`, run `slskd-promote-library.py --rescan-only`.

## Local-only files and Soulseek

Catalog songs and uncataloged local files are tracked separately. A catalog row has a permanent ref and appears in library browse. A local-only file has a hash, a device path, and no catalog ref. The same `content_sha256` is the same song: if the hash already matches a catalog row, the player uses that catalog song.

Soulseek is one source of local files. File import is another. Soulseek does not stream. A found song is downloaded to the local device first, then played and queued. Import reads a file already on the device. Until **Add to library**, the file stays off catalog browse, Bunny, and library shares.

Players talk to the host helper (`scripts/music/soulseek-helper.py`, `127.0.0.1:5042`, systemd user unit `clevos-soulseek-helper.service`). The slskd API key and Bunny password stay on the host. LAN clients need `X-Clevos-Token` from `~/.config/clevos/soulseek-helper.env`. Loopback browser and desktop players on this PC do not. The helper listens on `0.0.0.0:5042`. This PC's UFW must allow TCP 5042 from the LAN, for example `sudo ufw allow from 10.0.0.0/24 to any port 5042 proto tcp`. Android release builds are not debuggable, so fleet install copies that token into the app-private file `Android/data/chat.clevertree.components/files/clevos-soulseek-helper.json`. Music imports the file into `ct_music_local` prefs and deletes it. The token is not baked into the APK.

**Add to library** is an explicit action. It requires Relay Write: the paired account must be a catalog owner or writer, or hold `fleet.manage`. The player signs the helper request with Relay-Sig. A read-only player can download, play, and queue. Thumbs and **Add to library** stay hidden unless the helper reports `can_write`. **Pair for write access** stays visible. After a successful add, the helper writes `meta.yaml` through `music_ids.write_meta_text`, rebuilds the merged browse with `merge-browse.py`, uploads that one eligible file with `upload-bunny.py --path`, publishes the catalog, and rescans Soulseek shares. Mirror and `ocr_id` rows are not uploaded.

Soulseek is included only on players that can keep the downloaded file: the web/ClevOS player when Cache Storage is available, desktop Music, and Android Music. webOS omits the tab. A later iOS player gets the same rule.

The feature is compile-time default on:

- Android Gradle property `ct.soulseek` (default `true`)
- Desktop Cargo feature `soulseek` (default on)
- Web capability `soulseek`, forced off for `webos`

A future Play Store or App Store submission builds with the flag off. That store binary omits the Soulseek tab, helper client, and Soulseek strings. Do not publish a second store-only app.

The hash lookup spike is in [`MUSIC_HASH_SPIKE.md`](MUSIC_HASH_SPIKE.md).

Match rules:

- Takeout filename and ID3 versus `music uploads metadata.csv` (title, artist, duration). That CSV has no video id.
- Video id from `music library songs.csv` and from every playlist CSV (`Video ID` plus timestamp only).
- `~/Music` matched the same way, then attached when the key hits a takeout row.
- Playlist rows whose video id has no file become `youtube-only`. Title stays blank until a later enrichment pass. The index does not wait on oEmbed.
- Extensionless files land in `unidentified` or `weak-tags`. They are not given a guessed folder.

Files stay put until a reviewed dry-run proposes `Artist/Album/nn - Title.ext` and ID3 writes. The dry-run is not applied in the first organize pass.

## Permanent song refs and taste

Every track has a permanent numeric `id` (first line of `meta.yaml`), unique per repo. A song is addressed as `<repo>:<id>` (`clevos-music:1204`). Directory names under `data/` stay opaque storage keys and may change; the id does not.

- `catalog/next_id` holds the next unused number. Ids are never reused. The pre-commit/pre-receive hook rejects a track without an id, an id at or above `next_id`, and duplicate ids in one commit.
- `clevos-ocremix` also has `catalog/id_source: ocr_id`. A remix gets the number the site uses (`OCR00776` is 776) when that number is unused, and the site's gaps stay gaps. Rows without a site number get fresh ids above the highest site number.
- Local writers go through `scripts/music/music_ids.py` (`write_meta_text`), which takes a file lock on `catalog/next_id.lock`. `assign-ids.py` backfills and `assign-ids.py --verify` checks. The gateway tool `add_track` (MCP, needs the write token) allocates the same way, so run only one writer at a time.
- `catalog/browse.jsonl` rows keep `id` as the storage key (existing clients rely on it) and add `pid` (the permanent number) and `ref`. After a merge, a row that lost an id clash lists the other repo's refs in `alt_refs`. `music-library.js` exposes `browse.parseRef`, `refsOf` and `byRef`.
- `scripts/music/track-ref.py <repo>:<id>` resolves a ref.

Taste (public playlists, thumbs, stars, reviews, The Filter profile) lives in the thin tip **`clevos-music-taste`**, keyed by those refs. See its README. Writes go through the gateway MCP and are limited to one commit per user per hour. Planned UI is in [`MUSIC_FUTURE_PLANS.md`](MUSIC_FUTURE_PLANS.md).

## Web library sheet

`<ct-music>` (`tips/clevos-home/assets/components/music/`) opens the library from the bar's Expand button. The layout follows the Clevertree Music UI kit v1.1.

- **Browser heading:** Library and Local Network sit at the top right of the Browser pane, then Soulseek when the player can keep local files and the Soulseek flag is on, then Local files for uncataloged imports, then the `#clevos-music` status dot. There is no Reset to lobby control. The default `src` playlist and the MediaController `lobby` role stay as playback categories.
- **Browse tabs** under Library: Songs, Artists, Albums, Genres, Playlists, Downloaded, Movies, Schedule. The row is a `tablist` with a roving tabindex: Arrow keys, Home and End move between tabs and select them. On a narrow screen the row scrolls sideways and keeps the selected tab in view. Search, the playlist facet and Hide disliked show for every tab except Schedule.
- **Schedule** replaces the search tools with Today and a date picker (`<input type="date">`) and shows the local time zone. Blocks come from the core `schedule.parse` of the schedule file assigned to this device. `day.md` is the default music desk and repeats daily. `living-room.md` is the 15:00 calendar movie desk. Only today gets the live slot (`schedule.live`, rechecked every 30 s). Another date lists the same blocks with no Now marker.
- **Queue:** drag a row by its grip handle to reorder. Mouse uses HTML5 drag and drop. Touch and pen use pointer events and scroll the list near its edges. The up and down buttons stay for keyboard and switch users. Every move goes through the core `queue.move`, which keeps the current track current, and a status line reads "Moved X to position n of m".
- **Keep offline** (the ↓ on a row) stores the file in Cache Storage `ct-music-cache-v1`, keyed by its URL, and records title and artist in `localStorage` `ct.music.downloads.v1` for the Downloaded tab. Pressed again, it removes the copy. A cached track plays from a `blob:` URL made from the cached response, and the URL is revoked when the track changes. Tracks without a copy stream from the network. The button is shown disabled, with the reason as its tooltip, when the track can't be kept: no file (YouTube only), a live stream, a page without Cache Storage (needs https or localhost), or a host that refused a CORS fetch. Hosts that refuse are remembered in `ct.music.nocors.v1`. The catalog host (`clevos-music.b-cdn.net`) sends `Access-Control-Allow-Origin: *`.
- **Offline:** the sheet shows a status banner. Its View downloads button opens the Downloaded tab, and cached tracks play from there. If the catalog can't load while offline, the sheet opens on Downloaded.
- **Narrow (sheet under 720 px):** one column with a Browse / Queue switch, 48 px rows that wrap, and 40 px tabs. When `<ct-music>` is 390 px wide or less, the bar uses the kit's compact 320×72 layout: title and artist on one line, and volume moves into the More popover. In the standalone page under 720 px the bar docks at the bottom and the More popover opens upward.

Colours come from `music-theme.css` roles (`--ct-action-primary`, `--ct-selection-*`, `--ct-focus-ring`, `--ct-progress-fill`, …), never raw hex. `node scripts/audit-theme-contrast.mjs` checks the music role pairs for every theme pack in both schemes: 4.5:1 for text and 3:1 for outlines and indicators. When a pack fails, a scoped `[data-ct-theme="…"] ct-music { … }` block at the end of `music-theme.css` fixes it (`--suggest` prints those blocks). The packs themselves are generated by `clevertree-components` `build_themes.py` and are not edited here.

## Search and stats

QUERY examples against the localhost gateway (`:8088`):

```bash
curl -X QUERY 'http://127.0.0.1:8088/clevos-music?q=casual&limit=20' \
  -H 'Accept: application/json'

curl -X QUERY 'http://127.0.0.1:8088/clevos-music' \
  -H 'Content-Type: application/json' -H 'Accept: application/json' \
  --data '{"collection":"index","query":{"availability":{"$in":["local","bunny","mirror"]}},"limit":20}'
```

Fetching one local song is `GET` of `mirrors.http + "/" + path`.

`~/.local/share/clevos/music/stats.md` is local only (titles and counts, not committed). It records counts and bytes by format, source, and shelf; playlist rows with a file versus YouTube-only; tag completeness; duplicate candidates; extensionless files; overlap between takeout and `~/Music`; and the original playlists with track counts.

## Tag and path policy

Read tags during ingest. Do not write ID3 or rename until a dry-run report is reviewed. Proposed target layout, documented now and not applied yet:

`/media/ari/HD/Music/library/<Artist>/<Album>/<nn> - <Title>.<ext>`

Upload (Bunny) runs only after identities are stable, keyed by `content_sha256`, so a duplicate goes up once. The catalog stores `path`. It does not store the object bytes. IPFS CIDs are filled by a local Kubo seed of the files we have, then written into `ipfs` and `ipfs_root`.
