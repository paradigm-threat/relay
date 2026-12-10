/**
 * Run inside music.youtube.com via CDP / DevTools.
 * This file is the source of truth; the browser probe loads the same logic.
 */
export const EXPORT_LIBRARY_SOURCE = String.raw`
(async () => {
  const OUT_KEY = '__YTM_LIBRARY_EXPORT__';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const cookieValue = (name) => {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&') + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  };
  const sha1Hex = async (text) => {
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  };
  const buildAuthorization = async (origin = 'https://music.youtube.com') => {
    const sapisid = cookieValue('SAPISID') || cookieValue('__Secure-3PAPISID') || cookieValue('__Secure-1PAPISID');
    if (!sapisid) throw new Error('No SAPISID');
    const ts = Math.floor(Date.now() / 1000);
    const parts = [];
    for (const [label, value] of [
      ['SAPISIDHASH', sapisid],
      ['SAPISID1PHASH', cookieValue('__Secure-1PAPISID')],
      ['SAPISID3PHASH', cookieValue('__Secure-3PAPISID')],
    ]) {
      if (!value) continue;
      parts.push(label + ' ' + ts + '_' + await sha1Hex(ts + ' ' + value + ' ' + origin));
    }
    return parts.join(' ');
  };

  const apiKey = ytcfg.get('INNERTUBE_API_KEY');
  const context = ytcfg.get('INNERTUBE_CONTEXT');
  const authorization = await buildAuthorization();

  const browse = async (body) => {
    const res = await fetch('https://music.youtube.com/youtubei/v1/browse?prettyPrint=false&key=' + apiKey, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authorization,
        'X-Goog-Visitor-Id': context.client.visitorData,
        Origin: 'https://music.youtube.com',
        'x-origin': 'https://music.youtube.com',
        'X-Goog-AuthUser': '0',
      },
      body: JSON.stringify(Object.assign({ context }, body)),
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error?.message || ('browse ' + res.status));
    return data;
  };

  const findAll = (obj, pred, out = [], depth = 0) => {
    if (!obj || depth > 30 || out.length > 20000) return out;
    if (Array.isArray(obj)) { obj.forEach((x) => findAll(x, pred, out, depth + 1)); return out; }
    if (typeof obj !== 'object') return out;
    if (pred(obj)) out.push(obj);
    Object.values(obj).forEach((v) => findAll(v, pred, out, depth + 1));
    return out;
  };
  const runsText = (runs) => (runs || []).map((r) => r.text || '').join('');
  const pageType = (be) => be?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || null;
  const extractContinuation = (node) => {
    const item = findAll(node, (o) => o.continuationItemRenderer)[0];
    const cir = item?.continuationItemRenderer;
    return cir?.continuationEndpoint?.continuationCommand?.token ||
      findAll(node, (o) => o.nextContinuationData)[0]?.nextContinuationData?.continuation || null;
  };

  const parseTrack = (renderer) => {
    const flex = (renderer.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []);
    const titleRuns = flex[0] || [];
    const title = runsText(titleRuns);
    if (!title) return null;
    const artists = [];
    let album = null;
    let year = null;
    let plays = null;
    for (let i = 1; i < flex.length; i++) {
      for (const run of flex[i] || []) {
        const be = run.navigationEndpoint?.browseEndpoint;
        const pt = pageType(be);
        if (pt === 'MUSIC_PAGE_TYPE_ARTIST' || pt === 'MUSIC_PAGE_TYPE_USER_CHANNEL') artists.push({ name: run.text, id: be.browseId });
        else if (pt === 'MUSIC_PAGE_TYPE_ALBUM') album = { name: run.text, id: be.browseId };
        else if (/^\\d{4}$/.test((run.text || '').trim())) year = run.text.trim();
        else if (/plays|views/i.test(run.text || '')) plays = run.text;
      }
    }
    const duration = renderer.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text || null;
    const videoId = renderer.playlistItemData?.videoId || titleRuns[0]?.navigationEndpoint?.watchEndpoint?.videoId || null;
    const setVideoId = renderer.playlistItemData?.playlistSetVideoId || null;
    const thumbs = renderer.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || null;
    return {
      videoId, setVideoId, title, artists, album, year, plays, duration,
      url: videoId ? ('https://music.youtube.com/watch?v=' + videoId) : null,
      thumbnails: thumbs,
    };
  };

  const parseTracks = (data) => {
    const items = findAll(data, (o) => o.musicResponsiveListItemRenderer).map((o) => parseTrack(o.musicResponsiveListItemRenderer)).filter(Boolean);
    const seen = new Set();
    const out = [];
    for (const t of items) {
      const k = (t.setVideoId || '') + '|' + (t.videoId || '') + '|' + t.title;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
    return out;
  };

  const parsePlaylistHeader = (data) => {
    const micro = data.microformat?.microformatDataRenderer;
    return {
      title: micro?.title || null,
      description: micro?.description || null,
      urlCanonical: micro?.urlCanonical || null,
      thumbnails: micro?.thumbnail?.thumbnails || null,
    };
  };

  const browseAllTracks = async (browseId) => {
    let data = await browse({ browseId });
    let tracks = parseTracks(data);
    let continuation = extractContinuation(data);
    let pages = 1;
    while (continuation) {
      const next = await browse({ continuation });
      tracks = tracks.concat(parseTracks(next));
      continuation = extractContinuation(next);
      pages += 1;
      if (pages > 200) break;
      await sleep(80);
    }
    const seen = new Set();
    const unique = [];
    for (const t of tracks) {
      const k = (t.setVideoId || '') + '|' + (t.videoId || '') + '|' + t.title;
      if (seen.has(k)) continue;
      seen.add(k);
      unique.push(t);
    }
    return { header: parsePlaylistHeader(data), tracks: unique, pages };
  };

  const parseLibraryCards = (data) => findAll(data, (o) => o.musicTwoRowItemRenderer).map((o) => {
    const item = o.musicTwoRowItemRenderer;
    const title = runsText(item.title?.runs);
    const playlistId = (item.navigationEndpoint?.browseEndpoint?.browseId || '').replace(/^VL/, '') ||
      item.navigationEndpoint?.watchEndpoint?.playlistId || null;
    return {
      title,
      playlistId,
      subtitle: runsText(item.subtitle?.runs),
      thumbnails: item.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || null,
      url: playlistId ? ('https://music.youtube.com/playlist?list=' + playlistId) : null,
    };
  }).filter((p) => p.playlistId && p.title);

  window[OUT_KEY] = { status: 'starting', progress: null, result: null, error: null };

  try {
    // Library playlists with continuations
    let data = await browse({ browseId: 'FEmusic_liked_playlists' });
    let cards = parseLibraryCards(data);
    let continuation = extractContinuation(data);
    while (continuation) {
      const next = await browse({ continuation });
      cards = cards.concat(parseLibraryCards(next));
      continuation = extractContinuation(next);
      await sleep(80);
    }
    const seenPl = new Set();
    cards = cards.filter((p) => {
      if (seenPl.has(p.playlistId)) return false;
      seenPl.add(p.playlistId);
      return true;
    });

    // Ensure Liked Music included
    if (!cards.some((c) => c.playlistId === 'LM')) {
      cards.unshift({ title: 'Liked Music', playlistId: 'LM', subtitle: 'Auto playlist', url: 'https://music.youtube.com/playlist?list=LM' });
    }

    window[OUT_KEY].status = 'playlists-listed';
    window[OUT_KEY].progress = { total: cards.length, done: 0 };

    const playlists = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      window[OUT_KEY].progress = { total: cards.length, done: i, current: card.title, playlistId: card.playlistId };
      try {
        const full = await browseAllTracks('VL' + card.playlistId);
        playlists.push({ ...card, ...full.header, trackCount: full.tracks.length, pagesFetched: full.pages, tracks: full.tracks });
      } catch (err) {
        playlists.push({ ...card, error: String(err.message || err), tracks: [], trackCount: 0 });
      }
      await sleep(120);
    }

    // Library albums / artists lists (not deep)
    let libraryAlbums = [];
    let libraryArtists = [];
    try {
      const alb = await browse({ browseId: 'FEmusic_liked_albums' });
      libraryAlbums = findAll(alb, (o) => o.musicTwoRowItemRenderer).map((o) => {
        const item = o.musicTwoRowItemRenderer;
        return {
          title: runsText(item.title?.runs),
          browseId: item.navigationEndpoint?.browseEndpoint?.browseId || null,
          subtitle: runsText(item.subtitle?.runs),
        };
      }).filter((a) => a.browseId);
    } catch (e) { libraryAlbums = [{ error: String(e.message || e) }]; }
    try {
      const art = await browse({ browseId: 'FEmusic_library_corpus_track_artists' });
      libraryArtists = findAll(art, (o) => o.musicTwoRowItemRenderer || o.musicResponsiveListItemRenderer).map((wrap) => {
        const item = wrap.musicTwoRowItemRenderer;
        if (item) {
          return {
            name: runsText(item.title?.runs),
            browseId: item.navigationEndpoint?.browseEndpoint?.browseId || null,
            subtitle: runsText(item.subtitle?.runs),
          };
        }
        const r = wrap.musicResponsiveListItemRenderer;
        return {
          name: runsText(r?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs),
          browseId: r?.navigationEndpoint?.browseEndpoint?.browseId || null,
        };
      }).filter((a) => a.browseId && a.name);
    } catch (e) { libraryArtists = [{ error: String(e.message || e) }]; }

    const allTracks = playlists.flatMap((p) => (p.tracks || []).map((t) => ({
      playlistId: p.playlistId,
      playlistTitle: p.title,
      ...t,
      artists: (t.artists || []).map((a) => a.name).join('; '),
      artistIds: (t.artists || []).map((a) => a.id).filter(Boolean).join('; '),
      album: t.album?.name || '',
      albumId: t.album?.id || '',
    })));

    const result = {
      exportedAt: new Date().toISOString(),
      source: 'innertube-sapisidhash-full-library',
      summary: {
        playlistCount: playlists.length,
        trackRows: allTracks.length,
        uniqueVideoIds: new Set(allTracks.map((t) => t.videoId).filter(Boolean)).size,
        libraryAlbumCount: libraryAlbums.length,
        libraryArtistCount: libraryArtists.length,
      },
      playlists,
      libraryAlbums,
      libraryArtists,
      tracksFlat: allTracks,
    };

    window[OUT_KEY].status = 'done';
    window[OUT_KEY].progress = { total: cards.length, done: cards.length };
    window[OUT_KEY].result = result;
    return { ok: true, summary: result.summary };
  } catch (err) {
    window[OUT_KEY].status = 'error';
    window[OUT_KEY].error = String(err.message || err);
    return { ok: false, error: String(err.message || err) };
  }
})()
`;
