import { performance } from 'node:perf_hooks'
import { classifyRules, createRouter } from './index.js'

const { routeIntent } = createRouter({ provider: 'rules' })
const requests = [
  'Check the GitHub pull request and run unit tests',
  'Compare primary sources for a literature review',
  'Reconcile the cash flow spreadsheet with the ledger',
  'Review the contract for legal obligations',
  'Open the CRM and review the sales pipeline',
  'Help me check the thing from yesterday'
]

function measure(label, operation) {
  for (let index = 0; index < 1000; index++) operation(requests[index % requests.length])
  const samples = []
  for (let index = 0; index < 20_000; index++) {
    const start = performance.now()
    operation(requests[index % requests.length])
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const p50 = samples[Math.floor(samples.length * 0.5)]
  const p95 = samples[Math.floor(samples.length * 0.95)]
  console.log(label + ' (' + samples.length + ' requests) p50 ' + p50.toFixed(3) +
    ' ms, p95 ' + p95.toFixed(3) + ' ms')
}

measure('Department rules', classifyRules)
measure('Tool and playbook routing', routeIntent)
