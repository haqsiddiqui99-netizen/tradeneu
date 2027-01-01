import type { Bar } from '../types'
import { fetchMarketBarsSeries, BOOT_BARS_FETCH_TIMEOUT_MS, type MarketBarsSeries } from './marketDataClient'
import { readCachedBarRange, writeCachedBarRange } from './barsLocalCache'
import {
  generateBtcUsdDemoMinuteBars,
  generateGoldSpotMinuteBars,
  generateMockMinuteBars,
  generateOilDemoMinuteBars,
  generateSilverSpotMinuteBars,
  seedFromSymbol,
} from './mockBars'
import {
  filterBarsBySessionDates,
  minuteBarCountForRange,
  parseSessionDateToSec,
  sessionDateRangeSec,
  sessionFetchStartSec,
  SESSION_CHART_LOOKBACK_SEC,
  sessionChartLookbackBars,
  sessionChartLookbackSec,
  SESSION_FETCH_PRE_ROLL_SEC,
  sessionWindowHasBars,
} from './sessionDateRange'
import {
  sessionBootRange,
  sessionUsesWindowedLoad,
} from './sessionBarWindow'
const DEFAULT_BAR_COUNT = 1500
/** Cap client-side session bar payload so chart boot stays responsive. */
export const MAX_SESSION_CHART_BARS = 60_000

export type SessionBarsOpts = {
  startDate?: string
  endDate?: string
  /** Skip SQLite local chain on boot — remote/default providers only. */
  skipLocalBars?: boolean
  /** Boot: one remote fetch with short timeout — no lookback top-up or retries. */
  bootFast?: boolean
  /** Saved replay time: a long session loads the candles around it instead of its first days. */
  resumeSec?: number
}

function hasDatedSession(startDate?: string, endDate?: string): boolean {
  return Boolean(startDate?.trim() || endDate?.trim())
}

function emptySessionRangeSeries(): ResolvedSeries {
  return { bars: [], timeframe: '1m', dataSource: 'empty:session-range' }
}

function resolveFetchRange(startDate?: string, endDate?: string): { startSec?: number; endSec?: number } {
  const { startSec, endSec } = sessionDateRangeSec(startDate, endDate)
  const nowSec = Math.floor(Date.now() / 1000)
  const lookback = (sec: number) => Math.max(0, sec - SESSION_CHART_LOOKBACK_SEC)
  // Fetch session window plus 3h lookback for chart context; prior bar also backfilled server-side via sessionStartSec.
  if (startSec != null && endSec != null) return { startSec: lookback(startSec), endSec }
  if (startSec != null) {
    const capEnd = Math.min(nowSec, startSec + 90 * 86_400)
    return { startSec: lookback(startSec), endSec: capEnd }
  }
  if (endSec != null) return { startSec: Math.max(0, endSec - 5 * 86_400), endSec }
  return {}
}

function barsOverlapSessionWindow(bars: Bar[], sessionStartSec: number, sessionEndSec: number): boolean {
  if (!bars.length) return false
  const first = bars[0]!.time
  const last = bars[bars.length - 1]!.time
  return last >= sessionStartSec - 86_400 && first <= sessionEndSec + 86_400
}

/** Trim API bars to session window + pre-roll; cap count for chart boot. */
export function trimBarsForSessionChart(
  bars: Bar[],
  startDate?: string,
  endDate?: string,
  maxBars = MAX_SESSION_CHART_BARS,
): Bar[] {
  if (!bars.length) return bars
  const startSec = startDate?.trim() ? parseSessionDateToSec(startDate, 'start') : null
  const endSec = endDate?.trim() ? parseSessionDateToSec(endDate, 'end') : null
  let out = bars
  if (startSec != null && Number.isFinite(startSec)) {
    const lo = Math.max(0, startSec - SESSION_FETCH_PRE_ROLL_SEC)
    out = out.filter((b) => b.time >= lo)
  }
  if (endSec != null && Number.isFinite(endSec)) {
    const hi = endSec + 3600
    out = out.filter((b) => b.time <= hi)
  }
  if (out.length > maxBars) out = out.slice(0, maxBars)
  if (out.length >= 16) return out
  if (bars.length > maxBars) return bars.slice(0, maxBars)
  return bars
}

/** Client-side session filter with trim fallback (matches server trim when filter is strict). */
export function resolveChartBarsForSession(
  rawBars: Bar[],
  startDate?: string,
  endDate?: string,
  minBars = 8,
): Bar[] {
  if (!rawBars.length) return []
  const hasDates = Boolean(startDate?.trim() || endDate?.trim())
  if (!hasDates) return rawBars

  const filtered = filterBarsBySessionDates(rawBars, startDate, endDate, rawBars)
  if (filtered.length >= minBars) return filtered

  const trimmed = trimBarsForSessionChart(rawBars, startDate, endDate)
  if (trimmed.length >= minBars) return trimmed

  return filtered.length ? filtered : trimmed
}

function syntheticParams(
  startDate?: string,
  endDate?: string,
  defaultCount = DEFAULT_BAR_COUNT,
): { count: number; startSec?: number } {
  const { startSec, endSec } = sessionDateRangeSec(startDate, endDate)
  if (startSec != null && endSec != null && endSec > startSec) {
    return { count: minuteBarCountForRange(startSec, endSec) + 1, startSec: startSec - 60 }
  }
  return { count: defaultCount }
}

/** Gold session: bars + timeframe label for the chart chrome. */
export type ResolvedSeries = {
  bars: Bar[]
  timeframe: string
  /** Where bars came from (e.g. twelvedata:BTC/USD, upload:server-data, synthetic:…). */
  dataSource?: string
  /** True when only the first window was fetched; more bars load on pan / replay. */
  windowed?: boolean
}

/** Symbols that use gold browser history (static JSON or gold generator). */
export function isGoldBrowserSymbol(symbol: string): boolean {
  const u = symbol.trim().toUpperCase()
  return u === 'XAUUSD' || u === 'GC'
}

/**
 * US-style equity tickers for `/api/market/bars`.
 * Keep filter rules aligned with `appSymbolToTwelveDataSymbol` / `appSymbolToDukascopyInstrument` on the server.
 */
export function isLikelyUsStockSymbol(symbol: string): boolean {
  const raw = symbol.trim()
  const u = raw.toUpperCase()
  if (!raw || raw.length > 12 || raw.length < 1) return false
  const nonStock = new Set(['XAUUSD', 'GC', 'BTCUSD', 'SI', 'XAGUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'CL'])
  if (nonStock.has(u)) return false
  if (/^[A-Z]{6}$/.test(u)) return false
  if (u.includes('=') || u.includes(':') || u.includes('/')) return false
  return /^[A-Z0-9.-]+$/i.test(raw)
}

/** Silver / oil symbols mapped in `server/providers/twelveData.mjs`. */
export function isCommodityMarketSymbol(symbol: string): boolean {
  const u = symbol.trim().toUpperCase()
  return u === 'SI' || u === 'XAGUSD' || u === 'CL'
}

/** Six-letter FX pairs (EURUSD → EUR/USD on the server). */
export function isForexPairSymbol(symbol: string): boolean {
  const u = symbol.trim().toUpperCase()
  return /^[A-Z]{6}$/.test(u)
}

/** Symbols that load live OHLCV from `/api/market/bars` (Twelve Data) before static / synthetic fallbacks. */
export function usesMarketDataSession(symbol: string): boolean {
  const u = symbol.trim().toUpperCase()
  return (
    isGoldBrowserSymbol(u) ||
    u === 'BTCUSD' ||
    isCommodityMarketSymbol(u) ||
    isForexPairSymbol(u) ||
    isLikelyUsStockSymbol(u)
  )
}

type RawBar = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

function normalizeBar(b: RawBar): Bar | null {
  if (
    typeof b.time !== 'number' ||
    !Number.isFinite(b.open) ||
    !Number.isFinite(b.high) ||
    !Number.isFinite(b.low) ||
    !Number.isFinite(b.close)
  ) {
    return null
  }
  const v = Number(b.volume)
  const volume = Number.isFinite(v) && v >= 0 ? Math.round(v) : 0
  return {
    time: b.time as Bar['time'],
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume,
  }
}

function parseBarsPayload(data: unknown): Bar[] | null {
  const list: unknown[] = Array.isArray(data)
    ? data
    : data &&
        typeof data === 'object' &&
        data !== null &&
        'bars' in data &&
        Array.isArray((data as { bars: unknown }).bars)
      ? (data as { bars: unknown[] }).bars
      : []
  if (!list.length) return null
  const out: Bar[] = []
  let lastT = -1
  for (const row of list) {
    if (!row || typeof row !== 'object') continue
    const b = normalizeBar(row as RawBar)
    if (!b || b.time <= lastT) continue
    lastT = b.time
    out.push(b)
  }
  return out.length >= 16 ? out : null
}

export function inferTimeframeFromBars(bars: Bar[]): string {
  if (bars.length < 8) return '1h'
  const gaps: number[] = []
  for (let i = 1; i < Math.min(120, bars.length); i++) {
    gaps.push(bars[i]!.time - bars[i - 1]!.time)
  }
  gaps.sort((a, b) => a - b)
  const med = gaps[Math.floor(gaps.length / 2)] ?? 3600
  if (med <= 90) return '1m'
  if (med <= 360) return '5m'
  if (med <= 780) return '10m'
  if (med <= 1200) return '15m'
  if (med <= 7200) return '1h'
  if (med <= 129_600) return '1D'
  return '1W'
}

function parseSeriesPayload(data: unknown): ResolvedSeries | null {
  const bars = parseBarsPayload(data)
  if (!bars) return null
  let timeframe = inferTimeframeFromBars(bars)
  let dataSource: string | undefined
  if (data && typeof data === 'object' && data !== null) {
    const o = data as { timeframe?: unknown; source?: unknown }
    if (typeof o.timeframe === 'string' && o.timeframe.trim()) timeframe = o.timeframe.trim()
    if (typeof o.source === 'string' && o.source.trim()) dataSource = o.source.trim()
  }
  return { bars, timeframe, dataSource }
}

/** Prefer 1m bundled sample; fall back to hourly JSON only if minute file is missing or invalid. */
const GOLD_DATA_URLS = ['data/xauusd-bars.json', 'data/xauusd-1h.json'] as const

async function fetchGoldStaticJson(): Promise<ResolvedSeries | null> {
  const base = import.meta.env.BASE_URL
  for (const path of GOLD_DATA_URLS) {
    const url = `${base}${path}`
    try {
      const res = await fetch(url)
      if (res.ok) {
        const json: unknown = await res.json()
        const parsed = parseSeriesPayload(json)
        if (!parsed) continue
        return parsed
      }
    } catch {
      /* offline */
    }
  }
  return null
}

function mergeBarsByTime(...groups: Bar[][]): Bar[] {
  const out: Bar[] = []
  let lastT = -1
  for (const group of groups) {
    for (const b of group) {
      if (b.time <= lastT) continue
      lastT = b.time
      out.push(b)
    }
  }
  return out
}

export { mergeBarsByTime }

/** When the main fetch begins exactly at session start, load one earlier candle for chart context. */
async function ensurePriorBarInPool(symbol: string, bars: Bar[], startDate?: string): Promise<Bar[]> {
  const startSec = startDate?.trim() ? parseSessionDateToSec(startDate, 'start') : null
  if (startSec == null || !Number.isFinite(startSec) || !bars.length) return bars
  if (bars.some((b) => b.time < startSec)) return bars

  const pad = await fetchMarketBarsSeries(symbol, undefined, {
    interval: '1m',
    startSec: sessionFetchStartSec(startSec),
    endSec: startSec,
    minBars: 1,
  })
  if (!pad?.bars.length) return bars
  return mergeBarsByTime(pad.bars, bars)
}

/** Remote-only chain — skips stale/partial local SQLite on retry. */
const REMOTE_BAR_CHAIN = 'dukascopy,twelvedata'
/** Fast path for dated historical sessions — SQLite on Railway volume. */
const LOCAL_ONLY_BAR_CHAIN = 'local'

function barsCoverSessionWindow(
  bars: Bar[],
  sessionStartSec: number,
  sessionEndSec: number,
): boolean {
  return bars.some((b) => b.time >= sessionStartSec && b.time <= sessionEndSec)
}

function minBarsForFetchWindow(startSec: number, endSec: number, sessionCover = false): number {
  if (sessionCover) return 2
  const span = Math.max(60, endSec - startSec)
  const expected = Math.ceil(span / 60) + 1
  return Math.min(16, Math.max(2, expected))
}

/** Short dated sessions may have fewer than 16 bars — do not reject valid payloads. */
function minBarsForSessionChart(startDate?: string, endDate?: string): number {
  const { startSec, endSec } = sessionDateRangeSec(startDate, endDate)
  if (startSec == null || endSec == null || endSec <= startSec) return 16
  const sessionBars = Math.max(2, Math.ceil((endSec - startSec) / 60) + 1)
  return Math.max(2, Math.min(16, sessionBars + 2))
}

/**
 * Range requests started in the last few seconds, so a hover prefetch on the dashboard and the
 * chart boot that follows the click share one download. Short-lived because a range that
 * reaches the present keeps growing.
 */
const RANGE_MEMO_TTL_MS = 30_000
const RANGE_MEMO_MAX = 4
const rangeMemo = new Map<string, { at: number; promise: Promise<MarketBarsSeries | null> }>()

async function fetchMarketBarRange(
  symbol: string,
  startSec: number,
  endSec: number,
  sessionStartSec?: number,
  sessionEndSec?: number,
  skipLocal = false,
  bootFast = false,
): Promise<MarketBarsSeries | null> {
  // `skipLocal` is the retry after stale bars — go back to the server.
  if (skipLocal) {
    return fetchMarketBarRangeFromServer(symbol, startSec, endSec, sessionStartSec, sessionEndSec, true, bootFast)
  }

  const key = [
    symbol.trim().toUpperCase(),
    Math.floor(startSec),
    Math.floor(endSec),
    sessionStartSec ?? '',
    sessionEndSec ?? '',
  ].join('|')
  const now = Date.now()
  for (const [k, entry] of rangeMemo) {
    if (now - entry.at >= RANGE_MEMO_TTL_MS) rangeMemo.delete(k)
  }

  let entry = rangeMemo.get(key)
  if (!entry) {
    const promise = fetchMarketBarRangeCachedOrServer(
      symbol,
      startSec,
      endSec,
      sessionStartSec,
      sessionEndSec,
      bootFast,
    )
    entry = { at: now, promise }
    rangeMemo.set(key, entry)
    while (rangeMemo.size > RANGE_MEMO_MAX) rangeMemo.delete(rangeMemo.keys().next().value!)
    promise.then(
      (result) => {
        if (!result && rangeMemo.get(key) === entry) rangeMemo.delete(key)
      },
      () => {
        if (rangeMemo.get(key) === entry) rangeMemo.delete(key)
      },
    )
  }

  const result = await entry.promise
  // Callers own the array they get back.
  return result ? { ...result, bars: result.bars.slice() } : null
}

async function fetchMarketBarRangeCachedOrServer(
  symbol: string,
  startSec: number,
  endSec: number,
  sessionStartSec?: number,
  sessionEndSec?: number,
  bootFast = false,
): Promise<MarketBarsSeries | null> {
  const cached = await readCachedBarRange(symbol, startSec, endSec, sessionStartSec)
  if (cached?.bars.length) return cached
  const fetched = await fetchMarketBarRangeFromServer(
    symbol,
    startSec,
    endSec,
    sessionStartSec,
    sessionEndSec,
    false,
    bootFast,
  )
  if (fetched) writeCachedBarRange(symbol, startSec, endSec, sessionStartSec, fetched)
  return fetched
}

async function fetchMarketBarRangeFromServer(
  symbol: string,
  startSec: number,
  endSec: number,
  sessionStartSec?: number,
  sessionEndSec?: number,
  skipLocal = false,
  bootFast = false,
): Promise<MarketBarsSeries | null> {
  const nowSec = Math.floor(Date.now() / 1000)
  const isHistorical = Number.isFinite(endSec) && endSec < nowSec - 3600
  const needSessionCover =
    sessionStartSec != null &&
    Number.isFinite(sessionStartSec) &&
    sessionEndSec != null &&
    Number.isFinite(sessionEndSec) &&
    sessionEndSec > sessionStartSec
  const fetchTimeout = bootFast ? BOOT_BARS_FETCH_TIMEOUT_MS : undefined
  const opts = {
    interval: '1m' as const,
    startSec,
    endSec,
    sessionStartSec: sessionStartSec ?? undefined,
    minBars: minBarsForFetchWindow(startSec, endSec, needSessionCover),
    timeoutMs: fetchTimeout,
  }

  const usable = (result: MarketBarsSeries | null): result is MarketBarsSeries => {
    if (!result?.bars.length) return false
    if (!needSessionCover) return true
    return barsCoverSessionWindow(result.bars, sessionStartSec!, sessionEndSec!)
  }

  if (bootFast) {
    let result = await fetchMarketBarsSeries(symbol, undefined, { ...opts, noCache: true })
    if (usable(result)) return result
    result = await fetchMarketBarsSeries(symbol, REMOTE_BAR_CHAIN, { ...opts, noCache: true })
    return usable(result) ? result : null
  }

  // Historical sessions: hit SQLite directly first (ms on Railway when volume is warm).
  if (isHistorical && !skipLocal) {
    const local = await fetchMarketBarsSeries(symbol, LOCAL_ONLY_BAR_CHAIN, { ...opts, noCache: true })
    if (usable(local)) return local
  }

  let result = await fetchMarketBarsSeries(symbol, undefined, { ...opts, noCache: isHistorical })
  if (usable(result)) return result

  // Do not wait on SQLite backfill — remote chain answers faster on Railway.
  result = await fetchMarketBarsSeries(symbol, REMOTE_BAR_CHAIN, { ...opts, noCache: true })
  return usable(result) ? result : null
}

/** Fetch a time slice for lazy session extension (pan left / replay toward B). */
export async function fetchSessionBarChunk(
  symbol: string,
  startSec: number,
  endSec: number,
  sessionStartSec?: number,
): Promise<ResolvedSeries | null> {
  const fromMarket = await fetchMarketBarRange(symbol, startSec, endSec, sessionStartSec)
  if (!fromMarket?.bars.length) return null
  return {
    bars: fromMarket.bars,
    timeframe: fromMarket.timeframe,
    dataSource: fromMarket.dataSource,
  }
}

/** Cap wait for lookback top-up during live bar load (ms). */
const LOOKBACK_TOPUP_MS = 12_000

async function topUpSessionLookbackBars(
  symbol: string,
  bars: Bar[],
  startDate?: string,
  endDate?: string,
  sessionStartSec?: number,
): Promise<Bar[]> {
  if (!startDate?.trim() || sessionStartSec == null || !Number.isFinite(sessionStartSec) || !bars.length) {
    return bars
  }
  const target = sessionChartLookbackBars(startDate, endDate)
  const firstSessionIdx = bars.findIndex((b) => b.time >= sessionStartSec)
  if (firstSessionIdx < 0 || firstSessionIdx >= target) return bars

  const padStart = Math.max(0, sessionStartSec - sessionChartLookbackSec(startDate, endDate))
  const padOpts = {
    interval: '1m' as const,
    startSec: padStart,
    endSec: sessionStartSec,
    sessionStartSec,
    minBars: 2,
    noCache: true as const,
  }

  const withTimeout = async (chain?: string) =>
    Promise.race([
      fetchMarketBarsSeries(symbol, chain, padOpts),
      new Promise<MarketBarsSeries | null>((resolve) =>
        window.setTimeout(() => resolve(null), LOOKBACK_TOPUP_MS),
      ),
    ])

  const pad = (await withTimeout(LOCAL_ONLY_BAR_CHAIN)) ?? (await withTimeout(undefined)) ?? (await withTimeout(REMOTE_BAR_CHAIN))
  if (!pad?.bars.length) return bars

  const merged = resolveChartBarsForSession(mergeBarsByTime(pad.bars, bars), startDate, endDate)
  const newFirstIdx = merged.findIndex((b) => b.time >= sessionStartSec)
  if (newFirstIdx > firstSessionIdx) {
    console.info('[Tradeneu] Session lookback top-up', {
      before: firstSessionIdx,
      after: newFirstIdx,
      target,
    })
    return merged
  }
  return bars
}

/** Background: fetch missing lookback candles after chart is visible (never blocks boot). */
export async function prefetchSessionLookbackBars(
  symbol: string,
  bars: Bar[],
  startDate?: string,
  endDate?: string,
): Promise<Bar[] | null> {
  const startSec = startDate?.trim() ? parseSessionDateToSec(startDate, 'start') : null
  if (startSec == null || !Number.isFinite(startSec) || !bars.length) return null

  const merged = await topUpSessionLookbackBars(symbol, bars, startDate, endDate, startSec)
  return merged.length > bars.length ? merged : null
}

/**
 * Start the chart's first bar download for a session before it is opened (dashboard hover).
 * The chart boot picks up the same request instead of starting its own.
 */
export function prefetchSessionBars(
  symbol: string,
  startDate?: string,
  endDate?: string,
  resumeSec?: number,
): void {
  const u = symbol.trim().toUpperCase()
  if (!isGoldBrowserSymbol(u) && !usesMarketDataSession(u)) return
  void fetchLiveMarketSeries(u, startDate, endDate, { bootFast: true, resumeSec }).catch(() => {})
}

async function fetchLiveMarketSeries(
  symbol: string,
  startDate?: string,
  endDate?: string,
  opts?: { skipLocalBars?: boolean; bootFast?: boolean; resumeSec?: number },
): Promise<ResolvedSeries | null> {
  const sessionRange = sessionDateRangeSec(startDate, endDate)
  const sessionStartSec = startDate?.trim() ? parseSessionDateToSec(startDate, 'start') : undefined
  const hasRange =
    sessionRange.startSec != null &&
    sessionRange.endSec != null &&
    sessionRange.endSec > sessionRange.startSec

  let startSec: number | undefined
  let endSec: number | undefined
  let windowed = false

  if (hasRange) {
    const sStart = sessionRange.startSec!
    const sEnd = sessionRange.endSec!
    windowed = sessionUsesWindowedLoad(startDate, endDate)
    const spanSec = sEnd - sStart
    const prerollSec =
      spanSec <= 86_400 ? sessionChartLookbackSec(startDate, endDate) : SESSION_FETCH_PRE_ROLL_SEC
    const first = windowed
      ? sessionBootRange(sStart, sEnd, opts?.resumeSec)
      : { startSec: sStart, endSec: sEnd }
    startSec = first.startSec > sStart ? first.startSec : Math.max(0, sStart - prerollSec)
    endSec = first.endSec
  } else {
    const range = resolveFetchRange(startDate, endDate)
    startSec = range.startSec
    endSec = range.endSec
  }

  const fromMarket = await fetchMarketBarRange(
    symbol,
    startSec!,
    endSec!,
    // The server adds the candles before the session start when it is told where that is. For a
    // window that opens later they would sit in front of a gap of missing days.
    hasRange && startSec! > sessionRange.startSec! ? undefined : (sessionStartSec ?? undefined),
    hasRange ? sessionRange.endSec : undefined,
    Boolean(opts?.skipLocalBars),
    Boolean(opts?.bootFast),
  )
  if (!fromMarket) return null

  const minBars = minBarsForSessionChart(startDate, endDate)
  let bars = resolveChartBarsForSession(fromMarket.bars, startDate, endDate)
  if (bars.length < minBars) {
    const trimmed = trimBarsForSessionChart(fromMarket.bars, startDate, endDate)
    if (trimmed.length >= minBars) bars = trimmed
    else if (fromMarket.bars.length >= minBars) bars = fromMarket.bars.slice(0, MAX_SESSION_CHART_BARS)
    else if (!sessionWindowHasBars(bars, startDate, endDate)) return null
  }

  if (hasRange && !sessionWindowHasBars(bars, startDate, endDate)) {
    const sStart = sessionRange.startSec!
    const sEnd = sessionRange.endSec!
    console.warn('[Tradeneu] Loaded bars missing session window — retrying session slice', {
      startDate,
      endDate,
      barCount: bars.length,
    })
    const sessionOnly = await fetchMarketBarsSeries(symbol, REMOTE_BAR_CHAIN, {
      interval: '1m',
      startSec: Math.max(0, sStart - sessionChartLookbackSec(startDate, endDate)),
      endSec: sEnd,
      sessionStartSec: sessionStartSec ?? undefined,
      minBars: 2,
      noCache: true,
    })
    if (sessionOnly?.bars.length) {
      const retryBars = resolveChartBarsForSession(sessionOnly.bars, startDate, endDate)
      if (sessionWindowHasBars(retryBars, startDate, endDate) && retryBars.length >= minBars) {
        bars = retryBars
      }
    }
    if (!sessionWindowHasBars(bars, startDate, endDate) && bars.length < minBars) return null
  }

  return {
    bars,
    timeframe: fromMarket.timeframe,
    dataSource: fromMarket.dataSource,
    windowed,
  }
}

function syntheticFallbackForSymbol(
  symbol: string,
  count: number,
  seed: number,
  startSec?: number,
): ResolvedSeries {
  const u = symbol.trim().toUpperCase()
  if (isGoldBrowserSymbol(u)) {
    return {
      bars: generateGoldSpotMinuteBars(count, seed, startSec),
      timeframe: '1m',
      dataSource: 'synthetic:gold-demo',
    }
  }
  if (u === 'BTCUSD') {
    return {
      bars: generateBtcUsdDemoMinuteBars(count, seed, startSec),
      timeframe: '1m',
      dataSource: 'synthetic:btc-demo',
    }
  }
  if (u === 'SI' || u === 'XAGUSD') {
    return {
      bars: generateSilverSpotMinuteBars(count, seed, startSec),
      timeframe: '1m',
      dataSource: 'synthetic:silver-demo',
    }
  }
  if (u === 'CL') {
    return {
      bars: generateOilDemoMinuteBars(count, seed, startSec),
      timeframe: '1m',
      dataSource: 'synthetic:oil-demo',
    }
  }
  if (isForexPairSymbol(u)) {
    return {
      bars: generateMockMinuteBars(count, seed, startSec),
      timeframe: '1m',
      dataSource: 'synthetic:forex-demo',
    }
  }
  if (isLikelyUsStockSymbol(u)) {
    return {
      bars: generateMockMinuteBars(count, seed, startSec),
      timeframe: '1m',
      dataSource: 'synthetic:equity-demo',
    }
  }
  return { bars: generateMockMinuteBars(count, seed, startSec), timeframe: '1m', dataSource: 'synthetic:demo' }
}

/**
 * Gold (XAUUSD / GC): `/api/market/bars` first (`1m` intraday by default), then bundled
 * `public/data/xauusd-bars.json` or `xauusd-1h.json`, then synthetic 1m demo bars.
 * Commodities (SI, XAGUSD, CL), crypto, forex, and US stocks: `/api/market/bars` then symbol-shaped demo bars.
 * Other symbols: synthetic 1m mock bars.
 */
export async function resolveSessionBars(
  symbol: string,
  sessionName: string,
  count = DEFAULT_BAR_COUNT,
  opts?: SessionBarsOpts,
): Promise<ResolvedSeries> {
  const u = symbol.trim().toUpperCase()
  const seed = seedFromSymbol(u) + sessionName.length * 17
  const startDate = opts?.startDate
  const endDate = opts?.endDate
  const synth = syntheticParams(startDate, endDate, count)
  const minBars = minBarsForSessionChart(startDate, endDate)
  const liveOpts = {
    skipLocalBars: opts?.skipLocalBars,
    bootFast: opts?.bootFast,
    resumeSec: opts?.resumeSec,
  }
  const dated = hasDatedSession(startDate, endDate)

  if (isGoldBrowserSymbol(u)) {
    const live = await fetchLiveMarketSeries(u, startDate, endDate, liveOpts)
    if (live) return live
    if (dated) {
      console.warn('[Tradeneu] No XAUUSD bars for session range', { startDate, endDate })
      return emptySessionRangeSeries()
    }
    console.warn('[Tradeneu] Live XAUUSD bars unavailable — using demo fallback', {
      startDate,
      endDate,
    })

    const fromFile = await fetchGoldStaticJson()
    if (fromFile) {
      let bars = await ensurePriorBarInPool(u, fromFile.bars, startDate)
      const sessionRange = sessionDateRangeSec(startDate, endDate)
      if (
        sessionRange.startSec != null &&
        sessionRange.endSec != null &&
        bars.length
      ) {
        if (!barsOverlapSessionWindow(bars, sessionRange.startSec, sessionRange.endSec)) {
          bars = []
        } else {
          bars = trimBarsForSessionChart(bars, startDate, endDate)
        }
      }
      if (bars.length >= minBars) return { ...fromFile, bars }
    }

    return syntheticFallbackForSymbol(u, synth.count, seed, synth.startSec)
  }

  if (usesMarketDataSession(u)) {
    const live = await fetchLiveMarketSeries(u, startDate, endDate, liveOpts)
    if (live) return live
    if (dated) {
      console.warn('[Tradeneu] No market bars for session range', { symbol: u, startDate, endDate })
      return emptySessionRangeSeries()
    }
    return syntheticFallbackForSymbol(u, synth.count, seed, synth.startSec)
  }

  return {
    bars: generateMockMinuteBars(synth.count, seed, synth.startSec),
    timeframe: '1m',
  }
}
