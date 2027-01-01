/**
 * Tier-0 short-circuit. Deterministic handlers answer known request shapes with no model
 * call. Only registry actions marked `t0_deterministic` that pass the gate can run here.
 * Anything else, or a handler that fails, falls through to the model-backed fallback.
 */
export function createTier0Router({ registry, handlers = {}, fallback, health } = {}) {
  if (!registry || typeof registry.describe !== 'function') throw new Error('createTier0Router needs a tool catalog')
  if (typeof fallback !== 'function') throw new Error('createTier0Router needs a fallback function')
  const routes = Object.entries(handlers).map(([action, handler]) => {
    const entry = registry.describe(action)
    if (entry.execution_tier !== 't0_deterministic') throw new Error(`${action} is ${entry.execution_tier}, not t0_deterministic`)
    if (!(handler?.match instanceof RegExp) && typeof handler?.match !== 'function') throw new Error(`${action} needs a match pattern or function`)
    if (typeof handler.run !== 'function') throw new Error(`${action} needs a run function`)
    return { action, ...handler }
  })
  const stats = { t0: 0, fallback: 0, held: 0 }

  function find(text) {
    for (const route of routes) {
      const hit = route.match instanceof RegExp ? route.match.exec(text) : route.match(text)
      if (hit) return { route, hit }
    }
    return null
  }

  async function fallThrough(text, reason, context) {
    stats.fallback++
    return { tier: 'fallback', reason, tokens: null, result: await fallback(text, { reason, ...context }) }
  }

  return {
    stats: () => ({ ...stats }),
    /** Route one request. Returns `{ tier, action?, tokens, result }`. */
    async route(text, context = {}) {
      if (typeof text !== 'string' || !text.trim()) throw new TypeError('Expected request text')
      const found = find(text)
      if (!found) return fallThrough(text, 'no deterministic match', context)
      const { route, hit } = found
      const gate = registry.evaluate(route.action)
      if (!gate.allowed) {
        stats.held++
        return { tier: 't0_deterministic', action: route.action, held: true, reason: gate.reason, tokens: 0, result: null }
      }
      const args = typeof route.args === 'function' ? route.args(hit, text) : {}
      const checked = registry.check(route.action, args)
      if (!checked.ok) return fallThrough(text, `arguments rejected: ${checked.errors.join('; ')}`, context)
      try {
        const result = await route.run(checked.value, context)
        health?.record({ action: route.action, ok: true })
        stats.t0++
        return { tier: 't0_deterministic', action: route.action, tokens: 0, result }
      } catch (error) {
        health?.record({ action: route.action, ok: false, code: error.code ?? 'HANDLER_ERROR' })
        return fallThrough(text, `${route.action} failed: ${error.message}`, context)
      }
    }
  }
}
