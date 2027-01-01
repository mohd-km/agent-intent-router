import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

/**
 * Playbook conscience. Playbooks declare which functions they serve in frontmatter
 * (`functions: [build, operations]`). This module compiles them into one short brief per
 * function, so a routed agent starts with the team's standing rules without reading every
 * playbook. Each brief stays within a fixed character budget.
 */
export const MAX_BRIEF_CHARS = 2200
const EVERY = new Set(['*', 'all'])

function parseList(value) {
  const inner = value.trim().replace(/^\[/, '').replace(/\]$/, '')
  return inner.split(',').map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
}

/** Parse simple YAML-style frontmatter: scalars, inline lists and dash lists. */
export function parseFrontmatter(text = '') {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(text))
  if (!match) return { meta: {}, body: String(text) }
  const meta = {}
  let listKey = null
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^\s+-\s+(.+)$/.exec(line)
    if (item && listKey) { meta[listKey].push(item[1].trim().replace(/^['"]|['"]$/g, '')); continue }
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (!pair) continue
    const [, key, raw] = pair
    if (raw === '') { meta[key] = []; listKey = key; continue }
    listKey = null
    meta[key] = raw.trim().startsWith('[') ? parseList(raw) : raw.trim().replace(/^['"]|['"]$/g, '')
  }
  return { meta, body: String(text).slice(match[0].length) }
}

function digest(path, text) {
  const { meta, body } = parseFrontmatter(text)
  const functions = Array.isArray(meta.functions) ? meta.functions.map(f => f.toLowerCase())
    : typeof meta.functions === 'string' ? parseList(meta.functions).map(f => f.toLowerCase()) : []
  const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim()
  const paragraph = body.split(/\r?\n\s*\r?\n/).map(block => block.trim())
    .find(block => block && !block.startsWith('#') && !block.startsWith('-') && !block.startsWith('*'))
  const rules = Array.from(body.matchAll(/^\s*[-*]\s+(.+)$/gm), m => m[1].trim()).slice(0, 4)
  const priority = Number.isFinite(Number(meta.priority)) ? Number(meta.priority) : 50
  return {
    path,
    title: meta.title ?? heading ?? path,
    summary: (meta.summary ?? paragraph ?? '').replace(/\s+/g, ' '),
    rules,
    functions,
    priority
  }
}

/** Read playbooks from a folder as `{ path, text }`. Only `.md` files with frontmatter are useful. */
export function loadPlaybooks(dir, { base = dir } = {}) {
  const rows = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) rows.push(...loadPlaybooks(full, { base }))
    else if (name.endsWith('.md')) rows.push({ path: relative(base, full).split(sep).join('/'), text: readFileSync(full, 'utf8') })
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path))
}

function clip(text, limit) {
  if (text.length <= limit) return text
  if (limit < 4) return ''
  const cut = text.slice(0, limit - 1)
  const space = cut.lastIndexOf(' ')
  return (space > limit * 0.6 ? cut.slice(0, space) : cut).trimEnd() + '~'
}

/**
 * Compile playbooks into one brief per function.
 * Returns `{ [function]: { text, chars, playbooks, trimmed } }`.
 */
export function compileBriefs(playbooks = [], { maxChars = MAX_BRIEF_CHARS, functions } = {}) {
  if (!Number.isInteger(maxChars) || maxChars < 200) throw new Error('maxChars must be an integer of at least 200')
  const digests = playbooks.map(row => digest(row.path, row.text)).filter(row => row.functions.length)
  const named = new Set(functions ?? digests.flatMap(row => row.functions.filter(f => !EVERY.has(f))))
  const briefs = {}
  for (const fn of [...named].sort()) {
    const mine = digests.filter(row => row.functions.includes(fn) || row.functions.some(f => EVERY.has(f)))
      .sort((a, b) => a.priority - b.priority || a.path.localeCompare(b.path))
    const header = `[BRIEF:${fn}] ${mine.length} playbook${mine.length === 1 ? '' : 's'}`
    let budget = maxChars - header.length - 1
    const lines = []
    let trimmed = false
    for (const [index, row] of mine.entries()) {
      const share = Math.floor(budget / (mine.length - index)) - 1
      const full = `- ${row.title}: ${[row.summary, ...row.rules].filter(Boolean).join(' | ')}`
      const line = clip(full, share)
      if (line !== full) trimmed = true
      if (line) { lines.push(line); budget -= line.length + 1 }
    }
    const text = [header, ...lines].join('\n')
    briefs[fn] = { text, chars: text.length, playbooks: mine.map(row => row.path), trimmed }
  }
  return briefs
}
