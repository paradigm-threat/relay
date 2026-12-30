/* Game-music dumps and archives: expand to a playlist and play chip formats.
 * Desktop playback stays on the native engine. The browser decodes with ct_vgm WASM.
 *
 * Decoding runs in a Web Worker (this same file) a few seconds ahead, and the page queues the
 * decoded chunks on the audio clock. A busy page or CPU then has to stall for that whole reserve
 * before anything is heard. */
(function (root) {
  "use strict";

  var CHUNK_FRAMES = 8192;
  var RESERVE_SECONDS = 4;

  /* One open song. Commands: open, more, seek. Replies: ready, chunk, failed.
   * `epoch` changes on every seek so chunks decoded for the old position can be dropped. */
  function chipDecoder(post) {
    var mod = null;
    var epoch = 0;
    var ended = false;

    function decode(count) {
      while (count-- > 0 && !ended) {
        var frames = mod.vgm_play(CHUNK_FRAMES);
        var ptr = frames > 0 ? mod.vgm_pcm_ptr() : 0;
        var left = new Float32Array(ptr ? frames : 0);
        var right = new Float32Array(left.length);
        var pcm = ptr ? new Float32Array(mod.memory.buffer, ptr, frames * 2) : null;
        for (var i = 0; i < left.length; i++) {
          left[i] = pcm[i * 2];
          right[i] = pcm[i * 2 + 1];
        }
        ended = frames < CHUNK_FRAMES;
        post({ type: "chunk", epoch: epoch, left: left, right: right, ended: ended }, [left.buffer, right.buffer]);
      }
    }

    function open(msg) {
      return WebAssembly.instantiate(msg.module, wasiImports(function () { return mod; })).then(function (instance) {
        mod = instance.exports;
        if (typeof mod._initialize === "function") mod._initialize();
        if (mod.vgm_set_sample_rate) mod.vgm_set_sample_rate(msg.rate);
        var ptr = mod.vgm_alloc(msg.bytes.length);
        new Uint8Array(mod.memory.buffer, ptr, msg.bytes.length).set(msg.bytes);
        if (!mod.vgm_open(ptr, msg.bytes.length, msg.track)) throw new Error("Could not decode game music");
        var rate = mod.vgm_sample_rate ? mod.vgm_sample_rate() : msg.rate;
        post({ type: "ready", duration: mod.vgm_duration_ms() / 1000, rate: rate });
        decode(msg.count);
      }).catch(function (err) {
        post({ type: "failed", error: (err && err.message) || "Could not decode game music" });
      });
    }

    return function (msg) {
      if (msg.type === "open") open(msg);
      else if (msg.type === "more" && msg.epoch === epoch) decode(1);
      else if (msg.type === "seek") {
        epoch = msg.epoch;
        ended = false;
        mod.vgm_seek(Math.round(msg.seconds * 1000));
        decode(msg.count);
      }
    };
  }

  if (typeof document === "undefined") {
    if (typeof root.WorkerGlobalScope === "undefined") {
      root.ClevertreeChipDecoder = chipDecoder;
      return;
    }
    var handle = chipDecoder(function (msg, transfer) { root.postMessage(msg, transfer); });
    root.onmessage = function (event) { handle(event.data); };
    return;
  }

  /* Decode in a worker, or on the page when the browser refuses to start one. */
  function startDecoder(onmessage, song) {
    var worker = null;
    var closed = false;
    var local = null;
    function runLocally() {
      if (worker) worker.terminate();
      worker = null;
      local = chipDecoder(function (msg) {
        setTimeout(function () { if (!closed) onmessage(msg); }, 0);
      });
      local(song);
    }
    try {
      worker = new Worker(scriptUrl());
      worker.onmessage = function (event) { if (!closed) onmessage(event.data); };
      worker.onerror = function (event) {
        if (event.preventDefault) event.preventDefault();
        if (!closed && !local) runLocally();
      };
      worker.postMessage(song);
    } catch (e) {
      runLocally();
    }
    return {
      inWorker: function () { return !!worker; },
      send: function (msg) {
        if (closed) return;
        if (local) local(msg);
        else worker.postMessage(msg);
      },
      close: function () {
        closed = true;
        if (worker) worker.terminate();
        worker = null;
        local = null;
      },
    };
  }

  var CHIP = /\.(spc|nsf|nsfe|gbs|vgm|vgz|gym|hes|kss|sap|ay|sid)(?:$|[?#])/i;
  var ARCHIVE = /\.(rsn|zip|7z|rar)(?:$|[?#])/i;
  var ACCEPT = ".spc,.nsf,.nsfe,.gbs,.vgm,.vgz,.gym,.hes,.kss,.sap,.ay,.sid,.rsn,.zip,.7z,.rar,.m3u,.m3u8,audio/*";
  var HELPER = "http://127.0.0.1:5042";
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

  function openChip(url) {
    return Promise.all([loadWasmModule(), fetchBytes(url)]).then(function (got) {
      return new ChipPlayback(got[0], new Uint8Array(got[1]), trackIndex(url)).prepare();
    });
  }

  /* The next song, opened ahead. Finding a loop point can take seconds, so opening it only at the
   * song change would leave a gap. */
  var ahead = null;

  function dropAhead() {
    var old = ahead;
    ahead = null;
    if (old && old.player) old.player.then(function (player) { if (player) player.stop(); }, function () {});
  }

  function resolveChipUrl(url) {
    if (!isArchiveUrl(url)) return Promise.resolve(url);
    return expandArchiveUrl(url).then(function (tracks) {
      var track = tracks[archiveIndex(url)] || tracks[0];
      return (track && track.url) || "";
    });
  }

  /* The player calls this on every tick with the song that comes next. */
  function prefetchChip(url) {
    if (!url || !(isArchiveUrl(url) || isChipUrl(url))) return Promise.resolve(false);
    var rate = chipSampleRate();
    if (ahead && ahead.asked === url && ahead.rate === rate) return ahead.done;
    dropAhead();
    var entry = { asked: url, rate: rate, url: "", player: null, done: null };
    ahead = entry;
    entry.done = resolveChipUrl(url).then(function (chip) {
      if (ahead !== entry || !isChipUrl(chip)) return false;
      entry.url = chip;
      entry.player = openChip(chip);
      return entry.player.then(function () { return true; });
    }).catch(function () { return false; });
    return entry.done;
  }

  function takeChip(url) {
    var entry = ahead;
    if (!entry || !entry.player || entry.url !== url || entry.rate !== chipSampleRate()) {
      dropAhead();
      return openChip(url);
    }
    ahead = null;
    return entry.player.catch(function () { return openChip(url); });
  }

  function scriptUrl() {
    var scripts = document.getElementsByTagName("script");
    for (var i = 0; i < scripts.length; i++) {
      if (/music-vgm\.js(?:$|\?)/.test(scripts[i].src)) return scripts[i].src;
    }
    return "/assets/components/music/music-vgm.js";
  }

  function wasmUrl() {
    return scriptUrl().replace(/music-vgm\.js.*$/, "wasm/ct_vgm.wasm");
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

  /* Compiled once and shared with every song's worker. */
  function loadWasmModule() {
    if (!loading) {
      loading = fetch(wasmUrl()).then(function (res) {
        if (!res.ok) throw new Error("Game music decoder is missing");
        return res.arrayBuffer();
      }).then(function (buf) { return WebAssembly.compile(buf); });
      loading.catch(function () { loading = null; });
    }
    return loading;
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
    var playToken = 0;
    var opening = 0;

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
      fading.onended = null;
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
      var token = ++playToken;
      if (!isChipUrl(url) && !isArchiveUrl(url)) {
        dropAhead();
        if (!beginChipFade(((opts && opts.crossfadeMs) || 0) | 0)) stopChip();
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
          if (token !== playToken) return { ok: false, superseded: true };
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
          if (token !== playToken) return { ok: false, superseded: true };
          var player = document.querySelector("ct-music");
          if (player) playQueue(player, tracks);
          if (!tracks[0] || !tracks[0].url) throw new Error("Could not open that game music archive");
          return mc.play(tracks[0].url, opts);
        });
      }
      opening = token;
      return takeChip(url).then(function (player) {
        // A newer play or a stop arrived while this song was opening.
        if (token !== playToken) {
          player.stop();
          return { ok: false, superseded: true };
        }
        var fadingOut = beginChipFade(fadeMs);
        if (!fadingOut) {
          stopChip();
          if (typeof mc.stop === "function") mc.stop();
        }
        chipUrl = String(url || "");
        chipOwner = owner;
        active = player;
        player.onended = function () {
          // The next song is already opening, so this ending must not advance the queue again.
          if (opening !== playToken && typeof opts.onended === "function") opts.onended();
        };
        player.setLevel(fadeMs > 0 && fadingOut ? 0 : chipVolume);
        return player.start().then(function (res) {
          if (fadeMs > 0 && fadingOut) player.fadeTo(chipVolume, fadeMs);
          return res;
        });
      }).finally(function () {
        if (opening === token) opening = 0;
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
        playToken++;
        dropAhead();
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
          underruns: active.underruns,
          reserve: active.reserve(),
          worker: active.decoder.inWorker(),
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

  function ChipPlayback(module, bytes, track) {
    this.module = module;
    this.bytes = bytes;
    this.track = track;
    this.onended = null;
    this.decoder = null;
    this.ctx = null;
    this.stopped = false;
    this.paused = false;
    this.duration = 0;
    this.srcRate = 44100;
    this.level = 1;
    this.gain = null;
    this.epoch = 0;
    this.pending = [];
    this.queued = [];
    this.nextFrame = 0;
    this.songTime = 0;
    this.lastTime = 0;
    this.underruns = 0;
  }

  ChipPlayback.prototype.chunkCount = function (rate) {
    return Math.ceil(RESERVE_SECONDS * rate / CHUNK_FRAMES);
  };

  /* Open the song and wait for its first audio, so the outgoing song plays on until then. */
  ChipPlayback.prototype.prepare = function () {
    var self = this;
    var rate = chipSampleRate();
    return new Promise(function (resolve, reject) {
      self.decoder = startDecoder(function (msg) {
        if (msg.type === "failed") {
          self.stop();
          reject(new Error(msg.error));
        } else if (msg.type === "ready") {
          self.duration = msg.duration;
          self.srcRate = msg.rate;
        } else if (msg.type === "chunk" && msg.epoch === self.epoch) {
          self.pending.push(msg);
          if (self.ctx) self.schedule();
          resolve(self);
        }
      }, { type: "open", module: self.module, bytes: self.bytes, track: self.track, rate: rate, count: self.chunkCount(rate) });
    });
  };

  ChipPlayback.prototype.start = function () {
    var self = this;
    var Ctx = root.AudioContext || root.webkitAudioContext;
    try {
      this.ctx = new Ctx({ sampleRate: this.srcRate, latencyHint: "playback" });
    } catch (e) {
      this.ctx = new Ctx();
    }
    this.gain = this.ctx.createGain();
    this.gain.gain.value = this.level;
    // Chip audio has its own context, so it carries its own analyser for the visualizer.
    var analyser = this.ctx.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.78;
    this.gain.connect(analyser);
    analyser.connect(this.ctx.destination);
    this.shim = {
      spectrumNode: { analyser: analyser, bins: new Uint8Array(analyser.frequencyBinCount) },
      get currentTime() { return self.position(); },
      set currentTime(value) { self.seek(Number(value) || 0); },
      get duration() { return self.duration; },
      get paused() { return self.stopped || self.paused; },
      get volume() { return self.level; },
      set volume(value) { self.setLevel(value); },
      pause: function () { self.pause(); },
      play: function () { return self.resume(); },
    };
    this.schedule();
    return this.ctx.resume().then(function () { return { ok: true }; });
  };

  /* Queue decoded chunks back to back, on whole frames so the joins are seamless. */
  ChipPlayback.prototype.schedule = function () {
    var self = this;
    var ctx = this.ctx;
    while (this.pending.length && !this.stopped) {
      var msg = this.pending.shift();
      var frames = msg.left.length;
      var rate = ctx.sampleRate;
      if (this.nextFrame < ctx.currentTime * rate) {
        if (this.nextFrame) this.underruns++;
        this.nextFrame = Math.ceil((ctx.currentTime + 0.02) * rate);
      }
      // The final chunk can be empty; one silent frame still delivers its `onended`.
      var buffer = ctx.createBuffer(2, Math.max(1, frames), this.srcRate);
      if (frames) {
        buffer.copyToChannel(msg.left, 0);
        buffer.copyToChannel(msg.right, 1);
      }
      var node = ctx.createBufferSource();
      var item = { node: node, start: this.nextFrame / rate, songTime: this.songTime, seconds: frames / this.srcRate, last: msg.ended };
      node.buffer = buffer;
      node.connect(this.gain);
      node.onended = this.chunkEnded.bind(this, item);
      node.start(item.start);
      this.queued.push(item);
      this.nextFrame += Math.round(buffer.duration * rate);
      this.songTime += item.seconds;
    }
  };

  ChipPlayback.prototype.chunkEnded = function (item) {
    var index = this.queued.indexOf(item);
    if (index < 0 || this.stopped) return;
    this.lastTime = item.songTime + item.seconds;
    this.queued.splice(index, 1);
    item.node.disconnect();
    if (!item.last) {
      this.decoder.send({ type: "more", epoch: this.epoch });
      return;
    }
    this.stop();
    if (typeof this.onended === "function") this.onended();
  };

  /* Song time now being played, from the chunk under the audio clock. */
  ChipPlayback.prototype.position = function () {
    var now = this.ctx && this.ctx.state !== "closed" ? this.ctx.currentTime : 0;
    var time = this.lastTime;
    for (var i = 0; i < this.queued.length && this.queued[i].start <= now; i++) {
      time = this.queued[i].songTime + Math.min(now - this.queued[i].start, this.queued[i].seconds);
    }
    return time;
  };

  /* Seconds of decoded audio waiting on the audio clock. */
  ChipPlayback.prototype.reserve = function () {
    return this.ctx ? Math.max(0, this.nextFrame / this.ctx.sampleRate - this.ctx.currentTime) : 0;
  };

  ChipPlayback.prototype.dropQueued = function () {
    this.queued.forEach(function (item) {
      item.node.onended = null;
      try { item.node.stop(); } catch (e) {}
      item.node.disconnect();
    });
    this.queued = [];
    this.pending = [];
    this.nextFrame = 0;
  };

  ChipPlayback.prototype.seek = function (seconds) {
    if (this.stopped || !this.decoder) return;
    seconds = Math.max(0, seconds);
    this.dropQueued();
    this.songTime = this.lastTime = seconds;
    this.decoder.send({ type: "seek", epoch: ++this.epoch, seconds: seconds, count: this.chunkCount(this.srcRate) });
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

  // Suspending the context freezes its clock, so the queued chunks wait in place.
  ChipPlayback.prototype.pause = function () {
    if (this.paused || this.stopped) return;
    this.paused = true;
    if (this.ctx) try { this.ctx.suspend(); } catch (e) {}
  };

  ChipPlayback.prototype.resume = function () {
    this.paused = false;
    return this.ctx ? this.ctx.resume().then(function () { return { ok: true }; }) : Promise.resolve({ ok: true });
  };

  ChipPlayback.prototype.stop = function () {
    if (this.stopped) return;
    this.lastTime = this.position();
    this.stopped = true;
    this.dropQueued();
    if (this.decoder) this.decoder.close();
    if (this.ctx && this.ctx.state !== "closed") try { this.ctx.close(); } catch (e) {}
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
    loadWasm: loadWasmModule,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  setTimeout(boot, 0);
  setTimeout(boot, 500);
})(typeof window !== "undefined" ? window : globalThis);
