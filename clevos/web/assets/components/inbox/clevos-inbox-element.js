;(function () {
  'use strict'

  if (customElements.get('clevos-inbox')) return
  const base = new URL('.', document.currentScript.src)
  const client = import(new URL('inbox-client.mjs', base))
  const shares = import(new URL('inbox-shares.mjs', base))
  const preview = import(new URL('mail-preview.mjs', base))
  const remoteContentKey = 'clevos.inbox.remote-content.v1'
  const readerViewKey = 'clevos.inbox.reader-view.v1'
  const autoReadKey = 'clevos.inbox.auto-read.v1'
  const accountKey = 'clevos.inbox.account.v1'
  const APPROVE_PAGE = 'https://api.clevertree.chat/approve'

  async function renderMarkdown(text, options) {
    if (!window.ClevertreeSiMarkdown) {
      await import(new URL('../../clevertree-room/ct-builtins.js', base))
    }
    return window.ClevertreeSiMarkdown.render(text, { ...options, widgets: false })
  }
  const APPROVAL_INTERVAL = 2500
  const APPROVAL_RETRY_INTERVAL = 8000
  const WAITING_FOR_APPROVAL = 'Waiting for approval. Inbox will connect automatically.'
  const APP_GRANTS = [
    'inbox.mail.read',
    'inbox.mail.mark_read',
    'inbox.mail.mark_unread',
  ]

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
    #checkingApproval = false
    #session = 0
    #read = 0
    #rows = []
    #listScroll = 0
    #marking = new Set()
    #mailRevision = 0
    #selection = null
    #view = 'inbox'
    #sharePanel = null
    #available = false
    #canWrite = false
    #busy = false
    #mac = Boolean(window.__TAURI__?.core?.invoke && navigator.platform.startsWith('Mac'))
    #clipboardUnlisten = null
    #clipboardBound = false
    #remembered = false
    #fleetPoll = null
    #fleetLoad = 0
    #fleetToken = ''
    #fleetChallenge = ''
    #fleetProof = ''
    #fleetTargets = []
    #fleetResyncBusy = false
    #fleetApprovalTimer = null
    #fleetApprovalDeadline = 0
    #fleetCheckingApproval = false
    #cornersRounded = false
    #mcpPoll = null
    #mcpServices = []
    #mcpSelected = ''
    #mcpLoad = 0
    #onView = null
    #root = this.attachShadow({ mode: 'open' })

    #workspaceTabs() {
      const workspace = this.getAttribute('workspace')
      const all = [...this.#root.querySelectorAll('[role="tab"][data-view]')]
      if (workspace === 'operator') return all.filter(tab => ['fleet', 'mcp'].includes(tab.dataset.view))
      if (['inbox', 'desktop-inbox'].includes(workspace)) {
        return all.filter(tab => ['inbox', 'shares', 'storage', 'settings'].includes(tab.dataset.view))
      }
      return all
    }

    connectedCallback() {
      this.hideHostTitlebar()
      this.roundNativeCorners()
      const operator = this.getAttribute('workspace') === 'operator'
      if (this.#root.childElementCount) {
        if (this.#mac && !operator) {
          void this.bindClipboardSettings()
          void this.reconnect()
        }
        return
      }
      const inboxOnly = ['inbox', 'desktop-inbox'].includes(this.getAttribute('workspace'))
      const title = operator ? 'Fleet and MCP' : inboxOnly ? 'Inbox' : 'Inbox &amp; Fleet Manager'
      const storageEnabled = !operator && Boolean(window.__TAURI__?.core?.invoke && customElements.get('ct-storage-panel'))
      this.#root.innerHTML = `
        <main class="inbox">
          <h1 class="sr-only">${title}</h1>
          <header class="window-bar" data-tauri-drag-region="deep">
            <div class="app-tabs" role="tablist" aria-label="${operator ? 'Operator workspace' : inboxOnly ? 'Inbox workspace' : 'Fleet OS'}">
              <button type="button" role="tab" id="tab-inbox" data-view="inbox" aria-controls="view-inbox" aria-selected="true">Inbox</button>
              <button type="button" role="tab" id="tab-shares" data-view="shares" aria-controls="view-shares" aria-selected="false">Shares</button>
              <button type="button" role="tab" id="tab-mcp" data-view="mcp" aria-controls="view-mcp" aria-selected="false">MCP</button>
              <button type="button" role="tab" id="tab-fleet" data-view="fleet" aria-controls="view-fleet" aria-selected="false">Fleet</button>
              ${storageEnabled ? '<button type="button" role="tab" id="tab-storage" data-view="storage" aria-controls="view-storage" aria-selected="false">Storage</button>' : ''}
              <button type="button" role="tab" id="tab-settings"  data-view="settings" aria-controls="view-settings" aria-selected="false">Settings</button>
            </div>
            <div class="window-title">${title}</div>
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
                <div class="filter-fields">
                  <label for="sources" class="sr-only">Source</label>
                  <select id="sources"><option value="">All inboxes</option></select>
                  <label for="state" class="sr-only">Status</label>
                  <select id="state">
                    <option value="">All messages</option><option value="unread">Unread</option>
                    <option value="read">Read</option>
                  </select>
                </div>
                <div class="actions">
                  <button type="button" class="back" aria-label="Back to messages" hidden>Back</button>
                  <div class="message-actions"></div>
                  <button type="button" data-action="refresh" title="Refresh">
                    <span class="toolbar-icon" aria-hidden="true">⟳</span><span class="toolbar-label">Refresh</span>
                  </button>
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
                  <section class="connect" aria-labelledby="auth-title">
                    <h2 id="auth-title">Authentication</h2>
                    <p>Personal mail stays private. Enter an enrolled authenticator code here, or approve with the Relay passkey on the approval page. MCP endpoints stay available on the MCP tab without signing in.</p>
                    <fieldset class="grant-list" id="grant-list">
                      <legend>Grants</legend>
                      <label><input type="checkbox" name="grant" value="inbox.mail.read" checked><span>Read assigned mail</span></label>
                      <label><input type="checkbox" name="grant" value="inbox.mail.mark_read" checked><span>Mark messages as read</span></label>
                      <label><input type="checkbox" name="grant" value="inbox.mail.mark_unread" checked><span>Mark messages as unread</span></label>
                    </fieldset>
                    <div class="connect-row" id="sign-in">
                      <button type="button" data-action="passkey">Connect with a passkey or authenticator</button>
                      <button type="button" data-action="resume" hidden>Retry reconnect</button>
                    </div>
                    <div id="remember-option" hidden>
                      <label><input type="checkbox" id="remember" checked aria-describedby="remember-help"><span>Remember this Mac</span></label>
                      <p id="remember-help">Reconnect for up to 30 days using macOS Keychain. Disconnect removes remembered access.</p>
                    </div>
                    <section id="passkey-request" aria-label="Inbox approval" hidden>
                      <form id="totp-approve">
                        <label for="totp-account">Account</label>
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
          <section class="view shares-view" id="view-shares" role="tabpanel" aria-labelledby="tab-shares" tabindex="0" hidden></section>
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
            <div class="fleet-pane">
              <p id="fleet-summary" class="meta" role="status">Loading fleet…</p>
              <p id="fleet-error" class="meta" role="status" hidden></p>
              <h2>Nodes</h2>
              <div id="fleet-nodes" class="fleet-list"></div>
              <h2>Services</h2>
              <div id="fleet-services" class="fleet-list"></div>
              <h2>Actions</h2>
              <div id="fleet-actions" class="fleet-list"></div>
              <form id="fleet-resync" hidden>
                <label for="fleet-target">Node to resync</label>
                <select id="fleet-target" required></select>
                <button type="submit">Request resync</button>
              </form>
              <h2>Mesh log</h2>
              <p class="meta">Read-only IRC #relay cache. Chat stays in the Chat app.</p>
              <pre id="fleet-log" class="fleet-log"></pre>
              <section id="fleet-auth" class="connect" aria-labelledby="fleet-auth-title">
                <h2 id="fleet-auth-title">Fleet writes</h2>
                <p>Fleet reads need no login. Connect to request resync for one approved node at a time.</p>
                <div class="connect-row" id="fleet-sign-in">
                  <button type="button" data-action="fleet-passkey">Connect fleet writes</button>
                </div>
                <section id="fleet-passkey-request" hidden>
                  <form id="fleet-totp-approve">
                    <label for="fleet-totp-account">Account</label>
                    <input id="fleet-totp-account" name="account" autocomplete="username" required>
                    <label for="fleet-totp-code">Authenticator or recovery code</label>
                    <input id="fleet-totp-code" name="code" inputmode="numeric" autocomplete="one-time-code" required>
                    <div class="connect-row">
                      <button type="submit">Approve with authenticator</button>
                    </div>
                  </form>
                  <p>Or open <a id="fleet-approve-home" href="${APPROVE_PAGE}">${APPROVE_PAGE}</a> and enter request <strong id="fleet-passkey-id"></strong> to approve with a passkey.</p>
                  <div class="connect-row">
                    <a id="fleet-passkey-link" target="_blank" rel="noopener noreferrer">Open approval page</a>
                    <button type="button" data-action="fleet-check">Check now</button>
                    <button type="button" data-action="fleet-cancel-auth">Start over</button>
                  </div>
                </section>
              </section>
            </div>
          </section>
          ${storageEnabled ? '<section class="view storage-view" id="view-storage" role="tabpanel" aria-labelledby="tab-storage" tabindex="0" hidden><ct-storage-panel></ct-storage-panel></section>' : ''}
          <section class="view settings-view"  id="view-settings" role="tabpanel" aria-labelledby="tab-settings" hidden>
            <section class="settings-panel" id="settings-panel">
              <p id="account-status">Not signed in. MCP endpoints stay available on the MCP tab.</p>
              <h2>Email reader</h2>
              <label for="reader-view">Default view</label>
              <select id="reader-view">
                <option value="markdown">Markdown</option>
                <option value="original">Original</option>
              </select>
              <label><input type="checkbox" id="auto-read"> Mark as read when opened</label>
              <label><input type="checkbox" id="remote-content" aria-describedby="remote-help"> Load remote content</label>
              <p id="remote-help">Applies to all senders on this device. Loading remote content can tell senders you opened a message.</p>
              <div class="connect-row">
                <button type="button" data-action="disconnect" hidden>Disconnect inbox</button>
              </div>
              ${this.#mac ? `<section id="clipboard-settings" aria-labelledby="clipboard-title" hidden>
                <h2 id="clipboard-title">Clipboard Shares</h2>
                <label><input type="checkbox" id="clipboard-auto" aria-describedby="clipboard-help"> Automatically send copied text to Shares</label>
                <p id="clipboard-help">New copies go to private Shares and expire after 24 hours. Inbox holds back likely passwords and tokens. Use the Inbox menu bar icon to pause capture when copying sensitive text.</p>
                <form id="clipboard-shortcut-form">
                  <label for="clipboard-shortcut">Send Clipboard to Shares shortcut</label>
                  <input id="clipboard-shortcut" required maxlength="100" aria-describedby="clipboard-shortcut-help clipboard-status" spellcheck="false" autocomplete="off">
                  <p id="clipboard-shortcut-help">Enter a shortcut such as Control+Command+Shift+C.</p>
                  <button type="submit">Save shortcut</button>
                </form>
                <p id="clipboard-status" role="status" aria-atomic="true"></p>
              </section>` : ''}
              <h2>Fleet session</h2>
              <p>Fleet reads need no login. Writes appear only for an account granted fleet.manage.</p>
              <p id="fleet-session-status">Not signed in for fleet writes.</p>
              <div class="connect-row">
                <button type="button" data-action="fleet-disconnect" hidden>Disconnect fleet writes</button>
              </div>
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
      this.$('[data-action="fleet-passkey"]').addEventListener('click', () => void this.beginFleetPasskey())
      this.$('#fleet-totp-approve').addEventListener('submit', event => {
        event.preventDefault()
        void this.approveFleetTotp()
      })
      this.$('[data-action="fleet-check"]').addEventListener('click', () => void this.checkFleetApproval())
      this.$('[data-action="fleet-cancel-auth"]').addEventListener('click', () => this.resetFleetAuth())
      this.$('#fleet-resync').addEventListener('submit', event => {
        event.preventDefault()
        void this.resyncFleetNode()
      })
      this.$('[data-action="fleet-disconnect"]').addEventListener('click', () => this.disconnectFleet())
      this.$('#fleet-passkey-link').addEventListener('click', event => {
        const invoke = window.__TAURI__?.core?.invoke
        if (!invoke) return
        event.preventDefault()
        void invoke('open_inbox_passkey', { challengeId: this.#fleetChallenge }).catch(() => {
          this.error('Could not open the browser. Open the approval page and approve with a passkey or authenticator code.')
        })
      })
      this.$('#remember-option').hidden = !this.#mac
      this.fillSavedAccount()
      for (const box of this.#root.querySelectorAll('.grant-list input[name="grant"]')) {
        box.addEventListener('change', () => this.syncGrantChecks(box))
      }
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
      const readerView = this.$('#reader-view')
      try {
        readerView.value = localStorage.getItem(readerViewKey) === 'original' ? 'original' : 'markdown'
      } catch { /* Use the default when storage is unavailable. */ }
      readerView.addEventListener('change', () => {
        if (this.#selection) delete this.#selection.view
        try {
          localStorage.setItem(readerViewKey, readerView.value)
        } catch {
          this.error('The default email view could not be saved on this device.')
        }
        this.renderReader()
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
      if (operator) this.$('.app-tabs').prepend(this.$('#tab-fleet'))
      const tabs = this.#workspaceTabs()
      for (const tab of this.#root.querySelectorAll('[role="tab"][data-view]')) {
        tab.hidden = !tabs.includes(tab)
      }
      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => this.showView(tab.dataset.view))
        tab.addEventListener('keydown', (event) => {
          let next
          switch (event.key) {
            case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
            case 'ArrowRight': next = (index + 1) % tabs.length; break
            case 'Home': next = 0; break
            case 'End': next = tabs.length - 1; break
            default: return
          }
          event.preventDefault()
          this.showView(tabs[next].dataset.view)
          tabs[next].focus()
        })
      })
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
      if (!operator && !this.#sharePanel) void shares.then(({ mountShares }) => {
        if (this.#sharePanel) return
        const invoke = window.__TAURI__?.core?.invoke
        this.#sharePanel = mountShares(this.$('#view-shares'), (args, token) =>
          client.then(({ createMailClient }) => createMailClient({ invoke })('share', args, token)),
        invoke ? item => invoke('inbox_save_share', { name: item.name, data: item.data }) : null, renderMarkdown,
        this.#mac ? {
          offer: recent => invoke('clipboard_offer', { recent }),
          add: (recent, confirm) => invoke('clipboard_add', { recent, confirm }),
        } : null)
        this.#sharePanel(this.isConnected && this.#view === 'shares', this.#token)
      }).catch(() => { this.$('#view-shares').textContent = 'Shares could not load.' })
      this.showView(this.requestedView())
      if (!this.#onView) {
        this.#onView = (event) => {
          const notification = event.detail === 'mail-notification'
          this.showView(notification ? 'inbox' : event.detail)
          if (notification && this.#mac) void this.refresh()
          if (this.#mac) this.$('#tab-' + this.#view)?.focus()
        }
        window.addEventListener('clevos-inbox-view', this.#onView)
      }
      if (this.#mac && !operator) {
        void this.bindClipboardSettings()
        void this.reconnect()
      }
    }

    async bindClipboardSettings() {
      const invoke = window.__TAURI__.core.invoke
      const panel = this.$('#clipboard-settings')
      const box = this.$('#clipboard-auto')
      const field = this.$('#clipboard-shortcut')
      const status = this.$('#clipboard-status')
      const describe = data => {
        box.checked = data.enabled
        const activity = {
          off: 'Automatic capture is off.',
          'sign-in': 'Automatic capture is paused until you sign in.',
          waiting: 'Automatic capture is waiting for Shares.',
          on: 'Automatic capture is on.',
        }
        status.textContent = data.message || (data.shortcut_available
          ? activity[data.activity]
          : 'The global shortcut is unavailable. Enter a different shortcut.')
        this.#sharePanel?.(this.isConnected && this.#view === 'shares', this.#token, data.manual_result ? data.message : null)
      }
      try {
        const current = await invoke('clipboard_status')
        if (!this.isConnected || !panel) return
        field.value = current.shortcut
        describe(current)
        panel.hidden = false
        this.#clipboardUnlisten = await window.__TAURI__.event.listen('inbox-clipboard-status', event => describe(event.payload))
        if (!this.isConnected) {
          this.#clipboardUnlisten()
          this.#clipboardUnlisten = null
          return
        }
      } catch {
        return
      }
      if (this.#clipboardBound) return
      this.#clipboardBound = true
      box.addEventListener('change', async () => {
        box.disabled = true
        try {
          describe(await invoke('clipboard_preferences', { enabled: box.checked }))
        } catch {
          box.checked = !box.checked
          status.textContent = 'Clipboard settings could not be saved.'
        } finally {
          box.disabled = false
        }
      })
      this.$('#clipboard-shortcut-form').addEventListener('submit', async event => {
        event.preventDefault()
        field.removeAttribute('aria-invalid')
        try {
          const updated = await invoke('clipboard_preferences', { shortcut: field.value })
          field.value = updated.shortcut
          describe(updated)
        } catch (error) {
          field.setAttribute('aria-invalid', 'true')
          status.textContent = typeof error === 'string' ? error : 'The shortcut could not be saved.'
        }
      })
    }

    syncClipboardSession(token, lifetime) {
      if (!this.#mac) return
      const expiresIn = Number(lifetime)
      void window.__TAURI__.core.invoke('clipboard_session', {
        token, expiresIn: Number.isSafeInteger(expiresIn) && expiresIn > 0 ? expiresIn : null,
      }).catch(() => {})
    }

    requestedView() {
      const allowed = this.#workspaceTabs().map(tab => tab.dataset.view)
      const pick = (value) => {
        const view = String(value || '').toLowerCase()
        return allowed.includes(view) ? view : ''
      }
      const attr = pick(this.getAttribute('view'))
      if (attr) return attr
      try {
        const params = new URLSearchParams(location.search)
        const fromQuery = pick(params.get('view')) || (params.get('open') === 'fleet' ? 'fleet' : '')
        if (fromQuery) return fromQuery
        const hash = pick(location.hash.replace(/^#/, ''))
        if (hash) return hash
      } catch { /* Keep the inbox tab. */ }
      return this.getAttribute('workspace') === 'operator' ? 'fleet' : 'inbox'
    }

    disconnectedCallback() {
      this.#clipboardUnlisten?.()
      this.#clipboardUnlisten = null
      this.stopMcpPoll()
      this.stopFleetPoll()
      this.stopFleetApprovalPoll()
      if (this.#onView) {
        window.removeEventListener('clevos-inbox-view', this.#onView)
        this.#onView = null
      }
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
      this.$('#grant-list').hidden = Boolean(this.#challenge)
      this.$('#remember').disabled = this.#busy || Boolean(this.#challenge)
      for (const box of this.#root.querySelectorAll('.grant-list input[name="grant"]')) {
        box.disabled = this.#busy || Boolean(this.#challenge || this.#fleetChallenge)
      }
      this.$('[data-action="resume"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('.filters').hidden = !this.#available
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
      const tabs = this.#workspaceTabs()
      const fallback = this.getAttribute('workspace') === 'operator' ? 'fleet' : 'inbox'
      this.#view = tabs.some(tab => tab.dataset.view === view) ? view : fallback
      for (const tab of tabs) {
        const active = tab.dataset.view === this.#view
        tab.setAttribute('aria-selected', String(active))
        tab.tabIndex = active ? 0 : -1
        this.$('#view-' + tab.dataset.view).hidden = !active
      }
      this.#sharePanel?.(this.#view === 'shares', this.#token)
      if (this.#view === 'mcp') this.startMcpPoll()
      else this.stopMcpPoll()
      if (this.#view === 'fleet') this.startFleetPoll()
      else this.stopFleetPoll()
      this.renderFleetSession()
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

    startFleetPoll() {
      this.stopFleetPoll()
      void this.loadFleet()
      this.#fleetPoll = setInterval(() => { void this.loadFleet() }, 15000)
    }

    stopFleetPoll() {
      if (this.#fleetPoll) clearInterval(this.#fleetPoll)
      this.#fleetPoll = null
      this.#fleetLoad++
    }

    nodeState(node) {
      if (node && typeof node.state === 'string' && node.state) return node.state
      if (!(node && (node.healthy || node.ok || node.reachable))) return 'down'
      if (node.sync_ok === false) return 'drift'
      if (node.index_ok === false) return 'index'
      if ((node.ownership_bad_repos || []).length) return 'ownership'
      return 'ok'
    }

    renderFleetList(host, rows, empty) {
      if (!rows.length) {
        host.replaceChildren(node('p', empty, 'meta'))
        return
      }
      host.replaceChildren(...rows)
    }

    savedAccount() {
      try {
        return String(localStorage.getItem(accountKey) || '').trim()
      } catch {
        return ''
      }
    }

    rememberAccount(account) {
      const value = String(account || '').trim().toLowerCase()
      if (!value) return
      try {
        localStorage.setItem(accountKey, value)
      } catch { /* Keep the typed account for this session if storage is unavailable. */ }
      this.fillSavedAccount()
    }

    fillSavedAccount() {
      const account = this.savedAccount()
      if (!account) return
      if (this.$('#totp-account') && !this.$('#totp-account').value) this.$('#totp-account').value = account
      if (this.$('#fleet-totp-account') && !this.$('#fleet-totp-account').value) this.$('#fleet-totp-account').value = account
    }

    selectedGrants() {
      return APP_GRANTS.filter(id => this.$(`#grant-list input[value="${id}"]`)?.checked)
    }

    syncGrantChecks(changed) {
      const value = changed.value
      const checked = changed.checked
      const set = (id, on) => {
        for (const box of this.#root.querySelectorAll(`.grant-list input[value="${id}"]`)) box.checked = on
      }
      set(value, checked)
      if (value === 'inbox.mail.read' && !checked) {
        set('inbox.mail.mark_read', false)
        set('inbox.mail.mark_unread', false)
      }
      if (value === 'inbox.mail.mark_read') {
        if (checked) set('inbox.mail.read', true)
        else set('inbox.mail.mark_unread', false)
      }
      if (value === 'inbox.mail.mark_unread' && checked) {
        set('inbox.mail.read', true)
        set('inbox.mail.mark_read', true)
      }
    }

    applyGrantedSessions(result) {
      const sessions = Array.isArray(result?.sessions) && result.sessions.length ? result.sessions : [result]
      const mail = sessions.find(row => row?.role === 'inbox_mail_reader' && row.access_token)
      const fleet = sessions.find(row => row?.role === 'fleet_manager' && row.access_token)
      if (mail) {
        this.#token = mail.access_token
        this.syncClipboardSession(this.#token, mail.expires_in ?? result.expires_in)
        this.#sharePanel?.(this.isConnected && this.#view === 'shares', this.#token)
        this.#canWrite = mail.mail_mark_read === true || result.mail_mark_read === true
        this.#remembered = result.remembered_mac === true
      }
      if (fleet) {
        this.#fleetToken = fleet.access_token
        this.#fleetTargets = Array.isArray(fleet.fleet_targets) ? fleet.fleet_targets : []
        this.$('#fleet-target').replaceChildren(
          node('option', 'Select a node'),
          ...this.#fleetTargets.map(target => node('option', target)),
        )
        this.$('#fleet-target').options[0].value = ''
        this.#fleetChallenge = ''
        this.#fleetProof = ''
        this.stopFleetApprovalPoll()
        this.renderFleetSession()
      }
      return { mail, fleet }
    }

    renderFleetSession() {
      const signed = Boolean(this.#fleetToken)
      this.$('#fleet-session-status').textContent = signed
        ? 'Fleet writes are connected for this session.'
        : 'Not signed in for fleet writes.'
      this.$('[data-action="fleet-disconnect"]').hidden = !signed
      this.$('#fleet-sign-in').hidden = signed || Boolean(this.#fleetChallenge)
      this.$('#fleet-passkey-request').hidden = !this.#fleetChallenge
      this.$('#fleet-auth').hidden = signed
      this.$('#fleet-resync').hidden = !signed || !this.#fleetTargets.length
    }

    async fleetCall(tool, args = {}, token = '') {
      const headers = { Accept: 'application/json', 'Content-Type': 'application/json' }
      if (token) headers.Authorization = 'Bearer ' + token
      const response = await fetch('https://api.clevertree.chat/mcp', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      })
      const envelope = await response.json()
      const text = envelope?.result?.content?.find(item => item.type === 'text')?.text
      const data = envelope?.result?.structuredContent || (text ? JSON.parse(text) : null)
      if (!response.ok || envelope.error || !data || data.ok === false) {
        throw new Error(data?.error || envelope?.error?.message || 'Fleet request failed')
      }
      return data
    }

    async loadFleet() {
      if (this.#view !== 'fleet') return
      const load = ++this.#fleetLoad
      const current = () => load === this.#fleetLoad && this.#view === 'fleet'
      const update = async (tool, args, render, unavailable) => {
        try {
          const data = await this.publicCall(tool, args)
          if (current()) render(data)
        } catch {
          if (current()) unavailable()
        }
      }
      const show = (id, rows, empty) => this.renderFleetList(this.$(id), rows, empty)
      await Promise.all([
        update('fleet_snapshot', {}, data => {
          const snapshot = data.snapshot
          if (!Array.isArray(snapshot?.nodes)) throw new Error('Missing Fleet nodes')
          const rows = snapshot.nodes.map(item => {
            const row = node('div', '', 'fleet-row')
            const name = item.fqdn || item.host || item.name || 'node'
            row.append(node('span', `${this.nodeState(item)} · ${name}`, 'subject'))
            if (item.role) row.append(node('span', item.role, 'meta'))
            return row
          })
          const healthy = snapshot.nodes.filter(item => this.nodeState(item) === 'ok').length
          const status = snapshot.last_error ? 'stale' : snapshot.fleet_status || 'unknown'
          const summary = `${healthy}/${rows.length} nodes · ${status}`
          if (this.$('#fleet-summary').textContent !== summary) this.$('#fleet-summary').textContent = summary
          show('#fleet-nodes', rows, 'No fleet nodes reported.')
        }, () => {
          this.$('#fleet-summary').textContent = 'Fleet nodes are unavailable.'
          show('#fleet-nodes', [], 'Node status could not be refreshed.')
        }),
        update('fleet_services', {}, data => {
          if (!Array.isArray(data.services)) throw new Error('Missing Fleet services')
          show('#fleet-services', data.services.map(item => {
            const row = node('div', '', 'fleet-row')
            row.append(node('span', `${item.ok ? 'ok' : 'down'} · ${item.name || 'service'}`, 'subject'))
            return row
          }), 'No service probes yet.')
        }, () => show('#fleet-services', [], 'Service status is unavailable.')),
        update('fleet_actions', {}, data => {
          if (data.available === false) throw new Error('Fleet actions unavailable')
          show('#fleet-actions', (data.actions || []).map(item => {
            const row = node('div', '', 'fleet-row')
            row.append(
              node('span', [item.state || 'Action', item.node].filter(Boolean).join(' · '), 'subject'),
              node('span', item.why || '', 'meta'),
            )
            return row
          }), data.drifting ? 'Fleet needs attention.' : 'No fleet actions right now.')
        }, () => show('#fleet-actions', [], 'Action recommendations are unavailable.')),
        update('mesh_log', { limit: 40 }, data => {
          const lines = data.log || data.lines || []
          this.$('#fleet-log').textContent = lines.slice(-40).map(line => {
            if (typeof line === 'string') return line
            return `${line.nick || line.account || 'relay'}: ${line.text || ''}`
          }).join('\n') || 'No mesh log lines yet.'
        }, () => { this.$('#fleet-log').textContent = 'Mesh log is unavailable.' }),
      ])
    }

    async beginFleetPasskey() {
      try {
        const started = await this.fleetCall('mcp_auth_begin', {
          approval_method: 'passkey',
          service_id: 'clevertree-fleet',
        })
        this.#fleetChallenge = started.challenge_id
        this.#fleetProof = started.request_proof
        const expires = Date.parse(started.expires_at)
        this.#fleetApprovalDeadline = Number.isFinite(expires) ? expires : Date.now() + 600000
        this.$('#fleet-passkey-id').textContent = started.challenge_id
        this.$('#fleet-passkey-link').href = `${APPROVE_PAGE}/${started.challenge_id}`
        this.renderFleetSession()
        this.fillSavedAccount()
        this.controls()
        this.$('#fleet-totp-code').focus()
        this.status('Waiting for approval. Inbox will connect automatically.')
        this.scheduleFleetApprovalCheck(APPROVAL_INTERVAL)
      } catch (error) {
        this.error(error.message || 'Could not start fleet write approval.')
      }
    }

    scheduleFleetApprovalCheck(delay) {
      clearTimeout(this.#fleetApprovalTimer)
      if (!this.#fleetProof) return
      this.#fleetApprovalTimer = setTimeout(
        () => void this.checkFleetApproval(true),
        Math.max(0, Math.min(delay, this.#fleetApprovalDeadline - Date.now())),
      )
    }

    stopFleetApprovalPoll() {
      clearTimeout(this.#fleetApprovalTimer)
      this.#fleetApprovalTimer = null
    }

    async approveFleetTotp() {
      const account = this.$('#fleet-totp-account').value.trim()
      const code = this.$('#fleet-totp-code').value.trim()
      if (!account) {
        this.error('Enter the Relay account.')
        return
      }
      try {
        await this.fleetCall('mcp_auth_approve_totp', {
          challenge_id: this.#fleetChallenge,
          request_proof: this.#fleetProof,
          account,
          code,
        })
        this.rememberAccount(account)
        await this.checkFleetApproval()
      } catch (error) {
        this.error(error.message || 'That authenticator code was not accepted.')
      }
    }

    async checkFleetApproval(silent = false) {
      if (!this.#fleetChallenge) return
      if (this.#fleetCheckingApproval) {
        if (silent) this.scheduleFleetApprovalCheck(APPROVAL_INTERVAL)
        return
      }
      clearTimeout(this.#fleetApprovalTimer)
      if (Date.now() >= this.#fleetApprovalDeadline && this.#fleetApprovalDeadline) {
        this.resetFleetAuth()
        this.error('This fleet approval request has expired. Start a new request.')
        return
      }
      this.#fleetCheckingApproval = true
      try {
        const state = await this.fleetCall('mcp_auth_status', { challenge_id: this.#fleetChallenge })
        if (state.allowed_by) this.rememberAccount(state.allowed_by)
        if (state.status === 'awaiting_passkey') {
          if (!silent) this.status('Waiting for fleet write approval.')
          this.scheduleFleetApprovalCheck(APPROVAL_INTERVAL)
          return
        }
        if (state.status !== 'passkey_approved') {
          this.resetFleetAuth()
          this.error('This fleet approval request is no longer active. Start a new request.')
          return
        }
        const session = await this.fleetCall('mcp_auth_redeem', {
          challenge_id: this.#fleetChallenge,
          request_proof: this.#fleetProof,
        })
        const granted = this.applyGrantedSessions(session)
        if (!granted.mail && !granted.fleet) {
          throw new Error('Relay did not return a usable session.')
        }
        this.#fleetChallenge = ''
        this.#fleetProof = ''
        this.stopFleetApprovalPoll()
        this.fillSavedAccount()
        this.$('#fleet-totp-code').value = ''
        this.renderFleetSession()
        this.controls()
        if (granted.mail) await this.acceptSession({ ...granted.mail, remembered_mac: session.remembered_mac, sessions: session.sessions })
        this.status(granted.fleet ? 'Fleet writes connected.' : 'Inbox connected.')
      } catch (error) {
        if (!silent) this.error(error.message || 'Fleet write approval is still pending.')
        else this.scheduleFleetApprovalCheck(APPROVAL_RETRY_INTERVAL)
      } finally {
        this.#fleetCheckingApproval = false
      }
    }

    resetFleetAuth() {
      this.stopFleetApprovalPoll()
      this.#fleetChallenge = ''
      this.#fleetProof = ''
      this.#fleetApprovalDeadline = 0
      this.renderFleetSession()
      this.fillSavedAccount()
    }

    disconnectFleet() {
      this.#fleetToken = ''
      this.#fleetTargets = []
      this.resetFleetAuth()
      this.status('Fleet writes disconnected.')
    }

    async resyncFleetNode() {
      const target = this.$('#fleet-target').value
      if (!this.#fleetToken || !this.#fleetTargets.includes(target) || this.#fleetResyncBusy) return
      const button = this.$('#fleet-resync button')
      const status = this.$('#fleet-error')
      this.#fleetResyncBusy = true
      button.disabled = true
      status.hidden = false
      status.textContent = `Requesting resync for ${target}…`
      try {
        await this.fleetCall('fleet_resync_node', { node: target }, this.#fleetToken)
        status.textContent = `Resync requested for ${target}.`
        await this.loadFleet()
      } catch (error) {
        status.textContent = error.message === 'fleet_resync_scope_required'
          ? 'The Fleet grant has expired or changed. Reconnect fleet writes.'
          : `Resync request failed for ${target}.`
      } finally {
        this.#fleetResyncBusy = false
        button.disabled = false
      }
    }

    disconnect(focus = true) {
      if (this.#mac && this.#token) {
        window.__TAURI__?.core?.invoke('inbox_request', {
          request: { operation: 'stop_mail_notifications' }, token: '',
        }).catch(() => {})
      }
      this.#session++
      this.#read++
      clearTimeout(this.#expiry)
      clearTimeout(this.#approvalTimer)
      this.#token = ''
      this.syncClipboardSession('', null)
      this.#sharePanel?.(this.isConnected && this.#view === 'shares', this.#token)
      this.#remembered = false
      this.#challenge = ''
      this.#proof = ''
      this.$('#passkey-link').removeAttribute('href')
      this.$('#passkey-id').textContent = ''
      this.fillSavedAccount()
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
      const restoreFocus = this.$('.mail').contains(focus)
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
      const grants = this.selectedGrants()
      if (!grants.length) {
        this.error('Select at least one grant.')
        return
      }
      const session = this.#session
      this.#busy = true
      this.error()
      this.$('[data-action="resume"]').hidden = true
      this.status('Requesting approval…')
      this.controls()
      try {
        const result = await this.call('passkey_begin', { grants })
        if (session !== this.#session) return
        if (!/^(?:[a-f0-9]{6}|[a-f0-9]{12})$/.test(result.challenge_id) || !/^[A-Za-z0-9_-]{43}$/.test(result.request_proof)) {
          throw new Error('Relay sent an invalid approval request.')
        }
        this.#challenge = result.challenge_id
        this.#proof = result.request_proof
        this.$('#passkey-id').textContent = this.#challenge
        this.$('#passkey-link').href = APPROVE_PAGE + '/' + this.#challenge
        this.fillSavedAccount()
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
          grants: this.selectedGrants(),
        })
        this.rememberAccount(this.$('#totp-account').value)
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

    async checkApproval(silent = false) {
      if (!this.#proof) return
      if (this.#busy || this.#checkingApproval) {
        if (silent) this.scheduleApprovalCheck(APPROVAL_INTERVAL)
        return
      }
      clearTimeout(this.#approvalTimer)
      if (Date.now() >= this.#approvalDeadline) {
        this.endApproval('This approval request has expired. Start a new request.')
        return
      }
      const session = this.#session
      let nextCheck = APPROVAL_INTERVAL
      if (silent) this.#checkingApproval = true
      else {
        this.#busy = true
        this.error()
        this.controls()
      }
      try {
        const args = { challenge_id: this.#challenge }
        const state = await this.call('passkey_status', args)
        if (session !== this.#session) return
        if (state.allowed_by) this.rememberAccount(state.allowed_by)
        if (state.status === 'awaiting_passkey') {
          if (!silent) this.status(WAITING_FOR_APPROVAL)
          return
        }
        if (silent) {
          this.#checkingApproval = false
          this.#busy = true
          this.controls()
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
        const granted = this.applyGrantedSessions(result)
        if (!granted.mail && !granted.fleet) {
          this.endApproval('Relay did not grant the selected access. Start a new request.')
          return
        }
        this.renderFleetSession()
        if (granted.mail) await this.acceptSession(result)
        else {
          this.#challenge = ''
          this.#proof = ''
          this.status('Fleet writes connected.')
        }
        if (session === this.#session && remember && !this.#remembered) {
          this.error('Inbox connected. Remembered access is unavailable, so keep your passkey or authenticator handy.')
        }
      } catch (error) {
        if (session !== this.#session) return
        if ([401, 403, 410].includes(error.status)) {
          this.endApproval(error.message)
          return
        }
        if (!silent) this.status('Could not check Relay. Inbox will retry automatically.')
        nextCheck = APPROVAL_RETRY_INTERVAL
      } finally {
        if (session === this.#session) {
          this.#checkingApproval = false
          if (this.#busy) {
            this.#busy = false
            this.controls()
          }
          this.scheduleApprovalCheck(nextCheck)
        }
      }
    }

    async acceptSession(result) {
      const granted = this.applyGrantedSessions(result)
      const mail = granted.mail || result
      this.#token = mail.access_token
      if (!granted.mail) this.syncClipboardSession(this.#token, mail.expires_in ?? result.expires_in)
      this.#sharePanel?.(this.isConnected && this.#view === 'shares', this.#token)
      this.#remembered = result.remembered_mac === true
      this.#canWrite = mail.mail_mark_read === true || result.mail_mark_read === true
      this.#challenge = ''
      this.#proof = ''
      this.$('#passkey-link').removeAttribute('href')
      this.$('#passkey-id').textContent = ''
      this.fillSavedAccount()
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
        button.toggleAttribute('data-unread', row.unread)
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
      const actions = this.$('.message-actions')
      const focusWithinActions = actions.contains(this.#root.activeElement)
      actions.replaceChildren()
      this.$('.filters').toggleAttribute('data-reading', Boolean(selected))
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
        if (focusWithinActions) this.$('[data-action="refresh"]').focus()
        reader.replaceChildren(node('p', 'Select a message.', 'meta'))
        return
      }
      const row = this.#rows.find(message => message.id === selected.id)
      reader.replaceChildren()
      if (selected.loading) reader.append(node('p', 'Loading message…', 'meta'))
      if (selected.body !== undefined) {
        const view = selected.view || this.$('#reader-view').value
        if (selected.html || selected.markdown) {
          const formats = node('div', '', 'reader-formats')
          formats.setAttribute('role', 'group')
          formats.setAttribute('aria-label', 'Email view')
          for (const [value, label] of [['markdown', 'Markdown'], ['original', 'Original']]) {
            const button = node('button', label, 'preview-format')
            button.type = 'button'
            button.dataset.format = value
            button.setAttribute('aria-pressed', String(view === value))
            button.addEventListener('click', () => {
              if (view === value) return
              selected.view = value
              this.renderReader()
              this.$('[data-format="' + value + '"]').focus()
            })
            formats.append(button)
          }
          actions.append(formats)
          if (view === 'markdown') {
            const source = node('span', selected.markdown ? 'From sender' : 'Converted from HTML', 'sr-only')
            source.id = 'reader-source'
            formats.querySelector('[data-format="markdown"]').setAttribute('aria-describedby', source.id)
            actions.append(source)
          }
        }
        if (this.#canWrite) {
          const mark = node('button', '', 'mark-read')
          mark.type = 'button'
          const icon = node('span', '', 'toolbar-icon')
          icon.setAttribute('aria-hidden', 'true')
          mark.append(icon, node('span', '', 'toolbar-label'))
          this.updateMarkRead(mark, row)
          mark.addEventListener('click', () => void this.setReadStatus(selected, !row.unread))
          actions.append(mark)
        }
        const render = node('div', '', 'message-preview')
        reader.append(render)
        void this.renderBody(render, selected, view)
      }
      if (selected.failed) {
        const retry = node('button', 'Retry message')
        retry.type = 'button'
        retry.addEventListener('click', () => {
          this.$('.reader').focus()
          void this.openMessage(row)
        })
        actions.append(retry)
      }
    }

    updateMarkRead(button, row) {
      if (!button || !row) return
      const marking = this.#marking.has(row.id)
      const label = marking ? 'Updating…' : row.unread ? 'Mark as read' : 'Mark as unread'
      button.title = label
      button.querySelector('.toolbar-label').textContent = label
      button.querySelector('.toolbar-icon').textContent = marking ? '…' : row.unread ? '✓' : '●'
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

    async renderBody(container, selected, view) {
      const fallback = () => {
        const text = selected.body || selected.markdown
        container.replaceChildren(node('p', text || '(Empty message)', 'body'))
        if (text) {
          container.tabIndex = 0
          container.setAttribute('aria-label', 'Email body')
          container.setAttribute('role', 'region')
        }
      }
      fallback()
      if (view === 'original' ? !selected.html : !selected.html && !selected.markdown) return
      try {
        const { convertHtmlMail, preparePreview } = await preview
        const fromMarkdown = view === 'markdown' && Boolean(selected.markdown)
        const markup = fromMarkdown ? await renderMarkdown(selected.markdown, { softBreakSpace: true })
          : view === 'markdown' ? convertHtmlMail(selected.html) : selected.html
        if (!container.isConnected || !markup.trim()) return
        const images = fromMarkdown ? selected.markdown_images : selected.html_images
        const content = preparePreview(markup, document, images, { compact: view === 'markdown' })
        const frame = document.createElement('iframe')
        frame.title = 'Email body'
        frame.tabIndex = 0
        frame.className = 'email-frame'
        frame.toggleAttribute('data-compact', view === 'markdown')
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
        const { text: body, ...richBody } = messagePreview(payload, row.id)
        if (current()) {
          this.#selection = { id: row.id, body, ...richBody }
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
