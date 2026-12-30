import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const music = new URL('../../assets/components/music/', import.meta.url)
createRequire(import.meta.url)(new URL('music-vgm.js', music).pathname)
const createChipDecoder = globalThis.ClevertreeChipDecoder
const wasm = await WebAssembly.compile(await readFile(new URL('wasm/ct_vgm.wasm', music)))
const RATE = 44100
const CHUNK = 8192

/* A three-second VGM: one SN76489 square wave whose pitch steps every half second. */
function tune() {
  const data = [0x50, 0x90]
  for (let step = 0; step < 6; step++) {
    const period = 200 + step * 60
    data.push(0x50, 0x80 | (period & 15), 0x50, period >> 4, 0x61, 22050 & 255, 22050 >> 8)
  }
  data.push(0x66)
  const bytes = new Uint8Array(0x40 + data.length)
  const view = new DataView(bytes.buffer)
  bytes.set([0x56, 0x67, 0x6d, 0x20])
  view.setUint32(0x04, bytes.length - 4, true)
  view.setUint32(0x08, 0x150, true)
  view.setUint32(0x0c, 3579545, true)
  view.setUint32(0x18, 6 * 22050, true)
  view.setUint32(0x34, 0x0c, true)
  bytes.set(data, 0x40)
  return bytes
}

function start(bytes = tune(), count = 2) {
  const sent = []
  let wake = () => {}
  const handle = createChipDecoder((msg) => { sent.push(msg); wake() })
  const until = async (done) => {
    while (!done()) await new Promise((resolve) => { wake = resolve })
  }
  handle({ type: 'open', module: wasm, bytes, track: 0, rate: RATE, count })
  return { sent, handle, until, chunks: () => sent.filter((msg) => msg.type === 'chunk') }
}

function direct(bytes, seekMs) {
  const mod = new WebAssembly.Instance(wasm, {}).exports
  mod._initialize()
  mod.vgm_set_sample_rate(RATE)
  const ptr = mod.vgm_alloc(bytes.length)
  new Uint8Array(mod.memory.buffer, ptr, bytes.length).set(bytes)
  assert.equal(mod.vgm_open(ptr, bytes.length, 0), 1)
  if (seekMs != null) mod.vgm_seek(seekMs)
  const frames = mod.vgm_play(RATE * 20)
  return new Float32Array(mod.memory.buffer, mod.vgm_pcm_ptr(), frames * 2).slice()
}

function joined(chunks) {
  return chunks.flatMap((chunk) => Array.from(chunk.left))
}

test('opening reports the song, then decodes only the requested reserve', async () => {
  const song = start()
  await song.until(() => song.chunks().length === 2)
  assert.equal(song.sent[0].type, 'ready')
  assert.equal(song.sent[0].rate, RATE)
  assert.ok(song.sent[0].duration > 0)
  assert.deepEqual(song.chunks().map((chunk) => chunk.left.length), [CHUNK, CHUNK])
  assert.ok(song.chunks()[0].left.some((sample) => Math.abs(sample) > 0.01))
})

test('chunks join into exactly the audio of an uninterrupted decode', async () => {
  const song = start()
  await song.until(() => song.chunks().length === 2)
  while (!song.chunks().at(-1).ended) song.handle({ type: 'more', epoch: 0 })
  const count = song.sent.length
  song.handle({ type: 'more', epoch: 0 })
  assert.equal(song.sent.length, count, 'nothing follows the final chunk')
  const expected = direct(tune())
  const left = joined(song.chunks())
  assert.equal(left.length, expected.length / 2)
  assert.ok(left.every((sample, i) => sample === expected[i * 2]))
})

test('a seek restarts from the new position, even after the end, and ignores stale requests', async () => {
  const song = start(tune(), 40)
  await song.until(() => song.chunks().some((chunk) => chunk.ended))
  song.handle({ type: 'seek', epoch: 1, seconds: 1, count: 1 })
  const after = song.chunks().at(-1)
  assert.equal(after.epoch, 1)
  const expected = direct(tune(), 1000)
  assert.ok(after.left.every((sample, i) => sample === expected[i * 2]))
  const count = song.sent.length
  song.handle({ type: 'more', epoch: 0 })
  assert.equal(song.sent.length, count)
})

test('a file that is not game music fails instead of playing', async () => {
  const song = start(new Uint8Array(64))
  await song.until(() => song.sent.length)
  assert.deepEqual(song.sent.map((msg) => msg.type), ['failed'])
})
