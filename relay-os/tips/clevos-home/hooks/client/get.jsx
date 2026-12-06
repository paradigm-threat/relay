/**
 * clevos-shell — default client-hook OS route (tip path: clevos-home).
 * Park: clevos.app · chrome modules + apps.json tiles
 * SPA: tiles open via window.clevosWM (no document navigation).
 */
import React, { useState, useEffect } from 'react'
import StyleContext from '@clevertree/style'
import { schedule as jobsSchedule } from '@relay/jobs'
import Status from 'hooks/client/chrome/Status.jsx'
import Taskbar from 'hooks/client/chrome/Taskbar.jsx'
import Wallpaper from 'hooks/client/chrome/Wallpaper.jsx'

// Prefer @relay/jobs; fall back to host setInterval if schedule export is absent
// (old park wasm / incomplete jobs_module). Static import still requires jobs.
function scheduleFallback(fn, ms) {
  var id = null
  id = setInterval(() => {
    clearInterval(id)
    fn()
  }, ms)
}

function schedule(fn, ms) {
  if (typeof jobsSchedule === 'function') {
    jobsSchedule(fn, ms)
    return
  }
  scheduleFallback(fn, ms)
}

var DEFAULT_APPS = [
  {
    id: 'console',
    title: 'Console',
    subtitle: 'Talk to this computer',
    href: '/console/',
    icon: '/assets/ux-kit/assets/icons/console.svg',
  },
  {
    id: 'notepad',
    title: 'Notepad',
    subtitle: 'Native / WASM editor',
    href: '/notepad/',
    icon: '/assets/ux-kit/assets/app-tiles/notepad-dark.svg',
  },
  {
    id: 'movies',
    title: 'Movies',
    subtitle: 'fan-edits / Flashback',
    href: 'https://flashbackrepository.org/',
    icon: '/assets/ux-kit/assets/app-tiles/movies-dark.svg',
    external: true,
  },
  {
    id: 'chat',
    title: 'Chat',
    subtitle: 'Fleet · people',
    // /chat/* is stolen by global Caddy → :8098; tip SI surface lives here.
    href: '/si-chat/',
    icon: '/assets/ux-kit/assets/app-tiles/chat-dark.svg',
  },
  {
    id: 'finder',
    title: 'Finder',
    subtitle: 'Git + IPFS files',
    href: '/finder/',
    icon: '/assets/ux-kit/assets/app-tiles/finder-dark.svg',
  },
  {
    id: 'settings',
    title: 'Settings',
    subtitle: 'IPFS + prefs',
    href: '/settings/',
    icon: '/assets/ux-kit/assets/app-tiles/settings-dark.svg',
  },
]

function str(v) {
  if (v === null) {
    return ''
  }
  if (typeof v === 'boolean') {
    if (v) {
      return 'true'
    }
    return 'false'
  }
  if (typeof v === 'number') {
    return '' + v
  }
  if (typeof v === 'string') {
    return v
  }
  return ''
}

// CleverScript throws on missing keys; apps.json entries carry optional fields.
function field(o, key) {
  if (!o || typeof o !== 'object') {
    return ''
  }
  if (Object.keys(o).find((k) => k === key)) {
    return str(o[key])
  }
  return ''
}

function has(o, key) {
  if (!o || typeof o !== 'object') {
    return false
  }
  if (Object.keys(o).find((k) => k === key)) {
    return true
  }
  return false
}

function isExternalHref(href) {
  if (!href) {
    return false
  }
  if (href.indexOf('http://') === 0 || href.indexOf('https://') === 0) {
    try {
      if (has(globalThis, 'location') && href.indexOf(globalThis.location.origin) === 0) {
        return false
      }
    } catch (e) {}
    return true
  }
  return false
}

/**
 * Inject WM CSS/JS onto the real browser DOM from CleverScript.
 *
 * Root cause of park failure: CS `globalThis` does not carry `document` (only a bare
 * env binding), so `has(globalThis,'document')` always skipped inject. Also CS
 * `document.head` is missing from the host and `.src`/`.href` property writes do not
 * sync to the real element — use querySelector('head') + setAttribute.
 */
function ensureWmAssets() {
  if (!document || typeof document.querySelector !== 'function') {
    return
  }
  var head = document.querySelector('head')
  if (!head || typeof head.appendChild !== 'function') {
    return
  }
  if (!document.querySelector('link[data-clevos-wm-css]')) {
    var css = document.createElement('link')
    if (!css || typeof css.setAttribute !== 'function') {
      return
    }
    css.setAttribute('rel', 'stylesheet')
    css.setAttribute('href', '/assets/clevos-wm.css')
    css.setAttribute('data-clevos-wm-css', '1')
    head.appendChild(css)
  }
  if (!document.querySelector('link[data-clevos-tokens]')) {
    var tokens = document.createElement('link')
    if (tokens && typeof tokens.setAttribute === 'function') {
      tokens.setAttribute('rel', 'stylesheet')
      tokens.setAttribute('href', '/assets/ux-kit/tokens/tokens.css')
      tokens.setAttribute('data-clevos-tokens', '1')
      head.appendChild(tokens)
    }
  }
  if (!document.querySelector('link[data-clevos-shell-css]')) {
    var shell = document.createElement('link')
    if (shell && typeof shell.setAttribute === 'function') {
      shell.setAttribute('rel', 'stylesheet')
      shell.setAttribute('href', '/assets/clevos-shell.css')
      shell.setAttribute('data-clevos-shell-css', '1')
      head.appendChild(shell)
    }
  }
  if (!document.querySelector('script[data-clevos-wm]')) {
    var s = document.createElement('script')
    if (!s || typeof s.setAttribute !== 'function') {
      return
    }
    s.setAttribute('src', '/assets/clevos-wm.js')
    s.setAttribute('defer', 'true')
    s.setAttribute('data-clevos-wm', '1')
    head.appendChild(s)
  }
  if (!document.querySelector('script[data-clevos-keyboard]')) {
    var kb = document.createElement('script')
    if (kb && typeof kb.setAttribute === 'function') {
      kb.setAttribute('src', '/assets/clevos-keyboard-templates.js')
      kb.setAttribute('defer', 'true')
      kb.setAttribute('data-clevos-keyboard', '1')
      head.appendChild(kb)
    }
  }
  if (!document.querySelector('script[data-clevos-wallpaper]')) {
    var wp = document.createElement('script')
    if (wp && typeof wp.setAttribute === 'function') {
      wp.setAttribute('src', '/assets/clevos-wallpaper.js')
      wp.setAttribute('defer', 'true')
      wp.setAttribute('data-clevos-wallpaper', '1')
      head.appendChild(wp)
    }
  }
  if (!document.querySelector('script[data-clevos-receiver]')) {
    var rv = document.createElement('script')
    if (rv && typeof rv.setAttribute === 'function') {
      rv.setAttribute('src', '/assets/clevos-receiver.js')
      rv.setAttribute('defer', 'true')
      rv.setAttribute('data-clevos-receiver', '1')
      head.appendChild(rv)
    }
  }
  if (!document.querySelector('script[data-clevos-host-bridge]')) {
    var hb = document.createElement('script')
    if (hb && typeof hb.setAttribute === 'function') {
      hb.setAttribute('src', '/assets/clevos-host-bridge.js')
      hb.setAttribute('defer', 'true')
      hb.setAttribute('data-clevos-host-bridge', '1')
      head.appendChild(hb)
    }
  }
}

function wmReady() {
  // Prefer real window API when present (static shell); else CS bridge flag.
  if (has(globalThis, 'clevosWM') && typeof globalThis.clevosWM.open === 'function') {
    return true
  }
  if (!document || !document.documentElement || typeof document.documentElement.getAttribute !== 'function') {
    return false
  }
  return document.documentElement.getAttribute('data-clevos-wm-ready') === '1'
}

function wmCmd(msg) {
  if (!msg) {
    return
  }
  if (has(globalThis, 'clevosWM') && typeof globalThis.clevosWM.open === 'function') {
    var op = field(msg, 'op')
    if (op === 'open') {
      globalThis.clevosWM.open(msg)
      return
    }
    if (op === 'dismissFocused' && typeof globalThis.clevosWM.dismissFocused === 'function') {
      globalThis.clevosWM.dismissFocused()
      return
    }
    if (op === 'restore' && typeof globalThis.clevosWM.restore === 'function') {
      globalThis.clevosWM.restore(field(msg, 'id'))
      return
    }
    if (op === 'focus' && typeof globalThis.clevosWM.focus === 'function') {
      globalThis.clevosWM.focus(field(msg, 'id'))
      return
    }
    if (op === 'toggleMaximize' && typeof globalThis.clevosWM.toggleMaximize === 'function') {
      globalThis.clevosWM.toggleMaximize(field(msg, 'id'))
      return
    }
  }
  if (!document || !document.documentElement || typeof document.documentElement.setAttribute !== 'function') {
    return
  }
  document.documentElement.setAttribute('data-clevos-wm-cmd', JSON.stringify(msg))
}

function readWmWins() {
  var raw = ''
  if (
    document &&
    document.documentElement &&
    typeof document.documentElement.getAttribute === 'function'
  ) {
    var attr = document.documentElement.getAttribute('data-clevos-wm-wins')
    if (attr) raw = attr
  }
  if (!raw || raw === '[]') return []
  try {
    var data = JSON.parse(raw)
    if (!data || !(data.length >= 0)) return []
    return data
  } catch (e) {}
  return []
}

function openApp(app) {
  if (!app) {
    return
  }
  var id = field(app, 'id')
  var href = field(app, 'href')
  var title = field(app, 'title') || id
  var icon = field(app, 'icon')
  var external = field(app, 'external') === 'true' || isExternalHref(href)

  // Ubuntu Device apps: host bridge only (real GNOME windows — no WM iframe).
  var isDevice =
    field(app, 'source') === 'device' ||
    (field(app, 'nativeHref') && field(app, 'nativeHref').indexOf('native:desktop:') === 0)
  if (
    field(app, 'native') &&
    has(globalThis, 'clevosHost') &&
    typeof globalThis.clevosHost.launchNative === 'function'
  ) {
    try {
      globalThis.clevosHost.launchNative(field(app, 'native'), field(app, 'nativeHref') || null)
    } catch (e) {}
    if (isDevice) {
      return
    }
  }

  // Prefer native host when available, but still open a WM task so the taskbar
  // keeps a restore target (standard OS: minimized apps stay listed).
  if (!wmReady()) {
    // WM script still loading — cooperative schedule retries (non-blocking).
    // Never fall back to location.href (keeps SPA shell intact).
    // Declare then assign: CS analysis binds names after init, so a self-ref
    // inside `var retry = () => …` is "Undefined variable: retry".
    var tries = 0
    var retry = null
    retry = () => {
      tries = tries + 1
      if (wmReady()) {
        openApp(app)
      } else if (tries <= 40) {
        schedule(retry, 50)
      }
    }
    schedule(retry, 50)
    return
  }

  var width = 860
  var height = 580
  if (id === 'notepad') {
    width = 720
    height = 520
  }
  wmCmd({
    op: 'open',
    id: id,
    title: title,
    icon: icon,
    href: href,
    external: external,
    width: width,
    height: height,
  })
}

// Date.now() traps the browser WASM runtime (std::time is unimplemented on
// wasm32-unknown-unknown), so the clock only renders when the host supplies one.
function clockNow() {
  if (has(globalThis, 'clevosClock') && typeof globalThis.clevosClock === 'function') {
    return str(globalThis.clevosClock())
  }
  return ''
}

export default function ClevosShell() {
  var appsState = useState(DEFAULT_APPS)
  var apps = appsState[0]
  var setApps = appsState[1]
  var errState = useState('')
  var loadErr = errState[0]
  var setLoadErr = errState[1]
  var liveState = useState(false)
  var live = liveState[0]
  var setLive = liveState[1]
  var clockState = useState(clockNow())
  var clock = clockState[0]
  var setClock = clockState[1]
  var winsJsonState = useState('[]')
  var winsJson = winsJsonState[0]
  var setWinsJson = winsJsonState[1]
  var wins = []
  try {
    var parsedWins = JSON.parse(winsJson)
    if (parsedWins && parsedWins.length >= 0) wins = parsedWins
  } catch (eWins) {}
  var notifState = useState([])
  var notifs = notifState[0]
  var setNotifs = notifState[1]

  useEffect(() => {
    ensureWmAssets()
  }, [])

  // CleverScript fetch is synchronous: { ok, status, text } (same contract as StyleContext).
  useEffect(() => {
    var resp = fetch('/apps.json')
    if (!resp || resp.ok !== true) {
      setLoadErr('apps.json ' + field(resp, 'status'))
      return
    }
    try {
      var data = JSON.parse(resp.text)
      if (data && data.length > 0) {
        setApps(data)
      }
    } catch (e) {
      setLoadErr(field(e, 'message') || str(e))
    }
  }, [])

  // Bind Exit / host-bridge chips after chrome scripts load (browser host only).
  useEffect(() => {
    var tries = 0
    var tick = null
    tick = () => {
      tries = tries + 1
      var api = has(globalThis, 'clevosHostBridge') ? globalThis.clevosHostBridge : null
      if (api && typeof api.bindForm === 'function') {
        try {
          api.bindForm(document)
        } catch (e) {}
        return
      }
      if (tries <= 40) {
        schedule(tick, 100)
      }
    }
    schedule(tick, 100)
  }, [])

  useEffect(() => {
    var liveHost = has(globalThis, 'clevosLive') ? globalThis.clevosLive : null
    if (liveHost && has(liveHost, 'active') && liveHost.active) {
      setLive(true)
    }
    var id = setInterval(() => {
      setClock(clockNow())
    }, 30000)
    return () => {
      clearInterval(id)
    }
  }, [])

  useEffect(() => {
    var api = has(globalThis, 'clevosNotifications') ? globalThis.clevosNotifications : null
    if (!api) {
      return
    }
    setNotifs(api.list())
    var p = api.checkDesktopUpdate()
    if (p && typeof p.then === 'function') {
      p.then(() => {
        setNotifs(api.list())
      })
    }
  }, [])

  useEffect(() => {
    var openChatSurface = () => {
      openApp({
        id: 'chat',
        title: 'Chat',
        href: '/si-chat/',
        icon: '/assets/ux-kit/assets/app-tiles/chat-dark.svg',
      })
      if (wmReady()) {
        wmCmd({ op: 'toggleMaximize', id: 'chat' })
      }
    }
    // CS document.addEventListener is a no-op stub — poll WM wins attribute instead.
    // Store as JSON string: CS useState drops host-shaped arrays from JSON.parse.
    var bootRaw =
      document && document.documentElement && typeof document.documentElement.getAttribute === 'function'
        ? document.documentElement.getAttribute('data-clevos-wm-wins')
        : ''
    setWinsJson(bootRaw ? bootRaw : '[]')
    var pollId = setInterval(() => {
      var rawPoll = ''
      if (
        document &&
        document.documentElement &&
        typeof document.documentElement.getAttribute === 'function'
      ) {
        var a = document.documentElement.getAttribute('data-clevos-wm-wins')
        if (a) rawPoll = a
      }
      if (!rawPoll) rawPoll = '[]'
      setWinsJson(rawPoll)
      if (
        document &&
        document.documentElement &&
        typeof document.documentElement.getAttribute === 'function' &&
        document.documentElement.getAttribute('data-clevos-surface') === 'chat'
      ) {
        document.documentElement.setAttribute('data-clevos-surface', '')
        openChatSurface()
      }
    }, 250)
    // Honor pending ?surface=chat if surface.js already fired before mount.
    try {
      if (
        document &&
        document.documentElement &&
        typeof document.documentElement.getAttribute === 'function' &&
        document.documentElement.getAttribute('data-clevos-surface-pending') === 'chat'
      ) {
        document.documentElement.setAttribute('data-clevos-surface-pending', '')
        openChatSurface()
      }
    } catch (e) {}
    return () => {
      clearInterval(pollId)
    }
  }, [])

  var tiles = apps.map((app) => {
    var stub = field(app, 'status') === 'stub'
    var aid = field(app, 'id')
    return (
      <button
        key={aid}
        type="button"
        onClick={() => {
          openApp(app)
        }}
        className={
          'relative flex flex-col items-center gap-2 p-3 rounded-xl text-inherit w-28 border border-transparent hover:border-slate-500 hover:bg-slate-800/60 bg-transparent cursor-pointer' +
          (stub ? ' opacity-90' : '')
        }
      >
        {stub ? (
          <span className="absolute top-1 right-1 text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full bg-sky-900 text-sky-300">
            Soon
          </span>
        ) : null}
        <img
          src={field(app, 'icon')}
          alt=""
          width={72}
          height={72}
          className="rounded-2xl shadow"
          style={{ borderRadius: '22%' }}
        />
        <span className="text-xs font-semibold text-center text-slate-100">{field(app, 'title')}</span>
        <span className="text-xs text-center text-slate-400">
          {stub ? 'Stub — ' : ''}
          {field(app, 'subtitle')}
        </span>
      </button>
    )
  })

  var taskbarPins = [
    {
      id: 'console',
      title: 'Console',
      href: '/console/',
      icon: '/assets/ux-kit/assets/icons/console.svg',
    },
    {
      id: 'home',
      title: 'Desktop',
      icon: '/assets/ux-kit/assets/brand/mark-dark.svg',
      role: 'home',
    },
    {
      id: 'apps',
      title: 'All apps',
      href: '/apps/',
      icon: '/assets/ux-kit/assets/icons/apps.svg',
    },
  ]

  function onTaskbarOpen(item) {
    if (field(item, 'role') === 'home') {
      if (wmReady()) {
        wmCmd({ op: 'dismissFocused' })
      }
      return
    }
    openApp(item)
  }

  function onTaskbarWin(w) {
    if (!wmReady()) {
      return
    }
    var id = field(w, 'id')
    if (field(w, 'minimized') === 'true' || field(w, 'minimized') === true) {
      wmCmd({ op: 'restore', id: id })
    } else {
      wmCmd({ op: 'focus', id: id })
    }
  }

  function dismissNotif(id) {
    var api = has(globalThis, 'clevosNotifications') ? globalThis.clevosNotifications : null
    if (api) {
      api.dismiss(id)
      setNotifs(api.list())
    }
  }

  function refreshNotifs() {
    var api = has(globalThis, 'clevosNotifications') ? globalThis.clevosNotifications : null
    if (api) setNotifs(api.list())
  }

  function openNotif(n) {
    if (n && n.href) {
      var href = str(n.href)
      var kind = str(n.kind)
      if (href.indexOf('/console') === 0 || kind === 'job') {
        openApp({
          id: 'console',
          title: 'Console',
          href: '/console/',
          icon: '/assets/ux-kit/assets/icons/console.svg',
        })
        return
      }
      try {
        globalThis.open(href, '_blank', 'noopener,noreferrer')
      } catch (e) {}
    }
  }

  return (
    <StyleContext src="hooks/client/theme.yaml">
      <Wallpaper>
        <Status title="clevos" live={live} clock={clock} />
        <div className="px-8 pt-8 pb-2">
          <p className="text-sky-400 text-xs tracking-widest uppercase mb-1">CleverTree OS</p>
          <h1 className="text-3xl font-bold tracking-tight m-0">clevos</h1>
          <p className="mt-2 text-slate-400 max-w-xl text-sm">
            Talk to this computer with Console. Open apps stay on the taskbar — including when
            minimized.
          </p>
          {loadErr ? (
            <p className="mt-2 text-amber-400 text-xs">Using built-in apps list ({loadErr})</p>
          ) : null}
        </div>
        <main className="flex-1 px-8 py-6">
          <div className="flex flex-wrap gap-6">{tiles}</div>
        </main>
        <Taskbar
          pins={taskbarPins}
          windows={wins}
          notifications={notifs}
          onOpen={onTaskbarOpen}
          onWin={onTaskbarWin}
          onDismissNotif={dismissNotif}
          onRefreshNotifs={refreshNotifs}
          onOpenNotif={openNotif}
        />
      </Wallpaper>
    </StyleContext>
  )
}
