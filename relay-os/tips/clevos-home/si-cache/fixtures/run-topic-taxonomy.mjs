#!/usr/bin/env node
/**
 * Offline contract: computer_topics.json ids 0–13 + topic_taxonomy fixture coverage.
 * Runtime assign/create/reassert lives in relay-gateway `cargo test --lib si_console_state`.
 */
import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const candidates = [
  join(__dirname, '../..'), // relay-os (canonical) or tip root
  join(__dirname, '../../../..'), // tip → relay-os
]
function resolve(rel) {
  for (const root of candidates) {
    try {
      const p = join(root, rel)
      readFileSync(p)
      return p
    } catch {
      /* try next */
    }
  }
  // Same-directory topics (tip/web si-cache layout)
  const local = join(__dirname, '..', rel.replace(/^si-cache\//, ''))
  try {
    readFileSync(local)
    return local
  } catch {
    throw new Error(`cannot resolve ${rel}`)
  }
}

const topicsDoc = JSON.parse(readFileSync(resolve('si-cache/topics/computer_topics.json'), 'utf8'))
const fixture = JSON.parse(readFileSync(resolve('si-cache/fixtures/topic_taxonomy.json'), 'utf8'))

let failed = false
function fail(msg) {
  console.error('FAIL', msg)
  failed = true
}

const topics = topicsDoc.topics
if (!Array.isArray(topics) || topics.length !== 14) {
  fail(`expected 14 topics, got ${topics?.length}`)
}

const byId = new Map()
const bySlug = new Map()
for (const t of topics) {
  if (byId.has(t.id)) fail(`duplicate topic id ${t.id}`)
  if (bySlug.has(t.slug)) fail(`duplicate slug ${t.slug}`)
  byId.set(t.id, t)
  bySlug.set(t.slug, t)
  if (!t.title || !t.kind) fail(`topic ${t.id} missing title/kind`)
  if (!Array.isArray(t.example_asks) || t.example_asks.length < 1) {
    fail(`topic ${t.slug} needs example_asks`)
  }
}

for (let id = 0; id <= 13; id++) {
  if (!byId.has(id)) fail(`missing static topic id ${id}`)
}

const expectedSlugs = [
  'general',
  'system-health',
  'files',
  'packages',
  'updates',
  'power',
  'unorganized',
  'finder',
  'file-history',
  'network',
  'apps',
  'devices',
  'storage',
  'security',
]
for (const slug of expectedSlugs) {
  if (!bySlug.has(slug)) fail(`missing slug ${slug}`)
}

const covered = new Set()
for (const c of fixture.cases || []) {
  if (!c.expect_topic_slug) {
    fail(`case missing expect_topic_slug: ${JSON.stringify(c)}`)
    continue
  }
  if (!bySlug.has(c.expect_topic_slug)) {
    fail(`fixture slug not in taxonomy: ${c.expect_topic_slug}`)
  }
  covered.add(c.expect_topic_slug)
  if (c.non_os && c.expect_topic_slug !== 'unorganized') {
    fail(`non_os case must expect unorganized: ${c.ask}`)
  }
}

for (const slug of expectedSlugs) {
  if (!covered.has(slug)) fail(`fixture matrix missing coverage for ${slug}`)
}

if (!fixture.batch_same_topic?.same_topic) {
  fail('batch_same_topic.same_topic must be true')
}
if (fixture.batch_different_families?.same_topic !== false) {
  fail('batch_different_families.same_topic must be false')
}
const diffSlugs = fixture.batch_different_families?.expect_slugs || []
if (!(diffSlugs.includes('network') && diffSlugs.includes('apps'))) {
  fail('batch_different_families must contrast network vs apps')
}

if (failed) {
  console.error('FAIL topic taxonomy contract')
  process.exit(1)
}
console.log('OK topic taxonomy', {
  topics: topics.length,
  cases: fixture.cases.length,
  covered: [...covered].sort(),
})
