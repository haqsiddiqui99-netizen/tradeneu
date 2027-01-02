import './workspace.css'
import { tradeneuBrandHtml } from '../brand/tradeneuMark'
import './symbolSearchModal.css'
import '../chart/chartPositionOverlay.css'
import { icons } from '../icons'
import { findAsset } from '../assetCatalog'
import { aggregateOHLCV, barBucketEndSec } from '../chart/aggregateBars'
import {
  alignedReplayIndex,
  buildReplayStepBars,
  canDecoupleReplay,
  isSubMinuteReplayPick,
  cursorEndSecForStepIndex,
  decoupledChartReplayDisplay,
  effectiveReplayStepSec,
  replayStepBarSec,
  stepIndexForCursorEnd,
  steppedReplayIndex,
  usesMinuteBarSkipReplay,
} from '../chart/replayDecouple'
import {
  readDefaultChartInterval,
  readDefaultCommission,
  readConfirmCloseTrade,
  readDefaultStrategyId,
} from '../home/dashboardUserPrefs'
import { readFullSessionTicks, writeFullSessionTicks } from '../chart/chartTickPrefs'
import { createTradingChart } from '../chart/tradingChart'
import { DEFAULT_MAX_CHART_TICKS } from '../data/marketTickClient'
import { useTradingViewChart } from '../chart/tradingViewFeature'
import {
  createTradingViewChart,
  preloadTradingViewScript,
  type TradingViewChartHandle,
} from '../chart/tradingViewChart'
import { mountTickLineOverlay, type TickLineOverlayHandle } from '../chart/tickLineOverlay'
import type { TvLockedViewport } from '../chart/tradingViewReplayChart'
import { intervalPillToTvResolution, tvResolutionMatches, type LazyFetchBarsRequest } from '../chart/tradingViewDatafeed'
import {
  createChartIndicatorManager,
  renderChartIndicatorBar,
} from '../chart/chartIndicators'
import { isChartIndicatorId, type ChartIndicatorId } from '../chart/chartIndicatorCatalog'
import { loadSessionBars, loadSessionTicks, canLoadDukascopyTicks, sessionTickRangeSec, usesMarketDataSession } from '../data/loadSessionBars'
import {
  barsForSubMinuteInterval,
  barsForTickInterval,
  dukascopyTickChartData,
  syntheticTickChartData,
  tickBarSeriesForInterval,
  type TickChartData,
} from '../data/tickChartSource'
import {
  alignTickBarSeries,
  barIndexForTickTimeMs,
  formatQuoteTickPickLabelLocal,
  formingMinuteOhlcFromTicks,
  mergeQuoteTicksByTime,
  replayIndexForPickTime,
  tickTimeMsAtBar,
  type TickBarSeries,
} from '../chart/tickReplayIndex'
import { fillTimeBarGaps } from '../chart/quoteTicks'
import { fetchMarketDataHealth, type MarketDataHealth } from '../data/marketDataHealth'
import { DEFAULT_MARKET_BAR_CHAIN, fetchMarketBarsSeries } from '../data/marketDataClient'
import {
  isLocalSecondStep,
  LOCAL_SECOND_STEPS,
  maxMedianStepForSecondBars,
  secondStepToInterval,
} from '../data/localSecondBars'
import { providerLabelFromDataSource } from '../data/marketDataSourceLabel'
import { resolveFeedStatus } from '../data/feedStatus'
import { inferTimeframeFromBars, fetchSessionBarChunk, mergeBarsByTime, prefetchSessionLookbackBars, resolveChartBarsForSession } from '../data/resolveSessionBars'
import {
  chunkRangeAfterLoaded,
  chunkRangeBeforeLoaded,
  SESSION_LAZY_LOAD_MARGIN_BARS,
  SESSION_WINDOW_CHUNK_SEC,
} from '../data/sessionBarWindow'
import {
  findReplayBarIndex,
  formatChartCrosshairTime,
  formatChartPickLabelUtc,
  formatSessionModalDate,
  isHistoricalSessionBars,
  localDatetimeToSec,
  localYmdFromSec,
  parseSessionDateToSec,
  SESSION_FETCH_PRE_ROLL_SEC,
  sessionStartReplayIndex,
  sessionDateRangeSec,
  sessionWindowHasBars,
  resolveChartTimezone,
} from '../data/sessionDateRange'
import { createChartIntervalMenu, type IntervalPick } from './chartIntervalMenu'
import {
  intervalPickBarPeriodSec,
  intervalPickNeedsSecondsAxis,
  REPLAY_DOCK_INTERVALS,
  replayDockIntervalsForChart,
  clampReplayPillForChart,
  readReplayAutoSelectInterval,
  writeReplayAutoSelectInterval,
  tvResolutionToIntervalPill,
} from './chartIntervalCatalog'
import { getFavoriteIntervals, removeFavoriteInterval, resolveIntervalPick } from './chartIntervalStore'
import { createChartTypeMenu, type ChartTypeMenuApi } from './chartTypeMenu'
import {
  createChartSnapshotMenu,
  type ChartSnapshotAction,
  type ChartSnapshotMenuApi,
} from './chartSnapshotMenu'
import {
  tvSeriesTypeForVisualKind,
  visualKindForTvSeriesType,
} from '../chart/chartVisualKind'
import { createChartLayoutMenu, type ChartLayoutMenuApi } from './chartLayoutMenu'
import {
  createChartLayoutSetupMenu,
  type ChartLayoutSetupMenuApi,
} from './chartLayoutSetupMenu'
import {
  DEFAULT_SPLIT_LAYOUT,
  splitLayoutChartCount,
  splitLayoutIconSvg,
} from '../chart/chartSplitLayouts'
import { createChartSplitGrid, type ChartSplitGridApi } from '../chart/chartSplitGrid'
import { createChartSplitChrome, type ChartSplitChromeApi } from '../chart/chartSplitChrome'
import {
  createChartLayoutNameDialog,
  createChartLayoutsModal,
  type ChartLayoutNameDialogApi,
  type ChartLayoutsModalApi,
} from './chartLayoutsModal'
import {
  DEFAULT_CHART_LAYOUT_SYNC,
  activeChartLayoutId,
  copyChartLayoutName,
  draftChartLayout,
  getChartLayout,
  listChartLayouts,
  putChartLayout,
  removeChartLayout,
  setActiveChartLayoutId,
  type ChartLayoutRecord,
  type ChartLayoutSync,
} from '../chart/chartLayoutStore'
import { createReplayGoToMenu, type ReplayGoToMenuApi } from './replayGoToMenu'
import { createReplayGoToSettingsDialog, type ReplayGoToSettingsApi } from './replayGoToSettings'
import { createReplayScalperModeDialog } from './replayScalperModeDialog'
import {
  createReplayPlaceOrderDialog,
  type ReplayPlaceOrderDraft,
} from './replayPlaceOrderDialog'
import {
  captureChartSnapshotCanvas,
  captureChartSnapshotWithChrome,
  chartSnapshotFilename,
  chartSnapshotPreviewDataUrl,
  copyChartShareLink,
  copyChartSnapshotCanvas,
  downloadChartSnapshotCanvas,
  openChartSnapshotInNewTab,
} from '../chart/chartSnapshot'
import { createSymbolSearchModal } from './symbolSearchModal'
import { createIndicatorsModal } from './indicatorsModal'
import {
  REPLAY_BARS_PER_SEC,
  REPLAY_DEFAULT_SPEED_INDEX,
  ReplayController,
  replaySpeedLabel,
  replaySpeedX,
} from '../playback/replayController'
import {
  bidAskAround,
  createReplayAccount,
  defaultTpSl,
  isValidPendingOrderPrice,
  isValidReplayExitPrice,
  orderMarginUsd,
  positionMarkPrice,
  positionPoints,
  positionUnrealized,
} from '../replay/replayPositions'
import {
  renderReplayJournal,
  renderReplayJournalStats,
} from '../replay/replayJournalUi'
import { mountReplayOrderBook } from '../replay/replayOrderBookUi'
import { mountReplayTradePanel, type TradePanelMarket, type TradePanelTrades } from './replayTradePanel'
import { openTradeJournalDialog, type TradeJournalDialogEntry, type TradeJournalListRow } from '../replay/tradeJournalDialog'
import { mountPartialCloseDialog } from '../replay/partialCloseDialog'
import {
  applyScalperProtection,
  canUseScalperAutoBreakEven,
  isScalperModeActive,
  readScalperModePrefs,
  scalperProtectionPrices,
  type ReplayScalperModePrefs,
} from '../replay/replayScalperMode'
import { replayInstrumentSizing } from '../replay/replayInstrumentSizing'
import { confirmDialog } from './confirmDialog'
import { showBacktestResultDialog } from './backtestResultDialog'
import { mountChartPositionOverlay } from '../chart/chartPositionOverlay'
import type { SessionBacktestSnapshot, SessionReplaySnapshot } from '../data/sessionStore'
import type { PropChallengeConfig, PropChallengeState } from '../prop/propTypes'
import {
  createInitialPropState,
  evaluatePropChallenge,
  normalizePropRules,
} from '../prop/propRuleEngine'
import { renderPropBanner } from '../prop/propChallengeUi'
import { primarySessionSymbol, type SessionCreatedPayload } from '../sessionTypes'
import type { Bar, QuoteTick } from '../types'
import type { TradingChartTheme } from '../chart/tradingChart'
import { CrosshairMode } from 'lightweight-charts'
import type { IChartApi, Logical, LogicalRange, MouseEventParams, Time } from 'lightweight-charts'
import { mountChartCursorUi } from '../chart/chartCursorUi'
import {
  findBarAtTime,
  mountChartLegendOhlc,
  updateChartLegendMarketStatus,
  updateChartLegendOhlc,
  type ChartLegendOhlcRefs,
} from '../chart/chartLegendOhlc'
import { mountChartMarketStatusPopup } from '../chart/chartMarketStatusPopup'
import { EMA_CROSS } from '../backtest/ExampleStrategies'
import { listAllStrategies, resolveStrategy, strategySelectLabel } from '../strategy/strategyCatalog'
import type { BacktestResult, StrategyDefinition } from '../backtest/BacktestTypes'
import { runBacktest, numberTrades } from '../backtest/BacktestEngine'
import { createPineEditorDock } from './pineEditorDock'
import { mountSessionEndDialog } from './sessionEndDialog'
import {
  resolveBacktestSlippage,
  tradeMarkersUpToTime,
} from '../backtest/backtestChartUi'
import {
  barIndexAtOrBeforeTime,
} from '../backtest/backtestReplayUtils'
import { getBacktestSnapshotAtTime } from '../backtest/backtestReplaySnapshot'
import { goToUtcOffsetHint, resolveGoToBarIndex, targetSecForGoTo, type ReplayGoToTarget } from '../playback/replayGoTo'
import { sessionFlagsHtml, sessionHeaderStripHtml } from '../playback/marketSessions'
import {
  createChartSessionsPopover,
  type ChartSessionsPopoverApi,
} from './chartSessionsPopover'
import type { SidePanelApi } from './sidePanel'

function setReplayPlayButtonIcon(btn: HTMLButtonElement | null, playing: boolean) {
  if (!btn) return
  const playIco = btn.querySelector('.rw-replay-dock__play-ico--play') as HTMLElement | null
  const pauseIco = btn.querySelector('.rw-replay-dock__play-ico--pause') as HTMLElement | null
  if (playIco) playIco.hidden = playing
  if (pauseIco) pauseIco.hidden = !playing
  btn.classList.toggle('rw-replay-dock__play--active', playing)
  btn.setAttribute('aria-pressed', playing ? 'true' : 'false')
}

function sessionAssetUrl(pathFromRoot: string): string {
  const rel = pathFromRoot.replace(/^\//, '')
  const base = import.meta.env.BASE_URL || '/'
  if (base === './' || base === '.') {
    return new URL(`/${rel}`, window.location.origin).href
  }
  const joined = `${base.endsWith('/') ? base : `${base}/`}${rel}`.replace(/\/{2,}/g, '/')
  return new URL(joined, window.location.origin).href
}

function sessionFlagsHtmlAt(unixSec: number): string {
  return sessionFlagsHtml(unixSec, sessionAssetUrl)
}

/**
 * Highest chart count the layout picker will hand out. The split layouts themselves are built
 * and working; what is missing is the TradingView licence for running more than one chart widget
 * on a page, so the rows above this are shown locked rather than deleted. Raise this once that
 * comes through — `null` removes the cap entirely — and nothing else has to change.
 */
const MAX_CHART_LANES: number | null = 1

/**
 * Layouts saved before the cap existed still name whatever split was picked then, and restoring
 * one spins up the very grid the picker now refuses — so the cap has to apply on the way in too,
 * not just to new picks. Anything over the limit falls back to the single chart.
 */
function allowedChartSplit(split: string): string {
  if (MAX_CHART_LANES === null) return split
  return splitLayoutChartCount(split) > MAX_CHART_LANES ? DEFAULT_SPLIT_LAYOUT : split
}

const CHART_THEME_STORAGE_KEY = 'suplexity-chart-theme'
type UiChartTheme = 'light' | 'dark'

function readStoredChartTheme(): UiChartTheme {
  try {
    const v = localStorage.getItem(CHART_THEME_STORAGE_KEY)
    if (v === 'dark' || v === 'light') return v
  } catch {
    /* private mode */
  }
  return 'light'
}

function tradingThemeFromUi(u: UiChartTheme): TradingChartTheme {
  return u === 'dark' ? 'terminal-dark' : 'tradingview-light'
}

const candleIco = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M8 4v16M8 8h2v8H8M14 2v20M14 6h2v12h-2" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linecap="round"/></svg>`

const replayIco = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M3 12a9 9 0 0114.34-6M21 12a9 9 0 01-14.34 6M3 3v6h6M21 21v-6h-6" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/></svg>`

function el(html: string) {
  const t = document.createElement('template')
  t.innerHTML = html.trim()
  return t.content.firstElementChild as HTMLElement
}

function formatDisplaySymbol(symbol: string): string {
  return symbol.trim().toUpperCase()
}

/** FXReplay / TradingView title: AUD/CAD for six-letter FX pairs. */
function formatLegendSymbol(symbol: string, catalogName?: string): string {
  const u = symbol.trim().toUpperCase()
  if (/^[A-Z]{6}$/.test(u)) return `${u.slice(0, 3)}/${u.slice(3)}`
  if (catalogName?.trim()) return catalogName.trim()
  return u
}

/** Compact interval pill for legend (1m → 1). */
function legendTimeframeLabel(tf: string): string {
  const m = /^(\d+)m$/i.exec(tf.trim())
  if (m) return m[1]!
  return tf
}

function brokerTag(feedLabel: string): string {
  const fromSource = providerLabelFromDataSource(feedLabel)
  if (fromSource) return fromSource
  if (/synthetic|demo/i.test(feedLabel)) return 'Demo data'
  if (/OANDA/i.test(feedLabel)) return 'OANDA'
  if (/imported|json|static|sample|upload/i.test(feedLabel)) return 'Replay data'
  if (/market data|server chain/i.test(feedLabel)) return 'Twelve Data'
  return 'Tradeneu'
}

/** Chart legend vendor line (e.g. Twelve Data on Tradeneu). */
function legendPlatformFeed(feedLabel: string): string {
  const tag = brokerTag(feedLabel)
  if (tag === 'Tradeneu') return 'Tradeneu'
  return `${tag} on Tradeneu`
}

function escapeLoadingHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function sessionLoadingDetailsHtml(session: SessionCreatedPayload, symbol: string, balance: number): string {
  const rows: Array<[string, string]> = [
    ['Session', session.name.trim() || 'Untitled'],
    ['Asset', formatDisplaySymbol(symbol)],
    ['Balance', formatMoney(balance)],
    ['From', formatSessionModalDate(session.startDate)],
    ['To', formatSessionModalDate(session.endDate)],
  ]
  return rows
    .map(
      ([label, value]) =>
        `<div class="rw-chart-loading__row"><dt>${escapeLoadingHtml(label)}</dt><dd>${escapeLoadingHtml(value)}</dd></div>`,
    )
    .join('')
}

function formatMoney(n: number) {
  const sign = n < 0 ? '-' : ''
  const v = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${sign}$${v}`
}

/**
 * Privacy mask for a formatted money string: digits become bullets while the currency symbol,
 * separators and decimal point stay, so `$100,462.60` reads as `$•••,•••.••`. Keeping the
 * punctuation is what makes the masked figure hold roughly its own width, and the sign is
 * dropped so a hidden balance gives away no direction either.
 */
function maskMoney(text: string) {
  return text.replace(/^[+-]/, '').replace(/\d/g, '\u2022')
}

/**
 * Buy/Sell entry at the candle last price (close), not open/mid and not ask/bid offset.
 * That keeps the BUY/SELL line on the same level as the teal last-price label.
 */
function entryFillPrice(b: Bar): number {
  return b.close
}

/** Grid/flex often reports 0×0 for a few frames after the chart mounts; fitting the time scale then leaves a blank chart. */
async function waitForChartHostLayout(
  host: HTMLElement,
  isDisposed: () => boolean,
  maxFrames = 48,
): Promise<boolean> {
  for (let i = 0; i < maxFrames; i++) {
    if (isDisposed()) return false
    const w = host.clientWidth
    const h = host.clientHeight
    if (w >= 2 && h >= 2) return true
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }
  return false
}

function parseBalance(s: string): number {
  const n = Number(String(s).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 100_000
}

/** Pairs like EURUSD move in the fourth decimal, so three would hide (and round away) pips. */
function sessionPriceDigits(x: number): number {
  return Math.abs(x) < 10 ? 5 : 3
}

function roundSessionPrice(x: number): number {
  return Number(x.toFixed(sessionPriceDigits(x)))
}

function formatSessionPrice(x: number): string {
  const digits = sessionPriceDigits(x)
  return x.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

function defaultSessionFeedLabel(
  sessionType: SessionCreatedPayload['sessionType'],
  symbol: string,
): string {
  if (sessionType === 'prop') return 'Tradeneu · Prop rules'
  if (usesMarketDataSession(symbol)) return 'Tradeneu · dukascopy'
  return 'Tradeneu'
}

function symbolPanelMeta(symbol: string) {
  const symUi = formatDisplaySymbol(symbol)
  const catalog = findAsset(symbol)
  const fullName = catalog?.name ?? 'Demo series'
  return { symUi, catalog, fullName }
}

function filterSessionChartBars(
  rawBars: Bar[],
  session: { startDate?: string; endDate?: string },
): Bar[] {
  return resolveChartBarsForSession(rawBars, session.startDate, session.endDate)
}

/** First open with 1m candles: 180 bars = 3 hours on screen (FXReplay-style intraday default). */
const TV_1M_DEFAULT_VISIBLE_BARS = 180

/** Aggregated intervals need enough bars at boot or the chart pins one candle to the left edge. */
const MIN_BOOT_CHART_BARS = 8

/** Quiet period after the last chart edit before the layout autosaves. */
const CHART_LAYOUT_AUTOSAVE_MS = 1500

const TICK_LOAD_TIMEOUT_MS = 30_000

/** Seconds intervals: smaller first window — Dukascopy tick fetch is slow on cold cache. */
const SECONDS_INITIAL_WINDOW_SEC = 3 * 60
const SECONDS_TICK_LOAD_TIMEOUT_MS = 120_000
/** Max ticks aggregated into second bars per build — avoids main-thread freeze. */
const SECONDS_AGGREGATE_TICK_CAP = 12_000
/** Tick span loaded when second-bar replay nears the window edge. */
const SECONDS_REPLAY_WINDOW_SEC = 10 * 60

/** Cap tick-interval series so 1t↔1m swaps stay responsive (unless full-session ticks are enabled). */
const MAX_INTERVAL_TICK_BARS = 8000

/** Progressive tick fetch chunk size (first window + each background page). */
const TICK_WINDOW_SEC = 10 * 60

const TICK_CHART_UPDATE_THROTTLE_MS = 220

/** Extend windowed tick replay when playback nears the loaded edge. */
const REPLAY_TICK_WINDOW_MARGIN = 320

function clampSecToSessionRange(
  sec: number,
  full: { startSec: number; endSec: number },
): number {
  return Math.max(full.startSec, Math.min(full.endSec, Math.floor(sec)))
}

/** Center a tick fetch window on `cursorTimeSec` (falls back to session midpoint). */
function windowedTickRangeSec(
  full: { startSec: number; endSec: number },
  cursorTimeSec: number | null,
  windowSec: number = TICK_WINDOW_SEC,
): { startSec: number; endSec: number } {
  const fallbackCursor = full.startSec + Math.floor((full.endSec - full.startSec) / 2)
  const rawCursor = cursorTimeSec ?? fallbackCursor
  const cursor = clampSecToSessionRange(rawCursor, full)
  const span = Math.max(60, windowSec)
  const half = Math.floor(span / 2)
  let startSec = Math.max(full.startSec, cursor - half)
  let endSec = Math.min(full.endSec, cursor + half)
  if (endSec - startSec < 60) {
    endSec = Math.min(full.endSec, startSec + 60)
    startSec = Math.max(full.startSec, endSec - 60)
  }
  if (endSec <= startSec) endSec = Math.min(full.endSec, startSec + span)
  return { startSec, endSec }
}

/** Prefer 1m bar times we know have data; TV visible range can sit on empty session edges. */
function subMinuteTickCursorCandidates(
  full: { startSec: number; endSec: number },
  source1mBars: Bar[],
  replayCursorSec: number | null,
  tvVisibleMidSec: number | null,
): number[] {
  const out: number[] = []
  const push = (sec: number | null | undefined) => {
    if (sec == null || !Number.isFinite(sec)) return
    const clamped = clampSecToSessionRange(sec, full)
    if (!out.includes(clamped)) out.push(clamped)
  }

  // Prefer replay cursor and visible chart center — 1m bar mid/first/last can sit far from playback.
  push(replayCursorSec)
  push(tvVisibleMidSec)
  if (source1mBars.length >= 1) {
    const midIdx = Math.floor(source1mBars.length / 2)
    push(Number(source1mBars[midIdx]!.time))
    push(Number(source1mBars[0]!.time))
    push(Number(source1mBars[source1mBars.length - 1]!.time))
  }
  push(full.startSec + Math.floor((full.endSec - full.startSec) / 2))
  push(full.startSec + 60)
  return out
}

/** Next progressive page: `windowSec` forward from last loaded tick. */
function nextTickChunkRangeSec(
  full: { startSec: number; endSec: number },
  lastLoadedSec: number,
  windowSec: number = TICK_WINDOW_SEC,
): { startSec: number; endSec: number } | null {
  const startSec = Math.max(full.startSec, lastLoadedSec)
  if (startSec >= full.endSec - 1) return null
  return {
    startSec,
    endSec: Math.min(full.endSec, startSec + windowSec),
  }
}

function capBarsAroundTime(bars: Bar[], timeSec: number | null, maxBars: number): Bar[] {
  if (bars.length <= maxBars) return bars
  const t = timeSec ?? Number(bars[bars.length - 1]!.time)
  const idx0 = Math.max(0, barIndexAtOrBeforeTime(bars, t) - 1)
  const start = Math.max(0, Math.min(idx0 - Math.floor(maxBars * 0.55), bars.length - maxBars))
  return bars.slice(start, start + maxBars)
}

function sliceQuoteTicksAroundCursor(
  ticks: QuoteTick[],
  timeSec: number | null,
  maxTicks: number,
): QuoteTick[] {
  if (ticks.length <= maxTicks) return ticks
  const lastMs = Number(ticks[ticks.length - 1]!.timeMs)
  const targetMs = (timeSec ?? Math.floor(lastMs / 1000)) * 1000
  let lo = 0
  let hi = ticks.length - 1
  let best = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (Number(ticks[mid]!.timeMs) <= targetMs) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  const start = Math.max(0, Math.min(best - Math.floor(maxTicks * 0.55), ticks.length - maxTicks))
  return ticks.slice(start, start + maxTicks)
}

/** Slice Dukascopy ticks before second-bar aggregation so 1m→10s stays responsive. */
function tickChartDataForSecondsBuild(
  data: TickChartData,
  cursorTimeSec: number | null,
  fullSession: boolean,
): TickChartData {
  if (data.kind !== 'dukascopy' || fullSession) return data
  if (data.quoteTicks.length <= SECONDS_AGGREGATE_TICK_CAP) return data
  return dukascopyTickChartData(
    sliceQuoteTicksAroundCursor(data.quoteTicks, cursorTimeSec, SECONDS_AGGREGATE_TICK_CAP),
  )
}

async function yieldToMain(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

const FOOT_RANGE_LABELS = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', 'ALL'] as const
type FootRangeLabel = (typeof FOOT_RANGE_LABELS)[number]

function footRangeDisplayLabel(id: FootRangeLabel): string {
  return id === 'ALL' ? 'All' : id
}

/** Calendar + arrow (TradingView “go to date” affordance). */
const iconCalendarGoto = `<svg class="rw-foot-goto-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="5" width="14" height="13" rx="1.5" stroke="currentColor" stroke-width="1.35"/><path d="M8 3v3M16 3v3M4 10h16" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><path d="M13 15h6m0 0l-2.5-2.5M19 15l-2.5 2.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`

const DAY_SEC = 86400

/** Bottom strip: TradingView-style visible history window (anchored to latest bar). */
function applyChartFootRange(
  label: FootRangeLabel,
  bars: Bar[],
  trading: { chart: IChartApi; resetTimeScaleView: () => void },
) {
  if (bars.length < 2) return
  const lastT = bars[bars.length - 1]!.time
  if (label === 'ALL') {
    trading.resetTimeScaleView()
    return
  }
  const lastDate = new Date(lastT * 1000)
  const y = lastDate.getUTCFullYear()
  const ytdStart = Date.UTC(y, 0, 1) / 1000
  let fromSec = lastT - DAY_SEC
  switch (label) {
    case '1D':
      fromSec = lastT - DAY_SEC
      break
    case '5D':
      fromSec = lastT - 5 * DAY_SEC
      break
    case '1M':
      fromSec = lastT - 30 * DAY_SEC
      break
    case '3M':
      fromSec = lastT - 90 * DAY_SEC
      break
    case '6M':
      fromSec = lastT - 180 * DAY_SEC
      break
    case 'YTD':
      fromSec = ytdStart
      break
    case '1Y':
      fromSec = lastT - 365 * DAY_SEC
      break
    default:
      return
  }
  let fromIdx = 0
  for (let i = 0; i < bars.length; i++) {
    if (bars[i]!.time >= fromSec) {
      fromIdx = i
      break
    }
  }
  const toIdx = bars.length - 1
  trading.chart.timeScale().setVisibleLogicalRange({ from: fromIdx as Logical, to: toIdx as Logical })
}

/** Mounts the replay workspace into `host` (replaces children). Returns dispose. */
export function mountChartWorkspace(
  host: HTMLElement,
  session: SessionCreatedPayload,
  opts?: {
    onExit?: () => void
    onSymbolChange?: (symbol: string) => void
    sessionId?: string | null
    lastStrategyId?: string
    onStrategyChange?: (strategyId: string) => void
    onBacktestComplete?: (snapshot: SessionBacktestSnapshot) => void
    replayState?: SessionReplaySnapshot | null
    onReplayStateChange?: (snapshot: SessionReplaySnapshot) => void
    propRules?: PropChallengeConfig | null
    propResult?: PropChallengeState | null
    onPropStateChange?: (state: PropChallengeState) => void
    activeChartIndicators?: ChartIndicatorId[]
    onChartIndicatorsChange?: (ids: ChartIndicatorId[]) => void
    autoRunBacktest?: boolean
    onEditSession?: () => void
    onSeeTrades?: () => void
    onNewSession?: () => void
  },
): () => void {
  let activeSession: SessionCreatedPayload = { ...session }
  const restoredReplay = opts?.replayState ?? null
  let currentChartSymbol = primarySessionSymbol(activeSession.assets)
  const initialMeta = symbolPanelMeta(currentChartSymbol)
  const symUi = initialMeta.symUi
  let feedLabel = defaultSessionFeedLabel(activeSession.sessionType, currentChartSymbol)
  const initialCash = parseBalance(activeSession.balance)
  let currentFullName = initialMeta.fullName

  let uiChartTheme: UiChartTheme = readStoredChartTheme()
  let tvChartMode = useTradingViewChart()

  host.replaceChildren(
    el(`
    <div class="rw-root rw-root--desk rw-root--fxr${tvChartMode ? ' rw-root--tv' : ''} overflow-hidden" role="application" aria-label="Chart workspace" data-chart-theme="${uiChartTheme}">
      <header class="rw-top">
        <button type="button" class="rw-top__home" title="Back to dashboard" aria-label="Back to dashboard">${icons.home}</button>
        <div class="rw-top__cluster">
          <button
            type="button"
            class="rw-symbol-search-field"
            id="rw-symbol-toolbar-search"
            title="Search symbols — change chart asset"
            aria-label="Symbol search"
            aria-haspopup="dialog"
          >
            <span class="rw-symbol-search-field__ico" aria-hidden="true">${icons.search}</span>
            <span class="rw-symbol-search-field__label" data-rw-symbol-toolbar-label>${escapeLoadingHtml(formatLegendSymbol(currentChartSymbol, currentFullName))}</span>
          </button>
          <span class="rw-top__sep" aria-hidden="true"></span>
          <div class="rw-interval-favs" data-rw-interval-favs hidden aria-label="Favorite intervals"></div>
          <button type="button" class="rw-pill-btn rw-interval-pill" title="Chart interval" aria-haspopup="listbox" aria-expanded="false">1m</button>
          <button type="button" class="rw-pill-btn rw-pill-btn--ico rw-chart-type-btn" title="Chart type" aria-haspopup="listbox" aria-expanded="false">${candleIco}</button>
          <button type="button" class="rw-pill-btn rw-pill-btn--ico rw-compare-btn rw-fxr-hide" title="Compare or add symbol">${icons.plus}</button>
          <button type="button" class="rw-pill-btn rw-indicators-btn" title="Indicators, metrics, and strategies" aria-haspopup="dialog" aria-expanded="false">${icons.chart} Indicators</button>
          <button type="button" class="rw-pill-btn" data-rw-new-layout title="Create a new empty chart layout">New Layout</button>
          <button type="button" class="rw-pill-btn rw-fxr-hide">Alert</button>
          <button type="button" class="rw-pill-btn rw-replay-launch${tvChartMode ? ' rw-top-btn--tv-header' : ''}" data-rw-replay-launch aria-expanded="false" aria-controls="rw-chart-replay-dock" title="Bar replay">${icons.replayLaunch} Replay</button>
          ${tvChartMode ? '' : `<button type="button" class="rw-pill-btn rw-backtest-launch" title="Run strategy backtest on loaded bars">${icons.bolt} Backtest</button>`}
          <button type="button" class="rw-pill-btn rw-fxr-hide">${icons.layout}</button>
        </div>
        <div class="rw-top__right">
          <button type="button" class="rw-layout-name" data-rw-layout-name title="Layouts" aria-haspopup="menu" aria-expanded="false">Unnamed ${icons.chevronDown}</button>
          <span class="rw-top__vsep" aria-hidden="true"></span>
          <button type="button" class="rw-pill-btn rw-header-goto" data-rw-header-goto title="Go To" aria-label="Go To" aria-haspopup="menu" aria-expanded="false">${icons.replayGoto} Go To</button>
          <div class="rw-top__utility" role="group" aria-label="Chart utilities">
            <button type="button" class="rw-icon-btn" data-rw-top-settings title="Chart settings" aria-label="Chart settings">${icons.tvToolbarSettings}</button>
            <button type="button" class="rw-icon-btn" data-rw-top-snapshot title="Take a snapshot" aria-label="Take a snapshot" aria-haspopup="menu" aria-expanded="false">${icons.camera}</button>
            <span class="rw-top__vsep rw-top__vsep--utility" aria-hidden="true"></span>
            <button type="button" class="rw-icon-btn rw-theme-toggle" data-rw-top-theme title="Toggle theme" aria-label="Toggle theme">${icons.sun}</button>
            <div class="sx-dash-help rw-help" data-sx-help>
              <button type="button" class="rw-icon-btn" data-sx-help-trigger title="Help Center" aria-label="Help Center" aria-haspopup="menu" aria-expanded="false">${icons.help}</button>
              <div class="sx-dash-help__menu" role="menu" hidden>
                <button type="button" class="sx-dash-help__item" role="menuitem" data-nav="feedback">Send feedback</button>
                <button type="button" class="sx-dash-help__item" role="menuitem" data-nav="bug">Report a bug</button>
              </div>
            </div>
            <button type="button" class="rw-icon-btn" data-rw-top-fullscreen title="Fullscreen mode" aria-label="Fullscreen mode">${icons.expand}</button>
          </div>
          <button type="button" class="rw-btn-tv-trade rw-fxr-hide">Trade</button>
          <button type="button" class="rw-btn-publish rw-fxr-hide">Publish</button>
          <div class="rw-avatar rw-fxr-hide" title="Account" aria-hidden="true"></div>
        </div>
      </header>
      <section class="rw-chart-wrap">
        <button
          type="button"
          class="rw-chart-back"
          data-rw-chart-back
          title="Back to dashboard"
          aria-label="Back to dashboard"
        >${icons.home}</button>
        <div class="rw-chart-loading" data-rw-chart-loading hidden aria-live="polite" aria-busy="false">
          <div class="rw-chart-loading__veil" aria-hidden="true"></div>
          <div class="rw-chart-loading__panel">
            <p class="rw-chart-loading__brand" aria-hidden="true">${tradeneuBrandHtml()}</p>
            <div
              class="rw-chart-loading__bar"
              role="progressbar"
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow="0"
              data-rw-chart-loading-bar-wrap
            >
              <div class="rw-chart-loading__bar-fill" data-rw-chart-loading-bar style="width: 0%"></div>
            </div>
            <div class="rw-chart-loading__ticks" aria-hidden="true">${Array.from({ length: 16 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
            <p class="rw-chart-loading__text" data-rw-chart-loading-text>Setting up the chart</p>
            <div class="rw-chart-loading__spinner" aria-hidden="true" hidden></div>
            <dl class="rw-chart-loading__meta" data-rw-chart-loading-meta hidden></dl>
          </div>
        </div>
        <div class="rw-subbar">
          <div class="rw-replay-notice" data-rw-replay-notice role="status" hidden></div>
          <div class="rw-prop-banner rw-prop-banner--active" data-rw-prop-banner role="status" hidden></div>
          <div class="rw-data-banner rw-data-banner--feed" role="alert" hidden></div>
          <div class="rw-subbar__stack">
            <div class="rw-subbar__head rw-legend" aria-live="polite"></div>
            <div class="rw-subbar__indicators" data-rw-indicator-bar hidden></div>
          </div>
        </div>
        <div class="rw-chart-canvas${tvChartMode ? ' rw-chart-canvas--tv' : ''}">
          <div class="rw-chart-host${tvChartMode ? ' rw-chart-host--tv' : ''}">
            <canvas class="rw-chart-shade" aria-hidden="true"></canvas>
            <div class="rw-chart-lwc"></div>
            <div class="rw-chart-tv"${tvChartMode ? '' : ' hidden'}></div>
            <div class="rw-select-bar-overlay" data-rw-select-bar-overlay hidden aria-hidden="true">
              <div class="rw-select-bar-overlay__hit" data-rw-select-bar-hit aria-hidden="true"></div>
              <div class="rw-select-bar-overlay__blur" data-rw-select-bar-blur aria-hidden="true"></div>
              <div class="rw-select-bar-overlay__past-end" data-rw-select-bar-past-end aria-hidden="true"></div>
              <div class="rw-select-bar-overlay__line" data-rw-select-bar-line></div>
              <div class="rw-select-bar-overlay__scissors" data-rw-select-bar-scissors aria-hidden="true">${icons.scissorsSelectBar}</div>
            </div>
            <div class="rw-replay-mask-overlay" data-rw-replay-mask-overlay hidden aria-hidden="true">
              <div class="rw-replay-mask-overlay__blur" aria-hidden="true"></div>
            </div>
            <div class="rw-pending-place-overlay" data-rw-pending-place hidden>
              <div class="rw-pending-place-overlay__line" data-rw-pending-place-line>
                <span data-rw-pending-place-price></span>
              </div>
              <div class="rw-pending-place-overlay__hint">Click chart to place order · Esc to cancel</div>
            </div>
          </div>
          <div class="rw-chart-vol" aria-live="polite"></div>
          <div class="rw-watermark">Tradeneu</div>
          <div class="rw-chart-nav-hoverzone" data-rw-chart-nav-hoverzone aria-label="Chart zoom and pan">
            <div class="rw-chart-float rw-chart-float--nav" role="toolbar" aria-label="Chart zoom, pan, and reset">
              <button type="button" class="rw-chart-float__btn" data-chart-nav="zoom-out" title="Zoom out">${icons.chartNavMinus}</button>
              <button type="button" class="rw-chart-float__btn" data-chart-nav="zoom-in" title="Zoom in">${icons.chartNavPlus}</button>
              <button type="button" class="rw-chart-float__btn" data-chart-nav="left" title="Move left">${icons.chartNavLeft}</button>
              <button type="button" class="rw-chart-float__btn" data-chart-nav="right" title="Move right">${icons.chartNavRight}</button>
              <button type="button" class="rw-chart-float__btn" data-chart-nav="refresh" title="Reset chart view">${icons.chartNavReset}</button>
            </div>
          </div>
          <div class="rw-select-bar-time-flyout" data-rw-select-bar-time-flyout hidden aria-hidden="true">
            <div class="rw-select-bar-overlay__time" data-rw-select-bar-time></div>
          </div>
          <div
            id="rw-chart-replay-dock"
            class="rw-chart-replay-dock rw-replay-dock--floating rw-replay-dock--tv${tvChartMode ? ' rw-replay-dock--visible' : ''}"
            data-rw-replay-dock
            ${tvChartMode ? '' : 'hidden'}
            role="toolbar"
            aria-label="Replay playback"
            title="Drag to move · Space: play/pause · Arrow keys: step"
          >
            <div class="rw-replay-dock__bar">
              <button type="button" class="rw-replay-dock__drag" data-rw-replay-drag aria-label="Drag replay controls" title="Drag to move">${icons.replayDragGrip}</button>
              <button
                type="button"
                class="rw-replay-dock__tico rw-replay-dock__tico--pick"
                data-rw-replay-pick-bar
                aria-pressed="false"
                title="Cut replay bar"
                aria-label="Cut replay bar"
              >${icons.scissorsSelectBar}</button>
              <div class="rw-replay-dock__transport-anchor">
                <div class="rw-replay-dock__transport" data-rw-replay-transport>
                  <button type="button" class="rw-replay-dock__tico" data-rw="back" title="Back one candle">${icons.replayTvStepBack}</button>
                  <div class="rw-replay-dock__speed-wrap" data-rw-replay-speed-wrap>
                    <span class="rw-replay-dock__speed-bubble" data-rw-replay-speed-bubble aria-hidden="true">1x per sec</span>
                    <input
                      type="range"
                      class="rw-replay-dock__speed"
                      data-rw-replay-speed
                      min="0"
                      max="${REPLAY_BARS_PER_SEC.length - 1}"
                      value="${REPLAY_DEFAULT_SPEED_INDEX}"
                      step="1"
                      title="Playback speed"
                      aria-label="Playback speed"
                    />
                  </div>
                  <button type="button" class="rw-replay-dock__tico rw-replay-dock__play" data-rw="play" title="Play / Pause" aria-pressed="false"><span class="rw-replay-dock__play-ico rw-replay-dock__play-ico--play" aria-hidden="true">${icons.replayTvPlay}</span><span class="rw-replay-dock__play-ico rw-replay-dock__play-ico--pause" aria-hidden="true" hidden>${icons.replayTvPause}</span></button>
                  <button type="button" class="rw-replay-dock__tico" data-rw="fwd" title="Skip one candle">${icons.replayTvStepFwd}</button>
                </div>
              </div>
              <button
                type="button"
                class="rw-replay-dock__interval"
                data-rw-replay-interval-toggle
                aria-haspopup="listbox"
                aria-expanded="false"
                title="Replay interval"
              >
                <span data-rw-replay-dock-tf>1m</span>
                <span class="rw-replay-dock__interval-chev" aria-hidden="true">${icons.chevronDown}</span>
              </button>
              <button type="button" class="rw-replay-dock__tico rw-replay-dock__pin" data-rw-replay-pin aria-pressed="false" title="Pin to footer" aria-label="Pin replay controls to footer">${icons.replayTvPin}</button>
              <button type="button" class="rw-replay-dock__tico rw-replay-dock__close" data-rw-replay-dock-close title="Close replay" aria-label="Close replay">${icons.replayTvClose}</button>
            </div>
          </div>
        </div>
      </section>
      <div class="rw-chart-footer-tv" aria-label="Chart time range">
        ${
          tvChartMode
            ? ''
            : `<div class="rw-foot__strip rw-foot__strip--tv" aria-label="Chart range and time">
          <div class="rw-foot__strip-left">
            <div class="rw-foot__tf">
              ${FOOT_RANGE_LABELS.map(
                (t) =>
                  `<button type="button" class="rw-foot__range${t === '1D' ? ' rw-foot__range--active' : ''}" data-foot-range="${t}">${footRangeDisplayLabel(t)}</button>`,
              ).join('')}
              <button type="button" class="rw-foot__goto" data-rw-foot-goto title="Go to date…" aria-haspopup="dialog">${iconCalendarGoto}</button>
            </div>
          </div>
          <div class="rw-foot__strip-right rw-foot__strip-right--tv">
            <div class="rw-foot__clock" aria-live="polite"></div>
          </div>
        </div>`
        }
        <div class="rw-foot__trade-dock-row rw-foot__trade-dock-row--collapsed" data-rw-trade-dock-row>
          <button type="button" class="rw-trade-dock__handle" data-rw-trade-dock-grip title="Drag up or down to resize the trade panel" aria-label="Drag up or down to resize the trade panel"><span class="rw-trade-dock__handle-bar" aria-hidden="true"></span></button>
          <div class="rw-foot__trade-dock" data-rw-trade-dock>
            <div class="rw-trade-bar" data-rw-trade-bar role="group" aria-label="Place order">
              <div class="rw-trade-ticket" data-rw-trade-ticket role="group" aria-label="Order ticket">
                <div class="rw-trade-ticket__sides">
                  <button type="button" class="rw-trade-btn rw-trade-btn--buy rw-ticket-buy" title="Buy">Buy</button>
                  <button type="button" class="rw-trade-btn rw-trade-btn--sell rw-ticket-sell" title="Sell">Sell</button>
                </div>
                <button type="button" class="rw-tp-open" data-rw-tp-open aria-label="Trade settings"><b></b><small></small></button>
                <div class="rw-foot__qty rw-qty rw-qty--fxr" role="group" aria-label="Order quantity">
                  <input
                    id="rw-order-qty"
                    class="rw-qty__field"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value="1"
                    placeholder="Quantity"
                    inputmode="numeric"
                    data-rw-order-qty
                    autocomplete="off"
                    aria-label="Quantity"
                  />
                </div>
                <div class="rw-order-type" data-rw-order-type-ui>
                  <select class="rw-order-type__native" data-rw-order-type aria-label="Order type" tabindex="-1">
                    <option value="market">Market</option>
                    <option value="limit">Limit</option>
                    <option value="stop">Stop</option>
                  </select>
                  <button
                    type="button"
                    class="rw-order-type__btn"
                    data-rw-order-type-btn
                    aria-haspopup="listbox"
                    aria-expanded="false"
                    aria-label="Order type"
                  >
                    <span class="rw-order-type__value" data-rw-order-type-label>Market</span>
                    <span class="rw-order-type__caret" aria-hidden="true">${icons.chevronDown}</span>
                  </button>
                  <div class="rw-order-type__menu" role="listbox" aria-label="Order type" data-rw-order-type-menu hidden>
                    ${[
                      { value: 'market', label: 'Market', hint: 'Fill instantly at market price' },
                      { value: 'limit', label: 'Limit', hint: 'Rest an order at a better price' },
                      { value: 'stop', label: 'Stop', hint: 'Trigger once price breaks out' },
                    ]
                      .map(
                        (opt) => `<button
                      type="button"
                      class="rw-order-type__opt"
                      role="option"
                      data-rw-order-type-opt="${opt.value}"
                      aria-selected="${opt.value === 'market' ? 'true' : 'false'}"
                    >
                      <span class="rw-order-type__opt-main">
                        <span class="rw-order-type__opt-label">${opt.label}</span>
                        <span class="rw-order-type__opt-hint">${opt.hint}</span>
                      </span>
                      <span class="rw-order-type__check" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8.5 3 3 6-6"></path></svg></span>
                    </button>`,
                      )
                      .join('')}
                  </div>
                </div>
                <button
                  type="button"
                  class="rw-scalper-mode-btn"
                  data-rw-scalper-mode
                  data-scalper-tooltip="Scalper mode: off"
                  aria-label="Open Scalper mode settings"
                  aria-haspopup="dialog"
                ><span class="rw-scalper-mode-btn__ico" aria-hidden="true"></span></button>
              </div>
              <span class="rw-trade-bar__spacer" aria-hidden="true"></span>
              <div class="rw-trade-bar__replay-slot" data-rw-replay-footer-slot></div>
              <div class="rw-desk-when" data-rw-when></div>
            </div>
          </div>
          <div class="rw-desk-strip">
            <div data-rw-ob-tabs></div>
            <div class="rw-desk-strip__result rw-desk-strip__result--closed"><span>Closed result</span><span class="rw-trade-stats__val rw-rp">$0.00</span></div>
            <div class="rw-desk-strip__result"><span>Open result</span><span class="rw-trade-stats__val rw-up">$0.00</span></div>
              <div class="rw-trade-stats" data-rw-trade-stats>
                <button
                  type="button"
                  class="rw-trade-stats__trigger"
                  data-rw-trade-stats-trigger
                  aria-haspopup="true"
                  aria-expanded="false"
                  title="Account balance and P&amp;L"
                ><span class="rw-trade-stats__trigger-ico" aria-hidden="true">${icons.wallet}</span><span class="rw-trade-stats__val rw-bal">—</span></button>
                <div class="rw-trade-stats__popover" data-rw-trade-stats-popover hidden>
                  <div class="rw-trade-stats__popover-row">
                    <span class="rw-trade-stats__lbl rw-trade-stats__lbl--head">Equity</span>
                    <span class="rw-trade-stats__val rw-bal">—</span>
                  </div>
                  <div class="rw-trade-stats__popover-row">
                    <span class="rw-trade-stats__lbl">Realized PnL</span>
                    <span class="rw-trade-stats__val rw-rp">$0.00</span>
                  </div>
                  <div class="rw-trade-stats__popover-row">
                    <span class="rw-trade-stats__lbl">Unrealized PnL</span>
                    <span class="rw-trade-stats__val rw-up">$0.00</span>
                  </div>
                </div>
              </div>
              <div class="rw-trade-bar__actions">
                <button type="button" class="rw-view-toggle__btn rw-view-toggle__btn--active" data-rw-trade-dock-toggle aria-expanded="false" title="Open trade panel" aria-label="Open trade panel">${icons.chevronUp}</button>
              </div>
          </div>
          <section class="rw-order-book" data-rw-order-book aria-label="Positions and orders"></section>
        </div>
      </div>
      <dialog class="rw-partial-close-dialog" data-rw-partial-close-dialog aria-label="Take partials"></dialog>
      <section class="rw-pine-dock" data-rw-pine-dock hidden aria-label="Pine Editor"></section>
      <footer class="rw-foot">
        <div class="rw-foot__bar">
          <div class="rw-foot__panels">
            <button type="button">Stock Screener</button>
            <button type="button" data-rw-foot-pine-editor>Pine Editor</button>
            <button type="button" data-rw-focus-replay>Strategy Tester</button>
            <button type="button">Trading Panel</button>
          </div>
          <div class="rw-foot__stats">
            <span><span class="rw-lbl">Balance</span><span class="rw-bal"></span></span>
            <span><span class="rw-lbl">Realized</span><span class="rw-rp">$0.00</span></span>
            <span><span class="rw-lbl">Unrealized</span><span class="rw-up">$0.00</span></span>
          </div>
        </div>
      </footer>
      <dialog class="rw-foot-goto-dlg" data-rw-foot-goto-dialog aria-labelledby="rw-foot-goto-title">
        <div class="rw-foot-goto-panel">
          <div class="rw-foot-goto-panel__head">
            <span id="rw-foot-goto-title">Go to date</span>
            <button type="button" class="rw-foot-goto-panel__x" data-rw-foot-goto-close aria-label="Close">×</button>
          </div>
          <p class="rw-foot-goto-panel__hint">Scroll the chart so this date is visible (local time; does not change replay position).</p>
          <label class="rw-foot-goto-panel__field">
            <span class="rw-foot-goto-panel__lbl">Date</span>
            <input type="date" class="rw-foot-goto-panel__input" data-rw-foot-goto-date />
          </label>
          <div class="rw-foot-goto-panel__foot">
            <button type="button" class="rw-foot-goto__btn" data-rw-foot-goto-cancel>Cancel</button>
            <button type="button" class="rw-foot-goto__btn rw-foot-goto__btn--primary" data-rw-foot-goto-ok>Go</button>
          </div>
        </div>
      </dialog>
      <dialog class="rw-replay-date-panel-dlg" data-rw-replay-date-dialog aria-labelledby="rw-replay-date-dlg-title">
        <div class="rw-replay-date-panel">
          <div class="rw-replay-date-panel__head">
            <span class="rw-replay-date-panel__title" id="rw-replay-date-dlg-title">Select date</span>
            <button type="button" class="rw-replay-date-panel__x" data-rw-replay-date-panel-close aria-label="Close">×</button>
          </div>
          <p class="rw-replay-date-panel__hint">Jump replay to the last bar on or before this moment (local time).</p>
          <div class="rw-replay-date-panel__inputs">
            <label class="rw-replay-date-panel__field">
              <input type="date" class="rw-replay-date-panel__input" data-rw-replay-date-input />
              <span class="rw-replay-date-panel__field-ico" aria-hidden="true">${icons.calendar}</span>
            </label>
            <label class="rw-replay-date-panel__field">
              <input type="time" class="rw-replay-date-panel__input" value="00:00" step="60" data-rw-replay-time-input />
              <span class="rw-replay-date-panel__field-ico" aria-hidden="true">${icons.clock}</span>
            </label>
          </div>
          <div class="rw-replay-date-panel__cal">
            <div class="rw-replay-cal__nav">
              <button type="button" class="rw-replay-cal__nav-btn" data-rw-replay-cal-prev aria-label="Previous month">‹</button>
              <span class="rw-replay-cal__title" data-rw-replay-cal-title></span>
              <button type="button" class="rw-replay-cal__nav-btn" data-rw-replay-cal-next aria-label="Next month">›</button>
            </div>
            <div class="rw-replay-cal__week" aria-hidden="true">Mo Tu We Th Fr Sa Su</div>
            <div class="rw-replay-cal__grid" data-rw-replay-cal-grid></div>
          </div>
          <button type="button" class="rw-replay-date-panel__first" data-rw-replay-date-first>Select the first available day</button>
          <div class="rw-replay-date-panel__foot">
            <button type="button" class="rw-replay-date-dlg__btn" data-rw-replay-date-cancel>Cancel</button>
            <button type="button" class="rw-replay-date-dlg__btn rw-replay-date-dlg__btn--primary" data-rw-replay-date-ok>Select</button>
          </div>
        </div>
      </dialog>
      <dialog class="rw-replay-hub-dlg" id="rw-replay-hub-dialog" data-rw-replay-hub-dialog aria-labelledby="rw-replay-hub-title">
        <div class="rw-replay-hub">
          <div class="rw-replay-hub__head">
            <div class="rw-replay-hub__brand">
              <span class="rw-replay-hub__brand-ico" aria-hidden="true">${replayIco}</span>
              <h2 class="rw-replay-hub__title" id="rw-replay-hub-title">Bar Replay</h2>
            </div>
            <button type="button" class="rw-replay-hub__x" data-rw-replay-hub-close aria-label="Close">×</button>
          </div>
          <p class="rw-replay-hub__hint">Choose where playback should begin. The chart stays visible behind this panel.</p>
          <div class="rw-replay-hub__grid" role="menu" aria-label="Select starting point">
            <button type="button" role="menuitem" class="rw-replay-hub__card rw-replay-hub__card--active" data-rw-replay-start="bar">
              <span class="rw-replay-hub__card-ico" aria-hidden="true">${icons.replayBarSelect}</span>
              <span class="rw-replay-hub__card-label">Select bar</span>
              <span class="rw-replay-hub__card-desc">Click a candle on the chart</span>
            </button>
            <button type="button" role="menuitem" class="rw-replay-hub__card" data-rw-replay-start="date">
              <span class="rw-replay-hub__card-ico" aria-hidden="true">${icons.calendar}</span>
              <span class="rw-replay-hub__card-label">Pick a date</span>
              <span class="rw-replay-hub__card-desc">Jump to a date and time</span>
            </button>
            <button type="button" role="menuitem" class="rw-replay-hub__card" data-rw-replay-start="first">
              <span class="rw-replay-hub__card-ico" aria-hidden="true">${icons.replayFlag}</span>
              <span class="rw-replay-hub__card-label">First bar</span>
              <span class="rw-replay-hub__card-desc">Start of loaded history</span>
            </button>
            <button type="button" role="menuitem" class="rw-replay-hub__card" data-rw-replay-start="random">
              <span class="rw-replay-hub__card-ico" aria-hidden="true">${icons.replayDice}</span>
              <span class="rw-replay-hub__card-label">Random bar</span>
              <span class="rw-replay-hub__card-desc">Surprise starting point</span>
            </button>
          </div>
        </div>
      </dialog>
      <dialog id="rw-symbol-search-dlg" class="rw-symsearch-dlg" aria-labelledby="rw-symsearch-title"></dialog>
    </div>
  `),
  )

  host.setAttribute('data-chart-theme', uiChartTheme)

  const symbolToolbarLabel = host.querySelector('[data-rw-symbol-toolbar-label]') as HTMLElement | null

  const subbarHeadEl = host.querySelector('.rw-subbar__head') as HTMLElement | null
  const indicatorBarEl = host.querySelector('[data-rw-indicator-bar]') as HTMLElement
  const chartVolEl = host.querySelector('.rw-chart-vol') as HTMLElement
  const dataBanner = host.querySelector('.rw-data-banner') as HTMLElement | null
  const propBannerEl = host.querySelector('[data-rw-prop-banner]') as HTMLElement | null
  const replayNoticeEl = host.querySelector('[data-rw-replay-notice]') as HTMLElement | null
  const feedPillEl = host.querySelector('[data-rw-feed-pill]') as HTMLElement | null
  let marketHealth: MarketDataHealth | null = null

  function applyFeedUi(opts: {
    symbol: string
    dataSource?: string
    barCount?: number
    timeframe?: string
    loading?: boolean
    emptyDateRange?: boolean
    loadFailed?: boolean
  }) {
    const status = resolveFeedStatus({
      ...opts,
      health: marketHealth,
      isProd: import.meta.env.PROD,
    })

    if (feedPillEl) {
      feedPillEl.hidden = false
      feedPillEl.className = `rw-feed-pill ${status.pillClass}`
      feedPillEl.textContent = status.pillLabel
      feedPillEl.title = status.tooltip
      feedPillEl.setAttribute('aria-label', `Data feed: ${status.pillLabel}`)
    }

    if (dataBanner) {
      const base = 'rw-data-banner rw-data-banner--feed'
      dataBanner.className = status.bannerClass ? `${base} ${status.bannerClass}` : base
      dataBanner.hidden = !status.showBanner
      dataBanner.textContent = status.showBanner ? status.bannerMessage : ''
    }
  }

  let replayNoticeCleanup: (() => void) | null = null
  let replayToastTimer: number | null = null
  let replayToastFadeTimer: number | null = null

  function hideReplayNotice() {
    replayNoticeCleanup?.()
    replayNoticeCleanup = null
    if (!replayNoticeEl) return
    replayNoticeEl.hidden = true
    replayNoticeEl.textContent = ''
    replayNoticeEl.replaceChildren()
  }

  function showReplayNotice(message: string) {
    if (!replayNoticeEl) return
    hideReplayNotice()
    replayNoticeEl.hidden = false
    replayNoticeEl.textContent = message
  }

  function clearReplayToastTimers() {
    if (replayToastTimer != null) window.clearTimeout(replayToastTimer)
    if (replayToastFadeTimer != null) window.clearTimeout(replayToastFadeTimer)
    replayToastTimer = null
    replayToastFadeTimer = null
  }

  function hideReplayToast(toast: HTMLElement, fade: boolean) {
    clearReplayToastTimers()
    if (!fade) {
      toast.classList.remove('rw-chart-toast--out')
      toast.classList.remove('rw-chart-toast--enter')
      toast.hidden = true
      return
    }
    toast.classList.add('rw-chart-toast--out')
    replayToastFadeTimer = window.setTimeout(() => {
      toast.hidden = true
      toast.classList.remove('rw-chart-toast--out')
      replayToastFadeTimer = null
    }, 700)
  }

  function ensureChartToast(): HTMLElement {
    let toast = chartHost.querySelector('[data-rw-chart-toast]') as HTMLElement | null
    if (!toast) {
      toast = document.createElement('div')
      toast.className = 'rw-chart-toast'
      toast.dataset.rwChartToast = ''
      toast.setAttribute('role', 'status')
      toast.setAttribute('aria-live', 'polite')
      chartHost.appendChild(toast)
    }
    return toast
  }

  function chartToastCloseButton(toast: HTMLElement): HTMLButtonElement {
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'rw-chart-toast__close'
    close.setAttribute('aria-label', 'Dismiss')
    close.textContent = '×'
    close.addEventListener('click', (event) => {
      event.stopPropagation()
      hideReplayToast(toast, false)
    })
    return close
  }

  function revealChartToast(toast: HTMLElement, holdMs: number) {
    toast.classList.add('rw-chart-toast--enter')
    toast.hidden = false
    // Force layout so removing the class animates the slide-up instead of snapping.
    void toast.offsetHeight
    toast.classList.remove('rw-chart-toast--enter')
    replayToastTimer = window.setTimeout(() => {
      replayToastTimer = null
      hideReplayToast(toast, true)
    }, holdMs)
  }

  function showReplayToast(
    message: string,
    tone: 'success' | 'error' = 'success',
    align: 'right' | 'left' = 'right',
  ) {
    const toast = ensureChartToast()
    clearReplayToastTimers()
    toast.className = `rw-chart-toast rw-chart-toast--${tone}${align === 'left' ? ' rw-chart-toast--left' : ''}`
    toast.replaceChildren()
    if (tone === 'error') {
      const title = document.createElement('div')
      title.className = 'rw-chart-toast__title'
      title.textContent = 'Order Error'
      const body = document.createElement('div')
      body.className = 'rw-chart-toast__msg'
      body.textContent = message
      toast.append(chartToastCloseButton(toast), title, body)
    } else {
      toast.textContent = message
    }
    revealChartToast(toast, tone === 'error' ? 3800 : 2800)
  }

  /**
   * Trade events use a card layout (check badge, title, detail line) so fills and
   * bracket edits read as confirmations rather than plain status text.
   */
  function showChartCardToast(spec: {
    title: string
    detail?: (HTMLElement | string)[]
    symbol?: string
    tone?: 'fill' | 'update'
  }) {
    const toast = ensureChartToast()
    clearReplayToastTimers()
    toast.className = `rw-chart-toast rw-chart-toast--card rw-chart-toast--${spec.tone ?? 'update'}`
    toast.replaceChildren()

    const badge = document.createElement('span')
    badge.className = 'rw-chart-toast__badge'
    badge.setAttribute('aria-hidden', 'true')
    badge.innerHTML =
      '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.5l3.1 3.1 6.5-6.9" /></svg>'

    const content = document.createElement('div')
    content.className = 'rw-chart-toast__content'
    const title = document.createElement('div')
    title.className = 'rw-chart-toast__title'
    title.textContent = spec.title
    content.append(title)
    if (spec.symbol) {
      const pill = document.createElement('span')
      pill.className = 'rw-chart-toast__symbol'
      pill.textContent = spec.symbol
      content.append(pill)
    }
    if (spec.detail?.length) {
      const msg = document.createElement('div')
      msg.className = 'rw-chart-toast__msg'
      msg.append(...spec.detail)
      content.append(msg)
    }

    toast.append(badge, content, chartToastCloseButton(toast))
    revealChartToast(toast, 3200)
  }

  /** Market fills report side, size and price the way the broker ticket would. */
  function showMarketFillToast(
    direction: 'long' | 'short',
    qty: number,
    price: number,
    symbol: string,
  ) {
    const side = document.createElement('strong')
    side.className = `rw-chart-toast__side rw-chart-toast__side--${direction}`
    side.textContent = direction === 'long' ? 'Buy' : 'Sell'
    showChartCardToast({
      tone: 'fill',
      title: 'Market order executed on',
      symbol: formatDisplaySymbol(symbol),
      detail: [side, ` ${Number(qty.toFixed(2))} at ${formatSessionPrice(price)}`],
    })
  }

  /** Bracket edits distinguish a first-time level from a move, and always name the price. */
  function showExitLevelToast(
    kind: 'take_profit' | 'stop_loss',
    isNew: boolean,
    price: number,
  ) {
    const label = kind === 'take_profit' ? 'Take profit' : 'Stop loss'
    showChartCardToast({
      title: isNew ? 'Order Added' : 'Position Updated',
      detail: [`${label} ${isNew ? 'added at' : 'moved to'} ${formatSessionPrice(price)}!`],
    })
  }

  /** Failures belong in the chart footer toast; the header banner stays for informational notices. */
  function showReplayError(message: string) {
    showReplayToast(message, 'error')
  }

  /** Buy/Sell ticket failures show above the order bar on the left. */
  function showOrderTicketError(message: string) {
    showReplayToast(message, 'error', 'left')
  }

  function showChartEmptyState(message: string) {
    let el = chartHost.querySelector('[data-rw-chart-empty]') as HTMLElement | null
    if (!el) {
      el = document.createElement('div')
      el.className = 'rw-chart-empty'
      el.dataset.rwChartEmpty = ''
      el.setAttribute('role', 'status')
      chartHost.append(el)
    }
    el.textContent = message
    el.hidden = false
    chartTv.hidden = true
    chartHost.classList.remove('rw-chart-host--tv')
  }

  function hideChartEmptyState() {
    const el = chartHost.querySelector('[data-rw-chart-empty]') as HTMLElement | null
    if (el) el.hidden = true
  }

  function noDataMessage(hasSessionDates: boolean): string {
    const rangeHint =
      hasSessionDates && activeSession.startDate && activeSession.endDate
        ? ` (${activeSession.startDate} – ${activeSession.endDate})`
        : ''
    return hasSessionDates
      ? `No bars available for the selected session range${rangeHint}. Adjust start/end dates or check the data feed.`
      : `No bars for ${symUi}. Check the data feed or session import.`
  }

  async function abortChartNoData(hasSessionDates: boolean) {
    const msg = noDataMessage(hasSessionDates)
    showChartEmptyState(msg)
    showReplayError(msg)
    if (subbarHeadEl) subbarHeadEl.innerHTML = `<span style="color:#787b86">${msg}</span>`
    chartVolEl.innerHTML = ''
    if (replayStatusEl) replayStatusEl.textContent = 'Replay · no data'
    await endBootLoading(true)
  }

  function showReplayNoticeAction(
    message: string,
    actionLabel: string,
    onAction: () => void,
  ) {
    if (!replayNoticeEl) return
    hideReplayNotice()
    replayNoticeEl.hidden = false
    replayNoticeEl.append(document.createTextNode(`${message} `))
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'rw-replay-notice__action'
    btn.textContent = actionLabel
    const handler = () => {
      hideReplayNotice()
      onAction()
    }
    btn.addEventListener('click', handler)
    replayNoticeCleanup = () => btn.removeEventListener('click', handler)
    replayNoticeEl.append(btn)
  }

  const chartHost = host.querySelector('.rw-chart-host') as HTMLElement
  // Drop any leftover white axis-cover strips from earlier hairline experiments.
  host.querySelectorAll('[data-rw-axis-hairline-cover], #rw-tv-axis-hairline-cover').forEach((el) => {
    el.remove()
  })
  const chartCanvas = host.querySelector('.rw-chart-canvas') as HTMLElement
  const chartLwc = host.querySelector('.rw-chart-lwc') as HTMLElement
  const chartTv = host.querySelector('.rw-chart-tv') as HTMLElement
  const selectBarOverlay = host.querySelector('[data-rw-select-bar-overlay]') as HTMLElement | null
  const replayMaskOverlay = host.querySelector('[data-rw-replay-mask-overlay]') as HTMLElement | null
  const selectBarTimeFlyout = host.querySelector('[data-rw-select-bar-time-flyout]') as HTMLElement | null
  /** Clear stale overlay CSS from a prior scissors/mask session (HMR or back navigation). */
  function resetChartOverlays() {
    if (selectBarOverlay) {
      selectBarOverlay.hidden = true
      selectBarOverlay.classList.remove(
        'rw-select-bar-overlay--active',
        'rw-select-bar-overlay--pointer-in',
        'rw-select-bar-overlay--over-legend',
      )
      selectBarOverlay.setAttribute('aria-hidden', 'true')
      for (const prop of [
        '--sx',
        '--sy',
        '--sb-top',
        '--sb-bottom',
        '--sb-right',
        '--sb-left',
        '--sb-wash-bottom',
        '--sb-blur-bottom',
        '--sb-hit-bottom',
        '--sb-legend-notch-w',
        '--sb-legend-notch-h',
        '--sb-past-end-left',
      ]) {
        selectBarOverlay.style.removeProperty(prop)
      }
    }
    if (selectBarTimeFlyout) {
      selectBarTimeFlyout.hidden = true
      selectBarTimeFlyout.classList.remove('rw-select-bar-overlay--pointer-in')
      selectBarTimeFlyout.setAttribute('aria-hidden', 'true')
    }
    if (replayMaskOverlay) {
      replayMaskOverlay.hidden = true
      replayMaskOverlay.setAttribute('aria-hidden', 'true')
      replayMaskOverlay.style.removeProperty('--sx')
      for (const prop of ['--sb-top', '--sb-bottom', '--sb-left', '--sb-right']) {
        replayMaskOverlay.style.removeProperty(prop)
      }
    }
    chartCanvas?.style.removeProperty('--rw-sb-sx')
  }
  resetChartOverlays()
  const selectBarTimeEl = host.querySelector('[data-rw-select-bar-time]') as HTMLElement | null
  /** Opens the on-chart bar picker — the dock's only starting-point control. */
  const btnPickBarChart = host.querySelector('[data-rw-replay-pick-bar]') as HTMLButtonElement | null
  const replayIntervalBtn = host.querySelector('[data-rw-replay-interval-toggle]') as HTMLButtonElement | null
  // Lives in the replay interval menu's header, which is portaled to <body>.
  const replaySyncTfRow = document.createElement('div')
  replaySyncTfRow.className = 'rw-intmenu__sync'
  replaySyncTfRow.innerHTML = `<span class="rw-intmenu__sync-label">Sync with chart</span><button
      type="button"
      class="app-switch"
      data-rw-replay-sync-tf
      role="switch"
      aria-checked="false"
      title="Sync timeframe (Alt + 6)"
      aria-label="Sync with chart"
    ></button>`
  const replaySyncTfBtn = replaySyncTfRow.querySelector('[data-rw-replay-sync-tf]') as HTMLButtonElement | null
  const qtyInput = host.querySelector('[data-rw-order-qty]') as HTMLInputElement | null
  const orderTypeSelect = host.querySelector('[data-rw-order-type]') as HTMLSelectElement | null
  const ticketBuy = host.querySelector('.rw-ticket-buy') as HTMLButtonElement
  const ticketSell = host.querySelector('.rw-ticket-sell') as HTMLButtonElement
  const btnTradeStatsTrigger = host.querySelector('[data-rw-trade-stats-trigger]') as HTMLButtonElement | null
  const tradeStatsPopoverEl = host.querySelector('[data-rw-trade-stats-popover]') as HTMLElement | null
  const btnScalperMode = host.querySelector('[data-rw-scalper-mode]') as HTMLButtonElement | null
  const sessionPositionEl: HTMLElement | null = null
  const clockEl = host.querySelector('.rw-foot__clock') as HTMLElement | null
  const btnHome = host.querySelector('.rw-top__home') as HTMLButtonElement | null
  const btnChartBack = host.querySelector('[data-rw-chart-back]') as HTMLButtonElement | null
  const intervalPill = host.querySelector('.rw-interval-pill') as HTMLButtonElement
  const intervalFavsEl = host.querySelector('[data-rw-interval-favs]') as HTMLElement | null
  const btnIndicators = host.querySelector('.rw-indicators-btn') as HTMLButtonElement | null
  const sidePanel: SidePanelApi | null = null
  const journalStatsEl: HTMLElement | null = null
  const journalTradesEl: HTMLElement | null = null
  const btnJournalExport: HTMLButtonElement | null = null
  const backtestState = { result: null as BacktestResult | null, highlightTradeNum: undefined as number | undefined }

  function paintSymbolPanel(symbol: string, _feed: string) {
    const m = symbolPanelMeta(symbol)
    currentFullName = m.fullName
    if (symbolToolbarLabel) symbolToolbarLabel.textContent = formatLegendSymbol(symbol, m.fullName)
  }

  let switchChartSymbolImpl: ((symbol: string) => void) | null = null
  let pendingSymbolPick: string | null = null
  /** Refuses a market change that would price the open trades on another market's candles. */
  let symbolSwitchBlocked: ((symbol: string) => boolean) | null = null

  function applySymbolPick(symbol: string) {
    const s = symbol.trim().toUpperCase()
    if (!s || symbolSwitchBlocked?.(s)) return
    if (switchChartSymbolImpl) switchChartSymbolImpl(s)
    else pendingSymbolPick = s
    // No-op unless the layout's Symbol sync is on.
    chartSplitGrid?.setSymbol(s)
    opts?.onSymbolChange?.(s)
  }
  const rwRoot = host.querySelector('.rw-root') as HTMLElement
  const btnThemeToggle = host.querySelector('.rw-theme-toggle') as HTMLButtonElement | null
  const btnTopSettings = host.querySelector('[data-rw-top-settings]') as HTMLButtonElement | null
  const btnTopSnapshot = host.querySelector('[data-rw-top-snapshot]') as HTMLButtonElement | null
  const btnTopFullscreen = host.querySelector('[data-rw-top-fullscreen]') as HTMLButtonElement | null
  const btnHeaderGoTo = host.querySelector('[data-rw-header-goto]') as HTMLButtonElement | null
  const btnNewLayout = host.querySelector('[data-rw-new-layout]') as HTMLButtonElement | null
  const btnLayoutName = host.querySelector('[data-rw-layout-name]') as HTMLButtonElement | null
  const btnReplayLaunch = host.querySelector('[data-rw-replay-launch]') as HTMLButtonElement | null
  let replayGoToMenu: ReplayGoToMenuApi | null = null
  let replayGoToMenuAnchor: HTMLElement | null = null
  let replayGoToSettings: ReplayGoToSettingsApi | null = null

  // Chart layouts. Declared up here rather than beside their handlers because the header
  // button definitions read `activeLayout` while the widget is being constructed.
  let chartLayoutMenu: ChartLayoutMenuApi | null = null
  let chartLayoutMenuAnchor: HTMLElement | null = null
  let chartLayoutsModal: ChartLayoutsModalApi | null = null
  let chartLayoutNameDialog: ChartLayoutNameDialogApi | null = null
  let chartLayoutSetupMenu: ChartLayoutSetupMenuApi | null = null
  let chartLayoutSetupAnchor: HTMLElement | null = null
  let chartSplitGrid: ChartSplitGridApi | null = null
  /** The single header and footer a split layout shows in place of per-pane chrome. */
  let chartSplitChrome: ChartSplitChromeApi | null = null
  let chartSplitChartTypeMenu: ChartTypeMenuApi | null = null
  let chartSplitSnapshotMenu: ChartSnapshotMenuApi | null = null
  let activeLayout: ChartLayoutRecord | null =
    (activeChartLayoutId() ? getChartLayout(activeChartLayoutId()!) : null) ??
    listChartLayouts()[0] ??
    null
  /** Unsaved changes since the last save — greys the menu's Save row when false. */
  let chartLayoutDirty = false
  /** Split arrangement id; the chip's square icon renders it. */
  let activeChartSplit: string = allowedChartSplit(activeLayout?.split ?? DEFAULT_SPLIT_LAYOUT)
  let activeChartSync: ChartLayoutSync = activeLayout?.sync ?? { ...DEFAULT_CHART_LAYOUT_SYNC }

  function getReplayLaunchButtons(): HTMLElement[] {
    const out: HTMLElement[] = []
    if (btnReplayLaunch && !btnReplayLaunch.classList.contains('rw-top-btn--tv-header')) {
      out.push(btnReplayLaunch)
    }
    const tv = state.tvChart?.getHeaderButton('replay')
    if (tv) out.push(tv)
    return out
  }

  function getBacktestLaunchButtons(): HTMLElement[] {
    const out: HTMLElement[] = []
    const topBtn = host.querySelector('.rw-backtest-launch') as HTMLButtonElement | null
    if (topBtn && !topBtn.classList.contains('rw-top-btn--tv-header')) out.push(topBtn)
    return out
  }
  const replayDock = host.querySelector('[data-rw-replay-dock]') as HTMLElement | null
  const replaySpeed = host.querySelector('[data-rw-replay-speed]') as HTMLInputElement | null
  const replaySpeedBtn = host.querySelector('[data-rw-replay-speed-btn]') as HTMLButtonElement | null
  const replaySpeedLabelEl = host.querySelector('[data-rw-replay-speed-label]') as HTMLElement | null
  const replaySpeedWrap = host.querySelector('[data-rw-replay-speed-wrap]') as HTMLElement | null
  const replaySpeedMenu = host.querySelector('[data-rw-replay-speed-menu]') as HTMLElement | null
  const replaySpeedBubble = host.querySelector('[data-rw-replay-speed-bubble]') as HTMLElement | null
  const replaySpeedDown = host.querySelector('[data-rw-replay-speed-down]') as HTMLButtonElement | null
  const replaySpeedUp = host.querySelector('[data-rw-replay-speed-up]') as HTMLButtonElement | null
  const replayClearFilterBtn = host.querySelector('[data-rw-replay-clear-filter]') as HTMLButtonElement | null
  const replayHubDialog = host.querySelector('[data-rw-replay-hub-dialog]') as HTMLDialogElement | null
  const btnReplayHubClose = host.querySelector('[data-rw-replay-hub-close]') as HTMLButtonElement | null
  const chartLoadingEl = host.querySelector('[data-rw-chart-loading]') as HTMLElement | null
  const chartLoadingText = host.querySelector('[data-rw-chart-loading-text]') as HTMLElement | null
  const chartLoadingMeta = host.querySelector('[data-rw-chart-loading-meta]') as HTMLElement | null
  const chartLoadingBar = host.querySelector('[data-rw-chart-loading-bar]') as HTMLElement | null
  const chartLoadingBarWrap = host.querySelector('[data-rw-chart-loading-bar-wrap]') as HTMLElement | null
  const chartLoadingSpinner = host.querySelector('.rw-chart-loading__spinner') as HTMLElement | null
  let chartLoadingDepth = 0
  let bootLoadingActive = false
  let bootLoadingFinished = false
  let bootLoadingWatchdog: ReturnType<typeof setTimeout> | null = null
  let bootLoadingEndInFlight: Promise<void> | null = null

  // One steady message for the whole boot; progress still advances for the aria value.
  const BOOT_LOAD_STEPS = [
    { label: 'Setting up the chart', progress: 18 },
    { label: 'Setting up the chart', progress: 42 },
    { label: 'Setting up the chart', progress: 74 },
    { label: 'Setting up the chart', progress: 94 },
  ] as const
  /** Keep in sync with the `.rw-chart-loading--boot` opacity transition in workspace.css. */
  const BOOT_FADE_MS = 180

  function setBootLoadStep(index: number) {
    const step = BOOT_LOAD_STEPS[Math.min(Math.max(index, 0), BOOT_LOAD_STEPS.length - 1)]
    if (chartLoadingText) chartLoadingText.textContent = step.label
    if (chartLoadingBar) chartLoadingBar.style.width = `${step.progress}%`
    chartLoadingBarWrap?.setAttribute('aria-valuenow', String(step.progress))
  }

  function clearBootLoadingWatchdog() {
    if (bootLoadingWatchdog) {
      clearTimeout(bootLoadingWatchdog)
      bootLoadingWatchdog = null
    }
  }

  function beginBootLoading() {
    if (!chartLoadingEl) return
    bootLoadingFinished = false
    clearBootLoadingWatchdog()
    bootLoadingActive = true
    chartLoadingDepth = 1
    chartLoadingEl.hidden = false
    chartLoadingEl.classList.add('rw-chart-loading--boot')
    chartLoadingEl.classList.remove('rw-chart-loading--overlay', 'rw-chart-loading--leaving')
    chartLoadingEl.setAttribute('aria-busy', 'true')
    rwRoot.classList.add('rw-root--booting')
    if (chartLoadingSpinner) chartLoadingSpinner.hidden = true
    if (chartLoadingMeta) {
      chartLoadingMeta.hidden = true
      chartLoadingMeta.innerHTML = ''
    }
    setBootLoadStep(0)
    bootLoadingWatchdog = window.setTimeout(() => {
      bootLoadingWatchdog = null
      void endBootLoading(true)
    }, 45_000)
  }

  async function endBootLoading(force = false) {
    if (!chartLoadingEl) return
    if (bootLoadingEndInFlight) {
      await bootLoadingEndInFlight
      if (bootLoadingFinished && !force) return
    }
    const bootVisible =
      bootLoadingActive ||
      !chartLoadingEl.hidden ||
      chartLoadingEl.classList.contains('rw-chart-loading--boot')
    if (!bootVisible && !force) return
    if (bootLoadingFinished && !force) return

    bootLoadingEndInFlight = (async () => {
      clearBootLoadingWatchdog()
      setBootLoadStep(BOOT_LOAD_STEPS.length - 1)
      if (chartLoadingBar) chartLoadingBar.style.width = '100%'
      chartLoadingBarWrap?.setAttribute('aria-valuenow', '100')
      await new Promise<void>((resolve) => window.setTimeout(resolve, 120))
      if (!force && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        chartLoadingEl!.classList.add('rw-chart-loading--leaving')
        await new Promise<void>((resolve) => window.setTimeout(resolve, BOOT_FADE_MS))
      }
      bootLoadingActive = false
      chartLoadingDepth = 0
      chartLoadingEl!.hidden = true
      chartLoadingEl!.classList.remove('rw-chart-loading--boot', 'rw-chart-loading--leaving')
      chartLoadingEl!.setAttribute('aria-busy', 'false')
      rwRoot.classList.remove('rw-root--booting')
      bootLoadingFinished = true
    })()

    try {
      await bootLoadingEndInFlight
    } finally {
      bootLoadingEndInFlight = null
    }
  }

  /** Hide the boot splash once the chart has data on screen (safe to call multiple times). */
  async function dismissBootAfterPaint() {
    if (bootLoadingFinished || state.disposed) return
    setBootLoadStep(3)
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    await endBootLoading()
  }

  type ChartLoadingOpts =
    | string
    | { kind: 'session'; session: SessionCreatedPayload; symbol: string; balance: number }

  function setChartLoading(active: boolean, opts: ChartLoadingOpts = 'Loading chart…') {
    if (!chartLoadingEl) return
    if (bootLoadingActive && active) return
    chartLoadingDepth += active ? 1 : -1
    if (chartLoadingDepth < 0) chartLoadingDepth = 0
    const on = chartLoadingDepth > 0
    chartLoadingEl.hidden = !on
    chartLoadingEl.setAttribute('aria-busy', on ? 'true' : 'false')
    chartLoadingEl.classList.toggle('rw-chart-loading--overlay', on)
    chartLoadingEl.classList.remove('rw-chart-loading--boot')
    if (chartLoadingSpinner) chartLoadingSpinner.hidden = !on
    if (typeof opts === 'string') {
      if (chartLoadingText) chartLoadingText.textContent = opts
      if (chartLoadingMeta) {
        chartLoadingMeta.hidden = true
        chartLoadingMeta.innerHTML = ''
      }
      return
    }
    if (chartLoadingText) chartLoadingText.textContent = 'Loading session…'
    if (chartLoadingMeta) {
      chartLoadingMeta.hidden = false
      chartLoadingMeta.innerHTML = sessionLoadingDetailsHtml(opts.session, opts.symbol, opts.balance)
    }
  }

  function forceClearChartLoading() {
    if (!chartLoadingEl) return
    chartLoadingDepth = 0
    chartLoadingEl.hidden = true
    chartLoadingEl.setAttribute('aria-busy', 'false')
    chartLoadingEl.classList.remove('rw-chart-loading--overlay')
    if (chartLoadingSpinner) chartLoadingSpinner.hidden = true
  }

  const btnReplayDockDrag = host.querySelector('[data-rw-replay-drag]') as HTMLButtonElement | null
  const btnReplayDockPin = host.querySelector('[data-rw-replay-pin]') as HTMLButtonElement | null
  const replayFooterSlot = host.querySelector('[data-rw-replay-footer-slot]') as HTMLElement | null
  const REPLAY_DOCK_PINNED_KEY = 'rw.replayDock.pinned'
  let replayDockPinned = false
  /** Where the floating dock lives on the chart, so unpinning can put it back. */
  const replayDockHome = replayDock
    ? { parent: replayDock.parentElement, next: replayDock.nextSibling }
    : null

  const REPLAY_DOCK_POS_KEY = 'rw.replayDock.pos'

  type ReplayDockPos = { left: number; top: number }

  function readSavedReplayDockPos(): ReplayDockPos | null {
    try {
      const raw = sessionStorage.getItem(REPLAY_DOCK_POS_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as Partial<ReplayDockPos>
      if (
        typeof parsed.left === 'number' &&
        typeof parsed.top === 'number' &&
        Number.isFinite(parsed.left) &&
        Number.isFinite(parsed.top)
      ) {
        return { left: parsed.left, top: parsed.top }
      }
    } catch {
      /* ignore */
    }
    return null
  }

  function saveReplayDockPos(pos: ReplayDockPos) {
    try {
      sessionStorage.setItem(REPLAY_DOCK_POS_KEY, JSON.stringify(pos))
    } catch {
      /* ignore */
    }
  }

  function clampReplayDockPos(left: number, top: number): ReplayDockPos {
    const pad = 8
    const canvasRect = chartCanvas.getBoundingClientRect()
    const dockRect = replayDock?.getBoundingClientRect()
    const w = dockRect?.width ?? 320
    const h = dockRect?.height ?? 44
    const maxLeft = Math.max(pad, canvasRect.width - w - pad)
    const maxTop = Math.max(pad, canvasRect.height - h - pad)
    return {
      left: Math.min(maxLeft, Math.max(pad, left)),
      top: Math.min(maxTop, Math.max(pad, top)),
    }
  }

  function applyReplayDockPos(pos: ReplayDockPos) {
    if (!replayDock || replayDockPinned) return
    const clamped = clampReplayDockPos(pos.left, pos.top)
    replayDock.classList.add('rw-replay-dock--user-pos')
    replayDock.style.left = `${clamped.left}px`
    replayDock.style.top = `${clamped.top}px`
    replayDock.style.right = 'auto'
    replayDock.style.bottom = 'auto'
    replayDock.style.transform = 'none'
  }

  /** Default: bottom-center in the chart pane (CSS). Clears user/inline coords. */
  function positionReplayDockBottomCenter() {
    if (!replayDock || replayDockPinned) return
    const saved = readSavedReplayDockPos()
    if (saved) {
      applyReplayDockPos(saved)
      return
    }
    replayDock.classList.remove('rw-replay-dock--user-pos')
    replayDock.style.removeProperty('position')
    replayDock.style.removeProperty('left')
    replayDock.style.removeProperty('top')
    replayDock.style.removeProperty('right')
    replayDock.style.removeProperty('bottom')
    replayDock.style.removeProperty('transform')
  }

  function bindReplayDockDrag() {
    if (!replayDock || !btnReplayDockDrag) return

    let dragging = false
    let pointerId: number | null = null
    let grabOffsetX = 0
    let grabOffsetY = 0

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging || !replayDock || e.pointerId !== pointerId) return
      const canvasRect = chartCanvas.getBoundingClientRect()
      const left = e.clientX - canvasRect.left - grabOffsetX
      const top = e.clientY - canvasRect.top - grabOffsetY
      applyReplayDockPos({ left, top })
      syncReplaySpeedMenuPlacement()
    }

    const clearDockDragChrome = () => {
      replayDock?.classList.remove('rw-replay-dock--dragging')
      document.body.classList.remove('rw-replay-dock-dragging')
      chartCanvas.classList.remove('rw-chart-canvas--dock-dragging')
    }

    const endDrag = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pointerId) return
      dragging = false
      pointerId = null
      clearDockDragChrome()
      try {
        btnReplayDockDrag.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      if (replayDock) {
        const left = Number.parseFloat(replayDock.style.left)
        const top = Number.parseFloat(replayDock.style.top)
        if (Number.isFinite(left) && Number.isFinite(top)) {
          saveReplayDockPos(clampReplayDockPos(left, top))
        }
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || !replayDock) return
      e.preventDefault()
      e.stopPropagation()
      const dockRect = replayDock.getBoundingClientRect()
      const canvasRect = chartCanvas.getBoundingClientRect()
      // Promote CSS-centered dock to absolute coords before dragging.
      if (!replayDock.classList.contains('rw-replay-dock--user-pos')) {
        applyReplayDockPos({
          left: dockRect.left - canvasRect.left,
          top: dockRect.top - canvasRect.top,
        })
      }
      grabOffsetX = e.clientX - dockRect.left
      grabOffsetY = e.clientY - dockRect.top
      dragging = true
      pointerId = e.pointerId
      replayDock.classList.add('rw-replay-dock--dragging')
      document.body.classList.add('rw-replay-dock-dragging')
      chartCanvas.classList.add('rw-chart-canvas--dock-dragging')
      try {
        btnReplayDockDrag.setPointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', endDrag)
      window.addEventListener('pointercancel', endDrag)
    }

    btnReplayDockDrag.addEventListener('pointerdown', onPointerDown)
    cleanupFns.push(() => {
      btnReplayDockDrag.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
      clearDockDragChrome()
    })
  }

  const state = {
    disposed: false,
    trading: null as ReturnType<typeof createTradingChart> | null,
    tvChart: null as TradingViewChartHandle | null,
    replay: null as ReplayController | null,
    tickReplayUnit: 'bar' as 'bar' | 'tick',
    tickReplayWindowed: false,
    sessionBarsWindowed: false,
    /** Session candles exist past the last loaded one. */
    canLoadAhead: null as null | (() => boolean),
    /** Runs on every cursor move, to notice the end of the session. */
    checkSessionEnd: null as null | (() => void),
    clockTimer: null as ReturnType<typeof setInterval> | null,
    ro: null as ResizeObserver | null,
    exitSelectBarChartMode: null as null | (() => void),
    redrawDrawings: null as null | (() => void),
    openReplayBarPick: null as null | (() => void),
  }

  const cleanupFns: Array<() => void> = []
  cleanupFns.push(() => {
    clearReplayToastTimers()
  })

  bindReplayDockDrag()

  const onWindowResizeDock = () => {
    if (replayDock && !replayDock.hidden) {
      if (replayDock.classList.contains('rw-replay-dock--user-pos')) {
        const left = Number.parseFloat(replayDock.style.left)
        const top = Number.parseFloat(replayDock.style.top)
        if (Number.isFinite(left) && Number.isFinite(top)) applyReplayDockPos({ left, top })
      } else {
        positionReplayDockBottomCenter()
      }
    }
    syncReplaySpeedMenuPlacement()
  }
  window.addEventListener('resize', onWindowResizeDock)
  cleanupFns.push(() => window.removeEventListener('resize', onWindowResizeDock))

  function syncReplayDockPinButton() {
    if (!btnReplayDockPin) return
    btnReplayDockPin.setAttribute('aria-pressed', replayDockPinned ? 'true' : 'false')
    btnReplayDockPin.classList.toggle('rw-replay-dock__pin--on', replayDockPinned)
    const label = replayDockPinned ? 'Unpin from footer' : 'Pin to footer'
    btnReplayDockPin.title = label
    btnReplayDockPin.setAttribute(
      'aria-label',
      replayDockPinned ? 'Unpin replay controls from footer' : 'Pin replay controls to footer',
    )
  }

  function setReplayDockPinned(pinned: boolean) {
    if (!replayDock || !replayFooterSlot || !replayDockHome?.parent) return
    if (pinned === replayDockPinned) return
    replayDockPinned = pinned
    if (pinned) {
      replayDock.style.removeProperty('left')
      replayDock.style.removeProperty('top')
      replayDock.style.removeProperty('right')
      replayDock.style.removeProperty('bottom')
      replayDock.style.removeProperty('transform')
      replayDock.classList.remove('rw-replay-dock--user-pos')
      replayDock.classList.add('rw-replay-dock--footer')
      replayFooterSlot.appendChild(replayDock)
    } else {
      replayDock.classList.remove('rw-replay-dock--footer')
      const next = replayDockHome.next
      if (next && next.parentNode === replayDockHome.parent) replayDockHome.parent.insertBefore(replayDock, next)
      else replayDockHome.parent.appendChild(replayDock)
      positionReplayDockBottomCenter()
    }
    try {
      localStorage.setItem(REPLAY_DOCK_PINNED_KEY, pinned ? '1' : '0')
    } catch {
      /* ignore */
    }
    syncReplayDockPinButton()
    syncReplaySpeedMenuPlacement()
    resizeChartAfterLayout()
  }

  const onReplayDockPinClick = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setReplayDockPinned(!replayDockPinned)
  }
  btnReplayDockPin?.addEventListener('click', onReplayDockPinClick)
  cleanupFns.push(() => btnReplayDockPin?.removeEventListener('click', onReplayDockPinClick))
  try {
    if (localStorage.getItem(REPLAY_DOCK_PINNED_KEY) === '1') setReplayDockPinned(true)
  } catch {
    /* ignore */
  }
  syncReplayDockPinButton()

  function syncReplaySpeedMenuPlacement() {
    if (!replaySpeedMenu || replaySpeedMenu.hidden) return
    const anchor =
      (replaySpeedMenu.closest('.rw-replay-dock__transport-anchor') as HTMLElement | null) ??
      (replaySpeedBtn as HTMLElement | null)
    if (!anchor) return
    const gap = 8
    const edgePad = 8
    const toolbarClearance = 48
    const minMenuH = 140
    const anchorRect = anchor.getBoundingClientRect()
    const spaceAbove = Math.max(0, anchorRect.top - toolbarClearance - gap)
    const spaceBelow = Math.max(0, window.innerHeight - anchorRect.bottom - gap - edgePad)
    // Prefer the side with more room; when dock is high, open downward.
    const openBelow = spaceBelow > spaceAbove || anchorRect.top < window.innerHeight * 0.45
    const maxH = Math.max(minMenuH, openBelow ? spaceBelow : spaceAbove)
    replaySpeedMenu.classList.toggle('rw-replay-speed-menu--below', openBelow)
    replaySpeedMenu.classList.toggle('rw-replay-speed-menu--above', !openBelow)
    replaySpeedMenu.style.maxHeight = `${maxH}px`
    // Keep the first (top) speed row visible; user scrolls for the rest.
    replaySpeedMenu.scrollTop = 0
  }

  function closeReplayHub() {
    if (!replayHubDialog?.open) return
    replayHubDialog.close()
  }

  const dateDialog = host.querySelector('[data-rw-replay-date-dialog]') as HTMLDialogElement | null
  const dateDialogInput = host.querySelector('[data-rw-replay-date-input]') as HTMLInputElement | null
  const dateTimeInput = host.querySelector('[data-rw-replay-time-input]') as HTMLInputElement | null
  const btnDatePanelClose = host.querySelector('[data-rw-replay-date-panel-close]') as HTMLButtonElement | null
  const calTitle = host.querySelector('[data-rw-replay-cal-title]') as HTMLElement | null
  const calGrid = host.querySelector('[data-rw-replay-cal-grid]') as HTMLElement | null
  const btnCalPrev = host.querySelector('[data-rw-replay-cal-prev]') as HTMLButtonElement | null
  const btnCalNext = host.querySelector('[data-rw-replay-cal-next]') as HTMLButtonElement | null
  const btnDateFirstPanel = host.querySelector('[data-rw-replay-date-first]') as HTMLButtonElement | null
  const btnDateDialogOk = host.querySelector('[data-rw-replay-date-ok]') as HTMLButtonElement | null
  const btnDateDialogCancel = host.querySelector('[data-rw-replay-date-cancel]') as HTMLButtonElement | null
  const replayDockTf = host.querySelector('[data-rw-replay-dock-tf]') as HTMLElement | null
  const replayStatusEl = host.querySelector('[data-rw-replay-status]') as HTMLElement | null

  let speedBubbleHideTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * Places the value bubble and the blue filled length of the track on the thumb.
   *
   * A native range thumb travels between its own half-widths, not the full track, so a raw
   * percentage would sit a thumb-radius off at either end — exactly where the useful speeds
   * (1x and the top speed) are. Both are driven off the same inset span so they agree.
   */
  function syncReplaySpeedSlider(speedIndex: number) {
    const max = REPLAY_BARS_PER_SEC.length - 1
    const frac = max <= 0 ? 0 : speedIndex / max
    const radius = 6
    const track = replaySpeed?.getBoundingClientRect().width ?? 0
    const offset = track > radius * 2 ? radius + frac * (track - radius * 2) : null
    if (replaySpeedBubble) {
      replaySpeedBubble.style.left = offset === null ? `${frac * 100}%` : `${offset}px`
    }
    // Consumed by the track's gradient stop, since a range input's filled portion cannot be
    // styled directly in WebKit.
    replaySpeed?.style.setProperty('--rw-speed-fill', offset === null ? `${frac * 100}%` : `${offset}px`)
  }

  function showReplaySpeedBubble(persist = false) {
    if (!replaySpeedWrap) return
    replaySpeedWrap.classList.add('rw-replay-dock__speed-wrap--active')
    if (speedBubbleHideTimer) {
      clearTimeout(speedBubbleHideTimer)
      speedBubbleHideTimer = null
    }
    if (!persist) {
      speedBubbleHideTimer = setTimeout(() => {
        hideReplaySpeedBubble()
      }, 1400)
    }
  }

  function hideReplaySpeedBubble() {
    if (!replaySpeedWrap) return
    replaySpeedWrap.classList.remove('rw-replay-dock__speed-wrap--active')
    if (speedBubbleHideTimer) {
      clearTimeout(speedBubbleHideTimer)
      speedBubbleHideTimer = null
    }
  }

  function syncReplaySpeedUi(speedIndex?: number) {
    if (!replaySpeed) return
    const idx = speedIndex ?? state.replay?.getSpeedIndex() ?? 0
    const clamped = Math.max(0, Math.min(REPLAY_BARS_PER_SEC.length - 1, Math.round(idx)))
    const bps = REPLAY_BARS_PER_SEC[clamped] ?? 1
    const label = replaySpeedLabel(bps, state.tickReplayUnit)
    const compact = state.tickReplayUnit === 'tick' ? `${bps}t` : replaySpeedX(bps)
    replaySpeed.value = String(clamped)
    replaySpeed.setAttribute('aria-valuetext', label)
    // The bubble rides the thumb and has room for a multiplier, not the full rate sentence.
    if (replaySpeedBubble) {
      replaySpeedBubble.textContent = state.tickReplayUnit === 'tick' ? label : `${compact} per sec`
    }
    if (replaySpeedLabelEl) replaySpeedLabelEl.textContent = compact
    if (replaySpeedBtn) {
      replaySpeedBtn.title = `Playback speed · ${label}`
      replaySpeedBtn.setAttribute('aria-label', `Playback speed ${label}`)
    }
    if (replaySpeedMenu) {
      replaySpeedMenu.querySelectorAll<HTMLButtonElement>('[data-rw-replay-speed-index]').forEach((btn) => {
        const active = Number(btn.dataset.rwReplaySpeedIndex) === clamped
        btn.classList.toggle('rw-replay-speed-menu__item--active', active)
        btn.setAttribute('aria-checked', active ? 'true' : 'false')
      })
    }
    syncReplaySpeedSlider(clamped)
    if (replaySpeedDown) replaySpeedDown.disabled = clamped <= 0
    if (replaySpeedUp) replaySpeedUp.disabled = clamped >= REPLAY_BARS_PER_SEC.length - 1
  }

  function openSpeedMenu() {
    if (!replaySpeedMenu) return
    replaySpeedMenu.hidden = false
    replaySpeedBtn?.setAttribute('aria-expanded', 'true')
    requestAnimationFrame(() => {
      syncReplaySpeedMenuPlacement()
      requestAnimationFrame(() => syncReplaySpeedMenuPlacement())
    })
  }

  function closeSpeedMenu() {
    if (!replaySpeedMenu) return
    replaySpeedMenu.hidden = true
    replaySpeedBtn?.setAttribute('aria-expanded', 'false')
    replaySpeedMenu.classList.remove('rw-replay-speed-menu--below', 'rw-replay-speed-menu--above')
    replaySpeedMenu.style.removeProperty('max-height')
    replaySpeedMenu.scrollTop = 0
  }

  function toggleSpeedMenu() {
    if (!replaySpeedMenu) return
    if (replaySpeedMenu.hidden) openSpeedMenu()
    else closeSpeedMenu()
  }

  function selectReplaySpeedIndex(idx: number) {
    if (!state.replay) return
    const clamped = Math.max(0, Math.min(REPLAY_BARS_PER_SEC.length - 1, Math.round(idx)))
    state.replay.setSpeedIndex(clamped)
    syncReplaySpeedUi(clamped)
  }

  function bumpReplaySpeed(delta: number) {
    if (!replaySpeed || !state.replay) return
    const cur = Number(replaySpeed.value)
    const max = REPLAY_BARS_PER_SEC.length - 1
    // TV-style: clicking the 1x button cycles through speeds (wraps).
    let next = cur + delta
    if (next > max) next = 0
    if (next < 0) next = max
    if (next === cur) return
    replaySpeed.value = String(next)
    state.replay.setSpeedIndex(next)
    syncReplaySpeedUi(next)
    showReplaySpeedBubble()
  }

  let chartBarCount = 1

  function syncReplayTransportUi(index?: number) {
    const idx = index ?? state.replay?.getState().index ?? 1
    const atEnd = idx >= Math.max(1, chartBarCount) && !state.canLoadAhead?.()
    host.querySelectorAll<HTMLButtonElement>('[data-rw-replay-dock] [data-rw="start"], [data-rw-replay-dock] [data-rw="back"]').forEach((btn) => {
      btn.disabled = idx <= 1
    })
    host.querySelectorAll<HTMLButtonElement>('[data-rw-replay-dock] [data-rw="end"]').forEach((btn) => {
      btn.disabled = atEnd
    })
    host.querySelectorAll<HTMLButtonElement>('[data-rw-replay-dock] [data-rw="fwd"], [data-rw-replay-dock] [data-rw="step"]').forEach((btn) => {
      btn.disabled = atEnd
    })
    const replayBarCount = state.replay?.getBars().length
    host.querySelectorAll<HTMLButtonElement>('[data-rw-replay-dock] [data-rw="play"]').forEach((btn) => {
      btn.disabled =
        replayBarCount != null && replayBarCount > 0 && idx >= replayBarCount && !state.canLoadAhead?.()
    })
    state.checkSessionEnd?.()
  }

  function syncTradeNavUi(_barTimeSec?: number) {
    /* Trade nav lives in backtest panel; floating replay pill has no trade row. */
  }

  function applyReplayLaunchActiveStyle(btn: HTMLElement, open: boolean) {
    btn.classList.toggle('rw-tv-header-btn--active', open)
    btn.setAttribute('aria-expanded', open ? 'true' : 'false')
    btn.setAttribute('aria-pressed', open ? 'true' : 'false')
    btn.title = open ? 'Hide bar replay' : 'Bar replay'
    if (!btn.classList.contains('rw-top-btn--tv-header') && btn.classList.contains('rw-replay-launch')) {
      // Host-page Replay pill (non-TV)
      if (open) {
        btn.style.setProperty('background', '#131722', 'important')
        btn.style.setProperty('color', '#f0f3fa', 'important')
      } else {
        btn.style.removeProperty('background')
        btn.style.removeProperty('color')
      }
    }
  }

  function syncTvReplayHeaderActive(open: boolean) {
    state.tvChart?.setHeaderButtonActive('replay', open, {
      label: '◁◁ Replay',
    })
  }

  function setReplayDockOpen(open: boolean, opts?: { backtest?: boolean; centerTop?: boolean }) {
    const replayBtns = getReplayLaunchButtons()
    if (!replayDock) return
    // TV mode: bar replay bar stays fixed in the chart footer — never dismiss.
    if (tvChartMode) open = true
    if (!open) {
      state.exitSelectBarChartMode?.()
      closeReplayHub()
      state.trading?.clearReplayPickPreview()
      state.tvChart?.clearReplayPickPreview()
      replayDock.classList.remove('rw-replay-dock--backtest')
    } else if (opts?.backtest) {
      replayDock.classList.add('rw-replay-dock--backtest')
    } else {
      replayDock.classList.remove('rw-replay-dock--backtest')
    }
    replayDock.hidden = !open
    replayDock.classList.toggle('rw-replay-dock--visible', open)
    if (open) replayDock.removeAttribute('hidden')
    else replayDock.setAttribute('hidden', '')
    for (const btn of replayBtns) {
      applyReplayLaunchActiveStyle(btn, open)
    }
    if (!tvChartMode) syncTvReplayHeaderActive(open)
    rwRoot.classList.toggle('rw-replay-dock-open', open)
    if (open) {
      positionReplayDockBottomCenter()
    }
  }

  const onReplayLaunchClick = () => {
    if (!replayDock) return
    if (tvChartMode) {
      setReplayDockOpen(true)
      return
    }
    const opening = replayDock.hidden
    if (opening) setReplayDockOpen(true)
    else setReplayDockOpen(false)
  }
  let chartTimeframe = readDefaultChartInterval()
  if (!tvChartMode && subbarHeadEl) {
    subbarHeadEl.innerHTML = `<span style="color:#787b86">Loading <strong>${symUi}</strong>…</span>`
  }
  chartVolEl.innerHTML = ''

  const onDocPointerCloseSpeedMenu = (e: PointerEvent) => {
    if (state.disposed) return
    const t = e.target as Node
    if (!replaySpeedWrap?.contains(t) && !replaySpeedMenu?.contains(t)) closeSpeedMenu()
  }

  btnReplayHubClose?.addEventListener('click', closeReplayHub)
  cleanupFns.push(() => btnReplayHubClose?.removeEventListener('click', closeReplayHub))

  btnReplayLaunch?.addEventListener('click', onReplayLaunchClick)
  cleanupFns.push(() => btnReplayLaunch?.removeEventListener('click', onReplayLaunchClick))

  const btnReplayDockClose = host.querySelector('[data-rw-replay-dock-close]') as HTMLButtonElement | null
  const onReplayDockClose = () => {
    if (tvChartMode) return
    setReplayDockOpen(false)
  }
  btnReplayDockClose?.addEventListener('click', onReplayDockClose)
  cleanupFns.push(() => btnReplayDockClose?.removeEventListener('click', onReplayDockClose))

  if (tvChartMode) setReplayDockOpen(true)

  const btnCompare = host.querySelector('.rw-compare-btn') as HTMLButtonElement | null
  const onCompareClick = () => {
    window.alert('Compare or add symbol — connect when multi-chart is ready.')
  }
  btnCompare?.addEventListener('click', onCompareClick)
  cleanupFns.push(() => btnCompare?.removeEventListener('click', onCompareClick))

  function clampOrderQty(n: number): number {
    if (!Number.isFinite(n)) return 1
    return Math.max(0.01, Math.min(999_999_999, Math.round(n * 100) / 100))
  }
  /** Parsed field value, or null when empty / invalid (do not coerce empty → 1 for steppers). */
  const readOrderQtyRaw = (): number | null => {
    if (!qtyInput) return null
    const raw = qtyInput.value.trim()
    if (!raw) return null
    const n = Number(raw)
    return Number.isFinite(n) ? n : null
  }
  const readOrderQty = (): number => {
    const n = readOrderQtyRaw()
    return n === null ? 1 : clampOrderQty(n)
  }
  function syncOrderQtyField() {
    if (!qtyInput) return
    const raw = qtyInput.value.trim()
    if (!raw) return
    qtyInput.value = String(clampOrderQty(Number(raw)))
  }
  const onQtyChange = () => syncOrderQtyField()
  qtyInput?.addEventListener('change', onQtyChange)
  qtyInput?.addEventListener('blur', onQtyChange)
  cleanupFns.push(() => qtyInput?.removeEventListener('change', onQtyChange))
  cleanupFns.push(() => qtyInput?.removeEventListener('blur', onQtyChange))

  let scalperPrefs: ReplayScalperModePrefs = readScalperModePrefs()
  function paintScalperModeButton() {
    if (!btnScalperMode) return
    const active = isScalperModeActive(scalperPrefs)
    btnScalperMode.classList.toggle('rw-scalper-mode-btn--active', active)
    btnScalperMode.dataset.scalperTooltip = `Scalper mode: ${active ? 'on' : 'off'}`
    btnScalperMode.setAttribute(
      'aria-label',
      `Open Scalper mode settings. Scalper mode is ${active ? 'on' : 'off'}.`,
    )
  }
  const scalperModeDialog = createReplayScalperModeDialog({
    canUseAutoBreakEven: canUseScalperAutoBreakEven,
    getMarket: () => {
      const market = deskHooks.getMarket()
      return market ? { price: market.price, pipSize: market.sizing.pipSize } : null
    },
    onSaved: (prefs) => {
      scalperPrefs = prefs
      paintScalperModeButton()
      tradePanel?.sync()
      showReplayToast(`Scalper mode ${isScalperModeActive(prefs) ? 'enabled' : 'disabled'}`)
    },
  })
  const onScalperModeClick = () => scalperModeDialog.open()
  btnScalperMode?.addEventListener('click', onScalperModeClick)
  paintScalperModeButton()
  cleanupFns.push(() => {
    btnScalperMode?.removeEventListener('click', onScalperModeClick)
    scalperModeDialog.dispose()
  })

  let tradeStatsHoverCloseTimer: number | null = null
  const clearTradeStatsHoverCloseTimer = () => {
    if (tradeStatsHoverCloseTimer !== null) {
      window.clearTimeout(tradeStatsHoverCloseTimer)
      tradeStatsHoverCloseTimer = null
    }
  }
  const openTradeStatsPopover = () => {
    if (!tradeStatsPopoverEl || !btnTradeStatsTrigger) return
    clearTradeStatsHoverCloseTimer()
    tradeStatsPopoverEl.hidden = false
    requestAnimationFrame(() => tradeStatsPopoverEl.classList.add('rw-trade-stats__popover--open'))
    btnTradeStatsTrigger.setAttribute('aria-expanded', 'true')
  }
  const closeTradeStatsPopover = () => {
    if (!tradeStatsPopoverEl || !btnTradeStatsTrigger) return
    tradeStatsPopoverEl.hidden = true
    tradeStatsPopoverEl.classList.remove('rw-trade-stats__popover--open')
    btnTradeStatsTrigger.setAttribute('aria-expanded', 'false')
  }
  const scheduleTradeStatsClose = () => {
    clearTradeStatsHoverCloseTimer()
    tradeStatsHoverCloseTimer = window.setTimeout(() => {
      tradeStatsHoverCloseTimer = null
      closeTradeStatsPopover()
    }, 120)
  }
  const onKeydownCloseTradeStats = (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeTradeStatsPopover()
  }
  btnTradeStatsTrigger?.addEventListener('pointerenter', openTradeStatsPopover)
  btnTradeStatsTrigger?.addEventListener('pointerleave', scheduleTradeStatsClose)
  btnTradeStatsTrigger?.addEventListener('focus', openTradeStatsPopover)
  btnTradeStatsTrigger?.addEventListener('blur', scheduleTradeStatsClose)
  tradeStatsPopoverEl?.addEventListener('pointerenter', clearTradeStatsHoverCloseTimer)
  tradeStatsPopoverEl?.addEventListener('pointerleave', scheduleTradeStatsClose)
  document.addEventListener('keydown', onKeydownCloseTradeStats)
  cleanupFns.push(() => {
    clearTradeStatsHoverCloseTimer()
    btnTradeStatsTrigger?.removeEventListener('pointerenter', openTradeStatsPopover)
    btnTradeStatsTrigger?.removeEventListener('pointerleave', scheduleTradeStatsClose)
    btnTradeStatsTrigger?.removeEventListener('focus', openTradeStatsPopover)
    btnTradeStatsTrigger?.removeEventListener('blur', scheduleTradeStatsClose)
    tradeStatsPopoverEl?.removeEventListener('pointerenter', clearTradeStatsHoverCloseTimer)
    tradeStatsPopoverEl?.removeEventListener('pointerleave', scheduleTradeStatsClose)
    document.removeEventListener('keydown', onKeydownCloseTradeStats)
  })

  document.addEventListener('pointerdown', onDocPointerCloseSpeedMenu, true)
  cleanupFns.push(() => document.removeEventListener('pointerdown', onDocPointerCloseSpeedMenu, true))

  // Clicking inside the TradingView chart iframe doesn't emit a parent pointerdown;
  // it blurs the parent window and focuses the iframe. Close the speed menu on that.
  const onWindowBlurCloseSpeedMenu = () => {
    if (state.disposed) return
    if (!replaySpeedMenu || replaySpeedMenu.hidden) return
    window.setTimeout(() => {
      if (document.activeElement instanceof HTMLIFrameElement) closeSpeedMenu()
    }, 0)
  }
  window.addEventListener('blur', onWindowBlurCloseSpeedMenu)
  cleanupFns.push(() => window.removeEventListener('blur', onWindowBlurCloseSpeedMenu))

  beginBootLoading()
  if (tvChartMode) {
    void preloadTradingViewScript().catch(() => {
      /* surfaced when createTradingViewChart runs */
    })
  }

  function syncThemeToggleButton() {
    const dark = uiChartTheme === 'dark'
    const icon = dark ? icons.sun : icons.moon
    if (btnThemeToggle) {
      btnThemeToggle.innerHTML = icon
      btnThemeToggle.title = 'Toggle theme'
      btnThemeToggle.setAttribute('aria-label', 'Toggle theme')
    }
    state.tvChart?.setHeaderButtonIcon('theme', icon)
    chartSplitChrome?.sync()
  }
  syncThemeToggleButton()

  function syncFullscreenButton() {
    const fs = document.fullscreenElement != null
    if (btnTopFullscreen) {
      btnTopFullscreen.innerHTML = fs ? icons.tvToolbarCompress : icons.expand
      btnTopFullscreen.title = fs ? 'Exit fullscreen' : 'Fullscreen mode'
      btnTopFullscreen.setAttribute('aria-label', fs ? 'Exit fullscreen' : 'Fullscreen mode')
    }
    rwRoot.classList.toggle('rw-root--fullscreen', fs)
  }
  syncFullscreenButton()

  function toggleChartFullscreen() {
    void (async () => {
      try {
        if (!document.fullscreenElement) {
          await host.requestFullscreen()
        } else {
          await document.exitFullscreen()
        }
      } catch {
        /* fullscreen blocked or unsupported */
      }
    })()
  }

  function applyChartPaletteToggle() {
    uiChartTheme = uiChartTheme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(CHART_THEME_STORAGE_KEY, uiChartTheme)
    } catch {
      /* noop */
    }
    rwRoot.classList.add('rw-root--theme-swap')
    rwRoot.dataset.chartTheme = uiChartTheme
    host.setAttribute('data-chart-theme', uiChartTheme)
    syncThemeToggleButton()
    // Commit the whole palette in one recalc while `--theme-swap` holds every duration at zero,
    // then hand the transitions straight back: the colours are already at their new values by
    // the time the class comes off, so nothing is left for them to animate. Reading a layout
    // property is what forces that recalc to happen here rather than being coalesced with the
    // removal below — without it both class changes would land in the same frame and the fades
    // would run as before.
    void rwRoot.offsetHeight
    rwRoot.classList.remove('rw-root--theme-swap')

    state.trading?.applyTheme(tradingThemeFromUi(uiChartTheme))
    state.tvChart?.applyTheme(uiChartTheme === 'dark' ? 'dark' : 'light')
    chartSplitGrid?.setTheme(uiChartTheme === 'dark' ? 'dark' : 'light')
    state.redrawDrawings?.()
    requestAnimationFrame(() => {
      if (state.trading && !state.disposed) {
        state.trading.chart.resize(chartHost.clientWidth, chartHost.clientHeight)
        state.trading.repaintTimeShades()
        state.redrawDrawings?.()
      } else if (state.tvChart && !state.disposed) {
        state.tvChart.resize()
        // TV rebuilds header chrome on changeTheme — repaint our icon after it settles.
        syncThemeToggleButton()
      }
    })
  }

  /**
   * Document capture so theme clicks register before symbol-search delegation
   * and aren’t lost to overlapping toolbar rows / hit-testing quirks.
   */
  const onDocChartPaletteClick = (e: MouseEvent) => {
    if (state.disposed) return
    const t = e.target
    if (!(t instanceof Element)) return
    const paletteBtn = t.closest('button.rw-theme-toggle')
    if (!paletteBtn || !host.contains(paletteBtn)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    applyChartPaletteToggle()
  }
  document.addEventListener('click', onDocChartPaletteClick, true)
  cleanupFns.push(() => document.removeEventListener('click', onDocChartPaletteClick, true))

  const symbolSearchDlg = host.querySelector('#rw-symbol-search-dlg') as HTMLDialogElement | null
  const symbolSearch = symbolSearchDlg
    ? createSymbolSearchModal({
        dialog: symbolSearchDlg,
        getCurrentSymbol: () => formatDisplaySymbol(primarySessionSymbol(activeSession.assets)),
        onPick: (symbol) => applySymbolPick(symbol),
      })
    : null

  function setSymbolSearchChromeHidden(hidden: boolean) {
    rwRoot.classList.toggle('rw-symbol-search-open', hidden)
    /* Inline !important in case stylesheet/cache lags — dock must not cover the modal. */
    if (replayDock) {
      if (hidden) replayDock.style.setProperty('display', 'none', 'important')
      else replayDock.style.removeProperty('display')
    }
    if (selectBarTimeFlyout) {
      if (hidden) selectBarTimeFlyout.style.setProperty('display', 'none', 'important')
      else selectBarTimeFlyout.style.removeProperty('display')
    }
  }

  function openSymbolSearch() {
    if (state.disposed || !symbolSearch || !symbolSearchDlg) return
    setSymbolSearchChromeHidden(true)
    /* Reparent to body so the modal top-layer isn't trapped under chart chrome. */
    if (symbolSearchDlg.parentElement !== document.body) {
      document.body.appendChild(symbolSearchDlg)
    }
    symbolSearch.open()
  }

  const onSymbolSearchDialogClose = () => {
    setSymbolSearchChromeHidden(false)
    /* Restore dialog next to chart workspace host for disposal / remount. */
    if (symbolSearchDlg && symbolSearchDlg.parentElement === document.body && host.isConnected) {
      host.querySelector('.rw-root')?.appendChild(symbolSearchDlg)
    }
  }
  symbolSearchDlg?.addEventListener('close', onSymbolSearchDialogClose)
  cleanupFns.push(() => symbolSearchDlg?.removeEventListener('close', onSymbolSearchDialogClose))

  const btnSymbolSearch = host.querySelector('#rw-symbol-toolbar-search') as HTMLButtonElement | null
  const onSymbolSearchClick = (e: MouseEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    openSymbolSearch()
  }
  btnSymbolSearch?.addEventListener('click', onSymbolSearchClick, true)
  cleanupFns.push(() => btnSymbolSearch?.removeEventListener('click', onSymbolSearchClick, true))

  cleanupFns.push(() => {
    setSymbolSearchChromeHidden(false)
    if (symbolSearchDlg && symbolSearchDlg.parentElement === document.body && host.isConnected) {
      host.querySelector('.rw-root')?.appendChild(symbolSearchDlg)
    }
    symbolSearch?.dispose()
  })

  /** Hide our dock while TradingView's in-iframe symbol search / dialogs are open. */
  let tvOverlayObserver: MutationObserver | null = null
  let tvOverlayPoll: ReturnType<typeof setInterval> | null = null
  function tvIframeHasOverlay(): boolean {
    const iframe = chartTv?.querySelector('iframe') as HTMLIFrameElement | null
    const doc = iframe?.contentDocument
    if (!doc) return false
    return Boolean(
      doc.querySelector(
        '[data-name="symbol-search-items-dialog"], .tv-dialog, .js-dialog, [class*="dialog"][aria-modal="true"], [role="dialog"]',
      ),
    )
  }
  function syncTvOverlayDockVisibility() {
    if (state.disposed) return
    if (rwRoot.classList.contains('rw-symbol-search-open')) return
    const hide = tvIframeHasOverlay()
    if (!replayDock || replayDock.hidden) return
    if (hide) {
      replayDock.style.setProperty('display', 'none', 'important')
      selectBarTimeFlyout?.style.setProperty('display', 'none', 'important')
    } else {
      replayDock.style.removeProperty('display')
      selectBarTimeFlyout?.style.removeProperty('display')
    }
  }
  function bindTvOverlayObserver() {
    tvOverlayObserver?.disconnect()
    tvOverlayObserver = null
    if (tvOverlayPoll) {
      clearInterval(tvOverlayPoll)
      tvOverlayPoll = null
    }
    const iframe = chartTv?.querySelector('iframe') as HTMLIFrameElement | null
    const doc = iframe?.contentDocument
    if (!doc) return
    tvOverlayObserver = new MutationObserver(() => syncTvOverlayDockVisibility())
    // The chart frame can still be empty here; the poll below covers it until it is not.
    const root = doc.body ?? doc.documentElement
    if (root) {
      tvOverlayObserver.observe(root, {
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
      })
    }
    tvOverlayPoll = setInterval(syncTvOverlayDockVisibility, 2500)
  }
  cleanupFns.push(() => {
    tvOverlayObserver?.disconnect()
    tvOverlayObserver = null
    if (tvOverlayPoll) clearInterval(tvOverlayPoll)
    tvOverlayPoll = null
  })

  let indicatorMgr: ReturnType<typeof createChartIndicatorManager> | null = null
  let activeChartIndicators: ChartIndicatorId[] = (opts?.activeChartIndicators ?? []).filter(isChartIndicatorId)
  let persistIndicatorsTimer: ReturnType<typeof setTimeout> | null = null

  function paintIndicatorBar() {
    if (!indicatorBarEl) return
    renderChartIndicatorBar(indicatorBarEl, activeChartIndicators, (id) => {
      indicatorMgr?.remove(id)
      activeChartIndicators = indicatorMgr?.getActiveIds() ?? []
      paintIndicatorBar()
      indicatorsModal.refreshRows()
      schedulePersistIndicators()
    })
  }

  function schedulePersistIndicators() {
    if (!opts?.onChartIndicatorsChange) return
    if (persistIndicatorsTimer) clearTimeout(persistIndicatorsTimer)
    persistIndicatorsTimer = setTimeout(() => {
      persistIndicatorsTimer = null
      opts.onChartIndicatorsChange?.(activeChartIndicators)
    }, 400)
  }

  function syncChartIndicators(allBars: Bar[], displayBars: Bar[]) {
    indicatorMgr?.sync(allBars, displayBars)
  }

  function addChartIndicator(id: ChartIndicatorId) {
    if (!indicatorMgr?.add(id)) return
    activeChartIndicators = indicatorMgr.getActiveIds()
    paintIndicatorBar()
    indicatorsModal.refreshRows()
    if (state.replay) {
      syncChartIndicators(state.replay.getBars(), state.replay.slice())
    }
    schedulePersistIndicators()
  }

  const indicatorsModal = createIndicatorsModal({
    root: rwRoot,
    onOpenChange: (v) => btnIndicators?.setAttribute('aria-expanded', v ? 'true' : 'false'),
    isIndicatorActive: (id) => activeChartIndicators.includes(id),
    onAddIndicator: (id) => addChartIndicator(id),
  })
  const onIndicatorsClick = (e: MouseEvent) => {
    e.stopPropagation()
    indicatorsModal.open()
  }
  btnIndicators?.addEventListener('click', onIndicatorsClick)
  cleanupFns.push(() => btnIndicators?.removeEventListener('click', onIndicatorsClick))
  cleanupFns.push(() => indicatorsModal.dispose())

  const pineDockHost = host.querySelector('[data-rw-pine-dock]') as HTMLElement | null
  const btnFootPine = host.querySelector('[data-rw-foot-pine-editor]') as HTMLButtonElement | null

  let pineEditor: ReturnType<typeof createPineEditorDock> | null = null
  let onPineAddToChart: ((script: string, strategyId: string | null) => void) | null = null

  function resizeChartAfterLayout() {
    requestAnimationFrame(() => {
      if (state.trading && !state.disposed) {
        state.trading.chart.resize(chartHost.clientWidth, chartHost.clientHeight)
        state.trading.repaintTimeShades()
        state.redrawDrawings?.()
      } else if (state.tvChart && !state.disposed) {
        state.tvChart.resize()
      }
    })
  }

  if (pineDockHost) {
    pineEditor = createPineEditorDock({
      host: pineDockHost,
      getSymbol: () => formatDisplaySymbol(currentChartSymbol),
      onOpenChange: (open) => {
        rwRoot.classList.toggle('rw-pine-open', open)
        btnFootPine?.classList.toggle('rw-foot__panel--active', open)
        resizeChartAfterLayout()
      },
      onAddToChart: (script, strategyId) => onPineAddToChart?.(script, strategyId),
    })
    cleanupFns.push(() => pineEditor?.dispose())
  }

  function setPineEditorOpen(open: boolean) {
    if (open) pineEditor?.open()
    else pineEditor?.close()
  }

  function togglePineEditor() {
    if (pineEditor?.isOpen()) {
      setPineEditorOpen(false)
      return
    }
    getBacktestLaunchButtons().forEach((b) => b.classList.remove('rw-backtest-launch--active'))
    setPineEditorOpen(true)
  }

  function openSessionSettings() {
    opts?.onEditSession?.()
  }

  const onFootPineClick = () => togglePineEditor()
  btnFootPine?.addEventListener('click', onFootPineClick)
  cleanupFns.push(() => btnFootPine?.removeEventListener('click', onFootPineClick))

  const onTopSettings = () => applyChartPaletteToggle()
  btnTopSettings?.addEventListener('click', onTopSettings)
  cleanupFns.push(() => btnTopSettings?.removeEventListener('click', onTopSettings))

  host.querySelectorAll<HTMLButtonElement>('[data-rw-session-settings]').forEach((btn) => {
    const onSessionSettings = () => openSessionSettings()
    btn.addEventListener('click', onSessionSettings)
    cleanupFns.push(() => btn.removeEventListener('click', onSessionSettings))
  })

  const btnSessionSettingsEdit = host.querySelector('[data-rw-session-settings-edit]') as HTMLButtonElement | null
  const onSessionSettingsEdit = () => opts?.onEditSession?.()
  btnSessionSettingsEdit?.addEventListener('click', onSessionSettingsEdit)
  cleanupFns.push(() => btnSessionSettingsEdit?.removeEventListener('click', onSessionSettingsEdit))

  const tradeDockRow = host.querySelector('[data-rw-trade-dock-row]') as HTMLElement | null

  // Trade panel (positions/orders beneath the chart) controls: the chevron opens and
  // closes it, the handle on the footer's top edge drags its height up or down.
  const tradeDockToggleBtn = host.querySelector('[data-rw-trade-dock-toggle]') as HTMLButtonElement | null
  const tradeDockGrip = host.querySelector('[data-rw-trade-dock-grip]') as HTMLButtonElement | null
  const tradeDockPanel = host.querySelector('[data-rw-order-book]') as HTMLElement | null
  const isTradeDockOpen = () => !(tradeDockRow?.classList.contains('rw-foot__trade-dock-row--collapsed') ?? true)
  const syncTradeDockToggleUi = () => {
    if (!tradeDockToggleBtn) return
    const open = isTradeDockOpen()
    tradeDockToggleBtn.innerHTML = open ? icons.chevronDown : icons.chevronUp
    tradeDockToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false')
    const label = open ? 'Close trade panel' : 'Open trade panel'
    tradeDockToggleBtn.title = label
    tradeDockToggleBtn.setAttribute('aria-label', label)
  }
  // Remembers a user-dragged height across a close/reopen cycle. While closed, the inline
  // height/min/max are stripped so the CSS collapse rule (max-height: 0) actually wins —
  // otherwise the inline styles from a prior drag would out-rank it and keep the panel open.
  let tradeDockCustomHeight: number | null = null
  const setTradeDockOpen = (open: boolean) => {
    if (!tradeDockRow || open === isTradeDockOpen()) return
    tradeDockRow.classList.toggle('rw-foot__trade-dock-row--collapsed', !open)
    if (open) {
      if (tradeDockCustomHeight !== null) applyTradeDockHeight(tradeDockCustomHeight)
    } else if (tradeDockPanel) {
      tradeDockPanel.style.height = ''
      tradeDockPanel.style.minHeight = ''
      tradeDockPanel.style.maxHeight = ''
      setTradeDockMaximized(false)
    }
    syncTradeDockToggleUi()
    resizeChartAfterLayout()
  }
  syncTradeDockToggleUi()
  const onTradeDockToggleClick = () => setTradeDockOpen(!isTradeDockOpen())
  tradeDockToggleBtn?.addEventListener('click', onTradeDockToggleClick)
  cleanupFns.push(() => tradeDockToggleBtn?.removeEventListener('click', onTradeDockToggleClick))

  // Grip drag ONLY — clicking it must never open/close the panel by itself. Dragging up
  // grows the panel all the way to a near-full-page height; dragging down shrinks it all
  // the way to fully closed. Height is written inline so it overrides the stylesheet's
  // default min/max band while a drag is in progress.
  const TRADE_DOCK_CLOSE_H = 40 // release below this height and it snaps fully closed
  const TRADE_DOCK_DRAG_SLOP = 4 // pointer must move this many px before a drag "counts"
  const TRADE_DOCK_MAX_SLOP = 8 // within this many px of the max, treat it as "maximized"
  const TRADE_DOCK_SQUEEZE_PX = 220 // chart stage shorter than this gets clipped, not overflowed
  // Height of everything in the footer that is NOT the positions panel (strip, trade bar,
  // paddings), measured once per drag. The panel can grow by `root height - this`, which is
  // exactly the point where the chart stage has shrunk to nothing — so the chart rolls away
  // continuously with the pointer instead of snapping shut near the top.
  let tradeDockChromeH: number | null = null
  const tradeDockMaxHeight = () =>
    Math.max(TRADE_DOCK_CLOSE_H, rwRoot.clientHeight - (tradeDockChromeH ?? 120))
  const measureTradeDockChrome = () => {
    const footer = tradeDockRow?.closest<HTMLElement>('.rw-chart-footer-tv')
    if (!footer || !tradeDockPanel) return
    const chrome = footer.getBoundingClientRect().height - tradeDockPanel.getBoundingClientRect().height
    if (Number.isFinite(chrome) && chrome > 0 && chrome < 300) tradeDockChromeH = Math.round(chrome)
  }
  let tradeDockDragStartY = 0
  let tradeDockDragStartH = 0
  let tradeDockDragPointer: number | null = null
  let tradeDockDragMoved = false
  // Dragged (almost) all the way up: the chart/top-toolbar chrome is hidden completely and
  // the trade panel takes the full page, and the floating bar-replay pill is hidden with the
  // chart it controls (it returns when the panel is dragged back down).
  const setTradeDockMaximized = (maximized: boolean, squeezed = maximized) => {
    rwRoot.classList.toggle('rw-root--trade-maximized', maximized)
    // While the chart stage is squeezed short its content (TradingView's toolbars) must be
    // clipped by it rather than spill over the trade panel.
    rwRoot.classList.toggle('rw-root--trade-squeezed', squeezed)
  }
  const applyTradeDockHeight = (px: number) => {
    if (!tradeDockPanel) return
    const maxH = tradeDockMaxHeight()
    const h = Math.round(Math.min(maxH, Math.max(0, px)))
    tradeDockPanel.style.height = `${h}px`
    tradeDockPanel.style.minHeight = `${h}px`
    tradeDockPanel.style.maxHeight = `${h}px`
    setTradeDockMaximized(h >= maxH - TRADE_DOCK_MAX_SLOP, maxH - h < TRADE_DOCK_SQUEEZE_PX)
    return h
  }
  const onTradeDockGripMove = (ev: PointerEvent) => {
    if (tradeDockDragPointer === null) return
    const rawDelta = tradeDockDragStartY - ev.clientY
    if (!tradeDockDragMoved) {
      if (Math.abs(rawDelta) < TRADE_DOCK_DRAG_SLOP) return
      // Drag intent confirmed — reveal the panel (if closed) so it can now track the pointer.
      tradeDockDragMoved = true
      tradeDockRow?.classList.remove('rw-foot__trade-dock-row--collapsed')
      tradeDockPanel?.classList.add('rw-order-book--resizing')
      rwRoot.classList.add('rw-root--dock-resizing')
      syncTradeDockToggleUi()
      // Transitions are off now, so the footer/panel sizes read here are the settled ones.
      measureTradeDockChrome()
    }
    const h = applyTradeDockHeight(tradeDockDragStartH + rawDelta)
    if (h !== undefined) tradeDockCustomHeight = h
    resizeChartAfterLayout()
  }
  const endTradeDockGripDrag = (ev: PointerEvent) => {
    if (tradeDockDragPointer === null) return
    tradeDockGrip?.releasePointerCapture?.(tradeDockDragPointer)
    tradeDockDragPointer = null
    if (tradeDockDragMoved) {
      const finalH = tradeDockPanel?.getBoundingClientRect().height ?? 0
      tradeDockPanel?.classList.remove('rw-order-book--resizing')
      rwRoot.classList.remove('rw-root--dock-resizing')
      if (finalH <= TRADE_DOCK_CLOSE_H) {
        tradeDockRow?.classList.add('rw-foot__trade-dock-row--collapsed')
        if (tradeDockPanel) {
          tradeDockPanel.style.height = ''
          tradeDockPanel.style.minHeight = ''
          tradeDockPanel.style.maxHeight = ''
        }
        tradeDockCustomHeight = null
        setTradeDockMaximized(false)
      }
      syncTradeDockToggleUi()
      resizeChartAfterLayout()
    }
    tradeDockDragMoved = false
    ev.preventDefault()
  }
  const onTradeDockGripDown = (ev: PointerEvent) => {
    if (!tradeDockPanel || ev.button !== 0) return
    tradeDockDragPointer = ev.pointerId
    tradeDockDragStartY = ev.clientY
    tradeDockDragStartH = isTradeDockOpen() ? tradeDockPanel.getBoundingClientRect().height : 0
    tradeDockDragMoved = false
    tradeDockGrip?.setPointerCapture?.(ev.pointerId)
    ev.preventDefault()
  }
  tradeDockGrip?.addEventListener('pointerdown', onTradeDockGripDown)
  tradeDockGrip?.addEventListener('pointermove', onTradeDockGripMove)
  tradeDockGrip?.addEventListener('pointerup', endTradeDockGripDrag)
  tradeDockGrip?.addEventListener('pointercancel', endTradeDockGripDrag)
  // A plain click never reaches move/threshold, so it's already a no-op; this just guards
  // against any residual click side-effects (e.g. focus ring) bubbling elsewhere.
  tradeDockGrip?.addEventListener('click', (ev) => ev.preventDefault())
  cleanupFns.push(() => {
    tradeDockGrip?.removeEventListener('pointerdown', onTradeDockGripDown)
    tradeDockGrip?.removeEventListener('pointermove', onTradeDockGripMove)
    tradeDockGrip?.removeEventListener('pointerup', endTradeDockGripDrag)
    tradeDockGrip?.removeEventListener('pointercancel', endTradeDockGripDrag)
  })

  // Custom order-type dropdown; the hidden native select stays the source of truth.
  const orderTypeUi = host.querySelector('[data-rw-order-type-ui]') as HTMLElement | null
  const orderTypeBtn = host.querySelector('[data-rw-order-type-btn]') as HTMLButtonElement | null
  const orderTypeMenu = host.querySelector('[data-rw-order-type-menu]') as HTMLElement | null
  const orderTypeLabel = host.querySelector('[data-rw-order-type-label]') as HTMLElement | null
  const paintOrderType = () => {
    const value = orderTypeSelect?.value ?? 'market'
    orderTypeMenu?.querySelectorAll<HTMLElement>('[data-rw-order-type-opt]').forEach((opt) => {
      const active = opt.dataset.rwOrderTypeOpt === value
      opt.setAttribute('aria-selected', active ? 'true' : 'false')
      opt.classList.toggle('rw-order-type__opt--active', active)
      const label = opt.querySelector('.rw-order-type__opt-label')?.textContent
      if (active && orderTypeLabel && label) orderTypeLabel.textContent = label
    })
  }
  const closeOrderTypeMenu = () => {
    if (!orderTypeMenu || orderTypeMenu.hidden) return
    orderTypeMenu.hidden = true
    orderTypeUi?.classList.remove('rw-order-type--open')
    orderTypeBtn?.setAttribute('aria-expanded', 'false')
  }
  const onOrderTypeToggle = (event: MouseEvent) => {
    event.stopPropagation()
    if (!orderTypeMenu) return
    if (!orderTypeMenu.hidden) {
      closeOrderTypeMenu()
      return
    }
    paintOrderType()
    orderTypeMenu.hidden = false
    orderTypeUi?.classList.add('rw-order-type--open')
    orderTypeBtn?.setAttribute('aria-expanded', 'true')
  }
  const onOrderTypePick = (event: MouseEvent) => {
    const opt = (event.target as HTMLElement).closest<HTMLElement>('[data-rw-order-type-opt]')
    const next = opt?.dataset.rwOrderTypeOpt
    if (!next || !orderTypeSelect) return
    if (orderTypeSelect.value !== next) {
      orderTypeSelect.value = next
      orderTypeSelect.dispatchEvent(new Event('change', { bubbles: true }))
    }
    paintOrderType()
    closeOrderTypeMenu()
  }
  const onOrderTypeOutside = (event: PointerEvent) => {
    if (!orderTypeUi?.contains(event.target as Node)) closeOrderTypeMenu()
  }
  const onOrderTypeEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeOrderTypeMenu()
  }
  orderTypeBtn?.addEventListener('click', onOrderTypeToggle)
  orderTypeMenu?.addEventListener('click', onOrderTypePick)
  document.addEventListener('pointerdown', onOrderTypeOutside, true)
  window.addEventListener('keydown', onOrderTypeEscape)
  paintOrderType()
  cleanupFns.push(() => {
    orderTypeBtn?.removeEventListener('click', onOrderTypeToggle)
    orderTypeMenu?.removeEventListener('click', onOrderTypePick)
    document.removeEventListener('pointerdown', onOrderTypeOutside, true)
    window.removeEventListener('keydown', onOrderTypeEscape)
  })

  /** Filled in once the session's account and candles are ready. */
  const deskHooks: {
    getMarket: () => TradePanelMarket | null
    onOrder: (direction: 'long' | 'short') => void
    onMoreOptions: () => void
    onPreview: (direction: 'long' | 'short' | null) => void
    getTrades: () => TradePanelTrades | null
    onStopToEntry: (id: string) => void
    onCloseHalf: (id: string) => void
    onCloseTrade: (id: string) => void
    onNote: (tradeNum: number) => void
  } = {
    getMarket: () => null,
    onOrder: () => {},
    onMoreOptions: () => {},
    onPreview: () => {},
    getTrades: () => null,
    onStopToEntry: () => {},
    onCloseHalf: () => {},
    onCloseTrade: () => {},
    onNote: () => {},
  }
  const tradePanelOpenBtn = host.querySelector('[data-rw-tp-open]') as HTMLButtonElement | null
  const tradePanel =
    qtyInput && orderTypeSelect && tradePanelOpenBtn
      ? mountReplayTradePanel({
          root: rwRoot,
          qtyInput,
          orderTypeSelect,
          scalperButton: btnScalperMode,
          openButton: tradePanelOpenBtn,
          getMarket: () => deskHooks.getMarket(),
          getScalperDistances: (price) => {
            const prices = scalperProtectionPrices(
              price,
              'long',
              scalperPrefs,
              replayInstrumentSizing(currentChartSymbol).pipSize,
            )
            return {
              stop: prices.stopLoss == null ? null : price - prices.stopLoss,
              target: prices.takeProfit == null ? null : prices.takeProfit - price,
            }
          },
          getCommission: readDefaultCommission,
          formatPrice: formatSessionPrice,
          getTrades: () => deskHooks.getTrades(),
          formatMoney,
          onStopToEntry: (id) => deskHooks.onStopToEntry(id),
          onCloseHalf: (id) => deskHooks.onCloseHalf(id),
          onCloseTrade: (id) => deskHooks.onCloseTrade(id),
          onNote: (tradeNum) => deskHooks.onNote(tradeNum),
          onOrder: (direction) => deskHooks.onOrder(direction),
          onMoreOptions: () => deskHooks.onMoreOptions(),
          onPreview: (direction) => deskHooks.onPreview(direction),
          onLayoutChange: resizeChartAfterLayout,
        })
      : null
  cleanupFns.push(() => tradePanel?.dispose())

  function captureSnapshotOrNotice() {
    const canvas = captureChartSnapshotCanvas(chartLwc)
    if (!canvas) {
      showReplayError('Chart is not ready for a snapshot yet.')
      return null
    }
    return canvas
  }

  async function runSnapshotAction(action: ChartSnapshotAction) {
    const canvas = captureSnapshotOrNotice()
    if (!canvas) return
    const shareUrl = window.location.href
    switch (action) {
      case 'download':
        downloadChartSnapshotCanvas(canvas, chartSnapshotFilename(currentChartSymbol))
        showReplayNotice('Snapshot downloaded.')
        break
      case 'copy-image': {
        const ok = await copyChartSnapshotCanvas(canvas)
        if (ok) showReplayNotice('Snapshot copied to clipboard.')
        else showReplayError('Could not copy image — check browser permissions.')
        break
      }
      case 'copy-link': {
        const ok = await copyChartShareLink(shareUrl)
        if (ok) showReplayNotice('Chart link copied.')
        else showReplayError('Could not copy link.')
        break
      }
      case 'open-tab':
        if (!openChartSnapshotInNewTab(canvas)) {
          showReplayError('Could not open snapshot in a new tab.')
        }
        break
    }
  }

  const snapshotMenu = btnTopSnapshot
    ? createChartSnapshotMenu({
        anchor: btnTopSnapshot,
        onAction: (action) => {
          void runSnapshotAction(action)
        },
        onOpenChange: (open) => {
          btnTopSnapshot!.setAttribute('aria-expanded', open ? 'true' : 'false')
          btnTopSnapshot!.classList.toggle('rw-top-snapshot--open', open)
        },
      })
    : null

  const onTopSnapshot = (e: MouseEvent) => {
    e.stopPropagation()
    snapshotMenu?.toggle()
  }
  btnTopSnapshot?.addEventListener('click', onTopSnapshot)
  cleanupFns.push(() => {
    btnTopSnapshot?.removeEventListener('click', onTopSnapshot)
    snapshotMenu?.dispose()
    btnTopSnapshot?.setAttribute('aria-expanded', 'false')
    btnTopSnapshot?.classList.remove('rw-top-snapshot--open')
  })

  const onSnapshotShortcut = (e: KeyboardEvent) => {
    if (state.disposed) return
    const key = e.key.toLowerCase()
    if (e.ctrlKey && e.altKey && key === 's') {
      e.preventDefault()
      void runSnapshotAction('download')
    } else if (e.ctrlKey && e.shiftKey && key === 's') {
      e.preventDefault()
      void runSnapshotAction('copy-image')
    } else if (e.altKey && !e.ctrlKey && !e.shiftKey && key === 's') {
      e.preventDefault()
      void runSnapshotAction('copy-link')
    }
  }
  window.addEventListener('keydown', onSnapshotShortcut, true)
  cleanupFns.push(() => window.removeEventListener('keydown', onSnapshotShortcut, true))

  const onTopFullscreen = () => toggleChartFullscreen()
  btnTopFullscreen?.addEventListener('click', onTopFullscreen)
  cleanupFns.push(() => btnTopFullscreen?.removeEventListener('click', onTopFullscreen))

  const onFullscreenChange = () => syncFullscreenButton()
  document.addEventListener('fullscreenchange', onFullscreenChange)
  cleanupFns.push(() => document.removeEventListener('fullscreenchange', onFullscreenChange))

  const onHome = () => opts?.onExit?.()
  btnHome?.addEventListener('click', onHome)
  btnChartBack?.addEventListener('click', onHome)
  cleanupFns.push(() => btnHome?.removeEventListener('click', onHome))
  cleanupFns.push(() => btnChartBack?.removeEventListener('click', onHome))

  const onFocusReplayBar = () => {
    setReplayDockOpen(true, { centerTop: true })
  }
  const focusReplayBtn = host.querySelector('[data-rw-focus-replay]')
  focusReplayBtn?.addEventListener('click', onFocusReplayBar)
  cleanupFns.push(() => focusReplayBtn?.removeEventListener('click', onFocusReplayBar))

  function lastBar(slice: Bar[]): Bar | null {
    const n = slice.length
    return n ? slice[n - 1]! : null
  }

  function updateSidePanelFromReplay(b: Bar | null) {
    if (!sidePanel || !backtestState.result || !b) return
    const snap = getBacktestSnapshotAtTime(backtestState.result, b.time, b.close)
    sidePanel.update({
      result: backtestState.result,
      snapshot: snap,
      isFinal: false,
      highlightTradeNum: backtestState.highlightTradeNum,
    })
    syncOrderPanelPosition()
  }

  function syncOrderPanelPosition() {
    /* right panel removed */
  }

  function updateRightPanel(_b: Bar | null, _prev: Bar | null) {
    updateSidePanelFromReplay(_b)
  }

  void (async () => {
    try {
    let selectBarChartActive = false
    let series: Awaited<ReturnType<typeof loadSessionBars>> | null = null
    applyFeedUi({ symbol: currentChartSymbol, loading: true })
    void fetchMarketDataHealth().then((health) => {
      marketHealth = health
    })
    try {
      setBootLoadStep(1)
      series = await loadSessionBars(currentChartSymbol, activeSession.name, undefined, {
        startDate: activeSession.startDate,
        endDate: activeSession.endDate,
        bootFast: true,
        resumeSec: restoredReplay?.replayCursorEndSec,
      })
      setBootLoadStep(2)
    } catch (err) {
      console.error('[ChartLoad]', err)
      marketHealth = marketHealth ?? (await fetchMarketDataHealth().catch(() => null))
      applyFeedUi({ symbol: currentChartSymbol, loadFailed: true })
      if (tvChartMode) {
        showReplayError(`Failed to load ${symUi}. Check the data feed and try another symbol from search.`)
      } else if (subbarHeadEl) {
        subbarHeadEl.innerHTML = `<span style="color:#787b86">Failed to load <strong>${symUi}</strong>. Check the data feed and try another symbol from search.</span>`
      }
      chartVolEl.innerHTML = ''
      if (replayStatusEl) replayStatusEl.textContent = 'Replay · load failed'
      await endBootLoading(true)
      return
    }
    if (state.disposed || !series) {
      await endBootLoading(true)
      return
    }
    if (series.dataSource && usesMarketDataSession(currentChartSymbol)) {
      feedLabel = `Tradeneu · ${series.dataSource}`
    }
    let chartBars = filterSessionChartBars(series.bars, activeSession)
    const hasSessionDates = Boolean(activeSession.startDate?.trim() || activeSession.endDate?.trim())
    if (
      !chartBars.length &&
      series.bars.length >= MIN_BOOT_CHART_BARS &&
      !hasSessionDates &&
      !/synthetic|empty:session-range/i.test(series.dataSource ?? '')
    ) {
      chartBars = series.bars.slice()
    }
    let sessionReplayStartIndex = sessionStartReplayIndex(chartBars, activeSession.startDate)
    const emptyDateRange =
      hasSessionDates &&
      (!chartBars.length ||
        !sessionWindowHasBars(chartBars, activeSession.startDate, activeSession.endDate))
    applyFeedUi({
      symbol: currentChartSymbol,
      dataSource: series.dataSource,
      barCount: series.bars.length,
      timeframe: series.timeframe,
      emptyDateRange,
    })

    if (!chartBars.length || emptyDateRange) {
      await abortChartNoData(hasSessionDates)
      return
    }

    hideChartEmptyState()
    chartTimeframe = series.timeframe
    let replayTimeframe = chartTimeframe
    /** Sub-minute replay step series (10s, 30s, …) when chart stays on minute+. */
    let replayStepSourceBars: Bar[] = []

    let source1mBars = chartBars.slice()
    const sourceLocalSecondBars = new Map<number, Bar[]>()
    let tickChartData: TickChartData = { kind: 'synthetic', pointBars: [] }
    let sourceTickBars: Bar[] = []
    let dukascopyTicksReady = false
    let useFullSessionTicks = readFullSessionTicks()
    let tickBarsWindowed = false
    let sessionBarsWindowed = Boolean(series.windowed)
    /** Where the trader wants to be while a burst of step clicks is still being served. */
    let replayStepWanted: number | null = null
    let moreBarsTask: Promise<boolean> | null = null
    /** Bumped when the symbol or the dates change, so a late download is dropped. */
    let sessionBarsEpoch = 0
    let aheadComplete = false
    let behindComplete = false
    let aheadRetryAt = 0
    let sessionEndShown = false
    /** True when the cursor is on the session's last candle and nothing more can be loaded. */
    function sessionEndReached(): boolean {
      const r = state.replay
      if (!r || source1mBars.length < 2 || state.tickReplayWindowed) return false
      const bars = r.getBars()
      if (!bars.length || r.getState().index < bars.length || state.canLoadAhead?.()) return false
      const { endSec } = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      if (endSec == null) return false
      const lastSec = Number(source1mBars[source1mBars.length - 1]!.time)
      // Seconds charts hold only part of a long session; their last candle is not its end.
      if (sessionBarsWindowed && !aheadComplete && lastSec < endSec - 60) return false
      const step = resolveIntervalPick(chartTimeframe)?.stepSec ?? 60
      return Number(bars[bars.length - 1]!.time) + Math.max(60, step) > lastSec
    }
    const sessionLazyFetchRef: { fn: ((req: LazyFetchBarsRequest) => Promise<boolean>) | null } = {
      fn: null,
    }
    let fullTickLoadGen = 0
    let lastTickChartPaintAt = 0
    let skipTvReplayPaintOnce = false
    let replay!: ReplayController
    let tickLoadUsedProgressive = false
    let canResample = inferTimeframeFromBars(source1mBars) === '1m'
    let tickBarSeries: TickBarSeries | null = null
    let tickWindowSlideBusy = false
    let tickPrefetchBusy = false
    let tickPrefetchGen = 0
    /** End of last successfully loaded tick chunk (unix sec). */
    let tickLoadedEndSec = 0

    /** Cap synthetic tick expansion so boot stays responsive on long 1m histories. */
    const SYNTHETIC_TICK_MAX_1M_BARS = 4000

    function sessionTicksEligible(): boolean {
      return (
        canLoadDukascopyTicks(currentChartSymbol) &&
        sessionTickRangeSec(activeSession.startDate, activeSession.endDate) != null
      )
    }

    function hasLocalSecondBars(step: number): boolean {
      return (sourceLocalSecondBars.get(step)?.length ?? 0) >= 2
    }

    function medianBarStepSec(bars: Bar[], sample = 48): number {
      if (bars.length < 2) return 60
      const steps: number[] = []
      const n = Math.min(bars.length, sample)
      for (let i = 1; i < n; i++) {
        const d = Number(bars[i]!.time) - Number(bars[i - 1]!.time)
        if (Number.isFinite(d) && d > 0) steps.push(d)
      }
      if (!steps.length) return 60
      steps.sort((a, b) => a - b)
      return steps[Math.floor(steps.length / 2)]!
    }

    function setSourceSecondBars(step: number, bars: Bar[]) {
      if (bars.length >= 2) sourceLocalSecondBars.set(step, bars)
      else sourceLocalSecondBars.delete(step)
    }

    function localSecondIntervalPick(pick: IntervalPick): boolean {
      const step = pick.stepSec ?? 60
      return pick.kind === 'time' && isLocalSecondStep(step) && hasLocalSecondBars(step)
    }

    async function loadSourceSecondBars(
      step: number,
      loadOpts?: { noCache?: boolean },
    ): Promise<Bar[]> {
      if (!sessionTicksEligible() || !isLocalSecondStep(step)) return []
      const tickRange = sessionTickRangeSec(activeSession.startDate, activeSession.endDate)
      if (!tickRange) return []
      const sessionStartSec = activeSession.startDate?.trim()
        ? parseSessionDateToSec(activeSession.startDate, 'start')
        : undefined
      const series = await fetchMarketBarsSeries(currentChartSymbol, DEFAULT_MARKET_BAR_CHAIN, {
        interval: secondStepToInterval(step),
        startSec: tickRange.startSec,
        endSec: tickRange.endSec,
        sessionStartSec: sessionStartSec ?? undefined,
        minBars: 2,
        noCache: loadOpts?.noCache,
      })
      if (!series?.bars.length) return []
      const bars = filterSessionChartBars(series.bars, activeSession)
      if (bars.length < 2) return []
      if (medianBarStepSec(bars) >= maxMedianStepForSecondBars(step)) return []
      return fillTimeBarGaps(bars, step)
    }

    async function preloadLocalSecondBarsForPick(pick: IntervalPick | null | undefined) {
      if (!pick || !sessionTicksEligible()) return
      const step = pick.stepSec ?? 60
      if (!isLocalSecondStep(step) || hasLocalSecondBars(step)) return
      setSourceSecondBars(step, await loadSourceSecondBars(step))
    }

    /** Build replay transport bars for decoupled step (minute aggregate or sub-minute ticks). */
    async function resolveReplayStepBars(pick: IntervalPick): Promise<Bar[]> {
      const step = pick.stepSec ?? 60
      if (step >= 60) return buildReplayStepBars(source1mBars, pick)

      await preloadLocalSecondBarsForPick(pick)
      if (localSecondIntervalPick(pick)) {
        return sourceLocalSecondBars.get(step)!.slice()
      }

      if (sessionTicksEligible()) {
        if (tickChartData.kind !== 'dukascopy') {
          const ok = await ensureDukascopyTickSource(null, { forceWindowed: false })
          if (!ok) {
            ensureSyntheticTickSource()
          }
        }
        const fromTicks = barsForSubMinuteInterval(tickChartData, step)
        if (fromTicks.length >= 2) return fromTicks
      }

      // Fallback: synthetic second bars from 1m history (no Dukascopy session required).
      if (ensureSyntheticTickSource()) {
        const synth = barsForSubMinuteInterval(tickChartData, step)
        if (synth.length >= 2) return synth
      }
      return []
    }

    function capped1mForSynthetic(): Bar[] {
      if (source1mBars.length <= SYNTHETIC_TICK_MAX_1M_BARS) return source1mBars
      return source1mBars.slice(-SYNTHETIC_TICK_MAX_1M_BARS)
    }

    function resetTickChartSource() {
      fullTickLoadGen += 1
      tickPrefetchGen += 1
      dukascopyTicksReady = false
      tickBarsWindowed = false
      tickChartData = { kind: 'synthetic', pointBars: [] }
      sourceTickBars = []
      tickBarSeries = null
      tickPrefetchBusy = false
      tickLoadedEndSec = 0
      state.tickReplayUnit = 'bar'
      state.tickReplayWindowed = false
    }
    resetTickChartSource()

    function tvCandleBarsForTickMode(): Bar[] {
      return source1mBars.length >= 2 ? source1mBars.slice() : []
    }

    /** Wall-clock time for a 1-based tick replay index (tick-only chartBars). */
    function wallTimeSecForTickReplayIndex(index: number): number | null {
      if (!chartBars.length) return null
      const idx0 = Math.max(0, Math.min(chartBars.length, Math.round(index)) - 1)
      if (tickBarSeries) {
        const ms = tickTimeMsAtBar(tickBarSeries, idx0)
        if (ms != null && Number.isFinite(ms)) return Math.floor(ms / 1000)
      }
      const b = chartBars[idx0]
      return b ? Number(b.time) : null
    }

    function tvRevealCountFromTickReplayIndex(index: number): number {
      const candles = tvCandleBarsForTickMode()
      if (!candles.length) return Math.max(1, Math.min(index, chartBars.length || 1))
      if (index >= chartBars.length) return candles.length
      const t = wallTimeSecForTickReplayIndex(index)
      if (t == null) return candles.length
      return Math.max(1, Math.min(candles.length, barIndexAtOrBeforeTime(candles, t) + 1))
    }

    /**
     * TV display for tick replay: keep full 1m candle history, and update the
     * forming minute candle from ticks so playback is visibly advancing.
     */
    function tvTickModeDisplay(replayIndex: number): { all: Bar[]; display: Bar[] } {
      const base = tvCandleBarsForTickMode()
      if (!base.length) {
        const slice = replay.slice()
        return { all: chartBars, display: slice.length ? slice : chartBars }
      }
      const all = base.map((b) => ({ ...b }))
      if (replayIndex >= chartBars.length) {
        return { all, display: all }
      }

      const reveal = tvRevealCountFromTickReplayIndex(replayIndex)
      if (tickBarSeries && reveal > 0) {
        const forming = formingMinuteOhlcFromTicks(tickBarSeries, replayIndex - 1)
        if (forming) {
          const bi = barIndexAtOrBeforeTime(all, forming.minuteSec)
          const existing = all[bi]
          if (existing && Math.floor(Number(existing.time) / 60) * 60 === forming.minuteSec) {
            all[bi] = {
              ...existing,
              open: forming.open,
              high: forming.high,
              low: forming.low,
              close: forming.close,
              volume: forming.volume,
            }
          }
        }
      }
      return { all, display: all.slice(0, Math.max(1, reveal)) }
    }

    /** Map a TV 1m pick index → 1-based tick replay index. */
    function tickReplayIndexFromTvCandleIndex(candleIdx: number): number {
      if (!tickBarSeries || !chartBars.length) {
        return Math.max(1, Math.min(chartBars.length || 1, candleIdx + 1))
      }
      const candles = tvCandleBarsForTickMode()
      const bar = candles[Math.max(0, Math.min(candles.length - 1, candleIdx))]
      if (!bar) return chartBars.length
      const endMs = (Number(bar.time) + 60) * 1000 - 1
      const firstMs = tickTimeMsAtBar(tickBarSeries, 0)
      if (firstMs != null && endMs < firstMs) return 1
      return Math.min(chartBars.length, barIndexForTickTimeMs(tickBarSeries, endMs) + 1)
    }

    function tvBarsForChart(bars: Bar[]): Bar[] {
      const pick = resolveIntervalPick(chartTimeframe)
      if (pick?.kind === 'tick') {
        const candles = tvCandleBarsForTickMode()
        if (candles.length >= 2) return candles
      }
      return bars
    }

    function resolveTickReplayIndex(
      nextBars: Bar[],
      cursorTimeSec: number | null,
      switchOpts?: { enteringTicks?: boolean; prevIndex?: number; prevBarsLen?: number },
    ): number {
      if (!nextBars.length) return 1

      const prevIndex = switchOpts?.prevIndex
      const prevLen = switchOpts?.prevBarsLen
      // Live end of previous interval → live end of tick window only when entering tick mode.
      if (prevIndex != null && prevLen != null && prevLen > 0) {
        if (prevIndex >= prevLen - 1 && switchOpts?.enteringTicks) {
          return nextBars.length
        }
      }

      if (cursorTimeSec != null && tickBarSeries) {
        const tickIdx = barIndexForTickTimeMs(tickBarSeries, cursorTimeSec * 1000) + 1
        return Math.max(1, Math.min(nextBars.length, tickIdx))
      }

      if (cursorTimeSec != null) {
        const wallIdx = barIndexAtOrBeforeTime(nextBars, cursorTimeSec)
        return Math.max(1, Math.min(nextBars.length, wallIdx))
      }

      if (switchOpts?.enteringTicks) return nextBars.length
      const startIdx = sessionStartReplayIndex(nextBars, activeSession.startDate)
      return Math.min(nextBars.length, Math.max(1, startIdx))
    }

    function syncTickReplayUiFlags(pick: IntervalPick | null) {
      const tickMode = pick?.kind === 'tick'
      state.tickReplayUnit = tickMode ? 'tick' : 'bar'
      state.tickReplayWindowed =
        !!pick &&
        intervalPickNeedsSubMinuteTicks(pick) &&
        tickBarsWindowed &&
        !useFullSessionTicks
      syncReplaySpeedUi()
      syncTickLineOverlayActive()
    }

    function syncTickLineOverlayActive() {
      const pick = resolveIntervalPick(chartTimeframe)
      const show =
        !!pick &&
        pick.kind === 'tick' &&
        !!state.tvChart &&
        tvCandleBarsForTickMode().length >= 2 &&
        !!tickBarSeries?.bars.length
      tickLineOverlay?.setActive(show && !selectBarChartActive)
    }

    function syncTickLineOverlay(index: number) {
      if (state.tickReplayUnit !== 'tick' || !state.tvChart) return
      tickLineOverlay?.sync(index)
    }

    function isTickTvReplay(): boolean {
      return state.tickReplayUnit === 'tick' && !!state.tvChart
    }

    function isTickTvPickZone(_barIndex: number): boolean {
      return isTickTvReplay()
    }

    function refreshTickBarSeries(pick: IntervalPick, bars: Bar[]) {
      if (pick.kind !== 'tick') {
        tickBarSeries = null
        syncTickReplayUiFlags(pick)
        return
      }
      const tickN = pick.tickCount ?? 1
      const built = tickBarSeriesForInterval(tickChartData, tickN)
      tickBarSeries = built ? alignTickBarSeries(built, bars) : null
      syncTickReplayUiFlags(pick)
    }

    async function maybeExtendWindowedReplay(replayIndex: number) {
      if (!state.replay?.getState().playing) return
      if (
        tickWindowSlideBusy ||
        useFullSessionTicks ||
        !tickBarsWindowed ||
        tickChartData.kind !== 'dukascopy'
      ) {
        return
      }
      const pick = resolveIntervalPick(chartTimeframe)
      if (!pick || !intervalPickNeedsSubMinuteTicks(pick)) return
      if (replayIndex < chartBars.length - REPLAY_TICK_WINDOW_MARGIN) return

      if (pick.kind === 'tick') {
        void prefetchNextTickChunks()
        if (tickPrefetchBusy) return
      }

      const fullRange = sessionTickRangeSec(activeSession.startDate, activeSession.endDate)
      if (!fullRange) return

      const cursorBarIdx = Math.max(0, Math.min(chartBars.length - 1, replayIndex - 1))
      const anchorMs =
        pick.kind === 'tick'
          ? (tickTimeMsAtBar(
              tickBarSeries ?? {
                bars: chartBars,
                barToFirstTick: [],
                ticksPerBar: 1,
                quoteTicks: null,
              },
              cursorBarIdx,
            ) ?? Number(chartBars[cursorBarIdx]!.time) * 1000)
          : Number(chartBars[cursorBarIdx]!.time) * 1000
      const cursorSec = Math.floor(anchorMs / 1000)

      if (intervalPickIsSeconds(pick)) {
        const firstLoadedSec = Math.floor(Number(tickChartData.quoteTicks[0]!.timeMs) / 1000)
        const lastLoadedSec = Math.floor(
          Number(tickChartData.quoteTicks[tickChartData.quoteTicks.length - 1]!.timeMs) / 1000,
        )
        const edgeMarginSec = Math.max(30, (pick.stepSec ?? 10) * 3)
        if (cursorSec >= firstLoadedSec + edgeMarginSec && cursorSec <= lastLoadedSec - edgeMarginSec) {
          return
        }
      } else {
        const lastLoadedMs = Number(tickChartData.quoteTicks[tickChartData.quoteTicks.length - 1]!.timeMs)
        if (lastLoadedMs >= fullRange.endSec * 1000 - 500) return
      }

      const fetchRange = intervalPickIsSeconds(pick)
        ? windowedTickRangeSec(fullRange, cursorSec, SECONDS_REPLAY_WINDOW_SEC)
        : nextTickChunkRangeSec(
            fullRange,
            Math.floor(
              Number(tickChartData.quoteTicks[tickChartData.quoteTicks.length - 1]!.timeMs) / 1000,
            ),
            TICK_WINDOW_SEC,
          )
      if (!fetchRange) return

      tickWindowSlideBusy = true
      try {
        const series = await loadSessionTicks(currentChartSymbol, {
          startDate: activeSession.startDate,
          endDate: activeSession.endDate,
          startSec: fetchRange.startSec,
          endSec: fetchRange.endSec,
          maxTicks: intervalPickIsSeconds(pick)
            ? SECONDS_AGGREGATE_TICK_CAP
            : MAX_INTERVAL_TICK_BARS * 3,
        })
        if (!series?.ticks.length || state.disposed) return

        const merged = mergeQuoteTicksByTime(tickChartData.quoteTicks, series.ticks)
        tickChartData = dukascopyTickChartData(
          intervalPickIsSeconds(pick)
            ? sliceQuoteTicksAroundCursor(merged, cursorSec, SECONDS_AGGREGATE_TICK_CAP)
            : merged,
        )
        syncTickLoadedEndFromData()
        tickLoadedEndSec = Math.max(
          tickLoadedEndSec,
          fetchRange.endSec,
        )
        const nextBars = buildBarsForIntervalPick(pick, cursorSec)
        if (nextBars.length < 2) return
        const nextIndex =
          pick.kind === 'tick'
            ? Math.min(
                nextBars.length,
                barIndexForTickTimeMs(
                  tickBarSeries ?? tickBarSeriesForInterval(tickChartData, pick.tickCount ?? 1)!,
                  anchorMs,
                ) + 1,
              )
            : Math.max(1, Math.min(nextBars.length, barIndexAtOrBeforeTime(nextBars, cursorSec)))
        chartBars = nextBars
        if (state.tvChart) {
          const tvRes = intervalPillToTvResolution(chartTimeframe)
          const viewSnap = replayViewportLocked ? state.tvChart.captureLockedViewport() : null
          skipTvReplayPaintOnce = true
          const tvPast =
            pick.kind === 'tick'
              ? tvRevealCountFromTickReplayIndex(nextIndex)
              : nextIndex
          state.tvChart.swapInterval(tvBarsForChart(chartBars), tvRes, tvPast, viewSnap, {
            barPeriodSec: pick.kind === 'tick' ? 60 : intervalPickBarPeriodSec(pick),
            refit: false,
          })
          const wasPlaying = state.replay?.getState().playing ?? false
          replay.replaceBarsAt(chartBars, nextIndex)
          if (wasPlaying) state.replay?.play()
          skipTvReplayPaintOnce = false
        } else {
          const wasPlaying = state.replay?.getState().playing ?? false
          replay.replaceBarsAt(chartBars, nextIndex)
          if (wasPlaying) state.replay?.play()
        }
        if (pick.kind === 'tick') {
          void prefetchNextTickChunks()
        }
      } finally {
        tickWindowSlideBusy = false
      }
    }

    function syncTickLoadedEndFromData() {
      if (tickChartData.kind !== 'dukascopy' || !tickChartData.quoteTicks.length) {
        tickLoadedEndSec = 0
        return
      }
      tickLoadedEndSec = Math.floor(
        Number(tickChartData.quoteTicks[tickChartData.quoteTicks.length - 1]!.timeMs) / 1000,
      )
    }

    /**
     * After the first 10m chunk paints, keep fetching the next 10m pages in the
     * background until the session tick range is exhausted.
     */
    async function prefetchNextTickChunks() {
      if (
        tickPrefetchBusy ||
        useFullSessionTicks ||
        !tickBarsWindowed ||
        tickChartData.kind !== 'dukascopy' ||
        state.disposed
      ) {
        return
      }
      const pick = resolveIntervalPick(chartTimeframe)
      if (!pick || pick.kind !== 'tick') return

      const fullRange = sessionTickRangeSec(activeSession.startDate, activeSession.endDate)
      if (!fullRange) return
      if (tickLoadedEndSec <= 0) syncTickLoadedEndFromData()
      if (tickLoadedEndSec >= fullRange.endSec - 1) return

      const gen = ++tickPrefetchGen
      tickPrefetchBusy = true
      try {
        while (!state.disposed && gen === tickPrefetchGen && !useFullSessionTicks) {
          const chunk = nextTickChunkRangeSec(fullRange, tickLoadedEndSec, TICK_WINDOW_SEC)
          if (!chunk) break

          const series = await loadSessionTicks(currentChartSymbol, {
            startDate: activeSession.startDate,
            endDate: activeSession.endDate,
            startSec: chunk.startSec,
            endSec: chunk.endSec,
            maxTicks: MAX_INTERVAL_TICK_BARS * 3,
          })
          if (gen !== tickPrefetchGen || state.disposed) return
          if (!series?.ticks.length) {
            tickLoadedEndSec = chunk.endSec
            continue
          }
          if (tickChartData.kind !== 'dukascopy') return

          const merged = mergeQuoteTicksByTime(tickChartData.quoteTicks, series.ticks)
          tickChartData = dukascopyTickChartData(merged)
          syncTickLoadedEndFromData()
          tickLoadedEndSec = Math.max(tickLoadedEndSec, chunk.endSec)

          // Soft-merge into chart without stealing the user's viewport (tick mode only).
          const activePick = resolveIntervalPick(chartTimeframe)
          if (activePick?.kind === 'tick') {
            const slice = replay.slice()
            const cursorTimeSec = slice.length ? Number(slice[slice.length - 1]!.time) : null
            const nextBars = buildBarsForIntervalPick(activePick, cursorTimeSec)
            if (nextBars.length >= 2 && !state.replay?.getState().playing) {
              applyTickBarsToChart(nextBars, cursorTimeSec, { preserveViewport: true })
            }
          }

          if (tickLoadedEndSec >= fullRange.endSec - 1) {
            hideReplayNotice()
            showReplayNotice('Tick data loaded through session end.')
            break
          }
          await yieldToMain()
        }
      } finally {
        if (gen === tickPrefetchGen) tickPrefetchBusy = false
      }
    }

    function maybeShowWindowedTickNotice() {
      if (!tickBarsWindowed || useFullSessionTicks || !sessionTicksEligible()) {
        return
      }
      showReplayNoticeAction(
        '10-minute tick chunks — next pages load in the background while you replay.',
        'Load full session ticks',
        () => void loadFullSessionTicksProgressive(),
      )
    }

    function maybeShowWindowedSubMinuteNotice(pick: IntervalPick) {
      if (!tickBarsWindowed || useFullSessionTicks || !sessionTicksEligible()) {
        return
      }
      if (intervalPickIsSeconds(pick)) {
        showReplayNoticeAction(
          `${pick.pill} bars use a ${Math.max(1, Math.round(SECONDS_INITIAL_WINDOW_SEC / 60))}-minute tick window — more loads during replay.`,
          'Load full session ticks',
          () => void loadFullSessionTicksProgressive(),
        )
        return
      }
      maybeShowWindowedTickNotice()
    }

    function applyTickBarsToChart(
      nextBars: Bar[],
      cursorTimeSec: number | null,
      opts?: { preserveViewport?: boolean },
    ) {
      if (nextBars.length < 2) return
      const tvRes = intervalPillToTvResolution(chartTimeframe)
      const nextIndex = resolveTickReplayIndex(nextBars, cursorTimeSec, {
        enteringTicks: resolveIntervalPick(chartTimeframe)?.kind === 'tick',
        prevIndex: replay.getState().index,
        prevBarsLen: replay.getBars().length,
      })
      chartBars = nextBars
      const activePick = resolveIntervalPick(chartTimeframe)
      if (activePick) refreshTickBarSeries(activePick, nextBars)
      if (state.tvChart) {
        const viewSnap = opts?.preserveViewport ? state.tvChart.captureLockedViewport() : null
        skipTvReplayPaintOnce = true
        const tvSeries = tvBarsForChart(chartBars)
        const tvPast =
          activePick?.kind === 'tick'
            ? tvRevealCountFromTickReplayIndex(nextIndex)
            : nextIndex
        state.tvChart.swapInterval(tvSeries, tvRes, tvPast, viewSnap, {
          barPeriodSec: activePick
            ? activePick.kind === 'tick'
              ? 60
              : intervalPickBarPeriodSec(activePick)
            : 60,
        })
        replay.replaceBarsAt(chartBars, nextIndex)
        skipTvReplayPaintOnce = false
        if (viewSnap) {
          requestAnimationFrame(() => {
            void state.tvChart?.restoreVisibleRange(viewSnap)
          })
        }
      } else {
        replay.replaceBarsAt(chartBars, nextIndex)
      }
      state.redrawDrawings?.()
    }

    async function loadFullSessionTicksProgressive(): Promise<boolean> {
      if (!sessionTicksEligible()) return false
      const range = sessionTickRangeSec(activeSession.startDate, activeSession.endDate)
      if (!range) return false

      const gen = ++fullTickLoadGen
      useFullSessionTicks = true
      writeFullSessionTicks(true)
      tickBarsWindowed = false
      dukascopyTicksReady = false

      const accTicks: QuoteTick[] = []
      let truncated = false
      let overlayActive = false

      const showProgress = (loaded: number, done: boolean) => {
        if (!overlayActive) {
          setChartLoading(true, 'Loading full tick history…')
          overlayActive = true
        } else if (chartLoadingText) {
          chartLoadingText.textContent = done
            ? 'Finalizing tick chart…'
            : `Loading full tick history… ${loaded.toLocaleString()} ticks`
        }
      }

      try {
        showProgress(0, false)
        const series = await loadSessionTicks(currentChartSymbol, {
          startDate: activeSession.startDate,
          endDate: activeSession.endDate,
          startSec: range.startSec,
          endSec: range.endSec,
          noCache: true,
          maxTicks: DEFAULT_MAX_CHART_TICKS,
          onBatch: async (batch, info) => {
            if (gen !== fullTickLoadGen || state.disposed) return
            if (batch.length) accTicks.push(...batch)
            truncated = info.truncated
            if (!accTicks.length) return

            tickChartData = dukascopyTickChartData(accTicks)
            sourceTickBars = []
            dukascopyTicksReady = true

            const now = Date.now()
            const shouldPaint =
              info.done || now - lastTickChartPaintAt >= TICK_CHART_UPDATE_THROTTLE_MS
            if (!shouldPaint) return

            lastTickChartPaintAt = now
            const pick = resolveIntervalPick(chartTimeframe)
            if (!pick || !intervalPickNeedsSubMinuteTicks(pick)) return

            const slice = replay.slice()
            const cursorTimeSec = slice.length ? Number(slice[slice.length - 1]!.time) : null
            const nextBars = buildBarsForIntervalPick(pick, cursorTimeSec)
            if (nextBars.length < 2) return

            showProgress(info.total, info.done)
            applyTickBarsToChart(nextBars, cursorTimeSec, { preserveViewport: true })
            await yieldToMain()
          },
        })

        if (gen !== fullTickLoadGen || state.disposed) return false
        if (!series?.ticks.length) return false

        tickChartData = dukascopyTickChartData(series.ticks)
        dukascopyTicksReady = true
        tickBarsWindowed = false

        const pick = resolveIntervalPick(chartTimeframe)
        if (pick && intervalPickNeedsSubMinuteTicks(pick)) {
          const slice = replay.slice()
          const cursorTimeSec = slice.length ? Number(slice[slice.length - 1]!.time) : null
          const nextBars = buildBarsForIntervalPick(pick, cursorTimeSec)
          if (nextBars.length >= 2) {
            applyTickBarsToChart(nextBars, cursorTimeSec, { preserveViewport: true })
          }
        }

        if (truncated || series.truncated) {
          showReplayNotice(
            `Tick history capped at ${DEFAULT_MAX_CHART_TICKS.toLocaleString()} ticks for performance. Narrow the session date range for more.`,
          )
        } else {
          hideReplayNotice()
        }
        return true
      } finally {
        if (overlayActive) setChartLoading(false)
      }
    }

    function ensureSyntheticTickSource(): boolean {
      if (tickChartData.kind === 'synthetic' && tickChartData.pointBars.length >= 8) {
        sourceTickBars = tickChartData.pointBars
        return true
      }
      if (!canResample) return false
      const built = syntheticTickChartData(capped1mForSynthetic())
      tickChartData = built
      sourceTickBars = built.pointBars
      return sourceTickBars.length >= 8
    }

    let lastTickLoadFail: 'timeout' | 'empty' | 'range' | 'ineligible' | null = null

    async function ensureDukascopyTickSource(
      cursorTimeSec: number | null = null,
      opts?: {
        forceWindowed?: boolean
        windowSec?: number
        refreshWindow?: boolean
        timeoutMs?: number
        tvVisibleMidSec?: number | null
      },
    ): Promise<boolean> {
      lastTickLoadFail = null
      const wantFull = useFullSessionTicks && !opts?.forceWindowed
      if (
        !opts?.refreshWindow &&
        dukascopyTicksReady &&
        tickChartData.kind === 'dukascopy' &&
        (wantFull ? !tickBarsWindowed : true)
      ) {
        return tickChartData.quoteTicks.length >= 8
      }
      if (!sessionTicksEligible()) {
        lastTickLoadFail = 'ineligible'
        return false
      }

      if (wantFull) {
        tickLoadUsedProgressive = true
        return loadFullSessionTicksProgressive()
      }
      tickLoadUsedProgressive = false

      const fullRange = sessionTickRangeSec(activeSession.startDate, activeSession.endDate)
      if (!fullRange) {
        lastTickLoadFail = 'range'
        return false
      }
      const windowSec = opts?.windowSec ?? TICK_WINDOW_SEC
      const cursorCandidates = subMinuteTickCursorCandidates(
        fullRange,
        source1mBars,
        cursorTimeSec,
        opts?.tvVisibleMidSec ?? null,
      )
      const candidates =
        windowSec <= SECONDS_INITIAL_WINDOW_SEC
          ? cursorCandidates.slice(0, 2)
          : cursorCandidates
      const timeoutMs = opts?.timeoutMs ?? TICK_LOAD_TIMEOUT_MS
      const maxTicksForFetch =
        windowSec <= SECONDS_INITIAL_WINDOW_SEC ? SECONDS_AGGREGATE_TICK_CAP : MAX_INTERVAL_TICK_BARS * 3
      let series: Awaited<ReturnType<typeof loadSessionTicks>> = null

      for (const cursor of candidates) {
        const fetchRange = windowedTickRangeSec(fullRange, cursor, windowSec)
        if (fetchRange.endSec <= fetchRange.startSec) continue

        let timedOut = false
        const hit = await Promise.race([
          loadSessionTicks(currentChartSymbol, {
            startDate: activeSession.startDate,
            endDate: activeSession.endDate,
            startSec: fetchRange.startSec,
            endSec: fetchRange.endSec,
            maxTicks: maxTicksForFetch,
            noCache: opts?.refreshWindow === true,
          }),
          new Promise<null>((resolve) => {
            window.setTimeout(() => {
              timedOut = true
              resolve(null)
            }, timeoutMs)
          }),
        ])
        if (timedOut) {
          lastTickLoadFail = 'timeout'
          return false
        }
        if (hit?.ticks.length) {
          series = hit
          if (hit.ticks.length < 8) continue
          if (cursorTimeSec != null) {
            const firstSec = Math.floor(Number(hit.ticks[0]!.timeMs) / 1000)
            const lastSec = Math.floor(Number(hit.ticks[hit.ticks.length - 1]!.timeMs) / 1000)
            if (cursorTimeSec < firstSec || cursorTimeSec > lastSec) continue
          }
          break
        }
      }

      if (!series?.ticks.length) {
        lastTickLoadFail = 'empty'
        return false
      }
      tickChartData = dukascopyTickChartData(series.ticks)
      sourceTickBars = []
      dukascopyTicksReady = true
      tickBarsWindowed = true
      syncTickLoadedEndFromData()
      return series.ticks.length >= 8
    }

    function intervalPickIsTick(pick: IntervalPick): boolean {
      return pick.kind === 'tick'
    }

    /** Tick or sub-minute second bars are built from quote tick data. */
    function intervalPickNeedsSubMinuteTicks(pick: IntervalPick): boolean {
      if (pick.kind === 'tick') return true
      return (pick.stepSec ?? 60) < 60
    }

    function intervalPickIsSeconds(pick: IntervalPick): boolean {
      return pick.kind === 'time' && (pick.stepSec ?? 60) < 60
    }

    function tvBarPeriodSecForPill(pill: string): number {
      const pick = resolveIntervalPick(pill)
      return pick ? intervalPickBarPeriodSec(pick) : 60
    }

    function lwcTimeAxisOptsForInterval(pill: string) {
      const pick = resolveIntervalPick(pill)
      if (!intervalPickNeedsSecondsAxis(pick)) {
        return { timeAxisSecondsVisible: false as const, timeAxisUtcMinutes: 5 as const }
      }
      const step = pick!.kind === 'tick' ? 1 : (pick!.stepSec ?? 1)
      return {
        timeAxisSecondsVisible: true as const,
        subMinuteStepSec: step,
      }
    }

    function maybeShowTickIntervalNotices(pick: IntervalPick) {
      if (intervalPickIsTick(pick)) {
        if (tickBarsWindowed && !useFullSessionTicks && sessionTicksEligible()) {
          maybeShowWindowedTickNotice()
          return
        }
        const parts: string[] = []
        if (tvChartMode) {
          parts.push(
            'Tick replay uses synthetic ticks from 1m bars unless you load full Dukascopy ticks.',
          )
        }
        if (tickChartData.kind === 'synthetic') {
          parts.push('4 ticks per minute (O→H→L→C) — matches candle shape.')
        }
        if (parts.length) showReplayNotice(parts.join(' '))
        else hideReplayNotice()
        return
      }
      if (intervalPickIsSeconds(pick)) {
        if (localSecondIntervalPick(pick)) {
          hideReplayNotice()
          return
        }
        if (tickBarsWindowed && !useFullSessionTicks && sessionTicksEligible()) {
          maybeShowWindowedSubMinuteNotice(pick)
          return
        }
        if (tickChartData.kind !== 'dukascopy') {
          showReplayNotice('Sub-minute bars require Dukascopy tick data and session dates.')
        } else {
          hideReplayNotice()
        }
      }
    }

    function buildBarsForIntervalPick(pick: IntervalPick, cursorTimeSec: number | null = null): Bar[] {
      if (pick.kind === 'tick') {
        const tickN = pick.tickCount ?? 1
        let dataForBuild: TickChartData = tickChartData
        if (tickChartData.kind === 'dukascopy' && !useFullSessionTicks) {
          const estTicks = tickChartData.quoteTicks.length
          if (estTicks > MAX_INTERVAL_TICK_BARS * tickN) {
            const windowTicks = sliceQuoteTicksAroundCursor(
              tickChartData.quoteTicks,
              cursorTimeSec,
              MAX_INTERVAL_TICK_BARS * tickN,
            )
            dataForBuild = dukascopyTickChartData(windowTicks)
          }
        }
        const built = tickBarSeriesForInterval(dataForBuild, tickN)
        let tickOnly = built?.bars ?? barsForTickInterval(tickChartData, tickN)
        if (!useFullSessionTicks && tickOnly.length > MAX_INTERVAL_TICK_BARS) {
          tickOnly = capBarsAroundTime(tickOnly, cursorTimeSec, MAX_INTERVAL_TICK_BARS)
          tickBarsWindowed = true
        } else if (!useFullSessionTicks && tickChartData.kind === 'dukascopy') {
          tickBarsWindowed = true
        } else {
          tickBarsWindowed = false
        }
        // Replay series is ticks only — TV paints 1m candles separately.
        tickBarSeries = built ? alignTickBarSeries(built, tickOnly) : null
        syncTickReplayUiFlags(pick)
        return tickOnly
      }
      tickBarsWindowed = false
      tickBarSeries = null
      syncTickReplayUiFlags(pick)
      const step = pick.stepSec ?? 60
      if (step < 60) {
        if (isLocalSecondStep(step) && hasLocalSecondBars(step)) {
          tickBarsWindowed = false
          return sourceLocalSecondBars.get(step)!.slice()
        }
        const dataForBuild = tickChartDataForSecondsBuild(
          tickChartData,
          cursorTimeSec,
          useFullSessionTicks,
        )
        let secBars = barsForSubMinuteInterval(dataForBuild, step)
        if (!useFullSessionTicks && secBars.length > MAX_INTERVAL_TICK_BARS) {
          secBars = capBarsAroundTime(secBars, cursorTimeSec, MAX_INTERVAL_TICK_BARS)
          tickBarsWindowed = true
        } else if (tickChartData.kind === 'dukascopy' && !useFullSessionTicks) {
          tickBarsWindowed = true
        } else {
          tickBarsWindowed = false
        }
        return secBars
      }
      return step === 60 ? source1mBars.slice() : aggregateOHLCV(source1mBars, step)
    }

    async function applyPreferredChartInterval(atBoot = false) {
      const minBars = atBoot ? MIN_BOOT_CHART_BARS : 2
      const preferred = readDefaultChartInterval()
      const pick = resolveIntervalPick(preferred)
      if (!pick) {
        chartTimeframe = '1m'
        chartBars = source1mBars.slice()
        return
      }
      if (intervalPickNeedsSubMinuteTicks(pick)) {
        if (atBoot) {
          chartTimeframe = '1m'
          chartBars = source1mBars.slice()
          return
        }
        if (!sessionTicksEligible()) {
          chartTimeframe = '1m'
          chartBars = source1mBars.slice()
          return
        }
        if (localSecondIntervalPick(pick)) {
          const nextBars = buildBarsForIntervalPick(pick)
          if (nextBars.length >= minBars) {
            chartTimeframe = pick.pill
            chartBars = nextBars
          } else {
            chartTimeframe = '1m'
            chartBars = source1mBars.slice()
          }
          return
        }
        const ok = await ensureDukascopyTickSource()
        if (!ok) {
          chartTimeframe = '1m'
          chartBars = source1mBars.slice()
          return
        }
        const nextBars = buildBarsForIntervalPick(pick)
        if (nextBars.length >= minBars) {
          chartTimeframe = pick.pill
          chartBars = nextBars
        } else {
          chartTimeframe = '1m'
          chartBars = source1mBars.slice()
        }
        return
      }
      if (!canResample || preferred === '1m') {
        chartTimeframe = '1m'
        chartBars = source1mBars.slice()
        return
      }
      const step = pick.stepSec ?? 60
      if (step < 60) {
        chartTimeframe = '1m'
        chartBars = source1mBars.slice()
        return
      }
      const nextBars = step === 60 ? source1mBars.slice() : aggregateOHLCV(source1mBars, step)
      if (nextBars.length >= minBars) {
        chartTimeframe = pick.pill
        chartBars = nextBars
      } else {
        chartTimeframe = '1m'
        chartBars = source1mBars.slice()
      }
    }

    /** Pre-load local second bars when default interval is synced locally. */
    if (sessionTicksEligible()) {
      await Promise.race([
        preloadLocalSecondBarsForPick(resolveIntervalPick(readDefaultChartInterval())),
        new Promise<void>((resolve) => window.setTimeout(resolve, 8_000)),
      ])
    }

    /** Apply user default interval at boot (minute+ only — tick/sub-minute load lazily on pick). */
    if (canResample) {
      await applyPreferredChartInterval(true)
      // The replay opens on the chart's own candles, so it also steps by them.
      replayTimeframe = chartTimeframe
      sessionReplayStartIndex = sessionStartReplayIndex(chartBars, activeSession.startDate)
    }

    function computeInitialVisibleForBars(bars: Bar[]) {
      const pick = resolveIntervalPick(chartTimeframe)
      if (pick?.kind === 'tick') {
        return Math.min(150, Math.max(60, bars.length))
      }
      if (pick && intervalPickIsSeconds(pick)) {
        const step = pick.stepSec ?? 1
        const target = step <= 1 ? 300 : step <= 5 ? 180 : 120
        return Math.min(target, Math.max(60, bars.length))
      }
      if (intervalPickNeedsSecondsAxis(pick)) {
        return Math.min(200, Math.max(60, bars.length))
      }
      if (chartTimeframe === '1m' || inferTimeframeFromBars(bars) === '1m') {
        return Math.min(TV_1M_DEFAULT_VISIBLE_BARS, Math.max(2, bars.length))
      }
      return undefined
    }
    intervalPill.textContent = chartTimeframe
    if (replayDockTf) replayDockTf.textContent = chartTimeframe

    const replayAccount = createReplayAccount(
      initialCash,
      restoredReplay?.account ?? null,
      replayInstrumentSizing(currentChartSymbol),
      readDefaultCommission,
    )
    /**
     * Current market — bar close = last price on the candle
     * (top of a green body / bottom of a red body — matches TV's last-price label).
     */
    function bidAskFromBar(b: Bar): { bid: number; ask: number; spread: number } {
      return bidAskAround(b.close, replayInstrumentSizing(currentChartSymbol))
    }
    const applyCurrentScalperProtection = (position: {
      id: string
      entryPrice: number
      direction: 'long' | 'short'
      stopLoss: number | null
      takeProfit: number | null
      pipSize?: number
    }) =>
      applyScalperProtection(
        position,
        canUseScalperAutoBreakEven()
          ? scalperPrefs
          : { ...scalperPrefs, autoBreakEven: false },
        replayAccount,
      )
    let positionOverlay: ReturnType<typeof mountChartPositionOverlay> | null = null
    let tickLineOverlay: TickLineOverlayHandle | null = null
    let journalHighlightTrade: number | undefined
    let persistReplayTimer: ReturnType<typeof setTimeout> | null = null
    let persistPropTimer: ReturnType<typeof setTimeout> | null = null

    const partialCloseDialogEl = host.querySelector(
      '[data-rw-partial-close-dialog]',
    ) as HTMLDialogElement | null
    const closeByHand = (id: string, quantity: number) => {
      const ctrl = state.replay
      if (!ctrl) return
      const b = lastBar(ctrl.slice())
      if (!b) return
      const { bid, ask } = bidAskFromBar(b)
      const pos = replayAccount.getPositions().find((item) => item.id === id)
      if (!pos) return
      const closed = replayAccount.closePartialPosition(
        id,
        quantity,
        pos.direction === 'long' ? bid : ask,
        // A wide candle starts before an order that filled inside it.
        { exitTime: Math.max(Number(b.time), pos.entryTime), exitReason: 'manual' },
      )
      if (!closed) return
      schedulePersistReplay()
      syncTradingUi(b)
      showReplayToast(
        quantity >= pos.qty
          ? 'Position closed'
          : `${Number(quantity.toFixed(2))} lots closed · ${Number((pos.qty - quantity).toFixed(2))} lots remaining`,
      )
    }
    const partialCloseDialog = partialCloseDialogEl
      ? mountPartialCloseDialog(partialCloseDialogEl, { formatMoney, onConfirm: closeByHand })
      : null
    if (partialCloseDialog) cleanupFns.push(() => partialCloseDialog.destroy())

    /** Asks how much to close, or closes the whole trade at once when the trader turned the question off. */
    const openPartialClose = (id: string) => {
      const pos = replayAccount.getPositions().find((item) => item.id === id)
      if (!pos) return
      if (readConfirmCloseTrade()) partialCloseDialog?.open(pos)
      else closeByHand(id, pos.qty)
    }

    const jumpReplayToTime = async (timeSec: number) => {
      const ctrl = state.replay
      if (!ctrl) return
      ctrl.pause()
      await ensureBarsCover(timeSec)
      if (state.disposed) return
      const bars = ctrl.getBars()
      if (!bars.length) return
      let idx = bars.findIndex((bar) => Number(bar.time) >= timeSec)
      if (idx < 0) idx = bars.length - 1
      void seekReplayToIndex(idx + 1, false, { preserveView: true })
    }

    const journalAssetLabel = () => `${brokerTag(feedLabel)}:${formatDisplaySymbol(currentChartSymbol)}`

    function buildJournalEntry(tradeNum: number): TradeJournalDialogEntry | null {
      // Matches the display order of the Closed Positions table (most recent first).
      const ordered = [...replayAccount.getClosedTrades()].reverse()
      const idx = ordered.findIndex((item) => item.tradeNum === tradeNum)
      if (idx < 0) return null
      const trade = ordered[idx]!
      const prevTrade = idx > 0 ? ordered[idx - 1] : null
      const nextTrade = idx < ordered.length - 1 ? ordered[idx + 1] : null
      return {
        trade,
        asset: journalAssetLabel(),
        onSave: (num, journal) => {
          if (!replayAccount.updateTradeJournal(num, journal)) return
          schedulePersistReplay()
        },
        getPrev: prevTrade ? () => buildJournalEntry(prevTrade.tradeNum) : undefined,
        getNext: nextTrade ? () => buildJournalEntry(nextTrade.tradeNum) : undefined,
        listAllTrades: (): TradeJournalListRow[] => {
          const closedRows: TradeJournalListRow[] = replayAccount.getClosedTrades().map((t) => ({
            key: `closed:${t.tradeNum}`,
            asset: journalAssetLabel(),
            direction: t.direction,
            status: t.pnl,
            timestampMs: t.entryRealTime ?? t.entryTime * 1000,
          }))
          const openRows: TradeJournalListRow[] = replayAccount.getPositions().map((p) => ({
            key: `open:${p.id}`,
            asset: journalAssetLabel(),
            direction: p.direction,
            status: 'open' as const,
            timestampMs: p.entryRealTime ?? p.entryTime * 1000,
          }))
          return [...openRows, ...closedRows]
        },
        onSelectTradeFromList: (key) => {
          const [kind, idOrNum] = key.split(':')
          if (kind !== 'closed') return
          const target = buildJournalEntry(Number(idOrNum))
          if (target) openTradeJournalDialog(target)
        },
        onCaptureChartScreenshot: async () => {
          // In TradingView chart mode, use TV's own client-side snapshot API - it
          // mirrors exactly what its built-in camera/screenshot tool produces
          // (header legend, price/time scale, drawings), and being TV's own render
          // it never picks up our custom overlays drawn on top of the widget (e.g.
          // the floating replay "select bar" toolbar).
          if (tvChartMode && state.tvChart) {
            const tvCanvas = await state.tvChart.captureScreenshot()
            if (tvCanvas) return chartSnapshotPreviewDataUrl(tvCanvas)
            showReplayError('Chart is not ready for a snapshot yet.')
            return null
          }
          // Native (Lightweight Charts) mode: compose the symbol/OHLC header bar +
          // the chart itself + the time-range footer bar to match what's on screen.
          const footStripEl = host.querySelector('.rw-foot__strip--tv') as HTMLElement | null
          const canvas = await captureChartSnapshotWithChrome([subbarHeadEl, chartCanvas, footStripEl])
          if (!canvas) {
            showReplayError('Chart is not ready for a snapshot yet.')
            return null
          }
          return chartSnapshotPreviewDataUrl(canvas)
        },
      }
    }

    let highlightedTradeNum: number | null = null
    let tradeHighlightGen = 0

    const tradeTimeSec = (t: number) => {
      const n = Number(t)
      if (!Number.isFinite(n)) return 0
      return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n)
    }

    /** Candle a fill landed on — arrow marks hang off its wick, not the fill price. */
    function tradeBarRangeAt(timeSec: number): { high: number; low: number } | null {
      const bars = state.replay?.getBars() ?? []
      if (!bars.length) return null
      let match: Bar | null = null
      for (const bar of bars) {
        if (tradeTimeSec(Number(bar.time)) <= timeSec) match = bar
        else break
      }
      const bar = match ?? bars[0]!
      const high = Number(bar.high)
      const low = Number(bar.low)
      if (!Number.isFinite(high) || !Number.isFinite(low)) return null
      return { high, low }
    }

    function applyTradeHighlight(mode: 'drawing' | 'arrows' = 'drawing') {
      const tv = state.tvChart
      if (!tv) return
      if (highlightedTradeNum == null) {
        tv.setTradeRangeHighlight(null)
        return
      }
      const trade = replayAccount
        .getClosedTrades()
        .find((item) => item.tradeNum === highlightedTradeNum)
      if (!trade) {
        tv.setTradeRangeHighlight(null)
        return
      }
      tv.setTradeRangeHighlight({
        direction: trade.direction,
        entryTime: trade.entryTime,
        exitTime: trade.exitTime,
        entryPrice: trade.entryPrice,
        exitPrice: trade.exitPrice,
        stopLoss: trade.initialStopLoss ?? null,
        takeProfit:
          trade.maxTakeProfit != null && Number.isFinite(trade.maxTakeProfit)
            ? trade.maxTakeProfit
            : null,
        profit: trade.pnl >= 0,
        mode,
        formatPrice: formatSessionPrice,
        entryBar: tradeBarRangeAt(tradeTimeSec(trade.entryTime)),
        exitBar: tradeBarRangeAt(tradeTimeSec(trade.exitTime)),
      })
    }

    cleanupFns.push(() => {
      tradeHighlightGen += 1
      highlightedTradeNum = null
    })

    const closeHalf = (id: string) => {
      const pos = replayAccount.getPositions().find((item) => item.id === id)
      if (pos) closeByHand(id, Math.max(0.01, Math.floor(pos.qty * 50 + 1e-6) / 100))
    }
    const stopToEntry = (id: string) => {
      const pos = replayAccount.getPositions().find((item) => item.id === id)
      if (!pos) return
      if (!isValidReplayExitPrice(pos.direction, 'stop_loss', pos.entryPrice, currentMarkForPosition(pos))) {
        showReplayError('This trade is not in profit yet, so the stop loss cannot move to the entry price.')
        return
      }
      setPositionExitPrice(id, 'stop_loss', pos.entryPrice)
    }
    const openJournalFor = (tradeNum: number) => {
      const entry = buildJournalEntry(tradeNum)
      if (entry) openTradeJournalDialog(entry)
    }
    deskHooks.getTrades = () => ({
      open: replayAccount.getPositions(),
      markFor: currentMarkForPosition,
      closed: replayAccount.getClosedTrades(),
    })
    deskHooks.onCloseHalf = closeHalf
    deskHooks.onStopToEntry = stopToEntry
    deskHooks.onCloseTrade = openPartialClose
    deskHooks.onNote = openJournalFor

    const orderBookEl = host.querySelector('[data-rw-order-book]') as HTMLElement | null
    const orderBookTabsEl = host.querySelector('[data-rw-ob-tabs]') as HTMLElement | null
    const orderBook = orderBookEl && orderBookTabsEl
      ? mountReplayOrderBook(orderBookEl, {
          tabsHost: orderBookTabsEl,
          onTabPicked: () => setTradeDockOpen(true),
          onCloseHalf: closeHalf,
          onStopToEntry: stopToEntry,
          formatPrice: formatSessionPrice,
          formatMoney,
          onClosePosition: (id) => {
            openPartialClose(id)
          },
          onCancelPendingOrder: (id) => {
            if (!replayAccount.cancelPendingOrder(id)) return
            schedulePersistReplay()
            syncTradingUi(state.replay ? lastBar(state.replay.slice()) : null)
            showReplayToast('Pending order cancelled')
          },
          onJumpToTime: (timeSec) => {
            void jumpReplayToTime(timeSec)
          },
          onHighlightTrade: (tradeNum, mode) => {
            highlightedTradeNum = tradeNum
            const gen = ++tradeHighlightGen
            applyTradeHighlight(mode)
            if (tradeNum == null) return
            const trade = replayAccount
              .getClosedTrades()
              .find((item) => item.tradeNum === tradeNum)
            if (!trade) return
            // Never rescale the chart: keep the current pan/zoom and only slide the window
            // sideways (same span, so candle width is unchanged) if the trade is off-screen.
            const entrySec = tradeTimeSec(trade.entryTime)
            const exitSec = Math.max(tradeTimeSec(trade.exitTime), entrySec + 60)
            const view = state.tvChart?.captureVisibleRange()
            if (!view) return
            if (entrySec >= view.from && exitSec <= view.to) return
            const span = view.to - view.from
            if (!Number.isFinite(span) || span <= 0) return
            const center = (entrySec + exitSec) / 2
            void state.tvChart
              ?.restoreVisibleRange({ from: center - span / 2, to: center + span / 2 })
              .then(() => {
                if (state.disposed || gen !== tradeHighlightGen) return
                applyTradeHighlight(mode)
              })
          },
          onOpenJournal: openJournalFor,
        })
      : null
    if (orderBook) cleanupFns.push(() => orderBook.destroy())

    const propRules = normalizePropRules(activeSession.propRules ?? opts?.propRules)
    let propState: PropChallengeState =
      opts?.propResult ?? createInitialPropState(initialCash)
    let propTradingAllowed = activeSession.sessionType !== 'prop' || propState.status === 'active'

    function flushPersistProp() {
      if (persistPropTimer) {
        clearTimeout(persistPropTimer)
        persistPropTimer = null
      }
      if (activeSession.sessionType === 'prop') {
        opts?.onPropStateChange?.(propState)
      }
    }

    function schedulePersistProp() {
      if (!opts?.onPropStateChange || activeSession.sessionType !== 'prop') return
      if (persistPropTimer) clearTimeout(persistPropTimer)
      persistPropTimer = setTimeout(flushPersistProp, 400)
    }

    cleanupFns.push(() => flushPersistProp())

    function evaluatePropIfNeeded(b: Bar | null): boolean {
      if (activeSession.sessionType !== 'prop') {
        if (propBannerEl) {
          propBannerEl.hidden = true
          propBannerEl.innerHTML = ''
        }
        tradePanel?.setChallenge(null)
        propTradingAllowed = true
        return true
      }

      const mark = b?.close ?? 0
      const barTime = b ? Number(b.time) : Math.floor(Date.now() / 1000)
      const ba = b ? bidAskFromBar(b) : undefined
      const equity = replayAccount.summary(mark, ba).equity
      const prevStatus = propState.status
      const result = evaluatePropChallenge({
        rules: propRules,
        state: propState,
        equity,
        barTimeSec: barTime,
      })
      propState = result.state
      if (propBannerEl) renderPropBanner(propBannerEl, result.eval)
      const dayLimit = (propState.dayStartEquity * propRules.maxDailyLossPct) / 100
      const totalLimit = (propState.peakEquity * propRules.maxDrawdownPct) / 100
      const profitGoal = (propState.startingEquity * propRules.profitTargetPct) / 100
      tradePanel?.setChallenge({
        status: propState.status,
        dayLeft: Math.max(0, dayLimit - (propState.dayStartEquity - equity)),
        dayLimit,
        totalLeft: Math.max(0, totalLimit - (propState.peakEquity - equity)),
        totalLimit,
        profitLeft: Math.max(0, profitGoal - (equity - propState.startingEquity)),
        profitGoal,
      })

      if (prevStatus === 'active' && propState.status !== 'active') {
        replay.pause()
        syncPlayBtnPaused()
        propTradingAllowed = false
        showReplayNotice(
          propState.status === 'passed'
            ? 'Prop challenge passed — replay paused. Reset account in Journal to try again.'
            : 'Prop challenge failed — replay paused. Reset account in Journal to try again.',
        )
        flushPersistProp()
      } else {
        propTradingAllowed = propState.status === 'active'
        if (prevStatus !== propState.status) flushPersistProp()
        else schedulePersistProp()
      }
      return propTradingAllowed
    }

    let coupledCursorMemory: { endSec: number; tf: string; index: number } | null = null

    function replayCursorEndSecForSnapshot(): number | undefined {
      const r = state.replay
      if (!r) return undefined
      const index = r.getState().index
      const decoupled = isDecoupledReplay()
      if (
        !decoupled &&
        coupledCursorMemory &&
        coupledCursorMemory.tf === chartTimeframe &&
        coupledCursorMemory.index === index
      ) {
        return coupledCursorMemory.endSec
      }
      const pick = resolveIntervalPick(replayTimeframe)
      if (!pick || pick.kind !== 'time') return undefined
      const bars = r.getBars()
      const end = cursorEndSecForStepIndex(bars, replayBarSec(bars), index)
      return end > 0 ? end : undefined
    }

    /** Seconds covered by one bar of the series being replayed, which can be finer than the step. */
    function replayBarSec(bars: Bar[]): number {
      const replayPick = resolveIntervalPick(replayTimeframe)
      if (replayPick && isDecoupledReplay()) return replayStepBarSec(bars, replayPick)
      return effectiveReplayStepSec(bars, resolveIntervalPick(chartTimeframe)?.stepSec ?? 60)
    }

    /**
     * Chart candles can only show what closed by `endSec`. Keep the exact time when they fall short,
     * so orders are not checked twice over the same minutes and a finer interval returns to it.
     * Call before the candles are handed to the replay.
     */
    function rememberCoupledCursor(index: number, endSec: number | null | undefined) {
      coupledCursorMemory = null
      const pick = resolveIntervalPick(chartTimeframe)
      if (endSec == null || pick?.kind !== 'time' || (pick.stepSec ?? 60) < 60) return
      const landed = Math.max(1, Math.min(index, chartBars.length))
      if (cursorEndSecForStepIndex(chartBars, pick.stepSec ?? 60, landed) < endSec) {
        coupledCursorMemory = { endSec, tf: chartTimeframe, index: landed }
      }
    }

    function buildReplaySnapshot(): SessionReplaySnapshot {
      let replayBarIndex = state.replay?.getState().index
      if (replayBarIndex != null && isDecoupledReplay()) {
        const paint = decoupledReplayPaint(replayBarIndex)
        if (paint?.display.length) replayBarIndex = paint.display.length
      }
      return {
        account: replayAccount.getPersisted(),
        replayBarIndex,
        replayCursorEndSec: replayCursorEndSecForSnapshot(),
        savedAt: Date.now(),
      }
    }

    function flushPersistReplay() {
      if (persistReplayTimer) {
        clearTimeout(persistReplayTimer)
        persistReplayTimer = null
      }
      opts?.onReplayStateChange?.(buildReplaySnapshot())
    }

    function schedulePersistReplay() {
      if (!opts?.onReplayStateChange) return
      if (persistReplayTimer) clearTimeout(persistReplayTimer)
      persistReplayTimer = setTimeout(flushPersistReplay, 400)
    }

    cleanupFns.push(() => flushPersistReplay())

    // Closing the tab, refreshing, or switching away doesn't always run the component's
    // normal dispose/cleanup path (that only fires on in-app navigation, e.g. the Home
    // button). Without these, the replay cursor a trader was paused on could silently
    // never get saved, so resuming the session later would fall back to the session start.
    const onPageHideOrUnload = () => flushPersistReplay()
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushPersistReplay()
    }
    window.addEventListener('pagehide', onPageHideOrUnload)
    window.addEventListener('beforeunload', onPageHideOrUnload)
    document.addEventListener('visibilitychange', onVisibilityChange)
    cleanupFns.push(() => {
      window.removeEventListener('pagehide', onPageHideOrUnload)
      window.removeEventListener('beforeunload', onPageHideOrUnload)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    })

    function renderJournalPanel(markPrice: number) {
      const b = lastBar(replay.slice())
      const ba = b ? bidAskFromBar(b) : undefined
      const sum = replayAccount.summary(markPrice, ba)
      const trades = replayAccount.getClosedTrades()
      if (journalStatsEl) {
        renderReplayJournalStats(journalStatsEl, {
          initialCash,
          equity: sum.equity,
          realizedPnL: sum.realizedPnL,
          unrealizedPnL: sum.unrealizedPnL,
          closedTrades: trades,
        })
      }
      if (journalTradesEl) {
        renderReplayJournal(journalTradesEl, trades, {
          fmtPrice: formatSessionPrice,
          highlightTradeNum: journalHighlightTrade,
        })
      }
      if (btnJournalExport) btnJournalExport.hidden = !trades.length
    }

    function renderManualPositionPanel(markPrice: number) {
      if (!sessionPositionEl || backtestState.result) return
      const positions = replayAccount.getPositions()
      if (!positions.length) {
        sessionPositionEl.innerHTML =
          '<p class="rw-session-empty">Use <strong>Buy</strong> or <strong>Sell</strong> to open a position.</p>'
        return
      }
      const b = lastBar(replay.slice())
      const ba = b ? bidAskFromBar(b) : null
      sessionPositionEl.innerHTML = positions
        .map((p) => {
          const mark = ba ? positionMarkPrice(p.direction, ba.bid, ba.ask) : markPrice
          const pnl = positionUnrealized(p, mark)
          const up = pnl >= 0
          return `<div class="rw-manual-pos">
            <span class="rw-manual-pos__dir rw-manual-pos__dir--${p.direction}">${p.direction === 'long' ? 'Long' : 'Short'}</span>
            <span>${p.qty} @ ${formatSessionPrice(p.entryPrice)}</span>
            <span class="rw-manual-pos__pnl${up ? ' rw-manual-pos__pnl--up' : ' rw-manual-pos__pnl--down'}">${formatMoney(pnl)}</span>
            <button type="button" class="rw-manual-pos__close" data-rw-close-pos="${p.id}" title="Close position">Close</button>
          </div>`
        })
        .join('')
    }

    function positionPriceHints(): number[] {
      const hints: number[] = []
      for (const p of replayAccount.getPositions()) {
        hints.push(p.entryPrice)
        if (p.takeProfit != null) hints.push(p.takeProfit)
        if (p.stopLoss != null) hints.push(p.stopLoss)
      }
      for (const order of replayAccount.getPendingOrders()) hints.push(order.triggerPrice)
      return hints
    }

    function positionLineColor(
      pos: { direction: 'long' | 'short'; entryPrice: number; qty: number },
      mark: number,
    ) {
      const pnl =
        pos.direction === 'long'
          ? (mark - pos.entryPrice) * pos.qty
          : (pos.entryPrice - mark) * pos.qty
      if (!Number.isFinite(pnl) || Math.abs(pnl) < 1e-9) return '#787b86'
      return pnl > 0 ? '#2962ff' : '#e65100'
    }

    function syncPositionOverlay(recreateLines = true) {
      state.trading?.setPositionPriceHints(positionPriceHints())
      const positions = replayAccount.getPositions()
      const b = lastBar(replay.slice())
      const markMid = b?.close ?? 0
      const ba = b ? bidAskFromBar(b) : null
      const usedTvShapes =
        state.tvChart?.syncReplayPositions(
          positions.map((p) => {
            const mark = ba ? positionMarkPrice(p.direction, ba.bid, ba.ask) : markMid
            return {
              id: p.id,
              direction: p.direction,
              qty: p.qty,
              entryPrice: p.entryPrice,
              entryTime: p.entryTime,
              takeProfit: p.takeProfit,
              stopLoss: p.stopLoss,
              lineColor: positionLineColor(p, mark),
            }
          }),
          {
            onClose: (id) => {
              openPartialClose(id)
            },
            formatPnl: (id) => {
              const pos = replayAccount.getPositions().find((x) => x.id === id)
              if (!pos) return ''
              const mark = ba ? positionMarkPrice(pos.direction, ba.bid, ba.ask) : markMid
              const pnl = positionUnrealized(pos, mark)
              const pts = positionPoints(pos, mark)
              const ptsLabel = String(Math.abs(Math.round(pts))).padStart(3, '0')
              const pnlSigned = pnl < 0 ? `-${Math.abs(pnl).toFixed(2)}` : Math.abs(pnl).toFixed(2)
              return `${ptsLabel}→${pnlSigned} USD`
            },
          },
        ) === true
      // TV shapes own the dashed BUY/SELL lines (candle-accurate). Keep DOM badges only.
      positionOverlay?.setSkipDomLines(usedTvShapes)
      positionOverlay?.setSuppressed(false)
      positionOverlay?.sync({ recreateLines: recreateLines && !usedTvShapes })
    }

    /** The volume pill is the disclosure for the session flags; collapsed to start. */
    let sessionFlagsExpanded = false
    let sessionsPopover: ChartSessionsPopoverApi | null = null
    let sessionsPopoverAnchor: HTMLElement | null = null

    function syncSessionStrip(bar?: Bar | null) {
      state.tvChart?.setHeaderButtonIcon(
        'sessions',
        sessionHeaderStripHtml(sessionReferenceSec(bar), sessionFlagsExpanded),
      )
      chartSplitChrome?.sync()
      sessionsPopover?.refresh()
    }

    function toggleSessionFlags() {
      // TradingView re-mounts the header slot on rebuild, so re-anchor whenever it changes.
      const anchor = state.tvChart?.getHeaderButton('sessions')
      if (!anchor) return
      if (!sessionsPopover || sessionsPopoverAnchor !== anchor) {
        sessionsPopover?.dispose()
        sessionsPopoverAnchor = anchor
        sessionsPopover = createChartSessionsPopover({
          anchor,
          getFlagsHtml: () => sessionFlagsHtmlAt(sessionReferenceSec()),
          onOpenChange: (open) => {
            sessionFlagsExpanded = open
            anchor.setAttribute('aria-expanded', open ? 'true' : 'false')
            syncSessionStrip()
          },
        })
      }
      sessionsPopover.toggle()
    }
    cleanupFns.push(() => {
      sessionsPopover?.dispose()
      sessionsPopover = null
      sessionsPopoverAnchor = null
    })

    function sessionReferenceSec(bar?: Bar | null): number {
      const replayBar = replay ? lastBar(replay.slice()) : null
      const sessionStartBar = chartBars[Math.max(0, sessionReplayStartIndex)]
      const candidate = bar ?? replayBar ?? sessionStartBar ?? lastBar(chartBars)
      const sec = Number(candidate?.time)
      return Number.isFinite(sec) ? sec : Math.floor(Date.now() / 1000)
    }

    /** Fill pending orders, move break-evens and take SL/TP exits for one bar. */
    function evaluateAccountOnBar(b: Bar): boolean {
      const mark = b.close
      const time = Number(b.time)
      const range = { open: b.open, high: b.high, low: b.low }
      let changed = false
      const pending = replayAccount.processPendingFills(time, mark, range)
      if (pending.filled.length) {
        pending.filled.forEach(applyCurrentScalperProtection)
        changed = true
        showReplayToast(`${pending.filled.length} pending order${pending.filled.length === 1 ? '' : 's'} filled`)
      }
      if (pending.cancelled.length) {
        changed = true
        showReplayToast('Pending order cancelled: insufficient buying power', 'error')
      }
      replayAccount.updateExcursions(time, mark, range)
      const breakEvenMoved = replayAccount.processBreakEven(time, mark, range)
      if (breakEvenMoved.length) {
        changed = true
        showReplayToast(
          `Auto Break-even moved ${breakEvenMoved.length} Stop Loss${breakEvenMoved.length === 1 ? '' : 'es'} to entry`,
        )
      }
      if (replayAccount.processExits(time, mark, range).length) changed = true
      return changed
    }

    /**
     * Seconds covered by one bar of the series being replayed, read off the bars around the
     * cursor: while an interval swap is under way the picked interval is not yet the one shown.
     */
    function transportStepSec(bars: Bar[], index: number): number {
      let step = Infinity
      for (let i = Math.max(1, index - 20); i < Math.min(bars.length, index + 20); i++) {
        const gap = Number(bars[i]!.time) - Number(bars[i - 1]!.time)
        if (gap > 0 && gap < step) step = gap
      }
      return Number.isFinite(step) ? step : 60
    }

    /** Market time the account has been evaluated through. */
    let accountThroughSec: number | null = null

    /**
     * Run the account over the price action between its last look and the cursor. A step burst,
     * a Go-to jump or a multi-bar play tick all reveal more than one bar, and a 30m step hides
     * the order its stop and target were reached in, so this walks the 1m bars underneath
     * wherever they are loaded. Keeping the place as a time, not a bar, means changing the
     * interval neither repeats price action nor skips any.
     */
    function evaluateRevealedBars(): boolean {
      const r = state.replay
      if (!r) return false
      const bars = r.getBars()
      const index = Math.min(r.getState().index, bars.length)
      const cursorBar = index > 0 ? bars[index - 1] : null
      if (!cursorBar) return false
      if (state.tickReplayUnit === 'tick') {
        accountThroughSec = null
        return evaluateAccountOnBar(cursorBar)
      }
      const stepSec = transportStepSec(bars, index)
      const cursorSec = Number(cursorBar.time)
      // After a move to a wider interval the cursor remembers the finer place it came from.
      const remembered = isDecoupledReplay() ? null : coupledCursorMemory
      const endSec =
        remembered && remembered.tf === chartTimeframe && remembered.index === index
          ? remembered.endSec
          : cursorSec + stepSec
      if (!Number.isFinite(endSec)) return false
      const from = accountThroughSec
      accountThroughSec = endSec
      let changed = false
      if (
        from != null &&
        endSec > from &&
        (replayAccount.getPositions().length || replayAccount.getPendingOrders().length)
      ) {
        const minutes = source1mBars
        const useMinutes =
          canResample &&
          stepSec > 60 &&
          minutes.length > 0 &&
          Number(minutes[0]!.time) <= from &&
          Number(minutes[minutes.length - 1]!.time) >= cursorSec
        const list = useMinutes ? minutes : bars
        const span = useMinutes ? 60 : stepSec
        let lo = 0
        let hi = list.length
        while (lo < hi) {
          const mid = (lo + hi) >> 1
          // A wide bar that was only partly seen still has price action to come.
          if (Number(list[mid]!.time) + span > from) hi = mid
          else lo = mid + 1
        }
        for (let i = lo; i < list.length && Number(list[i]!.time) + span <= endSec; i++) {
          if (evaluateAccountOnBar(list[i]!)) changed = true
        }
      }
      replayAccount.setSeenThrough(endSec)
      return changed
    }

    const whenEl = host.querySelector('[data-rw-when]') as HTMLElement | null
    let whenPainted = ''

    /** Where the replay is: its date, how far through the session, and the trades closed on the way. */
    function syncReplayWhen(b: Bar | null) {
      if (!whenEl || !b) return
      const nowSec = Number(b.time)
      const timeZone = resolveChartTimezone()
      const now = new Date(nowSec * 1000).toLocaleString('en-GB', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone,
      })
      const { startSec, endSec } = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      let progress = ''
      let bar = ''
      if (startSec != null && endSec != null && endSec > startSec) {
        const share = (sec: number) => Math.max(0, Math.min(100, ((sec - startSec) / (endSec - startSec)) * 100))
        const end = new Date(endSec * 1000).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
        const atLast = sessionEndReached()
        const finished = atLast && endSec <= Date.now() / 1000
        const at = (sec: number) => (finished ? 100 : share(sec))
        progress = finished
          ? `<span>Finished, ended ${end}</span>`
          : `<span>${atLast ? 'Latest candle' : `${Math.min(99, Math.floor(share(nowSec)))}% done`}, ends ${end}</span>`
        const dots = replayAccount
          .getClosedTrades()
          .slice(-60)
          .map(
            (trade) =>
              `<em class="${trade.pnl < 0 ? 'rw-desk-when__loss' : ''}" style="left:${share(tradeTimeSec(trade.exitTime)).toFixed(1)}%"></em>`,
          )
          .join('')
        bar = `<p aria-hidden="true"><i style="width:${at(nowSec).toFixed(1)}%"></i>${dots}</p>`
      }
      const markup = `<div><b>${now}</b>${progress}</div>${bar}`
      if (markup === whenPainted) return
      whenPainted = markup
      whenEl.innerHTML = markup
    }

    function syncTradingUi(b: Bar | null) {
      const mark = b?.close ?? 0
      const ba = b ? bidAskFromBar(b) : undefined
      let accountChanged = false
      if (b) {
        accountChanged = evaluateRevealedBars()
      }
      const sum = replayAccount.summary(mark, ba)
      // The mask travels with the value as a data attribute so the hidden state can render it
      // via `content: attr(...)` and stay in step with whatever figure is current.
      const paintMoney = (sel: string, text: string, n: number | null) => {
        host.querySelectorAll(sel).forEach((el) => {
          el.textContent = text
          ;(el as HTMLElement).dataset.rwMask = maskMoney(text)
          if (n === null) return
          el.classList.toggle('rw-trade-stats__val--up', n > 0)
          el.classList.toggle('rw-trade-stats__val--down', n < 0)
        })
      }
      paintMoney('.rw-bal', formatMoney(sum.equity), null)
      paintMoney('.rw-rp', formatMoney(sum.realizedPnL), sum.realizedPnL)
      paintMoney('.rw-up', formatMoney(sum.unrealizedPnL), sum.unrealizedPnL)
      renderManualPositionPanel(mark)
      renderJournalPanel(mark)
      orderBook?.sync({
        asset: formatDisplaySymbol(currentChartSymbol),
        provider: brokerTag(feedLabel),
        positions: replayAccount.getPositions(),
        pendingOrders: replayAccount.getPendingOrders(),
        closedTrades: replayAccount.getClosedTrades(),
        markPrice: mark,
        bidAsk: ba ?? null,
      })
      syncOrderPanelPosition()
      // Prefer soft sync — full recreate only when chart series revision changes.
      syncPositionOverlay(false)
      if (accountChanged) schedulePersistReplay()
      evaluatePropIfNeeded(b)
      tradePanel?.sync()
      // A candle still forming has one opening time however far the replay is into it.
      const r = isDecoupledReplay() ? state.replay : null
      syncReplayWhen(r ? (r.getBars()[r.getState().index - 1] ?? b) : b)
      syncSessionStrip(b)
      feedChartSplitGrid()
    }

    let trading: ReturnType<typeof createTradingChart> | null = null
    let chartCursorUi: ReturnType<typeof mountChartCursorUi> | null = null
    let tvBootBarsApplied = false
    let tvBootPaintDone = false
    let tvBootPaintInFlight: Promise<void> | null = null
    const tvIntervalSwap = { inProgress: false }
    let intervalPickBusy = false
    /** TV header changed while applyIntervalPick was busy — apply after current swap. */
    let pendingTvHeaderIntervalPick: IntervalPick | null = null
    /**
     * The next applyIntervalPick comes from a footer range button (5d, 1d, ...). That button
     * chose its own time window, so the swap must not restore the pre-click viewport over it.
     */
    let tvRangeButtonSwapNext = false
    let pendingTvRangeButtonSwap = false
    let pendingTvRangeSpanSec: number | null = null
    let footerRangeToken = 0
    /**
     * TV's own application of a range button's window is lost when the interval swap resets
     * the series, so set it again after the swap settles (and once more to outlast a late
     * reset). A newer click supersedes any window still waiting to be applied.
     */
    const applyFooterRangeWindowSoon = (spanSec: number | null) => {
      const token = ++footerRangeToken
      if (spanSec == null) return
      for (const ms of [500, 1600]) {
        window.setTimeout(() => {
          if (state.disposed || token !== footerRangeToken) return
          state.tvChart?.applyFooterRangeWindow(spanSec)
        }, ms)
      }
    }

    const setFootRangeActive = (label: string) => {
      host.querySelectorAll('.rw-foot__range').forEach((b) => {
        const el = b as HTMLElement
        el.classList.toggle('rw-foot__range--active', el.dataset.footRange === label)
      })
    }

    let useLightweightChart = true

    if (tvChartMode) {
      rwRoot.classList.add('rw-root--tv')
      chartHost.classList.add('rw-chart-host--tv')
      chartCanvas.classList.add('rw-chart-canvas--tv')
      chartTv.hidden = false
      await Promise.all([
        waitForChartHostLayout(chartCanvas, () => state.disposed),
        waitForChartHostLayout(chartHost, () => state.disposed),
      ])
      if (state.disposed) {
        await endBootLoading(true)
        return
      }
      await preloadTradingViewScript().catch((err) => {
        console.warn('[ChartBoot] TV script preload', err)
      })
      if (state.disposed) {
        await endBootLoading(true)
        return
      }
      const { startSec, endSec } = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      try {
        state.tvChart = await createTradingViewChart(chartTv, {
          symbol: formatDisplaySymbol(currentChartSymbol),
          resolution: intervalPillToTvResolution(chartTimeframe),
          theme: uiChartTheme === 'dark' ? 'dark' : 'light',
          dataSource: series.dataSource,
          savedState: activeLayout?.state ?? null,
          sessionStartSec: startSec,
          sessionEndSec: endSec,
          lazyFetchBars: (req) => sessionLazyFetchRef.fn?.(req) ?? Promise.resolve(false),
          initialSessionBars: {
            bars: tvBarsForChart(chartBars),
            resolution: intervalPillToTvResolution(chartTimeframe),
            barPeriodSec: tvBarPeriodSecForPill(chartTimeframe),
          },
          headerButtons: [
            {
              id: 'newlayout',
              title: 'Create a new empty chart layout',
              text: 'New Layout',
              align: 'left',
              insertBeforeIndicators: true,
              onClick: () => void createNewChartLayout(),
            },
            {
              id: 'sessions',
              title: 'Trading volume — show market sessions',
              iconHtml: sessionHeaderStripHtml(sessionReferenceSec(), sessionFlagsExpanded),
              align: 'right',
              insertBeforeRightUtilities: true,
              onClick: () => toggleSessionFlags(),
            },
            {
              id: 'layout',
              title: 'Chart layout',
              iconHtml: chartLayoutChipHtml(),
              align: 'right',
              insertBeforeRightUtilities: true,
              onClick: (event) => onChartLayoutChipClick(event),
            },
            {
              id: 'goto',
              title: 'Go To',
              text: 'Go To',
              leadingIconHtml: icons.replayGoto,
              align: 'right',
              insertBeforeRightUtilities: true,
              onClick: () => toggleReplayGoToMenu(),
            },
            {
              id: 'theme',
              title: 'Toggle theme',
              iconHtml: uiChartTheme === 'dark' ? icons.sun : icons.moon,
              align: 'right',
              insertBeforeRightUtilities: true,
              onClick: () => applyChartPaletteToggle(),
            },
          ],
          intervalSwapRef: tvIntervalSwap,
          onSymbolChange: (symbol) => {
            const next = symbol.trim().toUpperCase()
            if (next && next !== currentChartSymbol.trim().toUpperCase()) {
              applySymbolPick(next)
            }
          },
          onResolutionChange: (tvRes, meta) => {
            const pick = tvResolutionToIntervalPill(tvRes)
            if (!pick || pick.pill === chartTimeframe) return
            state.tvChart?.noteResolution(tvRes)
            const fromRangeButton = meta?.fromRangeButton === true
            const rangeSpanSec = fromRangeButton ? (meta?.rangeSpanSec ?? null) : null
            if (intervalPickBusy || tvIntervalSwap.inProgress) {
              // TV already switched — queue so we don't leave feed on the old TF (blank/stuck).
              pendingTvHeaderIntervalPick = pick
              pendingTvRangeButtonSwap = fromRangeButton
              pendingTvRangeSpanSec = rangeSpanSec
              return
            }
            tvRangeButtonSwapNext = fromRangeButton
            void applyIntervalPick(pick).then(() => applyFooterRangeWindowSoon(rangeSpanSec))
          },
        })
        state.tvChart.setSessionBars(
          tvBarsForChart(chartBars),
          intervalPillToTvResolution(chartTimeframe),
          tvBarPeriodSecForPill(chartTimeframe),
          { deferRefresh: true },
        )
        state.tvChart.setHistoricalAnchorIndex(Math.max(0, sessionReplayStartIndex - 1))
        tvBootBarsApplied = true
        hideReplayNotice()
        const tvBootSafetyTimer = window.setTimeout(() => {
          if (state.disposed || !tvChartMode || tvBootPaintDone) return
          console.warn('[ChartBoot] TradingView slow — revealing Lightweight Charts under TV')
          void revealLightweightChartFallback('TradingView boot timed out')
        }, 18_000)
        cleanupFns.push(() => window.clearTimeout(tvBootSafetyTimer))
      } catch (err) {
        console.error('[TradingView]', err)
        tvChartMode = false
        useLightweightChart = true
        state.tvChart?.dispose()
        state.tvChart = null
        chartTv.hidden = true
        chartHost.classList.remove('rw-chart-host--tv')
        chartCanvas.classList.remove('rw-chart-canvas--tv')
        rwRoot.classList.remove('rw-root--tv')
        const detail = err instanceof Error ? err.message : String(err)
        showReplayError(
          detail.includes('timeout') || detail.includes('unavailable')
            ? `TradingView chart unavailable (${detail}) — using Lightweight Charts.`
            : `TradingView chart unavailable — using Lightweight Charts. ${detail} Run npm run tv:sync if the charting_library bundle is missing.`,
        )
      }
      if (tvChartMode) {
      cleanupFns.push(() => {
        state.tvChart?.dispose()
        state.tvChart = null
        chartTv.hidden = true
        chartHost.classList.remove('rw-chart-host--tv')
        chartCanvas.classList.remove('rw-chart-canvas--tv')
        rwRoot.classList.remove('rw-root--tv')
      })
      void state.tvChart?.whenChartReady().then(() => {
        if (state.disposed) return
        bindTvOverlayObserver()
        bindChartLayoutSignals()
      })
      /* Iframe may appear slightly after ready — retry bind a few times. */
      window.setTimeout(() => {
        if (!state.disposed) bindTvOverlayObserver()
      }, 800)
      window.setTimeout(() => {
        if (!state.disposed) bindTvOverlayObserver()
      }, 2000)
      }
    }

    if (useLightweightChart) {
    trading = createTradingChart(chartLwc, {
      theme: tradingThemeFromUi(uiChartTheme),
      timeAxisUtcMinutes: 5,
      tenMinuteUtcShading: true,
    })
    state.trading = trading
    if (state.disposed) {
      trading.dispose()
      state.trading = null
      await endBootLoading(true)
      return
    }

    indicatorMgr = createChartIndicatorManager({ chart: trading.chart })
    if (activeChartIndicators.length) {
      indicatorMgr.restore(activeChartIndicators)
      paintIndicatorBar()
    }
    cleanupFns.push(() => {
      indicatorMgr?.dispose()
      indicatorMgr = null
    })

    chartCursorUi = mountChartCursorUi({
      chartHost,
      isBlocked: () => selectBarChartActive,
    })
    cleanupFns.push(() => chartCursorUi?.dispose())

    const navHandlers: Array<{ el: Element; fn: () => void }> = []
    host.querySelectorAll('[data-chart-nav]').forEach((btn) => {
      const fn = () => {
        const act = (btn as HTMLElement).dataset.chartNav
        if (act === 'zoom-in') trading!.zoomLogicalRange(0.78)
        else if (act === 'zoom-out') trading!.zoomLogicalRange(1.32)
        else if (act === 'left' || act === 'right') {
          const r = trading!.chart.timeScale().getVisibleLogicalRange()
          if (!r) return
          const span = Math.max(r.to - r.from, 4)
          const delta = Math.max(1, span * 0.22) * (act === 'left' ? -1 : 1)
          trading!.panLogicalRange(delta)
        } else if (act === 'refresh') trading!.resetTimeScaleView()
      }
      btn.addEventListener('click', fn)
      navHandlers.push({ el: btn, fn })
    })
    cleanupFns.push(() => navHandlers.forEach(({ el, fn }) => el.removeEventListener('click', fn)))

    const footRangeCleanups: Array<() => void> = []
    host.querySelectorAll<HTMLButtonElement>('.rw-foot__range').forEach((btn) => {
      const label = btn.dataset.footRange as FootRangeLabel | undefined
      if (!label) return
      const onFoot = () => {
        applyChartFootRange(label, chartBars, trading!)
        setFootRangeActive(label)
        trading!.repaintTimeShades()
      }
      btn.addEventListener('click', onFoot)
      footRangeCleanups.push(() => btn.removeEventListener('click', onFoot))
    })
    cleanupFns.push(() => footRangeCleanups.forEach((f) => f()))
    } /* end useLightweightChart */

    const footGotoDlg = host.querySelector('[data-rw-foot-goto-dialog]') as HTMLDialogElement | null
    const footGotoOpenBtn = host.querySelector('[data-rw-foot-goto]') as HTMLButtonElement | null
    const footGotoDateInput = host.querySelector('[data-rw-foot-goto-date]') as HTMLInputElement | null
    const footGotoOk = host.querySelector('[data-rw-foot-goto-ok]') as HTMLButtonElement | null
    const footGotoCancel = host.querySelector('[data-rw-foot-goto-cancel]') as HTMLButtonElement | null
    const footGotoClose = host.querySelector('[data-rw-foot-goto-close]') as HTMLButtonElement | null

    function scrollChartToLocalDay(ymd: string) {
      const parts = ymd.split('-').map(Number)
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return
      const [y, m0, d] = parts as [number, number, number]
      const t0 = Math.floor(new Date(y, m0 - 1, d, 0, 0, 0).getTime() / 1000)
      const t1 = Math.floor(new Date(y, m0 - 1, d, 23, 59, 59).getTime() / 1000)
      if (!Number.isFinite(t0) || chartBars.length < 1) return
      let i0 = 0
      let i1 = chartBars.length - 1
      for (let i = 0; i < chartBars.length; i++) {
        if (chartBars[i]!.time >= t0) {
          i0 = i
          break
        }
      }
      for (let j = chartBars.length - 1; j >= 0; j--) {
        if (chartBars[j]!.time <= t1) {
          i1 = j
          break
        }
      }
      if (i1 < i0 || !trading) return
      const span = Math.max(8, i1 - i0)
      const pad = Math.max(2, Math.floor(span * 0.15))
      const from = Math.max(0, i0 - pad) as Logical
      const to = Math.min(chartBars.length - 1, i1 + pad) as Logical
      trading.chart.timeScale().setVisibleLogicalRange({ from, to })
      trading.repaintTimeShades()
    }

    const closeFootGoto = () => {
      footGotoDlg?.close()
    }
    const onFootGotoOpen = () => {
      if (!footGotoDlg) return
      const last = chartBars[chartBars.length - 1]
      if (last && footGotoDateInput) {
        footGotoDateInput.value = localYmdFromSec(last.time)
      }
      footGotoDlg.showModal()
    }
    const onFootGotoOk = () => {
      const v = footGotoDateInput?.value?.trim()
      if (v) scrollChartToLocalDay(v)
      closeFootGoto()
    }
    footGotoOpenBtn?.addEventListener('click', onFootGotoOpen)
    footGotoOk?.addEventListener('click', onFootGotoOk)
    footGotoCancel?.addEventListener('click', closeFootGoto)
    footGotoClose?.addEventListener('click', closeFootGoto)
    cleanupFns.push(() => {
      footGotoOpenBtn?.removeEventListener('click', onFootGotoOpen)
      footGotoOk?.removeEventListener('click', onFootGotoOk)
      footGotoCancel?.removeEventListener('click', closeFootGoto)
      footGotoClose?.removeEventListener('click', closeFootGoto)
    })

    const btnChartType = host.querySelector('.rw-chart-type-btn') as HTMLButtonElement
    if (trading) {
    const lwcChart = trading
    const chartTypeMenu = createChartTypeMenu({
      anchor: btnChartType,
      getSelected: () => lwcChart.getVisualKind(),
      onSelect: (kind) => {
        if (lwcChart.setVisualKind(kind)) chartTypeMenu.syncActive()
      },
      onOpenChange: (v) => btnChartType.setAttribute('aria-expanded', v ? 'true' : 'false'),
    })
    const onChartTypeBtnClick = (e: MouseEvent) => {
      e.stopPropagation()
      chartTypeMenu.toggle()
    }
    btnChartType.addEventListener('click', onChartTypeBtnClick)
    cleanupFns.push(() => {
      btnChartType.removeEventListener('click', onChartTypeBtnClick)
      chartTypeMenu.dispose()
      btnChartType.setAttribute('aria-expanded', 'false')
    })
    } else {
      btnChartType.disabled = true
      btnChartType.title = 'Chart type is controlled by TradingView'
    }

    const legendTitle = () =>
      `${formatLegendSymbol(currentChartSymbol, currentFullName)} · ${legendTimeframeLabel(chartTimeframe)} · ${legendPlatformFeed(feedLabel)}`

    let legendRefs: ChartLegendOhlcRefs | null = null
    let legendLastSlice: Bar[] = []
    let legendHoverActive = false
    let marketStatusPopup: ReturnType<typeof mountChartMarketStatusPopup> | null = null

    function ensureLegendRefs(): ChartLegendOhlcRefs | null {
      if (tvChartMode || !subbarHeadEl) return null
      if (!legendRefs || !subbarHeadEl.querySelector('[data-rw-legend-title]')) {
        legendRefs = mountChartLegendOhlc(subbarHeadEl)
        if (!marketStatusPopup) {
          marketStatusPopup = mountChartMarketStatusPopup({
            getAnchor: () => legendRefs!.statusBtn,
            getSymbol: () => currentChartSymbol,
          })
          const onMarketStatusClick = (e: MouseEvent) => {
            e.stopPropagation()
            marketStatusPopup?.toggle()
          }
          legendRefs.statusBtn.addEventListener('click', onMarketStatusClick)
          cleanupFns.push(() => {
            legendRefs?.statusBtn.removeEventListener('click', onMarketStatusClick)
            marketStatusPopup?.dispose()
            marketStatusPopup = null
          })
        }
      }
      return legendRefs
    }

    function paintLegendBar(b: Bar | null, prev: Bar | null, opts?: { syncPanels?: boolean }) {
      if (tvChartMode) {
        if (opts?.syncPanels === false) return
        syncTradingUi(b)
        updateRightPanel(b, prev)
        return
      }
      const refs = ensureLegendRefs()
      if (!refs) return
      updateChartLegendOhlc(refs, {
        title: legendTitle(),
        bar: b,
        fmtPrice: formatSessionPrice,
      })
      updateChartLegendMarketStatus(refs, currentChartSymbol)
      marketStatusPopup?.refresh()
      chartVolEl.innerHTML = ''
      if (opts?.syncPanels === false) return
      syncTradingUi(b)
      updateRightPanel(b, prev)
    }

    function updateLegend(slice: Bar[]) {
      legendLastSlice = slice
      if (legendHoverActive) return
      const b = lastBar(slice)
      const prev = slice.length >= 2 ? slice[slice.length - 2]! : null
      paintLegendBar(b, prev)
    }

    function resetLegendHover() {
      if (!legendHoverActive) return
      legendHoverActive = false
      const b = lastBar(legendLastSlice)
      const prev = legendLastSlice.length >= 2 ? legendLastSlice[legendLastSlice.length - 2]! : null
      paintLegendBar(b, prev)
    }

    let firstChartPaint = true
    let deferTvChartPaint = tvChartMode
    let paintedWithNonZeroHost = false
    let nextReplayTickFit: boolean | undefined
    let nextReplayTickForce: boolean | undefined
    /** Replay dock step change only — keep chart pan/zoom (TV header interval unchanged). */
    let nextReplayTickDecoupledStepOnly = false
    /** Manual replay step (fwd/back) while paused — keep chart pan/zoom. */
    let nextReplayTickStepPreserve = false
    let nextReplayTickChartViewSnap: TvLockedViewport | null = null
    /** TV feed already primed in applyReplayIntervalPick — skip duplicate sync on next tick. */
    let nextReplayTickDecoupledFeedPrimed = false
    /** Force one chart reload when entering playback (truncated feed after full session). */
    let replayPlayKickoff = false
    /** After bar-cut, keep chart pan/zoom fixed through playback. */
    let replayViewportLocked = false
    /** TV feed holds the full session; unrevealed bars are hidden by the DOM mask. */
    let tvFullSeriesActive = false
    let lockedTvViewport: TvLockedViewport | null = null
    let pendingTvViewportRestore: TvLockedViewport | null = null
    /** User panned/zoomed the chart — preserve that viewport instead of auto-scrolling to the cursor. */
    let userViewportPinned = false
    /** Viewport captured after boot paint — baseline bar spacing/range before Play. */
    let bootSettledViewport: TvLockedViewport | null = null
    /** Ignore time-scale events fired by our own viewport restores. */
    let suppressUserViewportPin = 0

    function withSuppressedViewportPin(fn: () => void) {
      suppressUserViewportPin++
      try {
        fn()
      } finally {
        requestAnimationFrame(() => {
          suppressUserViewportPin = Math.max(0, suppressUserViewportPin - 1)
        })
      }
    }

    async function restoreTvViewport(snap: TvLockedViewport) {
      if (!state.tvChart) return
      withSuppressedViewportPin(() => {
        void state.tvChart!.restoreVisibleRange(snap)
      })
    }

    function ensureReplayStepSourceBarsCached(replayPick: IntervalPick) {
      if (!isSubMinuteReplayPick(replayPick) || replayStepSourceBars.length >= 2) return
      const step = replayPick.stepSec ?? 10
      if (hasLocalSecondBars(step)) {
        replayStepSourceBars = sourceLocalSecondBars.get(step)!.slice()
        return
      }
      const secBars = barsForSubMinuteInterval(tickChartData, step)
      if (secBars.length >= 2) replayStepSourceBars = secBars
    }

    function isDecoupledReplay(): boolean {
      if (chartTimeframe === replayTimeframe) return false
      const chartPick = resolveIntervalPick(chartTimeframe)
      const replayPick = resolveIntervalPick(replayTimeframe)
      if (chartPick && replayPick && usesMinuteBarSkipReplay(chartPick, replayPick)) return false
      return !!(chartPick && replayPick && canDecoupleReplay(chartPick, replayPick))
    }

    /** Seconds of one replay step when it reveals several bars of the replayed series, else null. */
    function replayJumpSec(): number | null {
      if (chartTimeframe === replayTimeframe) return null
      const pick = resolveIntervalPick(replayTimeframe)
      if (pick?.kind !== 'time') return null
      const stepSec = pick.stepSec ?? 60
      return stepSec > replayBarSec(replay.getBars()) ? stepSec : null
    }

    /** 1-based index one replay step before or after `index`. */
    function steppedIndex(index: number, direction: 1 | -1): number {
      const jumpSec = replayJumpSec()
      return jumpSec == null
        ? Math.max(1, index + direction)
        : steppedReplayIndex(replay.getBars(), index, direction, jumpSec)
    }

    /** Prime or paint TV chart-interval bars while replay transport uses a different step. */
    function syncDecoupledTvFeed(
      index: number,
      mode: 'prime' | 'paint' = 'prime',
      restoreVisibleRange?: TvLockedViewport | null,
      paintOpts?: { forceFull?: boolean },
    ): boolean {
      if (!state.tvChart || !isDecoupledReplay()) return false
      if (mode === 'paint') {
        if (paintOpts?.forceFull) {
          return paintDecoupledReplayStepChange(index, restoreVisibleRange, { forceFull: true })
        }
        return paintDecoupledReplayStepChange(index, restoreVisibleRange)
      }
      const paint = decoupledReplayPaint(index)
      if (!paint?.display.length) return false
      const chartPick = resolveIntervalPick(chartTimeframe)
      if (!chartPick) return false
      const tvRes = intervalPillToTvResolution(chartTimeframe)
      state.tvChart.noteResolution(tvRes)
      state.tvChart.primeIntervalFeed(
        tvBarsForChart(paint.all),
        tvRes,
        paint.display.length,
        intervalPickBarPeriodSec(chartPick),
      )
      return true
    }

    function decoupledReplayPaintWithStepBars(
      stepBars: Bar[],
      index: number,
      replayPick: IntervalPick,
    ): { all: Bar[]; display: Bar[] } | null {
      const chartPick = resolveIntervalPick(chartTimeframe)
      if (!chartPick || !canDecoupleReplay(chartPick, replayPick)) return null
      ensureReplayStepSourceBarsCached(replayPick)
      const replayStepSec = replayStepBarSec(stepBars, replayPick)
      const cursorEndSec = cursorEndSecForStepIndex(stepBars, replayStepSec, index)
      const subMinute = isSubMinuteReplayPick(replayPick)
      const fineBars =
        replayStepSourceBars.length >= 2
          ? replayStepSourceBars
          : subMinute && stepBars.length >= 2
            ? stepBars
            : undefined
      const useFine = subMinute && fineBars != null && fineBars.length >= 2
      return decoupledChartReplayDisplay({
        chartBars,
        source1mBars,
        chartStepSec: chartPick.stepSec ?? 60,
        cursorEndSec,
        sourceFineBars: useFine ? fineBars : undefined,
        fineStepSec: useFine ? replayStepSec : undefined,
      })
    }

    function decoupledReplayPaint(index: number): { all: Bar[]; display: Bar[] } | null {
      if (!isDecoupledReplay()) return null
      const replayPick = resolveIntervalPick(replayTimeframe)
      if (!replayPick) return null
      return decoupledReplayPaintWithStepBars(replay.getBars(), index, replayPick)
    }

    let decoupledLegendStep = -1
    let decoupledLegendBarCount = -1
    let decoupledPlayTicks = 0

    function lockChartViewport(snap: TvLockedViewport | null) {
      if (!snap) return
      replayViewportLocked = true
      lockedTvViewport = snap
      pendingTvViewportRestore = snap
      state.tvChart?.setReplayLockedViewport(snap)
    }

    function restoreChartViewportSoon(snap: TvLockedViewport | null) {
      if (!snap || !state.tvChart) return
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          void state.tvChart?.restoreVisibleRange(snap)
        })
      })
    }

    /**
     * Decoupled replay step change (any chart TF + any replay step) without re-priming the feed.
     * Skips primeIntervalFeed so TV bar spacing / candle width stay unchanged.
     */
    function paintDecoupledReplayStepChange(
      index: number,
      viewSnap: TvLockedViewport | null | undefined,
      opts?: { forceFull?: boolean; playing?: boolean },
    ): boolean {
      if (!state.tvChart || !isDecoupledReplay()) return false
      const paint = decoupledReplayPaint(index)
      if (!paint?.display.length) return false
      const chartPick = resolveIntervalPick(chartTimeframe)
      if (!chartPick) return false
      const tvRes = intervalPillToTvResolution(chartTimeframe)
      const tvDisplay = tvBarsForChart(paint.display)
      const tvAll = tvBarsForChart(paint.all)
      const playing = opts?.playing ?? (state.replay?.getState().playing ?? false)
      state.tvChart.noteResolution(tvRes)
      const viewOpts = {
        decoupled: true as const,
        preserveViewport: true as const,
        fit: false as const,
        playing,
        ...(viewSnap ? { restoreVisibleRange: viewSnap } : {}),
      }
      if (opts?.forceFull) {
        state.tvChart.primeIntervalFeed(
          tvAll,
          tvRes,
          paint.display.length,
          intervalPickBarPeriodSec(chartPick),
        )
        state.tvChart.setReplayData(tvDisplay, tvAll, {
          ...viewOpts,
          force: true,
        })
        state.tvChart.flushPendingRefresh()
      } else {
        state.tvChart.setReplayData(tvDisplay, tvAll, {
          ...viewOpts,
          force: false,
          decoupledStepOnly: true,
        })
      }
      restoreChartViewportSoon(viewSnap ?? null)
      return true
    }

    function pinChartViewportForReplay() {
      const snap =
        state.tvChart?.captureLockedViewport() ??
        lockedTvViewport ??
        bootSettledViewport ??
        state.tvChart?.getReplayLockedViewport() ??
        null
      if (!snap) return
      lockChartViewport(snap)
      // Freeze pan/zoom/bar spacing now — before the first replay tick can refit or scroll.
      void state.tvChart?.restoreVisibleRange(snap)
      state.tvChart?.notifyUserPlaybackPan(tvBarPeriodSecForPill(chartTimeframe))
    }

    function onReplayTick(slice: Bar[], index: number) {
      if (selectBarChartActive) return
      const decoupled = decoupledReplayPaint(index)
      const allBars = decoupled?.all ?? replay.getBars()
      const showFullSession =
        !decoupled && index >= allBars.length && slice.length === allBars.length
      const displayBars = decoupled?.display ?? (showFullSession ? allBars : slice)
      const fitChart =
        nextReplayTickFit === true && !replayViewportLocked && showFullSession && !decoupled
      const wasPlayKickoff = replayPlayKickoff
      const decoupledStepOnly = nextReplayTickDecoupledStepOnly
      const stepPreserve = nextReplayTickStepPreserve
      const viewStepOnly = decoupledStepOnly || stepPreserve
      const chartViewSnap = nextReplayTickChartViewSnap
      nextReplayTickDecoupledStepOnly = false
      nextReplayTickStepPreserve = false
      nextReplayTickChartViewSnap = null
      const forceChart =
        !viewStepOnly &&
        !replayViewportLocked &&
        (nextReplayTickForce === true || nextReplayTickFit === true || wasPlayKickoff)
      const replayPlaying = state.replay?.getState().playing ?? false
      nextReplayTickFit = undefined
      nextReplayTickForce = undefined
      if (replayPlayKickoff) replayPlayKickoff = false
      let restoreRange: TvLockedViewport | undefined
      if (replayViewportLocked) {
        if (!replayPlaying && pendingTvViewportRestore) {
          restoreRange = pendingTvViewportRestore
          pendingTvViewportRestore = null
        } else if (lockedTvViewport) {
          restoreRange = lockedTvViewport
        }
      }
      if (state.trading) {
        const paintOpts = {
          fit: fitChart && !replayViewportLocked && !viewStepOnly,
          initialVisibleBarCount: firstChartPaint ? computeInitialVisibleForBars(allBars) : undefined,
          initialVisibleAnchor: 'end' as const,
          preserveViewport: replayViewportLocked || (viewStepOnly && chartViewSnap != null),
          ...lwcTimeAxisOptsForInterval(chartTimeframe),
        }
        state.trading.setReplayData(displayBars, allBars, paintOpts)
        if (!tvChartMode) firstChartPaint = false
      }
      if (state.tvChart && tvChartMode) {
        if (!deferTvChartPaint && !skipTvReplayPaintOnce) {
          const tickTvCandles =
            state.tickReplayUnit === 'tick' && tvCandleBarsForTickMode().length >= 2
          const preserveChartView = replayViewportLocked
          const stepPreserveViewport = viewStepOnly && chartViewSnap != null
          const replayPickResolved = resolveIntervalPick(replayTimeframe)
          const subMinuteDecoupled =
            !!decoupled &&
            replayPickResolved != null &&
            isSubMinuteReplayPick(replayPickResolved)
          const chartStepSecForSync = resolveIntervalPick(chartTimeframe)?.stepSec ?? 60
          const subMinuteMultiMinuteChart =
            subMinuteDecoupled && chartStepSecForSync > 60
          const decoupledFeedPrimed = nextReplayTickDecoupledFeedPrimed
          nextReplayTickDecoupledFeedPrimed = false
          if (
            decoupled &&
            !decoupledFeedPrimed &&
            !decoupledStepOnly &&
            (firstChartPaint ||
              nextReplayTickForce ||
              (wasPlayKickoff && subMinuteMultiMinuteChart))
          ) {
            syncDecoupledTvFeed(index)
          }
          const tvStepPaintBase = {
            fit: fitChart && !preserveChartView && !viewStepOnly,
            force: forceChart,
            playing: replayPlaying,
            preserveViewport: preserveChartView || stepPreserveViewport,
            restoreVisibleRange: stepPreserveViewport
              ? chartViewSnap!
              : preserveChartView
                ? restoreRange
                : undefined,
            decoupledStepOnly,
            stepPreserveView: stepPreserve,
          }
          if (tickTvCandles) {
            const { all: allTv, display: displayTv } = tvTickModeDisplay(index)
            state.tvChart.setReplayData(displayTv, allTv, tvStepPaintBase)
          } else if (decoupled) {
            if (decoupledStepOnly || stepPreserve) {
              paintDecoupledReplayStepChange(
                index,
                chartViewSnap ?? lockedTvViewport ?? restoreRange ?? null,
                { playing: replayPlaying },
              )
            } else {
              const tvDisplay = tvBarsForChart(decoupled.display)
              const tvAll = tvBarsForChart(decoupled.all)
              const preferTick =
                replayPlaying &&
                !forceChart &&
                !fitChart &&
                !firstChartPaint
              if (preferTick && state.tvChart.tickDecoupledReplay(tvDisplay)) {
                if (preserveChartView || stepPreserveViewport) {
                  restoreChartViewportSoon(
                    chartViewSnap ?? lockedTvViewport ?? restoreRange ?? null,
                  )
                }
              } else {
                state.tvChart.setReplayData(tvDisplay, tvAll, {
                  ...tvStepPaintBase,
                  decoupled: true,
                  force: forceChart,
                })
              }
            }
          } else {
            state.tvChart.setReplayData(displayBars, allBars, {
              ...tvStepPaintBase,
              force: forceChart || (showFullSession && !viewStepOnly),
            })
          }
          if (state.tvChart && forceChart) {
            requestAnimationFrame(() => state.tvChart?.flushPendingRefresh())
          }
          if (state.tvChart && stepPreserveViewport && chartViewSnap) {
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                void state.tvChart?.restoreVisibleRange(chartViewSnap)
              })
            })
          }
          firstChartPaint = false
        }
      }
      const cursorBar = lastBar(decoupled ? displayBars : slice)
      if (backtestState.result && state.trading) {
        state.trading.setTradeMarkers(
          cursorBar
            ? tradeMarkersUpToTime(backtestState.result, Number(cursorBar.time))
            : [],
        )
      }
      if (replayStatusEl) {
        const mode = activeSession.sessionType === 'prop' ? 'Prop challenge' : 'Backtest'
        const windowHint = state.tickReplayWindowed
          ? ' · windowed'
          : state.sessionBarsWindowed
            ? ' · chunked'
            : ''
        if (decoupled) {
          replayStatusEl.textContent = `${mode} · ${replayTimeframe} step ${index} / ${replay.getBars().length} · ${chartTimeframe} chart${windowHint} · ${feedLabel}`
        } else {
          const unit = state.tickReplayUnit === 'tick' ? 'tick' : 'bar'
          replayStatusEl.textContent = `${mode} · ${unit} ${index} / ${chartBars.length}${windowHint} · ${feedLabel}`
        }
      }
      if (state.replay?.getState().playing && state.tickReplayWindowed) {
        void maybeExtendWindowedReplay(index)
      }
      if (state.sessionBarsWindowed) {
        maybeExtendSessionBars(index)
      }
      if (decoupled && replayPlaying) {
        if (
          displayBars.length !== decoupledLegendBarCount ||
          index - decoupledLegendStep >= 15
        ) {
          updateLegend(displayBars)
          decoupledLegendStep = index
          decoupledLegendBarCount = displayBars.length
        } else if (cursorBar) {
          // Keep account / position badges live even when legend OHLC is throttled.
          syncTradingUi(cursorBar)
        }
      } else {
        updateLegend(decoupled ? displayBars : slice)
      }
      updateSidePanelFromReplay(cursorBar)
      chartBarCount = isDecoupledReplay() ? replay.getBars().length : chartBars.length
      syncReplayTransportUi(index)
      syncTradeNavUi(cursorBar ? Number(cursorBar.time) : undefined)
      decoupledPlayTicks = replayPlaying && decoupled ? (decoupledPlayTicks + 1) % 15 : 0
      if (decoupledPlayTicks === 0) {
        syncChartIndicators(allBars, displayBars)
      }
      schedulePersistReplay()
      if (!(state.replay?.getState().playing ?? false)) {
        const playBtnEl = host.querySelector<HTMLButtonElement>('[data-rw="play"]')
        setReplayPlayButtonIcon(playBtnEl, false)
      }
      syncTickLineOverlay(index)
      if (state.tvChart && !selectBarChartActive && tvChartMode) {
        const maskBarIdx = (decoupled ? displayBars.length : index) - 1
        const fullLen = decoupled ? (decoupled.all.length ?? chartBars.length) : chartBars.length
        const revealLen = decoupled ? displayBars.length : index
        if (tvFullSeriesActive && !replayPlaying && revealLen < fullLen && maskBarIdx >= 0) {
          state.tvChart.setReplayRevealForMask(revealLen)
          syncTvReplayMask(maskBarIdx)
        } else {
          hideTvReplayMask()
        }
      }
    }

    function syncReplayViewportAfterPaint() {
      if (!state.tvChart) return
      if (userViewportPinned && lockedTvViewport) {
        void restoreTvViewport(lockedTvViewport)
        return
      }
      const slice = replay.slice()
      const useLocked =
        replayViewportLocked &&
        lockedTvViewport != null &&
        state.tvChart.lockedViewportCoversBars(lockedTvViewport, slice)
      if (useLocked && lockedTvViewport) {
        void restoreTvViewport(lockedTvViewport)
        window.setTimeout(() => {
          if (lockedTvViewport && state.tvChart) void restoreTvViewport(lockedTvViewport)
        }, 80)
      } else {
        requestAnimationFrame(() => state.tvChart?.scrollReplayCursorIntoView())
      }
    }

    async function applyTvBootPaint() {
      if (!state.tvChart || state.disposed) return
      deferTvChartPaint = false
      replayViewportLocked = false
      lockedTvViewport = null
      pendingTvViewportRestore = null
      bootSettledViewport = null
      userViewportPinned = false
      state.tvChart.setReplayLockedViewport(null)
      // `replay`'s current index already reflects the correct boot position (session start for
      // a fresh session, or the saved resume position when reopening a paused one) — don't
      // clobber a resumed position back to the session start just because the session is
      // historical/backtest data.
      const idx = replay.getState().index
      const tvBars = tvBarsForChart(chartBars)
      const tvRes = intervalPillToTvResolution(chartTimeframe)
      const tvPeriod = tvBarPeriodSecForPill(chartTimeframe)
      state.tvChart.setHistoricalAnchorIndex(Math.max(0, sessionReplayStartIndex - 1))
      hideTvReplayMask()
      resetChartOverlays()
      state.tvChart.clearReplayPickPreview()
      // Backtest sessions must open with session bars hidden: truncate the feed at the replay
      // cursor so TV never holds a future candle. Empty space to the right comes from the
      // time-scale right offset, so the axis still spans the full boot window.
      tvFullSeriesActive = false
      state.tvChart.setTvFullSeriesReplay(false)
      state.tvChart.primeIntervalFeed(tvBars, tvRes, idx, tvPeriod)
      // One forced paint to load data; no fit refit (avoids REPLAY_BAR_SPACING override).
      nextReplayTickFit = false
      nextReplayTickForce = true
      onReplayTick(replay.slice(), idx)

      state.tvChart.flushPendingRefresh()
      state.tvChart.resize()
      // Every stage is guarded and the whole chain has a deadline: if any TV call throws
      // or stalls, boot must still settle or the safety timer swaps in Lightweight Charts.
      await new Promise<void>((resolve) => {
        let settled = false
        const settle = () => {
          if (settled) return
          settled = true
          window.clearTimeout(deadline)
          resolve()
        }
        const deadline = window.setTimeout(settle, 2500)
        const step = (fn: () => void) => {
          try {
            fn()
          } catch (err) {
            console.warn('[ChartBoot] TV boot paint step failed', err)
          }
        }

        requestAnimationFrame(() => {
          step(() => {
            state.tvChart?.flushPendingRefresh()
            state.tvChart?.resize()
            // Light re-sync after layout — no second force (avoids double resetData).
            nextReplayTickFit = false
            nextReplayTickForce = false
            onReplayTick(replay.slice(), idx)
          })
          requestAnimationFrame(() => {
            window.setTimeout(() => {
              if (state.disposed || !state.tvChart) {
                settle()
                return
              }
              step(() => {
                state.tvChart!.flushPendingRefresh()
                state.tvChart!.resize()
                // Scroll only after resetData + getBars have settled.
                state.tvChart!.scrollReplayCursorIntoView()
              })
              requestAnimationFrame(() => {
                step(() => {
                  const snap = state.tvChart?.captureLockedViewport() ?? null
                  if (snap) {
                    const span = viewportSec(snap.to) - viewportSec(snap.from)
                    if (span >= 3600) bootSettledViewport = snap
                  }
                  state.tvChart?.flushPendingRefresh()
                })
                settle()
              })
            }, 120)
          })
        })
      })
    }

    async function revealLightweightChartFallback(reason: string) {
      if (state.disposed || !state.trading || !tvChartMode) return
      console.warn('[ChartBoot] TV → Lightweight Charts:', reason)
      tvChartMode = false
      state.tvChart?.dispose()
      state.tvChart = null
      chartTv.hidden = true
      chartHost.classList.remove('rw-chart-host--tv')
      chartCanvas.classList.remove('rw-chart-canvas--tv')
      rwRoot.classList.remove('rw-root--tv')
      showReplayError(
        `TradingView chart unavailable (${reason}) — using Lightweight Charts.`,
      )
      deferTvChartPaint = false
      nextReplayTickFit = true
      onReplayTick(replay.slice(), replay.getState().index)
      hideTvReplayMask()
      paintedWithNonZeroHost = true
      syncReplayViewportAfterPaint()
      tvBootPaintDone = true
      await dismissBootAfterPaint()
    }

    async function paintTvBootChart() {
      if (tvBootPaintDone || !state.tvChart || state.disposed) return
      if (tvBootPaintInFlight) {
        await tvBootPaintInFlight
        return
      }

      tvBootPaintInFlight = (async () => {
        if (!state.tvChart || state.disposed) return
        await state.tvChart.whenChartReady()
        if (state.disposed || !state.tvChart) return

        let hostReady = await waitForChartHostLayout(chartHost, () => state.disposed, 120)
        if (!hostReady) {
          state.tvChart.resize()
          await new Promise<void>((resolve) => window.setTimeout(resolve, 80))
          hostReady = await waitForChartHostLayout(chartHost, () => state.disposed, 60)
        }
        if (state.disposed || !state.tvChart) return

        await yieldToMain()
        try {
          await applyTvBootPaint()
          hideChartEmptyState()
          resetChartOverlays()
          // resetChartOverlays clears the mask — restore it for the replay cursor.
          syncTvReplayMaskForCurrentReplay()
          paintedWithNonZeroHost = hostReady
        } catch (err) {
          // TV painted or not, boot must complete — otherwise the safety timer
          // tears down a working chart and falls back to Lightweight Charts.
          console.warn('[ChartBoot] TV boot paint error', err)
        }
        // applyTvBootPaint already scrolled + captured bootSettledViewport — skip immediate re-scroll.

        // Load the older candles behind the loading screen, so the chart does not change right
        // after it appears. A slow download is not waited for.
        tvBootPaintDone = true
        await Promise.race([
          prefetchLookbackAfterBoot()
            .then((added) => (added ? new Promise<void>((r) => window.setTimeout(r, 400)) : undefined))
            .catch((err) => console.warn('[ChartBoot] Lookback failed', err)),
          new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
        ])
        await dismissBootAfterPaint()

        window.setTimeout(() => {
          if (state.disposed || !state.tvChart) return
          state.tvChart.flushPendingRefresh()
          state.tvChart.resize()
          const snap = state.tvChart.captureLockedViewport()
          if (snap) bootSettledViewport = snap
        }, 300)
      })()

      try {
        await tvBootPaintInFlight
      } finally {
        tvBootPaintInFlight = null
      }

      /** One day of history is only a few 30m+ candles; those fetch enough days to fill the chart. */
      async function fetchLongLookback(before: Bar[]): Promise<Bar[] | null> {
        const stepSec = resolveIntervalPick(chartTimeframe)?.stepSec ?? 60
        if (stepSec <= 900 || before.length < 2) return null
        const cursorBar = lastBar(replay.slice())
        const firstSec = Number(before[0]!.time)
        // 120 candles, stretched for weekends; daily and longer stop at a month of 1m data.
        const spanSec = Math.min(30 * 86_400, stepSec * 120 * 1.4 + 2 * 86_400)
        const fromSec = Math.floor(Number(cursorBar?.time ?? firstSec) - spanSec)
        if (fromSec >= firstSec - 3600) return null
        const chunk = await fetchSessionBarChunk(currentChartSymbol, fromSec, firstSec).catch(() => null)
        return chunk?.bars.length ? mergeBarsByTime(chunk.bars, before) : null
      }

      /** Resolves true when older candles were added to the chart. */
      async function prefetchLookbackAfterBoot(): Promise<boolean> {
        if (state.disposed || !usesMarketDataSession(currentChartSymbol)) return false
        if (!canResample || !isMinutePick(resolveIntervalPick(chartTimeframe))) return false
        const before = source1mBars
        const epoch = sessionBarsEpoch
        const startSec = activeSession.startDate?.trim()
          ? parseSessionDateToSec(activeSession.startDate, 'start')
          : null
        if (startSec == null || !Number.isFinite(startSec)) return false
        // Reopened deep inside a long session: the days in between are not loaded.
        if (before.length && Number(before[0]!.time) > startSec + 4 * 86_400) return false

        const merged =
          (await fetchLongLookback(before)) ??
          (await prefetchSessionLookbackBars(
            currentChartSymbol,
            before,
            activeSession.startDate,
            activeSession.endDate,
          ))
        if (!merged || state.disposed || epoch !== sessionBarsEpoch) return false
        if (!isMinutePick(resolveIntervalPick(chartTimeframe))) return false
        if (!isMinutePick(resolveIntervalPick(replayTimeframe))) return false

        const longer = mergeBarsByTime(merged, source1mBars)
        const added = longer.length - source1mBars.length
        if (added <= 0) return false
        applyLongerSource(longer)
        state.tvChart?.resetHistoryCache()
        nextReplayTickFit = false
        nextReplayTickForce = true
        onReplayTick(replay.slice(), replay.getState().index)
        state.tvChart?.scrollReplayCursorIntoView(true)
        console.info('[ChartBoot] Lookback expanded', { added })
        return true
      }
    }

    replay = new ReplayController(chartBars, onReplayTick)
    replay.setLoopStartIndex(sessionReplayStartIndex)

    function resetSessionBarWindow(windowed: boolean) {
      sessionBarsEpoch += 1
      moreBarsTask = null
      aheadComplete = false
      behindComplete = false
      aheadRetryAt = 0
      sessionEndShown = false
      sessionBarsWindowed = windowed
      state.sessionBarsWindowed = windowed
    }

    const isMinutePick = (pick: IntervalPick | null | undefined) =>
      pick?.kind === 'time' && (pick.stepSec ?? 60) >= 60

    /** True when the session has candles on that side which are not loaded yet. */
    function canLoadMoreBars(direction: 'before' | 'after'): boolean {
      if (!sessionBarsWindowed || !canResample || source1mBars.length < 2) return false
      if (!isMinutePick(resolveIntervalPick(chartTimeframe))) return false
      if (!isMinutePick(resolveIntervalPick(replayTimeframe))) return false
      const full = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      if (full.startSec == null || full.endSec == null) return false
      return direction === 'before'
        ? !behindComplete && Number(source1mBars[0]!.time) > full.startSec + 60
        : !aheadComplete && Number(source1mBars[source1mBars.length - 1]!.time) < full.endSec - 60
    }

    /** Rebuild the chart and replay series from a longer 1m source; the cursor stays on its candle. */
    function applyLongerSource(next1m: Bar[]) {
      const chartPick = resolveIntervalPick(chartTimeframe)
      const replayPick = resolveIntervalPick(replayTimeframe)
      if (!chartPick || !replayPick) return
      const addedBefore = (bars: Bar[], prev: Bar[]) => {
        const first = Number(prev[0]!.time)
        let n = 0
        while (n < bars.length && Number(bars[n]!.time) < first) n += 1
        return n
      }
      const prevReplay = replay.getBars()
      const prevChart = chartBars
      const cursorIndex = replay.getState().index
      const decoupled = isDecoupledReplay()

      source1mBars = next1m
      chartBars = buildBarsForIntervalPick(chartPick)
      const nextReplay = decoupled ? buildReplayStepBars(source1mBars, replayPick) : chartBars
      const replayShift = addedBefore(nextReplay, prevReplay)

      // Same candles, longer series: stops and targets keep being checked from the same place.
      replay.extendBars(nextReplay, replayShift)
      if (coupledCursorMemory) coupledCursorMemory.index += replayShift
      if (replayStepWanted != null) replayStepWanted += replayShift
      sessionReplayStartIndex = sessionStartReplayIndex(nextReplay, activeSession.startDate)
      replay.setLoopStartIndex(sessionReplayStartIndex)
      state.tvChart?.extendSessionBars(tvBarsForChart(chartBars), addedBefore(chartBars, prevChart))
      chartBarCount = nextReplay.length
      syncReplayTransportUi(replay.getState().index)

      // The last candle of a 5m+ series can be cut short by the edge of the download.
      const cursorWas = prevReplay[cursorIndex - 1]
      const cursorNow = nextReplay[cursorIndex - 1 + replayShift]
      if (
        cursorWas &&
        cursorNow &&
        (cursorWas.close !== cursorNow.close || cursorWas.high !== cursorNow.high || cursorWas.low !== cursorNow.low)
      ) {
        nextReplayTickStepPreserve = true
        nextReplayTickChartViewSnap = state.tvChart?.captureLockedViewport() ?? null
        onReplayTick(replay.slice(), replay.getState().index)
      }
    }

    async function fetchMoreBars(direction: 'before' | 'after', wantSec: number): Promise<boolean> {
      const epoch = sessionBarsEpoch
      const full = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      if (full.startSec == null || full.endSec == null) return false
      const range =
        direction === 'before'
          ? chunkRangeBeforeLoaded(Number(source1mBars[0]!.time), full.startSec, wantSec)
          : chunkRangeAfterLoaded(Number(source1mBars[source1mBars.length - 1]!.time), full.endSec, wantSec)
      if (!range) return false
      const reachesStart = direction === 'before' && range.startSec <= full.startSec
      const fromSec = reachesStart ? Math.max(0, full.startSec - SESSION_FETCH_PRE_ROLL_SEC) : range.startSec

      let chunk = await fetchSessionBarChunk(
        currentChartSymbol,
        fromSec,
        range.endSec,
        reachesStart ? full.startSec : undefined,
      ).catch((err) => {
        console.warn('[SessionBars] could not load more candles', err)
        return null
      })
      // A session can run past today, where there are no candles yet. A failed download looks the
      // same, so ask again from a stretch that is known to have candles: an answer settles it.
      const nearToday = direction === 'after' && range.startSec > Date.now() / 1000 - 3 * 86_400
      if (nearToday && !chunk?.bars.length) {
        const lastSec = Number(source1mBars[source1mBars.length - 1]!.time)
        chunk = await fetchSessionBarChunk(currentChartSymbol, lastSec - 3600, range.endSec).catch(() => null)
      }
      if (state.disposed || epoch !== sessionBarsEpoch || !canLoadMoreBars(direction)) return false
      if (!chunk?.bars.length) {
        // A session that ends on a weekend has nothing left once Friday's last candle is loaded.
        const from = new Date(range.startSec * 1000)
        const fridayClose = from.getUTCDay() === 5 && from.getUTCHours() >= 20
        if (direction === 'after' && fridayClose && range.endSec >= full.endSec && range.endSec - range.startSec < 52 * 3600) {
          aheadComplete = true
          syncReplayTransportUi(replay.getState().index)
        }
        return false
      }

      const bars = filterSessionChartBars(chunk.bars, activeSession)
      const merged =
        direction === 'before' ? mergeBarsByTime(bars, source1mBars) : mergeBarsByTime(source1mBars, bars)
      if (reachesStart) behindComplete = true
      if (merged.length <= source1mBars.length) {
        if (direction === 'after' && (nearToday || range.endSec >= full.endSec)) {
          aheadComplete = true
          syncReplayTransportUi(replay.getState().index)
        }
        return false
      }
      applyLongerSource(merged)
      return true
    }

    /** One download at a time; resolves true when candles were added on that side. */
    function loadMoreBars(direction: 'before' | 'after', wantSec?: number): Promise<boolean> {
      const running = moreBarsTask
      if (running) {
        return running.then(() => (canLoadMoreBars(direction) ? loadMoreBars(direction, wantSec) : true))
      }
      // Coarse candles use up days quickly, so they fetch a longer stretch at once.
      const stepSec = resolveIntervalPick(chartTimeframe)?.stepSec ?? 60
      const span =
        wantSec ??
        Math.min(
          SESSION_WINDOW_CHUNK_SEC * 4,
          Math.max(SESSION_WINDOW_CHUNK_SEC, stepSec * SESSION_LAZY_LOAD_MARGIN_BARS),
        )
      const task: Promise<boolean> = fetchMoreBars(direction, span).finally(() => {
        if (moreBarsTask === task) moreBarsTask = null
      })
      moreBarsTask = task
      return task
    }

    /** Load everything between the loaded candles and `timeSec`, so a jump lands where it was asked to. */
    async function ensureBarsCover(timeSec: number) {
      const missing = (): 'before' | 'after' | null => {
        if (source1mBars.length < 2) return null
        if (timeSec < Number(source1mBars[0]!.time)) return canLoadMoreBars('before') ? 'before' : null
        if (timeSec > Number(source1mBars[source1mBars.length - 1]!.time)) {
          return canLoadMoreBars('after') ? 'after' : null
        }
        return null
      }
      let side = missing()
      if (!side) return
      const notice = window.setTimeout(() => showReplayNotice('Loading candles…'), 400)
      let ok = true
      try {
        while (side && ok && !state.disposed) {
          ok = await loadMoreBars(side, SESSION_WINDOW_CHUNK_SEC * 4)
          side = missing()
        }
      } finally {
        window.clearTimeout(notice)
        hideReplayNotice()
      }
      if (!ok && side && !state.disposed) showMoreBarsFailed()
    }

    function showMoreBarsFailed() {
      if (!canLoadMoreBars('after') && !canLoadMoreBars('before')) return
      showReplayToast('No more candles could be loaded. Try again in a moment.')
    }

    /** Keep some candles ready ahead of the cursor, whether it is playing or stepped by hand. */
    function maybeExtendSessionBars(replayIndex: number) {
      if (moreBarsTask || Date.now() < aheadRetryAt) return
      const jumpSec = replayJumpSec()
      const stepBars = jumpSec == null ? 1 : jumpSec / replayBarSec(replay.getBars())
      const margin = Math.max(SESSION_LAZY_LOAD_MARGIN_BARS, stepBars * 3)
      if (replayIndex < replay.getBars().length - margin) return
      if (!canLoadMoreBars('after')) return
      void loadMoreBars('after').then((ok) => {
        if (!ok) aheadRetryAt = Date.now() + 30_000
      })
    }

    /** TradingView asks for older candles when the trader pans back; the replay itself loads newer ones. */
    async function lazyFetchSessionBars(req: LazyFetchBarsRequest): Promise<boolean> {
      if (req.direction !== 'before' || !canLoadMoreBars('before')) return false
      return loadMoreBars('before')
    }

    replay.setAdvance((index) => steppedIndex(index, 1))
    replay.setEndLoader(() => {
      if (!canLoadMoreBars('after')) return null
      return loadMoreBars('after').then((ok) => {
        if (!ok && !state.disposed) showMoreBarsFailed()
        return ok
      })
    })
    state.canLoadAhead = () => canLoadMoreBars('after')

    const sessionEndDialog = mountSessionEndDialog(rwRoot, {
      read: () => {
        const { endSec } = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
        const b = lastBar(replay.slice())
        const account = replayAccount.summary(b?.close ?? 0, b ? bidAskFromBar(b) : undefined)
        return {
          latestOnly: endSec != null && endSec > Date.now() / 1000,
          endLabel: new Date((endSec ?? 0) * 1000).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          }),
          result: account.realizedPnL + account.unrealizedPnL,
          closedTrades: account.closedTrades.length,
          wins: account.closedTrades.filter((trade) => trade.pnl > 0).length,
          openTrades: account.positions.length,
          openResult: account.unrealizedPnL,
          note:
            activeSession.sessionType !== 'prop'
              ? null
              : propState.status === 'active'
                ? 'The challenge did not reach its profit goal.'
                : `The challenge is ${propState.status}.`,
        }
      },
      formatMoney,
      onCloseOpenTrades: () => {
        for (const pos of replayAccount.getPositions()) closeByHand(pos.id, pos.qty)
      },
      onSeeTrades: () => {
        flushPersistReplay()
        opts?.onSeeTrades?.()
      },
      onNewSession: () => opts?.onNewSession?.(),
    })
    let sessionEndTimer: number | null = null
    cleanupFns.push(() => {
      if (sessionEndTimer != null) window.clearTimeout(sessionEndTimer)
      sessionEndDialog.dispose()
    })
    /** Set while there are candles left to replay, so a finished session does not greet the trader with it. */
    let sessionEndArmed = false
    state.checkSessionEnd = () => {
      const left = replay.getBars().length - replay.getState().index
      if (!sessionEndReached()) {
        // Stepping back a few candles and forward again should not ask twice.
        if (state.replay && left > 0 && (!sessionEndShown || left >= 20)) sessionEndArmed = true
        return
      }
      if (!sessionEndArmed) return
      sessionEndArmed = false
      // A moment to see the last candle before anything covers it.
      sessionEndTimer = window.setTimeout(() => {
        if (state.disposed || !sessionEndReached()) {
          sessionEndArmed = true
          return
        }
        replay.pause()
        syncPlayBtnPaused()
        sessionEndShown = true
        sessionEndDialog.show()
      }, 700)
    }

    sessionLazyFetchRef.fn = lazyFetchSessionBars
    state.sessionBarsWindowed = sessionBarsWindowed

    const savedCursorEndSec = restoredReplay?.replayCursorEndSec
    const bootPick = resolveIntervalPick(chartTimeframe)
    const savedIndexFromTime =
      savedCursorEndSec != null &&
      bootPick?.kind === 'time' &&
      chartBars.length > 0 &&
      savedCursorEndSec > Number(chartBars[0]!.time)
        ? stepIndexForCursorEnd(
            chartBars,
            effectiveReplayStepSec(chartBars, bootPick.stepSec ?? 60),
            savedCursorEndSec,
          )
        : undefined
    const savedReplayIndex = savedIndexFromTime ?? restoredReplay?.replayBarIndex
    const historicalSession = isHistoricalSessionBars(chartBars)
    const savedReplayLooksValid =
      savedReplayIndex != null &&
      savedReplayIndex >= 1 &&
      savedReplayIndex <= chartBars.length
    // A saved resume position always wins, even for historical/backtest sessions — otherwise
    // reopening a paused session snaps the chart back to the session's start instead of where
    // the trader left off (e.g. paused 15min into a session, resume should stay at that point).
    const initialReplayIndex =
      savedReplayLooksValid
        ? Math.round(savedReplayIndex!)
        : historicalSession
          ? sessionReplayStartIndex
          : chartBars.length > 0
            ? chartBars.length
            : sessionReplayStartIndex
    replayViewportLocked = false
    lockedTvViewport = null
    pendingTvViewportRestore = null
    state.tvChart?.setReplayLockedViewport(null)
    if (savedIndexFromTime != null) rememberCoupledCursor(initialReplayIndex, savedCursorEndSec)
    replay.replaceBarsAt(chartBars, initialReplayIndex)
    state.replay = replay
    syncTickLineOverlayActive()
    syncTickLineOverlay(initialReplayIndex)
    setReplayDockOpen(tvChartMode)
    if (state.tvChart && !tvBootBarsApplied) {
      state.tvChart.setSessionBars(
          tvBarsForChart(chartBars),
          intervalPillToTvResolution(chartTimeframe),
          tvBarPeriodSecForPill(chartTimeframe),
          { deferRefresh: true },
        )
    }
    requestAnimationFrame(() => {
      if (state.trading) state.trading.scrollReplayCursorIntoView()
    })
    if (state.tvChart) {
      await waitForChartHostLayout(chartHost, () => state.disposed)
      if (!state.disposed) await paintTvBootChart()
    } else {
      nextReplayTickFit = true
      onReplayTick(replay.slice(), replay.getState().index)
      paintedWithNonZeroHost = true
      await dismissBootAfterPaint()
    }

    function viewportSec(raw: number): number {
      return raw > 1e11 ? Math.floor(raw / 1000) : Math.floor(raw)
    }

    function viewportMatchesLocked(
      snap: TvLockedViewport,
      locked: TvLockedViewport,
      periodSec: number,
    ): boolean {
      const tol = Math.max(2, Math.floor(periodSec * 0.05))
      const fromDiff = Math.abs(viewportSec(snap.from) - viewportSec(locked.from))
      const toDiff = Math.abs(viewportSec(snap.to) - viewportSec(locked.to))
      if (fromDiff > tol || toDiff > tol) return false
      if (
        snap.barSpacing != null &&
        locked.barSpacing != null &&
        Math.abs(snap.barSpacing - locked.barSpacing) > 0.01
      ) {
        return false
      }
      if (
        snap.rightOffset != null &&
        locked.rightOffset != null &&
        Math.abs(snap.rightOffset - locked.rightOffset) > 0.01
      ) {
        return false
      }
      return true
    }

    function onUserChartViewportChange() {
      if (state.disposed || selectBarChartActive) return
      if (suppressUserViewportPin > 0) return
      if (state.tvChart?.isProgrammaticViewportRestore()) return

      if (replay.getState().playing) {
        // Playback rewrites the right margin itself; adopting that as a user pan locks the
        // candle's drift in and the next candles walk off the right edge.
        if (state.tvChart?.isPlaybackViewportHeld()) return
        const snap = state.tvChart?.captureLockedViewport() ?? null
        const locked = state.tvChart?.getReplayLockedViewport() ?? lockedTvViewport
        const period = tvBarPeriodSecForPill(chartTimeframe)
        if (snap && locked && viewportMatchesLocked(snap, locked, period)) return
        pinChartViewportForReplay()
        return
      }

      userViewportPinned = true
      const snap = state.tvChart?.captureLockedViewport() ?? null
      if (snap) {
        lockedTvViewport = snap
        pendingTvViewportRestore = snap
      }
      replayViewportLocked = false
      state.tvChart?.setReplayLockedViewport(null)
    }

    let unsubUserViewportChange: (() => void) | null = null
    if (state.tvChart) {
      unsubUserViewportChange = state.tvChart.subscribeTimeScaleChange(onUserChartViewportChange)
      cleanupFns.push(() => {
        unsubUserViewportChange?.()
      })
    }

    const onCrosshairMove = (param: MouseEventParams<Time>) => {
      if (selectBarChartActive) return
      if (param.point === undefined || param.time === undefined) {
        resetLegendHover()
        return
      }
      const hit = findBarAtTime(replay.getBars(), Number(param.time))
      if (!hit) return
      legendHoverActive = true
      paintLegendBar(hit.bar, hit.prev, { syncPanels: false })
    }
    trading?.chart.subscribeCrosshairMove(onCrosshairMove)
    cleanupFns.push(() => trading?.chart.unsubscribeCrosshairMove(onCrosshairMove))

    tickLineOverlay = mountTickLineOverlay({
      chartHost,
      getTheme: () => (uiChartTheme === 'dark' ? 'dark' : 'light'),
      isActive: () => state.tickReplayUnit === 'tick' && !!state.tvChart,
      getTickSeries: () => tickBarSeries,
      getTvChart: () => state.tvChart,
      getTrading: () => state.trading,
      getPlotLayout: () => state.tvChart?.getPlotLayout(chartHost) ?? null,
    })
    cleanupFns.push(() => {
      tickLineOverlay?.dispose()
      tickLineOverlay = null
    })

    function currentMarkForPosition(pos: { direction: 'long' | 'short'; entryPrice: number }): number {
      const b = lastBar(replay.slice())
      if (!b) return pos.entryPrice
      const { bid, ask } = bidAskFromBar(b)
      return positionMarkPrice(pos.direction, bid, ask)
    }

    function invalidExitPriceMessage(direction: 'long' | 'short', kind: 'take_profit' | 'stop_loss') {
      if (direction === 'long') {
        return kind === 'take_profit'
          ? 'Take Profit (TP) must be higher than current price.'
          : 'Stop Loss (SL) must be lower than current price.'
      }
      return kind === 'take_profit'
        ? 'Take Profit (TP) must be lower than current price for a short position.'
        : 'Stop Loss (SL) must be higher than current price for a short position.'
    }

    function setPositionExitPrice(id: string, kind: 'take_profit' | 'stop_loss', price: number): boolean {
      const pos = replayAccount.getPositions().find((p) => p.id === id)
      if (!pos) return false
      const currentPrice = currentMarkForPosition(pos)
      const next = roundSessionPrice(price)
      if (!isValidReplayExitPrice(pos.direction, kind, next, currentPrice)) {
        showReplayToast(invalidExitPriceMessage(pos.direction, kind), 'error')
        return false
      }
      const isNew = (kind === 'take_profit' ? pos.takeProfit : pos.stopLoss) == null
      if (kind === 'take_profit') replayAccount.setTakeProfit(id, next)
      else replayAccount.setStopLoss(id, next)
      schedulePersistReplay()
      syncTradingUi(lastBar(replay.slice()))
      showExitLevelToast(kind, isNew, next)
      return true
    }

    /**
     * Bracket levels on a working order are measured against its trigger price, not the
     * market, so the order keeps a valid stop/target whenever it eventually fills.
     */
    function setPendingExitPrice(
      id: string,
      kind: 'take_profit' | 'stop_loss',
      price: number,
    ): boolean {
      const order = replayAccount.getPendingOrders().find((item) => item.id === id)
      if (!order) return false
      const next = roundSessionPrice(price)
      if (!isValidReplayExitPrice(order.direction, kind, next, order.triggerPrice)) {
        showReplayToast(
          kind === 'take_profit'
            ? `Take Profit (TP) must be ${order.direction === 'long' ? 'above' : 'below'} the order entry price.`
            : `Stop Loss (SL) must be ${order.direction === 'long' ? 'below' : 'above'} the order entry price.`,
          'error',
        )
        return false
      }
      const isNew = (kind === 'take_profit' ? order.takeProfit : order.stopLoss) == null
      const applied =
        kind === 'take_profit'
          ? replayAccount.setPendingTakeProfit(id, next)
          : replayAccount.setPendingStopLoss(id, next)
      if (!applied) return false
      schedulePersistReplay()
      syncTradingUi(lastBar(replay.slice()))
      showExitLevelToast(kind, isNew, next)
      return true
    }

    function togglePendingExit(id: string, kind: 'take_profit' | 'stop_loss') {
      const order = replayAccount.getPendingOrders().find((item) => item.id === id)
      if (!order) return
      const current = kind === 'take_profit' ? order.takeProfit : order.stopLoss
      if (current != null) {
        if (kind === 'take_profit') replayAccount.setPendingTakeProfit(id, null)
        else replayAccount.setPendingStopLoss(id, null)
        schedulePersistReplay()
        syncTradingUi(lastBar(replay.slice()))
        return
      }
      const defaults = defaultTpSl(order.triggerPrice, order.direction)
      setPendingExitPrice(id, kind, kind === 'take_profit' ? defaults.tp : defaults.sl)
    }

    const positionOverlayHandlers = {
      getPositions: () => replayAccount.getPositions(),
      getPendingOrders: () => replayAccount.getPendingOrders(),
      getMarkPrice: () => lastBar(replay.slice())?.close ?? 0,
      getBidAsk: () => {
        const b = lastBar(replay.slice())
        return b ? bidAskFromBar(b) : null
      },
      getAnchorTime: () => {
        const slice = replay.slice()
        const last = slice.length ? slice[slice.length - 1]! : null
        return last ? Number(last.time) : null
      },
      formatMoney,
      onClose: (id: string) => {
        openPartialClose(id)
      },
      onToggleTakeProfit: (id: string) => {
        const pos = replayAccount.getPositions().find((p) => p.id === id)
        if (!pos) return
        if (pos.takeProfit != null) {
          replayAccount.setTakeProfit(id, null)
          schedulePersistReplay()
          syncTradingUi(lastBar(replay.slice()))
        } else {
          const mark = currentMarkForPosition(pos)
          setPositionExitPrice(id, 'take_profit', defaultTpSl(mark, pos.direction).tp)
        }
      },
      onToggleStopLoss: (id: string) => {
        const pos = replayAccount.getPositions().find((p) => p.id === id)
        if (!pos) return
        if (pos.stopLoss != null) {
          replayAccount.setStopLoss(id, null)
          schedulePersistReplay()
          syncTradingUi(lastBar(replay.slice()))
        } else {
          const mark = currentMarkForPosition(pos)
          setPositionExitPrice(id, 'stop_loss', defaultTpSl(mark, pos.direction).sl)
        }
      },
      onSetTakeProfit: (id: string, price: number) => setPositionExitPrice(id, 'take_profit', price),
      onSetStopLoss: (id: string, price: number) => setPositionExitPrice(id, 'stop_loss', price),
      onCancelPendingOrder: (id: string) => {
        const order = replayAccount.getPendingOrders().find((item) => item.id === id)
        if (!order || !replayAccount.cancelPendingOrder(id)) return
        schedulePersistReplay()
        syncTradingUi(lastBar(replay.slice()))
        showReplayToast(
          `${order.direction === 'long' ? 'Buy' : 'Sell'} ${order.kind === 'limit' ? 'Limit' : 'Stop'} cancelled`,
        )
      },
      onSetPendingTakeProfit: (id: string, price: number) =>
        setPendingExitPrice(id, 'take_profit', price),
      onSetPendingStopLoss: (id: string, price: number) =>
        setPendingExitPrice(id, 'stop_loss', price),
      onTogglePendingTakeProfit: (id: string) => togglePendingExit(id, 'take_profit'),
      onTogglePendingStopLoss: (id: string) => togglePendingExit(id, 'stop_loss'),
    }

    if (tvChartMode) {
      positionOverlay = mountChartPositionOverlay({
        chartHost,
        ...positionOverlayHandlers,
        priceToHostY: (price) => state.tvChart?.priceToHostY(price, chartHost) ?? null,
        hostYToPrice: (hostY) => state.tvChart?.hostYToPrice(hostY, chartHost) ?? null,
        getPlotHorizontalInsets: () => {
          const layout = state.tvChart?.getPlotLayout(chartHost)
          if (!layout || layout.width < 80) return { left: 0, right: 56 }
          const right = Math.min(Math.max(layout.right, 48), 120)
          return { left: layout.plotOffsetX, right }
        },
        getMinPlotY: () => {
          const layout = state.tvChart?.getPlotLayout(chartHost)
          return layout ? layout.top + 8 : 40
        },
        getBottomInset: () => {
          const layout = state.tvChart?.getPlotLayout(chartHost)
          return layout?.bottom ?? 48
        },
        anchorTimeToHostX: (timeSec) => {
          const layout = state.tvChart?.getPlotLayout(chartHost)
          if (!layout) return null
          return state.tvChart?.lineXAtBarTimeSec(timeSec, layout.plotOffsetX) ?? null
        },
        subscribeScaleChange: (cb) => {
          const unsubscribe = [
            state.tvChart?.subscribeTimeScaleChange(cb),
            state.tvChart?.subscribePriceFitChange(cb),
          ]
          return () => unsubscribe.forEach((fn) => fn?.())
        },
      })
      cleanupFns.push(() => {
        positionOverlay?.dispose()
        positionOverlay = null
      })
      void state.tvChart?.whenChartReady().then(() => {
        if (!state.disposed) syncPositionOverlay(true)
      })
    } else if (trading) {
      positionOverlay = mountChartPositionOverlay({
        chartHost,
        chart: trading.chart,
        getSeries: () => trading.getMainSeries(),
        getSeriesDataRevision: () => trading.getSeriesDataRevision(),
        useDomLines: false,
        priceToHostY: (price) => {
          const y = trading.getMainSeries().priceToCoordinate(price)
          return y == null ? null : Number(y)
        },
        hostYToPrice: (hostY) => {
          const price = trading.getMainSeries().coordinateToPrice(hostY)
          return price == null ? null : Number(price)
        },
        ...positionOverlayHandlers,
      })
      cleanupFns.push(() => {
        positionOverlay?.dispose()
        positionOverlay = null
      })
    }
    syncTradingUi(lastBar(replay.slice()))

    function canUseTickIntervals() {
      if (sessionTicksEligible()) return true
      return canResample
    }

    function canUseSubMinuteIntervals() {
      if (sessionTicksEligible()) return true
      // Local pre-synced second bars unlock the menu even before a tick fetch.
      for (const step of LOCAL_SECOND_STEPS) {
        if (hasLocalSecondBars(step)) return true
      }
      // Synthetic second bars from 1m history (same fallback as resolveReplayStepBars).
      return canResample && source1mBars.length >= 8
    }

    let symbolSwitchSeq = 0

    async function applySymbolChange(nextSymbol: string) {
      const s = nextSymbol.trim().toUpperCase()
      if (!s || s === currentChartSymbol) return
      const seq = ++symbolSwitchSeq

      setChartLoading(true, {
        kind: 'session',
        session: activeSession,
        symbol: s,
        balance: initialCash,
      })
      try {
        replay.pause()
        const playBtn = host.querySelector<HTMLButtonElement>('[data-rw="play"]')
        setReplayPlayButtonIcon(playBtn, false)
        backtestState.result = null
        backtestState.highlightTradeNum = undefined
        sidePanel?.clear()
        syncOrderPanelPosition()
        syncTradeNavUi()
        state.trading?.setTradeMarkers([])
        state.tvChart?.setBacktestTradeMarkers([])
        hideReplayNotice()
        applyFeedUi({ symbol: s, loading: true })

        const series = await loadSessionBars(s, activeSession.name, undefined, {
          startDate: activeSession.startDate,
          endDate: activeSession.endDate,
        })
        if (state.disposed || seq !== symbolSwitchSeq) return

        activeSession = { ...activeSession, assets: s }
        currentChartSymbol = s

        if (series.dataSource && usesMarketDataSession(s)) {
          feedLabel = `Tradeneu · ${series.dataSource}`
        } else {
          feedLabel = defaultSessionFeedLabel(activeSession.sessionType, s)
        }

        paintSymbolPanel(s, feedLabel)

        chartBars = filterSessionChartBars(series.bars, activeSession)
        const sessionReplayStartIndex = sessionStartReplayIndex(chartBars, activeSession.startDate)
        const emptyDateRange =
          Boolean(activeSession.startDate?.trim() || activeSession.endDate?.trim()) &&
          !sessionWindowHasBars(chartBars, activeSession.startDate, activeSession.endDate)
        applyFeedUi({
          symbol: s,
          dataSource: series.dataSource,
          barCount: series.bars.length,
          timeframe: series.timeframe,
          emptyDateRange,
        })
        chartTimeframe = series.timeframe
        replayTimeframe = chartTimeframe
        replayStepSourceBars = []
        intervalPill.textContent = chartTimeframe
        if (replayDockTf) replayDockTf.textContent = chartTimeframe
        state.tvChart?.setSymbol(s)
        state.tvChart?.setResolution(intervalPillToTvResolution(chartTimeframe))
        state.tvChart?.setDataSourceLabel(series.dataSource)

        source1mBars = chartBars.slice()
        resetSessionBarWindow(Boolean(series.windowed))
        canResample = inferTimeframeFromBars(source1mBars) === '1m'
        resetTickChartSource()
        await preloadLocalSecondBarsForPick(resolveIntervalPick(chartTimeframe))

        const activePick = resolveIntervalPick(chartTimeframe)
        if (activePick && intervalPickNeedsSubMinuteTicks(activePick) && sessionTicksEligible()) {
          if (localSecondIntervalPick(activePick)) {
            const nextBars = buildBarsForIntervalPick(activePick)
            if (nextBars.length >= 2) chartBars = nextBars
          } else {
          const ok = await ensureDukascopyTickSource()
          if (ok) {
            const nextBars = buildBarsForIntervalPick(activePick)
            if (nextBars.length >= 2) chartBars = nextBars
          } else {
            chartTimeframe = '1m'
            chartBars = source1mBars.slice()
            intervalPill.textContent = chartTimeframe
            if (replayDockTf) replayDockTf.textContent = chartTimeframe
            state.tvChart?.setResolution(intervalPillToTvResolution(chartTimeframe))
          }
          }
        }

        if (!chartBars.length) {
          if (tvChartMode) {
            showReplayError(`No bars for ${formatDisplaySymbol(s)}. Check the data feed or session import.`)
          } else if (subbarHeadEl) {
            subbarHeadEl.innerHTML = `<span style="color:#787b86">No bars for <strong>${formatDisplaySymbol(s)}</strong>. Check the data feed or session import.</span>`
          }
          chartVolEl.innerHTML = ''
          if (replayStatusEl) replayStatusEl.textContent = 'Replay · no data'
          replay.replaceBarsAt([], 1)
          return
        }

        firstChartPaint = true
        paintedWithNonZeroHost = false
        replay.replaceBarsAt(chartBars, sessionReplayStartIndex)
        replay.setLoopStartIndex(sessionReplayStartIndex)
        state.tvChart?.setSessionBars(
          tvBarsForChart(chartBars),
          intervalPillToTvResolution(chartTimeframe),
          tvBarPeriodSecForPill(chartTimeframe),
        )
        state.redrawDrawings?.()
      } catch (e) {
        console.error('[SymbolChange]', e)
        window.alert(e instanceof Error ? e.message : 'Failed to load symbol.')
      } finally {
        if (seq === symbolSwitchSeq) setChartLoading(false)
      }
    }

    let symbolRevertTimer: number | null = null
    symbolSwitchBlocked = (symbol) => {
      if (symbol === currentChartSymbol.trim().toUpperCase()) return false
      if (!replayAccount.getPositions().length && !replayAccount.getPendingOrders().length) return false
      // TradingView's own search has already changed the chart by the time it tells us. Changing
      // it back from inside that callback would call us again before the first change is done.
      if (symbolRevertTimer != null) return true
      symbolRevertTimer = window.setTimeout(() => {
        symbolRevertTimer = null
        if (!state.disposed) state.tvChart?.setSymbol(currentChartSymbol)
      }, 0)
      showReplayToast(
        `Close your open trades and pending orders on ${formatDisplaySymbol(currentChartSymbol)} before changing the market.`,
        'error',
      )
      return true
    }
    switchChartSymbolImpl = (symbol) => {
      void applySymbolChange(symbol)
    }

    if (pendingSymbolPick) {
      const queued = pendingSymbolPick
      pendingSymbolPick = null
      void applySymbolChange(queued)
    }

    // ── Backtest engine ─────────────────────────────────────────────────────
    const btnBacktest = host.querySelector('.rw-backtest-launch') as HTMLButtonElement | null
    const strategyPanelSelect: HTMLSelectElement | null = null

    let activeStrategy: StrategyDefinition = EMA_CROSS
    const savedStrategyId = opts?.lastStrategyId?.trim()
    if (savedStrategyId) {
      const saved = resolveStrategy(savedStrategyId)
      if (saved) activeStrategy = saved
    } else {
      const defaultId = readDefaultStrategyId()
      if (defaultId) {
        const saved = resolveStrategy(defaultId)
        if (saved) activeStrategy = saved
      }
    }
    const backtestBtnDefaultHtml = 'Backtest'

    function strategyOptionsHtml(): string {
      return listAllStrategies()
        .map((s) => `<option value="${s.id}">${strategySelectLabel(s)}</option>`)
        .join('')
    }

    let syncingStrategySelects = false

    function setActiveStrategy(strategy: StrategyDefinition) {
      activeStrategy = strategy
      syncingStrategySelects = true
      try {
        if (strategyPanelSelect && strategyPanelSelect.value !== strategy.id) {
          strategyPanelSelect.value = strategy.id
        }
      } finally {
        syncingStrategySelects = false
      }
      opts?.onStrategyChange?.(strategy.id)
    }

    function populateStrategySelects() {
      const html = strategyOptionsHtml()
      if (strategyPanelSelect) {
        strategyPanelSelect.innerHTML = html
        strategyPanelSelect.value = activeStrategy.id
      }
    }

    populateStrategySelects()

    function syncActiveStrategyFromSelect() {
      if (syncingStrategySelects) return
      const id = strategyPanelSelect?.value
      const found = id ? resolveStrategy(id) : null
      if (!found || found.id === activeStrategy.id) return
      setActiveStrategy(found)
    }

    onPineAddToChart = (_script, strategyId) => {
      if (strategyId) {
        const found = resolveStrategy(strategyId)
        if (found) {
          setActiveStrategy(found)
          showReplayNotice(
            `Loaded “${found.name}” from your Pine script keywords. Run Backtest from the toolbar when ready.`,
          )
          return
        }
      }
      void confirmDialog({
        title: 'Pine Script not supported',
        message:
          'Tradeneu does not run Pine Script on the chart. Use the Strategy page to define entry and exit rules, then run a backtest.',
        confirmLabel: 'OK',
        cancelLabel: 'Close',
      })
    }

    function barsForBacktest(): Bar[] {
      if (canResample && source1mBars.length >= 50) return source1mBars
      return chartBars
    }

    function showFullChartForBacktest(bars: Bar[], startIndex: number) {
      replay.pause()
      chartBars = bars
      const idx = Math.max(1, Math.min(Math.round(startIndex), bars.length))
      firstChartPaint = true
      replay.replaceBarsAt(bars, idx)
      state.tvChart?.setSessionBars(
        tvBarsForChart(bars),
        intervalPillToTvResolution(chartTimeframe),
        tvBarPeriodSecForPill(chartTimeframe),
      )
      requestAnimationFrame(() => {
        if (state.trading) state.trading.scrollReplayCursorIntoView()
        else state.tvChart?.scrollReplayCursorIntoView()
      })
    }

    function onBacktestClick() {
      runAndShowBacktest()
    }

    function runAndShowBacktest() {
      const bars = barsForBacktest()
      if (bars.length < 50) {
        window.alert('Need at least 50 bars loaded to run a backtest.')
        return
      }
      syncActiveStrategyFromSelect()
      const replayStartBar = Math.max(1, Math.min(replay.getState().index, bars.length))
      getBacktestLaunchButtons().forEach((b) => {
        b.setAttribute('disabled', '')
        b.textContent = 'Running…'
      })

      try {
        const result = runBacktest(bars, activeStrategy, {
          initialCapital: initialCash,
          commission: readDefaultCommission(),
          slippage: resolveBacktestSlippage(currentChartSymbol),
          startBarIndex: replayStartBar,
          onProgress: (pct) => {
            getBacktestLaunchButtons().forEach((b) => {
              b.textContent = `Running… ${pct}%`
            })
          },
        })
        numberTrades(result)
        console.log('Backtest done:', result.summary)

        backtestState.result = result
        backtestState.highlightTradeNum = undefined
        ;(window as unknown as { __backtestResult?: BacktestResult }).__backtestResult = result
        showFullChartForBacktest(bars, replayStartBar)
        replay.setLoopStartIndex(replayStartBar)

        const cursorBar = bars[Math.max(0, replayStartBar - 1)] ?? null
        const cursorTime = cursorBar ? Number(cursorBar.time) : undefined
        const tradePayload = result.trades.map((t) => ({
          direction: t.direction,
          entryTime: t.entryTime,
          exitTime: t.exitTime,
          entryPrice: t.entryPrice,
          exitPrice: t.exitPrice,
          pnl: t.pnl,
        }))
        if (state.trading) {
          state.trading.setTradeMarkers(
            cursorTime != null && result.trades.length
              ? tradeMarkersUpToTime(result, cursorTime)
              : tradeMarkersUpToTime(result, Number.POSITIVE_INFINITY),
          )
        }
        // TV: paint all entry/exit markers once (avoid recreating shapes every replay step).
        state.tvChart?.setBacktestTradeMarkers(tradePayload)

        sidePanel?.update({
          result,
          runningSummary: result.summary,
          isFinal: true,
        })
        opts?.onBacktestComplete?.({
          netPnl: result.summary.netPnl,
          totalTrades: result.summary.totalTrades,
          winRate: result.summary.winRate,
          strategyId: activeStrategy.id,
          ranAt: Date.now(),
        })
        syncOrderPanelPosition()
        getBacktestLaunchButtons().forEach((b) => b.classList.add('rw-backtest-launch--active'))
        syncTradeNavUi(cursorTime)
        void showBacktestResultDialog(result)
      } catch (e) {
        console.error('[BacktestEngine]', e)
        window.alert(e instanceof Error ? e.message : 'Backtest failed.')
      } finally {
        getBacktestLaunchButtons().forEach((b) => {
          b.removeAttribute('disabled')
          b.textContent = backtestBtnDefaultHtml
        })
      }
    }

    const onBacktestClickHandler = () => onBacktestClick()
    btnBacktest?.addEventListener('click', onBacktestClickHandler)
    cleanupFns.push(() => btnBacktest?.removeEventListener('click', onBacktestClickHandler))

    if (opts?.autoRunBacktest) {
      requestAnimationFrame(() => {
        if (!state.disposed && chartBars.length >= 50) runAndShowBacktest()
      })
    }

    function revertTvIntervalPill(pill: string) {
      const pick = resolveIntervalPick(pill)
      const tvRes = intervalPillToTvResolution(pill)
      state.tvChart?.noteResolution(tvRes)
      state.tvChart?.syncResolution(tvRes)
      if (state.tvChart && chartBars.length >= 2 && pick) {
        const past = Math.min(replay.getState().index, chartBars.length)
        state.tvChart.setSessionBars(
          tvBarsForChart(chartBars),
          tvRes,
          tvBarPeriodSecForPill(pill),
        )
        state.tvChart.primeIntervalFeed(
          tvBarsForChart(chartBars),
          tvRes,
          past,
          tvBarPeriodSecForPill(pill),
        )
        state.tvChart.flushPendingRefresh()
      }
    }

    let replayAutoSelectInterval = readReplayAutoSelectInterval()
    /** Set once the replay interval menu exists further down. */
    let refreshReplayIntervalMenu: (() => void) | null = null

    function syncReplayIntervalBtnTitle() {
      if (!replayIntervalBtn) return
      replayIntervalBtn.title = replayAutoSelectInterval
        ? 'Replay step follows the chart (Sync with chart is on)'
        : 'Replay step interval'
    }

    /**
     * With sync on the chart header owns the replay step, so the menu's step rows are locked
     * rather than left looking editable and silently overridden. The dock button stays live
     * because the switch that turns sync off sits inside its menu.
     */
    function syncReplayTimeframeUi() {
      if (replaySyncTfBtn) {
        replaySyncTfBtn.setAttribute('aria-checked', replayAutoSelectInterval ? 'true' : 'false')
      }
      syncReplayIntervalBtnTitle()
      refreshReplayIntervalMenu?.()
    }

    function setReplayAutoSelectInterval(on: boolean) {
      if (replayAutoSelectInterval === on) return
      replayAutoSelectInterval = on
      writeReplayAutoSelectInterval(on)
      syncReplayTimeframeUi()
      if (!on) return
      replayIntervalMenu?.close()
      // Catch up to the header immediately; from here the interval watcher keeps them level.
      if (replayTimeframe !== chartTimeframe) {
        const chartPick = resolveIntervalPick(chartTimeframe)
        if (chartPick) void applyReplayIntervalPick(chartPick)
      }
    }

    /** Replay walks the chart's own candles, from the one closed at the current time. */
    function snapReplayToChartBars(nextReplayPill: string) {
      const cursorEnd = replayCursorEndSecForSnapshot()
      const chartPick = resolveIntervalPick(chartTimeframe)
      const chartIdx =
        isDecoupledReplay() && cursorEnd != null
          ? stepIndexForCursorEnd(chartBars, chartPick?.stepSec ?? 60, cursorEnd)
          : replay.getState().index
      replayTimeframe = nextReplayPill
      if (replayDockTf) replayDockTf.textContent = nextReplayPill
      replayStepSourceBars = []
      rememberCoupledCursor(chartIdx, cursorEnd)
      replay.switchBarsAt(chartBars, chartIdx)
    }

    async function applyReplayIntervalPick(pick: IntervalPick) {
      const chartPick = resolveIntervalPick(chartTimeframe)
      if (!chartPick) return

      // Manual pick that differs from chart → drop out of sync.
      if (pick.pill !== chartTimeframe && replayAutoSelectInterval) {
        setReplayAutoSelectInterval(false)
      }

      // Coupled replay — chart and replay share the same bar series.
      if (pick.pill === chartTimeframe) {
        const coupledSnap = state.tvChart?.captureLockedViewport() ?? lockedTvViewport ?? null
        lockChartViewport(coupledSnap)
        replay.pause()
        syncPlayBtnPaused()
        nextReplayTickDecoupledStepOnly = true
        nextReplayTickChartViewSnap = coupledSnap
        snapReplayToChartBars(chartTimeframe)
        syncReplayTimeframeUi()
        restoreChartViewportSoon(coupledSnap)
        return
      }

      // 1m chart + 2m/3m/5m/10m replay: reveal N chart bars per play tick (no step-bar transport).
      if (usesMinuteBarSkipReplay(chartPick, pick)) {
        const replayViewSnapAtPick =
          state.tvChart?.captureLockedViewport() ??
          lockedTvViewport ??
          state.tvChart?.getReplayLockedViewport() ??
          null
        lockChartViewport(replayViewSnapAtPick)

        replay.pause()
        syncPlayBtnPaused()
        nextReplayTickDecoupledStepOnly = true
        nextReplayTickChartViewSnap = replayViewSnapAtPick
        snapReplayToChartBars(pick.pill)
        restoreChartViewportSoon(replayViewSnapAtPick)
        return
      }

      // Decoupled replay: minute+ chart with a different minute or sub-minute replay step.
      if (!canDecoupleReplay(chartPick, pick)) {
        window.alert(
          chartPick.kind !== 'time' || (chartPick.stepSec ?? 60) < 60
            ? 'Sub-minute charts must use the same interval for chart and replay (e.g. 10s + 10s). Change the chart to 1m or higher first.'
            : pick.kind === 'tick'
              ? 'Tick replay steps must match the chart interval. Use second bars (10s, 30s) for decoupled replay on a minute chart.'
              : 'This replay step is not supported for the current chart interval.',
        )
        return
      }
      if (source1mBars.length < 2) {
        window.alert('Not enough 1-minute history for replay steps in this session.')
        return
      }

      const prevCursorEnd = replayCursorEndSecForSnapshot() ?? 0

      // Capture pan/zoom before async second-bar load so replay step change does not move the chart.
      const replayViewSnapAtPick =
        state.tvChart?.captureLockedViewport() ??
        lockedTvViewport ??
        state.tvChart?.getReplayLockedViewport() ??
        null
      lockChartViewport(replayViewSnapAtPick)

      replayTimeframe = pick.pill
      if (replayDockTf) replayDockTf.textContent = pick.pill

      const stepBars = await resolveReplayStepBars(pick)
      if (isSubMinuteReplayPick(pick) && stepBars.length < 2) {
        replayTimeframe = chartTimeframe
        if (replayDockTf) replayDockTf.textContent = chartTimeframe
        window.alert(
          'Sub-minute replay needs second-bar data for this session. Sync market seconds (npm run market:sync:seconds), load Dukascopy ticks with session dates, or use enough 1m history for synthetic seconds.',
        )
        return
      }
      replayStepSourceBars = isSubMinuteReplayPick(pick) ? stepBars : []

      const stepIndex = stepIndexForCursorEnd(stepBars, replayStepBarSec(stepBars, pick), prevCursorEnd)
      replay.pause()
      syncPlayBtnPaused()
      coupledCursorMemory = null
      nextReplayTickDecoupledStepOnly = true
      nextReplayTickChartViewSnap = replayViewSnapAtPick
      nextReplayTickDecoupledFeedPrimed = false
      replay.switchBarsAt(stepBars, stepIndex)
      paintDecoupledReplayStepChange(stepIndex, replayViewSnapAtPick)
    }

    async function applyIntervalPick(pick: IntervalPick) {
      if (intervalPickBusy) return
      intervalPickBusy = true
      tvIntervalSwap.inProgress = true
      const rangeButtonSwap = tvRangeButtonSwapNext
      tvRangeButtonSwapNext = false
      const revertPill = chartTimeframe
      const prevTvRes = intervalPillToTvResolution(chartTimeframe)
      const nextTvRes = intervalPillToTvResolution(pick.pill)
      const chartResolutionWillChange = !tvResolutionMatches(prevTvRes, nextTvRes)
      // A footer range button already picked its own window; capturing the current viewport
      // here would restore the pre-click window over it once the swap settles.
      const tvSwapViewport = rangeButtonSwap
        ? null
        : (state.tvChart?.captureLockedViewport() ?? lockedTvViewport ?? null)
      if (chartResolutionWillChange) {
        replayViewportLocked = false
        lockedTvViewport = null
        pendingTvViewportRestore = null
        userViewportPinned = false
        state.tvChart?.setReplayLockedViewport(null)
      } else {
        lockChartViewport(tvSwapViewport)
      }
      const prevPick = resolveIntervalPick(chartTimeframe)
      const enteringTickKind = intervalPickIsTick(pick)
      const leavingTickKind = prevPick != null && intervalPickIsTick(prevPick)
      const enteringSeconds = intervalPickIsSeconds(pick)
      const leavingSubMinute =
        prevPick != null &&
        (intervalPickIsTick(prevPick) || intervalPickIsSeconds(prevPick))
      const slice = replay.slice()
      const cursorTime = slice.length ? slice[slice.length - 1]!.time : null
      let cursorTimeSec = cursorTime != null ? Number(cursorTime) : null

      const preserveCursorEndSec =
        isDecoupledReplay() || (prevPick?.kind === 'time' && (prevPick.stepSec ?? 60) >= 60)
          ? (replayCursorEndSecForSnapshot() ?? null)
          : null
      coupledCursorMemory = null
      // A coupled replay can only stand on whole chart candles, so it shows the ones closed by the
      // cursor; the candle still forming would otherwise show minutes not yet played.
      const coupledCursorSwap =
        preserveCursorEndSec != null &&
        !enteringTickKind &&
        !enteringSeconds &&
        !leavingSubMinute &&
        pick.kind === 'time' &&
        (pick.stepSec ?? 60) >= 60

      // Sync prime before any await: TV may already be on 4h/1h and requesting getBars.
      // Without this, a resolution mismatch returns [] until later prime+resetData.
      if (
        state.tvChart &&
        !enteringTickKind &&
        !enteringSeconds &&
        pick.kind === 'time' &&
        (pick.stepSec ?? 60) >= 60
      ) {
        const earlyBars = buildBarsForIntervalPick(pick, cursorTimeSec)
        if (earlyBars.length >= 2) {
          const earlyRes = intervalPillToTvResolution(pick.pill)
          const earlyPast = coupledCursorSwap
            ? stepIndexForCursorEnd(earlyBars, pick.stepSec ?? 60, preserveCursorEndSec!)
            : cursorTimeSec != null
              ? Math.max(1, earlyBars.filter((b) => Number(b.time) <= cursorTimeSec!).length)
              : earlyBars.length
          state.tvChart.noteResolution(earlyRes)
          state.tvChart.primeIntervalFeed(
            tvBarsForChart(earlyBars),
            earlyRes,
            earlyPast,
            intervalPickBarPeriodSec(pick),
          )
        }
      }

      let tvVisibleMidSec: number | null = null
      if ((enteringTickKind || enteringSeconds) && state.tvChart) {
        const visible = state.tvChart.captureVisibleRange()
        if (visible && Number.isFinite(visible.from) && Number.isFinite(visible.to)) {
          tvVisibleMidSec = Math.floor((visible.from + visible.to) / 2)
        }
      }
      let overlayActive = false
      const showOverlay = (msg: string) => {
        if (!overlayActive) {
          setChartLoading(true, msg)
          overlayActive = true
        } else if (chartLoadingText) {
          chartLoadingText.textContent = msg
        }
      }
      try {
        tickLoadUsedProgressive = false
        if (enteringTickKind) {
          showOverlay('Building tick chart…')
          await yieldToMain()
          if (!ensureSyntheticTickSource()) {
            window.alert('Not enough tick history for this interval in the session.')
            revertTvIntervalPill(revertPill)
            return
          }
          if (useFullSessionTicks && sessionTicksEligible()) {
            showOverlay('Loading tick data…')
            const ok = await ensureDukascopyTickSource(cursorTimeSec, { forceWindowed: false })
            if (!ok) {
              showReplayError('Full tick load failed — using synthetic ticks from 1m bars.')
            }
          } else if (sessionTicksEligible()) {
            showReplayNoticeAction(
              'Synthetic tick replay from 1m bars (aligned with candles).',
              'Load real Dukascopy ticks',
              () => void loadFullSessionTicksProgressive(),
            )
          }
        } else if (enteringSeconds) {
          if (!sessionTicksEligible()) {
            window.alert('Sub-minute intervals require Dukascopy ticks and session start/end dates.')
            revertTvIntervalPill(revertPill)
            return
          }
          const step = pick.stepSec ?? 60
          if (isLocalSecondStep(step)) {
            if (!hasLocalSecondBars(step)) {
              showOverlay(`Loading ${pick.pill} bars…`)
              setSourceSecondBars(step, await loadSourceSecondBars(step, { noCache: true }))
            }
            if (!localSecondIntervalPick(pick)) {
              window.alert(
                `${pick.label} bars are not available for this session date range. Run npm run market:sync:seconds (or market:sync), ensure session dates overlap synced tick data (last ~14 days), then try again.`,
              )
              revertTvIntervalPill(revertPill)
              return
            }
            showOverlay(`Building ${pick.pill} bars…`)
            await yieldToMain()
          } else {
          showOverlay(
            `Building ${pick.pill} bars — fetching tick data (first load may take up to a minute)…`,
          )
          const ok = await ensureDukascopyTickSource(cursorTimeSec, {
            forceWindowed: true,
            refreshWindow: true,
            windowSec: SECONDS_INITIAL_WINDOW_SEC,
            timeoutMs: SECONDS_TICK_LOAD_TIMEOUT_MS,
            tvVisibleMidSec,
          })
          if (!ok) {
            const msg =
              lastTickLoadFail === 'timeout'
                ? 'Tick fetch timed out. Dukascopy can be slow on first load — ensure the historic API is running (npm run dev) and try again.'
                : lastTickLoadFail === 'empty'
                  ? source1mBars.length >= 2
                    ? 'No Dukascopy ticks for this session window. Use a weekday session during active market hours (e.g. XAUUSD Mon–Fri 08:00–20:00 UTC) and ensure the historic API is running.'
                    : 'No ticks returned — set session start/end dates that overlap loaded 1-minute bars and ensure the historic API is running (npm run dev).'
                  : lastTickLoadFail === 'range'
                    ? 'Invalid session date range for tick fetch. Set session start and end dates in the session settings.'
                    : 'Tick data unavailable for this symbol/session. Start the historic API and set session start/end dates.'
            window.alert(msg)
            revertTvIntervalPill(revertPill)
            return
          }
          await yieldToMain()
          }
        } else if (leavingTickKind || leavingSubMinute) {
          // Leaving tick/seconds can be heavy (feed rebuild) — keep a short overlay.
          showOverlay('Updating chart…')
          await yieldToMain()
        }
        // Minute+ aggregates (1m↔5m↔1h↔4h) use in-memory 1m bars — no host overlay.
        // Overlay made higher TFs feel slower than 1m even though aggregation is cheap.

        if (enteringSeconds) await yieldToMain()
        let nextBars = buildBarsForIntervalPick(pick, cursorTimeSec)
        if (
          enteringSeconds &&
          isLocalSecondStep(pick.stepSec ?? 60) &&
          hasLocalSecondBars(pick.stepSec ?? 60) &&
          medianBarStepSec(nextBars) >= maxMedianStepForSecondBars(pick.stepSec ?? 60)
        ) {
          const step = pick.stepSec ?? 60
          setSourceSecondBars(step, await loadSourceSecondBars(step, { noCache: true }))
          nextBars = buildBarsForIntervalPick(pick, cursorTimeSec)
        }
        if (nextBars.length < 2) {
          window.alert(
            pick.kind === 'tick'
              ? 'Not enough tick history for this interval in the session.'
              : pick.kind === 'time' && (pick.stepSec ?? 60) < 60
                ? 'Not enough tick history to build this sub-minute interval.'
                : 'Not enough 1-minute history to build this interval for the session.',
          )
          revertTvIntervalPill(revertPill)
          return
        }

        const tvRes = intervalPillToTvResolution(pick.pill)
        const prevTvRes = intervalPillToTvResolution(chartTimeframe)

        chartBars = nextBars
        chartTimeframe = pick.pill
        intervalPill.textContent = pick.pill

        {
          // Auto select: replay always follows the TV/chart header interval.
          // Otherwise only clamp if the current replay step is no longer in the dock matrix.
          if (replayAutoSelectInterval) {
            if (replayTimeframe !== chartTimeframe) {
              replayTimeframe = chartTimeframe
              if (replayDockTf) replayDockTf.textContent = chartTimeframe
            }
          } else {
            const clampedReplay = clampReplayPillForChart(chartTimeframe, replayTimeframe)
            if (clampedReplay !== replayTimeframe) {
              replayTimeframe = clampedReplay
              if (replayDockTf) replayDockTf.textContent = clampedReplay
            }
          }
          syncReplayTimeframeUi()
        }

        const resolutionChanged = tvRes !== prevTvRes
        const useLocalSecond = enteringSeconds && localSecondIntervalPick(pick)
        const preserveTvViewportOnSubMinuteEnter =
          (enteringTickKind || (enteringSeconds && !useLocalSecond)) && source1mBars.length >= 2
        const intervalRefit =
          useLocalSecond ||
          ((enteringTickKind || enteringSeconds) && !preserveTvViewportOnSubMinuteEnter) ||
          (chartResolutionWillChange &&
            !tickLoadUsedProgressive &&
            !enteringTickKind &&
            !enteringSeconds &&
            (resolutionChanged || leavingSubMinute || pick.pill !== prevPick?.pill))
        if ((enteringTickKind || enteringSeconds) && !preserveTvViewportOnSubMinuteEnter) {
          nextReplayTickFit = true
        }

        paintIntervalFavorites(applyIntervalPick, onIntervalPrefsChange)
        firstChartPaint = false
        state.trading?.setTradeMarkers([])
        state.tvChart?.setBacktestTradeMarkers([])
        backtestState.result = null
        backtestState.highlightTradeNum = undefined
        sidePanel?.clear()
        syncOrderPanelPosition()
        syncTradeNavUi()

        const nextIndex = coupledCursorSwap
          ? stepIndexForCursorEnd(chartBars, pick.stepSec ?? 60, preserveCursorEndSec!)
          : resolveTickReplayIndex(chartBars, cursorTimeSec, {
              enteringTicks: enteringTickKind,
              prevIndex: replay.getState().index,
              prevBarsLen: replay.getBars().length,
            })

        const tickAtLiveEnd = enteringTickKind && nextIndex >= chartBars.length
        const tvViewSnap =
          tvSwapViewport ??
          (preserveTvViewportOnSubMinuteEnter && state.tvChart
            ? state.tvChart.captureLockedViewport()
            : null)
        if (enteringTickKind) {
          replayViewportLocked = false
          lockedTvViewport = null
          pendingTvViewportRestore = null
          state.tvChart?.setReplayLockedViewport(null)
          state.tvChart?.setViewportFreeze(null)
        }
        if (leavingTickKind || (leavingSubMinute && !enteringSeconds)) {
          tickPrefetchGen += 1
          tickPrefetchBusy = false
        }

        const replayPickResolved = resolveIntervalPick(replayTimeframe)
        const decoupledAfter =
          pick.pill !== replayTimeframe &&
          replayPickResolved != null &&
          canDecoupleReplay(pick, replayPickResolved)

        let decoupledActive = decoupledAfter
        if (decoupledAfter) {
          // Hour+ chart + sub-minute replay: don't block the interval swap on tick fetch
          // (ensureDukascopyTickSource can hang and leave the chart stuck loading).
          const chartStepSec = pick.stepSec ?? 60
          if (chartStepSec >= 3600 && isSubMinuteReplayPick(replayPickResolved!)) {
            decoupledActive = false
            replayTimeframe = chartTimeframe
            replayStepSourceBars = []
            if (replayDockTf) replayDockTf.textContent = chartTimeframe
            showReplayNotice(
              'Replay step reset to match chart interval (hour+ charts skip sub-minute tick load).',
            )
          } else {
            const stepBars = await resolveReplayStepBars(replayPickResolved!)
            if (isSubMinuteReplayPick(replayPickResolved!) && stepBars.length < 2) {
              decoupledActive = false
              replayTimeframe = chartTimeframe
              replayStepSourceBars = []
              if (replayDockTf) replayDockTf.textContent = chartTimeframe
              showReplayNotice(
                'Sub-minute replay step needs tick data — replay reset to match chart interval.',
              )
            } else {
              replayStepSourceBars = isSubMinuteReplayPick(replayPickResolved!) ? stepBars : []
            }
          }
        }

        if (!decoupledAfter) {
          replayTimeframe = chartTimeframe
          replayStepSourceBars = []
          if (replayDockTf) replayDockTf.textContent = chartTimeframe
        }

        // Switching back to a finer chart before stepping returns to the same minute.
        if (coupledCursorSwap && !decoupledActive) rememberCoupledCursor(nextIndex, preserveCursorEndSec)

        if (decoupledActive) {
          const resolvedStepBars = isSubMinuteReplayPick(replayPickResolved!)
            ? replayStepSourceBars
            : buildReplayStepBars(source1mBars, replayPickResolved!)
          const resolvedReplayStepSec = replayStepBarSec(resolvedStepBars, replayPickResolved!)
          const stepIndex =
            preserveCursorEndSec != null
              ? stepIndexForCursorEnd(
                  resolvedStepBars,
                  resolvedReplayStepSec,
                  preserveCursorEndSec,
                )
              : resolvedStepBars.length
          const tvPast = decoupledChartReplayDisplay({
            chartBars,
            source1mBars,
            chartStepSec: pick.stepSec ?? 60,
            cursorEndSec: cursorEndSecForStepIndex(
              resolvedStepBars,
              resolvedReplayStepSec,
              stepIndex,
            ),
            sourceFineBars: replayStepSourceBars.length >= 2 ? replayStepSourceBars : undefined,
            fineStepSec: isSubMinuteReplayPick(replayPickResolved!)
              ? resolvedReplayStepSec
              : undefined,
          }).display.length
          if (tickLoadUsedProgressive) {
            skipTvReplayPaintOnce = true
            replay.switchBarsAt(resolvedStepBars, stepIndex)
            skipTvReplayPaintOnce = false
          } else if (state.tvChart) {
            lockChartViewport(tvViewSnap)
            skipTvReplayPaintOnce = true
            const tvSeries = tvBarsForChart(chartBars)
            state.tvChart.noteResolution(tvRes)
            if (chartResolutionWillChange) {
              await state.tvChart.swapInterval(tvSeries, tvRes, tvPast, tvViewSnap, {
                refit: false,
                barPeriodSec: intervalPickBarPeriodSec(pick),
              })
            }
            replay.switchBarsAt(resolvedStepBars, stepIndex)
            paintDecoupledReplayStepChange(stepIndex, tvViewSnap)
            skipTvReplayPaintOnce = false
          } else {
            replay.switchBarsAt(resolvedStepBars, stepIndex)
          }
        } else if (tickLoadUsedProgressive) {
          skipTvReplayPaintOnce = true
          replay.switchBarsAt(chartBars, nextIndex)
          skipTvReplayPaintOnce = false
        } else if (state.tvChart) {
          skipTvReplayPaintOnce = true
          const tvSeries = tvBarsForChart(chartBars)
          const tvPast =
            pick.kind === 'tick'
              ? tvRevealCountFromTickReplayIndex(nextIndex)
              : nextIndex
          // Prime feed before TV reset so getBars matches the new resolution immediately.
          state.tvChart.primeIntervalFeed(
            tvSeries,
            tvRes,
            tvPast,
            pick.kind === 'tick' ? 60 : intervalPickBarPeriodSec(pick),
          )
          await state.tvChart.swapInterval(tvSeries, tvRes, tvPast, intervalRefit ? null : tvViewSnap, {
            refit: intervalRefit,
            barPeriodSec: pick.kind === 'tick' ? 60 : intervalPickBarPeriodSec(pick),
          })
          if (tickAtLiveEnd || (pick.kind === 'tick' && tvPast >= tvSeries.length)) {
            state.tvChart.clearReplay()
          }
          replay.switchBarsAt(chartBars, nextIndex)
          skipTvReplayPaintOnce = false
          // Don't re-apply the old (e.g. 1m) viewport onto a refit hour/4h chart — freezes TV.
          if (tvViewSnap && !intervalRefit) {
            requestAnimationFrame(() => {
              void state.tvChart?.restoreVisibleRange(tvViewSnap)
            })
          }
          if (enteringSeconds && !preserveTvViewportOnSubMinuteEnter) {
            requestAnimationFrame(() => {
              state.tvChart?.scrollReplayCursorIntoView()
            })
          }
          state.tvChart.flushPendingRefresh()
        } else {
          if (intervalRefit) nextReplayTickFit = true
          replay.switchBarsAt(chartBars, nextIndex)
        }

        state.redrawDrawings?.()
        if (enteringTickKind) {
          maybeShowTickIntervalNotices(pick)
          void prefetchNextTickChunks()
        } else if (enteringSeconds) {
          maybeShowTickIntervalNotices(pick)
        } else if (leavingSubMinute) {
          hideReplayNotice()
        }
      } finally {
        if (overlayActive) setChartLoading(false)
        intervalPickBusy = false
        tvIntervalSwap.inProgress = false
        const queued = pendingTvHeaderIntervalPick
        pendingTvHeaderIntervalPick = null
        const queuedFromRangeButton = pendingTvRangeButtonSwap
        const queuedRangeSpanSec = pendingTvRangeSpanSec
        pendingTvRangeButtonSwap = false
        pendingTvRangeSpanSec = null
        if (queued && queued.pill !== chartTimeframe && !state.disposed) {
          tvRangeButtonSwapNext = queuedFromRangeButton
          void applyIntervalPick(queued).then(() => applyFooterRangeWindowSoon(queuedRangeSpanSec))
        }
      }
    }

    function paintIntervalFavorites(
      onPick: (pick: IntervalPick) => void,
      onPrefsChange?: () => void,
    ) {
      if (!intervalFavsEl) return
      const favs = getFavoriteIntervals()
      intervalFavsEl.innerHTML = ''
      if (!favs.length) {
        intervalFavsEl.hidden = true
        return
      }
      intervalFavsEl.hidden = false
      for (const pick of favs) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'rw-pill-btn rw-interval-fav'
        btn.textContent = pick.pill
        btn.title = `${pick.label} — double-click to remove from favorites`
        btn.classList.toggle('rw-interval-fav--active', pick.pill === chartTimeframe)
        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          onPick(pick)
        })
        btn.addEventListener('dblclick', (e) => {
          e.stopPropagation()
          e.preventDefault()
          removeFavoriteInterval(pick.pill)
          paintIntervalFavorites(onPick, onPrefsChange)
          onPrefsChange?.()
        })
        intervalFavsEl.appendChild(btn)
      }
    }

    const onIntervalPrefsChange = () => {
      paintIntervalFavorites(applyIntervalPick, onIntervalPrefsChange)
      intervalMenu.refreshPreferences()
    }

    const intervalMenu = createChartIntervalMenu({
      anchor: intervalPill,
      getSelectedPill: () => chartTimeframe,
      canResampleFrom1m: () => canResample,
      canUseTicks: () => canUseTickIntervals(),
      canUseSubMinute: () => canUseSubMinuteIntervals(),
      onSelect: (p) => {
        void applyIntervalPick(p)
      },
      onPreferencesChange: onIntervalPrefsChange,
      onOpenChange: (v) => intervalPill.setAttribute('aria-expanded', v ? 'true' : 'false'),
    })

    onIntervalPrefsChange()

    const replayIntervalMenu = replayIntervalBtn
      ? createChartIntervalMenu({
          anchor: replayIntervalBtn,
          getSelectedPill: () => replayTimeframe,
          canResampleFrom1m: () => canResample,
          canUseTicks: () => canUseTickIntervals(),
          canUseSubMinute: () => canUseSubMinuteIntervals(),
          items: REPLAY_DOCK_INTERVALS,
          getItems: () => replayDockIntervalsForChart(chartTimeframe) ?? REPLAY_DOCK_INTERVALS,
          variant: 'replay',
          showCustomInterval: false,
          header: replaySyncTfRow,
          isLocked: () => replayAutoSelectInterval,
          lockedTitle: 'Turn off Sync with chart to pick a replay step',
          onSelect: (p) => {
            void applyReplayIntervalPick(p)
          },
          onOpenChange: (open) => {
            replayIntervalBtn.setAttribute('aria-expanded', open ? 'true' : 'false')
            replayIntervalBtn.classList.toggle('rw-replay-dock__interval--open', open)
          },
          getDismissTargets: () => {
            const out: Array<Document | EventTarget | null> = [
              chartHost,
              chartLwc,
              chartTv,
              chartCanvas,
            ]
            const iframe =
              chartTv.querySelector('iframe') ?? chartHost.querySelector('iframe')
            if (iframe) {
              out.push(iframe)
              try {
                if (iframe.contentDocument) out.push(iframe.contentDocument)
              } catch {
                /* cross-origin — blur handler still covers focus into iframe */
              }
            }
            return out
          },
        })
      : null
    refreshReplayIntervalMenu = () => replayIntervalMenu?.refreshState()
    syncReplayTimeframeUi()

    const toggleReplayTimeframeSync = () => setReplayAutoSelectInterval(!replayAutoSelectInterval)

    const onReplaySyncTfClick = (e: MouseEvent) => {
      e.stopPropagation()
      e.preventDefault()
      toggleReplayTimeframeSync()
    }
    replaySyncTfRow.addEventListener('click', onReplaySyncTfClick)
    cleanupFns.push(() => replaySyncTfRow.removeEventListener('click', onReplaySyncTfClick))

    /** Alt+6, the shortcut printed on the switch's tooltip. */
    const onReplaySyncTfKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== '6') return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      toggleReplayTimeframeSync()
    }
    document.addEventListener('keydown', onReplaySyncTfKey)
    cleanupFns.push(() => document.removeEventListener('keydown', onReplaySyncTfKey))

    const onIntervalPillClick = (e: MouseEvent) => {
      e.stopPropagation()
      replayIntervalMenu?.close()
      intervalMenu.toggle()
    }
    intervalPill.addEventListener('click', onIntervalPillClick)
    cleanupFns.push(() => {
      intervalPill.removeEventListener('click', onIntervalPillClick)
      intervalMenu.dispose()
      intervalPill.setAttribute('aria-expanded', 'false')
    })

    const onReplayIntervalClick = (e: MouseEvent) => {
      e.stopPropagation()
      e.preventDefault()
      intervalMenu.close()
      replayIntervalMenu?.toggle()
    }
    replayIntervalBtn?.addEventListener('click', onReplayIntervalClick)
    cleanupFns.push(() => {
      replayIntervalBtn?.removeEventListener('click', onReplayIntervalClick)
      replayIntervalMenu?.dispose()
      replayIntervalBtn?.setAttribute('aria-expanded', 'false')
      replayIntervalBtn?.classList.remove('rw-replay-dock__interval--open')
    })

    const hostLaidOut = await waitForChartHostLayout(chartHost, () => state.disposed)
    if (state.disposed) return
    trading?.chart.resize(chartHost.clientWidth, chartHost.clientHeight)
    if (state.tvChart) {
      if (!tvBootPaintDone) {
        await paintTvBootChart()
      }
    } else if (!paintedWithNonZeroHost) {
      nextReplayTickFit = true
      onReplayTick(replay.slice(), replay.getState().index)
      if (hostLaidOut) paintedWithNonZeroHost = true
    }

    if (!bootLoadingFinished) await dismissBootAfterPaint()

    function resolveReplayPickIndex(y: number, m0: number, d: number, hh: number, mm: number): number {
      const pick = resolveIntervalPick(chartTimeframe)
      if (pick?.kind === 'tick' && tickBarSeries) {
        const { index, clamped } = replayIndexForPickTime(tickBarSeries, y, m0, d, hh, mm)
        if (clamped) {
          const lastMs = tickTimeMsAtBar(tickBarSeries, tickBarSeries.bars.length - 1)
          showReplayNotice(
            lastMs != null
              ? `Selected moment is beyond loaded ticks (last ${formatQuoteTickPickLabelLocal(lastMs).replace(/^Re: /, '')}). Jumped to the closest available tick.`
              : 'Selected moment is beyond loaded ticks. Jumped to the closest available tick.',
          )
        }
        return index
      }
      const bars = replay.getBars()
      const { index, clamped } = findReplayBarIndex(bars, y, m0, d, hh, mm)
      if (clamped) {
        const lastBar = bars[bars.length - 1]
        showReplayNotice(
          lastBar
            ? `Selected moment is beyond loaded candles (last bar ${formatChartCrosshairTime(lastBar.time)}). Jumped to the closest available bar.`
            : 'No candles loaded for the selected date.',
        )
      }
      return index
    }

    function syncPlayBtnPaused() {
      const playBtn = host.querySelector<HTMLButtonElement>('[data-rw="play"]')
      setReplayPlayButtonIcon(playBtn, false)
    }

    /**
     * An open trade cannot be taken back to before it was opened: closing it there would book
     * an older price, and a profit that never happened. Says so and returns true when `index` would.
     */
    function goingBackBlocked(index: number): boolean {
      const opened = Math.max(...replayAccount.getPositions().map((pos) => pos.entryTime))
      const bars = replay.getBars()
      if (!Number.isFinite(opened) || !bars.length || index >= replay.getState().index) return false
      const at = Math.min(Math.max(1, index), bars.length)
      if (Number(bars[at - 1]!.time) + transportStepSec(bars, at) > opened) return false
      showReplayToast('Close your open trade first. The replay cannot go back to before it was opened.', 'error')
      return true
    }

    /** Seek replay cursor; scrolls into view only when viewport is not locked. */
    async function seekReplayToIndex(
      index: number,
      loadingMsg: string | false = 'Updating chart…',
      opts?: { fit?: boolean; preserveView?: boolean },
    ) {
      if (goingBackBlocked(index)) return
      const tickTv = isTickTvReplay()
      const preserveStepView = opts?.preserveView === true
      const holdView =
        tickTv && source1mBars.length >= 2
          ? true
          : tickTv
            ? false
            : preserveStepView || (opts?.preserveView ?? replayViewportLocked)
      if (!holdView) {
        replayViewportLocked = false
        lockedTvViewport = null
        pendingTvViewportRestore = null
        state.tvChart?.setReplayLockedViewport(null)
        state.tvChart?.setViewportFreeze(null)
      }
      const showOverlay = loadingMsg !== false && !tvChartMode
      if (showOverlay) setChartLoading(true, loadingMsg)
      let viewSnap: TvLockedViewport | null = null
      try {
        replay.pause()
        syncPlayBtnPaused()
        if (opts?.fit && !tickTv) nextReplayTickFit = true
        if ((holdView || (tickTv && source1mBars.length >= 2)) && state.tvChart) {
          viewSnap = lockedTvViewport ?? state.tvChart.captureLockedViewport()
          if (viewSnap) pendingTvViewportRestore = viewSnap
        }
        if (preserveStepView && state.tvChart) {
          nextReplayTickStepPreserve = true
          nextReplayTickChartViewSnap =
            viewSnap ?? state.tvChart.captureLockedViewport()
        }
        if (tickTv) skipTvReplayPaintOnce = true
        replay.setIndex(index)
        skipTvReplayPaintOnce = false
        if (state.tvChart) state.tvChart.flushPendingRefresh()
        setReplayDockOpen(true)
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        })
        if (tickTv && state.tvChart) {
          const tvSeries = tvBarsForChart(chartBars)
          const tvPast = tvRevealCountFromTickReplayIndex(index)
          const snap = viewSnap ?? state.tvChart.captureLockedViewport()
          state.tvChart.swapInterval(
            tvSeries,
            intervalPillToTvResolution(chartTimeframe),
            tvPast,
            snap,
            { refit: false, barPeriodSec: 60 },
          )
          if (snap) {
            await state.tvChart.restoreVisibleRange(snap)
          }
        } else if (preserveStepView && viewSnap && state.tvChart) {
          await state.tvChart.restoreVisibleRange(viewSnap)
        } else if (!holdView) {
          userViewportPinned = false
          if (state.trading) {
            state.trading.scrollReplayCursorIntoView()
          } else if (state.tvChart) {
            state.tvChart.scrollReplayCursorIntoView()
          }
        } else if (viewSnap && state.tvChart) {
          const slice = replay.slice()
          if (state.tvChart.lockedViewportCoversBars(viewSnap, slice)) {
            // One restore is enough — a delayed second restore blinked the chart.
            await state.tvChart.restoreVisibleRange(viewSnap)
          } else {
            state.tvChart.scrollReplayCursorIntoView()
          }
        }
      } finally {
        if (showOverlay) setChartLoading(false)
        else if (tvChartMode) forceClearChartLoading()
      }
    }

    /**
     * One-candle transport for the skip / back buttons.
     *
     * The two directions cost very different amounts. Revealing a candle is additive — a single
     * realtime bar on the existing series. Hiding one is not: TradingView can only shorten a
     * series by resetting it, which makes it refetch, and that refetch outlives the seek that
     * asked for it. Two resets in quick succession therefore leave the chart empty, so a burst
     * of clicks has to become one seek rather than one per click; a single large rewind is
     * something TradingView handles happily. Hence `replayStepWanted` holding where the trader
     * wants to be instead of a queue of deltas, and the short wait for clicking to stop before
     * acting — a burst collapses into one jump to its final candle.
     */
    /** How long clicking has to stop before a step is issued, so a burst becomes one seek. */
    const REPLAY_STEP_QUIET_MS = 140

    let replayStepAskedAt = 0
    let replayStepRunning = false

    async function seekReplayToSessionEdge(edge: 'start' | 'end') {
      replay.pause()
      syncPlayBtnPaused()
      const full = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      const edgeSec = edge === 'start' ? full.startSec : full.endSec
      if (edgeSec != null) await ensureBarsCover(edgeSec)
      if (state.disposed) return
      await seekReplayToIndex(
        edge === 'start' ? replay.getState().loopStartIndex : replay.getBars().length,
      )
    }

    function stepReplayBy(delta: 1 | -1) {
      const base = replayStepWanted ?? replay.getState().index
      const next = steppedIndex(base, delta)
      if (next === base) return
      replayStepWanted = next
      replayStepAskedAt = Date.now()
      void driveReplaySteps()
    }

    async function driveReplaySteps() {
      if (replayStepRunning) return
      replayStepRunning = true
      try {
        while (replayStepWanted !== null) {
          const quiet = REPLAY_STEP_QUIET_MS - (Date.now() - replayStepAskedAt)
          if (quiet > 0) {
            await new Promise((r) => setTimeout(r, quiet))
            continue
          }
          // A step over several bars can be cut short by the last one loaded, so look further first.
          const jumpSec = replayJumpSec()
          const loaded = replay.getBars().length
          if (
            (jumpSec == null ? replayStepWanted > loaded : replayStepWanted >= loaded) &&
            canLoadMoreBars('after')
          ) {
            // Stop at the edge if the download fails, instead of trying again for every click.
            if (!(await loadMoreBars('after'))) {
              showMoreBarsFailed()
              replayStepWanted = Math.min(replayStepWanted, replay.getBars().length)
              if (state.disposed) return
            } else {
              if (state.disposed) return
              if (jumpSec != null) {
                replayStepWanted = alignedReplayIndex(replay.getBars(), replayStepWanted, jumpSec)
              }
              continue
            }
          }
          const target = Math.min(replayStepWanted, replay.getBars().length)
          replayStepWanted = target
          const from = replay.getState().index
          if (target === from) {
            replayStepWanted = null
            break
          }
          // Forward holds the viewport; backward must not. Holding a range across a reset was
          // tried and it asks TradingView for a window the shortened series no longer covers,
          // which storms the datafeed and empties the chart. `false` is also passed rather than
          // left out, because omitting it inherits the lock a forward step has usually just set.
          const rewind = target < from
          await seekReplayToIndex(target, false, { preserveView: !rewind })
          // Anything the trader asked for while that ran is still pending, so only clear the
          // request when it is the one just served — and make the quiet wait run again, so a
          // steady stream of clicks still leaves the refetch room to land between resets.
          if (replayStepWanted === target) replayStepWanted = null
          else if (rewind) replayStepAskedAt = Date.now()
        }
      } finally {
        replayStepRunning = false
      }
    }

    function formatLocalPickLabel(sec: number): string {
      const d = new Date(Number(sec) * 1000)
      const wk = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]!
      const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
        d.getMonth()
      ]!
      const day = String(d.getDate()).padStart(2, '0')
      const y2 = String(d.getFullYear() % 100).padStart(2, '0')
      const hh = String(d.getHours()).padStart(2, '0')
      const mm = String(d.getMinutes()).padStart(2, '0')
      return `Re: ${wk} ${day} ${mon} '${y2} ${hh}:${mm}`
    }

    let lastPointerClientX: number | null = null
    let lastPointerClientY: number | null = null
    let lastSnappedSliceIndex = 0
    let pickStableIdx = 0
    let lastPickPreviewIdx = -1

    function applySelectBarPickPreview(idx: number) {
      if (idx === lastPickPreviewIdx) return
      lastPickPreviewIdx = idx
      // Keep full series visible during pick — CSS blur wash covers candles to the right
      // of the scissors line (do not truncate / hide future bars).
    }

    function captureLockedChartViewport(): {
      tv: TvLockedViewport | null
      lwc: { from: number; to: number } | null
    } {
      const tv = state.tvChart?.captureLockedViewport() ?? null
      const lwc = state.trading?.chart.timeScale().getVisibleLogicalRange() ?? null
      return {
        tv,
        lwc:
          lwc && Number.isFinite(Number(lwc.from)) && Number.isFinite(Number(lwc.to))
            ? { from: Number(lwc.from), to: Number(lwc.to) }
            : null,
      }
    }

    async function restoreLockedChartViewport(saved: {
      tv: TvLockedViewport | null
      lwc: { from: number; to: number } | null
    }) {
      if (saved.tv && state.tvChart) {
        await state.tvChart.restoreVisibleRange(saved.tv)
      }
      if (saved.lwc && state.trading) {
        state.trading.chart.timeScale().setVisibleLogicalRange(saved.lwc as LogicalRange)
      }
    }

    function setSelectBarPointerInChart(inChart: boolean) {
      selectBarOverlay?.classList.toggle('rw-select-bar-overlay--pointer-in', inChart)
      selectBarTimeFlyout?.classList.toggle('rw-select-bar-overlay--pointer-in', inChart)
      if (!inChart) setSelectBarOverLegend(false)
    }

    /** Drag-session cache — avoid rebuilding decoupled paint / layout on every pointer move. */
    let scissorsPickCache: {
      visible: Bar[]
      maxIdx: number
      plotOffsetX: number
      chartStepSec: number
      lineXByIdx: Map<number, number>
      /** First/last candle on screen — recomputed whenever the viewport changes. */
      bounds: { lo: number; hi: number } | null
    } | null = null

    function clearScissorsPickCache() {
      scissorsPickCache = null
    }

    function refreshScissorsPickCache() {
      let visible = (() => {
        if (!isDecoupledReplay()) return replay.slice()
        const paint = decoupledReplayPaint(replay.getState().index)
        return paint?.display.length ? paint.display : chartBars
      })()
      const chartPick = resolveIntervalPick(chartTimeframe)
      const chartStepSec = chartPick?.stepSec ?? 60
      let maxIdx = 0
      if (state.tvChart && state.tickReplayUnit === 'tick' && source1mBars.length >= 2) {
        maxIdx = Math.max(0, tvRevealCountFromTickReplayIndex(replay.getState().index) - 1)
      } else {
        maxIdx = Math.max(0, visible.length - 1)
        // Scissors keep the whole painted series on screen (candles past the cursor are only
        // washed, not hidden), so every candle TV holds is a legal cut — not just revealed ones.
        const seriesLast = state.tvChart?.seriesLastBarIndex() ?? -1
        if (seriesLast > maxIdx) {
          const painted = isDecoupledReplay() ? chartBars : replay.getBars()
          if (painted.length > visible.length) {
            visible = painted
            maxIdx = Math.min(seriesLast, painted.length - 1)
          }
        }
      }
      const layout = state.tvChart?.getPlotLayout(chartHost)
      // Prefer measured plot canvas offset; iframe-only fallback when plot not ready.
      let plotOffsetX =
        layout && layout.width > 0
          ? layout.plotOffsetX
          : (layout?.iframeOffsetX ?? layout?.plotOffsetX ?? 0)
      // Guard against a mis-picked canvas (huge left inset → every pick maps to bar 0).
      const hostW = Math.max(1, chartHost.clientWidth)
      if (plotOffsetX > hostW * 0.35) {
        plotOffsetX = layout?.iframeOffsetX ?? 0
      }
      scissorsPickCache = {
        visible,
        maxIdx,
        plotOffsetX,
        chartStepSec,
        lineXByIdx: new Map(),
        bounds: null,
      }
    }

    function ensureScissorsPickCache() {
      if (!scissorsPickCache) refreshScissorsPickCache()
      return scissorsPickCache!
    }

    /** Chart candles visible for scissors pick (decoupled: 2m display; coupled: replay slice). */
    function scissorsVisibleChartBars(): Bar[] {
      if (selectBarChartActive && scissorsPickCache) return scissorsPickCache.visible
      if (!isDecoupledReplay()) return replay.slice()
      const paint = decoupledReplayPaint(replay.getState().index)
      return paint?.display.length ? paint.display : chartBars
    }

    /** Map scissors pick (chart candle index) → 1-based replay transport index (decoupled only). */
    function replayCutIndexFromScissorsPick(chartPickIdx: number): number {
      const chartPick = resolveIntervalPick(chartTimeframe)
      const replayPick = resolveIntervalPick(replayTimeframe)
      if (!chartPick || !replayPick) return Math.max(1, chartPickIdx + 1)

      const stepBars = replay.getBars()
      if (!stepBars.length) return 1

      const replayStepSec = replayStepBarSec(stepBars, replayPick)
      const chartStepSec = chartPick.stepSec ?? 60
      const pickIdx = Math.max(0, Math.min(maxPickBarIndex(), Math.round(chartPickIdx)))

      const visible = scissorsVisibleChartBars()
      const visibleCount = visible.length
      const atLiveFormingEdge =
        visibleCount > 0 && pickIdx === visibleCount - 1 && pickIdx === maxPickBarIndex()

      const chartBar = visible[Math.min(pickIdx, Math.max(0, visible.length - 1))]
      const cursorEndSec = atLiveFormingEdge
        ? cursorEndSecForStepIndex(stepBars, replayStepSec, replay.getState().index)
        : chartBar
          ? barBucketEndSec(Number(chartBar.time), chartStepSec)
          : 0

      if (cursorEndSec <= 0) return Math.max(1, pickIdx + 1)
      return Math.max(1, stepIndexForCursorEnd(stepBars, replayStepSec, cursorEndSec))
    }

    /** True when first/last candle X are distinct — stale TV scale collapses every pick to bar 0. */
    function scissorsPlotSplitsReady(): boolean {
      const maxIdx = scissorsPickCache?.maxIdx ?? maxPickBarIndex()
      if (maxIdx < 1) return true
      const x0 = lineXAtBarIndex(0)
      const xMax = lineXAtBarIndex(maxIdx)
      return x0 != null && xMax != null && Math.abs(xMax - x0) > 2
    }

    /** Align TV series with chart candles before scissors pick (2m+ / decoupled). */
    function primeTvFeedForScissorsPick(): void {
      if (!state.tvChart) return
      const chartPick = resolveIntervalPick(chartTimeframe)
      if (!chartPick) return
      const index = replay.getState().index
      // Capture pan/zoom BEFORE any paint — without restore, second-step scissors can jump.
      const savedView = state.tvChart.captureLockedViewport()

      if (isDecoupledReplay()) {
        // Always force a full paint so the time scale has distinct X per bar.
        // Incremental tickDecoupledReplay (or skipping paint) leaves a stale scale →
        // scissors stuck on the leftmost candle.
        syncDecoupledTvFeed(index, 'paint', savedView, { forceFull: true })
        state.tvChart.flushPendingRefresh()
        return
      }

      // Coupled: ensure pending TV layout is flushed before we cache plot offsets.
      state.tvChart.flushPendingRefresh()
    }

    /** Workspace / display bars may be sec or ms — scissors compare against TV unix seconds. */
    function scissorsBarOpenSec(bar: Bar): number {
      const t = Number(bar.time)
      if (!Number.isFinite(t)) return 0
      return t > 1e12 ? Math.floor(t / 1000) : Math.floor(t)
    }

    /**
     * Snap scissors to the candle under the pointer.
     * Prefer geometry (same X space as the overlay line) so a bad plotOffsetX cannot
     * pin every pick to index 0 / leftmost candle.
     */
    function pickScissorsBarIndexAtClientX(clientX: number): number {
      const cache = ensureScissorsPickCache()
      const maxIdx = cache.maxIdx
      if (!state.tvChart) return Math.max(0, Math.min(maxIdx, pickStableIdx))

      const hostRect = chartHost.getBoundingClientRect()
      const offset = tvPlotOffsetX()
      const chartStepSec = cache.chartStepSec
      const visible = cache.visible
      const px = clientX - hostRect.left

      // 1) Geometric snap — line X and pick share one coordinate system.
      if (maxIdx >= 1) {
        const x0 = lineXAtBarIndex(0)
        const xMax = lineXAtBarIndex(maxIdx)
        if (x0 != null && xMax != null && Math.abs(xMax - x0) > 2) {
          let lo = 0
          let hi = maxIdx
          while (lo < hi) {
            const mid = (lo + hi) >> 1
            const xMid = lineXAtBarIndex(mid)
            if (xMid == null) break
            if (px > xMid) lo = mid + 1
            else hi = mid
          }
          // Lines sit on the right edge of their candle, so this is the candle under the pointer.
          return Math.max(0, Math.min(maxIdx, lo))
        }
      }

      // 2) Time-bucket snap (minute+ / decoupled display bars) — normalize sec vs ms.
      if (chartStepSec >= 60 && visible.length) {
        const sec = state.tvChart.timeSecAtClientX(clientX, hostRect.left, offset)
        if (sec != null) {
          for (let i = 0; i <= maxIdx && i < visible.length; i++) {
            const open = scissorsBarOpenSec(visible[i]!)
            const nextOpen =
              i + 1 < visible.length ? scissorsBarOpenSec(visible[i + 1]!) : open + chartStepSec
            if (sec >= open && sec < nextOpen) return i
          }
          const firstOpen = scissorsBarOpenSec(visible[0]!)
          if (sec < firstOpen) return 0
          return maxIdx
        }
      }

      // 3) Feed / split pick (tick-remapped and fallback).
      return state.tvChart.pickIndexAtClientX(clientX, hostRect.left, maxIdx, offset)
    }

    function maxPickBarIndex(): number {
      if (selectBarChartActive && scissorsPickCache) return scissorsPickCache.maxIdx
      if (state.tvChart && state.tickReplayUnit === 'tick' && source1mBars.length >= 2) {
        return Math.max(0, tvRevealCountFromTickReplayIndex(replay.getState().index) - 1)
      }
      if (isDecoupledReplay()) {
        const visible = scissorsVisibleChartBars()
        return Math.max(0, visible.length - 1)
      }
      const slice = replay.slice()
      if (!slice.length) return 0
      // Last bar actually drawn on the chart (exclude unplayed bars in the dataset).
      return slice.length - 1
    }

    function tvPlotOffsetX(): number {
      // Stable offset for the scissors session — remasuring every move can overshoot and
      // pin timeSecAtClientX to range.from (leftmost candle). Refresh on open / range change.
      if (selectBarChartActive && scissorsPickCache) return scissorsPickCache.plotOffsetX
      const layout = state.tvChart?.getPlotLayout(chartHost)
      return layout?.plotOffsetX ?? layout?.iframeOffsetX ?? 0
    }

    /**
     * Lowest pickable bar index. The pixel window below cannot find this on its own: TradingView
     * trims history off the front of every getBars response, so the leading bars of our array may
     * never have reached the chart — and because the pick places bars from a uniform bar-spacing
     * model rather than asking TV, those phantom bars still map to plausible coordinates inside
     * the plot. Left unchecked the scissors line roams over the blank chart before the first
     * candle, reporting times for bars that have no candle to cut.
     *
     * Only for the coupled path: decoupled replay picks against its own display array, whose
     * indices do not line up with the feed's.
     */
    function scissorsPickIdxFloor(maxIdx: number): number {
      if (!state.tvChart || isDecoupledReplay()) return 0
      const first = state.tvChart.seriesFirstBarIndex()
      if (!Number.isFinite(first) || first <= 0) return 0
      return Math.min(maxIdx, Math.round(first))
    }

    /**
     * First/last candle currently drawn on screen. Scissors must stay inside this window:
     * bars scrolled off the left edge are not pickable, and the pick can reach the last
     * on-screen candle instead of stopping short of it.
     */
    function scissorsVisibleIdxBounds(): { lo: number; hi: number } {
      const maxIdx = maxPickBarIndex()
      const floor = scissorsPickIdxFloor(maxIdx)
      const fallback = { lo: floor, hi: maxIdx }
      if (scissorsPickCache?.bounds) return scissorsPickCache.bounds
      if (!state.tvChart || maxIdx <= 0) return fallback

      // Work in the same pixel space the line is painted in, so the window always matches
      // the candles on screen regardless of how TV reports its visible time range.
      const clip = readSelectBarClipInsets()
      const hostW = Math.max(1, chartHost.clientWidth)
      const left = Math.max(0, clip.left)
      const right = Math.max(
        left + 1,
        hostW - Math.max(SELECT_BAR_PRICE_AXIS_RIGHT_MIN_PX, clip.right),
      )
      const x0 = lineXAtBarIndex(floor)
      const xLast = lineXAtBarIndex(maxIdx)
      // Collapsed or unreadable geometry — leave the pick unclamped rather than freezing it.
      if (x0 == null || xLast == null || xLast - x0 <= 2) return fallback

      // Splits grow with the index, so both edges are one binary search each.
      let lo = floor
      let hiSearch = maxIdx
      while (lo < hiSearch) {
        const mid = (lo + hiSearch) >> 1
        const x = lineXAtBarIndex(mid)
        if (x == null) return fallback
        if (x < left) lo = mid + 1
        else hiSearch = mid
      }
      let hi = maxIdx
      let loSearch = lo
      while (loSearch < hi) {
        const mid = (loSearch + hi + 1) >> 1
        const x = lineXAtBarIndex(mid)
        if (x == null) return fallback
        if (x <= right) loSearch = mid
        else hi = mid - 1
      }
      const bounds = { lo, hi: Math.max(lo, hi) }
      if (scissorsPickCache && !state.tvChart.isRefilling()) scissorsPickCache.bounds = bounds
      return bounds
    }

    /**
     * Visible window, dropped whenever the measured candle geometry is implausible.
     * Clamping the pointer against a bogus coordinate would pin every pick to one bar,
     * so a full range is preferable to a frozen scissors line.
     */
    function scissorsPickWindow(): { lo: number; hi: number } {
      const maxIdx = maxPickBarIndex()
      const bounds = scissorsVisibleIdxBounds()
      // Dropping back to the full range must still respect the trimmed-history floor — that
      // bound comes from the series itself, not from measured geometry, so it stays valid
      // even when the pixel window is unreadable.
      const floor = scissorsPickIdxFloor(maxIdx)
      if (bounds.lo === floor && bounds.hi === maxIdx) return bounds
      const hostW = Math.max(1, chartHost.clientWidth)
      const xLo = lineXAtBarIndex(bounds.lo)
      const xHi = lineXAtBarIndex(bounds.hi)
      if (xLo == null || xHi == null || xLo < 0 || xHi > hostW + 4) return { lo: floor, hi: maxIdx }
      if (bounds.hi > bounds.lo && xHi - xLo <= 2) return { lo: floor, hi: maxIdx }
      return bounds
    }

    /** Keep the pointer X inside the on-screen candle window before snapping to a bar. */
    function clampClientXToVisibleCandles(clientX: number): number {
      const { lo, hi } = scissorsPickWindow()
      const hostRect = chartHost.getBoundingClientRect()
      const hostW = Math.max(1, chartHost.clientWidth)
      let out = clientX
      const xHi = lineXAtBarIndex(hi)
      if (xHi != null && Number.isFinite(xHi) && xHi > 0 && xHi <= hostW + 4) {
        out = Math.min(out, hostRect.left + xHi)
      }
      if (lo > 0) {
        // Split before the first visible candle — anything left of it belongs off-screen.
        const xLoPrev = lineXAtBarIndex(lo - 1)
        if (xLoPrev != null && Number.isFinite(xLoPrev) && xLoPrev < hostW) {
          out = Math.max(out, hostRect.left + xLoPrev + 1)
        }
      }
      return out
    }

    function updateSelectBarPastEndCover() {
      if (!selectBarOverlay) return
      const xMax = lineXAtBarIndex(scissorsPickWindow().hi)
      if (xMax == null || !Number.isFinite(xMax)) {
        selectBarOverlay.style.setProperty('--sb-past-end-left', '100%')
        return
      }
      // Start just after the last candle center so empty future space cannot drive TV’s cursor.
      selectBarOverlay.style.setProperty('--sb-past-end-left', `${Math.max(0, xMax + 1)}px`)
    }

    function pickIndexAtClientX(clientX: number): number {
      const allBars = replay.getBars()
      if (allBars.length === 0) return pickStableIdx
      const { lo, hi } = scissorsPickWindow()
      const clampedX = clampClientXToVisibleCandles(clientX)
      if (state.tvChart) {
        const raw = pickScissorsBarIndexAtClientX(clampedX)
        return Math.max(lo, Math.min(hi, stabilizeScissorsPickIndex(clampedX, raw, pickStableIdx)))
      }
      if (!state.trading) return pickStableIdx
      const rect = chartLwc.getBoundingClientRect()
      const x = clampedX - rect.left
      const logical = state.trading.chart.timeScale().coordinateToLogical(x)
      if (logical == null || !Number.isFinite(Number(logical))) {
        return Math.max(lo, Math.min(hi, pickStableIdx))
      }
      return Math.max(lo, Math.min(hi, Math.round(Number(logical))))
    }

    /** X in chart-host pixels — snapped to split after candle (TV) or logical index (LWC). */
    function lineXAtBarIndex(idx: number): number | null {
      if (state.tvChart) {
        const measurable = !state.tvChart.isRefilling()
        if (selectBarChartActive && scissorsPickCache && measurable) {
          const cached = scissorsPickCache.lineXByIdx.get(idx)
          if (cached != null) return cached
        }
        const offset = tvPlotOffsetX()
        const visible = scissorsVisibleChartBars()
        const bar = visible[idx]
        const chartStepSec =
          scissorsPickCache?.chartStepSec ?? resolveIntervalPick(chartTimeframe)?.stepSec ?? 60
        // Prefer bar-open time when scissors is active (1m feed can still be tick-remapped after seconds).
        let x: number | null = null
        if (selectBarChartActive && bar && chartStepSec >= 60) {
          x = state.tvChart.lineXAtBarTimeSec(scissorsBarOpenSec(bar), offset)
        }
        if (x == null) {
          x = state.tvChart.lineXAtBarIndex(idx, 0, offset)
        }
        if (x == null && bar && chartStepSec >= 60) {
          x = state.tvChart.lineXAtBarTimeSec(scissorsBarOpenSec(bar), offset)
        }
        if (x != null && selectBarChartActive && scissorsPickCache && measurable) {
          scissorsPickCache.lineXByIdx.set(idx, x)
        }
        return x
      }
      const bar = isDecoupledReplay()
        ? scissorsVisibleChartBars()[idx]
        : replay.getBars()[idx]
      if (!bar || !state.trading) return null
      const ts = state.trading.chart.timeScale()
      const coord = isDecoupledReplay()
        ? ts.timeToCoordinate(bar.time as Time)
        : ts.logicalToCoordinate(idx as Logical)
      if (coord == null || !Number.isFinite(Number(coord))) return null
      const spacing = ts.options().barSpacing ?? 6
      return Number(coord) + spacing / 2
    }

    function hideTvReplayMask() {
      if (!replayMaskOverlay) return
      replayMaskOverlay.hidden = true
      replayMaskOverlay.setAttribute('aria-hidden', 'true')
    }

    function updateReplayMaskPlotClip() {
      if (!replayMaskOverlay || !state.tvChart) return
      const clip = state.tvChart.getPlotClipInsets(chartHost)
      if (!clip) {
        applyPlotClipVars(replayMaskOverlay, clip)
        return
      }
      // Never paint the future-bar wash over the price ladder.
      applyPlotClipVars(replayMaskOverlay, {
        ...clip,
        right: Math.max(SELECT_BAR_PRICE_AXIS_RIGHT_MIN_PX, clip.right),
      })
    }

    /**
     * Hide unrevealed chart-TF bars on TV while the feed keeps the full series.
     * Never throws — it runs inside the boot paint chain, where an exception would
     * strand the boot promise and trip the Lightweight Charts fallback.
     */
    function syncTvReplayMask(chartBarIdx: number) {
      if (!replayMaskOverlay || !tvChartMode || !state.tvChart) return
      try {
        const idx = Math.max(0, Math.round(chartBarIdx))
        const x = lineXAtBarIndex(idx)
        if (x == null || !Number.isFinite(x)) return
        updateReplayMaskPlotClip()
        replayMaskOverlay.style.setProperty('--sx', `${Math.max(0, x)}px`)
        replayMaskOverlay.hidden = false
        replayMaskOverlay.setAttribute('aria-hidden', 'false')
      } catch {
        hideTvReplayMask()
      }
    }

    /** Re-apply the mask for the current replay cursor (e.g. after resetChartOverlays wipes it). */
    function syncTvReplayMaskForCurrentReplay() {
      if (!tvFullSeriesActive || !state.tvChart || !tvChartMode || selectBarChartActive) return
      const index = replay.getState().index
      const decoupled = decoupledReplayPaint(index)
      const revealLen = decoupled ? decoupled.display.length : index
      const fullLen = decoupled ? (decoupled.all.length ?? chartBars.length) : chartBars.length
      if (revealLen < 1 || revealLen >= fullLen) return
      state.tvChart.setReplayRevealForMask(revealLen)
      syncTvReplayMask(revealLen - 1)
    }

    function applyPlotClipVars(
      target: HTMLElement | null,
      clip: { top: number; bottom: number; left: number; right: number } | null,
    ) {
      if (!target) return
      if (clip) {
        target.style.setProperty('--sb-top', `${clip.top}px`)
        target.style.setProperty('--sb-bottom', `${clip.bottom}px`)
        target.style.setProperty('--sb-left', `${clip.left}px`)
        target.style.setProperty('--sb-right', `${clip.right}px`)
      } else {
        target.style.removeProperty('--sb-top')
        target.style.removeProperty('--sb-bottom')
        target.style.removeProperty('--sb-left')
        target.style.removeProperty('--sb-right')
      }
    }

    /** Keep scissors clear of the icon half-height at the plot edges. */
    const SELECT_BAR_SCISSORS_PAD_PX = 8
    /** Wash starts just below OHLC / above Volume so candle tips in that band stay hidden. */
    const SELECT_BAR_LEGEND_CLEAR_PX = 30
    /**
     * Minimum bottom inset so wash never paints over the time-axis label strip.
     */
    const SELECT_BAR_WASH_BOTTOM_MIN_PX = 72
    /** Keep wash off the right price scale (“clock” axis). */
    const SELECT_BAR_PRICE_AXIS_RIGHT_MIN_PX = 72
    /** Ignore click-to-pick after a drag/pan larger than this. */
    const SELECT_BAR_PAN_SLOP_PX = 8

    function readSelectBarClipInsets(): {
      top: number
      bottom: number
      left: number
      right: number
    } {
      const measured = state.tvChart ? state.tvChart.getPlotClipInsets(chartHost) : null
      if (measured) {
        return {
          top: Math.max(0, measured.top),
          bottom: measured.bottom,
          left: measured.left,
          right: measured.right,
        }
      }
      return { top: 0, bottom: 0, left: 0, right: 56 }
    }

    function setSelectBarOverLegend(_over: boolean) {
      // No longer clamp / hide for a fake “OHLC ceiling” — full-chart travel.
      selectBarOverlay?.classList.remove('rw-select-bar-overlay--over-legend')
    }

    /** Full price pane — scissors track anywhere in the plot. */
    function pointerInSelectBarPlot(clientX: number, clientY: number): boolean {
      const hostRect = chartHost.getBoundingClientRect()
      const clip = readSelectBarClipInsets()
      const left = hostRect.left + clip.left
      const right = hostRect.right - clip.right
      const top = hostRect.top + clip.top
      const bottom = hostRect.bottom - clip.bottom
      return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom
    }

    function updateSelectBarPlotClip() {
      const clip = readSelectBarClipInsets()
      applyPlotClipVars(selectBarOverlay, clip)
      applyPlotClipVars(replayMaskOverlay, clip)
      applyPlotClipVars(selectBarTimeFlyout, clip)
      if (selectBarOverlay) {
        // Wash just below OHLC (above Volume); keep off time axis + price scales.
        const washTop = clip.top + SELECT_BAR_LEGEND_CLEAR_PX
        const washBottom = Math.max(SELECT_BAR_WASH_BOTTOM_MIN_PX, clip.bottom)
        const axisRight = Math.max(SELECT_BAR_PRICE_AXIS_RIGHT_MIN_PX, clip.right)
        selectBarOverlay.style.setProperty('--sb-blur-top', `${washTop}px`)
        selectBarOverlay.style.setProperty('--sb-blur-bottom', `${washBottom}px`)
        selectBarOverlay.style.setProperty('--sb-right', `${axisRight}px`)
        selectBarOverlay.style.setProperty('--sb-left', `${Math.max(0, clip.left)}px`)
        selectBarOverlay.style.setProperty('--sb-hit-top', `${clip.top}px`)
        selectBarOverlay.style.setProperty('--sb-line-top', `${clip.top}px`)
        selectBarOverlay.style.removeProperty('--sb-ohlc-cut-h')
        selectBarOverlay.style.removeProperty('--sb-hit-bottom')
        selectBarOverlay.style.removeProperty('--sb-wash-bottom')
        selectBarOverlay.style.removeProperty('--sb-legend-notch-w')
        selectBarOverlay.style.removeProperty('--sb-legend-notch-h')
      }
    }

    /** Park wash/line off-chart until the pointer places a scissors pick. */
    function parkSelectBarCursorOffChart() {
      if (!selectBarOverlay) return
      updateSelectBarPlotClip()
      const clip = readSelectBarClipInsets()
      const w = selectBarOverlay.clientWidth || 0
      const axisRight = Math.max(SELECT_BAR_PRICE_AXIS_RIGHT_MIN_PX, clip.right)
      const x = Math.max(clip.left, w - axisRight)
      selectBarOverlay.style.setProperty('--sx', `${x}px`)
      selectBarOverlay.style.setProperty('--sy', `${clip.top + SELECT_BAR_SCISSORS_PAD_PX}px`)
      chartCanvas.style.setProperty('--rw-sb-sx', `${x}px`)
    }

    function paintSelectBarCursor(lineX: number, offsetY?: number) {
      if (!selectBarOverlay) return
      updateSelectBarPlotClip()
      const clip = readSelectBarClipInsets()
      const w = selectBarOverlay.clientWidth
      const h = selectBarOverlay.clientHeight
      const axisRight = Math.max(SELECT_BAR_PRICE_AXIS_RIGHT_MIN_PX, clip.right)
      const x = Math.max(clip.left, Math.min(w - axisRight, lineX))
      // Scissors travel the full plot height.
      const yMin = clip.top + SELECT_BAR_SCISSORS_PAD_PX
      const yMax = Math.max(yMin, h - clip.bottom - SELECT_BAR_SCISSORS_PAD_PX)
      const midY = yMin + (yMax - yMin) * 0.42
      const y =
        offsetY != null && Number.isFinite(offsetY)
          ? Math.max(yMin, Math.min(yMax, offsetY))
          : midY
      selectBarOverlay.style.setProperty('--sx', `${x}px`)
      selectBarOverlay.style.setProperty('--sy', `${y}px`)
      setSelectBarOverLegend(false)
      updateSelectBarPastEndCover()

      const canvasRect = chartCanvas.getBoundingClientRect()
      const hostRect = chartHost.getBoundingClientRect()
      chartCanvas.style.setProperty('--rw-sb-sx', `${hostRect.left - canvasRect.left + x}px`)
    }

    function formatSelectBarPickLabel(idx: number): string {
      if (state.tickReplayUnit === 'tick' && state.tvChart && source1mBars.length >= 2) {
        const chartSec = state.tvChart.chartBarTimeSecAtIndex(idx)
        if (chartSec != null) return formatChartPickLabelUtc(chartSec)
        const candle = source1mBars[Math.max(0, Math.min(source1mBars.length - 1, idx))]
        if (candle) return formatChartPickLabelUtc(Number(candle.time))
      }
      if (tickBarSeries && state.tickReplayUnit === 'tick') {
        const ms = tickTimeMsAtBar(tickBarSeries, idx)
        if (ms != null) {
          return formatQuoteTickPickLabelLocal(ms)
        }
      }
      const bar = scissorsVisibleChartBars()[idx] ?? replay.getBars()[idx]
      if (!bar) return ''
      if (state.tvChart) return formatChartPickLabelUtc(scissorsBarOpenSec(bar))
      return formatLocalPickLabel(Number(bar.time))
    }

    /** Reduce scissors jitter — keep prior bar until pointer crosses the midpoint between neighbors. */
    function stabilizeScissorsPickIndex(clientX: number, rawIdx: number, prevIdx: number): number {
      if (rawIdx === prevIdx) return rawIdx
      const hi = Math.max(prevIdx, rawIdx)
      const lo = Math.min(prevIdx, rawIdx)
      if (hi - lo !== 1) return rawIdx

      // Candles are picked by the one under the pointer; only the tick zone needs holding back.
      const tickZone = isTickTvPickZone(rawIdx) || isTickTvPickZone(prevIdx)
      if (!tickZone || !isTickTvReplay()) return rawIdx

      const hostRect = chartHost.getBoundingClientRect()
      const px = clientX - hostRect.left
      const loX = lineXAtBarIndex(lo)
      const hiX = lineXAtBarIndex(hi)
      if (loX == null || hiX == null) return rawIdx
      const mid = (loX + hiX) / 2
      return px < mid ? lo : hi
    }

    function updateSelectBarLabel(clientX: number): number {
      const idx = pickIndexAtClientX(clampClientXToVisibleCandles(clientX))
      pickStableIdx = idx
      lastSnappedSliceIndex = idx
      applySelectBarPickPreview(idx)
      if (selectBarTimeEl) selectBarTimeEl.textContent = formatSelectBarPickLabel(idx)
      updateSelectBarPastEndCover()
      return idx
    }

    function syncSelectBarLineAtIndex(idx: number, offsetY?: number) {
      const lineX = lineXAtBarIndex(idx)
      if (lineX == null) return false
      paintSelectBarCursor(lineX, offsetY)
      return true
    }

    let selectBarSyncRaf = 0
    let pendingSelectBarPointer: { x: number; y: number } | null = null
    let unsubscribeTvTimeScaleChange: (() => void) | null = null

    function scheduleSelectBarSync(clientX: number, clientY: number) {
      pendingSelectBarPointer = { x: clientX, y: clientY }
      if (selectBarSyncRaf) return
      selectBarSyncRaf = requestAnimationFrame(() => {
        selectBarSyncRaf = 0
        const p = pendingSelectBarPointer
        pendingSelectBarPointer = null
        if (p) syncSelectBarFromPointer(p.x, p.y)
      })
    }

    /** Runs `fn` once the chart has its candles back; positions read before that are wrong. */
    function whenScissorsMeasurable(fn: () => void) {
      if (!selectBarChartActive) return
      if (!state.tvChart?.isRefilling()) {
        fn()
        return
      }
      requestAnimationFrame(() => whenScissorsMeasurable(fn))
    }

    function syncSelectBarFromPointer(clientX: number, clientY: number) {
      if (state.tvChart?.isRefilling()) {
        // Remembered, so the line appears under the pointer as soon as the candles are back.
        lastPointerClientX = clientX
        lastPointerClientY = clientY
        return
      }
      if (!pointerInSelectBarPlot(clientX, clientY)) {
        // Leave plot — hide scissors chrome until the pointer returns.
        setSelectBarPointerInChart(false)
        setSelectBarOverLegend(false)
        return
      }
      const hostRect = chartHost.getBoundingClientRect()
      const y = clientY - hostRect.top
      const clampedX = clampClientXToVisibleCandles(clientX)
      lastPointerClientX = clampedX
      lastPointerClientY = clientY
      const idx = pickIndexAtClientX(clampedX)
      const idxChanged = idx !== pickStableIdx
      pickStableIdx = idx
      lastSnappedSliceIndex = idx
      const lineX = lineXAtBarIndex(idx)
      updateSelectBarPastEndCover()
      // Keep TV crosshair suppressed — empty future space must not show a black time badge.
      state.tvChart?.setCrosshairVisible(false)
      if (lineX != null) {
        paintSelectBarCursor(lineX, y)
        setSelectBarPointerInChart(true)
        if (idxChanged) {
          if (selectBarTimeEl) selectBarTimeEl.textContent = formatSelectBarPickLabel(idx)
          applySelectBarPickPreview(idx)
        }
      } else {
        const prevSx = selectBarOverlay?.style.getPropertyValue('--sx')
        const fallbackX = prevSx ? Number.parseFloat(prevSx) : null
        if (fallbackX != null && Number.isFinite(fallbackX)) {
          paintSelectBarCursor(fallbackX, y)
          setSelectBarPointerInChart(true)
          if (idxChanged && selectBarTimeEl) {
            selectBarTimeEl.textContent = formatSelectBarPickLabel(idx)
          }
        }
      }
    }

    const resyncSelectBarOverlay = () => {
      updateSelectBarPlotClip()
      // Only keep chrome if the pointer is still over the plot.
      if (
        lastPointerClientX == null ||
        lastPointerClientY == null ||
        !pointerInSelectBarPlot(lastPointerClientX, lastPointerClientY)
      ) {
        setSelectBarPointerInChart(false)
        return
      }
      const hostRect = chartHost.getBoundingClientRect()
      const y = lastPointerClientY - hostRect.top
      if (syncSelectBarLineAtIndex(pickStableIdx, y)) {
        if (selectBarTimeEl) selectBarTimeEl.textContent = formatSelectBarPickLabel(pickStableIdx)
        setSelectBarPointerInChart(true)
      }
      updateSelectBarPastEndCover()
      state.tvChart?.setCrosshairVisible(false)
    }

    const onSelectBarChartRangeChange = () => {
      if (!selectBarChartActive) return
      // Viewport moved — refresh layout offset / line X only (keep visible bars; avoid re-paint).
      if (scissorsPickCache) {
        const layout = state.tvChart?.getPlotLayout(chartHost)
        let nextOff =
          layout?.plotOffsetX ?? layout?.iframeOffsetX ?? scissorsPickCache.plotOffsetX
        const hostW = Math.max(1, chartHost.clientWidth)
        if (nextOff > hostW * 0.35) nextOff = layout?.iframeOffsetX ?? scissorsPickCache.plotOffsetX
        scissorsPickCache.plotOffsetX = nextOff
        scissorsPickCache.lineXByIdx.clear()
        scissorsPickCache.bounds = null
      } else {
        refreshScissorsPickCache()
      }
      resyncSelectBarOverlay()
    }

    /** Fill the bar-pick chip for as long as the picker is open. */
    function syncReplaySelectSelectedChrome() {
      btnPickBarChart?.setAttribute('aria-pressed', selectBarChartActive ? 'true' : 'false')
    }

    const SB_IFRAME_CURSOR_STYLE_ID = 'rw-sb-cursor-none-style'

    /** Hide OS/TV cursor over the plot only — toolbars / dock / page chrome keep a normal cursor. */
    function setSelectBarScissorsCursor(on: boolean) {
      chartHost.classList.toggle('rw-chart-host--scissors-pick', on)
      chartCursorUi?.refresh()
      try {
        const iframe =
          (chartTv?.querySelector('iframe') as HTMLIFrameElement | null) ??
          (chartHost.querySelector('iframe') as HTMLIFrameElement | null)
        const doc = iframe?.contentDocument
        if (!doc) return
        let style = doc.getElementById(SB_IFRAME_CURSOR_STYLE_ID) as HTMLStyleElement | null
        if (on) {
          if (!style) {
            style = doc.createElement('style')
            style.id = SB_IFRAME_CURSOR_STYLE_ID
            // Canvases = price/time panes only. Do not blanket `*` or body — that hides the
            // cursor on TV drawing tools, top bar, and other chart-page chrome.
            style.textContent = [
              'canvas { cursor: none !important; }',
              '.chart-markup-table { cursor: none !important; }',
            ].join('\n')
            ;(doc.head ?? doc.documentElement).appendChild(style)
          }
        } else {
          style?.remove()
        }
      } catch {
        /* ignore */
      }
    }

    function closeSelectBarChartMode(apply: boolean) {
      if (!selectBarChartActive) return
      const cutIndex =
        apply && state.tvChart && state.tickReplayUnit === 'tick' && source1mBars.length >= 2
          ? tickReplayIndexFromTvCandleIndex(lastSnappedSliceIndex)
          : isDecoupledReplay()
            ? replayCutIndexFromScissorsPick(lastSnappedSliceIndex)
            : lastSnappedSliceIndex + 1
      if (apply && goingBackBlocked(cutIndex)) apply = false
      const savedViewport = apply ? captureLockedChartViewport() : null
      if (apply) {
        // Cover the chart before the faded area goes, so the later candles never flash back.
        const wash = selectBarOverlay?.querySelector<HTMLElement>('[data-rw-select-bar-blur]')
        const frame = chartTv?.querySelector('iframe')
        if (wash && frame && wash.offsetWidth) {
          state.tvChart?.beginCutTransition({
            left: wash.getBoundingClientRect().left - frame.getBoundingClientRect().left,
            color: getComputedStyle(wash).backgroundColor,
          })
        }
      }
      selectBarChartActive = false
      setSelectBarScissorsCursor(false)
      clearScissorsPickCache()
      pickStableIdx = 0
      lastPickPreviewIdx = -1
      lastPointerClientX = null
      lastPointerClientY = null
      pendingSelectBarPointer = null
      if (selectBarSyncRaf) {
        cancelAnimationFrame(selectBarSyncRaf)
        selectBarSyncRaf = 0
      }
      unsubscribeTvTimeScaleChange?.()
      unsubscribeTvTimeScaleChange = null
      unbindSelectBarPointerTracking()
      if (selectBarOverlay) {
        selectBarOverlay.hidden = true
        selectBarOverlay.classList.remove('rw-select-bar-overlay--active')
        selectBarOverlay.classList.remove('rw-select-bar-overlay--pointer-in')
        selectBarOverlay.classList.remove('rw-select-bar-overlay--over-legend')
        selectBarOverlay.setAttribute('aria-hidden', 'true')
        selectBarOverlay.style.removeProperty('--sx')
        selectBarOverlay.style.removeProperty('--sy')
        selectBarOverlay.style.removeProperty('--sb-top')
        selectBarOverlay.style.removeProperty('--sb-bottom')
        selectBarOverlay.style.removeProperty('--sb-right')
        selectBarOverlay.style.removeProperty('--sb-wash-bottom')
        selectBarOverlay.style.removeProperty('--sb-blur-bottom')
        selectBarOverlay.style.removeProperty('--sb-hit-bottom')
        selectBarOverlay.style.removeProperty('--sb-legend-notch-w')
        selectBarOverlay.style.removeProperty('--sb-legend-notch-h')
        selectBarOverlay.style.removeProperty('--sb-past-end-left')
      }
      if (selectBarTimeFlyout) {
        selectBarTimeFlyout.hidden = true
        selectBarTimeFlyout.classList.remove('rw-select-bar-overlay--pointer-in')
        selectBarTimeFlyout.setAttribute('aria-hidden', 'true')
      }
      chartCanvas.style.removeProperty('--rw-sb-sx')
      syncReplaySelectSelectedChrome()
      if (selectBarTimeEl) selectBarTimeEl.textContent = ''
      state.trading?.chart.applyOptions({ crosshair: { mode: CrosshairMode.Normal } })
      if (!apply) {
        state.tvChart?.setViewportFreeze(null)
        state.trading?.clearReplayPickPreview()
        state.tvChart?.clearReplayPickPreview()
      } else {
        state.tvChart?.setViewportFreeze(null)
      }
      state.trading?.setReplayCursorVisible(true)
      state.tvChart?.setReplayCursorVisible(true)
      state.tvChart?.setCrosshairVisible(true)
      syncTickLineOverlayActive()
      if (apply) {
        state.trading?.clearReplayPickPreview()
        state.tvChart?.clearReplayPickPreview()
        const tickTvCut = isTickTvReplay()
        if (tickTvCut) {
          replayViewportLocked = false
          lockedTvViewport = null
          pendingTvViewportRestore = null
          state.tvChart?.setReplayLockedViewport(null)
        } else {
          replayViewportLocked = true
          lockedTvViewport = savedViewport?.tv ?? null
          pendingTvViewportRestore = lockedTvViewport
          userViewportPinned = true
          state.tvChart?.setReplayLockedViewport(lockedTvViewport)
        }
        void (async () => {
          replay.setLoopStartIndex(cutIndex)
          // Cut/seek often rewinds — force one paint so second-step / decoupled chart updates.
          nextReplayTickForce = true
          await seekReplayToIndex(cutIndex, false, {
            fit: false,
            preserveView: !tickTvCut,
          })
          // Minute decoupled: light sync after seek.
          // Sub-minute: seek + force tick already painted — skip a second full paint.
          if (isDecoupledReplay()) {
            const rp = resolveIntervalPick(replayTimeframe)
            if (!rp || !isSubMinuteReplayPick(rp)) {
              syncDecoupledTvFeed(cutIndex, 'prime')
            }
          }
          if (!tickTvCut) {
            if (savedViewport?.lwc) {
              await restoreLockedChartViewport({ tv: null, lwc: savedViewport.lwc })
            }
            // Single restore — a second delayed restore caused an extra blink.
            if (lockedTvViewport && state.tvChart) {
              await state.tvChart.restoreVisibleRange(lockedTvViewport)
            }
          }
        })().finally(() => state.tvChart?.endCutTransition())
      } else {
        const slice = replay.slice()
        onReplayTick(slice, replay.getState().index)
      }
      chartCursorUi?.refresh()
      resetLegendHover()
    }

    function openSelectBarChartMode() {
      if (!selectBarOverlay || !selectBarTimeEl) return
      if (!state.trading && !state.tvChart) return
      const allBars = replay.getBars()
      if (allBars.length === 0) return
      closeReplayHub()
      replay.pause()
      syncPlayBtnPaused()
      primeTvFeedForScissorsPick()
      selectBarChartActive = true
      setSelectBarScissorsCursor(true)
      selectBarOverlay.hidden = false
      selectBarOverlay.classList.add('rw-select-bar-overlay--active')
      selectBarOverlay.setAttribute('aria-hidden', 'false')
      if (selectBarTimeFlyout) {
        selectBarTimeFlyout.hidden = false
        selectBarTimeFlyout.setAttribute('aria-hidden', 'false')
      }
      syncReplaySelectSelectedChrome()
      state.trading?.chart.applyOptions({ crosshair: { mode: CrosshairMode.Hidden } })
      state.trading?.clearReplayPickPreview()
      state.tvChart?.clearReplayPickPreview()
      state.trading?.setReplayCursorVisible(false)
      state.tvChart?.setReplayCursorVisible(false)
      state.tvChart?.setCrosshairVisible(false)
      syncTickLineOverlayActive()
      refreshScissorsPickCache()
      pickStableIdx = 0
      lastSnappedSliceIndex = 0
      lastPickPreviewIdx = -1
      lastPointerClientX = null
      lastPointerClientY = null
      setSelectBarPointerInChart(false)
      parkSelectBarCursorOffChart()
      updateSelectBarPastEndCover()
      // Allow chart pan/zoom while scissors are active — do not freeze the viewport.
      state.tvChart?.setViewportFreeze(null)
      unsubscribeTvTimeScaleChange?.()
      unsubscribeTvTimeScaleChange =
        state.tvChart?.subscribeTimeScaleChange(onSelectBarChartRangeChange) ?? null
      bindSelectBarPointerTracking()
      // Do not park the line on the rightmost / replay-cursor bar — wait for pointer over the plot.
      if (selectBarTimeEl) selectBarTimeEl.textContent = ''
      // After force paint, TV coordinates settle a frame later — rebind + verify splits.
      if (state.tvChart) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => whenScissorsMeasurable(() => {
            bindSelectBarPointerTracking()
            setSelectBarScissorsCursor(true)
            refreshScissorsPickCache()
            // If the scale still collapsed to one X, force one more full paint and retry.
            if (!scissorsPlotSplitsReady()) {
              if (isDecoupledReplay()) {
                const view = state.tvChart?.captureLockedViewport()
                syncDecoupledTvFeed(replay.getState().index, 'paint', view, { forceFull: true })
              }
              state.tvChart?.flushPendingRefresh()
              clearScissorsPickCache()
              refreshScissorsPickCache()
            }
            // If the pointer is already over the plot, activate scissors at the cursor.
            if (
              lastPointerClientX != null &&
              lastPointerClientY != null &&
              pointerInSelectBarPlot(lastPointerClientX, lastPointerClientY)
            ) {
              syncSelectBarFromPointer(lastPointerClientX, lastPointerClientY)
            } else {
              setSelectBarPointerInChart(false)
            }
          }))
        })
      }
      chartCursorUi?.refresh()
      legendHoverActive = false
    }

    function toggleSelectBarChartMode() {
      if (selectBarChartActive) closeSelectBarChartMode(false)
      else openSelectBarChartMode()
    }

    state.exitSelectBarChartMode = () => closeSelectBarChartMode(false)

    /** Same-origin TV iframe doc (events inside the iframe never bubble to the parent). */
    function selectBarTvIframeDoc(): Document | null {
      try {
        const iframe =
          (chartTv?.querySelector('iframe') as HTMLIFrameElement | null) ??
          (chartHost.querySelector('iframe') as HTMLIFrameElement | null)
        return iframe?.contentDocument ?? null
      } catch {
        return null
      }
    }

    let selectBarPointerCleanups: Array<() => void> = []
    let selectBarGestureStart: { x: number; y: number } | null = null
    let selectBarGestureMoved = false

    function unbindSelectBarPointerTracking() {
      for (const off of selectBarPointerCleanups) off()
      selectBarPointerCleanups = []
      selectBarGestureStart = null
      selectBarGestureMoved = false
    }

    /**
     * Track scissors + click-to-pick without covering the chart.
     * Hit layer stays pointer-events:none so drag-pan reaches TV / LWC.
     */
    function bindSelectBarPointerTracking() {
      unbindSelectBarPointerTracking()

      const onDown = (e: PointerEvent) => {
        if (!selectBarChartActive) return
        selectBarGestureStart = { x: e.clientX, y: e.clientY }
        selectBarGestureMoved = false
      }
      const onMove = (e: PointerEvent) => {
        if (!selectBarChartActive) return
        if (selectBarGestureStart) {
          const dx = e.clientX - selectBarGestureStart.x
          const dy = e.clientY - selectBarGestureStart.y
          if (dx * dx + dy * dy > SELECT_BAR_PAN_SLOP_PX * SELECT_BAR_PAN_SLOP_PX) {
            selectBarGestureMoved = true
          }
        }
        scheduleSelectBarSync(e.clientX, e.clientY)
      }
      const onUp = () => {
        // Keep gestureMoved until click handler runs (same tick / next).
        window.setTimeout(() => {
          selectBarGestureStart = null
        }, 0)
      }
      const onPickClick = (e: MouseEvent) => {
        if (!selectBarChartActive) return
        // The dock floats over the plot, so its own chrome sits inside the region the rect test
        // below accepts. This handler runs in capture and stops the click, so without an opt-out
        // no dock button can be reached while the picker is open — pressing the shortcut chip a
        // second time would commit a bar under it instead of closing the picker.
        if (e.target instanceof Node && replayDock?.contains(e.target)) return
        // Pan/drag must not commit a bar pick or tear down the scissors bar.
        if (selectBarGestureMoved) {
          selectBarGestureMoved = false
          return
        }
        if (!pointerInSelectBarPlot(e.clientX, e.clientY)) return
        e.preventDefault()
        e.stopPropagation()
        const { clientX, clientY } = e
        whenScissorsMeasurable(() => {
          const hostRect = chartHost.getBoundingClientRect()
          updateSelectBarLabel(clientX)
          syncSelectBarLineAtIndex(pickStableIdx, clientY - hostRect.top)
          closeSelectBarChartMode(true)
        })
      }

      const targets: EventTarget[] = [window, chartHost]
      const iframeDoc = selectBarTvIframeDoc()
      if (iframeDoc) targets.push(iframeDoc)

      for (const target of targets) {
        target.addEventListener('pointerdown', onDown as EventListener, true)
        target.addEventListener('pointermove', onMove as EventListener, true)
        target.addEventListener('pointerup', onUp as EventListener, true)
        target.addEventListener('click', onPickClick as EventListener, true)
        selectBarPointerCleanups.push(() => {
          target.removeEventListener('pointerdown', onDown as EventListener, true)
          target.removeEventListener('pointermove', onMove as EventListener, true)
          target.removeEventListener('pointerup', onUp as EventListener, true)
          target.removeEventListener('click', onPickClick as EventListener, true)
        })
      }
    }

    state.openReplayBarPick = openSelectBarChartMode

    if (trading) {
    trading.chart.timeScale().subscribeVisibleLogicalRangeChange(onSelectBarChartRangeChange)
    trading.chart.timeScale().subscribeVisibleTimeRangeChange(onSelectBarChartRangeChange)
    }

    const onPickBarBtnClick = (e: MouseEvent) => {
      e.stopPropagation()
      toggleSelectBarChartMode()
    }
    btnPickBarChart?.addEventListener('click', onPickBarBtnClick)
    cleanupFns.push(() => {
      closeSelectBarChartMode(false)
      if (trading) {
        trading.chart.timeScale().unsubscribeVisibleLogicalRangeChange(onSelectBarChartRangeChange)
        trading.chart.timeScale().unsubscribeVisibleTimeRangeChange(onSelectBarChartRangeChange)
      }
      unbindSelectBarPointerTracking()
      btnPickBarChart?.removeEventListener('click', onPickBarBtnClick)
      state.exitSelectBarChartMode = null
    })

    const CAL_MONTH_NAMES = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ] as const

    function localDaysInMonth(y: number, m0: number): number {
      return new Date(y, m0 + 1, 0).getDate()
    }

    function localMondayWeekIndex(y: number, m0: number): number {
      return (new Date(y, m0, 1).getDay() + 6) % 7
    }

    let calViewY = 2024
    let calViewM = 0

    function parseYmd(s: string): { y: number; m0: number; d: number } | null {
      const p = s.split('-').map(Number)
      if (p.length !== 3 || p.some((n) => !Number.isFinite(n))) return null
      return { y: p[0]!, m0: p[1]! - 1, d: p[2]! }
    }

    function clampCalViewToData() {
      const full = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      const t0 = canLoadMoreBars('before') ? full.startSec! : chartBars[0]!.time
      const t1 = canLoadMoreBars('after') ? full.endSec! : chartBars[chartBars.length - 1]!.time
      const minD = new Date(Number(t0) * 1000)
      const maxD = new Date(Number(t1) * 1000)
      const minYm = minD.getFullYear() * 12 + minD.getMonth()
      const maxYm = maxD.getFullYear() * 12 + maxD.getMonth()
      const curYm = calViewY * 12 + calViewM
      if (curYm < minYm) {
        calViewY = minD.getFullYear()
        calViewM = minD.getMonth()
      } else if (curYm > maxYm) {
        calViewY = maxD.getFullYear()
        calViewM = maxD.getMonth()
      }
    }

    function renderCalendar() {
      if (!calGrid || !calTitle) return
      clampCalViewToData()
      calTitle.textContent = `${CAL_MONTH_NAMES[calViewM]} ${calViewY}`
      const first = localMondayWeekIndex(calViewY, calViewM)
      const dim = localDaysInMonth(calViewY, calViewM)
      const sel = dateDialogInput?.value ? parseYmd(dateDialogInput.value) : null
      const cells: (number | null)[] = []
      for (let i = 0; i < first; i++) cells.push(null)
      for (let d = 1; d <= dim; d++) cells.push(d)
      while (cells.length < 42) cells.push(null)
      const parts: string[] = ['<div class="rw-replay-cal__grid-inner">']
      for (let i = 0; i < cells.length; i++) {
        const c = cells[i]!
        if (c == null) {
          parts.push('<span class="rw-replay-cal__cell rw-replay-cal__cell--pad" aria-hidden="true"></span>')
        } else {
          const isSel = sel && sel.y === calViewY && sel.m0 === calViewM && sel.d === c
          parts.push(
            `<button type="button" class="rw-replay-cal__cell${isSel ? ' rw-replay-cal__cell--sel' : ''}" data-cal-day="${c}">${c}</button>`,
          )
        }
      }
      parts.push('</div>')
      calGrid.innerHTML = parts.join('')
    }

    function syncCalViewFromDateInput() {
      const v = dateDialogInput?.value
      if (!v) return
      const p = parseYmd(v)
      if (!p) return
      calViewY = p.y
      calViewM = p.m0
      clampCalViewToData()
      renderCalendar()
    }

    const onCalGridClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest('[data-cal-day]') as HTMLElement | null
      if (!el || !dateDialogInput) return
      const day = Number(el.dataset.calDay)
      if (!Number.isFinite(day)) return
      const m1 = calViewM + 1
      dateDialogInput.value = `${calViewY}-${String(m1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      renderCalendar()
    }

    const onDateOk = async () => {
      const v = dateDialogInput?.value
      if (!v || !dateDialog) return
      const p = parseYmd(v)
      if (!p) return
      const tt = dateTimeInput?.value || '00:00'
      const thm = tt.split(':').map((x) => Number(x))
      const hh = Number.isFinite(thm[0]) ? thm[0]! : 0
      const mm = Number.isFinite(thm[1]) ? thm[1]! : 0
      dateDialog.close()
      await ensureBarsCover(localDatetimeToSec(p.y, p.m0, p.d, hh, mm))
      if (state.disposed) return
      const pickIndex = resolveReplayPickIndex(p.y, p.m0, p.d, hh, mm)
      await seekReplayToIndex(pickIndex, 'Jumping to selected date…')
    }
    const onDateCancel = () => dateDialog?.close()
    const onDatePanelClose = () => dateDialog?.close()

    const onCalPrev = () => {
      calViewM -= 1
      if (calViewM < 0) {
        calViewM = 11
        calViewY -= 1
      }
      clampCalViewToData()
      renderCalendar()
    }

    const onCalNext = () => {
      calViewM += 1
      if (calViewM > 11) {
        calViewM = 0
        calViewY += 1
      }
      clampCalViewToData()
      renderCalendar()
    }

    const onDateFirstPanel = async () => {
      dateDialog?.close()
      const { startSec } = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      if (startSec != null) await ensureBarsCover(startSec)
      if (state.disposed) return
      await seekReplayToIndex(replay.getState().loopStartIndex, 'Jumping to first bar…')
    }

    btnDatePanelClose?.addEventListener('click', onDatePanelClose)
    btnCalPrev?.addEventListener('click', onCalPrev)
    btnCalNext?.addEventListener('click', onCalNext)
    calGrid?.addEventListener('click', onCalGridClick)
    dateDialogInput?.addEventListener('change', syncCalViewFromDateInput)
    dateDialogInput?.addEventListener('input', syncCalViewFromDateInput)
    btnDateFirstPanel?.addEventListener('click', onDateFirstPanel)
    btnDateDialogOk?.addEventListener('click', onDateOk)
    btnDateDialogCancel?.addEventListener('click', onDateCancel)
    cleanupFns.push(() => btnDatePanelClose?.removeEventListener('click', onDatePanelClose))
    cleanupFns.push(() => btnCalPrev?.removeEventListener('click', onCalPrev))
    cleanupFns.push(() => btnCalNext?.removeEventListener('click', onCalNext))
    cleanupFns.push(() => calGrid?.removeEventListener('click', onCalGridClick))
    cleanupFns.push(() => dateDialogInput?.removeEventListener('change', syncCalViewFromDateInput))
    cleanupFns.push(() => dateDialogInput?.removeEventListener('input', syncCalViewFromDateInput))
    cleanupFns.push(() => btnDateFirstPanel?.removeEventListener('click', onDateFirstPanel))
    cleanupFns.push(() => btnDateDialogOk?.removeEventListener('click', onDateOk))
    cleanupFns.push(() => btnDateDialogCancel?.removeEventListener('click', onDateCancel))

    replayGoToSettings = createReplayGoToSettingsDialog({
      onSaved: () => replayGoToMenu?.refreshHints(),
    })
    cleanupFns.push(() => {
      replayGoToSettings?.dispose()
      replayGoToSettings = null
    })

    function toggleReplayGoToMenu(anchor = state.tvChart?.getHeaderButton('goto') ?? btnHeaderGoTo) {
      if (!anchor) return
      if (!replayGoToMenu || replayGoToMenuAnchor !== anchor) {
        replayGoToMenu?.dispose()
        replayGoToMenuAnchor = anchor
        replayGoToMenu = createReplayGoToMenu({
          anchor,
          onSelect: (target) => {
            if (target === 'custom') {
              replayGoToSettings?.open()
              return
            }
            void seekGoTo(target)
          },
          hintFor: goToSessionOffsetHint,
        })
      }
      replayGoToMenu.toggle()
    }

    const onHeaderGoTo = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      toggleReplayGoToMenu(btnHeaderGoTo)
    }
    btnHeaderGoTo?.addEventListener('click', onHeaderGoTo)
    cleanupFns.push(() => btnHeaderGoTo?.removeEventListener('click', onHeaderGoTo))
    cleanupFns.push(() => {
      replayGoToMenu?.dispose()
      replayGoToMenu = null
      replayGoToMenuAnchor = null
    })

    /* ---- Chart layouts ---------------------------------------------------- */

    /**
     * Bar spacing is pinned to whatever the chart was showing at its previous width, so a pane
     * that just got narrower ends up displaying a handful of bars. Drop the pin and let the
     * chart re-fit; the trader can pan and zoom again from there.
     */
    function releaseChartViewportForSplitResize() {
      replayViewportLocked = false
      lockedTvViewport = null
      pendingTvViewportRestore = null
      userViewportPinned = false
      state.tvChart?.setReplayLockedViewport(null)
      state.tvChart?.setViewportFreeze(null)
      const bars = state.tvChart?.getRevealedBars() ?? []
      if (bars.length) state.tvChart?.refitViewport(bars, bars.length)
    }

    /**
     * Created on first use, because a single-chart session never needs it. Pane 0 is the
     * existing, fully-wired chart — replay, trades and overlays all stay on it — and the
     * extra panes are analysis-only views fed the same revealed bars.
     */
    /** The pane the shared multi-chart header drives; the primary whenever there is no split. */
    function activeChartHandle(): TradingViewChartHandle | null {
      return chartSplitGrid?.getActiveHandle() ?? state.tvChart
    }

    /**
     * Only exists while a split is showing. Each pane is its own TradingView iframe, so a
     * pane's native header can never span the others — the panes run chrome-less instead and
     * this one row drives whichever of them was last clicked.
     */
    function setChartSplitChrome(on: boolean) {
      if (on === !!chartSplitChrome) return
      if (!on) {
        chartSplitChrome?.dispose()
        chartSplitChrome = null
        chartSplitChartTypeMenu?.dispose()
        chartSplitChartTypeMenu = null
        chartSplitSnapshotMenu?.dispose()
        chartSplitSnapshotMenu = null
        return
      }
      chartSplitChrome = createChartSplitChrome({
        container: chartHost,
        getActive: () => activeChartHandle(),
        getTheme: () => (uiChartTheme === 'dark' ? 'dark' : 'light'),
        getLayoutChipHtml: () => chartLayoutChipHtml(),
        getSessionsHtml: () => sessionHeaderStripHtml(sessionReferenceSec(), sessionFlagsExpanded),
        onChipClick: (event) => onChartLayoutChipClick(event),
        onSessionsClick: () => toggleSessionFlags(),
        onNewLayout: () => void createNewChartLayout(),
        onChartType: (anchor) => openChartSplitChartTypeMenu(anchor),
        onGoTo: (anchor) => toggleReplayGoToMenu(anchor),
        onThemeToggle: () => applyChartPaletteToggle(),
        onSnapshot: (anchor) => openChartSplitSnapshotMenu(anchor),
        onFullscreen: () => toggleChartFullscreen(),
        onGoToDate: (anchor) => toggleReplayGoToMenu(anchor),
        onRangePick: (spanSec) => applyChartSplitRange(spanSec),
      })
    }

    function openChartSplitChartTypeMenu(anchor: HTMLElement) {
      if (!chartSplitChartTypeMenu) {
        chartSplitChartTypeMenu = createChartTypeMenu({
          anchor,
          getSelected: () =>
            visualKindForTvSeriesType(activeChartHandle()?.getChartType() ?? 1),
          onSelect: (kind) => {
            activeChartHandle()?.setChartType(tvSeriesTypeForVisualKind(kind))
            chartSplitChartTypeMenu?.syncActive()
          },
        })
      }
      chartSplitChartTypeMenu.toggle()
    }

    function openChartSplitSnapshotMenu(anchor: HTMLElement) {
      if (!chartSplitSnapshotMenu) {
        chartSplitSnapshotMenu = createChartSnapshotMenu({
          anchor,
          onAction: (action) => void runSnapshotAction(action),
        })
      }
      chartSplitSnapshotMenu.toggle()
    }

    /** Zooms the active pane to the last `spanSec` of the bars it is holding. */
    function applyChartSplitRange(spanSec: number) {
      const handle = activeChartHandle()
      const bars = handle?.getRevealedBars() ?? []
      const last = bars[bars.length - 1]
      if (!handle || !last) return
      void handle.restoreVisibleRange({ from: last.time - spanSec, to: last.time })
    }

    function ensureChartSplitGrid(): ChartSplitGridApi | null {
      if (chartSplitGrid || !tvChartMode) return chartSplitGrid
      const range = sessionDateRangeSec(activeSession.startDate, activeSession.endDate)
      chartSplitGrid = createChartSplitGrid({
        container: chartHost,
        primaryEl: chartTv,
        getPrimaryHandle: () => state.tvChart,
        getSymbol: () => formatDisplaySymbol(currentChartSymbol),
        getTheme: () => (uiChartTheme === 'dark' ? 'dark' : 'light'),
        getDataSource: () => series?.dataSource,
        getSessionRange: () => ({ startSec: range.startSec, endSec: range.endSec }),
        onMultiChange: (multi) => setChartSplitChrome(multi),
        getChromeInsets: () => chartSplitChrome?.getInsets() ?? { top: 0, bottom: 0 },
        onActiveChange: () => chartSplitChrome?.sync(),
        onLayoutApplied: () => {
          state.tvChart?.resize()
          releaseChartViewportForSplitResize()
          chartSplitChrome?.sync()
        },
      })
      chartSplitGrid.setSync(activeChartSync)
      feedChartSplitGrid()
      return chartSplitGrid
    }

    /**
     * Sourced from the main chart rather than `replay.slice()`. The slice runs from the first
     * lead-in bar, which is earlier than the main chart's own series starts, so feeding it
     * straight through put bars on the panes that the trader could not see on the main chart.
     */
    function feedChartSplitGrid() {
      if (!chartSplitGrid) return
      const revealed = state.tvChart?.getRevealedBars() ?? []
      if (!revealed.length) return
      chartSplitGrid.setBars(revealed, tvBarPeriodSecForPill(chartTimeframe))
    }

    /** Only spins the grid up when the layout actually asks for more than one chart. */
    function applyRestoredChartSplit() {
      if (activeChartSplit === DEFAULT_SPLIT_LAYOUT && !chartSplitGrid) return
      const grid = ensureChartSplitGrid()
      grid?.setSync(activeChartSync)
      grid?.setLayout(activeChartSplit)
    }

    cleanupFns.push(() => {
      chartSplitGrid?.dispose()
      chartSplitGrid = null
      setChartSplitChrome(false)
    })

    /**
     * The chip is three separate hit targets sharing one header slot: the square opens Layout
     * setup, the name only reports save state, and the chevron opens the layout menu. Each
     * carries its own `apply-common-tooltip` so TradingView renders the tooltips natively.
     */
    function chartLayoutChipHtml(): string {
      const name = activeLayout?.name ?? 'Unnamed'
      const saveTip = chartLayoutDirty ? 'Unsaved changes' : 'All changes saved'
      const splitIco = splitLayoutIconSvg(activeChartSplit)
      return `<span class="rw-tv-layout-chip">
        <span class="rw-tv-layout-chip__ico apply-common-tooltip" data-rw-chip="setup" title="Layout setup">${splitIco}</span>
        <span class="rw-tv-layout-chip__name apply-common-tooltip" data-rw-chip="name" title="${escapeLoadingHtml(saveTip)}">${escapeLoadingHtml(name)}</span>
        ${chartLayoutDirty ? '<span class="rw-tv-layout-chip__dirty" aria-hidden="true"></span>' : ''}
        <span class="rw-tv-layout-chip__chev apply-common-tooltip" data-rw-chip="manage" title="Manage layouts">${icons.chevronDown}</span>
      </span>`
    }

    /**
     * TradingView's button box is larger than the chip it holds — 6px at each end and a 3px band
     * above and below the 22px row — so a click can land in that padding and sit inside none of
     * the three targets. Those pixels used to fall through to the last branch below, which is why
     * clicking a couple of pixels under the square opened the layout list instead of Layout
     * setup. The targets are a single left-to-right row, so horizontal position alone identifies
     * the one that was aimed at; nearest wins, which also covers the strips past either end.
     */
    function chartLayoutChipPartAt(
      target: HTMLElement | null,
      clientX: number,
    ): string | undefined {
      const chip =
        target?.closest<HTMLElement>('.rw-tv-layout-chip') ??
        target?.querySelector<HTMLElement>('.rw-tv-layout-chip') ??
        null
      if (!chip) return undefined
      let nearest: HTMLElement | null = null
      let nearestGap = Number.POSITIVE_INFINITY
      for (const part of chip.querySelectorAll<HTMLElement>('[data-rw-chip]')) {
        const r = part.getBoundingClientRect()
        const gap = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0
        if (gap < nearestGap) {
          nearestGap = gap
          nearest = part
        }
      }
      return nearest?.dataset.rwChip
    }

    /** Routes a click on the chip to whichever of its three targets was hit. */
    function onChartLayoutChipClick(event?: Event) {
      const target = event?.target as HTMLElement | null
      // The chip also lives inside the chart iframe, and an event from there carries that
      // realm's constructor — `instanceof MouseEvent` is false for it here — so the coordinate
      // is read by shape. Both the rects above and this are relative to the same viewport.
      const clientX = (event as MouseEvent | undefined)?.clientX
      const part =
        target?.closest<HTMLElement>('[data-rw-chip]')?.dataset.rwChip ??
        (typeof clientX === 'number' ? chartLayoutChipPartAt(target, clientX) : undefined)
      if (part === 'setup') {
        toggleChartLayoutSetupMenu()
        return
      }
      if (part === 'name') {
        // Nothing to open — the name is a status readout, so nudge a save instead.
        if (chartLayoutDirty) void saveActiveChartLayout()
        return
      }
      toggleChartLayoutMenu()
    }

    function syncChartLayoutChip() {
      const name = activeLayout?.name ?? 'Unnamed'
      state.tvChart?.setHeaderButtonIcon('layout', chartLayoutChipHtml())
      chartSplitChrome?.sync()
      if (btnLayoutName) {
        btnLayoutName.innerHTML = `${escapeLoadingHtml(name)} ${icons.chevronDown}`
        btnLayoutName.title = name
      }
      chartLayoutMenu?.setCanSave(chartLayoutDirty)
    }

    function markChartLayoutDirty() {
      if (chartLayoutDirty) return
      chartLayoutDirty = true
      syncChartLayoutChip()
    }

    /** Symbol/interval shown under the name in the Layouts list. */
    function chartLayoutContext() {
      return { symbol: formatDisplaySymbol(currentChartSymbol), interval: chartTimeframe }
    }

    async function saveActiveChartLayout() {
      const ctx = chartLayoutContext()
      const base = activeLayout ?? draftChartLayout(ctx.symbol, ctx.interval)
      const snapshot = (await state.tvChart?.saveChartState()) ?? null
      activeLayout = putChartLayout({
        ...base,
        ...ctx,
        // A layout can be saved before the widget is ready; keep the last good payload.
        state: snapshot ?? base.state,
        split: activeChartSplit,
        sync: { ...activeChartSync },
      })
      setActiveChartLayoutId(activeLayout.id)
      chartLayoutDirty = false
      syncChartLayoutChip()
    }

    async function createNewChartLayout() {
      state.tvChart?.clearChartState()
      const ctx = chartLayoutContext()
      activeLayout = draftChartLayout(ctx.symbol, ctx.interval)
      activeChartSplit = allowedChartSplit(activeLayout.split)
      activeChartSync = { ...activeLayout.sync }
      setActiveChartLayoutId(activeLayout.id)
      applyRestoredChartSplit()
      chartLayoutDirty = false
      syncChartLayoutChip()
      // Persisted straight away so it is present in the Layouts list, like the chip implies.
      await saveActiveChartLayout()
    }

    async function openChartLayoutById(id: string) {
      const record = getChartLayout(id)
      if (!record) return
      activeLayout = record
      activeChartSplit = allowedChartSplit(record.split)
      activeChartSync = { ...record.sync }
      setActiveChartLayoutId(record.id)
      applyRestoredChartSplit()
      chartLayoutDirty = false
      syncChartLayoutChip()
      if (!record.state) return
      const loaded = (await state.tvChart?.loadChartState(record.state)) ?? false
      if (!loaded || state.disposed) return
      // `load()` usually fires TradingView's own symbol/interval callbacks, which drive the
      // normal app switch. Reconcile anyway in case the payload matched what TV already had.
      if (record.symbol && record.symbol !== formatDisplaySymbol(currentChartSymbol)) {
        applySymbolPick(record.symbol)
      }
      if (record.interval && record.interval !== chartTimeframe) {
        const pick = resolveIntervalPick(record.interval)
        if (pick) void applyIntervalPick(pick)
      }
    }

    async function renameActiveChartLayout() {
      if (!activeLayout) return
      const next = await chartLayoutNameDialog?.prompt({
        title: 'Rename layout',
        confirmLabel: 'Rename',
        value: activeLayout.name,
      })
      if (!next || !activeLayout) return
      activeLayout = putChartLayout({ ...activeLayout, name: next })
      syncChartLayoutChip()
    }

    async function copyActiveChartLayout() {
      const source = activeLayout
      if (!source) return
      const suggested = copyChartLayoutName(
        source.name,
        listChartLayouts().map((r) => r.name),
      )
      const next = await chartLayoutNameDialog?.prompt({
        title: 'Make a copy',
        confirmLabel: 'Save',
        value: suggested,
      })
      if (!next) return
      const snapshot = (await state.tvChart?.saveChartState()) ?? source.state
      const ctx = chartLayoutContext()
      activeLayout = putChartLayout({ ...draftChartLayout(ctx.symbol, ctx.interval, next), state: snapshot })
      setActiveChartLayoutId(activeLayout.id)
      chartLayoutDirty = false
      syncChartLayoutChip()
    }

    function openChartLayoutsModal() {
      if (!chartLayoutsModal) {
        chartLayoutsModal = createChartLayoutsModal({
          getLayouts: () => listChartLayouts(),
          getActiveId: () => activeLayout?.id ?? null,
          onPick: (id) => void openChartLayoutById(id),
          onDelete: (id) => {
            removeChartLayout(id)
            if (activeLayout?.id !== id) return
            activeLayout = listChartLayouts()[0] ?? null
            setActiveChartLayoutId(activeLayout?.id ?? null)
            syncChartLayoutChip()
          },
        })
      }
      chartLayoutsModal.open()
    }

    function onChartLayoutMenuAction(action: 'save' | 'copy' | 'rename' | 'open') {
      if (action === 'save') void saveActiveChartLayout()
      else if (action === 'rename') void renameActiveChartLayout()
      else if (action === 'copy') void copyActiveChartLayout()
      else openChartLayoutsModal()
    }

    function toggleChartLayoutMenu(anchor = state.tvChart?.getHeaderButton('layout') ?? btnLayoutName) {
      if (!anchor) return
      if (!chartLayoutMenu || chartLayoutMenuAnchor !== anchor) {
        chartLayoutMenu?.dispose()
        chartLayoutMenuAnchor = anchor
        chartLayoutMenu = createChartLayoutMenu({
          anchor,
          onAction: onChartLayoutMenuAction,
          onOpenChange: (open) => anchor.setAttribute('aria-expanded', open ? 'true' : 'false'),
        })
      }
      chartLayoutMenu.setCanSave(chartLayoutDirty)
      chartLayoutMenu.toggle()
    }

    function applyChartSplit(split: string) {
      if (split === activeChartSplit) return
      activeChartSplit = split
      ensureChartSplitGrid()?.setLayout(split)
      markChartLayoutDirty()
      syncChartLayoutChip()
    }

    function applyChartSync(key: keyof ChartLayoutSync, on: boolean) {
      if (activeChartSync[key] === on) return
      activeChartSync = { ...activeChartSync, [key]: on }
      chartSplitGrid?.setSync(activeChartSync)
      markChartLayoutDirty()
    }

    function toggleChartLayoutSetupMenu() {
      const anchor = state.tvChart?.getHeaderButton('layout') ?? btnLayoutName
      if (!anchor) return
      chartLayoutMenu?.close()
      if (!chartLayoutSetupMenu || chartLayoutSetupAnchor !== anchor) {
        chartLayoutSetupMenu?.dispose()
        chartLayoutSetupAnchor = anchor
        chartLayoutSetupMenu = createChartLayoutSetupMenu({
          anchor,
          getSplit: () => activeChartSplit,
          getSync: () => activeChartSync,
          maxCharts: MAX_CHART_LANES,
          onPickSplit: applyChartSplit,
          onToggleSync: applyChartSync,
          onLocked: () => showReplayToast('Split-screen layouts are not available yet'),
        })
      }
      chartLayoutSetupMenu.toggle()
    }

    chartLayoutNameDialog = createChartLayoutNameDialog()
    cleanupFns.push(() => {
      chartLayoutNameDialog?.dispose()
      chartLayoutNameDialog = null
      chartLayoutsModal?.dispose()
      chartLayoutsModal = null
      chartLayoutMenu?.dispose()
      chartLayoutMenu = null
      chartLayoutMenuAnchor = null
    })

    const onNewLayoutClick = (e: MouseEvent) => {
      e.preventDefault()
      void createNewChartLayout()
    }
    const onLayoutNameClick = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      toggleChartLayoutMenu(btnLayoutName ?? undefined)
    }
    btnNewLayout?.addEventListener('click', onNewLayoutClick)
    btnLayoutName?.addEventListener('click', onLayoutNameClick)
    cleanupFns.push(() => {
      btnNewLayout?.removeEventListener('click', onNewLayoutClick)
      btnLayoutName?.removeEventListener('click', onLayoutNameClick)
    })

    /** Ctrl+S saves, Dot opens the picker — the shortcuts printed in the layout menu. */
    const onChartLayoutKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const typing =
        !!target?.closest('input, textarea, select, [contenteditable="true"]') ||
        !!target?.isContentEditable
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault()
        void saveActiveChartLayout()
        return
      }
      if (e.key === '.' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        openChartLayoutsModal()
      }
    }
    document.addEventListener('keydown', onChartLayoutKey)
    cleanupFns.push(() => document.removeEventListener('keydown', onChartLayoutKey))

    /**
     * Wired once TradingView is ready: its "user changed the chart" signal marks the layout
     * unsaved and autosaves it shortly after, so drawings survive a reload without a manual
     * Save. The shortcuts need a second binding because key events raised inside the
     * widget's iframe never reach the parent document.
     */
    function bindChartLayoutSignals() {
      let autosaveTimer: ReturnType<typeof setTimeout> | null = null
      const flushAutosave = () => {
        if (autosaveTimer) {
          clearTimeout(autosaveTimer)
          autosaveTimer = null
        }
        if (chartLayoutDirty) void saveActiveChartLayout()
      }
      const stopDirty = state.tvChart?.onChartStateChanged(() => {
        markChartLayoutDirty()
        if (autosaveTimer) clearTimeout(autosaveTimer)
        autosaveTimer = setTimeout(flushAutosave, CHART_LAYOUT_AUTOSAVE_MS)
      })
      if (stopDirty) cleanupFns.push(stopDirty)
      const onHidden = () => {
        if (document.visibilityState === 'hidden') flushAutosave()
      }
      window.addEventListener('pagehide', flushAutosave)
      document.addEventListener('visibilitychange', onHidden)
      cleanupFns.push(() => {
        window.removeEventListener('pagehide', flushAutosave)
        document.removeEventListener('visibilitychange', onHidden)
        flushAutosave()
      })

      const frameDoc = state.tvChart?.getHeaderButton('layout')?.ownerDocument
      if (frameDoc && frameDoc !== document) {
        frameDoc.addEventListener('keydown', onChartLayoutKey)
        cleanupFns.push(() => frameDoc.removeEventListener('keydown', onChartLayoutKey))
      }
      syncChartLayoutChip()
      applyRestoredChartSplit()
    }

    function goToCursorSec(): number | null {
      const bars = replay.getBars()
      if (!bars.length) return null
      const slice = replay.slice()
      const cursorBar = slice[slice.length - 1]
      const sec = cursorBar ? Number(cursorBar.time) : Number(bars[0]!.time)
      return Number.isFinite(sec) ? sec : null
    }

    async function seekGoTo(target: ReplayGoToTarget) {
      const cursorSec = goToCursorSec()
      if (cursorSec == null) return
      replay.pause()
      syncPlayBtnPaused()
      await ensureBarsCover(targetSecForGoTo(cursorSec, target))
      if (state.disposed) return
      const index = resolveGoToBarIndex(replay.getBars(), cursorSec, target)
      await seekReplayToIndex(index, 'Jumping…')
    }

    function goToSessionOffsetHint(target: ReplayGoToTarget): string | null {
      const cursorSec = goToCursorSec()
      if (cursorSec == null) return null
      return goToUtcOffsetHint(cursorSec, target)
    }

    syncReplaySpeedUi(REPLAY_DEFAULT_SPEED_INDEX)

    if (replaySpeedBtn) {
      const onSpeedBtn = (e: MouseEvent) => {
        e.stopPropagation()
        toggleSpeedMenu()
      }
      replaySpeedBtn.addEventListener('click', onSpeedBtn)
      cleanupFns.push(() => replaySpeedBtn.removeEventListener('click', onSpeedBtn))
    }

    if (replaySpeedMenu) {
      const onSpeedMenuClick = (e: MouseEvent) => {
        const item = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-rw-replay-speed-index]')
        if (!item) return
        selectReplaySpeedIndex(Number(item.dataset.rwReplaySpeedIndex))
        closeSpeedMenu()
      }
      replaySpeedMenu.addEventListener('click', onSpeedMenuClick)
      cleanupFns.push(() => replaySpeedMenu.removeEventListener('click', onSpeedMenuClick))
    }

    if (replaySpeed && replaySpeedWrap) {
      const onSpeedInput = () => {
        const idx = Number(replaySpeed!.value)
        state.replay?.setSpeedIndex(idx)
        syncReplaySpeedUi(idx)
      }
      const showSpeedBubble = () => showReplaySpeedBubble(true)
      const hideSpeedBubble = () => hideReplaySpeedBubble()
      replaySpeed.addEventListener('input', onSpeedInput)
      replaySpeed.addEventListener('pointerdown', showSpeedBubble)
      replaySpeed.addEventListener('pointerup', hideSpeedBubble)
      replaySpeed.addEventListener('pointercancel', hideSpeedBubble)
      replaySpeed.addEventListener('blur', hideSpeedBubble)
      cleanupFns.push(() => {
        replaySpeed!.removeEventListener('input', onSpeedInput)
        replaySpeed!.removeEventListener('pointerdown', showSpeedBubble)
        replaySpeed!.removeEventListener('pointerup', hideSpeedBubble)
        replaySpeed!.removeEventListener('pointercancel', hideSpeedBubble)
        replaySpeed!.removeEventListener('blur', hideSpeedBubble)
        hideReplaySpeedBubble()
      })
    }

    if (replaySpeedDown) {
      const onSpeedDown = () => bumpReplaySpeed(-1)
      replaySpeedDown.addEventListener('click', onSpeedDown)
      cleanupFns.push(() => replaySpeedDown.removeEventListener('click', onSpeedDown))
    }
    if (replaySpeedUp) {
      const onSpeedUp = () => bumpReplaySpeed(1)
      replaySpeedUp.addEventListener('click', onSpeedUp)
      cleanupFns.push(() => replaySpeedUp.removeEventListener('click', onSpeedUp))
    }

    async function clearAllReplayFilters() {
      state.exitSelectBarChartMode?.()
      closeReplayHub()
      dateDialog?.close()

      const preservedChartPill = chartTimeframe

      replayViewportLocked = false
      lockedTvViewport = null
      pendingTvViewportRestore = null
      userViewportPinned = false
      state.tvChart?.setReplayLockedViewport(null)
      state.tvChart?.setViewportFreeze(null)
      nextReplayTickForce = undefined
      nextReplayTickFit = undefined
      nextReplayTickDecoupledStepOnly = false
      nextReplayTickChartViewSnap = null

      replay.pause()
      syncPlayBtnPaused()
      replay.setLoop(false)
      replay.setSpeedIndex(REPLAY_DEFAULT_SPEED_INDEX)
      syncReplaySpeedUi(REPLAY_DEFAULT_SPEED_INDEX)
      if (replaySpeed) replaySpeed.value = String(REPLAY_DEFAULT_SPEED_INDEX)

      state.trading?.clearReplayPickPreview()
      state.tvChart?.clearReplayPickPreview()
      state.trading?.setTradeMarkers([])
      state.tvChart?.setBacktestTradeMarkers([])
      backtestState.result = null
      backtestState.highlightTradeNum = undefined
      sidePanel?.clear()
      syncOrderPanelPosition()
      syncTradeNavUi()

      try {
        setChartLoading(true, 'Clearing filters…')
        activeSession = {
          ...activeSession,
          startDate: session.startDate,
          endDate: session.endDate,
        }

        const series = await loadSessionBars(currentChartSymbol, activeSession.name, undefined, {
          startDate: session.startDate,
          endDate: session.endDate,
        })
        if (state.disposed) return

        source1mBars = filterSessionChartBars(series.bars, session)
        if (!source1mBars.length) {
          window.alert('No bars in the session date range.')
          return
        }
        resetSessionBarWindow(Boolean(series.windowed))

        canResample = inferTimeframeFromBars(source1mBars) === '1m'
        resetTickChartSource()
        hideReplayNotice()

        chartTimeframe = preservedChartPill
        let pick = resolveIntervalPick(chartTimeframe)
        if (!pick) {
          chartTimeframe = series.timeframe
          pick = resolveIntervalPick(chartTimeframe)
        }

        await preloadLocalSecondBarsForPick(pick)
        if (pick && intervalPickNeedsSubMinuteTicks(pick) && sessionTicksEligible()) {
          if (!localSecondIntervalPick(pick)) {
            const ok = await ensureDukascopyTickSource()
            if (!ok && (pick.stepSec ?? 60) < 60) {
              showReplayError('Tick load failed — cleared to 1m candles for this session.')
              chartTimeframe = '1m'
              pick = resolveIntervalPick('1m')!
            }
          }
        }

        let rebuiltBars =
          pick != null ? buildBarsForIntervalPick(pick) : source1mBars.slice()
        if (rebuiltBars.length < 2) {
          chartTimeframe = '1m'
          chartBars = source1mBars.slice()
          pick = resolveIntervalPick('1m')!
        } else {
          chartBars = rebuiltBars
        }

        const startIdx = sessionStartReplayIndex(chartBars, session.startDate)
        sessionReplayStartIndex = startIdx
        replay.setLoopStartIndex(startIdx)
        replay.replaceBarsAt(chartBars, startIdx)
        replayTimeframe = chartTimeframe
        replayStepSourceBars = []

        intervalPill.textContent = chartTimeframe
        if (replayDockTf) replayDockTf.textContent = chartTimeframe

        firstChartPaint = true
        if (state.tvChart && pick) {
          const tvSeries = tvBarsForChart(chartBars)
          const tvRes = intervalPillToTvResolution(chartTimeframe)
          const barPeriod = pick.kind === 'tick' ? 60 : intervalPickBarPeriodSec(pick)
          skipTvReplayPaintOnce = true
          state.tvChart.primeIntervalFeed(tvSeries, tvRes, chartBars.length, barPeriod)
          await state.tvChart.swapInterval(tvSeries, tvRes, chartBars.length, null, {
            refit:
              intervalPickIsSeconds(pick) ||
              intervalPickIsTick(pick) ||
              intervalPickNeedsSecondsAxis(pick),
            barPeriodSec: barPeriod,
          })
          skipTvReplayPaintOnce = false
          nextReplayTickForce = true
          nextReplayTickFit = true
          onReplayTick(replay.slice(), replay.getState().index)
          state.tvChart.flushPendingRefresh()
        } else {
          nextReplayTickFit = true
          onReplayTick(replay.slice(), replay.getState().index)
        }

        if (trading) {
          applyChartFootRange('ALL', chartBars, trading)
          setFootRangeActive('ALL')
          trading.repaintTimeShades()
        }
        state.redrawDrawings?.()
        syncReplayTransportUi(replay.getState().index)
      } catch (err) {
        console.error('[ClearFilter]', err)
        window.alert(err instanceof Error ? err.message : 'Failed to clear filters.')
      } finally {
        setChartLoading(false)
      }
    }

    if (replayClearFilterBtn) {
      const onClearFilter = () => {
        void clearAllReplayFilters()
      }
      replayClearFilterBtn.addEventListener('click', onClearFilter)
      cleanupFns.push(() => replayClearFilterBtn.removeEventListener('click', onClearFilter))
    }

    chartBarCount = chartBars.length
    syncReplayTransportUi(replay.getState().index)

    function pauseReplayPlayback() {
      replay.pause()
      replayViewportLocked = false
      lockedTvViewport = null
      pendingTvViewportRestore = null
      state.tvChart?.setReplayLockedViewport(null)
      // Persist the paused position immediately rather than waiting for the debounce
      // timer or the workspace to unmount — so the trader's resume point is safe even
      // if they close the tab right after pausing.
      flushPersistReplay()
    }

    /** Returns false at the last candle, where Play stays inactive instead of rewinding. */
    function beginReplayPlayback(): boolean {
      if (replay.getState().index >= replay.getBars().length) {
        if (!canLoadMoreBars('after')) return false
        void loadMoreBars('after').then((ok) => {
          if (state.disposed) return
          if (replay.getState().index < replay.getBars().length) {
            beginReplayPlayback()
            return
          }
          syncPlayBtnPaused()
          if (!ok) showMoreBarsFailed()
        })
        return true
      }
      const startPlayback = () => {
        if (!selectBarChartActive) {
          // Lock the margin and zoom wherever the chart is. Playback then scrolls one candle
          // at a time, so the newest candle stays at the same place on screen.
          pinChartViewportForReplay()
          userViewportPinned = false
        } else if (
          replayViewportLocked &&
          lockedTvViewport &&
          state.tvChart &&
          state.tvChart.lockedViewportCoversBars(lockedTvViewport, replay.slice())
        ) {
          void restoreTvViewport(lockedTvViewport)
        }

        // Boot may leave fit/force set — never refit on play kickoff.
        nextReplayTickFit = false
        nextReplayTickForce = false
        hideTvReplayMask()
        tvFullSeriesActive = false
        state.tvChart?.setTvFullSeriesReplay(false)
        replayPlayKickoff = true
        replay.play()
      }

      // Capture viewport after TV layout settles so bar spacing matches what is on screen.
      if (!selectBarChartActive && state.tvChart) {
        requestAnimationFrame(() => {
          requestAnimationFrame(startPlayback)
        })
        return true
      }
      startPlayback()
      return true
    }

    const playBtnEl = host.querySelector<HTMLButtonElement>('[data-rw="play"]')
    if (playBtnEl) {
      const onPlayPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        const wasPlaying = replay.getState().playing
        if (wasPlaying) {
          pauseReplayPlayback()
          syncChartIndicators(replay.getBars(), replay.slice())
          setReplayPlayButtonIcon(playBtnEl, false)
        } else if (beginReplayPlayback()) {
          setReplayPlayButtonIcon(playBtnEl, true)
        }
      }
      // Keyboard activation (Enter on a focused button) arrives as a click with detail 0 and no
      // pointerdown; pointer clicks are already handled above and must not toggle twice.
      const onPlayKeyboardClick = (e: MouseEvent) => {
        if (e.detail !== 0) return
        const wasPlaying = replay.getState().playing
        if (wasPlaying) {
          pauseReplayPlayback()
          syncChartIndicators(replay.getBars(), replay.slice())
          setReplayPlayButtonIcon(playBtnEl, false)
        } else if (beginReplayPlayback()) {
          setReplayPlayButtonIcon(playBtnEl, true)
        }
      }
      playBtnEl.addEventListener('pointerdown', onPlayPointerDown, true)
      playBtnEl.addEventListener('click', onPlayKeyboardClick)
      cleanupFns.push(() => {
        playBtnEl.removeEventListener('pointerdown', onPlayPointerDown, true)
        playBtnEl.removeEventListener('click', onPlayKeyboardClick)
      })
    }

    const replayHandlers: Array<{ el: Element; fn: () => void }> = []
    const flashTimers = new WeakMap<HTMLElement, number>()
    const flashReplayTico = (el: HTMLElement) => {
      el.classList.add('rw-replay-dock__tico--pressed')
      const prev = flashTimers.get(el)
      if (prev != null) window.clearTimeout(prev)
      const id = window.setTimeout(() => {
        el.classList.remove('rw-replay-dock__tico--pressed')
        flashTimers.delete(el)
      }, 160)
      flashTimers.set(el, id)
    }
    host.querySelectorAll('[data-rw-replay-dock] [data-rw]').forEach((btn) => {
      if ((btn as HTMLElement).dataset.rw === 'play') return
      const fn = () => {
        const act = (btn as HTMLElement).dataset.rw
        if (act === 'fwd' || act === 'step' || act === 'end' || act === 'back') {
          flashReplayTico(btn as HTMLElement)
        }
        if (act === 'start') {
          void seekReplayToSessionEdge('start')
        } else if (act === 'back') {
          void stepReplayBy(-1)
        } else if (act === 'fwd' || act === 'step') {
          void stepReplayBy(1)
        } else if (act === 'end') {
          void seekReplayToSessionEdge('end')
        }
      }
      btn.addEventListener('click', fn)
      replayHandlers.push({ el: btn, fn })
    })
    cleanupFns.push(() => replayHandlers.forEach(({ el, fn }) => el.removeEventListener('click', fn)))

    const placeOrderDialog = createReplayPlaceOrderDialog({
      onSubmit: (draft: ReplayPlaceOrderDraft) => {
        const b = lastBar(replay.slice())
        if (!b || !propTradingAllowed) return false
        if (
          !isValidPendingOrderPrice(
            draft.direction,
            draft.kind,
            draft.triggerPrice,
            b.close,
          )
        ) {
          showReplayToast('Entry price is no longer valid against the current market price.', 'error')
          return false
        }
        const instrument = replayInstrumentSizing(currentChartSymbol)
        const placed = replayAccount.placePendingOrder({
          direction: draft.direction,
          kind: draft.kind,
          qty: draft.qty,
          triggerPrice: draft.triggerPrice,
          currentPrice: b.close,
          createdTime: Number(b.time),
          stopLoss: draft.stopLoss,
          takeProfit: draft.takeProfit,
          takeProfitTargets: draft.takeProfitTargets,
          autoBreakEven: draft.autoBreakEven,
          instrument,
        })
        if (!placed) {
          const required = orderMarginUsd(draft.qty, draft.triggerPrice, instrument)
          showReplayToast(`Insufficient buying power. Need ${formatMoney(required)}.`, 'error')
          return false
        }
        schedulePersistReplay()
        syncTradingUi(b)
        showReplayToast(
          `${draft.direction === 'long' ? 'Buy' : 'Sell'} ${draft.kind === 'limit' ? 'Limit' : 'Stop'} added @ ${formatSessionPrice(draft.triggerPrice)}`,
        )
        if (draft.openPendingTab && orderBook && tradeDockRow) {
          setTradeDockOpen(true)
          orderBook.selectTab('pending')
          resizeChartAfterLayout()
        }
        return true
      },
    })
    cleanupFns.push(() => placeOrderDialog.dispose())

    const beginPendingOrderDialog = (direction: 'long' | 'short') => {
      if (!propTradingAllowed) {
        showOrderTicketError('Prop challenge is no longer active — reset the account in Journal to start over.')
        return
      }
      const b = lastBar(replay.slice())
      if (!b) {
        showOrderTicketError('No replay bar to trade — open Replay and select a starting bar first.')
        return
      }
      const kind = orderTypeSelect?.value
      if (kind !== 'limit' && kind !== 'stop') return
      placeOrderDialog.open({
        direction,
        kind,
        qty: readOrderQty(),
        currentPrice: b.close,
        equity: replayAccount.summary(b.close, bidAskFromBar(b)).equity,
        initialBalance: initialCash,
        sizing: replayInstrumentSizing(currentChartSymbol),
        canUseAutoBreakEven: canUseScalperAutoBreakEven(),
      })
    }

    const onReplayKeydown = (e: KeyboardEvent) => {
      if (sessionEndDialog.isOpen()) return
      if (state.disposed) return
      if (selectBarChartActive) {
        if (e.code === 'Escape') {
          e.preventDefault()
          closeSelectBarChartMode(false)
        }
        return
      }
      const ae = document.activeElement as HTMLElement | null
      if (ae?.closest?.('input:not([type="button"]):not([type="submit"]):not([type="reset"]), textarea, select'))
        return
      if (ae?.closest?.('[data-rw-replay-speed-wrap], [data-rw-replay-speed-menu], [data-rw-replay-speed-btn]')) return

      const keyToGoTo: Partial<Record<string, ReplayGoToTarget>> = {
        KeyY: 'next_day_open',
        KeyZ: 'next_session',
        KeyI: 'asian',
        KeyL: 'london',
        KeyN: 'newyork',
        KeyS: 'sydney',
      }
      const gotoTarget = keyToGoTo[e.code]
      if (gotoTarget && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        void seekGoTo(gotoTarget)
        return
      }

      if (e.code !== 'Space' && e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return
      if (e.code === 'Space') {
        const sp = document.activeElement as HTMLElement | null
        if (sp?.closest?.('[data-rw-replay-interval-toggle]')) return
        e.preventDefault()
        const wasPlaying = replay.getState().playing
        if (wasPlaying) pauseReplayPlayback()
        else beginReplayPlayback()
        if (wasPlaying) {
          syncChartIndicators(replay.getBars(), replay.slice())
        }
        const playBtn = host.querySelector<HTMLButtonElement>('[data-rw="play"]')
        setReplayPlayButtonIcon(playBtn, replay.getState().playing)
        return
      }
      if (e.code === 'ArrowLeft') {
        e.preventDefault()
        stepReplayBy(-1)
        return
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault()
        stepReplayBy(1)
      }
    }
    window.addEventListener('keydown', onReplayKeydown, true)
    cleanupFns.push(() => window.removeEventListener('keydown', onReplayKeydown, true))

    /** One way to trade, whether the button was in the panel or in the bar under the chart. */
    const placeOrder = (direction: 'long' | 'short') => {
      const fail = (message: string) => {
        if (tradePanel?.isShown()) tradePanel.error(message)
        else showOrderTicketError(message)
      }
      if (!tradePanel) return
      if (!propTradingAllowed) {
        fail('Prop challenge is no longer active — reset the account in Journal to start over.')
        return
      }
      const b = lastBar(replay.slice())
      if (!b) {
        fail('No replay bar to trade — open Replay and select a starting bar first.')
        return
      }
      const ticket = tradePanel.readTicket(direction)
      if ('error' in ticket) {
        fail(ticket.error)
        return
      }
      const instrument = replayInstrumentSizing(currentChartSymbol)
      const entry = ticket.type === 'market' ? entryFillPrice(b) : roundSessionPrice(ticket.entry)
      const stopLoss = ticket.stopLoss == null ? null : roundSessionPrice(ticket.stopLoss)
      const takeProfit = ticket.takeProfit == null ? null : roundSessionPrice(ticket.takeProfit)
      if (stopLoss === entry || takeProfit === entry) {
        fail('The stop loss or take profit is too close to the entry price.')
        return
      }
      if (ticket.type === 'market') {
        const open = direction === 'long' ? replayAccount.openLong : replayAccount.openShort
        const opened = open(ticket.qty, entry, Number(b.time), { instrument, stopLoss, takeProfit })
        if (!opened) {
          fail(`Not enough free balance. This trade needs ${formatMoney(orderMarginUsd(ticket.qty, entry, instrument))}.`)
          return
        }
        applyCurrentScalperProtection(opened)
        showMarketFillToast(direction, ticket.qty, entry, currentChartSymbol)
      } else {
        const placed = replayAccount.placePendingOrder({
          direction,
          kind: ticket.type,
          qty: ticket.qty,
          triggerPrice: entry,
          currentPrice: b.close,
          createdTime: Number(b.time),
          stopLoss,
          takeProfit,
          instrument,
        })
        if (!placed) {
          fail(`Not enough free balance. This order needs ${formatMoney(orderMarginUsd(ticket.qty, entry, instrument))}.`)
          return
        }
        showReplayToast(
          `${direction === 'long' ? 'Buy' : 'Sell'} ${ticket.type === 'limit' ? 'Limit' : 'Stop'} added @ ${formatSessionPrice(entry)}`,
        )
      }
      tradePanel.orderPlaced()
      schedulePersistReplay()
      syncTradingUi(b)
      // Re-layout after TV price scale settles so the entry line locks to the candle.
      requestAnimationFrame(() => {
        if (!state.disposed) syncPositionOverlay(true)
      })
    }
    const onBuy = () => placeOrder('long')
    const onSell = () => placeOrder('short')

    let previewEl: HTMLElement | null = null
    let previewTimer: number | null = null
    const paintOrderPreview = (direction: 'long' | 'short' | null) => {
      previewEl?.remove()
      previewEl = null
      if (previewTimer != null) window.clearTimeout(previewTimer)
      // The price scale can move while the lines show (a new candle, a zoom, older history).
      previewTimer = direction ? window.setTimeout(() => paintOrderPreview(direction), 200) : null
      const tv = state.tvChart
      const ticket = direction && propTradingAllowed ? tradePanel?.readTicket(direction) : null
      const layout = tv?.getPlotLayout(chartHost)
      if (!tv || !ticket || 'error' in ticket || !layout) return
      const box = document.createElement('div')
      box.className = 'rw-tp-preview'
      box.style.cssText = `left:${layout.plotOffsetX}px;right:${Math.max(48, layout.right)}px;top:0;bottom:0`
      const lines: Array<[string, number | null, string]> = [
        ['Entry', ticket.entry, '#565c67'],
        ['Stop loss', ticket.stopLoss, '#c22f47'],
        ['Take profit', ticket.takeProfit, '#0b7a4b'],
      ]
      for (const [label, price, color] of lines) {
        const y = price == null ? null : tv.priceToHostY(price, chartHost)
        if (price == null || y == null || y < layout.top || y > chartHost.clientHeight - layout.bottom) continue
        const line = document.createElement('i')
        line.dataset.label = `${label} ${formatSessionPrice(price)}`
        line.style.cssText = `top:${y}px;--c:${color}`
        box.append(line)
      }
      chartHost.append(box)
      previewEl = box
    }
    cleanupFns.push(() => paintOrderPreview(null))

    /** Average range of the last 14 quarter hours: a fair first guess for a stop loss distance. */
    const recentCandleSize = (): number => {
      const bars = replay.getBars()
      const groups = new Map<number, { high: number; low: number }>()
      for (let i = Math.min(replay.getState().index, bars.length) - 1; i >= 0; i--) {
        const bar = bars[i]!
        const key = Math.floor(Number(bar.time) / 900)
        const group = groups.get(key)
        if (group) {
          group.high = Math.max(group.high, bar.high)
          group.low = Math.min(group.low, bar.low)
        } else {
          if (groups.size === 14) break
          groups.set(key, { high: bar.high, low: bar.low })
        }
      }
      let total = 0
      for (const group of groups.values()) total += group.high - group.low
      return groups.size ? total / groups.size : 0
    }

    deskHooks.getMarket = () => {
      const b = lastBar(replay.slice())
      if (!b) return null
      const { equity, cash } = replayAccount.summary(b.close, bidAskFromBar(b))
      return {
        symbol: currentChartSymbol,
        price: entryFillPrice(b),
        sizing: replayInstrumentSizing(currentChartSymbol),
        equity,
        cash,
        get candleSize() {
          return recentCandleSize()
        },
      }
    }
    deskHooks.onOrder = placeOrder
    deskHooks.onPreview = paintOrderPreview
    deskHooks.onMoreOptions = () => beginPendingOrderDialog('long')
    tradePanel?.sync()
    ticketBuy.addEventListener('click', onBuy)
    ticketSell.addEventListener('click', onSell)
    cleanupFns.push(() => ticketBuy.removeEventListener('click', onBuy))
    cleanupFns.push(() => ticketSell.removeEventListener('click', onSell))

    const tzLabel = 'UTC'

    function tickClock() {
      const d = new Date()
      const clockStr = d.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        timeZone: 'UTC',
      })
      if (clockEl) clockEl.textContent = `${clockStr} ${tzLabel}`
    }
    tickClock()
    state.clockTimer = setInterval(tickClock, 1000)
    cleanupFns.push(() => {
      if (state.clockTimer) {
        clearInterval(state.clockTimer)
        state.clockTimer = null
      }
    })

    let roLastW = 0
    let roLastH = 0
    let roResizeTimer: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      const w = chartHost.clientWidth
      const h = chartHost.clientHeight
      if (w < 2 || h < 2) return
      if (w === roLastW && h === roLastH) return
      roLastW = w
      roLastH = h
      if (roResizeTimer) clearTimeout(roResizeTimer)
      roResizeTimer = setTimeout(() => {
        roResizeTimer = null
        if (state.disposed) return
        if (state.tvChart) {
          state.tvChart.resize()
          syncTickLineOverlay(replay.getState().index)
          updateSelectBarPlotClip()
        } else if (trading) {
          trading.chart.resize(w, h)
          trading.repaintTimeShades()
        }
      }, 48)
      if (!paintedWithNonZeroHost && state.tvChart) {
        void (async () => {
          await state.tvChart!.whenChartReady()
          if (state.disposed || paintedWithNonZeroHost) return
          deferTvChartPaint = false
          firstChartPaint = true
          onReplayTick(replay.slice(), replay.getState().index)
          state.tvChart!.flushPendingRefresh()
          paintedWithNonZeroHost = true
        })()
      } else if (!paintedWithNonZeroHost) {
        paintedWithNonZeroHost = true
        firstChartPaint = true
        onReplayTick(replay.slice(), replay.getState().index)
        requestAnimationFrame(() => state.trading?.scrollReplayCursorIntoView())
      }
    })
    state.ro = ro
    ro.observe(chartHost)
    cleanupFns.push(() => {
      state.ro?.disconnect()
      state.ro = null
    })

    requestAnimationFrame(() => {
      if (!state.disposed) {
        if (state.tvChart) {
          state.tvChart.resize()
        } else if (trading) {
          trading.chart.resize(chartHost.clientWidth, chartHost.clientHeight)
          trading.repaintTimeShades()
        }
      }
    })

    } finally {
      await endBootLoading(true)
    }
  })()

  return () => {
    state.disposed = true
    clearBootLoadingWatchdog()
    void endBootLoading(true)
    switchChartSymbolImpl = null
    closeReplayHub()
    dateDialog?.close()
    ;(host.querySelector('[data-rw-foot-goto-dialog]') as HTMLDialogElement | null)?.close()
    for (const fn of cleanupFns) fn()
    state.trading?.dispose()
    state.trading = null
    state.tvChart?.dispose()
    state.tvChart = null
    state.replay?.dispose()
    state.replay = null
    if (state.clockTimer) {
      clearInterval(state.clockTimer)
      state.clockTimer = null
    }
    state.ro?.disconnect()
    state.ro = null
    host.replaceChildren()
  }
}
