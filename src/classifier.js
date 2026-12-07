import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createFeedback } from './feedback.js'
import { cleanRequest, planRequest } from './request.js'
import departments from '../config/departments.json' with { type: 'json' }

const profiles = Object.entries(departments).map(([tag, profile]) => ({
  ...profile,
  tag,
  strong: profile.signals.strong.map(pattern => new RegExp(pattern, 'i')),
  weak: profile.signals.weak.map(pattern => new RegExp(pattern, 'gi')),
  fallback: profile.signals.fallback.map(pattern => new RegExp(pattern, 'i'))
}))
const aliases = new Map(profiles.flatMap(profile =>
  [profile.tag, ...profile.aliases].map(alias => [alias, profile.tag])))
const rulesVersion = createHash('sha256').update(JSON.stringify(departments)).digest('hex')

function textOf(item) {
  const request = typeof item === 'string' ? item : item?.text
  if (typeof request !== 'string') throw new TypeError('Expected task text')
  return request.trim()
}

export function requestText(text) {
  return cleanRequest(textOf(text), aliases).request
}

function validDepartment(tag) {
  return typeof tag === 'string' && Object.hasOwn(departments, tag)
}

function pack(tag) {
  return tag ? structuredClone(departments[tag].pack) : null
}

function result(tag, source, text, plan, contenders = [], secondary = null) {
  return {
    department: tag, primary: tag, secondary_function: secondary, source, text, contenders,
    contextPack: pack(tag), secondaryContextPack: pack(secondary), ...plan
  }
}

function linkedHandoff(first, second, request) {
  if (!first.signal || !second.signal) return null
  const [lead, follow] = [first, second].sort((a, b) => a.signal.index - b.signal.index)
  const between = request.slice(lead.signal.index + lead.signal[0].length, follow.signal.index)
  if (!/\b(?:about|for|on|regarding|concerning|covering|related to|with respect to)\b/i.test(between) ||
      /\b(?:and|or|versus|vs)\b|[,;/&.!?\n]/i.test(between)) return null
  return [lead.department, follow.department]
}

export function classifyRules(item) {
  return classify(item)
}

function classify(item, scoreFeedback = () => ({})) {
  const cleaned = cleanRequest(textOf(item), aliases)
  const { request, explicit } = cleaned
  const { instruction, ...plan } = planRequest(request, item, cleaned)
  const task = (plan.simple_llm_only ? instruction : request).normalize('NFKC').slice(0, 4000)
  const signalText = [item?.title, task].filter(Boolean).join(' ').normalize('NFKC').slice(0, 4000)
  const app = String(item?.app ?? '').trim().toLowerCase()
  const channel = String(item?.channel ?? '').trim().toLowerCase()
  const canonicalAppTag = app ? (aliases.get(app) ?? profiles.find(p => p.priors.apps.includes(app))?.tag ?? null) : null
  const legacyTags = (Array.isArray(item?.functionTags) ? item.functionTags : (item?.functionTag ? [item.functionTag] : []))
    .map(tag => aliases.get(String(tag || '').trim().toLowerCase()))
    .filter(Boolean)
  if (!signalText && !explicit && !canonicalAppTag) return result(null, 'unresolved', request, plan)
  const boosts = explicit || plan.simple_llm_only ? {} : scoreFeedback(task)
  const scores = profiles.map(profile => {
    const strong = profile.strong.filter(pattern => pattern.test(signalText)).length
    const weak = new Set(profile.weak.flatMap(pattern =>
      Array.from(signalText.matchAll(pattern), match => match[0].toLowerCase()))).size
    const appPrior = profile.priors.apps.includes(app) || canonicalAppTag === profile.tag ? 2 : 0
    const channelPrior = profile.priors.channels.includes(channel) ? 2 : 0
    // Canonical app context takes precedence over conflicting legacy function tags.
    const legacyPrior = !canonicalAppTag && legacyTags.includes(profile.tag) ? 2 : 0
    const prior = Math.min(appPrior || channelPrior || legacyPrior, 2)
    const evidence = (strong ? Math.min(strong + 2, 5) : 0) + Math.min(weak, 3)
    const signal = profile.strong.map(pattern => pattern.exec(task)).filter(Boolean)
      .sort((a, b) => a.index - b.index)[0]
    return {
      department: profile.tag,
      score: evidence + prior + (boosts[profile.tag] ?? 0),
      evidence,
      signal,
      fallback: profile.fallback.some(pattern => pattern.test(task))
    }
  }).sort((a, b) => b.score - a.score)
  const [best, second] = scores
  const close = scores.filter(row => row.score >= 2 && best.score - row.score < 2)
  const contenders = close.map(({ department, score }) => ({ department, score }))
  const secondary = scores.find(row => row.department !== (explicit ?? best.department) &&
    row.signal && row.evidence >= 4)?.department ?? null
  if (explicit) return result(explicit, 'directive', request, plan, [], secondary)
  if ((best.score >= 3 && best.score - second.score >= 2) ||
      (best.score === 2 && second.score === 0)) {
    return result(best.department, 'rules', request, plan, contenders, secondary)
  }
  if (close.length === 2 && close.every(row => row.evidence >= 3)) {
    const handoff = linkedHandoff(best, second, task)
    if (handoff) return result(handoff[0], 'rules', request, plan, contenders, handoff[1])
  }
  const defaults = scores.filter(row => row.fallback)
  if (best.score < 3 && defaults.length === 1) {
    return result(defaults[0].department, 'rules', request, plan, contenders)
  }
  return result(null, 'unresolved', request, plan, contenders)
}

function record(item, rules) {
  return {
    text: rules.text.slice(0, 4000),
    title: String(item?.title ?? '').slice(0, 300),
    app: String(item?.app ?? '').slice(0, 80),
    channel: String(item?.channel ?? '').slice(0, 80),
    candidates: rules.contenders.map(row => row.department)
  }
}

function cachePath(dataDir, providerId, task) {
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([1, rulesVersion, providerId, task])).digest('hex')
  return join(dataDir, 'classifications', fingerprint + '.json')
}

async function cached(file) {
  try {
    const { department } = JSON.parse(await readFile(file, 'utf8'))
    return validDepartment(department) ? department : null
  } catch {
    return null
  }
}

async function store(file, department) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify({ department }) + '\n', { mode: 0o600 })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

export function createClassifier({ provider, dataDir, onError = () => {} }) {
  const feedback = createFeedback(dataDir, validDepartment)

  async function classifyBatch(items) {
    const score = await feedback.loadScores().catch(error => {
      onError(error)
      return () => ({})
    })
    const outputs = items.map(item => classify(item, score))
    if (!provider) return outputs

    const pending = new Map()
    outputs.forEach((entry, index) => {
      if (entry.department || entry.simple_llm_only || !entry.text) return
      const task = record(items[index], entry)
      const file = cachePath(dataDir, provider.id, task)
      if (!pending.has(file)) pending.set(file, { file, task, indexes: [] })
      pending.get(file).indexes.push(index)
    })
    function assign(job, tag, source) {
      for (const index of job.indexes) {
        const entry = outputs[index]
        outputs[index] = {
          ...entry, department: tag, primary: tag, source, contextPack: pack(tag)
        }
      }
    }

    const jobs = [...pending.values()]
    const misses = []
    const hits = await Promise.all(jobs.map(job => cached(job.file)))
    for (const [index, job] of jobs.entries()) {
      if (hits[index]) assign(job, hits[index], 'cache')
      else misses.push(job)
    }
    for (let start = 0; start < misses.length; start += 12) {
      const batch = misses.slice(start, start + 12)
      let tags
      try {
        tags = await provider.classify(batch.map(job => job.task))
        if (!Array.isArray(tags) || tags.length !== batch.length ||
            batch.some((_, index) => tags[index] !== null && !validDepartment(tags[index]))) {
          throw new Error('Provider returned an invalid classification batch')
        }
      } catch (error) {
        onError(error)
        continue
      }

      const writes = []
      for (const [index, job] of batch.entries()) {
        const tag = tags[index]
        if (tag === null) continue
        assign(job, tag, provider.id === 'mock' ? 'mock' : 'model')
        writes.push({ file: job.file, tag })
      }
      if (writes.length) {
        try {
          await mkdir(join(dataDir, 'classifications'), { recursive: true, mode: 0o700 })
          await Promise.all(writes.map(({ file, tag }) => store(file, tag)))
        } catch (error) {
          onError(error)
        }
      }
    }
    return outputs
  }

  return {
    classifyBatch,
    recordFeedback(text, department) {
      return feedback.recordFeedback(requestText(text), department)
    },
    scoreFeedback(text) {
      return feedback.scoreFeedback(requestText(text))
    },
    async classify(item) {
      const [classification] = await classifyBatch([item])
      return classification
    }
  }
}
