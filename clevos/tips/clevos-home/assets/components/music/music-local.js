/* Local-only files: hashed device copies that are not catalog rows. */
(function (root) {
  "use strict";

  var HELPER = "http://127.0.0.1:5042";
  var CACHE = "ct-music-local-v1";
  var SEED_KEY = "ct.music.device.seed";
  var HOME_KEY = "ct.music.device.home";
  var haveCache = {};
  var writeState = { canWrite: false, account: "", ready: false };
  var writeListeners = [];

  function helperBase() {
    return (root.CLEVOS_SOULSEEK_HELPER || HELPER).replace(/\/$/, "");
  }

  function helperToken() {
    return root.CLEVOS_SOULSEEK_TOKEN || "";
  }

  function hex(bytes) {
    return Array.prototype.map.call(bytes, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }

  function seed() {
    try {
      var saved = root.localStorage.getItem(SEED_KEY);
      if (saved && /^[0-9a-f]{64}$/.test(saved)) return saved;
    } catch (e) {}
    var buf = new Uint8Array(32);
    (root.crypto || {}).getRandomValues ? root.crypto.getRandomValues(buf) : buf.forEach(function (_, i) { buf[i] = Math.floor(Math.random() * 256); });
    var value = hex(buf);
    try { root.localStorage.setItem(SEED_KEY, value); } catch (e) {}
    return value;
  }

  function home() {
    try { return JSON.parse(root.localStorage.getItem(HOME_KEY) || "null"); } catch (e) { return null; }
  }

  function saveHome(value) {
    try { root.localStorage.setItem(HOME_KEY, JSON.stringify(value)); } catch (e) {}
  }

  function coreReady() {
    return root.ClevertreeMusicCore && root.ClevertreeMusicCore.ready ? root.ClevertreeMusicCore.ready() : Promise.reject(new Error("core missing"));
  }

  function publicKey() {
    return coreReady().then(function (core) { return core.call("device.public_key", { seed: seed() }); });
  }

  function sign(method, path, body) {
    var text = body == null ? "" : (typeof body === "string" ? body : "");
    return coreReady().then(function (core) {
      var nonce = hex((root.crypto && root.crypto.getRandomValues) ? root.crypto.getRandomValues(new Uint8Array(12)) : new Uint8Array(12));
      return core.call("device.sign", {
        seed: seed(),
        method: method,
        path: path,
        body: text,
        ts: Math.floor(Date.now() / 1000),
        nonce: nonce,
      });
    });
  }

  function req(path, opts) {
    opts = opts || {};
    var headers = Object.assign({}, opts.headers || {});
    if (helperToken()) headers["X-Clevos-Token"] = helperToken();
    var signed = opts.sign ? sign(opts.method || "GET", path.split("?")[0], typeof opts.body === "string" ? opts.body : "") : Promise.resolve("");
    return signed.then(function (auth) {
      if (auth) headers.Authorization = auth;
      return fetch(helperBase() + path, Object.assign({}, opts, { headers: headers }));
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (body) {
        var err = new Error(body.error || ("helper " + r.status));
        err.status = r.status;
        throw err;
      });
      var type = r.headers.get("Content-Type") || "";
      if (type.indexOf("application/json") >= 0) return r.json();
      return r.blob();
    });
  }

  function notifyWrite() {
    writeListeners.slice().forEach(function (fn) {
      try { fn(writeState); } catch (e) {}
    });
  }

  function setWriteState(next) {
    writeState = {
      canWrite: !!(next && next.canWrite),
      account: (next && next.account) || "",
      ready: true,
    };
    notifyWrite();
    return writeState;
  }

  function refreshWrite() {
    return status().then(function (s) {
      return setWriteState({ canWrite: !!(s && s.can_write), account: (s && s.write_account) || "" });
    }).catch(function () {
      return setWriteState({ canWrite: false, account: "" });
    });
  }

  function watchWrite(fn) {
    if (typeof fn !== "function") return function () {};
    writeListeners.push(fn);
    if (writeState.ready) fn(writeState);
    return function () {
      writeListeners = writeListeners.filter(function (other) { return other !== fn; });
    };
  }

  function status() {
    return req("/status", { sign: true }).then(function (s) {
      setWriteState({ canWrite: !!(s && s.can_write), account: (s && s.write_account) || "" });
      return s;
    }, function (err) {
      setWriteState({ canWrite: false, account: "" });
      throw err;
    });
  }

  function listLocal() {
    return req("/local").then(function (body) { return body.files || []; });
  }

  function have(sha) {
    if (!sha) return Promise.resolve({ library: false, local: false, catalog: false });
    var key = String(sha).toLowerCase();
    if (haveCache[key] && Date.now() - haveCache[key].at < 60000) return Promise.resolve(haveCache[key].value);
    return req("/have/" + encodeURIComponent(key)).then(function (value) {
      haveCache[key] = { at: Date.now(), value: value };
      return value;
    });
  }

  function fileBlob(id) {
    return req("/file/" + encodeURIComponent(id));
  }

  function keepBlob(id, blob) {
    if (!root.caches || !root.caches.open) return Promise.resolve(blob);
    return root.caches.open(CACHE).then(function (c) {
      return c.put("/local/" + id, new Response(blob)).then(function () { return blob; });
    });
  }

  function cachedBlob(id) {
    if (!root.caches || !root.caches.open) return Promise.resolve(null);
    return root.caches.open(CACHE).then(function (c) { return c.match("/local/" + id); }).then(function (r) {
      return r ? r.blob() : null;
    });
  }

  function chipUrl(rec) {
    var ext = String((rec && (rec.ext || rec.name || rec.title)) || "").toLowerCase();
    if (!/\.(spc|nsf|nsfe|gbs|vgm|vgz|gym|hes|kss|sap|ay|sid)$/.test(ext) && !(rec && rec.ext && /^\.(spc|nsf|nsfe|gbs|vgm|vgz|gym|hes|kss|sap|ay|sid)$/.test(rec.ext))) {
      return "";
    }
    var suffix = (rec && rec.ext) || ".spc";
    return helperBase() + "/file/" + encodeURIComponent(rec.id) + "/audio" + suffix;
  }

  function playable(rec) {
    return cachedBlob(rec.id).then(function (blob) {
      if (blob) return blob;
      return fileBlob(rec.id).then(function (b) { return keepBlob(rec.id, b); });
    }).then(function (blob) {
      return {
        id: "local:" + rec.id,
        title: rec.title || rec.id,
        artist: rec.artist || "",
        album: rec.album || "",
        sha256: rec.sha256 || rec.id,
        duration_ms: rec.duration_ms || 0,
        availability: "local-only",
        local_only: true,
        source: rec.source || "local",
        url: chipUrl(rec) || URL.createObjectURL(blob),
      };
    });
  }

  function importFile(file) {
    return file.arrayBuffer().then(function (buf) {
      return req("/import?name=" + encodeURIComponent(file.name || "import.mp3"), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      });
    });
  }

  function addToLibrary(id) {
    var body = JSON.stringify({ id: id });
    return req("/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body,
      sign: true,
    });
  }

  function pairStart() {
    return publicKey().then(function (info) {
      return req("/pair/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public_key: info.public_key, name: "Music player" }),
      });
    });
  }

  function pairPoll(code) {
    return publicKey().then(function (info) {
      return req("/pair/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code, public_key: info.public_key }),
      }).then(function (body) {
        if (body.state === "approved") {
          saveHome({ account: body.account, key_id: body.key_id, gateway_public_key: body.gateway_public_key });
        }
        return body;
      });
    });
  }

  function renderList(host, api) {
    host.textContent = "";
    var box = document.createElement("div");
    box.className = "ct-local-files";
    box.innerHTML = '<p>Local files that are not in the catalog.</p>' +
      '<p data-role="local-write"></p>' +
      '<button type="button" data-act="pair">Pair for write access</button>' +
      '<input type="file" accept="audio/*,.spc,.nsf,.nsfe,.gbs,.vgm,.vgz,.gym,.hes,.kss,.sap,.ay,.sid,.rsn,.zip,.7z,.rar,.m3u,.m3u8" data-role="local-import" aria-label="Import local file">' +
      '<ul class="ct-music-list" data-role="local-list" aria-label="Local files"></ul>';
    host.appendChild(box);
    var list = box.querySelector('[data-role="local-list"]');
    var writeEl = box.querySelector('[data-role="local-write"]');
    var canWrite = false;
    function paintWrite(s) {
      canWrite = !!(s && s.can_write);
      writeEl.textContent = canWrite ? ("Write access as " + (s.write_account || "paired account")) : "Write access required to add a file to the library";
    }
    function paint() {
      return status().then(function (s) {
        paintWrite(s);
        return listLocal();
      }).then(function (files) {
        list.textContent = "";
        files.filter(function (f) { return f.source !== "soulseek"; }).forEach(function (f) {
          var li = document.createElement("li");
          var label = document.createElement("span");
          label.textContent = (f.artist ? f.artist + " — " : "") + (f.title || f.id);
          var play = document.createElement("button");
          play.type = "button";
          play.textContent = "Play";
          play.onclick = function () { api.playLocal(f); };
          li.append(label, play);
          if (canWrite) {
            var add = document.createElement("button");
            add.type = "button";
            add.textContent = "Add to library";
            add.onclick = function () { api.addLocal(f); };
            li.appendChild(add);
          }
          list.appendChild(li);
        });
      }).catch(function () {
        canWrite = false;
        writeEl.textContent = "";
        list.textContent = "";
        var li = document.createElement("li");
        li.textContent = "Local file helper unreachable";
        list.appendChild(li);
      });
    }
    box.querySelector('[data-role="local-import"]').onchange = function (ev) {
      var file = ev.target.files && ev.target.files[0];
      if (!file) return;
      var vgm = root.ClevertreeMusicVgm;
      var chip = vgm && (vgm.isChipUrl(file.name) || vgm.isArchiveUrl(file.name) || /\.m3u8?$/i.test(file.name || ""));
      var job = chip ? vgm.openFiles(document.querySelector("ct-music"), [file]) : importFile(file).then(function (rec) {
        if (rec.catalog_track) api.playCatalog(rec.catalog_track);
        else api.playLocal(rec);
      });
      job.then(function () { return paint(); });
    };
    box.querySelector('[data-act="pair"]').onclick = function () {
      writeEl.textContent = "Starting pairing…";
      pairStart().then(function (body) {
        writeEl.textContent = "Approve code " + body.code + " from the signed-in web or IRC.";
        var n = 0;
        (function poll() {
          pairPoll(body.code).then(function (st) {
            if (st.state === "approved") return paint();
            if (st.state === "pending" && n++ < 40) return setTimeout(poll, 3000);
            writeEl.textContent = st.error || "Pairing expired";
          }).catch(function (err) { writeEl.textContent = err.message || "Pairing failed"; });
        })();
      }).catch(function (err) { writeEl.textContent = err.message || "Pairing failed"; });
    };
    paint();
    return { refresh: paint };
  }

  root.ClevertreeMusicLocal = {
    helperBase: helperBase,
    status: status,
    refreshWrite: refreshWrite,
    watchWrite: watchWrite,
    writeState: function () { return writeState; },
    listLocal: listLocal,
    have: have,
    playable: playable,
    importFile: importFile,
    addToLibrary: addToLibrary,
    pairStart: pairStart,
    pairPoll: pairPoll,
    home: home,
    renderList: renderList,
    request: req,
  };
})(typeof window !== "undefined" ? window : globalThis);
