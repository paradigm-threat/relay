/* Game-music dumps and archives: expand to a playlist and play chip formats.
 * Desktop playback stays on the native engine. The browser decodes with ct_vgm WASM. */
(function (root) {
  "use strict";

  var CHIP = /\.(spc|nsf|nsfe|gbs|vgm|vgz|gym|hes|kss|sap|ay|sid)(?:$|[?#])/i;
  var ARCHIVE = /\.(rsn|zip|7z|rar)(?:$|[?#])/i;
  var ACCEPT = ".spc,.nsf,.nsfe,.gbs,.vgm,.vgz,.gym,.hes,.kss,.sap,.ay,.sid,.rsn,.zip,.7z,.rar,.m3u,.m3u8,audio/*";
  var HELPER = "http://127.0.0.1:5042";
  var wasm = null;
  var wasmBytes = null;
  var loading = null;
  var CHIP_RATE_KEY = "ct-music.chipSampleRate";

  function chipSampleRate() {
    var stored = 44100;
    try { stored = Number(root.localStorage && localStorage.getItem(CHIP_RATE_KEY)); } catch (e) {}
    return stored === 32000 || stored === 48000 || stored === 44100 ? stored : 44100;
  }

  function helperBase() {
    return (root.CLEVOS_SOULSEEK_HELPER || HELPER).replace(/\/$/, "");
  }

  function isChipUrl(url) {
    return CHIP.test(String(url || ""));
  }

  function isArchiveUrl(url) {
    return ARCHIVE.test(String(url || ""));
  }

  function isPlaylistUrl(url) {
    return /\.m3u8?(?:$|[?#])/i.test(String(url || ""));
  }

  function hasTrackFragment(url) {
    return /[#&]track=\d+/.test(String(url || ""));
  }

  function resolveAgainst(base, line) {
    try { return new URL(line, base).href; } catch (e) { return line; }
  }

  function bareUrl(url) {
    return String(url || "").split("#")[0];
  }

  function proxiedUrl(url) {
    var bare = bareUrl(url);
    try {
      var parsed = new URL(bare, root.location && root.location.href);
      var helper = new URL(helperBase());
      if (parsed.origin === helper.origin) return bare;
      if (/^https?:$/i.test(parsed.protocol) && root.location && parsed.origin !== root.location.origin) {
        return helperBase() + "/mirror?url=" + encodeURIComponent(bare);
      }
    } catch (e) {}
    return bare;
  }

  function archiveIndex(url) {
    var n = trackIndex(url);
    return n > 0 ? n - 1 : 0;
  }

  function fetchOk(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error("Could not read game music");
      return res;
    });
  }

  function fetchWithMirror(url) {
    var proxied = proxiedUrl(url);
    return fetchOk(proxied).catch(function () {
      var bare = bareUrl(url);
      if (proxied === bare) throw new Error("Could not read game music");
      return fetchOk(bare);
    });
  }

  var byteCache = {};
  var expandCache = {};

  function fetchBytes(url) {
    var key = bareUrl(url);
    if (!byteCache[key]) {
      byteCache[key] = fetchWithMirror(url).then(function (res) { return res.arrayBuffer(); }).catch(function (err) {
        delete byteCache[key];
        throw err;
      });
    }
    return byteCache[key].then(function (buf) { return buf.slice(0); });
  }

  function playChipBytes(buf, track, opts) {
    return createDecoder().then(function (mod) {
      return new ChipPlayback(mod, new Uint8Array(buf), track, opts);
    });
  }

  function prefetchChip(url) {
    if (!url) return Promise.resolve(false);
    if (isArchiveUrl(url)) return expandArchiveUrl(url).then(function () { return true; }, function () { return false; });
    if (isChipUrl(url)) return fetchBytes(url).then(function () { return true; }, function () { return false; });
    return Promise.resolve(false);
  }

  function wasmUrl() {
    var scripts = document.getElementsByTagName("script");
    for (var i = 0; i < scripts.length; i++) {
      if (/music-vgm\.js(?:$|\?)/.test(scripts[i].src)) {
        return scripts[i].src.replace(/music-vgm\.js.*$/, "wasm/ct_vgm.wasm");
      }
    }
    return "/assets/components/music/wasm/ct_vgm.wasm";
  }

  function wasiImports(getMod) {
    var fds = {
      fd_write: function () { return 0; },
      fd_close: function () { return 0; },
      fd_seek: function () { return 0; },
      fd_read: function () { return 0; },
      fd_fdstat_get: function () { return 0; },
      fd_prestat_get: function () { return 8; },
      fd_prestat_dir_name: function () { return 8; },
      environ_sizes_get: function (countPtr, sizePtr) {
        var mod = getMod();
        var mem = mod && mod.memory;
        if (!mem) return 0;
        new DataView(mem.buffer).setUint32(countPtr, 0, true);
        new DataView(mem.buffer).setUint32(sizePtr, 0, true);
        return 0;
      },
      environ_get: function () { return 0; },
      clock_time_get: function () { return 0; },
      random_get: function (ptr, len) {
        var mod = getMod();
        var mem = mod && mod.memory;
        if (!mem) return 0;
        var bytes = new Uint8Array(mem.buffer, ptr, len);
        if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(bytes);
        return 0;
      },
      proc_exit: function () {},
      args_sizes_get: function (argc, argv) {
        var mod = getMod();
        var mem = mod && mod.memory;
        if (!mem) return 0;
        new DataView(mem.buffer).setUint32(argc, 0, true);
        new DataView(mem.buffer).setUint32(argv, 0, true);
        return 0;
      },
      args_get: function () { return 0; },
    };
    return { wasi_snapshot_preview1: fds };
  }

  function loadWasmBytes() {
    if (wasmBytes) return Promise.resolve(wasmBytes);
    if (!loading) {
      loading = fetch(wasmUrl()).then(function (res) {
        if (!res.ok) throw new Error("Game music decoder is missing");
        return res.arrayBuffer();
      }).then(function (buf) {
        wasmBytes = buf;
        return wasmBytes;
      });
      loading.catch(function () { loading = null; });
    }
    return loading;
  }

  function createDecoder() {
    var holder = { mod: null };
    return loadWasmBytes().then(function (buf) {
      return WebAssembly.instantiate(buf, wasiImports(function () { return holder.mod; }));
    }).then(function (inst) {
      holder.mod = inst.instance.exports;
      if (typeof holder.mod._initialize === "function") holder.mod._initialize();
      wasm = holder.mod;
      return holder.mod;
    });
  }

  function loadWasm() {
    return createDecoder();
  }

  function trackIndex(url) {
    var m = /[#&]track=(\d+)/.exec(String(url || ""));
    return m ? Number(m[1]) : 0;
  }

  function helperFileUrl(rec) {
    var ext = String((rec && rec.ext) || "").toLowerCase();
    if (!/^\.(spc|nsf|nsfe|gbs|vgm|vgz|gym|hes|kss|sap|ay|sid)$/.test(ext)) ext = ".spc";
    return helperBase() + "/file/" + encodeURIComponent(rec.id) + "/audio" + ext;
  }

  function expandHelperFile(file) {
    return file.arrayBuffer().then(function (buf) {
      return fetch(helperBase() + "/expand?name=" + encodeURIComponent(file.name || "import.spc"), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      }).then(function (res) {
        return res.json().then(function (body) {
          if (!res.ok) throw new Error((body && body.error) || "Could not open that game music file");
          return (body.tracks || []).map(function (track) {
            var url = String(track.url || "");
            if (url.charAt(0) === "/") url = helperBase() + url;
            return Object.assign({}, track, { id: track.id || url, url: url, availability: "local-only" });
          });
        });
      });
    });
  }

  function filePathFromUrl(url) {
    try {
      var parsed = new URL(String(url || ""), root.location && root.location.href);
      if (parsed.protocol !== "file:") return "";
      return decodeURIComponent(parsed.pathname);
    } catch (e) {
      return "";
    }
  }

  function expandNativePath(path) {
    return root.__TAURI__.core.invoke("ct_vgm_expand", { paths: [path] });
  }

  function expandArchiveUrl(url) {
    var path = filePathFromUrl(url);
    if (path && root.__TAURI__ && root.__TAURI__.core) return expandNativePath(path);
    var key = bareUrl(url);
    if (!expandCache[key]) {
      var name = "pack." + ((String(url).match(/\.(rsn|zip|7z|rar)/i) || [])[1] || "rsn");
      expandCache[key] = fetchBytes(url).then(function (buf) {
        return expandHelperFile(new File([buf], name));
      }).catch(function (err) {
        delete expandCache[key];
        throw err;
      });
    }
    return expandCache[key].then(function (tracks) {
      return (tracks || []).map(function (track) { return Object.assign({}, track); });
    });
  }

  function expandChipUrl(url, title) {
    var name = (String(url).split("/").pop() || "track.spc").split("?")[0];
    return fetchBytes(url).then(function (buf) {
      return expandHelperFile(new File([buf], name));
    }).then(function (tracks) {
      if (tracks.length === 1 && title) tracks[0].title = tracks[0].title || title;
      return tracks;
    });
  }

  function expandPlaylistText(text, base) {
    var lines = String(text || "").split(/\r?\n/);
    var jobs = [];
    lines.forEach(function (line) {
      line = line.trim();
      if (!line || line.charAt(0) === "#") return;
      var url = resolveAgainst(base, line);
      if (isChipUrl(url)) jobs.push(expandChipUrl(url));
      else jobs.push(Promise.resolve([{ id: url, title: decodeURIComponent((line.split("/").pop() || url).split("?")[0]), url: url }]));
    });
    return jobs.reduce(function (chain, job) {
      return chain.then(function (tracks) {
        return job.then(function (rows) { return tracks.concat(rows); });
      });
    }, Promise.resolve([]));
  }

  function expandTracks(tracks) {
    var jobs = (tracks || []).map(function (track) {
      var url = track && (track.url || track.id) || "";
      if (isArchiveUrl(url) && !hasTrackFragment(url)) return expandArchiveUrl(url);
      if (isPlaylistUrl(url)) {
        var playlistPath = filePathFromUrl(url);
        if (playlistPath && root.__TAURI__ && root.__TAURI__.core) return expandNativePath(playlistPath);
        return fetchWithMirror(url).then(function (res) { return res.text(); })
          .then(function (text) { return expandPlaylistText(text, url); });
      }
      return Promise.resolve([track]);
    });
    return jobs.reduce(function (chain, job) {
      return chain.then(function (out) {
        return job.then(function (rows) { return out.concat(rows); });
      });
    }, Promise.resolve([]));
  }

  function expandQueueInPlace(player) {
    if (!player || player._vgmExpanding) return Promise.resolve();
    var queue = player._queue || [];
    if (!queue.some(function (track) {
      var url = track && track.url;
      return track && ((isArchiveUrl(url) && !hasTrackFragment(url)) || isPlaylistUrl(url));
    })) {
      return Promise.resolve();
    }
    player._vgmExpanding = true;
    var signature = queue.map(function (track) { return (track && (track.url || track.id)) || ""; }).join("\n");
    return expandTracks(queue).then(function (tracks) {
      player._vgmExpanding = false;
      var current = (player._queue || []).map(function (track) { return (track && (track.url || track.id)) || ""; }).join("\n");
      if (current !== signature || !tracks.length) return;
      playQueue(player, tracks);
    }).catch(function (err) {
      player._vgmExpanding = false;
      throw err;
    });
  }

  function playQueue(player, tracks) {
    if (!player || !tracks || !tracks.length) return;
    if (typeof player._replaceSourceQueue === "function") player._replaceSourceQueue(tracks);
    else {
      player._queue = tracks;
      player._index = 0;
    }
    if (typeof player._playIndex === "function") player._playIndex(0);
  }

  function bindPlayer(player) {
    if (!player) return;
    if (!player._vgmBound) {
      player._vgmBound = true;
      var input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.accept = ACCEPT;
      input.hidden = true;
      input.setAttribute("data-role", "vgm-open");
      player.appendChild(input);
      input.onchange = function () {
        var files = Array.prototype.slice.call(input.files || []);
        input.value = "";
        openFiles(player, files);
      };
      player._openVgm = function () { input.click(); };
    }

    var more = player.querySelector('[data-ct="more-pop"]');
    if (more && !more.querySelector('[data-ct="open-vgm"]')) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "ct-music-more-row";
      button.setAttribute("data-ct", "open-vgm");
      button.textContent = "Open game music";
      button.onclick = function () {
        if (player._closeMore) player._closeMore();
        player._openVgm();
      };
      var saved = more.querySelector('[data-ct="open-saved"]');
      if (saved) saved.after(button);
      else more.appendChild(button);
    }

  }

  function archiveQueueTrack(url, title) {
    return { id: url, title: title || url, artist: "", album: "", url: url, availability: "local-only" };
  }

  function rememberArchive(file) {
    return file.arrayBuffer().then(function (buf) {
      return fetch(helperBase() + "/import?name=" + encodeURIComponent(file.name || "pack.rsn"), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      }).then(function (res) {
        return res.json().then(function (body) {
          if (!res.ok) throw new Error((body && body.error) || "Could not keep that game music archive");
          var ext = String(body.ext || "").toLowerCase();
          if (!/^\.(rsn|zip|7z|rar)$/.test(ext)) ext = ".rsn";
          var url = helperBase() + "/file/" + encodeURIComponent(body.id) + "/audio" + ext;
          return [archiveQueueTrack(url, file.name || body.title || "Game music")];
        });
      });
    });
  }

  function openFiles(player, files) {
    var native = root.__TAURI__ && root.__TAURI__.core && root.ClevertreeMusicNative;
    if (native && files.length && files[0].path) {
      var tracks = files.map(function (file) {
        var path = String(file.path || "");
        var url = "file://" + path.split("/").map(encodeURIComponent).join("/");
        if (isArchiveUrl(file.name) || isArchiveUrl(path)) return archiveQueueTrack(url, file.name || path.split("/").pop());
        return null;
      });
      if (tracks.every(Boolean)) {
        playQueue(player, tracks);
        return Promise.resolve(tracks);
      }
      return root.__TAURI__.core.invoke("ct_vgm_queue", { paths: files.map(function (f) { return f.path; }) })
        .then(function (queued) { playQueue(player, queued); });
    }
    var jobs = files.map(function (file) {
      if (isPlaylistUrl(file.name)) {
        return file.text().then(function (text) {
          return expandPlaylistText(text, root.location && root.location.href);
        });
      }
      if (isArchiveUrl(file.name)) return rememberArchive(file);
      return expandHelperFile(file);
    });
    return Promise.all(jobs).then(function (groups) {
      var tracks = [];
      groups.forEach(function (group) { tracks = tracks.concat(group); });
      playQueue(player, tracks);
      return tracks;
    });
  }

  function installNativeOpen() {
    var T = root.__TAURI__;
    if (!T || !T.core || !T.event) return;
    root.ClevertreeMusicVgmPick = function () {
      return T.core.invoke("ct_vgm_pick").then(function (tracks) {
        var player = document.querySelector("ct-music");
        playQueue(player, Array.isArray(tracks) ? tracks : (tracks && tracks.tracks) || []);
        return tracks;
      });
    };
    T.event.listen("music://vgm-playlist", function (event) {
      var payload = event.payload || {};
      var player = document.querySelector("ct-music");
      if (payload.error) {
        if (player && player._setNow) player._setNow(payload.error, "error");
        return;
      }
      playQueue(player, payload.tracks || []);
    });
  }

  function wrapController() {
    var mc = root.ClevertreeMediaController;
    if (!mc || mc.native || mc._vgmWrapped) return;
    mc._vgmWrapped = true;
    var innerPlay = mc.play.bind(mc);
    var innerPause = mc.pause && mc.pause.bind(mc);
    var innerResume = mc.resume && mc.resume.bind(mc);
    var innerSeek = mc.seek && mc.seek.bind(mc);
    var innerGetElement = mc.getElement && mc.getElement.bind(mc);
    var innerGetPosition = mc.getPositionMs && mc.getPositionMs.bind(mc);
    var innerGetState = mc.getState && mc.getState.bind(mc);
    var innerIsActiveFor = mc.isActiveFor && mc.isActiveFor.bind(mc);
    var innerSetVolume = mc.setVolume && mc.setVolume.bind(mc);
    var innerGetVolume = mc.getVolume && mc.getVolume.bind(mc);
    var active = null;
    var fading = null;
    var fadeTimer = 0;
    var chipUrl = "";
    var chipOwner = null;
    var chipVolume = 1;

    function stopFading() {
      if (fadeTimer) {
        clearTimeout(fadeTimer);
        fadeTimer = 0;
      }
      if (!fading) return;
      fading.stop();
      fading = null;
    }

    function stopChip() {
      stopFading();
      if (!active) return;
      active.stop();
      active = null;
    }

    function beginChipFade(ms) {
      if (!active || !(ms > 0) || active.paused || active.stopped) return false;
      stopFading();
      fading = active;
      active = null;
      fading.opts.onended = null;
      fading.fadeTo(0, ms);
      fadeTimer = setTimeout(function () {
        fadeTimer = 0;
        if (fading) {
          fading.stop();
          fading = null;
        }
      }, ms + 40);
      return true;
    }

    mc.play = function (url, opts) {
      if (!isChipUrl(url) && !isArchiveUrl(url)) {
        stopChip();
        chipUrl = "";
        chipOwner = null;
        return innerPlay(url, opts);
      }
      opts = opts || {};
      if (opts.volume != null) chipVolume = Math.max(0, Math.min(1, Number(opts.volume) || 0));
      var fadeMs = opts.crossfadeMs | 0;
      var owner = opts.owner || null;
      if (isArchiveUrl(url) && hasTrackFragment(url)) {
        return expandArchiveUrl(url).then(function (tracks) {
          var track = tracks[archiveIndex(url)] || tracks[0];
          if (!track || !track.url) throw new Error("Could not open that game music archive");
          return mc.play(track.url, opts);
        });
      }
      if (isArchiveUrl(url)) {
        var current = owner && typeof owner._cur === "function" ? owner._cur() : null;
        if (owner && typeof owner._playIndex === "function" && owner._isGameArchive && owner._isGameArchive(current)) {
          return Promise.resolve(owner._playIndex(owner._index || 0)).then(function () { return { ok: true }; });
        }
        return expandArchiveUrl(url).then(function (tracks) {
          var player = document.querySelector("ct-music");
          if (player) playQueue(player, tracks);
          if (!tracks[0] || !tracks[0].url) throw new Error("Could not open that game music archive");
          return mc.play(tracks[0].url, opts);
        });
      }
      return fetchBytes(url).then(function (buf) {
        return playChipBytes(buf, trackIndex(url), opts);
      }).then(function (player) {
        var fadingOut = beginChipFade(fadeMs);
        if (!fadingOut) {
          stopChip();
          if (typeof mc.stop === "function") mc.stop();
        }
        chipUrl = String(url || "");
        chipOwner = owner;
        active = player;
        player.setLevel(fadeMs > 0 && fadingOut ? 0 : chipVolume);
        return player.start().then(function (res) {
          if (fadeMs > 0 && fadingOut) player.fadeTo(chipVolume, fadeMs);
          return res;
        });
      });
    };

    if (innerGetElement) {
      mc.getElement = function () {
        if (active && active.shim) return active.shim;
        return innerGetElement();
      };
    }
    if (innerGetPosition) {
      mc.getPositionMs = function () {
        if (active && active.shim) return Math.round((active.shim.currentTime || 0) * 1000);
        return innerGetPosition();
      };
    }
    if (innerGetState) {
      mc.getState = function () {
        var state = innerGetState() || {};
        if (!active) return state;
        return Object.assign({}, state, {
          active: true,
          playing: !active.stopped && !active.paused,
          kind: "audio",
          owner: chipOwner,
          url: chipUrl,
          durationMs: Math.round((active.duration || 0) * 1000),
          positionMs: active.shim ? Math.round((active.shim.currentTime || 0) * 1000) : 0,
        });
      };
    }
    if (innerSeek) {
      mc.seek = function (ms) {
        if (active) {
          active.seek((Number(ms) || 0) / 1000);
          return;
        }
        return innerSeek(ms);
      };
    }
    if (innerIsActiveFor) {
      mc.isActiveFor = function (owner, url) {
        if (active) {
          if (owner && chipOwner && owner !== chipOwner) return false;
          if (url && chipUrl && url !== chipUrl) return false;
          return true;
        }
        return innerIsActiveFor(owner, url);
      };
    }

    var innerStop = mc.stop && mc.stop.bind(mc);
    if (innerStop) {
      mc.stop = function () {
        stopChip();
        chipUrl = "";
        chipOwner = null;
        return innerStop();
      };
    }
    if (innerSetVolume) {
      mc.setVolume = function (level) {
        chipVolume = Math.max(0, Math.min(1, Number(level) || 0));
        if (active) active.setLevel(chipVolume);
        if (!active) return innerSetVolume(level);
        return chipVolume;
      };
    }
    if (innerGetVolume) {
      mc.getVolume = function () {
        if (active) return chipVolume;
        return innerGetVolume();
      };
    }
    mc._vgmDebug = function () {
      return {
        active: active && active.shim ? {
          pos: active.shim.currentTime,
          gain: active.gain ? active.gain.gain.value : active.level,
          paused: active.paused,
        } : null,
        fading: fading && fading.shim ? {
          pos: fading.shim.currentTime,
          gain: fading.gain ? fading.gain.gain.value : fading.level,
        } : null,
      };
    };
    var innerPreload = mc.preload && mc.preload.bind(mc);
    if (innerPreload) {
      mc.preload = function (url, opts) {
        if (isChipUrl(url) || isArchiveUrl(url)) {
          prefetchChip(url);
          return true;
        }
        return innerPreload(url, opts);
      };
    }
    if (innerPause) {
      mc.pause = function () {
        if (active || fading) {
          if (active) active.pause();
          if (fading) fading.pause();
          return;
        }
        return innerPause();
      };
    }
    if (innerResume) {
      mc.resume = function () {
        if (active) return active.resume();
        return innerResume();
      };
    }
  }

  function ChipPlayback(mod, bytes, track, opts) {
    this.mod = mod;
    this.bytes = bytes;
    this.track = track;
    this.opts = opts;
    this.ctx = null;
    this.node = null;
    this.stopped = false;
    this.paused = false;
    this.startedAt = 0;
    this.offset = 0;
    this.duration = 0;
    this.srcRate = 44100;
    this.srcCursor = 0;
    this.srcLeft = [];
    this.srcRight = [];
    this.srcEnded = false;
    this.level = 1;
    this.gain = null;
    this.fadeToken = 0;
  }

  ChipPlayback.prototype.pull = function (frames) {
    var played = this.mod.vgm_play(frames);
    var pcmPtr = this.mod.vgm_pcm_ptr();
    var pcm = pcmPtr ? new Float32Array(this.mod.memory.buffer, pcmPtr, played * 2) : null;
    for (var i = 0; i < played; i++) {
      this.srcLeft.push(pcm ? pcm[i * 2] : 0);
      this.srcRight.push(pcm ? pcm[i * 2 + 1] : 0);
    }
    if (played < frames) this.srcEnded = true;
    return played;
  };

  ChipPlayback.prototype.start = function () {
    var self = this;
    var mem = this.mod.memory;
    var rate = chipSampleRate();
    if (this.mod.vgm_set_sample_rate) this.mod.vgm_set_sample_rate(rate);
    var ptr = this.mod.vgm_alloc(this.bytes.length);
    new Uint8Array(mem.buffer, ptr, this.bytes.length).set(this.bytes);
    if (!this.mod.vgm_open(ptr, this.bytes.length, this.track)) {
      this.mod.vgm_dealloc(ptr, this.bytes.length);
      return Promise.reject(new Error("Could not decode game music"));
    }
    this.alloc = ptr;
    this.duration = this.mod.vgm_duration_ms() / 1000;
    this.srcRate = this.mod.vgm_sample_rate ? this.mod.vgm_sample_rate() : rate;
    var Ctx = root.AudioContext || root.webkitAudioContext;
    try {
      this.ctx = new Ctx({ sampleRate: this.srcRate });
    } catch (e) {
      this.ctx = new Ctx();
    }
    this.node = this.ctx.createScriptProcessor(2048, 0, 2);
    this.node.onaudioprocess = function (event) {
      var left = event.outputBuffer.getChannelData(0);
      var right = event.outputBuffer.getChannelData(1);
      if (self.stopped || self.paused) {
        left.fill(0);
        right.fill(0);
        return;
      }
      var outRate = self.ctx.sampleRate || self.srcRate;
      if (outRate === self.srcRate) {
        var frames = self.mod.vgm_play(left.length);
        var pcmPtr = self.mod.vgm_pcm_ptr();
        var pcm = pcmPtr ? new Float32Array(self.mod.memory.buffer, pcmPtr, frames * 2) : null;
        for (var i = 0; i < left.length; i++) {
          left[i] = pcm && frames > i ? pcm[i * 2] : 0;
          right[i] = pcm && frames > i ? pcm[i * 2 + 1] : 0;
        }
        if (frames < left.length) {
          self.stop();
          if (typeof self.opts.onended === "function") self.opts.onended();
        }
        return;
      }
      var step = self.srcRate / outRate;
      var needed = Math.ceil(self.srcCursor + step * left.length) + 2;
      while (self.srcLeft.length < needed && !self.srcEnded) self.pull(1024);
      for (var o = 0; o < left.length; o++) {
        var pos = self.srcCursor;
        var index = Math.floor(pos);
        var frac = pos - index;
        var aL = self.srcLeft[index] || 0;
        var bL = self.srcLeft[index + 1] != null ? self.srcLeft[index + 1] : aL;
        var aR = self.srcRight[index] || 0;
        var bR = self.srcRight[index + 1] != null ? self.srcRight[index + 1] : aR;
        left[o] = aL + (bL - aL) * frac;
        right[o] = aR + (bR - aR) * frac;
        self.srcCursor += step;
      }
      var drop = Math.floor(self.srcCursor);
      if (drop > 0) {
        self.srcLeft.splice(0, drop);
        self.srcRight.splice(0, drop);
        self.srcCursor -= drop;
      }
      if (self.srcEnded && self.srcLeft.length < 2) {
        self.stop();
        if (typeof self.opts.onended === "function") self.opts.onended();
      }
    };
    this.gain = this.ctx.createGain();
    this.gain.gain.value = this.level;
    this.node.connect(this.gain);
    this.gain.connect(this.ctx.destination);
    this.startedAt = this.ctx.currentTime;
    this.shim = {
      get currentTime() { return self.offset + (self.ctx && !self.paused ? self.ctx.currentTime - self.startedAt : 0); },
      set currentTime(value) { self.seek(Number(value) || 0); },
      get duration() { return self.duration; },
      get paused() { return self.stopped || self.paused; },
      get volume() { return self.level; },
      set volume(value) { self.setLevel(value); },
      pause: function () { self.pause(); },
      play: function () { return self.resume(); },
    };
    return this.ctx.resume().then(function () { return { ok: true }; });
  };

  ChipPlayback.prototype.seek = function (seconds) {
    if (!this.mod || !this.mod.vgm_seek) return;
    this.mod.vgm_seek(Math.round(seconds * 1000));
    this.offset = seconds;
    this.srcCursor = 0;
    this.srcLeft = [];
    this.srcRight = [];
    this.srcEnded = false;
    this.startedAt = this.ctx ? this.ctx.currentTime : 0;
  };

  ChipPlayback.prototype.setLevel = function (level) {
    this.level = Math.max(0, Math.min(1, Number(level) || 0));
    if (this.gain) this.gain.gain.value = this.level;
  };

  ChipPlayback.prototype.fadeTo = function (level, ms) {
    var target = Math.max(0, Math.min(1, Number(level) || 0));
    var dur = Math.max(0, Number(ms) || 0) / 1000;
    this.level = target;
    if (!this.gain || !this.ctx) return;
    var now = this.ctx.currentTime;
    var param = this.gain.gain;
    try { param.cancelScheduledValues(now); } catch (e) {}
    param.setValueAtTime(param.value, now);
    if (dur <= 0) param.setValueAtTime(target, now);
    else param.linearRampToValueAtTime(target, now + dur);
  };

  ChipPlayback.prototype.pause = function () {
    if (this.paused || this.stopped) return;
    this.offset = this.shim ? this.shim.currentTime : this.offset;
    this.paused = true;
    if (this.ctx) try { this.ctx.suspend(); } catch (e) {}
  };

  ChipPlayback.prototype.resume = function () {
    var self = this;
    this.paused = false;
    this.startedAt = this.ctx ? this.ctx.currentTime : 0;
    return this.ctx ? this.ctx.resume().then(function () { return { ok: true }; }) : Promise.resolve({ ok: true });
  };

  ChipPlayback.prototype.stop = function () {
    this.stopped = true;
    if (this.node) try { this.node.disconnect(); } catch (e) {}
    if (this.ctx && this.ctx.state !== "closed") try { this.ctx.close(); } catch (e) {}
    if (this.mod && this.mod.vgm_close) this.mod.vgm_close();
    if (this.alloc && this.mod.vgm_dealloc) this.mod.vgm_dealloc(this.alloc, this.bytes.length);
    this.alloc = 0;
  };

  function installDrop() {
    if (root.__TAURI__ || document._vgmDrop) return;
    document._vgmDrop = true;
    document.addEventListener("dragover", function (event) {
      if (event.dataTransfer && Array.prototype.indexOf.call(event.dataTransfer.types || [], "Files") >= 0) {
        event.preventDefault();
      }
    });
    document.addEventListener("drop", function (event) {
      var files = Array.prototype.slice.call((event.dataTransfer && event.dataTransfer.files) || []);
      var picked = files.filter(function (file) {
        return isChipUrl(file.name) || isArchiveUrl(file.name) || isPlaylistUrl(file.name);
      });
      if (!picked.length) return;
      event.preventDefault();
      openFiles(document.querySelector("ct-music"), picked);
    });
  }

  function boot() {
    document.querySelectorAll("ct-music").forEach(bindPlayer);
    wrapController();
    installNativeOpen();
    installDrop();
    var local = document.querySelector('[data-role="local-import"]');
    if (local) local.setAttribute("accept", ACCEPT);
  }

  root.ClevertreeMusicVgm = {
    accept: ACCEPT,
    isChipUrl: isChipUrl,
    isArchiveUrl: isArchiveUrl,
    expandArchiveUrl: expandArchiveUrl,
    prefetch: prefetchChip,
    playbackDebug: function () {
      var mc = root.ClevertreeMediaController;
      return mc && mc._vgmDebug ? mc._vgmDebug() : null;
    },
    openFiles: openFiles,
    helperFileUrl: helperFileUrl,
    bindPlayer: bindPlayer,
    loadWasm: loadWasm,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  setTimeout(boot, 0);
  setTimeout(boot, 500);
})(typeof window !== "undefined" ? window : globalThis);
