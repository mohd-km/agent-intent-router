import test from 'node:test'
import assert from 'node:assert/strict'
import { createRouter, formatContextPack, loadFunctionCatalog } from '../src/index.js'

test('legacy directives migrate to stable function and sub-function IDs', async () => {
  const router = createRouter({ provider: 'rules' })
  for (const [directive, fn, sub] of [
    ['eng', 'build', 'engineering'], ['ops', 'operations', null], ['sales', 'network', 'sales'],
    ['design', 'build', 'design'], ['finance', 'operations', 'finance'], ['legal', 'operations', 'legal'],
    ['marketing', 'network', 'marketing'], ['health', 'health', null], ['personal', 'personal', null],
    ['research', 'research', null]
  ]) {
    const route = await router.classify('/' + directive + ' review queue')
    assert.deepEqual([route.function, route.sub_function, route.project], [fn, sub, null])
  }
})

test('custom context packs scope by function, sub-function and project', async () => {
  const functionCatalog = loadFunctionCatalog('unconfigured-data')
  functionCatalog.functions.build.sub_functions = { backend: { lens: 'Backend' } }
  functionCatalog.projects = {
    bridge: { function: 'build', pack: { scope: 'Bridge only' } },
    desk: { function: 'build', pack: { scope: 'Desk only' } }
  }
  const router = createRouter({ provider: 'rules', functionCatalog })
  const item = { text: 'review task', function: 'build', sub_function: 'backend', project: 'bridge' }
  const packet = await router.buildWorkPacket(item)
  assert.deepEqual([packet.function, packet.sub_function, packet.project], ['build', 'backend', 'bridge'])
  assert.match(formatContextPack(packet).text, /Bridge only/)
  assert.equal(packet.facts.lens, 'Backend')
  const other = await router.buildWorkPacket({ ...item, project: 'desk' })
  assert.equal(formatContextPack(other, { existingText: formatContextPack(packet).text }).skipped, false)
  await assert.rejects(router.buildWorkPacket({ ...item, function: 'network' }), /does not belong/)
})

test('a custom catalog can choose the fallback outside the bundled functions', async () => {
  const functionCatalog = { defaultFunction: 'teaching', functions: { teaching: {} } }
  const route = await createRouter({ provider: 'rules', functionCatalog }).classify('take another look')
  assert.equal(route.function, 'teaching')
})
