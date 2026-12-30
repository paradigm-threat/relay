/**
 * Clevertree Music library sheet — current queue + catalog browser.
 * Host (ct-music) owns playback and localStorage; this module is chrome only.
 *
 * ClevertreeMusicLibrary.mount(el, opts) → { destroy, render, setQueue, setIndex }
 * opts: {
 *   queue, index,
 *   catalogUrl, facetsUrl, featuredUrl,
 *   savedPlaylists: [{id,name,tracks:[]}],
 *   pins: ["playlist facet", …],
 *   onQueueChange(queue, index),
 *   onPlaylistsChange(list),
 *   onPinsChange(pins),
 *   onPlayTrack(track, index),
 *   onClose()
 * }
 *
 * ClevertreeMusicLibrary.browse — grouping and filters (artists / albums / genres /
 * playlists / search / applyPath) run in ct-music-core (WASM, ../components/music/music-core.js),
 * the same code as Android and desktop. Call after `ready()`; `mount` waits on its own.
 */
(function (root) {
  "use strict";

  var STYLE_ID = "ct-music-library-style";
  var CSS =
    ".ct-music-sheet{display:flex;flex-direction:column;gap:10px;min-height:280px;max-height:min(70vh,640px);font:inherit;color:inherit}" +
    ".ct-music-sheet-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}" +
    ".ct-music-pane-head{display:flex;align-items:center;gap:8px;padding:4px 8px 4px 10px;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);background:color-mix(in srgb,currentColor 5%,transparent)}" +
    ".ct-music-pane-head h4{flex:1;padding:4px 0;border:0;background:none}" +
    ".ct-music-sheet-head:empty{display:none}" +
    ".ct-music-offline{padding:6px 10px;border-radius:6px;background:var(--ct-music-offline-bg,#382f1d);color:var(--ct-music-offline-fg,#f5d08a);font-size:0.82rem;display:flex;align-items:center;justify-content:space-between;gap:8px}" +
    ".ct-music-offline[hidden]{display:none}" +
    ".ct-music-acts button.is-on{background:var(--ct-selection-fill,#21412e);color:var(--ct-selection-text,#e2f6e7)}" +
    ".ct-music-hide-disliked{display:inline-flex;align-items:center;gap:4px;font-size:0.8rem;cursor:pointer;white-space:nowrap}" +
    ".ct-music-lan-form[hidden],.ct-music-pane-tools[hidden]{display:none}" +
    ".ct-music-tabs{display:inline-flex;gap:4px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:8px;padding:2px}" +
    ".ct-music-tabs button{border:0;background:transparent;border-radius:6px;padding:4px 10px;font-size:0.85rem}" +
    ".ct-music-tabs button[aria-selected=true]{background:var(--ct-action-primary,#337d56);color:var(--ct-action-primary-fg,#fff)}" +
    ".ct-music-ic{width:16px;height:16px;flex-shrink:0;display:block}" +
    ".ct-music-browse{position:relative;display:flex;gap:4px;padding:6px 8px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-browse[hidden],.ct-music-sched-tools[hidden],.ct-music-panesw[hidden]{display:none}" +
    ".ct-music-browse button{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:0 12px;border-radius:6px;border:1px solid var(--ct-line-control,color-mix(in srgb,currentColor 25%,transparent));background:transparent;color:inherit;font:inherit;font-size:0.85rem;cursor:pointer;white-space:nowrap}" +
    ".ct-music-browse button:hover{background:var(--ct-action-ghost-hover,color-mix(in srgb,currentColor 10%,transparent))}" +
    ".ct-music-browse button[aria-selected=true]{background:var(--ct-action-primary,#337d56);border-color:var(--ct-action-primary,#337d56);color:var(--ct-action-primary-fg,#fff)}" +
    ".ct-music-sched-tools{display:flex;align-items:center;gap:6px;padding:6px 8px;flex-wrap:wrap;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-sched-tools button,.ct-music-sched-tools input{appearance:none;border:1px solid var(--ct-line-control,color-mix(in srgb,currentColor 25%,transparent));background:transparent;color:inherit;border-radius:6px;min-height:32px;padding:0 10px;font:inherit;cursor:pointer}" +
    ".ct-music-sched-tools input{color-scheme:inherit}" +
    ".ct-music-sched-tools button[aria-pressed=true]{background:var(--ct-selection-fill,#21412e);color:var(--ct-selection-text,#e2f6e7)}" +
    ".ct-music-sched-tz{font-size:0.75rem;color:var(--ct-content-secondary,inherit)}" +
    ".ct-music-panesw{display:none;gap:4px;padding:2px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:8px}" +
    ".ct-music-panesw button{flex:1;min-height:40px;border:0;background:transparent;color:inherit;border-radius:6px;font:inherit;cursor:pointer}" +
    ".ct-music-panesw button[aria-selected=true]{background:var(--ct-action-primary,#337d56);color:var(--ct-action-primary-fg,#fff)}" +
    ".ct-music-sheet.is-narrow .ct-music-panesw{display:flex}" +
    ".ct-music-sheet.is-narrow .ct-music-panes{grid-template-columns:1fr;grid-template-rows:1fr}" +
    ".ct-music-sheet.is-narrow .ct-music-pane.is-off{display:none}" +
    ".ct-music-sheet.is-narrow .ct-music-list li{flex-wrap:wrap;min-height:48px}" +
    ".ct-music-sheet.is-narrow .ct-music-list li>.ct-music-acts{width:100%;justify-content:flex-end}" +
    ".ct-music-sheet.is-narrow .ct-music-acts button{min-height:32px;min-width:32px}" +
    ".ct-music-sheet.is-narrow .ct-music-browse button,.ct-music-sheet.is-narrow .ct-music-tabs button{min-height:40px}" +
    ".ct-music-drag{display:inline-flex;align-items:center;justify-content:center;width:24px;min-height:32px;align-self:center;cursor:grab;touch-action:none;color:var(--ct-content-secondary,inherit);flex-shrink:0}" +
    ".ct-music-list li.is-dragging{opacity:0.5}" +
    ".ct-music-list li.is-drop-before{box-shadow:inset 0 2px 0 var(--ct-focus-ring,#72b487)}" +
    ".ct-music-list li.is-drop-after{box-shadow:inset 0 -2px 0 var(--ct-focus-ring,#72b487)}" +
    ".ct-music-acts button[aria-disabled=true]{cursor:not-allowed;color:var(--ct-content-disabled,inherit);background:transparent;border:1px dashed color-mix(in srgb,currentColor 30%,transparent)}" +
    ".ct-music-lan-form{display:flex;gap:6px;padding:6px 8px;flex-wrap:wrap;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-lan-form input{flex:1;min-width:160px;border:1px solid color-mix(in srgb,currentColor 20%,transparent);background:transparent;color:inherit;border-radius:6px;padding:5px 8px;font:inherit}" +
    ".ct-music-lan-form button{appearance:none;border:1px solid color-mix(in srgb,currentColor 20%,transparent);background:transparent;color:inherit;border-radius:6px;padding:4px 10px;font:inherit;cursor:pointer}" +
    ".ct-music-sheet-head h3{margin:0;font-size:1rem;font-weight:600;flex:1}" +
    ".ct-music-sheet-head button{appearance:none;border:1px solid color-mix(in srgb,currentColor 22%,transparent);background:color-mix(in srgb,currentColor 6%,transparent);color:inherit;border-radius:6px;padding:4px 10px;font:inherit;cursor:pointer}" +
    ".ct-music-sheet-head button:hover{background:color-mix(in srgb,currentColor 12%,transparent)}" +
    ".ct-music-panes{display:grid;grid-template-columns:minmax(140px,0.9fr) minmax(180px,1.2fr);gap:10px;min-height:0;flex:1;overflow:hidden}" +
    ".ct-music-pane{display:flex;flex-direction:column;min-height:0;border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:8px;overflow:hidden}" +
    ".ct-music-pane h4{margin:0;padding:8px 10px;font-size:0.85rem;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);background:color-mix(in srgb,currentColor 5%,transparent)}" +
    ".ct-music-pane-tools{display:flex;gap:6px;padding:6px 8px;flex-wrap:wrap;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-pane-tools input[type=search]{flex:1;min-width:120px;border:1px solid color-mix(in srgb,currentColor 20%,transparent);background:transparent;color:inherit;border-radius:6px;padding:5px 8px;font:inherit}" +
    ".ct-music-pane-tools select,.ct-music-pane-tools button{appearance:none;border:1px solid color-mix(in srgb,currentColor 20%,transparent);background:transparent;color:inherit;border-radius:6px;padding:4px 8px;font:inherit;cursor:pointer}" +
    ".ct-music-nav{display:flex;align-items:center;gap:6px;padding:4px 8px;flex-wrap:wrap;font-size:0.8rem;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-nav[hidden],.ct-music-group-head[hidden]{display:none}" +
    ".ct-music-nav button{appearance:none;border:1px solid color-mix(in srgb,currentColor 20%,transparent);background:transparent;color:inherit;border-radius:6px;padding:2px 8px;font:inherit;cursor:pointer}" +
    ".ct-music-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:2px;list-style:none;margin:0;padding:0;min-width:0}" +
    ".ct-music-crumbs li+li::before{content:'›';opacity:0.6;padding:0 4px}" +
    ".ct-music-crumbs button{border:0;padding:1px 4px;text-decoration:underline}" +
    ".ct-music-crumbs [aria-current]{font-weight:600}" +
    ".ct-music-group-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-group-head .ct-music-meta{flex:1;min-width:0}" +
    ".ct-music-group-head strong{display:block;font-size:0.95rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ct-music-group-head .ct-music-sub{font-size:0.75rem;opacity:0.75}" +
    ".ct-music-acts{display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap}" +
    ".ct-music-acts button{appearance:none;border:0;background:color-mix(in srgb,currentColor 10%,transparent);color:inherit;border-radius:4px;padding:2px 6px;font-size:0.75rem;cursor:pointer}" +
    ".ct-music-list{list-style:none;margin:0;padding:0;overflow:auto;flex:1}" +
    ".ct-music-list li{display:flex;align-items:flex-start;gap:6px;padding:6px 8px;border-bottom:1px solid color-mix(in srgb,currentColor 8%,transparent);cursor:pointer}" +
    ".ct-music-list li:hover{background:color-mix(in srgb,currentColor 7%,transparent)}" +
    ".ct-music-list li.is-active{background:var(--ct-selection-fill,#21412e);color:var(--ct-selection-text,inherit)}" +
    ".ct-music-list li.is-unavailable{opacity:0.55}" +
    ".ct-music-avail{display:inline-block;font-size:0.65rem;line-height:1;padding:2px 5px;margin-top:2px;border-radius:999px;border:1px solid color-mix(in srgb,currentColor 25%,transparent);opacity:0.85}" +
    ".ct-music-avail:empty{display:none}" +
    ".ct-music-avail[data-s=ready]{border-color:#3f9b5f;color:#6ccf8c}" +
    ".ct-music-avail[data-s=peer],.ct-music-avail[data-s=ipfs],.ct-music-avail[data-s=fetching]{border-color:#4a86c8;color:#8fbbe8}" +
    ".ct-music-avail[data-s=missing]{border-color:#c0504d;color:#f08a87;opacity:1}" +
    ".ct-music-avail-sum{display:flex;gap:8px;align-items:center;padding:4px 8px;font-size:0.75rem;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent)}" +
    ".ct-music-avail-sum[hidden],.ct-music-avail-sum button[hidden]{display:none}" +
    ".ct-music-avail-sum button{appearance:none;border:1px solid color-mix(in srgb,currentColor 20%,transparent);background:transparent;color:inherit;border-radius:6px;padding:2px 8px;font:inherit;cursor:pointer}" +
    ".ct-music-list .ct-music-meta{flex:1;min-width:0}" +
    ".ct-music-list .ct-music-title{display:block;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ct-music-list .ct-music-sub{display:block;font-size:0.75rem;opacity:0.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".ct-music-open{appearance:none;border:0;background:none;color:inherit;font:inherit;text-align:start;padding:0;cursor:pointer;flex:1;min-width:0;display:flex;gap:6px;align-items:flex-start}" +
    ".ct-music-sheet button:focus-visible,.ct-music-sheet select:focus-visible,.ct-music-sheet input:focus-visible{outline:2px solid var(--ct-focus-ring,#72b487);outline-offset:1px}" +
    ".ct-music-status{padding:6px 10px;font-size:0.8rem;opacity:0.8}" +
    ".ct-music-detail{padding:8px 10px;font-size:0.8rem;border-top:1px solid color-mix(in srgb,currentColor 12%,transparent);max-height:120px;overflow:auto}" +
    ".ct-music-cover{width:48px;height:48px;border-radius:4px;background:color-mix(in srgb,currentColor 12%,transparent);flex-shrink:0}" +
    ".ct-music-list li.ct-music-slot{align-items:center;font-weight:600;background:color-mix(in srgb,currentColor 4%,transparent)}" +
    ".ct-music-list li.ct-music-slot.is-live{background:var(--ct-selection-fill,#21412e);color:var(--ct-selection-text,inherit);box-shadow:inset 0 2px 0 var(--ct-progress-fill,#83c99a)}" +
    ".ct-music-slot-at{font-family:ui-monospace,monospace;font-size:0.95rem}" +
    ".ct-music-list li.ct-music-sched-item{padding-inline-start:28px;align-items:center}" +
    ".ct-music-tag{display:inline-block;border:1px solid color-mix(in srgb,currentColor 30%,transparent);border-radius:999px;padding:0 6px;margin-inline-start:6px;font-size:0.7rem;font-weight:500}" +
    ".ct-music-tag.is-now{background:var(--ct-action-primary,#337d56);border-color:var(--ct-action-primary,#337d56);color:var(--ct-action-primary-fg,#fff)}" +
    ".ct-music-list li.ct-music-section{cursor:default;padding:8px 8px 4px;font-size:0.75rem;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;opacity:0.8}" +
    ".ct-music-list li.ct-music-section:hover{background:none}" +
    ".ct-music-acts button[aria-pressed=true]{background:var(--ct-selection-fill,#21412e);color:var(--ct-selection-text,#e2f6e7)}";

  /* ---------- Pure browse grouping (shared with Rust / Kotlin fixtures) ---------- */

  function str(v) {
    return v == null ? "" : String(v);
  }

  /* ---------- ct-music-core (WASM) ---------- */

  var CORE_URL = (function () {
    if (root.CLEVERTREE_MUSIC_CORE_SRC) return String(root.CLEVERTREE_MUSIC_CORE_SRC);
    var s = typeof document !== "undefined" ? document.currentScript : null;
    return s && s.src ? new URL("./music-core.js", s.src).href : "/assets/components/music/music-core.js";
  })();
  var coreLoading = null;

  /** Resolves once ClevertreeMusicCore can answer `call` synchronously. */
  function coreReady() {
    if (root.ClevertreeMusicCore) return root.ClevertreeMusicCore.ready();
    if (!coreLoading) {
      coreLoading = new Promise(function (resolve, reject) {
        var tag = document.createElement("script");
        tag.src = CORE_URL;
        tag.onload = resolve;
        tag.onerror = function () {
          coreLoading = null;
          reject(new Error("music-core.js failed to load"));
        };
        document.head.appendChild(tag);
      }).then(function () {
        return root.ClevertreeMusicCore.ready();
      });
    }
    return coreLoading;
  }

  function core(op, input) {
    return root.ClevertreeMusicCore.call(op, input);
  }

  /** #clevos-music status dot (../components/music/music-channel.js), loaded once. */
  var channelLoading = null;
  function channelReady() {
    if (root.ClevertreeMusicChannel) return Promise.resolve(root.ClevertreeMusicChannel);
    if (!channelLoading) {
      channelLoading = new Promise(function (resolve, reject) {
        var tag = document.createElement("script");
        tag.src = CORE_URL.replace(/[^/]*$/, "music-channel.js");
        tag.onload = function () {
          resolve(root.ClevertreeMusicChannel);
        };
        tag.onerror = function () {
          channelLoading = null;
          reject(new Error("music-channel.js failed to load"));
        };
        document.head.appendChild(tag);
      });
    }
    return channelLoading;
  }

  function randomSeed() {
    return Math.floor(Math.random() * 4294967296);
  }

  /*
   * Rows are track objects of a catalog loaded into the core under a handle; the core works on
   * row indices. Rows from anywhere else are loaded as a scratch catalog first.
   */
  var rowOf = typeof WeakMap !== "undefined" ? new WeakMap() : null;
  var catalogTracks = {};

  function registerCatalog(handle, tracks) {
    catalogTracks[handle] = tracks;
    tracks.forEach(function (t, i) {
      rowOf.set(t, { h: handle, i: i });
    });
  }

  function catalogCall(handle, op, input) {
    input.handle = handle;
    try {
      return core(op, input);
    } catch (e) {
      if (String(e.message).indexOf("unknown catalog") < 0) throw e;
      core("catalog.load", { handle: handle, tracks: catalogTracks[handle] });
      return core(op, input);
    }
  }

  /** → { handle, idx } for rows, or null for an empty list. */
  function locate(rows) {
    if (!rows.length) return null;
    var first = rowOf.get(rows[0]);
    var idx = [];
    for (var i = 0; first && i < rows.length; i++) {
      var r = rowOf.get(rows[i]);
      if (!r || r.h !== first.h) break;
      idx.push(r.i);
    }
    if (first && idx.length === rows.length) return { handle: first.h, idx: idx };
    core("catalog.load", { handle: "scratch", tracks: rows });
    catalogTracks.scratch = rows;
    return { handle: "scratch", idx: rows.map(function (_, i) { return i; }), scratch: true };
  }

  function pick(handle, idx) {
    var tracks = catalogTracks[handle];
    return idx.map(function (i) {
      return tracks[i];
    });
  }

  function group(rows, by) {
    var at = locate(rows);
    if (!at) return [];
    return catalogCall(at.handle, "catalog.group", { rows: at.idx, by: by }).map(function (g) {
      g.tracks = pick(at.handle, g.rows);
      delete g.rows;
      return g;
    });
  }

  function filterRows(rows, input) {
    var at = locate(rows);
    if (!at) return [];
    input.rows = at.idx;
    return pick(at.handle, catalogCall(at.handle, "catalog.filter", input));
  }

  /** → [{ name, albums: count, tracks: [row] }] */
  function artists(rows) {
    return group(rows, "artists");
  }

  /** → [{ album, artist, tracks: [row] }] grouped by (album, artist key). */
  function albums(rows) {
    return group(rows, "albums").map(function (g) {
      return { album: g.name, artist: g.artist, tracks: g.tracks };
    });
  }

  /** → [{ name, artists: count, tracks: [row] }]; multi-genre tracks appear in each. */
  function genres(rows) {
    return group(rows, "genres");
  }

  /** → [{ name, tracks: [row] }] sorted by track count desc, then name. */
  function playlists(rows) {
    return group(rows, "playlists").map(function (g) {
      return { name: g.name, tracks: g.tracks };
    });
  }

  function search(rows, q) {
    return filterRows(rows, { query: str(q) });
  }

  function byGenre(rows, g) {
    return filterRows(rows, { steps: [{ kind: "genre", value: g }] });
  }

  function byArtist(rows, a) {
    return filterRows(rows, { steps: [{ kind: "artist", value: a }] });
  }

  function byAlbum(rows, album, artist) {
    return filterRows(rows, { steps: [{ kind: "album", value: album, artist: artist }] });
  }

  function byPlaylist(rows, p) {
    return filterRows(rows, { steps: [{ kind: "playlist", value: p }] });
  }

  /* Permanent address <repo>:<id> (e.g. clevos-music:42). `id` on a row is the storage key; the
     permanent number is `pid`, the address is `ref`. A row merged from another repo keeps the loser's
     address in `alt_refs`. */
  var REF_RE = /^([a-z0-9][a-z0-9-]*):([1-9][0-9]*)$/;

  function parseRef(ref) {
    var m = REF_RE.exec(str(ref).trim());
    return m ? { repo: m[1], id: parseInt(m[2], 10) } : null;
  }

  function refsOf(t) {
    var out = [];
    if (t && t.ref) out.push(t.ref);
    ((t && t.alt_refs) || []).forEach(function (r) {
      out.push(r);
    });
    return out;
  }

  function byRef(rows, ref) {
    if (!parseRef(ref)) return null;
    for (var i = 0; i < rows.length; i++) {
      if (refsOf(rows[i]).indexOf(ref) >= 0) return rows[i];
    }
    return null;
  }

  /**
   * Stack of drill filters, applied in order. Steps:
   * {search}, {playlist}, {genre}, {artist}, {album, artist}.
   */
  function applyPath(rows, path) {
    var steps = [];
    (path || []).forEach(function (s) {
      if (!s) return;
      if (s.search != null) steps.push({ kind: "search", value: str(s.search) });
      else if (s.playlist != null) steps.push({ kind: "playlist", value: s.playlist });
      else if (s.genre != null) steps.push({ kind: "genre", value: s.genre });
      else if (s.album != null) steps.push({ kind: "album", value: s.album, artist: s.artist || "" });
      else if (s.artist != null) steps.push({ kind: "artist", value: s.artist });
    });
    return steps.length ? filterRows(rows, { steps: steps }) : rows;
  }

  var browse = {
    UNKNOWN_ARTIST: "Unknown artist",
    UNKNOWN_ALBUM: "Unknown album",
    UNKNOWN_GENRE: "Unknown genre",
    artists: artists,
    albums: albums,
    genres: genres,
    playlists: playlists,
    search: search,
    byGenre: byGenre,
    byArtist: byArtist,
    byAlbum: byAlbum,
    byPlaylist: byPlaylist,
    parseRef: parseRef,
    refsOf: refsOf,
    byRef: byRef,
    applyPath: applyPath,
  };

  /* ---------- DOM ---------- */

  function ensureStyle() {
    if (typeof document === "undefined") return;
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  var SPRITE_URL = CORE_URL.replace(/[^/]*$/, "icons/sprite.svg");

  function icon(name) {
    return '<svg class="ct-music-ic" aria-hidden="true" viewBox="0 0 24 24"><use href="' + SPRITE_URL + "#ct-" + name + '"></use></svg>';
  }

  function isFeaturedFacet(list, name) {
    return (list || []).some(function (e) {
      return e && e.kind !== "m3u" && e.facet === name;
    });
  }

  /* ---------- Offline copies (Cache Storage, shared with ct-music playback) ---------- */

  var CACHE_NAME = "ct-music-cache-v1";
  var DOWNLOADS_KEY = "ct.music.downloads.v1";
  var NOCORS_KEY = "ct.music.nocors.v1";
  var PLAYER_TAB_ORDER_KEY = "clevertree.music.macos-tab-order.v1";

  function cacheKey(u) {
    try {
      return new URL(str(u)).href;
    } catch (e) {
      return str(u);
    }
  }

  function readStore(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return v && typeof v === "object" ? v : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeStore(key, v) {
    try {
      localStorage.setItem(key, JSON.stringify(v));
      return true;
    } catch (e) {
      return false;
    }
  }


  function restorePlayerTabOrder(modes) {
    var saved = readStore(PLAYER_TAB_ORDER_KEY, []);
    if (!Array.isArray(saved)) return modes;
    var remaining = new Map(modes.map(function (mode) { return [mode[0], mode]; }));
    var ordered = [];
    saved.forEach(function (id) {
      if (remaining.has(id)) {
        ordered.push(remaining.get(id));
        remaining.delete(id);
      }
    });
    return ordered.concat(Array.from(remaining.values()));
  }

  function enablePlayerTabReorder(host, rail, buttons) {
    var status = document.createElement("span");
    status.className = "ct-tab-order-status";
    status.setAttribute("role", "status");
    host.append(status);
    var drag, target, frame, dialog, suppressClick;

    function tabFrom(event) {
      var tab = event.target.closest("[data-player-tab]");
      return tab && rail.contains(tab) ? tab : null;
    }

    function move(tab, index) {
      var from = buttons.indexOf(tab);
      if (from === index || index < 0 || index >= buttons.length) return;
      buttons.splice(from, 1);
      buttons.splice(index, 0, tab);
      rail.insertBefore(tab, buttons[index + 1] || null);
      var saved = writeStore(PLAYER_TAB_ORDER_KEY, buttons.map(function (button) { return button.dataset.playerTab; }));
      tab.focus({ preventScroll: true });
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
      status.textContent = tab.textContent + " moved to " + (index + 1) + " of " + buttons.length +
        (saved ? "." : ". The order could not be saved.");
    }

    function markDrop() {
      if (target) delete target.dataset.tabDrop;
      var siblings = buttons.filter(function (button) { return button !== drag.tab; });
      var next = siblings.find(function (button) {
        var rect = button.getBoundingClientRect();
        return drag.x < rect.left + rect.width / 2;
      });
      target = next || siblings[siblings.length - 1];
      target.dataset.tabDrop = next ? "before" : "after";
      return next ? siblings.indexOf(next) : siblings.length;
    }

    function scrollWhileDragging() {
      var bounds = rail.getBoundingClientRect();
      var delta = drag.x < bounds.left + 24 ? -8 : drag.x > bounds.right - 24 ? 8 : 0;
      var before = rail.scrollLeft;
      if (delta) rail.scrollLeft += delta;
      if (rail.scrollLeft === before) {
        frame = 0;
        return;
      }
      markDrop();
      frame = requestAnimationFrame(scrollWhileDragging);
    }

    function clearDrop() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (target) delete target.dataset.tabDrop;
      target = null;
    }

    function endDrag() {
      clearDrop();
      if (!drag) return;
      var finished = drag;
      drag = null;
      finished.events.abort();
      finished.tab.classList.remove("is-dragging");
      if (finished.tab.hasPointerCapture(finished.id)) finished.tab.releasePointerCapture(finished.id);
    }

    function showMoveOptions(tab) {
      if (dialog) return;
      var index = buttons.indexOf(tab);
      dialog = document.createElement("dialog");
      dialog.className = "ct-playlist-dialog ct-tab-move-dialog";
      dialog.setAttribute("aria-label", "Move " + tab.textContent);
      dialog.innerHTML = '<h3 tabindex="-1"></h3><form method="dialog"><div>' +
        '<button value="left">Move left</button><button value="right">Move right</button>' +
        '<button value="cancel">Cancel</button></div></form>';
      var title = dialog.querySelector("h3");
      title.textContent = "Move " + tab.textContent;
      dialog.querySelector('[value="left"]').disabled = index === 0;
      dialog.querySelector('[value="right"]').disabled = index === buttons.length - 1;
      dialog.addEventListener("close", function () {
        var action = dialog.returnValue;
        dialog.remove();
        dialog = null;
        tab.focus();
        if (action === "left" || action === "right") move(tab, index + (action === "left" ? -1 : 1));
      }, { once: true });
      host.append(dialog);
      dialog.showModal();
      title.focus();
    }

    buttons.forEach(function (tab) {
      tab.classList.add("ct-tab-reorderable");
      tab.title = "Drag to reorder, or open the tab’s context menu";
      tab.setAttribute("aria-keyshortcuts", "Alt+Shift+ArrowLeft Alt+Shift+ArrowRight Shift+F10");
    });
    rail.addEventListener("contextmenu", function (event) {
      var tab = tabFrom(event);
      if (!tab) return;
      event.preventDefault();
      showMoveOptions(tab);
    });
    rail.addEventListener("keydown", function (event) {
      var tab = tabFrom(event);
      if (!tab) return;
      if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        showMoveOptions(tab);
      } else if (event.altKey && event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        move(tab, buttons.indexOf(tab) + (event.key === "ArrowLeft" ? -1 : 1));
      }
    });
    function insideRail(event) {
      var bounds = rail.getBoundingClientRect();
      return event.clientX >= bounds.left && event.clientX < bounds.right &&
        event.clientY >= bounds.top && event.clientY < bounds.bottom;
    }

    // The desktop window owns native drag-and-drop for Finder file imports.
    rail.addEventListener("pointerdown", function (event) {
      suppressClick = false;
      var tab = tabFrom(event);
      if (!tab || drag || !event.isPrimary || event.pointerType === "touch" || event.button !== 0 || event.ctrlKey) return;
      var events = new AbortController();
      drag = { tab: tab, id: event.pointerId, startX: event.clientX, x: event.clientX, moving: false, events: events };
      var options = { signal: events.signal };
      root.addEventListener("pointermove", dragMove, options);
      root.addEventListener("pointerup", dragRelease, options);
      root.addEventListener("pointercancel", dragCancel, options);
      root.addEventListener("lostpointercapture", dragCancel, options);
      root.addEventListener("blur", cancelDrag, options);
      tab.setPointerCapture(event.pointerId);
    });
    function dragMove(event) {
      if (!drag || event.pointerId !== drag.id) return;
      if (!(event.buttons & 1)) {
        cancelDrag();
        return;
      }
      drag.x = event.clientX;
      if (!drag.moving) {
        if (Math.abs(drag.x - drag.startX) < 5) return;
        drag.moving = suppressClick = true;
        drag.tab.classList.add("is-dragging");
        status.textContent = "Moving " + drag.tab.textContent + " from position " + (buttons.indexOf(drag.tab) + 1) + ".";
      }
      if (!insideRail(event)) {
        clearDrop();
        return;
      }
      markDrop();
      if (!frame) frame = requestAnimationFrame(scrollWhileDragging);
    }

    function cancelDrag() {
      if (drag?.moving) status.textContent = "Tab move cancelled.";
      endDrag();
    }

    function dragRelease(event) {
      if (!drag || event.pointerId !== drag.id) return;
      if (!drag.moving || !insideRail(event)) {
        cancelDrag();
        return;
      }
      drag.x = event.clientX;
      var tab = drag.tab;
      var index = markDrop();
      endDrag();
      if (index === buttons.indexOf(tab)) status.textContent = tab.textContent + " remains at position " + (index + 1) + ".";
      else move(tab, index);
    }

    function dragCancel(event) {
      if (drag && event.pointerId === drag.id) cancelDrag();
    }

    rail.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || !drag) return;
      event.preventDefault();
      cancelDrag();
    });
    rail.addEventListener("click", function (event) {
      if (!suppressClick || !event.detail) return;
      suppressClick = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    return function () {
      endDrag();
      if (dialog) dialog.remove();
    };
  }

  function hostOf(u) {
    try {
      return new URL(u).host;
    } catch (e) {
      return "";
    }
  }

  /* ---------- availability (docs/MUSIC_SYNC.md) ----------
   * Per track: ready (on this device), online (a catalog source answers), peer / ipfs (fetchable), fetching,
   * missing. The ladder is the Rust core's `sync.resolve`; this file only gathers facts (cheap HEAD probes in the
   * browser; the native app answers with its own cache, peers and Kubo via `ct_sync_facts`). */
  var PROBE_TTL_MS = 10 * 60 * 1000;
  var probeMemo = {};
  var AVAIL_LABEL = { ready: "Ready", online: "Online", peer: "On a peer", ipfs: "On IPFS", fetching: "Fetching…", checking: "Checking…", missing: "Missing" };

  function head(url, mode, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || 8000) : 0;
    return fetch(url, { method: "HEAD", mode: mode, credentials: "omit", signal: ctl ? ctl.signal : undefined }).then(
      function (r) { clearTimeout(timer); return mode === "no-cors" ? true : r.ok; },
      function () { clearTimeout(timer); return null; }
    );
  }

  /** true = answers, false = does not, memoised. A host without CORS headers is probed opaquely (best effort). */
  function probeUrl(url) {
    var m = probeMemo[url];
    if (m && Date.now() - m.at < PROBE_TTL_MS) return m.p;
    var p = head(url, "cors").then(function (ok) {
      return ok === null ? head(url, "no-cors").then(function (o) { return !!o; }) : ok;
    });
    probeMemo[url] = { at: Date.now(), p: p };
    return p;
  }

  function availKey(t) {
    return str(t && (t.sha256 || t.url || t.id));
  }

  function nativeBridge() {
    var N = root.ClevertreeNative;
    return N && typeof N.invoke === "function" ? N : null;
  }

  /** Facts for `tracks` -> Promise<facts[]> (same order). */
  function gatherFacts(tracks, isCachedFn) {
    var N = nativeBridge();
    if (N) {
      return N.invoke("ct_sync_facts", { tracks: tracks }).catch(function () { return null; }).then(function (r) {
        return Array.isArray(r) && r.length === tracks.length ? r : tracks.map(function () { return {}; });
      });
    }
    return Promise.all(tracks.map(function (t) {
      var facts = { cache: isCachedFn(t) ? "cached" : "none", probes: {}, library: false };
      var Local = root.ClevertreeMusicLocal;
      var ready = Local && t && t.sha256 ? Local.have(t.sha256).then(function (h) { facts.library = !!h.library; }).catch(function () {}) : Promise.resolve();
      return ready.then(function () {
      if (facts.cache === "cached" || facts.library) return facts;
      var targets = core("sync.probe_targets", { track: t, config: {} });
      return Promise.all(targets.map(function (u) {
        return probeUrl(u).then(function (ok) { facts.probes[u] = !!ok; });
      })).then(function () { return facts; });
      });
    }));
  }

  /** Browser-only last rung: a public IPFS gateway, tried just for tracks nothing else serves. */
  function ipfsReachable(t) {
    var cid = str(t && t.ipfs);
    if (!cid || nativeBridge()) return Promise.resolve(false);
    return probeUrl("https://ipfs.io/ipfs/" + cid);
  }

  function resolveTrack(t, facts) {
    var r = core("sync.resolve", { track: t, config: {}, facts: facts });
    if (r.status !== "missing") return Promise.resolve(r);
    return ipfsReachable(t).then(function (ok) {
      return ok ? core("sync.resolve", { track: t, config: {}, facts: Object.assign({}, facts, { ipfs_up: true }) }) : r;
    });
  }

  /* Desktop app seam: the native player keeps the offline copies (song cache + pins) instead of
   * Cache Storage, so there is no CORS or secure-context limit. Set by the host before this loads:
   *   ClevertreeMusicNative = { offline: true, info, keep, drop, clearUnpinned } */
  function nativeOffline() {
    var n = root.ClevertreeMusicNative;
    return n && n.offline ? n : null;
  }

  /** → { ok } or { ok: false, why } for the Keep offline button. */
  function cacheability(t) {
    var native = nativeOffline();
    if (!native && (!root.caches || !root.caches.open)) return { ok: false, why: "Offline copies need a secure (https) page" };
    var u = str(t && t.url);
    if (!u) return { ok: false, why: t && t.youtube_id ? "YouTube tracks can't be kept offline" : "No file to keep offline" };
    if (!/^https?:\/\//i.test(u)) return { ok: false, why: "Only web files can be kept offline" };
    var kind = core("media.kind", { url: u });
    if (kind !== "audio" && kind !== "video") return { ok: false, why: "Live streams can't be kept offline" };
    var host = hostOf(u);
    var blocked = native ? [] : readStore(NOCORS_KEY, []);
    if (Array.isArray(blocked) && blocked.indexOf(host) >= 0) {
      return { ok: false, why: host + " doesn't allow offline copies (no CORS headers)" };
    }
    return { ok: true };
  }

  function cacheChanged(url, cached) {
    try {
      root.dispatchEvent(new CustomEvent("ct-music-cache", { detail: { url: url, cached: cached } }));
    } catch (e) {}
  }

  var described = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  /** Core `track.describe` (label, sub, can_play, …), cached per row object. */
  function describe(t) {
    if (!t) return { label: "Track", sub: "", can_play: false };
    var d = described.get(t);
    if (!d) {
      d = core("track.describe", { track: t });
      described.set(t, d);
    }
    return d;
  }

  function trackLabel(t) {
    return describe(t).label;
  }

  function trackSub(t) {
    return describe(t).sub;
  }

  function isPlaylist(t) {
    return !!(t && (t.kind === "playlist" || t.content_kind === "playlist"));
  }

  function playlistPointer(title, extra) {
    extra = extra || {};
    var key = extra.playlist_src || extra.saved_id || title || "playlist";
    return Object.assign({
      kind: "playlist",
      content_kind: "playlist",
      id: "playlist:" + key,
      title: title || "Playlist",
      artist: "",
      album: "",
      url: "",
      youtube_id: "",
      path: "",
      playlists: [],
    }, extra);
  }

  function canPlay(t) {
    return isPlaylist(t) || describe(t).can_play;
  }

  function plural(n, one, many) {
    return n + " " + (n === 1 ? one : many);
  }

  function shuffled(list) {
    return core("shuffle.order", { n: list.length, seed: randomSeed() }).map(function (i) {
      return list[i];
    });
  }

  /** Parsed by the core; the rows here are the core's, in its row order. */
  function loadCatalog(url) {
    return Promise.all([
      fetch(url, { credentials: "omit", cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error("catalog " + r.status);
        return r.text();
      }),
      coreReady(),
    ]).then(function (got) {
      var info = core("catalog.load", { handle: url, jsonl: got[0] });
      var rows = [];
      for (var i = 0; i < info.count; i++) rows.push(i);
      var tracks = core("catalog.tracks", { handle: url, rows: rows });
      registerCatalog(url, tracks);
      // The native app may share only files the catalog lists; tell it which hashes those are.
      var nb = nativeBridge();
      if (nb && nb.op) {
        var hs = [];
        for (var h = 0; h < tracks.length; h++) if (tracks[h].sha256) hs.push(tracks[h].sha256);
        if (hs.length) nb.op({ op: "catalog", hashes: hs });
      }
      return { tracks: tracks, bunny: info.bunny };
    });
  }

  function loadFacets(url) {
    if (!url) return Promise.resolve([]);
    return fetch(url, { credentials: "omit", cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("facets " + r.status);
        return r.json();
      })
      .then(function (j) {
        return (j && j.playlists) || [];
      })
      .catch(function () {
        return [];
      });
  }

  var MODE_LABELS = {
    songs: "Songs",
    artists: "Artists",
    albums: "Albums",
    genres: "Genres",
    playlists: "Playlists",
    downloaded: "Downloaded",
    movies: "Movies",
    schedule: "Schedule",
  };
  /** UI kit v1.1 browse tabs, in kit order: [mode, label, sprite icon]. */
  var BROWSE_TABS = [
    ["songs", "Songs", "track"],
    ["artists", "Artists", "artist"],
    ["albums", "Albums", "album"],
    ["genres", "Genres", "genre"],
    ["playlists", "Playlists", "playlist"],
    ["downloaded", "Downloaded", "downloaded"],
    ["movies", "Movies", "movie"],
    ["schedule", "Schedule", "schedule"],
  ];
  var NARROW_PX = 720;
  var DEFAULT_MOVIES_SMB = "smb://10.0.0.109/Public/Videos";
  var LAN_STORAGE_KEY = "ct.music.lanSources.v1";
  var DEFAULT_LAN_SOURCES = [
    { name: "NobiServ DLNA (clevos-dms)", url: "http://10.0.0.109:8200/", kind: "dlna" },
    { name: "NobiServ SMB (Public/Videos)", url: DEFAULT_MOVIES_SMB, kind: "smb" },
  ];

  function movieLibraries(rows) {
    return core("movies.group", { rows: rows || [] });
  }

  function movieSmbUrl(m) {
    return core("movies.smb_url", { movie: m || {}, base: DEFAULT_MOVIES_SMB });
  }

  function isVideoExt(url) {
    return core("media.kind", { url: str(url) }) === "video";
  }

  function isAudioExt(url) {
    return core("media.kind", { url: str(url) }) === "audio";
  }
  var DEFAULT_SCHEDULE = "https://clevos.app/hooks/client/schedules/day.md";
  var MAX_GROUP_ROWS = 300;
  var MAX_PLAYLIST_ROWS = 2000;

  function isYouTubeSrc(src) {
    return /^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(str(src));
  }

  /** `<ct-schedule at="HH:MM">` blocks with their `<ct-playlist>` children, sorted by time (same rules as ClevOS). */
  function parseSchedule(text) {
    return core("schedule.parse", { text: str(text) });
  }

  /** Index of the slot in effect at minutesNow (the last slot wraps past midnight), or -1. */
  function liveSlot(blocks, minutesNow) {
    var i = core("schedule.live", { blocks: blocks || [], minutes: minutesNow });
    return i == null ? -1 : i;
  }

  /** A scheduled fire: web plays YouTube too, so pick across every child. */
  function pickFromSlot(b) {
    return core("schedule.pick", { block: b, allow_youtube: true, roll: randomSeed() });
  }

  /* ---------- Featured + local pins (same rules as music-core Featured.kt) ---------- */

  /** Core entries keep `crossfade_s`; the web rows also expose it as `crossfade`. */
  function webFeatured(list) {
    return list.map(function (e) {
      e.crossfade = e.crossfade_s;
      return e;
    });
  }

  /** `.../catalog/browse.jsonl` → `.../catalog/featured.json`. */
  function featuredUrlFor(catalogUrl) {
    return core("featured.url", { catalog_url: str(catalogUrl) });
  }

  /** `featured.json` v1 → [{id,title,kind,facet,m3u,count,crossfade}]; bad rows dropped. */
  function parseFeatured(j) {
    return webFeatured(core("featured.parse", { text: JSON.stringify(j || {}) }));
  }

  /** Stored pins (playlist facet names, oldest first): strings only, trimmed, no repeats. */
  function cleanPins(pins) {
    return core("pins.decode", { json: JSON.stringify(Array.isArray(pins) ? pins : []) });
  }

  /**
   * The Featured section: repo entries in repo order, then local pins in pin order. A pin of a
   * facet that is already featured is not repeated. Rows: entry + {featured, pinned}.
   */
  function mergeFeatured(featured, pins) {
    return webFeatured(core("featured.merge", { featured: featured || [], pins: cleanPins(pins) }));
  }

  /** Pin [name] (appended) or unpin it; featured facets can't be pinned or unpinned locally. */
  function togglePin(pins, name, featured) {
    return core("pins.toggle", { pins: cleanPins(pins), name: str(name), featured: featured || [] });
  }

  var featuredApi = {
    PINS_KEY: "clevertree.music.pins.v1",
    featuredUrlFor: featuredUrlFor,
    parseFeatured: parseFeatured,
    cleanPins: cleanPins,
    mergeFeatured: mergeFeatured,
    togglePin: togglePin,
  };

  function loadFeatured(url) {
    if (!url) return Promise.resolve([]);
    return fetch(url, { credentials: "omit", cache: "no-cache" })
      .then(function (r) {
        if (!r.ok) throw new Error("featured " + r.status);
        return r.json();
      })
      .then(parseFeatured)
      .catch(function () {
        return [];
      });
  }

  var MAX_TRACK_ROWS = 250;
  var MAX_GROUP_QUEUE = 1000;

  function stepLabel(s) {
    if (s.genre != null) return s.genre;
    if (s.album != null) return s.album;
    if (s.artist != null) return s.artist;
    if (s.playlist != null) return s.playlist;
    return "";
  }

  function stepKind(s) {
    if (s.genre != null) return "Genre";
    if (s.album != null) return "Album";
    if (s.artist != null) return "Artist";
    if (s.playlist != null) return "Playlist";
    return "";
  }

  function stepId(s) {
    if (s.genre != null) return "g:" + s.genre;
    if (s.album != null) return "al:" + JSON.stringify([s.album, s.artist]);
    if (s.artist != null) return "ar:" + s.artist;
    if (s.playlist != null) return "p:" + s.playlist;
    return "";
  }

  /**
   * Mounts once the core is ready; the handle queues setQueue / setIndex / render until then.
   */
  var nextPanelID = 0;

  function mount(el, opts) {
    if (root.ClevertreeMusicCore && root.ClevertreeMusicCore.isReady()) return mountReady(el, opts);
    var real = null;
    var dead = false;
    var pending = [];
    el.textContent = "Loading library…";
    coreReady().then(
      function () {
        if (dead) return;
        el.textContent = "";
        real = mountReady(el, opts);
        pending.forEach(function (fn) {
          fn();
        });
      },
      function (err) {
        if (!dead) el.textContent = "Couldn't load the music library.";
        console.warn("[ct-music] core", err);
      }
    );
    function later(name) {
      return function () {
        var args = arguments;
        if (real) return real[name].apply(real, args);
        if (name === "destroy") {
          dead = true;
          el.textContent = "";
          return;
        }
        pending.push(function () {
          real[name].apply(real, args);
        });
      };
    }
    return {
      destroy: later("destroy"), setQueue: later("setQueue"), setIndex: later("setIndex"), render: later("render"),
      rate: later("rate"), openSavedPlaylists: later("openSavedPlaylists"), expandPlaylist: later("expandPlaylist"),
    };
  }

  function mountReady(el, opts) {
    var offlineCopies = opts?.capabilities?.offlineCopies !== false;
    var soulseekOn = opts?.capabilities?.soulseek === true;
    var localFilesOn = opts?.capabilities?.offlineCopies !== false;
    ensureStyle();
    opts = opts || {};
    var queue = Array.isArray(opts.queue) ? opts.queue.slice() : [];
    var index = opts.index | 0;
    var saved = Array.isArray(opts.savedPlaylists) ? opts.savedPlaylists.slice() : [];
    var thumbs = opts.thumbs && typeof opts.thumbs === "object" ? Object.assign({}, opts.thumbs) : {};
    function writeAllowed() {
      return typeof opts.canWrite === "function" ? !!opts.canWrite() : !!opts.canWrite;
    }
    var hideDisliked = !!opts.hideDisliked;
    var thumbFilter = "all";
    var cacheInfo = null;
    var cachedUrls = {};
    var pinnedUrls = {};
    var pendingUrls = {};
    var cacheRequest = 0;
    var cacheRefreshTimer = 0;
    var staleCacheRows = false;
    var webDownloadsReady = false;
    var cachedHashes = {};
    var downloads = readStore(DOWNLOADS_KEY, {});
    function isCached(t) {
      if (t && t.sha256 && cachedHashes[String(t.sha256).toLowerCase()]) return true;
      return !!(t && t.url && cachedUrls[cacheKey(t.url)]);
    }
    function refreshCachedUrls() {
      if (!offlineCopies) return Promise.resolve(false);
      var native = nativeOffline();
      if (native) {
        var request = ++cacheRequest;
        return native.info().then(function (info) {
          if (destroyed || request !== cacheRequest) return false;
          if (!info) throw new Error("Cache status unavailable");
          var nextCached = {};
          var nextPinned = {};
          var nextPending = {};
          cachedHashes = {};
          (info.entries || []).forEach(function (entry) {
            var key = cacheKey(entry.url);
            nextCached[key] = true;
            if (entry.sha256) cachedHashes[String(entry.sha256).toLowerCase()] = true;
            if (entry.pinned) nextPinned[key] = true;
          });
          (info.pending || []).forEach(function (entry) { nextPending[cacheKey(entry.url)] = true; });
          var changed = JSON.stringify([cachedUrls, pinnedUrls, pendingUrls, cacheInfo && cacheInfo.usage, cacheInfo && cacheInfo.enabled]) !==
            JSON.stringify([nextCached, nextPinned, nextPending, info.usage, info.enabled]);
          cacheInfo = info;
          cachedUrls = nextCached;
          pinnedUrls = nextPinned;
          pendingUrls = nextPending;
          return changed;
        });
      }
      if (!root.caches || !root.caches.open) return Promise.resolve();
      return root.caches.open(CACHE_NAME).then(function (c) { return c.keys(); }).then(function (reqs) {
        cachedUrls = {};
        cachedHashes = {};
        reqs.forEach(function (r) { cachedUrls[r.url] = true; });
        Object.keys(downloads).forEach(function (key) {
          var row = downloads[key];
          if (row && row.sha256) cachedHashes[String(row.sha256).toLowerCase()] = true;
        });
        webDownloadsReady = true;
      }).catch(function () {});
    }
    function updateCacheView() {
      return refreshCachedUrls().then(function (changed) {
        if (destroyed) return;
        if (changed !== false) staleCacheRows = true;
        if (!staleCacheRows) return;
        var focused = el.querySelector(".ct-music-list :focus");
        if (!focused && !el.querySelector("dialog[open]")) {
          staleCacheRows = false;
          renderQueue();
          renderBrowser();
        } else if (filterMode === "downloaded") {
          // Refresh usage without removing the focused row or an open track sheet.
          updateDownloadTools();
        }
      });
    }
    function watchCache() {
      clearInterval(cacheRefreshTimer);
      if (!nativeOffline()) return;
      updateCacheView().catch(function () {
        if (!destroyed && filterMode === "downloaded") statusEl.textContent = "Couldn't load saved songs.";
      });
      if (activeTab === "library" && filterMode === "downloaded") {
        cacheRefreshTimer = setInterval(function () { updateCacheView().catch(function () {}); }, 2500);
      }
    }
    /** Catalog rows with an offline copy, plus downloaded rows the catalog no longer (or can't, offline) list. */
    function downloadedRows() {
      var seen = {};
      var rows = allTracks.concat(queue, Object.values(downloads)).filter(function (t) {
        if (!t || !t.url) return false;
        var key = cacheKey(t.url);
        if (seen[key] || (!cachedUrls[key] && !pendingUrls[key])) return false;
        seen[key] = true;
        return true;
      });
      return rows;
    }
    function keepOffline(t, quiet) {
      var key = cacheKey(t.url);
      if (!quiet) statusEl.textContent = "Saving offline: " + trackLabel(t) + "…";
      var native = nativeOffline();
      if (native) {
        pendingUrls[key] = true;
        downloads[key] = Object.assign({}, t);
        if (t.sha256) cachedHashes[String(t.sha256).toLowerCase()] = true;
        writeStore(DOWNLOADS_KEY, downloads);
      }
      return (native ? native.keep(t) : fetch(t.url, { mode: "cors", credentials: "omit" }))
        .then(
          function (r) {
            if (native) return;
            if (!r.ok) throw new Error("HTTP " + r.status);
            return root.caches.open(CACHE_NAME).then(function (c) {
              return c.put(key, r);
            });
          },
          function (err) {
            if (!native && navigator.onLine !== false) {
              var blocked = readStore(NOCORS_KEY, []);
              if (!Array.isArray(blocked)) blocked = [];
              var host = hostOf(t.url);
              if (host && blocked.indexOf(host) < 0) blocked.push(host);
              writeStore(NOCORS_KEY, blocked);
            }
            throw err;
          }
        )
        .then(function () {
          cachedUrls[key] = true;
          if (native) pinnedUrls[key] = true;
          delete pendingUrls[key];
          downloads[key] = Object.assign({}, t);
          if (t.sha256) cachedHashes[String(t.sha256).toLowerCase()] = true;
          writeStore(DOWNLOADS_KEY, downloads);
          cacheChanged(key, true);
          if (!quiet && !destroyed) {
            renderQueue();
            renderBrowser();
            statusEl.textContent = "Saved offline: " + trackLabel(t);
          }
          return true;
        })
        .catch(function (err) {
          delete pendingUrls[key];
          if (!quiet && !destroyed) {
            renderBrowser();
            statusEl.textContent = "Couldn't keep " + trackLabel(t) + " offline (" + ((err && err.message) || "network") + ")";
          }
          return false;
        });
    }
    function removeOfflineCopy(t) {
      var key = cacheKey(t.url);
      var native = nativeOffline();
      return (native ? native.drop(t) : root.caches.open(CACHE_NAME).then(function (c) {
        return c.delete(key);
      })).then(function () {
        if (native) {
          delete pinnedUrls[key];
          delete pendingUrls[key];
          return refreshCachedUrls();
        }
        delete cachedUrls[key];
        delete downloads[key];
        writeStore(DOWNLOADS_KEY, downloads);
        cacheChanged(key, false);
      });
    }
    function dropOffline(t) {
      removeOfflineCopy(t).then(function () {
        if (destroyed) return;
        renderQueue();
        renderBrowser();
        statusEl.textContent = (nativeOffline() ? "Offline pin removed: " : "Download removed: ") + trackLabel(t);
      }).catch(function () {
        if (!destroyed) statusEl.textContent = "Couldn't remove offline copy: " + trackLabel(t);
      });
    }
    var catalogUrl =
      opts.catalogUrl || "https://clevos-music.b-cdn.net/catalog/browse.jsonl";
    var facetsUrl =
      opts.facetsUrl || "https://clevos-music.b-cdn.net/catalog/playlists.json";
    var featuredUrl = opts.featuredUrl || featuredUrlFor(catalogUrl);
    var featured = [];
    var pins = cleanPins(opts.pins);
    var scheduleUrl = opts.scheduleUrl || DEFAULT_SCHEDULE;
    var moviesUrl = opts.moviesUrl || "";
    var isPlayer = opts.layout === "player";
    var isStandalone = isPlayer || opts.layout === "standalone";
    var panelID = "ct-player-library-" + (++nextPanelID);
    var activeTab = "library"; // library | schedule | lan
    var libraryTab = "library"; // what the header Library tab returns to: library | schedule
    var narrow = isPlayer;
    var narrowPane = isPlayer ? "queue" : "browser"; // browser | queue (single-column layout below NARROW_PX)
    var schedDate = "";
    var schedFollowToday = true;
    var slotEls = [];
    var moviesState = null; // null | { loading } | { rows } | { error }
    var lanSources = (function () {
      var base = DEFAULT_LAN_SOURCES.slice();
      try {
        var savedLan = JSON.parse(localStorage.getItem(LAN_STORAGE_KEY) || "[]");
        if (Array.isArray(savedLan)) {
          savedLan.forEach(function (s) {
            if (s && s.url && !base.some(function (b) { return b.url === s.url; })) base.push(s);
          });
        }
      } catch (e) {}
      return base;
    })();
    var lanTrail = []; // [{ name, url, kind }]
    var lanEntries = null; // null | { loading } | { items } | { error, smbUrl }
    var schedule = null; // null = not fetched yet; { blocks } | { error }
    var schedulePlaying = "";
    var scheduleTimer = 0;
    var allTracks = [];
    var facets = [];
    var filterPl = "";
    var filterMode = "songs"; // songs | artists | albums | genres | playlists | movies
    var drill = []; // stacked steps below the mode root
    var query = "";
    var selected = null;
    var destroyed = false;
    var loaded = false;

    el.className = (el.className ? el.className + " " : "") + "ct-music-sheet";
    el.classList.toggle("ct-player-library", isPlayer);
    el.classList.toggle("is-narrow", narrow);
    var browseModes = offlineCopies ? BROWSE_TABS : BROWSE_TABS.filter(function (tab) { return tab[0] !== "downloaded"; });
    var playerModes = [["queue", "Queue", "queue"]].concat(browseModes.slice(0, -1),
      [["lan", "Local Network", ""]].concat(soulseekOn ? [["soulseek", "Soulseek", ""]] : [], localFilesOn ? [["local", "Local files", ""]] : [], [browseModes[browseModes.length - 1]]));
    var macPlayer = isPlayer && el.closest("ct-music[data-macos-player]");
    var settingsPane = opts.settingsPane;
    var settingsHome = settingsPane?.parentNode;
    if (settingsPane) playerModes.push(["settings", "Settings"]);
    if (macPlayer) playerModes = restorePlayerTabOrder(playerModes);
    function queueButton(action, label, glyph) {
      return '<button type="button" data-act="' + action + '"' + (macPlayer
        ? ' aria-label="' + label + '" title="' + label + '">' + icon(glyph)
        : '>' + label) + '</button>';
    }
    var queueHeading = '<h4 data-role="queue-heading">' + (isPlayer ? "Queue" : "Current playlist") + '</h4>';
    var queueActions = '<div class="' + (macPlayer ? 'ct-queue-header-actions' : 'ct-music-pane-tools') + '">' +
      (isPlayer ? queueButton("saved-playlists", "Saved playlists", "playlist") : '') +
      queueButton("save-queue", isPlayer ? "Save queue as playlist" : "Save playlist", "playlist-save") +
      queueButton("clear-queue", isPlayer ? "Clear queue" : "Clear", "queue-clear") + '</div>';
    var queueAvailability = '<div class="ct-music-avail-sum" data-role="avail-sum"' +
      (macPlayer ? '' : ' role="status"') + ' hidden><span data-role="avail-line"' +
      (macPlayer ? ' role="status"' : '') + '></span>' +
      '<button type="button" data-act="fetch-missing" hidden' + (macPlayer
        ? ' aria-label="Fetch missing tracks" title="Fetch missing tracks">' + icon("download")
        : '>Fetch missing') + '</button></div>';
    var queueToolbar = macPlayer
      ? '<header class="ct-queue-header">' + queueHeading + queueAvailability + queueActions + '</header>'
      : queueHeading + queueActions + queueAvailability;
    el.innerHTML =
      (isPlayer ? '<div class="ct-player-tabs" role="tablist" aria-label="Music library">' +
        playerModes.map(function (tab) {
          var selected = tab[0] === "queue";
          return '<button type="button" role="tab" id="' + panelID + '-' + tab[0] + '" data-player-tab="' +
            tab[0] + '" aria-controls="' + panelID + '" aria-selected="' + (selected) +
            '" tabindex="' + (selected ? 0 : -1) + '">' + tab[1] + '</button>';
        }).join("") + '</div>' : "") +
      '<div class="ct-music-sheet-head">' +
      (isStandalone ? "" : '<h3></h3><button type="button" data-act="close" aria-label="Close">Close</button>') +
      "</div>" +
      '<div class="ct-music-offline" data-role="offline-banner" role="status" hidden><span>Offline · showing cached tracks</span><button type="button" data-act="view-downloads">View downloads</button></div>' +
      '<div class="ct-music-panesw" role="tablist" aria-label="Library panes">' +
      '<button type="button" role="tab" data-panesw="browser" aria-selected="true">Browse</button>' +
      '<button type="button" role="tab" data-panesw="queue" aria-selected="false">Queue</button>' +
      "</div>" +
      '<div class="ct-music-panes"' + (isPlayer ? ' role="tabpanel" tabindex="0" id="' + panelID +
        '" aria-labelledby="' + panelID + '-queue"' : "") + '>' +
      '<section class="ct-music-pane" data-pane="queue" aria-label="Current playlist">' +
      queueToolbar +
      '<ul class="ct-music-list" data-role="queue-list" aria-label="Current playlist"></ul>' +
      "</section>" +
      '<section class="ct-music-pane" data-pane="browser" aria-label="Music browser">' +
      '<div class="ct-music-pane-head">' +
      "<h4>Browser</h4>" +
      '<div class="ct-music-tabs" role="tablist" aria-label="Music sections">' +
      '<button type="button" role="tab" data-tab="library" aria-selected="true">Library</button>' +
      '<button type="button" role="tab" data-tab="lan" aria-selected="false" tabindex="-1">Local Network</button>' +
      (soulseekOn ? '<button type="button" role="tab" data-tab="soulseek" aria-selected="false" tabindex="-1">Soulseek</button>' : "") +
      (localFilesOn ? '<button type="button" role="tab" data-tab="local" aria-selected="false" tabindex="-1">Local files</button>' : "") +
      "</div>" +
      '<span data-role="channel-slot"></span>' +
      "</div>" +
      '<div class="ct-music-browse" role="tablist" aria-label="Browse by" data-role="browse-tabs">' +
      browseModes.map(function (b, i) {
        return (
          '<button type="button" role="tab" data-mode="' + b[0] + '" aria-selected="' + (i ? "false" : "true") + '" tabindex="' + (i ? "-1" : "0") + '">' +
          icon(b[2]) + "<span>" + b[1] + "</span></button>"
        );
      }).join("") +
      "</div>" +
      '<div class="ct-music-pane-tools">' +
      '<input type="search" data-role="search" placeholder="Search title, artist, album, genre…" aria-label="Search catalog" autocomplete="off">' +
      '<select data-role="facet" aria-label="Filter by playlist"><option value="">All playlists</option></select>' +
      (isPlayer ? '<label class="ct-music-filter">Filter <select data-role="thumb-filter" aria-label="Filter by thumbs">' +
        '<option value="all">All</option><option value="up">Thumbs up</option><option value="down">Thumbs down</option><option value="none">Unthumbed</option></select></label>' :
        '<label class="ct-music-hide-disliked"><input type="checkbox" data-role="hide-disliked"' + (hideDisliked ? " checked" : "") + '> Hide disliked</label>') +
      "</div>" +
      '<div class="ct-music-sched-tools" data-role="sched-tools" hidden>' +
      '<button type="button" data-act="sched-today" aria-pressed="true">Today</button>' +
      '<input type="date" data-role="sched-date" aria-label="Schedule date">' +
      '<span class="ct-music-sched-tz" data-role="sched-tz"></span>' +
      "</div>" +
      '<form class="ct-music-lan-form" data-role="lan-form" hidden>' +
      '<input type="text" data-role="lan-url" placeholder="smb://10.0.0.109/Public or http://10.0.0.109:8200/" aria-label="LAN server address" />' +
      '<button type="submit">Connect</button>' +
      "</form>" +
      '<nav class="ct-music-nav" data-role="nav" aria-label="Library location" hidden>' +
      '<button type="button" data-act="back" aria-label="Back one level">← Back</button>' +
      '<ol class="ct-music-crumbs" data-role="crumbs"></ol>' +
      "</nav>" +
      '<div class="ct-music-group-head" data-role="group-head" hidden></div>' +
      '<ul class="ct-music-list" data-role="browser-list" aria-label="Catalog results"></ul>' +
      '<div class="ct-music-pane-tools" data-role="downloads-tools" hidden>' +
      '<span data-role="download-usage"></span><button type="button" data-act="remove-downloads">' +
      (nativeOffline() ? "Clear cache" : "Remove downloads") + '</button></div>' +
      '<div class="ct-music-status" data-role="status" role="status" aria-live="polite">Loading catalog…</div>' +
      '<div class="ct-music-detail" data-role="detail" hidden></div>' +
      "</section>" +
      "</div>";

    var playerPanel = el.querySelector(".ct-music-panes");
    if (settingsPane) playerPanel.append(settingsPane);
    var playerTabs = el.querySelector(".ct-player-tabs");
    var playerButtons = playerTabs ? Array.from(playerTabs.querySelectorAll("[data-player-tab]")) : [];
    var stopTabReorder = macPlayer ? enablePlayerTabReorder(el, playerTabs, playerButtons) : null;
    var unmountTabs = playerTabs && opts.mountTabs ? opts.mountTabs(playerTabs) : null;
    function paintPlayerTabs() {
      if (!playerTabs) return;
      var selectedMode = narrowPane === "browser" ? (activeTab === "lan" ? "lan" : currentMode()) : narrowPane;
      playerButtons.forEach(function (button) {
        var active = button.getAttribute("data-player-tab") === selectedMode;
        button.tabIndex = active ? 0 : -1;
        button.setAttribute("aria-selected", String(active));
        if (active) playerPanel.setAttribute("aria-labelledby", button.id);
      });
    }
    var queueList = el.querySelector('[data-role="queue-list"]');
    var browserList = el.querySelector('[data-role="browser-list"]');
    var statusEl = el.querySelector('[data-role="status"]');
    var detailEl = el.querySelector('[data-role="detail"]');
    var searchEl = el.querySelector('[data-role="search"]');
    var browseTabsEl = el.querySelector('[data-role="browse-tabs"]');
    var browseBtns = browseTabsEl.querySelectorAll("[data-mode]");
    var schedToolsEl = el.querySelector('[data-role="sched-tools"]');
    var schedTodayEl = el.querySelector('[data-act="sched-today"]');
    var schedDateEl = el.querySelector('[data-role="sched-date"]');
    var schedTzEl = el.querySelector('[data-role="sched-tz"]');
    var paneSwBtns = el.querySelectorAll("[data-panesw]");
    var queuePaneEl = el.querySelector('[data-pane="queue"]');
    var browserPaneEl = el.querySelector('[data-pane="browser"]');
    var facetEl = el.querySelector('[data-role="facet"]');
    var navEl = el.querySelector('[data-role="nav"]');
    var crumbsEl = el.querySelector('[data-role="crumbs"]');
    var backEl = el.querySelector('[data-act="back"]');
    var groupHeadEl = el.querySelector('[data-role="group-head"]');
    var lanFormEl = el.querySelector('[data-role="lan-form"]');
    var lanUrlEl = el.querySelector('[data-role="lan-url"]');
    var browserToolsEl = el.querySelector('[data-pane="browser"] .ct-music-pane-tools');
    var tabBtns = el.querySelectorAll('[data-tab]');
    var offlineBanner = el.querySelector('[data-role="offline-banner"]');
    var hideDislikedEl = el.querySelector('[data-role="hide-disliked"]');
    var thumbFilterEl = el.querySelector('[data-role="thumb-filter"]');
    if (thumbFilterEl) thumbFilterEl.onchange = function () {
      thumbFilter = thumbFilterEl.value;
      renderBrowser();
    };
    function syncOffline() {
      if (offlineBanner) offlineBanner.hidden = navigator.onLine !== false;
    }
    syncOffline();
    root.addEventListener("online", syncOffline);
    root.addEventListener("offline", syncOffline);
    var viewDlBtn = el.querySelector('[data-act="view-downloads"]');
    if (!offlineCopies && viewDlBtn) {
      viewDlBtn.hidden = true;
      offlineBanner.querySelector("span").textContent = "Offline · connect to play online tracks";
    }
    if (offlineCopies && viewDlBtn) viewDlBtn.onclick = function () {
      setMode("downloaded");
      showPane("browser");
      watchCache();
      if (isPlayer) playerTabs.querySelector('[aria-selected="true"]').focus();
    };
    if (hideDislikedEl) hideDislikedEl.onchange = function () {
      hideDisliked = !!hideDislikedEl.checked;
      if (typeof opts.onHideDislikedChange === "function") opts.onHideDislikedChange(hideDisliked);
      renderBrowser();
    };
    var dropChannelDot = null;
    channelReady().then(
      function (ch) {
        if (!destroyed && ch) dropChannelDot = ch.mountDot(el.querySelector('[data-role="channel-slot"]'));
      },
      function () {}
    );

    function emitQueue() {
      if (typeof opts.onQueueChange === "function") opts.onQueueChange(queue.slice(), index);
    }

    /* availability of the current playlist */
    var avail = {};
    var availTimer = 0;
    var availBusy = false;
    var availSumEl = el.querySelector('[data-role="avail-sum"]');
    var availLineEl = el.querySelector('[data-role="avail-line"]');
    var fetchBtn = el.querySelector('[data-act="fetch-missing"]');
    function availFresh(t) {
      var a = avail[availKey(t)];
      return !!a && Date.now() - a.at < PROBE_TTL_MS && a.r.status !== "fetching";
    }
    function paintAvail() {
      if (destroyed) return;
      var items = [];
      var fetchable = [];
      queue.forEach(function (t, i) {
        var a = avail[availKey(t)];
        var r = a && a.r;
        var chip = queueList.children[i] && queueList.children[i].querySelector('[data-role="avail"]');
        var s = r ? r.status : "";
        if (chip) {
          chip.setAttribute("data-s", s);
          chip.textContent = s && s !== "external" ? AVAIL_LABEL[s] || "" : "";
        }
        if (r) {
          items.push(r);
          if (r.status === "peer" || r.status === "ipfs") fetchable.push(t);
        }
      });
      if (availSumEl) {
        var sum = items.length ? core("sync.summary", { items: items }) : null;
        availSumEl.hidden = !sum || !sum.line;
        if (sum && availLineEl) {
          var data = sum.summary;
          var files = data ? data.total - data.external : 0;
          var line = macPlayer && files ? (data.ready + data.online) + " of " + files + " ready" : sum.line;
          if (availLineEl.textContent !== line) availLineEl.textContent = line;
          if (macPlayer) availLineEl.title = sum.line;
        }
        if (fetchBtn) fetchBtn.hidden = !nativeBridge() || !fetchable.length;
        availSumEl._fetchable = fetchable;
      }
    }
    function runAvail() {
      availTimer = 0;
      if (destroyed || availBusy || navigator.onLine === false) return;
      var todo = queue.filter(function (t) { return !availFresh(t); }).slice(0, 200);
      if (!todo.length) return paintAvail();
      availBusy = true;
      var batch = nativeBridge() ? 20 : 6;
      var chunks = [];
      for (var i = 0; i < todo.length; i += batch) chunks.push(todo.slice(i, i + batch));
      (function next(k) {
        if (destroyed || k >= chunks.length) {
          availBusy = false;
          return paintAvail();
        }
        var tracks = chunks[k];
        gatherFacts(tracks, isCached).then(function (facts) {
          return Promise.all(tracks.map(function (t, j) {
            return resolveTrack(t, facts[j] || {}).then(function (r) {
              avail[availKey(t)] = { r: r, at: Date.now() };
            });
          }));
        }).catch(function () {}).then(function () {
          paintAvail();
          next(k + 1);
        });
      })(0);
    }
    function scheduleAvail() {
      if (destroyed) return;
      clearTimeout(availTimer);
      availTimer = setTimeout(runAvail, 300);
    }
    if (fetchBtn) fetchBtn.onclick = function () {
      var N = nativeBridge();
      var list = (availSumEl && availSumEl._fetchable) || [];
      if (!N || !list.length) return;
      list.forEach(function (t) { avail[availKey(t)] = { r: { status: "fetching" }, at: Date.now() }; });
      paintAvail();
      N.op({ op: "fetch", tracks: list });
      var tries = 0;
      (function poll() {
        if (destroyed || tries++ > 120) return;
        setTimeout(function () {
          list.forEach(function (t) { delete avail[availKey(t)]; });
          runAvail();
          var still = list.some(function (t) { var a = avail[availKey(t)]; return a && a.r.status === "fetching"; });
          if (tries < 120 && (still || availBusy)) poll();
        }, 3000);
      })();
    };


    function emitPlaylists() {
      if (typeof opts.onPlaylistsChange === "function") opts.onPlaylistsChange(saved.slice());
    }

    function setPin(name) {
      var was = pins.indexOf(name) >= 0;
      pins = togglePin(pins, name, featured);
      if (typeof opts.onPinsChange === "function") opts.onPinsChange(pins.slice());
      renderBrowser();
      statusEl.textContent = (was ? "Unpinned " : "Pinned ") + name + (was ? "" : " to Featured");
    }

    /** Core queue.move (keeps the playing item playing); focus follows the moved row's `focusSel`. */
    function moveQueue(from, to, focusSel) {
      if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return;
      var t = queue[from];
      var q = core("queue.move", { queue: { tracks: queue, index: index }, from: from, to: to });
      queue = q.tracks;
      index = q.index;
      emitQueue();
      renderQueue();
      statusEl.textContent = "Moved " + trackLabel(t) + " to position " + (to + 1) + " of " + queue.length;
      var row = queueList.querySelector('li[data-i="' + to + '"]');
      var target = row && (row.querySelector(focusSel || "") || row.querySelector('[data-q="play"]'));
      if (target) target.focus();
    }

    /* Drag reorder: HTML5 drag-and-drop (mouse) and a pointer fallback on the handle (touch / pen). */
    var dragFrom = -1;
    function clearDropMarks() {
      queueList.querySelectorAll(".is-drop-before,.is-drop-after,.is-dragging").forEach(function (n) {
        n.classList.remove("is-drop-before", "is-drop-after", "is-dragging");
      });
    }
    /** Insertion point (0..n) under clientY on row `li`, marked on the row. */
    function markDrop(li, clientY) {
      queueList.querySelectorAll(".is-drop-before,.is-drop-after").forEach(function (n) {
        n.classList.remove("is-drop-before", "is-drop-after");
      });
      var j = parseInt(li.getAttribute("data-i"), 10);
      var r = li.getBoundingClientRect();
      var after = clientY > r.top + r.height / 2;
      li.classList.add(after ? "is-drop-after" : "is-drop-before");
      return after ? j + 1 : j;
    }
    function dropAt(pos) {
      var from = dragFrom;
      dragFrom = -1;
      clearDropMarks();
      if (from < 0 || pos < 0) return;
      var to = pos > from ? pos - 1 : pos;
      moveQueue(from, to, ".ct-music-drag");
    }
    function rowAt(x, y) {
      var hit = document.elementFromPoint(x, y);
      var li = hit && hit.closest ? hit.closest("li[data-i]") : null;
      return li && queueList.contains(li) ? li : null;
    }
    function wireDrag(li, handle, i) {
      li.draggable = true;
      li.addEventListener("dragstart", function (ev) {
        dragFrom = i;
        li.classList.add("is-dragging");
        if (ev.dataTransfer) {
          ev.dataTransfer.effectAllowed = "move";
          try { ev.dataTransfer.setData("text/plain", String(i)); } catch (e) {}
        }
      });
      li.addEventListener("dragover", function (ev) {
        if (dragFrom < 0) return;
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
        li._dropPos = markDrop(li, ev.clientY);
      });
      li.addEventListener("drop", function (ev) {
        if (dragFrom < 0) return;
        ev.preventDefault();
        dropAt(li._dropPos != null ? li._dropPos : markDrop(li, ev.clientY));
      });
      li.addEventListener("dragend", function () {
        dragFrom = -1;
        clearDropMarks();
      });
      handle.addEventListener("pointerdown", function (ev) {
        if (ev.pointerType === "mouse" || queue.length < 2) return;
        ev.preventDefault();
        dragFrom = i;
        li.classList.add("is-dragging");
        var pos = -1;
        function move(e) {
          var over = rowAt(e.clientX, e.clientY);
          if (over) pos = markDrop(over, e.clientY);
          var r = queueList.getBoundingClientRect();
          if (e.clientY < r.top + 24) queueList.scrollTop -= 12;
          else if (e.clientY > r.bottom - 24) queueList.scrollTop += 12;
        }
        function end(e) {
          document.removeEventListener("pointermove", move);
          document.removeEventListener("pointerup", end);
          document.removeEventListener("pointercancel", end);
          if (e.type === "pointercancel") {
            dragFrom = -1;
            clearDropMarks();
            return;
          }
          dropAt(pos);
        }
        document.addEventListener("pointermove", move);
        document.addEventListener("pointerup", end);
        document.addEventListener("pointercancel", end);
      });
    }

    function makeTrackSheet(track, li, playSelector) {
      var actions = li.querySelector(".ct-music-acts");
      var play = actions.querySelector(playSelector);
      var more = document.createElement("button");
      more.type = "button";
      more.className = "ct-track-more";
      more.innerHTML = icon("more");
      more.setAttribute("aria-label", "Track details: " + trackLabel(track));
      more.setAttribute("aria-haspopup", "dialog");
      var originals = Array.from(actions.querySelectorAll("button")).filter(function (button) { return button !== play; });
      originals.forEach(function (button) { button.hidden = button.dataset.a !== "dl"; });
      more.onclick = function (event) {
        event.stopPropagation();
        var dialog = document.createElement("dialog");
        dialog.className = "ct-playlist-dialog ct-track-sheet";
        dialog.setAttribute("aria-label", trackLabel(track));
        dialog.innerHTML = '<h3 tabindex="-1"></h3><p></p><dl></dl><div class="ct-track-sheet-actions"></div><form method="dialog"><button>Close</button></form>';
        dialog.querySelector("h3").textContent = trackLabel(track);
        dialog.querySelector("p").textContent = track.artist || "";
        var source = "Unavailable";
        try {
          var url = new URL(track.url || track.youtube_url);
          source = url.host ? url.host + " · " + url.pathname.split("/").pop() : url.protocol;
        } catch (_) {}
        var duration = Number(track.duration_ms);
        var seconds = Number.isFinite(duration) && duration > 0 ? Math.floor(duration / 1000) : 0;
        var fields = [
          ["Album", track.album || "Unknown album"],
          ["Genre", (track.genres || []).filter(Boolean).join(", ") || "Unknown genre"],
          ["Duration", seconds ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : "Unknown"],
          ["Playlists", (track.playlists || []).filter(Boolean).join(", ")],
          ["Source", source],
        ];
        var list = dialog.querySelector("dl");
        fields.forEach(function (field) {
          if (!field[1]) return;
          var label = document.createElement("dt");
          var value = document.createElement("dd");
          label.textContent = field[0];
          value.textContent = field[1];
          list.append(label, value);
        });
        var picked = null;
        var buttons = originals.slice();
        if (playSelector === '[data-q="play"]' && writeAllowed()) {
          ["up", "down"].forEach(function (direction) {
            var button = document.createElement("button");
            button.textContent = direction === "up" ? "Thumbs up" : "Thumbs down";
            button.setAttribute("aria-pressed", String(thumbs[core("thumbs.key", { track: track })] === direction));
            button.onclick = function () { rate(track, direction); };
            buttons.unshift(button);
          });
        }
        buttons.forEach(function (original) {
          var button = document.createElement("button");
          button.type = "button";
          button.textContent = original.getAttribute("aria-label") || original.textContent;
          if (original.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", original.getAttribute("aria-pressed"));
          if (original.disabled || original.getAttribute("aria-disabled") === "true") button.disabled = true;
          button.onclick = function () {
            picked = original;
            dialog.close();
          };
          dialog.querySelector(".ct-track-sheet-actions").append(button);
        });
        var native = nativeOffline();
        if (native?.exportTrack && cacheability(track).ok) {
          var download = document.createElement("button");
          download.type = "button";
          download.textContent = "Download to device";
          download.onclick = async function () {
            download.disabled = true;
            var report = dialog.querySelector("[data-export-status]");
            report.textContent = "Saving audio…";
            try {
              var savedFile = await native.exportTrack(track);
              report.textContent = savedFile ? "Saved to device." : "";
              if (!dialog.open && savedFile) statusEl.textContent = "Saved to device: " + trackLabel(track);
            } catch (error) {
              var message = typeof error === "string" ? error : error.message;
              (dialog.open ? report : statusEl).textContent = message || "Couldn’t save the track.";
            } finally {
              download.disabled = false;
              if (dialog.open && !dialog.contains(document.activeElement)) download.focus();
            }
          };
          dialog.querySelector(".ct-track-sheet-actions").append(download);
          var report = document.createElement("p");
          report.dataset.exportStatus = "";
          report.setAttribute("role", "status");
          dialog.querySelector("form").before(report);
        }
        dialog.addEventListener("close", function () {
          dialog.remove();
          if (picked) picked.click();
          if (!el.contains(document.activeElement) || document.activeElement === more) {
            var focus = more.isConnected ? more : playerTabs.querySelector('[aria-selected="true"]');
            if (focus) focus.focus();
          }
        }, { once: true });
        el.append(dialog);
        dialog.showModal();
        dialog.querySelector("h3").focus();
      };
      if (macPlayer) {
        li.classList.add("ct-track-row");
        actions.append(play, more);
      } else {
        actions.append(more);
      }
    }

    function renderQueue() {
      queueList.textContent = "";
      if (isPlayer) {
        var songs = queue.filter(function (row) { return !isPlaylist(row); }).length;
        var lists = queue.length - songs;
        el.querySelector('[data-role="queue-heading"]').textContent = lists
          ? "Queue · " + plural(songs, "song", "songs") + " · " + plural(lists, "playlist", "playlists")
          : "Queue · " + plural(queue.length, "song", "songs");
        el.querySelector('[data-act="save-queue"]').disabled = !queue.length;
        el.querySelector('[data-act="clear-queue"]').disabled = !queue.length;
      }
      paintPaneSwitch();
      if (!queue.length) {
        var empty = document.createElement("li");
        empty.innerHTML = isPlayer
          ? '<span class="ct-music-sub">The queue is empty.</span><button type="button">Browse songs</button>'
          : '<span class="ct-music-sub">Queue empty — add songs or a playlist from the browser.</span>';
        if (isPlayer) empty.querySelector("button").onclick = function () { openPlayerTab("songs"); };
        queueList.appendChild(empty);
        paintAvail();
        return;
      }
      queue.forEach(function (t, i) {
        var li = document.createElement("li");
        li.setAttribute("data-i", String(i));
        if (i === index) {
          li.className = "is-active";
          li.setAttribute("aria-current", "true");
        }
        if (!canPlay(t)) li.classList.add("is-unavailable");
        li.innerHTML =
          (queue.length > 1
            ? '<span class="ct-music-drag" title="Drag to reorder" aria-hidden="true">' + icon("drag") + "</span>"
            : "") +
          '<span class="ct-music-cover" aria-hidden="true"></span>' +
          '<span class="ct-music-meta">' +
          '<span class="ct-music-title">' +
          esc(isPlaylist(t) ? (t.title || "Playlist") : trackLabel(t)) +
          "</span>" +
          '<span class="ct-music-sub">' +
          esc(isPlaylist(t) ? "Playlist" : trackSub(t)) +
          "</span>" + (isPlaylist(t) ? "" : cacheBadge(t)) + '<span class="ct-music-avail" data-role="avail"></span></span>' +
          '<span class="ct-music-acts">' +
          '<button type="button" data-q="play" aria-label="Play ' + esc(trackLabel(t)) + '">Play</button>' +
          (i > 0 ? '<button type="button" data-q="up" aria-label="Move ' + esc(trackLabel(t)) + ' up" title="Move up">↑</button>' : "") +
          (i + 1 < queue.length ? '<button type="button" data-q="down" aria-label="Move ' + esc(trackLabel(t)) + ' down" title="Move down">↓</button>' : "") +
          '<button type="button" data-q="rm" aria-label="Remove ' + esc(trackLabel(t)) + '">Remove</button>' +
          "</span>";
        var handle = li.querySelector(".ct-music-drag");
        if (handle) wireDrag(li, handle, i);
        li.querySelector('[data-q="play"]').onclick = function (ev) {
          ev.stopPropagation();
          index = i;
          emitQueue();
          renderQueue();
          if (typeof opts.onPlayTrack === "function") opts.onPlayTrack(t, i);
        };
        var upBtn = li.querySelector('[data-q="up"]');
        if (upBtn) upBtn.onclick = function (ev) {
          ev.stopPropagation();
          moveQueue(i, i - 1, i - 1 > 0 ? '[data-q="up"]' : '[data-q="down"]');
        };
        var dnBtn = li.querySelector('[data-q="down"]');
        if (dnBtn) dnBtn.onclick = function (ev) {
          ev.stopPropagation();
          moveQueue(i, i + 1, i + 2 < queue.length ? '[data-q="down"]' : '[data-q="up"]');
        };
        li.querySelector('[data-q="rm"]').onclick = function (ev) {
          ev.stopPropagation();
          var q = core("queue.remove", { queue: { tracks: queue, index: index }, at: i });
          queue = q.tracks; index = q.index; emitQueue(); renderQueue();
        };
        if (isPlayer && !isPlaylist(t)) makeTrackSheet(t, li, '[data-q="play"]');
        else if (!isPlaylist(t)) li.onclick = function () { selected = t; renderDetail(); };
        queueList.appendChild(li);
      });
      paintAvail();
      scheduleAvail();
    }

    function basePath() {
      var p = [];
      if (query.trim()) p.push({ search: query });
      if (filterPl) p.push({ playlist: filterPl });
      return p;
    }

    function withThumbFilter(rows) {
      return isPlayer && thumbFilter !== "all"
        ? core("thumbs.filter", { tracks: rows, thumbs: thumbs, filter: thumbFilter })
        : rows;
    }

    function filteredTracks() {
      var rows = applyPath(allTracks, basePath().concat(drill));
      if (hideDisliked && Object.keys(thumbs).length) {
        rows = rows.filter(function (t) {
          var k = core("thumbs.key", { track: t });
          return thumbs[k] !== "down";
        });
      }
      return withThumbFilter(rows);
    }

    function tracksForQueue(rows) {
      if (!isPlayer || (opts.excludeThumbsDown && !opts.excludeThumbsDown())) return rows;
      var eligible = core("thumbs.queue_after_exclude", { tracks: rows, thumbs: thumbs, exclude: true }).tracks;
      if (rows.length && !eligible.length) statusEl.textContent = "All selected songs are excluded by your thumbs-down setting.";
      return eligible;
    }

    function addTrack(t, andPlay) {
      if (!t || !tracksForQueue([t]).length) return;
      queue.push(Object.assign({}, t));
      emitQueue();
      renderQueue();
      if (andPlay) {
        index = queue.length - 1;
        emitQueue();
        if (typeof opts.onPlayTrack === "function") opts.onPlayTrack(queue[index], index);
      }
    }

    /**
     * action: "play" (replace + catalog order; player shuffle toggle untouched) |
     * "shuffle" / play-randomized (forced random queue order; independent of player toggle) |
     * "add" (append).
     */
    function groupAction(tracks, action, label, pointer) {
      var entry = pointer || playlistPointer(label || "Playlist", { playlist_path: basePath().concat(drill) });
      if (action === "shuffle") entry.random = true;
      if (action === "add") {
        queue = queue.concat([entry]);
        emitQueue();
        renderQueue();
        statusEl.textContent = "Added " + (label || "playlist") + " to the queue";
        return;
      }
      queue = [entry];
      index = 0;
      emitQueue();
      renderQueue();
      if (typeof opts.onPlayTrack === "function") opts.onPlayTrack(queue[index], index);
      statusEl.textContent = (action === "shuffle" ? "Playing " : "Queued ") + (label || "playlist");
    }

    function groupActsHtml(label) {
      var l = esc(label);
      return (
        '<span class="ct-music-acts">' +
        '<button type="button" data-g="play" aria-label="Play all ' + l + '">Play all</button>' +
        '<button type="button" data-g="shuffle" aria-label="Play playlist randomized ' + l + '" title="Play playlist randomized">Play randomized</button>' +
        '<button type="button" data-g="add" aria-label="Add ' + l + ' to queue">Add to queue</button>' +
        "</span>"
      );
    }

    function wireGroupActs(scope, tracks, label, path) {
      ["play", "shuffle", "add"].forEach(function (act) {
        var b = scope.querySelector('[data-g="' + act + '"]');
        if (!b) return;
        b.onclick = function (ev) {
          ev.stopPropagation();
          groupAction(tracks, act, label, playlistPointer(label, { playlist_path: path || basePath().concat(drill) }));
        };
      });
    }

    var keepingGroup = false;
    function keepGroupOffline(tracks, button) {
      if (keepingGroup) return;
      var native = nativeOffline();
      var seen = new Set();
      var eligible = tracks.filter(function (track) {
        var key = cacheKey(track.url);
        if (seen.has(key) || pendingUrls[key] || (native ? pinnedUrls[key] : cachedUrls[key]) || !cacheability(track).ok) return false;
        seen.add(key);
        return true;
      });
      var todo = eligible.slice(0, MAX_GROUP_QUEUE);
      if (!todo.length) {
        statusEl.textContent = "No new tracks can be kept offline.";
        return;
      }

      async function download() {
        keepingGroup = true;
        var count = 0;
        var next = 0;
        statusEl.textContent = "Keeping " + plural(todo.length, "track", "tracks") + " offline…";
        async function worker() {
          while (next < todo.length) {
            if (await keepOffline(todo[next++], true)) count++;
          }
        }
        try {
          await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker));
        } finally {
          keepingGroup = false;
          if (!destroyed) {
            var restore = document.activeElement === button;
            renderQueue();
            renderBrowser();
            if (restore) groupHeadEl.querySelector('[data-g="keep"]')?.focus();
            statusEl.textContent = "Kept " + count + " of " + plural(todo.length, "track", "tracks") + " offline." +
              (eligible.length > todo.length ? " This batch was limited to " + MAX_GROUP_QUEUE + " tracks." : "");
          }
        }
      }

      if (todo.length > 25) {
        playlistDialog("Keep " + plural(todo.length, "track", "tracks") + " offline?", null, "Keep offline", button, download,
          "They download in the background and stay on this device until you remove the offline copies.");
      } else download();
    }

    /** What the current level lists: "tracks" | "artists" | "albums" | "genres" | "playlists". */
    function levelKind() {
      var last = drill[drill.length - 1];
      if (!last) return filterMode === "songs" ? "tracks" : filterMode;
      if (last.genre != null) return "artists";
      if (last.album != null) return "tracks";
      if (last.artist != null) return "albums";
      return "tracks";
    }

    function drillInto(step) {
      drill.push(step);
      selected = null;
      renderDetail();
      renderBrowser();
      backEl.focus();
    }

    function goUp(levels) {
      if (!drill.length) return false;
      var popped = drill.splice(Math.max(0, drill.length - (levels || 1)));
      renderBrowser();
      var id = stepId(popped[0]);
      var btns = browserList.querySelectorAll("[data-open]");
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].getAttribute("data-open") === id) {
          btns[i].focus();
          return true;
        }
      }
      (drill.length ? backEl : selectedBrowseTab()).focus();
      return true;
    }

    function renderNav() {
      groupHeadEl.textContent = "";
      crumbsEl.textContent = "";
      if (!drill.length) {
        navEl.hidden = true;
        groupHeadEl.hidden = true;
        return;
      }
      navEl.hidden = false;
      var crumbs = [{ label: MODE_LABELS[filterMode] || "Library" }].concat(
        drill.map(function (s) {
          return { label: stepLabel(s) };
        })
      );
      crumbs.forEach(function (c, i) {
        var li = document.createElement("li");
        if (i === crumbs.length - 1) {
          var cur = document.createElement("span");
          cur.setAttribute("aria-current", "location");
          cur.textContent = c.label;
          li.appendChild(cur);
        } else {
          var b = document.createElement("button");
          b.type = "button";
          b.textContent = c.label;
          b.setAttribute("aria-label", "Go to " + c.label);
          b.onclick = function () {
            goUp(drill.length - i);
          };
          li.appendChild(b);
        }
        crumbsEl.appendChild(li);
      });

      var last = drill[drill.length - 1];
      var rows = filteredTracks();
      var sub = stepKind(last);
      if (last.album != null) sub += " · " + last.artist;
      sub += " · " + plural(rows.length, "track", "tracks");
      groupHeadEl.hidden = false;
      groupHeadEl.innerHTML =
        '<span class="ct-music-meta"><strong>' +
        esc(stepLabel(last)) +
        '</strong><span class="ct-music-sub">' +
        esc(sub) +
        "</span></span>" +
        groupActsHtml(stepLabel(last));
      wireGroupActs(groupHeadEl, rows, stepLabel(last), basePath().concat(drill));
      if (!offlineCopies) return;
      var keep = document.createElement("button");
      keep.type = "button";
      keep.dataset.g = "keep";
      keep.textContent = "Keep offline";
      keep.setAttribute("aria-label", "Keep offline " + stepLabel(last));
      keep.onclick = function () { keepGroupOffline(rows, keep); };
      groupHeadEl.querySelector(".ct-music-acts").append(keep);
    }

    /** extra: { tag: "Featured" | "Pinned", pin: facet name offered a Pin/Unpin toggle }. */
    function renderGroupRow(title, sub, tracks, step, cover, extra) {
      extra = extra || {};
      var li = document.createElement("li");
      var pinned = extra.pin != null && pins.indexOf(extra.pin) >= 0;
      li.innerHTML =
        '<button type="button" class="ct-music-open" data-open="' +
        esc(stepId(step)) +
        '" aria-label="' +
        esc("Open " + title + ", " + sub) +
        '">' +
        (cover ? '<span class="ct-music-cover" aria-hidden="true"></span>' : "") +
        '<span class="ct-music-meta"><span class="ct-music-title">' +
        esc(title) +
        (extra.tag ? '<span class="ct-music-tag">' + esc(extra.tag) + "</span>" : "") +
        '</span><span class="ct-music-sub">' +
        esc(sub) +
        "</span></span></button>" +
        groupActsHtml(title);
      if (extra.pin != null) {
        var pb = document.createElement("button");
        pb.type = "button";
        pb.setAttribute("data-pin", extra.pin);
        pb.setAttribute("aria-pressed", pinned ? "true" : "false");
        pb.setAttribute("aria-label", (pinned ? "Unpin " : "Pin ") + title);
        pb.textContent = pinned ? "Unpin" : "Pin";
        pb.onclick = function (ev) {
          ev.stopPropagation();
          setPin(extra.pin);
        };
        li.querySelector(".ct-music-acts").appendChild(pb);
      }
      li.querySelector(".ct-music-open").onclick = function (ev) {
        ev.stopPropagation();
        drillInto(step);
      };
      li.onclick = function () {
        drillInto(step);
      };
      wireGroupActs(li, tracks, title, basePath().concat(drill).concat([step]));
      browserList.appendChild(li);
    }

    function renderSection(label) {
      var li = document.createElement("li");
      li.className = "ct-music-section";
      li.setAttribute("role", "presentation");
      li.textContent = label;
      browserList.appendChild(li);
    }

    function playFeaturedM3u(e) {
      statusEl.textContent = "Starting " + e.title + "…";
      if (typeof opts.onPlaySource !== "function") {
        statusEl.textContent = "This player can't start playlists";
        return;
      }
      Promise.resolve(opts.onPlaySource({ src: e.m3u, title: e.title })).then(
        function (n) {
          if (destroyed) return;
          statusEl.textContent =
            "Playing " + e.title + (typeof n === "number" && n > 0 ? " · " + plural(n, "track", "tracks") : "");
        },
        function (err) {
          if (destroyed) return;
          statusEl.textContent = "Couldn't play " + e.title + ((err && err.message) ? " (" + err.message + ")" : "");
        }
      );
    }

    /** Radio playlists: the SomaFM list and the public-station lists (`radio-*.m3u`). */
    function isRadioSrc(src) {
      return /somafm|\/radio-[a-z0-9-]+\.m3u/i.test(String(src || ""));
    }

    function renderM3uRow(e) {
      var li = document.createElement("li");
      var radio = isRadioSrc(e.m3u);
      var sub = radio
        ? "Radio" + (e.count ? " · " + plural(e.count, "station", "stations") : "")
        : "Playlist" + (e.count ? " · " + plural(e.count, "track", "tracks") : "");
      li.innerHTML =
        '<span class="ct-music-meta"><span class="ct-music-title">' +
        esc(e.title) +
        '<span class="ct-music-tag">Featured</span></span><span class="ct-music-sub">' +
        esc(sub) +
        "</span></span>" +
        '<span class="ct-music-acts"><button type="button" data-f="play" aria-label="' +
        esc("Play " + e.title) +
        '">Play</button></span>';
      li.onclick = function () {
        playFeaturedM3u(e);
      };
      li.querySelector('[data-f="play"]').onclick = function (ev) {
        ev.stopPropagation();
        playFeaturedM3u(e);
      };
      browserList.appendChild(li);
    }

    /** Playlists root: Featured (repo list, then this device's pins), then every playlist. */
    function renderFeatured(rows) {
      var list = mergeFeatured(featured, pins);
      if (!list.length) return;
      renderSection("Featured");
      list.forEach(function (e) {
        if (e.kind === "m3u") return renderM3uRow(e);
        var tracks = byPlaylist(rows, e.facet);
        renderGroupRow(e.title, plural(tracks.length, "track", "tracks"), tracks, { playlist: e.facet }, false, {
          tag: e.featured ? "Featured" : "Pinned",
          pin: e.pinned ? e.facet : null,
        });
      });
      renderSection("All playlists");
    }

    function rate(track, direction) {
      if (!writeAllowed()) return;
      thumbs = core("thumbs.set", { thumbs: thumbs, track: track, tap: direction });
      if (typeof opts.onThumbsChange === "function") opts.onThumbsChange(Object.assign({}, thumbs));
      renderBrowser();
    }

    function cacheBadge(track) {
      if (!track.url) return "";
      var key = cacheKey(track.url);
      var label = pendingUrls[key] ? "Downloading" : pinnedUrls[key] ? "Kept offline" :
        cachedUrls[key] ? (nativeOffline() ? "Saved" : "Downloaded") : "";
      return label ? '<span class="ct-music-cache-badge">' + label + '</span>' : "";
    }

    function renderTracks(rows) {
      var slice = rows.slice(0, MAX_TRACK_ROWS);
      slice.forEach(function (t) {
        var li = document.createElement("li");
        if (!canPlay(t)) li.classList.add("is-unavailable");
        li.innerHTML =
          '<span class="ct-music-cover" aria-hidden="true"></span>' +
          '<span class="ct-music-meta"><span class="ct-music-title">' +
          esc(trackLabel(t)) +
          '</span><span class="ct-music-sub">' +
          esc(trackSub(t) + (canPlay(t) ? "" : " · Unavailable")) +
          "</span>" + cacheBadge(t) + "</span>" +
          (function () {
            var tk = core("thumbs.key", { track: t });
            var tv = thumbs[tk] || "none";
            var offline = nativeOffline() ? pinnedUrls[cacheKey(t.url)] : isCached(t);
            var pending = pendingUrls[cacheKey(t.url)];
            var can = offline || pending ? { ok: true } : cacheability(t);
            var dlLabel = offline || pending
              ? (nativeOffline() ? "Remove offline pin for " : "Remove download of ") + trackLabel(t)
              : can.ok
                ? "Keep " + trackLabel(t) + " offline"
                : "Can't keep offline: " + can.why;
            return (
              '<span class="ct-music-acts">' +
              (writeAllowed()
                ? '<button type="button" data-a="up" class="' + (tv === "up" ? "is-on" : "") + '" aria-pressed="' + (tv === "up") + '" aria-label="Thumbs up" title="Thumbs up">👍</button>' +
                  '<button type="button" data-a="down" class="' + (tv === "down" ? "is-on" : "") + '" aria-pressed="' + (tv === "down") + '" aria-label="Thumbs down" title="Thumbs down">👎</button>'
                : "") +
              '<button type="button" data-a="next" aria-label="Play next" title="Play next">Next</button>' +
              '<button type="button" data-a="add" aria-label="Add ' + esc(trackLabel(t)) + ' to queue">Add</button>' +
              '<button type="button" data-a="play" aria-label="Play ' + esc(trackLabel(t)) + '">Play</button>' +
              (offlineCopies ? '<button type="button" data-a="dl" class="' + (offline ? "is-on" : "") + '"' +
              (offline ? ' aria-pressed="true"' : "") +
              (can.ok ? "" : ' aria-disabled="true"') +
              ' aria-label="' + esc(dlLabel) + '" title="' + esc(dlLabel) + '">' +
              icon("pin") + "</button>" : "") +
              "</span>"
            );
          })()
        ;
        var upBtn = li.querySelector('[data-a="up"]');
        if (upBtn) upBtn.onclick = function (ev) {
          ev.stopPropagation();
          rate(t, "up");
        };
        var downBtn = li.querySelector('[data-a="down"]');
        if (downBtn) downBtn.onclick = function (ev) {
          ev.stopPropagation();
          rate(t, "down");
        };
        li.querySelector('[data-a="next"]').onclick = function (ev) {
          ev.stopPropagation();
          if (!tracksForQueue([t]).length) return;
          var q = core("queue.play_next", { queue: { tracks: queue, index: index }, track: t });
          queue = q.tracks; index = q.index; emitQueue(); renderQueue();
          statusEl.textContent = "Queued next: " + trackLabel(t);
        };
        li.querySelector('[data-a="add"]').onclick = function (ev) {
          ev.stopPropagation();
          addTrack(t, false);
        };
        li.querySelector('[data-a="play"]').onclick = function (ev) {
          ev.stopPropagation();
          addTrack(t, true);
        };
        var dlBtn = li.querySelector('[data-a="dl"]');
        if (dlBtn) dlBtn.onclick = function (ev) {
          ev.stopPropagation();
          var key = cacheKey(t.url);
          if (nativeOffline() ? pinnedUrls[key] || pendingUrls[key] : isCached(t)) return dropOffline(t);
          var can = cacheability(t);
          if (!can.ok) {
            statusEl.textContent = "Can't keep offline: " + can.why;
            return;
          }
          keepOffline(t);
        };
        if (isPlayer) makeTrackSheet(t, li, '[data-a="play"]');
        else li.onclick = function () { selected = t; renderDetail(); };
        browserList.appendChild(li);
      });
      statusEl.textContent =
        "Showing " + slice.length + " of " + rows.length + " · " + allTracks.length + " in catalog";
    }

    function groupStatus(shown, total, noun) {
      statusEl.textContent =
        (shown < total ? "Showing " + shown + " of " : "") +
        total +
        " " +
        noun +
        (shown < total ? " — search to narrow" : "");
    }

    function loadSchedule(force) {
      if (schedule && !force) return;
      schedule = { loading: true };
      fetch(scheduleUrl, { credentials: "omit" })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.text();
        })
        .then(function (text) {
          var blocks = parseSchedule(text);
          schedule = blocks.length ? { blocks: blocks } : { error: "No <ct-schedule> slots in the schedule" };
        })
        .catch(function (err) {
          schedule = { error: "Couldn't load schedule (" + ((err && err.message) || "network") + ")" };
        })
        .then(function () {
          if (!destroyed && activeTab === "schedule") renderBrowser();
        });
    }

    function playScheduled(b, p) {
      if (!p) return;
      var title = b.at + " · " + p.title;
      schedulePlaying = b.at + "\n" + p.src;
      statusEl.textContent = "Starting " + title + "…";
      renderBrowser();
      if (typeof opts.onPlaySource !== "function") {
        statusEl.textContent = "This player can't start playlists";
        return;
      }
      Promise.resolve(opts.onPlaySource({ src: p.src, title: title })).then(
        function (n) {
          if (destroyed) return;
          statusEl.textContent =
            "Playing " + title + (typeof n === "number" && n > 0 ? " · " + plural(n, "track", "tracks") : "");
        },
        function (err) {
          if (destroyed) return;
          statusEl.textContent = "Couldn't play " + p.title + ((err && err.message) ? " (" + err.message + ")" : "");
        }
      );
    }

    function pad2(n) {
      return (n < 10 ? "0" : "") + n;
    }

    function todayStr() {
      var d = new Date();
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function dateLabel(ymd) {
      var p = ymd.split("-");
      var d = new Date(+p[0], +p[1] - 1, +p[2]);
      try {
        return d.toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      } catch (e) {
        return ymd;
      }
    }

    function timeZoneName() {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch (e) {
        return "";
      }
    }

    /** Slot in effect now (core schedule.live), only when the chosen date is today. */
    function scheduleLive() {
      if (!schedule || !schedule.blocks || schedDate !== todayStr()) return -1;
      var d = new Date();
      return liveSlot(schedule.blocks, d.getHours() * 60 + d.getMinutes());
    }

    function paintSchedTools() {
      if (schedFollowToday) schedDate = todayStr();
      var isToday = schedDate === todayStr();
      schedTodayEl.setAttribute("aria-pressed", isToday ? "true" : "false");
      if (schedDateEl.value !== schedDate) schedDateEl.value = schedDate;
      var tz = timeZoneName();
      schedTzEl.textContent = tz ? "Local time · " + tz : "Local time";
    }

    /** Moves the Now highlight without rebuilding the list (no focus theft on the minute tick). */
    function refreshLive() {
      if (schedFollowToday && schedDate !== todayStr()) return renderBrowser();
      var live = scheduleLive();
      slotEls.forEach(function (li, i) {
        var on = i === live;
        li.classList.toggle("is-live", on);
        var tag = li.querySelector(".is-now");
        if (on && !tag) {
          tag = document.createElement("span");
          tag.className = "ct-music-tag is-now";
          tag.textContent = "Now";
          li.querySelector(".ct-music-slot-at").insertAdjacentElement("afterend", tag);
        } else if (!on && tag) {
          tag.remove();
        }
      });
    }

    function renderSchedule() {
      loadSchedule(false);
      paintSchedTools();
      slotEls = [];
      if (!schedule || schedule.loading) {
        statusEl.textContent = "Loading schedule…";
        return;
      }
      if (schedule.error) {
        statusEl.textContent = schedule.error;
        return;
      }
      var isToday = schedDate === todayStr();
      var live = scheduleLive();
      var liveEl = null;
      renderSection(dateLabel(schedDate) + (isToday ? " · Today" : "") + " · daily schedule");
      schedule.blocks.forEach(function (b, i) {
        var li = document.createElement("li");
        li.className = "ct-music-slot" + (i === live ? " is-live" : "");
        li.innerHTML =
          '<span class="ct-music-meta"><span class="ct-music-slot-at">' +
          esc(b.at) +
          "</span>" +
          (i === live ? '<span class="ct-music-tag is-now">Now</span>' : "") +
          (b.random ? '<span class="ct-music-tag">Random pick</span>' : "") +
          (b.stop ? '<span class="ct-music-tag">until ' + esc(b.stop) + "</span>" : "") +
          "</span>" +
          '<span class="ct-music-acts"><button type="button" data-s="run" aria-label="' +
          esc("Run the " + b.at + " slot") +
          '">Run slot</button></span>';
        li.querySelector('[data-s="run"]').onclick = function (ev) {
          ev.stopPropagation();
          playScheduled(b, pickFromSlot(b));
        };
        li.onclick = function () {
          playScheduled(b, pickFromSlot(b));
        };
        browserList.appendChild(li);
        slotEls.push(li);
        if (i === live) liveEl = li;
        b.playlists.forEach(function (p) {
          var yt = isYouTubeSrc(p.src);
          var row = document.createElement("li");
          row.className = "ct-music-sched-item";
          if (schedulePlaying === b.at + "\n" + p.src) row.classList.add("is-active");
          row.innerHTML =
            '<span class="ct-music-meta"><span class="ct-music-title">' +
            esc(p.title) +
            '</span><span class="ct-music-sub">' +
            esc(yt ? "YouTube Music" : isRadioSrc(p.src) ? "Radio" : "Library playlist") +
            "</span></span>" +
            '<span class="ct-music-acts"><button type="button" data-s="play" aria-label="' +
            esc((yt ? "Open " : "Play ") + p.title) +
            '">' +
            (yt ? "Open" : "Play") +
            "</button></span>";
          row.onclick = function () {
            playScheduled(b, p);
          };
          browserList.appendChild(row);
        });
      });
      if (!statusEl.textContent || /^(Showing|Loading|\d+ slots? )/.test(statusEl.textContent)) {
        statusEl.textContent =
          plural(schedule.blocks.length, "slot", "slots") +
          (isToday ? " today" : " on " + schedDate) +
          " · tap a slot to run it, or a playlist to play it";
      }
      if (liveEl && !scheduleTimer) {
        liveEl.scrollIntoView({ block: "nearest" });
      }
      if (!scheduleTimer) {
        scheduleTimer = setInterval(function () {
          if (!destroyed && activeTab === "schedule") refreshLive();
        }, 30000);
      }
    }

    function copyText(text, label) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          statusEl.textContent = "Copied " + (label || text);
        }).catch(function () {
          statusEl.textContent = text;
        });
      } else {
        statusEl.textContent = text;
      }
    }

    function openExternalMedia(url) {
      if (!url) return;
      try {
        window.open(url, "_blank", "noopener");
      } catch (e) {}
    }

    async function loadFlashbackMovies() {
      var base = "https://flashbackrepository.org/";
      async function read(path) {
        var response = await fetch(base + path, { credentials: "omit" });
        if (!response.ok) throw new Error("Flashback catalog unavailable");
        return response.json();
      }
      var [index, manifest] = await Promise.all([read("index.json"), read("assets.manifest.json")]);
      var assets = new Set((manifest.assets || []).map(function (row) { return row.path; }));
      function publishedPath(path) {
        var parts = String(path || "").split("/").filter(Boolean);
        if (!parts.length || parts.some(function (part) { return part === "." || part === ".."; })) return "";
        return base + parts.map(encodeURIComponent).join("/");
      }
      return (index.projects || []).filter(function (project) { return project.status === "showing"; }).map(function (project) {
        var file = [project.mediaWeb, project.mediaMobile, project.media].find(function (name) {
          return /\.mp4$/i.test(name || "") && assets.has(project.path + "/" + name);
        });
        return {
          id: "flashback:" + project.slug, title: project.title, library: "Flashback",
          url: file ? publishedPath(project.path + "/" + file) : "",
          website: publishedPath(project.slug),
          subtitles: (Array.isArray(project.subtitles) ? project.subtitles : []).map(function (caption) {
            return { src: publishedPath(caption.src), label: caption.label, lang: caption.lang };
          }).filter(function (caption) { return caption.src; }),
        };
      });
    }

    function loadMovies(force) {
      if (moviesState && !force) return;
      var state = moviesState = { loading: true, personal: [], flashback: [], flashbackLoading: !moviesUrl };
      function paint() {
        if (moviesState !== state) return;
        state.rows = state.personal.concat(state.flashback);
        if (!destroyed && activeTab === "library" && filterMode === "movies") renderBrowser();
      }
      if (!moviesUrl) loadFlashbackMovies().then(function (rows) {
        state.flashback = rows;
      }, function () {
        state.flashbackError = true;
      }).finally(function () {
        state.flashbackLoading = false;
        paint();
      });
      var candidates = [];
      if (moviesUrl) candidates.push(moviesUrl);
      // The gateway ignores offset, so one page asks for the whole catalog.
      candidates.push("/clevos-movies?limit=5000");
      if (/clevos-host\//i.test(navigator.userAgent || "")) candidates.push("http://127.0.0.1:8088/clevos-movies?limit=5000");
      candidates.push("https://pub1.relaygateway.net/clevos-movies?limit=5000");
      function tryNext(idx) {
        if (idx >= candidates.length) {
          state.loading = false;
          state.personalError = true;
          paint();
          return;
        }
        var u = candidates[idx];
        var isQuery = u.indexOf("/clevos-movies") >= 0 && u.indexOf(".jsonl") < 0;
        fetch(u, { method: isQuery ? "QUERY" : "GET", headers: { Accept: "application/json" }, credentials: "omit" })
          .then(function (r) {
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.text();
          })
          .then(function (txt) {
            var rows = [];
            var trimmed = txt.trim();
            if (trimmed.indexOf("{") === 0 && trimmed.indexOf("\n") < 0) {
              var parsed = JSON.parse(trimmed);
              rows = parsed.results || parsed.rows || parsed.docs || parsed.movies || [];
            } else {
              trimmed.split(/\r?\n/).forEach(function (line) {
                if (!line.trim()) return;
                try { rows.push(JSON.parse(line)); } catch (e) {}
              });
            }
            if (!rows.length) {
              tryNext(idx + 1);
              return;
            }
            state.loading = false;
            state.personal = rows;
            paint();
          })
          .catch(function () {
            tryNext(idx + 1);
          });
      }
      tryNext(0);
    }

    function renderMovieRow(m) {
      var li = document.createElement("li");
      var smb = movieSmbUrl(m);
      var httpUrl = m.url && /^https?:\/\//i.test(m.url) ? m.url : "";
      var sub = [m.year, m.library, m.collection].filter(Boolean).join(" · ");
      var track = { id: m.website ? m.id : "clevos-movies:" + (m.id || m.path || httpUrl), url: httpUrl,
        title: m.title || m.path || "Untitled movie", content_kind: "movie",
        duration_ms: Number(m.duration_ms) || 0, subtitles: m.subtitles || [] };
      li.innerHTML =
        '<div class="ct-music-meta">' +
        '<span class="ct-music-title">' + esc(m.title || m.path || "Untitled movie") + "</span>" +
        '<span class="ct-music-sub">' + esc(sub || m.path || "") + "</span>" +
        "</div>" +
        '<span class="ct-music-acts">' +
        (httpUrl ? '<button type="button" data-mact="play">Play</button><button type="button" data-mact="queue">Add to queue</button>' : "") +
        (m.website ? '<button type="button" data-mact="site">Open on Flashback</button>' :
          '<button type="button" data-mact="vlc" title="Open in VLC">VLC</button>' +
          '<button type="button" data-mact="copy" title="Copy SMB path">Copy SMB</button>') +
        "</span>";
      var playBtn = li.querySelector('[data-mact="play"]');
      if (playBtn) {
        playBtn.onclick = function (ev) {
          ev.stopPropagation();
          addTrack(track, true);
        };
      }
      var queueBtn = li.querySelector('[data-mact="queue"]');
      if (queueBtn) queueBtn.onclick = function () { addTrack(track, false); };
      li.querySelector('[data-mact="vlc"]').onclick = function (ev) {
        ev.stopPropagation();
        openExternalMedia("vlc://" + (httpUrl || smb));
      };
      li.querySelector('[data-mact="copy"]').onclick = function (ev) {
        ev.stopPropagation();
        copyText(smb, "SMB path");
      };
      browserList.appendChild(li);
    }

    function renderMovies() {
      loadMovies(false);
      if (!moviesState || (!moviesState.rows?.length && (moviesState.loading || moviesState.flashbackLoading))) {
        statusEl.textContent = "Loading movies library…";
        return;
      }
      if (!moviesState.rows?.length && (moviesState.personalError || moviesState.flashbackError)) {
        statusEl.textContent = "Movie catalogs unavailable";
        return;
      }
      var missingCatalogs = (moviesState.personalError ? " · Personal catalog unavailable" : "") +
        (moviesState.flashbackError ? " · Flashback unavailable" : "");
      var q = str(query).trim().toLowerCase();
      var rows = (moviesState.rows || []).filter(function (m) {
        if (!q) return true;
        return (
          str(m.title).toLowerCase().indexOf(q) >= 0 ||
          str(m.year).toLowerCase().indexOf(q) >= 0 ||
          str(m.library).toLowerCase().indexOf(q) >= 0 ||
          str(m.collection).toLowerCase().indexOf(q) >= 0
        );
      });
      if (!drill.length && !q) {
        var libs = movieLibraries(rows);
        libs.forEach(function (g) {
          var li = document.createElement("li");
          li.innerHTML =
            '<button type="button" class="ct-music-open"><div class="ct-music-meta">' +
            '<span class="ct-music-title">' + esc(g.name) + "</span>" +
            '<span class="ct-music-sub">' + esc(plural(g.movies.length, "movie", "movies")) + "</span>" +
            "</div></button>";
          li.querySelector(".ct-music-open").onclick = function () {
            drill.push({ movieLibrary: g.name });
            renderBrowser();
          };
          browserList.appendChild(li);
        });
        statusEl.textContent = plural(libs.length, "movie library", "movie libraries") + " · " + plural(rows.length, "movie", "movies") + missingCatalogs;
        return;
      }
      var activeLib = drill.length && drill[0].movieLibrary ? drill[0].movieLibrary : "";
      var filtered = activeLib
        ? rows.filter(function (m) { return (str(m.library).trim() || "Other Movies") === activeLib; })
        : rows;
      filtered.slice(0, MAX_GROUP_ROWS).forEach(renderMovieRow);
      statusEl.textContent = plural(filtered.length, "movie", "movies") + (activeLib ? " in " + activeLib : "") + missingCatalogs;
    }

    function saveLanSources() {
      try {
        var custom = lanSources.filter(function (s) {
          return !DEFAULT_LAN_SOURCES.some(function (d) { return d.url === s.url; });
        });
        localStorage.setItem(LAN_STORAGE_KEY, JSON.stringify(custom));
      } catch (e) {}
    }

    function browseLanUrl(entry) {
      lanTrail.push(entry);
      if (/^smb:\/\//i.test(entry.url)) {
        lanEntries = { smbUrl: entry.url, error: "Browsers cannot browse raw SMB shares directly. Open in VLC/OS or use the native desktop/Android Music app." };
        renderBrowser();
        return;
      }
      lanEntries = { loading: true };
      renderBrowser();
      fetch(entry.url, { credentials: "omit" })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          var ct = r.headers.get("content-type") || "";
          return r.text().then(function (t) { return { text: t, ct: ct }; });
        })
        .then(function (res) {
          var items = [];
          if (res.ct.indexOf("json") >= 0) {
            var data = JSON.parse(res.text);
            (Array.isArray(data) ? data : data.items || data.entries || []).forEach(function (it) {
              var u = it.url || it.href || "";
              if (!u) return;
              items.push({ name: it.name || it.title || u, url: new URL(u, entry.url).href, isDir: !!it.isDir || /\/$/.test(u) });
            });
          } else {
            var doc = new DOMParser().parseFromString(res.text, "text/html");
            doc.querySelectorAll("a[href]").forEach(function (a) {
              var href = a.getAttribute("href");
              if (!href || href === "../" || href.indexOf("#") === 0) return;
              var abs = new URL(href, entry.url).href;
              items.push({ name: (a.textContent || href).trim(), url: abs, isDir: /\/$/.test(href) });
            });
          }
          lanEntries = { items: items };
          if (!destroyed && activeTab === "lan") renderBrowser();
        })
        .catch(function (err) {
          lanEntries = { error: "Couldn't browse " + entry.url + " (" + ((err && err.message) || "network/CORS") + ")" };
          if (!destroyed && activeTab === "lan") renderBrowser();
        });
    }

    function localApi() {
      return {
        playLocal: function (rec) {
          var Local = root.ClevertreeMusicLocal;
          if (!Local) return;
          Local.playable(rec).then(function (track) { addTrack(track, true); });
        },
        playCatalog: function (track) { addTrack(track, true); },
        addLocal: function (rec) {
          var Local = root.ClevertreeMusicLocal;
          if (!Local) return;
          Local.addToLibrary(rec.id).then(function () {
            statusEl.textContent = "Added to library";
            renderBrowser();
          }).catch(function (err) {
            statusEl.textContent = err && err.status === 403 ? "Write access required" : ((err && err.message) || "Could not add to library");
          });
        },
      };
    }

    function renderLocalPane() {
      browserList.textContent = "";
      groupHeadEl.hidden = true;
      navEl.hidden = true;
      var host = document.createElement("li");
      host.className = "ct-soulseek-host";
      browserList.appendChild(host);
      if (activeTab === "soulseek") {
        var ui = root.ClevertreeMusicSoulseek;
        if (!ui) {
          host.textContent = "Soulseek tools unavailable";
          return;
        }
        ui.render(host, localApi());
        return;
      }
      var Local = root.ClevertreeMusicLocal;
      if (!Local || !Local.renderList) {
        host.textContent = "Local file tools unavailable";
        return;
      }
      Local.renderList(host, localApi());
    }

    function renderLan() {
      browserList.textContent = "";
      groupHeadEl.hidden = true;
      navEl.hidden = !lanTrail.length;
      if (lanTrail.length) {
        crumbsEl.textContent = "";
        [{ name: "Local Network" }].concat(lanTrail).forEach(function (c, i) {
          var li = document.createElement("li");
          if (i === lanTrail.length) {
            var sp = document.createElement("span");
            sp.setAttribute("aria-current", "location");
            sp.textContent = c.name;
            li.appendChild(sp);
          } else {
            var btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = c.name;
            btn.onclick = function () {
              lanTrail = lanTrail.slice(0, i);
              lanEntries = null;
              if (lanTrail.length) browseLanUrl(lanTrail.pop());
              else renderBrowser();
            };
            li.appendChild(btn);
          }
          crumbsEl.appendChild(li);
        });
      }
      if (!lanTrail.length) {
        lanSources.forEach(function (s) {
          var li = document.createElement("li");
          li.innerHTML =
            '<button type="button" class="ct-music-open"><div class="ct-music-meta">' +
            '<span class="ct-music-title">' + esc(s.name) + "</span>" +
            '<span class="ct-music-sub">' + esc(s.url) + "</span>" +
            "</div></button>" +
            '<span class="ct-music-acts">' +
            '<button type="button" data-lact="open">Browse</button>' +
            (/^smb:\/\//i.test(s.url) ? '<button type="button" data-lact="copy">Copy SMB</button>' : "") +
            "</span>";
          var go = function () { browseLanUrl(s); };
          li.querySelector(".ct-music-open").onclick = go;
          li.querySelector('[data-lact="open"]').onclick = function (ev) { ev.stopPropagation(); go(); };
          var cp = li.querySelector('[data-lact="copy"]');
          if (cp) cp.onclick = function (ev) { ev.stopPropagation(); copyText(s.url, "SMB URL"); };
          browserList.appendChild(li);
        });
        statusEl.textContent = plural(lanSources.length, "LAN source", "LAN sources") + " · DLNA / HTTP / SMB";
        return;
      }
      if (!lanEntries || lanEntries.loading) {
        statusEl.textContent = "Connecting to " + lanTrail[lanTrail.length - 1].url + "…";
        return;
      }
      if (lanEntries.error) {
        statusEl.textContent = lanEntries.error;
        if (lanEntries.smbUrl) {
          var li = document.createElement("li");
          li.innerHTML =
            '<div class="ct-music-meta"><span class="ct-music-title">' + esc(lanEntries.smbUrl) + '</span>' +
            '<span class="ct-music-sub">SMB share — hand off to VLC or open Movies in Library</span></div>' +
            '<span class="ct-music-acts">' +
            '<button type="button" data-sact="vlc">Open in VLC</button>' +
            '<button type="button" data-sact="copy">Copy SMB</button>' +
            '<button type="button" data-sact="movies">Movies Library</button>' +
            "</span>";
          li.querySelector('[data-sact="vlc"]').onclick = function () { openExternalMedia("vlc://" + lanEntries.smbUrl); };
          li.querySelector('[data-sact="copy"]').onclick = function () { copyText(lanEntries.smbUrl, "SMB URL"); };
          li.querySelector('[data-sact="movies"]').onclick = function () {
            setMode("movies");
          };
          browserList.appendChild(li);
        }
        return;
      }
      (lanEntries.items || []).forEach(function (it) {
        var li = document.createElement("li");
        var vid = isVideoExt(it.url);
        var aud = isAudioExt(it.url);
        li.innerHTML =
          '<button type="button" class="ct-music-open"><div class="ct-music-meta">' +
          '<span class="ct-music-title">' + esc((it.isDir ? "📁 " : vid ? "🎬 " : aud ? "🎵 " : "") + it.name) + "</span>" +
          '<span class="ct-music-sub">' + esc(it.isDir ? "Folder" : vid ? "Video" : aud ? "Audio" : "File") + "</span>" +
          "</div></button>" +
          (!it.isDir ? '<span class="ct-music-acts"><button type="button" data-iact="play">Play</button><button type="button" data-iact="vlc">VLC</button></span>' : "");
        var act = function () {
          if (it.isDir) return browseLanUrl({ name: it.name, url: it.url, kind: "http" });
          if (vid) return addTrack({ id: it.url, url: it.url, title: it.name, content_kind: "video" }, true);
          if (typeof opts.onPlaySource === "function") return opts.onPlaySource({ src: it.url, title: it.name });
          openExternalMedia(it.url);
        };
        li.querySelector(".ct-music-open").onclick = act;
        var pb = li.querySelector('[data-iact="play"]');
        if (pb) pb.onclick = function (ev) { ev.stopPropagation(); act(); };
        var vb = li.querySelector('[data-iact="vlc"]');
        if (vb) vb.onclick = function (ev) { ev.stopPropagation(); openExternalMedia("vlc://" + it.url); };
        browserList.appendChild(li);
      });
      statusEl.textContent = plural((lanEntries.items || []).length, "item", "items");
    }

    /** library | schedule | lan | soulseek | local. Schedule is a browse tab under the header's Library tab. */
    function setActiveTab(tab) {
      activeTab = tab === "lan" || tab === "schedule" || (tab === "soulseek" && soulseekOn) || (tab === "local" && localFilesOn) ? tab : "library";
      if (activeTab === "library" || activeTab === "schedule") libraryTab = activeTab;
      var head = activeTab === "library" || activeTab === "schedule" ? "library" : activeTab;
      tabBtns.forEach(function (b) {
        var on = b.getAttribute("data-tab") === head;
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
      });
      browseTabsEl.hidden = activeTab !== "library" && activeTab !== "schedule";
      if (browserToolsEl) browserToolsEl.hidden = activeTab !== "library";
      schedToolsEl.hidden = activeTab !== "schedule";
      if (lanFormEl) lanFormEl.hidden = activeTab !== "lan";
      paintBrowseTabs();
      renderBrowser();
    }

    function setMode(mode) {
      if (mode === "schedule") return setActiveTab("schedule");
      if (mode === "downloaded" && !offlineCopies) mode = "songs";
      filterMode = MODE_LABELS[mode] ? mode : "songs";
      drill = [];
      selected = null;
      renderDetail();
      setActiveTab("library");
    }

    function currentMode() {
      return activeTab === "schedule" ? "schedule" : filterMode;
    }

    function selectedBrowseTab() {
      return browseTabsEl.querySelector('[aria-selected="true"]') || browseBtns[0];
    }

    function paintBrowseTabs() {
      paintPlayerTabs();
      var cur = currentMode();
      browseBtns.forEach(function (b) {
        var on = b.getAttribute("data-mode") === cur;
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
      });
      var sel = selectedBrowseTab();
      if (!sel || browseTabsEl.hidden) return;
      var left = sel.offsetLeft;
      var right = left + sel.offsetWidth;
      if (left < browseTabsEl.scrollLeft) browseTabsEl.scrollLeft = Math.max(0, left - 8);
      else if (right > browseTabsEl.scrollLeft + browseTabsEl.clientWidth) {
        browseTabsEl.scrollLeft = right - browseTabsEl.clientWidth + 8;
      }
    }

    /** Roving focus for a tablist: arrows / Home / End move focus and activate. */
    function rovingTabs(listEl, btns, activate) {
      listEl.addEventListener("keydown", function (ev) {
        if (ev.defaultPrevented) return;
        var list = Array.prototype.slice.call(btns);
        var at = list.indexOf(document.activeElement);
        if (at < 0) return;
        var to = -1;
        if (ev.key === "ArrowRight" || ev.key === "ArrowDown") to = (at + 1) % list.length;
        else if (ev.key === "ArrowLeft" || ev.key === "ArrowUp") to = (at - 1 + list.length) % list.length;
        else if (ev.key === "Home") to = 0;
        else if (ev.key === "End") to = list.length - 1;
        if (to < 0) return;
        ev.preventDefault();
        activate(list[to]);
        list[to].focus();
      });
    }

    function showPane(pane) {
      narrowPane = pane === "queue" || pane === "settings" ? pane : "browser";
      paneSwBtns.forEach(function (b) {
        var on = b.getAttribute("data-panesw") === narrowPane;
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
      });
      queuePaneEl.classList.toggle("is-off", narrowPane !== "queue");
      browserPaneEl.classList.toggle("is-off", narrowPane !== "browser");
      if (settingsPane) {
        var showSettings = narrowPane === "settings";
        if (settingsPane.hidden === showSettings) {
          settingsPane.hidden = !showSettings;
          opts.onSettingsVisibility?.(showSettings);
        }
      }
      paintPlayerTabs();
    }

    function paintPaneSwitch() {
      var qb = el.querySelector('[data-panesw="queue"]');
      if (qb) qb.textContent = queue.length ? "Queue · " + queue.length : "Queue";
    }

    function syncNarrow() {
      if (isPlayer) return;
      var w = el.clientWidth;
      if (!w) return;
      var n = w < NARROW_PX;
      if (n === narrow) return;
      narrow = n;
      el.classList.toggle("is-narrow", narrow);
      showPane(narrowPane);
      paintBrowseTabs();
    }
    var resizeObs = null;
    if (typeof ResizeObserver === "function") {
      resizeObs = new ResizeObserver(syncNarrow);
      resizeObs.observe(el);
    }

    function renderBrowser() {
      downloadTools.hidden = true;
      facetEl.hidden = isPlayer && (filterMode === "downloaded" || filterMode === "movies");
      searchEl.hidden = isPlayer && filterMode === "downloaded";
      if (thumbFilterEl) thumbFilterEl.closest("label").hidden = filterMode === "movies";
      browserList.textContent = "";
      if (activeTab === "lan") return renderLan();
      if (activeTab === "soulseek" || activeTab === "local") return renderLocalPane();
      if (activeTab === "schedule") {
        navEl.hidden = groupHeadEl.hidden = true;
        return renderSchedule();
      }
      renderNav();
      if (filterMode === "movies") return renderMovies();
      if (filterMode === "downloaded") {
        var dlRows = withThumbFilter(downloadedRows());
        updateDownloadTools();
        renderTracks(dlRows);
        statusEl.textContent = dlRows.length ? plural(dlRows.length, "saved song", "saved songs") :
          thumbFilter !== "all" ? "No saved songs match this thumbs filter." : "No saved or offline songs yet.";
        return;
      }
      if (!loaded) return;
      var rows = filteredTracks();
      var kind = levelKind();
      var groups;
      if (kind === "artists") {
        groups = artists(rows);
        groups.slice(0, MAX_GROUP_ROWS).forEach(function (g) {
          renderGroupRow(
            g.name,
            plural(g.albums, "album", "albums") + " · " + plural(g.tracks.length, "track", "tracks"),
            g.tracks,
            { artist: g.name },
            false
          );
        });
        groupStatus(Math.min(groups.length, MAX_GROUP_ROWS), groups.length, "artists");
        return;
      }
      if (kind === "albums") {
        groups = albums(rows);
        groups.slice(0, MAX_GROUP_ROWS).forEach(function (g) {
          renderGroupRow(
            g.album,
            g.artist + " · " + plural(g.tracks.length, "track", "tracks"),
            g.tracks,
            { album: g.album, artist: g.artist },
            true
          );
        });
        groupStatus(Math.min(groups.length, MAX_GROUP_ROWS), groups.length, "albums");
        return;
      }
      if (kind === "genres") {
        groups = genres(rows);
        groups.slice(0, MAX_GROUP_ROWS).forEach(function (g) {
          renderGroupRow(
            g.name,
            plural(g.artists, "artist", "artists") + " · " + plural(g.tracks.length, "track", "tracks"),
            g.tracks,
            { genre: g.name },
            false
          );
        });
        groupStatus(Math.min(groups.length, MAX_GROUP_ROWS), groups.length, "genres");
        return;
      }
      if (kind === "playlists") {
        if (!drill.length && !query.trim() && !filterPl) {
          renderFeatured(rows);
          var savedLink = document.createElement("li");
          savedLink.innerHTML = '<button type="button">Saved playlists</button>';
          savedLink.firstChild.onclick = openSavedPlaylists;
          browserList.appendChild(savedLink);
        }
        groups = playlists(rows);
        groups.slice(0, MAX_PLAYLIST_ROWS).forEach(function (g) {
          var feat = isFeaturedFacet(featured, g.name);
          renderGroupRow(
            g.name,
            plural(g.tracks.length, "track", "tracks"),
            g.tracks,
            { playlist: g.name },
            false,
            feat ? { tag: "Featured" } : { pin: g.name }
          );
        });
        groupStatus(Math.min(groups.length, MAX_PLAYLIST_ROWS), groups.length, "playlists");
        return;
      }
      renderTracks(rows);
    }

    function renderDetail() {
      if (!selected) {
        detailEl.hidden = true;
        return;
      }
      detailEl.hidden = false;
      var gs = (selected.genres || []).filter(function (g) {
        return str(g).trim();
      });
      detailEl.innerHTML =
        "<strong>" +
        esc(trackLabel(selected)) +
        "</strong><br>" +
        esc(trackSub(selected)) +
        "<br>" +
        "id: " +
        esc(selected.id || "") +
        (selected.album_artist ? "<br>album artist: " + esc(selected.album_artist) : "") +
        (gs.length ? "<br>genres: " + esc(gs.join(" · ")) : "") +
        (selected.youtube_id ? "<br>youtube: " + esc(selected.youtube_id) : "") +
        (selected.url ? "<br>url: " + esc(selected.url) : "") +
        (selected.playlists && selected.playlists.length
          ? "<br>playlists: " + esc(selected.playlists.join(" · "))
          : "");
    }

    function fillFacets() {
      facetEl.innerHTML = '<option value="">All playlists</option>';
      facets.slice(0, MAX_PLAYLIST_ROWS).forEach(function (f) {
        var opt = document.createElement("option");
        opt.value = f.name;
        opt.textContent = f.name + " (" + f.count + ")";
        facetEl.appendChild(opt);
      });
    }

    var closeBtn = el.querySelector('[data-act="close"]');
    if (closeBtn) {
      closeBtn.onclick = function () {
        if (typeof opts.onClose === "function") opts.onClose();
      };
    }
    function headTab(b) {
      var t = b.getAttribute("data-tab");
      setActiveTab(t === "lan" || t === "soulseek" || t === "local" ? t : libraryTab);
    }
    tabBtns.forEach(function (b) {
      b.onclick = function () {
        headTab(b);
      };
    });
    rovingTabs(el.querySelector(".ct-music-tabs"), tabBtns, headTab);
    function browseTab(b) {
      setMode(b.getAttribute("data-mode"));
    }
    browseBtns.forEach(function (b) {
      b.onclick = function () {
        browseTab(b);
      };
    });
    rovingTabs(browseTabsEl, browseBtns, browseTab);
    function paneTab(b) {
      showPane(b.getAttribute("data-panesw"));
    }
    paneSwBtns.forEach(function (b) {
      b.onclick = function () {
        paneTab(b);
      };
    });
    rovingTabs(el.querySelector(".ct-music-panesw"), paneSwBtns, paneTab);
    function openPlayerTab(mode) {
      var tab = playerButtons.find(function (button) { return button.getAttribute("data-player-tab") === mode; });
      if (tab) { tab.click(); tab.focus(); }
    }

    var savedDialog;
    function openSavedPlaylists(eventOrButton) {
      if (savedDialog && savedDialog.open) return;
      var opener = (eventOrButton && (eventOrButton.currentTarget || eventOrButton)) || document.activeElement;
      var dialog = document.createElement("dialog");
      savedDialog = dialog;
      dialog.className = "ct-playlist-dialog ct-saved-playlists";
      dialog.setAttribute("aria-label", "Saved playlists");
      dialog.innerHTML = '<header><h3 tabindex="-1">Saved playlists</h3><button type="button" data-sp="close">Close</button></header>' +
        '<button type="button" data-sp="import">Import M3U</button><p role="status"></p><p data-sp="empty">No saved playlists yet. Save the queue or import an M3U file.</p>' +
        '<ul class="ct-music-list" aria-label="Saved playlists"></ul>';
      var list = dialog.querySelector("ul");
      var message = dialog.querySelector('[role="status"]');
      var importButton = dialog.querySelector('[data-sp="import"]');

      function renderSaved() {
        dialog.querySelector('[data-sp="empty"]').hidden = saved.length > 0;
        list.replaceChildren(...saved.map(function (playlist) {
          var row = document.createElement("li");
          row.innerHTML = '<span class="ct-music-meta"><strong></strong><span class="ct-music-sub"></span></span><span class="ct-music-acts">' +
            '<button type="button" data-sp="play">Play</button><button type="button" data-sp="add">Add to queue</button>' +
            '<button type="button" data-sp="ren">Rename</button><button type="button" data-sp="exp">Export</button>' +
            '<button type="button" data-sp="del">Delete</button></span>';
          row.querySelector("strong").textContent = playlist.name;
          row.querySelector(".ct-music-sub").textContent = plural((playlist.tracks || []).length, "track", "tracks");
          var tracks = playlist.tracks || [];
          function action(key, run) {
            var b = row.querySelector('[data-sp="' + key + '"]');
            b.setAttribute("aria-label", b.textContent + " " + playlist.name);
            b.onclick = function () { run(b); };
          }
          action("play", function () { groupAction(tracks, "play", playlist.name, playlistPointer(playlist.name, { saved_id: playlist.id })); dialog.close(); });
          action("add", function () { groupAction(tracks, "add", playlist.name, playlistPointer(playlist.name, { saved_id: playlist.id })); message.textContent = statusEl.textContent; });
          action("ren", function (button) {
            playlistDialog("Rename playlist", playlist.name, "Rename", button, function (name) {
              if (!name || saved.some(function (other) { return other.id !== playlist.id && other.name === name; })) {
                message.textContent = name ? "A playlist already uses that name." : "Enter a playlist name.";
                return;
              }
              saved = core("playlists.rename", { list: saved, id: playlist.id, name: name });
              emitPlaylists();
              var index = saved.findIndex(function (other) { return other.id === playlist.id; });
              renderSaved();
              (list.children[index]?.querySelector('[data-sp="ren"]') || importButton).focus();
            });
          });
          action("exp", function () {
            var a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([core("playlists.export_m3u", { playlist: playlist })], { type: "audio/x-mpegurl" }));
            a.download = (playlist.name || "playlist") + ".m3u";
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
          });
          action("del", function (button) {
            playlistDialog("Delete " + playlist.name + "?", null, "Delete", button, function () {
              var index = saved.indexOf(playlist);
              saved = core("playlists.delete", { list: saved, id: playlist.id });
              emitPlaylists();
              renderSaved();
              (list.children[Math.min(index, list.children.length - 1)]?.querySelector('[data-sp="del"]') || importButton).focus();
            });
          });
          return row;
        }));
      }

      importButton.onclick = function () {
        var input = document.createElement("input");
        input.type = "file";
        input.accept = ".m3u,.m3u8,text/plain";
        input.onchange = async function () {
          var file = input.files[0];
          if (!file) return;
          try {
            var tracks = core("playlists.import_m3u", { text: await file.text(), base: "" });
            if (!tracks.length) { message.textContent = "No tracks found in M3U."; return; }
            if (destroyed) return;
            var base = file.name.replace(/\.m3u8?$/i, "").trim() || "Imported playlist";
            var name = base;
            for (var n = 2; saved.some(function (other) { return other.name === name; }); n++) name = base + " " + n;
            saved = core("playlists.save", { list: saved, name: name, tracks: tracks });
            emitPlaylists();
            if (dialog.open) renderSaved();
            (dialog.open ? message : statusEl).textContent = "Imported " + name + ".";
          } catch (error) {
            (dialog.open ? message : statusEl).textContent = "Couldn't import that M3U file.";
          }
        };
        input.click();
      };
      dialog.querySelector('[data-sp="close"]').onclick = function () { dialog.close(); };
      dialog.addEventListener("close", function () {
        dialog.remove();
        savedDialog = null;
        if (opener && opener.isConnected) opener.focus();
      }, { once: true });
      renderSaved();
      el.append(dialog);
      dialog.showModal();
      dialog.querySelector("h3").focus();
    }

    if (playerTabs) {
      function playerTab(button) {
        var mode = button.getAttribute("data-player-tab");
        if (mode === "settings") return showPane("settings");
        showPane(mode === "queue" ? "queue" : "browser");
        if (mode === "lan" || mode === "soulseek" || mode === "local") setActiveTab(mode);
        else if (mode !== "queue") setMode(mode);
        watchCache();
      }
      el.querySelector('[data-act="saved-playlists"]').onclick = openSavedPlaylists;
      playerButtons.forEach(function (button) {
        button.onclick = function () { playerTab(button); };
      });
      rovingTabs(playerTabs, playerButtons, playerTab);
    }
    schedTodayEl.onclick = function () {
      schedFollowToday = true;
      renderBrowser();
    };
    schedDateEl.onchange = function () {
      var v = str(schedDateEl.value);
      schedFollowToday = !v || v === todayStr();
      schedDate = v || todayStr();
      renderBrowser();
    };
    if (lanFormEl && lanUrlEl) {
      lanFormEl.onsubmit = function (ev) {
        ev.preventDefault();
        var raw = str(lanUrlEl.value).trim();
        if (!raw) return;
        var kind = /^smb:\/\//i.test(raw) ? "smb" : "http";
        var entry = { name: raw.replace(/^https?:\/\/|^smb:\/\//i, ""), url: raw, kind: kind };
        if (!lanSources.some(function (s) { return s.url === raw; })) {
          lanSources.push(entry);
          saveLanSources();
        }
        lanUrlEl.value = "";
        browseLanUrl(entry);
      };
    }
    function playlistDialog(title, value, confirmLabel, opener, onConfirm, explanation) {
      var dialog = document.createElement("dialog");
      dialog.className = "ct-playlist-dialog";
      dialog.setAttribute("aria-label", title);
      dialog.innerHTML = '<form method="dialog"><h3></h3><label>Playlist name <input required></label>' +
        '<div><button value="cancel" formnovalidate>Cancel</button><button value="confirm"></button></div></form>';
      dialog.querySelector("h3").textContent = title;
      if (explanation) {
        var note = document.createElement("p");
        note.textContent = explanation;
        note.id = panelID + "-confirmation";
        dialog.setAttribute("aria-describedby", note.id);
        dialog.querySelector("h3").after(note);
      }
      var input = dialog.querySelector("input");
      input.value = value;
      if (value === null) { input.value = ""; input.closest("label").hidden = true; input.disabled = true; }
      dialog.querySelector('[value="confirm"]').textContent = confirmLabel;
      dialog.addEventListener("close", function () {
        dialog.remove();
        if (opener.isConnected && !opener.disabled) opener.focus();
        if (dialog.returnValue === "confirm") onConfirm(input.value.trim());
      }, { once: true });
      (opener.closest("dialog[open]") || el).append(dialog);
      dialog.showModal();
      if (value === null) dialog.querySelector('[value="cancel"]').focus();
      else { input.focus(); input.select(); }
    }

    var downloadTools = el.querySelector('[data-role="downloads-tools"]');
    var removeDownloads = el.querySelector('[data-act="remove-downloads"]');
    var usageEl = el.querySelector('[data-role="download-usage"]');
    var clearing = false;
    function updateDownloadTools() {
      var native = nativeOffline();
      var usage = cacheInfo && cacheInfo.usage;
      downloadTools.hidden = !native && !webDownloadsReady && !downloadedRows().length;
      removeDownloads.disabled = clearing || (native ? !usage || !usage.auto_count : !downloadedRows().length);
      if (native) {
        usageEl.textContent = usage ? "Saved songs: " + sizeLabel(usage.auto + usage.pinned) + " of " +
          sizeLabel(usage.cap) + ", " + sizeLabel(usage.pinned) + " kept offline." +
          (cacheInfo.enabled ? "" : " Saving played songs is off.") : "Checking saved songs…";
      } else {
        usageEl.textContent = plural(downloadedRows().length, "browser download", "browser downloads");
      }
    }

    function sizeLabel(bytes) {
      return bytes >= 1073741824 ? (bytes / 1073741824).toFixed(1) + " GB" :
        (bytes / 1048576).toFixed(bytes ? 1 : 0) + " MB";
    }

    removeDownloads.onclick = function () {
      var native = nativeOffline();
      if (removeDownloads.disabled) return;
      playlistDialog(native ? "Clear unpinned cache?" : "Remove all browser downloads?", null,
        native ? "Clear cache" : "Remove", removeDownloads, function () {
          if (clearing) return;
          clearing = true;
          updateDownloadTools();
          var result = native ? native.clearUnpinned().then(refreshCachedUrls) :
            Promise.allSettled(downloadedRows().map(removeOfflineCopy)).then(function (settled) {
              var failed = settled.filter(function (item) { return item.status === "rejected"; }).length;
              if (failed) throw new Error("Couldn't remove " + plural(failed, "download", "downloads") + ".");
            });
          result.then(function () {
            return native ? "Unpinned cache cleared." : "Browser downloads removed.";
          }, function (error) {
            return native ? "Couldn't clear the cache. Try again." : error.message;
          }).then(function (message) {
            if (destroyed) return;
            clearing = false;
            renderQueue();
            renderBrowser();
            statusEl.textContent = message;
            if (removeDownloads.disabled && filterMode === "downloaded" && document.activeElement === document.body) {
              var tab = el.querySelector('[data-player-tab="downloaded"], [data-mode="downloaded"]');
              if (tab) tab.focus();
            }
          });
        }, native ? "Removes automatically saved songs. Songs kept offline stay on this device." : "");
    };

    function savePlaylist(name, tracks, opener) {
      if (!name) {
        statusEl.textContent = "Enter a playlist name.";
        return;
      }
      function save() {
        saved = core("playlists.save", { list: saved, name: name, tracks: tracks });
        emitPlaylists();
        if (filterMode === "playlists") renderBrowser();
        if (isPlayer && !el.contains(document.activeElement) && playerTabs) {
          playerTabs.querySelector('[aria-selected="true"]').focus();
        }
        statusEl.textContent = "Saved playlist: " + name;
      }
      if (saved.some(function (playlist) { return playlist.name === name; })) {
        playlistDialog("Replace " + name + "?", null, "Replace", opener, save);
      } else save();
    }

    var saveQBtn = el.querySelector('[data-act="save-queue"]');
    if (saveQBtn) saveQBtn.onclick = function () {
      if (!queue.length) return;
      var tracks = queue.filter(function (row) { return !isPlaylist(row); });
      if (!tracks.length) {
        statusEl.textContent = "Load a playlist before saving the queue.";
        return;
      }
      playlistDialog("Save queue as playlist", "My playlist", "Save", saveQBtn, function (name) {
        savePlaylist(name, tracks, saveQBtn);
      });
    };
    el.querySelector('[data-act="clear-queue"]').onclick = function (ev) {
      if (!queue.length) return;
      playlistDialog("Clear queue?", null, "Clear", ev.currentTarget, function () {
        queue = [];
        index = 0;
        emitQueue();
        renderQueue();
        if (isPlayer) {
          var browse = queueList.querySelector("button");
          if (browse) browse.focus();
        }
      });
    };
    backEl.onclick = function () {
      if (activeTab === "lan") {
        lanTrail.pop();
        lanEntries = null;
        if (lanTrail.length) browseLanUrl(lanTrail.pop());
        else renderBrowser();
        return;
      }
      goUp(1);
    };
    el.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape" || narrowPane === "settings" || !drill.length || ev.target.closest(".ct-playlist-dialog[open]")) return;
      ev.preventDefault();
      ev.stopPropagation();
      goUp(1);
    });
    searchEl.oninput = function () {
      query = searchEl.value || "";
      renderBrowser();
    };
    facetEl.onchange = function () {
      filterPl = facetEl.value || "";
      if (filterMode === "playlists") return setMode("songs");
      renderBrowser();
    };

    showPane(narrowPane);
    syncNarrow();
    renderQueue();
    updateCacheView().catch(function () {});
    Promise.all([loadCatalog(catalogUrl), loadFacets(facetsUrl), loadFeatured(featuredUrl)]).then(
      function (pair) {
        if (destroyed) return;
        allTracks = pair[0].tracks || [];
        facets = pair[1] || [];
        featured = pair[2] || [];
        loaded = true;
        fillFacets();
        renderBrowser();
      },
      function (err) {
        if (destroyed) return;
        console.warn("[ct-music] catalog", err);
        if (offlineCopies && navigator.onLine === false && activeTab === "library") setMode("downloaded");
        if (!(activeTab === "library" && filterMode === "downloaded")) statusEl.textContent = "Couldn't load catalog";
      }
    );

    return {
      destroy: function () {
        destroyed = true;
        if (stopTabReorder) stopTabReorder();
        if (unmountTabs) unmountTabs();
        clearTimeout(availTimer);
        if (dropChannelDot) dropChannelDot();
        root.removeEventListener("online", syncOffline);
        root.removeEventListener("offline", syncOffline);
        if (scheduleTimer) clearInterval(scheduleTimer);
        clearInterval(cacheRefreshTimer);
        if (resizeObs) resizeObs.disconnect();
        el.classList.remove("is-narrow");
        if (settingsPane) {
          settingsPane.hidden = true;
          opts.onSettingsVisibility?.(false);
          settingsHome.append(settingsPane);
        }
        el.textContent = "";
      },
      rate: rate,
      openPlayerTab: openPlayerTab,
      openSavedPlaylists: openSavedPlaylists,
      expandPlaylist: function (pointer) {
        function tracksFromCatalog() {
          if (pointer && pointer.saved_id) {
            var found = saved.filter(function (p) { return p.id === pointer.saved_id; })[0];
            return (found && found.tracks ? found.tracks : []).map(function (t) { return Object.assign({}, t); });
          }
          var path = pointer && Array.isArray(pointer.playlist_path) ? pointer.playlist_path : [];
          return applyPath(allTracks, path).map(function (t) { return Object.assign({}, t); });
        }
        var ready = allTracks.length ? Promise.resolve() : loadCatalog(opts.catalogUrl || "").then(function (cat) {
          allTracks = (cat && cat.tracks) || [];
        });
        return ready.then(function () {
          var rows = tracksForQueue(tracksFromCatalog());
          if (pointer && pointer.random) rows = shuffled(rows);
          return rows;
        });
      },
      setQueue: function (q, idx) {
        queue = Array.isArray(q) ? q.slice() : [];
        index = idx | 0;
        renderQueue();
      },
      setIndex: function (idx) {
        index = idx | 0;
        renderQueue();
      },
      render: function () {
        renderQueue();
        renderBrowser();
      },
    };
  }

  var api = {
    /** Resolves when `browse`, `featured`, `parseSchedule` and `liveSlot` can be called. */
    ready: coreReady,
    mount: mount,
    loadCatalog: loadCatalog,
    browse: Object.assign({}, browse, { movieLibraries: movieLibraries }),
    featured: featuredApi,
    parseSchedule: parseSchedule,
    liveSlot: liveSlot,
  };
  root.ClevertreeMusicLibrary = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
