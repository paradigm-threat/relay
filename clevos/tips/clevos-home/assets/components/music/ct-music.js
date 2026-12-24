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
  var PLAYLISTS_KEY = "clevertree.music.playlists.v1";
  var PINS_KEY = "clevertree.music.pins.v1";
  var SHUFFLE_KEY = "clevertree.music.shuffle.v1";
  var XFADE_KEY = "clevertree.music.crossfade.v1";
  var REPEAT_KEY = "clevertree.music.repeat.v1";
  var VOLUME_KEY = "clevertree.music.volume.v1";
  var LOUDNESS_KEY = "clevertree.music.loudness.v1";
  var SPECTRUM_KEY = "clevertree.music.spectrum.v1";
  var THUMBS_KEY = "clevertree.music.thumbs.v1";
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
      "ct-music .ct-music-spec{width:74px;height:18px;flex-shrink:0;display:block}" +
      "ct-music .ct-music-spec[hidden]{display:none}" +
      "ct-music .ct-music-time{font-size:12px;font-family:var(--ct-font-mono,ui-monospace,monospace);font-variant-numeric:tabular-nums;color:var(--ct-content-secondary,inherit);white-space:nowrap}" +
      "ct-music .ct-music-row{display:flex;align-items:center;gap:4px;min-width:0}" +
      "ct-music .ct-transport{display:flex;align-items:center;gap:2px;flex-shrink:0}" +
      "ct-music button.ct-btn.ct-icon{appearance:none;border:0;background:transparent;color:var(--ct-content-primary,inherit);width:32px;height:32px;border-radius:var(--ct-radius-control,6px);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:background var(--ct-motion-hover,80ms)}" +
      "ct-music button.ct-btn.ct-icon:hover{background:var(--ct-action-ghost-hover,rgba(128,128,128,.14))}" +
      "ct-music button.ct-btn.ct-icon[data-ct=play]{background:var(--ct-action-primary,#337d56);color:var(--ct-action-primary-fg,#fff);width:36px;height:32px}" +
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
      "ct-music .ct-music-video-stage video{display:block;width:100%;max-height:46vh;background:#000}" +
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

  function flattenM3u(rootUrl, baseEl, depth, crossfadeS) {
    depth = depth || 0;
    if (depth > 6 || !rootUrl) return Promise.resolve([]);
    var abs = resolveUrl(rootUrl, baseEl);
    return Promise.all([fetchText(abs), coreReady()])
      .then(function (got) {
        var items = core("flatten.doc", { url: abs, text: got[0], crossfade_s: crossfadeS | 0 });
        return Promise.all(
          items.map(function (it) {
            if (it.kind === "nested") return flattenM3u(it.url, baseEl, depth + 1, it.crossfade_s);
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

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return "";
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  /* Hosts that send no CORS headers (many public radio stations) cannot be played in CORS mode, and
   * CORS mode is what lets WebAudio read the samples. Try CORS first (loudness + spectrum); when the
   * browser refuses the stream, remember the URL and play it plainly (no loudness, no spectrum). */
  var noCors = {};
  function corsFor(url) {
    return noCors[url] ? "" : "anonymous";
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
  var wiredEls = typeof WeakMap !== "undefined" ? new WeakMap() : null;

  function ensureAudioGraph(el) {
    if (!el || !wiredEls) return null;
    if (wiredEls.has(el)) return wiredEls.get(el);
    /* A cross-origin element without CORS mode would be muted by createMediaElementSource. */
    if (!el.crossOrigin && crossOriginSource(el)) return null;
    var Ctx = root.AudioContext || root.webkitAudioContext;
    if (!Ctx) return null;
    try {
      if (!audioCtx) audioCtx = new Ctx();
      var src = audioCtx.createMediaElementSource(el);
      var gain = audioCtx.createGain();
      var analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(gain);
      gain.connect(analyser);
      analyser.connect(audioCtx.destination);
      var node = { gain: gain, analyser: analyser, bins: new Uint8Array(analyser.frequencyBinCount) };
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
      var volumeMenu = this.querySelector(".ct-player-volume");
      var transport = this.querySelector(".ct-transport");
      var mac = this.hasAttribute("data-macos-player");
      var crossfade = this._xfBtn.closest("label");
      this._specCanvas.width = player ? 240 : 74;
      this._specCanvas.height = player ? 56 : 18;
      this._moreBtn.innerHTML = icon(player ? "settings" : "more");
      if (player) {
        if (mac) {
          tools.append(more);
          row.append(volume);
          this.querySelector(".ct-player-now-label").append(channel);
          transport.append(this._shufBtn, this._repBtn, crossfade, this._loudBtn);
        } else {
          volumeMenu.append(volume);
          tools.append(channel, volumeMenu, more);
          transport.prepend(this._shufBtn);
          transport.append(this._repBtn);
        }
      } else {
        top.insertBefore(channel, this._time);
        row.insertBefore(volume, expand);
        row.insertBefore(more, expand);
        this._morePop.prepend(this._shufBtn, this._repBtn, crossfade, this._loudBtn);
      }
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
      this._shuf = readJson(SHUFFLE_KEY, null) || {};
      this._order = null;
      this._xf = readJson(XFADE_KEY, null) || {};
      this._repeat = readJson(REPEAT_KEY, "all") || "all";
      this._vol = readJson(VOLUME_KEY, 0.85);
      if (typeof this._vol !== "number" || !isFinite(this._vol)) this._vol = 0.85;
      this._lastVol = this._vol > 0 ? this._vol : 0.85;
      this._loudness = !!readJson(LOUDNESS_KEY, true);
      this._spectrumOn = !!readJson(SPECTRUM_KEY, true);

      this.innerHTML =
        '<div class="ct-player-frame">' +
        '<header class="ct-player-head"><span>Clevertree Music</span><div class="ct-player-tools">' +
        '<details class="ct-player-volume"><summary>Volume</summary></details></div></header>' +
        '<div class="ct-music-bar" role="group" aria-label="Music playback">' +
        '<div class="ct-music-top">' +
        '<div class="ct-music-meta">' +
        '<span class="ct-player-now-label"><span>Now playing</span></span>' +
        '<span class="ct-music-now is-idle" data-ct="now">Nothing playing</span>' +
        '<span class="ct-music-artist" data-ct="artist"></span>' +
        '<span class="ct-music-sub" data-ct="sub"></span>' +
        "</div>" +
        '<canvas class="ct-music-spec" data-ct="spec" width="74" height="18" aria-hidden="true"></canvas>' +
        '<span data-ct="chan-slot"></span>' +
        '<span class="ct-music-time" data-ct="time"></span>' +
        '<div class="ct-player-rating" role="group" aria-label="Rate current track" hidden>' +
        '<button type="button" class="ct-btn ct-icon" data-rate="up" aria-label="Thumbs up" aria-pressed="false">' + icon("thumb-up") + '</button>' +
        '<button type="button" class="ct-btn ct-icon" data-rate="down" aria-label="Thumbs down" aria-pressed="false">' + icon("thumb-down") + '</button></div>' +
        "</div>" +
        '<div class="ct-music-row">' +
        '<div class="ct-transport">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="prev" aria-label="Previous" title="Previous">' + icon("skip-prev") + "</button>" +
        '<button type="button" class="ct-btn ct-icon" data-ct="play" aria-label="Play" title="Play">' + icon("play") + "</button>" +
        '<button type="button" class="ct-btn ct-icon" data-ct="next" aria-label="Next" title="Next">' + icon("skip-next") + "</button>" +
        "</div>" +
        '<input type="range" class="ct-music-seek" data-ct="seek" min="0" max="1000" value="0" aria-label="Seek" disabled>' +
        '<span class="ct-music-vol-wrap">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="mute" aria-label="Mute" title="Mute">' + icon("volume-high") + "</button>" +
        '<span class="ct-player-volume-label" aria-hidden="true">Volume</span>' +
        '<input type="range" class="ct-music-vol" data-ct="vol" min="0" max="100" value="' + Math.round(this._vol * 100) + '" aria-label="Volume">' +
        "</span>" +
        '<span class="ct-music-more-wrap">' +
        '<button type="button" class="ct-btn ct-icon" data-ct="more" aria-label="Playback settings" title="Playback settings" aria-haspopup="dialog" aria-expanded="false">' + icon("more") + "</button>" +
        '<div class="ct-music-more-pop" data-ct="more-pop" role="dialog" aria-label="Playback settings" hidden>' +
        '<button type="button" class="ct-music-more-row" data-ct="shuffle" aria-pressed="false"><span class="ct-music-more-left">' + icon("shuffle") + '<span>Shuffle</span></span><span class="ct-music-more-val" data-ct="shuffle-val">Off</span></button>' +
        '<button type="button" class="ct-music-more-row" data-ct="repeat"><span class="ct-music-more-left">' + icon("repeat") + '<span>Repeat</span></span><span class="ct-music-more-val" data-ct="repeat-val">All</span></button>' +
        '<label class="ct-music-more-row ct-player-crossfade"><span>Crossfade</span><select data-ct="xfade">' +
        '<option value="0">Use playlist setting</option><option value="3">3 seconds</option>' +
        '<option value="6">6 seconds</option><option value="10">10 seconds</option>' +
        '<option value="15">15 seconds</option></select></label>' +
        '<button type="button" class="ct-music-more-row" data-ct="loudness" aria-pressed="true"><span class="ct-music-more-left">' + icon("loudness") + '<span>Loudness normalization</span></span><span class="ct-music-more-val" data-ct="loudness-val">On</span></button>' +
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
        '<video data-ct="video" controls playsinline></video>' +
        "</div>" +
        '<div class="ct-music-embed" data-ct="embed" hidden></div>' +
        '<dialog class="ct-music-dialog" data-ct="dialog" aria-label="Music library"></dialog></div>';

      this._btn = this.querySelector('[data-ct="play"]');
      this._now = this.querySelector('[data-ct="now"]');
      this._sub = this.querySelector('[data-ct="sub"]');
      this._time = this.querySelector('[data-ct="time"]');
      this._seek = this.querySelector('[data-ct="seek"]');
      this._volEl = this.querySelector('[data-ct="vol"]');
      this._muteBtn = this.querySelector('[data-ct="mute"]');
      this._mute2Btn = this.querySelector('[data-ct="mute2"]');
      this._vol2El = this.querySelector('[data-ct="vol2"]');
      this._artist = this.querySelector('[data-ct="artist"]');
      this._specCanvas = this.querySelector('[data-ct="spec"]');
      this._moreBtn = this.querySelector('[data-ct="more"]');
      this._morePop = this.querySelector('[data-ct="more-pop"]');
      this._shufBtn = this.querySelector('[data-ct="shuffle"]');
      this._repBtn = this.querySelector('[data-ct="repeat"]');
      this._xfBtn = this.querySelector('[data-ct="xfade"]');
      this._loudBtn = this.querySelector('[data-ct="loudness"]');
      this._specBtn = this.querySelector('[data-ct="spectrum-toggle"]');
      this._videoStage = this.querySelector('[data-ct="video-stage"]');
      this._videoTitle = this.querySelector('[data-ct="video-title"]');
      this._video = this.querySelector('[data-ct="video"]');
      this._embed = this.querySelector('[data-ct="embed"]');
      this._dialog = this.querySelector('[data-ct="dialog"]');
      this._shufBtn.setAttribute("aria-label", "Shuffle");
      this._repBtn.setAttribute("aria-label", "Repeat");
      if (this.getAttribute("layout") === "player") this._positionControls(true);

      this.querySelector('[data-ct="video-close"]').onclick = function () { self._closeVideo(); };
      this.querySelector('[data-ct="prev"]').onclick = function () { self._prev(); };
      this._btn.onclick = function () { self._onPlayPause(); };
      this.querySelector('[data-ct="next"]').onclick = function () { self._next(); };
      this.querySelector('[data-ct="expand"]').onclick = function () { self._expand(); };

      this._muteBtn.onclick = this._mute2Btn.onclick = function () {
        if (self._vol > 0) {
          self._lastVol = self._vol;
          self._setVolume(0);
        } else {
          self._setVolume(self._lastVol || 0.85);
        }
      };
      this._volEl.oninput = function () {
        self._setVolume(Number(self._volEl.value) / 100);
      };
      this._vol2El.oninput = function () {
        self._setVolume(Number(self._vol2El.value) / 100);
      };
      this._seek.oninput = function () { self._seeking = true; };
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

      this._shufBtn.onclick = function () { self._setShuffle(!self._shuf.on); };
      this._repBtn.onclick = function () { self._cycleRepeat(); };
      this._xfBtn.onchange = function () {
        var seconds = Number(self._xfBtn.value);
        self._xf = { v: 1, all: seconds > 0, s: seconds };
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
      this._rating.querySelectorAll("button").forEach(function (button) {
        button.onclick = function () {
          var track = self._cur();
          if (track && self._sheet) self._sheet.rate(track, button.getAttribute("data-rate"));
        };
      });
      var volumeMenu = this.querySelector(".ct-player-volume");
      volumeMenu.onkeydown = function (ev) {
        if (ev.key !== "Escape" || !volumeMenu.open) return;
        ev.stopPropagation();
        volumeMenu.open = false;
        volumeMenu.querySelector("summary").focus();
      };

      this._paintControls();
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
      this._drawSpectrum();

      var mc = MC();
      this._unsub = mc ? mc.subscribe(function () { self._sync(); }) : null;

      this._restoreOrSeed().then(function () {
        self._sync();
        var layout = self.getAttribute("layout");
        if ((layout === "standalone" || layout === "player") && self.isConnected && !self._sheet) {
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

    disconnectedCallback() {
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
      if (!root.caches || !root.caches.open || !/^https?:\/\//i.test(t.url)) return Promise.resolve(net);
      return root.caches
        .open(CACHE_NAME)
        .then(function (c) { return c.match(t.url); })
        .then(function (r) {
          if (!r || !r.ok) return null;
          return r.blob();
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
          return flattenM3u(src, self).then(function (tracks) {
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

    _cur() {
      return this._queue[this._index] || null;
    }

    _setVolume(v) {
      v = Math.max(0, Math.min(1, Number(v) || 0));
      this._vol = v;
      if (v > 0) this._lastVol = v;
      writeJson(VOLUME_KEY, v);
      this._volEl.value = this._vol2El.value = String(Math.round(v * 100));
      var mc = MC();
      if (mc && typeof mc.setVolume === "function") mc.setVolume(v);
      this._paintVolume();
    }

    _paintVolume() {
      var ic = this._vol === 0 ? "volume-mute" : this._vol < 0.5 ? "volume-low" : "volume-high";
      var label = this._vol === 0 ? "Unmute" : "Mute";
      [this._muteBtn, this._mute2Btn].forEach(function (b) {
        b.innerHTML = icon(ic);
        b.setAttribute("aria-label", label);
        b.title = label;
      });
    }

    _applyLoudness() {
      var mc = MC();
      var el = mc && mc.getElement && mc.getElement();
      if (!el) return;
      var node = ensureAudioGraph(el);
      if (!node) return;
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(function () {});
      }
      var t = this._cur();
      var db = this._loudness && t && typeof t.loudness_gain_db === "number" ? t.loudness_gain_db : 0;
      db = Math.max(-18, Math.min(12, db));
      node.gain.gain.value = Math.pow(10, db / 20);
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
          var node = el && !el.paused && wiredEls ? wiredEls.get(el) : null;
          var ctx = c.getContext("2d");
          if (ctx) {
            ctx.clearRect(0, 0, c.width, c.height);
            var bars = self.getAttribute("layout") === "player" ? 48 : 12;
            var gap = 2;
            var w = Math.floor((c.width - gap * (bars - 1)) / bars);
            ctx.fillStyle = getComputedStyle(self).getPropertyValue("--ct-spectrum-bar").trim() || "#83c99a";
            if (node) {
              node.analyser.getByteFrequencyData(node.bins);
              for (var i = 0; i < bars; i++) {
                var val = node.bins[i] || 0;
                var h = Math.max(2, Math.round((val / 255) * c.height));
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
      var canRate = Boolean(track && this._sheet && coreIsReady() && this.getAttribute("layout") === "player");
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

      var repLabel = this._repeat === "one" ? "One" : this._repeat === "off" ? "Off" : "All";
      this.querySelector('[data-ct="repeat-val"]').textContent = repLabel;

      var seconds = this._xf.all ? this._xf.s | 0 : 0;
      if (seconds && !Array.from(this._xfBtn.options).some(function (option) { return Number(option.value) === seconds; })) {
        this._xfBtn.add(new Option(seconds + " seconds", String(seconds)));
      }
      this._xfBtn.value = String(seconds);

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
      var t = this._cur();
      var mc = MC();
      var st = mc && mc.getState ? mc.getState() : null;
      var active = mc && mc.isActiveFor && mc.isActiveFor(this);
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
      if (t) {
        this._setNow(t.title || t.id || "Track", "");
        var subParts = [];
        if (t.artist) subParts.push(t.artist);
        if (t.album) subParts.push(t.album);
        var nx = this._peekNext();
        if (nx >= 0 && this._queue[nx]) subParts.push("Next: " + (this._queue[nx].title || ""));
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
      this._paintControls();
    }

    _crossfadeSeconds() {
      if (this._xf.all) return this._xf.s | 0;
      var t = this._cur();
      return t ? t.crossfade_s | 0 : 0;
    }

    _tick() {
      var mc = MC();
      if (!mc || !mc.isActiveFor(this)) return;
      var el = mc.getElement && mc.getElement();
      if (!el) return;
      if (isFinite(el.duration) && el.duration > 0) {
        this._seek.disabled = false;
        if (!this._seeking) {
          this._seek.value = String(Math.round((el.currentTime / el.duration) * 1000));
        }
        this._time.textContent = fmtTime(el.currentTime) + " / −" + fmtTime(Math.max(0, el.duration - el.currentTime));
      } else {
        this._seek.disabled = true;
        this._time.textContent = el.paused ? "" : "LIVE";
      }
      if (this._busy || this._queue.length < 2 || el.paused || !coreIsReady()) return;
      var secs = this._crossfadeSeconds();
      var durMs = isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : 0;
      var posMs = isFinite(el.currentTime) ? Math.max(0, Math.round(el.currentTime * 1000)) : 0;
      if (durMs > 0 && core("crossfade.preload_due", { fade_ms: secs * 1000, duration_ms: durMs, pos_ms: posMs }) && typeof mc.preload === "function") {
        var nx = this._queue[this._peekNext()];
        if (nx && nx.url && !this._isCachedHint(nx.url)) mc.preload(nx.url, { crossOrigin: corsFor(nx.url) });
      }
      if (!secs || durMs === 0) return;
      var fadeMs = core("crossfade.length", { playlist_s: secs, duration_ms: durMs, queue_len: this._queue.length });
      var ms = core("crossfade.due", { fade_ms: fadeMs, duration_ms: durMs, pos_ms: posMs });
      var key = this._index + "|" + el.currentSrc;
      if (!ms || this._xfKey === key) return;
      this._xfKey = key;
      this._next({ crossfadeMs: ms });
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
      if (this._repeat === "one") return this._index;
      var order = this._shuffleOrder();
      if (!order) {
        if (this._repeat === "off" && this._index + 1 >= n) return -1;
        return (this._index + 1) % n;
      }
      var pos = (this._shuf.pos | 0) + 1;
      return pos < order.length ? order[pos] : -1;
    }

    _next(playOpts) {
      if (!this._queue.length) return;
      if (playOpts && playOpts.fromEnd && this._repeat === "one") {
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

    _playIndex(i, playOpts) {
      var self = this;
      if (!this._queue.length) return;
      this._index = Math.max(0, Math.min(i | 0, this._queue.length - 1));
      this._persist();
      var t = this._cur();
      if (!t) return;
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
      var fadeMs = (playOpts && playOpts.crossfadeMs) || 0;
      this._playableUrl(t)
        .then(function (src) {
          if (seq !== self._playSeq) {
            if (src.blob) URL.revokeObjectURL(src.url);
            return { superseded: true };
          }
          self._dropBlob(fadeMs + 2000);
          if (src.blob) self._blobUrl = src.url;
          function start(cors) {
            return mc.play(src.url, {
              owner: self,
              kind: "audio",
              role: "lobby",
              volume: self._vol,
              crossOrigin: cors,
              crossfadeMs: playOpts && playOpts.crossfadeMs,
              onended: function () {
                self._next({ fromEnd: true });
              },
            });
          }
          var cors = src.blob ? "anonymous" : corsFor(src.url);
          return start(cors).then(function (res) {
            var failed = res && !res.ok && !res.needsPlay && !res.superseded && res.error !== "play_timeout";
            if (!failed || !cors || src.blob || seq !== self._playSeq) return res;
            noCors[src.url] = true;
            return start("");
          });
        })
        .then(function (res) {
          self._busy = false;
          if (res && (res.ok || res.needsPlay || res.superseded)) {
            self._sync();
            if (res.ok && root.ClevertreeMusicChannel) root.ClevertreeMusicChannel.trackStarted(t);
            return;
          }
          self._setNow((res && res.error) || "Playback failed", "error");
        })
        .catch(function (err) {
          self._busy = false;
          self._setNow((err && err.message) || "Playback failed", "error");
        });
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
      var load = /\.pls(\?|#|$)/i.test(src)
        ? flattenM3u(src, this).then(function (tracks) {
            return tracks.slice(0, 1).map(function (t) { return streamTrack(t.url, title || t.title, self); });
          })
        : /\.m3u8?(\?|#|$)/i.test(src)
          ? flattenM3u(src, this)
          : Promise.resolve([streamTrack(src, title, this)]);
      return load.then(function (tracks) {
        if (!tracks.length) {
          self._setNow("Couldn't load " + (title || src), "error");
          throw new Error("empty playlist");
        }
        self._queue = tracks;
        self._index = 0;
        self._queueReplaced();
        self._persist();
        if (self._sheet && self._sheet.setQueue) self._sheet.setQueue(self._queue, 0);
        self._playIndex(0);
        return tracks.length;
      });
    }

    _expand() {
      var self = this;
      var layout = this.getAttribute("layout");
      var mode = layout === "player" ? "embed" : String(this.getAttribute("open") || "popup").toLowerCase();
      if (mode !== "embed") mode = "popup";
      libraryReady(this.getAttribute("library-src"))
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
            queue: self._queue,
            index: self._index,
            catalogUrl: self.getAttribute("catalog") || DEFAULT_CATALOG,
            savedPlaylists: readJson(PLAYLISTS_KEY, []),
            pins: readJson(PINS_KEY, []),
            thumbs: self._ratings,
            hideDisliked: !!readJson(HIDE_DISLIKED_KEY, false),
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
            onPlayVideo: function (req) { return self._playVideo(req); },
          });
          self._paintControls();
          if (mode === "popup") {
            self._dialog.textContent = "";
            self._dialog.appendChild(host);
            if (typeof self._dialog.showModal === "function") self._dialog.showModal();
            else self._dialog.setAttribute("open", "");
            self._dialog.addEventListener("close", function () { self._closeSheet(true); }, { once: true });
          }
        })
        .catch(function (err) {
          console.warn("[ct-music] expand", err);
          self._setNow("Couldn't open library", "error");
        });
    }

    _playVideo(req) {
      if (!req || !req.url || !this._videoStage || !this._video) return;
      var mc = MC();
      if (mc && mc.stop) {
        try { mc.stop(); } catch (e) {}
      }
      this._videoTitle.textContent = req.title || req.url;
      this._video.src = req.url;
      this._videoStage.hidden = false;
      this._setNow(req.title || "Playing video", "");
      var p = this._video.play();
      if (p && typeof p.catch === "function") p.catch(function () {});
    }

    _closeVideo() {
      if (!this._videoStage || !this._video) return;
      try {
        this._video.pause();
        this._video.removeAttribute("src");
        this._video.load();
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
