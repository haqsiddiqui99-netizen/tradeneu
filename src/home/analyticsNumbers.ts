import { HOUR_WINDOWS, type HourWindowId } from './homeInsights'
import { summarizeTrades, type HomeSummary } from './homeStats'
import type { TradePath } from './tradePaths'
import type { TradeRow } from './tradesPage'

/** Numbers behind the Analytics page. Pure functions, no DOM. */

/** Below this a group of trades can still change a lot. */
export const FAIR_GROUP = 20
/** Trades needed for a first answer. */
export const FIRST_ANSWER = 30

export const isWrongDates = (r: TradeRow) => r.exitSec < r.entrySec

const total = (list: number[]) => list.reduce((a, b) => a + b, 0)
export const average = (list: number[]): number | null => (list.length ? total(list) / list.length : null)

/* ── Does it work? ──────────────────────────────────────────────────────── */

export type Verdict = {
  kind: 'early' | 'works' | 'loses' | 'maybe' | 'notYet'
  /** Result for each $1 risked, or in money for each trade when the risk is not known. */
  mean: number
  low: number
  high: number
  perRisk: boolean
  count: number
  /** More trades like these before the low end clears zero; only for `maybe`. */
  more: number
}

/** Measured against the risk when most trades have a stop loss, otherwise in money. */
export function verdictOf(rows: TradeRow[]): Verdict {
  const risked = rows.filter((r) => r.risk)
  const perRisk = risked.length > 0 && risked.length >= rows.length * 0.8
  const values = perRisk ? risked.map((r) => r.pnl / r.risk!) : rows.map((r) => r.pnl)
  const n = values.length
  const mean = average(values) ?? 0
  const spread = n > 1 ? Math.sqrt(total(values.map((v) => (v - mean) ** 2)) / (n - 1)) : 0
  const margin = n ? (1.96 * spread) / Math.sqrt(n) : 0
  const low = mean - margin
  const high = mean + margin
  const kind = n < FIRST_ANSWER ? 'early' : low > 0 ? 'works' : high < 0 ? 'loses' : mean > 0 ? 'maybe' : 'notYet'
  const needed = mean > 0 ? ((1.96 * spread) / mean) ** 2 - n : 0
  return { kind, mean, low, high, perRisk, count: n, more: kind === 'maybe' ? Math.max(10, Math.ceil(needed / 10) * 10) : 0 }
}

/* ── Streaks and drops ──────────────────────────────────────────────────── */

/** Longest and average run of wins or of losses. */
export function streaks(rows: Pick<TradeRow, 'pnl'>[], won: boolean): { most: number; average: number | null } {
  const runs: number[] = []
  let run = 0
  for (const r of rows) {
    if (won ? r.pnl > 0 : r.pnl < 0) run += 1
    else if (run) {
      runs.push(run)
      run = 0
    }
  }
  if (run) runs.push(run)
  return { most: Math.max(0, ...runs), average: average(runs) }
}

export type Drop = {
  /** Position in the list of the trade that started it. */
  from: number
  /** Trades until a new best total, or until now when it is not back yet. */
  trades: number
  /** Deepest point, as money below the best total. */
  depth: number
  /** Best total before it. */
  top: number
  open: boolean
}

/** Every time the total fell below its best, oldest first. `curve` starts at 0, before the first trade. */
export function dropsOf(curve: number[]): Drop[] {
  const out: Drop[] = []
  let top = curve[0] ?? 0
  let now: Drop | null = null
  curve.forEach((v, i) => {
    // Adding cents leaves tiny rounding errors that are not a real drop.
    if (v >= top - 1e-6) {
      if (now) {
        now.trades = i - now.from
        now.open = false
        out.push(now)
        now = null
      }
      top = Math.max(top, v)
      return
    }
    now ??= { from: i - 1, trades: 0, depth: 0, top, open: true }
    now.depth = Math.max(now.depth, top - v)
    now.trades = i - now.from
  })
  if (now) out.push(now)
  return out
}

/* ── Groups: weekday, hour, market and so on ────────────────────────────── */

export type Clock = (sec: number) => { year: number; month: number; day: number; weekday: number; hour: number; minute: number }

/** Reads chart times in one time zone; an empty zone is the trader's own. */
export function clockFor(zone: string): Clock {
  const seen = new Map<number, ReturnType<Clock>>()
  const format = new Intl.DateTimeFormat('en-US', {
    ...(zone ? { timeZone: zone } : {}),
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  })
  return (sec) => {
    const hit = seen.get(sec)
    if (hit) return hit
    const got: Record<string, number> = {}
    for (const p of format.formatToParts(new Date(sec * 1000))) if (p.type !== 'literal') got[p.type] = Number(p.value)
    const parts = {
      year: got.year!,
      month: got.month! - 1,
      day: got.day!,
      weekday: new Date(Date.UTC(got.year!, got.month! - 1, got.day!)).getUTCDay(),
      hour: got.hour!,
      minute: got.minute!,
    }
    seen.set(sec, parts)
    return parts
  }
}

/** Part of the market day, always by UTC, as on the dashboard. */
export function marketHours(sec: number): HourWindowId {
  const hour = new Date(sec * 1000).getUTCHours()
  return HOUR_WINDOWS.find((w) => hour >= w.from && hour < w.to)!.id
}

export type GroupBy = 'weekday' | 'hour' | 'month' | 'market' | 'side' | 'tag' | 'hours' | 'by'

/** Values of a trade in one grouping. A trade with several tags counts under each of them. */
export function groupKeys(r: TradeRow, by: GroupBy, clock: Clock): string[] {
  const at = clock(r.entrySec)
  switch (by) {
    case 'weekday':
      return [String(at.weekday)]
    case 'hour':
      return [String(at.hour)]
    case 'month':
      return [`${at.year}-${String(at.month + 1).padStart(2, '0')}`]
    case 'market':
      return [r.symbol]
    case 'side':
      return [r.direction]
    case 'hours':
      return [marketHours(r.entrySec)]
    case 'by':
      return [r.raw.exitReason]
    case 'tag': {
      const tags = [...new Set((r.raw.journal?.tags ?? []).map((x) => x.trim()).filter(Boolean))]
      return tags.length ? tags : ['']
    }
  }
}

export type Group = { key: string; rows: TradeRow[]; sum: HomeSummary }

const WEEK = ['1', '2', '3', '4', '5', '6', '0']
const FIXED: Partial<Record<GroupBy, string[]>> = {
  weekday: WEEK,
  side: ['long', 'short'],
  hours: HOUR_WINDOWS.map((w) => w.id),
  by: ['take_profit', 'stop_loss', 'manual'],
}

export function groupTrades(rows: TradeRow[], by: GroupBy, clock: Clock): Group[] {
  const map = new Map<string, TradeRow[]>()
  for (const r of rows)
    for (const key of groupKeys(r, by, clock)) {
      const list = map.get(key)
      if (list) list.push(r)
      else map.set(key, [r])
    }
  const order = FIXED[by]
  const keys = [...map.keys()].sort((a, b) => {
    if (order) return order.indexOf(a) - order.indexOf(b)
    if (by === 'hour') return Number(a) - Number(b)
    // "No tag" goes last.
    if (!a || !b) return Number(!a) - Number(!b)
    return a < b ? -1 : a > b ? 1 : 0
  })
  return keys.map((key) => ({ key, rows: map.get(key)!, sum: summarizeTrades(map.get(key)!) }))
}

export type Measure = 'net' | 'average' | 'win'
export const measured = (g: Group, m: Measure) => (m === 'net' ? g.sum.net : m === 'average' ? g.sum.average : g.sum.winPct)

/** Best and weakest group, once two of them have enough trades to say something. */
export function bestAndWorst(groups: Group[], m: Measure): { best: Group; worst: Group } | null {
  const fair = groups.filter((g) => g.key && g.sum.count >= FAIR_GROUP).sort((a, b) => measured(b, m) - measured(a, m))
  return fair.length > 1 ? { best: fair[0]!, worst: fair[fair.length - 1]! } : null
}

/* ── Take profit and stop loss simulators ───────────────────────────────── */

export type Paths = ReadonlyMap<string, TradePath | null>
export type Change = { kind: 'goal' | 'stop'; at: number }

/**
 * The result of one trade with another exit. `goal` takes profit at `at` times
 * the risk; `stop` puts the stop loss at `at` of its real distance. Without the
 * price movement only a winner that went past the goal is known to change.
 */
export function changedPnl(r: TradeRow, path: TradePath | null | undefined, change: Change): number {
  if (!r.risk) return r.pnl
  if (change.kind === 'goal') {
    const best = path ? path.best : r.pnl / r.risk
    return best >= change.at ? change.at * r.risk : r.pnl
  }
  return path && path.heat >= change.at ? -change.at * r.risk : r.pnl
}

export type Scenario = { sum: HomeSummary; changed: number }

export function simulate(rows: TradeRow[], paths: Paths, change: Change | null): Scenario {
  let changed = 0
  const after = rows.map((r) => {
    const pnl = change ? changedPnl(r, paths.get(r.key), change) : r.pnl
    if (Math.abs(pnl - r.pnl) > 0.01) changed += 1
    return { pnl, risk: r.risk }
  })
  return { sum: summarizeTrades(after), changed }
}

/* ── How close winners came to the stop loss ────────────────────────────── */

/** Winners by how far price went towards the stop loss: up to a quarter, half, three quarters, more. */
export function winnerHeat(rows: TradeRow[], paths: Paths): { counts: [number, number, number, number]; total: number } {
  const counts: [number, number, number, number] = [0, 0, 0, 0]
  let n = 0
  for (const r of rows) {
    const path = paths.get(r.key)
    if (r.pnl <= 0 || !path) continue
    n += 1
    counts[path.heat < 0.25 ? 0 : path.heat < 0.5 ? 1 : path.heat < 0.75 ? 2 : 3] += 1
  }
  return { counts, total: n }
}
