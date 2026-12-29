import { t, tCount, te, type MessageKey } from '../i18n'
import { esc } from './homeFormat'

/** "What Tradeneu will tell you": four steps, each with a small picture of the answer. */

const STEPS = [1, 10, 30, 100] as const
type Step = (typeof STEPS)[number]

const W = 240
const H = 96

/** One trade, two ways it can end. */
function oneTrade(): string {
  return `<line x1="24" x2="216" y1="48" y2="48" class="hb-tp-base hb-tp-dash"/>
    <path d="M24 48 L62 53 L96 60 L128 56 L172 74" class="hb-tp-line hb-tp-line--down"/>
    <path d="M24 48 L58 40 L92 45 L130 28 L172 20" class="hb-tp-line hb-tp-line--up"/>
    <circle cx="24" cy="48" r="5" class="hb-tp-start"/>
    <circle cx="186" cy="19" r="13" class="hb-tp-up"/><path d="M180 19h12M186 13v12" class="hb-tp-sign"/>
    <circle cx="186" cy="76" r="13" class="hb-tp-down"/><path d="M180 76h12" class="hb-tp-sign"/>`
}

/** Ten trades: how many are up, and how far each one goes. */
function tenTrades(): string {
  const sizes = [26, -14, 32, -17, -12, 22, 36, -16, 28, -14]
  const bars = sizes
    .map((v, i) => `<rect x="${23 + i * 20}" y="${v > 0 ? 56 - v : 60}" width="13" height="${Math.abs(v)}" rx="3" class="hb-tp-${v > 0 ? 'up' : 'down'}"/>`)
    .join('')
  return `<line x1="16" x2="224" y1="58" y2="58" class="hb-tp-base"/>${bars}`
}

/** Possible roads from here: some reach the goal, some do not. */
function manyPaths(): string {
  const roads = [
    ['hb-tp-line--off', 'M20 64 L52 70 L84 60 L116 66 L148 54 L180 60 L212 50'],
    ['hb-tp-line--off', 'M20 64 L52 56 L84 64 L116 50 L148 58 L180 44 L212 47'],
    ['hb-tp-line--down', 'M20 64 L52 72 L84 68 L116 80 L148 86'],
    ['hb-tp-line--soft', 'M20 64 L52 54 L84 44 L116 48 L148 32 L176 20'],
    ['hb-tp-line--main', 'M20 64 L52 58 L84 50 L116 38 L148 42 L180 28 L206 20'],
  ]
  return `<line x1="16" x2="224" y1="20" y2="20" class="hb-tp-goal hb-tp-dash"/>
    ${roads.map(([cls, d]) => `<path d="${d}" class="hb-tp-line ${cls}"/>`).join('')}
    <circle cx="20" cy="64" r="5" class="hb-tp-start"/><circle cx="206" cy="20" r="6" class="hb-tp-main"/>`
}

/** A week of hours, good and bad. Positive is good; the size sets the strength. */
function weekGrid(): string {
  const rows = [
    [1, -1, 2, 0, 1, -1],
    [2, 1, 3, 1, 2, 0],
    [3, 2, -1, 2, 3, 1],
    [-2, 0, -1, -3, 0, -2],
  ]
  return rows
    .flatMap((row, r) =>
      row.map((v, c) => {
        const cls = v > 0 ? 'hb-tp-up' : v < 0 ? 'hb-tp-down' : 'hb-tp-none'
        const strength = v ? 0.2 + Math.abs(v) * 0.26 : 1
        return `<rect x="${27 + c * 32}" y="${7 + r * 21}" width="28" height="17" rx="4" class="${cls}" opacity="${strength.toFixed(2)}"/>`
      }),
    )
    .join('')
}

const PICTURES: Record<Step, () => string> = { 1: oneTrade, 10: tenTrades, 30: manyPaths, 100: weekGrid }

export function tellHtml(): string {
  return `<section class="hb-card hb-tellcard"><h2 class="hb-h2 hb-h2--sm">${te('home.tell')}</h2>
    <ol class="hb-tell">${STEPS.map(
      (n) => `<li>
        <svg class="hb-tell__pic" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false">${PICTURES[n]()}</svg>
        <span class="hb-tell__when">${esc(t('home.tellAfter', { trades: tCount('unit.trades', n) }))}</span>
        <strong class="hb-tell__q">${te(`home.tell.${n}` as MessageKey)}</strong>
      </li>`,
    ).join('')}</ol></section>`
}
