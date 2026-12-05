import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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

function validDepartment(tag) {
  return typeof tag === 'string' && Object.hasOwn(departments, tag)
}

function pack(tag) {
  return tag ? structuredClone(departments[tag].pack) : null
}

function result(tag, source, text, contenders = []) {
  return { department: tag, source, text, contenders, contextPack: pack(tag) }
}

export function classifyRules(item) {
  const request = textOf(item)
  const directive = /^(?:\/([a-z][a-z-]+)(?=\s|$)|([a-z][a-z-]+)\s*:)\s*/i.exec(request)
  const explicit = directive && aliases.get((directive[1] ?? directive[2]).toLowerCase())
  if (explicit) return result(explicit, 'directive', request.slice(directive[0].length))

  const signalText = [item?.title, request].filter(Boolean).join(' ').normalize('NFKC').slice(0, 4000)
  const app = String(item?.app ?? '').trim().toLowerCase()
  const channel = String(item?.channel ?? '').trim().toLowerCase()
  if (!signalText) return result(null, 'unresolved', request)
  const scores = profiles.map(profile => {
    const strong = profile.strong.filter(pattern => pattern.test(signalText)).length
    const weak = new Set(profile.weak.flatMap(pattern =>
      Array.from(signalText.matchAll(pattern), match => match[0].toLowerCase()))).size
    const prior = profile.priors.apps.includes(app) || profile.priors.channels.includes(channel) ? 2 : 0
    return {
      department: profile.tag,
      score: (strong ? Math.min(strong + 2, 5) : 0) + Math.min(weak, 3) + prior,
      fallback: profile.fallback.some(pattern => pattern.test(request))
    }
  }).sort((a, b) => b.score - a.score)
  const [best, second] = scores
  const contenders = scores.filter(row => row.score >= 2 && best.score - row.score < 2)
    .map(({ department, score }) => ({ department, score }))
  if ((best.score >= 3 && best.score - second.score >= 2) ||
      (best.score === 2 && second.score === 0)) {
    return result(best.department, 'rules', request, contenders)
  }
  const defaults = scores.filter(row => row.fallback)
  if (best.score < 3 && defaults.length === 1) return result(defaults[0].department, 'rules', request, contenders)
  return result(null, 'unresolved', request, contenders)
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
  async function classifyBatch(items) {
    const outputs = items.map(classifyRules)
    if (!provider) return outputs

    const pending = new Map()
    outputs.forEach((entry, index) => {
      if (entry.department || !entry.text) return
      const task = record(items[index], entry)
      const file = cachePath(dataDir, provider.id, task)
      if (!pending.has(file)) pending.set(file, { file, task, indexes: [] })
      pending.get(file).indexes.push(index)
    })
    function assign(job, tag, source) {
      for (const index of job.indexes) {
        const { text, contenders } = outputs[index]
        outputs[index] = result(tag, source, text, contenders)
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
    async classify(item) {
      const [classification] = await classifyBatch([item])
      return classification
    }
  }
}
