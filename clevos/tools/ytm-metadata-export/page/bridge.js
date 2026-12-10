(() => {
  // An extension reload leaves the previous bridge in the page; the newest one wins.
  const VERSION = document.currentScript?.dataset.version || "dev";
  if (window.__YTM_META_BRIDGE__ === VERSION) return;
  window.__YTM_META_BRIDGE__ = VERSION;

  const CHANNEL = "ytm-meta-export";

  function post(type, payload = {}) {
    window.postMessage({ source: CHANNEL, direction: "from-page", type, ...payload }, "*");
  }

  function runsText(runs) {
    if (!runs) return "";
    if (typeof runs === "string") return runs;
    if (Array.isArray(runs)) return runs.map((r) => r?.text ?? "").join("");
    return runs?.runs ? runsText(runs.runs) : "";
  }

  function thumbnailsFrom(node) {
    return (
      node?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
      node?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
      node?.thumbnails ||
      null
    );
  }

  function pageType(browseEndpoint) {
    return (
      browseEndpoint?.browseEndpointContextSupportedConfigs
        ?.browseEndpointContextMusicConfig?.pageType || null
    );
  }

  function durationToSeconds(text) {
    if (!text || typeof text !== "string") return null;
    const parts = text.trim().split(":").map(Number);
    if (parts.some((n) => Number.isNaN(n))) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] ?? null;
  }

  function findAll(obj, predicate, out = [], depth = 0) {
    if (!obj || depth > 30 || out.length > 5000) return out;
    if (Array.isArray(obj)) {
      for (const item of obj) findAll(item, predicate, out, depth + 1);
      return out;
    }
    if (typeof obj !== "object") return out;
    if (predicate(obj)) out.push(obj);
    for (const value of Object.values(obj)) findAll(value, predicate, out, depth + 1);
    return out;
  }

  function findFirst(obj, predicate, depth = 0) {
    if (!obj || depth > 30) return null;
    if (Array.isArray(obj)) {
      for (const item of obj) {
        const found = findFirst(item, predicate, depth + 1);
        if (found) return found;
      }
      return null;
    }
    if (typeof obj !== "object") return null;
    if (predicate(obj)) return obj;
    for (const value of Object.values(obj)) {
      const found = findFirst(value, predicate, depth + 1);
      if (found) return found;
    }
    return null;
  }

  function getConfig() {
    const cfg = window.ytcfg;
    if (!cfg?.get) throw new Error("ytcfg not ready — refresh music.youtube.com and try again");
    const apiKey = cfg.get("INNERTUBE_API_KEY");
    const context = cfg.get("INNERTUBE_CONTEXT");
    if (!apiKey || !context) throw new Error("Missing InnerTube config");
    return { apiKey, context, visitorData: context.client?.visitorData };
  }

  function cookieValue(name) {
    const m = document.cookie.match(new RegExp(`(?:^|; )${name.replace(/([$()*+./?[\\]^{|}])/g, "\\$1")}=([^;]*)`));
    return m ? decodeURIComponent(m[1]) : null;
  }

  async function sha1Hex(text) {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function buildAuthorization(origin = "https://music.youtube.com") {
    const sapisid =
      cookieValue("SAPISID") || cookieValue("__Secure-3PAPISID") || cookieValue("__Secure-1PAPISID");
    if (!sapisid) return null;
    const ts = Math.floor(Date.now() / 1000);
    const parts = [];
    async function push(label, value) {
      if (!value) return;
      parts.push(`${label} ${ts}_${await sha1Hex(`${ts} ${value} ${origin}`)}`);
    }
    await push("SAPISIDHASH", sapisid);
    await push("SAPISID1PHASH", cookieValue("__Secure-1PAPISID"));
    await push("SAPISID3PHASH", cookieValue("__Secure-3PAPISID"));
    return parts.join(" ");
  }

  async function innertube(endpoint, body, { continuation, ctoken } = {}) {
    const { apiKey, context, visitorData } = getConfig();
    const payload = { ...body, context };
    if (continuation) payload.continuation = continuation;
    // Older shelves page with nextContinuationData tokens, which go in the query string.
    const paging = ctoken
      ? `&ctoken=${encodeURIComponent(ctoken)}&continuation=${encodeURIComponent(ctoken)}&type=next`
      : "";
    const url = `https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false&key=${apiKey}${paging}`;
    const authorization = await buildAuthorization();
    const headers = {
      "Content-Type": "application/json",
      "X-Goog-Visitor-Id": visitorData || "",
      Origin: "https://music.youtube.com",
      "x-origin": "https://music.youtube.com",
      "X-Goog-AuthUser": "0",
    };
    if (authorization) headers.Authorization = authorization;
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      credentials: "include",
    });
    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || `InnerTube ${endpoint} failed (${res.status})`);
    }
    // Detect signed-out wall responses
    const blob = JSON.stringify(data);
    if (/Sign in to (access|listen)/i.test(blob) && blob.length < 5000) {
      throw new Error("YouTube Music returned a sign-in wall — refresh and stay signed in");
    }
    return data;
  }

  function extractContinuation(node) {
    const item = findFirst(node, (o) => o.continuationItemRenderer);
    const cir = item?.continuationItemRenderer;
    return (
      cir?.continuationEndpoint?.continuationCommand?.token ||
      cir?.nextContinuationData?.continuation ||
      null
    );
  }

  function parseTrackItem(renderer) {
    if (!renderer) return null;
    const flex = (renderer.flexColumns || []).map(
      (c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []
    );
    const titleRuns = flex[0] || [];
    const title = runsText(titleRuns);
    if (!title) return null;

    const artists = [];
    let album = null;
    let year = null;
    let plays = null;
    const otherText = [];

    const scanRuns = (runs) => {
      for (const run of runs || []) {
        const be = run.navigationEndpoint?.browseEndpoint;
        const pt = pageType(be);
        if (pt === "MUSIC_PAGE_TYPE_ARTIST" || pt === "MUSIC_PAGE_TYPE_USER_CHANNEL") {
          artists.push({ name: run.text, id: be.browseId, pageType: pt });
        } else if (pt === "MUSIC_PAGE_TYPE_ALBUM") {
          album = { name: run.text, id: be.browseId };
        } else if (run.text && run.text !== "•" && run.text.trim() !== "•") {
          const t = run.text.trim();
          if (/^\d{4}$/.test(t)) year = t;
          else if (/plays|views/i.test(t)) plays = t;
          else if (t !== "•") otherText.push(t);
        }
      }
    };

    for (let i = 1; i < flex.length; i++) scanRuns(flex[i]);

    const durationText =
      renderer.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]
        ?.text || null;

    const videoId =
      renderer.playlistItemData?.videoId ||
      titleRuns[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
      renderer.navigationEndpoint?.watchEndpoint?.videoId ||
      null;

    const setVideoId =
      renderer.playlistItemData?.playlistSetVideoId ||
      findFirst(renderer, (o) => o.setVideoId)?.setVideoId ||
      null;

    const badges = (renderer.badges || []).map((b) => {
      const label =
        b.musicInlineBadgeRenderer?.accessibilityData?.accessibilityData?.label ||
        b.musicInlineBadgeRenderer?.icon?.iconType ||
        null;
      return label;
    }).filter(Boolean);

    const likeButton = findFirst(renderer, (o) => o.likeButtonRenderer)?.likeButtonRenderer;
    const menuJson = JSON.stringify(renderer.menu || {});
    let videoType = null;
    const vtMatch = menuJson.match(/MUSIC_VIDEO_TYPE_[A-Z0-9_]+/);
    if (vtMatch) videoType = vtMatch[0];

    const thumbnails =
      thumbnailsFrom(renderer.thumbnail) ||
      renderer.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
      null;

    return {
      videoId,
      setVideoId,
      title,
      artists,
      album,
      year,
      plays,
      duration: durationText,
      durationSeconds: durationToSeconds(durationText),
      isExplicit: badges.some((b) => /explicit/i.test(b)),
      badges,
      likeStatus: likeButton?.likeStatus || null,
      isAvailable: renderer.musicItemRendererDisplayPolicy !== "MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT",
      videoType,
      thumbnails,
      url: videoId ? `https://music.youtube.com/watch?v=${videoId}` : null,
      secondaryText: otherText.filter((t) => t !== "•"),
    };
  }

  function parseTracksFromResponse(data) {
    const renderers = findAll(data, (o) => o.musicResponsiveListItemRenderer).map(
      (o) => o.musicResponsiveListItemRenderer
    );
    const tracks = [];
    const seen = new Set();
    for (const r of renderers) {
      const track = parseTrackItem(r);
      if (!track) continue;
      const key = `${track.videoId || ""}|${track.setVideoId || ""}|${track.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tracks.push(track);
    }
    return tracks;
  }

  function parsePlaylistHeader(data) {
    const micro = data.microformat?.microformatDataRenderer;
    const header =
      findFirst(data, (o) => o.musicDetailHeaderRenderer)?.musicDetailHeaderRenderer ||
      findFirst(data, (o) => o.musicEditablePlaylistDetailHeaderRenderer)
        ?.musicEditablePlaylistDetailHeaderRenderer ||
      findFirst(data, (o) => o.musicResponsiveHeaderRenderer)?.musicResponsiveHeaderRenderer ||
      findFirst(data, (o) => o.musicImmersiveHeaderRenderer)?.musicImmersiveHeaderRenderer ||
      null;

    const title =
      runsText(header?.title) ||
      runsText(header?.header?.musicDetailHeaderRenderer?.title) ||
      micro?.title ||
      null;

    const description =
      runsText(header?.description) ||
      runsText(header?.header?.musicDetailHeaderRenderer?.description) ||
      micro?.description ||
      null;

    const subtitleRuns =
      header?.subtitle?.runs ||
      header?.secondSubtitle?.runs ||
      header?.header?.musicDetailHeaderRenderer?.subtitle?.runs ||
      [];

    const authorRun = (subtitleRuns || []).find((r) => r.navigationEndpoint?.browseEndpoint);
    const thumbnails =
      thumbnailsFrom(header?.thumbnail) ||
      header?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
      micro?.thumbnail?.thumbnails ||
      null;

    return {
      title,
      description,
      author: authorRun
        ? {
            name: authorRun.text,
            id: authorRun.navigationEndpoint.browseEndpoint.browseId,
          }
        : null,
      subtitle: runsText(subtitleRuns),
      secondSubtitle: runsText(header?.secondSubtitle),
      year: (subtitleRuns || []).map((r) => r.text).find((t) => /^\d{4}$/.test(t)) || null,
      thumbnails,
      urlCanonical: micro?.urlCanonical || null,
      privacy: null,
    };
  }

  function toBrowseId(playlistId) {
    if (!playlistId) return null;
    if (playlistId.startsWith("VL") || playlistId.startsWith("MPRE") || playlistId.startsWith("UC")) {
      return playlistId;
    }
    return `VL${playlistId}`;
  }

  async function browseAll(browseId, { onProgress } = {}) {
    let data = await innertube("browse", { browseId });
    let tracks = parseTracksFromResponse(data);
    let continuation = extractContinuation(data);
    let pages = 1;

    while (continuation) {
      onProgress?.({ phase: "continuation", pages, tracks: tracks.length, browseId });
      const next = await innertube("browse", {}, { continuation });
      const more = parseTracksFromResponse(next);
      tracks = tracks.concat(more);
      continuation = extractContinuation(next);
      pages += 1;
      if (pages > 200) break;
    }

    return { data, tracks, pages };
  }

  function parseLibraryPlaylistCards(data) {
    const items = findAll(data, (o) => o.musicTwoRowItemRenderer).map((o) => o.musicTwoRowItemRenderer);
    const playlists = [];
    for (const item of items) {
      const title = runsText(item.title);
      const playlistId =
        item.navigationEndpoint?.browseEndpoint?.browseId?.replace(/^VL/, "") ||
        item.navigationEndpoint?.watchEndpoint?.playlistId ||
        null;
      if (!playlistId || !title) continue;
      if (/^Explore your favorites$/i.test(title)) continue;
      playlists.push({
        playlistId,
        browseId: toBrowseId(playlistId),
        title,
        subtitle: runsText(item.subtitle),
        thumbnails: thumbnailsFrom(item.thumbnailRenderer || item.thumbnail),
        url: `https://music.youtube.com/playlist?list=${playlistId}`,
      });
    }
    return playlists;
  }

  function parseAlbumCard(item) {
    const title = runsText(item.title);
    const browseId = item.navigationEndpoint?.browseEndpoint?.browseId;
    if (!title || !browseId) return null;
    const artists = [];
    for (const run of item.subtitle?.runs || []) {
      const be = run.navigationEndpoint?.browseEndpoint;
      if (pageType(be) === "MUSIC_PAGE_TYPE_ARTIST") {
        artists.push({ name: run.text, id: be.browseId });
      }
    }
    const year = (item.subtitle?.runs || []).map((r) => r.text).find((t) => /^\d{4}$/.test(t)) || null;
    return {
      browseId,
      title,
      artists,
      year,
      subtitle: runsText(item.subtitle),
      thumbnails: thumbnailsFrom(item.thumbnailRenderer || item.thumbnail),
      url: `https://music.youtube.com/browse/${browseId}`,
    };
  }

  function parseArtistCard(item) {
    const name = runsText(item.title);
    const browseId = item.navigationEndpoint?.browseEndpoint?.browseId;
    if (!name || !browseId) return null;
    return {
      browseId,
      name,
      subscribers: runsText(item.subtitle) || null,
      thumbnails: thumbnailsFrom(item.thumbnailRenderer || item.thumbnail),
      url: `https://music.youtube.com/channel/${browseId}`,
    };
  }

  async function getLibraryPlaylists(onProgress) {
    let data = await innertube("browse", { browseId: "FEmusic_liked_playlists" });
    if (JSON.stringify(data).includes("Sign in to access") || JSON.stringify(data).includes("Sign in to listen")) {
      throw new Error("Not signed in. Open music.youtube.com, sign in, then try again.");
    }
    let playlists = parseLibraryPlaylistCards(data);
    let continuation = extractContinuation(data);
    let pages = 1;
    while (continuation) {
      onProgress?.({ phase: "library-playlists", count: playlists.length, pages });
      const next = await innertube("browse", {}, { continuation });
      playlists = playlists.concat(parseLibraryPlaylistCards(next));
      continuation = extractContinuation(next);
      pages += 1;
      if (pages > 50) break;
    }
    // de-dupe
    const seen = new Set();
    playlists = playlists.filter((p) => {
      if (!p.playlistId || seen.has(p.playlistId)) return false;
      seen.add(p.playlistId);
      return true;
    });
    onProgress?.({ phase: "library-playlists", count: playlists.length, pages });
    return playlists;
  }

  async function getLibraryAlbums(onProgress) {
    const data = await innertube("browse", { browseId: "FEmusic_liked_albums" });
    const items = findAll(data, (o) => o.musicTwoRowItemRenderer).map((o) => o.musicTwoRowItemRenderer);
    const albums = items.map(parseAlbumCard).filter(Boolean);
    onProgress?.({ phase: "library-albums", count: albums.length });
    return albums;
  }

  async function getLibraryArtists(onProgress) {
    const data = await innertube("browse", { browseId: "FEmusic_library_corpus_track_artists" });
    const items = findAll(data, (o) => o.musicTwoRowItemRenderer || o.musicResponsiveListItemRenderer);
    const artists = [];
    for (const wrap of items) {
      const two = wrap.musicTwoRowItemRenderer;
      if (two) {
        const a = parseArtistCard(two);
        if (a) artists.push(a);
        continue;
      }
      const resp = wrap.musicResponsiveListItemRenderer;
      if (resp) {
        const name = runsText(resp.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs);
        const browseId = resp.navigationEndpoint?.browseEndpoint?.browseId;
        if (name && browseId) {
          artists.push({
            browseId,
            name,
            subscribers: runsText(resp.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs),
            thumbnails: thumbnailsFrom(resp.thumbnail),
            url: `https://music.youtube.com/channel/${browseId}`,
          });
        }
      }
    }
    onProgress?.({ phase: "library-artists", count: artists.length });
    return artists;
  }

  async function getPlaylist(playlistId, onProgress) {
    const browseId = toBrowseId(playlistId);
    onProgress?.({ phase: "playlist", browseId, playlistId });
    const { data, tracks, pages } = await browseAll(browseId, { onProgress });
    const header = parsePlaylistHeader(data);
    return {
      id: playlistId.replace(/^VL/, ""),
      browseId,
      ...header,
      trackCount: tracks.length,
      pagesFetched: pages,
      tracks,
      url: `https://music.youtube.com/playlist?list=${playlistId.replace(/^VL/, "")}`,
    };
  }

  async function getAlbum(browseId, onProgress) {
    onProgress?.({ phase: "album", browseId });
    const { data, tracks, pages } = await browseAll(browseId, { onProgress });
    const header = parsePlaylistHeader(data);
    const micro = data.microformat?.microformatDataRenderer;
    const playlistIdMatch = micro?.urlCanonical?.match(/list=([^&]+)/);
    return {
      browseId,
      type: "album",
      ...header,
      playlistId: playlistIdMatch?.[1] || null,
      trackCount: tracks.length,
      pagesFetched: pages,
      tracks,
      url: `https://music.youtube.com/browse/${browseId}`,
    };
  }

  async function getArtist(browseId, onProgress) {
    onProgress?.({ phase: "artist", browseId });
    const data = await innertube("browse", { browseId });
    const header =
      findFirst(data, (o) => o.musicImmersiveHeaderRenderer)?.musicImmersiveHeaderRenderer ||
      findFirst(data, (o) => o.musicVisualHeaderRenderer)?.musicVisualHeaderRenderer ||
      null;
    const shelves = findAll(data, (o) => o.musicShelfRenderer || o.musicCarouselShelfRenderer);
    const topSongs = parseTracksFromResponse(data).slice(0, 20);
    const albums = findAll(data, (o) => o.musicTwoRowItemRenderer)
      .map((o) => parseAlbumCard(o.musicTwoRowItemRenderer))
      .filter(Boolean);

    return {
      browseId,
      type: "artist",
      name: runsText(header?.title) || null,
      description: runsText(header?.description) || null,
      subscribers: runsText(header?.subscriptionButton?.runs) || runsText(header?.monthlyListenerCount) || null,
      thumbnails: thumbnailsFrom(header?.thumbnail) || null,
      topSongs,
      albums: albums.slice(0, 50),
      shelfCount: shelves.length,
      url: `https://music.youtube.com/channel/${browseId}`,
    };
  }

  async function enrichFromTracks(tracks, { enrichAlbums, enrichArtists, onProgress }) {
    const albums = new Map();
    const artists = new Map();
    for (const t of tracks) {
      if (enrichAlbums && t.album?.id) albums.set(t.album.id, t.album);
      if (enrichArtists) {
        for (const a of t.artists || []) {
          if (a.id) artists.set(a.id, a);
        }
      }
    }

    const albumDetails = [];
    const artistDetails = [];
    let i = 0;
    for (const id of albums.keys()) {
      i += 1;
      onProgress?.({ phase: "enrich-album", current: i, total: albums.size, id });
      try {
        albumDetails.push(await getAlbum(id, onProgress));
      } catch (err) {
        albumDetails.push({ browseId: id, error: String(err.message || err) });
      }
      await sleep(120);
    }

    i = 0;
    for (const id of artists.keys()) {
      i += 1;
      onProgress?.({ phase: "enrich-artist", current: i, total: artists.size, id });
      try {
        artistDetails.push(await getArtist(id, onProgress));
      } catch (err) {
        artistDetails.push({ browseId: id, error: String(err.message || err) });
      }
      await sleep(120);
    }

    return { albumDetails, artistDetails };
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function detectCurrentPage() {
    const url = new URL(location.href);
    const list = url.searchParams.get("list");
    const v = url.searchParams.get("v");
    const path = url.pathname;

    if (path.startsWith("/playlist") && list) {
      return { kind: "playlist", id: list };
    }
    if (path.startsWith("/browse/")) {
      const id = path.split("/")[2];
      if (id?.startsWith("MPRE")) return { kind: "album", id };
      return { kind: "browse", id };
    }
    if (path.startsWith("/channel/")) {
      return { kind: "artist", id: path.split("/")[2] };
    }
    if (list) return { kind: "playlist", id: list, videoId: v };
    if (v) return { kind: "watch", id: v };
    return { kind: "home" };
  }

  function flattenTracks(playlists) {
    const rows = [];
    for (const pl of playlists) {
      for (const [index, t] of (pl.tracks || []).entries()) {
        rows.push({
          playlistId: pl.id,
          playlistTitle: pl.title,
          index: index + 1,
          videoId: t.videoId,
          title: t.title,
          artists: (t.artists || []).map((a) => a.name).join("; "),
          artistIds: (t.artists || []).map((a) => a.id).filter(Boolean).join("; "),
          album: t.album?.name || "",
          albumId: t.album?.id || "",
          year: t.year || pl.year || "",
          duration: t.duration || "",
          durationSeconds: t.durationSeconds ?? "",
          isExplicit: t.isExplicit,
          likeStatus: t.likeStatus || "",
          videoType: t.videoType || "",
          plays: t.plays || "",
          url: t.url || "",
          thumbnail: t.thumbnails?.[t.thumbnails.length - 1]?.url || "",
        });
      }
    }
    return rows;
  }

  function toCsv(rows) {
    if (!rows.length) return "";
    const headers = Object.keys(rows[0]);
    const esc = (v) => {
      const s = v == null ? "" : String(v);
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
      return s;
    };
    return [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\n");
  }

  async function exportLibrary(options) {
    const {
      includeLikedSongs = true,
      includeLibraryAlbums = true,
      includeLibraryArtists = true,
      enrichAlbums = false,
      enrichArtists = false,
    } = options || {};

    const onProgress = (p) => post("progress", { progress: p });

    const libraryPlaylists = await getLibraryPlaylists(onProgress);
    const playlists = [];

    if (includeLikedSongs) {
      onProgress({ phase: "liked-songs" });
      try {
        playlists.push(await getPlaylist("LM", onProgress));
      } catch (err) {
        playlists.push({ id: "LM", title: "Liked Songs", error: String(err.message || err), tracks: [] });
      }
    }

    const seenPlaylistIds = new Set(playlists.map((p) => p.id));
    for (const [i, card] of libraryPlaylists.entries()) {
      if (seenPlaylistIds.has(card.playlistId) || card.playlistId === "LM") {
        // Liked Songs already fetched above when includeLikedSongs is on
        if (includeLikedSongs && card.playlistId === "LM") continue;
      }
      onProgress({
        phase: "playlist",
        current: i + 1,
        total: libraryPlaylists.length,
        title: card.title,
        playlistId: card.playlistId,
      });
      try {
        const full = await getPlaylist(card.playlistId, onProgress);
        playlists.push({ ...card, ...full });
        seenPlaylistIds.add(card.playlistId);
      } catch (err) {
        playlists.push({ ...card, error: String(err.message || err), tracks: [] });
      }
      await sleep(150);
    }

    const allTracks = playlists.flatMap((p) => p.tracks || []);
    let libraryAlbums = [];
    let libraryArtists = [];
    if (includeLibraryAlbums) {
      try {
        libraryAlbums = await getLibraryAlbums(onProgress);
      } catch (err) {
        libraryAlbums = [{ error: String(err.message || err) }];
      }
    }
    if (includeLibraryArtists) {
      try {
        libraryArtists = await getLibraryArtists(onProgress);
      } catch (err) {
        libraryArtists = [{ error: String(err.message || err) }];
      }
    }

    let enrichment = { albumDetails: [], artistDetails: [] };
    if (enrichAlbums || enrichArtists) {
      enrichment = await enrichFromTracks(allTracks, { enrichAlbums, enrichArtists, onProgress });
    }

    const exportedAt = new Date().toISOString();
    const payload = {
      exportedAt,
      source: "ytm-metadata-export",
      pageUrl: location.href,
      summary: {
        playlistCount: playlists.length,
        trackCount: allTracks.length,
        uniqueVideoIds: new Set(allTracks.map((t) => t.videoId).filter(Boolean)).size,
        libraryAlbumCount: libraryAlbums.length,
        libraryArtistCount: libraryArtists.length,
        enrichedAlbums: enrichment.albumDetails.length,
        enrichedArtists: enrichment.artistDetails.length,
      },
      playlists,
      libraryAlbums,
      libraryArtists,
      enrichment,
      tracksFlat: flattenTracks(playlists),
    };

    return {
      json: payload,
      csv: toCsv(payload.tracksFlat),
      filenameBase: `ytm-library-metadata-${exportedAt.slice(0, 10)}`,
    };
  }

  async function exportCurrent(options) {
    const onProgress = (p) => post("progress", { progress: p });
    const page = detectCurrentPage();
    let entity;

    if (page.kind === "playlist") entity = await getPlaylist(page.id, onProgress);
    else if (page.kind === "album") entity = await getAlbum(page.id, onProgress);
    else if (page.kind === "artist") entity = await getArtist(page.id, onProgress);
    else throw new Error(`Open a playlist, album, or artist page first (now: ${page.kind})`);

    let enrichment = { albumDetails: [], artistDetails: [] };
    if ((options?.enrichAlbums || options?.enrichArtists) && entity.tracks) {
      enrichment = await enrichFromTracks(entity.tracks, {
        enrichAlbums: !!options.enrichAlbums,
        enrichArtists: !!options.enrichArtists,
        onProgress,
      });
    }

    const exportedAt = new Date().toISOString();
    const playlists = entity.tracks ? [entity] : [];
    const payload = {
      exportedAt,
      source: "ytm-metadata-export",
      page,
      pageUrl: location.href,
      entity,
      enrichment,
      tracksFlat: flattenTracks(playlists),
    };

    const safe = (entity.title || entity.name || page.id || "export").replace(/[^\w.-]+/g, "_").slice(0, 60);
    return {
      json: payload,
      csv: toCsv(payload.tracksFlat),
      filenameBase: `ytm-${page.kind}-${safe}-${exportedAt.slice(0, 10)}`,
    };
  }

  // The user's own uploads (Library > Uploads > Songs). On YouTube these videos belong to the
  // placeholder "Music Library Uploads" channel, so this list is the only place their real
  // artist / album live. Columns: title, artist, album; duration in the fixed column.
  async function getUploads(onProgress) {
    const parse = (data) => {
      const out = [];
      for (const { musicResponsiveListItemRenderer: r } of findAll(data, (o) => o.musicResponsiveListItemRenderer)) {
        const t = parseTrackItem(r);
        if (!t?.videoId) continue;
        const col = (i) =>
          runsText(r.flexColumns?.[i]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs).trim();
        out.push({
          videoId: t.videoId,
          title: t.title,
          artist: col(1),
          album: col(2),
          duration_ms: (t.durationSeconds || 0) * 1000,
        });
      }
      return out;
    };
    const nextToken = (data) => {
      const cmd = extractContinuation(data);
      if (cmd) return { continuation: cmd };
      const old = findFirst(data, (o) => o.nextContinuationData)?.nextContinuationData?.continuation;
      return old ? { ctoken: old } : null;
    };
    let data = await innertube("browse", { browseId: "FEmusic_library_privately_owned_tracks" });
    const byId = new Map(parse(data).map((t) => [t.videoId, t]));
    let next = nextToken(data);
    let pages = 1;
    while (next && pages < 400) {
      onProgress?.({ phase: "uploads", pages, tracks: byId.size });
      data = await innertube("browse", {}, next);
      for (const t of parse(data)) byId.set(t.videoId, t);
      next = nextToken(data);
      pages += 1;
      await sleep(150);
    }
    onProgress?.({ phase: "uploads", pages, tracks: byId.size });
    return { tracks: [...byId.values()], pages };
  }

  // Lean track list for the local download queue: one row per videoId with every
  // playlist it appears in. scope "library" walks all playlists (+ Liked Songs),
  // "current" the open playlist/album/artist page.
  async function exportForQueue(scope) {
    let playlists;
    if (scope === "library") {
      const res = await exportLibrary({
        includeLikedSongs: true,
        includeLibraryAlbums: false,
        includeLibraryArtists: false,
      });
      playlists = res.json.playlists || [];
    } else {
      const res = await exportCurrent({});
      const entity = res.json.entity || {};
      const tracks = entity.tracks || entity.topSongs;
      playlists = tracks ? [{ ...entity, tracks }] : [];
    }
    const byId = new Map();
    for (const pl of playlists) {
      for (const t of pl.tracks || []) {
        if (!t.videoId || t.isAvailable === false) continue;
        const row = byId.get(t.videoId) || {
          videoId: t.videoId,
          title: t.title || "",
          artist: (t.artists || []).map((a) => a.name).filter(Boolean).join(", "),
          album: t.album?.name || (pl.type === "album" ? pl.title : "") || "",
          duration_ms: (t.durationSeconds || 0) * 1000,
          videoType: t.videoType || "",
          playlists: [],
        };
        const name = pl.title || pl.name;
        if (name && !pl.type && !row.playlists.includes(name)) row.playlists.push(name);
        byId.set(t.videoId, row);
      }
    }
    return { tracks: [...byId.values()], playlistCount: playlists.length };
  }

  window.addEventListener("message", async (event) => {
    if (event.source !== window || window.__YTM_META_BRIDGE__ !== VERSION) return;
    const msg = event.data;
    if (!msg || msg.source !== CHANNEL || msg.direction !== "to-page") return;
    const requestId = msg.requestId;

    try {
      if (msg.type === "ping") {
        post("pong", { requestId, ok: true, page: detectCurrentPage(), href: location.href });
        return;
      }
      if (msg.type === "export-library") {
        const result = await exportLibrary(msg.options || {});
        post("export-result", { requestId, ok: true, result });
        return;
      }
      if (msg.type === "export-current") {
        const result = await exportCurrent(msg.options || {});
        post("export-result", { requestId, ok: true, result });
        return;
      }
      if (msg.type === "export-queue") {
        const result = await exportForQueue(msg.options?.scope);
        post("export-result", { requestId, ok: true, result });
        return;
      }
      if (msg.type === "export-uploads") {
        const result = await getUploads((p) => post("progress", { progress: p }));
        post("export-result", { requestId, ok: true, result });
        return;
      }
      post("export-result", { requestId, ok: false, error: `Bridge ${VERSION} does not know "${msg.type}"` });
    } catch (err) {
      post("export-result", { requestId, ok: false, error: String(err.message || err) });
    }
  });

  post("ready", { href: location.href, page: detectCurrentPage() });
})();

