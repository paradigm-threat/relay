#!/usr/bin/env node
/**
 * Merge Google Takeout YouTube Music CSVs into library/merged/*.jsonl
 * with per-account tags (ari / robobrow).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LIB = path.join(ROOT, 'library');
const MERGED = path.join(LIB, 'merged');

const SOURCES = [
  {
    accountEmail: 'ktkinkel@gmail.com',
    accountLabel: 'robobrow',
    accountChannelId: 'UC5eadWWezqE6U_0smlMku4A',
    sourceTakeout: 'takeout-20261209',
    root: path.join(LIB, 'sources', 'ktkinkel@gmail.com', 'robobrow-takeout-20261209'),
  },
  {
    accountEmail: 'ari.asulin@gmail.com',
    accountLabel: 'ari',
    accountChannelId: 'UC3lPIrKOTQNOBoWf23lUsMA',
    sourceTakeout: 'takeout-20261203',
    root: path.join(LIB, 'sources', 'ari.asulin@gmail.com', 'takeout-20261203'),
  },
];

function parseCsv(text) {
  const rows = [];
  let i = 0;
  const len = text.length;
  const readField = () => {
    if (text[i] === '"') {
      i += 1;
      let out = '';
      while (i < len) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') {
            out += '"';
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        out += text[i++];
      }
      if (text[i] === ',') i += 1;
      return out;
    }
    let out = '';
    while (i < len && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') out += text[i++];
    if (text[i] === ',') i += 1;
    return out;
  };
  while (i < len) {
    if (text[i] === '\r') i += 1;
    if (text[i] === '\n') {
      i += 1;
      continue;
    }
    const row = [];
    while (i < len && text[i] !== '\n' && text[i] !== '\r') {
      row.push(readField());
      if (text[i] === '\r' || text[i] === '\n' || i >= len) break;
    }
    if (text[i] === '\r') i += 1;
    if (text[i] === '\n') i += 1;
    if (row.some((c) => String(c).trim() !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

function readCsvFile(file) {
  if (!fs.existsSync(file)) return [];
  return parseCsv(fs.readFileSync(file, 'utf8'));
}

function accountPayload(src) {
  return {
    email: src.accountEmail,
    label: src.accountLabel,
    channelId: src.accountChannelId,
  };
}

function artistsFromLibraryRow(row) {
  const artists = [];
  for (let n = 1; n <= 10; n++) {
    const name = (row[`Artist Name ${n}`] || '').trim();
    if (name) artists.push({ name });
  }
  return artists;
}

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

/** Google Takeout turns /, ', : into _ in playlist CSV filenames. */
function sanitizeTakeoutStem(title) {
  return String(title || '').replace(/[/':]/g, '_');
}

/**
 * Takeout writes `<title>-videos.csv`, but long titles get truncated
 * (`…-vide.csv` or `….csv`). Return the stem used for playlist matching.
 */
function videosCsvStem(name) {
  if (name === 'playlists.csv' || !name.endsWith('.csv')) return null;
  if (name.endsWith('-videos.csv')) return name.slice(0, -'-videos.csv'.length);
  if (name.endsWith('-vide.csv')) return name.slice(0, -'-vide.csv'.length);
  // Truncated before the full "-videos" suffix (e.g. "Ambient … meditative, .csv")
  return name.slice(0, -'.csv'.length).replace(/-videos?$/, '');
}

function matchPlaylistForStem(playlistsOut, accountLabel, stem) {
  const exact = playlistsOut.find(
    (p) => p.accountLabel === accountLabel && sanitizeTakeoutStem(p.title) === stem
  );
  if (exact) return exact;
  // Filename truncated to filesystem limit: stem is a prefix of the sanitized title.
  const prefixed = playlistsOut
    .filter(
      (p) =>
        p.accountLabel === accountLabel &&
        stem.length >= 24 &&
        sanitizeTakeoutStem(p.title).startsWith(stem)
    )
    .sort((a, b) => a.title.length - b.title.length);
  return prefixed[0] || null;
}

function main() {
  ensureDir(MERGED);
  const tracksById = new Map();
  const playlistsOut = [];
  const playlistItemsOut = [];
  const uploadsOut = [];

  for (const src of SOURCES) {
    if (!fs.existsSync(src.root)) {
      console.warn('missing source, skip:', src.root);
      continue;
    }
    const acct = accountPayload(src);
    const musicDir = path.join(src.root, 'music (library and uploads)');
    const plDir = path.join(src.root, 'playlists');

    // playlists.csv headers
    for (const row of readCsvFile(path.join(plDir, 'playlists.csv'))) {
      const playlistId = (row['Playlist ID'] || '').trim();
      if (!playlistId) continue;
      playlistsOut.push({
        playlistId,
        title: (row['Playlist Title (Original)'] || '').trim(),
        visibility: (row['Playlist Visibility'] || '').trim() || null,
        createdAt: (row['Playlist Create Timestamp'] || '').trim() || null,
        updatedAt: (row['Playlist Update Timestamp'] || '').trim() || null,
        accountEmail: src.accountEmail,
        accountLabel: src.accountLabel,
        accountChannelId: src.accountChannelId,
        sourceTakeout: src.sourceTakeout,
        sourceKind: 'playlist',
        accounts: [acct],
      });
    }

    // playlist membership
    if (fs.existsSync(plDir)) {
      for (const name of fs.readdirSync(plDir)) {
        const stem = videosCsvStem(name);
        if (stem === null) continue;
        const file = path.join(plDir, name);
        const headerMatch = matchPlaylistForStem(playlistsOut, src.accountLabel, stem);
        const playlistId = headerMatch?.playlistId || null;
        // Prefer the real Takeout title; fall back to a best-effort un-sanitize.
        const playlistTitle = headerMatch?.title || stem.replace(/_/g, "'");
        if (!headerMatch) {
          console.warn('unmatched playlist videos CSV:', src.accountLabel, name, 'stem=', stem);
        }
        for (const row of readCsvFile(file)) {
          const videoId = (row['Video ID'] || '').trim();
          if (!videoId) continue;
          playlistItemsOut.push({
            videoId,
            playlistId,
            playlistTitle,
            addedAt: (row['Playlist Video Creation Timestamp'] || '').trim() || null,
            accountEmail: src.accountEmail,
            accountLabel: src.accountLabel,
            accountChannelId: src.accountChannelId,
            sourceTakeout: src.sourceTakeout,
            sourceKind: 'playlist_item',
            accounts: [acct],
          });
          if (!tracksById.has(videoId)) {
            tracksById.set(videoId, {
              videoId,
              title: null,
              album: null,
              artists: [],
              url: `https://music.youtube.com/watch?v=${videoId}`,
              accounts: [acct],
              accountLabels: [src.accountLabel],
              sourceTakeouts: [src.sourceTakeout],
              sourceKinds: ['playlist_item'],
            });
          } else {
            const t = tracksById.get(videoId);
            if (!t.accountLabels.includes(src.accountLabel)) {
              t.accountLabels.push(src.accountLabel);
              t.accounts.push(acct);
            }
            if (!t.sourceTakeouts.includes(src.sourceTakeout)) t.sourceTakeouts.push(src.sourceTakeout);
            if (!t.sourceKinds.includes('playlist_item')) t.sourceKinds.push('playlist_item');
          }
        }
      }
    }

    // library songs (richer titles)
    for (const row of readCsvFile(path.join(musicDir, 'music library songs.csv'))) {
      const videoId = (row['Video ID'] || '').trim();
      if (!videoId) continue;
      const title = (row['Song Title'] || '').trim() || null;
      const album = (row['Album Title'] || '').trim() || null;
      const artists = artistsFromLibraryRow(row);
      if (!tracksById.has(videoId)) {
        tracksById.set(videoId, {
          videoId,
          title,
          album,
          artists,
          url: `https://music.youtube.com/watch?v=${videoId}`,
          accounts: [acct],
          accountLabels: [src.accountLabel],
          sourceTakeouts: [src.sourceTakeout],
          sourceKinds: ['library_song'],
        });
      } else {
        const t = tracksById.get(videoId);
        if (title && !t.title) t.title = title;
        if (album && !t.album) t.album = album;
        if (artists.length && (!t.artists || !t.artists.length)) t.artists = artists;
        if (!t.accountLabels.includes(src.accountLabel)) {
          t.accountLabels.push(src.accountLabel);
          t.accounts.push(acct);
        }
        if (!t.sourceTakeouts.includes(src.sourceTakeout)) t.sourceTakeouts.push(src.sourceTakeout);
        if (!t.sourceKinds.includes('library_song')) t.sourceKinds.push('library_song');
      }
    }

    // uploads metadata
    for (const row of readCsvFile(path.join(musicDir, 'music uploads metadata.csv'))) {
      const videoId = (row['Video ID'] || row['video id'] || '').trim();
      const title = (row['Song Title'] || row['Title'] || row['title'] || '').trim() || null;
      uploadsOut.push({
        videoId: videoId || null,
        title,
        raw: row,
        accountEmail: src.accountEmail,
        accountLabel: src.accountLabel,
        accountChannelId: src.accountChannelId,
        sourceTakeout: src.sourceTakeout,
        sourceKind: 'upload',
        accounts: [acct],
      });
    }
  }

  const tracksPath = path.join(MERGED, 'tracks.jsonl');
  const playlistsPath = path.join(MERGED, 'playlists.jsonl');
  const itemsPath = path.join(MERGED, 'playlist_items.jsonl');
  const uploadsPath = path.join(MERGED, 'uploads.jsonl');

  const writeJsonl = (file, rows) => {
    fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));
  };

  writeJsonl(tracksPath, [...tracksById.values()]);
  writeJsonl(playlistsPath, playlistsOut);
  writeJsonl(itemsPath, playlistItemsOut);
  writeJsonl(uploadsPath, uploadsOut);

  const summary = {
    tracks: tracksById.size,
    playlists: playlistsOut.length,
    playlistItems: playlistItemsOut.length,
    uploads: uploadsOut.length,
    byLabel: {
      robobrow: [...tracksById.values()].filter((t) => t.accountLabels.includes('robobrow')).length,
      ari: [...tracksById.values()].filter((t) => t.accountLabels.includes('ari')).length,
      both: [...tracksById.values()].filter(
        (t) => t.accountLabels.includes('robobrow') && t.accountLabels.includes('ari')
      ).length,
    },
  };
  fs.writeFileSync(path.join(MERGED, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  console.log('wrote', MERGED);
}

main();
