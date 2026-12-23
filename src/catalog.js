import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { link, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import baseCatalog from '../config/catalog.json' with { type: 'json' }

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function indexTerms(terms = []) {
  return [...new Set(terms.map(normalize).filter(Boolean))]
}

function hasTerm(query, term) {
  return query.includes(' ' + term + ' ')
}

function scoreTerms(query, terms) {
  return terms.reduce((score, term) => score + (hasTerm(query, term) ? (term.includes(' ') ? 4 : 2) : 0), 0)
}

function byScore(a, b) {
  return b.score - a.score || a.id.localeCompare(b.id, 'en')
}

function checkTool(id, tool, domains) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) || id.length > 64) {
    throw new Error('Use a lowercase, hyphenated tool ID of up to 64 characters')
  }
  if (!tool || !['mcp', 'native'].includes(tool.kind) ||
      !Array.isArray(tool.keywords) || tool.keywords.some(keyword => typeof keyword !== 'string')) {
    throw new Error('A tool needs kind "mcp" or "native" and a list of keyword strings')
  }
  if (!Object.hasOwn(domains, tool.domain)) throw new Error('Unknown capability domain')
}

function readLocalTools(dataDir) {
  const directory = join(dataDir, 'tools')
  let names
  try { names = readdirSync(directory) }
  catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  return names.filter(name => name.endsWith('.json')).sort().map(name => ({
    id: name.slice(0, -5),
    tool: JSON.parse(readFileSync(join(directory, name), 'utf8'))
  }))
}

export function loadCatalog(dataDir) {
  const catalog = structuredClone(baseCatalog)
  for (const { id, tool } of readLocalTools(dataDir)) {
    checkTool(id, tool, catalog.domains)
    if (id === 'netlify') {
      // Preserve registrations from before Netlify was added to the bundled catalog.
      const bundledTools = catalog.domains['service-monitoring'].tools
      bundledTools.splice(bundledTools.indexOf(id), 1)
    } else if (Object.hasOwn(catalog.tools, id)) {
      throw new Error('Duplicate tool: ' + id)
    }
    catalog.tools[id] = { kind: tool.kind, keywords: tool.keywords }
    catalog.domains[tool.domain].tools.push(id)
  }
  return catalog
}

export async function addTool(dataDir, id, domain, { kind = 'mcp', keywords = [] } = {}) {
  const catalog = loadCatalog(dataDir)
  const tool = { domain, kind, keywords }
  checkTool(id, tool, catalog.domains)
  if (Object.hasOwn(catalog.tools, id)) throw new Error('Duplicate tool: ' + id)
  const directory = join(dataDir, 'tools')
  const temporary = join(directory, randomUUID() + '.tmp')
  await mkdir(directory, { recursive: true })
  try {
    await writeFile(temporary, JSON.stringify(tool, null, 2) + '\n', { flag: 'wx' })
    await link(temporary, join(directory, id + '.json'))
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Duplicate tool: ' + id)
    throw error
  } finally {
    await rm(temporary, { force: true })
  }
  return { id, ...tool }
}

export function auditCatalog({ domains, tools, playbooks }) {
  const referenced = new Set()
  const missingTools = []
  const emptyDomains = []
  for (const [domain, entry] of Object.entries(domains)) {
    if (!entry.tools.length) emptyDomains.push(domain)
    for (const tool of entry.tools) {
      referenced.add(tool)
      if (!Object.hasOwn(tools, tool)) missingTools.push({ domain, tool })
    }
  }
  const orphanTools = Object.keys(tools).filter(tool => !referenced.has(tool))
  const invalidPlaybooks = Object.entries(playbooks)
    .filter(([id, entry]) => entry.domain === null ? id !== 'general-review' : !Object.hasOwn(domains, entry.domain))
    .map(([id]) => id)
  const missingPlaybookDomains = Object.entries(domains).filter(([domain, entry]) =>
    !Object.hasOwn(playbooks, entry.defaultPlaybook) || playbooks[entry.defaultPlaybook].domain !== domain
  ).map(([domain]) => domain)
  if (!playbooks['general-review'] || playbooks['general-review'].domain !== null) {
    if (!invalidPlaybooks.includes('general-review')) invalidPlaybooks.push('general-review')
  }
  const ok = ![missingTools, emptyDomains, orphanTools, invalidPlaybooks, missingPlaybookDomains]
    .some(issues => issues.length)
  return {
    ok, toolCount: Object.keys(tools).length, domainCount: Object.keys(domains).length,
    missingTools, emptyDomains, orphanTools, invalidPlaybooks, missingPlaybookDomains
  }
}

export function createIntentRouter(source) {
  const { domains, tools, playbooks } = structuredClone(source)
  const audit = auditCatalog({ domains, tools, playbooks })
  if (!audit.ok) throw new Error('Catalog coverage failed: ' + JSON.stringify(audit))
  const toolIndex = new Map(Object.entries(tools).map(([id, tool]) => [id, {
    id, kind: tool.kind, explicitOnly: tool.explicitOnly, terms: indexTerms([id, ...(tool.keywords ?? [])])
  }]))
  const domainIndex = Object.entries(domains).map(([id, entry]) => ({
    id, terms: indexTerms(entry.keywords), tools: entry.tools.map(tool => toolIndex.get(tool))
  }))
  const playbookIndex = Object.entries(playbooks).map(([id, entry]) => ({
    id, ...entry, terms: indexTerms([id, ...(entry.keywords ?? [])])
  }))

  return function routeIntent(text, { preferredPlaybooks = [] } = {}) {
    if (typeof text !== 'string') throw new TypeError('Expected request text')
    const query = ' ' + normalize(text.slice(0, 8000)) + ' '
    const ranks = domainIndex.map(domain => {
      const explicitTools = domain.tools.filter(tool => tool.terms.some(term => hasTerm(query, term)))
      return { ...domain, explicitTools, score: scoreTerms(query, domain.terms) + explicitTools.length * 5 }
    }).filter(domain => domain.score).sort(byScore)
    const best = ranks[0]
    const candidates = playbookIndex.filter(book =>
      book.domain && (book.domain === best?.id || (!best && preferredPlaybooks.includes(book.id)))
    ).map(book => {
      const signalScore = scoreTerms(query, book.terms)
      return { ...book, score: signalScore + (preferredPlaybooks.includes(book.id) ? 1 : 0) }
    }).sort(byScore)
    // Every built-in domain has a default playbook. A specialised playbook needs a matching term.
    const book = candidates.find(row => row.score > 0) ??
      candidates.find(row => domains[row.domain].defaultPlaybook === row.id) ?? candidates[0] ??
      playbookIndex.find(entry => entry.id === 'general-review')
    const suggestedTools = best ? (best.explicitTools.length ? best.explicitTools : best.tools.filter(tool => !tool.explicitOnly)) : []
    return {
      intent: book.id,
      capability: best?.id ?? null,
      candidates: ranks.map(({ id, score }) => ({ id, score })),
      tools: suggestedTools.map(({ id, kind }) => ({ id, kind })),
      playbook: { id: book.id, steps: [...book.steps], doneCheck: book.doneCheck }
    }
  }
}
