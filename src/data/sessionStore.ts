import type { ChartIndicatorId } from '../chart/chartIndicatorCatalog'
import type { SessionCreatedPayload } from '../sessionTypes'
import type { ReplayAccountPersisted } from '../replay/replayPositions'
import type { PropChallengeState } from '../prop/propTypes'
import { postTelemetryEvent } from '../telemetry/telemetryApi'

const LS_SESSIONS = 'suplexity-sessions-v1'
const LS_DELETED_SESSIONS = 'suplexity-deleted-sessions-v1'
const LS_LAST_SESSION_ID = 'suplexity-last-session-id'
const LS_SESSION_OWNER = 'suplexity-sessions-owner-v1'
/** The owner's account id, which stays the same when the account gets a new email. */
const LS_SESSION_OWNER_ID = 'suplexity-sessions-owner-id-v1'

/** Recycle bin retention. Whichever limit is hit first wins. */
const DELETED_RETENTION_DAYS = 30
const DELETED_MAX_ENTRIES = 50
/** When the owner last downloaded a backup of these sessions (sessionBackup.ts). */
export const LS_LAST_BACKUP = 'suplexity-last-backup-at'
/** Legacy single-draft key — migrated once into the session list. */
const LS_LEGACY_DRAFT = 'suplexity-last-session-draft'

export type StoredSession = SessionCreatedPayload & {
  id: string
  createdAt: number
  updatedAt: number
  lastOpenedAt?: number
  lastStrategyId?: string
  lastBacktest?: SessionBacktestSnapshot
  replayState?: SessionReplaySnapshot
  propResult?: PropChallengeState
  activeChartIndicators?: ChartIndicatorId[]
}

export type SessionReplaySnapshot = {
  account: ReplayAccountPersisted
  replayBarIndex?: number
  /** Unix seconds the replay has played up to; preferred over the index, which depends on the bars loaded. */
  replayCursorEndSec?: number
  savedAt: number
}

export type DeletedSession = StoredSession & {
  deletedAt: number
}

export type SessionBacktestSnapshot = {
  netPnl: number
  totalTrades: number
  winRate: number
  strategyId: string
  ranAt: number
}

export function isValidPayload(p: Partial<SessionCreatedPayload>): p is SessionCreatedPayload {
  return (
    typeof p.name === 'string' &&
    typeof p.balance === 'string' &&
    typeof p.assets === 'string' &&
    (p.sessionType === 'backtest' || p.sessionType === 'prop')
  )
}

function readRawSessions(): StoredSession[] {
  try {
    const raw = localStorage.getItem(LS_SESSIONS)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((row): row is StoredSession => {
      if (!row || typeof row !== 'object') return false
      const s = row as Partial<StoredSession>
      return (
        typeof s.id === 'string' &&
        typeof s.createdAt === 'number' &&
        typeof s.updatedAt === 'number' &&
        isValidPayload(s)
      )
    })
  } catch {
    return []
  }
}

/** False when the browser refused to keep them (full, or private mode). */
function writeRawSessions(sessions: StoredSession[]): boolean {
  try {
    localStorage.setItem(LS_SESSIONS, JSON.stringify(sessions))
    return true
  } catch {
    return false
  }
}

function newSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function migrateLegacyDraftIfNeeded(sessions: StoredSession[]): StoredSession[] {
  if (sessions.length > 0) return sessions
  try {
    const raw = localStorage.getItem(LS_LEGACY_DRAFT)
    if (!raw) return sessions
    const o: unknown = JSON.parse(raw)
    if (!o || typeof o !== 'object' || !isValidPayload(o as SessionCreatedPayload)) return sessions
    const now = Date.now()
    const migrated: StoredSession = {
      ...(o as SessionCreatedPayload),
      id: newSessionId(),
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
    }
    writeRawSessions([migrated])
    localStorage.removeItem(LS_LEGACY_DRAFT)
    return [migrated]
  } catch {
    return sessions
  }
}

function sortSessions(sessions: StoredSession[]): StoredSession[] {
  return [...sessions].sort((a, b) => {
    const ao = a.lastOpenedAt ?? a.updatedAt
    const bo = b.lastOpenedAt ?? b.updatedAt
    return bo - ao
  })
}

/** All saved sessions, newest activity first. */
export function listSessions(): StoredSession[] {
  const migrated = migrateLegacyDraftIfNeeded(readRawSessions())
  return sortSessions(migrated)
}

export function getSession(id: string): StoredSession | null {
  return listSessions().find((s) => s.id === id) ?? null
}

export function createSession(payload: SessionCreatedPayload): StoredSession {
  const now = Date.now()
  const session: StoredSession = {
    ...payload,
    id: newSessionId(),
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    lastStrategyId: payload.strategyId || undefined,
  }
  const next = sortSessions([session, ...readRawSessions()])
  writeRawSessions(next)
  void postTelemetryEvent('session_created', {
    sessionId: session.id,
    sessionType: session.sessionType,
    name: session.name,
    assets: session.assets,
  })
  return session
}

export function updateSession(
  id: string,
  patch: Partial<SessionCreatedPayload> & {
    lastOpenedAt?: number
    lastStrategyId?: string
    lastBacktest?: SessionBacktestSnapshot
    replayState?: SessionReplaySnapshot
    propResult?: PropChallengeState
    activeChartIndicators?: ChartIndicatorId[]
  },
): StoredSession | null {
  const sessions = readRawSessions()
  const idx = sessions.findIndex((s) => s.id === id)
  if (idx < 0) return null
  const prev = sessions[idx]!
  const updated: StoredSession = {
    ...prev,
    ...patch,
    id: prev.id,
    createdAt: prev.createdAt,
    updatedAt: Date.now(),
  }
  sessions[idx] = updated
  writeRawSessions(sessions)
  return updated
}

export function touchSessionOpened(id: string): void {
  updateSession(id, { lastOpenedAt: Date.now() })
}

export function updateSessionBacktest(
  id: string,
  snapshot: SessionBacktestSnapshot,
): StoredSession | null {
  return updateSession(id, { lastBacktest: snapshot })
}

export function updateSessionReplay(
  id: string,
  snapshot: SessionReplaySnapshot,
): StoredSession | null {
  return updateSession(id, { replayState: snapshot })
}

export function updateSessionProp(
  id: string,
  propResult: PropChallengeState,
): StoredSession | null {
  return updateSession(id, { propResult })
}

export function updateSessionChartIndicators(
  id: string,
  activeChartIndicators: ChartIndicatorId[],
): StoredSession | null {
  return updateSession(id, { activeChartIndicators })
}

function readRawDeleted(): DeletedSession[] {
  try {
    const raw = localStorage.getItem(LS_DELETED_SESSIONS)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((row): row is DeletedSession => {
      if (!row || typeof row !== 'object') return false
      const s = row as Partial<DeletedSession>
      return typeof s.id === 'string' && typeof s.deletedAt === 'number' && isValidPayload(s)
    })
  } catch {
    return []
  }
}

/**
 * Applies retention on every read so an untouched bin still ages out, rather
 * than only pruning when something new is deleted.
 */
function pruneDeleted(rows: DeletedSession[]): DeletedSession[] {
  const cutoff = Date.now() - DELETED_RETENTION_DAYS * 24 * 60 * 60 * 1000
  return [...rows]
    .filter((s) => s.deletedAt >= cutoff)
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, DELETED_MAX_ENTRIES)
}

function writeRawDeleted(rows: DeletedSession[]): void {
  try {
    localStorage.setItem(LS_DELETED_SESSIONS, JSON.stringify(pruneDeleted(rows)))
  } catch {
    /* quota / private mode */
  }
}

/** Sessions in the recycle bin, most recently deleted first. */
export function listDeletedSessions(): DeletedSession[] {
  const pruned = pruneDeleted(readRawDeleted())
  writeRawDeleted(pruned)
  return pruned
}

/** How long a deleted session stays restorable. */
export function deletedSessionRetentionDays(): number {
  return DELETED_RETENTION_DAYS
}

/**
 * Moves a session to the recycle bin. Restorable from Profile Settings for
 * {@link DELETED_RETENTION_DAYS} days; use purgeDeletedSession to drop it for good.
 */
export function deleteSession(id: string): boolean {
  const sessions = readRawSessions()
  const victim = sessions.find((s) => s.id === id)
  if (!victim) return false
  writeRawSessions(sessions.filter((s) => s.id !== id))
  writeRawDeleted([{ ...victim, deletedAt: Date.now() }, ...readRawDeleted().filter((s) => s.id !== id)])
  if (getLastSessionId() === id) setLastSessionId(null)
  // Opening a session rewrites the legacy draft; left in place, an emptied list would migrate it back.
  try {
    localStorage.removeItem(LS_LEGACY_DRAFT)
  } catch {
    /* noop */
  }
  return true
}

/** Moves a session back out of the recycle bin. */
export function restoreSession(id: string): StoredSession | null {
  const deleted = readRawDeleted()
  const row = deleted.find((s) => s.id === id)
  if (!row) return null
  writeRawDeleted(deleted.filter((s) => s.id !== id))
  const { deletedAt: _deletedAt, ...session } = row
  const restored: StoredSession = { ...session, updatedAt: Date.now() }
  writeRawSessions(sortSessions([restored, ...readRawSessions().filter((s) => s.id !== id)]))
  return restored
}

/** Adds sessions from a backup next to the ones here. False when the browser has no room; then nothing changes. */
export function addSessions(rows: StoredSession[]): boolean {
  if (!writeRawSessions(sortSessions([...rows, ...listSessions()]))) return false
  const ids = new Set(rows.map((s) => s.id))
  writeRawDeleted(readRawDeleted().filter((s) => !ids.has(s.id)))
  return true
}

/** Permanently removes one session from the recycle bin. */
export function purgeDeletedSession(id: string): boolean {
  const deleted = readRawDeleted()
  if (!deleted.some((s) => s.id === id)) return false
  writeRawDeleted(deleted.filter((s) => s.id !== id))
  return true
}

/** Permanently empties the recycle bin. */
export function purgeAllDeletedSessions(): number {
  const count = readRawDeleted().length
  writeRawDeleted([])
  return count
}

export function duplicateSession(id: string): StoredSession | null {
  const src = getSession(id)
  if (!src) return null
  const now = Date.now()
  const copy: StoredSession = {
    name: src.name.trim() ? `Copy of ${src.name.trim()}` : 'Copy of session',
    balance: src.balance,
    assets: src.assets,
    layout: src.layout,
    sessionType: src.sessionType,
    startDate: src.startDate,
    endDate: src.endDate,
    propRules: src.propRules,
    id: newSessionId(),
    createdAt: now,
    updatedAt: now,
  }
  const next = sortSessions([copy, ...readRawSessions()])
  writeRawSessions(next)
  return copy
}

export function sessionToPayload(session: StoredSession): SessionCreatedPayload {
  return {
    name: session.name,
    balance: session.balance,
    assets: session.assets,
    layout: session.layout,
    strategyId: session.lastStrategyId || session.strategyId,
    sessionType: session.sessionType,
    startDate: session.startDate,
    endDate: session.endDate,
    propRules: session.propRules,
  }
}

export function setLastSessionId(id: string | null): void {
  try {
    if (id) localStorage.setItem(LS_LAST_SESSION_ID, id)
    else localStorage.removeItem(LS_LAST_SESSION_ID)
  } catch {
    /* noop */
  }
}

export function getLastSessionId(): string | null {
  try {
    const v = localStorage.getItem(LS_LAST_SESSION_ID)
    return v && v.trim() ? v.trim() : null
  } catch {
    return null
  }
}

function normalizeOwnerEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function getSessionOwnerEmail(): string | null {
  try {
    const v = localStorage.getItem(LS_SESSION_OWNER)?.trim()
    return v ? normalizeOwnerEmail(v) : null
  } catch {
    return null
  }
}

/** Remove all saved chart sessions for the current browser profile. */
export function clearAllSessions(): void {
  writeRawSessions([])
  writeRawDeleted([])
  setLastSessionId(null)
  try {
    localStorage.removeItem(LS_LAST_BACKUP)
    localStorage.removeItem(LS_LEGACY_DRAFT)
  } catch {
    /* noop */
  }
}

/**
 * Bind local session storage to an account. Clears sessions when switching users
 * or when `reset` is true (new account registration). The same account id under a new
 * email is still the same user.
 */
export function assignSessionsToUser(email: string, opts?: { id?: string; reset?: boolean }): void {
  const normalized = normalizeOwnerEmail(email)
  if (!normalized) return
  const owner = getSessionOwnerEmail()
  let sameId = false
  try {
    sameId = !!opts?.id && localStorage.getItem(LS_SESSION_OWNER_ID) === opts.id
  } catch {
    /* noop */
  }
  if (opts?.reset || (owner && owner !== normalized && !sameId)) {
    clearAllSessions()
  }
  try {
    localStorage.setItem(LS_SESSION_OWNER, normalized)
    if (opts?.id) localStorage.setItem(LS_SESSION_OWNER_ID, opts.id)
    else localStorage.removeItem(LS_SESSION_OWNER_ID)
  } catch {
    /* noop */
  }
}

/** @deprecated Use session store; kept for one release of compatibility. */
export function saveSessionDraftCompat(payload: SessionCreatedPayload): void {
  try {
    localStorage.setItem(LS_LEGACY_DRAFT, JSON.stringify(payload))
  } catch {
    /* noop */
  }
}
