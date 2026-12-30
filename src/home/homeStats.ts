import type { Bar } from '../types'
import type { StoredSession } from '../data/sessionStore'
import type { ReplayTradeJournal } from '../replay/replayPositions'
import { sessionDateRangeSec } from '../data/sessionDateRange'
import { primarySessionSymbol } from '../sessionTypes'

/**
 * Numbers behind the home board. Pure functions, no DOM.
 *
 * Trades are placed in time by when the trader took them, not by the historical
 * date on the replayed chart: "last 30 days" has to mean the trader's own last
 * 30 days, or a replay of 2024 never shows up in it.
 */

const DAY_MS = 86_400_000
const DAY_SEC = 86_400
const QUARTER_SEC = 900

export type HomeRange = '30' | '90' | 'all'

export type HomeTrade = {
  /** `sessionId:tradeNum`, the key the journal dialog takes. */
  key: string
  sessionId: string
  sessionName: string
  symbol: string
  direction: 'long' | 'short'
  /** Shared by the parts of a position that was closed in steps. */
  positionId: string
  /** Chart times, in seconds. */
  entrySec: number
  exitSec: number
  pnl: number
  /** Wall-clock ms the trade was taken. */
  takenAt: number
  /** Money at risk at entry; null when the trade had no stop. */
  risk: number | null
  hasStop: boolean
  reviewed: boolean
}

export type HomeSummary = {
  count: number
  wins: number
  losses: number
  net: number
  average: number
  /** 95% range for the true average. */
  low: number
  high: number
  grossWin: number
  grossLoss: number
  averageWin: number
  averageLoss: number
  profitFactor: number | null
  winPct: number
  /** Win rate at which these win and loss sizes net to zero. */
  breakEvenPct: number | null
  averageR: number | null
  /** Running total after each trade, starting at 0, with the drop from the peak so far (≤ 0). */
  curve: { total: number; drop: number }[]
  worstDrop: number
}

export type HomeProgress = {
  /** 0–100, or null when the session has no usable dates. */
  percent: number | null
  cursorSec: number | null
  finished: boolean
}

function hasReview(journal: ReplayTradeJournal | undefined): boolean {
  if (!journal) return false
  return Boolean(
    journal.notes?.trim() ||
      journal.summary?.trim() ||
      journal.reflectionWentWell?.length ||
      journal.reflectionToImprove?.length ||
      journal.voiceNotes?.length ||
      journal.blocks?.some((b) => b.text?.trim()),
  )
}

export function collectHomeTrades(sessions: StoredSession[]): HomeTrade[] {
  const out: HomeTrade[] = []
  for (const session of sessions) {
    const replay = session.replayState
    if (!replay) continue
    const symbol = primarySessionSymbol(session.assets) || session.assets
    for (const trade of replay.account.closedTrades) {
      if (!Number.isFinite(trade.pnl)) continue
      const move = Math.abs(trade.exitPrice - trade.entryPrice)
      const stop = trade.initialStopLoss
      // A first stop set on the winning side locks in profit and says nothing about risk.
      const guards = stop != null && (trade.direction === 'long' ? stop < trade.entryPrice : stop > trade.entryPrice)
      // Closed trades don't keep their contract size, so read money-per-point off the result.
      const risk =
        stop != null && guards && move > 0 && trade.pnl !== 0
          ? Math.abs(trade.entryPrice - stop) * (Math.abs(trade.pnl) / move)
          : 0
      out.push({
        key: `${session.id}:${trade.tradeNum}`,
        sessionId: session.id,
        sessionName: session.name,
        symbol,
        direction: trade.direction,
        positionId: trade.positionId,
        entrySec: trade.entryTime,
        exitSec: trade.exitTime,
        pnl: trade.pnl,
        // Trades from before the wall-clock field existed were taken no later than the last save.
        takenAt: trade.entryRealTime ?? replay.savedAt,
        risk: risk > 0 ? risk : null,
        hasStop: stop != null,
        reviewed: hasReview(trade.journal),
      })
    }
  }
  return out.sort((a, b) => a.takenAt - b.takenAt)
}

export function tradesInRange(trades: HomeTrade[], range: HomeRange, now = Date.now()): HomeTrade[] {
  if (range === 'all') return trades
  const from = now - Number(range) * DAY_MS
  return trades.filter((t) => t.takenAt >= from)
}

export function summarizeTrades(trades: Pick<HomeTrade, 'pnl' | 'risk'>[]): HomeSummary {
  const count = trades.length
  let net = 0
  let peak = 0
  let wins = 0
  let losses = 0
  let grossWin = 0
  let grossLoss = 0
  let worstDrop = 0
  let rSum = 0
  let rCount = 0
  const curve = [{ total: 0, drop: 0 }]
  for (const t of trades) {
    net += t.pnl
    peak = Math.max(peak, net)
    worstDrop = Math.min(worstDrop, net - peak)
    curve.push({ total: net, drop: net - peak })
    if (t.pnl > 0) {
      wins += 1
      grossWin += t.pnl
    } else if (t.pnl < 0) {
      losses += 1
      grossLoss -= t.pnl
    }
    if (t.risk) {
      rSum += t.pnl / t.risk
      rCount += 1
    }
  }
  const average = count ? net / count : 0
  const variance =
    count > 1 ? trades.reduce((sum, t) => sum + (t.pnl - average) ** 2, 0) / (count - 1) : 0
  const margin = count ? (1.96 * Math.sqrt(variance)) / Math.sqrt(count) : 0
  const averageWin = wins ? grossWin / wins : 0
  const averageLoss = losses ? grossLoss / losses : 0
  return {
    count,
    wins,
    losses,
    net,
    average,
    low: average - margin,
    high: average + margin,
    grossWin,
    grossLoss,
    averageWin,
    averageLoss,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    winPct: count ? (wins / count) * 100 : 0,
    breakEvenPct: wins && losses ? (averageLoss / (averageWin + averageLoss)) * 100 : null,
    averageR: rCount ? rSum / rCount : null,
    curve,
    worstDrop,
  }
}

export type HomeSymbolRow = { symbol: string; count: number; wins: number; net: number }

export function symbolRows(trades: HomeTrade[]): HomeSymbolRow[] {
  const map = new Map<string, HomeSymbolRow>()
  for (const t of trades) {
    const row = map.get(t.symbol) ?? { symbol: t.symbol, count: 0, wins: 0, net: 0 }
    row.count += 1
    row.net += t.pnl
    if (t.pnl > 0) row.wins += 1
    map.set(t.symbol, row)
  }
  return [...map.values()].sort((a, b) => b.net - a.net)
}

export type HomeMonthRow = { year: number; month: number; count: number; wins: number }

/** Months that have trades, oldest first, at most the latest six. */
export function monthRows(trades: HomeTrade[]): HomeMonthRow[] {
  const map = new Map<string, HomeMonthRow>()
  for (const t of trades) {
    const d = new Date(t.takenAt)
    const key = `${d.getFullYear()}-${d.getMonth()}`
    const row = map.get(key) ?? { year: d.getFullYear(), month: d.getMonth(), count: 0, wins: 0 }
    row.count += 1
    if (t.pnl > 0) row.wins += 1
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => a.year - b.year || a.month - b.month).slice(-6)
}

/** Worst losses the trader has not written anything about yet. */
export function lossesToReview(trades: HomeTrade[], limit = 4): HomeTrade[] {
  return trades
    .filter((t) => t.pnl < 0 && !t.reviewed)
    .sort((a, b) => a.pnl - b.pnl)
    .slice(0, limit)
}

export type HomeSessionResult = { id: string; name: string; summary: HomeSummary }

export function resultsBySession(trades: HomeTrade[]): HomeSessionResult[] {
  const map = new Map<string, HomeTrade[]>()
  for (const t of trades) map.set(t.sessionId, [...(map.get(t.sessionId) ?? []), t])
  return [...map.entries()]
    .map(([id, rows]) => ({ id, name: rows[0]!.sessionName, summary: summarizeTrades(rows) }))
    .sort((a, b) => b.summary.average - a.summary.average)
}

/** More trades needed before the likely range clears zero, if results hold. */
export function tradesUntilClear(s: HomeSummary): number {
  if (s.average <= 0 || s.low > 0) return 0
  const ratio = (s.high - s.average) / s.average
  return Math.max(10, Math.ceil((s.count * ratio * ratio - s.count) / 10) * 10)
}

export function sessionProgress(session: StoredSession): HomeProgress {
  const { startSec, endSec } = sessionDateRangeSec(session.startDate, session.endDate)
  const replay = session.replayState
  const lastTrade = replay?.account.closedTrades.reduce((m, t) => Math.max(m, t.exitTime), 0) ?? 0
  const raw = replay?.replayCursorEndSec ?? (lastTrade > 0 ? lastTrade : null)
  const challengeOver = session.propResult != null && session.propResult.status !== 'active'
  if (startSec == null || endSec == null || endSec <= startSec) {
    return { percent: null, cursorSec: raw, finished: challengeOver }
  }
  const cursorSec = Math.min(endSec, Math.max(startSec, raw ?? startSec))
  const share = (cursorSec - startSec) / (endSec - startSec)
  // A range that ends on a weekend has no bars left after Friday's close.
  const d = new Date(cursorSec * 1000)
  const weekendTail = endSec - cursorSec <= 2.5 * DAY_SEC && d.getUTCDay() === 5 && d.getUTCHours() >= 20
  const finished = challengeOver || (raw != null && (share >= 0.995 || weekendTail))
  return {
    percent: finished && !challengeOver ? 100 : Math.min(99, Math.floor(share * 100)),
    cursorSec,
    finished,
  }
}

/**
 * Quarter-hour candles up to the replay position. The last one is built from the
 * minutes already played, so its close is the price the chart shows, never a later one.
 * `null` when the newest minutes are missing and that price is not known.
 */
export function previewBars(quarters: Bar[], minutes: Bar[], cursorSec: number): Bar[] | null {
  const out = quarters.filter((b) => b.time + QUARTER_SEC <= cursorSec)
  const last = out[out.length - 1]
  const doneSec = last ? last.time + QUARTER_SEC : 0
  const played = minutes.filter((b) => b.time + 60 <= cursorSec)
  const newest = played[played.length - 1]
  if (!newest || newest.time + 60 < doneSec - QUARTER_SEC) return null
  for (const m of played) {
    if (m.time < doneSec) continue
    const time = Math.floor(m.time / QUARTER_SEC) * QUARTER_SEC
    const open = out[out.length - 1]
    if (open && open.time === time) {
      open.high = Math.max(open.high, m.high)
      open.low = Math.min(open.low, m.low)
      open.close = m.close
    } else {
      out.push({ ...m, time: time as Bar['time'] })
    }
  }
  return out
}

/** Hours the market was open between two times, leaving out Friday 21:00 to Sunday 22:00 UTC. */
export function marketHoursBetween(fromSec: number, toSec: number): number {
  let hours = 0
  for (let at = fromSec; at < toSec; at += 3600) {
    const d = new Date(at * 1000)
    const day = d.getUTCDay()
    const hour = d.getUTCHours()
    const closed = day === 6 || (day === 5 && hour >= 21) || (day === 0 && hour < 22)
    if (!closed) hours += 1
  }
  return hours
}
