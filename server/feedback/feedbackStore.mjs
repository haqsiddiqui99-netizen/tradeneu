import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

const FEEDBACK_DIR = 'feedback'
const FEEDBACK_FILE = 'feedback.json'
const MAX_ENTRIES = 5000

export const FEEDBACK_CATEGORIES = new Set(['idea', 'bug', 'praise', 'other', 'support', 'sales'])
export const FEEDBACK_STATUSES = new Set(['new', 'reviewed', 'resolved'])
export const FEEDBACK_MAX_MESSAGE = 2000
export const FEEDBACK_MIN_MESSAGE = 5

function filePath(dataDir) {
  return path.join(dataDir, FEEDBACK_DIR, FEEDBACK_FILE)
}

function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `fb-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function readAll(dataDir) {
  try {
    const fp = filePath(dataDir)
    if (!fs.existsSync(fp)) return []
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    console.warn('[feedback] read failed:', e?.message || e)
    return []
  }
}

function writeAll(dataDir, rows) {
  const fp = filePath(dataDir)
  fs.mkdirSync(path.dirname(fp), { recursive: true })
  const tmp = `${fp}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(rows), 'utf8')
  fs.renameSync(tmp, fp)
}

/**
 * @param {string} dataDir
 * @param {{
 *   category: string, rating: number | null, message: string, email: string, name: string,
 *   kind: 'user' | 'guest' | 'anonymous', page: string, userAgent: string, country: string, ip: string,
 * }} input
 */
export function appendFeedback(dataDir, input) {
  const entry = {
    id: newId(),
    ts: Date.now(),
    category: FEEDBACK_CATEGORIES.has(input.category) ? input.category : 'other',
    rating: input.rating,
    message: input.message,
    email: input.email,
    name: input.name,
    kind: input.kind,
    page: input.page,
    userAgent: input.userAgent,
    country: input.country,
    ip: input.ip,
    status: 'new',
  }
  try {
    const rows = readAll(dataDir)
    rows.push(entry)
    writeAll(dataDir, rows.length > MAX_ENTRIES ? rows.slice(rows.length - MAX_ENTRIES) : rows)
    return { ok: true, entry }
  } catch (e) {
    console.warn('[feedback] persist failed:', e?.message || e)
    return { ok: false, error: 'persist_failed' }
  }
}

/** Newest first. */
export function listFeedback(dataDir, { status } = {}) {
  const rows = readAll(dataDir)
  const filtered = status && FEEDBACK_STATUSES.has(status) ? rows.filter((r) => r.status === status) : rows
  return filtered.sort((a, b) => (b.ts || 0) - (a.ts || 0))
}

export function feedbackCounts(dataDir) {
  const counts = { total: 0, new: 0, reviewed: 0, resolved: 0 }
  for (const r of readAll(dataDir)) {
    counts.total += 1
    if (r.status in counts) counts[r.status] += 1
  }
  return counts
}

export function setFeedbackStatus(dataDir, id, status) {
  if (!FEEDBACK_STATUSES.has(status)) return { ok: false, error: 'invalid_status' }
  try {
    const rows = readAll(dataDir)
    const row = rows.find((r) => r.id === id)
    if (!row) return { ok: false, error: 'not_found' }
    row.status = status
    row.statusAt = Date.now()
    writeAll(dataDir, rows)
    return { ok: true, entry: row }
  } catch (e) {
    console.warn('[feedback] status update failed:', e?.message || e)
    return { ok: false, error: 'persist_failed' }
  }
}
