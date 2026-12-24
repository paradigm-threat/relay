;(function () {
  'use strict'

  if (customElements.get('clevos-inbox')) return
  const base = new URL('.', document.currentScript.src)
  const client = import(new URL('inbox-client.mjs', base))
  const preview = import(new URL('mail-preview.mjs', base))
  const remoteContentKey = 'clevos.inbox.remote-content.v1'
  const autoReadKey = 'clevos.inbox.auto-read.v1'

  async function renderMarkdown(text) {
    if (!window.ClevertreeSiMarkdown) {
      await import(new URL('../../clevertree-room/ct-builtins.js', base))
    }
    return window.ClevertreeSiMarkdown.render(text, { widgets: false })
  }
  const APPROVAL_INTERVAL = 2500
  const APPROVAL_RETRY_INTERVAL = 8000
  const WAITING_FOR_APPROVAL = 'Waiting for passkey approval. Inbox will connect automatically.'

  function node(tag, text, className) {
    const el = document.createElement(tag)
    el.textContent = text
    if (className) el.className = className
    return el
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
    #panel = 'messages'
    #available = false
    #busy = false
    #mac = Boolean(window.__TAURI__?.core?.invoke && navigator.platform.startsWith('Mac'))
    #remembered = false
    #root = this.attachShadow({ mode: 'open' })

    connectedCallback() {
      if (this.#root.childElementCount) {
        if (this.#mac) void this.reconnect()
        return
      }
      this.#root.innerHTML = `
        <main class="inbox">
          <h1 class="sr-only">Inbox</h1>
          <section class="connect" aria-labelledby="auth-title">
            <h2 id="auth-title">Authentication</h2>
            <p>Approve access to your assigned inboxes and permission to mark individual messages as read or unread.</p>
            <div class="connect-row" id="sign-in">
              <button type="button" data-action="passkey">Connect with a passkey</button>
              <button type="button" data-action="resume" hidden>Retry reconnect</button>
            </div>
            <div id="remember-option" hidden>
              <label><input type="checkbox" id="remember" checked aria-describedby="remember-help"> Remember this Mac</label>
              <p id="remember-help">Reconnect for up to 30 days using macOS Keychain. Disconnect removes remembered access.</p>
            </div>
            <section id="passkey-request" aria-label="Passkey approval" hidden>
              <p>Open the approval link or copy it to your phone. Match request <strong id="passkey-id"></strong> before approving.</p>
              <div class="connect-row">
                <a id="passkey-link" target="_blank" rel="noopener noreferrer">Open approval page</a>
                <button type="button" data-action="copy-link">Copy approval link</button>
                <button type="button" data-action="redeem">Check now</button>
                <button type="button" data-action="cancel-passkey">Start over</button>
              </div>
            </section>
          </section>
          <p class="error" role="alert"></p>
          <section class="mail" aria-label="Mailbox" hidden>
            <header class="filters" aria-label="Inbox controls">
              <label for="sources">Source</label>
              <select id="sources"><option value="">All inboxes</option></select>
              <label for="state">Status</label>
              <select id="state">
                <option value="">All messages</option><option value="unread">Unread</option>
                <option value="read">Read</option>
              </select>
              <div class="actions" hidden>
                <button type="button" data-action="refresh">Refresh</button>
                <button type="button" data-action="disconnect">Disconnect</button>
              </div>
            </header>
            <div class="panes">
              <section class="messages" aria-labelledby="message-list-title">
                <div class="left-tabs" role="tablist" aria-label="Inbox panels">
                  <button type="button" role="tab" id="tab-messages" data-tab="messages" aria-controls="message-list" aria-selected="true">Messages</button>
                  <button type="button" role="tab" id="tab-settings" data-tab="settings" aria-controls="settings-panel" aria-selected="false">Settings</button>
                </div>
                <h2 id="message-list-title" class="sr-only">Messages</h2>
                <div id="message-list">
                  <ul class="rows"></ul>
                  <p class="empty" hidden>No messages match these filters.</p>
                </div>
              </section>
              <section class="reader" aria-label="Message detail" tabindex="-1">
                <button type="button" class="back" hidden>Back to messages</button>
                <div class="detail"></div>
                <section class="settings-panel" id="settings-panel" role="tabpanel" aria-labelledby="tab-settings" hidden>
                  <h2>Settings</h2>
                  <label><input type="checkbox" id="auto-read"> Mark as read when opened</label>
                  <label><input type="checkbox" id="remote-content" aria-describedby="remote-help"> Load remote content</label>
                  <p id="remote-help">Applies to all senders on this device. Loading remote content can tell senders you opened a message.</p>
                </section>
              </section>
            </div>
          </section>
          <p class="status" role="status" aria-atomic="true">Connect to Relay to open your inbox.</p>
        </main>`
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = new URL('inbox.css', base)
      this.#root.prepend(css)
      this.$('[data-action="passkey"]').addEventListener('click', () => void this.beginPasskey())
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
          this.error('Could not open the browser. Copy the approval link to open it on your phone.')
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
      for (const tab of this.#root.querySelectorAll('[data-tab]')) {
        tab.addEventListener('click', () => this.showPanel(tab.dataset.tab))
      }
      this.$('.back').addEventListener('click', () => {
        const selected = this.#selection?.id
        this.#selection = null
        this.#read++
        this.showPanel('messages')
        this.renderMessages()
        const rows = [...this.$('.rows').querySelectorAll('button')]
        ;(rows.find(row => row.dataset.messageId === selected) || rows[0] || this.$('#state')).focus()
      })
      this.renderReader()
      if (this.#mac) void this.reconnect()
    }

    disconnectedCallback() {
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
      this.$('#passkey-request').hidden = !this.#proof
      this.$('#sign-in').hidden = Boolean(this.#challenge)
      this.$('#remember').disabled = this.#busy || Boolean(this.#challenge)
      this.$('[data-action="resume"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('.mail').hidden = !this.#available
      this.$('.actions').hidden = !this.#available
      this.$('[data-action="passkey"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('[data-action="redeem"]').setAttribute('aria-disabled', String(this.#busy))
      this.$('[data-action="refresh"]').setAttribute('aria-disabled', String(this.#busy))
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
      this.#available = false
      this.#busy = false
      this.#rows = []
      this.#listScroll = 0
      this.#marking.clear()
      this.#selection = null
      this.#panel = 'messages'
      this.$('#state').value = ''
      this.$('#sources').replaceChildren(new Option('All inboxes', ''))
      this.$('.rows').replaceChildren()
      this.renderReader()
      this.error()
      this.status('Connect to Relay to open your inbox.')
      this.controls()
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
        this.status('Connect to Relay to open your inbox.')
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
      else this.error('Your Relay session expired. Connect with a passkey.')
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
      this.status('Requesting passkey approval…')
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
        this.$('#passkey-link').href = 'https://api.clevertree.chat/mcp/approve#request=' + this.#challenge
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
            this.$('#passkey-link').focus()
            this.scheduleApprovalCheck(APPROVAL_INTERVAL)
          }
        }
      }
    }

    scheduleApprovalCheck(delay) {
      clearTimeout(this.#approvalTimer)
      if (!this.#proof) return
      this.#approvalTimer = setTimeout(
        () => void this.checkApproval(), Math.max(0, Math.min(delay, this.#approvalDeadline - Date.now())),
      )
    }

    endApproval(message) {
      const restoreFocus = this.$('.connect').contains(this.#root.activeElement)
      this.disconnect(restoreFocus)
      this.error(message)
    }

    async checkApproval() {
      if (this.#busy || !this.#proof) return
      clearTimeout(this.#approvalTimer)
      if (Date.now() >= this.#approvalDeadline) {
        this.endApproval('This approval request has expired. Start a new request.')
        return
      }
      const session = this.#session
      this.#busy = true
      this.error()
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
          this.error('Inbox connected. Remembered access is unavailable, so keep your passkey handy.')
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
      this.#challenge = ''
      this.#proof = ''
      this.$('#passkey-link').removeAttribute('href')
      this.$('#passkey-id').textContent = ''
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

    showPanel(panel) {
      this.#panel = panel === 'settings' ? 'settings' : 'messages'
      this.renderReader()
      if (this.#panel === 'settings') this.$('#tab-settings').focus()
    }

    renderReader() {
      const reader = this.$('.detail')
      const settings = this.#panel === 'settings'
      const selected = this.#selection
      this.$('.panes').toggleAttribute('data-reading', Boolean(selected) && !settings)
      this.$('.panes').toggleAttribute('data-settings', settings)
      this.$('.back').hidden = !(settings || selected)
      this.$('#tab-messages').setAttribute('aria-selected', String(!settings))
      this.$('#tab-settings').setAttribute('aria-selected', String(settings))
      this.$('.settings-panel').hidden = !settings
      reader.hidden = settings
      const pane = this.$('.reader')
      const label = selected && this.#rows.find(message => message.id === selected.id)?.subject
      pane.setAttribute('aria-label', settings ? 'Settings' : (label || 'Message detail'))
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
        const mark = node('button', '', 'mark-read')
        mark.type = 'button'
        this.updateMarkRead(mark, row)
        mark.addEventListener('click', () => void this.setReadStatus(selected, !row.unread))
        actions.append(mark)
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
      if (!row || row.unread === unread || this.#marking.has(id)) return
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
      this.#panel = 'messages'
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
          if (row.unread && this.$('#auto-read').checked) void this.setReadStatus(this.#selection, false)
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
