/**
 * ClevertreeMusicChannel: the player's link to #clevos-music. Shows a dot (grey connecting,
 * green connected, red offline) and posts a throttled "Now playing" line while connected.
 * The player never renders the channel; clicking the dot opens Chat on it.
 *
 *   ClevertreeMusicChannel.mountDot(slotEl)  → destroy()
 *   ClevertreeMusicChannel.trackStarted(track)
 *
 * Gateway order, dedupe and throttle come from ct-music-core (`channel.*` ops), shared with
 * Android and desktop. Connected means the gateway sent `hello`.
 */
(function (root) {
  "use strict";
  if (root.ClevertreeMusicChannel) return;

  var CHANNEL = "clevos-music";
  var ENABLED_KEY = "ct.music.channel.announce.v1";
  var VISITOR_KEY = "clevertree.visitor";
  var NICK_KEY = "clevertree.nick";
  var STYLE_ID = "ct-music-channel-style";
  var CSS =
    ".ct-music-chan{position:relative;display:inline-flex;align-items:center}" +
    ".ct-music-chan-dot{appearance:none;border:0;background:transparent;padding:4px;cursor:pointer;display:inline-flex;align-items:center;gap:4px;color:inherit;font:inherit;font-size:0.75rem}" +
    ".ct-music-chan-dot i{display:block;width:9px;height:9px;border-radius:50%;background:#8a8f98;box-shadow:0 0 0 2px color-mix(in srgb,currentColor 12%,transparent)}" +
    ".ct-music-chan-dot[data-status=connected] i{background:#2fbf71}" +
    ".ct-music-chan-dot[data-status=offline] i{background:#e5484d}" +
    ".ct-music-chan-pop{position:absolute;right:0;top:100%;z-index:20;min-width:220px;margin-top:4px;padding:8px 10px;border-radius:8px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);background:var(--cv-surface,#1b2030);color:inherit;box-shadow:0 6px 20px rgba(0,0,0,.25);font-size:0.8rem;display:flex;flex-direction:column;gap:6px}" +
    ".ct-music-chan-pop[hidden]{display:none}" +
    ".ct-music-chan-pop label{display:flex;gap:6px;align-items:center;cursor:pointer}" +
    ".ct-music-chan-pop button{appearance:none;border:1px solid color-mix(in srgb,currentColor 22%,transparent);background:transparent;color:inherit;border-radius:6px;padding:4px 8px;font:inherit;cursor:pointer}";

  var state = { status: "connecting", url: "", label: "", local: false };
  var announcer = { status: "connecting", enabled: readEnabled() };
  var listeners = [];
  var ws = null;
  var candidates = null;
  var attempt = 0;
  var round = 0;
  var retryTimer = 0;
  var started = false;

  function core(op, input) {
    return root.ClevertreeMusicCore.call(op, input);
  }

  function coreReady() {
    if (root.ClevertreeMusicCore) return root.ClevertreeMusicCore.ready();
    var src = (document.currentScript && document.currentScript.src) || "/assets/components/music/music-channel.js";
    return new Promise(function (resolve, reject) {
      var tag = document.createElement("script");
      tag.src = src.replace(/[^/]*$/, "music-core.js");
      tag.onload = resolve;
      tag.onerror = reject;
      document.head.appendChild(tag);
    }).then(function () {
      return root.ClevertreeMusicCore.ready();
    });
  }

  function store(key, value) {
    try {
      if (value == null) return root.localStorage.getItem(key);
      root.localStorage.setItem(key, value);
    } catch (e) {}
    return null;
  }

  function readEnabled() {
    var raw = store(ENABLED_KEY);
    return !/^(0|false|off|no)$/i.test(String(raw == null ? "" : raw).trim());
  }

  /** The OS gateway in ClevOS app mode, else the page's own origin (same rule as the Chat mount). */
  function localBase() {
    try {
      var P = root.clevosProfile;
      if (P && typeof P.mcpBase === "function") return String(P.mcpBase()).replace(/\/$/, "");
      if (/clevos-host\//i.test(navigator.userAgent || "")) return "http://127.0.0.1:8088";
      if (/^https?:$/.test(location.protocol)) return location.origin;
    } catch (e) {}
    return "";
  }

  function visitor() {
    var id = store(VISITOR_KEY);
    if (!id) {
      id = "v-" + Math.random().toString(36).slice(2, 12);
      store(VISITOR_KEY, id);
    }
    return id;
  }

  function setStatus(status, url) {
    state.status = status;
    announcer.status = status;
    if (url != null) {
      state.url = url;
      state.label = url ? core("channel.label", { ws_url: url }) : "";
      state.local = state.label === "Local OS IRC";
    }
    listeners.slice().forEach(function (fn) {
      try {
        fn(state);
      } catch (e) {}
    });
  }

  function connectNext() {
    retryTimer = 0;
    if (!candidates || !candidates.length) return;
    if (attempt >= candidates.length) {
      attempt = 0;
      round += 1;
      setStatus("offline", "");
      retryTimer = setTimeout(connectNext, Math.min(60000, 5000 * round));
      return;
    }
    var url = candidates[attempt];
    var sep = url.indexOf("?") >= 0 ? "&" : "?";
    var sock;
    try {
      sock = new WebSocket(url + sep + "visitor=" + encodeURIComponent(visitor()));
    } catch (e) {
      attempt += 1;
      return connectNext();
    }
    ws = sock;
    if (state.status !== "connected") setStatus("connecting", url);
    var greeted = false;
    var guard = setTimeout(function () {
      if (!greeted) sock.close();
    }, 8000);
    sock.onmessage = function (ev) {
      var data;
      try {
        data = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      if (data && data.type === "hello" && !greeted) {
        greeted = true;
        clearTimeout(guard);
        round = 0;
        setStatus("connected", url);
      }
    };
    sock.onclose = function () {
      clearTimeout(guard);
      if (ws !== sock) return;
      ws = null;
      if (greeted) {
        attempt = 0;
        setStatus("connecting", url);
        retryTimer = setTimeout(connectNext, 2000);
      } else {
        attempt += 1;
        connectNext();
      }
    };
  }

  function start() {
    if (started) return;
    started = true;
    coreReady().then(
      function () {
        candidates = core("channel.candidates", { local_base: localBase(), channel: CHANNEL });
        connectNext();
      },
      function () {
        started = false;
        setStatus("offline", "");
      }
    );
  }

  /** Line describing a track for the channel ("Title — Artist"), from the shared core. */
  function nowLine(track) {
    try {
      return core("track.describe", { track: track }).now_line || "";
    } catch (e) {
      return String((track && track.title) || "");
    }
  }

  function trackStarted(track) {
    if (!track || !ws || ws.readyState !== 1 || !root.ClevertreeMusicCore || !root.ClevertreeMusicCore.isReady()) return;
    var key = String(track.id || track.url || track.title || "");
    var out = core("channel.announce", { announcer: announcer, key: key, line: nowLine(track), now_ms: Date.now(), started_at: Date.now() });
    announcer = out.announcer;
    if (!out.text) return;
    try {
      ws.send(
        JSON.stringify({
          type: "privmsg",
          channel: "#" + CHANNEL,
          text: out.text,
          visitor: visitor(),
          nick: store(NICK_KEY) || "",
          client_id: "music-" + Date.now().toString(36),
        })
      );
    } catch (e) {}
  }

  function setEnabled(on) {
    announcer.enabled = !!on;
    store(ENABLED_KEY, on ? "1" : "0");
    setStatus(state.status);
  }

  function chatUrl() {
    return "/si-chat/?channel=" + CHANNEL + "&context=" + (state.local ? "local" : "fleet");
  }

  /** Inside the ClevOS desktop: a Chat window. Standalone: a new tab, so playback keeps going. */
  function openChat() {
    var url = chatUrl();
    try {
      var wm = root.parent && root.parent !== root ? root.parent.clevosWm : null;
      if (wm && typeof wm.open === "function") {
        return wm.open({ id: "chat-" + CHANNEL, href: url, title: "#" + CHANNEL, navigate: true });
      }
    } catch (e) {}
    root.open(url, "_blank", "noopener");
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function describe(s) {
    if (s.status === "connected") return "#" + CHANNEL + " connected · " + s.label;
    if (s.status === "offline") return "#" + CHANNEL + " offline · no IRC gateway reachable";
    return "#" + CHANNEL + " connecting…";
  }

  function mountDot(slot) {
    if (!slot) return function () {};
    ensureStyle();
    start();
    var wrap = document.createElement("span");
    wrap.className = "ct-music-chan";
    wrap.innerHTML =
      '<button type="button" class="ct-music-chan-dot" aria-haspopup="dialog" aria-expanded="false"><i aria-hidden="true"></i></button>' +
      '<div class="ct-music-chan-pop" role="dialog" aria-label="Music channel" hidden>' +
      '<div data-role="chan-status"></div>' +
      '<label><input type="checkbox" data-role="chan-announce"> Post now playing</label>' +
      '<button type="button" data-role="chan-open">Open #' + CHANNEL + " in Chat</button>" +
      "</div>";
    slot.appendChild(wrap);
    var dot = wrap.querySelector(".ct-music-chan-dot");
    var pop = wrap.querySelector(".ct-music-chan-pop");
    var statusEl = wrap.querySelector('[data-role="chan-status"]');
    var announceEl = wrap.querySelector('[data-role="chan-announce"]');
    function paint(s) {
      var text = describe(s);
      dot.setAttribute("data-status", s.status);
      dot.title = text;
      dot.setAttribute("aria-label", text);
      statusEl.textContent = text;
      announceEl.checked = !!announcer.enabled;
    }
    function close(ev) {
      if (ev && wrap.contains(ev.target)) return;
      pop.hidden = true;
      dot.setAttribute("aria-expanded", "false");
      document.removeEventListener("click", close, true);
    }
    dot.onclick = function () {
      if (!pop.hidden) return close();
      pop.hidden = false;
      dot.setAttribute("aria-expanded", "true");
      document.addEventListener("click", close, true);
    };
    announceEl.onchange = function () {
      setEnabled(announceEl.checked);
    };
    wrap.querySelector('[data-role="chan-open"]').onclick = function () {
      close();
      openChat();
    };
    var unsub = subscribe(paint);
    paint(state);
    return function () {
      unsub();
      close();
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
    };
  }

  function subscribe(fn) {
    listeners.push(fn);
    return function () {
      listeners = listeners.filter(function (f) {
        return f !== fn;
      });
    };
  }

  /** `channel` only applies before the first connect (one socket per page); `announce` is the default when the listener has no saved toggle. */
  function configure(opts) {
    opts = opts || {};
    var name = String(opts.channel || "").replace(/^#/, "").trim();
    if (name && /^[A-Za-z0-9_-]+$/.test(name) && !started) {
      CHANNEL = name;
      root.ClevertreeMusicChannel.CHANNEL = name;
    }
    if (opts.announce != null && store(ENABLED_KEY) == null) {
      announcer.enabled = !/^(0|false|off|no)$/i.test(String(opts.announce).trim());
    }
  }

  root.ClevertreeMusicChannel = {
    CHANNEL: CHANNEL,
    configure: configure,
    start: start,
    status: function () {
      return state;
    },
    subscribe: subscribe,
    trackStarted: trackStarted,
    announceEnabled: function () {
      return !!announcer.enabled;
    },
    setAnnounceEnabled: setEnabled,
    chatUrl: chatUrl,
    openChat: openChat,
    mountDot: mountDot,
  };
})(typeof window !== "undefined" ? window : globalThis);
