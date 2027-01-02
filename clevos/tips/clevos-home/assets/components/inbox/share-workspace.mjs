import { createMailClient } from './inbox-client.mjs'
import { mountShares } from './inbox-shares.mjs'

const call = createMailClient()
const field = id => document.getElementById('share-' + id)
const form = field('sign-in')
const status = field('session-status')
const link = field('approval-link')
const disconnect = field('disconnect')
const panel = field('panel')
let challenge, timer, generation = 0, busy = false, updatePanel

function tell(message) { status.textContent = message }

async function begin() {
  if (challenge) return challenge
  const request = await call('share_begin')
  if (!/^[a-f0-9]{6}([a-f0-9]{6})?$/.test(request.challenge_id) || !request.request_proof) {
    throw new Error('Relay could not start Share authentication.')
  }
  challenge = request
  return request
}

async function redeem(request, turn) {
  const session = await call('redeem', {
    challenge_id: request.challenge_id, request_proof: request.request_proof,
  })
  if (turn !== generation) return
  const account = session.subject?.match(/^service:clevertree-share:([a-z0-9][a-z0-9_-]{0,62})$/)?.[1]
  if (!account || session.role !== 'relay_share_user' || !session.access_token) {
    throw new Error('Relay did not return a Share session.')
  }
  challenge = undefined
  form.reset()
  form.hidden = true
  link.hidden = true
  disconnect.hidden = false
  panel.replaceChildren()
  updatePanel = mountShares(panel, (args, token) => call('scoped_share', args, token), null,
    async text => {
      await import('../../clevertree-room/ct-builtins.js')
      return window.ClevertreeSiMarkdown.render(text, { widgets: false })
    }, { scoped: true, account })
  updatePanel(true, session.access_token)
  disconnect.focus()
  tell('Connected as ' + account + '.')
}

function checkApproval(request, turn) {
  timer = setTimeout(async () => {
    if (turn !== generation || request !== challenge) return
    try {
      const reply = await call('passkey_status', { challenge_id: request.challenge_id })
      if (turn !== generation || request !== challenge) return
      if (reply.ready_to_redeem || reply.status === 'passkey_approved') await redeem(request, turn)
      else if (reply.status === 'awaiting_passkey') checkApproval(request, turn)
      else {
        challenge = undefined
        link.hidden = true
        tell('Approval expired. Start again.')
      }
    } catch (error) {
      if (turn === generation) tell(error.message)
    }
  }, 2500)
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (busy) return
  busy = true
  clearTimeout(timer)
  const turn = ++generation
  try {
    const request = await begin()
    await call('share_approve_totp', {
      challenge_id: request.challenge_id, request_proof: request.request_proof,
      account: field('account').value.trim(), code: field('code').value.trim(),
    })
    await redeem(request, turn)
  } catch (error) {
    if (error.status === 410) challenge = undefined
    field('code').select()
    tell(error.message)
  } finally { busy = false }
})

field('use-passkey').addEventListener('click', async () => {
  if (busy) return
  busy = true
  clearTimeout(timer)
  const turn = ++generation
  try {
    const request = await begin()
    link.href = 'https://api.clevertree.chat/approve/' + request.challenge_id
    link.hidden = false
    link.focus()
    tell('Open the approval page to use your passkey or security key.')
    checkApproval(request, turn)
  } catch (error) { tell(error.message) } finally { busy = false }
})

disconnect.addEventListener('click', () => {
  ++generation
  clearTimeout(timer)
  challenge = undefined
  updatePanel?.(false, '')
  updatePanel = undefined
  panel.replaceChildren()
  disconnect.hidden = true
  form.hidden = false
  field('account').focus()
  tell('Disconnected.')
})
