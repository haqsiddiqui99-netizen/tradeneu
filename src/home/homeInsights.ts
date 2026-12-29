import type { PropChallengeConfig } from '../prop/propTypes'
import type { HomeTrade } from './homeStats'

/**
 * The home board's deeper reads: challenge odds, costly habits, best hours.
 * Pure functions, no DOM.
 */

const DAY_SEC = 86_400

/** One decision to trade. A position closed in parts is saved as several trades. */
export type HomePosition = {
  /** Key of the part with the worst result, for opening its journal. */
  key: string
  sessionId: string
  symbol: string
  pnl: number
  /** Money at risk at entry; null when it is not known. */
  risk: number | null
  hasStop: boolean
  /** Chart times, in seconds. */
  entrySec: number
  exitSec: number
}

/** Merges partial closes, in the order the positions were opened on the chart. */
export function homePositions(trades: HomeTrade[]): HomePosition[] {
  const map = new Map<string, { p: HomePosition; worst: number }>()
  for (const t of trades) {
    const id = `${t.sessionId}|${t.positionId}`
    const hit = map.get(id)
    if (!hit) {
      const { key, sessionId, symbol, pnl, risk, hasStop, entrySec, exitSec } = t
      map.set(id, { p: { key, sessionId, symbol, pnl, risk, hasStop, entrySec, exitSec }, worst: pnl })
      continue
    }
    hit.p.pnl += t.pnl
    hit.p.risk = hit.p.risk != null && t.risk != null ? hit.p.risk + t.risk : null
    hit.p.exitSec = Math.max(hit.p.exitSec, t.exitSec)
    if (t.pnl < hit.worst) {
      hit.worst = t.pnl
      hit.p.key = t.key
    }
  }
  return [...map.values()].map((x) => x.p).sort((a, b) => a.entrySec - b.entrySec)
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b)
  const mid = v.length >> 1
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2
}

function bySession(positions: HomePosition[]): HomePosition[][] {
  const map = new Map<string, HomePosition[]>()
  for (const p of positions) map.set(p.sessionId, [...(map.get(p.sessionId) ?? []), p])
  return [...map.values()]
}

/* ── Challenge odds ─────────────────────────────────────────────────────── */

export const CHALLENGE_TRIES = 1_000
export const CHALLENGE_DAYS = 40
export const CHALLENGE_RISKS = [0.5, 1, 2] as const
const PATHS_KEPT = 44

export type ChallengeInput = {
  /** Each result as a multiple of the money risked. */
  results: number[]
  perDay: number
  /** Some trades had no known risk and were measured against the usual one. */
  assumedRisk: boolean
}

/** Results in units of risk, so they can be replayed at any risk per trade. */
export function challengeInput(positions: HomePosition[]): ChallengeInput {
  const results: number[] = []
  let assumedRisk = false
  let days = 0
  for (const list of bySession(positions)) {
    const risks = list.flatMap((p) => (p.risk ? [p.risk] : []))
    const losses = list.flatMap((p) => (p.pnl < 0 ? [-p.pnl] : []))
    // Sessions have different balances, so the usual risk is per session.
    const usual = risks.length ? median(risks) : losses.length ? median(losses) : null
    for (const p of list) {
      const unit = p.risk ?? usual
      if (p.pnl === 0) results.push(0)
      else if (unit) {
        results.push(p.pnl / unit)
        if (!p.risk) assumedRisk = true
      }
    }
    days += new Set(list.map((p) => Math.floor(p.entrySec / DAY_SEC))).size
  }
  return {
    results,
    perDay: Math.min(10, Math.max(1, Math.round(positions.length / Math.max(1, days)))),
    assumedRisk,
  }
}

type Outcome = 'pass' | 'drop' | 'day' | 'time'

export type ChallengeOdds = Record<Outcome, number> & {
  /** Account gain in % after each trade, for a sample of the tries. */
  paths: { outcome: Outcome; points: number[] }[]
}

function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Replays the trader's own results in random order against the rules, with the
 * same limits as a real challenge session: drawdown from the peak, daily loss
 * from the start of the day. Shares come back per 100 tries and add up to 100.
 * The draw is seeded, so the same trades always give the same answer.
 */
export function challengeOdds(input: ChallengeInput, riskPct: number, rules: PropChallengeConfig): ChallengeOdds {
  const rnd = seeded(11)
  const { results, perDay } = input
  const count: Record<Outcome, number> = { pass: 0, drop: 0, day: 0, time: 0 }
  const paths: ChallengeOdds['paths'] = []
  for (let i = 0; i < CHALLENGE_TRIES; i++) {
    let equity = 100
    let peak = 100
    let outcome: Outcome | null = null
    const points = [0]
    for (let day = 0; day < CHALLENGE_DAYS && !outcome; day++) {
      const dayStart = equity
      for (let n = 0; n < perDay && !outcome; n++) {
        equity += results[Math.floor(rnd() * results.length)]! * riskPct
        peak = Math.max(peak, equity)
        if (i < PATHS_KEPT) points.push(equity - 100)
        if (((peak - equity) / peak) * 100 >= rules.maxDrawdownPct) outcome = 'drop'
        else if (((dayStart - equity) / dayStart) * 100 >= rules.maxDailyLossPct) outcome = 'day'
        else if (equity - 100 >= rules.profitTargetPct) outcome = 'pass'
      }
    }
    count[outcome ?? 'time'] += 1
    if (i < PATHS_KEPT) paths.push({ outcome: outcome ?? 'time', points })
  }
  // Round to whole tries in 100; the largest remainders take what rounding lost.
  const keys: Outcome[] = ['pass', 'drop', 'day', 'time']
  const exact = keys.map((k) => (count[k] / CHALLENGE_TRIES) * 100)
  const whole = exact.map(Math.floor)
  let left = 100 - whole.reduce((a, b) => a + b, 0)
  for (const i of [0, 1, 2, 3].sort((a, b) => exact[b]! - whole[b]! - (exact[a]! - whole[a]!))) {
    if (left-- > 0) whole[i]! += 1
  }
  return { pass: whole[0]!, drop: whole[1]!, day: whole[2]!, time: whole[3]!, paths }
}

/* ── Costly habits ──────────────────────────────────────────────────────── */

export type HabitId = 'noStop' | 'fast' | 'big' | 'overrun'
export type HomeHabit = { id: HabitId; cost: number; items: { position: HomePosition; cost: number }[] }

const FAST_AFTER_LOSS_SEC = 15 * 60
const OVERRUN = 1.2
const BIG = 1.99
const MIN_FOR_USUAL_RISK = 5

/**
 * Habits that lost money, costliest first. Every position counts once, so the
 * costs can be added up. The first three are judged by how the trade was taken,
 * never by how it ended, and carry their full result. Losing more than planned
 * is only known afterwards, so it carries just the part beyond the plan.
 *
 * `all` gives the trades before the shown period, which decide what "after a
 * loss" and "usual risk" mean for the trades in it.
 */
export function costlyHabits(all: HomePosition[], shown: HomePosition[]): HomeHabit[] {
  const inPeriod = new Set(shown.map((p) => p.key))
  const habits = new Map<HabitId, HomeHabit>()
  const add = (id: HabitId, position: HomePosition, cost: number) => {
    const h = habits.get(id) ?? { id, cost: 0, items: [] }
    h.cost += cost
    h.items.push({ position, cost })
    habits.set(id, h)
  }
  for (const list of bySession(all)) {
    const risks = list.flatMap((p) => (p.risk ? [p.risk] : []))
    const usual = risks.length >= MIN_FOR_USUAL_RISK ? median(risks) : null
    for (const p of list) {
      if (!inPeriod.has(p.key)) continue
      const afterLoss = list.some(
        (q) => q !== p && q.pnl < 0 && q.exitSec <= p.entrySec && p.entrySec - q.exitSec <= FAST_AFTER_LOSS_SEC,
      )
      if (!p.hasStop) add('noStop', p, p.pnl)
      else if (afterLoss) add('fast', p, p.pnl)
      else if (usual && p.risk && p.risk >= usual * BIG) add('big', p, p.pnl)
      else if (p.risk && p.pnl < -p.risk * OVERRUN) add('overrun', p, p.pnl + p.risk)
    }
  }
  return [...habits.values()]
    .filter((h) => h.cost < 0)
    .map((h) => ({ ...h, items: h.items.sort((a, b) => a.cost - b.cost) }))
    .sort((a, b) => a.cost - b.cost)
}

/* ── Best and worst hours ───────────────────────────────────────────────── */

/** Same split as the Analytics page, by the hour on the chart in UTC. */
export const HOUR_WINDOWS = [
  { id: 'asia', from: 0, to: 8 },
  { id: 'london', from: 8, to: 13 },
  { id: 'newYork', from: 13, to: 21 },
  { id: 'late', from: 21, to: 24 },
] as const

export type HourWindowId = (typeof HOUR_WINDOWS)[number]['id']
type Cell = { count: number; net: number }
export type HourGrid = {
  /** Weekdays with a column, Monday first; the weekend only when it has trades. */
  days: number[]
  rows: { id: HourWindowId; from: number; to: number; total: Cell; cells: Cell[] }[]
}

export function hourGrid(trades: HomeTrade[]): HourGrid {
  const cell = (): Cell => ({ count: 0, net: 0 })
  const rows = HOUR_WINDOWS.map((w) => ({ ...w, total: cell(), week: Array.from({ length: 7 }, cell) }))
  const used = new Set<number>()
  for (const t of trades) {
    const d = new Date(t.entrySec * 1000)
    const hour = d.getUTCHours()
    const row = rows.find((r) => hour >= r.from && hour < r.to)
    if (!row) continue
    used.add(d.getUTCDay())
    for (const c of [row.total, row.week[d.getUTCDay()]!]) {
      c.count += 1
      c.net += t.pnl
    }
  }
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => (d >= 1 && d <= 5) || used.has(d))
  return {
    days,
    rows: rows
      .filter((r) => r.id !== 'late' || r.total.count)
      .map(({ week, ...r }) => ({ ...r, cells: days.map((d) => week[d]!) })),
  }
}

/** Best and worst part of the day by total result, once two have enough trades. */
export function bestAndWorstHours(grid: HourGrid, minTrades: number) {
  const rows = grid.rows.filter((r) => r.total.count >= minTrades).sort((a, b) => b.total.net - a.total.net)
  return rows.length < 2 ? null : { best: rows[0]!, worst: rows[rows.length - 1]! }
}
