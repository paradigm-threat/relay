# Music hash lookup spike

Measured 2026-12-25 on this PC against `clevos-music/catalog/browse.jsonl`.

`content_sha256` is the song identity. The existing ladder in `ct-music-core::resolve` already checks device cache by hash, then catalog URLs, then LAN peers, then IPFS. This spike measured the missing local-library rung and Bunny.

## Catalog sample

| Check | Result |
|---|---|
| Catalog rows with a sha256 | 9,772 |
| Local library file present under `/media/ari/HD` | 9,771 |
| Catalog path missing on disk | 1 |
| Rows whose browse `url` is Bunny | 9,772 |
| Sample of 80 hashed rows, library file present | 80 / 80 |
| Same sample, Bunny HEAD succeeded | 80 / 80 |
| Desktop cache entries with a content sha256 | 0 |

The desktop cache on this machine currently holds a test tone with no content hash. Cache-by-hash is therefore unused here until a catalog song is kept offline.

## Web cache gap

The web player previously keyed Cache Storage `ct-music-cache-v1` and `isCached()` by track URL. A file saved from a Bunny URL was not found later by hash if the playable URL changed. Desktop `SongCache::lookup_by_hash` and Android `HashStore` already match by hash.

Verified 2026-12-25 in the web player: catalog row `月の民` (`sha256` `2ec5d78e…1a41`) was saved from its Bunny URL into `ct-music-cache-v1`. A replay URL with `?replay=hash` missed the URL key and hit the same 2,362,124-byte cache entry by hash.

## Search rules

Automatic lookup runs on play, queue badges, and a Soulseek or import hit whose hash is already known:

1. Local library file for this hash, on the machine that has the HDD.
2. This device’s downloaded or cached copy, matched by hash first, then URL.
3. Bunny, when the row has a Bunny URL.
4. LAN peer `music_have`.
5. IPFS, if a CID is known.

If any of those match, play that copy and skip a new download.

Manual search is the Soulseek tab search, plus look-again when automatic lookup finds nothing. A Soulseek hit with no catalog hash is a title suggestion until the downloaded file is hashed. The hash then decides catalog song versus local-only file.

Playback after this spike uses the existing `ct-music-core::resolve` ladder. The library-file rung is first. Device cache matches by hash first. The web player now also looks up Cache Storage by hash, including a copy saved from a Bunny URL. Soulseek download is the last step, and only from the Soulseek tab.
