import './sessionsPage.css'
import './tradesPage.css'
import './analyticsPage.css'
import type { AnalyticsTabSegment } from '../appPaths'
import type { StoredSession } from '../data/sessionStore'
import { activeLocaleTag, t, tCount, te, type MessageKey } from '../i18n'
import {
  average,
  bestAndWorst,
  clockFor,
  dropsOf,
  FAIR_GROUP,
  FIRST_ANSWER,
  groupKeys,
  groupTrades,
  isWrongDates,
  measured,
  simulate,
  streaks,
  verdictOf,
  winnerHeat,
  type Change,
  type Clock,
  type Group,
  type GroupBy,
  type Measure,
  type Paths,
  type Scenario,
} from './analyticsNumbers'
import { mountMonteCarlo, TIME_ZONES, timeZoneOffset, type SxaTrade } from './dashboardAnalyticsPage'
import { esc, linePath, money, num, pct, usd } from './homeFormat'
import { summarizeTrades, type HomeSummary } from './homeStats'
import { knownPaths, loadPaths } from './tradePaths'
import { downloadTradesCsv } from './tradesCsv'
import { EXIT_KEYS, lasted, readRows, rText, sideName, type TradeRow } from './tradesPage'

/**
 * The Analytics page: first a plain answer, then the details. Five views of the
 * same trades: performance, best times, drawdown, simulation, or all of them
 * with every number. The Monte Carlo part is the one of the old page.
 *
 * Uses the filter buttons and boxes of the Trades page (`.ss-*`, `.tp-*`); its
 * own parts are `.an-*`.
 */

const TABS = ['performance', 'times', 'drawdown', 'simulation', 'everything'] as const satisfies readonly AnalyticsTabSegment[]
const TAB_KEYS: Record<AnalyticsTabSegment, MessageKey> = {
  performance: 'analytics.tab.performance',
  times: 'an.tab.times',
  drawdown: 'analytics.tab.drawdown',
  simulation: 'analytics.tab.simulation',
  everything: 'an.tab.all',
}
const HOUR_KEYS: Record<string, MessageKey> = {
  asia: 'analytics.session.asia',
  london: 'analytics.session.london',
  newYork: 'analytics.session.newYork',
  late: 'home.hours.late',
}
const GOALS = [1, 1.5, 2, 2.5, 3]
const STOPS = [0.9, 0.75, 0.5, 0.25]
const TOP_DROPS = 5
const GROUP_BY: { id: GroupBy; label: MessageKey }[] = [
  { id: 'weekday', label: 'an.by.weekday' },
  { id: 'hour', label: 'an.by.hour' },
  { id: 'month', label: 'an.by.month' },
  { id: 'market', label: 'an.by.market' },
  { id: 'side', label: 'an.by.side' },
  { id: 'tag', label: 'an.by.tag' },
]
const MEASURES: { id: Measure; label: MessageKey }[] = [
  { id: 'net', label: 'trades.sum.total' },
  { id: 'average', label: 'sessions.f.average' },
  { id: 'win', label: 'sessions.col.win' },
]
const NONE = '–'
const UNIT = '$1'

type Filter = { id: string; label: MessageKey; values: (r: TradeRow) => string[]; name: (v: string) => string; order?: string[] }

const weekdayName = (v: string, width: 'long' | 'short' = 'long') =>
  // 7 January 2024 was a Sunday.
  new Intl.DateTimeFormat(activeLocaleTag(), { weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + Number(v))))
const monthName = (v: string) =>
  new Intl.DateTimeFormat(activeLocaleTag(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${v}-01T00:00:00Z`))

function groupName(by: GroupBy, key: string): string {
  switch (by) {
    case 'weekday':
      return weekdayName(key)
    case 'hour':
      return `${key.padStart(2, '0')}:00`
    case 'month':
      return monthName(key)
    case 'side':
      return sideName(key)
    case 'hours':
      return t(HOUR_KEYS[key] ?? 'home.hours.late')
    case 'by':
      return t(EXIT_KEYS[key as keyof typeof EXIT_KEYS] ?? 'trades.by.hand')
    case 'tag':
      return key || t('an.noTag')
    case 'market':
      return key
  }
}

export type AnalyticsPageDeps = {
  getSessions: () => StoredSession[]
  /** Start balances of these sessions together. */
  getBalance: (sessionIds: Set<string>) => number
  onTabChange: (tab: AnalyticsTabSegment) => void
  openOldView: () => void
}

export type AnalyticsPage = {
  /** Reads the trades again and draws the page. */
  sync: () => void
  /** What is shown may be out of date; the next `sync` draws it. */
  invalidate: () => void
  showTab: (tab: AnalyticsTabSegment) => void
  showSession: (id: string) => void
}

type ChartLine = { values: number[]; read: (i: number) => string }

export function mountAnalyticsPage(host: HTMLElement, deps: AnalyticsPageDeps): AnalyticsPage {
  let rows: TradeRow[] = []
  let kept: TradeRow[] = []
  let sum: HomeSummary = summarizeTrades([])
  let tab: AnalyticsTabSegment = 'performance'

  let sessionId = ''
  const picks = new Map<string, Set<string>>()
  let from = ''
  let to = ''
  let timeFrom = ''
  let timeTo = ''
  let zone = ''
  let clock: Clock = clockFor('')
  let moreOpen = false

  let by: GroupBy = 'weekday'
  let measure: Measure = 'net'
  let month: string | null = null
  let allDrops = false
  let eachOpen = false
  let goal = 1.5
  let stop = 0.75

  let paths: Paths = new Map()
  let waiting = false
  let wide = true
  const charts = new Map<string, ChartLine>()

  host.innerHTML = '<div class="hb ss tp an" data-an-body></div>'
  const body = host.querySelector<HTMLElement>('[data-an-body]')!
  const part = (name: string) => body.querySelector<HTMLElement>(`[data-an-${name}]`)
  const byKey = (key: string) => body.querySelector<HTMLElement>(`[data-an-key="${CSS.escape(key)}"]`)

  const mcHost = document.createElement('div')
  const monteCarlo = mountMonteCarlo(mcHost, {
    getTrades: () => kept.map(forMonteCarlo),
    getStartingBalance: () => balance(),
  })
  let mcTrades = ''
  let mcTheme = ''
  let stale = true

  const FILTERS: Filter[] = [
    { id: 'market', label: 'trades.f.market', values: (r) => [r.symbol], name: (v) => v },
    { id: 'side', label: 'trades.f.side', values: (r) => [r.direction], name: sideName, order: ['long', 'short'] },
    {
      id: 'result',
      label: 'an.f.result',
      values: (r) => [r.pnl > 0 ? 'won' : r.pnl < 0 ? 'lost' : 'even'],
      name: (v) => (v === 'won' ? t('trades.tab.won') : v === 'lost' ? t('trades.tab.lost') : t('trades.tab.even', { money: '$0' })),
      order: ['won', 'lost', 'even'],
    },
    { id: 'tag', label: 'trades.f.tag', values: (r) => groupKeys(r, 'tag', clock), name: (v) => groupName('tag', v) },
    { id: 'weekday', label: 'an.f.weekday', values: (r) => groupKeys(r, 'weekday', clock), name: (v) => weekdayName(v), order: ['1', '2', '3', '4', '5', '6', '0'] },
    { id: 'hours', label: 'an.f.hours', values: (r) => groupKeys(r, 'hours', clock), name: (v) => groupName('hours', v), order: ['asia', 'london', 'newYork', 'late'] },
  ]

  /* ── Filtering ────────────────────────────────────────────────────────── */

  function extraCount(): number {
    return [from, to, timeFrom, timeTo].filter(Boolean).length + [...picks.values()].filter((s) => s.size).length
  }

  function inTime(r: TradeRow): boolean {
    if (!from && !to && !timeFrom && !timeTo) return true
    const two = (n: number) => String(n).padStart(2, '0')
    const at = clock(r.entrySec)
    const day = `${at.year}-${two(at.month + 1)}-${two(at.day)}`
    if ((from && day < from) || (to && day > to)) return false
    const time = `${two(at.hour)}:${two(at.minute)}`
    const a = timeFrom || '00:00'
    const b = timeTo || '23:59'
    // From 22:00 to 02:00 goes over midnight.
    return a <= b ? time >= a && time <= b : time >= a || time <= b
  }

  function compute() {
    if (sessionId && !rows.some((r) => r.sessionId === sessionId)) sessionId = ''
    const active = FILTERS.filter((f) => picks.get(f.id)?.size)
    kept = rows.filter(
      (r) =>
        (!sessionId || r.sessionId === sessionId) &&
        inTime(r) &&
        active.every((f) => f.values(r).some((v) => picks.get(f.id)!.has(v))),
    )
    sum = summarizeTrades(kept)
  }

  function clearAll() {
    sessionId = from = to = timeFrom = timeTo = ''
    picks.clear()
    month = null
  }

  function balance(): number {
    return deps.getBalance(new Set(kept.map((r) => r.sessionId)))
  }

  function forMonteCarlo(r: TradeRow): SxaTrade {
    return {
      id: r.key,
      entryTimeMs: r.entrySec * 1000,
      exitTimeMs: r.exitSec * 1000,
      side: r.direction === 'long' ? 'Buy' : 'Sell',
      asset: r.symbol,
      tag: r.raw.journal?.tags?.[0] ?? null,
      pnl: r.pnl,
      returnR: r.risk ? r.pnl / r.risk : null,
      durationMin: Math.max(0, (r.exitSec - r.entrySec) / 60),
      sessionId: r.sessionId,
      sessionName: r.sessionName,
      entryPrice: r.raw.entryPrice,
      initialStopLoss: r.raw.initialStopLoss ?? null,
    }
  }

  /* ── Small parts ──────────────────────────────────────────────────────── */

  const tone = (v: number) => (v > 0 ? ' hb-t-up' : v < 0 ? ' hb-t-down' : '')
  const r2 = (v: number | null) => (v == null ? NONE : rText(v, 2))
  const cash = (v: number | null) => (v == null ? NONE : usd(v, true))
  const factor = (s: HomeSummary) => (s.profitFactor == null ? NONE : usd(s.profitFactor))
  const day = (r: TradeRow) => {
    const at = clock(r.entrySec)
    return new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(Date.UTC(at.year, at.month, at.day)))
  }
  const openFor = (list: TradeRow[]) => {
    const sec = average(list.filter((r) => !isWrongDates(r)).map((r) => r.exitSec - r.entrySec))
    return sec == null ? NONE : lasted(sec)
  }
  const share = (drop: number, top: number) => pct((drop / (balance() + top)) * 100, 1)

  function option(value: string, label: string, on: boolean): string {
    return `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`
  }

  function numbersHtml(items: { label: string; value: string; note: string; cls?: string }[]): string {
    return `<div class="an-nums">${items
      .map(
        (i) =>
          `<div><span class="hb-mute">${esc(i.label)}</span><strong class="tp-num${i.cls ?? ''}">${esc(i.value)}</strong><span class="ss-note">${esc(i.note)}</span></div>`,
      )
      .join('')}</div>`
  }

  const box = () => ({ w: wide ? 1200 : 380, h: 190, pad: 8 })

  /** A line with the value under the pointer. `lines[0]` is the trader's own; `show` picks the one that is read. */
  function chartHtml(id: string, opts: { title: string; aria: string; note: string; lines: number[][]; names?: string; area?: 'ink' | 'down'; read: (i: number) => string }): string {
    const b = box()
    const size = opts.lines[0]!.length
    const scale = linePath([...opts.lines.flat(), 0], b)
    const x = (i: number) => b.pad + (i / Math.max(1, size - 1)) * (b.w - b.pad * 2)
    const path = (line: number, values: number[]) =>
      values.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${scale.y(line * size + i).toFixed(1)}`).join('')
    const zero = scale.y(opts.lines.length * size).toFixed(1)
    const own = path(0, opts.lines[0]!)
    const end = size - 1
    charts.set(id, { values: opts.lines[0]!.map((_, i) => scale.y(i)), read: opts.read })
    return `<div class="ss-chart__head">${opts.names ?? `<h3 class="hb-h3">${esc(opts.title)}</h3>`}<span class="hb-mute" data-an-read="${id}">${esc(opts.read(end))}</span></div>
      <svg class="ss-chart" viewBox="0 0 ${b.w} ${b.h}" role="img" data-an-chart="${id}" aria-label="${esc(opts.aria)}">
        ${opts.area ? `<path d="${own}L${x(end).toFixed(1)} ${zero}L${b.pad} ${zero}Z" class="ss-chart__area${opts.area === 'down' ? ' an-area--down' : ''}"/>` : ''}
        <path d="M${b.pad} ${zero}H${b.w - b.pad}" class="ss-chart__base"/>
        ${opts.lines.slice(1).map((v, i) => `<path d="${path(i + 1, v)}" class="ss-chart__line an-line--alt"/>`).join('')}
        <path d="${own}" class="ss-chart__line"/>
        <path d="M0 6V${b.h - 6}" class="ss-chart__hair" visibility="hidden"/>
        <circle cx="${x(end).toFixed(1)}" cy="${scale.y(end).toFixed(1)}" r="5" class="ss-chart__dot"/>
      </svg>
      <p class="ss-note">${esc(opts.note)}</p>`
  }

  /** Shows the value at the pointer, or the last one when it leaves. */
  function readChart(svg: Element, clientX: number | null) {
    const id = svg.getAttribute('data-an-chart')!
    const chart = charts.get(id)
    if (!chart) return
    const b = box()
    const end = chart.values.length - 1
    const edge = svg.getBoundingClientRect()
    const i =
      clientX == null
        ? end
        : Math.max(0, Math.min(end, Math.round((((clientX - edge.left) / edge.width) * b.w - b.pad) / ((b.w - b.pad * 2) / Math.max(1, end)))))
    const x = (b.pad + (i / Math.max(1, end)) * (b.w - b.pad * 2)).toFixed(1)
    const dot = svg.querySelector('.ss-chart__dot')!
    dot.setAttribute('cx', x)
    dot.setAttribute('cy', chart.values[i]!.toFixed(1))
    const hair = svg.querySelector('.ss-chart__hair')!
    hair.setAttribute('transform', `translate(${x} 0)`)
    hair.setAttribute('visibility', clientX == null ? 'hidden' : 'visible')
    const read = body.querySelector(`[data-an-read="${id}"]`)
    if (read) read.textContent = chart.read(i)
  }

  const afterTrade = (i: number, text: string) =>
    i === kept.length ? t('sessions.now', { money: text }) : i ? `${t('an.after', { n: num(i) })}: ${text}` : `${t('an.start')}: ${text}`

  /* ── 1. Performance ───────────────────────────────────────────────────── */

  function verdictHtml(): string {
    const v = verdictOf(kept)
    const abs = usd(Math.abs(v.mean))
    const flat = Math.abs(v.mean) < 0.005
    const first = flat
      ? t('an.v.flat')
      : v.perRisk
        ? t(v.mean > 0 ? 'an.v.make' : 'an.v.lose', { unit: UNIT, money: abs })
        : t(v.mean > 0 ? 'an.v.makeTrade' : 'an.v.loseTrade', { money: abs })
    const range = t('an.v.range', { low: usd(v.low, true), high: usd(v.high, true) })
    const last = {
      early: t('an.v.take', { trades: tCount('unit.trades', v.count), n: num(FIRST_ANSWER - v.count) }),
      works: t('an.v.above', { money: '$0' }),
      maybe: v.more > 300 ? t('an.v.moreMany') : t('an.v.more', { n: num(v.more) }),
      loses: t('an.v.look'),
      notYet: t('an.v.look'),
    }[v.kind]
    const text = (v.kind === 'early' ? [first, last] : [first, range, last]).join(' ')
    const span = Math.max(Math.abs(v.low), Math.abs(v.high), v.perRisk ? 0.1 : 1) * 1.15
    const at = (n: number) => `${(50 + (n / span) * 50).toFixed(2)}%`
    const color = v.mean < 0 ? 'down' : 'up'
    return `<section class="hb-card an-verdict"><div><h2 class="hb-h2">${te(`an.v.${v.kind}`)}</h2><p>${esc(text)}</p></div>
      <div><div class="an-track" role="img" aria-label="${esc(`${first} ${range}`)}"><i class="an-track__range an-bg-${color}" style="left:${at(v.low)};width:${(((v.high - v.low) / span) * 50).toFixed(2)}%"></i><i class="an-track__line" style="left:50%"></i><i class="an-track__dot an-bg-${color}" style="left:${at(v.mean)}"></i></div>
        <div class="an-track__ends ss-note"><span>${te('an.v.left')}</span><span>$0</span><span>${te('an.v.right')}</span></div>
        <p class="ss-note">${te(v.perRisk ? 'an.v.note' : 'an.v.noteTrade', { unit: UNIT })}</p></div></section>`
  }

  function performanceHtml(): string {
    const values = sum.curve.map((c) => c.total)
    const won = kept.filter((r) => r.pnl > 0)
    const lost = kept.filter((r) => r.pnl < 0)
    const need = sum.breakEvenPct
    const needText = need == null ? t('an.need.none') : t('an.need.t', { need: num(Math.ceil(need)), win: num(Math.round(sum.winPct)) })
    const biggest = (list: TradeRow[], pick: (...n: number[]) => number) => (list.length ? usd(Math.abs(pick(...list.map((r) => r.pnl)))) : NONE)
    const pairs: [string, string, string][] = [
      [t('analytics.side.trades'), num(sum.wins), num(sum.losses)],
      [t('an.average'), sum.wins ? usd(sum.averageWin) : NONE, sum.losses ? usd(sum.averageLoss) : NONE],
      [t('an.biggest'), biggest(won, Math.max), biggest(lost, Math.min)],
      [t('an.openTime'), openFor(won), openFor(lost)],
      [t('an.inRow'), num(streaks(kept, true).most), num(streaks(kept, false).most)],
    ]
    return `${verdictHtml()}
      <section class="hb-card">${numbersHtml([
        { label: t('trades.sum.total'), value: usd(sum.net, true), note: tCount('unit.trades', sum.count), cls: tone(sum.net) },
        { label: t('sessions.f.average'), value: usd(sum.average, true), note: sum.averageR == null ? t('trades.sum.noRisk') : t('trades.sum.r', { r: rText(sum.averageR, 2) }) },
        { label: t('sessions.col.win'), value: pct(sum.winPct), note: t('trades.sum.wonLost', { w: num(sum.wins), l: num(sum.losses) }) },
        { label: t('an.pf', { unit: UNIT }), value: sum.profitFactor == null ? NONE : t('an.pfWon', { money: usd(sum.profitFactor) }), note: t('analytics.profitFactor') },
      ])}</section>
      <section class="hb-card an-chartcard">${chartHtml('total', {
        title: t('trades.chart'),
        aria: t('trades.chartAria', { n: num(sum.count), money: usd(sum.net, true) }),
        note: t('trades.zero', { money: '$0' }),
        lines: [values],
        area: 'ink',
        read: (i) => afterTrade(i, usd(values[i]!, true)),
      })}</section>
      <section class="hb-card an-two an-two--open"><div><h3 class="hb-h3">${te('an.need.h')}</h3><p class="an-gap">${esc(needText)}</p>
        ${
          need == null
            ? ''
            : `<div class="an-track" role="img" aria-label="${esc(needText)}"><i class="an-track__fill an-bg-${sum.winPct >= need ? 'up' : 'down'}" style="width:${sum.winPct.toFixed(2)}%"></i><i class="an-track__line" style="left:${need.toFixed(2)}%"></i></div><p class="ss-note an-gap">${te('an.need.note')}</p>`
        }</div>
        <div><h3 class="hb-h3">${te('an.pairs')}</h3><table class="an-table"><thead><tr><th scope="col"><span class="an-hide">${te('an.measure')}</span></th><th scope="col" class="an-r">${te('trades.tab.won')}</th><th scope="col" class="an-r">${te('trades.tab.lost')}</th></tr></thead><tbody>${pairs
          .map(([k, a, b]) => `<tr><th scope="row">${esc(k)}</th><td class="an-r"><b>${esc(a)}</b></td><td class="an-r"><b>${esc(b)}</b></td></tr>`)
          .join('')}</tbody></table></div></section>`
  }

  /* ── 2. Best times ────────────────────────────────────────────────────── */

  function shownMeasure(g: Group): string {
    const v = measured(g, measure)
    return measure === 'win' ? pct(v) : measure === 'average' ? usd(v, true) : money(v, { sign: true })
  }

  function barsHtml(groups: Group[]): string {
    const values = groups.map((g) => measured(g, measure))
    const lo = Math.min(0, ...values)
    const span = Math.max(0, ...values) - lo || 1
    const at = (v: number) => ((v - lo) / span) * 100
    return groups
      .map((g, i) => {
        const v = values[i]!
        const color = measure === 'win' ? 'blue' : v < 0 ? 'down' : 'up'
        return `<li class="an-bar"><b>${esc(groupName(by, g.key))}</b><span class="an-bar__plot" aria-hidden="true"><i class="an-bar__zero" style="left:${at(0).toFixed(2)}%"></i><i class="an-bar__fill an-bg-${color}${g.sum.count < FAIR_GROUP ? ' an-pale' : ''}" style="left:${Math.min(at(0), at(v)).toFixed(2)}%;width:${Math.abs(at(v) - at(0)).toFixed(2)}%"></i></span><b class="an-r">${esc(shownMeasure(g))}</b><span class="ss-note an-bar__count">${esc(tCount('unit.trades', g.sum.count))}</span></li>`
      })
      .join('')
  }

  function calendarHtml(): string {
    const months = [...new Set(kept.map((r) => groupKeys(r, 'month', clock)[0]!))].sort()
    const at = month && months.includes(month) ? months.indexOf(month) : months.length - 1
    const key = months[at]!
    const [year, monthNo] = key.split('-').map(Number) as [number, number]
    const inMonth = kept.filter((r) => groupKeys(r, 'month', clock)[0] === key)
    const weekend = (d: number) => kept.some((r) => clock(r.entrySec).weekday === d)
    const columns = [1, 2, 3, 4, 5, 6, 0].filter((d) => (d > 0 && d < 6) || weekend(d))
    const days = new Map<number, TradeRow[]>()
    for (const r of inMonth) {
      const d = clock(r.entrySec).day
      days.set(d, [...(days.get(d) ?? []), r])
    }
    const cells: string[] = []
    const last = new Date(Date.UTC(year, monthNo, 0)).getUTCDate()
    for (let d = 1; d <= last; d++) {
      const column = columns.indexOf(new Date(Date.UTC(year, monthNo - 1, d)).getUTCDay())
      if (column < 0) continue
      if (!cells.length) for (let i = 0; i < column; i++) cells.push('<div class="an-day an-day--off"></div>')
      const list = days.get(d)
      const net = (list ?? []).reduce((a, r) => a + r.pnl, 0)
      cells.push(
        list
          ? `<div class="an-day${net > 0 ? ' an-day--up' : net < 0 ? ' an-day--down' : ''}"><span class="ss-note">${num(d)}</span><b class="${tone(net).trim()}">${esc(money(net, { sign: true }))}</b><span class="ss-note an-day__n">${esc(tCount('unit.trades', list.length))}</span></div>`
          : `<div class="an-day"><span class="ss-note">${num(d)}</span></div>`,
      )
    }
    const net = inMonth.reduce((a, r) => a + r.pnl, 0)
    return `<section class="hb-card"><div class="an-head"><h3 class="hb-h3">${esc(monthName(key))} <span class="hb-mute">${esc(`${tCount('unit.trades', inMonth.length)}, ${usd(net, true)}`)}</span></h3>
        <div class="an-row"><button type="button" class="hb-btn" data-an="month:${months[at - 1] ?? ''}" data-an-key="month-prev"${at > 0 ? '' : ' disabled'}>${te('analytics.previousMonth')}</button><button type="button" class="hb-btn" data-an="month:${months[at + 1] ?? ''}" data-an-key="month-next"${at < months.length - 1 ? '' : ' disabled'}>${te('analytics.nextMonth')}</button></div></div>
      <div class="an-cal" style="--an-days:${columns.length}">${columns.map((d) => `<div class="an-cal__head ss-note">${esc(weekdayName(String(d), 'short'))}</div>`).join('')}${cells.join('')}</div></section>`
  }

  function timesHtml(): string {
    const groups = groupTrades(kept, by, clock)
    if (by === 'market' || by === 'tag') groups.sort((a, b) => Number(!a.key) - Number(!b.key) || measured(b, measure) - measured(a, measure))
    const top = bestAndWorst(groups, measure)
    const title = top ? t('an.best.h', { name: groupName(by, top.best.key) }) : t('an.best.few')
    const text = top
      ? t('an.best.t', {
          best: groupName(by, top.best.key),
          value: shownMeasure(top.best),
          trades: tCount('unit.trades', top.best.sum.count),
          worst: groupName(by, top.worst.key),
          worstValue: shownMeasure(top.worst),
          worstTrades: tCount('unit.trades', top.worst.sum.count),
        })
      : t('an.best.fewText', { n: num(FAIR_GROUP) })
    return `<section class="hb-card"><div class="an-head"><div class="an-grow"><h2 class="hb-h2">${esc(title)}</h2><p>${esc(text)}</p></div>
        <div class="an-row ss-find"><select data-an-field="by" data-an-key="by" aria-label="${te('an.by')}">${GROUP_BY.map((g) => option(g.id, t(g.label), g.id === by)).join('')}</select>
        <select data-an-field="measure" data-an-key="measure" aria-label="${te('sessions.show')}">${MEASURES.map((m) => option(m.id, t(m.label), m.id === measure)).join('')}</select></div></div>
      <ul class="an-bars">${barsHtml(groups)}</ul><p class="ss-note">${te('an.pale', { n: num(FAIR_GROUP) })}</p></section>${calendarHtml()}`
  }

  /* ── 3. Drawdown ──────────────────────────────────────────────────────── */

  function heatHtml(): string {
    const heat = winnerHeat(kept, paths)
    const measurable = kept.flatMap((r) => {
      const path = paths.get(r.key)
      return path ? [{ r, path }] : []
    })
    const loading = waiting ? `<p class="hb-mute" role="status">${te('an.heat.loading')}</p>` : ''
    const coverage =
      !waiting && measurable.length < kept.length
        ? `<p class="ss-note">${measurable.length ? te('analytics.mae.coverage', { with: num(measurable.length), total: num(kept.length) }) : te('analytics.mae.none')}</p>`
        : ''
    const most = Math.max(1, ...heat.counts)
    const close = `<section class="hb-card"><h3 class="hb-h3">${te('an.heat.h')}</h3>${
      heat.total
        ? `<p>${te('an.heat.t', { n: num(heat.counts[0] + heat.counts[1]), total: num(heat.total) })}</p><ul class="an-bars">${heat.counts
            .map(
              (n, i) =>
                `<li class="an-bar an-bar--heat"><span>${te(`an.heat.q${(i + 1) as 1 | 2 | 3 | 4}`)}</span><span class="an-bar__plot" aria-hidden="true"><i class="an-bar__fill an-bg-up" style="left:0;width:${((n / most) * 100).toFixed(1)}%"></i></span><b class="an-r">${num(n)}</b></li>`,
            )
            .join('')}</ul>`
        : waiting
          ? loading
          : `<p class="hb-mute">${te('analytics.mae.none')}</p>`
    }</section>`

    if (!measurable.length) return `${close}</div><section class="hb-card"><h3 class="hb-h3">${te('an.heat.chart')}</h3>${loading || coverage}</section>`

    const b = box()
    const tallest = Math.min(2, Math.max(1.1, ...measurable.map((m) => m.path.heat)))
    const x = (i: number) => b.pad + ((i + 0.5) / measurable.length) * (b.w - b.pad * 2)
    const y = (v: number) => b.h - b.pad - (Math.min(v, tallest) / tallest) * (b.h - b.pad * 2)
    const bars = (won: boolean) =>
      measurable.map(({ r, path }, i) => (r.pnl > 0 === won ? `M${x(i).toFixed(1)} ${b.h - b.pad}V${y(Math.max(0.01, path.heat)).toFixed(1)}` : '')).join('')
    const width = Math.max(1.4, Math.min(14, ((b.w - b.pad * 2) / measurable.length) * 0.62)).toFixed(1)
    const won = measurable.filter((m) => m.r.pnl > 0)
    const lost = measurable.filter((m) => m.r.pnl < 0)
    const way = (list: typeof measurable) => {
      const v = average(list.map((m) => m.path.heat))
      return v == null ? NONE : pct(v * 100)
    }
    const reached = measurable.filter((m) => m.path.heat >= 0.995).length
    const chart = `<section class="hb-card an-chartcard"><div class="ss-chart__head"><h3 class="hb-h3">${te('an.heat.chart')}</h3><span class="hb-mute">${te('an.heat.name')}</span></div>${loading}
      <svg class="ss-chart" viewBox="0 0 ${b.w} ${b.h}" role="img" aria-label="${te('an.heat.aria', { n: num(measurable.length), hit: num(reached) })}"><path d="${bars(true)}" class="an-stroke-up" stroke-width="${width}"/><path d="${bars(false)}" class="an-stroke-down" stroke-width="${width}"/><path d="M${b.pad} ${y(1).toFixed(1)}H${b.w - b.pad}" class="ss-chart__base an-stopline"/></svg>
      <p class="ss-note">${te('an.heat.note')}</p>${coverage}
      ${numbersHtml([
        { label: t('an.heat.win'), value: way(won), note: t('an.heat.way') },
        { label: t('an.heat.lose'), value: way(lost), note: t('an.heat.way') },
        { label: t('an.heat.hit'), value: t('an.of', { n: num(reached), total: num(measurable.length) }), note: t('an.heat.close', { n: num(won.filter((m) => m.path.heat >= 0.75).length) }) },
        { label: t('trades.best'), value: r2(average(measurable.map((m) => m.path.best))), note: t('an.heat.mfe') },
      ])}
      <details class="an-each" data-an-each${eachOpen ? ' open' : ''}><summary data-an-key="each">${te('an.heat.each')}</summary><div class="an-scroll" tabindex="0" role="region" aria-label="${te('an.heat.each')}"><table class="an-table"><thead><tr><th scope="col">${te('trades.col.opened')}</th><th scope="col" class="an-wide">${te('trades.f.side')}</th><th scope="col" class="an-r">${te('an.heat.against')}</th><th scope="col" class="an-r an-wide">${te('trades.best')}</th><th scope="col" class="an-r">${te('sessions.col.result')}</th></tr></thead><tbody>${[...measurable]
        .reverse()
        .map(
          ({ r, path }) =>
            `<tr><td>${esc(day(r))}</td><td class="an-wide">${esc(sideName(r.direction))}</td><td class="an-r">${esc(pct(path.heat * 100))}</td><td class="an-r an-wide">${esc(r2(path.best))}</td><td class="an-r"><b class="${tone(r.pnl).trim()}">${esc(usd(r.pnl, true))}</b></td></tr>`,
        )
        .join('')}</tbody></table></div></details></section>`
    return `${close}</div>${chart}`
  }

  function drawdownHtml(): string {
    const curve = sum.curve.map((c) => c.total)
    const under = sum.curve.map((c) => c.drop)
    const drops = dropsOf(curve)
    const biggest = [...drops].sort((a, b) => b.depth - a.depth)
    const deep = biggest[0]
    const now = -under[under.length - 1]!
    const risk = average(kept.flatMap((r) => (r.risk ? [r.risk] : [])))
    const longest = Math.max(0, ...drops.map((d) => d.trades))
    const nowText = now > 0.005 ? t('an.dd.below', { money: usd(now) }) : t('an.dd.at')
    const intro = deep ? [risk ? t('an.dd.same', { n: num(deep.depth / risk, 1) }) : '', nowText].filter(Boolean).join(' ') : t('an.dd.noneText')
    return `<section class="hb-card"><div><h2 class="hb-h2">${esc(deep ? t('an.dd.h', { money: usd(deep.depth) }) : t('an.dd.none'))}</h2><p>${esc(intro)}</p></div>${numbersHtml([
      { label: t('an.dd.max'), value: usd(deep?.depth ?? 0), note: t('an.dd.ofBalance', { pct: share(deep?.depth ?? 0, deep?.top ?? 0) }) },
      { label: t('an.dd.now'), value: usd(Math.max(0, now)), note: now > 0.005 ? `${share(now, sum.net + now)}, ${t('an.dd.notBack')}` : t('an.dd.best') },
      { label: t('an.dd.long'), value: tCount('unit.trades', longest), note: t('an.dd.longText') },
      { label: t('an.dd.streak'), value: num(streaks(kept, false).most), note: t('an.dd.streakText') },
    ])}</section>
    <section class="hb-card an-chartcard">${chartHtml('drop', {
      title: t('an.dd.chart'),
      aria: t('an.dd.aria', { money: usd(deep?.depth ?? 0) }),
      note: t('an.dd.chartNote'),
      lines: [under],
      area: 'down',
      read: (i) => {
        if (under[i]! < -0.005) return afterTrade(i, t('an.dd.read', { money: usd(-under[i]!), pct: share(-under[i]!, curve[i]! - under[i]!) }))
        return i === kept.length ? t('an.dd.readTop') : afterTrade(i, t('an.dd.readTop'))
      },
    })}</section>
    <div class="an-two"><section class="hb-card"><div class="an-head"><h3 class="hb-h3">${te('an.dd.list')}</h3>${
      drops.length > TOP_DROPS
        ? `<button type="button" class="hb-link" data-an="drops" data-an-key="drops" aria-expanded="${allDrops}">${allDrops ? te('an.dd.five', { n: num(TOP_DROPS) }) : te('an.dd.all', { n: num(drops.length) })}</button>`
        : ''
    }</div>${
      drops.length
        ? `<table class="an-table"><thead><tr><th scope="col">${te('an.dd.started')}</th><th scope="col" class="an-r">${te('an.dd.drop')}</th><th scope="col" class="an-r">${te('an.dd.back')}</th></tr></thead><tbody>${biggest
            .slice(0, allDrops ? undefined : TOP_DROPS)
            .map(
              (d) =>
                `<tr><td>${esc(day(kept[d.from]!))}</td><td class="an-r"><b>${esc(usd(d.depth))}</b> (${esc(share(d.depth, d.top))})</td><td class="an-r">${esc(d.open ? t('an.dd.notBack') : tCount('unit.trades', d.trades))}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : `<p class="hb-mute">${te('an.dd.noneText')}</p>`
    }</section>${heatHtml()}`
  }

  /* ── 4. Simulation ────────────────────────────────────────────────────── */

  function simulatorHtml(kind: Change['kind']): string {
    const isGoal = kind === 'goal'
    const at = isGoal ? goal : stop
    const closer = (x: number) => pct((1 - x) * 100)
    const short = (x: number) => (isGoal ? t('an.sim.goalName', { x: num(x, Number.isInteger(x * 10) ? (Number.isInteger(x) ? 0 : 1) : 2) }) : t('an.sim.stopName', { pct: closer(x) }))
    const long = (x: number) => (isGoal ? t('an.sim.goalAt', { name: short(x) }) : t('an.sim.stopAt', { name: short(x) }))
    const choices = isGoal ? GOALS : STOPS
    const all = [...new Set([...choices, at])].sort((a, b) => (isGoal ? a - b : b - a))
    const was = simulate(kept, paths, null)
    const tried = all.map((x) => ({ x, ...simulate(kept, paths, { kind, at: x }) }))
    const now = tried.find((s) => s.x === at)!
    const diff = now.sum.net - was.sum.net
    const top = [...tried].sort((a, b) => b.sum.net - a.sum.net)[0]!
    const withPath = kept.filter((r) => paths.get(r.key)).length
    const row = (name: string, s: Scenario, on: boolean, own: boolean) => {
      const d = s.sum.net - was.sum.net
      return `<tr${on ? ' class="an-on"' : ''}><th scope="row">${esc(name)}</th><td class="an-r">${esc(pct(s.sum.winPct))}</td><td class="an-r an-wide">${esc(factor(s.sum))}</td><td class="an-r an-wide">${esc(usd(Math.abs(s.sum.worstDrop)))}</td><td class="an-r an-wide">${own ? NONE : num(s.changed)}</td><td class="an-r an-wide${own ? '' : tone(Math.abs(d) < 0.01 ? 0 : d)}">${own ? NONE : esc(usd(Math.abs(d) < 0.005 ? 0 : d, true))}</td><td class="an-r"><b>${esc(usd(s.sum.net, true))}</b></td></tr>`
    }
    const mine = was.sum.curve.map((c) => c.total)
    const other = now.sum.curve.map((c) => c.total)
    const title = Math.abs(diff) < 1 ? t('an.sim.same') : t(diff > 0 ? 'an.sim.more' : 'an.sim.less', { money: usd(Math.abs(diff)) })
    return `<section class="hb-card"><div><span class="hb-mute">${te(isGoal ? 'an.sim.goal' : 'an.sim.stop')}</span><h2 class="hb-h2">${esc(title)}</h2>
        <p>${te(isGoal ? 'an.sim.goalText' : 'an.sim.stopText')} ${top.sum.net > was.sum.net + 1 ? te('an.sim.best', { name: long(top.x), money: usd(top.sum.net, true) }) : te('an.sim.none')}</p></div>
      <div class="an-row"><div class="ss-tabs" role="group" aria-label="${te(isGoal ? 'an.sim.goal' : 'an.sim.stop')}">${choices
        .map((x) => `<button type="button" data-an="${kind}:${x}" data-an-key="${kind}:${x}" aria-pressed="${x === at}">${esc(short(x))}</button>`)
        .join('')}</div>
        <label class="an-own"><span>${te(isGoal ? 'an.sim.own' : 'an.sim.ownPct')}</span><input type="number" inputmode="decimal" data-an-field="${kind}" data-an-key="own-${kind}" ${isGoal ? 'min="0.1" max="20" step="0.1"' : 'min="1" max="95" step="1"'} value="${isGoal ? at : Math.round((1 - at) * 100)}"></label></div>
      ${waiting ? `<p class="hb-mute" role="status">${te('an.heat.loading')}</p>` : withPath < kept.length ? `<p class="ss-note">${withPath ? te('analytics.priceDataCoverage', { with: num(withPath), total: num(kept.length) }) : te('analytics.mae.none')}</p>` : ''}
      <div class="an-chartcard">${chartHtml(kind, {
        title,
        names: `<span class="an-keys"><span><i class="an-key"></i>${te('an.sim.did')}</span><span><i class="an-key an-key--alt"></i>${esc(long(at))}</span></span>`,
        aria: `${t('an.sim.did')}: ${usd(was.sum.net, true)}. ${long(at)}: ${usd(now.sum.net, true)}`,
        note: t('trades.zero', { money: '$0' }),
        lines: [mine, other],
        read: (i) => afterTrade(i, t('an.sim.read', { a: usd(mine[i]!, true), b: usd(other[i]!, true) })),
      })}</div>
      <table class="an-table an-sim"><thead><tr><th scope="col">${te(isGoal ? 'trades.col.takeProfit' : 'trades.col.stopLoss')}</th><th scope="col" class="an-r">${te('sessions.col.win')}</th><th scope="col" class="an-r an-wide">${te('an.pfShort', { unit: UNIT })}</th><th scope="col" class="an-r an-wide">${te('an.dd.max')}</th><th scope="col" class="an-r an-wide">${te('an.sim.changed')}</th><th scope="col" class="an-r an-wide">${te('an.sim.diff')}</th><th scope="col" class="an-r">${te('trades.sum.total')}</th></tr></thead>
        <tbody>${row(t('an.sim.did'), was, false, true)}${tried.map((s) => row(short(s.x), s, s.x === at, false)).join('')}</tbody></table>
      <p class="ss-note">${te('an.sim.warn')}</p></section>`
  }

  function simulationHtml(): string {
    return `${simulatorHtml('goal')}${simulatorHtml('stop')}<section class="an-mc" data-an-mc></section>`
  }

  /* ── 5. All numbers ───────────────────────────────────────────────────── */

  function factsHtml(): string {
    const won = kept.filter((r) => r.pnl > 0)
    const lost = kept.filter((r) => r.pnl < 0)
    const inR = (list: TradeRow[]) => average(list.flatMap((r) => (r.risk ? [r.pnl / r.risk] : [])))
    const sorted = [...kept].sort((a, b) => a.pnl - b.pnl)
    const worst = sorted[0]!
    const best = sorted[sorted.length - 1]!
    const oneR = (r: TradeRow) => (r.risk ? rText(r.pnl / r.risk, 2) : t('trades.sum.noRisk'))
    const drops = dropsOf(sum.curve.map((c) => c.total))
    const back = average(drops.filter((d) => !d.open).map((d) => d.trades))
    const dropSize = average(drops.map((d) => d.depth))
    const risk = average(kept.flatMap((r) => (r.risk ? [r.risk] : [])))
    const entries = kept.map((r) => r.entrySec)
    const weeks = Math.max(1, (entries.reduce((a, b) => Math.max(a, b)) - entries.reduce((a, b) => Math.min(a, b))) / 604_800)
    const winRuns = streaks(kept, true)
    const lossRuns = streaks(kept, false)
    const lostWithPath = lost.filter((r) => paths.get(r.key))
    const saved = lostWithPath.filter((r) => paths.get(r.key)!.best >= 1).length
    const mfe = average(kept.flatMap((r) => paths.get(r.key)?.best ?? []))
    const perRun = (v: number | null) => (v == null ? '' : t('an.n.avgIs', { value: num(v, 1) }))
    const some = (n: number, of: number) => t('an.of', { n: num(n), total: num(of) })
    const facts: [MessageKey, [MessageKey, string, string][]][] = [
      ['an.n.result', [
        ['trades.sum.total', usd(sum.net, true), t('analytics.side.net')],
        ['sessions.f.average', usd(sum.average, true), t('an.n.expectancy')],
        ['an.n.avgR', r2(sum.averageR), t('an.n.avgRName')],
        ['sessions.col.win', pct(sum.winPct, 1), t('trades.sum.wonLost', { w: num(sum.wins), l: num(sum.losses) })],
        ['an.n.need', sum.breakEvenPct == null ? NONE : pct(sum.breakEvenPct, 1), t('an.n.needName')],
        ['an.pfFact', factor(sum), t('analytics.profitFactor')],
        ['an.n.best', usd(best.pnl, true), oneR(best)],
        ['an.n.worst', usd(worst.pnl, true), oneR(worst)],
      ]],
      ['an.n.risk', [
        ['an.n.avgRisk', risk == null ? NONE : usd(risk), t('an.n.avgRiskName')],
        ['analytics.averageWin', sum.wins ? usd(sum.averageWin) : NONE, r2(inR(won))],
        ['analytics.averageLoss', sum.losses ? usd(sum.averageLoss) : NONE, r2(inR(lost))],
        ['an.n.payoff', sum.averageLoss ? `${num(sum.averageWin / sum.averageLoss, 2)}×` : NONE, t('an.n.payoffName')],
        ['an.dd.max', usd(Math.abs(sum.worstDrop)), t('analytics.maxDrawdown')],
        ['an.n.avgDrop', dropSize == null ? NONE : usd(dropSize), t('an.n.drops', { n: num(drops.length) })],
        ['an.n.back', back == null ? NONE : tCount('unit.trades', Math.round(back)), t('analytics.timeToRecovery')],
        ['an.n.mfe', r2(mfe), 'MFE'],
      ]],
      ['an.n.habits', [
        ['an.n.week', num(kept.length / weeks, 1), tCount('unit.trades', kept.length)],
        ['an.n.winOpen', openFor(won), t('an.n.avgTime')],
        ['an.n.loseOpen', openFor(lost), t('an.n.avgTime')],
        ['an.n.winRow', num(winRuns.most), perRun(winRuns.average)],
        ['an.dd.streak', num(lossRuns.most), perRun(lossRuns.average)],
        ['an.n.saved', lostWithPath.length ? some(saved, lostWithPath.length) : NONE, t('an.n.savedText')],
        ['an.n.manual', some(kept.filter((r) => r.raw.exitReason === 'manual').length, kept.length), t('an.n.manualText')],
        ['an.n.noted', some(kept.filter((r) => r.reviewed).length, kept.length), t('an.n.notedText')],
      ]],
    ]
    return `<div class="an-three">${facts
      .map(
        ([h, list]) =>
          `<section class="hb-card"><h3 class="hb-h3">${te(h)}</h3><dl class="an-facts">${list
            .map(([k, v, note]) => `<div><dt>${te(k)}<span class="ss-note">${esc(note)}</span></dt><dd>${esc(v)}</dd></div>`)
            .join('')}</dl></section>`,
      )
      .join('')}</div>`
  }

  function compareHtml(): string {
    const parts: [GroupBy, MessageKey][] = [
      ['side', 'trades.f.side'],
      ['market', 'trades.f.market'],
      ['hours', 'an.f.hours'],
      ['weekday', 'an.f.weekday'],
      ['by', 'trades.f.by'],
      ['tag', 'analytics.filter.tags'],
      ['month', 'trades.filter.month'],
    ]
    const rowsHtml = parts
      .map(
        ([id, label]) =>
          `<tbody><tr class="an-group"><th scope="rowgroup" colspan="6">${te(label)}</th></tr>${groupTrades(kept, id, clock)
            .map(
              (g) =>
                `<tr><th scope="row">${esc(groupName(id, g.key))}</th><td class="an-r">${num(g.sum.count)}</td><td class="an-r">${esc(pct(g.sum.winPct))}</td><td class="an-r an-wide">${esc(usd(g.sum.average, true))}</td><td class="an-r an-wide">${esc(factor(g.sum))}</td><td class="an-r"><b class="${tone(g.sum.net).trim()}">${esc(cash(g.sum.net))}</b></td></tr>`,
            )
            .join('')}</tbody>`,
      )
      .join('')
    return `<section class="hb-card"><h3 class="hb-h3">${te('an.cmp')}</h3><table class="an-table"><thead><tr><th scope="col"><span class="an-hide">${te('an.cmp.group')}</span></th><th scope="col" class="an-r">${te('analytics.side.trades')}</th><th scope="col" class="an-r">${te('sessions.col.win')}</th><th scope="col" class="an-r an-wide">${te('sessions.f.average')}</th><th scope="col" class="an-r an-wide">${te('an.pfShort', { unit: UNIT })}</th><th scope="col" class="an-r">${te('trades.sum.total')}</th></tr></thead>${rowsHtml}</table><p class="ss-note">${te('an.cmp.few', { n: num(FAIR_GROUP) })}</p></section>`
  }

  /* ── The page around them ─────────────────────────────────────────────── */

  const QUESTIONS: [AnalyticsTabSegment, MessageKey, () => string][] = [
    ['performance', 'an.q.performance', performanceHtml],
    ['times', 'an.q.times', timesHtml],
    ['drawdown', 'an.q.drawdown', drawdownHtml],
    ['simulation', 'an.q.simulation', simulationHtml],
  ]

  function contentHtml(): string {
    charts.clear()
    if (!kept.length) return `<section class="hb-card"><p>${te('trades.none')}</p></section>`
    if (tab !== 'everything') return QUESTIONS.find(([id]) => id === tab)![2]()
    const head = (label: MessageKey, question: MessageKey) => `<div class="an-sec"><h2 class="hb-h2">${te(label)}</h2><span class="hb-mute">${te(question)}</span></div>`
    return `${QUESTIONS.map(([id, question, html]) => head(TAB_KEYS[id], question) + html()).join('')}${head('an.numbers', 'an.q.numbers')}${factsHtml()}${compareHtml()}`
  }

  function infoHtml(): string {
    const odd = kept.filter(isWrongDates).length
    const filtered = sessionId || extraCount()
    return `${filtered ? `<span class="hb-mute">${te('an.showing', { n: num(kept.length), total: num(rows.length) })}</span> <button type="button" class="hb-link" data-an="clear">${te('trades.clearFilters')}</button>` : ''}${
      odd ? `<p class="an-odd">${te('an.odd', { trades: tCount('unit.trades', odd) })}</p>` : ''
    }`
  }

  const moreLabel = () => (extraCount() ? t('trades.moreN', { n: num(extraCount()) }) : t('trades.more'))

  function choiceText(f: Filter): string {
    const chosen = [...(picks.get(f.id) ?? [])]
    return !chosen.length ? t('trades.any') : chosen.length === 1 ? f.name(chosen[0]!) : t('trades.chosen', { n: num(chosen.length) })
  }

  function moreHtml(): string {
    if (!moreOpen) return ''
    const field = (id: string, label: MessageKey, type: string, value: string) =>
      `<label class="tp-field"><span>${te(label)}</span><input type="${type}" data-an-field="${id}" data-an-key="${id}" value="${esc(value)}"></label>`
    const pickers = FILTERS.map((f) => {
      const chosen = picks.get(f.id)
      const values = [...new Set([...rows.flatMap(f.values), ...(chosen ?? [])])].sort((a, b) =>
        f.order ? f.order.indexOf(a) - f.order.indexOf(b) : Number(!a) - Number(!b) || f.name(a).localeCompare(f.name(b), activeLocaleTag()),
      )
      return `<div class="tp-field"><span id="an-l-${f.id}">${te(f.label)}</span><details class="tp-multi" data-an-pick="${f.id}"><summary aria-labelledby="an-l-${f.id} an-v-${f.id}"><span id="an-v-${f.id}">${esc(choiceText(f))}</span></summary>
        <div class="tp-choices" role="group" aria-labelledby="an-l-${f.id}">${values
          .map((v) => `<label><input type="checkbox" value="${esc(v)}"${chosen?.has(v) ? ' checked' : ''}><span>${esc(f.name(v))}</span></label>`)
          .join('')}</div></details></div>`
    }).join('')
    const zones = TIME_ZONES.map((z) => option(z.value, `${timeZoneOffset(z.value)}${z.city}`, z.value === zone)).join('')
    return `<div class="tp-fields">${pickers}${field('from', 'trades.filter.from', 'date', from)}${field('to', 'trades.filter.to', 'date', to)}${field('timeFrom', 'an.f.timeFrom', 'time', timeFrom)}${field('timeTo', 'an.f.timeTo', 'time', timeTo)}
      <label class="tp-field"><span>${te('an.f.zone')}</span><select class="an-select" data-an-field="zone" data-an-key="zone">${option('', t('an.f.myZone'), !zone)}${zones}</select></label></div>`
  }

  function emptyHtml(): string {
    const latest = deps.getSessions()[0]
    const button = latest
      ? `<span data-session-id="${esc(latest.id)}"><button type="button" class="hb-btn hb-btn--fill" data-action="resume-session">${esc(`${t('sessions.continue')}: ${latest.name}`)}</button></span>`
      : `<button type="button" class="hb-btn hb-btn--fill" data-action="backtest">${te('sessions.emptyStart')}</button>`
    return `<section class="hb-card ss-new" aria-labelledby="an-new-title">
      <div><h2 class="hb-h2" id="an-new-title">${te('an.emptyTitle')}</h2><p>${te('an.emptySub', { n: num(FIRST_ANSWER) })}</p>${button}</div>
      <div><h3 class="hb-h3">${te('an.willSee')}</h3><ul>${QUESTIONS.map(([id, q]) => `<li><strong>${te(TAB_KEYS[id])}</strong><span class="hb-mute">${te(q)}</span></li>`).join('')}</ul></div></section>`
  }

  function tabsHtml(): string {
    return TABS.map((id) => `<button type="button" data-an="tab:${id}" data-an-key="tab:${id}" aria-pressed="${id === tab}">${te(TAB_KEYS[id])}</button>`).join('')
  }

  /* ── Drawing ──────────────────────────────────────────────────────────── */

  /** Redraws and puts the keyboard back on the control it was on. */
  function keepFocus(draw: () => void) {
    const was = document.activeElement
    const key = was && body.contains(was) ? was.getAttribute('data-an-key') : null
    draw()
    const now = key == null ? null : byKey(key)
    if (now && now !== document.activeElement) now.focus({ preventScroll: true })
  }

  function drawMonteCarlo() {
    const place = part('mc')
    if (!place) return
    place.append(mcHost)
    // It is drawn on a canvas with the colours and words of that moment.
    const trades = [activeLocaleTag(), balance(), ...kept.map((r) => `${r.key}:${r.pnl}`)].join('|')
    const theme = host.closest<HTMLElement>('[data-dashboard-theme]')?.dataset.dashboardTheme ?? ''
    if (trades !== mcTrades || theme !== mcTheme) monteCarlo.render(trades !== mcTrades)
    mcTrades = trades
    mcTheme = theme
  }

  function needsPaths(): boolean {
    return tab === 'drawdown' || tab === 'simulation' || tab === 'everything'
  }

  /** Price movement comes later; the page shows what it has and fills in the rest. */
  function askPaths() {
    paths = knownPaths(kept)
    waiting = needsPaths() && kept.some((r) => !paths.has(r.key))
    if (!waiting) return
    const asked = kept
    void loadPaths(asked).then(() => {
      // Filters may have changed while waiting; that change asked for its own.
      if (asked === kept && waiting && host.isConnected) fill()
    })
  }

  function fill() {
    askPaths()
    const put = (name: string, html: string) => {
      const el = part(name)
      if (el) el.innerHTML = html
    }
    keepFocus(() => {
      mcHost.remove()
      put('tabs', tabsHtml())
      put('info', infoHtml())
      const scrolled = part('each')?.querySelector('.an-scroll')?.scrollTop ?? 0
      put('content', contentHtml())
      const list = part('each')?.querySelector('.an-scroll')
      if (list) list.scrollTop = scrolled
      drawMonteCarlo()
      const more = byKey('more')
      if (more) more.textContent = moreLabel()
    })
  }

  function refilter() {
    month = null
    compute()
    fill()
  }

  function render() {
    stale = false
    rows = readRows(deps.getSessions())
    compute()
    wide = host.clientWidth === 0 || host.clientWidth > 700
    const has = rows.length > 0
    keepFocus(() => {
      mcHost.remove()
      const names = new Map(rows.map((r) => [r.sessionId, r.sessionName]))
      body.innerHTML = `<header class="ss-head"><div><h1 class="ss-title">${te('nav.analytics')}</h1><p class="hb-mute">${te('an.lead')}</p></div>
          <div class="an-row"><button type="button" class="hb-link" data-an="old">${te('an.old')}</button>${has ? `<button type="button" class="hb-btn" data-an="csv">${te('trades.csv')}</button>` : ''}</div></header>${
            has
              ? `<div class="ss-tools"><div class="ss-tabs" role="group" aria-label="${te('sessions.show')}" data-an-tabs></div>
          <div class="tp-right"><div class="ss-find"><select data-an-field="session" data-an-key="session" aria-label="${te('trades.allSessions')}">${option('', t('trades.allSessions'), !sessionId)}${[...names].map(([id, name]) => option(id, name, id === sessionId)).join('')}</select>
          <button type="button" class="hb-btn" data-an="more" data-an-key="more" aria-expanded="${moreOpen}">${esc(moreLabel())}</button></div></div></div>
        <section class="hb-card tp-filters" data-an-more aria-label="${te('trades.more')}"${moreOpen ? '' : ' hidden'}>${moreHtml()}</section>
        <div class="tp-info" role="status" data-an-info></div><div class="an-content" data-an-content></div>`
              : emptyHtml()
          }`
      if (has) fill()
    })
  }

  /* ── Clicks and choices ───────────────────────────────────────────────── */

  body.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-an]')
    if (!el) return
    const [what, value = ''] = el.dataset.an!.split(':')
    if (what === 'tab') {
      tab = value as AnalyticsTabSegment
      fill()
      deps.onTabChange(tab)
    } else if (what === 'old') deps.openOldView()
    else if (what === 'csv') downloadTradesCsv(kept)
    else if (what === 'clear') {
      clearAll()
      render()
      byKey('session')?.focus({ preventScroll: true })
    } else if (what === 'more') {
      moreOpen = !moreOpen
      el.setAttribute('aria-expanded', String(moreOpen))
      const panel = part('more')!
      panel.hidden = !moreOpen
      panel.innerHTML = moreHtml()
    } else if (what === 'month') {
      month = value
      fill()
      // The last month in a direction turns its button off, and a button that is off loses the keyboard.
      const side = el.dataset.anKey === 'month-prev' ? 'month-next' : 'month-prev'
      if (byKey(el.dataset.anKey!)?.hasAttribute('disabled')) byKey(side)?.focus({ preventScroll: true })
    } else if (what === 'drops') {
      allDrops = !allDrops
      fill()
    } else if (what === 'goal' || what === 'stop') {
      if (what === 'goal') goal = Number(value)
      else stop = Number(value)
      fill()
    }
  })

  body.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement
    const picker = el.closest<HTMLElement>('[data-an-pick]')
    if (picker && el instanceof HTMLInputElement) {
      const f = FILTERS.find((x) => x.id === picker.dataset.anPick)!
      const chosen = picks.get(f.id) ?? new Set<string>()
      if (el.checked) chosen.add(el.value)
      else chosen.delete(el.value)
      picks.set(f.id, chosen)
      picker.querySelector('summary span')!.textContent = choiceText(f)
      refilter()
      return
    }
    switch (el.dataset.anField) {
      case 'session':
        sessionId = el.value
        return refilter()
      case 'from':
        from = el.value
        return refilter()
      case 'to':
        to = el.value
        return refilter()
      case 'timeFrom':
        timeFrom = el.value
        return refilter()
      case 'timeTo':
        timeTo = el.value
        return refilter()
      case 'zone':
        zone = el.value
        clock = clockFor(zone)
        return refilter()
      case 'by':
        by = el.value as GroupBy
        return fill()
      case 'measure':
        measure = el.value as Measure
        return fill()
      case 'goal': {
        const v = Math.round(Number(el.value) * 100) / 100
        if (v > 0) goal = Math.min(20, v)
        return fill()
      }
      case 'stop': {
        const v = Math.round(Number(el.value))
        if (v >= 1 && v <= 95) stop = (100 - v) / 100
        return fill()
      }
    }
  })

  body.addEventListener(
    'toggle',
    (e) => {
      const el = e.target as HTMLDetailsElement
      if (el.matches('[data-an-each]')) eachOpen = el.open
    },
    true,
  )

  function closeChoices(except?: Element | null): HTMLElement | null {
    let closed: HTMLElement | null = null
    body.querySelectorAll<HTMLDetailsElement>('.tp-multi[open]').forEach((d) => {
      if (d === except) return
      d.open = false
      closed = d.querySelector('summary')
    })
    return closed
  }
  document.addEventListener('click', (e) => closeChoices((e.target as Element).closest?.('.tp-multi')))
  body.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeChoices()?.focus()
  })

  const onPoint = (e: PointerEvent) => {
    const svg = (e.target as Element).closest('[data-an-chart]')
    if (svg) readChart(svg, e.clientX)
  }
  body.addEventListener('pointermove', onPoint)
  body.addEventListener('pointerdown', onPoint)
  body.addEventListener('pointerout', (e) => {
    const svg = (e.target as Element).closest('[data-an-chart]')
    if (svg && !svg.contains(e.relatedTarget as Node | null)) readChart(svg, null)
  })

  new ResizeObserver(() => {
    const now = host.clientWidth > 700
    if (!host.clientWidth || now === wide) return
    wide = now
    if (kept.length) fill()
  }).observe(host)

  return {
    sync: render,
    invalidate() {
      stale = true
    },
    showTab(next) {
      if (next === tab) return
      tab = next
      if (!stale && rows.length) fill()
    },
    showSession(id) {
      clearAll()
      sessionId = id
      stale = true
    },
  }
}
