import type { Bar } from '../types'
import { t } from '../i18n'
import { esc, price } from './homeFormat'

export type Candle = Pick<Bar, 'open' | 'high' | 'low' | 'close'>
export type Level = { price: number; label: string; tone: 'up' | 'down' | 'flat'; fromBar: number }

/** Candles up to the replay position, with the rest of the plot covered. */
export function candleChartHtml(
  candles: Candle[],
  levels: Level[],
  slots: number,
  opts?: {
    aria?: string
    /** Leaves out the price scale. */
    hidePrices?: boolean
    /** Replaces the text over the hidden part; `null` shows none. */
    hiddenNote?: string | null
  },
): string {
  const W = 960
  const H = 372
  const step = W / slots
  let lo = Math.min(...candles.map((c) => c.low))
  let hi = Math.max(...candles.map((c) => c.high))
  const barSpan = Math.max(hi - lo, Math.abs(hi) * 1e-5)
  // A far-off stop or target would flatten the candles, so it is left out instead.
  const shown = levels.filter((l) => l.price > lo - barSpan * 1.5 && l.price < hi + barSpan * 1.5)
  for (const l of shown) {
    lo = Math.min(lo, l.price)
    hi = Math.max(hi, l.price)
  }
  const pad = (hi - lo) * 0.07
  lo -= pad
  hi += pad
  const y = (v: number) => ((hi - v) / (hi - lo)) * H
  const x = (i: number) => (i + 0.5) * step
  const cursorX = Math.min(W, candles.length * step + step * 0.3)

  const raw = (hi - lo) / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const gridStep = [1, 2, 5, 10].map((m) => m * mag).find((m) => m >= raw) ?? raw
  const grid: number[] = []
  for (let v = Math.ceil(lo / gridStep) * gridStep; v < hi; v += gridStep) grid.push(v)

  // Level tags are about 24px tall on a 240px chart; keep them from overlapping.
  const tagGap = 36
  const tags = shown.map((l) => ({ ...l, tagY: y(l.price) })).sort((a, b) => a.tagY - b.tagY)
  for (let i = 1; i < tags.length; i++) tags[i]!.tagY = Math.max(tags[i]!.tagY, tags[i - 1]!.tagY + tagGap)
  const overflow = tags.length ? tags[tags.length - 1]!.tagY - (H - 14) : 0
  if (overflow > 0) for (const tag of tags) tag.tagY -= overflow
  const pct = (v: number) => `${((v / H) * 100).toFixed(2)}%`

  const note = opts?.hiddenNote === undefined ? t('home.hidden') : opts.hiddenNote

  const line = (x1: number, x2: number, y1: number, y2: number, cls: string) =>
    `<line x1="${x1.toFixed(1)}" x2="${x2.toFixed(1)}" y1="${y1.toFixed(1)}" y2="${y2.toFixed(1)}" class="${cls}" vector-effect="non-scaling-stroke"/>`
  const bars = candles
    .map((c, i) => {
      const cls = c.close >= c.open ? 'hb-up' : 'hb-down'
      const top = y(Math.max(c.open, c.close))
      const h = Math.max(1, Math.abs(y(c.open) - y(c.close)))
      return `${line(x(i), x(i), y(c.high), y(c.low), `hb-wick ${cls}`)}<rect x="${(x(i) - step * 0.3).toFixed(1)}" y="${top.toFixed(1)}" width="${(step * 0.6).toFixed(1)}" height="${h.toFixed(1)}" class="hb-body ${cls}" vector-effect="non-scaling-stroke"/>`
    })
    .join('')

  // The strip on the right holds prices and level tags; without either, the plot takes it.
  const bare = opts?.hidePrices && !tags.length
  return `<div class="hb-chart${bare ? ' hb-chart--bare' : ''}">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(opts?.aria ?? t('home.chartAria'))}">
      ${grid.map((v) => line(0, W, y(v), y(v), 'hb-grid')).join('')}
      <rect x="${cursorX.toFixed(1)}" y="0" width="${(W - cursorX).toFixed(1)}" height="${H}" class="hb-hidden"/>
      ${bars}
      ${shown.map((l) => line(Math.max(0, x(l.fromBar)), W, y(l.price), y(l.price), `hb-level hb-${l.tone}`)).join('')}
      ${line(cursorX, cursorX, 0, H, 'hb-cursor')}
    </svg>
    ${(opts?.hidePrices ? [] : grid)
      .filter((v) => tags.every((tag) => Math.abs(tag.tagY - y(v)) > 30))
      .map((v) => `<span class="hb-tick" style="top:${pct(y(v))}">${price(v)}</span>`)
      .join('')}
    ${tags.map((l) => `<span class="hb-tag hb-${l.tone}" style="top:${pct(l.tagY)}">${esc(l.label)}</span>`).join('')}
    ${note && W - cursorX > 150 ? `<span class="hb-hidden-note${note === '?' ? ' hb-hidden-note--ask' : ''}" style="left:${(((cursorX + W) / 2 / W) * 100).toFixed(1)}%">${esc(note)}</span>` : ''}
  </div>`
}
