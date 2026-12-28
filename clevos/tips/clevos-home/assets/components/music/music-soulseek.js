/* Soulseek tab: auth, shares, search, download, queue, local-only list, Add to library. */
(function (root) {
  "use strict";

  function el(html) {
    var d = document.createElement("div");
    d.innerHTML = html;
    return d.firstElementChild;
  }

  function rowButton(label, attrs) {
    return '<button type="button" class="ct-btn"' + (attrs || "") + ">" + label + "</button>";
  }

  function render(host, api) {
    host.textContent = "";
    var box = el(
      '<div class="ct-soulseek" data-role="soulseek">' +
        '<p class="ct-soulseek-status" data-role="slsk-status">Checking Soulseek…</p>' +
        '<p class="ct-soulseek-shares" data-role="slsk-shares"></p>' +
        '<p class="ct-soulseek-write" data-role="slsk-write"></p>' +
        '<button type="button" data-act="pair">Pair for write access</button>' +
        '<form data-role="slsk-search"><input type="search" name="q" aria-label="Search Soulseek" placeholder="Search Soulseek">' +
        rowButton("Search", ' data-act="search"') +
        rowButton("Look again", ' data-act="again"') +
        "</form>" +
        '<p data-role="slsk-progress" hidden></p>' +
        '<ul class="ct-music-list" data-role="slsk-hits" aria-label="Soulseek results"></ul>' +
        '<h4>Soulseek local files</h4>' +
        '<ul class="ct-music-list" data-role="slsk-local" aria-label="Soulseek local files"></ul>' +
      "</div>"
    );
    host.appendChild(box);
    var statusEl = box.querySelector('[data-role="slsk-status"]');
    var sharesEl = box.querySelector('[data-role="slsk-shares"]');
    var hitsEl = box.querySelector('[data-role="slsk-hits"]');
    var localEl = box.querySelector('[data-role="slsk-local"]');
    var progressEl = box.querySelector('[data-role="slsk-progress"]');
    var form = box.querySelector('[data-role="slsk-search"]');
    var Local = root.ClevertreeMusicLocal;
    var lastQuery = "";
    var canWrite = false;
    var writeEl = box.querySelector('[data-role="slsk-write"]');

    function setStatus(text) { statusEl.textContent = text; }

    function refreshStatus() {
      return Local.status().then(function (s) {
        canWrite = !!s.can_write;
        if (s.soulseek_authenticated) setStatus("Soulseek authenticated");
        else if (s.soulseek_error) setStatus("Soulseek helper reachable, not authenticated: " + s.soulseek_error);
        else setStatus("Soulseek signed out");
        var files = s.shares && (s.shares.files || s.shares.fileCount);
        sharesEl.textContent = files ? ("Sharing " + files + " library files") : "Share status unavailable";
        writeEl.textContent = canWrite ? ("Write access as " + (s.write_account || "paired account")) : "Write access required to add a Soulseek file to the library";
        return s;
      }).catch(function () {
        setStatus("Soulseek helper unreachable");
        sharesEl.textContent = "";
        writeEl.textContent = "";
      });
    }

    function paintLocal() {
      return Local.listLocal().then(function (files) {
        localEl.textContent = "";
        files.filter(function (f) { return f.source === "soulseek"; }).forEach(function (f) {
          var li = document.createElement("li");
          li.innerHTML = "<span></span>";
          li.firstChild.textContent = (f.artist ? f.artist + " — " : "") + (f.title || f.id);
          var play = document.createElement("button");
          play.type = "button";
          play.textContent = "Play";
          play.onclick = function () { api.playLocal(f); };
          li.appendChild(play);
          if (canWrite) {
            var add = document.createElement("button");
            add.type = "button";
            add.textContent = "Add to library";
            add.title = "Add this file to the catalog";
            add.onclick = function () { api.addLocal(f); };
            li.appendChild(add);
          }
          localEl.appendChild(li);
        });
      });
    }

    function paintHits(hits) {
      hitsEl.textContent = "";
      (hits || []).forEach(function (hit) {
        var li = document.createElement("li");
        var label = document.createElement("span");
        label.textContent = hit.filename + " · " + hit.username;
        var get = document.createElement("button");
        get.type = "button";
        get.textContent = "Download and queue";
        get.onclick = function () { downloadHit(hit); };
        li.append(label, get);
        hitsEl.appendChild(li);
      });
    }

    function downloadHit(hit) {
      progressEl.hidden = false;
      progressEl.textContent = "Downloading " + hit.filename;
      return Local.request("/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(hit),
      }).then(function () {
        return pollFinish(hit, 0);
      }).catch(function (err) {
        progressEl.textContent = err.message || "Download failed";
      });
    }

    function pollFinish(hit, n) {
      return Local.request("/transfers").then(function (body) {
        var row = (body.transfers || []).find(function (t) {
          return t.username === hit.username && t.filename === hit.filename;
        });
        if (row) progressEl.textContent = (row.state || "Downloading") + " " + Math.round(row.percent || 0) + "%";
        return Local.request("/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(hit),
        }).then(function (rec) {
          progressEl.textContent = "Ready";
          if (rec.catalog_track) api.playCatalog(rec.catalog_track);
          else api.playLocal(rec);
          return paintLocal();
        }).catch(function (err) {
          if (n > 40) throw err;
          return new Promise(function (resolve) { setTimeout(resolve, 1500); }).then(function () {
            return pollFinish(hit, n + 1);
          });
        });
      });
    }

    function runSearch(q) {
      lastQuery = q;
      setStatus("Searching Soulseek…");
      return Local.request("/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: q }),
      }).then(function (body) {
        paintHits(body.hits || []);
        return refreshStatus();
      }).catch(function (err) {
        setStatus(err.message || "Search failed");
      });
    }

    form.onsubmit = function (ev) {
      ev.preventDefault();
      var q = String(form.q.value || "").trim();
      if (q) runSearch(q);
    };
    box.querySelector('[data-act="search"]').onclick = function () {
      var q = String(form.q.value || "").trim();
      if (q) runSearch(q);
    };
    box.querySelector('[data-act="again"]').onclick = function () {
      if (lastQuery) runSearch(lastQuery);
    };
    box.querySelector('[data-act="pair"]').onclick = function () {
      writeEl.textContent = "Starting pairing…";
      Local.pairStart().then(function (body) {
        writeEl.textContent = "Approve code " + body.code + " from the signed-in web or IRC.";
        var n = 0;
        (function poll() {
          Local.pairPoll(body.code).then(function (st) {
            if (st.state === "approved") return refreshStatus().then(paintLocal);
            if (st.state === "pending" && n++ < 40) return setTimeout(poll, 3000);
            writeEl.textContent = st.error || "Pairing expired";
          }).catch(function (err) { writeEl.textContent = err.message || "Pairing failed"; });
        })();
      }).catch(function (err) { writeEl.textContent = err.message || "Pairing failed"; });
    };

    refreshStatus().then(paintLocal);
    return { refresh: function () { return refreshStatus().then(paintLocal); } };
  }

  root.ClevertreeMusicSoulseek = { render: render };
})(typeof window !== "undefined" ? window : globalThis);
