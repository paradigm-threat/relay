import { preparePreview } from './mail-preview.mjs'

const FILE_LIMIT = 5 * 1024 * 1024
const TEXT_LIMIT = 64 * 1024
const encoder = new TextEncoder()
const sizeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

function sizeLabel(bytes) {
  const mib = 1024 * 1024
  if (bytes && bytes < 1024) return sizeFormat.format(bytes) + ' B'
  if (bytes && bytes < mib) return sizeFormat.format(bytes / 1024) + ' KiB'
  return sizeFormat.format(bytes / mib) + ' MiB'
}
let nextPreview = 0

function hasMarkdown(text) {
  return /^ *(?:#{1,6} +|[-+*] +|\d+[.)] +|> *|```|~~~)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\)/m.test(text)
}

function textEntry(text) {
  return { kind: hasMarkdown(text) ? 'markdown' : 'text', text }
}

function element(tag, text, attrs = {}) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
  return node
}

export function richClipboard(html) {
  const template = element('template')
  template.innerHTML = html
  function visit(node, depth = 0) {
    if (depth > 60) return ''
    if (node.nodeType === Node.TEXT_NODE) return node.textContent.replace(/[\\`*_\[\]#>]/g, '\\$&')
    const tag = node.nodeName.toLowerCase()
    if (['script', 'style', 'iframe', 'object', 'img', 'template'].includes(tag)) return ''
    const text = [...node.childNodes].map(child => visit(child, depth + 1)).join('')
    if (tag === 'strong' || tag === 'b') return text ? '**' + text + '**' : ''
    if (tag === 'em' || tag === 'i') return text ? '*' + text + '*' : ''
    if (tag === 'li') return '- ' + text.trim() + '\n'
    if (/^h[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1])) + ' ' + text.trim() + '\n\n'
    if (tag === 'br') return '\n'
    if (['div', 'p', 'ul', 'ol', 'blockquote', 'pre'].includes(tag)) return text + '\n\n'
    return text
  }
  return visit(template.content).trim()
}

function button(label, run) {
  const node = element('button', label, { type: 'button' })
  node.addEventListener('click', run)
  return node
}

function fileBase64(file, progress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onprogress = ({ loaded, total }) => { if (total > 0) progress(Math.min(99, Math.round(100 * loaded / total))) }
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.readAsDataURL(file)
  })
}

export function mountShares(panel, call, nativeSave, renderMarkdown, clipboard) {
  const scoped = Boolean(clipboard && typeof clipboard === 'object' && clipboard.scoped)
  const account = scoped ? String(clipboard.account || '') : ''
  if (scoped) clipboard = null
  const status = element('p', '', { role: 'status', 'aria-atomic': 'true' })
  const signedOut = element('p', scoped ? 'Connect to Relay to send or receive shares.' : 'Connect with a Relay Inbox session to share across your devices.')
  const workspace = element('div')
  const recipient = element('input', '', {
    id: 'share-recipient', autocomplete: 'off', autocapitalize: 'none', 'aria-describedby': 'share-expiry',
  })
  const expiryHelp = element('p', 'Leave the recipient blank to send to your devices. Shares expire after 24 hours.', { id: 'share-expiry' })
  const input = element('textarea', '', { rows: '2', 'aria-label': scoped ? 'Text to share' : 'Paste text into Shares', placeholder: scoped ? 'Enter or paste text' : 'Paste here or drop a file' })
  const picker = element('input', '', { type: 'file', multiple: '', 'aria-label': 'Choose files to share' })
  const progress = element('progress', '', { 'aria-label': 'Preparing file' })
  progress.hidden = true
  const storageUsage = element('p', '', { class: 'shares-usage' })
  storageUsage.hidden = true
  const rows = element('ul', '', { class: 'shares-list', 'aria-label': 'Your shares' })
  const preview = element('div', '', { id: 'share-preview-' + ++nextPreview, class: 'shares-preview', tabindex: '-1' })
  const action = element('div')
  const clipboardButton = button('Add the clipboard to the share', () => void addClipboard())
  clipboardButton.hidden = true
  const clipboardReview = element('div', '', { role: 'group', 'aria-label': 'Confirm sharing sensitive clipboard text' })
  clipboardReview.hidden = true
  const clipboardWarning = element('p', 'This clipboard may contain a password or secret. Send it to your private Shares, where signed-in devices can read it for 24 hours?')
  clipboardWarning.id = preview.id + '-clipboard-warning'
  const confirmClipboard = button('Share clipboard anyway', () => void addClipboard(clipboardApproval))
  confirmClipboard.setAttribute('aria-describedby', clipboardWarning.id)
  clipboardReview.append(clipboardWarning, confirmClipboard, button('Cancel', () => hideClipboardReview(true)))
  if (scoped) workspace.append(element('label', 'CleverTree recipient', { for: 'share-recipient' }), recipient, expiryHelp)
  panel.append(signedOut, workspace, status)
  const send = button(scoped ? 'Send share' : 'Share typed text', () => {
    const text = input.value
    const files = scoped ? [...picker.files] : []
    const entries = files.length ? files.map(file => ({ kind: 'file', file })) : text.trim() ? [textEntry(text)] : []
    if (entries.length) {
      input.value = ''
      if (scoped) picker.value = ''
      void publish(entries)
    } else if (scoped) {
      tell('Enter text or choose a file to share.')
    }
  })
  workspace.append(input, send, ...(scoped ? [picker] : [clipboardButton, clipboardReview, picker]), progress, action, storageUsage, rows)
  let token = '', active = false, generation = 0, loading = false, sending = false, timer = null
  let revision = '', previewId = '', reading = 0, items = []
  let clipboardCheck = 0, clipboardBusy = false, clipboardApproval = null

  function hideClipboardReview(restoreFocus = false) {
    clipboardApproval = null
    clipboardReview.hidden = true
    if (restoreFocus) (clipboardButton.hidden ? input : clipboardButton).focus()
  }
  function clipboardPreviews() {
    return items.filter(item => item.kind === 'text' || item.kind === 'markdown')
      .map(({ id, size, preview }) => ({ id, size, preview }))
  }
  async function refreshClipboardOffer() {
    if (!clipboard || !active || !token || document.hidden) return
    const turn = generation
    const check = ++clipboardCheck
    const offered = await clipboard.offer(clipboardPreviews()).catch(() => false)
    if (turn !== generation || check !== clipboardCheck || !active) return
    const focused = panel.getRootNode().activeElement === clipboardButton
    clipboardButton.hidden = !offered
    if (focused && !offered) input.focus()
  }
  async function addClipboard(confirm = null) {
    if (!clipboard || !active || !token || clipboardBusy) return
    const turn = generation
    clipboardBusy = true
    clipboardButton.disabled = true
    confirmClipboard.disabled = true
    tell('Checking clipboard…')
    try {
      const approval = await clipboard.add(clipboardPreviews(), confirm)
      if (turn !== generation) return
      if (approval != null) {
        clipboardApproval = approval
        clipboardReview.hidden = false
        clipboardBusy = false
        clipboardButton.disabled = false
        confirmClipboard.disabled = false
        tell('Review the clipboard sharing warning.')
        confirmClipboard.focus()
      } else {
        hideClipboardReview(clipboardReview.contains(panel.getRootNode().activeElement))
      }
    } catch (error) {
      if (turn !== generation) return
      clipboardBusy = false
      clipboardButton.disabled = false
      confirmClipboard.disabled = false
      hideClipboardReview(clipboardReview.contains(panel.getRootNode().activeElement))
      tell(error?.message || String(error))
      void load()
    }
  }


  function tell(text) { status.textContent = text }
  function showUsage(usage) {
    const values = ['used_bytes', 'limit_bytes', 'kept_bytes', 'kept_limit_bytes']
    storageUsage.hidden = !usage || !values.every(key => Number.isSafeInteger(usage[key]) && usage[key] >= 0)
    if (storageUsage.hidden) {
      storageUsage.textContent = ''
      return
    }
    const text = `${sizeLabel(usage.used_bytes)} of ${sizeLabel(usage.limit_bytes)} total · ` +
      `${sizeLabel(usage.kept_bytes)} of ${sizeLabel(usage.kept_limit_bytes)} kept`
    if (storageUsage.textContent !== text) storageUsage.textContent = text
  }
  function request(action, args = {}) { return call({ ...args, action }, token) }
  function setAction(label, run) {
    const focused = action.contains(panel.getRootNode().activeElement)
    action.replaceChildren(...(label ? [button(label, run)] : []))
    if (focused) (action.firstElementChild || input).focus()
  }
  async function load() {
    if (loading || !active || !token || document.hidden) return
    const turn = generation
    loading = true
    try {
      const { items: nextItems, usage } = await request('list')
      if (turn !== generation || !active) return
      showUsage(usage)
      const serialized = JSON.stringify(nextItems)
      if (serialized !== revision) {
        revision = serialized
        items = nextItems
        render()
      }
      void refreshClipboardOffer()
    } catch (error) {
      if (turn === generation && !sending) tell(error?.message || String(error))
    } finally { if (turn === generation) loading = false }
  }
  async function itemAction(task, message) {
    const turn = generation
    try {
      const result = await task()
      if (turn !== generation) return
      tell(message)
      return result
    } catch (error) { if (turn === generation) tell(error?.message || String(error)) }
  }
  function render() {
    const current = panel.getRootNode().activeElement?.dataset?.shareFocus
    const itemKey = item => scoped ? (item.sender || '') + ':' + item.id : item.id
    if (!items.some(item => itemKey(item) === previewId)) {
      previewId = ''
      reading++
      preview.replaceChildren()
    }
    rows.replaceChildren()
    for (const item of items) {
      const row = element('li', '', { class: 'share-card' })
      const open = itemKey(item) === previewId
      const content = element('section', '', { class: 'share-content', 'aria-label': item.kind === 'file' ? 'Shared file' : 'Shared text' })
      const markdown = item.kind === 'markdown' || hasMarkdown(item.preview || '')
      content.append(element('p', item.name || (markdown ? 'Shared Markdown' : 'Shared text'), { class: 'share-name' }))
      if (open) content.append(preview)
      else if (item.preview) {
        const excerpt = element('div', item.preview, { class: 'share-excerpt' })
        content.append(excerpt)
        if (markdown) void renderExcerpt(item.preview, excerpt)
      }
      const footer = element('div', '', { class: 'share-footer' })
      const metadata = element('div', '', { class: 'share-metadata' })
      const actions = element('div', '', { class: 'share-actions' })
      const expiry = item.expires_at === null ? 'Kept' : 'Expires ' + new Date(item.expires_at * 1000).toLocaleString()
      metadata.append(element('span', expiry))
      const name = item.name || 'shared text'
      const received = scoped && item.sender && item.sender !== account
      const address = received ? { id: item.id, sender: item.sender } : { id: item.id }
      if (received) metadata.append(element('span', 'From ' + item.sender))
      else if (scoped && item.recipient) metadata.append(element('span', 'To ' + item.recipient))
      function control(label, run) {
        const node = button(label, run)
        node.setAttribute('aria-label', label + ' ' + name)
        node.dataset.shareFocus = itemKey(item) + label
        return node
      }
      const kept = element('input', '', { type: 'checkbox' })
      kept.checked = item.expires_at === null
      kept.setAttribute('aria-label', 'Keep ' + name)
      kept.dataset.shareFocus = itemKey(item) + 'keep'
      kept.addEventListener('change', async () => {
        kept.disabled = true
        const result = await itemAction(() => request('keep', { id: item.id, keep: kept.checked }), 'Retention updated.')
        if (!result) kept.checked = !kept.checked
        kept.disabled = false
        void load()
      })
      const keepLabel = element('label')
      keepLabel.append(kept, element('span', 'Keep'))
      if (!received && !(scoped && item.recipient)) metadata.append(keepLabel)
      if (item.kind === 'file') {
        actions.append(control('Download', () => void download(address)))
      } else {
        const view = control(open ? 'Hide' : 'View', () => void showText(address))
        view.dataset.shareFocus = itemKey(item) + 'View'
        view.setAttribute('aria-expanded', String(open))
        if (open) view.setAttribute('aria-controls', preview.id)
        actions.append(view, control('Copy', () => void copy(address)))
      }
      if (!received) actions.append(control('Delete now', () => void remove([item.id])))
      footer.append(metadata, actions)
      row.append(content, footer)
      rows.append(row)
    }
    if (!items.length) rows.append(element('li', 'No shares yet.'))
    if (current) ([...rows.querySelectorAll('[data-share-focus]')].find(node => node.dataset.shareFocus === current) || input).focus()
  }
  async function renderExcerpt(text, excerpt) {
    try {
      const markup = await renderMarkdown(text)
      if (excerpt.isConnected) excerpt.replaceChildren(preparePreview(markup).excerpt())
    } catch { /* Leave the text visible if the renderer cannot load. */ }
  }
  async function showText(address) {
    const id = !scoped
      ? (typeof address === 'string' ? address : address.id)
      : ((typeof address === 'string' ? '' : (address.sender || '')) + ':' + (typeof address === 'string' ? address : address.id))
    const readArgs = typeof address === 'string' ? { id: address } : address
    const read = ++reading
    const turn = generation
    if (previewId === id) {
      previewId = ''
      preview.replaceChildren()
      render()
      return
    }
    previewId = id
    preview.replaceChildren(element('p', 'Loading shared text…'))
    render()
    const current = () => read === reading && turn === generation && previewId === id
    let item
    try {
      const result = await request('read', readArgs)
      item = result.item
    } catch (error) {
      if (current()) {
        preview.replaceChildren(element('p', 'Shared text unavailable.'))
        tell(error?.message || String(error))
      }
      return
    }
    if (!current()) return
    tell('Shared text opened.')
    const { kind, text } = item
    preview.replaceChildren(element('pre', text))
    if (kind !== 'markdown' && !hasMarkdown(text)) return
    try {
      const markup = await renderMarkdown(text)
      if (!current()) return
      const frame = element('iframe', '', { title: 'Shared Markdown', sandbox: '', referrerpolicy: 'no-referrer' })
      frame.srcdoc = preparePreview(markup).render()
      preview.replaceChildren(frame)
    } catch { /* Plain text stays available if the renderer cannot load. */ }
  }
  async function copy(address) {
    const readArgs = typeof address === 'string' ? { id: address } : address
    await itemAction(async () => {
      const turn = generation
      const text = request('read', readArgs).then(({ item }) => {
        if (turn !== generation) throw new Error('The Inbox session changed.')
        return item.text
      })
      if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': text.then(value => new Blob([value], { type: 'text/plain' })),
        })])
      } else {
        await navigator.clipboard.writeText(await text)
      }
    }, 'Copied.')
  }
  async function download(address) {
    const readArgs = typeof address === 'string' ? { id: address } : address
    await itemAction(async () => {
      const turn = generation
      const { item } = await request('read', readArgs)
      if (turn !== generation) return
      if (nativeSave) return nativeSave(item)
      const blob = new Blob([Uint8Array.from(atob(item.data), c => c.charCodeAt(0))], { type: 'application/octet-stream' })
      const url = URL.createObjectURL(blob)
      const link = element('a', '', { href: url, download: item.name })
      panel.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    }, 'Download requested.')
  }
  async function remove(ids) {
    if (!ids.length) return
    const result = await itemAction(() => Promise.all(ids.map(id => request('delete', { id }))), 'Share removed.')
    if (result) setAction('', null)
    void load()
  }
  async function publish(entries, retry = false) {
    if (!token || !active || !entries.length) return
    if (sending) {
      tell('Wait for the current upload before sharing another item.')
      return
    }
    const turn = generation
    const destination = scoped ? recipient.value.trim().toLowerCase() : ''
    const pending = retry ? entries : entries.map(entry => ({
      ...entry, id: crypto.randomUUID().replaceAll('-', ''), recipient: destination,
    }))
    sending = true
    setAction('', null)
    const done = []
    try {
      while (pending.length && turn === generation) {
        const { file, id, kind, text } = pending[0]
        let args = { id, kind, text }
        if (file) {
          if (file.size > FILE_LIMIT || file.name.length > 180) throw new Error('Choose files up to 5 MiB with names up to 180 characters.')
          progress.hidden = false
          progress.value = 0
          progress.max = 100
          tell('Preparing ' + file.name + '…')
          args = { id, kind, name: file.name, data: await fileBase64(file, value => { progress.value = value }) }
          progress.removeAttribute('value')
        } else if (encoder.encode(text).length > TEXT_LIMIT) throw new Error('Clipboard text must fit within 64 KiB.')
        if (turn !== generation) return
        tell(file ? 'Uploading ' + file.name + '…' : 'Sharing text…')
        if (pending[0].recipient) args.recipient = pending[0].recipient
        await request('create', args)
        pending.shift()
        done.push(id)
      }
      if (turn === generation) tell(done.length === 1 ? 'Shared.' : 'Shares published.')
    } catch (error) {
      if (turn === generation) tell(error?.message || String(error))
    } finally {
      if (turn === generation) {
        progress.hidden = true
        sending = false
        if (done.length) setAction('Undo', () => void remove(done))
        if (pending.length) action.append(button('Retry sharing', () => void publish(pending, true)))
        void load()
      }
    }
  }

  function transfer(event, data) {
    if (scoped || !data) return
    const files = [...data.files]
    const markdown = data.getData('text/markdown')
    const plain = data.getData('text/plain')
    const html = data.getData('text/html')
    const rich = html && html.length <= TEXT_LIMIT * 4 ? richClipboard(html) : ''
    const entries = files.length ? files.map(file => ({ kind: 'file', file })) :
      markdown || rich ? [{ kind: 'markdown', text: markdown || rich }] : plain.trim() ? [textEntry(plain)] : []
    if (entries.length) {
      event.preventDefault()
      void publish(entries)
    }
  }
  if (!scoped) input.addEventListener('paste', event => transfer(event, event.clipboardData))
  workspace.addEventListener('dragover', event => {
    if (!scoped && [...event.dataTransfer.types].some(type => ['Files', 'text/plain', 'text/html', 'text/markdown'].includes(type))) {
      event.preventDefault()
    }
  })
  workspace.addEventListener('drop', event => transfer(event, event.dataTransfer))
  if (!scoped) picker.addEventListener('change', () => {
    const files = [...picker.files]
    picker.value = ''
    void publish(files.map(file => ({ kind: 'file', file })))
  })

  return (nextActive, nextToken, clipboardMessage) => {
    if (nextToken !== token) {
      token = nextToken
      generation++
      loading = sending = false
      revision = previewId = input.value = recipient.value = ''
      if (scoped) picker.value = ''
      items = []
      clipboardCheck++
      clipboardBusy = false
      clipboardButton.disabled = false
      confirmClipboard.disabled = false
      clipboardButton.hidden = true
      hideClipboardReview()
      showUsage(null)
      reading++
      progress.hidden = true
      rows.replaceChildren()
      preview.replaceChildren()
      setAction('', null)
      tell('')
    }
    active = nextActive
    if (!active) hideClipboardReview()
    if (clipboardMessage) {
      clipboardBusy = false
      clipboardButton.disabled = false
      confirmClipboard.disabled = false
      if (active && token) tell(clipboardMessage)
    }
    workspace.hidden = !token
    signedOut.hidden = Boolean(token)
    if (timer !== null) clearInterval(timer)
    timer = active && token ? setInterval(() => void load(), 4000) : null
    if (timer !== null) void load()
  }
}
