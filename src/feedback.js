import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ignored = new Set(('the and for are was were with that this those these into from have has had ' +
  'please can could would should what where when which who why how about all any some each ' +
  'more most there then now not but just also help need want use using thing things ' +
  'task tasks check send draft write review update edit handle').split(' '))
const correctionFile = /^[a-f0-9]{64}\.json$/

function tokens(text) {
  const words = text.slice(0, 4000).normalize('NFKC').toLowerCase().match(/[\p{L}][\p{L}\p{N}]{2,}/gu) ?? []
  return [...new Set(words.filter(word => word.length <= 48 && !ignored.has(word)))].slice(0, 24)
}

export function createFeedback(dataDir, validDepartment) {
  const directory = join(dataDir, 'feedback')

  async function recordFeedback(text, correctedFunction) {
    if (typeof text !== 'string') throw new TypeError('Expected feedback task text')
    const department = String(correctedFunction).trim().toLowerCase()
    if (!validDepartment(department)) throw new Error('Unknown department: ' + correctedFunction)
    const terms = tokens(text)
    if (!terms.length) throw new Error('Feedback needs at least one meaningful term')
    const digest = createHash('sha256').update(text.trim().normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')).digest('hex')
    const target = join(directory, digest + '.json')
    const temporary = target + '.' + randomUUID() + '.tmp'
    const entry = { department, terms }
    await mkdir(directory, { recursive: true, mode: 0o700 })
    try {
      await writeFile(temporary, JSON.stringify(entry) + '\n', { mode: 0o600 })
      await rename(temporary, target)
    } finally {
      await rm(temporary, { force: true }).catch(() => {})
    }
    return entry
  }

  async function loadScores() {
    let files
    try {
      files = await readdir(directory)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      files = []
    }
    const counts = new Map()
    const corrections = files.filter(file => correctionFile.test(file))
    for (let start = 0; start < corrections.length; start += 32) {
      const entries = await Promise.all(corrections.slice(start, start + 32).map(async file => {
        try {
          return JSON.parse(await readFile(join(directory, file), 'utf8'))
        } catch (error) {
          if (error instanceof SyntaxError || error.code === 'ENOENT') return null
          throw error
        }
      }))
      for (const entry of entries) {
        if (!entry || !validDepartment(entry.department) || !Array.isArray(entry.terms)) continue
        for (const term of new Set(entry.terms)) {
          if (!counts.has(term)) counts.set(term, new Map())
          const row = counts.get(term)
          row.set(entry.department, (row.get(entry.department) ?? 0) + 1)
        }
      }
    }
    return text => {
      const scores = new Map()
      for (const term of tokens(text)) {
        const row = counts.get(term)
        if (!row) continue
        const total = [...row.values()].reduce((sum, count) => sum + count, 0)
        for (const [department, count] of row) {
          const weight = count / total * Math.min(1, count / 2)
          scores.set(department, (scores.get(department) ?? 0) + weight)
        }
      }
      return Object.fromEntries([...scores].map(([department, score]) =>
        [department, Math.min(3, Math.floor(score + 1e-9))]).filter(([, boost]) => boost > 0))
    }
  }

  return {
    recordFeedback,
    loadScores,
    async scoreFeedback(text) {
      if (typeof text !== 'string') throw new TypeError('Expected feedback task text')
      const score = await loadScores()
      return score(text)
    }
  }
}
