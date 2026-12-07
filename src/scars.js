import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BUNDLED_SCARS = fileURLToPath(new URL('../config/scars.jsonl', import.meta.url))

const DOMAIN_ALIASES = {
  engineering: 'eng',
  dev: 'eng',
  code: 'eng',
  operations: 'ops',
  infra: 'ops',
  res: 'research',
  analysis: 'research',
  ux: 'design',
  ui: 'design',
  fin: 'finance',
  accounting: 'finance',
  law: 'legal',
  compliance: 'legal',
  bizdev: 'sales',
  mktg: 'marketing',
  growth: 'marketing',
  life: 'personal'
}

function normalizeDomain(value) {
  const key = String(value || 'all').trim().toLowerCase()
  return DOMAIN_ALIASES[key] ?? (key || 'all')
}

function readJsonl(filePath) {
  if (!filePath || !existsSync(filePath)) return []
  const rows = []
  for (const raw of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed && typeof parsed === 'object') rows.push(parsed)
    } catch {
      // Ignore malformed lines so one bad entry never breaks routing.
    }
  }
  return rows
}

export function deduplicateScars(rows = []) {
  const seen = new Map()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const rule = String(row.rule || '').trim()
    if (!rule) continue
    const key = rule.toLowerCase().slice(0, 64)
    const existing = seen.get(key)
    if (!existing) {
      seen.set(key, { ...row })
    } else if (!existing.veto_regex && row.veto_regex) {
      seen.set(key, { ...existing, veto_regex: row.veto_regex })
    }
  }
  return [...seen.values()]
}

export function loadScars(dataDir = 'data', { includeBundled = true, scarsPath } = {}) {
  const combined = []
  if (includeBundled) combined.push(...readJsonl(BUNDLED_SCARS))
  const localPath = scarsPath ? resolve(scarsPath) : join(resolve(dataDir), 'scars.jsonl')
  if (localPath !== BUNDLED_SCARS) combined.push(...readJsonl(localPath))
  return deduplicateScars(combined)
}

export function compileScarVetoes(scars = []) {
  const vetoes = []
  for (const row of deduplicateScars(scars)) {
    const raw = typeof row?.veto_regex === 'string' ? row.veto_regex.trim() : ''
    if (!raw) continue
    try {
      vetoes.push({
        id: String(row.id || 'scar'),
        domain: normalizeDomain(row.domain || 'all'),
        rule: String(row.rule || '').trim(),
        source: raw,
        pattern: new RegExp(raw, 'i')
      })
    } catch {
      // Skip malformed regex entries so one bad scar never breaks routing.
    }
  }
  return vetoes
}

export function checkScarVetoes(target, { dataDir = 'data', scars, scarsPath } = {}) {
  const text = String(target || '').trim()
  if (!text) return { allowed: true, matched: null }
  const list = Array.isArray(scars) ? scars : loadScars(dataDir, { scarsPath })
  const vetoes = compileScarVetoes(list)
  for (const veto of vetoes) {
    if (veto.pattern.test(text)) {
      return {
        allowed: false,
        matched: { id: veto.id, domain: veto.domain, rule: veto.rule, veto_regex: veto.source }
      }
    }
  }
  return { allowed: true, matched: null }
}

export function matchScars(task = '', department = '', { dataDir = 'data', scars, limit = 4, scarsPath } = {}) {
  const list = Array.isArray(scars) ? scars : loadScars(dataDir, { scarsPath })
  const query = String(task || '').toLowerCase()
  const dept = department ? normalizeDomain(department) : ''
  const scored = []
  list.forEach((row, index) => {
    const rule = String(row.rule || '').trim()
    if (!rule) return
    const dom = normalizeDomain(row.domain || 'all')
    let score = 0
    if (dept && dom === dept) score += 4
    else if (dom === 'all') score += 2
    const classWords = String(row.class || '')
      .toLowerCase()
      .replace(/_/g, ' ')
      .split(/\s+/)
      .filter(word => word.length > 3)
    if (classWords.some(word => query.includes(word))) score += 2
    if (score > 0) {
      scored.push({
        score,
        index,
        scar: {
          id: String(row.id || `scar-${String(index + 1).padStart(3, '0')}`),
          domain: dom,
          class: String(row.class || 'general'),
          rule,
          ...(typeof row.veto_regex === 'string' && row.veto_regex.trim() ? { veto_regex: row.veto_regex.trim() } : {})
        }
      })
    }
  })
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.slice(0, Math.max(0, limit)).map(entry => entry.scar)
}

function nextScarNumber(existingScars) {
  let maxNum = existingScars.length
  for (const scar of existingScars) {
    const match = /^scar-(\d+)$/i.exec(String(scar.id || ''))
    if (match) maxNum = Math.max(maxNum, Number(match[1]))
  }
  return maxNum + 1
}

function inferDomain(row) {
  if (row.domain) return normalizeDomain(row.domain)
  const kws = (Array.isArray(row.keywords) ? row.keywords : []).map(k => String(k).toLowerCase())
  if (kws.some(k => ['git', 'deploy', 'code', 'script', 'branch', 'app', 'test', 'build'].includes(k))) return 'eng'
  if (kws.some(k => ['sync', 'alert', 'task', 'queue', 'monitor', 'backup', 'cron'].includes(k))) return 'ops'
  if (kws.some(k => ['outreach', 'crm', 'lead', 'prospect', 'portal'].includes(k))) return 'sales'
  return 'all'
}

export function promoteCorrectionsToScars({
  dataDir = 'data',
  apply = false,
  maxNew = 2,
  maxTotal = 20,
  correctionsPath,
  scarsPath,
  includeBundled = true,
  today = new Date().toISOString().slice(0, 10)
} = {}) {
  const dir = resolve(dataDir)
  const corrFile = correctionsPath ? resolve(correctionsPath) : join(dir, 'corrections.jsonl')
  const localScarsFile = scarsPath ? resolve(scarsPath) : join(dir, 'scars.jsonl')
  const existingScars = loadScars(dir, { includeBundled, scarsPath: localScarsFile })
  if (!existsSync(corrFile)) {
    return { applied: Boolean(apply), promoted: [], totalScars: existingScars.length }
  }

  const existingRules = existingScars.map(s => String(s.rule || '').toLowerCase())
  const corrRows = readJsonl(corrFile)

  // Group recurring corrections (explicitly merged or sharing >=2 keyword stems across >=2 entries)
  const kwBuckets = new Map()
  for (const row of corrRows) {
    const kws = (Array.isArray(row.keywords) ? row.keywords : [])
      .map(k => String(k).toLowerCase().trim())
      .filter(k => k.length > 3)
    if (kws.length < 2) continue
    const sig = kws.slice(0, 2).sort().join('+')
    if (!kwBuckets.has(sig)) kwBuckets.set(sig, [])
    kwBuckets.get(sig).push(row)
  }

  const candidates = []
  for (const row of corrRows) {
    if (row.merged) candidates.push({ row, score: 3 })
  }
  for (const rows of kwBuckets.values()) {
    if (rows.length >= 2) candidates.push({ row: rows[rows.length - 1], score: rows.length })
  }
  candidates.sort((a, b) => b.score - a.score)

  const promoted = []
  let nextNum = nextScarNumber(existingScars)

  for (const { row } of candidates) {
    if (existingScars.length + promoted.length >= maxTotal) break
    if (promoted.length >= maxNew) break
    const rule = String(row.rule || '').trim()
    if (!rule || rule.length > 220) continue
    const norm = rule.toLowerCase().slice(0, 48)
    if (existingRules.some(er => er.includes(norm) || norm.includes(er.slice(0, 48)))) continue
    const scar = {
      id: `scar-${String(nextNum++).padStart(3, '0')}`,
      date: today,
      domain: inferDomain(row),
      class: 'recurring_correction',
      rule,
      source: `auto-promoted:${row.id || 'corrections'}`
    }
    promoted.push(scar)
    existingRules.push(rule.toLowerCase())
  }

  if (apply && promoted.length > 0) {
    mkdirSync(dirname(localScarsFile), { recursive: true })
    appendFileSync(localScarsFile, promoted.map(s => JSON.stringify(s)).join('\n') + '\n', 'utf8')
  }

  return {
    applied: Boolean(apply),
    promoted,
    totalScars: existingScars.length + (apply ? promoted.length : 0)
  }
}
