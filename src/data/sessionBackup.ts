import { addCustomStrategies, deleteCustomStrategy, listCustomStrategies } from '../strategy/strategyStore'
import { addSessions, isValidPayload, listSessions, LS_LAST_BACKUP, type StoredSession } from './sessionStore'

/**
 * Backup of the sessions kept in this browser: a file the trader downloads and can bring
 * back later, here or in another browser. Trades, notes and pictures are part of a session.
 */

const KIND = 'tradeneu-backup'
const VERSION = 1

type BackupFile = { kind: typeof KIND; version: number; madeAt: number; sessions: unknown[]; strategies: unknown[] }

export type RestoreResult =
  | { ok: true; added: number; already: number; noRoom: number; unreadable: number; strategies: number }
  | { ok: false; reason: 'notBackup' | 'full' }

/** When this browser last saved a backup, or null. */
export function lastBackupAt(): number | null {
  try {
    const n = Number(localStorage.getItem(LS_LAST_BACKUP))
    return n > 0 ? n : null
  } catch {
    return null
  }
}

/** Saves the file and returns how many sessions are in it. */
export function downloadBackup(): number {
  const now = new Date()
  const file: BackupFile = {
    kind: KIND,
    version: VERSION,
    madeAt: now.getTime(),
    sessions: listSessions(),
    strategies: listCustomStrategies(),
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `tradeneu-backup-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.json`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  try {
    localStorage.setItem(LS_LAST_BACKUP, String(now.getTime()))
  } catch {
    /* the file is what matters */
  }
  return file.sessions.length
}

const ID = /^[\w-]{1,80}$/
const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const isMaybeNumber = (v: unknown) => v == null || isNumber(v)
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Pages print these values as they are, so a file made by hand must not put other things there. */
function isTrade(v: unknown): boolean {
  return (
    isObject(v) &&
    ['tradeNum', 'qty', 'entryPrice', 'exitPrice', 'entryTime', 'exitTime', 'pnl'].every((k) => isNumber(v[k])) &&
    ['entryRealTime', 'initialStopLoss', 'maxTakeProfit', 'maxRiskReward'].every((k) => isMaybeNumber(v[k])) &&
    ID.test(String(v.positionId)) &&
    (v.direction === 'long' || v.direction === 'short') &&
    ['stop_loss', 'take_profit', 'manual'].includes(String(v.exitReason)) &&
    (v.entryKind === undefined || ['market', 'limit', 'stop'].includes(String(v.entryKind)))
  )
}

function isOpen(v: unknown): boolean {
  return (
    isObject(v) &&
    ID.test(String(v.id)) &&
    (v.direction === 'long' || v.direction === 'short') &&
    ['qty', 'entryPrice', 'triggerPrice', 'takeProfit', 'stopLoss'].every((k) => isMaybeNumber(v[k]))
  )
}

function isSession(v: unknown): v is StoredSession {
  if (!isObject(v) || !ID.test(String(v.id)) || !isValidPayload(v as Partial<StoredSession>)) return false
  if (!isNumber(v.createdAt) || !isNumber(v.updatedAt) || !isMaybeNumber(v.lastOpenedAt)) return false
  if (v.lastBacktest !== undefined) {
    const test = v.lastBacktest
    if (!isObject(test) || !['netPnl', 'totalTrades', 'winRate', 'ranAt'].every((k) => isNumber(test[k]))) return false
  }
  if (v.replayState === undefined) return true
  const account = isObject(v.replayState) ? v.replayState.account : null
  if (!isObject(account) || !isNumber(account.cash) || !isNumber(account.realizedPnL)) return false
  const { closedTrades, positions, pendingOrders = [] } = account
  return (
    Array.isArray(closedTrades) &&
    closedTrades.every(isTrade) &&
    Array.isArray(positions) &&
    positions.every(isOpen) &&
    Array.isArray(pendingOrders) &&
    pendingOrders.every(isOpen)
  )
}

/**
 * Adds what the file has and this browser does not. Nothing here is changed or deleted. The
 * newest sessions go first when the plan has room for only some of them.
 */
export function restoreBackup(text: string, sessionLimit: number): RestoreResult {
  let file: Partial<BackupFile> | null = null
  try {
    const parsed: unknown = JSON.parse(text)
    if (isObject(parsed)) file = parsed as Partial<BackupFile>
  } catch {
    /* not JSON */
  }
  if (file?.kind !== KIND || !Array.isArray(file.sessions)) return { ok: false, reason: 'notBackup' }
  const valid = file.sessions.filter(isSession)
  if (file.sessions.length && !valid.length) return { ok: false, reason: 'notBackup' }

  const have = new Set(listSessions().map((s) => s.id))
  const room = Math.max(0, sessionLimit - have.size)
  const seen = new Set(have)
  const missing = valid
    .filter((s) => !seen.has(s.id) && seen.add(s.id))
    .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt) - (a.lastOpenedAt ?? a.updatedAt))
  const fits = missing.slice(0, room)

  const strategies = addCustomStrategies(Array.isArray(file.strategies) ? file.strategies : [])
  if (!strategies) return { ok: false, reason: 'full' }
  if (fits.length && !addSessions(fits)) {
    strategies.forEach(deleteCustomStrategy)
    return { ok: false, reason: 'full' }
  }
  return {
    ok: true,
    added: fits.length,
    already: valid.filter((s) => have.has(s.id)).length,
    noRoom: missing.length - fits.length,
    unreadable: file.sessions.length - valid.length,
    strategies: strategies.length,
  }
}
