import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { auditCatalog, createRouter, loadCatalog, registerTool } from '../src/index.js'

async function directory(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'intent-routing-test-'))
  t.after(() => rm(dataDir, { recursive: true, force: true }))
  return dataDir
}

test('matches whole terms and phrases, then ranks cross-domain candidates', () => {
  const { routeIntent } = createRouter()
  const route = routeIntent('Review the GITHUB pull request and docket the contract')
  assert.equal(route.capability, 'version-control')
  assert.deepEqual(route.tools, [{ id: 'github', kind: 'mcp' }])
  assert.deepEqual(route.candidates.map(item => item.id), ['version-control', 'document-review'])
  const wrapped = '[Task handoff]\nPrevious: GitHub pull request\nBrief: Review the NDA'
  assert.equal(routeIntent(wrapped).capability, 'document-review')
  assert.equal(routeIntent('Participate in the happy dance').capability, null)
  assert.equal(routeIntent('Open crossref').capability, 'source-discovery')
  assert.equal(routeIntent('Review the peer-reviewed study').capability, 'source-discovery')
})

test('chooses a specialised playbook with evidence and otherwise the domain default', () => {
  const { routeIntent } = createRouter()
  assert.equal(routeIntent('Check the GitHub release notes').playbook.id, 'release-review')
  assert.equal(routeIntent('Check the GitHub fork').playbook.id, 'software-change')
  assert.equal(routeIntent('Sort this out').playbook.id, 'general-review')
})

test('static routing never calls the configured provider', () => {
  let calls = 0
  const router = createRouter({ provider: { id: 'fixture', classify: () => { calls++ } } })
  assert.equal(router.routeIntent('Check the calendar for an appointment').capability, 'calendar-planning')
  assert.equal(calls, 0)
})

test('work packet combines the cleaned request, context, recipe and done check', async () => {
  const router = createRouter({ provider: 'rules' })
  const packet = await router.buildWorkPacket('legal: Review the NDA')
  assert.equal(packet.request, 'legal: Review the NDA')
  assert.equal(packet.objective, 'Review the NDA')
  assert.equal(packet.classification.department, 'legal')
  assert.equal(packet.route.capability, 'document-review')
  assert.equal(packet.route.playbook.id, 'contract-review')
  assert.equal(packet.facts.scope, packet.classification.contextPack.scope)
  assert.deepEqual(packet.recipe, packet.route.playbook.steps)
  assert.equal(packet.doneCheck, packet.route.playbook.doneCheck)
  assert.ok(packet.rules.length)
  const fromDepartment = await router.buildWorkPacket('/eng Look at this')
  assert.equal(fromDepartment.route.capability, null)
  assert.equal(fromDepartment.route.playbook.id, 'software-change')
})

test('coverage audit flags dangling references, orphans and missing defaults', async t => {
  const dataDir = await directory(t)
  const catalog = loadCatalog(dataDir)
  assert.equal(auditCatalog(catalog).ok, true)
  catalog.domains['document-review'].tools = ['missing']
  delete catalog.playbooks['contract-review']
  catalog.playbooks.broken = { domain: 'other' }
  const audit = auditCatalog(catalog)
  assert.equal(audit.ok, false)
  assert.deepEqual(audit.missingTools, [{ domain: 'document-review', tool: 'missing' }])
  assert.deepEqual(audit.orphanTools, ['document-reader'])
  assert.deepEqual(audit.invalidPlaybooks, ['broken'])
  assert.deepEqual(audit.missingPlaybookDomains, ['document-review'])
})

test('tools can be registered locally, found by alias, and audited after reloading', async t => {
  const dataDir = await directory(t)
  const add = () => registerTool('issue-board', 'version-control', {
    dataDir, kind: 'native', keywords: ['ticket tracker']
  })
  const [first, second] = (await Promise.allSettled([add(), add()])).sort((a, b) => a.status.localeCompare(b.status))
  assert.equal(first.status, 'fulfilled')
  assert.match(second.reason.message, /Duplicate tool/)
  const router = createRouter({ dataDir })
  assert.deepEqual(router.routeIntent('Find this in the ticket tracker').tools,
    [{ id: 'issue-board', kind: 'native' }])
  assert.equal(router.auditCoverage().toolCount, 19)
  await assert.rejects(registerTool('../escape', 'version-control', { dataDir }), /tool ID/)
  await assert.rejects(registerTool('fake', 'missing', { dataDir }), /Unknown capability/)
  await assert.rejects(registerTool('fake', 'calendar-planning', { dataDir, kind: 'unsupported' }), /tool needs kind/)
})

test('suggests the native Netlify CLI only when the request names it', async () => {
  const router = createRouter({ provider: 'rules' })
  const { route } = await router.buildWorkPacket('Inspect the Netlify deployment')
  assert.equal(route.capability, 'service-monitoring')
  assert.equal(route.playbook.id, 'service-operations')
  assert.deepEqual(route.tools, [{ id: 'netlify', kind: 'native' }])
  assert.deepEqual(router.routeIntent('Check the uptime').tools.map(tool => tool.id),
    ['status-dashboard', 'log-viewer'])
  assert.equal(router.auditCoverage().ok, true)
})

test('loads existing user-defined Netlify tools', async t => {
  const dataDir = await directory(t)
  const tools = join(dataDir, 'tools')
  await mkdir(tools)
  await writeFile(join(tools, 'netlify.json'), JSON.stringify({
    domain: 'version-control', kind: 'mcp', keywords: ['custom netlify']
  }))
  const router = createRouter({ dataDir })
  assert.equal(router.routeIntent('Inspect custom Netlify').capability, 'version-control')
  assert.deepEqual(router.routeIntent('Inspect custom Netlify').tools, [{ id: 'netlify', kind: 'mcp' }])
  assert.equal(router.auditCoverage().ok, true)
})
