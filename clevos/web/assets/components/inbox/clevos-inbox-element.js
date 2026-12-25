;(function () {
  'use strict'

  if (customElements.get('clevos-inbox')) return
  const base = new URL('.', document.currentScript.src)
  const client = import(new URL('inbox-client.mjs', base))
  const preview = import(new URL('mail-preview.mjs', base))
  const remoteContentKey = 'clevos.inbox.remote-content.v1'
  const autoReadKey = 'clevos.inbox.auto-read.v1'
  const APPROVE_PAGE = 'https://api.clevertree.chat/approve'

  async function renderMarkdown(text) {
    if (!window.ClevertreeSiMarkdown) {
      await import(new URL('../../clevertree-room/ct-builtins.js', base))
    }
    return window.ClevertreeSiMarkdown.render(text, { widgets: false })
  }
  const APPROVAL_INTERVAL = 2500
  const APPROVAL_RETRY_INTERVAL = 8000
  const WAITING_FOR_APPROVAL = 'Waiting for approval. Inbox will connect automatically.'

  function node(tag, text, className) {
    const el = document.createElement(tag)
    el.textContent = text
    if (className) el.className = className
    return el
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const href = new URL(src, document.baseURI).href
      const existing = [...document.scripts].find((script) => script.src === href)
      const finish = (script) => {
        script.dataset.loaded = '1'
        resolve()
      }
      if (existing) {
        if (existing.dataset.loaded === '1') return resolve()
        existing.addEventListener('load', () => finish(existing), { once: true })
        existing.addEventListener('error', () => reject(new Error(src)), { once: true })
        // Page scripts that already ran never fire load again.
        const settled = () => {
          if (existing.dataset.loaded === '1') return
          const entry = performance.getEntriesByName(href).find((item) => item.responseEnd > 0)
          if (document.readyState !== 'loading' && entry) finish(existing)
        }
        settled()
        document.addEventListener('readystatechange', settled)
        window.addEventListener('load', settled, { once: true })
        return
      }
      const script = document.createElement('script')
      script.src = src
      script.onload = () => finish(script)
      script.onerror = () => reject(new Error(src))
      document.head.append(script)
    })
  }

  function adoptStyles(root, href) {
    if ([...root.querySelectorAll('link[rel="stylesheet"]')].some((link) => link.href === new URL(href, document.baseURI).href)) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    root.append(link)
  }

  class ClevosInbox extends HTMLElement {
    #token = ''
    #challenge = ''
    #proof = ''
    #expiry = null
    #approvalTimer = null
    #approvalDeadline = 0
    #session = 0
    #read = 0
    #rows = []
    #listScroll = 0
    #marking = new Set()
    #mailRevision = 0
    #selection = null
    #view = 'inbox'
    #available = false
    #canWrite = false
    #busy = false
    #mac = Boolean(window.__TAURI__?.core?.invoke && navigator.platform.startsWith('Mac'))
    #remembered = false
    #fleetMounted = false
    #cornersRounded = false
    #mcpPoll = null
    #mcpServices = []
    #mcpSelected = ''
    #mcpLoad = 0
    #root = this.attachShadow({ mode: 'open' })

    connectedCallback() {
      this.hideHostTitlebar()
      this.roundNativeCorners()
      if (this.#root.childElementCount) {
        if (this.#mac) void this.reconnect()
        return
      }
      this.#root.innerHTML = `
        <main class="inbox">
          <h1 class="sr-only">Inbox &amp; Fleet Manager</h1>
          <header class="window-bar" data-tauri-drag-region="deep">
            <div class="app-tabs" role="tablist" aria-label="Fleet OS">
              <button type="button" role="tab" id="tab-inbox" data-view="inbox" aria-controls="view-inbox" aria-selected="true">Inbox</button>
              <button type="button" role="tab" id="tab-mcp" data-view="mcp" aria-controls="view-mcp" aria-selected="false">MCP</button>
              <button type="button" role="tab" id="tab-fleet" data-view="fleet" aria-controls="view-fleet" aria-selected="false">Fleet</button>
              <button type="button" role="tab" id="tab-settings" data-view="settings" aria-controls="view-settings" aria-selected="false">Settings</button>
            </div>
            <div class="window-title">Inbox &amp; Fleet Manager</div>
            <div class="window-controls" aria-label="Window">
              <button type="button" data-window="minimize" aria-label="Minimize">−</button>
              <button type="button" data-window="maximize" aria-label="Maximize">□</button>
              <button type="button" data-window="close" aria-label="Close">×</button>
            </div>
          </header>
          <p class="error" role="alert"></p>
          <section class="view" id="view-inbox" role="tabpanel" aria-labelledby="tab-inbox">
            <section class="mail" aria-label="Mailbox">
              <header class="filters" aria-label="Inbox controls" hidden>
                <label for="sources">Source</label>
                <select id="sources"><option value="">All inboxes</option></select>
                <label for="state">Status</label>
                <select id="state">
                  <option value="">All messages</option><option value="unread">Unread</option>
                  <option value="read">Read</option>
                </select>
                <div class="actions" hidden>
                  <button type="button" data-action="refresh">Refresh</button>
                </div>
              </header>
              <div class="panes">
                <section class="messages" aria-labelledby="message-list-title">
                  <h2 id="message-list-title" class="sr-only">Messages</h2>
                  <p id="mail-closed" class="mail-closed">Private mail stays closed until you connect.</p>
                  <div id="message-list" hidden>
                    <ul class="rows"></ul>
                    <p class="empty" hidden>No messages match these filters.</p>
                  </div>
                </section>
                <section class="reader" aria-label="Authentication" tabindex="-1">
                  <button type="button" class="back" hidden>Back to messages</button>
                  <section class="connect" aria-labelledby="auth-title">
                    <h2 id="auth-title">Authentication</h2>
                    <p>Personal mail stays private. Enter an enrolled authenticator code here, or approve with the Relay passkey on the approval page. MCP endpoints stay available on the MCP tab without signing in.</p>
                    <div class="connect-row" id="sign-in">
                      <button type="button" data-action="passkey">Connect with a passkey or authenticator</button>
                      <button type="button" data-action="resume" hidden>Retry reconnect</button>
                    </div>
                    <div id="remember-option" hidden>
                      <label><input type="checkbox" id="remember" checked aria-describedby="remember-help"> Remember this Mac</label>
                      <p id="remember-help">Reconnect for up to 30 days using macOS Keychain. Disconnect removes remembered access.</p>
                    </div>
                    <section id="passkey-request" aria-label="Inbox approval" hidden>
                      <form id="totp-approve">
                        <label for="totp-account">Administrator account</label>
                        <input id="totp-account" name="account" autocomplete="username" required>
                        <label for="totp-code">Authenticator or recovery code</label>
                        <input id="totp-code" name="code" inputmode="numeric" autocomplete="one-time-code" required>
                        <div class="connect-row">
                          <button type="submit" data-action="approve-totp">Approve with authenticator</button>
                        </div>
                      </form>
                      <p>Or open <a id="approve-home" href="${APPROVE_PAGE}">${APPROVE_PAGE}</a> and enter request <strong id="passkey-id"></strong> to approve with a passkey.</p>
                      <div class="connect-row">
                        <a id="passkey-link" target="_blank" rel="noopener noreferrer">Open approval page</a>
                        <button type="button" data-action="copy-link">Copy approval link</button>
                        <button type="button" data-action="redeem">Check now</button>
                        <button type="button" data-action="cancel-passkey">Start over</button>
                      </div>
                    </section>
                  </section>
                  <div class="detail" hidden></div>
                </section>
              </div>
            </section>
          </section>
          <section class="view mcp-view" id="view-mcp" role="tabpanel" aria-labelledby="tab-mcp" hidden>
            <div class="mcp-panes">
              <section class="mcp-endpoints" aria-labelledby="mcp-endpoints-title">
                <h2 id="mcp-endpoints-title">Endpoints</h2>
                <p id="mcp-registry-status" class="meta">Loading registered MCP services…</p>
                <div id="mcp-endpoints" class="mcp-list" role="listbox" aria-label="Registered MCP endpoints"></div>
              </section>
              <section class="mcp-commands" aria-labelledby="mcp-commands-title">
                <h2 id="mcp-commands-title">Commands</h2>
                <p id="mcp-command-status" class="meta">Select an endpoint to list its commands.</p>
                <div id="mcp-commands" class="mcp-list" aria-live="polite"></div>
              </section>
            </div>
          </section>
          <section class="view fleet-view" id="view-fleet" role="tabpanel" aria-labelledby="tab-fleet" hidden>
            <div id="fleet-root"></div>
          </section>
          <section class="view settings-view" id="view-settings" role="tabpanel" aria-labelledby="tab-settings" hidden>
            <section class="settings-panel" id="settings-panel">
              <p id="account-status">Not signed in. MCP endpoints stay available on the MCP tab.</p>
              <label><input type="checkbox" id="auto-read"> Mark as read when opened</label>
              <label><input type="checkbox" id="remote-content" aria-describedby="remote-help"> Load remote content</label>
              <p id="remote-help">Applies to all senders on this device. Loading remote content can tell senders you opened a message.</p>
              <div class="connect-row">
                <button type="button" data-action="disconnect" hidden>Disconnect inbox</button>
              </div>
              <h2>Fleet session</h2>
              <p>Fleet reads need no login. Writes appear only for an account with fleet.manage.</p>
              <div id="fleet-session"></div>
            </section>
          </section>
          <p class="status" role="status" aria-atomic="true">Connect with a passkey or authenticator to open private mail.</p>
        </main>`
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = new URL('inbox.css', base)
      this.#root.prepend(css)
      this.$('[data-action="passkey"]').addEventListener('click', () => void this.beginPasskey())
      this.$('#totp-approve').addEventListener('submit', event => {
        event.preventDefault()
        void this.approveTotp()
      })
      this.$('[data-action="redeem"]').addEventListener('click', () => void this.checkApproval())
      this.$('[data-action="cancel-passkey"]').addEventListener('click', () => this.disconnect())
      this.$('[data-action="copy-link"]').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(this.$('#passkey-link').href)
          this.status('Approval link copied.')
        } catch {
          this.error('Could not copy the link. Open the approval page to continue.')
        }
      })
      this.$('#passkey-link').addEventListener('click', event => {
        const invoke = window.__TAURI__?.core?.invoke
        if (!invoke) return
        event.preventDefault()
        void invoke('open_inbox_passkey', { challengeId: this.#challenge }).catch(() => {
          this.error('Could not open the browser. Open the approval page and approve with a passkey or authenticator code.')
        })
      })
      this.$('[data-action="refresh"]').addEventListener('click', () => void this.refresh())
      this.$('[data-action="disconnect"]').addEventListener('click', () => void this.signOut())
      this.$('[data-action="resume"]').addEventListener('click', () => void this.reconnect())
      this.$('#remember-option').hidden = !this.#mac
      const messages = this.$('.messages')
      messages.addEventListener('scroll', () => {
        if (messages.getClientRects().length) this.#listScroll = messages.scrollTop
      })
      this.$('#sources').addEventListener('change', () => this.renderMessages())
      const autoRead = this.$('#auto-read')
      try {
        autoRead.checked = localStorage.getItem(autoReadKey) === '1'
      } catch { /* Keep auto-read off where storage is unavailable. */ }
      autoRead.addEventListener('change', () => {
        try {
          localStorage.setItem(autoReadKey, autoRead.checked ? '1' : '0')
        } catch {
          this.error('The auto-read setting could not be saved on this device.')
        }
      })
      const remote = this.$('#remote-content')
      try {
        remote.checked = localStorage.getItem(remoteContentKey) === '1'
      } catch { /* Remain blocked where storage is unavailable. */ }
      remote.addEventListener('change', () => {
        try {
          localStorage.setItem(remoteContentKey, remote.checked ? '1' : '0')
        } catch {
          this.error('The remote content setting could not be saved on this device.')
        }
        this.renderReader()
      })
      this.$('#state').addEventListener('change', () => this.renderMessages())
      for (const tab of this.#root.querySelectorAll('[data-view]')) {
        tab.addEventListener('click', () => this.showView(tab.dataset.view))
      }
      for (const button of this.#root.querySelectorAll('[data-window]')) {
        button.addEventListener('click', () => this.windowAction(button.dataset.window))
      }
      this.$('.back').addEventListener('click', () => {
        const selected = this.#selection?.id
        this.#selection = null
        this.#read++
        this.renderMessages()
        this.renderReader()
        const rows = [...this.$('.rows').querySelectorAll('button')]
        ;(rows.find(row => row.dataset.messageId === selected) || rows[0] || this.$('#state')).focus()
      })
      this.controls()
      this.renderReader()
      if (this.#mac) void this.reconnect()
    }

    disconnectedCallback() {
      this.stopMcpPoll()
      if (this.#root.childElementCount) this.disconnect(false)
    }

    $(selector) {
      return this.#root.querySelector(selector)
    }

    status(text) {
      const status = this.$('.status')
      if (status.textContent !== text) status.textContent = text
    }

    error(text = '') {
      this.$('.error').textContent = text
    }

    controls() {
      this.$('.connect').hidden = this.#available
      this.$('.detail').hidden = !this.#available
      this.$('#passkey-request').hidden = !this.#proof
      this.$('#sign-in').hidden = Boolean(this.#challenge)
      this.$('#remember').disabled = this.#busy || Boolean(this.#challenge)
      this.$('[data-action="resume"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('.filters').hidden = !this.#available
      this.$('.actions').hidden = !this.#available
      this.$('#mail-closed').hidden = this.#available
      this.$('#message-list').hidden = !this.#available
      this.$('[data-action="disconnect"]').hidden = !this.#available
      this.$('#auto-read').disabled = !this.#canWrite
      this.$('[data-action="passkey"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('[data-action="redeem"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('[data-action="approve-totp"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('#totp-account').disabled = this.#busy
      this.$('#totp-code').disabled = this.#busy
      this.$('[data-action="refresh"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('#account-status').textContent = this.#available
        ? (this.#canWrite ? 'Signed in. This inbox session can mark messages read or unread.' : 'Signed in. This inbox session is read-only.')
        : 'Not signed in. MCP endpoints stay available on the MCP tab.'
      this.$('.reader').setAttribute('aria-label', this.#available ? 'Message detail' : 'Authentication')
    }

    showView(view) {
      this.#view = ['mcp', 'fleet', 'settings'].includes(view) ? view : 'inbox'
      for (const name of ['inbox', 'mcp', 'fleet', 'settings']) {
        this.$('#tab-' + name).setAttribute('aria-selected', String(this.#view === name))
        this.$('#view-' + name).hidden = this.#view !== name
      }
      if (this.#view === 'mcp') this.startMcpPoll()
      else this.stopMcpPoll()
      if (this.#view === 'fleet') void this.mountFleet()
      if (this.#view === 'settings') void this.mountFleetSession()
    }

    roundNativeCorners() {
      if (!window.__TAURI__ || !/Linux/.test(navigator.userAgent) || this.#cornersRounded) return
      this.#cornersRounded = true
      document.documentElement.classList.add('tauri-round')
      const sync = async () => {
        const current = window.__TAURI__?.window?.getCurrentWindow?.()
        let maximized = false
        try { maximized = Boolean(await current?.isMaximized?.()) } catch { /* Keep the rounded corners. */ }
        document.documentElement.classList.toggle('is-maximized', maximized)
      }
      window.addEventListener('resize', () => { void sync() })
      void sync()
    }

    hideHostTitlebar() {
      const win = this.closest('.cv-win') || window.frameElement?.closest?.('.cv-win')
      const bar = win?.querySelector?.('.cv-win-titlebar')
      if (bar) bar.hidden = true
    }

    windowAction(action) {
      const invoke = window.__TAURI__?.core?.invoke
      if (invoke) return invoke('inbox_window', { action })
      const native = window.__TAURI__?.window?.getCurrentWindow?.()
      if (native) {
        if (action === 'close') return native.close()
        if (action === 'minimize') return native.minimize()
        if (action === 'maximize') return native.toggleMaximize()
      }
      const host = window.parent !== window ? window.parent : window
      const wm = host.clevosWM || host.clevosWm
      const win = this.closest('.cv-win') || window.frameElement?.closest?.('.cv-win')
      const id = win?.dataset?.winId
      if (wm && id) {
        if (action === 'close' && typeof wm.close === 'function') return wm.close(id)
        if (action === 'minimize' && typeof wm.minimize === 'function') return wm.minimize(id)
        if (action === 'maximize' && typeof wm.toggleMaximize === 'function') return wm.toggleMaximize(id)
      }
      if (action === 'close') window.close()
      if (action === 'maximize') {
        if (document.fullscreenElement) void document.exitFullscreen()
        else void document.documentElement.requestFullscreen?.()
      }
    }

    async publicCall(tool, args = {}) {
      const response = await fetch('https://api.clevertree.chat/mcp', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      })
      const envelope = await response.json()
      const text = envelope?.result?.content?.find(item => item.type === 'text')?.text
      const data = envelope?.result?.structuredContent || (text ? JSON.parse(text) : null)
      if (!response.ok || envelope.error || !data || data.ok === false) {
        throw new Error(data?.error || envelope?.error?.message || 'Public read failed')
      }
      return data
    }

    startMcpPoll() {
      this.stopMcpPoll()
      void this.loadMcpBrowser()
      this.#mcpPoll = setInterval(() => { void this.loadMcpBrowser() }, 15000)
    }

    stopMcpPoll() {
      if (this.#mcpPoll) clearInterval(this.#mcpPoll)
      this.#mcpPoll = null
      this.#mcpLoad++
    }

    accessLabel(access) {
      if (access === 'public' || access === 'read-only') return 'public / read-only'
      return 'needs auth'
    }

    renderMcpEndpoints() {
      const list = this.$('#mcp-endpoints')
      const active = this.#root.activeElement?.dataset.serviceId
      list.replaceChildren(...this.#mcpServices.map(service => {
        const button = node('button', '', 'mcp-row')
        button.type = 'button'
        button.dataset.serviceId = service.id
        button.setAttribute('role', 'option')
        button.setAttribute('aria-selected', String(service.id === this.#mcpSelected))
        if (service.id === this.#mcpSelected) button.setAttribute('aria-current', 'true')
        button.append(
          node('span', service.label || service.id || 'Service', 'subject'),
          node('span', service.id || '', 'meta'),
          node('span', service.endpoint || '', 'meta'),
          node('span', service.authentication || '', 'meta'),
        )
        button.addEventListener('click', () => {
          if (this.#mcpSelected === service.id) return
          this.#mcpSelected = service.id
          this.renderMcpEndpoints()
          void this.loadMcpCommands()
        })
        return button
      }))
      if (active) list.querySelector(`[data-service-id="${CSS.escape(active)}"]`)?.focus({ preventScroll: true })
    }

    renderMcpCommands(result) {
      const host = this.$('#mcp-commands')
      const tools = result?.tools || []
      if (!tools.length) {
        host.replaceChildren(node('p', result?.remote_error ? 'No registry commands are published for this endpoint.' : 'This endpoint published no commands.', 'meta'))
        return
      }
      host.replaceChildren(...tools.map(tool => {
        const row = node('div', '', 'mcp-command')
        row.append(
          node('span', tool.name || 'command', 'subject'),
          node('span', tool.description || 'No description published.', 'meta'),
          node('span', this.accessLabel(tool.access), 'state'),
        )
        return row
      }))
    }

    async loadMcpBrowser() {
      if (this.#view !== 'mcp') return
      const load = ++this.#mcpLoad
      const registry = this.$('#mcp-registry-status')
      try {
        const listed = await this.publicCall('list_mcp_services')
        if (load !== this.#mcpLoad || this.#view !== 'mcp') return
        this.#mcpServices = listed.services || []
        if (!this.#mcpServices.some(service => service.id === this.#mcpSelected)) {
          this.#mcpSelected = this.#mcpServices[0]?.id || ''
        }
        registry.textContent = `${this.#mcpServices.length} registered endpoints`
        this.renderMcpEndpoints()
        await this.loadMcpCommands(load)
      } catch {
        if (load !== this.#mcpLoad || this.#view !== 'mcp') return
        registry.textContent = 'Registered MCP services are unavailable right now.'
        this.$('#mcp-endpoints').replaceChildren()
        this.$('#mcp-command-status').textContent = 'Command listing is unavailable right now.'
        this.$('#mcp-commands').replaceChildren()
      }
    }

    async loadMcpCommands(load = ++this.#mcpLoad) {
      const status = this.$('#mcp-command-status')
      if (!this.#mcpSelected) {
        status.textContent = 'Select an endpoint to list its commands.'
        this.$('#mcp-commands').replaceChildren()
        return
      }
      status.textContent = 'Loading commands…'
      try {
        const result = await this.publicCall('list_mcp_service_tools', { service_id: this.#mcpSelected })
        if (load !== this.#mcpLoad || this.#view !== 'mcp') return
        const updated = result.updated_at ? new Date(result.updated_at).toLocaleTimeString() : new Date().toLocaleTimeString()
        const source = result.source === 'live' ? 'live tools/list' : 'registry fallback'
        const failure = result.remote_error ? ` · ${result.remote_error}` : ''
        status.textContent = `${result.count || 0} commands · ${source} · updated ${updated}${failure}`
        this.renderMcpCommands(result)
      } catch (error) {
        if (load !== this.#mcpLoad || this.#view !== 'mcp') return
        status.textContent = error.message || 'This endpoint is unreachable.'
        this.$('#mcp-commands').replaceChildren()
      }
    }

    async mountFleet() {
      if (this.#fleetMounted) return
      const root = this.$('#fleet-root')
      try {
        await loadScript('/assets/clevos-mcp-session.js')
        await loadScript('/assets/clevos-signin.js')
        await loadScript('/assets/clevos-room-mount.js')
        await loadScript('/assets/clevos-fleet-hook.js')
        if (!window.clevosFleetHook) throw new Error('Fleet view unavailable')
        adoptStyles(this.#root, '/assets/clevertree-room/tokens.css')
        adoptStyles(this.#root, '/assets/clevertree-room/clevertree-room.css')
        await window.clevosFleetHook.mount(root, { showMeshLog: true, hideTitle: true })
        this.#fleetMounted = true
      } catch {
        root.replaceChildren(node('p', 'Fleet reads are unavailable right now.', 'meta'))
      }
    }

    async mountFleetSession() {
      const host = this.$('#fleet-session')
      if (host.childElementCount) return
      try {
        await loadScript('/assets/clevos-mcp-session.js')
        await loadScript('/assets/clevos-signin.js')
        host.append(document.createElement('clevos-signin'))
      } catch {
        host.replaceChildren(node('p', 'Fleet sign-in is unavailable right now.', 'meta'))
      }
    }

    disconnect(focus = true) {
      this.#session++
      this.#read++
      clearTimeout(this.#expiry)
      clearTimeout(this.#approvalTimer)
      this.#token = ''
      this.#remembered = false
      this.#challenge = ''
      this.#proof = ''
      this.$('#passkey-link').removeAttribute('href')
      this.$('#passkey-id').textContent = ''
      this.$('#totp-account').value = ''
      this.$('#totp-code').value = ''
      this.#available = false
      this.#canWrite = false
      this.#busy = false
      this.#rows = []
      this.#listScroll = 0
      this.#marking.clear()
      this.#selection = null
      this.$('#state').value = ''
      this.$('#sources').replaceChildren(new Option('All inboxes', ''))
      this.$('.rows').replaceChildren()
      this.renderReader()
      this.error()
      this.status('Connect with a passkey or authenticator to open private mail.')
      this.controls()
      this.showView('inbox')
      if (focus) this.$('[data-action="passkey"]').focus()
    }

    fail(error, initial = false) {
      if (!initial && error.status === 401 && this.#remembered) {
        this.expireSession()
        return
      }
      if (initial || error.status === 401) this.disconnect()
      this.error(error.message || 'The inbox request failed. Try again.')
    }

    async reconnect() {
      if (!this.#mac || this.#busy || this.#challenge || this.#token) return
      const session = this.#session
      const retry = this.$('[data-action="resume"]')
      this.#busy = true
      this.error()
      this.status('Checking remembered access…')
      this.controls()
      try {
        const result = await this.call('resume')
        if (session !== this.#session) return
        if (!result.access_token || result.role !== 'inbox_mail_reader') throw new Error('Relay did not grant mailbox access.')
        if (this.#root.activeElement === retry) this.$('[data-action="passkey"]').focus()
        retry.hidden = true
        await this.acceptSession({ ...result, remembered_mac: true })
      } catch (error) {
        if (session !== this.#session) return
        retry.hidden = [404, 410].includes(error.status)
        if (retry.hidden && this.#root.activeElement === retry) this.$('[data-action="passkey"]').focus()
        this.status('Connect with a passkey or authenticator to open private mail.')
        if (error.status !== 404) this.error(error.message)
      } finally {
        if (session === this.#session) {
          this.#busy = false
          this.controls()
        }
      }
    }

    async signOut() {
      const remembered = this.#remembered
      this.disconnect()
      if (!remembered) return
      const session = this.#session
      this.#busy = true
      this.controls()
      try {
        const result = await this.call('forget')
        if (session !== this.#session) return
        if (result.relay_revoked === false) {
          this.error('This Mac forgot your sign-in. Revoke its remaining access on the Relay approval page.')
        }
      } catch (error) {
        if (session !== this.#session) return
        this.$('[data-action="resume"]').hidden = false
        this.error('Inbox could not remove the Keychain credential. Revoke this Mac on the Relay approval page.')
      } finally {
        if (session === this.#session) {
          this.#busy = false
          this.controls()
        }
      }
    }

    expireSession() {
      const remembered = this.#remembered
      const focus = this.#root.activeElement
      const restoreFocus = this.$('.mail').contains(focus) || this.$('.actions').contains(focus)
      this.disconnect(restoreFocus)
      if (remembered) void this.reconnect()
      else this.error('Your Relay session expired. Connect with a passkey or authenticator.')
    }

    async call(operation, args) {
      const token = this.#token
      const { createMailClient } = await client
      const invoke = window.__TAURI__?.core?.invoke
      return createMailClient({ invoke })(operation, args, token)
    }

    async beginPasskey() {
      if (this.#busy || this.#challenge) return
      const session = this.#session
      this.#busy = true
      this.error()
      this.$('[data-action="resume"]').hidden = true
      this.status('Requesting approval…')
      this.controls()
      try {
        const result = await this.call('passkey_begin')
        if (session !== this.#session) return
        if (!/^(?:[a-f0-9]{6}|[a-f0-9]{12})$/.test(result.challenge_id) || !/^[A-Za-z0-9_-]{43}$/.test(result.request_proof)) {
          throw new Error('Relay sent an invalid approval request.')
        }
        this.#challenge = result.challenge_id
        this.#proof = result.request_proof
        this.$('#passkey-id').textContent = this.#challenge
        this.$('#passkey-link').href = APPROVE_PAGE + '/' + this.#challenge
        const expires = Date.parse(result.expires_at)
        this.#approvalDeadline = Number.isFinite(expires) ? expires : Date.now() + 600000
        this.status(WAITING_FOR_APPROVAL)
      } catch (error) {
        if (session === this.#session) this.fail(error)
      } finally {
        if (session === this.#session) {
          this.#busy = false
          this.controls()
          if (this.#proof) {
            this.$('#totp-code').focus()
            this.scheduleApprovalCheck(APPROVAL_INTERVAL)
          }
        }
      }
    }

    scheduleApprovalCheck(delay) {
      clearTimeout(this.#approvalTimer)
      if (!this.#proof) return
      this.#approvalTimer = setTimeout(
        () => void this.checkApproval(true), Math.max(0, Math.min(delay, this.#approvalDeadline - Date.now())),
      )
    }

    endApproval(message) {
      const restoreFocus = this.$('.connect').contains(this.#root.activeElement)
      this.disconnect(restoreFocus)
      this.error(message)
    }

    async approveTotp() {
      if (this.#busy || !this.#proof) return
      const session = this.#session
      this.#busy = true
      this.error()
      this.status('Checking the authenticator code…')
      this.controls()
      try {
        await this.call('approve_totp', {
          challenge_id: this.#challenge,
          request_proof: this.#proof,
          account: this.$('#totp-account').value,
          code: this.$('#totp-code').value,
        })
        if (session !== this.#session) return
        this.$('#totp-code').value = ''
        this.#busy = false
        await this.checkApproval()
      } catch (error) {
        if (session !== this.#session) return
        if ([401, 403, 410].includes(error.status)) this.endApproval(error.message)
        else this.error(error.message || 'The authenticator code was not accepted.')
      } finally {
        if (session === this.#session && this.#proof) {
          this.#busy = false
          this.controls()
        }
      }
    }

    async checkApproval(keepError = false) {
      if (this.#busy || !this.#proof) return
      clearTimeout(this.#approvalTimer)
      if (Date.now() >= this.#approvalDeadline) {
        this.endApproval('This approval request has expired. Start a new request.')
        return
      }
      const session = this.#session
      this.#busy = true
      if (!keepError) this.error()
      this.controls()
      let nextCheck = APPROVAL_INTERVAL
      try {
        const args = { challenge_id: this.#challenge }
        const state = await this.call('passkey_status', args)
        if (session !== this.#session) return
        if (state.status === 'awaiting_passkey') {
          this.status(WAITING_FOR_APPROVAL)
          return
        }
        if (state.status !== 'passkey_approved') {
          this.endApproval(state.status === 'denied'
            ? 'This request was denied. Start a new request to connect.'
            : 'This approval request is no longer active. Start a new request.')
          return
        }
        this.status('Approved. Connecting to your inbox…')
        const remember = this.#mac && this.$('#remember').checked
        const result = await this.call('redeem', {
          ...args, request_proof: this.#proof, remember_mac: remember,
        })
        if (session !== this.#session) return
        if (!result.access_token || result.role !== 'inbox_mail_reader') {
          this.endApproval('Relay did not grant mailbox access. Start a new request.')
          return
        }
        await this.acceptSession(result)
        if (session === this.#session && remember && !this.#remembered) {
          this.error('Inbox connected. Remembered access is unavailable, so keep your passkey or authenticator handy.')
        }
      } catch (error) {
        if (session !== this.#session) return
        if ([401, 403, 410].includes(error.status)) {
          this.endApproval(error.message)
          return
        }
        this.status('Could not check Relay. Inbox will retry automatically.')
        nextCheck = APPROVAL_RETRY_INTERVAL
      } finally {
        if (session === this.#session) {
          this.#busy = false
          this.controls()
          this.scheduleApprovalCheck(nextCheck)
        }
      }
    }

    async acceptSession(result) {
      this.#token = result.access_token
      this.#remembered = result.remembered_mac === true
      this.#canWrite = result.mail_mark_read === true
      this.#challenge = ''
      this.#proof = ''
      this.$('#passkey-link').removeAttribute('href')
      this.$('#passkey-id').textContent = ''
      this.$('#totp-account').value = ''
      this.$('#totp-code').value = ''
      const lifetime = Number(result.expires_in)
      if (Number.isFinite(lifetime) && lifetime > 0 && lifetime <= 86400) {
        this.#expiry = setTimeout(() => this.expireSession(), lifetime * 1000)
      }
      this.#busy = false
      await this.refresh(true)
    }

    async refresh(initial = false) {
      if (this.#busy || !this.#token) return
      const session = this.#session
      const revision = this.#mailRevision
      this.#busy = true
      this.error()
      this.status('Loading messages…')
      this.controls()
      try {
        const payload = await this.call('mailbox_list')
        const { listMessages } = await client
        if (session !== this.#session || revision !== this.#mailRevision) return
        this.#rows = listMessages(payload)
        this.#available = true
        this.updateSources()
        if (!this.#rows.some(row => row.id === this.#selection?.id)) {
          this.#selection = null
          this.#read++
          this.renderReader()
        }
        this.renderMessages()
        if (initial) {
          const restoreFocus = this.$('.connect').contains(this.#root.activeElement)
          this.controls()
          if (restoreFocus) this.$('[data-action="refresh"]').focus()
        }
      } catch (error) {
        if (session !== this.#session) return
        this.fail(error, initial)
        if (!initial && this.#available) this.status('Inbox refresh failed.')
      } finally {
        if (session === this.#session) {
          this.#busy = false
          this.controls()
        }
      }
    }

    updateSources() {
      const select = this.$('#sources')
      const previous = select.value
      const names = [...new Set(this.#rows.map(row => row.source))].sort()
      select.replaceChildren(new Option('All inboxes', ''), ...names.map(name => new Option(name, name)))
      select.value = names.includes(previous) ? previous : ''
    }

    renderMessages() {
      if (!this.#available) return
      const list = this.$('.rows')
      const panel = this.$('.messages')
      const activeId = this.#root.activeElement?.dataset.messageId
      const source = this.$('#sources').value
      const state = this.$('#state').value
      const rows = this.#rows.filter(row =>
        (!source || row.source === source) && (!state || row.unread === (state === 'unread'))
      )
      let restoreFocus
      list.replaceChildren(...rows.map(row => {
        const item = document.createElement('li')
        const button = node('button', '', 'message')
        button.type = 'button'
        button.dataset.messageId = row.id
        if (row.id === this.#selection?.id) button.setAttribute('aria-current', 'true')
        button.append(
          node('span', row.subject, 'subject'),
          node('span', [row.from, row.source, row.date].filter(Boolean).join(' · '), 'meta'),
          node('span', row.unread ? 'Unread' : 'Read', 'state')
        )
        button.addEventListener('click', () => void this.openMessage(row))
        if (row.id === activeId) restoreFocus = button
        item.append(button)
        return item
      }))
      this.$('.empty').hidden = rows.length > 0
      if (panel.getClientRects().length) panel.scrollTop = this.#listScroll
      if (restoreFocus) restoreFocus.focus({ preventScroll: true })
      else if (activeId) (list.querySelector('button') || this.$('#state')).focus()
      const unread = this.#rows.filter(row => row.unread).length
      this.status(`${rows.length} shown · ${unread} unread · ${this.$('#sources').options.length - 1} sources`)
    }

    renderReader() {
      const reader = this.$('.detail')
      const selected = this.#selection
      this.controls()
      this.$('.panes').toggleAttribute('data-auth', !this.#available)
      if (!this.#available) {
        this.$('.panes').setAttribute('data-reading', '')
        this.$('.back').hidden = true
        return
      }
      this.$('.panes').toggleAttribute('data-reading', Boolean(selected))
      this.$('.back').hidden = !selected
      const pane = this.$('.reader')
      const label = selected && this.#rows.find(message => message.id === selected.id)?.subject
      pane.setAttribute('aria-label', label || 'Message detail')
      if (!selected) {
        reader.replaceChildren(node('p', 'Select a message.', 'meta'))
        return
      }
      const row = this.#rows.find(message => message.id === selected.id)
      reader.replaceChildren()
      if (selected.loading) reader.append(node('p', 'Loading message…', 'meta'))
      if (selected.body !== undefined) {
        const actions = node('div', '', 'reader-actions')
        if (selected.html && selected.body) {
          const show = node('button', selected.plain ? 'Show formatted email' : 'Show plain text', 'preview-format')
          show.type = 'button'
          show.addEventListener('click', () => {
            selected.plain = !selected.plain
            this.renderReader()
            this.$('.preview-format').focus()
          })
          actions.append(show)
        }
        if (this.#canWrite) {
          const mark = node('button', '', 'mark-read')
          mark.type = 'button'
          this.updateMarkRead(mark, row)
          mark.addEventListener('click', () => void this.setReadStatus(selected, !row.unread))
          actions.append(mark)
        }
        reader.append(actions)
        const render = node('div', '', 'message-preview')
        reader.append(render)
        void this.renderBody(render, selected)
      }
      if (selected.failed) {
        const retry = node('button', 'Retry message')
        retry.type = 'button'
        retry.addEventListener('click', () => {
          this.$('.reader').focus()
          void this.openMessage(row)
        })
        reader.append(retry)
      }
    }

    updateMarkRead(button, row) {
      if (!button || !row) return
      const marking = this.#marking.has(row.id)
      button.textContent = marking ? 'Updating…' : row.unread ? 'Mark as read' : 'Mark as unread'
      button.setAttribute('aria-disabled', String(marking))
    }

    async setReadStatus(selected, unread) {
      const id = selected.id
      const row = this.#rows.find(message => message.id === id)
      if (!this.#canWrite || !row || row.unread === unread || this.#marking.has(id)) return
      const session = this.#session
      this.#marking.add(id)
      this.updateMarkRead(this.$('.mark-read'), row)
      this.error()
      try {
        const result = await this.call(unread ? 'mailbox_mark_unread' : 'mailbox_mark_read', { id })
        if (session !== this.#session) return
        if (typeof result.id !== 'string' || !result.id || result.unread !== unread) {
          throw new Error('Relay did not confirm the read status.')
        }
        this.#mailRevision++
        for (const message of this.#rows) {
          if (message.id === id) Object.assign(message, { id: result.id, unread })
        }
        if (this.#selection?.id === id) this.#selection.id = result.id
        this.renderMessages()
        this.status(unread ? 'Message marked as unread.' : 'Message marked as read.')
      } catch (error) {
        if (session === this.#session) this.fail(error)
      } finally {
        if (session === this.#session) {
          this.#marking.delete(id)
          this.updateMarkRead(this.$('.mark-read'), this.#rows.find(message => message.id === this.#selection?.id))
        }
      }
    }

    async renderBody(container, selected) {
      const fallback = () => {
        container.replaceChildren(node('p', selected.body || '(Empty message)', 'body'))
        if (selected.body) {
          container.tabIndex = 0
          container.setAttribute('aria-label', 'Email body')
          container.setAttribute('role', 'region')
        }
      }
      fallback()
      if (selected.plain || (!selected.body && !selected.html)) return
      try {
        const { preparePreview } = await preview
        const markup = selected.html || await renderMarkdown(selected.body)
        if (!container.isConnected) return
        const content = preparePreview(markup)
        const frame = document.createElement('iframe')
        frame.title = 'Email body'
        frame.className = 'email-frame'
        frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox')
        frame.referrerPolicy = 'no-referrer'
        frame.srcdoc = content.render()
        container.removeAttribute('tabindex')
        container.removeAttribute('aria-label')
        container.removeAttribute('role')
        container.replaceChildren(frame)
        if (this.$('#remote-content').checked) {
          const current = () => frame.isConnected && this.$('#remote-content').checked
          const loaded = await content.load(
            (kind, url) => this.call('mailbox_asset', { id: selected.id, kind, url }),
            current,
          )
          if (current() && loaded !== frame.srcdoc) frame.srcdoc = loaded
        }
      } catch {
        if (container.isConnected) fallback()
      }
    }

    async openMessage(row) {
      const session = this.#session
      const read = ++this.#read
      const active = () => session === this.#session
      const current = () => active() && read === this.#read
      const panel = this.$('.messages')
      if (panel.getClientRects().length) this.#listScroll = panel.scrollTop
      this.#selection = { id: row.id, loading: true }
      this.error()
      this.renderMessages()
      this.renderReader()
      if (!this.$('.messages').getClientRects().length) this.$('.reader').focus()
      this.status('Loading message…')
      try {
        const payload = await this.call('mailbox_read', { id: row.id, include_html: true })
        const { messagePreview } = await client
        if (!active()) return
        const { text: body, html } = messagePreview(payload, row.id)
        if (current()) {
          this.#selection = { id: row.id, body, html }
          this.renderReader()
          if (this.#canWrite && row.unread && this.$('#auto-read').checked) void this.setReadStatus(this.#selection, false)
        }
      } catch (error) {
        if (!current()) return
        this.#selection.loading = false
        this.#selection.failed = true
        this.renderReader()
        this.fail(error)
        if (this.#available) this.status('Message could not be loaded.')
        return
      }
      this.renderMessages()
    }
  }

  customElements.define('clevos-inbox', ClevosInbox)
})()
