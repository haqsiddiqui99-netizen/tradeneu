import type { Bar } from '../types'
import { fetchMarketBarsSeries } from '../data/marketDataClient'
import type { TradeRow } from './tradesPage'

/** How far price went while a trade was open, counted in distances to its stop loss. */
export type TradePath = { heat: number; best: number }

const DAY = 86_400
/** Trades this close together share one request. */
const SPAN = 10 * DAY
const AT_ONCE = 3

/** Finished answers by trade; `null` when there is no price data for it. */
const known = new Map<string, TradePath | null>()

const idOf = (r: TradeRow) =>
  [r.symbol, r.direction, r.entrySec, r.exitSec, r.raw.entryPrice, r.raw.exitPrice, r.raw.initialStopLoss].join('|')

/** Without a stop loss on the losing side, or with wrong dates, there is nothing to measure. */
export function canMeasure(r: TradeRow): boolean {
  const stop = r.raw.initialStopLoss
  if (stop == null || r.exitSec < r.entrySec) return false
  return r.direction === 'long' ? stop < r.raw.entryPrice : stop > r.raw.entryPrice
}

/** Measures one trade from the candles it was open in. */
export function measurePath(r: TradeRow, bars: Pick<Bar, 'time' | 'high' | 'low'>[], barSec: number): TradePath | null {
  const open = bars.filter((b) => b.time < Math.max(r.exitSec, r.entrySec + 1) && b.time + barSec > r.entrySec)
  if (!open.length || !canMeasure(r)) return null
  const entry = r.raw.entryPrice
  const risk = Math.abs(entry - r.raw.initialStopLoss!)
  const long = r.direction === 'long'
  const low = Math.min(...open.map((b) => b.low))
  const high = Math.max(...open.map((b) => b.high))
  const end = ((r.raw.exitPrice - entry) * (long ? 1 : -1)) / risk
  // The price it closed at was certainly reached, even when a candle does not show it.
  return {
    heat: Math.max(0, -end, (long ? entry - low : high - entry) / risk),
    best: Math.max(0, end, (long ? high - entry : entry - low) / risk),
  }
}

function candleFor(spanSec: number): { interval: '1m' | '15m' | '1h' | '4h'; barSec: number } {
  if (spanSec <= 14 * DAY) return { interval: '1m', barSec: 60 }
  if (spanSec <= 45 * DAY) return { interval: '15m', barSec: 900 }
  if (spanSec <= 180 * DAY) return { interval: '1h', barSec: 3_600 }
  return { interval: '4h', barSec: 14_400 }
}

/** Splits trades into requests: one market, close together in time. */
export function batchTrades(rows: TradeRow[]): TradeRow[][] {
  const out: TradeRow[][] = []
  for (const symbol of new Set(rows.map((r) => r.symbol))) {
    let batch: TradeRow[] = []
    for (const r of rows.filter((x) => x.symbol === symbol).sort((a, b) => a.entrySec - b.entrySec)) {
      if (batch.length && Math.max(r.exitSec, ...batch.map((x) => x.exitSec)) - batch[0]!.entrySec > SPAN) {
        out.push(batch)
        batch = []
      }
      batch.push(r)
    }
    if (batch.length) out.push(batch)
  }
  return out
}

const running = new Map<string, Promise<void>>()

async function load(batch: TradeRow[]): Promise<void> {
  const from = Math.min(...batch.map((r) => r.entrySec))
  const to = Math.max(...batch.map((r) => r.exitSec))
  const { interval, barSec } = candleFor(to - from)
  const series = await fetchMarketBarsSeries(batch[0]!.symbol, undefined, {
    startSec: from - barSec,
    endSec: to + barSec,
    interval,
    minBars: 1,
    timeoutMs: 20_000,
  }).catch(() => null)
  for (const r of batch) known.set(idOf(r), series ? measurePath(r, series.bars, barSec) : null)
}

/** What is known now, by trade key. Trades still waiting for price data are left out. */
export function knownPaths(rows: TradeRow[]): Map<string, TradePath | null> {
  const out = new Map<string, TradePath | null>()
  for (const r of rows) {
    if (!canMeasure(r)) out.set(r.key, null)
    else if (known.has(idOf(r))) out.set(r.key, known.get(idOf(r))!)
  }
  return out
}

/** Gets the missing price movement, a few requests at a time. */
export async function loadPaths(rows: TradeRow[]): Promise<void> {
  const missing = rows.filter((r) => canMeasure(r) && !known.has(idOf(r)))
  const waiting = missing.flatMap((r) => running.get(idOf(r)) ?? [])
  const queue = batchTrades(missing.filter((r) => !running.has(idOf(r))))
  const worker = async () => {
    for (let batch = queue.shift(); batch; batch = queue.shift()) await load(batch)
  }
  const ids = queue.flat().map(idOf)
  const job = Promise.all(Array.from({ length: AT_ONCE }, worker)).then(() => ids.forEach((id) => running.delete(id)))
  for (const id of ids) running.set(id, job)
  await Promise.all([job, ...waiting])
}
