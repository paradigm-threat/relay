/**
 * clevos-notepad — simple text pad (session state; persist stub).
 */
import React, { useState } from 'react'
import StyleContext from '@clevertree/style'

export default function ClevosNotepad() {
  var textState = useState('')
  var text = textState[0]
  var setText = textState[1]
  var statusState = useState('Ready')
  var status = statusState[0]
  var setStatus = statusState[1]

  function onChange(e) {
    setText(e.target.value)
    setStatus('Editing')
  }

  function onClear() {
    setText('')
    setStatus('Cleared')
  }

  function onSave() {
    // Persist stub: real FS Host / tip write lands later. Session keeps text via useState.
    setStatus('Saved in session (persist stub — no disk yet)')
  }

  return (
    <StyleContext>
      <div className="min-h-screen bg-stone-100 text-stone-900 flex flex-col">
        <header className="flex items-center justify-between px-4 py-3 bg-stone-200 border-b border-stone-300">
          <div>
            <a href="/" className="text-xs text-sky-700 no-underline">
              clevos
            </a>
            <h1 className="text-lg font-semibold m-0">Notepad</h1>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="px-3 py-1 rounded bg-stone-300 hover:bg-stone-400 text-sm border-0 cursor-pointer"
              onClick={onClear}
            >
              Clear
            </button>
            <button
              type="button"
              className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-700 text-white text-sm border-0 cursor-pointer"
              onClick={onSave}
            >
              Save
            </button>
          </div>
        </header>
        <textarea
          className="flex-1 w-full p-4 text-base font-mono border-0 resize-none bg-stone-50 text-stone-900 outline-none"
          value={text}
          onChange={onChange}
          placeholder="Type notes…"
        />
        <footer className="px-4 py-2 text-xs text-stone-500 border-t border-stone-300 bg-stone-200">
          {status}
        </footer>
      </div>
    </StyleContext>
  )
}
