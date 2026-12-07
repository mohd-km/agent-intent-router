import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  checkScarVetoes,
  classifyRules,
  compileScarVetoes,
  createRouter,
  deduplicateScars,
  formatContextPack
} from '../src/index.js'

test('deduplicateScars preserves veto_regex and compileScarVetoes blocks matching commands', () => {
  const rows = [
    { id: 'scar-1', domain: 'eng', rule: 'Never drop production database tables' },
    { id: 'scar-1b', domain: 'eng', rule: 'Never drop production database tables', veto_regex: '\\bdropdb\\s+--force\\b' },
    { id: 'scar-bad', domain: 'eng', rule: 'Invalid regex entry', veto_regex: '[broken' }
  ]
  const deduped = deduplicateScars(rows)
  assert.equal(deduped.length, 2)
  assert.equal(deduped[0].veto_regex, '\\bdropdb\\s+--force\\b')

  const compiled = compileScarVetoes(rows)
  assert.equal(compiled.length, 1)

  const blocked = checkScarVetoes('dropdb --force analytics', { scars: rows })
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.matched.id, 'scar-1')

  const allowed = checkScarVetoes('git status', { scars: rows })
  assert.equal(allowed.allowed, true)
  assert.equal(allowed.matched, null)
})

test('canonical app takes precedence over conflicting legacy functionTags', () => {
  const withCanonicalApp = classifyRules({
    text: 'Check the quarterly summary',
    app: 'finance',
    functionTags: ['eng']
  })
  assert.equal(withCanonicalApp.department, 'finance')

  const withLegacyOnly = classifyRules({
    text: 'Check the quarterly summary',
    functionTags: ['eng']
  })
  assert.equal(withLegacyOnly.department, 'eng')
})

test('formatContextPack enforces 4096-char cap and skips double injection', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'router-pack-'))
  try {
    writeFileSync(
      join(dir, 'scars.jsonl'),
      JSON.stringify({ id: 'scar-900', domain: 'eng', rule: 'Verify live syntax before reporting done', veto_regex: '\\brm\\s+-rf\\s+/' }) + '\n',
      'utf8'
    )
    const router = createRouter({ dataDir: dir, provider: 'rules' })
    const packet = await router.buildWorkPacket('/eng Check the build script')
    const first = formatContextPack(packet)
    assert.equal(first.skipped, false)
    assert.ok(first.text.length <= 4096)
    assert.match(first.text, /\[CONTEXT-PACK:eng\]/)
    assert.match(first.text, /scar-900/)

    const second = formatContextPack(packet, { existingText: first.text + '\nUser request' })
    assert.equal(second.skipped, true)
    assert.equal(second.text, '')

    const capped = formatContextPack(packet, { maxChars: 90 })
    assert.equal(capped.truncated, true)
    assert.ok(capped.text.length <= 90)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
