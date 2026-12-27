import { createFunctionScope, loadFunctionCatalog } from './function-catalog.js'
export { loadFunctionCatalog }
import { resolve } from 'node:path'
import { classifyRules, createClassifier, requestText } from './classifier.js'
import { addTool, auditCatalog, createIntentRouter, loadCatalog } from './catalog.js'
import { createProvider } from './providers.js'
import { checkScarVetoes, compileScarVetoes, deduplicateScars, loadScars, matchScars, promoteCorrectionsToScars } from './scars.js'

export { EXECUTION_TIERS, RISK_LEVELS, checkInput, createToolCatalog, validateToolCatalog } from './tool-catalog.js'
export { MAX_UNBOUNDED_READ_BYTES, checkReadSize, guardedRead } from './read-guard.js'

export const MAX_INLINE_PACK_CHARS = 4096

export function formatContextPack(packet, { maxChars = MAX_INLINE_PACK_CHARS, existingText = '' } = {}) {
  const scope = packet?.classification?.contextScope ?? packet?.classification?.department ?? 'general'
  const marker = `[CONTEXT-PACK:${scope}]`
  if (typeof existingText === 'string' && existingText.includes(marker)) {
    return { text: '', skipped: true, reason: 'already injected', marker }
  }
  const lines = [marker]
  if (packet?.facts?.scope) lines.push(`Scope: ${packet.facts.scope}`)
  if (packet?.facts?.lens) lines.push(`Lens: ${packet.facts.lens}`)
  if (Array.isArray(packet?.scars) && packet.scars.length > 0) {
    lines.push('Active scars:')
    for (const scar of packet.scars) {
      lines.push(`- [${scar.id}] ${scar.rule}`)
    }
  }
  if (Array.isArray(packet?.recipe) && packet.recipe.length > 0) {
    lines.push(`Recipe: ${packet.recipe.join(' -> ')}`)
  }
  if (packet?.doneCheck) lines.push(`Done check: ${packet.doneCheck}`)
  const cap = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : MAX_INLINE_PACK_CHARS
  const raw = lines.join('\n')
  const text = raw.length > cap ? `${raw.slice(0, Math.max(0, cap - 15)).trimEnd()}\n[trimmed]` : raw
  return { text, skipped: false, truncated: raw.length > cap, marker }
}

export {
  classifyRules,
  createIntentRouter,
  createProvider,
  loadCatalog,
  auditCatalog,
  loadScars,
  deduplicateScars,
  compileScarVetoes,
  checkScarVetoes,
  matchScars,
  promoteCorrectionsToScars
}

export function createRouter({
  dataDir = 'data', catalog, provider = 'mock', providerOptions, onError, scars, functionCatalog
} = {}) {
  const directory = resolve(dataDir)
  const activeCatalog = catalog ?? loadCatalog(directory)
  const lookupIntent = createIntentRouter(activeCatalog)
  const scope = createFunctionScope(functionCatalog ?? loadFunctionCatalog(directory))
  const classifier = createClassifier({
    provider: typeof provider === 'string' ? createProvider(provider, providerOptions) : provider,
    dataDir: directory,
    onError
  })

  async function classifyBatch(items) {
    const scoped = items.map(scope.parse)
    const legacy = await classifier.classifyBatch(scoped.map(row => row.legacyItem))
    return legacy.map((row, index) => scope.select(scoped[index], row))
  }

  async function classify(item) {
    return (await classifyBatch([item]))[0]
  }

  async function buildWorkPacket(item) {
    const classification = await classify(item)
    const pack = classification.contextPack
    const route = lookupIntent(classification.simple_llm_only ? '' : classification.text, { preferredPlaybooks: pack?.playbooks })
    const matchedScars = matchScars(classification.text, classification.department, {
      dataDir: directory,
      scars,
      limit: 4
    })
    return {
      request: typeof item === 'string' ? item : item.text,
      objective: classification.text,
      classification,
      function: classification.function,
      sub_function: classification.sub_function,
      project: classification.project,
      tier: classification.tier,
      simple_llm_only: classification.simple_llm_only,
      route,
      rules: ['Check tool availability and authority before taking action.'],
      scars: matchedScars,
      facts: pack ? { scope: pack.scope, lens: pack.lens, skills: pack.skills } : {},
      recipe: route.playbook.steps,
      doneCheck: route.playbook.doneCheck
    }
  }

  return {
    ...classifier,
    classify,
    classifyBatch,
    routeIntent(text, options = {}) {
      if (typeof text !== 'string') throw new TypeError('Expected request text')
      const scoped = scope.parse({ ...options, text })
      const classification = scope.select(scoped, classifyRules(scoped.legacyItem))
      return { ...lookupIntent(requestText(scoped.legacyItem.text), options),
        function: classification.function, sub_function: classification.sub_function, project: classification.project }
    },
    buildWorkPacket,
    matchScars: (text, department, options = {}) => matchScars(text, department, { dataDir: directory, scars, ...options }),
    promoteScars: (options = {}) => promoteCorrectionsToScars({ dataDir: directory, ...options }),
    auditCoverage: () => auditCatalog(activeCatalog)
  }
}

export async function registerTool(id, domain, { dataDir = 'data', ...options } = {}) {
  return addTool(resolve(dataDir), id, domain, options)
}
