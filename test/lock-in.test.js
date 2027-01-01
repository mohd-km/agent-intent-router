import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import example from '../config/tool-catalog.example.json' with { type: 'json' }
import {
  MAX_BRIEF_CHARS, auditRegistryDrift, compileBriefs, createHealthLedger, createRouter, createTier0Router,
  createToolCatalog, findModelReference, formatContextPack, isInternal, loadPlaybooks, parseFrontmatter, validateToolCatalog
} from '../src/index.js'

const one = (extra = {}) => ({ domains: { demo: { actions: { run: {
  description: 'Run it', risk: 'read', requires_gate: false, execution_tier: 't0_deterministic', ...extra
} } } } })

test('the sample registry covers nine domains with every risk level and no model names', () => {
  const catalog = createToolCatalog(example)
  const all = catalog.list()
  assert.equal(new Set(all.map(t => t.domain)).size, 9)
  assert.equal(all.length, 20)
  assert.deepEqual([...new Set(all.map(t => t.risk))].sort(), ['destructive', 'outward', 'read', 'spend', 'write'])
  for (const t of all) if (['outward', 'spend', 'destructive'].includes(t.risk)) assert.equal(t.requires_gate, true, t.id)
  assert.equal(findModelReference(example), null)
})

test('outward, spend and destructive actions must be gated; external is read as outward', () => {
  for (const risk of ['outward', 'spend', 'destructive']) {
    assert.throws(() => validateToolCatalog(one({ risk, requires_gate: false })), /must set requires_gate/)
  }
  assert.equal(validateToolCatalog(one({ risk: 'external', requires_gate: true }))[0].risk, 'outward')
  const catalog = createToolCatalog(example)
  assert.deepEqual(catalog.evaluate('infra.restart'), { allowed: false, held: true, reason: 'destructive tool needs approval' })
  assert.deepEqual(catalog.evaluate('billing.refund'), { allowed: false, held: true, reason: 'spend tool needs approval' })
})

test('hardcoded model fields and names are rejected', () => {
  assert.throws(() => validateToolCatalog(one({ model: 'any' })), /hardcoded field "model"/)
  assert.throws(() => validateToolCatalog(one({ description: 'Ask gpt-4o to run it' })), /hardcoded model name/)
  assert.throws(() => validateToolCatalog(one({ description: 'Use claude-sonnet for this' })), /hardcoded model name/)
  assert.doesNotThrow(() => validateToolCatalog(one({ description: 'Pick the model from the live catalog' })))
  assert.throws(() => validateToolCatalog(one({ handler: '' })), /handler must be a path/)
})

test('the drift audit finds unregistered scripts and missing handlers, and skips internal libraries', () => {
  const registry = { domains: { deploy: { actions: {
    status: { description: 'Status', risk: 'read', requires_gate: false, execution_tier: 't0_deterministic', handler: 'scripts/status.js' },
    release: { description: 'Release', risk: 'write', requires_gate: true, execution_tier: 't1_fast', handler: './scripts/release.js' },
    note: { description: 'Note', risk: 'read', requires_gate: false, execution_tier: 't1_fast' }
  } } } }
  const scripts = [
    { path: 'scripts/status.js', source: 'export default 1' },
    { path: 'scripts/rogue.js', source: 'export default 2' },
    { path: 'scripts/lib.js', source: '#!/usr/bin/env node\n// @internal shared helpers\n' },
    { path: 'scripts/util.py', source: '# @internal\nprint(1)' }
  ]
  const report = auditRegistryDrift(registry, scripts)
  assert.equal(report.ok, false)
  assert.deepEqual(report.unregistered, ['scripts/rogue.js'])
  assert.deepEqual(report.missingHandlers, [{ path: 'scripts/release.js', actions: ['deploy.release'] }])
  assert.equal(report.internal, 2)
  assert.equal(report.coveragePct, 50)
  assert.deepEqual(report.withoutHandler, ['deploy.note'])
  assert.equal(isInternal('const a = 1\n// @internal'), true)
  assert.equal(isInternal('const a = "@internal"'), false)
  const clean = auditRegistryDrift(registry, [scripts[0], { path: 'scripts/release.js', source: '' }, scripts[2]])
  assert.equal(clean.ok, true)
  assert.equal(clean.coveragePct, 100)
})

test('playbook frontmatter compiles into bounded per-function briefs', () => {
  assert.deepEqual(parseFrontmatter('---\nfunctions: [a, "b"]\ntitle: T\n---\nbody').meta, { functions: ['a', 'b'], title: 'T' })
  assert.deepEqual(parseFrontmatter('---\nfunctions:\n  - a\n  - b\n---\n').meta.functions, ['a', 'b'])
  const briefs = compileBriefs(loadPlaybooks(new URL('../config/playbooks', import.meta.url).pathname))
  assert.deepEqual(Object.keys(briefs), ['build', 'network', 'operations', 'research'])
  assert.match(briefs.build.text, /^\[BRIEF:build\] 2 playbooks\n- House rules:/)
  assert.deepEqual(briefs.operations.playbooks, ['house-rules.md', 'release-checklist.md', 'customer-reply.md'])
  const long = Array.from({ length: 30 }, (_, i) => ({
    path: `p${i}.md`, text: `---\nfunctions: [build]\n---\n# Playbook ${i}\n\n${'Keep it short and verify it live. '.repeat(20)}\n\n- rule one\n- rule two`
  }))
  const bounded = compileBriefs(long).build
  assert.equal(MAX_BRIEF_CHARS, 2200)
  assert.ok(bounded.chars <= 2200, String(bounded.chars))
  assert.equal(bounded.trimmed, true)
  assert.equal(bounded.playbooks.length, 30)
  assert.ok(compileBriefs(long, { maxChars: 400 }).build.chars <= 400)
  assert.throws(() => compileBriefs(long, { maxChars: 10 }), /at least 200/)
})

test('the health ledger marks degraded and failing actions and writes a compact warning', t => {
  let clock = 1_000_000
  const dir = mkdtempSync(join(tmpdir(), 'health-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'health.jsonl')
  const health = createHealthLedger({ file, now: () => clock })
  assert.equal(health.warning(), '')
  health.record({ action: 'deploy.release', ok: false, code: 'TIMEOUT' })
  health.record({ action: 'deploy.release', ok: false, code: 'TIMEOUT' })
  health.record({ action: 'docs.search', ok: true })
  assert.equal(health.status('deploy.release').state, 'degraded')
  health.record({ action: 'deploy.release', ok: false, code: 'TIMEOUT' })
  assert.equal(health.status('deploy.release').state, 'failing')
  const warning = health.warning()
  assert.match(warning, /^Health: homeostasis=failing \(1 open\); failing=deploy\.release\(3x\); scars=deploy\.release:TIMEOUT\(3x\)/)
  assert.ok(warning.length <= 320)
  assert.equal(health.warning({ actions: ['docs.search'] }), '')
  health.record({ action: 'deploy.release', ok: true })
  assert.equal(health.status('deploy.release').state, 'healthy')
  const reloaded = createHealthLedger({ file, now: () => clock })
  assert.equal(reloaded.snapshot().scars[0].count, 3)
  clock += 25 * 60 * 60 * 1000
  assert.equal(reloaded.snapshot().homeostasis, 'stable')
  assert.throws(() => health.record({ ok: true }), /action id/)
})

test('work packets carry the health warning and the function brief', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'packet-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const health = createHealthLedger({ events: [
    { action: 'deploy.release', ok: false, code: 'TIMEOUT', at: Date.now() },
    { action: 'deploy.release', ok: false, code: 'TIMEOUT', at: Date.now() }
  ] })
  const briefs = compileBriefs(loadPlaybooks(new URL('../config/playbooks', import.meta.url).pathname))
  const router = createRouter({ dataDir: dir, provider: 'rules', health, briefs })
  const packet = await router.buildWorkPacket({ text: 'Fix the failing unit tests in the login API', function: 'build' })
  assert.match(packet.health, /degraded=deploy\.release\(2x\)/)
  assert.match(packet.brief, /^\[BRIEF:build\]/)
  const text = formatContextPack(packet, { maxChars: 4096 }).text
  assert.match(text, /Health: homeostasis=degraded/)
  assert.match(text, /\[BRIEF:build\]/)
})

test('tier 0 answers known shapes with zero tokens and falls back for the rest', async () => {
  const registry = createToolCatalog(example)
  const health = createHealthLedger()
  const calls = []
  const router = createTier0Router({
    registry,
    health,
    fallback: async (text, { reason }) => { calls.push(reason); return `model answer for ${text}` },
    handlers: {
      'deploy.status': { match: /^status of ([\w-]+)$/i, args: m => ({ service: m[1] }), run: async ({ service }) => `${service} is live` },
      'infra.restart': { match: /^restart ([\w-]+) on ([\w-]+)$/i, args: m => ({ service: m[1], host: m[2] }), run: async () => 'restarted' },
      'infra.health': { match: text => text === 'health', run: async () => { const e = new Error('down'); e.code = 'PROBE_DOWN'; throw e } }
    }
  })
  assert.deepEqual(await router.route('status of billing-api'), { tier: 't0_deterministic', action: 'deploy.status', tokens: 0, result: 'billing-api is live' })
  const held = await router.route('restart queue on box-1')
  assert.equal(held.held, true)
  assert.equal(held.result, null)
  const fallback = await router.route('Why did signups drop last week?')
  assert.equal(fallback.tier, 'fallback')
  assert.equal(fallback.result, 'model answer for Why did signups drop last week?')
  const failed = await router.route('health')
  assert.equal(failed.tier, 'fallback')
  assert.match(failed.reason, /infra\.health failed: down/)
  assert.deepEqual(router.stats(), { t0: 1, fallback: 2, held: 1 })
  assert.deepEqual(calls, ['no deterministic match', 'infra.health failed: down'])
  assert.equal(health.status('infra.health').failures, 1)
  assert.throws(() => createTier0Router({ registry, fallback: () => {}, handlers: { 'dispatch.think': { match: /x/, run: () => {} } } }), /not t0_deterministic/)
  assert.throws(() => createTier0Router({ registry, handlers: {} }), /fallback/)
})
