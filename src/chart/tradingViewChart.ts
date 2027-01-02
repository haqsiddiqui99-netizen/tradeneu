import { createPriceLevelFit } from './priceLevelFit'
import {
  createTradeneuTvDatafeed,
  disposeTradeneuTvDatafeed,
  tvResolutionMatches,
  type LazyFetchBarsRequest,
} from './tradingViewDatafeed'
import type { TvDatafeed } from './tradingViewTypes'
import type { Bar } from '../types'
import { resolveChartTimezone } from '../data/sessionDateRange'
import { createTvReplayChartController, type TvLockedViewport, type TvReplayChartController } from './tradingViewReplayChart'

type TvTheme = 'light' | 'dark'

export type TvHeaderButtonDef = {
  id: string
  title: string
  text?: string
  /** Leading icon before text (TradingView Replay << + label). */
  leadingIconHtml?: string
  /** SVG/icon markup — renders an icon-only TV-styled header control. */
  iconHtml?: string
  align?: 'left' | 'right'
  insertAfterIndicatorTemplate?: boolean
  /** Left-aligned buttons: place just before TradingView's own "Indicators" control. */
  insertBeforeIndicators?: boolean
  /** Right-aligned icon buttons: place just before TV utility icons (search, settings, etc.). */
  insertBeforeRightUtilities?: boolean
  /** The event is passed through so buttons with several hit targets can dispatch on it. */
  onClick: (event?: Event) => void
}

/** The subset of TradingView's own header actions the shared multi-chart header exposes. */
export type TvProxyActionId =
  | 'symbolSearch'
  | 'compareOrAdd'
  | 'changeInterval'
  | 'insertIndicator'
  | 'chartProperties'
  | 'undo'
  | 'redo'

export type TradingViewChartHandle = {
  dispose: () => void
  /** Uses TradingView's own client-side snapshot API, so the result matches what its
   *  built-in camera/screenshot tool produces (legend, price/time scale, drawings) -
   *  and, since it's TV's own render, it never picks up our custom overlays drawn on
   *  top of the widget (e.g. the replay "select bar" toolbar). */
  captureScreenshot: () => Promise<HTMLCanvasElement | null>
  setSymbol: (symbol: string) => void
  setResolution: (resolution: string) => void
  /** Update TV interval label without reloading the widget (replay feed owns bars). */
  syncResolution: (resolution: string) => void
  /** Track header interval without calling setResolution (TV already switched). */
  noteResolution: (resolution: string) => void
  setDataSourceLabel: (dataSource?: string) => void
  applyTheme: (theme: TvTheme) => void
  resize: () => void
  /** TradingView's left drawing toolbar, driven from our chart-edge collapse handle. */
  isDrawingToolbarVisible: () => boolean
  toggleDrawingToolbar: () => void
  /** Chart state (studies, drawings, chart type, panes) for the chart-layout store. */
  saveChartState: () => Promise<object | null>
  loadChartState: (state: object) => Promise<boolean>
  /** Strip studies and drawings back to a bare chart — backs "New Layout". */
  clearChartState: () => void
  /** TradingView's own "user changed the chart" signal; returns an unsubscribe. */
  onChartStateChanged: (cb: () => void) => () => void
  whenChartReady: () => Promise<void>
  getHeaderButton: (id: string) => HTMLElement | null
  setHeaderButtonIcon: (id: string, iconHtml: string) => void
  /** Black active pill + optional leading icon (TradingView Replay selected look). */
  setHeaderButtonActive: (
    id: string,
    active: boolean,
    opts?: { iconHtml?: string; label?: string },
  ) => void
  setSessionBars: (bars: Bar[], resolution: string, barPeriodSec?: number, opts?: { deferRefresh?: boolean }) => void
  /** Update replay feed for a pending interval swap without resetData (TV header path). */
  primeIntervalFeed: (bars: Bar[], resolution: string, pastCount: number, barPeriodSec?: number) => void
  setReplayData: (
    pastBars: Bar[],
    allBars: Bar[],
    opts?: {
      fit?: boolean
      playing?: boolean
      force?: boolean
      preserveViewport?: boolean
      restoreVisibleRange?: TvLockedViewport
      decoupled?: boolean
      decoupledStepOnly?: boolean
      stepPreserveView?: boolean
    },
  ) => void
  tickDecoupledReplay: (displayBars: Bar[]) => boolean
  setReplayPickPreview: (splitIndex: number, allBars: Bar[]) => void
  clearReplayPickPreview: () => void
  clearReplay: () => void
  scrollReplayCursorIntoView: (keepTraderView?: boolean) => void
  /** Show `spanSec` of history ending at the replay cursor (footer 5d/1d/... buttons). */
  applyFooterRangeWindow: (spanSec: number) => void
  /** Pan TV chart to a wall-clock session time (unix seconds, local session modal time). */
  scrollToWallTimeSec: (timeSec: number) => void
  setHistoricalAnchorIndex: (barIndex: number) => void
  /** Full-series TV replay for short dated sessions (≤5000 bars). */
  setTvFullSeriesReplay: (enabled: boolean) => void
  /** Replay mask reveal count — keeps full series in TV while hiding future bars. */
  setReplayRevealForMask: (count: number) => void
  /**
   * Exactly the bars this chart treats as revealed. Split panes are fed from this rather than
   * from the replay slice, because the two do not agree: the slice includes pre-session
   * lead-in bars the chart's own feed starts after, and a pane must never show a bar the
   * trader cannot see on the main chart.
   */
  getRevealedBars: () => Bar[]
  /**
   * The shared multi-chart header has no chrome of its own to drive, so every control it
   * offers is routed here and runs against whichever pane the trader last touched.
   */
  executeAction: (actionId: TvProxyActionId) => void
  /**
   * Presses one of TradingView's own header buttons by its tooltip. The fallback for controls
   * with no entry in `ChartActionId` — indicator templates and quick search have none — and the
   * reason split panes keep a header at all. Returns false when the button is not there.
   */
  clickNativeHeaderButton: (title: string) => boolean
  getSymbol: () => string
  getResolution: () => string
  getChartType: () => number
  setChartType: (type: number) => void
  getPriceAxisState: () => { mode: number; autoScale: boolean }
  setPriceAxisMode: (mode: number) => void
  setPriceAxisAutoScale: (on: boolean) => void
  /**
   * Height of TradingView's own header and footer bands. A pane that is showing the shared
   * chrome instead crops these away, which needs their exact size — TradingView sizes them
   * from the widget, so they cannot be read from anything on our side of the iframe.
   */
  getChromeInsets: () => { top: number; bottom: number }
  /** Merge earlier session bars (pan-left lazy load). */
  /** Forget the cached history, so candles added at the front are asked for again. */
  resetHistoryCache: () => void
  /** Merge later session bars (replay toward B). */
  /** Swap in a longer version of the current series without repainting or moving the cursor. */
  extendSessionBars: (bars: Bar[], addedBefore: number) => void
  viewportAnchorTimeSec: (anchorRatio?: number) => number | null
  replayIndexAtViewportAnchor: (anchorRatio?: number) => number
  lockedViewportCoversBars: (saved: TvLockedViewport, pastBars: Bar[]) => boolean
  pickIndexAtClientX: (clientX: number, hostLeft: number, maxIndex: number, iframeOffsetX?: number) => number
  timeSecAtClientX: (clientX: number, hostLeft: number, iframeOffsetX?: number) => number | null
  lineXAtBarIndex: (barIndex: number, hostLeft: number, iframeOffsetX?: number) => number | null
  lineXAtBarTimeSec: (timeSec: number, iframeOffsetX?: number) => number | null
  chartBarTimeSecAtIndex: (barIndex: number) => number | null
  /** Last bar index TV currently holds in the series (feed may be truncated at the cursor). */
  seriesLastBarIndex: () => number
  /** First bar index TV currently holds — earlier history may have been trimmed off. */
  seriesFirstBarIndex: () => number
  plotXForWallTimeMs: (timeMs: number, plotOffsetX: number) => number | null
  hostPointForWallTimeMs: (
    timeMs: number,
    price: number,
    layout: { plotOffsetX: number; top: number; bottom: number; width: number },
  ) => { x: number; y: number } | null
  /** Host-relative Y for a price (plot top + pane priceToCoordinate). */
  priceToHostY: (price: number, hostEl: HTMLElement) => number | null
  /** Price for a host-relative Y coordinate (inverse of priceToHostY). */
  hostYToPrice: (hostY: number, hostEl: HTMLElement) => number | null
  /**
   * Draw entry/TP/SL as TradingView horizontal_line shapes (same price scale as candles).
   * Returns true when shapes are used — caller should skip DOM dashed lines but keep badges.
   */
  syncReplayPositions: (
    positions: Array<{
      id: string
      direction: 'long' | 'short'
      qty: number
      entryPrice: number
      entryTime: number
      takeProfit: number | null
      stopLoss: number | null
      /** Entry-line color (FXReplay: blue profit / orange loss). */
      lineColor?: string
    }>,
    handlers: {
      onClose: (id: string) => void
      formatPnl: (id: string) => string
    },
  ) => boolean
  /**
   * Show backtest entry/exit arrows on the TV chart (createShape).
   * Pass [] to clear. Optional maxTimeSec limits markers to the replay cursor.
   */
  setBacktestTradeMarkers: (
    trades: Array<{
      direction: 'long' | 'short'
      entryTime: number
      exitTime: number
      entryPrice: number
      exitPrice: number
      pnl: number
    }>,
    opts?: { maxTimeSec?: number },
  ) => void
  /**
   * Highlight a closed trade's entry→exit span (reward/risk boxes + start/end candle markers).
   * Pass null to clear.
   */
  setTradeRangeHighlight: (
    range: {
      direction: 'long' | 'short'
      entryTime: number
      exitTime: number
      entryPrice: number
      exitPrice: number
      stopLoss?: number | null
      takeProfit?: number | null
      profit: boolean
      mode?: 'drawing' | 'arrows'
      formatPrice?: (n: number) => string
      /** Candles the fills landed on — arrow marks hang off the wick, clear of the body. */
      entryBar?: { high: number; low: number } | null
      exitBar?: { high: number; low: number } | null
    } | null,
  ) => void
  getPlotClipInsets: (hostEl: HTMLElement) => { top: number; bottom: number; left: number; right: number } | null
  getPlotLayout: (hostEl: HTMLElement) => {
    top: number
    bottom: number
    left: number
    right: number
    width: number
    plotOffsetX: number
    iframeOffsetX: number
  } | null
  setReplayCursorVisible: (visible: boolean) => void
  /** Hide/show the TV pane crosshair (dashed lines) — e.g. during scissors pick. */
  setCrosshairVisible: (visible: boolean) => void
  setViewportFreeze: (viewport: TvLockedViewport | null) => void
  beginCutTransition: (wash: import('./tradingViewReplayChart').TvCutWash) => void
  endCutTransition: () => void
  isRefilling: () => boolean
  setReplayLockedViewport: (viewport: TvLockedViewport | null) => void
  /** Apply a deferred resetCache/resetData after TV finishes initializing. */
  flushPendingRefresh: () => void
  /** True while replay code is applying a locked viewport (ignore user pan handlers). */
  isProgrammaticViewportRestore: () => boolean
  /** True while playback is holding the chart's right margin, so scale events are its own. */
  isPlaybackViewportHeld: () => boolean
  notifyUserPlaybackPan: (barPeriodSec?: number) => void
  getReplayLockedViewport: () => TvLockedViewport | null
  subscribeTimeScaleChange: (fn: () => void) => () => void
  /** The chart made room for a stop loss or take profit; never fired by the trader's own moves. */
  subscribePriceFitChange: (fn: () => void) => () => void
  captureVisibleRange: () => { from: number; to: number } | null
  captureLockedViewport: () => TvLockedViewport | null
  restoreVisibleRange: (range: TvLockedViewport) => Promise<void>
  /** Re-zoom to a normal candle width — for when the plot width or bar duration changed. */
  refitViewport: (bars: Bar[], pastCount: number) => void
  swapInterval: (
    bars: Bar[],
    resolution: string,
    pastCount: number,
    lockedViewport: TvLockedViewport | null,
    opts?: { refit?: boolean; barPeriodSec?: number },
  ) => Promise<void>
}

export type TradingViewChartOpts = {
  symbol: string
  resolution: string
  theme: TvTheme
  sessionStartSec?: number
  sessionEndSec?: number
  /** Seed replay feed before widget init so TV never boots against an empty datafeed. */
  initialSessionBars?: {
    bars: Bar[]
    resolution: string
    barPeriodSec?: number
  }
  /**
   * `save()` payload to boot with, so indicators and drawings are in the first frame. Its
   * symbol, interval and colours are replaced by this chart's own.
   */
  savedState?: object | null
  /** Provider label for resolveSymbol (e.g. dukascopy:xauusd → Dukascopy). Set before widget init. */
  dataSource?: string
  onSymbolChange?: (symbol: string) => void
  /**
   * Fired when the user changes interval via the TV header (not programmatic sync).
   * `fromRangeButton` is true when the change came from the footer 5y/1y/6m/3m/1m/5d/1d
   * buttons: those pick a resolution AND a time window together, so the host must not restore
   * the viewport it had before the click on top of the window TradingView just chose.
   */
  onResolutionChange?: (
    resolution: string,
    meta?: { fromRangeButton: boolean; rangeSpanSec?: number },
  ) => void
  /** Set while applyIntervalPick is running (guards datafeed during rebucket). */
  intervalSwapRef?: { inProgress: boolean }
  headerButtons?: TvHeaderButtonDef[]
  /** Fetch older/newer chunks when TV pans past loaded session bars. */
  lazyFetchBars?: (req: LazyFetchBarsRequest) => Promise<boolean>
  /**
   * Secondary pane of a split layout: keeps the compact header (symbol + interval) but drops
   * the drawing toolbar and bottom bars, which do not fit a quarter-height chart.
   */
  bare?: boolean
}

type TvSubscription = {
  subscribe: (obj: null, cb: () => void) => void
  unsubscribe: (obj: null, cb: () => void) => void
}

/** Trading primitive behind FXReplay-style buy/sell marks (thin arrow + fill label). */
type TvExecutionShape = {
  setText: (text: string) => TvExecutionShape
  setTooltip: (text: string) => TvExecutionShape
  setTextColor: (color: string) => TvExecutionShape
  setFont: (font: string) => TvExecutionShape
  setArrowColor: (color: string) => TvExecutionShape
  setArrowHeight: (height: number) => TvExecutionShape
  setArrowSpacing: (spacing: number) => TvExecutionShape
  setDirection: (direction: 'buy' | 'sell') => TvExecutionShape
  setTime: (timeSec: number) => TvExecutionShape
  setPrice: (price: number) => TvExecutionShape
  remove: () => void
}

type TvPriceScaleApi = {
  getMode?: () => number
  setMode?: (mode: number) => void
  isAutoScale?: () => boolean
  setAutoScale?: (on: boolean) => void
  getVisiblePriceRange?: () => { from: number; to: number } | null
  setVisible?: (visible: boolean) => void
}

type TvChartApi = {
  symbol: () => string
  resolution?: () => string
  setResolution?: (resolution: string, callback?: () => void) => void
  onSymbolChanged: () => TvSubscription
  executeActionById?: (actionId: string) => void
  chartType?: () => number
  setChartType?: (type: number) => void
  getPanes?: () => Array<{ getRightPriceScales?: () => TvPriceScaleApi[] }>
  applyOverrides?: (overrides: Record<string, unknown>) => void
  getAllShapes?: () => Array<{ id: string; name: string }>
  removeEntity?: (entityId: string) => void
  removeAllShapes?: () => void
  removeAllStudies?: () => void
}

type TvStyledButtonOptions = {
  align?: 'left' | 'right'
  useTradingViewStyle: true
  text: string
  title?: string
  onClick?: () => void
}

type TvCustomButtonOptions = {
  align?: 'left' | 'right'
  useTradingViewStyle?: false
}

type TvCreateButtonOptions = TvStyledButtonOptions | TvCustomButtonOptions

type TvWidgetApi = {
  remove: () => void
  removeButton: (buttonIdOrElement: string | HTMLElement) => void
  setSymbol: (symbol: string, interval: string, callback?: () => void) => void
  /** `disableUndo` is what keeps a palette swap from becoming an undoable chart edit. */
  changeTheme: (theme: TvTheme, options?: { disableUndo: boolean }) => void
  onChartReady: (cb: () => void) => void
  applyOverrides: (overrides: Record<string, unknown>) => void
  activeChart: () => TvChartApi
  headerReady: () => Promise<void>
  createButton: (options?: TvCreateButtonOptions) => string | HTMLElement
  resetCache: () => void
  /** Low-level save/load API — the payload our chart-layout store persists. */
  save?: (options?: Record<string, unknown>) => Promise<object>
  load?: (state: object, extendedData?: Record<string, unknown>) => Promise<void>
  subscribe?: (event: string, callback: (...args: unknown[]) => void) => void
  unsubscribe?: (event: string, callback: (...args: unknown[]) => void) => void
  /** Native TradingView client-side snapshot - mirrors what the widget's own
   *  camera/screenshot tool produces (legend, price/time scale, drawings). */
  takeClientScreenshot?: (options?: Record<string, unknown>) => Promise<HTMLCanvasElement>
}

type TvWidgetCtor = new (opts: Record<string, unknown>) => TvWidgetApi

declare global {
  interface Window {
    TradingView?: { widget: TvWidgetCtor }
  }
}

let scriptLoadPromise: Promise<void> | null = null

function siteRootAssetUrl(pathFromRoot: string): string {
  const rel = pathFromRoot.replace(/^\//, '')
  const base = import.meta.env.BASE_URL || '/'
  if (base === './' || base === '.') {
    return new URL(`/${rel}`, window.location.origin).href
  }
  const joined = `${base.endsWith('/') ? base : `${base}/`}${rel}`.replace(/\/{2,}/g, '/')
  return new URL(joined, window.location.origin).href
}

function chartingLibraryBaseUrl(): string {
  const url = siteRootAssetUrl('charting_library/')
  return url.endsWith('/') ? url : `${url}/`
}

function chartingLibraryScriptUrl(): string {
  return siteRootAssetUrl('charting_library/charting_library.standalone.js')
}

function tvWidgetCtor(): TvWidgetCtor | undefined {
  const w = window as Window & { TradingView?: { widget?: TvWidgetCtor } }
  return w.TradingView?.widget
}

/** Period each footer range button names, keyed by its label. */
const TV_RANGE_BUTTON_SPAN_SEC: Record<string, number> = {
  '1d': 86_400,
  '5d': 5 * 86_400,
  '1m': 30 * 86_400,
  '3m': 91 * 86_400,
  '6m': 182 * 86_400,
  '1y': 365 * 86_400,
  '5y': 5 * 365 * 86_400,
}

function tvIframeDocument(mount: HTMLElement): Document | null {
  return mount.querySelector('iframe')?.contentDocument ?? null
}

/**
 * Distance from chart-host bottom to the plot/time-axis hairline.
 * TV layout (bottom → up): bottom toolbar (~38px) → time axis (~25–60px) → hairline.
 * Screenshots put the hairline ~100–120px above the host bottom (toolbar + time axis).
 */
/** Used until the widget's own header and footer can be measured; matches CL v32 defaults. */
const TV_CHROME_INSET_FALLBACK = { top: 42, bottom: 39 }

/**
 * The single dark surface colour, shared by the chart pane, the widget's own header and
 * footer, and the app chrome around them (`--rw-chart` in chart-themes.css). TradingView's
 * stock dark is #131722, which read as navy next to the app's panels — one value keeps the
 * whole workspace flat. Keep this in step with `--rw-chart`.
 */
const TV_DARK_SURFACE = '#0f0f0f'

const TV_HAIRLINE_FALLBACK_FROM_BOTTOM_PX = 100
const TV_HAIRLINE_SEARCH_MAX_FROM_BOTTOM_PX = 160

/** Locate plot/time-axis hairline via time-label DOM (e.g. "22:55"). */
function detectHairlineViaTimeLabels(
  doc: Document,
  hostBottom: number,
): number | null {
  const timeRe = /^\d{1,2}:\d{2}(:\d{2})?$/
  let best: number | null = null
  const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let node: Node | null = walk.nextNode()
  let checked = 0
  while (node && checked < 400) {
    checked++
    const text = (node.textContent || '').trim()
    if (!timeRe.test(text)) {
      node = walk.nextNode()
      continue
    }
    let el: HTMLElement | null = node.parentElement
    // Climb to the wide time-axis strip — its top edge is the hairline.
    for (let i = 0; el && i < 8; i++) {
      const r = el.getBoundingClientRect()
      const fromBottom = Math.round(hostBottom - r.top)
      if (
        r.width >= 200 &&
        r.height >= 18 &&
        r.height <= 90 &&
        fromBottom >= 40 &&
        fromBottom <= TV_HAIRLINE_SEARCH_MAX_FROM_BOTTOM_PX
      ) {
        if (best == null || fromBottom > best) best = fromBottom
      }
      el = el.parentElement
    }
    node = walk.nextNode()
  }
  return best
}

/** Sample a canvas row for a near-continuous non-background horizontal (axis border). */
function canvasRowLooksLikeHairline(
  ctx: CanvasRenderingContext2D,
  y: number,
  width: number,
  theme: 'light' | 'dark',
): boolean {
  const w = Math.min(width, 640)
  const step = Math.max(1, Math.floor(w / 160))
  let hits = 0
  const samples = Math.floor(w / step)
  try {
    const data = ctx.getImageData(0, y, w, 1).data
    for (let i = 0; i < samples; i++) {
      const x = i * step
      const o = x * 4
      const r = data[o] ?? 0
      const g = data[o + 1] ?? 0
      const b = data[o + 2] ?? 0
      const a = data[o + 3] ?? 0
      if (a < 20) continue
      if (theme === 'light') {
        // Not near-white — gray / ClearType pink-cyan fringe
        if (r < 248 || g < 248 || b < 248) hits++
      } else {
        // Not near pane bg #131722
        if (r > 30 || g > 35 || b > 45) hits++
      }
    }
  } catch {
    return false
  }
  return hits >= samples * 0.55
}

let hairlineCache: { at: number; fromBottom: number; key: string } | null = null

/** Find hairline Y as distance from host bottom by scanning large 2D TV canvases. */
function detectHairlineFromHostBottom(
  doc: Document,
  hostRect: DOMRect,
  theme: 'light' | 'dark',
): number | null {
  const key = `${Math.round(hostRect.width)}x${Math.round(hostRect.height)}:${theme}`
  if (hairlineCache && hairlineCache.key === key && Date.now() - hairlineCache.at < 2000) {
    return hairlineCache.fromBottom
  }
  let bestFromBottom: number | null = null
  for (const canvas of doc.querySelectorAll('canvas')) {
    const r = canvas.getBoundingClientRect()
    if (r.width < 200 || r.height < 100) continue
    // Need a canvas that reaches near the host bottom (plot+axis combined).
    if (hostRect.bottom - r.bottom > 8) continue
    // WebGL canvases have no 2d context — skip quietly.
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d', { willReadFrequently: true })
    } catch {
      ctx = null
    }
    if (!ctx) continue
    const scaleY = canvas.height / r.height
    const scaleX = canvas.width / r.width
    if (!Number.isFinite(scaleY) || scaleY <= 0) continue
    // Scan upward from bottom ~12px through ~120px of CSS pixels.
    const yCssMin = 8
    const yCssMax = Math.min(Math.floor(r.height * 0.35), TV_HAIRLINE_SEARCH_MAX_FROM_BOTTOM_PX)
    for (let yCss = yCssMin; yCss <= yCssMax; yCss++) {
      const yPx = Math.min(canvas.height - 1, Math.max(0, Math.round((r.height - yCss) * scaleY)))
      const bitW = Math.min(canvas.width, Math.round(r.width * scaleX))
      if (!canvasRowLooksLikeHairline(ctx, yPx, bitW, theme)) continue
      const fromBottom = Math.round(hostRect.bottom - (r.bottom - yCss))
      if (fromBottom < 20 || fromBottom > TV_HAIRLINE_SEARCH_MAX_FROM_BOTTOM_PX) continue
      if (bestFromBottom == null || fromBottom > bestFromBottom) {
        bestFromBottom = fromBottom
      }
      break
    }
  }
  if (bestFromBottom != null) {
    hairlineCache = { at: Date.now(), fromBottom: bestFromBottom, key }
  }
  return bestFromBottom
}

/** Main plot clip insets + iframe horizontal offset for time-scale coordinates. */
function measureTvPlotLayout(
  mount: HTMLElement,
  hostEl: HTMLElement,
  theme: TvTheme = 'light',
): {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  /** Main plot canvas left edge relative to chart host (time-scale X origin). */
  plotOffsetX: number
  iframeOffsetX: number
} | null {
  const doc = tvIframeDocument(mount)
  if (!doc) return null
  const hostRect = hostEl.getBoundingClientRect()
  const iframe = mount.querySelector('iframe')
  const iframeRect = iframe?.getBoundingClientRect()
  const iframeOffsetX = iframeRect ? Math.round(iframeRect.left - hostRect.left) : 0

  let best: DOMRect | null = null
  let bestArea = 0
  /** Highest short-canvas top in the bottom band (= time-axis top / hairline). */
  let hairlineFromHostBottom: number | null = null
  const hostW = Math.max(1, hostRect.width)
  const maxPlotLeft = hostRect.left + hostW * 0.35

  for (const canvas of doc.querySelectorAll('canvas')) {
    const r = canvas.getBoundingClientRect()
    if (r.width < 120) continue
    const fromBottom = hostRect.bottom - r.top
    // Short strips in the bottom toolbar/time-axis zone.
    if (
      r.height >= 14 &&
      r.height <= 90 &&
      fromBottom >= 20 &&
      fromBottom <= TV_HAIRLINE_SEARCH_MAX_FROM_BOTTOM_PX
    ) {
      const topInset = Math.round(fromBottom)
      // Prefer the *largest* inset (time-axis top sits above the bottom toolbar).
      if (hairlineFromHostBottom == null || topInset > hairlineFromHostBottom) {
        hairlineFromHostBottom = topInset
      }
    }
    if (r.height < 80) continue
    // Skip canvases that start too far right — they are not the main price pane and
    // produce a huge plotOffsetX that pins scissors picks to the leftmost candle.
    if (r.left > maxPlotLeft) continue
    const area = r.width * r.height
    if (area > bestArea) {
      bestArea = area
      best = r
    }
  }

  // Prefer DOM time-axis strip (label climb) — most reliable vs WebGL canvases.
  const viaLabels = detectHairlineViaTimeLabels(doc, hostRect.bottom)
  if (viaLabels != null) {
    hairlineFromHostBottom = viaLabels
  } else {
    const scanned = detectHairlineFromHostBottom(doc, hostRect, theme)
    if (scanned != null) hairlineFromHostBottom = scanned
  }

  if (!best) {
    const fallbackBottom = hairlineFromHostBottom ?? TV_HAIRLINE_FALLBACK_FROM_BOTTOM_PX
    return {
      top: 0,
      bottom: fallbackBottom,
      left: iframeOffsetX,
      right: 56,
      width: 0,
      plotOffsetX: iframeOffsetX,
      iframeOffsetX,
    }
  }
  const plotOffsetX = Math.round(best.left - hostRect.left)
  const plotWidth = Math.round(best.width)
  let right = Math.max(0, Math.round(hostRect.width - plotOffsetX - plotWidth))
  // The main canvas often spans the price scale, which reports a 0 right inset and lets the
  // replay wash paint over the price ladder. A tall, narrow canvas flush to the host's right
  // edge is that scale — keep the wash to its left.
  let scaleInset: number | null = null
  for (const canvas of doc.querySelectorAll('canvas')) {
    const r = canvas.getBoundingClientRect()
    if (r.height < 100 || r.width < 40 || r.width > 180) continue
    const gapFromHostRight = hostRect.right - r.right
    if (gapFromHostRight < -4 || gapFromHostRight > 28) continue
    const inset = Math.round(hostRect.right - r.left)
    if (scaleInset == null || inset > scaleInset) scaleInset = inset
  }
  if (scaleInset != null) right = Math.max(right, scaleInset)
  const canvasBottom = Math.max(0, Math.round(hostRect.bottom - best.bottom))
  const bottom =
    hairlineFromHostBottom != null
      ? hairlineFromHostBottom
      : canvasBottom >= 40
        ? canvasBottom
        : TV_HAIRLINE_FALLBACK_FROM_BOTTOM_PX
  return {
    top: Math.max(0, Math.round(best.top - hostRect.top)),
    bottom,
    left: plotOffsetX,
    right,
    width: plotWidth,
    plotOffsetX,
    iframeOffsetX,
  }
}

function headerTooltip(el: Element): string {
  return (
    el.getAttribute('title') ??
    el.getAttribute('aria-label') ??
    el.getAttribute('data-tooltip') ??
    ''
  ).toLowerCase()
}

function headerToolbarSlot(el: HTMLElement): HTMLElement {
  let slot: HTMLElement = el
  for (let i = 0; i < 4; i++) {
    const parent = slot.parentElement
    if (!parent) break
    if (parent.childElementCount === 1) {
      slot = parent
      continue
    }
    break
  }
  return slot
}

/**
 * TradingView mirrors the header into hidden `fake-*` toolbars to measure overflow,
 * so a plain query returns clones before the real control. Every header lookup must
 * skip them or we end up styling and reordering invisible copies.
 */
function isInsideFakeHeaderPanel(el: HTMLElement): boolean {
  if (el.closest('[data-is-fake-main-panel="true"]')) return true
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    for (const token of node.classList) {
      if (token.startsWith('fake-') || token === 'fake') return true
    }
  }
  return false
}

function realHeaderNodes<T extends HTMLElement>(doc: Document, selector: string): T[] {
  return Array.from(doc.querySelectorAll<T>(selector)).filter((node) => !isInsideFakeHeaderPanel(node))
}

/**
 * TradingView pairs every `createButton()` with its own group *and* a leading separator.
 * We relocate the groups elsewhere in the row, which leaves those separators behind as
 * stray vertical pipes — one per custom button, either trailing at the end of the row or
 * doubled up against the separator of whatever now follows. Hide a separator that has no
 * visible control after it, and any that immediately follows another separator.
 */
function hideStrayHeaderSeparators(doc: Document) {
  const isSeparator = (el: Element) => el.matches('[class*="separatorWrap-"]')
  const visibleControlIn = (el: HTMLElement): boolean => {
    const control = el.matches('button, [role="button"], [data-rw-tv-btn]')
      ? el
      : el.querySelector<HTMLElement>('button, [role="button"], [data-rw-tv-btn]')
    if (!control) return false
    const rect = control.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0
  }

  for (const wrap of realHeaderNodes<HTMLElement>(doc, '[class*="separatorWrap-"]')) {
    let hasControlAfter = false
    for (let sib = wrap.nextElementSibling; sib; sib = sib.nextElementSibling) {
      if (isSeparator(sib)) continue
      if (!visibleControlIn(sib as HTMLElement)) continue
      hasControlAfter = true
      break
    }

    let followsSeparator = false
    for (let sib = wrap.previousElementSibling; sib; sib = sib.previousElementSibling) {
      const el = sib as HTMLElement
      if (isSeparator(el)) {
        // A hidden one is already collapsed, so keep looking past it.
        if (el.style.display === 'none') continue
        followsSeparator = true
        break
      }
      if (!visibleControlIn(el)) continue
      break
    }

    wrap.style.display = hasControlAfter && !followsSeparator ? '' : 'none'
  }
}

function findIndicatorTemplateAnchor(doc: Document): HTMLElement | null {
  const nodes = realHeaderNodes(
    doc,
    '[data-tooltip], [title], [aria-label], button, [role="button"], .apply-common-tooltip',
  )
  for (const node of nodes) {
    const tip = headerTooltip(node)
    if (tip.includes('indicator template') || tip.includes('study template')) {
      return headerToolbarSlot(node)
    }
  }
  return null
}

/**
 * TradingView's own "Indicators" control. The tooltip wording drifts between builds
 * ("Indicators", "Indicators, metrics and strategies"), and "Indicator templates" sits
 * right next to it in the same row, so matches carrying "template" are rejected.
 */
function findIndicatorsAnchor(doc: Document): HTMLElement | null {
  for (const name of ['open-indicators-dialog', 'header-toolbar-indicators', 'indicators']) {
    const node = realHeaderNodes<HTMLElement>(doc, `[data-name="${name}"]`)[0]
    if (node) return headerToolbarSlot(node)
  }
  const nodes = realHeaderNodes<HTMLElement>(
    doc,
    '[data-tooltip], [title], [aria-label], button, [role="button"], .apply-common-tooltip',
  )
  for (const node of nodes) {
    const tip = headerTooltip(node)
    if (!tip.includes('indicator') || tip.includes('template')) continue
    return headerToolbarSlot(node)
  }
  for (const node of nodes) {
    if (node.textContent?.trim().toLowerCase() === 'indicators') return headerToolbarSlot(node)
  }
  return null
}

function findHeaderButtonByText(doc: Document, text: string): HTMLElement | null {
  const want = text.trim().toLowerCase()
  for (const node of realHeaderNodes(doc, 'button, [role="button"], .apply-common-tooltip')) {
    const label = node.textContent?.trim().toLowerCase() ?? ''
    if (label === want) return headerToolbarSlot(node)
  }
  return null
}

function findHeaderButtonByTitle(doc: Document, title: string): HTMLElement | null {
  const want = title.trim().toLowerCase()
  for (const node of realHeaderNodes(
    doc,
    'button, [role="button"], .apply-common-tooltip, [data-tooltip]',
  )) {
    if (headerTooltip(node) === want) return headerToolbarSlot(node)
  }
  return null
}

/**
 * Right-side utility icons in TV header order. Quick search comes first so custom
 * buttons land just left of the magnifier; the left symbol field also reports a
 * "symbol search" tooltip, so it is deliberately excluded here.
 */
const RIGHT_UTILITY_TOOLTIP_GROUPS = [
  ['quick search'],
  ['chart settings', 'manage chart settings'],
  ['take a snapshot', 'snapshot'],
  ['fullscreen mode', 'fullscreen'],
]

const RIGHT_UTILITY_DATA_NAMES = [
  'quick-search',
  'header-toolbar-quick-search',
  'chart-properties',
  'header-toolbar-properties',
  'take-snapshot',
  'header-toolbar-screenshot',
  'fullscreen',
  'header-toolbar-fullscreen',
]

function tvHeaderRoot(doc: Document): HTMLElement | null {
  return (
    doc.querySelector<HTMLElement>('#header-toolbar') ??
    doc.querySelector<HTMLElement>('.layout__area--top') ??
    null
  )
}

/**
 * Leftmost built-in icon in the header's right-hand utility cluster. Falls back to
 * geometry because tooltip text and data-name attributes vary across library builds.
 */
function findFirstRightUtilityAnchor(
  doc: Document,
  exclude?: HTMLElement | HTMLElement[] | null,
): HTMLElement | null {
  const excluded = exclude ? (Array.isArray(exclude) ? exclude : [exclude]) : []
  const excludes = (node: HTMLElement) =>
    excluded.some((ex) => ex === node || ex.contains(node) || node.contains(ex))

  for (const name of RIGHT_UTILITY_DATA_NAMES) {
    const node = realHeaderNodes(doc, `[data-name="${name}"]`).find((n) => !excludes(n))
    if (node) return headerToolbarSlot(node)
  }

  const nodes = realHeaderNodes<HTMLElement>(
    doc,
    'button, [role="button"], .apply-common-tooltip, [data-tooltip]',
  ).filter((node) => !excludes(node))

  for (const group of RIGHT_UTILITY_TOOLTIP_GROUPS) {
    for (const node of nodes) {
      const tip = headerTooltip(node)
      if (!tip) continue
      if (group.some((n) => tip.includes(n))) return headerToolbarSlot(node)
    }
  }

  const header = tvHeaderRoot(doc)
  if (!header) return null
  const headerRect = header.getBoundingClientRect()
  if (headerRect.width <= 0) return null
  const rightThreshold = headerRect.left + headerRect.width * 0.55
  let best: { node: HTMLElement; left: number } | null = null
  for (const node of nodes) {
    if (!header.contains(node)) continue
    const rect = node.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    if (rect.left < rightThreshold) continue
    if (!best || rect.left < best.left) best = { node, left: rect.left }
  }
  return best ? headerToolbarSlot(best.node) : null
}

/**
 * Paints into the slot ancestor, which replaces its children — so `el` itself may be
 * detached here. Returns the live slot so callers bind handlers to that, not to `el`.
 */
function applyIconHeaderButton(el: HTMLElement, iconHtml: string, title: string, id: string): HTMLElement {
  const slot = headerToolbarSlot(el)
  slot.classList.add('rw-tv-header-btn', 'rw-tv-header-btn--icon')
  if (id === 'sessions') {
    slot.classList.add('rw-tv-header-btn--sessions')
    if (slot.ownerDocument) ensureSessionHeaderCss(slot.ownerDocument)
  }
  if (id === 'theme') {
    // Opts into TradingView's own tooltip (dark pill under the button) instead of the
    // browser's native one; its handler is delegated, so `title` is all it needs.
    slot.classList.add('apply-common-tooltip')
    if (slot.ownerDocument) ensureThemeHeaderCss(slot.ownerDocument)
  }
  if (id === 'layout') {
    // Icon + name + chevron, so it needs to grow past the square icon-button box.
    slot.classList.add('rw-tv-header-btn--layout', 'apply-common-tooltip')
  }
  slot.dataset.rwTvBtn = id
  slot.innerHTML = iconHtml
  slot.setAttribute('title', title)
  slot.setAttribute('aria-label', title)
  return slot
}

/** Paint target for TV text header buttons (the clickable node, not an empty wrapper). */
function resolveHeaderButtonPaintTarget(el: HTMLElement): HTMLElement {
  if (el.matches('button, [role="button"]')) return el
  const innerBtn = el.querySelector<HTMLElement>('button, [role="button"]')
  if (innerBtn) return innerBtn
  if (el.classList.contains('apply-common-tooltip')) return el
  const tip = el.querySelector<HTMLElement>('.apply-common-tooltip')
  if (tip) return tip
  for (const node of el.querySelectorAll<HTMLElement>('div, span, a')) {
    const t = node.textContent?.trim()
    if (t === 'Replay' || t === '◁◁ Replay' || t === '<< Replay' || t.endsWith('Replay') || t === 'Backtest') {
      return (node.closest('button, [role="button"], .apply-common-tooltip') as HTMLElement | null) ?? node
    }
  }
  return el
}

const headerButtonActiveState = new Map<string, boolean>()
const headerButtonFaceWatchers = new Map<string, MutationObserver>()
const headerButtonLatestHtml = new Map<string, string>()
/** Icon-button slots that already carry a click handler (TV re-mounts them on rebuild). */
const iconHeaderButtonBoundSlots = new WeakSet<HTMLElement>()

const REPLAY_HEADER_CSS_ID = 'rw-tv-replay-header-css'
const GOTO_HEADER_CSS_ID = 'rw-tv-goto-header-css'
const SESSION_HEADER_CSS_ID = 'rw-tv-session-header-css'
const THEME_HEADER_CSS_ID = 'rw-tv-theme-header-css'
const AXIS_HAIRLINE_KILL_CSS_ID = 'rw-tv-axis-hairline-kill-css'
const INDICATORS_DIALOG_CSS_ID = 'rw-tv-indicators-dialog-css'
const TV_BACK_PAD_CSS_ID = 'rw-tv-back-pad-css'

/** Purge leftover white axis-cover strips (clipped “Chart by TradingView” / “Keep drawing”). */
function removeStaleAxisHairlineCovers(mount?: HTMLElement | null) {
  try {
    document.querySelectorAll('[data-rw-axis-hairline-cover], #rw-tv-axis-hairline-cover').forEach((el) => {
      el.remove()
    })
  } catch {
    /* ignore */
  }
  if (!mount) return
  try {
    const doc = tvIframeDocument(mount)
    if (!doc) return
    doc.querySelectorAll('#rw-tv-axis-hairline-cover, [data-rw-axis-hairline-cover]').forEach((el) => {
      el.remove()
    })
    let style = doc.getElementById(AXIS_HAIRLINE_KILL_CSS_ID) as HTMLStyleElement | null
    if (!style) {
      style = doc.createElement('style')
      style.id = AXIS_HAIRLINE_KILL_CSS_ID
      ;(doc.head ?? doc.documentElement).appendChild(style)
    }
    style.textContent = `
#rw-tv-axis-hairline-cover,
[data-rw-axis-hairline-cover],
[id*="axis-hairline-cover"] {
  display: none !important;
  visibility: hidden !important;
  opacity: 0 !important;
  height: 0 !important;
  max-height: 0 !important;
  pointer-events: none !important;
}
`
  } catch {
    /* ignore */
  }
}

/** Inject Replay header CSS into the TV iframe (custom_css_url can lag / miss). */
function ensureReplayHeaderCss(doc: Document) {
  let style = doc.getElementById(REPLAY_HEADER_CSS_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = REPLAY_HEADER_CSS_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  style.textContent = `
.rw-tv-header-btn--replay.rw-tv-header-btn--text:not(.rw-tv-header-btn--active),
[data-rw-tv-btn="replay"].rw-tv-header-btn--text:not(.rw-tv-header-btn--active) {
  background: #f0f3fa !important;
  background-color: #f0f3fa !important;
  color: #131722 !important;
  border-radius: 8px !important;
}
.rw-tv-header-btn--replay.rw-tv-header-btn--active,
[data-rw-tv-btn="replay"].rw-tv-header-btn--active,
[data-rw-tv-btn="replay"].rw-tv-header-btn.rw-tv-header-btn--active {
  background: #131722 !important;
  background-color: #131722 !important;
  color: #ffffff !important;
  border-radius: 8px !important;
  opacity: 1 !important;
}
.rw-tv-header-btn--replay.rw-tv-header-btn--active .rw-tv-header-btn__label,
[data-rw-tv-btn="replay"].rw-tv-header-btn--active .rw-tv-header-btn__label {
  color: #ffffff !important;
}
/* Label already includes ◁◁ — do not draw a second CSS icon. */
.rw-tv-header-btn--replay.rw-tv-header-btn--text::before,
[data-rw-tv-btn="replay"].rw-tv-header-btn--text::before {
  content: none !important;
  display: none !important;
}
/* Beside the open trade panel the header is narrower: these two go icon-only (their names
   stay in the tooltips) so Settings, Fullscreen and Snapshot are not pushed off the end. */
@media (max-width: 1110px) {
  #header-toolbar-indicators .js-button-text,
  .rw-tv-layout-chip__name {
    display: none !important;
  }
}
`
}

/**
 * Give injected text buttons the same hover highlight as the header's right-side
 * utility icons (Quick Search). Those use `--tv-toolbar-explicit-hover-*` with a
 * full-bleed 8px radius, while the header row defaults text buttons to a 6px
 * radius inset by 2px — hence the mismatch. Setting the tokens on the button also
 * re-geometries TradingView's own highlight, so both paths agree.
 */
function ensureGoToHeaderCss(doc: Document) {
  let style = doc.getElementById(GOTO_HEADER_CSS_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = GOTO_HEADER_CSS_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  style.textContent = `
[data-rw-tv-btn="goto"].rw-tv-header-btn {
  --tv-toolbar-explicit-hover-border-radius: 8px;
  --tv-toolbar-explicit-hover-margin: 0px;
  position: relative !important;
  z-index: 0 !important;
  height: 34px !important;
  min-height: 34px !important;
}
[data-rw-tv-btn="goto"].rw-tv-header-btn::before {
  content: '';
  display: block;
  position: absolute;
  top: var(--tv-toolbar-explicit-hover-margin, 0px);
  bottom: var(--tv-toolbar-explicit-hover-margin, 0px);
  inset-inline-start: var(--tv-toolbar-explicit-hover-margin, 0px);
  inset-inline-end: var(--tv-toolbar-explicit-hover-margin, 0px);
  border-radius: var(--tv-toolbar-explicit-hover-border-radius, 8px);
  background-color: transparent;
  pointer-events: none;
  z-index: -1;
}
[data-rw-tv-btn="goto"].rw-tv-header-btn:hover::before,
[data-rw-tv-btn="goto"].rw-tv-header-btn[aria-expanded="true"]::before,
[data-rw-tv-btn="goto"].rw-tv-header-btn--goto-open::before {
  background-color: var(
    --tv-color-toolbar-button-background-hover,
    var(--color-toolbar-button-background-hover, #f0f3fa)
  );
}
/* The ::before carries the highlight — don't dim the label on top of it. */
[data-rw-tv-btn="goto"].rw-tv-header-btn:hover { opacity: 1 !important; }
`
}

/** Mirrors the theme toggle's hover pill from `tv-header-overrides.css`, for when that sheet lags. */
function ensureThemeHeaderCss(doc: Document) {
  let style = doc.getElementById(THEME_HEADER_CSS_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = THEME_HEADER_CSS_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  style.textContent = `
[data-rw-tv-btn="theme"].rw-tv-header-btn {
  position: relative !important;
  z-index: 0 !important;
  min-width: 38px !important;
  height: 38px !important;
}
[data-rw-tv-btn="theme"].rw-tv-header-btn::before {
  content: '';
  position: absolute;
  inset: var(--tv-toolbar-explicit-hover-margin, 2px);
  border-radius: var(--tv-toolbar-explicit-hover-border-radius, 6px);
  background-color: transparent;
  pointer-events: none;
  z-index: -1;
}
[data-rw-tv-btn="theme"].rw-tv-header-btn:hover::before,
[data-rw-tv-btn="theme"].rw-tv-header-btn:active::before {
  background-color: var(
    --tv-color-toolbar-button-background-hover,
    var(--color-toolbar-button-background-hover, #f0f3fa)
  );
}
[data-rw-tv-btn="theme"].rw-tv-header-btn.rw-tv-header-btn--icon:hover {
  opacity: 1 !important;
  color: var(--tv-color-toolbar-button-text-hover, var(--color-toolbar-button-text-hover, inherit)) !important;
}
`
}

function ensureSessionHeaderCss(doc: Document) {
  let style = doc.getElementById(SESSION_HEADER_CSS_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = SESSION_HEADER_CSS_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  style.textContent = `
[data-rw-tv-btn="sessions"] {
  display: inline-flex !important;
  align-items: center !important;
  gap: 2px !important;
  padding: 0 8px !important;
  min-width: auto !important;
  height: 28px !important;
  line-height: 0 !important;
  cursor: pointer !important;
  background: transparent !important;
}
[data-rw-tv-btn="sessions"]:hover { opacity: 1 !important; }
.rw-tv-sessions { display: inline-flex; align-items: center; }
.rw-tv-volume {
  display: inline-flex; align-items: center; gap: 5px; height: 24px; margin-left: 2px;
  padding: 0 6px 0 7px; box-sizing: border-box; border: 1px solid #d6d9df;
  border-radius: 999px; color: #434651;
  font-family: var(--rw-tv-header-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  font-size: 12px; font-weight: 500; line-height: 20px; letter-spacing: 0; white-space: nowrap;
}
.rw-tv-volume:hover,
.rw-tv-volume[data-expanded="true"] { border-color: #b6bac1; }
.rw-tv-volume__dot {
  width: 9px; height: 9px; flex: 0 0 9px; border-radius: 50%; background: #cc2b7a;
}
.rw-tv-volume[data-level="medium"] .rw-tv-volume__dot { background: #f2b705; }
.rw-tv-volume[data-level="high"] .rw-tv-volume__dot { background: #36b84a; }
.rw-tv-volume__chev {
  display: inline-flex; flex: 0 0 auto; margin-left: -1px; opacity: 0.75;
  transition: transform 120ms ease;
}
.rw-tv-volume__chev svg { display: block; width: 12px; height: 12px; }
.rw-tv-volume[data-expanded="true"] .rw-tv-volume__chev { transform: rotate(180deg); }
html.theme-dark .rw-tv-volume { border-color: #434651; color: #d1d4dc; }
html.theme-dark .rw-tv-volume:hover,
html.theme-dark .rw-tv-volume[data-expanded="true"] { border-color: #5d606b; }
[data-rw-tv-btn="layout"] {
  display: inline-flex !important;
  align-items: center !important;
  padding: 0 6px !important;
  min-width: auto !important;
  height: 28px !important;
  background: transparent !important;
}
/* TradingView zeroes line-height on header buttons, which drops the chevron out of the text
   baseline and onto the name. Laying the three targets out as a single no-wrap flex row keeps
   them on one line regardless of how long the layout name is. */
.rw-tv-layout-chip {
  display: inline-flex; align-items: center; flex-wrap: nowrap; gap: 2px;
  max-width: 230px; min-width: 0;
  font-family: var(--rw-tv-header-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  font-size: 13px; font-weight: 500; line-height: 20px;
}
.rw-tv-layout-chip__ico,
.rw-tv-layout-chip__chev {
  display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center;
  width: 22px; height: 22px; border-radius: 5px; cursor: pointer;
}
.rw-tv-layout-chip__ico svg { display: block; width: 18px; height: 18px; }
.rw-tv-layout-chip__chev svg { display: block; width: 14px; height: 14px; }
.rw-tv-layout-chip__ico:hover,
.rw-tv-layout-chip__chev:hover { background-color: rgba(19, 23, 34, 0.09); }
html.theme-dark .rw-tv-layout-chip__ico:hover,
html.theme-dark .rw-tv-layout-chip__chev:hover { background-color: rgba(255, 255, 255, 0.14); }
/* Shrinks and ellipsises instead of pushing the chevron off the end of the slot. */
.rw-tv-layout-chip__name {
  flex: 0 1 auto; min-width: 0; padding: 0 1px; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; cursor: default;
}
.rw-tv-layout-chip__dirty {
  width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%; background: #2962ff;
}
`
}

/** Technicals list: SCRIPT NAME | Developer | Rating columns + Built-in / — cells. */
function ensureIndicatorsDialogCss(doc: Document) {
  let style = doc.getElementById(INDICATORS_DIALOG_CSS_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = INDICATORS_DIALOG_CSS_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  /* Do NOT override TV row display — that breaks star/title layout.
   * Default 480px; was 720px (+50%); now −25% of that → 540px. */
  style.textContent = `
[class*="dialogLibrary"],
[data-name="insert-indicator-dialog"],
[data-name="indicators-dialog"],
.dialog-UAy2ZKyS {
  width: 540px !important;
  max-width: min(540px, 96vw) !important;
}
@media (max-width: 540px) {
  [class*="dialogLibrary"],
  [data-name="insert-indicator-dialog"],
  [data-name="indicators-dialog"],
  .dialog-UAy2ZKyS {
    width: 96vw !important;
    max-width: 96vw !important;
  }
}
.rw-ind-col-head {
  position: relative !important;
  display: block !important;
  width: 100% !important;
  box-sizing: border-box !important;
  min-height: 34px !important;
  margin: 0 !important;
  padding: 8px 12px !important;
  font-family: -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif !important;
}
.rw-ind-col-head__fav {
  display: none !important;
}
.rw-ind-col-head__name,
.rw-ind-col-head__dev,
.rw-ind-col-head__rating {
  position: absolute !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
  font-size: 11px !important;
  font-weight: 600 !important;
  letter-spacing: 0.04em !important;
  text-transform: uppercase !important;
  color: #787b86 !important;
  line-height: 16px !important;
  white-space: nowrap !important;
  margin: 0 !important;
  padding: 0 !important;
}
/* Default ≈ star gutter; JS overwrites with measured title X */
.rw-ind-col-head__name {
  left: 52px !important;
}
.rw-ind-col-head__dev {
  /* Sit in mid column (after script names), not flush to Rating */
  left: 56% !important;
  right: auto !important;
}
.rw-ind-col-head__rating {
  right: 12px !important;
  left: auto !important;
  width: 56px !important;
  text-align: right !important;
}
.rw-ind-tech-row.container-WeNdU0sq {
  position: relative !important;
}
.rw-ind-dev,
.rw-ind-rating {
  position: absolute !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif !important;
  font-size: 13px !important;
  font-weight: 400 !important;
  line-height: 18px !important;
  color: #787b86 !important;
  white-space: nowrap !important;
  pointer-events: none !important;
}
.rw-ind-dev {
  left: 56% !important;
  right: auto !important;
  max-width: 100px !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}
.rw-ind-rating {
  right: 12px !important;
  width: 56px !important;
  text-align: right !important;
}
/* Hide native lone SCRIPT NAME so only our aligned header shows */
.rw-ind-hide-native-script-head {
  display: none !important;
}
html.theme-dark .rw-ind-col-head__name,
html.theme-dark .rw-ind-col-head__dev,
html.theme-dark .rw-ind-col-head__rating,
html.theme-dark .rw-ind-dev,
html.theme-dark .rw-ind-rating {
  color: #787b86 !important;
}
`
}

/** Left edge of the first text glyph inside an element. */
function textStartLeft(el: HTMLElement): number {
  try {
    const doc = el.ownerDocument
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node: Node | null = walker.nextNode()
    while (node) {
      if ((node.textContent || '').trim().length > 0) {
        const range = doc.createRange()
        const text = node.textContent || ''
        const offset = text.search(/\S/)
        range.setStart(node, Math.max(0, offset))
        range.setEnd(node, Math.max(0, offset) + 1)
        const rect = range.getBoundingClientRect()
        if (rect.left || rect.width) return rect.left
      }
      node = walker.nextNode()
    }
  } catch {
    /* fall through */
  }
  return el.getBoundingClientRect().left
}

/** Find the visible indicator title node in a Technicals row (after the star). */
function findRowTitleEl(row: HTMLElement): HTMLElement | null {
  const main = row.querySelector('[class*="main-"]') as HTMLElement | null
  if (!main) return null
  const labeled = main.querySelector('[data-label]') as HTMLElement | null
  if (labeled) return labeled
  const leaves = [...main.querySelectorAll('span, div, a')].filter((el) => {
    if (el.childElementCount > 0) return false
    const t = (el.textContent || '').trim()
    return t.length >= 3 && t.toLowerCase() !== 'built-in' && t !== '—'
  }) as HTMLElement[]
  return leaves[0] ?? main
}

/** Pin SCRIPT NAME so its S lines up with the first title character (e.g. 5). */
function syncIndicatorsColHead(bar: HTMLElement, row: HTMLElement) {
  const titleEl = findRowTitleEl(row)
  const nameHead = bar.querySelector('.rw-ind-col-head__name') as HTMLElement | null
  if (!titleEl || !nameHead) return

  const barLeft = bar.getBoundingClientRect().left
  let titleLeft = textStartLeft(titleEl)

  // If favorite star is present, never place the header left of the title after it.
  const fav = row.querySelector('[class*="favorite"]') as HTMLElement | null
  if (fav) {
    const favRight = fav.getBoundingClientRect().right
    titleLeft = Math.max(titleLeft, favRight + 4)
  }

  const left = Math.max(0, Math.round(titleLeft - barLeft))
  nameHead.style.setProperty('left', `${left}px`, 'important')
  nameHead.style.setProperty('right', 'auto', 'important')
}

const INDICATORS_DIALOG_LABEL_OBS = 'rwTvIndLabelObs'

function indicatorsDialogRoots(doc: Document): Element[] {
  // Keep this selector cheap — never scan every h3/span/div. A full-document walk
  // on each MutationObserver tick freezes the TV iframe while the chart boots.
  return [
    ...doc.querySelectorAll(
      '.dialogLibrary-I087YV6b, [data-name="insert-indicator-dialog"], [data-name="indicators-dialog"], [class*="dialogLibrary"]',
    ),
  ]
}

function isLeafLabel(el: Element, want: string): boolean {
  if (el.childElementCount > 0) return false
  return (el.textContent?.trim() ?? '').toUpperCase() === want
}

/** Technicals: inject Developer/Rating headers + cells. Community: rename Author/Boosts. */
function ensureIndicatorsDialogColumnLabels(doc: Document) {
  const rewrite = () => {
    const roots = indicatorsDialogRoots(doc)
    // Chart boot mutates the iframe constantly — bail unless the Indicators dialog is open.
    if (!roots.length) return
    for (const root of roots) {
      let el: HTMLElement | null = root as HTMLElement
      let dialogEl: HTMLElement | null = null
      while (el) {
        const name = el.getAttribute('data-name') ?? ''
        const cls = typeof el.className === 'string' ? el.className : ''
        if (
          el.getAttribute('role') === 'dialog' ||
          name.includes('indicator') ||
          /dialogLibrary|dialog-[A-Za-z0-9]{6,}/.test(cls)
        ) {
          dialogEl = el
        }
        el = el.parentElement
      }
      dialogEl = dialogEl || (root as HTMLElement)
      dialogEl.style.setProperty('width', '540px', 'important')
      dialogEl.style.setProperty('max-width', 'min(540px, 96vw)', 'important')
      dialogEl.style.setProperty('min-width', 'min(540px, 96vw)', 'important')
      root.querySelectorAll('h3, span, div, th, td').forEach((el) => {
        if (el.childElementCount > 0) return
        if (el.classList.contains('rw-ind-dev') || el.classList.contains('rw-ind-rating')) return
        if (el.classList.contains('rw-ind-col-head__name') || el.classList.contains('rw-ind-col-head__dev') || el.classList.contains('rw-ind-col-head__rating')) return
        const key = (el.textContent?.trim() ?? '').toUpperCase()
        if (key === 'AUTHOR') el.textContent = 'Developer'
        else if (key === 'BOOSTS' || key === 'BOOST') el.textContent = 'Rating'
      })

      // Insert SCRIPT NAME | Developer | Rating header above the Technicals list.
      const scriptHeads = [...root.querySelectorAll('h3, span, div')].filter((el) =>
        isLeafLabel(el, 'SCRIPT NAME'),
      )
      for (const head of scriptHeads) {
        if (head.closest('.rw-ind-col-head') || head.closest('.container-WeNdU0sq')) continue
        head.classList.add('rw-ind-hide-native-script-head')
        ;(head as HTMLElement).style.setProperty('display', 'none', 'important')
        if (root.querySelector('.rw-ind-col-head')) continue

        const bar = doc.createElement('div')
        bar.className = 'rw-ind-col-head'
        bar.setAttribute('data-rw-ind-cols', '1')
        const favPad = doc.createElement('span')
        favPad.className = 'rw-ind-col-head__fav'
        favPad.setAttribute('aria-hidden', 'true')
        const name = doc.createElement('span')
        name.className = 'rw-ind-col-head__name'
        name.textContent = 'SCRIPT NAME'
        const dev = doc.createElement('span')
        dev.className = 'rw-ind-col-head__dev'
        dev.textContent = 'Developer'
        const rating = doc.createElement('span')
        rating.className = 'rw-ind-col-head__rating'
        rating.textContent = 'Rating'
        bar.append(favPad, name, dev, rating)

        // Mount in the same scroll/list host as rows so widths match.
        const firstRow = root.querySelector(
          '.container-WeNdU0sq, [class*="container-"][class*="WeNd"], [class*="item-"]',
        ) as HTMLElement | null
        const rowParent = firstRow?.parentElement
        if (rowParent && firstRow) {
          rowParent.insertBefore(bar, firstRow)
        } else {
          head.insertAdjacentElement('afterend', bar)
        }
      }

      root.querySelectorAll('.container-WeNdU0sq').forEach((row) => {
        const el = row as HTMLElement
        // Community rows already have author/likes columns.
        if (el.querySelector('[class*="author-"], [class*="likes-"]')) {
          el.classList.remove('rw-ind-tech-row')
          el.querySelectorAll('.rw-ind-dev, .rw-ind-rating').forEach((n) => n.remove())
          return
        }
        el.classList.add('rw-ind-tech-row')
        el.querySelector('.rw-ind-fav-slot')?.remove()
        if (!el.querySelector('.rw-ind-dev')) {
          const dev = doc.createElement('span')
          dev.className = 'rw-ind-dev'
          dev.textContent = 'Built-in'
          el.appendChild(dev)
        }
        if (!el.querySelector('.rw-ind-rating')) {
          const rating = doc.createElement('span')
          rating.className = 'rw-ind-rating'
          rating.textContent = '—'
          el.appendChild(rating)
        }
      })

      const bar = root.querySelector('.rw-ind-col-head') as HTMLElement | null
      const sampleRow = root.querySelector('.rw-ind-tech-row') as HTMLElement | null
      if (bar && sampleRow) {
        const runSync = () => syncIndicatorsColHead(bar, sampleRow)
        requestAnimationFrame(runSync)
        window.setTimeout(runSync, 0)
        window.setTimeout(runSync, 50)
        window.setTimeout(runSync, 150)
        window.setTimeout(runSync, 400)
      }

    }
  }
  rewrite()
  const tagged = doc as Document & { [INDICATORS_DIALOG_LABEL_OBS]?: MutationObserver }
  if (tagged[INDICATORS_DIALOG_LABEL_OBS]) return
  let scheduled = false
  const obs = new MutationObserver(() => {
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      rewrite()
    })
  })
  obs.observe(doc.body ?? doc.documentElement, { childList: true, subtree: true })
  tagged[INDICATORS_DIALOG_LABEL_OBS] = obs
  // Re-sync after dialog layout settles / window.
  window.addEventListener('resize', () => {
    for (const root of indicatorsDialogRoots(doc)) {
      const bar = root.querySelector('.rw-ind-col-head') as HTMLElement | null
      const sampleRow = root.querySelector('.rw-ind-tech-row') as HTMLElement | null
      if (bar && sampleRow) syncIndicatorsColHead(bar, sampleRow)
    }
  })
}

/** Leave room at the left of the TV header for the Tradeneu back-to-dashboard overlay.
 *  Pad must match the toolbar fill — transparent padding showed a grey gutter. */
function ensureTvBackPadCss(doc: Document) {
  let style = doc.getElementById(TV_BACK_PAD_CSS_ID) as HTMLStyleElement | null
  if (!style) {
    style = doc.createElement('style')
    style.id = TV_BACK_PAD_CSS_ID
    ;(doc.head ?? doc.documentElement).appendChild(style)
  }
  style.textContent = `
.layout__area--top {
  padding-left: 34px !important;
  box-sizing: border-box !important;
  background-color: #ffffff !important;
}
/* TradingView's stock dark chrome is #131722; repaint its header and the bottom controls
   bar so the widget matches the one dark surface the rest of the workspace uses. */
html.theme-dark .layout__area--top,
html.theme-dark .chart-controls-bar,
html.theme-dark .layout__area--center,
html.theme-dark .chart-container,
html.theme-dark body {
  background-color: ${TV_DARK_SURFACE} !important;
}
`
}

function applyReplayActiveChrome(el: HTMLElement, active: boolean) {
  const targets = new Set<HTMLElement>([el, headerToolbarSlot(el), resolveHeaderButtonPaintTarget(el)])
  for (const node of targets) {
    node.dataset.rwTvBtn = 'replay'
    node.classList.add('rw-tv-header-btn', 'rw-tv-header-btn--text', 'rw-tv-header-btn--replay')
    node.classList.toggle('rw-tv-header-btn--active', active)
    node.setAttribute('aria-pressed', active ? 'true' : 'false')
    const fg = active ? '#ffffff' : '#131722'
    const bg = active ? '#131722' : '#f0f3fa'
    node.style.setProperty('background', bg, 'important')
    node.style.setProperty('background-color', bg, 'important')
    node.style.setProperty('color', fg, 'important')
    node.style.setProperty('border-radius', '8px', 'important')
    node.style.setProperty('opacity', '1', 'important')
    node.querySelectorAll<HTMLElement>('.rw-tv-header-btn__label').forEach((label) => {
      label.style.setProperty('color', fg, 'important')
    })
  }
}

type TvHeaderTextFont = {
  family: string
  size: string
  weight: string
  lineHeight: string
  letterSpacing: string
}

const TV_HEADER_FONT_FALLBACK: TvHeaderTextFont = {
  family: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
  size: '13px',
  weight: '400',
  lineHeight: '16px',
  letterSpacing: 'normal',
}

let tvHeaderTextFontCache: TvHeaderTextFont | null = null

function innermostTextNode(root: HTMLElement, text: string): HTMLElement {
  const want = text.trim().toLowerCase()
  for (const node of root.querySelectorAll<HTMLElement>('*')) {
    if (node.childElementCount > 0) continue
    if ((node.textContent?.trim().toLowerCase() ?? '') === want) return node
  }
  return root
}

function publishTvHeaderFontVars(font: TvHeaderTextFont, iframeDoc?: Document | null) {
  const roots = [document.documentElement, iframeDoc?.documentElement]
  for (const root of roots) {
    if (!root) continue
    root.style.setProperty('--rw-tv-header-font-family', font.family)
    root.style.setProperty('--rw-tv-header-font-size', font.size)
    root.style.setProperty('--rw-tv-header-font-weight', font.weight)
    root.style.setProperty('--rw-tv-header-line-height', font.lineHeight)
    root.style.setProperty('--rw-tv-header-letter-spacing', font.letterSpacing)
  }
}

/**
 * TradingView's own text button ("Indicators") is the typography reference for injected
 * header controls and their menus. Measuring beats hardcoding — the library changes its
 * font stack between versions, and a stale hardcode reads as a foreign control.
 */
function tvHeaderTextFont(doc: Document | null): TvHeaderTextFont {
  const view = doc?.defaultView
  if (doc && view) {
    const slot = findHeaderButtonByText(doc, 'Indicators')
    if (slot) {
      const cs = view.getComputedStyle(innermostTextNode(slot, 'Indicators'))
      if (cs.fontSize) {
        tvHeaderTextFontCache = {
          family: cs.fontFamily || TV_HEADER_FONT_FALLBACK.family,
          size: cs.fontSize,
          weight: cs.fontWeight || TV_HEADER_FONT_FALLBACK.weight,
          lineHeight: cs.lineHeight === 'normal' ? TV_HEADER_FONT_FALLBACK.lineHeight : cs.lineHeight,
          letterSpacing: cs.letterSpacing || 'normal',
        }
        publishTvHeaderFontVars(tvHeaderTextFontCache, doc)
      }
    }
  }
  return tvHeaderTextFontCache ?? TV_HEADER_FONT_FALLBACK
}

/**
 * TradingView Replay face (attached reference):
 * idle  — light-gray rounded chip, rewind icon + “Replay”, tooltip “Bar replay”
 * active — black pill, white icon + “Replay”
 * Prefer painting the toolbar slot we own (custom createButton). SVG must live in the DOM.
 */
function paintTextHeaderButtonFace(
  el: HTMLElement,
  opts: {
    id: string
    active: boolean
    label: string
    iconHtml?: string
    title?: string
  },
) {
  const isReplay = opts.id === 'replay'
  // Prefer the clickable TV face; Replay text (incl. ◁◁) lives in the label.
  const paint = resolveHeaderButtonPaintTarget(el)
  if (paint.dataset.rwFacePainting === '1') return
  paint.dataset.rwFacePainting = '1'
  try {
    if (isReplay && paint.ownerDocument) ensureReplayHeaderCss(paint.ownerDocument)
    if (opts.id === 'goto' && paint.ownerDocument) ensureGoToHeaderCss(paint.ownerDocument)
    paint.dataset.rwTvBtn = opts.id
    paint.classList.add('rw-tv-header-btn', 'rw-tv-header-btn--text')
    if (isReplay) paint.classList.add('rw-tv-header-btn--replay')
    paint.classList.toggle('rw-tv-header-btn--active', opts.active)
    paint.setAttribute('aria-pressed', opts.active ? 'true' : 'false')
    const tip = opts.title ?? (isReplay ? 'Bar replay' : opts.label)
    paint.setAttribute('title', tip)
    paint.setAttribute('aria-label', tip)
    paint.setAttribute('data-tooltip', tip)

    // Do not inject leading SVG for Replay — TV wipes it / custom slots go blank.
    // Rewind mark is part of `opts.label` (e.g. "◁◁ Replay").
    if (isReplay || !opts.iconHtml?.trim()) {
      paint.innerHTML = `<span class="rw-tv-header-btn__label">${opts.label}</span>`
    } else {
      paint.innerHTML = `<span class="rw-tv-header-btn__ico" aria-hidden="true">${opts.iconHtml}</span><span class="rw-tv-header-btn__label">${opts.label}</span>`
    }

    const active = opts.active
    const fg = active ? '#ffffff' : '#131722'
    const bg = active ? '#131722' : isReplay ? '#f0f3fa' : 'transparent'
    // Replay's chip stays light in both themes, so dark ink is always right for it. A
    // plain text button sits straight on the header, so its ink must follow the theme —
    // and CSS has to own that, because TradingView flips `theme-dark` on <html> a beat
    // after changeTheme() and anything sampled during this pass freezes stale colors.
    const themedInk = !active && !isReplay
    paint.classList.toggle('rw-tv-header-btn--themed-ink', themedInk)
    const radius = isReplay ? '8px' : '4px'
    paint.style.setProperty('display', 'inline-flex', 'important')
    paint.style.setProperty('align-items', 'center', 'important')
    paint.style.setProperty('justify-content', 'center', 'important')
    paint.style.setProperty('flex-direction', 'row', 'important')
    paint.style.setProperty('gap', '6px', 'important')
    paint.style.setProperty('height', '28px', 'important')
    paint.style.setProperty('min-height', '28px', 'important')
    paint.style.removeProperty('min-width')
    paint.style.setProperty('padding', active ? '0 11px' : '0 10px', 'important')
    paint.style.setProperty('margin', '0 2px', 'important')
    paint.style.setProperty('border', 'none', 'important')
    paint.style.setProperty('border-radius', radius, 'important')
    paint.style.setProperty('background', bg, 'important')
    paint.style.setProperty('background-color', bg, 'important')
    if (themedInk) paint.style.removeProperty('color')
    else paint.style.setProperty('color', fg, 'important')
    const face = isReplay ? TV_HEADER_FONT_FALLBACK : tvHeaderTextFont(paint.ownerDocument)
    paint.style.setProperty('font-family', face.family, 'important')
    paint.style.setProperty('font-size', face.size, 'important')
    paint.style.setProperty('font-weight', face.weight, 'important')
    paint.style.setProperty('letter-spacing', face.letterSpacing, 'important')
    paint.style.setProperty('cursor', 'pointer', 'important')
    paint.style.setProperty('opacity', '1', 'important')
    paint.style.setProperty('visibility', 'visible', 'important')
    paint.style.setProperty('box-sizing', 'border-box', 'important')
    paint.style.setProperty('line-height', face.lineHeight, 'important')
    paint.style.setProperty('white-space', 'nowrap', 'important')

    paint.querySelectorAll<HTMLElement>('.rw-tv-header-btn__ico, .rw-tv-header-btn__label, svg, .sx-ico').forEach((child) => {
      if (themedInk) {
        child.style.removeProperty('color')
        child.style.removeProperty('stroke')
      } else {
        child.style.setProperty('color', fg, 'important')
        child.style.setProperty('stroke', fg, 'important')
      }
      child.style.setProperty('fill', 'none', 'important')
      child.style.setProperty('background', 'transparent', 'important')
      child.style.setProperty('opacity', '1', 'important')
    })

    if (isReplay) applyReplayActiveChrome(paint, active)

    let parent: HTMLElement | null = paint.parentElement
    for (let i = 0; i < 4 && parent; i++) {
      // Keep wrappers clear so the pill background on the face is what you see.
      if (!parent.classList.contains('rw-tv-header-btn--replay')) {
        parent.style.setProperty('background', 'transparent', 'important')
        parent.style.setProperty('background-color', 'transparent', 'important')
      }
      parent = parent.parentElement
    }
  } finally {
    queueMicrotask(() => {
      paint.dataset.rwFacePainting = '0'
    })
  }
}

function resolveCreateButtonElement(
  mount: HTMLElement,
  result: string | HTMLElement,
): HTMLElement | null {
  // The node lives in the TV iframe, so `instanceof HTMLElement` against this
  // realm is always false — duck-type on nodeType instead of failing the lookup.
  if (typeof result !== 'string') {
    const node = result as unknown as { nodeType?: number } | null
    return node?.nodeType === 1 ? result : null
  }
  const doc = tvIframeDocument(mount)
  if (!doc) return null
  const byId = doc.getElementById(result)
  if (byId && !isInsideFakeHeaderPanel(byId)) return byId
  return (
    realHeaderNodes<HTMLElement>(doc, `[data-name="${result}"]`)[0] ??
    realHeaderNodes<HTMLElement>(doc, `[data-button-id="${result}"]`)[0] ??
    null
  )
}

/**
 * Flex `order` keeps the button left of the utility icons even when TradingView
 * re-appends its own nodes after we reorder the DOM.
 */
function pinFlexOrderBefore(parent: HTMLElement, moving: HTMLElement[], before: HTMLElement) {
  const view = parent.ownerDocument.defaultView
  if (!view) return
  if (!view.getComputedStyle(parent).display.includes('flex')) return
  const beforeOrder = Number(view.getComputedStyle(before).order) || 0
  moving.forEach((el, i) => {
    el.style.setProperty('order', String(beforeOrder - (moving.length - i)), 'important')
  })
}

let warnedMissingRightUtilityAnchor = false

/**
 * Park the buttons as one contiguous block directly before Quick Search. Reordering at a
 * shared ancestor instead would move whole toolbar sections, which lands the buttons at
 * the far left when TradingView keeps custom buttons and utility icons in separate rows.
 *
 * The whole block is placed in one pass so a second run is a no-op — moving buttons one
 * at a time makes each steal the "immediate previous sibling" spot from the last, and the
 * header MutationObserver then re-triggers placement forever, eating clicks mid-gesture.
 */
function repositionBeforeRightUtilities(mount: HTMLElement, buttons: HTMLElement[]) {
  const doc = tvIframeDocument(mount)
  if (!doc) return

  const slots: HTMLElement[] = []
  for (const button of buttons) {
    const slot = headerToolbarSlot(button)
    if (slot && !slots.includes(slot)) slots.push(slot)
  }
  if (!slots.length) return

  const anchor = findFirstRightUtilityAnchor(doc, slots)
  if (!anchor && !warnedMissingRightUtilityAnchor) {
    warnedMissingRightUtilityAnchor = true
    console.warn('[TradingView] header right-utility anchor not found — custom button stays at header end')
  }
  if (!anchor) return

  const parent = anchor.parentElement
  if (!parent) return

  const placeable = slots.filter(
    (slot) => slot !== anchor && !slot.contains(anchor) && !anchor.contains(slot),
  )
  if (!placeable.length) return

  // Walk right-to-left so each button lands immediately before the one after it.
  let ref: Element = anchor
  for (let i = placeable.length - 1; i >= 0; i--) {
    const slot = placeable[i]!
    if (slot.parentElement !== parent || slot.nextElementSibling !== ref) {
      parent.insertBefore(slot, ref)
    }
    ref = slot
  }
  pinFlexOrderBefore(parent, placeable, anchor)
}

function insertSlotsAfterAnchor(anchor: HTMLElement, slots: HTMLElement[]): void {
  const parent = anchor.parentElement
  if (!parent) return
  let ref: Element = anchor
  for (const slot of slots) {
    const node = headerToolbarSlot(slot)
    parent.insertBefore(node, ref.nextSibling)
    ref = node
  }
}

function repositionAfterIndicatorTemplate(
  mount: HTMLElement,
  items: Array<string | HTMLElement>,
): void {
  const doc = tvIframeDocument(mount)
  if (!doc) return
  const anchor = findIndicatorTemplateAnchor(doc)
  if (!anchor) return
  const slots: HTMLElement[] = []
  for (const item of items) {
    const slot =
      typeof item === 'string' ? findHeaderButtonByText(doc, item) : headerToolbarSlot(item)
    if (!slot) return
    slots.push(slot)
  }
  insertSlotsAfterAnchor(anchor, slots)
}

/**
 * Park buttons immediately left of TradingView's "Indicators" control, as one contiguous
 * block in a single pass — same reasoning as `repositionBeforeRightUtilities`: moving them
 * one at a time makes each steal the previous one's slot and the header MutationObserver
 * then re-triggers placement forever.
 */
function repositionBeforeIndicators(mount: HTMLElement, items: Array<string | HTMLElement>): void {
  const doc = tvIframeDocument(mount)
  if (!doc) return
  const slots: HTMLElement[] = []
  for (const item of items) {
    const slot =
      typeof item === 'string' ? findHeaderButtonByText(doc, item) : headerToolbarSlot(item)
    if (!slot || slots.includes(slot)) continue
    slots.push(slot)
  }
  if (!slots.length) return

  const anchor = findIndicatorsAnchor(doc)
  if (!anchor) return
  const parent = anchor.parentElement
  if (!parent) return

  const placeable = slots.filter(
    (slot) => slot !== anchor && !slot.contains(anchor) && !anchor.contains(slot),
  )
  if (!placeable.length) return

  let ref: Element = anchor
  for (let i = placeable.length - 1; i >= 0; i--) {
    const slot = placeable[i]!
    if (slot.parentElement !== parent || slot.nextElementSibling !== ref) {
      parent.insertBefore(slot, ref)
    }
    ref = slot
  }
}

async function waitForContainerLayout(
  el: HTMLElement,
  maxFrames = 48,
): Promise<boolean> {
  for (let i = 0; i < maxFrames; i++) {
    const w = el.clientWidth
    const h = el.clientHeight
    if (w >= 2 && h >= 2) return true
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  }
  return false
}

function triggerResize(): void {
  window.dispatchEvent(new Event('resize'))
}

function scheduleResizeRetries(): void {
  triggerResize()
  requestAnimationFrame(triggerResize)
  for (const delay of [50, 150, 400, 900, 1800]) {
    window.setTimeout(triggerResize, delay)
  }
}

let resizeNotifyTimer: ReturnType<typeof setTimeout> | null = null

/** Debounced resize — avoids ResizeObserver ↔ window.resize feedback loops. */
function notifyWidgetResize(): void {
  if (resizeNotifyTimer) clearTimeout(resizeNotifyTimer)
  resizeNotifyTimer = setTimeout(() => {
    resizeNotifyTimer = null
    triggerResize()
  }, 32)
}

/** True when the synced TV static bundle is present (skipped on deploy without submodule). */
export async function tradingViewLibraryAvailable(): Promise<boolean> {
  try {
    const url = chartingLibraryScriptUrl()
    const head = await fetch(url, { method: 'HEAD', cache: 'no-store' })
    if (!head.ok) return false
    const ct = (head.headers.get('content-type') ?? '').toLowerCase()
    if (ct.includes('text/html')) return false
    const totalLen = head.headers.get('content-length')
    if (totalLen && Number.parseInt(totalLen, 10) >= 10_000) return true
    // Some hosts omit Content-Length on HEAD; let script load be the source of truth.
    return !ct.includes('text/html')
  } catch {
    return false
  }
}

/** Start downloading the TV charting library early (e.g. while session bars load). */
export function preloadTradingViewScript(): Promise<void> {
  const loaded = loadTradingViewScript()
  void loaded.then(warmTradingViewBundles, () => {})
  return loaded
}

let tvBundlesWarmed = false

/**
 * The widget only requests its core bundles (~2.5 MB) once it is created, which waits for the
 * session bars. Fetching them now fills the HTTP cache so the chart iframe loads them from disk.
 * Names come from the loader script, so a library update needs no change here.
 */
function warmTradingViewBundles(): void {
  if (tvBundlesWarmed) return
  tvBundlesWarmed = true
  void (async () => {
    try {
      const loader = await (await fetch(chartingLibraryScriptUrl())).text()
      const files = new Set(loader.match(/bundles\/[\w.-]+\.(?:js|css)/g) ?? [])
      const base = chartingLibraryBaseUrl()
      for (const file of files) {
        // The 600 KB worker is off the first-paint path; the widget fetches it if it needs it.
        if (file.includes('.worker.')) continue
        const url = base + file.replace('__LANG__', 'en')
        void fetch(url, { priority: 'low' } as RequestInit).catch(() => {})
      }
    } catch {
      /* the widget fetches them itself */
    }
  })()
}

function loadTradingViewScript(): Promise<void> {
  if (tvWidgetCtor()) return Promise.resolve()
  if (!scriptLoadPromise) {
    scriptLoadPromise = new Promise((resolve, reject) => {
      const SCRIPT_LOAD_TIMEOUT_MS = 12_000
      const timeoutId = window.setTimeout(() => {
        scriptLoadPromise = null
        reject(new Error('TradingView script load timeout'))
      }, SCRIPT_LOAD_TIMEOUT_MS)
      const finishOk = () => {
        window.clearTimeout(timeoutId)
        if (tvWidgetCtor()) resolve()
        else reject(new Error('TradingView script loaded but widget constructor is missing'))
      }
      const finishErr = (msg: string) => {
        window.clearTimeout(timeoutId)
        scriptLoadPromise = null
        reject(new Error(msg))
      }

      const existing = document.querySelector<HTMLScriptElement>('script[data-tv-chart-lib]')
      if (existing) {
        if (tvWidgetCtor()) {
          resolve()
          return
        }
        existing.addEventListener('load', () => finishOk(), { once: true })
        existing.addEventListener('error', () => finishErr('TradingView script failed to load'), {
          once: true,
        })
        return
      }
      const script = document.createElement('script')
      script.src = chartingLibraryScriptUrl()
      script.async = true
      script.dataset.tvChartLib = '1'
      script.onload = () => finishOk()
      script.onerror = () => finishErr(`Failed to load ${script.src}`)
      document.head.appendChild(script)
    })
  }
  return scriptLoadPromise
}

/**
 * A copy of a `save()` payload that boots on the given symbol and interval. `chartProperties`
 * is dropped because it carries the background and grid colours of the theme it was saved in.
 */
function savedStateForBoot(state: object, symbol: string, resolution: string): object | null {
  try {
    const copy = JSON.parse(JSON.stringify(state)) as {
      charts?: Array<{
        chartProperties?: unknown
        panes?: Array<{ sources?: Array<{ type?: string; state?: Record<string, unknown> }> }>
      }>
    }
    if (!Array.isArray(copy.charts) || !copy.charts.length) return null
    for (const chart of copy.charts) {
      delete chart.chartProperties
      for (const pane of chart.panes ?? []) {
        for (const source of pane.sources ?? []) {
          if (source.type !== 'MainSeries' || !source.state) continue
          source.state.symbol = symbol
          source.state.shortName = symbol
          source.state.interval = resolution
        }
      }
    }
    return copy
  } catch {
    return null
  }
}

export async function createTradingViewChart(
  container: HTMLElement,
  opts: TradingViewChartOpts,
): Promise<TradingViewChartHandle> {
  await loadTradingViewScript()
  const Widget = tvWidgetCtor()
  if (!Widget) {
    throw new Error('TradingView.widget is unavailable after script load')
  }

  await waitForContainerLayout(container)

  container.replaceChildren()
  const mountId = `tv-${Math.random().toString(36).slice(2, 10)}`
  const mount = document.createElement('div')
  mount.id = mountId
  mount.style.width = '100%'
  mount.style.height = '100%'
  container.appendChild(mount)
  removeStaleAxisHairlineCovers(mount)

  // Drop stale TV chart settings that can re-enable bid/ask even when overrides say false.
  window.setTimeout(() => {
    try {
      for (const key of Object.keys(localStorage)) {
        if (/tradingview|tvlanding|chartproperties/i.test(key)) {
          localStorage.removeItem(key)
        }
      }
    } catch {
      /* private mode / blocked storage */
    }
  }, 0)

  let currentSymbol = opts.symbol.trim().toUpperCase()
  let currentResolution = opts.resolution
  let currentTheme: TvTheme = opts.theme
  let suppressIntervalChange = false
  const sessionStartSec = opts.sessionStartSec
  const sessionEndSec = opts.sessionEndSec
  let chartReady = false
  let disposed = false
  let lastProviderExchangeLabel: string | undefined
  let refreshProviderHeader: () => void = () => {}
  let resolveChartReady: (() => void) | null = null
  const chartReadyPromise = new Promise<void>((resolve) => {
    resolveChartReady = resolve
  })

  const datafeedBundle = createTradeneuTvDatafeed({
    getSymbol: () => currentSymbol,
    sessionStartSec: () => sessionStartSec,
    sessionEndSec: () => sessionEndSec,
    isIntervalSwapInProgress: () => opts.intervalSwapRef?.inProgress === true,
    lazyFetchBars: opts.lazyFetchBars,
    onDataSourceResolved: (dataSource) => {
      datafeedBundle.setProviderExchangeLabel(dataSource)
      refreshProviderHeader()
    },
  })
  if (opts.dataSource?.trim()) {
    datafeedBundle.setProviderExchangeLabel(opts.dataSource)
    lastProviderExchangeLabel = datafeedBundle.getProviderExchangeLabel()
  }
  if (opts.initialSessionBars?.bars.length) {
    datafeedBundle.replayFeed.setSessionBars(
      opts.initialSessionBars.bars,
      opts.initialSessionBars.resolution,
      opts.initialSessionBars.barPeriodSec,
    )
  }
  datafeedBundle.replayFeed.setTvFullSeriesReplay(false)
  const datafeed: TvDatafeed = datafeedBundle.datafeed

  let replayCtrl: TvReplayChartController | null = null

  type PosShapeBundle = {
    entryId: string
    tpId: string | null
    slId: string | null
    entryPrice: number
    takeProfit: number | null
    stopLoss: number | null
    direction: 'long' | 'short'
    lineColor: string
  }
  const posShapes = new Map<string, PosShapeBundle>()
  /** Ids currently being created — avoid duplicate async createShape storms. */
  const posShapesCreating = new Set<string>()
  const ownedShapeIds = new Set<string>()
  let shapeSyncGen = 0
  const backtestMarkerIds: string[] = []
  let backtestMarkerGen = 0
  const MAX_BACKTEST_MARKER_TRADES = 120
  const EXEC_BUY_COLOR = '#089981'
  const EXEC_SELL_COLOR = '#f23645'
  /** Blue label reads clearly over candles in both themes. */
  const execTextColor = () => (currentTheme === 'dark' ? '#4d8bff' : '#2962ff')
  const EXEC_FONT = '11px Verdana'
  const EXEC_ARROW_HEIGHT = 8
  const EXEC_ARROW_SPACING = 1
  /** Hand-drawn fallback mark, in screen pixels off the candle wick. */
  const ARROW_GAP_PX = 3
  const ARROW_LEN_PX = 13
  const ARROW_LABEL_GAP_PX = 9
  /** Rough advance width of the 11px label font, used to centre it on the arrow. */
  const LABEL_CHAR_PX = 5.6

  const toTimeSec = (t: number) => (t > 1e12 ? Math.floor(t / 1000) : Math.floor(t))

  const removeShapeId = (chart: { removeEntity?: (id: string) => void }, id: string | null) => {
    if (!id) return
    try {
      chart.removeEntity?.(id)
    } catch {
      /* ignore */
    }
    ownedShapeIds.delete(id)
  }

  const tradeRangeShapeIds: string[] = []
  /** Execution primitives are adapters, not shape ids — they clean themselves up. */
  const tradeRangeExecutions: Array<{ remove: () => void }> = []
  let tradeRangeGen = 0

  const clearTradeRangeHighlight = () => {
    tradeRangeGen += 1
    try {
      const chart = widget.activeChart()
      for (const id of tradeRangeShapeIds) removeShapeId(chart, id)
    } catch {
      /* ignore */
    }
    tradeRangeShapeIds.length = 0
    for (const execution of tradeRangeExecutions) {
      try {
        execution.remove()
      } catch {
        /* ignore */
      }
    }
    tradeRangeExecutions.length = 0
  }

  /**
   * FXReplay-style buy/sell mark: a small arrow beside the candle with the fill price
   * next to it. TradingView's execution primitive draws exactly that; the arrow line
   * tool is a heavy glyph that swallows the candle, so it is only a fallback.
   */
  const addExecutionMark = async (
    chart: { createExecutionShape?: () => Promise<TvExecutionShape> | TvExecutionShape },
    gen: number,
    mark: { timeSec: number; anchor: number; buy: boolean; text: string },
  ): Promise<boolean> => {
    if (typeof chart.createExecutionShape !== 'function') return false
    let execution: TvExecutionShape | null = null
    try {
      execution = (await chart.createExecutionShape()) ?? null
      if (!execution || typeof execution.setPrice !== 'function') return false
      if (disposed || gen !== tradeRangeGen) {
        execution.remove()
        return true
      }
      execution.setText(mark.text)
      execution.setTooltip(mark.text)
      execution.setTextColor(execTextColor())
      execution.setFont(EXEC_FONT)
      execution.setArrowColor(mark.buy ? EXEC_BUY_COLOR : EXEC_SELL_COLOR)
      execution.setArrowHeight(EXEC_ARROW_HEIGHT)
      execution.setArrowSpacing(EXEC_ARROW_SPACING)
      execution.setDirection(mark.buy ? 'buy' : 'sell')
      execution.setTime(mark.timeSec)
      execution.setPrice(mark.anchor)
      tradeRangeExecutions.push(execution)
      return true
    } catch (err) {
      console.warn('[TradingView] execution mark failed', err)
      try {
        execution?.remove()
      } catch {
        /* ignore */
      }
      return false
    }
  }

  const clearBacktestMarkers = () => {
    backtestMarkerGen += 1
    try {
      const chart = widget.activeChart()
      for (const id of backtestMarkerIds) removeShapeId(chart, id)
    } catch {
      /* ignore */
    }
    backtestMarkerIds.length = 0
  }

  const clearTvPositionLines = () => {
    shapeSyncGen += 1
    try {
      const chart = widget.activeChart()
      for (const bundle of posShapes.values()) {
        removeShapeId(chart, bundle.entryId)
        removeShapeId(chart, bundle.tpId)
        removeShapeId(chart, bundle.slId)
      }
    } catch {
      /* ignore */
    }
    posShapes.clear()
    posShapesCreating.clear()
  }

  const horzLineOverrides = (color: string, label: string) => ({
    linecolor: color,
    linestyle: 2,
    linewidth: 1,
    showPrice: false,
    showLabel: true,
    text: label,
    textcolor: '#ffffff',
    fontsize: 11,
    bold: true,
    horzLabelsAlign: 'left',
    vertLabelsAlign: 'middle',
  })

  const createHorzLine = async (
    chart: {
      createShape: (
        point: { time: number; price: number },
        options: Record<string, unknown>,
      ) => Promise<string>
    },
    timeSec: number,
    price: number,
    color: string,
    label: string,
  ): Promise<string | null> => {
    try {
      const id = await chart.createShape(
        { time: timeSec, price },
        {
          shape: 'horizontal_line',
          lock: true,
          disableSelection: true,
          disableSave: true,
          disableUndo: true,
          showInObjectsTree: false,
          text: label,
          overrides: horzLineOverrides(color, label),
        },
      )
      if (id) ownedShapeIds.add(String(id))
      return id ? String(id) : null
    } catch (err) {
      console.warn('[TradingView] createShape horizontal_line failed', err)
      return null
    }
  }

  const setShapePrice = (
    chart: {
      getShapeById?: (id: string) => {
        setPoints?: (pts: Array<{ time: number; price: number }>) => void
        applyOverrides?: (o: Record<string, unknown>) => void
      }
    },
    shapeId: string,
    timeSec: number,
    price: number,
    color: string,
    label: string,
  ) => {
    try {
      const shape = chart.getShapeById?.(shapeId)
      shape?.setPoints?.([{ time: timeSec, price }])
      shape?.applyOverrides?.(horzLineOverrides(color, label))
    } catch {
      /* ignore */
    }
  }

  const chartChromeOverrides: Record<string, unknown> = {
    // Last price (green/red dashed + axis label) stays on — that is normal TV.
    // Bid/ask lines (blue #2962FF / pink #F7525F) are optional and often look like a
    // ClearType “glitch” hairline under the last price — keep them off.
    'mainSeriesProperties.bidAsk.visible': false,
    'mainSeriesProperties.bidAsk.lineWidth': 0,
    'mainSeriesProperties.bidAsk.lineStyle': 2,
    'mainSeriesProperties.bidAsk.bidLineColor': 'rgba(0,0,0,0)',
    'mainSeriesProperties.bidAsk.askLineColor': 'rgba(0,0,0,0)',
    'scalesProperties.showBidAskLabels': false,
    'mainSeriesProperties.highLowAvgPrice.highLowPriceLinesVisible': false,
    'mainSeriesProperties.highLowAvgPrice.averageClosePriceLineVisible': false,
    'mainSeriesProperties.showPrevClosePriceLine': false,
    // Axis border / pane separator (not a price line).
    'scalesProperties.lineColor': opts.theme === 'dark' ? '#131722' : '#ffffff',
    'scalesProperties.textColor': opts.theme === 'dark' ? '#d1d4dc' : '#131722',
    'scalesProperties.fontSize': 12,
    'scalesProperties.showSeriesLastValue': true,
    'paneProperties.separatorColor': opts.theme === 'dark' ? '#131722' : '#ffffff',
  }

  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

  const chartTimezone = resolveChartTimezone()
  const bootSavedState = opts.savedState
    ? savedStateForBoot(opts.savedState, currentSymbol, currentResolution)
    : null

  const widget = new Widget({
    ...(bootSavedState ? { saved_data: bootSavedState } : {}),
    symbol: currentSymbol,
    interval: currentResolution,
    container: mountId,
    library_path: chartingLibraryBaseUrl(),
    locale: 'en',
    autosize: true,
    theme: opts.theme,
    timezone: chartTimezone,
    datafeed,
    disabled_features: [
      'use_localstorage_for_settings',
      // A split pane keeps its native header and footer even though the grid crops them out of
      // sight: the shared header drives the active pane by clicking its real controls, and the
      // controls have to exist for that. Only the drawing toolbar is dropped, because it costs
      // a fixed ~50px of an already narrow pane.
      ...(opts.bare ? ['left_toolbar'] : []),
    ],
    enabled_features: [
      'iframe_loading_same_origin',
      'study_templates',
      'allow_arbitrary_symbol_search_input',
      'caption_buttons_text_if_possible',
      'hide_right_toolbar',
      // Parent `use_localstorage_for_settings` is off; re-enable stars in Indicators dialog.
      'items_favoriting',
    ],
    custom_css_url: `${chartingLibraryBaseUrl()}tv-header-overrides.css?v=themehover-1`,
    // Throttles `onAutoSaveNeeded`, which drives the "unsaved changes" state on the
    // layout menu's Save item; the 5s default made the item feel stuck.
    auto_save_delay: 1,
    loading_screen: { backgroundColor: opts.theme === 'dark' ? '#131722' : '#ffffff' },
    // settings_overrides wins over any saved chart settings; plain overrides do not.
    settings_overrides: { ...chartChromeOverrides },
    overrides: {
      ...(opts.theme === 'dark'
        ? {
            'paneProperties.background': TV_DARK_SURFACE,
            'paneProperties.backgroundType': 'solid',
          }
        : {
            'paneProperties.background': '#ffffff',
            'paneProperties.backgroundType': 'solid',
          }),
      ...chartChromeOverrides,
    },
  })

  refreshProviderHeader = () => {
    const label = datafeedBundle.getProviderExchangeLabel()
    if (label === lastProviderExchangeLabel) return
    lastProviderExchangeLabel = label
    // Exchange is read in resolveSymbol — do not call widget.setSymbol here; it reloads
    // the series and wipes replay-painted bars after boot or interval swaps.
  }

  const headerButtonIds = new Map<string, string>()
  const headerButtonElements = new Map<string, HTMLElement>()
  const headerButtonTitles = new Map<string, string>()
  const headerButtonCleanups: Array<() => void> = []

  const mainPriceScale = (): TvPriceScaleApi | null => {
    try {
      return widget.activeChart().getPanes?.()[0]?.getRightPriceScales?.()[0] ?? null
    } catch {
      return null
    }
  }

  const priceScaleListeners = new Set<() => void>()
  const priceLevelFit = createPriceLevelFit({
    getScale: mainPriceScale,
    onChange: () => priceScaleListeners.forEach((fn) => fn()),
    applyOverrides: (overrides) => {
      try {
        if (!disposed) widget.activeChart().applyOverrides?.(overrides)
      } catch {
        /* the chart is being rebuilt */
      }
    },
  })

  const resolveHeaderButtonEl = (id: string): HTMLElement | null => {
    const cached = headerButtonElements.get(id)
    if (cached?.isConnected && !isInsideFakeHeaderPanel(cached)) return headerToolbarSlot(cached)

    const doc = tvIframeDocument(mount)
    if (!doc) return null

    const byData = realHeaderNodes<HTMLElement>(doc, `[data-rw-tv-btn="${id}"]`)[0]
    if (byData) return headerToolbarSlot(byData)

    const title = headerButtonTitles.get(id)
    if (title) {
      const byTitle = findHeaderButtonByTitle(doc, title)
      if (byTitle) return byTitle
    }

    const def = opts.headerButtons?.find((b) => b.id === id)
    if (!def?.text) return null
    return findHeaderButtonByText(doc, def.text)
  }

  /** Every real header instance of a button — TV can rebuild the row and re-add nodes. */
  const resolveHeaderButtonEls = (id: string): HTMLElement[] => {
    const doc = tvIframeDocument(mount)
    if (!doc) {
      const cached = headerButtonElements.get(id)
      return cached?.isConnected ? [headerToolbarSlot(cached)] : []
    }
    const out = new Set<HTMLElement>()
    for (const node of realHeaderNodes<HTMLElement>(doc, `[data-rw-tv-btn="${id}"]`)) {
      out.add(headerToolbarSlot(node))
    }
    if (!out.size) {
      const single = resolveHeaderButtonEl(id)
      if (single) out.add(single)
    }
    return [...out]
  }

  const mountHeaderButtons = () => {
    const afterTemplateItems: Array<string | HTMLElement> = []
    const beforeIndicatorsIds = new Set<string>()
    const beforeUtilityButtonIds = new Set<string>()

    const buttonDefs: TvHeaderButtonDef[] = [...(opts.headerButtons ?? [])]

    const bindIconButtonClick = (slot: HTMLElement, def: TvHeaderButtonDef) => {
      if (iconHeaderButtonBoundSlots.has(slot)) return
      iconHeaderButtonBoundSlots.add(slot)
      const onClick = (e: Event) => {
        e.preventDefault()
        e.stopPropagation()
        def.onClick(e)
      }
      slot.addEventListener('click', onClick)
      headerButtonCleanups.push(() => {
        slot.removeEventListener('click', onClick)
        iconHeaderButtonBoundSlots.delete(slot)
      })
    }

    for (const def of buttonDefs) {
      const align = def.align ?? 'left'
      if (def.insertBeforeIndicators) beforeIndicatorsIds.add(def.id)
      if (def.insertBeforeRightUtilities) beforeUtilityButtonIds.add(def.id)

      if (def.iconHtml) {
        try {
          const raw = widget.createButton({ align, useTradingViewStyle: false })
          const el = resolveCreateButtonElement(mount, raw)
          if (!el) {
            console.error('[TradingView] createButton returned no element:', def.id)
            continue
          }
          headerButtonElements.set(def.id, el)
          headerButtonTitles.set(def.id, def.title)
          headerButtonLatestHtml.set(def.id, def.iconHtml)
          bindIconButtonClick(applyIconHeaderButton(el, def.iconHtml, def.title, def.id), def)
        } catch (err) {
          console.error('[TradingView] createButton failed:', def.id, err)
        }
        continue
      }

      if (!def.text) continue

      try {
        const buttonId = widget.createButton({
          useTradingViewStyle: true,
          align,
          text: def.text,
          title: def.title,
          onClick: def.onClick,
        })
        if (typeof buttonId === 'string') headerButtonIds.set(def.id, buttonId)
        else headerButtonElements.set(def.id, buttonId)
        headerButtonTitles.set(def.id, def.title)
        if (def.insertAfterIndicatorTemplate) afterTemplateItems.push(def.text)
        const applyFace = () => {
          const el = resolveHeaderButtonEl(def.id)
          if (!el) return
          paintTextHeaderButtonFace(el, {
            id: def.id,
            active: headerButtonActiveState.get(def.id) === true,
            label: def.text!,
            iconHtml: def.leadingIconHtml,
            title: def.title || (def.id === 'replay' ? 'Bar replay' : def.text!),
          })
        }
        requestAnimationFrame(applyFace)
        for (const delay of [100, 400, 1000]) {
          window.setTimeout(applyFace, delay)
        }
      } catch (err) {
        console.error('[TradingView] createButton failed:', def.id, err)
      }
    }

    /** Idempotent: safe to call from a MutationObserver without a repaint loop. */
    const runReposition = () => {
      if (afterTemplateItems.length) {
        repositionAfterIndicatorTemplate(mount, afterTemplateItems)
      }
      if (beforeIndicatorsIds.size) {
        const beforeIndicatorsSlots: HTMLElement[] = []
        for (const id of beforeIndicatorsIds) {
          beforeIndicatorsSlots.push(...resolveHeaderButtonEls(id))
        }
        repositionBeforeIndicators(mount, beforeIndicatorsSlots)
      }
      const beforeUtilitySlots: HTMLElement[] = []
      for (const id of beforeUtilityButtonIds) {
        beforeUtilitySlots.push(...resolveHeaderButtonEls(id))
      }
      repositionBeforeRightUtilities(mount, beforeUtilitySlots)
      const doc = tvIframeDocument(mount)
      if (doc) hideStrayHeaderSeparators(doc)
    }

    const runPlacement = () => {
      runReposition()
      for (const def of buttonDefs) {
        for (const el of resolveHeaderButtonEls(def.id)) {
          if (def.iconHtml) {
            bindIconButtonClick(
              applyIconHeaderButton(
                el,
                headerButtonLatestHtml.get(def.id) ?? def.iconHtml,
                def.title,
                def.id,
              ),
              def,
            )
            continue
          }
          if (def.text) {
            paintTextHeaderButtonFace(el, {
              id: def.id,
              active: headerButtonActiveState.get(def.id) === true,
              label: def.text,
              iconHtml: def.leadingIconHtml,
              title: def.title,
            })
          }
        }
      }
    }

    runPlacement()
    requestAnimationFrame(runPlacement)
    for (const delay of [100, 300, 700, 1500, 2500, 4000, 6000]) {
      window.setTimeout(runPlacement, delay)
    }

    if (beforeUtilityButtonIds.size || beforeIndicatorsIds.size) {
      const doc = tvIframeDocument(mount)
      const header = doc ? tvHeaderRoot(doc) : null
      if (header) {
        let queued = false
        const observer = new MutationObserver(() => {
          if (queued) return
          queued = true
          requestAnimationFrame(() => {
            queued = false
            runReposition()
          })
        })
        observer.observe(header, { childList: true, subtree: true })
        headerButtonCleanups.push(() => observer.disconnect())
      }
    }
  }

  widget.onChartReady(() => {
    chartReady = true
    replayCtrl?.flushPendingRefresh()
    resolveChartReady?.()
    resolveChartReady = null

    try {
      const chart = widget.activeChart() as {
        getTimezoneApi?: () => { setTimezone?: (tz: string) => void }
      }
      chart.getTimezoneApi?.()?.setTimezone?.(chartTimezone)
    } catch {
      /* timezone API optional in some builds */
    }

    // Force-hide bid/ask + other optional price lines that survive theme / settings merges.
    const hideChartHairlines = () => {
      try {
        widget.applyOverrides(chartChromeOverrides)
      } catch {
        /* ignore */
      }
      try {
        const chart = widget.activeChart()
        chart.applyOverrides?.(chartChromeOverrides)
        mainPriceScale()?.setVisible?.(true)
        // If bid/ask lines were toggled on in chart settings, turn them off.
        try {
          const bidAskOn = (
            chart as { getCheckableActionState?: (id: string) => boolean | null }
          ).getCheckableActionState?.('Chart.Lines.ToggleBidAskLinesVisibility')
          if (bidAskOn === true) {
            ;(
              chart as { executeActionById?: (id: string) => void }
            ).executeActionById?.('Chart.Lines.ToggleBidAskLinesVisibility')
          }
        } catch {
          /* action id may not exist in this build */
        }
        for (const shape of chart.getAllShapes?.() ?? []) {
          const sid = String(shape.id || '')
          if (ownedShapeIds.has(sid)) continue
          const name = String(shape.name || '').toLowerCase()
          if (
            name === 'horizontal_line' ||
            name === 'horizontal_ray' ||
            name === 'horz_line' ||
            name === 'horz_ray'
          ) {
            chart.removeEntity?.(shape.id)
          }
        }
      } catch {
        /* ignore */
      }
      removeStaleAxisHairlineCovers(mount)
    }
    hideChartHairlines()
    window.setTimeout(() => {
      if (!disposed) hideChartHairlines()
    }, 250)

    void widget
      .headerReady()
      .then(() => {
        try {
          const doc = tvIframeDocument(mount)
          if (doc) {
            ensureReplayHeaderCss(doc)
            ensureGoToHeaderCss(doc)
            ensureIndicatorsDialogCss(doc)
            ensureIndicatorsDialogColumnLabels(doc)
            ensureTvBackPadCss(doc)
          }
        } catch {
          /* ignore */
        }
        mountHeaderButtons()
      })
      .catch((err) => console.error('[TradingView] headerReady failed:', err))

    {
      const chart = widget.activeChart()
      const onSym = () => {
        if (!disposed) hideChartHairlines()
      }
      chart.onSymbolChanged().subscribe(null, onSym)
      headerButtonCleanups.push(() => {
        chart.onSymbolChanged().unsubscribe(null, onSym)
      })
    }

    if (opts.onSymbolChange) {
      const chart = widget.activeChart()
      const symbolChangedHandler = () => {
        const sym = chart.symbol()?.trim().toUpperCase()
        if (sym) opts.onSymbolChange?.(sym)
      }
      chart.onSymbolChanged().subscribe(null, symbolChangedHandler)
      headerButtonCleanups.push(() => {
        chart.onSymbolChanged().unsubscribe(null, symbolChangedHandler)
      })
    }

    if (opts.onResolutionChange) {
      const chart = widget.activeChart() as {
        resolution?: () => string
        onIntervalChanged?: () => { subscribe: (obj: null, cb: () => void) => void; unsubscribe: (obj: null, cb: () => void) => void }
      }
      // Footer range buttons live in the TV iframe; remember a click on them just long enough
      // for the interval change they trigger to be attributed to the button.
      let lastRangeButtonClickAt = Number.NEGATIVE_INFINITY
      let lastRangeButtonSpanSec: number | undefined
      const rangeDoc = tvIframeDocument(mount)
      const onRangeButtonClick = (ev: Event) => {
        const target = ev.target as Element | null
        if (target?.closest?.('[data-name="date-ranges-tabs"]')) {
          lastRangeButtonClickAt = performance.now()
          const label = target.closest('button')?.textContent?.trim().toLowerCase() ?? ''
          lastRangeButtonSpanSec = TV_RANGE_BUTTON_SPAN_SEC[label]
        }
      }
      rangeDoc?.addEventListener('click', onRangeButtonClick, true)
      headerButtonCleanups.push(() => rangeDoc?.removeEventListener('click', onRangeButtonClick, true))
      const intervalChangedHandler = () => {
        if (suppressIntervalChange) return
        const res = chart.resolution?.()?.trim()
        if (res) {
          const fromRangeButton = performance.now() - lastRangeButtonClickAt < 2000
          opts.onResolutionChange?.(res, {
            fromRangeButton,
            ...(fromRangeButton && lastRangeButtonSpanSec != null
              ? { rangeSpanSec: lastRangeButtonSpanSec }
              : {}),
          })
        }
      }
      chart.onIntervalChanged?.().subscribe(null, intervalChangedHandler)
      headerButtonCleanups.push(() => {
        chart.onIntervalChanged?.().unsubscribe(null, intervalChangedHandler)
      })
    }
    window.dispatchEvent(new Event('resize'))
    scheduleResizeRetries()
  })

  replayCtrl = createTvReplayChartController({
    getWidget: () =>
      disposed ? null : (widget as unknown as import('./tradingViewReplayChart').TvReplayWidgetApi),
    replayFeed: datafeedBundle.replayFeed,
    isDisposed: () => disposed,
    getIframeDocument: () => (disposed ? null : tvIframeDocument(mount)),
  })

  return {
    dispose() {
      if (disposed) return
      disposed = true
      try {
        priceLevelFit.dispose()
        clearTvPositionLines()
        clearBacktestMarkers()
        clearTradeRangeHighlight()
        replayCtrl?.dispose()
        replayCtrl = null
        headerButtonCleanups.forEach((fn) => fn())
        headerButtonCleanups.length = 0
        for (const obs of headerButtonFaceWatchers.values()) obs.disconnect()
        headerButtonFaceWatchers.clear()
        headerButtonActiveState.clear()
        for (const buttonId of headerButtonIds.values()) {
          try {
            widget.removeButton(buttonId)
          } catch {
            /* noop */
          }
        }
        for (const el of headerButtonElements.values()) {
          try {
            widget.removeButton(el)
          } catch {
            /* noop */
          }
        }
        headerButtonIds.clear()
        headerButtonElements.clear()
        headerButtonTitles.clear()
        headerButtonLatestHtml.clear()
        disposeTradeneuTvDatafeed()
        widget.remove()
      } catch {
        /* noop */
      }
      container.replaceChildren()
    },

    async captureScreenshot() {
      if (disposed || typeof widget.takeClientScreenshot !== 'function') return null
      try {
        return await widget.takeClientScreenshot()
      } catch {
        return null
      }
    },

    getHeaderButton(id) {
      return resolveHeaderButtonEl(id)
    },

    setHeaderButtonActive(id, active, faceOpts) {
      headerButtonActiveState.set(id, active)
      const el = resolveHeaderButtonEl(id)
      const def = opts.headerButtons?.find((b) => b.id === id)
      const paint = (target: HTMLElement) => {
        paintTextHeaderButtonFace(target, {
          id,
          active,
          label: faceOpts?.label ?? def?.text ?? '◁◁ Replay',
          iconHtml: faceOpts?.iconHtml ?? def?.leadingIconHtml,
          title: def?.title,
        })
        if (id === 'replay') {
          applyReplayActiveChrome(target, active)
          // Re-assert after TV layout ticks (header can restyle on click).
          for (const delay of [0, 50, 150, 400]) {
            window.setTimeout(() => {
              if (headerButtonActiveState.get(id) !== active) return
              const again = resolveHeaderButtonEl(id)
              if (!again) return
              applyReplayActiveChrome(again, active)
            }, delay)
          }
        }
      }
      if (!el) {
        if (!active) return
        window.setTimeout(() => {
          const again = resolveHeaderButtonEl(id)
          if (again) paint(again)
        }, 80)
        return
      }
      paint(el)
    },

    setHeaderButtonIcon(id, iconHtml) {
      const def = opts.headerButtons?.find((b) => b.id === id)
      const title = def?.title ?? headerButtonTitles.get(id) ?? 'Toggle theme'
      headerButtonLatestHtml.set(id, iconHtml)
      const el = resolveHeaderButtonEl(id)
      if (el) applyIconHeaderButton(el, iconHtml, title, id)
    },

    setSymbol(symbol) {
      currentSymbol = symbol.trim().toUpperCase()
      widget.setSymbol(currentSymbol, currentResolution)
    },

    setResolution(resolution) {
      const next = resolution.trim()
      if (tvResolutionMatches(currentResolution, next)) return
      currentResolution = next
      suppressIntervalChange = true
      try {
        const ac = widget.activeChart()
        if (ac?.setResolution) {
          ac.setResolution(next, () => {})
        } else {
          widget.setSymbol(currentSymbol, next)
        }
      } catch (err) {
        console.warn('[TradingView] setResolution failed:', next, err)
        try {
          widget.setSymbol(currentSymbol, next)
        } catch {
          /* noop */
        }
      } finally {
        window.setTimeout(() => {
          suppressIntervalChange = false
        }, 100)
      }
    },

    syncResolution(resolution) {
      const next = resolution.trim()
      if (!next || tvResolutionMatches(currentResolution, next)) return
      currentResolution = next
      suppressIntervalChange = true
      try {
        const ac = widget.activeChart()
        if (ac?.setResolution) {
          ac.setResolution(next, () => {})
        } else {
          widget.setSymbol(currentSymbol, next)
        }
      } catch (err) {
        console.warn('[TradingView] resolution sync failed:', next, err)
        try {
          widget.setSymbol(currentSymbol, next)
        } catch {
          /* noop */
        }
      } finally {
        window.setTimeout(() => {
          suppressIntervalChange = false
        }, 100)
      }
    },

    noteResolution(resolution) {
      const next = resolution.trim()
      if (next) currentResolution = next
    },

    setDataSourceLabel(dataSource) {
      datafeedBundle.setProviderExchangeLabel(dataSource)
      refreshProviderHeader()
    },

    applyTheme(theme) {
      currentTheme = theme
      // `disableUndo` keeps the swap out of the library's undo stack. Without it the stack gained
      // an "apply chart theme" entry, and undoing that put the widget's own chrome back to the
      // other palette while the pane background stayed — that one comes from `applyOverrides`
      // below, which the stack does not track — so the toolbars went light around a still-dark
      // chart. Our shell and the stored preference are not the library's to move either, and they
      // sat on the old value too. The palette is an app preference with its own toggle rather than
      // an edit to the chart, so it has no business in a stack meant for drawings and studies.
      widget.changeTheme(theme, { disableUndo: true })
      // Theme swap restores default axis line colors — re-hide optional lines.
      const bg = theme === 'dark' ? TV_DARK_SURFACE : '#ffffff'
      chartChromeOverrides['scalesProperties.lineColor'] = bg
      chartChromeOverrides['scalesProperties.textColor'] = theme === 'dark' ? '#d1d4dc' : '#131722'
      chartChromeOverrides['paneProperties.separatorColor'] = bg
      try {
        widget.applyOverrides({
          ...chartChromeOverrides,
          'paneProperties.background': bg,
          'paneProperties.backgroundType': 'solid',
        })
      } catch {
        /* ignore */
      }
      try {
        removeStaleAxisHairlineCovers(mount)
      } catch {
        /* ignore */
      }
    },

    whenChartReady() {
      return chartReady ? Promise.resolve() : chartReadyPromise
    },

    resize() {
      notifyWidgetResize()
    },

    isDrawingToolbarVisible() {
      const doc = tvIframeDocument(mount)
      const area = doc?.querySelector<HTMLElement>('.layout__area--left')
      // Collapsed leaves a ~5px stub rather than unmounting; expanded is a full icon column.
      return !!area && area.getBoundingClientRect().width > 20
    },

    toggleDrawingToolbar() {
      widget?.activeChart().executeActionById?.('drawingToolbarAction')
    },

    async saveChartState() {
      if (disposed || typeof widget.save !== 'function') return null
      try {
        return await widget.save()
      } catch (err) {
        console.warn('[TradingView] save() failed', err)
        return null
      }
    },

    async loadChartState(state) {
      if (disposed || typeof widget.load !== 'function') return false
      try {
        await widget.load(state)
        // The saved state carries its own symbol/interval; re-read them so later
        // setSymbol/setResolution calls diff against what the chart actually shows.
        const chart = widget.activeChart()
        const symbol = chart?.symbol?.()
        if (symbol) currentSymbol = symbol
        const resolution = chart?.resolution?.()
        if (resolution) currentResolution = resolution
        try {
          widget.applyOverrides(chartChromeOverrides)
          chart?.applyOverrides?.(chartChromeOverrides)
          mainPriceScale()?.setVisible?.(true)
        } catch {
          /* ignore */
        }
        priceLevelFit.reassert()
        return true
      } catch (err) {
        console.warn('[TradingView] load() failed', err)
        return false
      }
    },

    clearChartState() {
      if (disposed) return
      try {
        const chart = widget.activeChart()
        chart?.removeAllShapes?.()
        chart?.removeAllStudies?.()
      } catch (err) {
        console.warn('[TradingView] could not reset chart state', err)
      }
    },

    onChartStateChanged(cb) {
      if (disposed || typeof widget.subscribe !== 'function') return () => {}
      try {
        widget.subscribe('onAutoSaveNeeded', cb)
      } catch {
        return () => {}
      }
      return () => {
        try {
          widget.unsubscribe?.('onAutoSaveNeeded', cb)
        } catch {
          /* noop */
        }
      }
    },

    setSessionBars(bars, resolution, barPeriodSec, sessionOpts) {
      replayCtrl?.setSessionBars(bars, resolution, barPeriodSec, sessionOpts)
    },

    primeIntervalFeed(bars, resolution, pastCount, barPeriodSec) {
      replayCtrl?.primeIntervalFeed(bars, resolution, pastCount, barPeriodSec)
    },

    setReplayData(pastBars, allBars, replayOpts) {
      replayCtrl?.setReplayData(pastBars, allBars, replayOpts)
    },

    tickDecoupledReplay(displayBars) {
      return replayCtrl?.tickDecoupledReplay(displayBars) ?? false
    },

    setReplayPickPreview(splitIndex, allBars) {
      replayCtrl?.setReplayPickPreview(splitIndex, allBars)
    },

    clearReplayPickPreview() {
      replayCtrl?.clearReplayPickPreview()
    },

    clearReplay() {
      replayCtrl?.clearReplay()
    },

    scrollReplayCursorIntoView(keepTraderView) {
      replayCtrl?.scrollReplayCursorIntoView(keepTraderView)
    },

    applyFooterRangeWindow(spanSec: number) {
      replayCtrl?.applyFooterRangeWindow(spanSec)
    },

    scrollToWallTimeSec(timeSec: number) {
      replayCtrl?.scrollToWallTimeSec(timeSec)
    },

    getRevealedBars() {
      const feed = datafeedBundle.replayFeed
      const all = feed.getAllBars()
      // Mask mode keeps the whole series in TV and hides the future with a DOM overlay, so the
      // reveal count is the only thing that says where the trader's visible edge actually is.
      const revealed = Math.max(0, Math.min(feed.getRevealedCount(), all.length))
      return all.slice(0, revealed).map((b) => ({
        time: Math.floor(b.time / 1000) as Bar['time'],
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume ?? 0,
      }))
    },

    executeAction(actionId) {
      try {
        widget.activeChart().executeActionById?.(actionId)
      } catch (err) {
        console.warn('[TradingView] executeActionById failed', actionId, err)
      }
    },

    clickNativeHeaderButton(title) {
      const top = tvIframeDocument(mount)?.querySelector('.layout__area--top')
      if (!top) return false
      const selector = `[title="${title}"],[data-tooltip="${title}"],[aria-label="${title}"]`
      for (const el of top.querySelectorAll<HTMLElement>(selector)) {
        // TradingView renders two extra copies of the whole row to measure how much of it fits.
        // They are laid out and visible to `getBoundingClientRect`, so the only thing telling
        // them apart from the live row is the `fake-` wrapper their container carries.
        if (el.closest('[class*="fake-"]')) continue
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 || rect.top > 60) continue
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        return true
      }
      return false
    },

    getSymbol() {
      try {
        return widget.activeChart().symbol()
      } catch {
        return currentSymbol
      }
    },

    getResolution() {
      try {
        return widget.activeChart().resolution?.() ?? currentResolution
      } catch {
        return currentResolution
      }
    },

    getChartType() {
      try {
        return widget.activeChart().chartType?.() ?? 1
      } catch {
        return 1
      }
    },

    setChartType(type) {
      try {
        widget.activeChart().setChartType?.(type)
      } catch (err) {
        console.warn('[TradingView] setChartType failed', err)
      }
    },

    getPriceAxisState() {
      const scale = mainPriceScale()
      return {
        mode: scale?.getMode?.() ?? 0,
        autoScale: scale?.isAutoScale?.() ?? true,
      }
    },

    setPriceAxisMode(mode) {
      mainPriceScale()?.setMode?.(mode)
    },

    setPriceAxisAutoScale(on) {
      mainPriceScale()?.setAutoScale?.(on)
    },

    getChromeInsets() {
      const doc = tvIframeDocument(mount)
      const host = doc?.documentElement
      if (!doc || !host) return { ...TV_CHROME_INSET_FALLBACK }
      const height = host.clientHeight
      const center = doc.querySelector<HTMLElement>('.layout__area--center')
      const bottomBar = doc.querySelector<HTMLElement>('.chart-controls-bar')
      const top = center ? Math.round(center.getBoundingClientRect().top) : null
      const bottom = bottomBar
        ? Math.round(height - bottomBar.getBoundingClientRect().top)
        : null
      return {
        top: top && top > 0 ? top : TV_CHROME_INSET_FALLBACK.top,
        bottom: bottom && bottom > 0 ? bottom : TV_CHROME_INSET_FALLBACK.bottom,
      }
    },

    setHistoricalAnchorIndex(barIndex: number) {
      datafeedBundle.replayFeed.setHistoricalAnchorIndex(barIndex)
    },

    setTvFullSeriesReplay(enabled: boolean) {
      datafeedBundle.replayFeed.setTvFullSeriesReplay(enabled)
    },

    setReplayRevealForMask(count: number) {
      datafeedBundle.replayFeed.setReplayRevealForMask(count)
    },

    resetHistoryCache() {
      try {
        widget.resetCache()
      } catch {
        /* ignore */
      }
    },

    extendSessionBars(bars, addedBefore) {
      replayCtrl?.extendSeries(bars, addedBefore)
    },

    viewportAnchorTimeSec(anchorRatio) {
      return replayCtrl?.viewportAnchorTimeSec(anchorRatio) ?? null
    },

    replayIndexAtViewportAnchor(anchorRatio) {
      return replayCtrl?.replayIndexAtViewportAnchor(anchorRatio) ?? 1
    },

    lockedViewportCoversBars(saved, pastBars) {
      return replayCtrl?.lockedViewportCoversBars(saved, pastBars) ?? false
    },

    pickIndexAtClientX(clientX, hostLeft, maxIndex, iframeOffsetX) {
      return replayCtrl?.pickIndexAtClientX(clientX, hostLeft, maxIndex, iframeOffsetX) ?? 0
    },

    timeSecAtClientX(clientX, hostLeft, iframeOffsetX) {
      return replayCtrl?.timeSecAtClientX(clientX, hostLeft, iframeOffsetX) ?? null
    },

    lineXAtBarIndex(barIndex, hostLeft, iframeOffsetX) {
      return replayCtrl?.lineXAtBarIndex(barIndex, hostLeft, iframeOffsetX) ?? null
    },

    lineXAtBarTimeSec(timeSec, iframeOffsetX) {
      return replayCtrl?.lineXAtBarTimeSec(timeSec, iframeOffsetX) ?? null
    },

    chartBarTimeSecAtIndex(barIndex) {
      return replayCtrl?.chartBarTimeSecAtIndex(barIndex) ?? null
    },

    seriesLastBarIndex() {
      return replayCtrl?.seriesLastBarIndex() ?? 0
    },

    seriesFirstBarIndex() {
      return replayCtrl?.seriesFirstBarIndex() ?? 0
    },

    plotXForWallTimeMs(timeMs, plotOffsetX) {
      return replayCtrl?.plotXForWallTimeMs(timeMs, plotOffsetX) ?? null
    },

    hostPointForWallTimeMs(timeMs, price, layout) {
      return replayCtrl?.hostPointForWallTimeMs(timeMs, price, layout) ?? null
    },

    priceToHostY(price, hostEl) {
      const layout = measureTvPlotLayout(mount, hostEl, currentTheme)
      if (!layout || layout.width < 80) return null
      const plotY = replayCtrl?.priceToPlotY(price)
      if (plotY == null || !Number.isFinite(plotY)) return null
      // priceToPlotY is pane-local (main series pane). layout.top is the plot canvas top.
      const y = layout.top + plotY
      const paneBottom = layout.top + Math.max(8, hostEl.clientHeight - layout.top - layout.bottom)
      if (y < layout.top + 2 || y > paneBottom - 2) return null
      return y
    },

    hostYToPrice(hostY, hostEl) {
      const layout = measureTvPlotLayout(mount, hostEl, currentTheme)
      if (!layout || layout.width < 80 || !Number.isFinite(hostY)) return null
      const paneHeight = Math.max(8, hostEl.clientHeight - layout.top - layout.bottom)
      const plotY = Math.max(0, Math.min(paneHeight, hostY - layout.top))
      return replayCtrl?.plotYToPrice(plotY) ?? null
    },

    syncReplayPositions(positions, _handlers) {
      priceLevelFit.setLevels(
        positions.flatMap((p) => [p.stopLoss, p.takeProfit]).filter((level): level is number => level != null),
      )
      // Native createPositionLine pins into header chrome. Use horizontal_line shapes
      // instead — they share the candle price scale, so BUY/SELL stay in sync.
      const chart = (() => {
        try {
          return widget.activeChart() as unknown as {
            createShape: (
              point: { time: number; price: number },
              options: Record<string, unknown>,
            ) => Promise<string>
            getShapeById?: (id: string) => {
              setPoints?: (pts: Array<{ time: number; price: number }>) => void
              applyOverrides?: (o: Record<string, unknown>) => void
            }
            removeEntity?: (id: string) => void
          }
        } catch {
          return null
        }
      })()
      if (!chart || typeof chart.createShape !== 'function') {
        clearTvPositionLines()
        return false
      }

      const ids = new Set(positions.map((p) => p.id))
      for (const [id, bundle] of [...posShapes.entries()]) {
        if (ids.has(id)) continue
        removeShapeId(chart, bundle.entryId)
        removeShapeId(chart, bundle.tpId)
        removeShapeId(chart, bundle.slId)
        posShapes.delete(id)
        posShapesCreating.delete(id)
      }

      const missing: typeof positions = []

      for (const pos of positions) {
        const timeSec = toTimeSec(pos.entryTime)
        const color =
          pos.lineColor ?? (pos.direction === 'long' ? '#2962ff' : '#e65100')
        const label = pos.direction === 'long' ? 'BUY' : 'SELL'
        const bundle = posShapes.get(pos.id)

        if (!bundle) {
          if (!posShapesCreating.has(pos.id)) missing.push(pos)
          continue
        }

        // Sync existing shapes immediately — do NOT bump shapeSyncGen (that was
        // cancelling in-flight createShape on every replay tick / PnL refresh).
        if (
          bundle.entryPrice !== pos.entryPrice ||
          bundle.direction !== pos.direction ||
          bundle.lineColor !== color
        ) {
          setShapePrice(chart, bundle.entryId, timeSec, pos.entryPrice, color, label)
          bundle.entryPrice = pos.entryPrice
          bundle.direction = pos.direction
          bundle.lineColor = color
        }

        if (pos.takeProfit != null) {
          if (!bundle.tpId) {
            if (!posShapesCreating.has(`${pos.id}:tp`)) {
              posShapesCreating.add(`${pos.id}:tp`)
              void createHorzLine(chart, timeSec, pos.takeProfit, '#089981', 'TP').then((tpId) => {
                posShapesCreating.delete(`${pos.id}:tp`)
                if (!tpId || disposed) {
                  if (tpId) removeShapeId(chart, tpId)
                  return
                }
                const b = posShapes.get(pos.id)
                if (!b) {
                  removeShapeId(chart, tpId)
                  return
                }
                b.tpId = tpId
                b.takeProfit = pos.takeProfit
              })
            }
          } else if (bundle.takeProfit !== pos.takeProfit) {
            setShapePrice(chart, bundle.tpId, timeSec, pos.takeProfit, '#089981', 'TP')
            bundle.takeProfit = pos.takeProfit
          }
        } else if (bundle.tpId) {
          removeShapeId(chart, bundle.tpId)
          bundle.tpId = null
          bundle.takeProfit = null
        }

        if (pos.stopLoss != null) {
          if (!bundle.slId) {
            if (!posShapesCreating.has(`${pos.id}:sl`)) {
              posShapesCreating.add(`${pos.id}:sl`)
              void createHorzLine(chart, timeSec, pos.stopLoss, '#f7931a', 'SL').then((slId) => {
                posShapesCreating.delete(`${pos.id}:sl`)
                if (!slId || disposed) {
                  if (slId) removeShapeId(chart, slId)
                  return
                }
                const b = posShapes.get(pos.id)
                if (!b) {
                  removeShapeId(chart, slId)
                  return
                }
                b.slId = slId
                b.stopLoss = pos.stopLoss
              })
            }
          } else if (bundle.stopLoss !== pos.stopLoss) {
            setShapePrice(chart, bundle.slId, timeSec, pos.stopLoss, '#f7931a', 'SL')
            bundle.stopLoss = pos.stopLoss
          }
        } else if (bundle.slId) {
          removeShapeId(chart, bundle.slId)
          bundle.slId = null
          bundle.stopLoss = null
        }
      }

      if (missing.length) {
        const gen = ++shapeSyncGen
        void (async () => {
          for (const pos of missing) {
            if (disposed || gen !== shapeSyncGen) return
            if (posShapes.has(pos.id) || posShapesCreating.has(pos.id)) continue
            posShapesCreating.add(pos.id)
            const timeSec = toTimeSec(pos.entryTime)
            const color =
              pos.lineColor ?? (pos.direction === 'long' ? '#2962ff' : '#e65100')
            const label = pos.direction === 'long' ? 'BUY' : 'SELL'
            try {
              const entryId = await createHorzLine(chart, timeSec, pos.entryPrice, color, label)
              if (!entryId || disposed || gen !== shapeSyncGen) {
                if (entryId) removeShapeId(chart, entryId)
                continue
              }
              let tpId: string | null = null
              let slId: string | null = null
              if (pos.takeProfit != null) {
                tpId = await createHorzLine(chart, timeSec, pos.takeProfit, '#089981', 'TP')
              }
              if (pos.stopLoss != null) {
                slId = await createHorzLine(chart, timeSec, pos.stopLoss, '#f7931a', 'SL')
              }
              if (disposed || gen !== shapeSyncGen || posShapes.has(pos.id)) {
                removeShapeId(chart, entryId)
                removeShapeId(chart, tpId)
                removeShapeId(chart, slId)
                continue
              }
              posShapes.set(pos.id, {
                entryId,
                tpId,
                slId,
                entryPrice: pos.entryPrice,
                takeProfit: pos.takeProfit,
                stopLoss: pos.stopLoss,
                direction: pos.direction,
                lineColor: color,
              })
            } finally {
              posShapesCreating.delete(pos.id)
            }
          }
        })()
      }

      return true
    },

    setTradeRangeHighlight(range) {
      clearTradeRangeHighlight()
      if (!range) return
      const mode = range.mode ?? 'drawing'
      const chart = (() => {
        try {
          return widget.activeChart() as unknown as {
            createMultipointShape?: (
              points: Array<{ time: number; price: number }>,
              options: Record<string, unknown>,
            ) => Promise<string> | string
            createShape?: (
              point: { time: number; price: number },
              options: Record<string, unknown>,
            ) => Promise<string> | string
            createExecutionShape?: () => Promise<TvExecutionShape> | TvExecutionShape
          }
        } catch {
          return null
        }
      })()
      if (!chart || typeof chart.createMultipointShape !== 'function') return

      const entrySec = toTimeSec(range.entryTime)
      // Anchor the right edge inside loaded bars — points past the last bar are held by
      // projected index, so they drift once the replay seek streams more candles in.
      const lastBarSec = (() => {
        try {
          const lastIndex = replayCtrl?.seriesLastBarIndex() ?? 0
          const sec = replayCtrl?.chartBarTimeSecAtIndex(lastIndex) ?? null
          return sec != null && Number.isFinite(sec) ? toTimeSec(sec) : null
        } catch {
          return null
        }
      })()
      const rawExitSec = Math.max(toTimeSec(range.exitTime), entrySec + 1)
      const exitSec =
        lastBarSec != null && lastBarSec > entrySec && rawExitSec > lastBarSec
          ? lastBarSec
          : rawExitSec
      const reward = range.takeProfit ?? (range.profit ? range.exitPrice : null)
      const risk = range.stopLoss ?? (range.profit ? null : range.exitPrice)
      const gen = tradeRangeGen

      const addShape = async (
        points: Array<{ time: number; price: number }>,
        options: Record<string, unknown>,
      ) => {
        try {
          const id = await chart.createMultipointShape!(points, {
            lock: true,
            disableSelection: true,
            disableSave: true,
            disableUndo: true,
            showInObjectsTree: false,
            ...options,
          })
          if (disposed || gen !== tradeRangeGen) {
            if (id) removeShapeId(chart as { removeEntity?: (id: string) => void }, String(id))
            return
          }
          if (id) {
            ownedShapeIds.add(String(id))
            tradeRangeShapeIds.push(String(id))
          }
        } catch (err) {
          console.warn('[TradingView] trade range highlight failed', err)
        }
      }

      if (mode === 'arrows') {
        const formatPrice = range.formatPrice ?? ((n: number) => n.toFixed(3))
        const entryIsBuy = range.direction === 'long'
        // A buy mark hangs under the candle's low, a sell mark over its high, so the arrow
        // never lands on the body it belongs to.
        const anchorFor = (
          buy: boolean,
          price: number,
          bar?: { high: number; low: number } | null,
        ) => {
          if (!bar) return price
          const edge = buy ? Math.min(bar.low, price) : Math.max(bar.high, price)
          return Number.isFinite(edge) ? edge : price
        }
        const marks = [
          {
            timeSec: entrySec,
            price: range.entryPrice,
            anchor: anchorFor(entryIsBuy, range.entryPrice, range.entryBar),
            buy: entryIsBuy,
            text: `${entryIsBuy ? 'buy' : 'sell'} at ${formatPrice(range.entryPrice)}`,
          },
          {
            timeSec: exitSec,
            price: range.exitPrice,
            anchor: anchorFor(!entryIsBuy, range.exitPrice, range.exitBar),
            buy: !entryIsBuy,
            text: `${entryIsBuy ? 'sell' : 'buy'} at ${formatPrice(range.exitPrice)}`,
          },
        ]

        /** Screen-space offset so the arrow keeps its length at any zoom or instrument. */
        const priceAtPixelOffset = (price: number, pixels: number): number | null => {
          try {
            const y = replayCtrl?.priceToPlotY(price)
            if (y == null || !Number.isFinite(y)) return null
            const shifted = replayCtrl?.plotYToPrice(y + pixels)
            return shifted != null && Number.isFinite(shifted) ? shifted : null
          } catch {
            return null
          }
        }
        const fallbackGap = Math.max(
          Math.abs(range.exitPrice - range.entryPrice) * 0.35,
          Math.abs(range.entryPrice) * 0.0002,
        )
        /**
         * The text tool anchors its box by the left edge, so the label would trail off to
         * the right of the arrow. Pull it back half its width to sit centred underneath.
         */
        const secPerPixel = (() => {
          try {
            const view = replayCtrl?.captureVisibleRange()
            if (!view) return null
            const span = view.to - view.from
            const width = Math.max(160, mount.clientWidth - 72)
            return span > 0 ? span / width : null
          } catch {
            return null
          }
        })()
        const labelTimeShift = (text: string) =>
          secPerPixel == null ? 0 : Math.round(((text.length * LABEL_CHAR_PX) / 2) * secPerPixel)

        void (async () => {
          for (const mark of marks) {
            if (await addExecutionMark(chart, gen, mark)) continue
            // No trading primitives in this build: draw the mark by hand. The arrow line
            // tool is a heavy glyph that covers the candle, so use a short thin
            // arrow-ended segment just off the wick with the label right behind it.
            const color = mark.buy ? EXEC_BUY_COLOR : EXEC_SELL_COLOR
            const away = mark.buy ? 1 : -1
            const headPrice =
              priceAtPixelOffset(mark.anchor, ARROW_GAP_PX * away) ??
              mark.anchor - fallbackGap * 0.25 * away
            const tailPrice =
              priceAtPixelOffset(mark.anchor, (ARROW_GAP_PX + ARROW_LEN_PX) * away) ??
              mark.anchor - fallbackGap * away
            const labelPrice =
              priceAtPixelOffset(
                mark.anchor,
                (ARROW_GAP_PX + ARROW_LEN_PX + ARROW_LABEL_GAP_PX) * away,
              ) ?? mark.anchor - fallbackGap * 1.5 * away
            await addShape(
              [
                { time: mark.timeSec, price: tailPrice },
                { time: mark.timeSec, price: headPrice },
              ],
              {
                shape: 'trend_line',
                overrides: {
                  linecolor: color,
                  linewidth: 1,
                  linestyle: 0,
                  leftEnd: 0,
                  rightEnd: 1,
                  extendLeft: false,
                  extendRight: false,
                },
              },
            )
            await addShape([{ time: mark.timeSec - labelTimeShift(mark.text), price: labelPrice }], {
              shape: 'text',
              text: mark.text,
              overrides: {
                color: execTextColor(),
                fontsize: 11,
                bold: false,
                italic: false,
                fillBackground: false,
                drawBorder: false,
                fixedSize: true,
              },
            })
          }
        })()
        return
      }

      const boxOverrides = (color: string) => ({
        color,
        backgroundColor: color,
        fillBackground: true,
        transparency: 78,
        linewidth: 1,
        extendLeft: false,
        extendRight: false,
      })

      void (async () => {
        if (reward != null && Number.isFinite(reward) && reward !== range.entryPrice) {
          await addShape(
            [
              { time: entrySec, price: range.entryPrice },
              { time: exitSec, price: reward },
            ],
            { shape: 'rectangle', overrides: boxOverrides('#089981') },
          )
        }
        if (risk != null && Number.isFinite(risk) && risk !== range.entryPrice) {
          await addShape(
            [
              { time: entrySec, price: range.entryPrice },
              { time: exitSec, price: risk },
            ],
            { shape: 'rectangle', overrides: boxOverrides('#f23645') },
          )
        }
        await addShape(
          [
            { time: entrySec, price: range.entryPrice },
            { time: exitSec, price: range.exitPrice },
          ],
          {
            shape: 'trend_line',
            overrides: {
              linecolor: range.profit ? '#089981' : '#f23645',
              linestyle: 2,
              linewidth: 1,
              showLabel: false,
              leftEnd: 0,
              rightEnd: 0,
            },
          },
        )
      })()
    },

    setBacktestTradeMarkers(trades, opts) {
      clearBacktestMarkers()
      if (!trades.length) return
      const chart = (() => {
        try {
          return widget.activeChart() as unknown as {
            createShape: (
              point: { time: number; price: number },
              options: Record<string, unknown>,
            ) => Promise<string>
            removeEntity?: (id: string) => void
          }
        } catch {
          return null
        }
      })()
      if (!chart || typeof chart.createShape !== 'function') return

      const maxTime = opts?.maxTimeSec
      const filtered =
        maxTime != null && Number.isFinite(maxTime)
          ? trades.filter((t) => toTimeSec(t.entryTime) <= maxTime)
          : trades
      const slice = filtered.slice(0, MAX_BACKTEST_MARKER_TRADES)
      const gen = backtestMarkerGen

      void (async () => {
        for (const t of slice) {
          if (disposed || gen !== backtestMarkerGen) return
          const win = t.pnl > 0
          const color = win ? '#089981' : '#f23645'
          const entrySec = toTimeSec(t.entryTime)
          const exitSec = toTimeSec(t.exitTime)
          try {
            const entryId = await chart.createShape(
              { time: entrySec, price: t.entryPrice },
              {
                shape: t.direction === 'long' ? 'arrow_up' : 'arrow_down',
                lock: true,
                disableSelection: true,
                disableSave: true,
                disableUndo: true,
                showInObjectsTree: false,
                overrides: { color, size: 18 },
              },
            )
            if (entryId && gen === backtestMarkerGen && !disposed) {
              const id = String(entryId)
              ownedShapeIds.add(id)
              backtestMarkerIds.push(id)
            } else if (entryId) {
              removeShapeId(chart, String(entryId))
            }
          } catch (err) {
            console.warn('[TradingView] backtest entry marker failed', err)
          }

          if (maxTime != null && exitSec > maxTime) continue
          try {
            const exitId = await chart.createShape(
              { time: exitSec, price: t.exitPrice },
              {
                shape: 'flag',
                lock: true,
                disableSelection: true,
                disableSave: true,
                disableUndo: true,
                showInObjectsTree: false,
                text: `$${Math.round(Number.isFinite(t.pnl) ? t.pnl : 0)}`,
                overrides: {
                  color,
                  backgroundColor: color,
                  textcolor: '#ffffff',
                  fontsize: 10,
                },
              },
            )
            if (exitId && gen === backtestMarkerGen && !disposed) {
              const id = String(exitId)
              ownedShapeIds.add(id)
              backtestMarkerIds.push(id)
            } else if (exitId) {
              removeShapeId(chart, String(exitId))
            }
          } catch (err) {
            console.warn('[TradingView] backtest exit marker failed', err)
          }
        }
      })()
    },

    getPlotClipInsets(hostEl) {
      const layout = measureTvPlotLayout(mount, hostEl, currentTheme)
      if (!layout) return null
      return { top: layout.top, bottom: layout.bottom, left: layout.left, right: layout.right }
    },

    getPlotLayout(hostEl) {
      return measureTvPlotLayout(mount, hostEl, currentTheme)
    },

    setReplayCursorVisible(visible) {
      replayCtrl?.setReplayCursorVisible(visible)
    },

    setCrosshairVisible(visible) {
      try {
        const transparency = visible ? 0 : 100
        const overrides: Record<string, unknown> = {
          'paneProperties.crossHairProperties.transparency': transparency,
          // Hide TV's black time/price crosshair pills while scissors use our blue label.
          'scalesProperties.showTimeScaleCrosshairLabel': visible,
          'scalesProperties.showPriceScaleCrosshairLabel': visible,
        }
        widget.applyOverrides(overrides)
        widget.activeChart()?.applyOverrides?.(overrides)
      } catch {
        /* ignore */
      }
    },

    setViewportFreeze(viewport) {
      replayCtrl?.setViewportFreeze(viewport)
    },

    beginCutTransition(wash) {
      replayCtrl?.beginCutTransition(wash)
    },

    endCutTransition() {
      replayCtrl?.endCutTransition()
    },
    isRefilling() {
      return replayCtrl?.isRefilling() ?? false
    },

    setReplayLockedViewport(viewport) {
      replayCtrl?.setReplayLockedViewport(viewport)
    },

    flushPendingRefresh() {
      replayCtrl?.flushPendingRefresh()
    },

    isProgrammaticViewportRestore() {
      return replayCtrl?.isProgrammaticViewportRestore() ?? false
    },

    isPlaybackViewportHeld() {
      return replayCtrl?.isPlaybackViewportHeld() ?? false
    },

    notifyUserPlaybackPan(barPeriodSec) {
      replayCtrl?.notifyUserPlaybackPan(barPeriodSec)
    },

    getReplayLockedViewport() {
      return replayCtrl?.getReplayLockedViewport() ?? null
    },

    subscribeTimeScaleChange(fn) {
      return replayCtrl?.subscribeTimeScaleChange(fn) ?? (() => {})
    },

    subscribePriceFitChange(fn) {
      priceScaleListeners.add(fn)
      return () => priceScaleListeners.delete(fn)
    },

    captureVisibleRange() {
      return replayCtrl?.captureVisibleRange() ?? null
    },

    captureLockedViewport() {
      return replayCtrl?.captureLockedViewport() ?? null
    },

    restoreVisibleRange(range) {
      return replayCtrl?.restoreVisibleRange(range) ?? Promise.resolve()
    },

    refitViewport(bars, pastCount) {
      replayCtrl?.refitViewport(bars, pastCount)
    },

    swapInterval(bars, resolution, pastCount, lockedViewport, swapOpts) {
      const next = resolution.trim()
      let actualRes: string | undefined
      try {
        actualRes = widget.activeChart()?.resolution?.()?.trim()
      } catch {
        actualRes = undefined
      }
      // Defer only when the chart widget is not yet on the target resolution.
      // Do NOT use currentResolution here — noteResolution() can mark us "already
      // switched" while TV is still on the old interval, which skipped setResolution,
      // refreshed denser/empty data into the wrong TF, and left the chart stuck loading.
      const alreadyAtTarget = tvResolutionMatches(actualRes, next)
      const deferRefresh = !alreadyAtTarget

      replayCtrl?.swapInterval(bars, resolution, pastCount, lockedViewport, {
        ...swapOpts,
        deferRefresh,
      })

      if (!deferRefresh) {
        currentResolution = next
        return Promise.resolve()
      }

      suppressIntervalChange = true
      return new Promise<void>((resolve) => {
        let finishTimer: ReturnType<typeof setTimeout> | undefined
        let pollTimer: ReturnType<typeof setTimeout> | undefined
        let finished = false
        const finishOnce = () => {
          if (finished) return
          finished = true
          if (finishTimer != null) window.clearTimeout(finishTimer)
          if (pollTimer != null) window.clearTimeout(pollTimer)
          currentResolution = next
          replayCtrl?.finishIntervalSwap()
          suppressIntervalChange = false
          resolve()
        }
        // Higher TFs (1h/4h) are in-memory aggregates — don't wait multi-seconds on TV.
        const waitForResolutionThenFinish = () => {
          const deadline = Date.now() + 900
          const poll = () => {
            if (finished || disposed) {
              finishOnce()
              return
            }
            try {
              const actual = widget.activeChart()?.resolution?.()
              if (tvResolutionMatches(actual, next) || Date.now() >= deadline) {
                finishOnce()
                return
              }
            } catch {
              /* chart may still be switching */
            }
            pollTimer = window.setTimeout(poll, 40)
          }
          poll()
        }
        const applyChartResolution = () => {
          try {
            const ac = widget.activeChart()
            if (ac?.setResolution) {
              ac.setResolution(next, waitForResolutionThenFinish)
              return
            }
          } catch (err) {
            console.warn('[TradingView] swapInterval setResolution failed:', next, err)
          }
          try {
            widget.setSymbol(currentSymbol, next, waitForResolutionThenFinish)
          } catch (err) {
            console.warn('[TradingView] swapInterval setSymbol failed:', next, err)
            finishOnce()
          }
        }
        finishTimer = window.setTimeout(finishOnce, 1200)
        applyChartResolution()
      })
    },
  }
}
