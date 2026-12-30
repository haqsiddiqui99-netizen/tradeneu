import type { StrategyDefinition } from '../backtest/BacktestTypes'
import type { StoredSession } from '../data/sessionStore'
import { sessionDateRangeSec } from '../data/sessionDateRange'
import { collectHomeTrades, sessionProgress, summarizeTrades, type HomeSummary } from '../home/homeStats'
import { parseSessionAssetList } from '../sessionTypes'

/** What each strategy did in the trader's own replays. Pure functions, no DOM. */

export const GOALS = [30, 100, 200] as const

export type StrategyVerdict = 'none' | 'few' | 'works' | 'losing' | 'early'

export type StrategyRow = {
  strategy: StrategyDefinition
  /** Sessions made for this strategy, newest activity first. */
  sessions: { session: StoredSession; count: number; net: number }[]
  summary: HomeSummary
  verdict: StrategyVerdict
  /** Next number of trades to reach; the last one once it is passed. */
  goal: number
  /** Trades still needed for the goal. */
  left: number
  /** Latest session with bars left to replay. */
  open: StoredSession | null
}

/** One entry per decision: a position closed in parts counts once. */
function positionResults(sessions: StoredSession[]): { sessionId: string; pnl: number; risk: number | null }[] {
  const map = new Map<string, { sessionId: string; pnl: number; risk: number | null }>()
  for (const t of collectHomeTrades(sessions)) {
    const id = `${t.sessionId}|${t.positionId}`
    const hit = map.get(id)
    if (!hit) {
      map.set(id, { sessionId: t.sessionId, pnl: t.pnl, risk: t.risk })
      continue
    }
    hit.pnl += t.pnl
    hit.risk = hit.risk != null && t.risk != null ? hit.risk + t.risk : null
  }
  return [...map.values()]
}

export function verdictOf(s: HomeSummary): StrategyVerdict {
  if (!s.count) return 'none'
  if (s.count < GOALS[0]) return 'few'
  return s.low > 0 ? 'works' : s.high < 0 ? 'losing' : 'early'
}

/**
 * The trader's own strategies, plus ready-made ones they have tested.
 * Only `strategyId` counts, the choice made in the session form: `lastStrategyId`
 * also moves when another strategy is only put on the chart.
 */
export function strategyRows(
  own: StrategyDefinition[],
  builtIn: StrategyDefinition[],
  sessions: StoredSession[],
): StrategyRow[] {
  const used = new Set(sessions.map((s) => s.strategyId).filter(Boolean))
  return [...own, ...builtIn.filter((s) => used.has(s.id))].map((strategy) => {
    const mine = sessions.filter((s) => s.strategyId === strategy.id)
    const results = positionResults(mine)
    const summary = summarizeTrades(results)
    const goal = GOALS.find((g) => summary.count < g) ?? GOALS[GOALS.length - 1]!
    return {
      strategy,
      sessions: mine.map((session) => {
        const rows = results.filter((r) => r.sessionId === session.id)
        return { session, count: rows.length, net: rows.reduce((sum, r) => sum + r.pnl, 0) }
      }),
      summary,
      verdict: verdictOf(summary),
      goal,
      left: Math.max(0, goal - summary.count),
      open: mine.find((s) => !sessionProgress(s).finished) ?? null,
    }
  })
}

export type StrategySort = 'best' | 'most' | 'near'

export function sortRows(rows: StrategyRow[], by: StrategySort): StrategyRow[] {
  const average = (r: StrategyRow) => (r.summary.count ? r.summary.average : -Infinity)
  const left = (r: StrategyRow) => r.left || Infinity
  const desc = (a: number, b: number) => (a === b ? 0 : b > a ? 1 : -1)
  return [...rows].sort((a, b) =>
    by === 'best'
      ? desc(average(a), average(b))
      : by === 'most'
        ? b.summary.count - a.summary.count
        : desc(left(b), left(a)),
  )
}

/** The strategy to test next: the closest to its goal, leaving out clear losers. */
export function nextToTest(rows: StrategyRow[]): StrategyRow | null {
  const useful = rows.filter((r) => r.left > 0 && r.verdict !== 'losing')
  const started = sortRows(useful.filter((r) => r.summary.count), 'near')
  return started[0] ?? useful[0] ?? null
}

/** Closed positions in sessions with no strategy, or one that was deleted. */
export function unlinkedTrades(sessions: StoredSession[], strategyIds: Set<string>): number {
  return positionResults(sessions.filter((s) => !s.strategyId || !strategyIds.has(s.strategyId))).length
}

const DAY_MS = 86_400_000

/** Date spans already replayed on a market, in ms. */
export function usedSpans(sessions: StoredSession[], symbol: string): [number, number][] {
  return sessions.flatMap((s): [number, number][] => {
    if (!parseSessionAssetList(s.assets).includes(symbol)) return []
    const { startSec, endSec } = sessionDateRangeSec(s.startDate, s.endDate)
    return startSec != null && endSec != null ? [[startSec * 1000, endSec * 1000]] : []
  })
}

/**
 * Four trading weeks, Monday to Friday, inside `[minMs, maxMs]` that touch none of
 * the spans already replayed. `null` when there are none left.
 */
export function unusedWindow(
  minMs: number,
  maxMs: number,
  used: [number, number][],
  random = Math.random,
): { start: Date; end: Date } | null {
  const free: { start: Date; end: Date }[] = []
  const at = new Date(minMs)
  at.setHours(0, 0, 0, 0)
  if (at.getTime() < minMs) at.setDate(at.getDate() + 1)
  while (at.getDay() !== 1) at.setDate(at.getDate() + 1)
  for (; at.getTime() + 26 * DAY_MS <= maxMs; at.setDate(at.getDate() + 7)) {
    const start = new Date(at)
    const end = new Date(at)
    end.setDate(end.getDate() + 25)
    end.setHours(23, 59, 0, 0)
    if (used.every(([from, to]) => end.getTime() < from || start.getTime() > to)) free.push({ start, end })
  }
  return free[Math.floor(random() * free.length)] ?? null
}
