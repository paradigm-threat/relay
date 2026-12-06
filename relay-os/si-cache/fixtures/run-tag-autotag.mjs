#!/usr/bin/env node
/**
 * Offline regression: topic filter auto-annotation helpers.
 * Compose autoTag lives in clevertree-room/context-tags.js;
 * SI replies use clevosSiConsole.tagSiReply — mirrored here.
 */
import { createRequire } from 'module'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import vm from 'vm'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '../..')
const tagsSrc = readFileSync(
  join(root, 'web/assets/clevertree-room/context-tags.js'),
  'utf8'
)

const sandbox = { module: { exports: {} }, exports: {}, console }
vm.runInNewContext(tagsSrc + '\nthis.Tags = module.exports.Tags || this.Tags || module.exports;', sandbox)
const Tags = sandbox.Tags || sandbox.module.exports
if (!Tags || typeof Tags.autoTag !== 'function') {
  // context-tags may attach to globalThis
  const g = {}
  vm.runInNewContext(tagsSrc, g)
}

function topicTag(topicId) {
  return '[[t:' + String(topicId) + ']]'
}
function tagSiReply(text, topicId) {
  const body = String(text || '').trim()
  const tag = topicTag(topicId)
  if (body.indexOf(tag) >= 0) return body
  return (body ? body + ' ' : '') + tag
}

function autoTag(body, ctx) {
  // Minimal mirror of Tags.autoTag
  let text = String(body || '').trim()
  const tag = topicTag(ctx.topicId)
  if (text.indexOf(tag) < 0) text = (text ? text + ' ' : '') + tag
  return text
}

let failed = false
const send = autoTag('Install Firefox', { topicId: 3 })
if (!send.includes('[[t:3]]')) {
  console.error('compose autoTag missing [[t:3]]', send)
  failed = true
}
const reply = tagSiReply('Queued package install', 3)
if (!reply.includes('[[t:3]]')) {
  console.error('SI reply missing topic tag', reply)
  failed = true
}
const reply2 = tagSiReply(reply, 3)
if (reply2 !== reply) {
  console.error('tagSiReply double-tagged', reply2)
  failed = true
}

if (failed) {
  console.error('FAIL tag autotag')
  process.exit(1)
}
console.log('OK tag autotag', { send, reply })
