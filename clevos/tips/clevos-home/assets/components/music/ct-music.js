/**
 * <ct-music>: Clevertree Music web component (inline bar 460×96 / 320×72 + expandable library
 * sheet / standalone app). Logic runs in ct-music-core (WASM, ./music-core.js), shared with
 * Android and desktop. Icons and tokens come from UI kit v1.1 (./icons/sprite.svg, ./music-theme.css).
 */
(function (root) {
  "use strict";
  if (typeof customElements === "undefined" || customElements.get("ct-music")) return;

  var BASE = (function () {
    var s = typeof document !== "undefined" ? document.currentScript : null;
    if (s && s.src) return s.src.replace(/[^/]*$/, "");
    return "/assets/components/music/";
  })();

  var QUEUE_KEY = "clevertree.music.queue.v1";
  var LINKS_KEY = "clevertree.music.links.v1";
  var PLAYLISTS_KEY = "clevertree.music.playlists.v1";
  var PINS_KEY = "clevertree.music.pins.v1";
  var SHUFFLE_KEY = "clevertree.music.shuffle.v1";
  var XFADE_KEY = "clevertree.music.crossfade.v1";
  var PREVIEW_KEY = "clevertree.music.preview.v1";
  var PREVIEW_MIN_S = 3;
  var PREVIEW_MAX_S = 600;
  var PREVIEW_FADE_S = 3; // when crossfade is off
  var REPEAT_KEY = "clevertree.music.repeat.v1";
  var VOLUME_KEY = "clevertree.music.volume.v1";
  var MAC_SPLIT_KEY = "clevertree.music.macos-split.v1";
  var nextNowPlayingId = 0;
  var nextLinkDialogId = 0;
  var MUTED_KEY = "clevertree.music.muted.v1";
  var LOUDNESS_KEY = "clevertree.music.loudness.v1";
  var SPECTRUM_KEY = "clevertree.music.spectrum.v1";
  var THUMBS_KEY = "clevertree.music.thumbs.v1";
  var EXCLUDE_THUMBS_DOWN_KEY = "clevertree.music.exclude_thumbs_down.v1";
  var PLAYER_APPEARANCE_KEY = "clevertree.music.appearance.v1";
  var PLAYER_PACK_KEY = "clevertree.music.theme-pack.v1";
  var musicPacks;
  var galleryCount = 0;
  var packRoles = {
    "ct-canvas": "bg", "ct-paper": "surface", "ct-surface-panel": "surface", "ct-surface-popup": "raised",
    "ct-neutral-1": "bg", "ct-neutral-2": "surface", "ct-neutral-3": "raised", "ct-neutral-5": "hover",
    "ct-neutral-7": "border", "ct-neutral-11": "muted", "ct-neutral-12": "text",
    "ct-ink": "text", "ct-muted": "muted", "ct-content-primary": "text", "ct-content-secondary": "muted",
    "ct-line": "divider", "ct-line-default": "divider", "ct-focus-ring": "focus",
    "ct-action": "accent", "ct-action-ink": "on_accent", "ct-action-primary": "accent",
    "ct-action-primary-fg": "on_accent", "ct-action-primary-hover-fg": "on_accent",
    "ct-action-primary-pressed-fg": "on_accent", "ct-action-primary-hover": "accent",
    "ct-action-primary-pressed": "accent", "ct-action-ghost-hover": "hover",
    "ct-selection-fill": "selected", "ct-selection-bg": "selected", "ct-selection-text": "text",
    "ct-progress-fill": "progress_fill", "ct-progress-track": "progress_track",
  };
  var HIDE_DISLIKED_KEY = "clevertree.music.hideDisliked.v1";
  /** Offline copies written by the library's Keep offline button (music-library.js). */
  var CACHE_NAME = "ct-music-cache-v1";

  var DEFAULT_CATALOG = "https://clevos-music.b-cdn.net/catalog/browse.jsonl";
  var DEFAULT_SCHEDULE = "https://clevos.app/hooks/client/schedules/day.md";
  var STYLE_ID = "ct-music-element-style";
  var THEME_ID = "ct-music-theme-link";
  var SPRITE_URL = BASE + "icons/sprite.svg";

  function icon(name, cls) {
    return (
      '<svg class="ct-ic' +
      (cls ? " " + cls : "") +
      '" aria-hidden="true" viewBox="0 0 24 24"><use href="' +
      SPRITE_URL +
      "#ct-" +
      name +
      '"></use></svg>'
    );
  }

  function ensureThemeAndStyle() {
    if (!document.getElementById(THEME_ID)) {
      var link = document.createElement("link");
      link.id = THEME_ID;
      link.rel = "stylesheet";
      link.href = BASE + "music-theme.css";
      document.head.appendChild(link);
    }
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent =
      "ct-music{display:block;container-type:inline-size;font-family:var(--ct-font-ui,system-ui,sans-serif);color:var(--ct-content-primary,inherit)}" +
      "ct-music .ct-ic{width:20px;height:20px;display:block;flex-shrink:0}" +
      "ct-music .ct-music-bar{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:var(--ct-radius-panel,10px);border:1px solid var(--ct-line-default,rgba(128,128,128,.25));background:var(--ct-surface-panel,transparent)}" +
      "ct-music .ct-music-top{display:flex;align-items:center;gap:8px;min-width:0}" +
      "ct-music .ct-music-bar .ct-music-meta{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}" +
      "ct-music .ct-music-now{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ct-content-primary,inherit)}" +
      "ct-music .ct-music-now.is-idle,ct-music .ct-music-now.is-status{opacity:.7;font-weight:500}" +
      "ct-music .ct-music-now.is-error{color:var(--ct-status-danger-fg,#e5484d)}" +
      "ct-music .ct-music-bar .ct-music-sub{font-size:12px;color:var(--ct-content-secondary,inherit);opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      "ct-music .ct-music-spec{width:74px;height:18px;flex-shrink:0;display:block;cursor:pointer}" +
      "ct-music .ct-music-spec[hidden]{display:none}" +
      "ct-music .ct-music-spec:fullscreen{display:block;width:100%;height:100%;background:var(--ct-canvas,#111a16);padding:6vh 4vw;box-sizing:border-box}" +
      "ct-music .ct-music-time{font-size:12px;font-family:var(--ct-font-mono,ui-monospace,monospace);font-variant-numeric:tabular-nums;color:var(--ct-content-secondary,inherit);white-space:nowrap}" +
      "ct-music .ct-music-row{display:flex;align-items:center;gap:4px;min-width:0}" +
      "ct-music .ct-transport{display:flex;align-items:center;gap:2px;flex-shrink:0}" +
      "ct-music button.ct-btn.ct-icon{appearance:none;border:0;background:transparent;color:var(--ct-content-primary,inherit);width:32px;height:32px;border-radius:var(--ct-radius-control,6px);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:background var(--ct-motion-hover,80ms)}" +
      "ct-music button.ct-btn.ct-icon:hover{background:var(--ct-action-ghost-hover,rgba(128,128,128,.14))}" +
      "ct-music button.ct-btn.ct-icon[data-ct=play]{background:var(--ct-action-primary,#337d56);color:var(--ct-action-primary-fg,#fff);width:40px;height:32px}" +
      "ct-music button.ct-btn.ct-icon[data-ct=play]:hover{background:var(--ct-action-primary-hover,#2a6948)}" +
      "ct-music button.ct-btn.ct-icon[aria-pressed=true]{background:var(--ct-selection-fill,rgba(51,125,86,.22));color:var(--ct-selection-text,var(--ct-content-primary,inherit))}" +
      "ct-music .ct-music-seek{flex:1;min-width:60px;accent-color:var(--ct-progress-fill,#83c99a);cursor:pointer;height:20px}" +
      "ct-music .ct-music-vol-wrap{display:inline-flex;align-items:center;gap:4px}" +
      "ct-music .ct-music-vol{width:76px;accent-color:var(--ct-progress-fill,#83c99a);cursor:pointer;height:20px}" +
      "ct-music .ct-music-more-wrap{position:relative;display:inline-flex}" +
      "ct-music .ct-music-more-pop{position:absolute;right:0;top:100%;z-index:30;margin-top:6px;width:270px;padding:10px;border-radius:var(--ct-radius-panel,10px);border:1px solid var(--ct-line-default,rgba(128,128,128,.25));background:var(--ct-surface-popup,#18231d);color:var(--ct-surface-popup-fg,inherit);box-shadow:0 2px 8px rgba(0,0,0,.25);display:flex;flex-direction:column;gap:6px;font-size:13px}" +
      "ct-music .ct-music-more-pop[hidden]{display:none}" +
      "ct-music .ct-music-more-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;padding:2px 4px;border-radius:6px;cursor:pointer;border:0;background:transparent;color:inherit;font:inherit;width:100%;text-align:left}" +
      "ct-music .ct-music-more-row:hover{background:var(--ct-action-ghost-hover,rgba(128,128,128,.12))}" +
      "ct-music .ct-music-more-left{display:inline-flex;align-items:center;gap:8px}" +
      "ct-music .ct-music-more-val{font-size:12px;color:var(--ct-content-secondary,inherit)}" +
      "ct-music .ct-music-artist{display:none;font-size:12px;color:var(--ct-content-secondary,inherit);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}" +
      "ct-music .ct-music-more-vol{display:none;align-items:center;gap:8px;min-height:32px;padding:2px 4px}" +
      "ct-music .ct-music-more-vol input{flex:1;accent-color:var(--ct-progress-fill,#83c99a)}" +
      "@container (max-width:390px){" +
      "ct-music .ct-music-spec,ct-music .ct-music-vol-wrap,ct-music .ct-music-bar .ct-music-sub{display:none}" +
      "ct-music .ct-music-bar{padding:7px 8px;gap:4px;min-height:72px;box-sizing:border-box}" +
      "ct-music .ct-music-top{height:20px}" +
      "ct-music .ct-music-bar .ct-music-meta{flex-direction:row;align-items:baseline;gap:6px}" +
      "ct-music .ct-music-now{flex:0 1 auto;min-width:0}" +
      "ct-music .ct-music-artist{display:block;flex:0 10 auto}" +
      "ct-music .ct-music-artist:empty{display:none}" +
      "ct-music .ct-music-more-vol{display:flex}" +
      "}" +
      "@container (max-width:720px){" +
      "ct-music[layout=standalone] .ct-music-bar{order:3;margin-top:8px}" +
      "ct-music[layout=standalone] .ct-music-video-stage{order:1}" +
      "ct-music[layout=standalone] .ct-music-embed{order:2;margin-top:0}" +
      "ct-music[layout=standalone] .ct-music-more-pop{top:auto;bottom:100%;margin-top:0;margin-bottom:6px}" +
      "}" +
      "ct-music .ct-music-embed{margin-top:10px}" +
      "ct-music[layout=standalone]{display:flex;flex-direction:column;height:100%}" +
      "ct-music[layout=standalone] .ct-music-embed{flex:1;min-height:0;display:flex;flex-direction:column;margin-top:10px}" +
      "ct-music[layout=standalone] .ct-music-sheet{flex:1;min-height:0;max-height:none}" +
      "ct-music .ct-music-video-stage{margin-top:10px;border-radius:8px;overflow:hidden;background:#000}" +
      "ct-music .ct-music-video-stage[hidden]{display:none}" +
      "ct-music .ct-music-video-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;font-size:.85rem;background:rgba(255,255,255,.08);color:#fff}" +

      "ct-music dialog.ct-music-dialog{width:min(960px,96vw);max-width:96vw;padding:12px;border-radius:12px;border:1px solid var(--ct-line-default,rgba(128,128,128,.25));background:var(--ct-surface-panel,#18231d);color:var(--ct-content-primary,inherit)}" +
      "ct-music dialog.ct-music-dialog::backdrop{background:rgba(0,0,0,.45)}";
    document.head.appendChild(s);
  }

  function MC() {
    return root.ClevertreeMediaController || null;
  }

  function readJson(key, fallback) {
    try {
      var raw = root.localStorage && root.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      if (!root.localStorage) return;
      var s = JSON.stringify(value);
      if (s.length > 1800000 && key === PLAYLISTS_KEY && Array.isArray(value) && value.length > 1) {
        writeJson(key, value.slice(1));
        return;
      }
      root.localStorage.setItem(key, s);
    } catch (e) {}
  }

  function loadScriptOnce(url, check) {
    if (check()) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-ct-src="' + url + '"]');
      if (existing) {
        existing.addEventListener("load", function () { resolve(); });
        existing.addEventListener("error", reject);
        return;
      }
      var s = document.createElement("script");
      s.src = url;
      s.async = true;
      s.setAttribute("data-ct-src", url);
      s.onload = function () { resolve(); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function coreReady() {
    if (root.ClevertreeMusicCore) return root.ClevertreeMusicCore.ready();
    return loadScriptOnce(BASE + "music-core.js", function () {
      return !!root.ClevertreeMusicCore;
    }).then(function () {
      return root.ClevertreeMusicCore.ready();
    });
  }

  function core(op, input) {
    return root.ClevertreeMusicCore.call(op, input);
  }

  function coreIsReady() {
    return !!(root.ClevertreeMusicCore && root.ClevertreeMusicCore.isReady());
  }

  function channelReady() {
    return loadScriptOnce(BASE + "music-channel.js", function () {
      return !!root.ClevertreeMusicChannel;
    })
      .then(function () {
        return root.ClevertreeMusicChannel || null;
      })
      .catch(function () {
        return null;
      });
  }

  function libraryReady(customSrc) {
    if (root.ClevertreeMusicLibrary && root.ClevertreeMusicLibrary.mount) {
      return Promise.resolve(root.ClevertreeMusicLibrary);
    }
    var url = customSrc || BASE + "music-library.js";
    return loadScriptOnce(url, function () {
      return !!(root.ClevertreeMusicLibrary && root.ClevertreeMusicLibrary.mount);
    }).then(function () {
      return root.ClevertreeMusicLibrary;
    });
  }

  function resolveUrl(u, el) {
    if (root.ClevertreeBuiltins && typeof root.ClevertreeBuiltins.resolveUrl === "function") {
      return root.ClevertreeBuiltins.resolveUrl(u, el);
    }
    try {
      return new URL(String(u || "").trim(), root.location ? root.location.href : undefined).toString();
    } catch (e) {
      return String(u || "").trim();
    }
  }

  function fetchText(url) {
    return fetch(url, { credentials: "omit", cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    });
  }

  function youtubeAutoplayUrl(src) {
    var s = String(src || "");
    var m = /^(https?:\/\/(?:[\w-]+\.)*youtube\.com)\/playlist\/?\?([^#]*)(#.*)?$/i.exec(s.trim());
    if (!m || !/(^|&)list=[^&]/.test(m[2])) return s;
    return m[1] + "/watch?" + m[2] + (m[3] || "");
  }

  function newSeed() {
    return (Math.random() * 4294967296) >>> 0;
  }

  function shuffleOrder(n, seed, first) {
    var input = { n: n, seed: seed >>> 0 };
    if (first >= 0 && first < n) input.first = first;
    return core("shuffle.order", input);
  }

  function audioLink(value) {
    var url;
    try { url = new URL(value); } catch (_) {}
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) {
      throw new Error("Enter an HTTP or HTTPS link without a username or password.");
    }
    return url;
  }

  function mediaLink(url) {
    var driveFile = url.origin === "https://drive.google.com" &&
      /^\/file\/d\/([A-Za-z0-9_-]+)\/(?:view|preview)\/?$/.exec(url.pathname);
    if (driveFile) {
      var download = new URL("https://drive.google.com/uc");
      download.searchParams.set("id", driveFile[1]);
      download.searchParams.set("export", "download");
      var resourceKey = url.searchParams.get("resourcekey");
      if (resourceKey) download.searchParams.set("resourcekey", resourceKey);
      return download.href;
    }
    if (url.origin === "https://1drv.ms" && url.pathname.indexOf("/u/") === 0) {
      url.searchParams.set("download", "1");
    }
    if ((url.hostname === "www.dropbox.com" || url.hostname === "dropbox.com") &&
        /^\/(s\/[^/]+\/|scl\/fi\/[^/]+\/)/.test(url.pathname)) {
      url.searchParams.delete("dl");
      url.searchParams.set("raw", "1");
    }
    return url.href;
  }

  function linkTitle(url) {
    var name = url.pathname.split("/").pop();
    try { name = decodeURIComponent(name); } catch (_) {}
    if (url.hostname === "drive.google.com") return "Google Drive audio";
    if (url.hostname === "1drv.ms") return "OneDrive audio";
    return name || url.hostname;
  }

  function readLinkPlaylist(url, signal) {
    return Promise.resolve().then(function () {
      return fetch(mediaLink(audioLink(url)), { credentials: "omit", referrerPolicy: "no-referrer", signal: signal });
    }).then(function (response) {
      if (!response.ok) throw new Error("Playlist unavailable.");
      return response.text().then(function (text) {
        if (/^\s*</.test(text) || /#EXT-X-/m.test(text)) throw new Error("Expected an M3U or PLS track list.");
        return { url: audioLink(response.url).href, text: text };
      });
    });
  }

  function flattenM3u(rootUrl, baseEl, depth, crossfadeS, signal) {
    depth = depth || 0;
    if (depth > 6 || !rootUrl) return Promise.resolve([]);
    var abs = resolveUrl(rootUrl, baseEl);
    var doc = signal ? readLinkPlaylist(abs, signal) : fetchText(abs).then(function (text) {
      return { url: abs, text: text };
    });
    return Promise.all([doc, coreReady()])
      .then(function (got) {
        var items = core("flatten.doc", { url: got[0].url, text: got[0].text, crossfade_s: crossfadeS | 0 });
        return Promise.all(
          items.map(function (it) {
            if (it.kind === "nested") return flattenM3u(it.url, baseEl, depth + 1, it.crossfade_s, signal);
            if (signal) {
              try { it.track.url = mediaLink(audioLink(it.track.url)); } catch (_) { return []; }
            }
            return [it.track];
          })
        );
      })
      .then(function (chunks) {
        return [].concat.apply([], chunks);
      })
      .catch(function () {
        return [];
      });
  }

  function streamTrack(url, title, baseEl) {
    var abs = resolveUrl(url, baseEl);
    return { id: abs, title: title || abs, artist: "", album: "", url: abs, youtube_id: "", path: "", playlists: [] };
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

  /** First playlist level only: nested lists stay pointers until playback reaches them. */
  function loadSourceLevel(rootUrl, baseEl, title, signal) {
    if (!rootUrl) return Promise.resolve([]);
    var abs = resolveUrl(rootUrl, baseEl);
    if (!/\.(m3u8?|pls)(\?|#|$)/i.test(abs)) {
      return Promise.resolve([streamTrack(abs, title || abs, baseEl)]);
    }
    var doc = signal ? readLinkPlaylist(abs, signal) : fetchText(abs).then(function (text) {
      return { url: abs, text: text };
    });
    return Promise.all([doc, coreReady()]).then(function (got) {
      var items = core("flatten.doc", { url: got[0].url, text: got[0].text, crossfade_s: 0 });
      var out = [];
      (items || []).forEach(function (it) {
        if (it.kind === "nested") {
          var name = (it.url || "").split("/").pop() || "Playlist";
          try { name = decodeURIComponent(name.replace(/\.m3u8?$/i, "")); } catch (_) {}
          out.push(playlistPointer(name, { playlist_src: it.url, crossfade_s: it.crossfade_s | 0 }));
          return;
        }
        var track = it.track || {};
        if (signal) {
          try { track.url = mediaLink(audioLink(track.url)); } catch (_) { return; }
        }
        out.push(track);
      });
      return out;
    }).catch(function () {
      return [];
    });
  }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "";
    var s = Math.floor(sec);
    var minutes = Math.floor(s / 60);
    var seconds = String(s % 60).padStart(2, "0");
    if (minutes < 60) return minutes + ":" + seconds;
    return Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + ":" + seconds;
  }

  /* Some radio stations allow playback without granting WebAudio access to their samples. */
  var noCors = Object.create(null);
  var MUSIC_OUTPUT_PAD = Math.pow(10, -1 / 20);
  function corsFor(url) {
    /* VGMix Archive never sends CORS headers: skip the attempt that always fails, and its preload retries. */
    return noCors[url] || /^https:\/\/vgmixarchive\.com\//i.test(url) ? "" : "anonymous";
  }
  function crossOriginSource(el) {
    var url = el.currentSrc || el.src || "";
    if (!url || /^(blob|data):/i.test(url)) return false;
    try {
      return new URL(url, root.location.href).origin !== root.location.origin;
    } catch (e) {
      return false;
    }
  }

  /* Hosts that send no CORS headers (many public radio stations) cannot be played in CORS mode, and
   * CORS mode is what lets WebAudio read the samples. Try CORS first (loudness + spectrum); when the
   * browser refuses the stream, remember the URL and play it plainly (no loudness, no spectrum). */
  var noCors = {};
  function corsFor(url) {
    /* VGMix Archive never sends CORS headers: skip the attempt that always fails, and its preload retries. */
    return noCors[url] || /^https:\/\/vgmixarchive\.com\//i.test(url) ? "" : "anonymous";
  }
  function crossOriginSource(el) {
    var u = el.currentSrc || el.src || "";
    if (!u || /^(blob|data):/i.test(u)) return false;
    try {
      return new URL(u, root.location.href).origin !== root.location.origin;
    } catch (e) {
      return false;
    }
  }

  /* WebAudio loudness + spectrum (optional; attaches lazily to active audio element). */
  var audioCtx = null;
  var musicOutput = null;
  var wiredEls = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  function ensureAudioGraph(el) {
    if (!el || !wiredEls) return null;
    if (wiredEls.has(el)) return wiredEls.get(el);
    // Attaching the WebAudio graph to a non-CORS station would mute it.
    if (!el.crossOrigin && crossOriginSource(el)) return null;
    var Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return null;
    try {
      if (!audioCtx) audioCtx = new Ctx();
      if (!musicOutput) {
        var limiter = audioCtx.createDynamicsCompressor();
        limiter.threshold.value = -1;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0;
        limiter.release.value = 0.12;
        var pad = audioCtx.createGain();
        pad.gain.value = MUSIC_OUTPUT_PAD;
        limiter.connect(pad);
        pad.connect(audioCtx.destination);
        musicOutput = limiter;
      }
      var gain = audioCtx.createGain();
      var analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;
      var src = audioCtx.createMediaElementSource(el);
      src.connect(gain);
      gain.connect(analyser);
      // Both tracks share one output bus during a crossfade.
      analyser.connect(musicOutput);
      var node = { gain: gain, analyser: analyser, bins: new Uint8Array(analyser.frequencyBinCount), gainDb: 0 };
      wiredEls.set(el, node);
      return node;
    } catch (e) {
      return null;
    }
  }

  class CtMusic extends HTMLElement {
    static get observedAttributes() { return ["layout"]; }

    attributeChangedCallback(name, previous, layout) {
      if (!this._built || previous === layout) return;
      this._positionControls(layout === "player");
      if (this.hasAttribute("data-macos-player")) this._sync();
      if (layout === "player" || layout === "standalone") {
        this._expand();
      } else {
        this._closeSheet(true);
      }
    }

    _positionControls(player) {
      var expand = this.querySelector('[data-ct="expand"]');
      var row = this.querySelector(".ct-music-row");
      var top = this.querySelector(".ct-music-top");
      var tools = this.querySelector(".ct-player-tools");
      var channel = this.querySelector('[data-ct="chan-slot"]');
      var volume = this.querySelector(".ct-music-vol-wrap");
      var more = this.querySelector(".ct-music-more-wrap");
      var transport = this.querySelector(".ct-transport");
      var primary = transport.querySelector(".ct-primary-transport");
      var rating = this.querySelector(".ct-player-rating");
      var mac = this.hasAttribute("data-macos-player");
      this._sizeSpectrum();
      this._moreBtn.setAttribute("aria-label", player ? "Playback menu" : "Playback settings");
      this._moreBtn.title = this._moreBtn.getAttribute("aria-label");
      this._seek.hidden = player && this._live;
      this._liveBadge.hidden = !player || !this._live;
      if (player) {
        if (mac) {
          primary.append(rating, volume);
          this._sub.after(this._time);
        } else {
          row.append(volume);
        }
        tools.append(more, this.querySelector('[data-ct="settings"]'));
        var channelHome = mac ? this.querySelector(".ct-player-now-label") : tools;
        channelHome.append(channel);
        var network = this.querySelector(".ct-network-transport");
        transport.append(this._shufBtn, this._repBtn, network, this._loudBtn);
        if (mac) this._repBtn.after(this._loudBtn);
      } else {
        if (mac) {
          top.insertBefore(this._time, top.querySelector('[data-ct="live"]'));
          top.append(rating);
        }
        top.insertBefore(channel, this._time);
        row.insertBefore(volume, expand);
        row.insertBefore(more, expand);
        this._morePop.prepend(this._shufBtn, this._repBtn, this.querySelector(".ct-network-transport"), this._loudBtn);
      }
    }

    _attachMacSplitter() {
      var frame = this.querySelector(".ct-player-frame");
      var divider = document.createElement("div");
      divider.className = "ct-mac-splitter";
      divider.tabIndex = 0;
      divider.setAttribute("role", "separator");
      divider.setAttribute("aria-label", "Now Playing width");
      divider.setAttribute("aria-orientation", "vertical");
      var playing = this.querySelector(".ct-music-bar");
      playing.id = "ct-now-playing-" + (++nextNowPlayingId);
      divider.setAttribute("aria-controls", playing.id);
      playing.after(divider);

      var preferred = Number(readJson(MAC_SPLIT_KEY, 42)) || 42;
      var range = function () {
        var style = getComputedStyle(frame);
        var left = parseFloat(style.paddingLeft);
        var width = frame.clientWidth - left - parseFloat(style.paddingRight);
        var min = Math.max(25, Math.ceil(240 / width * 100));
        var max = Math.min(70, Math.floor((width - 324) / width * 100));
        return { width: width, min: min, max: Math.max(min, max) };
      };
      function adjust(value, save) {
        if (!divider.offsetWidth) return;
        var limits = range();
        var percent = Math.max(limits.min, Math.min(limits.max, Math.round(value)));
        frame.style.setProperty("--ct-mac-split", percent + "%");
        divider.setAttribute("aria-valuemin", limits.min);
        divider.setAttribute("aria-valuemax", limits.max);
        divider.setAttribute("aria-valuenow", percent);
        divider.setAttribute("aria-valuetext", percent + " percent");
        if (save) {
          preferred = percent;
          writeJson(MAC_SPLIT_KEY, percent);
        }
      }
      var drag;
      divider.onpointerdown = function (event) {
        if (event.button !== 0 || drag) return;
        divider.focus({ preventScroll: true });
        var rect = frame.getBoundingClientRect();
        var scale = rect.width / frame.offsetWidth;
        drag = { id: event.pointerId, x: event.clientX, scale: scale, start: Number(divider.getAttribute("aria-valuenow")) };
        divider.setPointerCapture(event.pointerId);
      };
      divider.onpointermove = function (event) {
        if (drag?.id === event.pointerId) adjust(drag.start + (event.clientX - drag.x) / drag.scale / range().width * 100);
      };
      divider.onpointerup = function (event) {
        if (drag?.id !== event.pointerId) return;
        adjust(Number(divider.getAttribute("aria-valuenow")), true);
        drag = null;
      };
      divider.onlostpointercapture = function () {
        if (!drag) return;
        drag = null;
        adjust(preferred);
      };
      divider.ondblclick = function () { adjust(42, true); };
      divider.onkeydown = function (event) {
        var limits = range();
        var current = Number(divider.getAttribute("aria-valuenow"));
        var values = { ArrowLeft: current - 2, ArrowRight: current + 2, Home: limits.min, End: limits.max };
        if (!Object.hasOwn(values, event.key)) return;
        event.preventDefault();
        adjust(values[event.key], true);
      };
      this._splitObserver = new ResizeObserver(function () {
        if (!drag) adjust(preferred);
      });
      this._splitObserver.observe(frame);
      adjust(preferred);
    }

    connectedCallback() {
      if (this._built) return;
      this._built = true;
      ensureThemeAndStyle();
      var self = this;
      this._queue = [];
      this._index = 0;
      this._sheet = null;
      this._busy = false;
      this._seeking = false;
      this._live = false;
      this._appearance = readJson(PLAYER_APPEARANCE_KEY, "default");
      this._pack = readJson(PLAYER_PACK_KEY, "");
      this._shuf = readJson(SHUFFLE_KEY, null) || {};
      this._order = null;
      this._xf = readJson(XFADE_KEY, null) || {};
      this._previewS = Number(readJson(PREVIEW_KEY, null)?.s) || 0;
      this._preview = null;
      this._repeat = readJson(REPEAT_KEY, "all") || "all";
      this._vol = readJson(VOLUME_KEY, 0.85);
      if (typeof this._vol !== "number" || !isFinite(this._vol)) this._vol = 0.85;
      this._vol = Math.max(0, Math.min(1, this._vol));
      this._muted = readJson(MUTED_KEY, false) === true;
      this._loudness = !!readJson(LOUDNESS_KEY, true);
      this._capabilities = this.musicCapabilities || root.ClevertreeMusicCapabilities?.forPlatform("web") || {};
      this._spectrumOn = this._capabilities.spectrum !== false && !!readJson(SPECTRUM_KEY, true);

      var settingsTab = this.hasAttribute("data-macos-player");
      this.innerHTML =
        '<div class="ct-player-frame">' +
        '<header class="ct-player-head"><span class="ct-player-title">Clevertree Music</span>' +
        '<time class="ct-player-clock" data-ct="clock" datetime="" aria-label="Current time"></time>' +
        '<div class="ct-player-tools">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="settings" aria-label="Settings" aria-haspopup="dialog">' + icon("settings") + '</button></div></header>' +
        '<div class="ct-music-bar" role="group" aria-label="Music playback">' +
        '<div class="ct-music-top">' +
        '<div class="ct-music-meta">' +
        '<span class="ct-player-now-label"><span class="ct-player-kicker">Now playing</span></span><span class="ct-music-now is-idle" data-ct="now">Nothing playing</span>' +
        '<span class="ct-music-artist" data-ct="artist"></span>' +
        '<span class="ct-music-sub" data-ct="sub"></span>' +
        "</div>" +
        '<canvas class="ct-music-spec" data-ct="spec" width="74" height="18" role="button" tabindex="0" aria-label="Full screen visualizer" title="Full screen visualizer"></canvas>' +
        '<span data-ct="chan-slot"></span>' +
        '<span class="ct-music-time" data-ct="time"></span>' +
        '<span class="ct-player-live" data-ct="live" hidden>Live</span>' +
        '<div class="ct-player-rating" role="group" aria-label="Rate current track" hidden>' +
        '<button type="button" class="ct-btn ct-icon" data-rate="up" aria-label="Thumbs up" aria-pressed="false">' + icon("thumb-up") + '</button>' +
        '<button type="button" class="ct-btn ct-icon" data-rate="down" aria-label="Thumbs down" aria-pressed="false">' + icon("thumb-down") + '</button></div>' +
        "</div>" +
        '<div class="ct-music-row">' +
        '<div class="ct-transport"><div class="ct-primary-transport">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="prev" aria-label="Previous" title="Previous">' + icon("skip-prev") + "</button>" +
        '<button type="button" class="ct-btn ct-icon" data-ct="play" aria-label="Play" title="Play">' + icon("play") + "</button>" +
        '<button type="button" class="ct-btn ct-icon" data-ct="next" aria-label="Next" title="Next">' + icon("skip-next") + "</button>" +
        "</div></div>" +
        '<input type="range" class="ct-music-seek" data-ct="seek" min="0" max="1000" value="0" aria-label="Seek" disabled>' +
        '<span class="ct-music-vol-wrap">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="mute" aria-label="Mute" title="Mute">' + icon("volume-high") + "</button>" +
        '<span class="ct-player-volume-label" aria-hidden="true">Volume</span>' +
        '<input type="range" class="ct-music-vol" data-ct="vol" min="0" max="100" value="' + Math.round(this._vol * 100) + '" aria-label="Volume">' +
        '<span class="ct-player-volume-value" data-ct="volume-value" aria-hidden="true"></span>' +
        "</span>" +
        '<span class="ct-music-more-wrap">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="more" aria-label="Playback settings" title="Playback settings" aria-haspopup="dialog" aria-expanded="false">' + icon("more") + "</button>" +
        '<div class="ct-music-more-pop" data-ct="more-pop" role="dialog" aria-label="Playback settings" hidden>' +
        '<button type="button" class="ct-music-more-row" data-ct="shuffle" aria-pressed="false"><span class="ct-music-more-left">' + icon("shuffle") + '<span>Shuffle</span></span><span class="ct-music-more-val" data-ct="shuffle-val">Off</span></button>' +
        '<button type="button" class="ct-music-more-row" data-ct="repeat"><span class="ct-music-more-left">' + icon("repeat") + '<span>Repeat</span></span><span class="ct-music-more-val" data-ct="repeat-val">All</span></button>' +
        '<span class="ct-network-transport"><span class="ct-player-crossfade">' +
        '<span data-ct="xfade-value" aria-hidden="true">Off</span>' +
        '<select data-ct="xfade" aria-label="Crossfade">' +
        '<option value="0">Off</option><option value="playlist">Use playlist setting</option>' +
        '<option value="3">3 seconds</option><option value="6">6 seconds</option>' +
        '<option value="10">10 seconds</option><option value="15">15 seconds</option></select></span>' +
        '<span class="ct-player-crossfade ct-player-preview"><span data-ct="preview-value" aria-hidden="true">Preview</span>' +
        '<select data-ct="preview" aria-label="Preview mode" title="Preview mode: play part of each song, then fade to the next">' +
        '<option value="0">Off</option><option value="6">6 seconds</option><option value="12">12 seconds</option>' +
        '<option value="30">30 seconds</option><option value="60">60 seconds</option><option value="custom">Custom…</option></select></span>' +
        '<button type="button" class="ct-btn ct-icon" data-ct="receiver" aria-label="Receiver mode" title="Receiver mode" aria-pressed="false" hidden>' + icon("cast") + '</button></span>' +
        '<button type="button" class="ct-music-more-row" data-ct="loudness" aria-label="Loudness normalization" title="Loudness normalization" aria-pressed="true"><span class="ct-music-more-left">' + icon("loudness") + '<span>Loudness normalization</span></span><span class="ct-music-more-val" data-ct="loudness-val">On</span></button>' +
        '<button type="button" class="ct-music-more-row" data-ct="stop">Stop</button>' +
        '<button type="button" class="ct-music-more-row" data-ct="play-link" aria-haspopup="dialog">Play a link</button>' +
        '<button type="button" class="ct-music-more-row" data-ct="open-saved">Saved playlists</button>' +
        '<button type="button" class="ct-music-more-row" data-ct="spectrum-toggle" aria-pressed="true"><span class="ct-music-more-left">' + icon("spectrum") + '<span>Spectrum visualizer</span></span><span class="ct-music-more-val" data-ct="spectrum-val">On</span></button>' +
        '<div class="ct-music-more-vol"><button type="button" class="ct-btn ct-icon" data-ct="mute2" aria-label="Mute" title="Mute">' + icon("volume-high") + '</button>' +
        '<input type="range" data-ct="vol2" min="0" max="100" value="' + Math.round(this._vol * 100) + '" aria-label="Volume"></div>' +
        "</div>" +
        "</span>" +
        '<button type="button" class="ct-btn ct-icon" data-ct="expand" aria-label="Expand library" title="Library">' + icon("expand") + "</button>" +
        "</div>" +
        "</div>" +
        '<div class="ct-music-video-stage" data-ct="video-stage" hidden>' +
        '<div class="ct-music-video-head"><span data-ct="video-title"></span><button type="button" class="ct-btn" data-ct="video-close" aria-label="Close video">Close</button></div>' +
        '<button type="button" data-ct="video-fullscreen" hidden>Full screen</button>' +
        '<button type="button" data-ct="video-captions" aria-pressed="false" hidden>Captions</button>' +
        '<label data-ct="video-seek-label" hidden>Seek movie <input data-ct="video-seek" type="range" min="0" max="1000"></label>' +
        '<div class="ct-music-video-frame">' +
        '<video data-ct="video" aria-label="Movie picture" muted playsinline hidden></video></div>' +
        "</div>" +
        '<div class="ct-music-embed" data-ct="embed" hidden></div>' +
        '<dialog class="ct-music-dialog" data-ct="dialog" aria-label="Music library"></dialog></div>' +
        (settingsTab ? '<div class="ct-music-pane ct-player-settings ct-settings-pane" data-ct="settings-pane" hidden>' :
          '<dialog class="ct-playlist-dialog ct-player-settings" data-ct="settings-dialog" aria-label="Music settings">') +
        (settingsTab ? "<h2>Settings</h2>" : "<h3>Settings</h3>") +
        '<div class="ct-player-settings-row"><label>Volume <input data-ct="settings-volume" type="range" min="0" max="100"></label>' +
        '<button type="button" data-ct="settings-mute">Mute</button></div>' +
        '<label class="ct-player-settings-row"><input type="checkbox" data-ct="exclude-down"> Exclude thumbs-down from queues</label>' +
        '<label class="ct-player-settings-row">Chip sample rate <select data-ct="chip-rate"><option value="32000">32000 Hz</option><option value="44100">44100 Hz</option><option value="48000">48000 Hz</option></select></label>' +
        '<label>Appearance <select data-ct="appearance"><option value="default">Default</option><option value="system">System</option>' +
        '<option value="light">Light</option><option value="dark">Dark</option><option value="contrast-light">High contrast light</option>' +
        '<option value="contrast-dark">High contrast dark</option></select></label>' +
        '<fieldset class="ct-music-theme-gallery"><legend>Theme</legend><div data-ct="theme-options"></div>' +
        '<p data-ct="theme-status" role="status"></p></fieldset>' +
        (settingsTab ? "</div>" :
          '<button type="button" data-ct="desktop-settings" hidden>Desktop settings</button>' +
          '<form method="dialog"><div><button>Done</button></div></form></dialog>');

      this._btn = this.querySelector('[data-ct="play"]');
      this._now = this.querySelector('[data-ct="now"]');
      this._sub = this.querySelector('[data-ct="sub"]');
      this._time = this.querySelector('[data-ct="time"]');
      this._seek = this.querySelector('[data-ct="seek"]');
      this._liveBadge = this.querySelector('[data-ct="live"]');
      this._volEl = this.querySelector('[data-ct="vol"]');
      this._volumeValue = this.querySelector('[data-ct="volume-value"]');
      this._muteBtn = this.querySelector('[data-ct="mute"]');
      this._mute2Btn = this.querySelector('[data-ct="mute2"]');
      this._settingsVolume = this.querySelector('[data-ct="settings-volume"]');
      this._settingsMute = this.querySelector('[data-ct="settings-mute"]');
      this._bindSettings();
      this._vol2El = this.querySelector('[data-ct="vol2"]');
      this._artist = this.querySelector('[data-ct="artist"]');
      this._specCanvas = this.querySelector('[data-ct="spec"]');
      this._bindSpectrumFullscreen();
      this._moreBtn = this.querySelector('[data-ct="more"]');
      this._morePop = this.querySelector('[data-ct="more-pop"]');
      this._shufBtn = this.querySelector('[data-ct="shuffle"]');
      this._repBtn = this.querySelector('[data-ct="repeat"]');
      this._xfBtn = this.querySelector('[data-ct="xfade"]');
      this._previewBtn = this.querySelector('[data-ct="preview"]');
      this._loudBtn = this.querySelector('[data-ct="loudness"]');
      this._specBtn = this.querySelector('[data-ct="spectrum-toggle"]');
      if (this._capabilities.crossfade === false) this._xfBtn.closest(".ct-player-crossfade").hidden = true;
      if (this._capabilities.loudness === false) this._loudBtn.hidden = true;
      if (this._capabilities.spectrum === false) {
        this._specCanvas.hidden = true;
        this._specBtn.hidden = true;
      }
      this._videoStage = this.querySelector('[data-ct="video-stage"]');
      this._videoTitle = this.querySelector('[data-ct="video-title"]');
      this._videoFrame = this.querySelector(".ct-music-video-frame");
      this._video = this.querySelector('[data-ct="video"]');
      this._video.addEventListener("seeked", () => {
        // A paused scrub can arrive while WebKit is still settling the previous seek.
        var position = this._pendingPausedVideoSeek;
        this._pendingPausedVideoSeek = null;
        if (position != null && Math.abs(this._video.currentTime - position) > 0.08) {
          this._video.currentTime = position;
        }
      });
      this._videoFullscreen = this.querySelector('[data-ct="video-fullscreen"]');
      this._videoCaptions = this.querySelector('[data-ct="video-captions"]');
      this._videoSeek = this.querySelector('[data-ct="video-seek"]');
      this._videoSeek.onchange = () => {
        var playback = MC();
        var duration = playback?.getState()?.durationMs;
        if (duration > 0) playback.seek(Number(this._videoSeek.value) * duration / 1000);
      };
      this._videoFullscreen.onclick = () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else this._videoStage.requestFullscreen?.().catch(() => {});
      };
      this._videoStage.addEventListener("fullscreenchange", () => {
        var fullscreen = document.fullscreenElement === this._videoStage;
        this._videoFullscreen.textContent = fullscreen ? "Exit full screen" : "Full screen";
        this._videoSeek.parentElement.hidden = !fullscreen;
      });
      this._videoCaptions.onclick = () => {
        var track = this._video.textTracks[0];
        if (!track) return;
        track.mode = track.mode === "showing" ? "hidden" : "showing";
        this._videoCaptions.setAttribute("aria-pressed", String(track.mode === "showing"));
      };
      this._embed = this.querySelector('[data-ct="embed"]');
      this._dialog = this.querySelector('[data-ct="dialog"]');
      this._shufBtn.setAttribute("aria-label", "Shuffle");
      this._repBtn.setAttribute("aria-label", "Repeat");
      if (this.getAttribute("layout") === "player") this._positionControls(true);
      if (this.hasAttribute("data-macos-player")) this._attachMacSplitter();

      this.querySelector('[data-ct="video-close"]').onclick = function () {
        var player = MC();
        if (player?.isActiveFor(self)) player.stop();
        self._closeVideo();
        self._btn.focus();
      };
      this.querySelector('[data-ct="prev"]').onclick = function () { self._prev(); };
      this._btn.onclick = function () { self._onPlayPause(); };
      this.querySelector('[data-ct="next"]').onclick = function () { self._next(); };
      this.querySelector('[data-ct="expand"]').onclick = function () { self._expand(); };

      this._muteBtn.onclick = this._mute2Btn.onclick = this._settingsMute.onclick = function () {
        self._setVolume(self._vol, !self._muted);
      };
      this._volEl.oninput = function () {
        self._setVolume(Number(self._volEl.value) / 100);
      };
      this._vol2El.oninput = function () {
        self._setVolume(Number(self._vol2El.value) / 100);
      };
      this._settingsVolume.oninput = function () {
        self._setVolume(Number(self._settingsVolume.value) / 100);
      };
      this._seek.oninput = function () {
        self._seeking = true;
        var mc = MC();
        var el = mc && mc.getElement && mc.getElement();
        if (el && Number.isFinite(el.duration)) {
          self._seek.setAttribute("aria-valuetext", fmtTime(Number(self._seek.value) * el.duration / 1000) + " of " + fmtTime(el.duration));
        }
      };
      this._seek.onchange = function () {
        self._seeking = false;
        var mc = MC();
        var el = mc && mc.getElement && mc.getElement();
        if (el && isFinite(el.duration) && el.duration > 0) {
          var targetMs = (Number(self._seek.value) / 1000) * el.duration * 1000;
          if (typeof mc.seek === "function") mc.seek(targetMs);
          else el.currentTime = targetMs / 1000;
        }
      };

      this._closeMore = function (ev) {
        if (ev && self.querySelector(".ct-music-more-wrap").contains(ev.target)) return;
        self._morePop.hidden = true;
        self._moreBtn.setAttribute("aria-expanded", "false");
        document.removeEventListener("click", self._closeMore, true);
      };
      this._moreBtn.onclick = function () {
        if (!self._morePop.hidden) return self._closeMore();
        self._morePop.hidden = false;
        self._moreBtn.setAttribute("aria-expanded", "true");
        document.addEventListener("click", self._closeMore, true);
        self._morePop.querySelector("button, select").focus();
      };
      this._morePop.onkeydown = function (ev) {
        if (ev.key !== "Escape" || self._morePop.hidden) return;
        ev.preventDefault();
        ev.stopPropagation();
        self._closeMore();
        self._moreBtn.focus();
      };

      this.querySelector('[data-ct="stop"]').onclick = function () {
        var returnFocus = self._morePop.contains(document.activeElement);
        self._closeMore();
        if (returnFocus && self._moreBtn.offsetWidth) self._moreBtn.focus();
        self._playSeq++;
        self._busy = false;
        var mc = MC();
        if (mc && mc.isActiveFor(self) && mc.stop) mc.stop();
        self._sync();
      };
      this.querySelector('[data-ct="open-saved"]').onclick = function () {
        var active = document.activeElement;
        var opener = self.contains(active) && !self._morePop.contains(active) && active.offsetWidth
          ? active : self._moreBtn.offsetWidth ? self._moreBtn : self._btn;
        self._closeMore();
        if (self._sheet && self._sheet.openSavedPlaylists) self._sheet.openSavedPlaylists(opener);
        else self._expand(true);
      };
      this._wirePlayLink();
      this._wirePreview();
      this._shufBtn.onclick = function () { self._setShuffle(!self._shuf.on); };
      this._repBtn.onclick = function () { self._cycleRepeat(); };
      this._xfBtn.onchange = function () {
        var value = self._xfBtn.value;
        self._xf = { v: 1, all: value !== "playlist", s: Number(value) || 0 };
        writeJson(XFADE_KEY, self._xf);
        self._xfKey = "";
        self._paintControls();
      };
      this._loudBtn.onclick = function () {
        self._loudness = !self._loudness;
        writeJson(LOUDNESS_KEY, self._loudness);
        self._applyLoudness();
        self._paintControls();
      };
      this._specBtn.onclick = function () {
        self._spectrumOn = !self._spectrumOn;
        writeJson(SPECTRUM_KEY, self._spectrumOn);
        self._paintControls();
      };

      this._rating = this.querySelector(".ct-player-rating");
      this._ratings = readJson(THUMBS_KEY, {}) || {};
      this._canWrite = false;
      this._rating.querySelectorAll("button").forEach(function (button) {
        button.onclick = function () {
          var track = self._cur();
          if (!self._canWrite) return;
          if (track && self._sheet) self._sheet.rate(track, button.getAttribute("data-rate"));
        };
      });
      this._paintControls();
      this._watchWrite();
      this._startClock();
      this._dropChanDot = null;
      channelReady().then(function (ch) {
        if (ch && self.isConnected) {
          if (ch.configure) ch.configure({ channel: self.getAttribute("channel"), announce: self.getAttribute("announce") });
          self._dropChanDot = ch.mountDot(self.querySelector('[data-ct="chan-slot"]'));
        }
      });

      this._blobUrl = "";
      this._playSeq = 0;
      this._cachedHint = {};
      this._onCacheEvent = function (ev) {
        var d = ev && ev.detail;
        if (d && d.url) self._cachedHint[d.url] = !!d.cached;
      };
      root.addEventListener("ct-music-cache", this._onCacheEvent);
      if (root.caches && root.caches.open) {
        root.caches.open(CACHE_NAME).then(function (c) { return c.keys(); }).then(function (reqs) {
          reqs.forEach(function (r) { self._cachedHint[r.url] = true; });
        }).catch(function () {});
      }

      this._xfTimer = setInterval(function () {
        self._tick();
      }, 250);
      this._rafId = 0;
      if (this._capabilities.spectrum !== false) this._drawSpectrum();

      var mc = MC();
      this._unsub = mc ? mc.subscribe(function () { self._sync(); }) : null;

      this._restoreOrSeed().then(function () {
        if (self._sheet) self._sheet.setQueue(self._queue, self._index);
        self._sync();
        var layout = self.getAttribute("layout");
        if ((layout === "standalone" || layout === "player") && self.isConnected && !self._sheet && !self._sheetReady) {
          self._expand();
        }
        var ap = self.getAttribute("autoplay");
        if (ap && ap !== "0" && ap !== "false") {
          var m = MC();
          if (m && m.getState().active && !m.isActiveFor(self)) return;
          if (self.isConnected && self._queue.length) self._playIndex(self._index);
        }
      });
    }

    _watchWrite() {
      var self = this;
      var Local = root.ClevertreeMusicLocal;
      if (!Local || !Local.refreshWrite) {
        this._canWrite = false;
        this._paintControls();
        return;
      }
      if (this._unwatchWrite) this._unwatchWrite();
      this._unwatchWrite = Local.watchWrite(function (state) {
        self._canWrite = !!(state && state.canWrite);
        self._paintControls();
        if (self._sheet && self._sheet.render) self._sheet.render();
      });
      Local.refreshWrite();
    }

    _startClock() {
      var self = this;
      function pad(n) { return n < 10 ? "0" + n : String(n); }
      function paint() {
        var now = new Date();
        var text = pad(now.getHours()) + ":" + pad(now.getMinutes()) + ":" + pad(now.getSeconds());
        var iso = now.toISOString();
        self.querySelectorAll(".ct-player-clock").forEach(function (el) {
          el.textContent = text;
          el.setAttribute("datetime", iso);
        });
      }
      paint();
      if (this._clockTimer) return;
      function tick() {
        paint();
        self._clockTimer = setTimeout(tick, 1000 - (Date.now() % 1000));
      }
      this._clockTimer = setTimeout(tick, 1000 - (Date.now() % 1000));
    }

    disconnectedCallback() {
      if (this._clockTimer) clearTimeout(this._clockTimer);
      this._clockTimer = null;
      if (this._unwatchWrite) this._unwatchWrite();
      this._unwatchWrite = null;
      this._splitObserver?.disconnect();
      if (this._colorMode && this._colorMode.removeEventListener) this._colorMode.removeEventListener("change", this._onColorMode);
      if (this._unsub) this._unsub();
      this._unsub = null;
      if (this._dropChanDot) this._dropChanDot();
      this._dropChanDot = null;
      clearInterval(this._xfTimer);
      root.removeEventListener("ct-music-cache", this._onCacheEvent);
      if (this._rafId) cancelAnimationFrame(this._rafId);
      document.removeEventListener("click", this._closeMore, true);
      this._closeSheet(true);
      this._built = false;
      var mc = MC();
      if (mc && mc.isActiveFor(this)) mc.stop();
      else if (mc && typeof mc.cancelPreload === "function") mc.cancelPreload();
      this._dropBlob(0);
    }

    /** → { url, blob }: a blob: URL for an offline copy in Cache Storage, else the network URL. */
    _playableUrl(t) {
      var self = this;
      var net = { url: t.url, blob: false };
      if (/^blob:/i.test(t.url || "")) return Promise.resolve({ url: t.url, blob: true });
      if (this._capabilities.offlineCopies === false || !root.caches || !root.caches.open || !/^https?:\/\//i.test(t.url)) return Promise.resolve(net);
      return root.caches
        .open(CACHE_NAME)
        .then(function (c) { return c.match(t.url); })
        .then(function (r) {
          if (r && r.ok) return r.blob();
          if (!t.sha256 || !root.caches) return null;
          return root.caches.open("ct-music-local-v1").then(function (local) {
            return local.match("/local/" + t.sha256);
          }).then(function (hit) { return hit && hit.ok ? hit.blob() : null; });
        })
        .then(function (b) {
          if (b && b.size) return b;
          return root.caches.open(CACHE_NAME).then(function (c) {
            return c.keys().then(function (reqs) {
              var want = String(t.sha256 || "").toLowerCase();
              if (!want) return null;
              var downloads = {};
              try { downloads = JSON.parse(root.localStorage.getItem("ct.music.downloads.v1") || "{}"); } catch (e) {}
              var url = Object.keys(downloads).find(function (k) {
                return downloads[k] && String(downloads[k].sha256 || "").toLowerCase() === want;
              });
              return url ? c.match(url).then(function (hit) { return hit && hit.ok ? hit.blob() : null; }) : null;
            });
          });
        })
        .then(function (b) {
          if (!b || !b.size) return net;
          self._cachedHint[new URL(t.url, root.location.href).href] = true;
          return { url: URL.createObjectURL(b), blob: true };
        })
        .catch(function () { return net; });
    }

    /** Revokes the current blob: URL, after `delayMs` so a crossfade can finish on it. */
    _dropBlob(delayMs) {
      var u = this._blobUrl;
      this._blobUrl = "";
      if (!u) return;
      if (delayMs > 0) setTimeout(function () { URL.revokeObjectURL(u); }, delayMs);
      else URL.revokeObjectURL(u);
    }

    _isCachedHint(u) {
      try {
        return !!this._cachedHint[new URL(u, root.location.href).href];
      } catch (e) {
        return false;
      }
    }

    _persist() {
      writeJson(QUEUE_KEY, {
        v: 1,
        src: this.getAttribute("src") || "",
        index: this._index,
        queue: this._queue,
      });
    }

    _restoreOrSeed() {
      var self = this;
      return coreReady().then(
        function () {
          var saved = readJson(QUEUE_KEY, null);
          var src = self.getAttribute("src") || "";
          if (saved && saved.v === 1 && Array.isArray(saved.queue) && saved.queue.length && (!src || !saved.src || saved.src === src)) {
            self._queue = saved.queue;
            self._index = Math.max(0, Math.min(saved.index | 0, self._queue.length - 1));
            return;
          }
          if (!src) return;
          self._setNow("Loading playlist…", "status");
          return loadSourceLevel(src, self).then(function (tracks) {
            self._queue = tracks;
            self._index = 0;
            self._queueReplaced();
            self._persist();
          });
        },
        function (err) {
          console.warn("[ct-music] core", err);
          self._setNow("Couldn't load the player", "error");
        }
      );
    }

    _setNow(text, cls) {
      if (!this._now) return;
      this._now.textContent = text || "";
      this._now.className = "ct-music-now" + (cls ? " is-" + cls : "");
    }

    _bindSettings() {
      var self = this;
      var opener = this.querySelector('[data-ct="settings"]');
      var dialog = this.querySelector('[data-ct="settings-dialog"]');
      var appearance = this.querySelector('[data-ct="appearance"]');
      var exclude = this.querySelector('[data-ct="exclude-down"]');
      var chipRate = this.querySelector('[data-ct="chip-rate"]');
      if (chipRate) {
        var storedRate = "44100";
        try { storedRate = localStorage.getItem("ct-music.chipSampleRate") || "44100"; } catch (e) {}
        if (storedRate !== "32000" && storedRate !== "48000") storedRate = "44100";
        chipRate.value = storedRate;
        chipRate.onchange = function () {
          try { localStorage.setItem("ct-music.chipSampleRate", chipRate.value); } catch (e) {}
        };
      }
      var originalTheme = this.getAttribute("data-theme");
      var originalPack = this.getAttribute("data-ct-theme");
      var gallery = this.querySelector('[data-ct="theme-options"]');
      var themeStatus = this.querySelector('[data-ct="theme-status"]');
      var cards = [];
      var packs = [];
      var radioName = "ct-music-theme-" + (++galleryCount);
      this._colorMode = root.matchMedia && root.matchMedia("(prefers-color-scheme: dark)");
      this._onColorMode = function () {
        var choice = self._appearance;
        var theme = choice === "system" ? (self._colorMode && self._colorMode.matches ? "dark" : "light") :
          /^(contrast-)?(light|dark)$/.test(choice) ? choice.replace("contrast-", "") : "";
        if (theme || originalTheme) self.setAttribute("data-theme", theme || originalTheme);
        else self.removeAttribute("data-theme");
        var forcedContrast = theme && choice.startsWith("contrast-");
        var selected = packs.find(function (p) { return p.id === self._pack; });
        var pack = forcedContrast ? "high-contrast" : selected?.id || originalPack;
        if (pack) self.setAttribute("data-ct-theme", pack);
        else self.removeAttribute("data-ct-theme");
        var scheme = theme || originalTheme || document.documentElement.getAttribute("data-theme") || "dark";
        scheme = scheme === "light" ? "light" : "dark";
        var palette = !forcedContrast && selected ? selected.schemes[scheme] : null;
        Object.entries(packRoles).forEach(function ([token, role]) {
          if (palette) self.style.setProperty("--" + token, palette[role]);
          else self.style.removeProperty("--" + token);
        });
        cards.forEach(function (card) {
          var colors = card.pack.schemes[scheme];
          card.radio.checked = card.pack.id === (selected?.id || originalPack || "living-commons");
          card.label.style.setProperty("--card-surface", colors.surface);
          card.label.style.setProperty("--card-text", colors.text);
          card.swatches.forEach(function (swatch, index) { swatch.style.backgroundColor = colors.swatch[index]; });
        });
      };
      if (!musicPacks) {
        musicPacks = Array.isArray(root.ClevertreeMusicThemePacks) ? Promise.resolve(root.ClevertreeMusicThemePacks) :
          fetch(BASE + "music-packs.json").then(function (response) {
          if (!response.ok) throw new Error("Theme gallery unavailable");
          return response.json();
        }).catch(function (error) { musicPacks = null; throw error; });
      }
      musicPacks.then(function (items) {
        packs = items;
        cards = packs.map(function (pack) {
          var label = document.createElement("label");
          label.className = "ct-music-theme-card";
          label.innerHTML = '<input type="radio"><span class="ct-music-theme-swatches" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span></span>';
          var radio = label.querySelector("input");
          radio.name = radioName;
          radio.value = pack.id;
          label.lastChild.textContent = pack.name;
          radio.onchange = function () {
            self._pack = pack.id;
            writeJson(PLAYER_PACK_KEY, pack.id);
            if (self._appearance.startsWith("contrast-") && pack.id !== "high-contrast") {
              self._appearance = self._appearance.replace("contrast-", "");
              writeJson(PLAYER_APPEARANCE_KEY, self._appearance);
              appearance.value = self._appearance;
            }
            self._onColorMode();
          };
          gallery.append(label);
          return { label: label, radio: radio, pack: pack, swatches: Array.from(label.querySelectorAll("i")) };
        });
        self._onColorMode();
      }).catch(function () { themeStatus.textContent = "Theme gallery is unavailable."; });
      if (this._colorMode && this._colorMode.addEventListener) this._colorMode.addEventListener("change", this._onColorMode);
      this._onColorMode();
      exclude.onchange = function () { writeJson(EXCLUDE_THUMBS_DOWN_KEY, exclude.checked); };
      appearance.onchange = function () {
        self._appearance = appearance.value;
        writeJson(PLAYER_APPEARANCE_KEY, self._appearance);
        self._onColorMode();
      };
      function syncControls() {
        exclude.checked = readJson(EXCLUDE_THUMBS_DOWN_KEY, true) !== false;
        appearance.value = self._appearance || "default";
      }
      this._settingsPane = this.querySelector('[data-ct="settings-pane"]');
      if (this._settingsPane) {
        this._onSettingsVisibility = function (visible) {
          if (visible) {
            self._closeMore();
            syncControls();
          }
          self.__ctNativePanel?.setVisible?.(visible);
        };
        opener.removeAttribute("aria-haspopup");
        opener.onclick = function () { self.openSettingsTab(); };
        syncControls();
        return;
      }
      var settingsReturn;
      opener.onclick = function () {
        if (dialog.open) return;
        settingsReturn = self.contains(document.activeElement) ? document.activeElement : opener;
        self._closeMore();
        syncControls();
        dialog.showModal();
        self._settingsVolume.focus();
      };
      dialog.addEventListener("close", function () {
        if (settingsReturn?.isConnected && settingsReturn.offsetWidth) settingsReturn.focus();
        else self._btn.focus();
      });
      this.querySelector('[data-ct="desktop-settings"]').onclick = function () {
        dialog.close();
        if (self.__ctNativePanel) self.__ctNativePanel.open(settingsReturn);
      };
    }

    async openSettingsTab() {
      this._closeMore();
      if (this.getAttribute("layout") !== "player") await this.setCompactPlayer(false);
      if (!this._sheet) await (this._sheetReady || this._expand());
      this._sheet?.openPlayerTab("settings");
    }

    _cur() {
      return this._queue[this._index] || null;
    }

    _outputVolume() {
      return this._muted ? 0 : this._vol;
    }

    _setVolume(v, muted) {
      this._vol = Math.max(0, Math.min(1, Number(v) || 0));
      this._muted = muted === true;
      writeJson(VOLUME_KEY, this._vol);
      writeJson(MUTED_KEY, this._muted);
      var gain = this._outputVolume();
      var mc = MC();
      if (mc && mc.isActiveFor(this)) {
        // Recompute the gain ceiling before raising the element volume.
        this._applyLoudness();
        var request = this._audioTrack;
        var plain = request && request.plain && mc.isActiveFor(this, request.url);
        if (typeof mc.setVolume === "function") mc.setVolume(plain ? gain * MUSIC_OUTPUT_PAD : gain);
      }
      this._paintVolume();
    }

    _paintVolume() {
      var level = String(Math.round(this._vol * 100));
      var ic = this._outputVolume() === 0 ? "volume-mute" : this._vol < 0.5 ? "volume-low" : "volume-high";
      var label = this._muted ? "Unmute" : "Mute";
      this._volumeValue.textContent = this._muted ? "Muted" : level + "%";
      [this._volEl, this._vol2El, this._settingsVolume].forEach((slider) => {
        slider.value = level;
        slider.setAttribute("aria-valuetext", level + "%" + (this._muted ? ", muted" : ""));
      });
      this._settingsMute.textContent = label;
      [this._muteBtn, this._mute2Btn].forEach(function (b) {
        b.innerHTML = icon(ic);
        b.setAttribute("aria-label", label);
        b.title = label;
      });
    }

    _applyLoudness() {
      if (this._capabilities.loudness === false) return;
      var mc = MC();
      if (!mc || !mc.isActiveFor(this)) return;
      var el = mc.getElement && mc.getElement();
      if (!el) return;
      var node = ensureAudioGraph(el);
      if (!node) return;
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(function () {});
      }
      // The selected queue item can change while the outgoing audio is still playing.
      var request = this._audioTrack;
      if (request && mc.isActiveFor(this, request.url)) node.gainDb = request.gainDb;
      var db = this._loudness ? node.gainDb : 0;
      db = Number.isFinite(db) ? Math.max(-24, Math.min(3, db)) : 0;
      var gain = Math.pow(10, db / 20);
      node.gain.gain.value = this._vol > 0 ? Math.min(gain, 1 / this._vol) : gain;
    }

    _sizeSpectrum() {
      var canvas = this._specCanvas;
      if (!canvas) return;
      if (document.fullscreenElement === canvas) {
        var width = Math.max(1, canvas.clientWidth || window.innerWidth);
        var height = Math.max(1, canvas.clientHeight || window.innerHeight);
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        return;
      }
      var player = this.getAttribute("layout") === "player";
      canvas.width = player ? 240 : 74;
      canvas.height = player ? 56 : 18;
    }

    _toggleSpectrumFullscreen() {
      var canvas = this._specCanvas;
      if (!canvas || canvas.hidden || typeof canvas.requestFullscreen !== "function") return;
      if (document.fullscreenElement === canvas) document.exitFullscreen();
      else canvas.requestFullscreen().catch(function () {});
    }

    _bindSpectrumFullscreen() {
      var self = this;
      var canvas = this._specCanvas;
      canvas.addEventListener("click", function () { self._toggleSpectrumFullscreen(); });
      canvas.addEventListener("keydown", function (event) {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        self._toggleSpectrumFullscreen();
      });
      canvas.addEventListener("fullscreenchange", function () {
        var on = document.fullscreenElement === canvas;
        var label = on ? "Exit full screen visualizer" : "Full screen visualizer";
        canvas.setAttribute("aria-label", label);
        canvas.title = label;
        self._sizeSpectrum();
      });
      window.addEventListener("resize", function () {
        if (document.fullscreenElement === canvas) self._sizeSpectrum();
      });
    }

    _drawSpectrum() {
      var self = this;
      var reduced = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
      this._rafId = requestAnimationFrame(function () {
        if (!self._built) return;
        var c = self._specCanvas;
        if (c && self._spectrumOn && !reduced) {
          c.hidden = false;
          var mc = MC();
          var el = mc && mc.isActiveFor && mc.isActiveFor(self) && mc.getElement && mc.getElement();
          var node = el && !el.paused ? el.spectrumNode || (wiredEls && wiredEls.get(el)) : null;
          var ctx = c.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, c.width, c.height);
            var fullscreen = document.fullscreenElement === c;
            var bars = fullscreen
              ? Math.max(48, Math.floor(c.width / 18))
              : (self.getAttribute("layout") === "player" ? 48 : 12);
            var gap = 2;
            var w = Math.max(1, Math.floor((c.width - gap * (bars - 1)) / bars));
            ctx.fillStyle = getComputedStyle(self).getPropertyValue("--ct-spectrum-bar").trim() || "#83c99a";
            if (node) {
              var wantFft = fullscreen ? 512 : 64;
              if (node.analyser.fftSize !== wantFft) {
                node.analyser.fftSize = wantFft;
                node.bins = new Uint8Array(node.analyser.frequencyBinCount);
              }
              node.analyser.getByteFrequencyData(node.bins);
              var binCount = node.bins.length;
              var minBin = 1;
              var maxBin = Math.max(minBin + 1, binCount - 1);
              for (var i = 0; i < bars; i++) {
                var start;
                var end;
                if (fullscreen) {
                  start = Math.floor(minBin * Math.pow(maxBin / minBin, i / bars));
                  end = Math.floor(minBin * Math.pow(maxBin / minBin, (i + 1) / bars));
                } else {
                  start = Math.floor(i * binCount / bars);
                  end = Math.floor((i + 1) * binCount / bars);
                }
                if (end <= start) end = start + 1;
                var val = 0;
                for (var b = start; b < end && b < binCount; b++) {
                  if (node.bins[b] > val) val = node.bins[b];
                }
                var level = fullscreen ? Math.sqrt(val / 255) : val / 255;
                var h = Math.max(2, Math.round(level * c.height));
                ctx.fillRect(i * (w + gap), Math.floor((c.height - h) / 2), w, h);
              }
            } else {
              for (var j = 0; j < bars; j++) {
                ctx.fillRect(j * (w + gap), Math.floor(c.height / 2) - 1, w, 2);
              }
            }
          }
        } else if (c) {
          c.hidden = true;
        }
        self._drawSpectrum();
      });
    }

    _paintControls() {
      this._paintVolume();
      var track = this._cur();
      var following = MC()?.getState()?.following;
      this._btn.disabled = !track && !following;
      var canRate = Boolean(this._canWrite && !following && track && this._sheet && coreIsReady() && this.getAttribute("layout") === "player");
      this._rating.hidden = !canRate;
      if (canRate) {
        var key = core("thumbs.key", { track: track });
        var rating = this._ratings[key];
        this._rating.querySelectorAll("button").forEach(function (button) {
          var direction = button.getAttribute("data-rate");
          var selected = rating === direction;
          button.setAttribute("aria-pressed", String(selected));
          if (button.dataset.selected !== String(selected)) {
            button.dataset.selected = String(selected);
            button.innerHTML = icon("thumb-" + direction + (selected ? "-filled" : ""));
          }
        });
      }
      var on = !!this._shuf.on;
      this._shufBtn.setAttribute("aria-pressed", on ? "true" : "false");
      this.querySelector('[data-ct="shuffle-val"]').textContent = on ? "On" : "Off";

      var repeatMode = this._repeat === "one" || this._repeat === "off" ? this._repeat : "all";
      if (this._repBtn.dataset.repeat !== repeatMode) {
        var repeatLabel = repeatMode === "one" ? "One" : repeatMode === "off" ? "Off" : "All";
        var repeatIcon = repeatMode === "all" ? "repeat" : "repeat-" + repeatMode;
        this._repBtn.dataset.repeat = repeatMode;
        this._repBtn.querySelector("use").setAttribute("href", SPRITE_URL + "#ct-" + repeatIcon);
        this._repBtn.querySelector('[data-ct="repeat-val"]').textContent = repeatLabel;
        this._repBtn.setAttribute("aria-label", "Repeat: " + repeatLabel);
        this._repBtn.title = "Repeat: " + repeatLabel;
      }

      var seconds = this._crossfadeSeconds();
      var selection = this._xf.all ? String(seconds) : "playlist";
      if (!Array.from(this._xfBtn.options).some(function (option) { return option.value === selection; })) {
        this._xfBtn.add(new Option(seconds + " seconds", selection));
      }
      var auto = this._xfBtn.querySelector('[value="playlist"]');
      var autoSeconds = this._cur()?.crossfade_s | 0;
      var autoLabel = "Use playlist setting (" + (autoSeconds > 0 ? autoSeconds + " seconds" : "off") + ")";
      if (auto.textContent !== autoLabel) auto.textContent = autoLabel;
      var display = this._xfBtn.parentElement.querySelector('[data-ct="xfade-value"]');
      var shortValue = seconds <= 0 ? "Off" : seconds < 100 ? seconds + "s" : seconds < 1000 ? String(seconds) : "99+";
      if (display.textContent !== shortValue) display.textContent = shortValue;
      if (this._xfBtn.value !== selection) this._xfBtn.value = selection;
      this._xfBtn.toggleAttribute("data-enabled", seconds > 0);
      this._paintPreview();

      this._loudBtn.setAttribute("aria-pressed", this._loudness ? "true" : "false");
      this.querySelector('[data-ct="loudness-val"]').textContent = this._loudness ? "On" : "Off";

      this._specBtn.setAttribute("aria-pressed", this._spectrumOn ? "true" : "false");
      this.querySelector('[data-ct="spectrum-val"]').textContent = this._spectrumOn ? "On" : "Off";
    }

    _updateMediaSession() {
      if (!navigator.mediaSession) return;
      var t = this._cur();
      var self = this;
      try {
        if (t && typeof MediaMetadata === "function") {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: t.title || t.id || "Track",
            artist: t.artist || "",
            album: t.album || "",
            artwork: [{ src: BASE + "app-icon/music-256.png", sizes: "256x256", type: "image/png" }],
          });
        }
        navigator.mediaSession.setActionHandler("play", function () { self._onPlayPause(); });
        navigator.mediaSession.setActionHandler("pause", function () { self._onPlayPause(); });
        navigator.mediaSession.setActionHandler("previoustrack", function () { self._prev(); });
        navigator.mediaSession.setActionHandler("nexttrack", function () { self._next(); });
      } catch (e) {}
    }

    _sync() {
      this._paintControls();
      var mc = MC();
      var st = mc && mc.getState ? mc.getState() : null;
      var t = st?.following ? st.followedTrack : this._cur();
      var active = mc && mc.isActiveFor && mc.isActiveFor(this);
      if (!active) this._paintSeek(null);
      if (active && st && st.playing) {
        this._btn.innerHTML = icon("pause");
        this._btn.setAttribute("aria-label", "Pause");
        this._btn.title = "Pause";
        this._applyLoudness();
      } else {
        this._btn.innerHTML = icon("play");
        this._btn.setAttribute("aria-label", "Play");
        this._btn.title = "Play";
      }
      if (st?.receiverStatus) {
        this._setNow(t?.title || (st.following ? "LAN receiver" : "Waiting for a LAN host"), "");
        this._sub.textContent = st.receiverStatus;
        this._artist.textContent = t?.artist || "";
      } else if (t) {
        this._setNow(t.title || t.id || "Track", "");
        var subParts = [];
        if (t.artist) subParts.push(t.artist);
        if (t.album) subParts.push(t.album);
        if (!(this.hasAttribute("data-macos-player") && this.getAttribute("layout") === "player")) {
          var nx = this._peekNext();
          if (nx >= 0 && this._queue[nx]) subParts.push("Next: " + (this._queue[nx].title || (isPlaylist(this._queue[nx]) ? "Playlist" : "")));
        }
        this._sub.textContent = subParts.join(" · ");
        this._artist.textContent = t.artist || "";
      } else if (!this._busy) {
        this._setNow("Nothing playing", "idle");
        this._sub.textContent = "";
        this._artist.textContent = "";
      }
      this._updateMediaSession();
    }

    _onPlayPause() {
      var mc = MC();
      if (!mc) return;
      if (mc.isActiveFor(this) && mc.getState().playing) {
        mc.pause();
        this._sync();
        return;
      }
      if (mc.isActiveFor(this) && !mc.getState().playing) {
        mc.resume();
        this._sync();
        return;
      }
      this._playIndex(this._index);
    }

    _cycleRepeat() {
      this._repeat = coreIsReady() ? core("repeat.cycle", { repeat: this._repeat }) : this._repeat === "all" ? "one" : this._repeat === "one" ? "off" : "all";
      writeJson(REPEAT_KEY, this._repeat);
      this._xfKey = "";
      this._paintControls();
    }

    _crossfadeSeconds() {
      if (this._capabilities.crossfade === false) return 0;
      if (this._xf.all) return this._xf.s | 0;
      var t = this._cur();
      return t ? t.crossfade_s | 0 : 0;
    }

    _paintSeek(el, state) {
      var seekable = Boolean(el && Number.isFinite(el.duration) && el.duration > 0);
      var track = this._cur();
      this._live = Boolean(el && !seekable && (state?.followingMode === "cast" || el.duration === Infinity ||
        (track && coreIsReady() && core("track.describe", { track: track }).is_stream)));
      var player = this.getAttribute("layout") === "player";
      this._liveBadge.hidden = !player || !this._live;
      this._seek.hidden = player && this._live;
      this._liveBadge.hidden = !player || !this._live;
      this._seek.disabled = !seekable || Boolean(state?.following && !state?.sharedSeek);
      if (seekable) {
        var elapsed = Math.max(0, Math.min(el.duration, Number(el.currentTime) || 0));
        if (!this._seeking) {
          this._seek.value = String(Math.round((elapsed / el.duration) * 1000));
          if (document.activeElement !== this._seek) {
            this._seek.setAttribute("aria-valuetext", fmtTime(elapsed) + " of " + fmtTime(el.duration));
          }
        }
        this._time.textContent = fmtTime(elapsed) + " / " + fmtTime(el.duration);
      } else {
        this._seek.value = "0";
        this._seek.removeAttribute("aria-valuetext");
        this._time.textContent = !player && this._live ? "Live" : "";
      }
    }

    _tick() {
      var mc = MC();
      if (!mc || !mc.isActiveFor(this)) return;
      var el = mc.getElement && mc.getElement();
      var state = mc.getState();
      this._paintSeek(el, state);
      if (!el || state?.following) return;
      var previewLeft = this._previewLeft(el);
      var idle = this._busy || el.paused || !coreIsReady() || !this._videoStage.hidden;
      if (!idle && previewLeft <= 0 && this._endPreview(el)) return;
      if (idle || this._queue.length < 2 || (this._repeat === "one" && !this._previewS)) return;
      var secs = this._crossfadeSeconds();
      var durMs = isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : 0;
      var posMs = isFinite(el.currentTime) ? Math.max(0, Math.round(el.currentTime * 1000)) : 0;
      var nx = this._queue[this._peekNext()];
      var vgm = root.ClevertreeMusicVgm;
      var chipNext = vgm && nx && nx.url && ((vgm.isChipUrl && vgm.isChipUrl(nx.url)) || (vgm.isArchiveUrl && vgm.isArchiveUrl(nx.url)));
      if (chipNext && typeof vgm.prefetch === "function") vgm.prefetch(nx.url);
      else if ((previewLeft <= 20 || (durMs > 0 && core("crossfade.preload_due", { fade_ms: secs * 1000, duration_ms: durMs, pos_ms: posMs }))) && typeof mc.preload === "function") {
        if (nx && !isPlaylist(nx) && nx.url && !this._isCachedHint(nx.url)) mc.preload(nx.url, { crossOrigin: corsFor(nx.url) });
      }
      if (!secs || durMs === 0) return;
      var upcoming = this._queue[this._peekNext()];
      if (isPlaylist(upcoming)) return;
      var fadeMs = core("crossfade.length", { playlist_s: secs, duration_ms: durMs, queue_len: this._queue.length });
      var ms = core("crossfade.due", { fade_ms: fadeMs, duration_ms: durMs, pos_ms: posMs });
      var key = this._index + "|" + el.currentSrc;
      if (!ms || this._xfKey === key) return;
      this._xfKey = key;
      this._next({ fromEnd: true, crossfadeMs: ms });
    }

    _setPreview(seconds) {
      this._previewS = seconds > 0 ? Math.max(PREVIEW_MIN_S, Math.min(PREVIEW_MAX_S, Math.round(seconds))) : 0;
      writeJson(PREVIEW_KEY, { v: 1, s: this._previewS });
      this._preview = null;
      this._sync();
    }

    _paintPreview() {
      var select = this._previewBtn;
      var value = String(this._previewS);
      if (!Array.from(select.options).some(function (option) { return option.value === value; })) {
        select.add(new Option(value + " seconds", value), select.querySelector('[value="custom"]'));
      }
      if (select.value !== value) select.value = value;
      select.toggleAttribute("data-enabled", this._previewS > 0);
      var text = "Preview" + (this._previewS ? " " + value + "s" : "");
      var label = this.querySelector('[data-ct="preview-value"]');
      if (label.textContent !== text) label.textContent = text;
    }

    /** Seconds of preview left. Counts from the song's start, from turning preview on, or from the last seek. */
    _previewLeft(el) {
      if (!this._previewS) return Infinity;
      var now = performance.now() / 1000;
      var pos = Number(el.currentTime) || 0;
      var p = this._preview;
      if (!p) p = this._preview = { seq: this._playSeq, from: pos, pos: pos, at: now, done: false };
      else if (p.seq !== this._playSeq) p = this._preview = { seq: this._playSeq, from: 0, pos: 0, at: now, done: false };
      if (pos < p.pos - 0.5 || pos > p.pos + (now - p.at) + 1.5) {
        p.from = pos;
        p.done = false;
      }
      p.pos = pos;
      p.at = now;
      return this._previewS - (pos - p.from);
    }

    /** Fades into the next song, or to silence after the last one. False when there is nothing left to do. */
    _endPreview(el) {
      var left = Number.isFinite(el.duration) ? (el.duration - el.currentTime) * 1000 : Infinity;
      var fade = Math.min(this._crossfadeSeconds() || PREVIEW_FADE_S, this._previewS / 3) * 1000;
      var ms = Math.round(Math.min(fade, left));
      if (this._preview.done || ms < 250) return false;
      this._preview.done = true;
      if (this._repeat === "off" && this._peekNext() < 0) this._fadeToStop(ms);
      else this._next({ fromEnd: true, crossfadeMs: ms });
      return true;
    }

    _fadeToStop(ms) {
      var self = this;
      var mc = MC();
      var seq = this._playSeq;
      var began = performance.now();
      function level(scale) {
        var plain = self._audioTrack && self._audioTrack.plain;
        mc.setVolume(self._outputVolume() * (plain ? MUSIC_OUTPUT_PAD : 1) * scale);
      }
      var timer = setInterval(function () {
        var left = 1 - (performance.now() - began) / ms;
        var interrupted = seq !== self._playSeq || !mc.isActiveFor(self) || !mc.getState().playing;
        if (!interrupted && left > 0) return level(left);
        clearInterval(timer);
        if (!interrupted) {
          self._playSeq++;
          mc.stop();
        }
        self._preview = null;
        level(1);
        self._sync();
      }, 50);
    }

    _wirePreview() {
      var self = this;
      var dialog = document.createElement("dialog");
      dialog.className = "ct-playlist-dialog";
      dialog.setAttribute("aria-label", "Preview length");
      dialog.innerHTML =
        '<h3>Preview length</h3><form><label>Seconds per song <input type="number" inputmode="numeric" required step="1" min="' +
        PREVIEW_MIN_S + '" max="' + PREVIEW_MAX_S + '"></label>' +
        '<div><button type="button" data-close>Cancel</button><button type="submit">Set</button></div></form>';
      this.appendChild(dialog);
      var input = dialog.querySelector("input");
      this._previewBtn.onchange = function () {
        if (self._previewBtn.value !== "custom") return self._setPreview(Number(self._previewBtn.value));
        self._paintPreview();
        input.value = String(self._previewS || 20);
        dialog.showModal();
        input.select();
      };
      dialog.querySelector("[data-close]").onclick = function () { dialog.close(); };
      dialog.querySelector("form").onsubmit = function (event) {
        event.preventDefault();
        self._setPreview(Number(input.value));
        dialog.close();
      };
    }

    _saveShuffle() {
      var s = this._shuf;
      writeJson(SHUFFLE_KEY, { v: 1, on: !!s.on, seed: s.seed >>> 0, first: s.first | 0, n: s.n | 0, pos: s.pos | 0 });
    }

    _reshuffle(first) {
      var n = this._queue.length;
      this._shuf.seed = newSeed();
      this._shuf.first = first;
      this._shuf.n = n;
      this._shuf.pos = 0;
      this._order = shuffleOrder(n, this._shuf.seed, first);
      this._saveShuffle();
    }

    _setShuffle(on) {
      this._shuf.on = !!on;
      if (on && this._queue.length) this._reshuffle(this._index);
      else this._saveShuffle();
      this._paintControls();
    }

    _queueReplaced() {
      this._order = null;
      if (this._shuf.on && this._queue.length) this._reshuffle(this._index);
    }

    _shuffleOrder() {
      var n = this._queue.length;
      if (!this._shuf.on || n < 2) return null;
      if (!this._order || this._order.length !== n) {
        if (this._shuf.n === n && this._shuf.seed != null) {
          this._order = shuffleOrder(n, this._shuf.seed, this._shuf.first | 0);
        } else {
          this._reshuffle(this._index);
        }
      }
      if (this._order[this._shuf.pos | 0] !== this._index) {
        this._shuf.pos = Math.max(0, this._order.indexOf(this._index));
      }
      return this._order;
    }

    _prev() {
      if (MC()?.navigateReceiver?.("prev")) return;
      if (!this._queue.length) return;
      var order = this._shuffleOrder();
      if (order) {
        this._shuf.pos = (this._shuf.pos - 1 + order.length) % order.length;
        this._index = order[this._shuf.pos];
        this._saveShuffle();
      } else {
        this._index = (this._index - 1 + this._queue.length) % this._queue.length;
      }
      this._persist();
      this._playIndex(this._index);
      if (this._sheet && this._sheet.setIndex) this._sheet.setIndex(this._index);
    }

    _peekNext() {
      var n = this._queue.length;
      if (n < 2) return -1;
      if (this._repeat === "one" && !this._previewS) return this._index;
      var order = this._shuffleOrder();
      if (!order) {
        if (this._repeat === "off" && this._index + 1 >= n) return -1;
        return (this._index + 1) % n;
      }
      var pos = (this._shuf.pos | 0) + 1;
      return pos < order.length ? order[pos] : -1;
    }

    _next(playOpts) {
      if (!playOpts?.fromEnd && MC()?.navigateReceiver?.("next")) return;
      if (!this._queue.length) return;
      if (playOpts && playOpts.fromEnd && this._repeat === "one" && !this._previewS) {
        this._playIndex(this._index, playOpts);
        return;
      }
      var order = this._shuffleOrder();
      if (order && this._shuf.pos + 1 >= order.length) {
        if (playOpts && playOpts.fromEnd && this._repeat === "off") return;
        var cur = this._index;
        this._reshuffle(-1);
        if (this._order[0] === cur && order.length > 1) {
          this._shuf.first = this._order[1];
          this._order = shuffleOrder(order.length, this._shuf.seed, this._shuf.first);
        }
        this._index = this._order[0];
        this._saveShuffle();
      } else if (order) {
        this._shuf.pos += 1;
        this._index = order[this._shuf.pos];
        this._saveShuffle();
      } else {
        if (playOpts && playOpts.fromEnd && this._repeat === "off" && this._index + 1 >= this._queue.length) {
          return;
        }
        this._index = (this._index + 1) % this._queue.length;
      }
      this._persist();
      this._playIndex(this._index, playOpts);
      if (this._sheet && this._sheet.setIndex) this._sheet.setIndex(this._index);
    }

    _expandAt(i, depth) {
      var self = this;
      depth = depth || 0;
      if (i < 0 || i >= this._queue.length) return Promise.resolve(Math.max(0, this._queue.length - 1));
      var pointer = this._queue[i];
      if (!isPlaylist(pointer)) return Promise.resolve(i);
      if (depth > 6) {
        this._queue.splice(i, 1);
        if (this._index > i) this._index--;
        this._persist();
        if (this._sheet && this._sheet.setQueue) this._sheet.setQueue(this._queue, this._index);
        return Promise.resolve(Math.min(i, Math.max(0, this._queue.length - 1)));
      }
      this._setNow("Loading " + (pointer.title || "playlist") + "…", "status");
      var load = pointer.playlist_src
        ? loadSourceLevel(pointer.playlist_src, this, pointer.title)
        : this._sheet && typeof this._sheet.expandPlaylist === "function"
          ? Promise.resolve(this._sheet.expandPlaylist(pointer))
          : this._sheetReady
            ? this._sheetReady.then(function () {
                return self._sheet && self._sheet.expandPlaylist ? self._sheet.expandPlaylist(pointer) : [];
              })
            : Promise.resolve([]);
      return Promise.resolve(load).then(function (entries) {
        entries = Array.isArray(entries) ? entries.slice() : [];
        if (pointer.random && entries.length > 1) {
          entries = core("shuffle.order", { n: entries.length, seed: newSeed() }).map(function (n) { return entries[n]; });
        }
        self._queue = self._queue.slice(0, i).concat(entries, self._queue.slice(i + 1));
        if (self._index > i) self._index += entries.length - 1;
        else if (self._index === i) self._index = entries.length ? i : Math.min(i, Math.max(0, self._queue.length - 1));
        self._queueReplaced();
        self._persist();
        if (self._sheet && self._sheet.setQueue) self._sheet.setQueue(self._queue, self._index);
        if (!self._queue.length) return 0;
        if (!entries.length) {
          var next = Math.min(i, self._queue.length - 1);
          return isPlaylist(self._queue[next]) ? self._expandAt(next, depth + 1) : next;
        }
        if (isPlaylist(self._queue[i])) return self._expandAt(i, depth + 1);
        return i;
      });
    }

    _isGameArchive(track) {
      var url = track && (track.url || track.id) || "";
      return /\.(rsn|zip|7z|rar)(?:$|[?#])/i.test(url) && !/[#&]track=\d+/.test(url);
    }

    _expandGameArchiveAt(i) {
      var self = this;
      var row = this._queue[i];
      var vgm = root.ClevertreeMusicVgm;
      if (!row || !vgm || typeof vgm.expandArchiveUrl !== "function") {
        return Promise.reject(new Error("Game music archive could not be opened"));
      }
      this._setNow("Opening " + (row.title || "archive") + "…", "status");
      return Promise.resolve(vgm.expandArchiveUrl(row.url || row.id)).then(function (tracks) {
        tracks = Array.isArray(tracks) ? tracks.slice() : [];
        if (!tracks.length) throw new Error("Archive contains no game-music tracks");
        self._queue = self._queue.slice(0, i).concat(tracks, self._queue.slice(i + 1));
        if (self._index > i) self._index += tracks.length - 1;
        else if (self._index === i) self._index = i;
        self._queueReplaced();
        self._persist();
        if (self._sheet && self._sheet.setQueue) self._sheet.setQueue(self._queue, self._index);
        return i;
      });
    }

    _expandGameArchivesInQueue() {
      var self = this;
      function step(i) {
        if (i >= self._queue.length) return Promise.resolve();
        if (!self._isGameArchive(self._queue[i])) return step(i + 1);
        return self._expandGameArchiveAt(i).then(function (at) {
          var inserted = 0;
          while (at + inserted < self._queue.length && !self._isGameArchive(self._queue[at + inserted])) inserted++;
          return step(at + Math.max(inserted, 1));
        });
      }
      if (!this._queue.some(function (track) { return self._isGameArchive(track); })) return Promise.resolve();
      return step(0);
    }

    _playIndex(i, playOpts) {
      if (MC()?.getState()?.following) return;
      var self = this;
      if (!this._queue.length) return;
      this._index = Math.max(0, Math.min(i | 0, this._queue.length - 1));
      this._persist();
      var t = this._cur();
      if (!t) return;
      if (isPlaylist(t)) {
        return this._expandAt(this._index).then(function (idx) {
          if (!self._queue.length) return;
          if (isPlaylist(self._queue[idx])) return;
          return self._playIndex(idx, playOpts);
        });
      }
      if (this._isGameArchive(t)) {
        return this._expandGameArchiveAt(this._index).then(function (idx) {
          if (!self._queue.length) return;
          if (self._isGameArchive(self._queue[idx])) return;
          return self._playIndex(idx, playOpts);
        }).catch(function (err) {
          self._busy = false;
          self._setNow((err && err.message) || "Could not open that game music archive", "error");
        });
      }
      var movie = t.content_kind === "movie" || t.content_kind === "video";
      if (!movie) this._closeVideo();
      var mc = MC();
      if (!mc) {
        this._setNow("Player unavailable", "error");
        return;
      }
      if (t.youtube_id && !t.url) {
        var yt = "https://www.youtube.com/watch?v=" + encodeURIComponent(t.youtube_id);
        if (typeof mc.playExternal === "function") mc.playExternal(yt, { owner: this, title: t.title || t.youtube_id });
        else if (root.open) root.open(yt, "_blank", "noopener,noreferrer");
        this._sync();
        return;
      }
      if (!t.url) {
        this._setNow("Unavailable on web", "error");
        return;
      }
      this._busy = true;
      this._setNow("Loading…", "status");
      var seq = ++this._playSeq;
      var fadeMs = movie ? 0 : ((playOpts && playOpts.crossfadeMs) || 0);
      return this._playableUrl(t)
        .then(function (src) {
          if (seq !== self._playSeq) {
            if (src.blob) URL.revokeObjectURL(src.url);
            return { superseded: true };
          }
          self._dropBlob(fadeMs + 2000);
          if (src.blob) self._blobUrl = src.url;
          var live = coreIsReady() && core("track.describe", { track: t }).is_stream;
          var previous = self._audioTrack;
          var leavingPlain = previous && previous.plain && mc.isActiveFor(self, previous.url);
          function start(cors) {
            var plain = !mc.native && (!cors || !(root.AudioContext || root.webkitAudioContext));
            self._audioTrack = { url: src.url, gainDb: live ? 0 : t.loudness_gain_db, plain: plain };
            var volume = self._outputVolume();
            if (movie && !mc.native) self._showVideoStage(t);
            return mc.play(src.url, {
              owner: self,
              kind: movie ? "video" : "audio",
              container: movie ? self._videoFrame : undefined,
              tracks: movie ? t.subtitles : undefined,
              role: "lobby",
              volume: plain ? volume * MUSIC_OUTPUT_PAD : volume,
              crossOrigin: cors,
              // Plain media elements bypass the protected output bus.
              crossfadeMs: plain || leavingPlain ? 0 : fadeMs,
              onended: function () {
                self._next({ fromEnd: true });
              },
            });
          }
          var cors = mc.plainAudio ? "" : src.blob ? "anonymous" : corsFor(src.url);
          return start(cors).then(function (res) {
            var failed = res && !res.ok && !res.needsPlay && !res.superseded && res.error !== "play_timeout";
            if (!failed || !cors || src.blob || seq !== self._playSeq) return res;
            noCors[src.url] = true;
            return start("");
          });
        })
        .then(function (res) {
          if (seq !== self._playSeq) return { superseded: true };
          self._busy = false;
          if (res && (res.ok || res.needsPlay || res.superseded)) {
            self._sync();
            if (res.ok && root.ClevertreeMusicChannel) root.ClevertreeMusicChannel.trackStarted(t);
            return res;
          }
          self._setNow((res && res.error) || "Playback failed", "error");
          return res;
        })
        .catch(function (err) {
          if (seq !== self._playSeq) return { superseded: true };
          self._busy = false;
          self._setNow((err && err.message) || "Playback failed", "error");
        });
    }

    _wirePlayLink() {
      var self = this;
      var suffix = ++nextLinkDialogId;
      var dialog = document.createElement("dialog");
      dialog.className = "ct-playlist-dialog ct-play-link";
      dialog.setAttribute("aria-labelledby", "ct-link-title-" + suffix);
      dialog.innerHTML =
        '<h3 id="ct-link-title-' + suffix + '">Play a link</h3>' +
        '<form novalidate><label>Audio or playlist URL <input type="url" required spellcheck="false" autocapitalize="off"' +
        ' aria-describedby="ct-link-hint-' + suffix + ' ct-link-status-' + suffix + '"></label>' +
        '<p id="ct-link-hint-' + suffix + '">Use a direct audio URL, an M3U or PLS playlist, or a public Dropbox, Google Drive, or OneDrive file link.</p>' +
        '<label><span><input type="checkbox"> Remember on this device</span></label>' +
        '<div class="ct-play-link-saved" hidden><label>Saved links <select></select></label>' +
        '<button type="button" data-forget>Remove saved link</button></div>' +
        '<p id="ct-link-status-' + suffix + '" role="status"></p>' +
        '<div><button type="button" data-close>Close</button><button type="submit">Play</button></div></form>';
      this.appendChild(dialog);

      var form = dialog.querySelector("form");
      var url = dialog.querySelector('input[type="url"]');
      var remember = dialog.querySelector('input[type="checkbox"]');
      var select = dialog.querySelector("select");
      var saved = select.closest(".ct-play-link-saved");
      var forget = dialog.querySelector("[data-forget]");
      var status = dialog.querySelector('[role="status"]');
      var submit = dialog.querySelector('[type="submit"]');
      var request;
      var focusPlay;

      function links() {
        var stored = readJson(LINKS_KEY, []);
        return Array.isArray(stored) ? stored.filter(function (value) {
          try { return typeof value === "string" && !!audioLink(value); } catch (_) { return false; }
        }).slice(0, 20) : [];
      }

      function renderLinks() {
        var entries = links();
        select.replaceChildren(new Option("Choose a link", ""));
        entries.forEach(function (value) {
          var parsed = audioLink(value);
          select.appendChild(new Option(parsed.hostname + " · " + linkTitle(parsed), value));
        });
        saved.hidden = !entries.length;
        forget.disabled = true;
      }

      url.oninput = function () {
        url.removeAttribute("aria-invalid");
        status.textContent = "";
        select.value = "";
        forget.disabled = true;
      };
      select.onchange = function () {
        if (select.value) {
          url.value = select.value;
          remember.checked = true;
          url.removeAttribute("aria-invalid");
          status.textContent = "";
        }
        forget.disabled = !select.value;
      };
      forget.onclick = function () {
        var removed = select.value;
        if (!removed) return;
        writeJson(LINKS_KEY, links().filter(function (value) { return value !== removed; }));
        if (url.value === removed) url.value = "";
        remember.checked = false;
        renderLinks();
        (saved.hidden ? url : select).focus();
        status.textContent = "Saved link removed.";
      };

      this.querySelector('[data-ct="play-link"]').onclick = function () {
        self._closeMore();
        focusPlay = false;
        url.value = "";
        remember.checked = false;
        renderLinks();
        status.textContent = "";
        url.removeAttribute("aria-invalid");
        dialog.showModal();
        url.focus();
      };
      dialog.querySelector("[data-close]").onclick = function () { dialog.close(); };
      dialog.addEventListener("close", function () {
        if (request) request.abort();
        if (focusPlay || !self._moreBtn.offsetWidth) self._btn.focus();
        else self._moreBtn.focus();
      });

      form.onsubmit = async function (event) {
        event.preventDefault();
        if (request) return;
        var parsed;
        try {
          parsed = audioLink(url.value.trim());
        } catch (error) {
          url.setAttribute("aria-invalid", "true");
          status.textContent = error.message;
          url.focus();
          return;
        }
        var original = parsed.href;
        var shouldSave = remember.checked;
        var controller = new AbortController();
        request = controller;
        submit.setAttribute("aria-disabled", "true");
        status.textContent = "Opening link…";
        var timer = setTimeout(function () { controller.abort(); }, 15000);
        try {
          var aborted = new Promise(function (_, reject) {
            controller.signal.addEventListener("abort", function () {
              reject(new Error("The link took too long to open. Try again."));
            }, { once: true });
          });
          var result = await Promise.race([self._playPublicLink(parsed, controller.signal), aborted]);
          if (!dialog.open) return;
          if (!result || (!result.ok && !result.needsPlay)) {
            throw new Error(result?.superseded ? "Playback changed. Try again." :
              "Audio couldn’t play. Check the format and whether the link allows downloads without signing in.");
          }
          status.textContent = "";
          if (shouldSave) {
            writeJson(LINKS_KEY, [original].concat(links().filter(function (value) { return value !== original; })).slice(0, 20));
          }
          focusPlay = result.needsPlay;
          dialog.close();
        } catch (error) {
          if (dialog.open) status.textContent = error.message;
        } finally {
          clearTimeout(timer);
          submit.removeAttribute("aria-disabled");
          request = null;
        }
      };
    }

    async _playPublicLink(url, signal) {
      var tracks = /\.(m3u8?|pls)$/i.test(url.pathname)
        ? await loadSourceLevel(url.href, this, linkTitle(url), signal)
        : [streamTrack(mediaLink(url), linkTitle(url), this)];
      if (signal.aborted) throw new Error("The link took too long to open. Try again.");
      if (!tracks.length) throw new Error("Playlist couldn’t open. Use a public M3U or PLS link that allows browser access.");
      if (MC()?.getState()?.following) throw new Error("Turn off receiver mode to play a link on this device.");
      this._replaceSourceQueue(tracks);
      var playback = this._playIndex(0);
      var seq = this._playSeq;
      var self = this;
      function cancel() {
        if (self._playSeq !== seq) return;
        self._playSeq++;
        self._busy = false;
        var mc = MC();
        if (mc && mc.isActiveFor(self)) mc.stop();
        self._sync();
      }
      signal.addEventListener("abort", cancel, { once: true });
      try {
        return await playback;
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    }

    _replaceSourceQueue(tracks) {
      this._queue = tracks;
      this._index = 0;
      this._queueReplaced();
      this._persist();
      if (this._sheet && this._sheet.setQueue) this._sheet.setQueue(this._queue, 0);
      this._paintControls();
    }

    _addSource(src, title) {
      if (!src) return Promise.resolve(0);
      var pointer = playlistPointer(title || src, { playlist_src: resolveUrl(src, this) });
      if (!this._queue.length) {
        this._replaceSourceQueue([pointer]);
        return Promise.resolve(1);
      }
      this._queue = this._queue.concat([pointer]);
      this._persist();
      if (this._sheet && this._sheet.setQueue) this._sheet.setQueue(this._queue, this._index);
      this._sync();
      return Promise.resolve(1);
    }

    _playSource(src, title) {
      var self = this;
      var mc = MC();
      if (/^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(src)) {
        src = youtubeAutoplayUrl(src);
        if (mc && typeof mc.playExternal === "function") mc.playExternal(src, { owner: this, title: title || src });
        else if (root.open) root.open(src, "_blank", "noopener,noreferrer");
        this._sync();
        return Promise.resolve(0);
      }
      this._setNow("Loading " + (title || "playlist") + "…", "status");
      return loadSourceLevel(src, this, title).then(function (tracks) {
        if (!tracks.length) {
          self._setNow("Couldn't load " + (title || src), "error");
          throw new Error("empty playlist");
        }
        self._replaceSourceQueue(tracks);
        return Promise.resolve(self._playIndex(0)).then(function () {
          return self._queue.filter(function (row) { return !isPlaylist(row); }).length || tracks.length;
        });
      });
    }

    _expand(openSaved) {
      var self = this;
      var layout = this.getAttribute("layout");
      var mode = layout === "player" ? "embed" : String(this.getAttribute("open") || "popup").toLowerCase();
      if (mode !== "embed") mode = "popup";
      this._sheetReady = libraryReady(this.getAttribute("library-src"))
        .then(function (lib) {
          if (!self.isConnected || layout !== self.getAttribute("layout")) return;
          if (!lib || !lib.mount) throw new Error("library missing");
          self._closeSheet(true);
          var host = mode === "embed" ? self._embed : document.createElement("div");
          if (mode === "embed") {
            self._embed.hidden = false;
            self._embed.textContent = "";
          }
          self._sheet = lib.mount(host, {
            capabilities: self._capabilities,
            mountTabs: self.mountLibraryTabs,
            settingsPane: layout === "player" ? self._settingsPane : null,
            onSettingsVisibility: self._onSettingsVisibility,
            queue: self._queue,
            index: self._index,
            catalogUrl: self.getAttribute("catalog") || DEFAULT_CATALOG,
            facetsUrl: self.getAttribute("facets") || undefined,
            savedPlaylists: readJson(PLAYLISTS_KEY, []),
            pins: readJson(PINS_KEY, []),
            thumbs: self._ratings,
            canWrite: function () { return !!self._canWrite; },
            hideDisliked: !!readJson(HIDE_DISLIKED_KEY, false),
            excludeThumbsDown: function () { return readJson(EXCLUDE_THUMBS_DOWN_KEY, true) !== false; },
            onPinsChange: function (list) { writeJson(PINS_KEY, list || []); },
            onThumbsChange: function (th) {
              self._ratings = th || {};
              writeJson(THUMBS_KEY, self._ratings);
              self._paintControls();
            },
            onHideDislikedChange: function (v) { writeJson(HIDE_DISLIKED_KEY, !!v); },
            onQueueChange: function (q, idx) {
              var resized = q.length !== self._queue.length;
              self._queue = q;
              self._index = idx | 0;
              if (resized) self._queueReplaced();
              if (!q.length) {
                self._playSeq++;
                self._busy = false;
                var mc = MC();
                if (mc && mc.isActiveFor(self)) mc.stop();
              }
              self._persist();
              self._sync();
            },
            onPlaylistsChange: function (list) { writeJson(PLAYLISTS_KEY, list || []); },
            onPlayTrack: function (t, idx) { self._playIndex(idx); },
            onClose: function () { self._closeSheet(false); },
            scheduleUrl: self.getAttribute("schedule") || DEFAULT_SCHEDULE,
            layout: self.getAttribute("layout") || "embedded",
            moviesUrl: self.getAttribute("movies-url") || "",
            lanSources: self.getAttribute("lan-sources") || "",
            onPlaySource: function (req) { return self._playSource(req.src, req.title); },
            onAddSource: function (req) { return self._addSource(req.src, req.title); },
          });
          self._paintControls();
          if (mode === "popup") {
            self._dialog.textContent = "";
            self._dialog.appendChild(host);
            if (typeof self._dialog.showModal === "function") self._dialog.showModal();
            else self._dialog.setAttribute("open", "");
            self._dialog.addEventListener("close", function () { self._closeSheet(true); }, { once: true });
          }
          if (openSaved) self._sheet.openSavedPlaylists(self._moreBtn.offsetWidth ? self._moreBtn : self._btn);
        })
        .catch(function (err) {
          console.warn("[ct-music] expand", err);
          self._setNow("Couldn't open library", "error");
        });
      return this._sheetReady;
    }

    _showVideoStage(track) {
      var title = track.title || "Movie";
      if (this._videoTitle.textContent !== title) this._videoTitle.textContent = title;
      this._videoStage.hidden = false;
    }

    syncNativeVideo(snapshot) {
      var track = snapshot.track;
      var playing = snapshot.state === "playing";
      var show = track?.url && ["movie", "video"].includes(track.content_kind) &&
        (playing || snapshot.state === "paused" || snapshot.state === "loading");
      if (!show) {
        if (this._video.getAttribute("src")) this._closeVideo();
        return;
      }
      var video = this._video;
      if (video.getAttribute("src") !== track.url) {
        this._videoClock = null;
        this._pendingPausedVideoSeek = null;
        this._clearMovieCaptions();
        var captions = Array.isArray(track.subtitles) && track.subtitles.find(item =>
          item && /^https?:\/\//i.test(item.src || item.url || ""));
        if (captions) {
          var textTrack = document.createElement("track");
          textTrack.kind = captions.kind === "subtitles" ? "subtitles" : "captions";
          textTrack.label = captions.label || "Captions";
          textTrack.srclang = captions.srclang || captions.lang || "en";
          video.append(textTrack);
          fetch(captions.src || captions.url, { credentials: "omit" })
            .then(response => {
              if (!response.ok) throw new Error("Caption track unavailable");
              return response.text();
            })
            .then(text => {
              if (!video.contains(textTrack)) return;
              this._movieCaptionUrl = URL.createObjectURL(new Blob([text], { type: "text/vtt" }));
              textTrack.src = this._movieCaptionUrl;
            }).catch(() => { if (video.contains(textTrack)) this._videoCaptions.hidden = true; });
        }
        this._videoCaptions.hidden = !captions;
        this._videoCaptions.setAttribute("aria-pressed", "false");
        this._videoFullscreen.hidden = !this._videoStage.requestFullscreen;
        video.src = track.url;
      }
      video.hidden = false;
      this._showVideoStage(track);
      var position = (snapshot.position_ms || 0) / 1000;
      var duration = (snapshot.duration_ms || 0) / 1000;
      this._videoSeek.disabled = !snapshot.seekable || (snapshot.lan?.following && !snapshot.lan?.shared_seek);
      if (document.activeElement !== this._videoSeek && duration > 0) {
        this._videoSeek.value = String(Math.min(1000, Math.round(position * 1000 / duration)));
        this._videoSeek.setAttribute("aria-valuetext", fmtTime(position) + " of " + fmtTime(duration));
      }
      var now = performance.now();
      var previous = this._videoClock;
      this._videoClock = { position: position, time: now, playing: playing };
      this._pendingPausedVideoSeek = snapshot.state === "paused" && video.seeking ? position : null;
      var drift = position - video.currentTime;
      if (video.readyState >= 1 && !video.seeking) {
        var jump = previous &&
          Math.abs(position - previous.position - (previous.playing ? (now - previous.time) / 1000 : 0));
        // Let WebKit finish buffering before correcting drift during playback.
        var shouldSeek = jump > 0.7 && Math.abs(drift) > 0.1;
        if (!playing && Math.abs(drift) > 0.08) shouldSeek = true;
        if (playing && video.readyState >= 3 && Math.abs(drift) > 2) shouldSeek = true;
        if (shouldSeek) video.currentTime = position;
        // Avoid repeatedly resetting the video clock for small changes in drift.
        var rate = playing && !shouldSeek && Math.abs(drift) > 0.2 ? (drift > 0 ? 1.03 : 0.97) : 1;
        if (video.playbackRate !== rate) video.playbackRate = rate;
      }
      if (playing && video.paused) video.play().catch(() => {});
      else if (!playing && !video.paused) video.pause();
    }

    _clearMovieCaptions() {
      this._video.replaceChildren();
      if (this._movieCaptionUrl) URL.revokeObjectURL(this._movieCaptionUrl);
      this._movieCaptionUrl = null;
    }

    _closeVideo() {
      if (!this._videoStage || !this._video) return;
      try {
        this._video.pause();
        if (this._video.hasAttribute("src")) {
          this._video.removeAttribute("src");
          this._clearMovieCaptions();
          this._video.load();
        }
        this._video.hidden = true;
        this._videoClock = null;
        this._pendingPausedVideoSeek = null;
      } catch (e) {}
      this._videoStage.hidden = true;
    }

    _closeSheet(destroy) {
      if (this._sheet && destroy && this._sheet.destroy) {
        try { this._sheet.destroy(); } catch (e) {}
      }
      this._sheet = null;
      if (this._embed) {
        this._embed.hidden = true;
        this._embed.textContent = "";
      }
      if (this._dialog) {
        try {
          if (this._dialog.open) this._dialog.close();
        } catch (e2) {
          this._dialog.removeAttribute("open");
        }
        this._dialog.textContent = "";
      }
    }
  }

  customElements.define("ct-music", CtMusic);
})(typeof window !== "undefined" ? window : globalThis);
