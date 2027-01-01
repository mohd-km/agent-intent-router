import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

/**
 * Organism health. Every action outcome is recorded. Actions that keep failing are marked
 * degraded or failing, and repeated failure codes become scars. The router injects a short
 * warning into its prompts so the next agent avoids a broken path or holds it for review.
 */
export const DEFAULT_HEALTH = Object.freeze({ windowMs: 24 * 60 * 60 * 1000, degradedAfter: 2, failingAfter: 3, scarAfter: 2 })
export const MAX_WARNING_CHARS = 320

function readEvents(file) {
  if (!file || !existsSync(file)) return []
  return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).flatMap(line => {
    try { const row = JSON.parse(line); return row && typeof row.action === 'string' ? [row] : [] } catch { return [] }
  })
}

export function createHealthLedger({ file, events = [], now = () => Date.now(), ...options } = {}) {
  const config = { ...DEFAULT_HEALTH, ...options }
  const log = [...readEvents(file), ...events]

  function recent(action) {
    const since = now() - config.windowMs
    return log.filter(row => row.at >= since && (!action || row.action === action))
  }

  function status(action) {
    const rows = recent(action)
    let streak = 0
    for (let i = rows.length - 1; i >= 0 && !rows[i].ok; i--) streak++
    const failures = rows.filter(row => !row.ok).length
    if (streak >= config.failingAfter) return { action, state: 'failing', failures, streak }
    if (failures >= config.degradedAfter && streak > 0) return { action, state: 'degraded', failures, streak }
    return { action, state: 'healthy', failures, streak }
  }

  function snapshot() {
    const actions = [...new Set(recent().map(row => row.action))].sort()
    const rows = actions.map(status).filter(row => row.state !== 'healthy')
    const scarCounts = new Map()
    for (const row of recent()) {
      if (row.ok || !row.code) continue
      const key = `${row.action}:${row.code}`
      scarCounts.set(key, (scarCounts.get(key) ?? 0) + 1)
    }
    const scars = [...scarCounts].filter(([, count]) => count >= config.scarAfter)
      .map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
    return {
      homeostasis: rows.some(row => row.state === 'failing') ? 'failing' : rows.length ? 'degraded' : 'stable',
      open: rows.length,
      degraded: rows.filter(row => row.state === 'degraded'),
      failing: rows.filter(row => row.state === 'failing'),
      scars
    }
  }

  return {
    /** Record one outcome: `{ action, ok, code? }`. */
    record({ action, ok, code } = {}) {
      if (typeof action !== 'string' || !action) throw new Error('record needs an action id')
      const row = { action, ok: Boolean(ok), at: now(), ...(code ? { code: String(code).slice(0, 40) } : {}) }
      log.push(row)
      if (file) {
        mkdirSync(dirname(file), { recursive: true })
        appendFileSync(file, JSON.stringify(row) + '\n', { mode: 0o600 })
      }
      return row
    },
    status,
    snapshot,
    /** A compact warning for a routing prompt, or an empty string when everything is healthy. */
    warning({ actions, maxChars = MAX_WARNING_CHARS } = {}) {
      const view = snapshot()
      const keep = row => !actions || actions.includes(row.action)
      const degraded = view.degraded.filter(keep)
      const failing = view.failing.filter(keep)
      const scars = view.scars.filter(row => !actions || actions.includes(row.key.split(':')[0]))
      if (!degraded.length && !failing.length && !scars.length) return ''
      const parts = [`Health: homeostasis=${failing.length ? 'failing' : 'degraded'} (${degraded.length + failing.length} open)`]
      if (failing.length) parts.push('failing=' + failing.map(row => `${row.action}(${row.streak}x)`).join(','))
      if (degraded.length) parts.push('degraded=' + degraded.map(row => `${row.action}(${row.failures}x)`).join(','))
      if (scars.length) parts.push('scars=' + scars.map(row => `${row.key}(${row.count}x)`).join(','))
      parts.push('Prefer another path or hold these for review.')
      const text = parts.join('; ')
      return text.length > maxChars ? text.slice(0, maxChars - 1).trimEnd() + '~' : text
    }
  }
}
