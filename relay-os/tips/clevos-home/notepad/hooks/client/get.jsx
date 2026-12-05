/**
 * clevos-notepad — thin CleverScript host.
 * Editor is native/WASM via <clevos-notepad>; do not reimplement in CS.
 */
import React, { useEffect } from 'react'
import StyleContext from '@clevertree/style'

export default function ClevosNotepad() {
  useEffect(function () {
    if (!document.querySelector('script[data-clevos-notepad]')) {
      var s = document.createElement('script')
      s.src = '/assets/clevos-notepad-element.js'
      s.defer = true
      s.setAttribute('data-clevos-notepad', '1')
      document.head.appendChild(s)
    }
  }, [])

  return (
    <StyleContext>
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="flex items-center justify-between px-4 py-2 border-b border-slate-700 bg-slate-900">
          <a href="/" className="text-xs text-sky-400 no-underline">
            ← Home
          </a>
          <span className="text-xs text-slate-400">Native / WASM Notepad</span>
        </header>
        <div className="flex-1 min-h-0" style={{ display: 'flex' }}>
          <clevos-notepad style={{ flex: 1, minHeight: '100%' }} />
        </div>
      </div>
    </StyleContext>
  )
}
