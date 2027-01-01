/**
 * Typed action registry. Each action belongs to a domain and declares a typed input schema,
 * a risk level, a gate flag and an execution tier. Callers look actions up by scope and
 * ask for a gate decision before running anything. They never pick a model: the registry
 * rejects model fields and concrete model names so the model stays a runtime choice.
 */
export const RISK_LEVELS = Object.freeze(['read', 'write', 'outward', 'spend', 'destructive'])
export const GATED_RISKS = Object.freeze(['outward', 'spend', 'destructive'])
export const EXECUTION_TIERS = Object.freeze(['t0_deterministic', 't1_fast', 't2_think'])
/** Older catalogs used `external`. It now means `outward`. */
const RISK_ALIASES = Object.freeze({ external: 'outward' })
const MODEL_FIELDS = ['model', 'models', 'model_id', 'modelId', 'provider_model']
const MODEL_NAME = /\b(?:gpt-?\d[\w.-]*|o[134](?:-mini|-pro)?\b|claude[\w.-]*|gemini-[\w.-]+|llama-?\d[\w.-]*|mistral-[\w.-]+|mixtral[\w.-]*|qwen\d?[\w.-]*|deepseek[\w.-]*|sonnet-?\d[\w.-]*|opus-?\d[\w.-]*|haiku-?\d[\w.-]*)\b/i

/** Return the first hardcoded model reference in an action, or null. */
export function findModelReference(action) {
  for (const field of MODEL_FIELDS) if (action && Object.hasOwn(action, field)) return `field "${field}"`
  const hit = MODEL_NAME.exec(JSON.stringify(action ?? {}))
  return hit ? `model name "${hit[0]}"` : null
}

const idPattern = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/
const types = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object'])

function checkSchema(schema, where) {
  if (schema === undefined) return { type: 'object', properties: {} }
  if (!schema || schema.type !== 'object' || (schema.properties && typeof schema.properties !== 'object')) {
    throw new Error(`${where}: inputSchema must be an object schema`)
  }
  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    if (!types.has(property?.type)) throw new Error(`${where}: property "${name}" needs a valid type`)
    if (property.enum !== undefined && (!Array.isArray(property.enum) || !property.enum.length)) {
      throw new Error(`${where}: property "${name}" has an empty enum`)
    }
  }
  for (const name of schema.required ?? []) {
    if (!Object.hasOwn(schema.properties ?? {}, name)) throw new Error(`${where}: required "${name}" is not a property`)
  }
  return schema
}

/** Validate a catalog and return a flat list of tool entries. Throws on the first problem. */
export function validateToolCatalog(catalog) {
  if (!catalog || typeof catalog.domains !== 'object') throw new Error('Catalog needs a domains object')
  const entries = []
  for (const [domain, group] of Object.entries(catalog.domains)) {
    if (!idPattern.test(domain)) throw new Error(`Invalid domain id: ${domain}`)
    for (const [name, action] of Object.entries(group.actions ?? {})) {
      const id = `${domain}.${name}`
      if (!idPattern.test(name)) throw new Error(`Invalid tool id: ${id}`)
      if (typeof action.description !== 'string' || !action.description.trim()) throw new Error(`${id}: description is required`)
      const risk = RISK_ALIASES[action.risk] ?? action.risk
      if (!RISK_LEVELS.includes(risk)) throw new Error(`${id}: risk must be one of ${RISK_LEVELS.join(', ')}`)
      if (!EXECUTION_TIERS.includes(action.execution_tier)) throw new Error(`${id}: execution_tier must be one of ${EXECUTION_TIERS.join(', ')}`)
      if (typeof action.requires_gate !== 'boolean') throw new Error(`${id}: requires_gate must be true or false`)
      if (GATED_RISKS.includes(risk) && !action.requires_gate) {
        throw new Error(`${id}: ${risk} tools must set requires_gate`)
      }
      const modelReference = findModelReference(action)
      if (modelReference) throw new Error(`${id}: hardcoded ${modelReference}; name a tier instead`)
      if (action.handler !== undefined && (typeof action.handler !== 'string' || !action.handler.trim())) {
        throw new Error(`${id}: handler must be a path`)
      }
      if (action.functions !== undefined && (!Array.isArray(action.functions) || action.functions.some(f => typeof f !== 'string'))) {
        throw new Error(`${id}: functions must be a list of names`)
      }
      entries.push({ ...action, risk, id, domain, name, functions: action.functions ?? [], inputSchema: checkSchema(action.inputSchema, id) })
    }
  }
  return entries
}

function matches(value, property) {
  if (property.type === 'integer') return Number.isInteger(value)
  if (property.type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (property.type === 'array') return Array.isArray(value)
  if (property.type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value)
  return typeof value === property.type
}

/** Check arguments against a tool's input schema. Fills defaults and rejects unknown keys. */
export function checkInput(schema, args = {}) {
  const errors = []
  const value = {}
  const properties = schema.properties ?? {}
  for (const name of Object.keys(args)) if (!Object.hasOwn(properties, name)) errors.push(`unknown argument "${name}"`)
  for (const [name, property] of Object.entries(properties)) {
    let given = args[name]
    if (given === undefined && property.default !== undefined) given = property.default
    if (given === undefined) {
      if ((schema.required ?? []).includes(name)) errors.push(`missing required argument "${name}"`)
      continue
    }
    if (!matches(given, property)) errors.push(`"${name}" must be a ${property.type}`)
    else if (property.enum && !property.enum.includes(given)) errors.push(`"${name}" must be one of ${property.enum.join(', ')}`)
    else value[name] = given
  }
  return errors.length ? { ok: false, errors } : { ok: true, value }
}

export function createToolCatalog(catalog) {
  const entries = validateToolCatalog(catalog)
  const byId = new Map(entries.map(entry => [entry.id, entry]))
  const summary = ({ id, domain, description, risk, requires_gate, execution_tier, functions }) =>
    ({ id, domain, description, risk, requires_gate, execution_tier, functions })
  const need = id => {
    const entry = byId.get(id)
    if (!entry) throw new Error(`Unknown tool: ${id}`)
    return entry
  }
  return {
    /** List tools, optionally scoped to a function, domain, tier or risk. Unscoped tools are visible to every function. */
    list({ function: fn, domain, tier, risk } = {}) {
      return entries
        .filter(e => (!fn || !e.functions.length || e.functions.includes(fn)) &&
          (!domain || e.domain === domain) && (!tier || e.execution_tier === tier) && (!risk || e.risk === risk))
        .map(summary)
    },
    describe(id) {
      return structuredClone(need(id))
    },
    /** Validate arguments for one tool. */
    check(id, args) {
      return checkInput(need(id).inputSchema, args)
    },
    /** Fail-closed gate decision. Reads run. Anything gated, risky or unrecognised is held for approval. */
    evaluate(id) {
      const entry = byId.get(id)
      if (!entry) return { allowed: false, held: true, reason: 'unknown tool' }
      if (entry.requires_gate) return { allowed: false, held: true, reason: `${entry.risk} tool needs approval` }
      if (entry.risk !== 'read') return { allowed: true, held: false, reason: `${entry.risk} tool, no gate set`, tier: entry.execution_tier }
      return { allowed: true, held: false, reason: 'read only', tier: entry.execution_tier }
    },
    /** A short list of tool names and one-line descriptions for one function, small enough to inline. */
    scopedPack(fn, { maxChars = 2048 } = {}) {
      const lines = this.list({ function: fn }).map(e => `- ${e.id} [${e.execution_tier}, ${e.risk}${e.requires_gate ? ', gated' : ''}] ${e.description}`)
      const text = lines.join('\n')
      return text.length > maxChars ? `${text.slice(0, maxChars - 15).trimEnd()}\n[trimmed]` : text
    }
  }
}
