/**
 * clevos-notepad — thin CleverScript host.
 * Editor is native/WASM via <clevos-notepad>; do not reimplement in CS.
 */
import React, { useEffect, useState } from 'react'
import StyleContext from '@clevertree/style'

export default function ClevosNotepad() {
  // Form factor comes from the web detector (clevos-profile.js), the same
  // desktop|mobile|tv values the Rust cores and native apps use.
  var [form, setForm] = useState('desktop')
  useEffect(function () {
    if (!document.querySelector('script[data-clevos-notepad]')) {
      var s = document.createElement('script')
      s.src = '/assets/components/notepad/clevos-notepad-element.js'
      s.defer = true
      s.setAttribute('data-clevos-notepad', '1')
      document.head.appendChild(s)
    }
    function upd() {
      try {
        var prof = window.clevosProfile
        if (prof && prof.formFactor && prof.detect) {
          var ff = prof.formFactor(prof.detect())
          if (ff === 'mobile' || ff === 'tv' || ff === 'desktop') setForm(ff)
        }
      } catch (e) {}
    }
    upd()
    window.addEventListener('clevos:profile', upd)
    return function () {
      window.removeEventListener('clevos:profile', upd)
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
          <clevos-notepad form={form} style={{ flex: 1, minHeight: '100%' }} />
        </div>
      </div>
    </StyleContext>
  )
}
