# Music library

**Status:** Contract locked. Catalog is a thin Relay repo. Audio stays off git.  
**Related:** [`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md) · [`SCHEDULER.md`](SCHEDULER.md) · [`NATIVE_COMPONENTS.md`](NATIVE_COMPONENTS.md) · [`IPFS.md`](IPFS.md) · gateway [`QUERY_CLEVERSCRIPT.md`](../../relay-gateway/docs/QUERY_CLEVERSCRIPT.md) · [`RELAY_IPFS.md`](../../relay-gateway/docs/RELAY_IPFS.md) · [`MIGRATION_THIN_REPOS.md`](../../relay-gateway/docs/MIGRATION_THIN_REPOS.md)

The personal library used by Clever Tree products (ClevOS and the same tip on web). Seeded from the shared YouTube Music merge (`ytm-metadata-export/library/merged`, accounts **ari** + **robobrow**) plus albums already on this machine. Filter with `account_labels` (`ari` | `robobrow`). Search includes songs that have no file. Player queues hide those unless the filter is turned off.

## Source of truth

The catalog is the git repo **`clevos-music`** at `/home/ari/dev/relay/clevos-music` (SSD). It is text only. Mesh nodes mirror that repo as a bare clone. They do not mirror the audio.

On commit, the Relay gateway reads `data/**/meta.yaml` and `search.yaml` and rebuilds SQLite (`RELAY_SEARCH_DB` or `{repo}/.relay_search.db`). QUERY and MCP only read that store. CleverScript does not open SQLite:

```js
import { search } from '@relay/search/sqlite'
```

Object filters match only keys listed in `search.yaml` `filterFields`. Any other key returns no rows. Fields that callbacks need, and that are not filters, still travel on the document.

Audio bytes live on the HDD. The reviewed library root is `/media/ari/HD/Music/library`. Until a rename is reviewed, bytes stay in the Dec 3 takeout and in `~/Music` (`/media/ari/HD/Music`). `meta.yaml` `path` is relative to whichever root `mirrors.yaml` `http` is serving. Nothing in this repo, and nothing in `clevos-music`, stores the bytes.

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
path: Backup/ari/GoogleTakeout/.../Example.mp3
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
| `availability` | `local` (file on disk), `bunny` (uploaded), `youtube` (video id, no file), `missing` (id known, no file, no playable URL). |
| `shelf` | Review bucket. Not a genre. |
| `source` | `takeout`, `music`, or `playlist`. |
| `path` | Relative to the HTTP mirror root. Empty when there is no file. |
| `content_sha256` | Dedup key for upload. |
| `ipfs` | CID once local Kubo has added the file. Empty until then. |
| `youtube_id` | Set for library songs and playlist-only rows. |
| `playlists` | Playlist titles (`\|`-separated) so FTS can find them. |
| `account_labels` | `ari` and/or `robobrow` (`\|`-separated). Filter the shared YTM merge. |

`search.yaml`:

- `ftsFields`: `title`, `artist`, `album`, `playlists`, `account_labels`
- `filterFields`: `content_kind`, `availability`, `artist`, `album`, `path`, `youtube_id`, `shelf`, `source`, `account_labels`
- `sortFields`: `path`, `title`, `artist`

Default player filter is available only: `availability` `$in` `["local", "bunny"]`. Search UI can drop that filter. Queues never do, unless the caller asks.

## Mirrors

Origins are named once, in `mirrors.yaml`, so a host change does not rewrite every track:

```yaml
http: http://127.0.0.1:8091
bunny: "https://clevos-music.b-cdn.net"
ipfs_root: ""
```

| Key | Meaning |
|-----|---------|
| `http` | File mirror. Local test is a static server on `127.0.0.1:8091` rooted at `/media/ari/HD` so `path` resolves. Port 8090 is the clevos web preview on this machine. This stands in for Bunny. |
| `bunny` | Private pull-zone origin. Empty until upload. Never `flashback-std` / `flashbackrepository.b-cdn.net`. |
| `ipfs_root` | Directory CID from `ipfs add -r` of the seeded folder on local Kubo (`~/.ipfs` → `/media/ari/HD/ipfs-kubo`). |

A callback resolves a row in this order:

1. `youtube_id` set and the action is an external playlist or video handoff → YouTube Music / YouTube app ([`MUSIC_PLAYBACK.md`](MUSIC_PLAYBACK.md)).
2. `path` set and `http` or `bunny` set → `origin + "/" + path`. Prefer `http` while it is the localhost test. Prefer `bunny` only when the client is told to.
3. `ipfs` set → local Kubo gateway for that CID. Not the fleet cache.
4. Otherwise the row is not playable.

Every OS and app callback carries `track_id` plus the mirror fields from the QUERY row (`path`, `ipfs`, `youtube_id`, and the current `mirrors.yaml` origins). Schedule fire, `play`, `stop`, playback ended, external-player return, upload finished, and pin finished all use that shape. The APK, the web shell, and the Linux host do not keep a private copy of the URL.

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

Canonical audio is the **Ari, 2026-12-03** takeout:

`/media/ari/HD/Backup/ari/GoogleTakeout/Backup/takeout-20261203/extracted/Takeout/YouTube and YouTube Music/`

About 8,704 files in `music (library and uploads)/` (8,550 mp3, 139 flac, 1 m4a, 1 ogg, 11 with no extension), plus `videos/` (indexed as `content_kind: video`). The October extract is a second copy of the same uploads. It is a duplicate-source note, not a second library.

`~/Music` is about 5 GB of albums (AKIRA, Donkey Kong Country Returns, Mannheim Steamroller, Numberblocks, Tori Amos, and the rest).

Match rules:

- Takeout filename and ID3 versus `music uploads metadata.csv` (title, artist, duration). That CSV has no video id.
- Video id from `music library songs.csv` and from every playlist CSV (`Video ID` plus timestamp only).
- `~/Music` matched the same way, then attached when the key hits a takeout row.
- Playlist rows whose video id has no file become `youtube-only`. Title stays blank until a later enrichment pass. The index does not wait on oEmbed.
- Extensionless files land in `unidentified` or `weak-tags`. They are not given a guessed folder.

Files stay put until a reviewed dry-run proposes `Artist/Album/nn - Title.ext` and ID3 writes. The dry-run is not applied in the first organize pass.

## Search and stats

QUERY examples against the localhost gateway (`:8088`):

```bash
curl -X QUERY 'http://127.0.0.1:8088/clevos-music?q=casual&limit=20' \
  -H 'Accept: application/json'

curl -X QUERY 'http://127.0.0.1:8088/clevos-music' \
  -H 'Content-Type: application/json' -H 'Accept: application/json' \
  --data '{"collection":"index","query":{"availability":{"$in":["local","bunny"]}},"limit":20}'
```

Fetching one local song is `GET` of `mirrors.http + "/" + path`.

`~/.local/share/clevos/music/stats.md` is local only (titles and counts, not committed). It records counts and bytes by format, source, and shelf; playlist rows with a file versus YouTube-only; tag completeness; duplicate candidates; extensionless files; overlap between takeout and `~/Music`; and the original playlists with track counts.

## Tag and path policy

Read tags during ingest. Do not write ID3 or rename until a dry-run report is reviewed. Proposed target layout, documented now and not applied yet:

`/media/ari/HD/Music/library/<Artist>/<Album>/<nn> - <Title>.<ext>`

Upload (Bunny) runs only after identities are stable, keyed by `content_sha256`, so a duplicate goes up once. The catalog stores `path`. It does not store the object bytes. IPFS CIDs are filled by a local Kubo seed of the files we have, then written into `ipfs` and `ipfs_root`.
