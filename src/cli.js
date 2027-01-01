#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  createRouter, auditCatalog, auditRegistryDrift, checkScarVetoes, collectScripts, compileBriefs, loadCatalog,
  loadPlaybooks, registerTool, promoteCorrectionsToScars
} from './index.js'
import { settings } from './settings.js'

const help = `agent-intent-router [mode] [options] <request>

  --route, --tool       Find a capability, tools and a playbook (default)
  --classify            Classify one request
  --batch               Classify a JSON array from stdin
  --pack                Build a work packet with both routes and Turn-1 scars
  --promote-scars       Preview recurring corrections ready to graduate to scars
  --apply               With --promote-scars, append promoted scars to data/scars.jsonl
  --check-veto CMD      Check a command against compiled veto_regex rules in scars.jsonl
  --record-feedback TAG Save a department correction for the request
  --score-feedback      Show local score boosts for the request
  --audit-coverage      Check for gaps in the tool catalog
  --audit-drift DIR     Compare a scripts folder with the action registry (see --registry)
  --registry FILE       Action registry for --audit-drift (default: config/tool-catalog.example.json)
  --compile-briefs DIR  Compile playbook frontmatter into per-function briefs
  --add-tool ID DOMAIN  Register a local tool
  --kind mcp|native     Set the registered tool's kind (default: mcp)
  --keyword WORD        Add a keyword or phrase (repeatable)
  --app NAME            Supply an app prior
  --channel NAME        Supply a channel prior
  --function ID         Select a function or legacy alias
  --sub-function ID     Select a sub-function
  --project ID          Attach a project slug
  --title TEXT          Supply a task title
  --provider NAME       Override ROUTER_PROVIDER for classification
  --data-dir PATH       Override the local data directory
  --help                Show this help
`

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      route: { type: 'boolean' }, tool: { type: 'boolean' }, classify: { type: 'boolean' },
      batch: { type: 'boolean' }, pack: { type: 'boolean' }, help: { type: 'boolean' },
      'promote-scars': { type: 'boolean' }, apply: { type: 'boolean' },
      'check-veto': { type: 'boolean' },
      'record-feedback': { type: 'string' }, 'score-feedback': { type: 'boolean' },
      'audit-coverage': { type: 'boolean' }, 'add-tool': { type: 'boolean' },
      'audit-drift': { type: 'boolean' }, registry: { type: 'string' }, 'compile-briefs': { type: 'boolean' },
      kind: { type: 'string' }, keyword: { type: 'string', multiple: true },
      app: { type: 'string' }, channel: { type: 'string' }, title: { type: 'string' },
      function: { type: 'string' }, 'sub-function': { type: 'string' }, project: { type: 'string' },
      provider: { type: 'string' }, 'data-dir': { type: 'string' }
    }
  })
  if (values.help || !process.argv[2]) {
    process.stdout.write(help)
    return
  }
  const modes = ['route', 'tool', 'classify', 'batch', 'pack', 'promote-scars', 'check-veto', 'audit-coverage', 'audit-drift', 'compile-briefs', 'add-tool', 'record-feedback', 'score-feedback']
  const chosen = modes.filter(mode => values[mode])
  if (chosen.length > 1) throw new Error('Choose one mode')
  const mode = chosen[0] ?? 'route'
  const config = settings()
  const dataDir = values['data-dir'] ?? config.dataDir
  const text = positionals.join(' ')
  let result
  if (mode === 'add-tool') {
    if (positionals.length !== 2) throw new Error('Expected --add-tool ID DOMAIN')
    result = await registerTool(...positionals, { dataDir, kind: values.kind, keywords: values.keyword })
  } else if (mode === 'promote-scars') {
    if (positionals.length) throw new Error('Scar promotion takes no request text')
    result = promoteCorrectionsToScars({ dataDir, apply: Boolean(values.apply) })
  } else if (mode === 'check-veto') {
    if (!text.trim()) throw new Error('Supply a command to check with --check-veto')
    result = checkScarVetoes(text, { dataDir })
    if (!result.allowed) process.exitCode = 3
  } else if (mode === 'audit-drift') {
    if (positionals.length !== 1) throw new Error('Expected --audit-drift DIR')
    const registryFile = values.registry ?? fileURLToPath(new URL('../config/tool-catalog.example.json', import.meta.url))
    const registry = JSON.parse(readFileSync(registryFile, 'utf8'))
    result = auditRegistryDrift(registry, collectScripts(positionals[0], { prefix: basename(resolve(positionals[0])) }))
    if (!result.ok) process.exitCode = 1
  } else if (mode === 'compile-briefs') {
    if (positionals.length !== 1) throw new Error('Expected --compile-briefs DIR')
    result = compileBriefs(loadPlaybooks(positionals[0]))
  } else if (mode === 'audit-coverage') {
    if (positionals.length) throw new Error('The audit takes no request text')
    result = auditCatalog(loadCatalog(dataDir))
    if (!result.ok) process.exitCode = 1
  } else {
    const classification = ['classify', 'batch', 'pack'].includes(mode)
    const router = createRouter({
      ...config, dataDir,
      provider: classification ? values.provider ?? config.provider : 'rules',
      onError: error => console.error('Classification fallback:', error.message)
    })
    if (mode === 'batch') {
      if (positionals.length) throw new Error('Pass batch items as JSON on stdin')
      let input = ''
      process.stdin.setEncoding('utf8')
      for await (const chunk of process.stdin) input += chunk
      const items = JSON.parse(input)
      if (!Array.isArray(items)) throw new Error('Expected a JSON array')
      result = await router.classifyBatch(items)
    } else {
      if (!text.trim()) throw new Error('Supply request text or use --help')
      const item = { text, app: values.app, channel: values.channel, title: values.title, function: values.function,
        sub_function: values['sub-function'], project: values.project }
      if (mode === 'classify') result = await router.classify(item)
      else if (mode === 'pack') result = await router.buildWorkPacket(item)
      else if (mode === 'record-feedback') result = await router.recordFeedback(text, values[mode])
      else if (mode === 'score-feedback') result = await router.scoreFeedback(text)
      else result = router.routeIntent(text, item)
    }
  }
  console.log(JSON.stringify(result, null, 2))
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
