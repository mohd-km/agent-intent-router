import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { validateToolCatalog } from './tool-catalog.js'

/**
 * Drift audit. Every callable script should sit behind a registry entry, and every
 * registry handler should point at a script that exists. Shared libraries opt out by
 * carrying an `@internal` marker in their first lines (`// @internal` or `# @internal`).
 */
export const INTERNAL_MARKER = /^\s*(?:\/\/|#|\/\*+|\*)\s*@internal\b/m
const SCRIPT_FILE = /\.(?:[cm]?js|ts|py|sh)$/
const HEAD_LINES = 12

export function isInternal(source = '') {
  return INTERNAL_MARKER.test(String(source).split(/\r?\n/).slice(0, HEAD_LINES).join('\n'))
}

/** Collect script files under a directory as `{ path, source }`, with paths relative to `base`. */
export function collectScripts(dir, { base = dir, prefix = '', ignore = ['node_modules', '.git', 'test', 'tests'] } = {}) {
  const found = []
  for (const name of readdirSync(dir)) {
    if (ignore.includes(name) || name.startsWith('.')) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) found.push(...collectScripts(full, { base, prefix, ignore }))
    else if (SCRIPT_FILE.test(name)) {
      const path = (prefix ? prefix + '/' : '') + relative(base, full).split(sep).join('/')
      found.push({ path, source: readFileSync(full, 'utf8') })
    }
  }
  return found.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * Compare a registry with the scripts on disk.
 * Returns unregistered callable scripts, handlers with no script, and a coverage percentage.
 */
export function auditRegistryDrift(registry, scripts = []) {
  const entries = validateToolCatalog(registry)
  const handlers = new Map()
  for (const entry of entries) {
    if (!entry.handler) continue
    const key = entry.handler.replace(/^\.\//, '')
    handlers.set(key, [...(handlers.get(key) ?? []), entry.id])
  }
  const internal = []
  const callable = []
  for (const script of scripts) (isInternal(script.source) ? internal : callable).push(script.path.replace(/^\.\//, ''))
  const onDisk = new Set([...callable, ...internal])
  const unregistered = callable.filter(path => !handlers.has(path))
  const missingHandlers = [...handlers].filter(([path]) => !onDisk.has(path)).map(([path, actions]) => ({ path, actions }))
  const internalWithHandler = internal.filter(path => handlers.has(path))
  const covered = callable.length - unregistered.length
  return {
    ok: !unregistered.length && !missingHandlers.length && !internalWithHandler.length,
    actions: entries.length,
    callable: callable.length,
    internal: internal.length,
    coveragePct: callable.length ? Math.round((covered / callable.length) * 100) : 100,
    unregistered,
    missingHandlers,
    internalWithHandler,
    withoutHandler: entries.filter(entry => !entry.handler).map(entry => entry.id)
  }
}
