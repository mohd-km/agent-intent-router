import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'intent-cli-test-'))
  t.after(() => rm(cwd, { force: true, recursive: true }))
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('ROUTER_')))
  return {
    cwd,
    run(file, args = [], input) {
      const entry = fileURLToPath(new URL('../src/' + file + '.js', import.meta.url))
      return spawnSync(process.execPath, [entry, ...args], { cwd, env, input, encoding: 'utf8', timeout: 5000 })
    }
  }
}

test('CLI batch, work packet, registration, and audit work from a clean directory', async t => {
  const { run } = await fixture(t)
  const batch = run('cli', ['--batch'], JSON.stringify(['/eng fix this', 'Tidy up the numbers and receipts']))
  assert.equal(batch.status, 0, batch.stderr)
  assert.deepEqual(JSON.parse(batch.stdout).map(row => row.source), ['directive', 'mock'])
  const added = run('cli', ['--add-tool', 'ticket-queue', 'version-control', '--keyword', 'issue tracker'])
  assert.equal(added.status, 0, added.stderr)
  const packet = run('cli', ['--pack', '/eng use the issue tracker'])
  assert.equal(packet.status, 0, packet.stderr)
  assert.deepEqual(JSON.parse(packet.stdout).route.tools, [{ id: 'ticket-queue', kind: 'mcp' }])
  const audit = run('cli', ['--audit-coverage'])
  assert.equal(audit.status, 0, audit.stderr)
  assert.equal(JSON.parse(audit.stdout).toolCount, 18)
})

test('CLI rejects incompatible flags and invalid input', async t => {
  const { run } = await fixture(t)
  assert.equal(run('cli', ['--route', '--classify', 'test']).status, 1)
  assert.equal(run('cli', ['--batch'], '{"not":"an array"}').status, 1)
  assert.equal(run('cli', ['--add-tool', 'missing-domain']).status, 1)
})

test('setup writes safe defaults and preserves existing settings', async t => {
  const { run, cwd } = await fixture(t)
  const first = run('setup', ['--defaults'])
  assert.equal(first.status, 0, first.stderr)
  const contents = await readFile(join(cwd, '.env'), 'utf8')
  assert.match(contents, /^ROUTER_PROVIDER=mock/m)
  const second = run('setup', ['--defaults'])
  assert.match(second.stdout, /already exists/)
  assert.equal(await readFile(join(cwd, '.env'), 'utf8'), contents)
})

test('CLI persists feedback and returns a Fast work packet', async t => {
  const { run } = await fixture(t)
  const entry = run('cli', ['--record-feedback', 'finance', 'Handle volunteer stipends and reimbursements'])
  assert.equal(entry.status, 0, entry.stderr)
  assert.equal(JSON.parse(entry.stdout).department, 'finance')
  const score = run('cli', ['--score-feedback', 'Review stipends and reimbursements'])
  assert.equal(score.status, 0, score.stderr)
  assert.deepEqual(JSON.parse(score.stdout), { finance: 1 })
  const packet = run('cli', ['--pack', 'Summarize this: The library closes at noon.'])
  assert.equal(packet.status, 0, packet.stderr)
  assert.equal(JSON.parse(packet.stdout).simple_llm_only, true)
})
