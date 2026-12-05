/**
 * Shell status bar chrome (CleverScript).
 * SPA: All apps opens via callback (no <a href>).
 */
import React from 'react'

function str(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'string') return v
  return '' + v
}

export default function Status(props) {
  var title = str(props && props.title ? props.title : 'clevos')
  var live = props && props.live ? true : false
  var clock = str(props && props.clock ? props.clock : '')
  var onAllApps = props && props.onAllApps ? props.onAllApps : null
  return (
    <header className="cv-status flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-900/80">
      <div className="flex items-center gap-2">
        <img src="/assets/ux-kit/assets/brand/mark-dark.svg" alt="" width={28} height={28} />
        <span className="font-semibold">{title}</span>
        {live ? (
          <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-900 text-emerald-300">
            Live
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        {clock ? <span className="text-xs text-slate-400">{clock}</span> : null}
        <button
          type="button"
          className="text-xs text-sky-400 bg-transparent border-0 cursor-pointer p-0"
          onClick={() => {
            if (onAllApps) onAllApps()
          }}
        >
          All apps
        </button>
      </div>
    </header>
  )
}
