export const ENDPOINT = 'https://api.clevertree.chat/mcp'

const tools = {
  passkey_begin: 'mcp_auth_begin',
  passkey_status: 'mcp_auth_status',
  approve_totp: 'mcp_auth_approve_totp',
  redeem: 'mcp_auth_redeem',
  resume: 'mcp_auth_resume_inbox',
  forget: 'mcp_auth_forget_inbox',
  share: 'inbox_share',
  scoped_share: 'clevertree_share',
  share_begin: 'mcp_auth_begin',
  share_approve_totp: 'mcp_auth_approve_totp',
  mailbox_list: 'inbox_mail_list',
  mailbox_read: 'inbox_mail_preview',
  mailbox_asset: 'inbox_mail_asset',
  mailbox_mark_read: 'inbox_mail_mark_read',
  mailbox_mark_unread: 'inbox_mail_mark_unread',
}

class InboxError extends Error {
  constructor(message, status = 0) {
    super(message)
    this.status = status
  }
}

function requestError(status) {
  if (status === 401) return new InboxError('Your Relay session expired. Connect with a new access token.', 401)
  if (status === 403) return new InboxError('This Relay account lacks permission for that inbox action.', 403)
  return new InboxError('The fleet could not complete the inbox request. Try again.', status)
}

function decode(body) {
  try {
    return JSON.parse(body)
  } catch {
    // The fleet currently responds with JSON. Accept a Streamable HTTP response as well.
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
      if (!data.length) continue
      try {
        const message = JSON.parse(data.map(line => line.slice(5).trimStart()).join('\n'))
        if (message.id === 1) return message
      } catch {
        continue
      }
    }
    throw new InboxError('The fleet sent an invalid inbox response.')
  }
}

function failureStatus(error) {
  const code = error?.http_status || error?.status || error?.statusCode || error?.data?.status
  if (Number(code) === 401 || ['authentication_required', 'unauthorized', 'invalid_token'].includes(error?.error)) return 401
  if (Number(code) === 403 || ['forbidden', 'permission_denied', 'insufficient_scope'].includes(error?.error)) return 403
  return 0
}

export function unwrapMailReply(status, body, operation) {
  if (status < 200 || status >= 300) throw requestError(status)
  const envelope = decode(body)
  const changesReadStatus = ['mailbox_mark_read', 'mailbox_mark_unread'].includes(operation)
  if (envelope?.jsonrpc !== '2.0' || envelope.id !== 1) {
    throw new InboxError('The fleet sent an invalid inbox response.')
  }
  if (envelope.error) {
    if (['share', 'scoped_share'].includes(operation) && envelope.error.data?.error === 'unknown_tool') {
      throw new InboxError('Shares are unavailable on this Relay server.', 501)
    }
    if (changesReadStatus && envelope.error.data?.error === 'unknown_tool') {
      throw new InboxError('Relay has not enabled this read-status action yet.', 501)
    }
    throw requestError(failureStatus(envelope.error))
  }
  const result = envelope.result
  if (!result || typeof result !== 'object') throw requestError(0)
  const text = result.content?.find(item => item.type === 'text')?.text
  let data = result.structuredContent
  if (!data && typeof text === 'string') {
    try {
      data = JSON.parse(text)
    } catch {
      if (!result.isError) throw new InboxError('The fleet sent an invalid inbox response.')
    }
  }
  if (result.isError || !data || data.ok === false || data.error) {
    const failure = data || result
    if (['share', 'scoped_share'].includes(operation)) {
      const messages = {
        shares_account_required: operation === 'scoped_share' ? 'Connect with an account that has Share access.' : 'Reconnect to Relay with your Inbox account to use Shares.',
        invalid_share_recipient: 'Check the recipient’s CleverTree account name and try again.',
        share_conflict: 'This send already has a different recipient. Start a new share.',
        shares_quota: 'Shares is full. Delete an item and retry.',
        shares_kept_quota: 'Kept Shares is full. Turn off Keep on another item or delete it, then try again.',
        share_not_found: 'This share has expired or been removed.',
        invalid_share_content: 'This share exceeds the size limit or has an invalid file name.',
      }
      if (messages[failure.error]) throw new InboxError(messages[failure.error])
    }
    if (failure.error === 'invalid_status' && failure.status === 'awaiting_passkey') {
      throw new InboxError('Still waiting for approval. Approve the request with a passkey or authenticator, then check again.')
    }
    if (failure.error === 'mail_mark_read_approval_required') {
      throw new InboxError('Disconnect and approve Inbox again to change a message’s read status.', 403)
    }
    if (changesReadStatus && failure.error === 'not_found') {
      throw new InboxError('This message is no longer available. Refresh Inbox and try again.', 404)
    }
    if (failure.error === 'mail_mark_read_conflict') {
      throw new InboxError('Inbox could not change this message’s read status. Refresh before trying again.')
    }
    if (['mailbox_scope_required', 'mailbox_access_unavailable'].includes(failure.error)) {
      throw new InboxError('Your mailbox session is unavailable. Reconnect to Relay.', 401)
    }
    if (['passkeys_unavailable', 'scoped_grant_unavailable'].includes(failure.error)) {
      throw new InboxError('Relay has not enabled personal mailbox approval.')
    }
    if (['expired', 'not_found', 'invalid_status', 'approval_revoked', 'invalid_request_proof', 'request_unavailable'].includes(failure.error)) {
      throw new InboxError('This approval request is no longer active. Start a new request.', 410)
    }
    if (failure.error === 'invalid_totp') {
      throw new InboxError('That authenticator code was not accepted. Use the current code from the enrolled Relay authenticator, or a recovery code.')
    }
    if (failure.error === 'account_not_allowed') {
      throw new InboxError('This account cannot approve the request.')
    }
    if (failure.error === 'invalid_grant_request') {
      throw new InboxError('Select at least one grant that this request can approve.')
    }
    if (failure.error === 'no_remembered_mac') throw new InboxError('Connect with a passkey or authenticator.', 404)
    if (failure.error === 'remembered_mac_unavailable') {
      throw new InboxError('This Mac’s remembered access ended. Connect with a passkey or authenticator.', 410)
    }
    if (failure.error === 'rate_limited') throw new InboxError('Relay is limiting approval requests. Wait and try again.')
    throw requestError(failureStatus(failure))
  }
  return data
}

function string(value) {
  return typeof value === 'string' ? value : ''
}

function source(message) {
  return string(message.recipient) || string(message.origin) || string(message.box) || string(message.host)
    || string(message.to).match(/@([^>,;\s]+\.[^>,;\s]+)/)?.[1]?.toLowerCase()
    || 'Other'
}

export function listMessages(payload) {
  const rows = payload.mail?.messages ?? payload.messages ?? payload.mail
  if (!Array.isArray(rows)) throw new InboxError('The fleet sent an invalid message list.')
  const ids = new Set()
  return rows.map(row => {
    const id = string(row?.id)
    if (!id || ids.has(id)) throw new InboxError('The fleet sent an invalid message identifier.')
    ids.add(id)
    return {
      id,
      from: string(row.from),
      to: string(row.recipient) || string(row.to),
      subject: string(row.subject) || '(No subject)',
      date: string(row.date),
      source: source(row),
      unread: row.unread === true,
    }
  })
}

export function messageBody(payload, expectedId) {
  const message = payload.message
  if (!message || (message.id !== undefined && message.id !== expectedId) || typeof message.body !== 'string') {
    throw new InboxError('The fleet sent an invalid message.')
  }
  return message.body
}

export function messagePreview(payload, expectedId) {
  const text = messageBody(payload, expectedId)
  const message = payload.message
  const result = { text, html: typeof message.html === 'string' ? message.html : '' }
  if (typeof message.markdown === 'string') result.markdown = message.markdown
  for (const field of ['html_images', 'markdown_images']) {
    if (message[field] && typeof message[field] === 'object' && !Array.isArray(message[field])) {
      result[field] = message[field]
    }
  }
  return result
}

export function createMailClient({ invoke, fetch: send = globalThis.fetch } = {}) {
  return async (operation, args = {}, token = '') => {
    if (!Object.hasOwn(tools, operation)) throw new InboxError('Unknown inbox action.')
    if (!invoke && ['resume', 'forget'].includes(operation)) throw new InboxError('Remembered access requires the Mac app.')
    if (invoke && ['scoped_share', 'share_begin', 'share_approve_totp'].includes(operation)) {
      throw new InboxError('Open the Share workspace to use Share approval.')
    }
    const needsToken = ['share', 'scoped_share', 'mailbox_list', 'mailbox_read', 'mailbox_asset', 'mailbox_mark_read', 'mailbox_mark_unread'].includes(operation)
    if (needsToken && !/^[!-~]{1,8192}$/.test(token)) throw requestError(401)
    if (['mailbox_read', 'mailbox_asset', 'mailbox_mark_read', 'mailbox_mark_unread'].includes(operation) && (typeof args.id !== 'string' || !args.id || args.id.length > 4096)) {
      throw new InboxError('Invalid message identifier.')
    }
    if (['approve_totp', 'share_approve_totp'].includes(operation)) {
      if (typeof args.account !== 'string' || !args.account.trim() || args.account.length > 64) {
        throw new InboxError('Enter the Relay account.')
      }
      if (typeof args.code !== 'string' || !args.code.trim() || args.code.length > 64) {
        throw new InboxError('Enter the current authenticator code, or a recovery code.')
      }
    }
    const defaultGrants = ['inbox.mail.read', 'inbox.mail.mark_read', 'inbox.mail.mark_unread', 'fleet.manage']
    const grants = Array.isArray(args.grants) && args.grants.length ? args.grants.filter(item => defaultGrants.includes(item)) : defaultGrants
    const parameters = {
      passkey_begin: {
        approval_method: 'passkey',
        grants,
        service_id: grants.includes('inbox.mail.read') ? 'clevertree-inbox' : 'clevertree-fleet',
        allow_mark_read: grants.includes('inbox.mail.mark_read'),
        allow_mark_unread: grants.includes('inbox.mail.mark_unread'),
      },
      passkey_status: { challenge_id: args.challenge_id },
      approve_totp: {
        challenge_id: args.challenge_id, request_proof: args.request_proof,
        account: String(args.account || '').trim(), code: String(args.code || '').trim(),
        grants,
      },
      redeem: { challenge_id: args.challenge_id, request_proof: args.request_proof },
      share: args,
      scoped_share: args,
      share_begin: { approval_method: 'passkey', service_id: 'clevertree-share' },
      share_approve_totp: {
        challenge_id: args.challenge_id, request_proof: args.request_proof,
        account: String(args.account || '').trim(), code: String(args.code || '').trim(),
      },
      mailbox_list: {},
      mailbox_read: { id: args.id },
      mailbox_asset: { id: args.id, url: args.url, kind: args.kind },
      mailbox_mark_read: { id: args.id },
      mailbox_mark_unread: { id: args.id },
    }
    if (operation === 'mailbox_read' && args.include_html === true) parameters.mailbox_read.include_html = true
    if (invoke && operation === 'redeem' && args.remember_mac === true) parameters.redeem.remember_mac = true
    let response
    try {
      if (invoke) {
        const request = { operation }
        if (operation === 'passkey_begin') request.grants = grants
        else Object.assign(request, parameters[operation])
        response = await invoke('inbox_request', { request, token })
      } else {
        const headers = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' }
        if (needsToken) headers.Authorization = 'Bearer ' + token
        const result = await send(ENDPOINT, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(20000),
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0', id: 1, method: 'tools/call',
            params: { name: tools[operation], arguments: parameters[operation] },
          }),
        })
        response = { status: result.status, body: await result.text() }
      }
    } catch (error) {
      if (error === 'keychain_unavailable') throw new InboxError('Inbox could not access your macOS Keychain.')
      throw new InboxError('Could not reach the Relay fleet. Check your connection and try again.')
    }
    return unwrapMailReply(response.status, response.body, operation)
  }
}
