/**
 * clevos-shell — default client-hook OS route (tip path: clevos-home).
 * Park: clevos.app · chrome modules + apps.json tiles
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

function pad2(n) {
  if (n < 10) {
    return '0' + n
  }
  return '' + n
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

  var tiles = apps.map((app) => {
    var stub = field(app, 'status') === 'stub'
    return (
      <a
        key={field(app, 'id')}
        href={field(app, 'href')}
        className={
          'relative flex flex-col items-center gap-2 p-3 rounded-xl no-underline text-inherit w-28 border border-transparent hover:border-slate-500 hover:bg-slate-800/60' +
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
      </a>
    )
  })

  var dockItems = [
    { id: 'home', title: 'Home', href: '/', icon: '/assets/ux-kit/assets/brand/mark-dark.svg' },
    { id: 'finder', title: 'Finder', href: '/finder/', icon: '/assets/ux-kit/assets/app-tiles/finder-dark.svg' },
    { id: 'settings', title: 'Settings', href: '/settings/', icon: '/assets/ux-kit/assets/app-tiles/settings-dark.svg' },
  ]

  return (
    <StyleContext src="hooks/client/theme.yaml">
      <Wallpaper>
        <Status title="clevos" live={live} clock={clock} />
        <div className="px-8 pt-8 pb-2">
          <p className="text-sky-400 text-xs tracking-widest uppercase mb-1">CleverScript OS</p>
          <h1 className="text-3xl font-bold tracking-tight m-0">clevos</h1>
          <p className="mt-2 text-slate-400 max-w-xl text-sm">
            Default client-hook shell. Git desktop · IPFS binaries · live CS edit.
          </p>
          {loadErr ? (
            <p className="mt-2 text-amber-400 text-xs">Using built-in apps list ({loadErr})</p>
          ) : null}
        </div>
        <main className="flex-1 px-8 py-6">
          <div className="flex flex-wrap gap-6">{tiles}</div>
        </main>
        <Dock items={dockItems} />
      </Wallpaper>
    </StyleContext>
  )
}
