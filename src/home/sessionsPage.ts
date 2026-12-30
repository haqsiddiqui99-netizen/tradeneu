import './sessionsPage.css'
import type { StoredSession } from '../data/sessionStore'
import { sessionDateRangeSec } from '../data/sessionDateRange'
import { propStatusLabel } from '../prop/propChallengeUi'
import { normalizePropRules } from '../prop/propRuleEngine'
import { primarySessionSymbol } from '../sessionTypes'
import { strategyName } from '../strategy/strategyCatalog'
import { activeLocaleTag, t, tCount, te, type MessageKey } from '../i18n'
import { esc, num } from './homeFormat'
import { sessionProgress } from './homeStats'

/**
 * The Sessions page: every practice run in one list, with how far it got and
 * what it made. Clicking a name opens the balance line and the details.
 *
 * Continue, edit and copy use the dashboard's own `data-action` hooks on a row
 * carrying `data-session-id`, so they behave exactly as they do elsewhere.
 */

const LS_FILTER = 'suplexity-dash-session-filter'
const LS_SORT = 'suplexity-dash-session-sort'
const MIN_TRADES_TO_JUDGE = 30
const TOAST_MS = 12_000
const CHART = { w: 640, h: 210, pad: 10 }
const SPARK = { w: 84, h: 34, pad: 3 }

const FILTERS = ['all', 'go', 'end', 'prop', 'prop-active', 'prop-passed', 'prop-failed'] as const
type Filter = (typeof FILTERS)[number]
const SORTS = ['recent', 'best', 'worst', 'trades', 'name'] as const
type Sort = (typeof SORTS)[number]

const TABS: [Filter, MessageKey][] = [
  ['all', 'sessions.tab.all'],
  ['go', 'sessions.tab.go'],
  ['end', 'sessions.tab.end'],
  ['prop', 'sessions.tab.prop'],
]
const PROP_TABS: [Filter, MessageKey][] = [
  ['prop', 'sessions.tab.all'],
  ['prop-active', 'sessions.tab.go'],
  ['prop-passed', 'prop.status.passed'],
  ['prop-failed', 'prop.status.failed'],
]
const SORT_KEYS: Record<Sort, MessageKey> = {
  recent: 'sessions.sort.recent',
  best: 'sessions.sort.best',
  worst: 'sessions.sort.worst',
  trades: 'sessions.sort.trades',
  name: 'sessions.sort.name',
}

export type SessionsPageDeps = {
  getSessions: () => StoredSession[]
  /** Sessions the plan allows; `Infinity` when there is no limit. */
  getLimit: () => number
  isFreePlan: () => boolean
  /** Days a deleted session can still be restored. */
  restoreDays: number
  remove: (id: string) => void
  restore: (id: string) => void
  openTrades: (id: string) => void
  openAnalytics: (id: string) => void
}

export type SessionsPage = { sync: () => void }

type Run = {
  s: StoredSession
  isProp: boolean
  finished: boolean
  started: boolean
  percent: number | null
  cursorSec: number | null
  start: number
  /** Balance at the start and after each closed trade. */
  balance: number[]
  pnl: number[]
  open: number
  net: number
  /** Largest fall from a high point, in money and as a share of that high. */
  drop: number
  dropPct: number
  /** The result comes from an automatic strategy test, not from trades taken by hand. */
  auto: boolean
  count: number
  winPct: number | null
}

function readChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    if (v && (allowed as readonly string[]).includes(v)) return v as T
  } catch {
    /* storage blocked */
  }
  return fallback
}

function saveChoice(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* storage blocked */
  }
}

function usd(v: number, sign = false): string {
  const text = new Intl.NumberFormat(activeLocaleTag(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(v))
  return `${v < 0 ? '−\u2060' : sign && v > 0 ? '+' : ''}${text}`
}

function pct(v: number, digits = 0): string {
  return new Intl.NumberFormat(activeLocaleTag(), { style: 'percent', maximumFractionDigits: digits }).format(v / 100)
}

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }

function day(ms: number): string {
  return new Intl.DateTimeFormat(activeLocaleTag(), DAY).format(ms)
}

function stamp(ms: number): string {
  return new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(ms)
}

/** "Today", "2 days ago", then a plain date. */
function ago(ms: number): string {
  const midnight = (v: number) => new Date(v).setHours(0, 0, 0, 0)
  const days = Math.round((midnight(Date.now()) - midnight(ms)) / 86_400_000)
  if (days < 0 || days >= 14) return day(ms)
  const text = new Intl.RelativeTimeFormat(activeLocaleTag(), { numeric: 'auto' }).format(-days, 'day')
  return text.charAt(0).toLocaleUpperCase(activeLocaleTag()) + text.slice(1)
}

function readRun(s: StoredSession): Run {
  const progress = sessionProgress(s)
  const account = s.replayState?.account
  const pnl = (account?.closedTrades ?? []).filter((x) => Number.isFinite(x.pnl)).map((x) => x.pnl)
  const typed = Number(s.balance.replace(/[^0-9.]/g, ''))
  const start = typed > 0 ? typed : (s.propResult?.startingEquity ?? 0)
  const balance = [start]
  let now = start
  let top = start
  let drop = 0
  let dropPct = 0
  for (const v of pnl) {
    now += v
    balance.push(now)
    top = Math.max(top, now)
    drop = Math.max(drop, top - now)
    if (top > 0) dropPct = Math.max(dropPct, ((top - now) / top) * 100)
  }
  const test = s.lastBacktest
  const auto = !pnl.length && test != null
  return {
    s,
    isProp: s.sessionType === 'prop',
    finished: progress.finished,
    started: s.replayState?.replayCursorEndSec != null || pnl.length > 0,
    percent: progress.percent,
    cursorSec: progress.cursorSec,
    start,
    balance,
    pnl,
    open: account?.positions.length ?? 0,
    net: auto ? test.netPnl : now - start,
    drop,
    dropPct,
    auto,
    count: auto ? test.totalTrades : pnl.length,
    winPct: pnl.length ? (pnl.filter((v) => v > 0).length / pnl.length) * 100 : auto ? test.winRate : null,
  }
}

function matches(r: Run, f: Filter): boolean {
  const status = r.s.propResult?.status
  if (f === 'go') return !r.finished
  if (f === 'end') return r.finished
  if (f === 'prop') return r.isProp
  if (f === 'prop-passed' || f === 'prop-failed') return r.isProp && status === f.slice(5)
  if (f === 'prop-active') return r.isProp && status !== 'passed' && status !== 'failed'
  return true
}

function sorted(runs: Run[], by: Sort): Run[] {
  // The store already lists the last opened first; runs with no result yet go to the end.
  if (by === 'recent') return runs
  if (by === 'name') return [...runs].sort((a, b) => a.s.name.localeCompare(b.s.name, activeLocaleTag()))
  if (by === 'trades') return [...runs].sort((a, b) => b.count - a.count)
  const dir = by === 'best' ? -1 : 1
  return [...runs].sort((a, b) => Number(!a.count) - Number(!b.count) || dir * (a.net - b.net))
}

function geometry(values: number[], box: typeof CHART) {
  const lo = values.reduce((m, v) => Math.min(m, v), Infinity)
  const hi = values.reduce((m, v) => Math.max(m, v), -Infinity)
  const k = (box.h - box.pad * 2) / (hi - lo || 1)
  const y = (i: number) => box.h - box.pad - (values[i] - lo) * k
  const x = (i: number) => box.pad + (i / Math.max(1, values.length - 1)) * (box.w - box.pad * 2)
  return { x, y, path: values.map((_, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(i).toFixed(1)}`).join('') }
}

const CHEVRON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
const DOTS =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>'

function barHtml(percent: number, tone = ''): string {
  return `<div class="ss-bar${tone}" aria-hidden="true"><i style="width:${Math.min(100, Math.max(0, percent)).toFixed(1)}%"></i></div>`
}

export function mountSessionsPage(host: HTMLElement, deps: SessionsPageDeps): SessionsPage {
  let filter = readChoice<Filter>(LS_FILTER, FILTERS, 'all')
  let sort = readChoice<Sort>(LS_SORT, SORTS, 'recent')
  let query = ''
  /** `undefined` until the trader opens or closes a row: then the latest run shows its details. */
  let openId: string | null | undefined
  let menuId: string | null = null
  let runs: Run[] = []
  let toastTimer = 0

  host.innerHTML = `<div class="hb ss" data-ss-body></div><div class="hb ss-toast-host" role="status" data-ss-toast></div>`
  const body = host.querySelector<HTMLElement>('[data-ss-body]')!
  const toast = host.querySelector<HTMLElement>('[data-ss-toast]')!

  /* ── Parts ────────────────────────────────────────────────────────────── */

  function headHtml(): string {
    const limit = deps.getLimit()
    const used = runs.length
    const slots = Number.isFinite(limit)
      ? `<div class="ss-used"><div><span class="hb-mute">${te('sessions.used')}</span><strong>${te('sessions.of', { a: num(used), b: num(limit) })}</strong></div>${barHtml((used / limit) * 100)}</div>`
      : `<span class="hb-mute">${esc(tCount('unit.sessions', used))}</span>`
    return `<header class="ss-head">
      <div><h1 class="ss-title">${te('nav.sessions')}</h1><p class="hb-mute">${te(used ? 'sessions.lead' : 'sessions.leadNew')}</p></div>
      <div class="ss-head__side">${slots}<button type="button" class="hb-btn hb-btn--fill" data-action="backtest" data-ss-key="new">${te('sessions.new')}</button></div>
    </header>`
  }

  function emptyHtml(): string {
    const points = (['1', '2', '3'] as const)
      .map((n) => `<li><strong>${te(`sessions.after${n}`)}</strong><span class="hb-mute">${te(`sessions.after${n}Text`)}</span></li>`)
      .join('')
    return `<section class="hb-card ss-new" aria-labelledby="ss-new-title">
      <div>
        <h2 class="hb-h2" id="ss-new-title">${te('sessions.emptyTitle')}</h2>
        <p>${te('sessions.emptySub')}</p>
        <button type="button" class="hb-btn hb-btn--fill" data-action="backtest">${te('sessions.emptyStart')}</button>
        ${deps.isFreePlan() ? `<span class="hb-mute">${te('sessions.emptyFree', { limit: num(deps.getLimit()) })}</span>` : ''}
      </div>
      <div><h3 class="hb-h3">${te('sessions.after')}</h3><ul>${points}</ul></div>
    </section>`
  }

  function tabsHtml(): string {
    const inProp = filter.startsWith('prop')
    const row = (tabs: typeof TABS, aria: string, cls: string, on: (f: Filter) => boolean) =>
      `<div class="ss-tabs ${cls}" role="group" aria-label="${esc(aria)}">${tabs
        .map(
          ([id, key]) =>
            `<button type="button" data-ss="filter:${id}" data-ss-key="${cls}${id}" aria-pressed="${on(id)}">${te(key)} <span>${num(runs.filter((r) => matches(r, id)).length)}</span></button>`,
        )
        .join('')}</div>`
    const main = row(TABS, t('sessions.show'), '', (id) => id === filter || (id === 'prop' && inProp))
    return inProp ? main + row(PROP_TABS, t('sessions.tab.prop'), 'ss-tabs--sub', (id) => id === filter) : main
  }

  function toolsHtml(): string {
    return `<div class="ss-tools">
      <div class="ss-tabs-wrap" data-ss-tabs>${tabsHtml()}</div>
      <div class="ss-find">
        <input type="search" autocomplete="off" data-ss-search data-ss-key="search" aria-label="${te('sessions.search')}" placeholder="${te('sessions.search')}" value="${esc(query)}">
        <label><span class="hb-mute">${te('sessions.sort')}</span><select data-ss-sort data-ss-key="sort">${SORTS.map((s) => `<option value="${s}"${s === sort ? ' selected' : ''}>${te(SORT_KEYS[s])}</option>`).join('')}</select></label>
      </div>
    </div>`
  }

  function whatLine(r: Run): string {
    const { startSec, endSec } = sessionDateRangeSec(r.s.startDate, r.s.endDate)
    const dates =
      startSec != null && endSec != null && endSec > startSec
        ? new Intl.DateTimeFormat(activeLocaleTag(), DAY).formatRange(startSec * 1000, endSec * 1000)
        : ''
    return [r.isProp ? t('sessions.tab.prop') : '', r.s.assets, dates].filter(Boolean).join(', ')
  }

  function progressHtml(r: Run): string {
    const status = r.s.propResult?.status
    const over = status === 'passed' || status === 'failed'
    const title = r.finished
      ? t('sessions.finished')
      : r.percent == null
        ? t('sessions.tab.go')
        : t('sessions.done', { pct: pct(r.percent) })
    const note = over
      ? t(status === 'passed' ? 'sessions.passed' : 'sessions.failed')
      : r.finished
        ? t('sessions.allBars')
        : r.started && r.cursorSec != null
          ? t('sessions.stopped', { date: day(r.cursorSec * 1000) })
          : t('sessions.notStarted')
    return `<div class="ss-progress"><strong>${esc(title)}</strong>${r.percent == null ? '' : barHtml(r.percent)}<span class="ss-note">${esc(note)}</span></div>`
  }

  function resultHtml(r: Run): string {
    const tone = !r.count || !r.net ? '' : r.net > 0 ? ' hb-t-up' : ' hb-t-down'
    const trades = tCount('unit.trades', r.count)
    let spark = ''
    if (r.pnl.length) {
      const g = geometry(r.balance, SPARK)
      spark = `<svg class="ss-spark" width="${SPARK.w}" height="${SPARK.h}" viewBox="0 0 ${SPARK.w} ${SPARK.h}" aria-hidden="true"><path d="M0 ${g.y(0).toFixed(1)}H${SPARK.w}" class="ss-spark__base"/><path d="${g.path}" class="ss-spark__line"/></svg>`
    }
    return `<div class="ss-result"><div><span class="ss-label">${te('sessions.col.result')}</span>
      <strong class="ss-big${tone}${r.count ? '' : ' hb-mute'}">${esc(r.count ? usd(r.net, true) : t('sessions.noResult'))}</strong>
      <span class="ss-note">${esc(r.auto ? t('sessions.autoCount', { trades }) : trades)}</span></div>${spark}</div>`
  }

  function rowHtml(r: Run, isLead: boolean, isOpen: boolean): string {
    const { id, name } = r.s
    const at = r.s.lastOpenedAt ?? r.s.updatedAt
    const go = t(r.finished ? 'sessions.open' : 'sessions.continue')
    const menu =
      menuId === id
        ? `<div class="ss-menu" id="ss-menu-${esc(id)}">
            <button type="button" data-action="session-edit" data-ss="menu-done">${te('sessions.action.edit')}</button>
            <button type="button" data-action="session-duplicate" data-ss="menu-done">${te('sessions.copy')}</button>
            <button type="button" class="hb-t-down" data-ss="delete">${te('sessions.action.delete')}</button>
          </div>`
        : ''
    return `<li class="ss-row" data-session-id="${esc(id)}">
      <div class="ss-grid">
        <div class="ss-name"><button type="button" data-ss="toggle" data-ss-key="name:${esc(id)}" aria-expanded="${isOpen}">${CHEVRON}<span><strong>${esc(name)}</strong><span class="ss-note">${esc(whatLine(r))}</span></span></button></div>
        ${progressHtml(r)}
        ${resultHtml(r)}
        <div><span class="ss-label">${te('sessions.col.win')}</span><span class="ss-big">${r.winPct == null ? '–' : esc(pct(r.winPct))}</span></div>
        <div class="ss-last" title="${esc(stamp(at))}"><span class="ss-label">${te('sessions.col.last')}</span><span>${esc(ago(at))}</span></div>
        <div class="ss-act">
          <button type="button" class="hb-btn${isLead ? ' hb-btn--fill' : ''}" data-action="resume-session" data-ss-key="go:${esc(id)}" aria-label="${esc(`${go}: ${name}`)}">${esc(go)}</button>
          <button type="button" class="ss-dots" data-ss="menu" data-ss-key="menu:${esc(id)}" aria-label="${te('sessions.more', { name })}" aria-expanded="${menuId === id}">${DOTS}</button>
          ${menu}
        </div>
      </div>
      ${isOpen ? detailsHtml(r) : ''}
    </li>`
  }

  function chartHtml(r: Run): string {
    const n = r.pnl.length
    if (!n) return `<p class="ss-none">${te(r.auto ? 'sessions.autoOnly' : 'sessions.noTrades')}</p>`
    const g = geometry(r.balance, CHART)
    const base = g.y(0).toFixed(1)
    const right = CHART.w - CHART.pad
    const closed = r.open
      ? t('sessions.closedOpen', { n: num(n), open: num(r.open) })
      : t('sessions.closed', { n: num(n) })
    return `<div class="ss-chart__head"><strong>${te('sessions.balance')}</strong><span class="hb-mute" data-ss-read>${esc(readText(r, null))}</span></div>
      <svg class="ss-chart" viewBox="0 0 ${CHART.w} ${CHART.h}" role="img" data-ss-chart aria-label="${te('sessions.chartAria', { n: num(n), a: usd(r.start), b: usd(r.balance[n]) })}">
        <path d="M${CHART.pad} ${base}H${right}" class="ss-chart__base"/>
        <path d="${g.path}L${right} ${base}L${CHART.pad} ${base}Z" class="ss-chart__area"/>
        <path d="${g.path}" class="ss-chart__line"/>
        <path d="M0 6V${CHART.h - 6}" class="ss-chart__hair" data-ss-hair visibility="hidden"/>
        <circle cx="${g.x(n).toFixed(1)}" cy="${g.y(n).toFixed(1)}" r="5" class="ss-chart__dot" data-ss-dot/>
      </svg>
      <div class="ss-chart__foot"><span>${te('sessions.dashed', { money: usd(r.start) })}</span><span>${esc(closed)}</span></div>`
  }

  function readText(r: Run, i: number | null): string {
    if (i == null) return t('sessions.now', { money: usd(r.balance[r.balance.length - 1]) })
    if (i === 0) return t('sessions.start', { money: usd(r.start) })
    return t('sessions.afterTrade', { n: num(i), money: usd(r.balance[i]) })
  }

  function factsHtml(rows: [string, string][]): string {
    return `<dl class="ss-facts">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`
  }

  function challengeHtml(r: Run): string {
    if (!r.isProp) return ''
    const rules = normalizePropRules(r.s.propRules)
    const state = r.s.propResult
    const gain = r.start > 0 ? Math.max(0, (r.net / r.start) * 100) : 0
    // The rule also counts open trades, so a broken limit can be past what closed trades show.
    const broke = state?.status === 'failed' && state.breachReason === 'max_drawdown'
    const loss = broke ? Math.max(r.dropPct, rules.maxDrawdownPct) : r.dropPct
    const line = (key: MessageKey, now: number, max: number, tone = '') =>
      `<div><div class="ss-goal"><span>${te(key)}</span><strong>${te('sessions.of', { a: pct(now, 1), b: pct(max, 1) })}</strong></div>${barHtml((now / max) * 100, tone)}</div>`
    return `<div class="ss-block">
      <div class="ss-goal"><h3 class="hb-h3">${te('sessions.challenge')}</h3><span>${esc(propStatusLabel(state?.status))}</span></div>
      ${line('sessions.goal', r.auto ? 0 : gain, rules.profitTargetPct)}
      ${line('sessions.lossLimit', loss, rules.maxDrawdownPct, ' ss-bar--down')}
      <div class="ss-goal"><span>${te('sessions.dayLimit')}</span><strong>${esc(pct(rules.maxDailyLossPct, 1))}</strong></div>
    </div>`
  }

  function testHtml(r: Run): string {
    const test = r.s.lastBacktest
    if (!test) return ''
    return `<div class="ss-block"><h3 class="hb-h3">${te('sessions.test')}</h3>${factsHtml([
      [t('sessions.strategy'), strategyName(test.strategyId)],
      [t('sessions.col.result'), usd(test.netPnl, true)],
      [t('sessions.trades'), num(test.totalTrades)],
      [t('sessions.col.win'), pct(Number.isFinite(test.winRate) ? test.winRate : 0, 1)],
      [t('sessions.ran'), stamp(test.ranAt)],
    ])}</div>`
  }

  function detailsHtml(r: Run): string {
    const n = r.pnl.length
    const facts: [string, string][] = [
      [t('sessions.f.start'), usd(r.start)],
      [t('sessions.f.now'), usd(r.balance[n])],
    ]
    if (n) {
      facts.push(
        [t('sessions.f.average'), usd(r.net / n, true)],
        [t('sessions.f.drop'), usd(r.drop)],
        [t('sessions.f.best'), usd(r.pnl.reduce((m, v) => Math.max(m, v), -Infinity), true)],
        [t('sessions.f.worst'), usd(r.pnl.reduce((m, v) => Math.min(m, v), Infinity), true)],
      )
    }
    facts.push([t('sessions.f.created'), day(r.s.createdAt)])
    const strategy = r.s.strategyId || r.s.lastStrategyId
    if (strategy && !r.s.lastBacktest) facts.push([t('sessions.strategy'), strategyName(strategy)])
    return `<div class="ss-more"><div class="ss-more__chart">${chartHtml(r)}</div><div class="ss-more__side">
      ${factsHtml(facts)}${challengeHtml(r)}${testHtml(r)}
      ${n && n < MIN_TRADES_TO_JUDGE ? `<p class="ss-tip">${te('sessions.few', { n: num(n), min: num(MIN_TRADES_TO_JUDGE) })}</p>` : ''}
      ${n ? `<div class="ss-links"><button type="button" class="hb-link" data-ss="trades">${te('sessions.seeTrades')}</button><button type="button" class="hb-link" data-ss="analytics">${te('sessions.full')}</button></div>` : ''}
    </div></div>`
  }

  function shownId(): string | null {
    if (openId !== undefined) return openId
    return (runs.find((r) => !r.finished) ?? runs[0])?.s.id ?? null
  }

  function listHtml(): string {
    const q = query.trim().toLocaleLowerCase()
    const found = runs.filter(
      (r) => matches(r, filter) && (!q || `${r.s.name} ${r.s.assets} ${primarySessionSymbol(r.s.assets)}`.toLocaleLowerCase().includes(q)),
    )
    const lead = runs.find((r) => !r.finished)
    const open = shownId()
    const cols = (['session', 'replay', 'result', 'win', 'last'] as const)
      .map((k) => `<span class="ss-col-${k}">${te(`sessions.col.${k}`)}</span>`)
      .join('')
    return `<div class="ss-grid ss-cols" aria-hidden="true">${cols}<span></span></div>${
      found.length
        ? `<ul aria-label="${te('sessions.list')}">${sorted(found, sort)
            .map((r) => rowHtml(r, r === lead, r.s.id === open))
            .join('')}</ul>`
        : `<p class="ss-nomatch">${te('sessions.none')} <button type="button" class="hb-link" data-ss="clear">${te('sessions.showAll')}</button></p>`
    }`
  }

  /* ── Drawing ──────────────────────────────────────────────────────────── */

  /** Redraws and puts the keyboard back on the control it was on. */
  function keepFocus(draw: () => void) {
    const from = document.activeElement
    const key = from && body.contains(from) ? from.getAttribute('data-ss-key') : null
    const caret = from instanceof HTMLInputElement ? from.selectionStart : null
    draw()
    if (key == null) return
    const to = body.querySelector<HTMLElement>(`[data-ss-key="${CSS.escape(key)}"]`)
    if (!to || to === document.activeElement) return
    to.focus({ preventScroll: true })
    if (to instanceof HTMLInputElement && caret != null) to.setSelectionRange(caret, caret)
  }

  function renderList() {
    keepFocus(() => {
      const tabs = body.querySelector('[data-ss-tabs]')
      const list = body.querySelector('[data-ss-list]')
      if (tabs) tabs.innerHTML = tabsHtml()
      if (list) list.innerHTML = listHtml()
    })
  }

  function render() {
    runs = deps.getSessions().map(readRun)
    keepFocus(() => {
      body.innerHTML = `${headHtml()}${runs.length ? `${toolsHtml()}<section class="ss-list" data-ss-list>${listHtml()}</section>` : emptyHtml()}`
    })
  }

  function setFilter(next: Filter) {
    filter = next
    saveChoice(LS_FILTER, next)
    menuId = null
    renderList()
  }

  function closeMenu(focusButton = false) {
    if (menuId == null) return
    const key = `menu:${menuId}`
    menuId = null
    renderList()
    if (focusButton) body.querySelector<HTMLElement>(`[data-ss-key="${CSS.escape(key)}"]`)?.focus()
  }

  function hideToast() {
    window.clearTimeout(toastTimer)
    toast.innerHTML = ''
  }

  function showDeleted(run: Run) {
    window.clearTimeout(toastTimer)
    toast.innerHTML = `<div class="ss-toast"><span>${te('sessions.deleted', { name: run.s.name, days: num(deps.restoreDays) })}</span><button type="button" data-ss-undo="${esc(run.s.id)}">${te('sessions.undo')}</button><button type="button" data-ss-hide aria-label="${te('common.close')}">×</button></div>`
    const wait = () => {
      // Never take the button away while someone is on it.
      if (toast.matches(':hover') || toast.contains(document.activeElement)) toastTimer = window.setTimeout(wait, 2_000)
      else hideToast()
    }
    toastTimer = window.setTimeout(wait, TOAST_MS)
  }

  /* ── Events ───────────────────────────────────────────────────────────── */

  body.addEventListener('click', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-ss]')
    if (!el) return
    const [what, value] = (el.dataset.ss ?? '').split(':')
    const id = el.closest<HTMLElement>('[data-session-id]')?.dataset.sessionId ?? ''
    if (what === 'filter') setFilter(value as Filter)
    else if (what === 'clear') {
      query = ''
      const input = body.querySelector<HTMLInputElement>('[data-ss-search]')
      if (input) input.value = ''
      setFilter('all')
      input?.focus()
    } else if (what === 'toggle') {
      openId = shownId() === id ? null : id
      menuId = null
      renderList()
    } else if (what === 'menu') {
      menuId = menuId === id ? null : id
      renderList()
      if (menuId) body.querySelector<HTMLElement>('.ss-menu button')?.focus()
    } else if (what === 'menu-done') {
      // The dashboard's own click handler still needs this button in the page.
      window.setTimeout(() => closeMenu())
    } else if (what === 'delete') {
      const run = runs.find((r) => r.s.id === id)
      menuId = null
      if (openId === id) openId = undefined
      deps.remove(id)
      if (run) showDeleted(run)
      toast.querySelector<HTMLElement>('[data-ss-undo]')?.focus()
    } else if (what === 'trades') deps.openTrades(id)
    else if (what === 'analytics') deps.openAnalytics(id)
  })

  toast.addEventListener('click', (e) => {
    const undo = (e.target as Element).closest<HTMLElement>('[data-ss-undo]')?.dataset.ssUndo
    if (undo) deps.restore(undo)
    if (undo || (e.target as Element).closest('[data-ss-hide]')) {
      hideToast()
      const key = undo ? `name:${undo}` : 'new'
      body.querySelector<HTMLElement>(`[data-ss-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true })
    }
  })

  body.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement
    if (!input.matches('[data-ss-search]')) return
    query = input.value
    menuId = null
    renderList()
  })

  body.addEventListener('change', (e) => {
    const select = e.target as HTMLSelectElement
    if (!select.matches('[data-ss-sort]')) return
    sort = select.value as Sort
    saveChoice(LS_SORT, sort)
    renderList()
  })

  body.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuId != null) {
      e.stopPropagation()
      closeMenu(true)
    }
  })

  document.addEventListener('pointerdown', (e) => {
    if (menuId != null && !(e.target as Element).closest?.('.ss-act')) closeMenu()
  })

  function readChart(svg: Element, clientX: number | null) {
    const id = svg.closest<HTMLElement>('[data-session-id]')?.dataset.sessionId
    const run = runs.find((r) => r.s.id === id)
    if (!run) return
    const n = run.pnl.length
    const g = geometry(run.balance, CHART)
    let i = n
    if (clientX != null) {
      const box = svg.getBoundingClientRect()
      const x = ((clientX - box.left) / box.width) * CHART.w
      i = Math.max(0, Math.min(n, Math.round(((x - CHART.pad) / (CHART.w - CHART.pad * 2)) * n)))
    }
    const hair = svg.querySelector('[data-ss-hair]')
    hair?.setAttribute('d', `M${g.x(i).toFixed(1)} 6V${CHART.h - 6}`)
    hair?.setAttribute('visibility', clientX == null ? 'hidden' : 'visible')
    const dot = svg.querySelector('[data-ss-dot]')
    dot?.setAttribute('cx', g.x(i).toFixed(1))
    dot?.setAttribute('cy', g.y(i).toFixed(1))
    const read = svg.parentElement?.querySelector('[data-ss-read]')
    if (read) read.textContent = readText(run, clientX == null ? null : i)
  }

  const onPoint = (e: PointerEvent) => {
    const svg = (e.target as Element).closest('[data-ss-chart]')
    if (svg) readChart(svg, e.clientX)
  }
  body.addEventListener('pointermove', onPoint)
  body.addEventListener('pointerdown', onPoint)
  body.addEventListener('pointerout', (e) => {
    const svg = (e.target as Element).closest('[data-ss-chart]')
    if (svg && !svg.contains(e.relatedTarget as Node | null)) readChart(svg, null)
  })

  return { sync: render }
}
