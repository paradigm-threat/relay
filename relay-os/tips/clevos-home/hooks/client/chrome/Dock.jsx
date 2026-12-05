/**
 * Shell dock chrome (CleverScript) — light UI; WM owns window restore.
 */
import React from 'react'

function str(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v
  return '' + v
}

export default function Dock(props) {
  var items = props && props.items ? props.items : []
  var buttons = []
  var i = 0
  while (i < items.length) {
    var it = items[i]
    buttons.push(
      <a
        key={str(it.id)}
        href={str(it.href)}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs no-underline text-slate-200 hover:bg-slate-800"
      >
        {it.icon ? <img src={str(it.icon)} alt="" width={18} height={18} /> : null}
        {str(it.title)}
      </a>
    )
    i = i + 1
  }
  return (
    <footer className="px-4 py-3 border-t border-slate-800 bg-slate-900/90 flex flex-wrap gap-2">
      {buttons}
    </footer>
  )
}
