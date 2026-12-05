/**
 * clevos-shell — default client-hook OS route (tip path: clevos-home).
 * Park: clevos.app · chrome modules + apps.json tiles
 * SPA: tiles open via window.clevosWM (no document navigation).
 */
import React, { useState, useEffect } from 'react'
import StyleContext from '@clevertree/style'
import Status from 'hooks/client/chrome/Status.jsx'
import Dock from 'hooks/client/chrome/Dock.jsx'
import Wallpaper from 'hooks/client/chrome/Wallpaper.jsx'

var DEFAULT_APPS = [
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
    subtitle: 'Clevertree SI',
    href: '/chat/',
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

function ensureWmAssets() {
  if (!has(globalThis, 'document')) {
    return
  }
  var doc = globalThis.document
  if (!doc.querySelector('link[data-clevos-wm-css]')) {
    var css = doc.createElement('link')
    css.rel = 'stylesheet'
    css.href = '/assets/clevos-wm.css'
    css.setAttribute('data-clevos-wm-css', '1')
    doc.head.appendChild(css)
  }
  if (!doc.querySelector('link[data-clevos-shell-css]')) {
    var shell = doc.createElement('link')
    shell.rel = 'stylesheet'
    shell.href = '/assets/clevos-shell.css'
    shell.setAttribute('data-clevos-shell-css', '1')
    doc.head.appendChild(shell)
  }
  if (!doc.querySelector('script[data-clevos-wm]')) {
    var s = doc.createElement('script')
    s.src = '/assets/clevos-wm.js'
    s.defer = true
    s.setAttribute('data-clevos-wm', '1')
    doc.head.appendChild(s)
  }
}

function wmReady() {
  return has(globalThis, 'clevosWM') && typeof globalThis.clevosWM.open === 'function'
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

  if (
    field(app, 'native') &&
    has(globalThis, 'clevosHost') &&
    typeof globalThis.clevosHost.launchNative === 'function'
  ) {
    try {
      globalThis.clevosHost.launchNative(field(app, 'native'), field(app, 'nativeHref') || null)
      return
    } catch (e) {}
  }

  if (!wmReady()) {
    // WM script still loading — retry briefly; never fall back to location.href.
    var tries = 0
    var timerId = null
    timerId = setInterval(() => {
      tries = tries + 1
      if (wmReady()) {
        clearInterval(timerId)
        openApp(app)
      } else if (tries > 40) {
        clearInterval(timerId)
      }
    }, 50)
    return
  }

  var width = 860
  var height = 580
  if (id === 'notepad') {
    width = 720
    height = 520
  }
  globalThis.clevosWM.open({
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
  var winsState = useState([])
  var wins = winsState[0]
  var setWins = winsState[1]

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
    var onWm = (ev) => {
      if (ev && ev.detail && ev.detail.windows) {
        setWins(ev.detail.windows)
      } else if (wmReady()) {
        setWins(globalThis.clevosWM.list())
      }
    }
    var onSurface = (ev) => {
      var s = ''
      if (ev && ev.detail && has(ev.detail, 'surface')) {
        s = str(ev.detail.surface)
      }
      if (s === 'chat') {
        openApp({
          id: 'chat',
          title: 'Chat',
          href: '/chat/',
          icon: '/assets/ux-kit/assets/app-tiles/chat-dark.svg',
        })
        if (wmReady()) {
          globalThis.clevosWM.toggleMaximize('chat')
        }
      }
    }
    if (has(globalThis, 'document')) {
      globalThis.document.addEventListener('clevos:wm', onWm)
      globalThis.document.addEventListener('clevos:surface', onSurface)
    }
    if (wmReady()) {
      setWins(globalThis.clevosWM.list())
    }
    // Honor pending ?surface=chat if surface.js already fired before mount.
    try {
      if (
        has(globalThis, 'document') &&
        globalThis.document.documentElement.classList.contains('cv-surface-chat-pending')
      ) {
        onSurface({ detail: { surface: 'chat' } })
        globalThis.document.documentElement.classList.remove('cv-surface-chat-pending')
      }
    } catch (e) {}
    return () => {
      if (has(globalThis, 'document')) {
        globalThis.document.removeEventListener('clevos:wm', onWm)
        globalThis.document.removeEventListener('clevos:surface', onSurface)
      }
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

  var dockPins = [
    { id: 'home', title: 'Home', icon: '/assets/ux-kit/assets/brand/mark-dark.svg', role: 'home' },
    {
      id: 'finder',
      title: 'Finder',
      href: '/finder/',
      icon: '/assets/ux-kit/assets/app-tiles/finder-dark.svg',
    },
    {
      id: 'settings',
      title: 'Settings',
      href: '/settings/',
      icon: '/assets/ux-kit/assets/app-tiles/settings-dark.svg',
    },
  ]

  function onDockOpen(item) {
    if (field(item, 'role') === 'home') {
      if (wmReady() && typeof globalThis.clevosWM.dismissFocused === 'function') {
        globalThis.clevosWM.dismissFocused()
      }
      return
    }
    openApp(item)
  }

  function onDockWin(w) {
    if (!wmReady()) {
      return
    }
    var id = field(w, 'id')
    if (field(w, 'minimized') === 'true') {
      globalThis.clevosWM.restore(id)
    } else {
      globalThis.clevosWM.focus(id)
    }
  }

  function onAllApps() {
    openApp({
      id: 'apps',
      title: 'All apps',
      subtitle: 'Drawer stub',
      href: '/apps/',
      icon: '/assets/ux-kit/assets/brand/mark-dark.svg',
      status: 'stub',
    })
  }

  return (
    <StyleContext src="hooks/client/theme.yaml">
      <Wallpaper>
        <Status title="clevos" live={live} clock={clock} onAllApps={onAllApps} />
        <div className="px-8 pt-8 pb-2">
          <p className="text-sky-400 text-xs tracking-widest uppercase mb-1">CleverScript OS</p>
          <h1 className="text-3xl font-bold tracking-tight m-0">clevos</h1>
          <p className="mt-2 text-slate-400 max-w-xl text-sm">
            Default client-hook shell. Apps open as windows — dock stays mounted. Git desktop ·
            IPFS binaries · live CS edit.
          </p>
          {loadErr ? (
            <p className="mt-2 text-amber-400 text-xs">Using built-in apps list ({loadErr})</p>
          ) : null}
        </div>
        <main className="flex-1 px-8 py-6">
          <div className="flex flex-wrap gap-6">{tiles}</div>
        </main>
        <Dock pins={dockPins} windows={wins} onOpen={onDockOpen} onWin={onDockWin} />
      </Wallpaper>
    </StyleContext>
  )
}
