import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import legacy from '../config/departments.json' with { type: 'json' }
import example from '../config/functions.json' with { type: 'json' }

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const terms = value => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function loadFunctionCatalog(dataDir) {
  try { return JSON.parse(readFileSync(join(dataDir, 'functions.json'), 'utf8')) }
  catch (error) {
    if (error.code !== 'ENOENT') throw error
    return structuredClone(example)
  }
}

export function createFunctionScope(catalog) {
  const functions = new Map(Object.entries(catalog.functions))
  const aliases = new Map()
  function register(alias, target) {
    if (!idPattern.test(alias) || !functions.has(target.function) || aliases.has(alias)) {
      throw new Error('Invalid or duplicate function alias: ' + alias)
    }
    aliases.set(alias, target)
  }
  for (const [id, entry] of functions) {
    for (const alias of [id, ...(entry.aliases ?? [])]) register(alias, { function: id })
  }
  for (const [alias, target] of Object.entries(catalog.legacy ?? {})) register(alias, target)
  const defaultFunction = catalog.defaultFunction ?? (functions.has('personal') ? 'personal' : null)
  if (defaultFunction !== null && !functions.has(defaultFunction)) {
    throw new Error('Unknown defaultFunction: ' + defaultFunction)
  }
  const legacyDirectives = new Set(Object.entries(legacy).flatMap(([id, row]) => [id, ...row.aliases]))
  const projects = new Map(Object.entries(catalog.projects ?? {}))
  for (const [id, project] of projects) {
    if (!idPattern.test(id) || !functions.has(project.function)) throw new Error('Invalid project: ' + id)
  }
  function lookup(tag) { return aliases.get(String(tag ?? '').trim().toLowerCase()) }
  return {
    parse(item) {
      const row = typeof item === 'string' ? { text: item } : item
      const directive = /^\s*(?:\/([a-z][a-z0-9-]*)(?=\s|$)|([a-z][a-z0-9-]*)\s*:)\s*/i.exec(row.text)
      const directed = directive && lookup(directive[1] ?? directive[2])
      const explicit = row.function !== undefined ? lookup(row.function) : directed
      if (row.function !== undefined && !explicit) throw new Error('Unknown function: ' + row.function)
      return { item: row, explicit, legacyItem: directed && !legacyDirectives.has((directive[1] ?? directive[2]).toLowerCase()) ? { ...row, text: row.text.slice(directive[0].length) } : row }
    },
    select({ item, explicit }, classification) {
      const projectId = item.project ?? null
      if (projectId !== null && (typeof projectId !== 'string' || !idPattern.test(projectId))) {
        throw new Error('Expected a lowercase project slug')
      }
      const project = projects.get(projectId)
      const query = ' ' + terms(classification.text) + ' '
      const matches = [...functions].map(([id, entry]) => ({
        id, score: (entry.keywords ?? []).filter(term => terms(term) && query.includes(' ' + terms(term) + ' ')).length
      })).filter(row => row.score > 0).sort((a, b) => b.score - a.score)
      const tagged = lookup(item.functionTag ?? item.functionTags?.[0])
      const inferred = lookup(classification.department)
      const selected = explicit ?? (project && { function: project.function }) ??
        (matches[0] && matches[0].score !== matches[1]?.score ? { function: matches[0].id } : undefined) ??
        inferred ?? tagged ?? (defaultFunction ? { function: defaultFunction } : undefined)
      const fn = selected?.function ?? null
      if (project && fn !== project.function) throw new Error('Project does not belong to function ' + fn)
      const sub = item.sub_function ?? selected?.sub_function ?? null
      if (sub !== null && (typeof sub !== 'string' || !idPattern.test(sub))) throw new Error('Invalid sub_function')
      const profile = functions.get(fn)
      const legacyPack = inferred?.function === fn && inferred.sub_function === (sub ?? undefined)
        ? classification.contextPack : null
      const contextScope = projectId || item.sub_function || !legacyPack
        ? [fn, sub, projectId].filter(Boolean).join('/') || 'general'
        : classification.department
      return { ...classification, function: fn, sub_function: sub, project: projectId, contextScope,
        contextPack: structuredClone({
          ...profile?.pack, ...legacyPack, ...profile?.sub_functions?.[sub], ...project?.pack
        }) }
    }
  }
}
