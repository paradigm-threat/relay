/**
 * Browser mirror of @relay/components — in-memory, lazy seed from /components.json.
 * Used by All apps / SI hosts that are not CleverScript. No per-render I/O.
 */
(function (root) {
  "use strict";

  var REG = [];
  var seeded = false;

  function upsert(entry) {
    if (!entry || !entry.id) return;
    var i = -1;
    for (var n = 0; n < REG.length; n++) {
      if (REG[n].id === entry.id) {
        i = n;
        break;
      }
    }
    if (i >= 0) REG[i] = entry;
    else REG.push(entry);
  }

  function ensureSeeded() {
    if (seeded) return;
    seeded = true;
    if (REG.length) return;
    try {
      var xhr = new XMLHttpRequest();
      xhr.open("GET", "/components.json", false);
      xhr.send(null);
      if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
        var data = JSON.parse(xhr.responseText);
        if (Array.isArray(data)) data.forEach(upsert);
      }
    } catch (e) {
      /* optional seed */
    }
  }

  function hasKind(entry, kind) {
    if (!kind) return true;
    var kinds = entry.kinds;
    if (!kinds) return false;
    if (typeof kinds === "string") return kinds === kind;
    for (var i = 0; i < kinds.length; i++) {
      if (kinds[i] === kind) return true;
    }
    return false;
  }

  var api = {
    list: function () {
      ensureSeeded();
      return REG.slice();
    },
    get: function (id) {
      ensureSeeded();
      id = String(id || "");
      for (var i = 0; i < REG.length; i++) {
        if (REG[i].id === id) return REG[i];
      }
      return null;
    },
    filter: function (opts) {
      ensureSeeded();
      var kind =
        typeof opts === "string"
          ? opts
          : opts && (opts.kind || (opts.kinds && opts.kinds[0]));
      kind = kind || "";
      return REG.filter(function (e) {
        return hasKind(e, kind);
      });
    },
    tags: function () {
      ensureSeeded();
      var out = [];
      REG.forEach(function (e) {
        if (e.tag && out.indexOf(e.tag) < 0) out.push(e.tag);
      });
      return out;
    },
    register: function (entry) {
      seeded = true;
      upsert(entry);
      return entry;
    },
    capabilities: function () {
      return {
        inMemory: true,
        lazySeed: true,
        seeded: seeded,
        count: REG.length,
      };
    },
  };

  root.clevosComponents = api;
  try {
    if (typeof module !== "undefined" && module.exports) module.exports = api;
  } catch (e2) {}
})(typeof globalThis !== "undefined" ? globalThis : this);
