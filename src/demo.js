import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRouter } from './index.js'

const dataDir = await mkdtemp(join(tmpdir(), 'intent-router-demo-'))
try {
  const router = createRouter({ provider: 'mock', dataDir })
  console.log('Agent Intent Router')
  console.log('Offline demo with a fresh cache\n')
  const requests = [
    '/eng Review the GitHub pull request and run unit tests',
    'Compare primary sources for a literature review',
    'Tidy up the numbers and receipts',
    'Tidy up the numbers and receipts'
  ]
  for (const request of requests) {
    const { classification, route, scars, recipe, doneCheck } = await router.buildWorkPacket(request)
    const tools = route.tools.map(({ id, kind }) => id + ' (' + kind + ')').join(', ')
    console.log('> ' + request)
    console.log('  Department   /' + classification.department + '  [' + classification.source + ']')
    console.log('  Context      ' + classification.contextPack.scope)
    console.log('  Capability   ' + (route.capability ?? 'general'))
    console.log('  Tools        ' + (tools || 'none suggested'))
    console.log('  Playbook     ' + route.intent)
    console.log('  Scars        ' + scars.map(s => s.id).join(', ') + (scars[0] ? ' (' + scars[0].rule + ')' : ''))
    console.log('  First step   ' + recipe[0])
    console.log('  Done when    ' + doneCheck + '\n')
  }
  const audit = router.auditCoverage()
  console.log('Catalog coverage   ' + audit.toolCount + ' tools across ' + audit.domainCount +
    ' domains  [' + (audit.ok ? 'clean' : 'check needed') + ']')
} finally {
  await rm(dataDir, { recursive: true, force: true })
}
