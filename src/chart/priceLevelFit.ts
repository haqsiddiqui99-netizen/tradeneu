/**
 * Keeps the stop losses and take profits of open trades inside the chart. TradingView scales
 * the price axis to the candles alone, so this widens the empty space it leaves above and below
 * them. The axis stays automatic, and nothing happens once the trader has scaled it by hand.
 */

type PriceScale = {
  getMode?: () => number
  isAutoScale?: () => boolean
  getVisiblePriceRange?: () => { from: number; to: number } | null
}

type Margins = { top: number; bottom: number }

/** TradingView's own margins, as shares of the pane height. */
const DEFAULT_MARGINS: Margins = { top: 0.1, bottom: 0.08 }
/** Space kept between a level and the edge, so its badge is not cut off. */
const LEVEL_PAD = 0.07
/** Candles never shrink below this share of the height; a level further away stays outside. */
const MIN_CANDLE_SHARE = 0.2
const REASSERT_MS = 1000

/** Margins that fit `levels` around candles spanning `low`..`high`. */
export function marginsForLevels(low: number, high: number, levels: number[]): Margins {
  const candles = high - low
  const wanted = levels.filter((level) => Number.isFinite(level))
  const distance = (level: number) => Math.max(level - high, low - level)
  wanted.sort((a, b) => distance(a) - distance(b))
  for (; wanted.length; wanted.pop()) {
    const above = Math.max(0, Math.max(...wanted) - high)
    const below = Math.max(0, low - Math.min(...wanted))
    let margins = DEFAULT_MARGINS
    let wideTop = false
    let wideBottom = false
    for (let pass = 0; pass < 3; pass++) {
      const fixed =
        (wideTop ? LEVEL_PAD : DEFAULT_MARGINS.top) + (wideBottom ? LEVEL_PAD : DEFAULT_MARGINS.bottom)
      const total: number = (candles + (wideTop ? above : 0) + (wideBottom ? below : 0)) / (1 - fixed)
      margins = {
        top: wideTop ? above / total + LEVEL_PAD : DEFAULT_MARGINS.top,
        bottom: wideBottom ? below / total + LEVEL_PAD : DEFAULT_MARGINS.bottom,
      }
      wideTop ||= above / total + LEVEL_PAD > DEFAULT_MARGINS.top
      wideBottom ||= below / total + LEVEL_PAD > DEFAULT_MARGINS.bottom
    }
    if (1 - margins.top - margins.bottom >= MIN_CANDLE_SHARE) return margins
  }
  return DEFAULT_MARGINS
}

export function createPriceLevelFit(opts: {
  getScale: () => PriceScale | null
  applyOverrides: (overrides: Record<string, unknown>) => void
  /** The prices have moved on screen: anything drawn over the chart must follow. */
  onChange: () => void
}) {
  let levels: number[] = []
  let margins: Margins = DEFAULT_MARGINS
  let frame: number | null = null
  let assertedAt = 0
  /** True from a change of levels until the chart has settled around them. */
  let gliding = false

  function apply(next: Margins) {
    margins = next
    assertedAt = performance.now()
    opts.applyOverrides({
      'paneProperties.topMargin': next.top * 100,
      'paneProperties.bottomMargin': next.bottom * 100,
    })
    opts.onChange()
  }

  function step() {
    if (frame != null) cancelAnimationFrame(frame)
    frame = null
    const scale = opts.getScale()
    const range = scale?.getVisiblePriceRange?.()
    // Percent and indexed axes do not report prices.
    const usable = !!range && (scale?.isAutoScale?.() ?? true) && (scale?.getMode?.() ?? 0) < 2
    if (usable) {
      const from = Math.min(range.from, range.to)
      const to = Math.max(range.from, range.to)
      const span = to - from
      const high = to - margins.top * span
      const low = from + margins.bottom * span
      const target = high > low ? marginsForLevels(low, high, levels) : margins
      const off = Math.max(Math.abs(target.top - margins.top), Math.abs(target.bottom - margins.bottom))
      // A new level glides into view; corrections as candles arrive are made at once.
      if (off <= 0.01) gliding = false
      const pace = gliding ? 0.3 : 1
      if (off > 0.0002) {
        apply({
          top: margins.top + (target.top - margins.top) * pace,
          bottom: margins.bottom + (target.bottom - margins.bottom) * pace,
        })
      } else if (performance.now() - assertedAt > REASSERT_MS) {
        // A theme change or a loaded layout puts TradingView's own margins back.
        apply(margins)
      }
      if (!levels.length && off <= 0.0002) {
        margins = DEFAULT_MARGINS
        return
      }
    }
    if (levels.length || margins !== DEFAULT_MARGINS) frame = requestAnimationFrame(step)
  }

  return {
    setLevels(next: number[]) {
      if (next.length !== levels.length || next.some((level, i) => level !== levels[i])) gliding = true
      levels = next
      if (!levels.length && margins === DEFAULT_MARGINS) return
      // A candle has usually just been added: correct the scale before it is painted.
      if (!gliding) step()
      else if (frame == null) frame = requestAnimationFrame(step)
    },
    /** Put the current margins back after a saved layout brought its own. */
    reassert() {
      apply(margins)
    },
    dispose() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = null
      levels = []
    },
  }
}
