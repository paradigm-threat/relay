/**
 * ClevOS web error containment — the CleverScript contract (relay-runtime
 * docs/CLEVERSCRIPT.md §4.2) for custom elements and other non-hook code:
 * a failing piece shows a `relay-error-boundary` box in its own place, with the
 * component name, the message and where it came from; the rest of the OS keeps
 * running. Load this before any script that calls `customElements.define`.
 *
 *   ClevosContain.boundary(name, err)      -> HTMLElement (same look as the runtime's)
 *   ClevosContain.show(el, name, err)      -> replace el's content with a boundary
 *   ClevosContain.guard(el, name, fn)      -> run fn (sync or async), contain failures in el
 */
;(function (global) {
  if (global.ClevosContain) return

  function firstFrame(err) {
    var stack = err && typeof err.stack === 'string' ? err.stack : ''
    var lines = stack.split('\n')
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim()
      if (/:\d+:\d+\)?$/.test(l)) return l.indexOf('at ') === 0 ? l : 'at ' + l
    }
    return ''
  }

  function message(err) {
    if (err == null) return 'Unknown error'
    var msg = typeof err === 'string' ? err : err.message != null ? String(err.message) : String(err)
    var frame = firstFrame(err)
    return frame ? msg + '\n' + frame : msg
  }

  function boundary(name, err) {
    var text = message(err)
    var el = document.createElement('div')
    el.className = 'relay-error-boundary'
    el.setAttribute('role', 'alert')
    el.setAttribute('data-error-boundary', name)
    el.setAttribute('data-error-message', text)
    el.style.cssText =
      'display:block;padding:8px;background-color:#ffeeee;color:#cc0000;' +
      'font:12px/1.4 system-ui,sans-serif;border-radius:4px;border:1px solid #cc0000;' +
      'overflow-wrap:anywhere;text-align:left;'
    var lines = text.split('\n').filter(function (l) {
      return l.trim()
    })
    el.appendChild(document.createTextNode('[' + name + '] ' + (lines.shift() || '')))
    lines.forEach(function (line) {
      var row = document.createElement('div')
      row.style.cssText = 'font-family:ui-monospace,monospace;white-space:pre-wrap;'
      row.textContent = line
      el.appendChild(row)
    })
    return el
  }

  function show(el, name, err) {
    try {
      console.error('[clevos-contain] contained <' + name + '> error:', err)
    } catch (_) {}
    if (!el || !el.isConnected) return
    var box = boundary(name, err)
    var host = el.shadowRoot || el
    try {
      host.replaceChildren(box)
    } catch (_) {
      try {
        host.textContent = ''
        host.appendChild(box)
      } catch (_) {}
    }
    try {
      el.setAttribute('data-error-boundary', name)
    } catch (_) {}
  }

  function guard(el, name, fn) {
    try {
      var r = fn()
      if (r && typeof r.then === 'function') {
        return r.then(undefined, function (err) {
          show(el, name, err)
        })
      }
      return r
    } catch (err) {
      show(el, name, err)
    }
  }

  var CALLBACKS = ['connectedCallback', 'attributeChangedCallback', 'adoptedCallback', 'disconnectedCallback']

  function wrapPrototype(proto, tag) {
    CALLBACKS.forEach(function (cb) {
      var orig = proto[cb]
      if (typeof orig !== 'function' || orig.__clevosContained) return
      var wrapped = function () {
        var self = this
        var name = (self && self.localName) || tag
        try {
          var r = orig.apply(self, arguments)
          if (r && typeof r.then === 'function' && cb !== 'disconnectedCallback') {
            r.then(undefined, function (err) {
              show(self, name, withWhere(err, cb))
            })
          }
          return r
        } catch (err) {
          // A detached element has no place to draw; log only.
          if (cb === 'disconnectedCallback') {
            try {
              console.error('[clevos-contain] <' + name + '> ' + cb + ' failed:', err)
            } catch (_) {}
            return
          }
          show(self, name, withWhere(err, cb))
        }
      }
      wrapped.__clevosContained = true
      proto[cb] = wrapped
    })
  }

  function withWhere(err, cb) {
    var e = err instanceof Error ? err : new Error(message(err))
    if (e.message.indexOf(' (in ' + cb + ')') < 0) {
      try {
        e.message = e.message + ' (in ' + cb + ')'
      } catch (_) {}
    }
    return e
  }

  var reg = global.customElements
  if (reg && typeof reg.define === 'function' && !reg.__clevosContained) {
    var define = reg.define.bind(reg)
    reg.define = function (tag, cls, opts) {
      if (cls && cls.prototype) wrapPrototype(cls.prototype, tag)
      return define(tag, cls, opts)
    }
    reg.__clevosContained = true
  }

  global.ClevosContain = { boundary: boundary, show: show, guard: guard, message: message }
})(typeof window !== 'undefined' ? window : globalThis)
