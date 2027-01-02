import type { Bar } from '../types'
import { barToTv } from './tradingViewReplayFeed'
import type { TvReplayFeedController } from './tradingViewReplayFeed'

type TvSubscription = {
  subscribe: (obj: null, cb: () => void) => void
  unsubscribe: (obj: null, cb: () => void) => void
}

type TvTimeScaleApi = {
  coordinateToTime: (x: number) => number | null
  timeToCoordinate?: (time: number) => number | null
  barSpacing?: () => number
  rightOffset?: () => number
  width: () => number
  setRightOffset: (offset: number) => void
  setBarSpacing: (newBarSpacing: number) => void
  barSpacingChanged: () => TvSubscription
  rightOffsetChanged: () => TvSubscription
}

export type TvReplayChartApi = {
  resetData: () => void
  setVisibleRange: (
    range: { from: number; to: number },
    options?: { percentRightMargin?: number },
  ) => Promise<void>
  getVisibleRange?: () => { from: number; to: number } | null
  getTimeScale: () => TvTimeScaleApi
  onVisibleRangeChanged?: () => TvSubscription
  onDataLoaded?: () => { subscribe: (obj: object | null, cb: () => void, once?: boolean) => void }
  selection?: () => { clear: () => void }
  createShape: (
    point: { time: number },
    options: Record<string, unknown>,
  ) => Promise<string | null>
  removeEntity: (id: string) => void
}

/** The faded area right of the scissor line, in TradingView's own page coordinates. */
export type TvCutWash = { left: number; color: string }

export type TvReplayWidgetApi = {
  resetCache: () => void
  activeChart: () => TvReplayChartApi
}

const REPLAY_VISIBLE_SEC = 2 * 60 * 60
/** Used on interval-swap refit and legacy fit paths. */
const REPLAY_BAR_SPACING = 6
/** Longest sub-minute window on open. */
const DEFAULT_BOOT_WINDOW_SEC = 2 * 60 * 60
/** Width of one candle slot on open, the same for every interval. */
const BOOT_CANDLE_PX = 14
/** Narrow screens use thinner candles to keep enough of them in view; very wide ones fatter. */
const BOOT_MIN_CANDLES = 40
const BOOT_MAX_CANDLES = 140
/** Where the replay cursor sits on open: history fills the chart, with some room to replay into. */
const BOOT_CURSOR_ANCHOR_RATIO = 0.85
const DEFAULT_BOOT_BAR_SPACING = 6
const REPLAY_RIGHT_OFFSET = 12
/** Bars to show after switching 1m/5m/15m so candles keep normal width. */
const INTERVAL_SWAP_VISIBLE_BARS = 80
/**
 * Backoff for re-asserting the boot window, totalling ~7s. TV collapses the axis once its
 * data settles, and on a slow feed that lands seconds after boot — a short budget expires
 * first and leaves the chart zoomed onto the last bar with every revealed candle off-screen.
 */
const BOOT_VIEWPORT_VERIFY_DELAYS = [120, 240, 360, 480, 700, 900, 1200, 1500, 2000]
/** Tick / sub-minute: TV resolution stays 1m but bars are remapped to minute slots. */
const TICK_SWAP_VISIBLE_BARS = 120
const REFRESH_THROTTLE_MS = 150
/** Default cap for sub-minute / tick incremental emits. */
const MAX_REALTIME_EMIT_BATCH = 4
/** Max 1m chart bars revealed in one decoupled replay step (e.g. 10m step on 1m chart). */
const MAX_DECOUPLED_CHART_BAR_STEP = 16

export type TvLockedViewport = {
  from: number
  to: number
  barSpacing?: number
  rightOffset?: number
  /** TV's own last-bar index when captured — rightOffset is only meaningful against it. */
  tvBaseIndex?: number
  /** Open time of the last candle shown when captured. Unlike an index, it survives a reload. */
  lastBarSec?: number
}

export type TvReplayChartController = {
  setSessionBars: (
    bars: Bar[],
    resolution: string,
    barPeriodSec?: number,
    opts?: { deferRefresh?: boolean },
  ) => void
  /** Feed-only interval prep when TV header already switched resolution. */
  primeIntervalFeed: (
    bars: Bar[],
    resolution: string,
    pastCount: number,
    barPeriodSec?: number,
  ) => void
  /** Swap in a longer version of the current series without repainting or moving the cursor. */
  extendSeries: (bars: Bar[], addedBefore: number) => void
  setReplayData: (
    pastBars: Bar[],
    allBars: Bar[],
    opts?: {
      fit?: boolean
      playing?: boolean
      force?: boolean
      preserveViewport?: boolean
      restoreVisibleRange?: TvLockedViewport
      /** Chart interval ≠ replay step — forming candles, no full-series mask. */
      decoupled?: boolean
      /** Replay step interval changed — keep chart pan/zoom, no cursor scroll. */
      decoupledStepOnly?: boolean
      /** Manual replay step (fwd/back) while paused — keep chart pan/zoom. */
      stepPreserveView?: boolean
    },
  ) => void
  /** Lightweight decoupled replay step — patch + realtime bar only (no resetData). Returns false if a full refresh is needed. */
  tickDecoupledReplay: (displayBars: Bar[]) => boolean
  setReplayPickPreview: (splitIndex: number, allBars: Bar[]) => void
  clearReplayPickPreview: () => void
  clearReplay: () => void
  /** `keepTraderView`: leave the chart alone if the trader has already moved it. */
  scrollReplayCursorIntoView: (keepTraderView?: boolean) => void
  /**
   * Show the window a footer range button (5d, 1d, ...) names: `spanSec` of history ending at
   * the replay cursor, plus a small empty margin on the right.
   */
  applyFooterRangeWindow: (spanSec: number) => void
  /** Pan the TV chart so `timeSec` (unix seconds) sits at the replay anchor (~62% across). */
  scrollToWallTimeSec: (timeSec: number) => void
  /** Unix seconds at a horizontal anchor in the visible plot (0 = left, 1 = right). */
  viewportAnchorTimeSec: (anchorRatio?: number) => number | null
  /** 1-based replay index for {@link ReplayController} at the visible plot anchor. */
  replayIndexAtViewportAnchor: (anchorRatio?: number) => number
  /** Whether a saved scissors viewport still matches the revealed bar window. */
  lockedViewportCoversBars: (saved: TvLockedViewport, pastBars: Bar[]) => boolean
  pickIndexAtClientX: (clientX: number, hostLeft: number, maxIndex: number, iframeOffsetX?: number) => number
  timeSecAtClientX: (clientX: number, hostLeft: number, iframeOffsetX?: number) => number | null
  lineXAtBarIndex: (barIndex: number, hostLeft: number, iframeOffsetX?: number) => number | null
  lineXAtBarTimeSec: (timeSec: number, iframeOffsetX?: number) => number | null
  /** Wall time (sec) of bar `i` as drawn on the TV chart (remapped for tick intervals). */
  chartBarTimeSecAtIndex: (barIndex: number) => number | null
  /** Last bar index TV currently holds in the series (feed may be truncated at the cursor). */
  seriesLastBarIndex: () => number
  /** First bar index TV currently holds — earlier history may have been trimmed off. */
  seriesFirstBarIndex: () => number
  /** Plot X in chart-host pixels for wall-clock tick time (sub-minute). */
  plotXForWallTimeMs: (timeMs: number, plotOffsetX: number) => number | null
  /** Chart-host pixel for tick overlay (time + price). */
  hostPointForWallTimeMs: (
    timeMs: number,
    price: number,
    layout: { plotOffsetX: number; top: number; bottom: number; width: number },
  ) => { x: number; y: number } | null
  /** Pane-local Y for a price (null if scale unavailable). */
  priceToPlotY: (price: number) => number | null
  /** Price for a pane-local Y coordinate (inverse of priceToPlotY). */
  plotYToPrice: (plotY: number) => number | null
  subscribeTimeScaleChange: (fn: () => void) => () => void
  setReplayCursorVisible: (visible: boolean) => void
  /** Freeze pan/zoom while scissors pick is active (prevents chart drift / overlay misalignment). */
  setViewportFreeze: (viewport: TvLockedViewport | null) => void
  /** Covers the chart with its own picture until `endCutTransition`, so a cut never shows it empty. */
  beginCutTransition: (wash: TvCutWash) => void
  endCutTransition: () => void
  /** True while a picture covers a chart that is still refilling: nothing on it can be measured. */
  isRefilling: () => boolean
  setReplayLockedViewport: (viewport: TvLockedViewport | null) => void
  /** Replace series + replay cursor in one refresh while keeping pan/zoom (interval changes). */
  swapInterval: (
    bars: Bar[],
    resolution: string,
    pastCount: number,
    lockedViewport: TvLockedViewport | null,
    opts?: { refit?: boolean; barPeriodSec?: number; deferRefresh?: boolean },
  ) => void
  /** Run cache reset / viewport refit after TV resolution has caught up (see deferRefresh). */
  finishIntervalSwap: () => void
  /** Apply a refresh that was deferred while the TV chart was still initializing. */
  flushPendingRefresh: () => void
  /** True while replay code is applying a locked viewport (ignore user pan handlers). */
  isProgrammaticViewportRestore: () => boolean
  /** True while playback is holding the chart's right margin, so scale events are its own. */
  isPlaybackViewportHeld: () => boolean
  /** Pause FxReplay bar-shift briefly after the user pans during playback. */
  notifyUserPlaybackPan: (barPeriodSec?: number) => void
  getReplayLockedViewport: () => TvLockedViewport | null
  captureVisibleRange: () => { from: number; to: number } | null
  captureLockedViewport: () => TvLockedViewport | null
  restoreVisibleRange: (range: TvLockedViewport) => Promise<void>
  /**
   * Re-zoom to a normal candle width around the revealed bars. Needed whenever bar spacing
   * stops meaning what it did — an interval swap changes the bar duration, and a split layout
   * changes the plot width, both of which otherwise leave a handful of bars on screen.
   */
  refitViewport: (bars: Bar[], pastCount: number) => void
  dispose: () => void
}

export function createTvReplayChartController(opts: {
  getWidget: () => TvReplayWidgetApi | null
  replayFeed: TvReplayFeedController
  isDisposed: () => boolean
  /** TradingView's own document — the reset bridge paints into it. */
  getIframeDocument?: () => Document | null
}): TvReplayChartController {
  let lastPastCount = -1
  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  let cursorTimer: ReturnType<typeof setTimeout> | null = null
  let lastRefreshAt = 0
  let rangeSubscribed = false
  let visibleRangeSubscribed = false
  let cursorSuppressed = false
  let lastPickPreviewSplit = -1
  let frozenViewport: TvLockedViewport | null = null
  let replayLockedViewport: TvLockedViewport | null = null
  /**
   * Bar-slot anchor for locked playback. rightOffset is the empty margin to the right of
   * whatever bar TradingView has drawn last, so writing the same value back after each new
   * candle scrolls the chart by exactly that candle. barSpacing is pinned so candle width
   * only changes when the user zooms.
   */
  let playbackOffsetAnchor: {
    lastIdx: number
    /** TV's own last-bar index at capture; it trails ours while emitted bars are queued. */
    tvLastIdx: number | null
    rightOffset: number
    barSpacing: number | null
  } | null = null
  let viewportRestoreRaf = 0
  let pendingIncrementalViewport: TvLockedViewport | null = null
  let pendingIntervalSwapRefresh: {
    bars: Bar[]
    pastCountClamped: number
    lockedViewport: TvLockedViewport | null
    swapOpts?: { refit?: boolean; barPeriodSec?: number }
  } | null = null
  let pendingFullRefresh = false
  let pendingFullRefreshForce = false
  const rangeListeners: Array<() => void> = []
  let programmaticViewportRestoreDepth = 0
  /** After user pan during play, cancel pending viewport RAF so the lock wins. */
  const notifyUserPlaybackPan = (_barPeriodSec = 60) => {
    cancelIncrementalViewportRaf()
  }

  const beginProgrammaticViewportRestore = () => {
    programmaticViewportRestoreDepth++
  }

  const endProgrammaticViewportRestore = () => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        programmaticViewportRestoreDepth = Math.max(0, programmaticViewportRestoreDepth - 1)
      })
    })
  }

  const isProgrammaticViewportRestore = (): boolean => programmaticViewportRestoreDepth > 0

  const maxRealtimeEmitBatch = (): number => {
    const periodSec = Math.max(1, opts.replayFeed.getBarPeriodSec())
    if (periodSec < 60) return MAX_REALTIME_EMIT_BATCH
    return Math.max(MAX_REALTIME_EMIT_BATCH, MAX_DECOUPLED_CHART_BAR_STEP)
  }

  const chart = (): TvReplayChartApi | null => {
    try {
      return opts.getWidget()?.activeChart() ?? null
    } catch {
      return null
    }
  }

  const markPendingFullRefresh = (force = false) => {
    pendingFullRefresh = true
    if (force) pendingFullRefreshForce = true
  }

  /**
   * Hold the frame that is already on screen over the plot while TradingView refills itself.
   *
   * Dropping a candle — stepping replay back, seeking, swapping the step interval — can only
   * be done by resetting the series, and the reset empties the chart before the datafeed has
   * answered. TradingView requires that answer to be asynchronous, so at least one frame is
   * painted with nothing in it, which is the flash a trader sees on every step back. The gap
   * cannot be closed, but it can be covered: the pixels from just before the reset are a
   * perfect stand-in for a step that only removes the rightmost candle, and two frames is far
   * too short for the difference to register.
   *
   * The plot is held as copied pixels because a cloned canvas does not bring its bitmap along;
   * the legend is held as a cloned node because copied pixels cannot carry DOM text. Both live
   * inside TradingView's own document, so they can be positioned against the plot without
   * depending on anything about our side of the iframe.
   */
  /** One picture per canvas area, each inside the element that holds the real canvas. */
  let resetBridgeEls: HTMLElement[] = []
  /** `hold`: covering a chart that has no candles yet. `reveal`: gliding onto the new ones. */
  let resetBridgePhase: 'idle' | 'hold' | 'reveal' = 'idle'
  let resetBridgePlot: HTMLCanvasElement | null = null
  /** Two prices and where they sat when the picture was taken. */
  let resetBridgeScale: { high: number; low: number; yHigh: number; yLow: number } | null = null
  let resetBridgeSeq = 0
  let resetAwaitingData = false
  let cutTransition = false
  /** The new candles are another interval: nothing in the picture lines up with them. */
  let swapTransition = false
  let resetBridgeTimer: ReturnType<typeof setTimeout> | null = null
  let frozenLegend: { el: HTMLElement; clone: HTMLElement; visibility: string } | null = null

  const thawLegend = () => {
    if (!frozenLegend) return
    const { el, clone, visibility } = frozenLegend
    frozenLegend = null
    el.style.visibility = visibility
    clone.remove()
  }

  const hideResetBridge = () => {
    if (resetBridgeTimer) {
      clearTimeout(resetBridgeTimer)
      resetBridgeTimer = null
    }
    resetBridgeSeq++
    resetBridgePhase = 'idle'
    resetBridgePlot = null
    resetBridgeScale = null
    resetAwaitingData = false
    cutTransition = false
    swapTransition = false
    for (const el of resetBridgeEls) el.remove()
    resetBridgeEls = []
    thawLegend()
  }

  /**
   * Outermost legend block — the symbol line, the OHLC readout and any study rows.
   *
   * Matched on the class prefix and narrowed to the element no other match contains, because
   * TradingView's class names carry a per-build hash that cannot be relied on. Missing it is
   * harmless: the legend then blinks as it did before rather than anything breaking.
   */
  const legendRoot = (doc: Document): HTMLElement | null => {
    const hits = [...doc.querySelectorAll<HTMLElement>('[class*="legend-"]')]
    return hits.find((el) => !hits.some((other) => other !== el && other.contains(el))) ?? null
  }

  /**
   * The legend is DOM text, so unlike the plot it cannot be bridged with copied pixels — the
   * canvas snapshot holds the candles but the OHLC readout renders above it and still empties
   * for that frame. A clone carries its text along, so the reset is covered by standing a copy
   * in the same place and hiding the original underneath; showing both would let the emptied
   * values peek out between the copy's glyphs.
   */
  const freezeLegend = (doc: Document) => {
    thawLegend()
    const el = legendRoot(doc)
    const parent = el?.parentElement
    if (!el || !parent) return
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height) return
    const clone = el.cloneNode(true) as HTMLElement
    clone.style.position = 'fixed'
    clone.style.left = `${r.x}px`
    clone.style.top = `${r.y}px`
    clone.style.width = `${r.width}px`
    clone.style.height = `${r.height}px`
    clone.style.margin = '0'
    clone.style.pointerEvents = 'none'
    clone.style.zIndex = '41'
    clone.setAttribute('aria-hidden', 'true')
    // Beside the original rather than on the body: the legend's colours come from rules keyed on
    // an ancestor, so a copy parked elsewhere in the document loses the theme and renders its
    // text near-black — invisible on a dark chart. Kept as `fixed` so placement still comes from
    // the measured rect and not from wherever the parent happens to put it.
    parent.insertBefore(clone, el.nextSibling)
    // TradingView's containers can offset `fixed` children, so measure and take the shift out.
    const placed = clone.getBoundingClientRect()
    clone.style.left = `${r.x * 2 - placed.x}px`
    clone.style.top = `${r.y * 2 - placed.y}px`
    frozenLegend = { el, clone, visibility: el.style.visibility }
    el.style.visibility = 'hidden'
  }

  /** Largest canvas rect in the document — TradingView's main plot. */
  const mainPlotCanvases = (doc: Document): { rect: DOMRect; canvases: HTMLCanvasElement[] } | null => {
    let rect: DOMRect | null = null
    for (const c of doc.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect()
      if (r.width < 40 || r.height < 40) continue
      if (!rect || r.width * r.height > rect.width * rect.height) rect = r
    }
    if (!rect) return null
    const target = rect
    const canvases = [...doc.querySelectorAll('canvas')].filter((c) => {
      const r = c.getBoundingClientRect()
      return Math.abs(r.x - target.x) < 1 && Math.abs(r.y - target.y) < 1 && Math.abs(r.width - target.width) < 1
    })
    return canvases.length ? { rect: target, canvases } : null
  }

  const plotScale = (height: number) => {
    const yHigh = height * 0.25
    const yLow = height * 0.75
    const high = priceForPlotY(yHigh)
    const low = priceForPlotY(yLow)
    return high != null && low != null && high > low ? { high, low, yHigh, yLow } : null
  }

  /** Stands a picture of the chart over the chart itself. Returns false when there is nothing to copy. */
  const coverChart = (wash?: TvCutWash): boolean => {
    const doc = opts.getIframeDocument?.()
    if (!doc?.body) return false
    // While held, the chart underneath may be empty: the picture already up is the good one.
    if (resetBridgePhase === 'hold' && resetBridgePlot?.isConnected) return true
    hideResetBridge()
    const plot = mainPlotCanvases(doc)
    if (!plot) return false
    const same = (x: DOMRect, y: DOMRect) =>
      Math.abs(x.x - y.x) < 1 &&
      Math.abs(x.y - y.y) < 1 &&
      Math.abs(x.width - y.width) < 1 &&
      Math.abs(x.height - y.height) < 1
    // The plot, both scales and any indicator panes: whatever the reset empties.
    const layers: { rect: DOMRect; sources: HTMLCanvasElement[] }[] = []
    for (const source of doc.querySelectorAll('canvas')) {
      const rect = source.getBoundingClientRect()
      if (rect.width < 20 || rect.height < 12 || !source.width || !source.height) continue
      const layer = layers.find((l) => same(l.rect, rect))
      if (layer) layer.sources.push(source)
      else layers.push({ rect, sources: [source] })
    }
    const dpr = doc.defaultView?.devicePixelRatio || 1
    const covers: [HTMLElement, HTMLElement][] = []
    for (const { rect, sources } of layers) {
      const parent = sources[0]!.parentElement
      if (!parent) continue
      const origin = parent.getBoundingClientRect()
      const box = doc.createElement('div')
      box.setAttribute('data-rw-reset-bridge', '')
      box.style.cssText = `position:absolute;overflow:hidden;pointer-events:none;z-index:5;left:${rect.x - origin.x - parent.clientLeft}px;top:${rect.y - origin.y - parent.clientTop}px;width:${rect.width}px;height:${rect.height}px`
      const copy = doc.createElement('canvas')
      copy.width = Math.max(1, Math.round(rect.width * dpr))
      copy.height = Math.max(1, Math.round(rect.height * dpr))
      copy.style.cssText = 'display:block;width:100%;height:100%;transform-origin:0 0'
      const g = copy.getContext('2d')
      if (!g) continue
      for (const source of sources) g.drawImage(source, 0, 0, copy.width, copy.height)
      if (same(rect, plot.rect)) {
        resetBridgePlot = copy
        if (wash) {
          // Keep the candles after the cut as faded as the picker showed them.
          const from = Math.max(0, wash.left - rect.x) * dpr
          g.fillStyle = wash.color
          g.fillRect(from, 0, copy.width - from, copy.height)
        }
      }
      box.append(copy)
      covers.push([parent, box])
    }
    if (!resetBridgePlot) return false
    // Attached together, after every canvas has been copied.
    for (const [parent, box] of covers) parent.append(box)
    resetBridgeScale = plotScale(plot.rect.height)
    resetBridgeEls = covers.map(([, box]) => box)
    resetBridgePhase = 'hold'
    freezeLegend(doc)
    return true
  }

  /** Never leave a stale picture up if the new candles or the frames stop coming. */
  const armResetBridgeTimeout = () => {
    if (resetBridgeTimer) clearTimeout(resetBridgeTimer)
    resetBridgeTimer = setTimeout(hideResetBridge, 2500)
  }

  /** Glides the picture onto the new price scale while it fades into the redrawn chart. */
  const revealChart = () => {
    const covers = resetBridgeEls
    const doc = resetBridgePlot?.ownerDocument
    const view = doc?.defaultView
    if (!doc || !view || resetBridgePhase !== 'hold') return
    const seq = ++resetBridgeSeq
    const ms = cutTransition ? 280 : swapTransition ? 180 : 120
    const height = resetBridgePlot?.getBoundingClientRect().height ?? 0
    let last = ''
    let steady = 0
    let frames = 0
    const settle = () => {
      if (seq !== resetBridgeSeq || opts.isDisposed()) return
      const now = plotScale(height)
      const key = now ? `${now.high.toFixed(5)}|${now.low.toFixed(5)}` : ''
      steady = key === last ? steady + 1 : 0
      last = key
      // The scale re-fits a frame or two after the candles arrive.
      if (++frames < 30 && (frames < 3 || steady < 2)) {
        view.requestAnimationFrame(settle)
        return
      }
      resetBridgePhase = 'reveal'
      // A fresh copy with the new values; the original would sit under the fading picture.
      freezeLegend(doc)
      if (resetBridgeTimer) clearTimeout(resetBridgeTimer)
      resetBridgeTimer = setTimeout(hideResetBridge, ms + 400)
      const before = resetBridgeScale
      const calm = view.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (before && resetBridgePlot && !calm && !swapTransition) {
        const yHigh = plotYForPrice(before.high)
        const yLow = plotYForPrice(before.low)
        if (yHigh != null && yLow != null && yLow > yHigh) {
          const scale = (yLow - yHigh) / (before.yLow - before.yHigh)
          const shift = yHigh - before.yHigh * scale
          if (scale > 0.05 && scale < 20 && (Math.abs(scale - 1) > 0.002 || Math.abs(shift) > 0.5)) {
            resetBridgePlot.animate(
              [{ transform: 'none' }, { transform: `translateY(${shift}px) scaleY(${scale})` }],
              { duration: ms, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' },
            )
          }
        }
      }
      for (const el of covers) {
        el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], {
          duration: calm ? 1 : ms,
          fill: 'forwards',
        }).onfinish = () => {
          if (resetBridgeEls === covers) hideResetBridge()
        }
      }
    }
    view.requestAnimationFrame(settle)
  }

  const showResetBridge = () => {
    try {
      if (!coverChart()) return
      armResetBridgeTimeout()
      resetAwaitingData = true
      const seq = ++resetBridgeSeq
      chart()?.onDataLoaded?.().subscribe(
        null,
        () => {
          if (seq !== resetBridgeSeq) return
          resetAwaitingData = false
          revealChart()
        },
        true,
      )
    } catch {
      hideResetBridge()
    }
  }

  const doFullRefresh = () => {
    if (opts.isDisposed()) return
    lastRefreshAt = Date.now()
    const w = opts.getWidget()
    const c = chart()
    if (!w || !c) {
      markPendingFullRefresh(true)
      return
    }
    pendingFullRefresh = false
    pendingFullRefreshForce = false
    // resetData rebases TV's bar indices onto the window getBars returns.
    if (playbackOffsetAnchor) playbackOffsetAnchor.tvLastIdx = null
    try {
      showResetBridge()
      opts.replayFeed.requestSubscriberReset()
      w.resetCache()
      c.resetData()
    } catch {
      hideResetBridge()
      markPendingFullRefresh(true)
    }
  }

  const doFullRefreshWithLockedViewport = (saved: TvLockedViewport, scheduleRetries = true) => {
    doFullRefresh()
    void restoreVisibleRangeLocked(saved)
    if (scheduleRetries) scheduleLockedViewportRestore(saved)
  }

  /** After realtime bar append — fix pan without reloading the whole series. */
  const cancelIncrementalViewportRaf = () => {
    if (viewportRestoreRaf) {
      cancelAnimationFrame(viewportRestoreRaf)
      viewportRestoreRaf = 0
    }
    pendingIncrementalViewport = null
  }

  const capturePlaybackOffsetAnchor = () => {
    const ts = timeScale()
    if (!ts) {
      playbackOffsetAnchor = null
      stopPlaybackViewportHold()
      return
    }
    try {
      const off = ts.rightOffset?.()
      if (off == null || !Number.isFinite(off)) {
        playbackOffsetAnchor = null
        stopPlaybackViewportHold()
        return
      }
      const spacing = ts.barSpacing?.()
      playbackOffsetAnchor = {
        lastIdx: lastSeriesBarIndex(),
        tvLastIdx: tvBaseIndex(),
        rightOffset: off,
        barSpacing: spacing != null && Number.isFinite(spacing) && spacing > 0.3 ? spacing : null,
      }
      ensurePlaybackViewportHold()
    } catch {
      playbackOffsetAnchor = null
      stopPlaybackViewportHold()
    }
  }

  /**
   * The margin captured at play start, held constant.
   *
   * Counting down as our own bars are emitted shrinks the margin before TradingView has drawn
   * those bars. Above ~10x it draws them in batches, and each batch lands further right than
   * the chart has scrolled, so the newest candle goes past the right edge.
   */
  const playbackRightOffset = (): number | null => {
    if (!playbackOffsetAnchor) return null
    const margin = playbackOffsetAnchor.rightOffset
    if (!Number.isFinite(margin)) return null
    return Math.max(1, margin)
  }

  /**
   * Re-pin the margin every frame while playback is locked. TradingView applies realtime bars
   * after we do, and a batch shrinks the margin (or pushes candles past the edge) unless the
   * captured margin is written back once those bars exist.
   */
  let playbackHoldRaf = 0
  let playbackInteractUntil = 0
  let playbackInteractBound = false
  let playbackWheelTimer: ReturnType<typeof setTimeout> | null = null
  const playbackUserInteracting = () => performance.now() < playbackInteractUntil

  const stopPlaybackViewportHold = () => {
    if (playbackHoldRaf) cancelAnimationFrame(playbackHoldRaf)
    playbackHoldRaf = 0
  }

  /** Take the margin and candle width the user just left the chart at. */
  const adoptPlaybackViewportFromChart = () => {
    if (!playbackOffsetAnchor) return
    const ts = timeScale()
    if (!ts) return
    try {
      const off = ts.rightOffset?.()
      if (off != null && Number.isFinite(off)) playbackOffsetAnchor.rightOffset = Math.max(1, off)
      const spacing = ts.barSpacing?.()
      if (spacing != null && Number.isFinite(spacing) && spacing > 0.3) {
        playbackOffsetAnchor.barSpacing = spacing
      }
    } catch {
      /* noop */
    }
  }

  const bindPlaybackInteractWatch = () => {
    if (playbackInteractBound) return
    const doc = opts.getIframeDocument?.()
    if (!doc) return
    playbackInteractBound = true
    const pause = () => {
      playbackInteractUntil = Number.POSITIVE_INFINITY
    }
    const resume = () => {
      adoptPlaybackViewportFromChart()
      playbackInteractUntil = performance.now() + 80
    }
    doc.addEventListener('pointerdown', pause, true)
    doc.addEventListener('pointerup', resume, true)
    doc.addEventListener('pointercancel', resume, true)
    doc.addEventListener(
      'wheel',
      () => {
        playbackInteractUntil = performance.now() + 240
        if (playbackWheelTimer) window.clearTimeout(playbackWheelTimer)
        playbackWheelTimer = window.setTimeout(() => {
          playbackWheelTimer = null
          adoptPlaybackViewportFromChart()
          playbackInteractUntil = performance.now() + 80
        }, 220)
      },
      { capture: true, passive: true },
    )
  }

  const runPlaybackViewportHold = () => {
    playbackHoldRaf = 0
    if (opts.isDisposed() || !playbackOffsetAnchor) return
    bindPlaybackInteractWatch()
    if (!playbackUserInteracting()) {
      const ts = timeScale()
      if (ts) {
        beginProgrammaticViewportRestore()
        try {
          applyAnchoredPlaybackViewport(ts, false)
        } catch {
          /* noop */
        }
        endProgrammaticViewportRestore()
      }
    }
    playbackHoldRaf = requestAnimationFrame(runPlaybackViewportHold)
  }

  const ensurePlaybackViewportHold = () => {
    if (playbackHoldRaf || !playbackOffsetAnchor) return
    playbackHoldRaf = requestAnimationFrame(runPlaybackViewportHold)
  }

  /**
   * Apply the locked window purely in bar slots. Returns false when no anchor is active.
   *
   * setVisibleRange must not be used while the replay feed is truncated: TV clamps the range
   * to the bars it actually holds, which snaps the last candle to the right edge (bars pile up
   * against the left wall) and recomputes barSpacing to fill the width (candles grow).
   */
  const applyAnchoredPlaybackViewport = (ts: TvTimeScaleApi, watch = true): boolean => {
    const anchored = playbackRightOffset()
    if (anchored == null) return false
    const pinnedSpacing = playbackOffsetAnchor?.barSpacing
    try {
      if (pinnedSpacing != null) {
        const spacing = ts.barSpacing?.()
        if (spacing == null || Math.abs(spacing - pinnedSpacing) > 0.05) ts.setBarSpacing(pinnedSpacing)
      }
      const off = ts.rightOffset?.()
      if (off == null || Math.abs(off - anchored) > 0.5) ts.setRightOffset(anchored)
    } catch {
      /* TV may reject a scale write mid-layout */
    }
    if (watch) ensurePlaybackViewportHold()
    return true
  }

  const paintPlaybackViewport = (target: TvLockedViewport) => {
    const cc = chart()
    if (!cc || opts.isDisposed()) return
    beginProgrammaticViewportRestore()
    try {
      const ts = cc.getTimeScale()
      if (!applyAnchoredPlaybackViewport(ts)) {
        if (target.barSpacing != null && Number.isFinite(target.barSpacing)) {
          ts.setBarSpacing(target.barSpacing)
        }
        if (target.rightOffset != null && Number.isFinite(target.rightOffset)) {
          ts.setRightOffset(target.rightOffset)
        }
        void cc.setVisibleRange({
          from: normalizeChartTimeSec(target.from),
          to: normalizeChartTimeSec(target.to),
        })?.catch(() => {
          /* TV refuses a range while it has no candles */
        })
      }
    } catch {
      /* TV may reject tight ranges on small screens */
    }
    endProgrammaticViewportRestore()
  }

  const applyPlaybackViewportRange = (saved: TvLockedViewport, immediate = false) => {
    const c = chart()
    if (!c) return
    pendingIncrementalViewport = saved
    if (immediate) {
      if (viewportRestoreRaf) {
        cancelAnimationFrame(viewportRestoreRaf)
        viewportRestoreRaf = 0
      }
      pendingIncrementalViewport = null
      paintPlaybackViewport(saved)
      return
    }
    if (viewportRestoreRaf) return
    viewportRestoreRaf = requestAnimationFrame(() => {
      viewportRestoreRaf = 0
      const target = pendingIncrementalViewport
      pendingIncrementalViewport = null
      if (!target) return
      paintPlaybackViewport(target)
    })
  }

  const restoreViewportAfterIncrementalBar = (saved: TvLockedViewport) => {
    const c = chart()
    if (!c) return
    try {
      const ts = c.getTimeScale()
      if (!applyAnchoredPlaybackViewport(ts)) {
        if (saved.barSpacing != null && Number.isFinite(saved.barSpacing)) {
          ts.setBarSpacing(saved.barSpacing)
        }
        if (saved.rightOffset != null && Number.isFinite(saved.rightOffset)) {
          ts.setRightOffset(saved.rightOffset)
        }
      }
    } catch {
      /* noop */
    }

    pendingIncrementalViewport = saved
    if (viewportRestoreRaf) return
    beginProgrammaticViewportRestore()
    viewportRestoreRaf = requestAnimationFrame(() => {
      viewportRestoreRaf = 0
      const target = pendingIncrementalViewport
      pendingIncrementalViewport = null
      if (!target || opts.isDisposed()) {
        endProgrammaticViewportRestore()
        return
      }
      const cc = chart()
      if (!cc) {
        endProgrammaticViewportRestore()
        return
      }
      try {
        if (!applyAnchoredPlaybackViewport(cc.getTimeScale())) {
          void cc.setVisibleRange({
            from: normalizeChartTimeSec(target.from),
            to: normalizeChartTimeSec(target.to),
          })?.catch(() => {
            /* TV refuses a range while it has no candles */
          })
        }
      } catch {
        /* TV may reject tight ranges on small screens */
      }
      endProgrammaticViewportRestore()
    })
  }

  let pickPreviewClampTimer: ReturnType<typeof setTimeout> | null = null
  const viewportRestoreTimers: ReturnType<typeof setTimeout>[] = []

  const scheduleFullRefresh = (force = false) => {
    if (opts.isDisposed()) return
    if (!chart()) {
      markPendingFullRefresh(force)
      return
    }
    const now = Date.now()
    const elapsed = now - lastRefreshAt
    if (!force && elapsed < REFRESH_THROTTLE_MS) {
      if (refreshTimer) return
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null
        doFullRefresh()
      }, REFRESH_THROTTLE_MS - elapsed)
      return
    }
    if (refreshTimer) {
      window.clearTimeout(refreshTimer)
      refreshTimer = null
    }
    doFullRefresh()
  }

  /** After pick preview truncates bars, pan/zoom may still point past the cut — clamp to revealed data. */
  const schedulePickPreviewViewportClamp = (pastBars: Bar[]) => {
    if (frozenViewport) return
    if (pickPreviewClampTimer) window.clearTimeout(pickPreviewClampTimer)
    pickPreviewClampTimer = window.setTimeout(() => {
      pickPreviewClampTimer = null
      void clampPickPreviewViewport(pastBars)
    }, 80)
  }

  /**
   * Index of the last bar in TradingView's own series.
   *
   * rightOffset counts bar slots back from that bar, so it only describes the same window while
   * the series ends in the same place — which is why a window cannot be carried across a data
   * change without this. Our own bar indices are not a substitute: the feed caps every response,
   * so TV holds a moving window of our array rather than all of it, and the two drift apart.
   * Not on the public time scale API, so it is read off the chart's own model and treated as
   * optional — callers fall back to leaving the offset alone.
   */
  const tvBaseIndex = (): number | null => {
    try {
      const view = opts.getIframeDocument?.()?.defaultView as unknown as
        | { chartWidget?: unknown }
        | null
        | undefined
      const widget = view?.chartWidget as { model?: unknown } | undefined
      if (!widget) return null
      const model = (
        typeof widget.model === 'function' ? (widget.model as () => unknown)() : widget.model
      ) as { timeScale?: unknown } | undefined
      const scale = (
        typeof model?.timeScale === 'function'
          ? (model.timeScale as () => unknown)()
          : model?.timeScale
      ) as { baseIndex?: unknown } | undefined
      if (typeof scale?.baseIndex !== 'function') return null
      const idx = (scale.baseIndex as () => unknown)()
      return typeof idx === 'number' && Number.isFinite(idx) ? idx : null
    } catch {
      return null
    }
  }

  const readLockedViewport = (): TvLockedViewport | null => {
    const c = chart()
    if (!c?.getVisibleRange) return null
    try {
      const r = c.getVisibleRange()
      if (!r || !Number.isFinite(r.from) || !Number.isFinite(r.to)) return null
      const ts = c.getTimeScale()
      const lastMs = opts.replayFeed.getAllBars()[lastSeriesBarIndex()]?.time
      return {
        from: normalizeChartTimeSec(r.from),
        to: normalizeChartTimeSec(r.to),
        barSpacing: ts.barSpacing?.(),
        rightOffset: ts.rightOffset?.(),
        tvBaseIndex: tvBaseIndex() ?? undefined,
        lastBarSec: lastMs == null ? undefined : Math.floor(lastMs / 1000),
      }
    } catch {
      return null
    }
  }

  const RESTORE_VIEWPORT_TIMEOUT_MS = 2500

  /**
   * Bar slots between the series' new end and the captured right edge.
   *
   * A scissors cut drops every bar to the right of the pick. `rightOffset` is measured from
   * whatever bar TradingView currently calls last, and after `resetData` that index is rebased
   * onto the window `getBars` just returned — not the old series. Adding `savedBase - nowBase`
   * therefore counts bars that were loaded past the edge and never on screen, and the chart
   * scrolls. Our own bar list does not rebase, so the slot count from the new end to the bar
   * that sat on the old edge is the offset that leaves that edge, and every candle still in
   * view, where it was.
   */
  const rightOffsetKeepingCapturedEdge = (saved: TvLockedViewport): number | null => {
    const period = opts.replayFeed.getBarPeriodSec()
    if (!Number.isFinite(period) || period <= 0 || !Number.isFinite(saved.to)) return null
    const bars = opts.replayFeed.getAllBars()
    if (!bars.length) return null
    // Counting candles is exact. Dividing time by the interval, below, also counts the hours the
    // market was closed, which have no candle, and slides the chart by as many slots.
    if (saved.lastBarSec != null && saved.rightOffset != null && Number.isFinite(saved.rightOffset)) {
      const wasLast = opts.replayFeed.findBarIndexAtOrBeforeTimeSec(saved.lastBarSec)
      const removed = wasLast - lastSeriesBarIndex()
      if (removed >= 0) return saved.rightOffset + removed
    }
    const edgeSec = normalizeChartTimeSec(saved.to)
    const edgeIdx = opts.replayFeed.findBarIndexAtOrBeforeTimeSec(edgeSec)
    const edgeBar = bars[edgeIdx]
    if (!edgeBar) return null
    const newLast = lastSeriesBarIndex()
    const lastBar = bars[Math.max(0, Math.min(newLast, bars.length - 1))]
    if (!lastBar) return null
    // Series still reaches the captured edge — a pan into history, or nothing was removed.
    if (lastBar.time / 1000 + period * 0.51 >= edgeSec) return null
    const frac = Math.max(0, (edgeSec - edgeBar.time / 1000) / period)
    return edgeIdx - newLast + frac
  }

  let keptEdgeFor: TvLockedViewport | null = null

  const restoreVisibleRangeLocked = async (saved: TvLockedViewport) => {
    const c = chart()
    if (!c) return
    beginProgrammaticViewportRestore()
    try {
      const ts = c.getTimeScale()
      // A scissors cut arms the playback anchor with the margin of the *uncut* series, and the
      // anchored path below would write that margin back — sliding every candle right by the
      // number of bars the cut removed. Work out where the captured edge now sits first, and
      // re-arm the anchor on that, once per captured viewport (retries then hold it as-is).
      if (playbackOffsetAnchor && keptEdgeFor !== saved) {
        const keptOffset = rightOffsetKeepingCapturedEdge(saved)
        if (keptOffset != null && Number.isFinite(keptOffset)) {
          keptEdgeFor = saved
          if (saved.barSpacing != null && Number.isFinite(saved.barSpacing)) {
            ts.setBarSpacing(saved.barSpacing)
          }
          ts.setRightOffset(keptOffset)
          capturePlaybackOffsetAnchor()
          return
        }
      }
      if (applyAnchoredPlaybackViewport(ts)) return
      if (saved.barSpacing != null && Number.isFinite(saved.barSpacing)) {
        ts.setBarSpacing(saved.barSpacing)
      }
      const pinnedOffset = rightOffsetKeepingCapturedEdge(saved)
      if (pinnedOffset != null && Number.isFinite(pinnedOffset)) {
        ts.setRightOffset(pinnedOffset)
        // The anchor was taken before the cut, so its last bar is the old series end and every
        // later play step would see a rewind and give up. Recapture against the bar we just
        // pinned so playback fills the empty space instead of scrolling.
        if (playbackOffsetAnchor) capturePlaybackOffsetAnchor()
        return
      }
      if (saved.rightOffset != null && Number.isFinite(saved.rightOffset)) {
        // Re-base the scroll position against wherever TV's series now ends. Bars dropped off
        // the right — a scissors cut — pull the window along with them unless the offset grows
        // to match, so replaying the captured value unchanged is what shifts the chart.
        const savedBase = saved.tvBaseIndex
        const nowBase = tvBaseIndex()
        const drift =
          savedBase != null && nowBase != null && Number.isFinite(savedBase) ? savedBase - nowBase : 0
        ts.setRightOffset(saved.rightOffset + drift)
        // Spacing and a re-based offset already pin the window exactly. setVisibleRange would
        // refit the captured span to the resized series and undo that, so stop here. Repeat
        // calls recompute the same offset, which keeps the retry burst idempotent.
        if (drift !== 0) return
      }
      await Promise.race([
        c.setVisibleRange({
          from: normalizeChartTimeSec(saved.from),
          to: normalizeChartTimeSec(saved.to),
        }),
        new Promise<void>((resolve) => window.setTimeout(resolve, RESTORE_VIEWPORT_TIMEOUT_MS)),
      ])
    } catch {
      /* TV may reject tight ranges on small screens */
    } finally {
      endProgrammaticViewportRestore()
    }
  }

  const cancelViewportRestoreTimers = () => {
    for (const t of viewportRestoreTimers) window.clearTimeout(t)
    viewportRestoreTimers.length = 0
  }

  const scheduleLockedViewportRestore = (saved: TvLockedViewport) => {
    const target = frozenViewport ?? saved
    cancelViewportRestoreTimers()
    void restoreVisibleRangeLocked(target)
    if (frozenViewport) return
    for (const delay of [50, 150]) {
      viewportRestoreTimers.push(
        window.setTimeout(() => {
          if (opts.isDisposed()) return
          void restoreVisibleRangeLocked(target)
        }, delay),
      )
    }
  }

  const clampPickPreviewViewport = async (pastBars: Bar[]) => {
    const c = chart()
    if (!c?.getVisibleRange || !pastBars.length) return
    try {
      const r = c.getVisibleRange()
      if (!r || !Number.isFinite(r.from) || !Number.isFinite(r.to)) return
      const firstSec = Number(pastBars[0]!.time)
      const lastSec = Number(pastBars[pastBars.length - 1]!.time)
      if (r.from <= lastSec + 120) return
      const span = Math.max(r.to - r.from, REPLAY_VISIBLE_SEC)
      await c.setVisibleRange(
        { from: Math.max(firstSec, lastSec - span * 0.85), to: lastSec + 120 },
        { percentRightMargin: 12 },
      )
      notifyRangeListeners()
    } catch {
      /* TV may reject on small screens */
    }
  }

  const clearCursorTimer = () => {
    if (cursorTimer) {
      window.clearTimeout(cursorTimer)
      cursorTimer = null
    }
  }

  const paintCursorLine = async (_pastBars: Bar[]) => {
    clearCursorTimer()
  }

  const scheduleCursorLine = (_pastBars: Bar[]) => {
    clearCursorTimer()
  }

  const barStepSec = (bars: Bar[]): number => {
    const feedPeriod = opts.replayFeed.getBarPeriodSec()
    if (Number.isFinite(feedPeriod) && feedPeriod > 0) return feedPeriod
    if (bars.length < 2) return 60
    const steps: number[] = []
    for (let i = 1; i < bars.length; i++) {
      const d = Number(bars[i]!.time) - Number(bars[i - 1]!.time)
      if (Number.isFinite(d) && d > 0) steps.push(d)
    }
    if (!steps.length) return 60
    steps.sort((a, b) => a - b)
    return Math.max(60, steps[Math.floor(steps.length / 2)]!)
  }

  const isSubMinuteBarPeriod = (): boolean => opts.replayFeed.getBarPeriodSec() < 60

  const applySubMinuteViewport = async (
    c: TvReplayChartApi,
    past: Bar[],
    pastCountClamped: number,
  ) => {
    if (!past.length) return
    const step = Math.max(1, opts.replayFeed.getBarPeriodSec())
    const defaultVisible = step <= 1 ? 180 : step <= 5 ? 120 : 60
    const visibleCap = step <= 1 ? 360 : TICK_SWAP_VISIBLE_BARS
    const visibleBars = Math.min(visibleCap, Math.max(defaultVisible, pastCountClamped))
    const anchorIdx = Math.max(0, Math.min(past.length - 1, pastCountClamped - 1))
    const firstIdx = Math.max(0, anchorIdx - visibleBars + 1)
    const firstSec = Number(past[firstIdx]!.time)
    const lastSec = Number(past[anchorIdx]!.time)
    const pad = step * Math.max(2, Math.ceil(10 / step))
    try {
      const ts = c.getTimeScale()
      ts.setBarSpacing(REPLAY_BAR_SPACING)
      ts.setRightOffset(12)
      await c.setVisibleRange(
        { from: firstSec - pad, to: lastSec + pad },
        { percentRightMargin: 10 },
      )
    } catch {
      /* TV may reject tight ranges */
    }
  }

  /** Re-zoom after 1m↔5m↔15m swaps — old barSpacing targets the wrong bar duration. */
  const refitViewportAfterIntervalSwap = async (bars: Bar[], pastCount: number) => {
    const c = chart()
    if (!c || !bars.length) return
    const pastCountClamped = Math.max(1, Math.min(Math.round(pastCount), bars.length))
    const past = bars.slice(0, pastCountClamped)

    if (isSubMinuteBarPeriod()) {
      await applySubMinuteViewport(c, past, pastCountClamped)
      return
    }

    const lastSec = Number(past[past.length - 1]!.time)
    const step = barStepSec(bars)

    const visibleBars = Math.min(INTERVAL_SWAP_VISIBLE_BARS, Math.max(8, past.length))
    const firstIdx = Math.max(0, past.length - visibleBars)
    const firstSec = Number(past[firstIdx]!.time)

    if (past.length < 8) {
      const dataSpan = Math.max(step, lastSec - firstSec)
      const pad = Math.max(step * 4, dataSpan * 2)
      const mid = (firstSec + lastSec) / 2
      try {
        const ts = c.getTimeScale()
        ts.setBarSpacing(REPLAY_BAR_SPACING)
        ts.setRightOffset(REPLAY_RIGHT_OFFSET)
        await c.setVisibleRange(
          { from: mid - pad, to: mid + pad },
          { percentRightMargin: 14 },
        )
      } catch {
        /* TV may reject tight ranges */
      }
      return
    }

    try {
      // Keep the candle size the trader was looking at, as TradingView does on its own charts. A
      // window scrolled into history means nothing in another interval, so that returns to the cursor.
      const ts = c.getTimeScale()
      const spacing = ts.barSpacing?.()
      if (spacing == null || !(spacing >= 2 && spacing <= 40)) ts.setBarSpacing(REPLAY_BAR_SPACING)
      const offset = ts.rightOffset?.()
      if (offset == null || !(offset >= 2 && offset <= 40)) ts.setRightOffset(REPLAY_RIGHT_OFFSET)
      notifyRangeListeners()
    } catch {
      /* TV may reject on small screens */
    }
  }

  const scheduleIntervalSwapRefit = (bars: Bar[], pastCount: number) => {
    requestAnimationFrame(() => {
      if (opts.isDisposed()) return
      void refitViewportAfterIntervalSwap(bars, pastCount)
    })
  }

  const runIntervalSwapRefresh = (
    bars: Bar[],
    pastCountClamped: number,
    lockedViewport: TvLockedViewport | null,
    swapOpts?: { refit?: boolean; barPeriodSec?: number },
  ) => {
    cancelViewportRestoreTimers()
    cancelIncrementalViewportRaf()

    if (swapOpts?.refit === true) {
      replayLockedViewport = null
      scheduleFullRefresh(true)
      swapTransition = resetBridgePhase !== 'idle'
      scheduleIntervalSwapRefit(bars, pastCountClamped)
    } else if (
      lockedViewport &&
      !(swapOpts?.barPeriodSec != null && swapOpts.barPeriodSec < 60)
    ) {
      replayLockedViewport = lockedViewport
      doFullRefreshWithLockedViewport(lockedViewport, true)
    } else {
      replayLockedViewport = null
      scheduleFullRefresh(true)
      if (swapOpts?.barPeriodSec != null && swapOpts.barPeriodSec < 60) {
        scheduleIntervalSwapRefit(bars, pastCountClamped)
      }
    }
    ensureRangeHooks()
  }

  const applyReplayViewport = async (pastBars: Bar[]) => {
    const c = chart()
    if (!c || !pastBars.length) return

    if (isSubMinuteBarPeriod()) {
      await applySubMinuteViewport(c, pastBars, pastBars.length)
      return
    }

    applyViewportAroundBarIndex(pastBars.length - 1, { preserveBarSpacing: false })
  }

  const notifyRangeListeners = () => {
    for (const fn of rangeListeners) {
      try {
        fn()
      } catch {
        /* listener may be stale */
      }
    }
  }

  /**
   * A bar-spacing change we did not make is a user zoom — adopt it as the new pinned width
   * so playback keeps candle size stable at whatever the user chose.
   */
  const adoptUserBarSpacing = () => {
    if (!playbackOffsetAnchor || isProgrammaticViewportRestore()) return
    const ts = timeScale()
    if (!ts) return
    try {
      const spacing = ts.barSpacing?.()
      if (spacing == null || !Number.isFinite(spacing) || spacing <= 0.3) return
      playbackOffsetAnchor.barSpacing = spacing
    } catch {
      /* noop */
    }
  }

  const ensureRangeHooks = () => {
    const c = chart()
    if (!c) return
    if (!rangeSubscribed) {
      try {
        const ts = c.getTimeScale()
        ts.barSpacingChanged().subscribe(null, () => {
          adoptUserBarSpacing()
          notifyRangeListeners()
        })
        ts.rightOffsetChanged().subscribe(null, notifyRangeListeners)
        rangeSubscribed = true
      } catch {
        /* noop */
      }
    }
    if (!visibleRangeSubscribed) {
      try {
        const onVr = c.onVisibleRangeChanged?.()
        if (onVr) {
          onVr.subscribe(null, notifyRangeListeners)
          visibleRangeSubscribed = true
        }
      } catch {
        /* noop */
      }
    }
  }

  const canStreamRealtimeBars = (): boolean => opts.replayFeed.hasBarListeners()

  const normalizeChartTimeSec = (raw: number): number => {
    return raw > 1e11 ? Math.floor(raw / 1000) : Math.floor(raw)
  }

  /** Keep the forming candle at ~72% across the visible window (FxReplay-style). */
  const anchorLockedViewportToCursor = (
    saved: TvLockedViewport,
    pastBars: Bar[],
    pastCount: number,
  ): TvLockedViewport => {
    if (!pastBars.length || pastCount < 1) return saved
    const lastSec = Number(pastBars[pastCount - 1]!.time)
    if (!Number.isFinite(lastSec)) return saved
    const from = normalizeChartTimeSec(saved.from)
    const to = normalizeChartTimeSec(saved.to)
    const viewSpan = Math.max(60, to - from)
    const anchorRatio = 0.72
    const newFrom = lastSec - viewSpan * anchorRatio
    const newTo = newFrom + viewSpan
    return { ...saved, from: newFrom, to: newTo }
  }

  /** During playback, optionally follow the cursor (live loop). Fixed pan/zoom skips anchoring. */
  const advancePlaybackViewport = (
    saved: TvLockedViewport,
    pastBars: Bar[],
    prevPastCount: number,
    pastCount: number,
    playing?: boolean,
    preserveFixed?: boolean,
  ): TvLockedViewport => {
    if (preserveFixed || !playing || pastCount <= prevPastCount || !pastBars.length) return saved
    return anchorLockedViewportToCursor(saved, pastBars, pastCount)
  }

  const commitPlaybackViewport = (
    saved: TvLockedViewport,
    pastBars: Bar[],
    prevPastCount: number,
    pastCount: number,
    opts2?: { playing?: boolean; force?: boolean; preserveViewport?: boolean },
  ) => {
    const preserveFixed = opts2?.preserveViewport === true
    const next = advancePlaybackViewport(
      saved,
      pastBars,
      prevPastCount,
      pastCount,
      opts2?.playing,
      preserveFixed,
    )
    replayLockedViewport = next
    applyPlaybackViewportRange(next, opts2?.playing === true)
  }

  /** Locked pan/zoom is invalid when the viewport spans hours but only a few bars are revealed. */
  const viewportCoversReveal = (saved: TvLockedViewport, pastBars: Bar[]): boolean => {
    if (pastBars.length < 2) return false
    const firstSec = Number(pastBars[0]!.time)
    const lastSec = Number(pastBars[pastBars.length - 1]!.time)
    const dataSpan = Math.max(60, lastSec - firstSec)
    const from = normalizeChartTimeSec(saved.from)
    const to = normalizeChartTimeSec(saved.to)
    const viewSpan = Math.max(60, to - from)
    if (viewSpan > dataSpan * 6 && pastBars.length < 48) return false
    const mid = (firstSec + lastSec) / 2
    return mid >= from - dataSpan && mid <= to + dataSpan
  }

  /** Only the newest re-assert loop may run; older ones would pull the chart their own way. */
  let bootViewportRun = 0
  let traderMovedView = false
  let traderInputDoc: Document | null = null

  const watchTraderInput = () => {
    const doc = opts.getIframeDocument?.()
    if (!doc || traderInputDoc === doc) return
    traderInputDoc = doc
    const took = () => {
      traderMovedView = true
      bootViewportRun++
    }
    for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
      doc.addEventListener(type, took, { capture: true, passive: true })
    }
  }

  /** Read fresh each time: history added on the left renumbers every candle. */
  const cursorBarIndex = (): number =>
    Math.min(opts.replayFeed.getRevealedCount(), opts.replayFeed.getAllBars().length) - 1

  const scrollReplayCursorIntoView = (keepTraderView = false) => {
    if (cursorBarIndex() < 0) return
    watchTraderInput()
    if (keepTraderView && traderMovedView) return
    traderMovedView = false
    const run = ++bootViewportRun
    if (!keepTraderView || !bootViewportLooksApplied(cursorBarIndex())) {
      applyViewportAroundBarIndex(cursorBarIndex(), { preserveBarSpacing: false })
    }

    // TV can re-fit to the data span right after resetData/getBars settle, which collapses
    // the window. Re-assert the bar layout until it sticks.
    const verifyBootViewport = (attempt = 0) => {
      if (run !== bootViewportRun) return
      if (attempt >= BOOT_VIEWPORT_VERIFY_DELAYS.length || opts.isDisposed()) return
      // A pinned viewport means playback or the trader now owns the view — re-asserting the
      // boot window here would yank them back to it.
      if (frozenViewport || replayLockedViewport) return
      if (!bootViewportLooksApplied(cursorBarIndex())) {
        applyViewportAroundBarIndex(cursorBarIndex(), { preserveBarSpacing: false })
      }
      window.setTimeout(
        () => verifyBootViewport(attempt + 1),
        BOOT_VIEWPORT_VERIFY_DELAYS[attempt],
      )
    }
    window.setTimeout(() => verifyBootViewport(0), 80)
  }

  /**
   * TV applies a footer range button's window itself, but when the button also changes the
   * interval our swap resets the series mid-flight and that window is lost (or the old one is
   * restored over it). So it is set again here, once the swap has settled.
   */
  const applyFooterRangeWindow = (spanSec: number) => {
    const c = chart()
    if (!c || !Number.isFinite(spanSec) || spanSec <= 0 || opts.isDisposed()) return
    const all = opts.replayFeed.getAllBars()
    const revealed = Math.min(opts.replayFeed.getRevealedCount(), all.length)
    if (!all.length || revealed < 1) return
    const lastSec = Math.floor(all[revealed - 1]!.time / 1000)
    const margin = Math.max(60, opts.replayFeed.getBarPeriodSec()) * 10
    beginProgrammaticViewportRestore()
    try {
      void c.setVisibleRange({ from: lastSec - spanSec, to: lastSec + margin })?.catch(() => {
        /* TV refuses a range while it has no candles */
      })
    } catch {
      /* TV may reject a range while it is still loading */
    }
    endProgrammaticViewportRestore()
  }

  const scrollToWallTimeSec = (timeSec: number) => {
    const allTv = opts.replayFeed.getAllBars()
    if (!allTv.length || !Number.isFinite(timeSec)) return
    const anchorIdx = opts.replayFeed.findBarIndexAtOrBeforeTimeSec(timeSec)
    applyViewportAroundBarIndex(anchorIdx, { preserveBarSpacing: false })
  }

  const resolveViewportBarSpacing = (ts: TvTimeScaleApi, preserveBarSpacing?: boolean): number => {
    if (preserveBarSpacing) {
      const cur = ts.barSpacing?.()
      if (cur != null && Number.isFinite(cur) && cur >= 3 && cur <= 14) return cur
    }
    return DEFAULT_BOOT_BAR_SPACING
  }

  /** Candle slots across the chart on open. */
  const bootVisibleBars = (): number => {
    const periodSec = Math.max(1, opts.replayFeed.getBarPeriodSec())
    if (periodSec < 60) {
      return Math.max(20, Math.min(TICK_SWAP_VISIBLE_BARS, Math.round(DEFAULT_BOOT_WINDOW_SEC / periodSec)))
    }
    const width = timeScale()?.width() ?? 0
    const fit = width >= 50 ? Math.round(width / BOOT_CANDLE_PX) : 80
    return Math.max(BOOT_MIN_CANDLES, Math.min(BOOT_MAX_CANDLES, fit))
  }

  /** Index of the last bar TV currently has in the series (truncated feed ends at the cursor). */
  const lastSeriesBarIndex = (): number => {
    const allTv = opts.replayFeed.getAllBars()
    if (!allTv.length) return 0
    if (opts.replayFeed.useTvFullSeriesMaskMode()) return allTv.length - 1
    return Math.max(0, Math.min(opts.replayFeed.getRevealedCount(), allTv.length) - 1)
  }

  /**
   * Index of the first bar TV currently has. Not always 0: getBars caps each response and
   * filters it to the window TV asked for, and both trim from the front, so early history we
   * hold may never have reached the chart. Bars before this draw no candle.
   */
  const firstSeriesBarIndex = (): number => {
    const allTv = opts.replayFeed.getAllBars()
    if (!allTv.length) return 0
    const servedMs = opts.replayFeed.getServedFirstBarTimeMs()
    if (servedMs == null) return 0
    let lo = 0
    let hi = allTv.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (allTv[mid]!.time < servedMs) lo = mid + 1
      else hi = mid
    }
    return allTv[lo]!.time < servedMs ? 0 : lo
  }

  /**
   * Bar-slot layout for the boot window: total visible slots, how many sit left of the
   * cursor (revealed candles) and how many sit right of it (empty replay space).
   */
  const bootViewportLayout = (anchorIdx: number) => {
    const totalBars = bootVisibleBars()
    const barsAfter = Math.max(1, Math.round(totalBars * (1 - BOOT_CURSOR_ANCHOR_RATIO)))
    // rightOffset is measured from the last bar in the series, not from the cursor.
    const rightOffset = Math.max(1, barsAfter + (anchorIdx - lastSeriesBarIndex()))
    return { totalBars, barsAfter, rightOffset }
  }

  /**
   * Right offset (in bar slots) that puts the cursor at the anchor ratio, derived from the
   * bar spacing TV actually applied rather than the spacing we asked for — TV clamps spacing,
   * and a stale assumption here scrolls every candle off the left edge.
   */
  const bootRightOffsetFromActualSpacing = (
    ts: TvTimeScaleApi,
    anchorIdx: number,
  ): number | null => {
    const width = ts.width()
    if (!Number.isFinite(width) || width < 50) return null
    const actualSpacing = ts.barSpacing?.()
    const spacing =
      actualSpacing != null && Number.isFinite(actualSpacing) && actualSpacing > 0.3
        ? actualSpacing
        : DEFAULT_BOOT_BAR_SPACING
    const visibleBars = Math.max(8, Math.floor(width / spacing))
    const barsAfter = Math.round(visibleBars * (1 - BOOT_CURSOR_ANCHOR_RATIO))
    // Never push all data off screen: keep a quarter of the window filled where bars exist.
    const minDataBars = Math.min(anchorIdx + 1, Math.ceil(visibleBars * 0.25))
    const maxOffset = Math.max(1, visibleBars - Math.max(1, minDataBars))
    const raw = barsAfter + (anchorIdx - lastSeriesBarIndex())
    return Math.max(1, Math.min(raw, maxOffset))
  }

  /** True when TV's bar spacing / right offset already match the boot window. */
  const bootViewportLooksApplied = (anchorIdx: number): boolean => {
    const ts = timeScale()
    if (!ts) return false
    try {
      const width = ts.width()
      if (width < 50) return false
      const { totalBars } = bootViewportLayout(anchorIdx)
      const targetSpacing = width / totalBars
      const spacing = ts.barSpacing?.()
      if (spacing == null || !Number.isFinite(spacing)) return false
      if (Math.abs(spacing - targetSpacing) > Math.max(0.6, targetSpacing * 0.25)) return false
      const wantOffset = bootRightOffsetFromActualSpacing(ts, anchorIdx)
      const offset = ts.rightOffset?.()
      if (wantOffset != null && offset != null && Number.isFinite(offset)) {
        if (Math.abs(offset - wantOffset) > Math.max(2, wantOffset * 0.25)) return false
      }
      return true
    } catch {
      return false
    }
  }

  /**
   * Position the cursor bar inside the boot window using bar spacing + right offset only.
   * setVisibleRange is deliberately avoided here: TV clamps a requested range to the span of
   * data it actually holds, so with a truncated replay feed it collapses the axis to the few
   * revealed bars. Right offset is expressed in bar slots, so it reserves genuine empty space
   * to the right of the last bar for replay to fill.
   *
   * Applied in two phases — spacing first, then offset from the spacing TV settled on.
   */
  const applyViewportAroundBarIndex = (
    anchorIdx: number,
    viewOpts?: { preserveBarSpacing?: boolean },
  ) => {
    const allTv = opts.replayFeed.getAllBars()
    if (!allTv.length) return
    const anchor = Math.max(0, Math.min(anchorIdx, allTv.length - 1))

    const applySpacing = () => {
      const c = chart()
      if (!c) return
      try {
        const ts = c.getTimeScale()
        const width = ts.width()
        const { totalBars } = bootViewportLayout(anchor)
        const spacing = viewOpts?.preserveBarSpacing
          ? resolveViewportBarSpacing(ts, true)
          : width >= 50
            ? Math.max(0.6, Math.min(40, width / totalBars))
            : DEFAULT_BOOT_BAR_SPACING
        ts.setBarSpacing(spacing)
      } catch {
        /* noop */
      }
    }

    const applyOffset = () => {
      const c = chart()
      if (!c) return
      try {
        const ts = c.getTimeScale()
        const offset = bootRightOffsetFromActualSpacing(ts, anchor)
        if (offset != null) ts.setRightOffset(offset)
      } catch {
        /* noop */
      }
    }

    applySpacing()
    requestAnimationFrame(() => {
      applyOffset()
      requestAnimationFrame(() => {
        applySpacing()
        applyOffset()
      })
    })
  }

  const viewportAnchorTimeSec = (anchorRatio = 0.62): number | null => {
    const ts = timeScale()
    const w = ts?.width() ?? 0
    if (w < 2) return null
    const plotX = w * Math.max(0.05, Math.min(0.95, anchorRatio))
    return plotXToTimeSec(plotX)
  }

  const replayIndexAtViewportAnchor = (anchorRatio = 0.62): number => {
    const sec = viewportAnchorTimeSec(anchorRatio)
    const bars = opts.replayFeed.getAllBars()
    if (sec == null || !bars.length) {
      return Math.max(1, opts.replayFeed.getRevealedCount())
    }
    const cap = bars.length - 1
    const barIdx = opts.replayFeed.findNearestBarIndexAtTimeSec(sec, cap)
    return Math.max(1, Math.min(bars.length, barIdx + 1))
  }

  const applyReplayState = (
    pastBars: Bar[],
    allBars: Bar[],
    opts2?: {
      fit?: boolean
      pickPreview?: boolean
      playing?: boolean
      force?: boolean
      preserveViewport?: boolean
      restoreVisibleRange?: TvLockedViewport
      decoupled?: boolean
      decoupledStepOnly?: boolean
      stepPreserveView?: boolean
    },
  ) => {
    if (!pastBars.length || !allBars.length) return
    const pastCount = pastBars.length
    if (opts2?.force) lastPastCount = -1

    const streamBars = canStreamRealtimeBars()

    const incremental =
      streamBars &&
      !opts2?.pickPreview &&
      !opts2?.force &&
      lastPastCount > 0 &&
      pastCount === lastPastCount + 1

    if (opts2?.preserveViewport && opts2?.restoreVisibleRange) {
      if (!opts2?.playing || opts2?.force) {
        replayLockedViewport = opts2.restoreVisibleRange
      }
    }

    const holdViewportRaw =
      frozenViewport ??
      replayLockedViewport ??
      (opts2?.preserveViewport && !opts2?.pickPreview && opts2?.restoreVisibleRange
        ? opts2.restoreVisibleRange
        : null)

    let holdViewport =
      holdViewportRaw &&
      (opts2?.decoupledStepOnly === true ||
        opts2?.stepPreserveView === true ||
        (opts2?.playing && opts2?.preserveViewport) ||
        // Scissors / seek: caller passed an explicit range — honor it (second-step force paint
        // otherwise drops hold via viewportCoversReveal and jumps the line to the chart end).
        (opts2?.preserveViewport === true && opts2?.restoreVisibleRange != null) ||
        viewportCoversReveal(holdViewportRaw, pastBars))
        ? holdViewportRaw
        : null

    // Play with a pinned viewport: never fall through to scrollReplayCursorIntoView / REPLAY_BAR_SPACING.
    if (!holdViewport && opts2?.playing && opts2?.preserveViewport && replayLockedViewport) {
      holdViewport = replayLockedViewport
    }

    const skipViewportRestoreRetries = opts2?.playing === true && opts2?.preserveViewport === true
    if (skipViewportRestoreRetries) cancelViewportRestoreTimers()

    const lockedViewportNow = (): TvLockedViewport =>
      replayLockedViewport ?? holdViewport!

    const applyHeldViewportAfterBar = () => {
      cancelViewportRestoreTimers()
      if (!holdViewport) {
        if (opts2?.playing && replayLockedViewport) {
          applyPlaybackViewportRange(replayLockedViewport, true)
        } else if (opts2?.playing && !opts2?.preserveViewport) {
          scrollReplayCursorIntoView()
        }
        return
      }
      if (opts2?.playing && opts2?.preserveViewport) {
        const lockedNow = lockedViewportNow()
        // Fixed pan/zoom during play — restore bar spacing/range only, do not follow cursor.
        applyPlaybackViewportRange(lockedNow, true)
      } else if (opts2?.playing && holdViewport) {
        commitPlaybackViewport(holdViewport, pastBars, prevPastCount, pastCount, opts2)
      } else {
        restoreViewportAfterIncrementalBar(holdViewport)
      }
    }

    const refreshWithLockedViewport = () => {
      if (!holdViewport) return
      if (opts2?.playing && opts2?.preserveViewport && streamBars) {
        applyPlaybackViewportRange(lockedViewportNow(), true)
        return
      }
      doFullRefreshWithLockedViewport(holdViewport, !skipViewportRestoreRetries)
    }

    const prevPastCount = lastPastCount
    // Right after an interval change `lastPastCount` is unknown, but the feed knows how many candles
    // it gave the chart. Fewer now means candles have to go, which a feed-only update cannot do.
    const dropsShownBars = prevPastCount < 0 && pastCount < opts.replayFeed.getRevealedCount()

    if (opts2?.pickPreview) {
      opts.replayFeed.setPickSplitIndex(pastCount - 1)
      lastPastCount = pastCount
      // Scissors pick freezes the viewport — feed-only update, no chart reset loop.
      if (frozenViewport) {
        ensureRangeHooks()
        return
      }
    }

    const sameRevealCount =
      pastCount === prevPastCount && pastBars.length > 0 && !opts2?.pickPreview
    const replayRewind =
      !opts2?.pickPreview &&
      (prevPastCount > 0
        ? pastCount < prevPastCount
        : dropsShownBars && (opts2?.stepPreserveView === true || opts2?.decoupledStepOnly === true))
    const replayStepForward =
      opts2?.playing &&
      !opts2?.pickPreview &&
      !opts2?.force &&
      prevPastCount > 0 &&
      pastCount > prevPastCount &&
      pastCount - prevPastCount <= maxRealtimeEmitBatch()
    const multiBarStep =
      streamBars &&
      prevPastCount > 0 &&
      pastCount > prevPastCount + 1 &&
      pastCount - prevPastCount <= maxRealtimeEmitBatch() &&
      !opts2?.pickPreview &&
      !opts2?.force
    const playingRevealJump =
      opts2?.playing &&
      !opts2?.pickPreview &&
      !opts2?.force &&
      streamBars &&
      prevPastCount > 0 &&
      pastCount > prevPastCount

    if (!opts2?.pickPreview) {
      lastPickPreviewSplit = -1
      if (!sameRevealCount) {
        opts.replayFeed.setRevealCountIfChanged(pastCount)
      }
      const last = pastBars[pastCount - 1]
      // The candle that was still forming may have been finished by this step.
      const finished = prevPastCount > 0 && pastCount > prevPastCount ? pastBars[prevPastCount - 1] : null
      if (finished) {
        opts.replayFeed.patchBarAtIndex(prevPastCount - 1, finished)
        if (opts2?.decoupled && !opts2.force && streamBars) opts.replayFeed.emitRealtimeBar(barToTv(finished))
      }
      if (last) opts.replayFeed.patchBarAtIndex(pastCount - 1, last)
    }

    // Locked play resume: keep cursor on screen — viewport only, no resetData.
    // Decoupled replay still patches the forming candle OHLC on each sub-minute step.
    if (
      opts2?.playing &&
      !opts2?.pickPreview &&
      !opts2?.force &&
      opts2?.preserveViewport &&
      holdViewport &&
      sameRevealCount
    ) {
      if (opts2?.decoupled && streamBars) {
        const last = pastBars[pastCount - 1]
        if (last) {
          opts.replayFeed.patchBarAtIndex(pastCount - 1, last)
          opts.replayFeed.emitRealtimeBar(barToTv(last))
        }
      }
      applyPlaybackViewportRange(lockedViewportNow(), true)
      lastPastCount = pastCount
      ensureRangeHooks()
      return
    }

    // Playback steps: prefer realtime bar emit; reserve resetData for rewind/seek only.
    if (opts2?.playing && !opts2?.pickPreview && !opts2?.force && replayStepForward) {
      if (streamBars) {
        for (let i = prevPastCount; i < pastCount; i++) {
          opts.replayFeed.emitRealtimeBar(barToTv(pastBars[i]!))
        }
        applyHeldViewportAfterBar()
      } else if (holdViewport) {
        refreshWithLockedViewport()
        applyHeldViewportAfterBar()
      } else {
        scheduleFullRefresh(true)
        applyHeldViewportAfterBar()
      }
      if (!cursorSuppressed) scheduleCursorLine(pastBars)
      lastPastCount = pastCount
      ensureRangeHooks()
      return
    }

    // Decoupled / multi-bar reveal (e.g. 1m chart + 5m replay step reveals ~5 bars).
    if (playingRevealJump && !replayStepForward) {
      opts.replayFeed.setRevealCountIfChanged(pastCount)
      for (let i = prevPastCount; i < pastCount; i++) {
        opts.replayFeed.emitRealtimeBar(barToTv(pastBars[i]!))
      }
      if (holdViewport) applyHeldViewportAfterBar()
      else if (!cursorSuppressed) scheduleCursorLine(pastBars)
      lastPastCount = pastCount
      ensureRangeHooks()
      return
    }

    // Play kickoff with force (unlocked / live-end loop): avoid resetData when streaming works.
    if (opts2?.playing && opts2?.force && !opts2?.pickPreview && holdViewport && streamBars) {
      if (prevPastCount > 0 && pastCount > prevPastCount) {
        for (let i = prevPastCount; i < pastCount; i++) {
          opts.replayFeed.emitRealtimeBar(barToTv(pastBars[i]!))
        }
      }
      const kickoffViewport =
        opts2.preserveViewport === true
          ? holdViewport
          : anchorLockedViewportToCursor(holdViewport, pastBars, pastCount)
      replayLockedViewport = kickoffViewport
      applyPlaybackViewportRange(kickoffViewport, opts2.preserveViewport === true)
      lastPastCount = pastCount
      ensureRangeHooks()
      return
    }

    if (
      !opts2?.pickPreview &&
      replayRewind &&
      opts2?.playing &&
      opts2?.preserveViewport &&
      holdViewport
    ) {
      // Loop rewind during play — reset series once, then restore locked pan/zoom/bar spacing.
      doFullRefreshWithLockedViewport(holdViewport, false)
      if (!cursorSuppressed) scheduleCursorLine(pastBars)
      lastPastCount = pastCount
      ensureRangeHooks()
      return
    }

    if (
      !opts2?.pickPreview &&
      replayRewind &&
      (opts2?.force === true || opts2?.playing || dropsShownBars || pastCount < prevPastCount)
    ) {
      if (holdViewport) {
        refreshWithLockedViewport()
      } else {
        scheduleFullRefresh(true)
        if (opts2?.fit && !opts2?.preserveViewport) void applyReplayViewport(pastBars)
        else if (
          !opts2?.decoupledStepOnly &&
          !opts2?.stepPreserveView &&
          !opts2?.preserveViewport &&
          !(opts2?.playing && replayLockedViewport)
        ) {
          scrollReplayCursorIntoView()
        }
      }
      if (!cursorSuppressed) scheduleCursorLine(pastBars)
      lastPastCount = pastCount
      ensureRangeHooks()
      return
    }

    if (holdViewport && incremental) {
      const lastBar = pastBars[pastCount - 1]!
      cancelViewportRestoreTimers()
      cancelIncrementalViewportRaf()
      opts.replayFeed.emitRealtimeBar(barToTv(lastBar))
      applyHeldViewportAfterBar()
      if (!opts2?.playing && !opts2?.pickPreview && !cursorSuppressed) scheduleCursorLine(pastBars)
    } else if (sameRevealCount && streamBars && !opts2?.decoupledStepOnly && !opts2?.stepPreserveView) {
      // Forming candle OHLC update (decoupled replay, tick-in-minute, etc.) — no full reset.
      opts.replayFeed.emitRealtimeBar(barToTv(pastBars[pastCount - 1]!))
      if (holdViewport) restoreViewportAfterIncrementalBar(holdViewport)
      else if (!opts2?.playing && !cursorSuppressed) scheduleCursorLine(pastBars)
    } else if (multiBarStep) {
      for (let i = prevPastCount; i < pastCount; i++) {
        opts.replayFeed.emitRealtimeBar(barToTv(pastBars[i]!))
      }
      if (holdViewport) applyHeldViewportAfterBar()
      else if (!opts2?.playing && !cursorSuppressed) scheduleCursorLine(pastBars)
    } else if (
      (opts2?.decoupledStepOnly || opts2?.stepPreserveView) &&
      !opts2?.pickPreview
    ) {
      // Replay step interval change — feed-only update + restore pan/zoom (no resetData).
      opts.replayFeed.setRevealCountIfChanged(pastCount)
      if (prevPastCount > 0 && pastCount > prevPastCount) {
        for (let i = prevPastCount; i < pastCount; i++) {
          const bar = pastBars[i]
          if (!bar) continue
          opts.replayFeed.patchBarAtIndex(i, bar)
          if (streamBars) opts.replayFeed.emitRealtimeBar(barToTv(bar))
        }
      } else {
        const lastBar = pastBars[pastCount - 1]
        if (lastBar) {
          opts.replayFeed.patchBarAtIndex(pastCount - 1, lastBar)
          if (streamBars) opts.replayFeed.emitRealtimeBar(barToTv(lastBar))
        }
      }
      if (holdViewport) restoreViewportAfterIncrementalBar(holdViewport)
      else if (!opts2?.playing && !cursorSuppressed) scheduleCursorLine(pastBars)
    } else if (holdViewport) {
      refreshWithLockedViewport()
      if (!opts2?.playing && !opts2?.pickPreview && !cursorSuppressed) scheduleCursorLine(pastBars)
    } else if (incremental) {
      const lastBar = pastBars[pastCount - 1]!
      opts.replayFeed.emitRealtimeBar(barToTv(lastBar))
      if (holdViewport) applyHeldViewportAfterBar()
      if (!opts2?.playing && !opts2?.pickPreview && !cursorSuppressed) scheduleCursorLine(pastBars)
    } else {
      if (holdViewport) {
        refreshWithLockedViewport()
      } else if (
        opts2?.playing &&
        opts2?.preserveViewport &&
        replayLockedViewport &&
        pastCount > prevPastCount &&
        prevPastCount > 0
      ) {
        // Locked play without streaming listeners — avoid naked resetData refit.
        for (let i = prevPastCount; i < pastCount; i++) {
          opts.replayFeed.emitRealtimeBar(barToTv(pastBars[i]!))
        }
        applyPlaybackViewportRange(replayLockedViewport, true)
      } else {
        scheduleFullRefresh(
          opts2?.fit === true ||
            opts2?.force === true ||
            (opts2?.playing === true && pastCount > prevPastCount),
        )
        if (opts2?.pickPreview) {
          schedulePickPreviewViewportClamp(pastBars)
        } else if (opts2?.fit === true) {
          void paintCursorLine(pastBars)
        } else if (!opts2?.playing && !cursorSuppressed) {
          scheduleCursorLine(pastBars)
        }
        if (opts2?.fit === true && !opts2?.preserveViewport) void applyReplayViewport(pastBars)
        else if (
          !opts2?.decoupledStepOnly &&
          !opts2?.stepPreserveView &&
          !opts2?.playing &&
          !opts2?.preserveViewport &&
          !opts2?.pickPreview &&
          pastCount < allBars.length
        ) {
          requestAnimationFrame(() => scrollReplayCursorIntoView())
        }
      }
    }

    lastPastCount = pastCount
    ensureRangeHooks()
  }

  const visibleRangeSec = (): { from: number; to: number } | null => {
    const c = chart()
    if (!c?.getVisibleRange) return null
    try {
      const r = c.getVisibleRange()
      if (!r || !Number.isFinite(r.from) || !Number.isFinite(r.to)) return null
      const from = normalizeChartTimeSec(r.from)
      const to = normalizeChartTimeSec(r.to)
      if (to <= from) return null
      return { from, to }
    } catch {
      return null
    }
  }

  const timeScale = (): TvTimeScaleApi | null => {
    try {
      return chart()?.getTimeScale() ?? null
    } catch {
      return null
    }
  }

  /** Map plot X (TV time-scale coords) → unix seconds using the visible range. */
  const plotXToTimeSec = (plotX: number): number | null => {
    const ts = timeScale()
    const range = visibleRangeSec()
    if (!ts || !range) return null
    const w = ts.width()
    if (w < 2) return null
    const t = Math.max(0, Math.min(1, plotX / w))
    return Math.floor(range.from + t * (range.to - range.from))
  }

  const chartVisibleRangeRaw = (): { from: number; to: number } | null => {
    const c = chart()
    if (!c?.getVisibleRange) return null
    try {
      const r = c.getVisibleRange()
      if (!r || !Number.isFinite(r.from) || !Number.isFinite(r.to)) return null
      if (r.to <= r.from) return null
      return { from: r.from, to: r.to }
    } catch {
      return null
    }
  }

  const chartUsesMillisecondTime = (): boolean => {
    const raw = chartVisibleRangeRaw()
    return !!(raw && Math.abs(raw.from) > 1e11)
  }

  const linearPlotXForTimeSec = (targetSec: number, plotWidth: number): number | null => {
    const range = visibleRangeSec()
    if (!range) return null
    const span = range.to - range.from
    if (!Number.isFinite(span) || span <= 0) return null
    const t = (targetSec - range.from) / span
    if (!Number.isFinite(t)) return null
    return Math.max(0, Math.min(plotWidth, t * plotWidth))
  }

  /** TV builds disagree on seconds vs ms for minute+ bars — pick the candidate closest to the visible range. */
  const timeArgCandidatesFromSec = (targetSec: number): number[] => {
    const ms = targetSec * 1000
    if (opts.replayFeed.getBarPeriodSec() >= 60) return [targetSec, ms]
    return chartUsesMillisecondTime() ? [ms, targetSec] : [targetSec, ms]
  }

  const plotTimeSecAt = (ts: TvTimeScaleApi, x: number): number | null => {
    try {
      const raw = ts.coordinateToTime(x)
      if (raw == null) return null
      const sec = normalizeChartTimeSec(raw)
      return Number.isFinite(sec) ? sec : null
    } catch {
      return null
    }
  }

  /**
   * Invert `coordinateToTime` — the only time↔pixel primitive the Charting Library exposes.
   * Bisecting it keeps bar X in the same space the pointer is mapped through, so the scissors
   * line lands on the candle under the cursor.
   */
  const bisectPlotXForTimeSec = (ts: TvTimeScaleApi, targetSec: number, w: number): number | null => {
    const tLeft = plotTimeSecAt(ts, 0)
    const tRight = plotTimeSecAt(ts, w)
    if (tLeft == null || tRight == null || tRight <= tLeft) return null
    if (targetSec <= tLeft || targetSec >= tRight) return null
    let lo = 0
    let hi = w
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      const sec = plotTimeSecAt(ts, mid)
      if (sec == null) return null
      if (sec < targetSec) lo = mid
      else hi = mid
    }
    return (lo + hi) / 2
  }

  /** Plot-area X (same coordinate space as `coordinateToTime`). */
  const timeSecToPlotX = (targetSec: number): number | null => {
    const ts = timeScale()
    if (!ts) return null
    const w = ts.width()
    if (w < 2) return null

    if (typeof ts.timeToCoordinate === 'function') {
      for (const t of timeArgCandidatesFromSec(targetSec)) {
        try {
          const x = ts.timeToCoordinate(t)
          if (x == null || !Number.isFinite(x)) continue
          return Math.max(0, Math.min(w, x))
        } catch {
          /* try next candidate */
        }
      }
    }

    const bisected = bisectPlotXForTimeSec(ts, targetSec, w)
    if (bisected != null) return bisected

    // Interpolating the reported visible range is a last resort: it stretches the bar range
    // across the full plot, so it is wrong by hundreds of pixels when candles fill only part of it.
    return linearPlotXForTimeSec(targetSec, w)
  }

  const plotXToHostX = (plotX: number, plotOffsetX: number): number => plotOffsetX + plotX

  const plotYForPrice = (price: number): number | null => {
    const c = chart() as {
      getPanes?: () => Array<{
        getMainSourcePriceScale?: () => {
          getVisiblePriceRange?: () => { from: number; to: number } | null
          isInverted?: () => boolean
        } | null
        getRightPriceScales?: () => Array<{
          getVisiblePriceRange?: () => { from: number; to: number } | null
          isInverted?: () => boolean
        }>
        getHeight?: () => number
      }>
    } | null
    if (!c?.getPanes) return null
    try {
      const pane = c.getPanes()[0]
      if (!pane) return null
      const scale = pane.getMainSourcePriceScale?.() ?? pane.getRightPriceScales?.()?.[0] ?? null
      const range = scale?.getVisiblePriceRange?.() ?? null
      const h = pane.getHeight?.()
      if (!range || h == null || !(h > 8)) return null
      // Normalize bounds — some builds flip from/to with inversion.
      const lo = Math.min(range.from, range.to)
      const hi = Math.max(range.from, range.to)
      const span = hi - lo
      if (!Number.isFinite(span) || span < 1e-12) return null
      let t = (hi - price) / span
      if (scale?.isInverted?.()) t = 1 - t
      const y = t * h
      return Number.isFinite(y) ? y : null
    } catch {
      return null
    }
  }

  const priceForPlotY = (plotY: number): number | null => {
    const c = chart() as {
      getPanes?: () => Array<{
        getMainSourcePriceScale?: () => {
          getVisiblePriceRange?: () => { from: number; to: number } | null
          isInverted?: () => boolean
        } | null
        getRightPriceScales?: () => Array<{
          getVisiblePriceRange?: () => { from: number; to: number } | null
          isInverted?: () => boolean
        }>
        getHeight?: () => number
      }>
    } | null
    if (!c?.getPanes || !Number.isFinite(plotY)) return null
    try {
      const pane = c.getPanes()[0]
      if (!pane) return null
      const scale = pane.getMainSourcePriceScale?.() ?? pane.getRightPriceScales?.()?.[0] ?? null
      const range = scale?.getVisiblePriceRange?.() ?? null
      const h = pane.getHeight?.()
      if (!range || h == null || !(h > 8)) return null
      const lo = Math.min(range.from, range.to)
      const hi = Math.max(range.from, range.to)
      const span = hi - lo
      if (!Number.isFinite(span) || span < 1e-12) return null
      let t = Math.max(0, Math.min(1, plotY / h))
      if (scale?.isInverted?.()) t = 1 - t
      const price = hi - t * span
      return Number.isFinite(price) ? price : null
    } catch {
      return null
    }
  }

  const plotXForWallTimeMs = (timeMs: number): number | null => {
    return timeSecToPlotX(Math.floor(timeMs / 1000))
  }

  /**
   * TV's category axis is uniform: every bar slot is exactly `barSpacing` wide, and
   * `rightOffset` is the gap (in slots) between the last series bar and the plot's right
   * edge. That gives an exact plot X for every bar from three cheap getters.
   *
   * The Charting Library has no `timeToCoordinate`, so the old path interpolated bar X from
   * `getVisibleRange`, which skews by hundreds of pixels whenever the candles fill only part
   * of the plot — the normal state while scissors are open — and that skew froze the pick.
   */
  type UniformBarGeometry = { refIdx: number; refX: number; spacing: number }

  const UNIFORM_GEO_TTL_MS = 40
  let uniformGeoCache: { at: number; geo: UniformBarGeometry | null } | null = null

  /**
   * Disagreement (in bar slots) between a candidate model and what TV reports at a few plot
   * positions. `rightOffset` counts from the last bar TV holds, and the feed serves unrevealed
   * bars through a separate future series, so which bar that is has to be verified, not assumed.
   */
  const scoreUniformBarGeometry = (geo: UniformBarGeometry, w: number): number => {
    const ts = timeScale()
    if (!ts) return Infinity
    const bars = opts.replayFeed.getAllBars()
    const slotSec = Math.max(1, opts.replayFeed.getBarPeriodSec())
    let best = Infinity
    // The spots beside the last candle are for a chart whose middle is still empty.
    const probes = [w * 0.5, w * 0.35, w * 0.65, geo.refX - geo.spacing, geo.refX - geo.spacing * 5]
    for (const probeX of probes) {
      if (probeX < 0 || probeX > w) continue
      const j = Math.round(geo.refIdx + (probeX - geo.refX) / geo.spacing)
      const bar = bars[j]
      if (!bar) continue
      let raw: number | null = null
      try {
        raw = ts.coordinateToTime(probeX)
      } catch {
        continue
      }
      if (raw == null) continue
      const sec = normalizeChartTimeSec(raw)
      if (!Number.isFinite(sec)) continue
      best = Math.min(best, Math.abs(sec - Math.floor(bar.time / 1000)) / slotSec)
    }
    return best
  }

  const measureUniformBarGeometry = (): UniformBarGeometry | null => {
    const ts = timeScale()
    if (!ts) return null
    const w = ts.width()
    if (!Number.isFinite(w) || w < 50) return null
    const spacing = ts.barSpacing?.()
    if (spacing == null || !Number.isFinite(spacing) || spacing <= 0.3) return null
    const rightOffset = ts.rightOffset?.()
    if (rightOffset == null || !Number.isFinite(rightOffset)) return null
    const bars = opts.replayFeed.getAllBars()
    if (!bars.length) return null
    // `refX` is the centre of the last candle: TradingView puts half a slot and one pixel after it.
    const refX = w - (rightOffset + 0.5) * spacing - 1
    if (!Number.isFinite(refX)) return null

    let best: UniformBarGeometry | null = null
    let bestScore = Infinity
    for (const refIdx of new Set([lastSeriesBarIndex(), bars.length - 1])) {
      const candidate = { refIdx, refX, spacing }
      const score = scoreUniformBarGeometry(candidate, w)
      if (score < bestScore) {
        bestScore = score
        best = candidate
      }
    }
    // No candidate matches TV's own coordinate mapping — leave the legacy path in charge.
    return bestScore <= 1.5 ? best : null
  }

  const uniformBarGeometry = (): UniformBarGeometry | null => {
    const now = Date.now()
    if (uniformGeoCache && now - uniformGeoCache.at < UNIFORM_GEO_TTL_MS) return uniformGeoCache.geo
    const geo = measureUniformBarGeometry()
    uniformGeoCache = { at: now, geo }
    return geo
  }

  const uniformSplitPlotXAfterBar = (barIndex: number): number | null => {
    const geo = uniformBarGeometry()
    if (!geo) return null
    return geo.refX + (barIndex - geo.refIdx) * geo.spacing + geo.spacing / 2
  }

  const plotPickSplitsReady = (cap: number): boolean => {
    if (cap < 1) return false
    if (uniformBarGeometry()) return true
    const mid = Math.min(cap, Math.max(0, Math.floor(cap / 2)))
    const x0 = timeSecToPlotX(Math.floor(opts.replayFeed.getAllBars()[0]!.time / 1000))
    const xMid = timeSecToPlotX(Math.floor(opts.replayFeed.getAllBars()[mid]!.time / 1000))
    return x0 != null && xMid != null && Math.abs(xMid - x0) > 2
  }

  /** Split boundary after `barIndex` — between last solid and first hidden candle. */
  const splitPlotXAfterBar = (barIndex: number): number | null => {
    const bars = opts.replayFeed.getAllBars()
    const bar = bars[barIndex]
    if (!bar) return null

    const uniform = uniformSplitPlotXAfterBar(barIndex)
    if (uniform != null) return uniform

    const openSec = Math.floor(bar.time / 1000)
    const xCur = timeSecToPlotX(openSec)
    if (xCur == null) return null

    // Use the next session bar (even if unrevealed) so 2m+ splits land between candles.
    const next = barIndex + 1 < bars.length ? bars[barIndex + 1] : null
    if (next) {
      const xNext = timeSecToPlotX(Math.floor(next.time / 1000))
      if (xNext != null) return (xCur + xNext) / 2
    }

    const periodSec = Math.max(1, opts.replayFeed.getBarPeriodSec())
    const xEnd = timeSecToPlotX(openSec + periodSec)
    if (xEnd != null) return (xCur + xEnd) / 2

    const spacing = timeScale()?.barSpacing?.() ?? REPLAY_BAR_SPACING
    return xCur + spacing / 2
  }

  const isTvTickRemapped = (): boolean => opts.replayFeed.getBarPeriodSec() < 60

  /** Snap scissors to the nearest candle center (stable on TV tick bars remapped to 1m slots). */
  const pickNearestBarIndexByPlotX = (plotX: number, cap: number): number => {
    if (cap < 0) return 0
    const geo = uniformBarGeometry()
    if (geo) {
      const raw = geo.refIdx + (plotX - geo.refX) / geo.spacing
      if (Number.isFinite(raw)) return Math.max(0, Math.min(cap, Math.round(raw)))
    }
    let lo = 0
    let hi = cap
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      const xMid = splitPlotXAfterBar(mid)
      if (xMid == null) break
      if (plotX < xMid) hi = mid
      else lo = mid + 1
    }
    const candidate = Math.max(0, Math.min(cap, lo))
    if (candidate > 0) {
      const xPrev = splitPlotXAfterBar(candidate - 1)
      const xCur = splitPlotXAfterBar(candidate)
      if (xPrev != null && xCur != null && plotX < (xPrev + xCur) / 2) return candidate - 1
    }
    if (lo < hi) {
      const sec = plotXToTimeSec(plotX)
      if (sec != null) return opts.replayFeed.findBarIndexContainingTimeSec(sec, cap)
    }
    return candidate
  }

  const pickBarIndexAtPointer = (
    clientX: number,
    hostLeft: number,
    maxIndex: number,
    plotOffsetX = 0,
  ): number => {
    const cap = Math.min(maxIndex, Math.max(0, opts.replayFeed.getAllBars().length - 1))
    const pointerPlotX = clientX - hostLeft - plotOffsetX
    const ts = timeScale()

    if (isTvTickRemapped()) {
      if (ts && typeof ts.coordinateToTime === 'function') {
        try {
          const raw = ts.coordinateToTime(pointerPlotX)
          if (raw != null) {
            return opts.replayFeed.findNearestBarIndexAtTimeSec(normalizeChartTimeSec(raw), cap)
          }
        } catch {
          /* fall through */
        }
      }
      return pickNearestBarIndexByPlotX(pointerPlotX, cap)
    }

    const minutePlusChart =
      opts.replayFeed.getBarPeriodSec() >= 60 && splitPlotXAfterBar(0) != null
    if (minutePlusChart || plotPickSplitsReady(cap)) {
      return pickNearestBarIndexByPlotX(pointerPlotX, cap)
    }

    const sec = plotXToTimeSec(pointerPlotX)
    if (sec != null) {
      return opts.replayFeed.findBarIndexContainingTimeSec(sec, cap)
    }

    if (ts && typeof ts.coordinateToTime === 'function') {
      try {
        const raw = ts.coordinateToTime(pointerPlotX)
        if (raw != null) {
          return opts.replayFeed.findBarIndexContainingTimeSec(normalizeChartTimeSec(raw), cap)
        }
      } catch {
        /* fall through */
      }
    }

    // Never hard-fallback to bar 0 — that pins scissors to the chart start when the
    // time scale is briefly stale. Geometric nearest-bar is safer.
    return pickNearestBarIndexByPlotX(pointerPlotX, cap)
  }

  let sessionBarsKey = ''

  return {
    setSessionBars(bars, resolution, barPeriodSec, sessionOpts) {
      const key = `${resolution}|${bars.length}|${bars[0]?.time ?? ''}|${bars[bars.length - 1]?.time ?? ''}`
      if (key === sessionBarsKey) return
      sessionBarsKey = key
      opts.replayFeed.setSessionBars(bars, resolution, barPeriodSec)
      lastPastCount = -1
      if (!sessionOpts?.deferRefresh) scheduleFullRefresh(true)
    },

    extendSeries(bars, addedBefore) {
      opts.replayFeed.extendSeries(bars, addedBefore)
      if (lastPastCount > 0) lastPastCount += addedBefore
      if (lastPickPreviewSplit >= 0) lastPickPreviewSplit += addedBefore
      sessionBarsKey = ''
    },

    primeIntervalFeed(bars, resolution, pastCount, barPeriodSec) {
      const key = `${resolution}|${bars.length}|${bars[0]?.time ?? ''}|${bars[bars.length - 1]?.time ?? ''}`
      sessionBarsKey = key
      opts.replayFeed.setSessionBars(bars, resolution, barPeriodSec)
      const pastCountClamped = Math.max(1, Math.min(Math.round(pastCount), bars.length))
      opts.replayFeed.setRevealCount(pastCountClamped)
      lastPastCount = -1
    },

    setReplayData(pastBars, allBars, replayOpts) {
      applyReplayState(pastBars, allBars, {
        fit: replayOpts?.fit,
        playing: replayOpts?.playing,
        force: replayOpts?.force,
        preserveViewport: replayOpts?.preserveViewport,
        restoreVisibleRange: replayOpts?.restoreVisibleRange,
        decoupled: replayOpts?.decoupled,
        decoupledStepOnly: replayOpts?.decoupledStepOnly,
        stepPreserveView: replayOpts?.stepPreserveView,
      })
    },

    tickDecoupledReplay(displayBars) {
      if (opts.isDisposed() || !displayBars.length) return false
      if (!canStreamRealtimeBars()) return false

      const pastCount = displayBars.length
      // Right after the feed was primed the count comes from what it gave the chart.
      const prevCount = lastPastCount < 0 ? opts.replayFeed.getRevealedCount() : lastPastCount

      // Going back needs candles removed, which only a full paint can do.
      if (pastCount < prevCount) return false
      if (lastPastCount < 0 && pastCount - prevCount > maxRealtimeEmitBatch()) return false

      if (pastCount === prevCount && prevCount > 0) {
        const last = displayBars[pastCount - 1]!
        opts.replayFeed.patchBarAtIndex(pastCount - 1, last)
        opts.replayFeed.emitRealtimeBar(barToTv(last))
        lastPastCount = pastCount
        return true
      }

      // From the candle that was still forming: this step may have finished it.
      const emitFrom = Math.max(0, prevCount - 1)
      opts.replayFeed.setRevealCountIfChanged(pastCount)
      for (let i = emitFrom; i < pastCount; i++) {
        const b = displayBars[i]!
        opts.replayFeed.patchBarAtIndex(i, b)
        opts.replayFeed.emitRealtimeBar(barToTv(b))
      }
      lastPastCount = pastCount
      return true
    },

    swapInterval(bars, resolution, pastCount, lockedViewport, swapOpts?: { refit?: boolean; barPeriodSec?: number; deferRefresh?: boolean }) {
      const key = `${resolution}|${bars.length}|${bars[0]?.time ?? ''}|${bars[bars.length - 1]?.time ?? ''}`
      sessionBarsKey = key
      opts.replayFeed.setSessionBars(bars, resolution, swapOpts?.barPeriodSec)
      lastPastCount = -1
      lastPickPreviewSplit = -1
      const pastCountClamped = Math.max(1, Math.min(Math.round(pastCount), bars.length))
      opts.replayFeed.setRevealCount(pastCountClamped)
      if (
        swapOpts?.barPeriodSec === 60 &&
        resolution === '1' &&
        pastCountClamped >= bars.length
      ) {
        opts.replayFeed.clearReplay()
      }

      if (swapOpts?.deferRefresh) {
        pendingIntervalSwapRefresh = {
          bars,
          pastCountClamped,
          lockedViewport,
          swapOpts: { refit: swapOpts.refit, barPeriodSec: swapOpts.barPeriodSec },
        }
        return
      }

      pendingIntervalSwapRefresh = null
      runIntervalSwapRefresh(bars, pastCountClamped, lockedViewport, swapOpts)
    },

    finishIntervalSwap() {
      const pending = pendingIntervalSwapRefresh
      if (!pending) return
      pendingIntervalSwapRefresh = null
      runIntervalSwapRefresh(
        pending.bars,
        pending.pastCountClamped,
        pending.lockedViewport,
        pending.swapOpts,
      )
    },

    flushPendingRefresh() {
      if (!pendingFullRefresh || opts.isDisposed()) return
      const force = pendingFullRefreshForce
      pendingFullRefresh = false
      pendingFullRefreshForce = false
      if (force) lastPastCount = -1
      scheduleFullRefresh(true)
    },

    setReplayPickPreview(splitIndex, allBars) {
      if (!allBars.length) return
      const idx = Math.max(0, Math.min(allBars.length - 1, splitIndex))
      if (idx === lastPickPreviewSplit) return
      lastPickPreviewSplit = idx
      const past = allBars.slice(0, idx + 1)
      applyReplayState(past, allBars, { pickPreview: true, preserveViewport: true })
    },

    clearReplayPickPreview() {
      if (lastPickPreviewSplit < 0) return
      lastPickPreviewSplit = -1
      opts.replayFeed.clearPickPreview()
      lastPastCount = -1
      if (frozenViewport) {
        doFullRefreshWithLockedViewport(frozenViewport)
      } else {
        scheduleFullRefresh(true)
      }
    },

    clearReplay() {
      opts.replayFeed.clearReplay()
      clearCursorTimer()
      lastPastCount = -1
      replayLockedViewport = null
      cancelIncrementalViewportRaf()
      scheduleFullRefresh(true)
    },

    scrollReplayCursorIntoView,

    applyFooterRangeWindow,

    scrollToWallTimeSec,

    viewportAnchorTimeSec,

    replayIndexAtViewportAnchor,

    lockedViewportCoversBars: viewportCoversReveal,

    pickIndexAtClientX(clientX, hostLeft, maxIndex, plotOffsetX = 0) {
      return pickBarIndexAtPointer(clientX, hostLeft, maxIndex, plotOffsetX)
    },

    timeSecAtClientX(clientX, hostLeft, plotOffsetX = 0) {
      const pointerPlotX = clientX - hostLeft - plotOffsetX
      const sec = plotXToTimeSec(pointerPlotX)
      if (sec != null) return sec
      const ts = timeScale()
      if (!ts) return null
      const raw = ts.coordinateToTime(pointerPlotX)
      return raw == null ? null : normalizeChartTimeSec(raw)
    },

    subscribeTimeScaleChange(fn) {
      rangeListeners.push(fn)
      ensureRangeHooks()
      return () => {
        const idx = rangeListeners.indexOf(fn)
        if (idx >= 0) rangeListeners.splice(idx, 1)
      }
    },

    setReplayCursorVisible(visible) {
      cursorSuppressed = !visible
      clearCursorTimer()
    },

    setViewportFreeze(viewport) {
      frozenViewport = viewport
      cancelViewportRestoreTimers()
      cancelIncrementalViewportRaf()
      if (viewport && !lastPickPreviewSplit) void restoreVisibleRangeLocked(viewport)
    },

    setReplayLockedViewport(viewport) {
      replayLockedViewport = viewport
      if (viewport) {
        cancelIncrementalViewportRaf()
        capturePlaybackOffsetAnchor()
      } else {
        playbackOffsetAnchor = null
        stopPlaybackViewportHold()
      }
    },

    captureVisibleRange() {
      const c = chart()
      if (!c?.getVisibleRange) return null
      try {
        const r = c.getVisibleRange()
        if (!r || !Number.isFinite(r.from) || !Number.isFinite(r.to)) return null
        const from = normalizeChartTimeSec(r.from)
        const to = normalizeChartTimeSec(r.to)
        if (to <= from) return null
        return { from, to }
      } catch {
        return null
      }
    },

    captureLockedViewport(): TvLockedViewport | null {
      return readLockedViewport()
    },

    async restoreVisibleRange(saved) {
      await restoreVisibleRangeLocked(saved)
    },

    refitViewport(bars, pastCount) {
      replayLockedViewport = null
      playbackOffsetAnchor = null
      stopPlaybackViewportHold()
      scheduleIntervalSwapRefit(bars, pastCount)
    },

    isProgrammaticViewportRestore() {
      return isProgrammaticViewportRestore()
    },

    isPlaybackViewportHeld() {
      return playbackOffsetAnchor != null && !playbackUserInteracting()
    },

    notifyUserPlaybackPan(barPeriodSec) {
      notifyUserPlaybackPan(barPeriodSec)
    },

    getReplayLockedViewport() {
      return replayLockedViewport
    },

    lineXAtBarTimeSec(openSec, plotOffsetX = 0) {
      const open = Math.floor(openSec)
      const uniform = uniformSplitPlotXAfterBar(
        opts.replayFeed.findBarIndexAtOrBeforeTimeSec(open),
      )
      if (uniform != null) return plotXToHostX(uniform, plotOffsetX)
      const xCur = timeSecToPlotX(open)
      if (xCur != null) {
        const bars = opts.replayFeed.getAllBars()
        const idx = opts.replayFeed.findBarIndexAtOrBeforeTimeSec(open)
        const next = idx >= 0 && idx + 1 < bars.length ? bars[idx + 1] : null
        if (next) {
          const xNext = timeSecToPlotX(Math.floor(next.time / 1000))
          if (xNext != null) return plotXToHostX((xCur + xNext) / 2, plotOffsetX)
        }
        const periodSec = Math.max(1, opts.replayFeed.getBarPeriodSec())
        const xEnd = timeSecToPlotX(open + periodSec)
        if (xEnd != null) return plotXToHostX((xCur + xEnd) / 2, plotOffsetX)
        return plotXToHostX(xCur, plotOffsetX)
      }
      const idx = opts.replayFeed.findBarIndexAtOrBeforeTimeSec(open)
      const split = splitPlotXAfterBar(idx)
      return split == null ? null : plotXToHostX(split, plotOffsetX)
    },

    lineXAtBarIndex(barIndex, _hostLeft, plotOffsetX = 0) {
      const split = splitPlotXAfterBar(barIndex)
      return split == null ? null : plotXToHostX(split, plotOffsetX)
    },

    chartBarTimeSecAtIndex(barIndex) {
      const bars = opts.replayFeed.getAllBars()
      const bar = bars[Math.max(0, Math.min(bars.length - 1, Math.round(barIndex)))]
      return bar ? Math.floor(bar.time / 1000) : null
    },

    seriesLastBarIndex() {
      return lastSeriesBarIndex()
    },

    seriesFirstBarIndex() {
      return firstSeriesBarIndex()
    },

    plotXForWallTimeMs(timeMs, plotOffsetX = 0) {
      const plotX = plotXForWallTimeMs(timeMs)
      return plotX == null ? null : plotXToHostX(plotX, plotOffsetX)
    },

    hostPointForWallTimeMs(timeMs, price, layout) {
      const plotX = plotXForWallTimeMs(timeMs)
      if (plotX == null || !Number.isFinite(price)) return null
      const plotY = plotYForPrice(price)
      if (plotY == null) return null
      return {
        x: plotXToHostX(plotX, layout.plotOffsetX),
        y: layout.top + plotY,
      }
    },

    priceToPlotY(price) {
      return plotYForPrice(price)
    },

    plotYToPrice(plotY) {
      return priceForPlotY(plotY)
    },

    beginCutTransition(wash) {
      try {
        // The click that picked the candle also selected it in TradingView.
        chart()?.selection?.().clear()
        if (!coverChart(wash)) return
        cutTransition = true
        armResetBridgeTimeout()
      } catch {
        hideResetBridge()
      }
    },

    endCutTransition() {
      if (cutTransition && !resetAwaitingData) revealChart()
    },

    isRefilling() {
      return resetBridgePhase === 'hold'
    },

    dispose() {
      if (refreshTimer) window.clearTimeout(refreshTimer)
      if (pickPreviewClampTimer) window.clearTimeout(pickPreviewClampTimer)
      if (playbackWheelTimer) window.clearTimeout(playbackWheelTimer)
      stopPlaybackViewportHold()
      cancelViewportRestoreTimers()
      cancelIncrementalViewportRaf()
      clearCursorTimer()
      hideResetBridge()
    },
  }
}
