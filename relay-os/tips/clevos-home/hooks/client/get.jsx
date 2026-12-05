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
    icon: '/assets/ux-kit/app-icons/notepad.svg',
  },
  {
    id: 'movies',
    title: 'Movies',
    subtitle: 'fan-edits / Flashback',
    href: 'https://flashbackrepository.org/',
    icon: '/assets/ux-kit/app-icons/movies.svg',
  },
  {
    id: 'chat',
    title: 'Chat',
    subtitle: 'Clevertree SI',
    href: '/chat/',
    icon: '/assets/ux-kit/app-icons/chat.svg',
  },
  {
    id: 'finder',
    title: 'Finder',
    subtitle: 'Git + IPFS files',
    href: '/finder/',
    icon: '/assets/ux-kit/app-icons/finder.svg',
  },
  {
    id: 'settings',
    title: 'Settings',
    subtitle: 'IPFS + prefs',
    href: '/settings/',
    icon: '/assets/ux-kit/app-icons/settings.svg',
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

function clockNow() {
  try {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch (e) {
    return ''
  }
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

  useEffect(function () {
    fetch('/apps.json')
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error('apps.json ' + resp.status)
        }
        return resp.json()
      })
      .then(function (data) {
        if (data && data.length > 0) {
          setApps(data)
        }
      })
      .catch(function (e) {
        setLoadErr(str(e && e.message ? e.message : e))
      })
  }, [])

  useEffect(function () {
    try {
      if (typeof window !== 'undefined' && window.clevosLive && window.clevosLive.active) {
        setLive(true)
      }
    } catch (e) {}
    var id = setInterval(function () {
      setClock(clockNow())
    }, 30000)
    return function () {
      clearInterval(id)
    }
  }, [])

  var tiles = []
  var i = 0
  while (i < apps.length) {
    var app = apps[i]
    var stub = str(app.status) === 'stub'
    tiles.push(
      <a
        key={str(app.id)}
        href={str(app.href)}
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
          src={str(app.icon)}
          alt=""
          width={72}
          height={72}
          className="rounded-2xl shadow"
          style={{ borderRadius: '22%' }}
        />
        <span className="text-xs font-semibold text-center text-slate-100">{str(app.title)}</span>
        <span className="text-[10px] text-center text-slate-400">
          {stub ? 'Stub — ' : ''}
          {str(app.subtitle)}
        </span>
      </a>
    )
    i = i + 1
  }

  var dockItems = [
    { id: 'home', title: 'Home', href: '/', icon: '/assets/ux-kit/app-icons/home.svg' },
    { id: 'finder', title: 'Finder', href: '/finder/', icon: '/assets/ux-kit/app-icons/finder.svg' },
    { id: 'settings', title: 'Settings', href: '/settings/', icon: '/assets/ux-kit/app-icons/settings.svg' },
  ]

  return (
    <StyleContext>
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
