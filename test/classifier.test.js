import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { classifyRules, createRouter } from '../src/index.js'

async function directory(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'intent-classifier-test-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  return dataDir
}

const cases = {
  eng: 'Fix the bug in the JavaScript API',
  research: 'Compare peer-reviewed academic papers for a systematic review',
  design: 'Review the Figma wireframe and typography',
  ops: 'Check the production incident and service outage',
  finance: 'Reconcile the ledger with the bank statement',
  legal: 'Review the non-disclosure agreement and legal clauses',
  sales: 'Check the qualified leads in the sales pipeline',
  marketing: 'Draft ad copy for the campaign brief',
  personal: 'Make a shopping list for groceries'
}

for (const [department, text] of Object.entries(cases)) {
  test('matches rules and attaches context for /' + department, () => {
    const result = classifyRules(text)
    assert.equal(result.department, department)
    assert.equal(result.source, 'rules')
    assert.ok(result.contextPack.scope)
    assert.ok(result.contextPack.lens)
    assert.ok(result.contextPack.playbooks.length)
    assert.ok(result.contextPack.skills.length)
  })
}

test('slash and colon directives override signals and strip the prefix', () => {
  for (const prefix of ['/UX ', 'Design:', '/design\n']) {
    const result = classifyRules(prefix + 'Fix the bug')
    assert.equal(result.department, 'design')
    assert.equal(result.source, 'directive')
    assert.equal(result.text, 'Fix the bug')
  }
  assert.equal(classifyRules('/finance').text, '')
  assert.equal(classifyRules('/eng/more').department, null)
  assert.equal(classifyRules('https://example.test').source, 'unresolved')
})

test('applies app and channel priors and caps repeated weak terms', () => {
  assert.equal(classifyRules({ text: 'Tidy it', app: ' CRM ' }).department, 'sales')
  assert.equal(classifyRules({ text: 'What happened?', channel: 'on-call' }).department, 'ops')
  assert.equal(classifyRules('Consider budget budget budget').department, null)
  assert.equal(classifyRules('budget invoice expenses').department, 'finance')
  assert.equal(classifyRules({ text: 'Please review', title: 'Cash flow' }).department, 'finance')
  assert.equal(classifyRules('  ').department, null)
})

test('a close classifier result retains contenders and stays unresolved in rules mode', async () => {
  const result = await createRouter({ provider: 'rules' }).classify('Review the Figma mockup and the GitHub pull request')
  assert.equal(result.department, null)
  assert.deepEqual(result.contenders.map(item => item.department).sort(), ['design', 'eng'])
})

test('batches unresolved items, deduplicates repeats, and reloads a JSON cache', async t => {
  const dataDir = await directory(t)
  const calls = []
  const provider = {
    id: 'fixture-a',
    async classify(tasks) {
      calls.push(tasks)
      return ['finance', 'design']
    }
  }
  const tasks = ['/eng clear', 'Tidy up the numbers and receipts', 'What about yesterday?', 'What about yesterday?', '']
  const result = await createRouter({ provider, dataDir }).classifyBatch(tasks)
  assert.deepEqual(result.map(item => item.department), ['eng', 'finance', 'design', 'design', null])
  assert.deepEqual(result.map(item => item.source), ['directive', 'model', 'model', 'model', 'unresolved'])
  assert.deepEqual(calls.map(items => items.length), [2])
  const cacheDir = join(dataDir, 'classifications')
  const files = await readdir(cacheDir)
  assert.equal(files.length, 2)
  for (const file of files) {
    const cache = JSON.parse(await readFile(join(cacheDir, file), 'utf8'))
    assert.deepEqual(Object.keys(cache), ['department'])
  }
  const second = await createRouter({ provider, dataDir }).classify(tasks[1])
  assert.equal(second.source, 'cache')
  assert.equal(calls.length, 1)
})

test('cache entries are isolated by provider and corrupted entries are replaced', async t => {
  const dataDir = await directory(t)
  const task = 'Please sort it out'
  const first = createRouter({ provider: { id: 'A', classify: () => ['finance'] }, dataDir })
  const second = createRouter({ provider: { id: 'B', classify: () => ['research'] }, dataDir })
  assert.equal((await first.classify(task)).department, 'finance')
  const dir = join(dataDir, 'classifications')
  const [file] = await readdir(dir)
  await writeFile(join(dir, file), 'truncated')
  assert.equal((await first.classify(task)).source, 'model')
  assert.equal((await second.classify(task)).department, 'research')
})

test('splits large model requests into bounded batches', async t => {
  const dataDir = await directory(t)
  const calls = []
  const router = createRouter({ dataDir, provider: {
    id: 'bounded', classify: tasks => {
      calls.push(tasks.length)
      return tasks.map(() => null)
    }
  } })
  const result = await router.classifyBatch(Array.from({ length: 28 }, (_, index) => 'Handle this ' + index))
  assert.deepEqual(calls, [12, 12, 4])
  assert.ok(result.every(row => row.source === 'unresolved'))
})

test('invalid fallback output and provider failure keep the rules results', async t => {
  const dataDir = await directory(t)
  const errors = []
  for (const classify of [() => ['bogus'], () => [['eng']], () => { throw new Error('offline') }]) {
    const router = createRouter({ dataDir, provider: { id: 'broken', classify }, onError: error => errors.push(error) })
    const [resolved, unresolved] = await router.classifyBatch(['/ops do it', 'Handle this'])
    assert.equal(resolved.department, 'ops')
    assert.equal(unresolved.department, null)
  }
  assert.equal(errors.length, 3)
  assert.deepEqual(await readdir(dataDir), [])
})

test('mock is deterministic and context packs are independent copies', async t => {
  const dataDir = await directory(t)
  const router = createRouter({ provider: 'mock', dataDir })
  const first = await router.classify('Tidy up the numbers')
  first.contextPack.playbooks.push('corrupted')
  assert.equal(first.source, 'mock')
  const second = await router.classify('Tidy up the numbers')
  assert.equal(second.source, 'cache')
  assert.equal(second.department, 'finance')
  assert.deepEqual(second.contextPack.playbooks, ['financial-review'])
})
