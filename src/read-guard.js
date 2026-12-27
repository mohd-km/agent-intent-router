import { closeSync, fstatSync, openSync, readSync } from 'node:fs'

/** Files larger than this must be read in line ranges, not dumped whole. */
export const MAX_UNBOUNDED_READ_BYTES = 60 * 1024

/**
 * Decide whether a read is allowed. Small files can be read whole. A large file
 * needs a bounded range so one read cannot flood the working context.
 */
export function checkReadSize(size, { startLine, endLine, limit = MAX_UNBOUNDED_READ_BYTES } = {}) {
  if (!Number.isFinite(size) || size < 0) throw new Error('size must be a non-negative number')
  const bounded = Number.isInteger(startLine) && Number.isInteger(endLine) && startLine >= 1 && endLine >= startLine
  if (size <= limit || bounded) return { allowed: true, bounded, kb: Math.round(size / 1024) }
  return {
    allowed: false,
    bounded: false,
    kb: Math.round(size / 1024),
    reason: `File is ${Math.round(size / 1024)} KB. Search for the lines you need, then read a startLine to endLine range.`
  }
}

/** Read a file through the guard. Returns the whole file when small, or only the requested lines. */
export function guardedRead(path, { startLine, endLine, limit = MAX_UNBOUNDED_READ_BYTES } = {}) {
  const fd = openSync(path, 'r')
  try {
    const { size } = fstatSync(fd)
    const verdict = checkReadSize(size, { startLine, endLine, limit })
    if (!verdict.allowed) return verdict
    const buffer = Buffer.alloc(size)
    readSync(fd, buffer, 0, size, 0)
    const text = buffer.toString('utf8')
    if (!verdict.bounded) return { ...verdict, text }
    const lines = text.split('\n').slice(startLine - 1, endLine)
    return { ...verdict, text: lines.join('\n'), lines: lines.length }
  } finally {
    closeSync(fd)
  }
}
