import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { createRouter, loadScars, matchScars, promoteCorrectionsToScars } from '../src/index.js'

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'intent-scars-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('Turn-1 scar matching ranks department scars first and bounds the list', async t => {
  const dataDir = await tempDir(t)
  const router = createRouter({ provider: 'rules', dataDir })
  const engPacket = await router.buildWorkPacket('/eng verify the deploy and run tests')
  assert.ok(engPacket.scars.length > 0 && engPacket.scars.length <= 4)
  assert.equal(engPacket.scars[0].domain, 'eng')
  assert.equal(engPacket.scars[1].domain, 'eng')
  assert.ok(engPacket.scars.some(s => s.domain === 'all'))

  const opsScars = matchScars('schedule reminder across timezone', 'operations', { dataDir, limit: 3 })
  assert.equal(opsScars.length, 3)
  assert.equal(opsScars[0].id, 'scar-004')
  assert.equal(opsScars[0].domain, 'ops')
})

test('promoteCorrectionsToScars previews and persists recurring corrections without duplicates', async t => {
  const dataDir = await tempDir(t)
  const corrections = [
    {
      id: 'corr-1',
      keywords: ['deploy', 'branch', 'preview'],
      rule: 'Always test the staging preview URL before merging a release branch.'
    },
    {
      id: 'corr-2',
      keywords: ['deploy', 'branch', 'check'],
      rule: 'Always test the staging preview URL before merging a release branch.'
    },
    {
      id: 'corr-3',
      merged: true,
      keywords: ['sync', 'alert', 'queue'],
      rule: 'Send failed background sync alerts to the incident channel with the job ID.'
    },
    {
      id: 'corr-4',
      merged: true,
      keywords: ['git', 'deploy'],
      rule: 'Never report done, fixed, sent, or live without destination readback (file check, passing test, or live response check).'
    }
  ]
  await writeFile(
    join(dataDir, 'corrections.jsonl'),
    corrections.map(row => JSON.stringify(row)).join('\n') + '\n',
    'utf8'
  )

  const baseCount = loadScars(dataDir).length
  const dryRun = promoteCorrectionsToScars({ dataDir, apply: false, today: '2026-12-06' })
  assert.equal(dryRun.applied, false)
  assert.equal(dryRun.promoted.length, 2)
  assert.equal(dryRun.totalScars, baseCount)
  assert.equal(dryRun.promoted[0].domain, 'ops')
  assert.equal(dryRun.promoted[1].domain, 'eng')

  const applied = promoteCorrectionsToScars({ dataDir, apply: true, today: '2026-12-06' })
  assert.equal(applied.applied, true)
  assert.equal(applied.promoted.length, 2)
  assert.equal(applied.totalScars, baseCount + 2)

  const saved = await readFile(join(dataDir, 'scars.jsonl'), 'utf8')
  assert.match(saved, /incident channel with the job ID/)
  assert.match(saved, /staging preview URL/)

  const rerun = promoteCorrectionsToScars({ dataDir, apply: true, today: '2026-12-06' })
  assert.equal(rerun.promoted.length, 0)
  assert.equal(rerun.totalScars, baseCount + 2)

  const router = createRouter({ provider: 'rules', dataDir })
  const packet = await router.buildWorkPacket('/ops check the background sync queue')
  assert.ok(packet.scars.some(s => s.rule.includes('incident channel with the job ID')))
})

test('CLI --promote-scars previews and applies recurring corrections', async t => {
  const cwd = await tempDir(t)
  const dataDir = join(cwd, 'data')
  const entry = fileURLToPath(new URL('../src/cli.js', import.meta.url))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ROUTER_')))

  const emptyRun = spawnSync(process.execPath, [entry, '--promote-scars', '--data-dir', dataDir], {
    cwd, env, encoding: 'utf8', timeout: 5000
  })
  assert.equal(emptyRun.status, 0, emptyRun.stderr)
  assert.deepEqual(JSON.parse(emptyRun.stdout).promoted, [])

  const corr = [
    { id: 'c1', merged: true, keywords: ['outreach', 'portal'], rule: 'Skip login-walled job boards before opening a browser tab.' }
  ]
  await writeFile(join(cwd, 'corrections.jsonl'), JSON.stringify(corr[0]) + '\n', 'utf8')
  const applied = spawnSync(process.execPath, [entry, '--promote-scars', '--apply', '--data-dir', cwd], {
    cwd, env, encoding: 'utf8', timeout: 5000
  })
  assert.equal(applied.status, 0, applied.stderr)
  const parsed = JSON.parse(applied.stdout)
  assert.equal(parsed.applied, true)
  assert.equal(parsed.promoted.length, 1)
  assert.equal(parsed.promoted[0].domain, 'sales')
})
