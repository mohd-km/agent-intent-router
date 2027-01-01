import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import example from '../config/tool-catalog.example.json' with { type: 'json' }
import {
  MAX_UNBOUNDED_READ_BYTES, checkInput, checkReadSize, createToolCatalog, guardedRead, validateToolCatalog
} from '../src/index.js'

const tool = (extra = {}) => ({
  domains: { demo: { actions: { run: {
    description: 'Run it', risk: 'read', requires_gate: false, execution_tier: 't0_deterministic', ...extra
  } } } }
})

test('the example catalog validates and lists tools with their tiers', () => {
  const catalog = createToolCatalog(example)
  const all = catalog.list()
  for (const id of ['comms.send', 'dispatch.spawn', 'dispatch.think', 'route.context', 'route.intent']) assert.ok(all.some(t => t.id === id), id)
  assert.deepEqual(catalog.list({ tier: 't2_think' }).map(t => t.id), ['dispatch.think', 'docs.draft'])
  assert.deepEqual(catalog.list({ domain: 'route' }).map(t => t.id), ['route.intent', 'route.context'])
})

test('a function sees its own tools plus unscoped tools', () => {
  const catalog = createToolCatalog(example)
  assert.deepEqual(catalog.list({ function: 'network' }).map(t => t.id), ['route.context', 'comms.send', 'people.lookup', 'docs.search'])
  assert.deepEqual(catalog.list({ function: 'build', domain: 'dispatch' }).map(t => t.id), ['dispatch.spawn', 'dispatch.think'])
  assert.ok(!catalog.list({ function: 'build' }).some(t => t.id === 'billing.refund'))
  assert.match(catalog.scopedPack('build'), /dispatch\.think \[t2_think, write, gated\]/)
  assert.match(catalog.scopedPack('build', { maxChars: 60 }), /\[trimmed\]$/)
})

test('invalid entries fail loudly', () => {
  assert.throws(() => validateToolCatalog(tool({ risk: 'danger' })), /risk must be one of/)
  assert.throws(() => validateToolCatalog(tool({ execution_tier: 'turbo' })), /execution_tier/)
  assert.throws(() => validateToolCatalog(tool({ risk: 'spend', requires_gate: false })), /must set requires_gate/)
  assert.throws(() => validateToolCatalog(tool({ requires_gate: 'no' })), /requires_gate must be true or false/)
  assert.throws(() => validateToolCatalog(tool({ inputSchema: { type: 'object', properties: { a: { type: 'text' } } } })), /valid type/)
  assert.throws(() => validateToolCatalog(tool({ inputSchema: { type: 'object', required: ['x'] } })), /not a property/)
  assert.throws(() => validateToolCatalog({}), /domains/)
})

test('arguments are typed, defaulted and closed', () => {
  const catalog = createToolCatalog(example)
  assert.deepEqual(catalog.check('dispatch.spawn', { task: 'x' }), { ok: true, value: { task: 'x', mode: 'fast' } })
  assert.deepEqual(catalog.check('route.context', { task: 'x' }).value, { task: 'x', maxChars: 4096 })
  assert.deepEqual(catalog.check('dispatch.spawn', { task: 'x', mode: 'turbo', extra: 1 }).errors,
    ['unknown argument "extra"', '"mode" must be one of fast, think'])
  assert.deepEqual(catalog.check('route.intent', {}).errors, ['missing required argument "query"'])
  assert.equal(checkInput({ type: 'object', properties: { n: { type: 'integer' } } }, { n: 1.5 }).ok, false)
  assert.throws(() => catalog.check('nope.nope', {}), /Unknown tool/)
})

test('the gate fails closed', () => {
  const catalog = createToolCatalog(example)
  assert.equal(catalog.evaluate('route.intent').allowed, true)
  assert.equal(catalog.evaluate('route.intent').tier, 't0_deterministic')
  assert.deepEqual(catalog.evaluate('comms.send'), { allowed: false, held: true, reason: 'outward tool needs approval' })
  assert.equal(catalog.evaluate('dispatch.spawn').held, true)
  assert.deepEqual(catalog.evaluate('missing.tool'), { allowed: false, held: true, reason: 'unknown tool' })
})

test('the read guard blocks large unbounded reads and allows bounded ranges', () => {
  assert.equal(MAX_UNBOUNDED_READ_BYTES, 61440)
  assert.equal(checkReadSize(1000).allowed, true)
  assert.equal(checkReadSize(61440).allowed, true)
  const blocked = checkReadSize(200 * 1024)
  assert.equal(blocked.allowed, false)
  assert.match(blocked.reason, /200 KB/)
  assert.equal(checkReadSize(200 * 1024, { startLine: 10, endLine: 20 }).allowed, true)
  assert.equal(checkReadSize(200 * 1024, { startLine: 20, endLine: 10 }).allowed, false)
  assert.throws(() => checkReadSize(-1), /non-negative/)
})

test('guardedRead returns only the requested lines from a large file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'read-guard-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const big = join(dir, 'big.txt')
  writeFileSync(big, Array.from({ length: 20000 }, (_, i) => `line ${i + 1}`).join('\n'))
  assert.equal(guardedRead(big).allowed, false)
  const part = guardedRead(big, { startLine: 3, endLine: 5 })
  assert.equal(part.text, 'line 3\nline 4\nline 5')
  assert.equal(part.lines, 3)
  const small = join(dir, 'small.txt')
  writeFileSync(small, 'a\nb')
  assert.equal(guardedRead(small).text, 'a\nb')
})
