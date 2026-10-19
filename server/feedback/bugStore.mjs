import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

const FILE = 'bugs.json'
const MAX_ENTRIES = 2000

export const BUG_SEVERITIES = new Set(['urgent', 'high', 'medium', 'low'])
export const BUG_PLANS = new Set(['free', 'intermediate', 'pro'])
export const BUG_DEVICES = new Set([
  'Desktop - Apple iMac',
  'Desktop - Apple MacBook',
  'Desktop - Dell XPS',
  'Desktop - HP Envy',
  'Desktop - Microsoft Surface Studio',
  'Desktop - Lenovo ThinkCentre',
  'Desktop - Other',
  'Tablet - Apple iPad',
  'Tablet - Samsung Galaxy',
  'Tablet - Microsoft Surface Pro',
  'Tablet - Amazon Fire HD',
  'Tablet - Lenovo',
  'Tablet - Other',
  'Mobile - Apple iPhone',
  'Mobile - Samsung Galaxy',
  'Mobile - Google Pixel',
  'Mobile - OnePlus',
  'Mobile - Xiaomi Redmi Note',
  'Mobile - Other',
])
export const BUG_BROWSERS = new Set(['Brave', 'Chrome', 'Firefox', 'Edge', 'Safari', 'Arc', 'Opera', 'Other'])
export const BUG_FEATURES = new Set([
  'Backtesting',
  'Journal',
  'Analytics',
  'Strategy',
  'Indicators',
  'Markets',
  'Account / Billing',
  'Dashboard',
  'Other',
])
export const BUG_STATUSES = new Set(['new', 'reviewed', 'resolved'])

function filePath(dataDir) {
  return path.join(dataDir, 'feedback', FILE)
}

function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `bug-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function readAll(dataDir) {
  try {
    const fp = filePath(dataDir)
    if (!fs.existsSync(fp)) return []
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    console.warn('[bugs] read failed:', e?.message || e)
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

export function shotsDir(dataDir) {
  return path.join(dataDir, 'feedback', 'shots')
}

export function appendBug(dataDir, input) {
  const entry = {
    id: newId(),
    ts: Date.now(),
    status: 'new',
    title: input.title,
    description: input.description,
    severity: input.severity,
    device: input.device,
    browser: input.browser,
    features: input.features,
    steps: input.steps,
    expected: input.expected,
    recordingUrl: input.recordingUrl,
    plan: input.plan,
    email: input.email,
    shots: input.shots,
    page: input.page,
    userAgent: input.userAgent,
    country: input.country,
    ip: input.ip,
    kind: input.kind,
  }
  try {
    const rows = readAll(dataDir)
    rows.push(entry)
    writeAll(dataDir, rows.length > MAX_ENTRIES ? rows.slice(rows.length - MAX_ENTRIES) : rows)
    return { ok: true, entry }
  } catch (e) {
    console.warn('[bugs] persist failed:', e?.message || e)
    return { ok: false, error: 'persist_failed' }
  }
}

export function listBugs(dataDir) {
  return readAll(dataDir).sort((a, b) => (b.ts || 0) - (a.ts || 0))
}

export function findBug(dataDir, id) {
  return readAll(dataDir).find((row) => row.id === id) || null
}

export function setBugStatus(dataDir, id, status) {
  if (!BUG_STATUSES.has(status)) return { ok: false, error: 'invalid_status' }
  try {
    const rows = readAll(dataDir)
    const row = rows.find((r) => r.id === id)
    if (!row) return { ok: false, error: 'not_found' }
    row.status = status
    row.statusAt = Date.now()
    writeAll(dataDir, rows)
    return { ok: true, entry: row }
  } catch (e) {
    console.warn('[bugs] status update failed:', e?.message || e)
    return { ok: false, error: 'persist_failed' }
  }
}
