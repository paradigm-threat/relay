/**
 * Shell dock chrome (CleverScript) — pins + running tasks; WM owns restore.
 * SPA: buttons only (no <a href> document navigations).
 */
import React from 'react'

function str(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v
  return '' + v
}

function field(o, key) {
  if (!o || typeof o !== 'object') return ''
  if (Object.keys(o).find((k) => k === key)) return str(o[key])
  return ''
}

export default function Dock(props) {
  var pins = props && props.pins ? props.pins : []
  var windows = props && props.windows ? props.windows : []
  var onOpen = props && props.onOpen ? props.onOpen : null
  var onWin = props && props.onWin ? props.onWin : null

  var pinButtons = pins.map((it) => (
    <button
      key={'pin-' + str(it.id)}
      type="button"
      className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-slate-800 bg-transparent border-0 cursor-pointer"
      onClick={() => {
        if (onOpen) onOpen(it)
      }}
    >
      <img src={str(it.icon)} alt="" width={18} height={18} />
      {str(it.title)}
    </button>
  ))

  var winButtons = windows.map((w) => {
    var min = field(w, 'minimized') === 'true'
    return (
      <button
        key={'win-' + field(w, 'id')}
        type="button"
        title={min ? 'Show ' + field(w, 'title') : field(w, 'title')}
        className={
          'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-slate-800 bg-transparent border-0 cursor-pointer' +
          (min ? ' opacity-60' : '')
        }
        onClick={() => {
          if (onWin) onWin(w)
        }}
      >
        {field(w, 'icon') ? <img src={field(w, 'icon')} alt="" width={18} height={18} /> : null}
        {field(w, 'title')}
      </button>
    )
  })

  return (
    <footer className="cv-dock px-4 py-3 border-t border-slate-800 bg-slate-900/90 flex flex-wrap gap-2">
      {pinButtons}
      {winButtons}
    </footer>
  )
}
