import { activeLocaleTag } from '../i18n'

/** Text helpers shared by the home board's parts. */

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function money(v: number, opts?: { sign?: boolean }): string {
  const abs = Math.abs(v)
  const digits = abs > 0 && abs < 10 ? 2 : 0
  const text = new Intl.NumberFormat(activeLocaleTag(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs)
  return `${v < 0 ? '−\u2060' : opts?.sign && v > 0 ? '+' : ''}${text}`
}

/** Money with cents, for amounts a trader checks against a chart. */
export function usd(v: number, sign = false): string {
  const text = new Intl.NumberFormat(activeLocaleTag(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v))
  return `${v < 0 ? '−\u2060' : sign && v > 0 ? '+' : ''}${text}`
}

/** `v` is 0 to 100. */
export function pct(v: number, digits = 0): string {
  return new Intl.NumberFormat(activeLocaleTag(), { style: 'percent', maximumFractionDigits: digits }).format(v / 100)
}

export function num(v: number, digits = 0): string {
  return new Intl.NumberFormat(activeLocaleTag(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v)
}

export function price(v: number): string {
  const digits = v < 20 ? 5 : v < 500 ? 3 : 2
  return v.toFixed(digits)
}

export function when(sec: number): string {
  return new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(sec * 1000),
  )
}

/** A row of buttons where one is on. Clicks arrive as `data-hb="name:id"`. */
export function segHtml(
  name: string,
  items: { id: string; label: string; aria?: string }[],
  active: string,
  aria: string,
  cls = '',
): string {
  return `<div class="hb-seg ${cls}" role="group" aria-label="${esc(aria)}">${items
    .map(
      (i) =>
        `<button type="button" data-hb="${name}:${i.id}" aria-pressed="${i.id === active}"${i.aria ? ` aria-label="${esc(i.aria)}"` : ''}>${esc(i.label)}</button>`,
    )
    .join('')}</div>`
}

export type LineBox = { w: number; h: number; pad: number }

/** An SVG line through `values`, scaled to fill the box. */
export function linePath(values: number[], box: LineBox) {
  const lo = values.reduce((m, v) => Math.min(m, v), Infinity)
  const hi = values.reduce((m, v) => Math.max(m, v), -Infinity)
  const k = (box.h - box.pad * 2) / (hi - lo || 1)
  const y = (i: number) => box.h - box.pad - (values[i] - lo) * k
  const x = (i: number) => box.pad + (i / Math.max(1, values.length - 1)) * (box.w - box.pad * 2)
  return { x, y, path: values.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(i).toFixed(1)}`).join('') }
}
