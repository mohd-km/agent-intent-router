import { resolve } from 'node:path'
import { classifyRules, createClassifier, requestText } from './classifier.js'
import { addTool, auditCatalog, createIntentRouter, loadCatalog } from './catalog.js'
import { createProvider } from './providers.js'
import { loadScars, matchScars, promoteCorrectionsToScars } from './scars.js'

export {
  classifyRules,
  createIntentRouter,
  createProvider,
  loadCatalog,
  auditCatalog,
  loadScars,
  matchScars,
  promoteCorrectionsToScars
}

export function createRouter({
  dataDir = 'data', catalog, provider = 'mock', providerOptions, onError, scars
} = {}) {
  const directory = resolve(dataDir)
  const activeCatalog = catalog ?? loadCatalog(directory)
  const lookupIntent = createIntentRouter(activeCatalog)
  const classifier = createClassifier({
    provider: typeof provider === 'string' ? createProvider(provider, providerOptions) : provider,
    dataDir: directory,
    onError
  })

  async function buildWorkPacket(item) {
    const classification = await classifier.classify(item)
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
    routeIntent(text, options) {
      if (typeof text !== 'string') throw new TypeError('Expected request text')
      return lookupIntent(requestText(text), options)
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
