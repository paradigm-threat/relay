/**
 * Clevertree Chat mesh-history / SI prefer bridge (M3 follow-up).
 * Posts a trusted capability handshake to the Chat iframe so local SI cache +
 * mesh history are preferred before remote backends / pub1-only hydrate.
 * Non-blocking; never freezes the console input surface.
 *
 * Message shape: { source: "clevos", type: "clevos.si.prefer", ... }
 */
(function () {
  'use strict';

  var DEFAULT_GW = 'http://127.0.0.1:8088';

  function hostMode() {
    try {
      if (window.clevosProfile && typeof window.clevosProfile.hostMode === 'function') {
        return window.clevosProfile.hostMode();
      }
      return String(navigator.userAgent || '').toLowerCase().indexOf('clevos-host/') >= 0;
    } catch (_) {
      return false;
    }
  }

  /** Same-origin gateway on web; local gateway (or ?mcp= / stored override) in OS app mode. */
  function gwBase() {
    if (!hostMode()) return location.origin;
    try {
      var q = new URLSearchParams(location.search).get('mcp');
      if (q) return String(q).replace(/\/$/, '').replace(/\/api\/mcp\/clevos-os$/i, '');
    } catch (_) {}
    try {
      var stored =
        localStorage.getItem('clevosMcpBase') ||
        localStorage.getItem('clevos.si.mcpUrl');
      if (stored) {
        return String(stored)
          .replace(/\/$/, '')
          .replace(/\/api\/mcp\/clevos-os$/i, '');
      }
    } catch (_) {}
    return DEFAULT_GW;
  }

  function frame() {
    return document.querySelector('iframe.chat-frame, iframe[title="Clevertree Chat"]');
  }

  function postPrefer(target, payload) {
    if (!target || !target.contentWindow) return;
    try {
      target.contentWindow.postMessage(payload, 'https://clevertree.chat');
    } catch (_) {}
    try {
      // Also try '*' origin only for capability announce (payload has no secrets).
      target.contentWindow.postMessage(payload, '*');
    } catch (_) {}
  }

  function buildPayload(health, mesh) {
    var base = gwBase();
    return {
      source: 'clevos',
      type: 'clevos.si.prefer',
      preferLocalHistory: true,
      preferSiCache: true,
      mcpBase: base + '/api/mcp/clevos-os',
      siCacheBase: base + '/api/si-cache',
      meshHistoryUrl: base + '/api/si-cache/mesh-history',
      historyBase: base + '/api/si-cache/mesh-history',
      seedCount: health && health.seedCount,
      cacheArmed: !!(health && health.cacheArmed),
      meshAvailable: !!(mesh && mesh.available),
      meshEvents: mesh && Array.isArray(mesh.events) ? mesh.events.length : 0,
    };
  }

  function announce() {
    var iframe = frame();
    if (!iframe) return;
    var base = gwBase();
    var healthP = fetch(base + '/api/mcp/clevos-os?health=1', { credentials: 'omit' })
      .then(function (r) {
        return r.json();
      })
      .catch(function () {
        return null;
      });
    var meshP = fetch(base + '/api/si-cache/mesh-history?limit=40', { credentials: 'omit' })
      .then(function (r) {
        return r.json();
      })
      .catch(function () {
        return null;
      });
    Promise.all([healthP, meshP]).then(function (pair) {
      var payload = buildPayload(pair[0], pair[1]);
      postPrefer(iframe, payload);
      // Re-announce after Chat boot (iframe may ignore early messages).
      setTimeout(function () {
        postPrefer(iframe, payload);
      }, 1500);
      setTimeout(function () {
        postPrefer(iframe, payload);
      }, 4000);
    });
  }

  function mount() {
    var iframe = frame();
    if (!iframe) return;
    iframe.addEventListener('load', function () {
      announce();
    });
    // Non-blocking start even if load already fired.
    announce();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
})();
