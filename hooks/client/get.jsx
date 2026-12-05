/**
 * clevos-home — CleverScript OS desktop icons (Profile C).
 * Park target: clevos.app
 */
import React, { useState, useEffect } from 'react'
import StyleContext from '@clevertree/style'

var DEFAULT_APPS = [
  {
    id: 'notepad',
    title: 'Notepad',
    subtitle: 'Simple text pad',
    href: '/notepad/',
    badge: 'N',
  },
  {
    id: 'movies',
    title: 'Movies',
    subtitle: 'fan-edits / Flashback',
    href: 'https://flashbackrepository.org/',
    badge: 'M',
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

export default function ClevosHome() {
  var appsState = useState(DEFAULT_APPS)
  var apps = appsState[0]
  var setApps = appsState[1]
  var errState = useState('')
  var loadErr = errState[0]
  var setLoadErr = errState[1]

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

  var tiles = []
  var i = 0
  while (i < apps.length) {
    var app = apps[i]
    tiles.push(
      <a
        key={str(app.id)}
        href={str(app.href)}
        className="flex flex-col items-center gap-2 p-4 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-600 no-underline text-inherit w-28"
      >
        <div className="w-14 h-14 rounded-2xl bg-sky-600 flex items-center justify-center text-2xl font-bold text-white">
          {str(app.badge)}
        </div>
        <span className="text-sm font-semibold text-center text-slate-100">{str(app.title)}</span>
        <span className="text-xs text-center text-slate-400">{str(app.subtitle)}</span>
      </a>
    )
    i = i + 1
  }

  return (
    <StyleContext>
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="px-8 pt-10 pb-4">
          <p className="text-sky-400 text-sm tracking-widest uppercase mb-1">CleverScript OS</p>
          <h1 className="text-4xl font-bold tracking-tight">clevos</h1>
          <p className="mt-2 text-slate-400 max-w-xl">
            Tip apps on a lean web desktop. Production park: clevos.app
          </p>
          {loadErr ? (
            <p className="mt-2 text-amber-400 text-xs">Using built-in apps list ({loadErr})</p>
          ) : null}
        </header>
        <main className="flex-1 px-8 py-6">
          <div className="flex flex-wrap gap-6">{tiles}</div>
        </main>
        <footer className="px-8 py-4 text-xs text-slate-500 border-t border-slate-800">
          Profile C — web fullscreen. Movies opens fan-edits (ExternalPlay on some hosts).
        </footer>
      </div>
    </StyleContext>
  )
}
