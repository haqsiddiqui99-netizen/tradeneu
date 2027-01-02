import './sessionsPage.css'
import './tradesPage.css'
import type { StoredSession } from '../data/sessionStore'
import { normalizeJournalScreenshots, type ClosedReplayTrade } from '../replay/replayPositions'
import { activeLocaleTag, t, tCount, te, type MessageKey } from '../i18n'
import { monthShortLabel } from './dashboardPerfStats'
import { esc, linePath, num, pct, price, usd, when } from './homeFormat'
import { collectHomeTrades, summarizeTrades, type HomeSummary, type HomeTrade } from './homeStats'
import { downloadTradesCsv } from './tradesCsv'
import { mountUndoToast } from './undoToast'

/**
 * The Trades page: every closed trade, as a short list or as a full table to
 * compare trades in, with the columns the trader picks. Clicking a trade shows
 * what was risked, where it got in and out, and the trader's own review.
 *
 * Shares the filter buttons, search, chart and message styles of the Sessions
 * page (`.ss-*`); its own parts are `.tp-*`.
 */

const LIST_PAGE = 10
const TABLE_PAGE = 25
const NOTE_MAX = 400
const CHART = { w: 640, h: 170, pad: 10 }

const TABS = ['all', 'won', 'lost', 'even'] as const
type Tab = (typeof TABS)[number]
export const EXIT_KEYS: Record<ClosedReplayTrade['exitReason'], MessageKey> = {
  stop_loss: 'trades.col.stopLoss',
  take_profit: 'trades.col.takeProfit',
  manual: 'trades.by.hand',
}
const ORDER_KEYS = {
  market: 'trades.entryKind.market',
  limit: 'trades.entryKind.limit',
  stop: 'trades.entryKind.stop',
} as const satisfies Record<string, MessageKey>

export type TradesPageDeps = {
  getSessions: () => StoredSession[]
  openJournal: (key: string) => void
  /** Saves a session's closed trades after a delete or an undo. */
  saveTrades: (sessionId: string, trades: ClosedReplayTrade[]) => void
}

export type TradesPage = {
  sync: () => void
  /** Clears every filter and shows the trades of one session. */
  showSession: (id: string) => void
  /** Trade keys as listed now, for the journal's previous and next buttons. */
  keys: () => string[]
}

export type TradeRow = HomeTrade & { raw: ClosedReplayTrade; stars: number; note: string }

type ColumnId =
  | 'name' | 'num' | 'session' | 'opened' | 'closed' | 'held' | 'taken' | 'order' | 'lots' | 'entry' | 'stop'
  | 'exit' | 'best' | 'result' | 'r' | 'fee' | 'by' | 'stars'

/** The column the trades are sorted by, and whether the highest or latest comes first. */
type Order = { id: ColumnId; down: boolean }

/** One column of the full table. */
type Column = {
  id: ColumnId
  label: MessageKey
  text: (r: TradeRow) => string
  /** What the column sorts by; empty values always go last. */
  by: (r: TradeRow) => number | string | null
  number?: boolean
  /** Hidden until the trader turns it on. */
  extra?: boolean
}

type Group = {
  id: string
  part: 'trade' | 'time' | 'journal'
  label: MessageKey
  values: (r: TradeRow) => string[]
  name: (value: string) => string
  /** Order of the choices; alphabetical when missing. */
  order?: (a: string, b: string) => number
  /** Hides the trades that match instead of keeping them. */
  not?: boolean
}

const asIs = (v: string) => v
const yesNo = (v: string) => t(v === 'yes' ? 'common.yes' : 'common.no')
const yesFirst = (a: string, b: string) => b.localeCompare(a)
const upward = (a: string, b: string) => Number(a) - Number(b)
const downward = (a: string, b: string) => Number(b) - Number(a)
const at = (r: TradeRow) => new Date(r.entrySec * 1000)
const hasPicture = (r: TradeRow, chart: boolean) =>
  normalizeJournalScreenshots(r.raw.journal?.screenshots).some((s) => (s.source === 'chart') === chart) ? 'yes' : 'no'

const GROUPS: Group[] = [
  { id: 'market', part: 'trade', label: 'trades.f.market', values: (r) => [r.symbol], name: asIs },
  { id: 'side', part: 'trade', label: 'trades.f.side', values: (r) => [r.direction], name: sideName },
  {
    id: 'by',
    part: 'trade',
    label: 'trades.f.by',
    values: (r) => [r.raw.exitReason],
    name: (v) => t(EXIT_KEYS[v as ClosedReplayTrade['exitReason']] ?? 'trades.by.hand'),
  },
  { id: 'order', part: 'trade', label: 'trades.f.order', values: (r) => [r.raw.entryKind ?? 'market'], name: orderName },
  { id: 'hour', part: 'time', label: 'trades.filter.hourOfDay', values: (r) => [String(at(r).getHours())], name: (v) => `${v.padStart(2, '0')}:00`, order: upward },
  { id: 'month', part: 'time', label: 'trades.filter.month', values: (r) => [String(at(r).getMonth())], name: (v) => monthShortLabel(2024, Number(v)), order: upward },
  { id: 'year', part: 'time', label: 'trades.filter.year', values: (r) => [String(at(r).getFullYear())], name: asIs, order: downward },
  { id: 'odd', part: 'time', label: 'trades.tab.odd', values: (r) => [isOdd(r) ? 'yes' : 'no'], name: yesNo, order: yesFirst },
  { id: 'todo', part: 'journal', label: 'trades.tab.todo', values: (r) => [r.reviewed ? 'no' : 'yes'], name: yesNo, order: yesFirst },
  { id: 'tag', part: 'journal', label: 'trades.f.tag', values: (r) => r.raw.journal?.tags ?? [], name: asIs },
  { id: 'tagNot', part: 'journal', label: 'trades.f.tagNot', values: (r) => r.raw.journal?.tags ?? [], name: asIs, not: true },
  { id: 'stars', part: 'journal', label: 'trades.f.stars', values: (r) => (r.stars ? [String(r.stars)] : []), name: (v) => tCount('unit.stars', Number(v)), order: downward },
  { id: 'emotion', part: 'journal', label: 'trades.filter.emotions', values: (r) => r.raw.journal?.emotions ?? [], name: asIs },
  { id: 'well', part: 'journal', label: 'trades.f.well', values: (r) => r.raw.journal?.reflectionWentWell ?? [], name: asIs },
  { id: 'improve', part: 'journal', label: 'trades.f.improve', values: (r) => r.raw.journal?.reflectionToImprove ?? [], name: asIs },
  { id: 'chart', part: 'journal', label: 'trades.f.chart', values: (r) => [hasPicture(r, true)], name: yesNo, order: yesFirst },
  { id: 'image', part: 'journal', label: 'trades.f.image', values: (r) => [hasPicture(r, false)], name: yesNo, order: yesFirst },
]

const NONE = '–'
const exitName = (r: TradeRow) => t(EXIT_KEYS[r.raw.exitReason] ?? 'trades.by.hand')
const orderOf = (r: TradeRow) => orderName(r.raw.entryKind ?? 'market')
const priceOr = (p: number | null | undefined) => (p == null ? NONE : price(p))
const COLUMNS: Column[] = [
  { id: 'num', label: 'trades.col.num', text: (r) => num(r.raw.tradeNum), by: (r) => r.raw.tradeNum, number: true, extra: true },
  { id: 'result', label: 'sessions.col.result', text: (r) => usd(r.pnl, true), by: (r) => r.pnl, number: true },
  { id: 'r', label: 'trades.fact.r', text: (r) => (r.risk ? rText(r.pnl / r.risk) : NONE), by: (r) => (r.risk ? r.pnl / r.risk : null), number: true },
  { id: 'session', label: 'trades.col.session', text: (r) => r.sessionName, by: (r) => r.sessionName, extra: true },
  { id: 'opened', label: 'trades.col.opened', text: (r) => when(r.entrySec), by: (r) => r.entrySec },
  { id: 'closed', label: 'trades.fact.closed', text: (r) => when(r.exitSec), by: (r) => r.exitSec },
  {
    id: 'held',
    label: 'trades.fact.openFor',
    text: (r) => (isOdd(r) ? NONE : lasted(r.exitSec - r.entrySec)),
    by: (r) => (isOdd(r) ? null : r.exitSec - r.entrySec),
    extra: true,
  },
  {
    id: 'taken',
    label: 'trades.fact.taken',
    text: (r) => (r.raw.entryRealTime ? when(r.raw.entryRealTime / 1000) : NONE),
    by: (r) => r.raw.entryRealTime ?? null,
    extra: true,
  },
  { id: 'order', label: 'trades.f.order', text: orderOf, by: orderOf },
  { id: 'lots', label: 'trades.col.lots', text: (r) => lotsNumber(r.raw.qty), by: (r) => r.raw.qty, number: true },
  { id: 'entry', label: 'trades.fact.in', text: (r) => price(r.raw.entryPrice), by: (r) => r.raw.entryPrice, number: true },
  { id: 'stop', label: 'trades.col.stopLoss', text: (r) => priceOr(r.raw.initialStopLoss), by: (r) => r.raw.initialStopLoss ?? null, number: true },
  { id: 'exit', label: 'trades.fact.out', text: (r) => price(r.raw.exitPrice), by: (r) => r.raw.exitPrice, number: true },
  { id: 'best', label: 'trades.best', text: (r) => priceOr(bestPrice(r)), by: bestPrice, number: true },
  { id: 'by', label: 'trades.f.by', text: exitName, by: exitName },
  { id: 'fee', label: 'trades.col.fee', text: (r) => (r.raw.commission == null ? NONE : usd(r.raw.commission)), by: (r) => r.raw.commission ?? null, number: true, extra: true },
  { id: 'stars', label: 'trades.f.stars', text: (r) => (r.stars ? starsText(r.stars) : NONE), by: (r) => r.stars || null, extra: true },
]
const USUAL = COLUMNS.filter((c) => !c.extra).map((c) => c.id)
/** The trade's own column: always there, so it is not one of the column choices. */
const NAME: Column = { id: 'name', label: 'trades.col.trade', text: (r) => r.symbol, by: (r) => r.symbol }
const columnOf = (id: ColumnId) => (id === 'name' ? NAME : COLUMNS.find((c) => c.id === id)!)
/** Besides the numbers, these start with the highest or latest when clicked. */
const HIGH_FIRST: ColumnId[] = ['opened', 'closed', 'held', 'taken', 'stars']
/** Choices of the sort list, which phones show because they have no column headings. */
const SORTS: { value: string; label: MessageKey; order: Order }[] = [
  { value: 'new', label: 'trades.sort.new', order: { id: 'opened', down: true } },
  { value: 'old', label: 'trades.sort.old', order: { id: 'opened', down: false } },
  { value: 'best', label: 'sessions.sort.best', order: { id: 'result', down: true } },
  { value: 'worst', label: 'sessions.sort.worst', order: { id: 'result', down: false } },
]

const LOOK_KEY = 'suplexity-trades-view'

function readLook(): { table: boolean; columns: Set<ColumnId> } {
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as { view?: string; columns?: unknown }
    const ids = saved.columns
    const columns = Array.isArray(ids) ? COLUMNS.filter((c) => ids.includes(c.id)).map((c) => c.id) : USUAL
    return { table: saved.view === 'table', columns: new Set(columns) }
  } catch {
    return { table: false, columns: new Set(USUAL) }
  }
}

/** Closed before it opened: the replay used to go back with the trade still open. */
function isOdd(r: TradeRow): boolean {
  return r.exitSec < r.entrySec
}

/** The furthest the price went the trader's way, never worse than where they got in or out. */
function bestPrice(r: TradeRow): number | null {
  const x = r.raw
  const dir = r.direction === 'long' ? 1 : -1
  const gain = (p: number) => (p - x.entryPrice) * dir
  const best = x.maxTakeProfit != null && gain(x.maxTakeProfit) > gain(x.exitPrice) ? x.maxTakeProfit : x.exitPrice
  if (gain(best) > 0) return best
  return x.maxTakeProfit != null ? x.entryPrice : null
}

const PARTS = ['trade', 'time', 'journal'] as const

export function sideName(direction: string): string {
  return t(direction === 'long' ? 'trades.side.buy' : 'trades.side.sell')
}

function orderName(kind: string): string {
  return t(ORDER_KEYS[kind as keyof typeof ORDER_KEYS] ?? 'trades.entryKind.market')
}

export function rText(r: number, digits = 1): string {
  const text = num(Math.abs(r), digits)
  return `${r < 0 ? '−\u2060' : r > 0 ? '+' : ''}${text}R`
}

function lotsNumber(qty: number): string {
  return new Intl.NumberFormat(activeLocaleTag(), qty >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 }).format(qty)
}

function lotsText(qty: number): string {
  return t('trades.lots', { n: lotsNumber(qty) })
}

/** "11 min", "3 hr 10 min", "2 days 4 hr". */
export function lasted(sec: number): string {
  const unit = (v: number, u: 'day' | 'hour' | 'minute') =>
    new Intl.NumberFormat(activeLocaleTag(), { style: 'unit', unit: u, unitDisplay: 'short' }).format(v)
  const min = Math.max(0, Math.round(sec / 60))
  const h = Math.floor(min / 60)
  const parts: [number, 'day' | 'hour' | 'minute'][] =
    h >= 24 ? [[Math.floor(h / 24), 'day'], [h % 24, 'hour']] : [[h, 'hour'], [min % 60, 'minute']]
  const shown = parts.filter(([v]) => v > 0)
  return shown.length ? shown.map(([v, u]) => unit(v, u)).join(' ') : unit(0, 'minute')
}

function starsText(n: number): string {
  return '★'.repeat(n) + '☆'.repeat(5 - n)
}

export function readRows(sessions: StoredSession[]): TradeRow[] {
  const raw = new Map<string, ClosedReplayTrade>()
  for (const s of sessions) for (const x of s.replayState?.account.closedTrades ?? []) raw.set(`${s.id}:${x.tradeNum}`, x)
  return collectHomeTrades(sessions)
    .map((x) => {
      const trade = raw.get(x.key)!
      const j = trade.journal
      return {
        ...x,
        raw: trade,
        stars: Math.min(5, Math.max(0, parseInt(j?.rating ?? '', 10) || 0)),
        note: j?.summary?.trim() || j?.notes?.trim() || '',
      }
    })
    .sort((a, b) => a.exitSec - b.exitSec)
}

function inTab(r: TradeRow, tab: Tab): boolean {
  if (tab === 'won') return r.pnl > 0
  if (tab === 'lost') return r.pnl < 0
  if (tab === 'even') return r.pnl === 0
  return true
}

const CHEVRON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'

export function mountTradesPage(host: HTMLElement, deps: TradesPageDeps): TradesPage {
  let rows: TradeRow[] = []
  let tab: Tab = 'all'
  let order: Order = { id: 'opened', down: true }
  let sessionId = ''
  let query = ''
  let words = ''
  let from = ''
  let to = ''
  const picks = new Map<string, Set<string>>()
  let moreOpen = false
  let page = 0
  const openKeys = new Set<string>()
  const look = readLook()
  const perPage = () => (look.table ? TABLE_PAGE : LIST_PAGE)
  const selected = new Set<string>()

  /** Trades left by every filter but the tabs, then by the tabs too (oldest first), then as listed. */
  let base: TradeRow[] = []
  let kept: TradeRow[] = []
  let listed: TradeRow[] = []
  let sum: HomeSummary = summarizeTrades([])

  host.innerHTML = `<div class="hb ss tp" data-tp-body></div><div class="hb ss-toast-host" role="status" data-tp-toast></div>`
  const body = host.querySelector<HTMLElement>('[data-tp-body]')!
  const part = (name: string) => body.querySelector<HTMLElement>(`[data-tp-${name}]`)
  const byKey = (key: string) => body.querySelector<HTMLElement>(`[data-tp-key="${CSS.escape(key)}"]`)
  const toast = mountUndoToast(host.querySelector<HTMLElement>('[data-tp-toast]')!, () => {
    byKey('tab:all')?.focus({ preventScroll: true })
  })

  /* ── Filtering ────────────────────────────────────────────────────────── */

  function extraCount(): number {
    let n = [words.trim(), from, to].filter(Boolean).length
    for (const set of picks.values()) if (set.size) n += 1
    return n
  }

  function compute() {
    if (sessionId && !rows.some((r) => r.sessionId === sessionId)) sessionId = ''
    const q = query.trim().toLocaleLowerCase()
    const w = words.trim().toLocaleLowerCase()
    const first = from ? new Date(`${from}T00:00:00`).getTime() / 1000 : -Infinity
    const last = to ? new Date(`${to}T23:59:59`).getTime() / 1000 : Infinity
    const groups = GROUPS.filter((g) => picks.get(g.id)?.size)
    base = rows.filter((r) => {
      if (sessionId && r.sessionId !== sessionId) return false
      if (q && !`${r.symbol} ${r.sessionName}`.toLocaleLowerCase().includes(q)) return false
      if (w && !`${r.raw.journal?.summary ?? ''} ${r.raw.journal?.notes ?? ''}`.toLocaleLowerCase().includes(w)) return false
      if (r.entrySec < first || r.entrySec > last) return false
      return groups.every((g) => g.values(r).some((v) => picks.get(g.id)!.has(v)) !== Boolean(g.not))
    })
    if (tab === 'even' && !rows.some((r) => inTab(r, tab))) tab = 'all'
    kept = base.filter((r) => inTab(r, tab))
    sum = summarizeTrades(kept)
    listed = inOrder(kept)
    page = Math.min(page, Math.max(0, Math.ceil(listed.length / perPage()) - 1))
  }

  function inOrder(list: TradeRow[]): TradeRow[] {
    const { by } = columnOf(order.id)
    // Trades with the same value keep the newest on top when the order runs downwards.
    return (order.down ? [...list].reverse() : [...list]).sort((a, b) => {
      const x = by(a)
      const y = by(b)
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      const up = typeof x === 'string' ? x.localeCompare(String(y), activeLocaleTag()) : x - Number(y)
      return order.down ? -up : up
    })
  }

  function saveLook() {
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify({ view: look.table ? 'table' : 'list', columns: [...look.columns] }))
    } catch {
      // Storage is full or blocked: the choice still holds until the page is closed.
    }
  }

  function clearAll() {
    tab = 'all'
    sessionId = query = words = from = to = ''
    picks.clear()
    page = 0
    openKeys.clear()
    selected.clear()
  }

  /* ── Parts ────────────────────────────────────────────────────────────── */

  function emptyHtml(): string {
    const latest = deps.getSessions()[0]
    const button = latest
      ? `<span data-session-id="${esc(latest.id)}"><button type="button" class="hb-btn hb-btn--fill" data-action="resume-session">${esc(`${t('sessions.continue')}: ${latest.name}`)}</button></span>`
      : `<button type="button" class="hb-btn hb-btn--fill" data-action="backtest">${te('sessions.emptyStart')}</button>`
    const points = (['1', '2', '3'] as const)
      .map((n) => `<li><strong>${te(`trades.after${n}`)}</strong><span class="hb-mute">${te(`trades.after${n}Text`)}</span></li>`)
      .join('')
    return `<section class="hb-card ss-new" aria-labelledby="tp-new-title">
      <div><h2 class="hb-h2" id="tp-new-title">${te('trades.emptyTitle')}</h2><p>${te('trades.emptySub')}</p>${button}</div>
      <div><h3 class="hb-h3">${te('trades.after')}</h3><ul>${points}</ul></div>
    </section>`
  }

  function sumHtml(): string {
    const n = sum.count
    const r = sum.averageR
    const cents = r == null ? 0 : Math.abs(r)
    const tone = sum.net > 0 ? ' hb-t-up' : sum.net < 0 ? ' hb-t-down' : ''
    const item = (label: string, value: string, note: string, cls = '') =>
      `<div><span class="hb-mute">${esc(label)}</span><strong class="tp-num${cls}">${esc(value)}</strong><span class="ss-note">${esc(note)}</span></div>`
    const nums = [
      item(t('trades.sum.total'), n ? usd(sum.net, true) : '–', tCount('unit.trades', n), tone),
      item(t('sessions.col.win'), n ? pct(sum.winPct) : '–', t('trades.sum.wonLost', { w: num(sum.wins), l: num(sum.losses) })),
      item(t('sessions.f.average'), n ? usd(sum.average, true) : '–', t('trades.sum.avgText')),
      item(
        t('trades.sum.risk', { money: '$1' }),
        r == null ? '–' : t(r < 0 ? 'trades.sum.lose' : 'trades.sum.make', { money: usd(cents) }),
        r == null ? (n ? t('trades.sum.noRisk') : '') : t('trades.sum.r', { r: rText(r, 2) }),
      ),
    ].join('')
    const values = sum.curve.map((c) => c.total)
    const g = linePath(values, CHART)
    const zero = g.y(0).toFixed(1)
    const right = CHART.w - CHART.pad
    return `<div class="tp-nums">${nums}</div>
      <div class="tp-curve">
        <div class="ss-chart__head"><strong>${te('trades.chart')}</strong><span class="hb-mute" data-tp-read>${esc(t('sessions.now', { money: usd(sum.net, true) }))}</span></div>
        <svg class="ss-chart" viewBox="0 0 ${CHART.w} ${CHART.h}" role="img" data-tp-chart aria-label="${te('trades.chartAria', { n: num(n), money: usd(sum.net, true) })}">
          <path d="M${CHART.pad} ${zero}H${right}" class="ss-chart__base"/>
          ${n ? `<path d="${g.path}L${right} ${zero}L${CHART.pad} ${zero}Z" class="ss-chart__area"/><path d="${g.path}" class="ss-chart__line"/>` : ''}
          <path d="M0 6V${CHART.h - 6}" class="ss-chart__hair" data-tp-hair visibility="hidden"/>
          <circle cx="${g.x(n).toFixed(1)}" cy="${g.y(n).toFixed(1)}" r="5" class="ss-chart__dot" data-tp-dot/>
        </svg>
        <span class="ss-note">${te('trades.zero', { money: '$0' })}</span>
      </div>`
  }

  function tabsHtml(): string {
    const label: Record<Tab, string> = {
      all: t('sessions.tab.all'),
      won: t('trades.tab.won'),
      lost: t('trades.tab.lost'),
      even: t('trades.tab.even', { money: '$0' }),
    }
    return TABS.filter((id) => id !== 'even' || rows.some((r) => inTab(r, id)))
      .map(
        (id) =>
          `<button type="button" data-tp="tab:${id}" data-tp-key="tab:${id}" aria-pressed="${id === tab}">${esc(label[id])} <span>${num(base.filter((r) => inTab(r, id)).length)}</span></button>`,
      )
      .join('')
  }

  function moreLabel(): string {
    const n = extraCount()
    return n ? t('trades.moreN', { n: num(n) }) : t('trades.more')
  }

  function option(value: string, label: string, on: boolean): string {
    return `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}</option>`
  }

  function toolsHtml(): string {
    const names = new Map(rows.map((r) => [r.sessionId, r.sessionName]))
    return `<div class="ss-tools">
      <div class="ss-tabs" role="group" aria-label="${te('sessions.show')}" data-tp-tabs></div>
      <div class="tp-right"><div class="ss-find">
        <input type="search" autocomplete="off" data-tp-field="query" data-tp-key="query" aria-label="${te('trades.find')}" placeholder="${te('trades.find')}" value="${esc(query)}">
        <select data-tp-field="session" data-tp-key="session" aria-label="${te('trades.allSessions')}">${option('', t('trades.allSessions'), !sessionId)}${[...names].map(([id, name]) => option(id, name, id === sessionId)).join('')}</select>
        <select class="tp-sort" data-tp-field="sort" data-tp-key="sort" aria-label="${te('sessions.sort')}"></select>
        <button type="button" class="hb-btn" data-tp="more" data-tp-key="more" aria-expanded="${moreOpen}">${esc(moreLabel())}</button>
      </div><div class="tp-look" data-tp-look>${viewHtml()}</div></div>
    </div>`
  }

  function sortHtml(): string {
    const now = SORTS.find((s) => s.order.id === order.id && s.order.down === order.down)
    return (
      SORTS.map((s) => option(s.value, t(s.label), s === now)).join('') +
      (now ? '' : option('column', t('trades.sort.column', { name: t(columnOf(order.id).label) }), true))
    )
  }

  /** The switch between the two views, and the column choices of the full table. */
  function viewHtml(): string {
    const view = (id: 'list' | 'table') =>
      `<button type="button" data-tp="view:${id}" data-tp-key="view:${id}" aria-pressed="${look.table === (id === 'table')}">${te(`trades.view.${id}`)}</button>`
    const choices = COLUMNS.map(
      (c) => `<label><input type="checkbox" data-tp-column="${c.id}"${look.columns.has(c.id) ? ' checked' : ''}><span>${te(c.label)}</span></label>`,
    ).join('')
    return `<div class="ss-tabs tp-views" role="group" aria-label="${te('trades.view')}">${view('list')}${view('table')}</div>${
      look.table
        ? `<details class="tp-multi tp-columns"><summary><span>${te('trades.columns')}</span></summary>
        <div class="tp-choices" role="group" aria-label="${te('trades.columns')}">${choices}<button type="button" class="hb-link" data-tp="usual">${te('trades.columnsUsual')}</button></div></details>`
        : ''
    }`
  }

  function choiceText(g: Group): string {
    const chosen = [...(picks.get(g.id) ?? [])]
    if (!chosen.length) return t('trades.any')
    return chosen.length === 1 ? g.name(chosen[0]!) : t('trades.chosen', { n: num(chosen.length) })
  }

  function groupHtml(g: Group): string {
    const chosen = picks.get(g.id)
    const values = [...new Set([...rows.flatMap(g.values), ...(chosen ?? [])])]
    if (!values.length) return ''
    values.sort(g.order ?? ((a, b) => g.name(a).localeCompare(g.name(b), activeLocaleTag())))
    return `<div class="tp-field"><span id="tp-l-${g.id}">${te(g.label)}</span>
      <details class="tp-multi" data-tp-group="${g.id}"><summary aria-labelledby="tp-l-${g.id} tp-v-${g.id}"><span id="tp-v-${g.id}">${esc(choiceText(g))}</span></summary>
        <div class="tp-choices" role="group" aria-labelledby="tp-l-${g.id}">${values
          .map((v) => `<label><input type="checkbox" value="${esc(v)}"${chosen?.has(v) ? ' checked' : ''}><span>${esc(g.name(v))}</span></label>`)
          .join('')}</div></details></div>`
  }

  function moreHtml(): string {
    if (!moreOpen) return ''
    const anyOdd = rows.some(isOdd) || Boolean(picks.get('odd')?.size)
    const input = (id: 'from' | 'to' | 'words', label: MessageKey, type: string, value: string) =>
      `<label class="tp-field"><span>${te(label)}</span><input type="${type}" data-tp-field="${id}" value="${esc(value)}"></label>`
    const own = {
      trade: '',
      time: input('from', 'trades.filter.from', 'date', from) + input('to', 'trades.filter.to', 'date', to),
      journal: input('words', 'trades.f.words', 'search', words),
    }
    return PARTS.map(
      (p) =>
        `<fieldset><legend class="hb-h3">${te(`trades.part.${p}`)}</legend><div class="tp-fields">${own[p]}${GROUPS.filter((g) => g.part === p && (g.id !== 'odd' || anyOdd))
          .map(groupHtml)
          .join('')}</div></fieldset>`,
    ).join('')
  }

  function infoHtml(): string {
    if (tab === 'all' && !sessionId && !query.trim() && !extraCount()) return ''
    return `<span class="hb-mute">${te('trades.showing', { n: num(kept.length), total: num(rows.length) })}</span> <button type="button" class="hb-link" data-tp="clear">${te('trades.clearFilters')}</button>`
  }

  function titleOf(r: TradeRow): string {
    return `${sideName(r.direction)} ${r.symbol}, ${when(r.entrySec)}`
  }

  function pickHtml(r: TradeRow): string {
    return `<label class="tp-check"><input type="checkbox" data-tp-pick data-tp-key="pick:${esc(r.key)}" aria-label="${te('trades.pick', { trade: titleOf(r) })}"${selected.has(r.key) ? ' checked' : ''}></label>`
  }

  function arrowHtml(r: TradeRow): string {
    const open = openKeys.has(r.key)
    const label = t(open ? 'trades.hideDetails' : 'trades.showDetails')
    return `<button type="button" class="tp-arrow" data-tp="toggle" data-tp-key="open:${esc(r.key)}" aria-expanded="${open}" title="${esc(label)}" aria-label="${esc(`${label}: ${titleOf(r)}`)}">${CHEVRON}</button>`
  }

  /** A second click on the same column turns the order around. */
  function sortByColumn(id: ColumnId) {
    order = { id, down: order.id === id ? !order.down : Boolean(columnOf(id).number) || HIGH_FIRST.includes(id) }
  }

  /** A column heading that sorts the trades when clicked. */
  function headHtml(id: ColumnId, label: MessageKey = columnOf(id).label): string {
    const arrow = order.id !== id ? '<span aria-hidden="true">↕</span>' : `<span>${order.down ? '↓' : '↑'}</span>`
    return `<button type="button" class="tp-head" data-tp="sort:${id}" data-tp-key="sort:${id}" title="${te('trades.sort.column', { name: t(label) })}">${te(label)}${arrow}</button>`
  }

  function sortAttr(id: ColumnId): string {
    return order.id === id ? ` aria-sort="${order.down ? 'descending' : 'ascending'}"` : ''
  }

  function tableHtml(shown: TradeRow[], pickAll: string): string {
    const columns = COLUMNS.filter((c) => look.columns.has(c.id))
    const head = columns
      .map((c) => `<th scope="col"${c.number ? ' class="tp-n"' : ''}${sortAttr(c.id)}>${headHtml(c.id)}</th>`)
      .join('')
    const cell = (r: TradeRow, c: Column) => {
      const tone = c.id !== 'result' || r.pnl === 0 ? '' : r.pnl > 0 ? ' hb-t-up' : ' hb-t-down'
      const odd = c.id === 'closed' && isOdd(r) ? `<span class="tp-odd">${te('trades.tab.odd')}</span>` : ''
      return `<td${c.number ? ` class="tp-n${tone}"` : ''}>${esc(c.text(r))}${odd}</td>`
    }
    const body = shown
      .map((r) => {
        const open = openKeys.has(r.key)
        return `<tr class="tp-row${open ? ' tp-row--open' : ''}" data-trade="${esc(r.key)}"><td class="tp-t-pick">${pickHtml(r)}</td><td class="tp-t-arrow">${arrowHtml(r)}</td><th scope="row" class="tp-t-name">${esc(r.symbol)} <span class="tp-side">${esc(sideName(r.direction))}</span></th>${columns.map((c) => cell(r, c)).join('')}</tr>${
          open ? `<tr class="tp-opened" data-trade="${esc(r.key)}"><td colspan="${columns.length + 3}"><div class="tp-wide">${detailsHtml(r)}</div></td></tr>` : ''
        }`
      })
      .join('')
    return `<div class="tp-scroll" data-tp-scroll tabindex="0" role="region" aria-label="${te('trades.title')}"><table class="tp-table"><thead><tr><td class="tp-t-pick">${pickAll}</td><th scope="col" class="tp-t-arrow">${te('trades.col.details')}</th><th scope="col" class="tp-t-name"${sortAttr('name')}>${headHtml('name')}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>`
  }

  function rowHtml(r: TradeRow): string {
    const x = r.raw
    const open = openKeys.has(r.key)
    const side = sideName(r.direction)
    const title = titleOf(r)
    const tone = r.pnl > 0 ? ' hb-t-up' : r.pnl < 0 ? ' hb-t-down' : ''
    const link = t(r.reviewed ? 'trades.seeNote' : 'trades.addNote')
    const review = r.stars
      ? `<span class="tp-stars" role="img" aria-label="${esc(tCount('unit.stars', r.stars))}">${starsText(r.stars)}</span>`
      : `<button type="button" class="hb-link" data-tp="journal" data-tp-key="note:${esc(r.key)}" aria-label="${esc(`${link}: ${title}`)}">${esc(link)}</button>`
    return `<li class="tp-row" data-trade="${esc(r.key)}"><div class="tp-grid">
      ${pickHtml(r)}${arrowHtml(r)}
      <div class="ss-name"><strong>${esc(r.symbol)} <span class="tp-side">${esc(side)}</span></strong><span class="ss-note" title="${esc(r.sessionName)}">${esc(r.sessionName)}</span></div>
      <div class="tp-when"><span>${esc(when(r.entrySec))}</span>${isOdd(r) ? `<span class="tp-odd">${te('trades.tab.odd')}</span>` : `<span class="ss-note">${te('trades.held', { time: lasted(r.exitSec - r.entrySec) })}</span>`}</div>
      <div class="tp-price"><span>${te('trades.inOut', { a: price(x.entryPrice), b: price(x.exitPrice) })}</span><span class="ss-note">${esc(lotsText(x.qty))}</span></div>
      <div class="tp-result"><strong class="ss-big${tone}">${esc(usd(r.pnl, true))}</strong><span class="ss-note">${r.risk ? esc(rText(r.pnl / r.risk)) : ''}</span></div>
      <div class="tp-by">${te(EXIT_KEYS[x.exitReason] ?? 'trades.by.hand')}</div>
      <div class="tp-review">${review}</div>
    </div>${open ? detailsHtml(r) : ''}</li>`
  }

  function headline(r: TradeRow): string {
    const money = usd(Math.abs(r.pnl))
    if (r.pnl === 0) return t('trades.h.even', { money: '$0' })
    if (!r.risk) return t(r.pnl > 0 ? 'trades.h.made' : 'trades.h.lost', { money })
    const risk = usd(r.risk)
    const share = Math.abs(r.pnl) / r.risk
    if (r.pnl > 0) return t('trades.h.riskMade', { risk, money, x: num(share, 1) })
    // Rounding and spread move a full stop a little, so a near miss still counts as "all of it".
    if (Math.abs(share - 1) < 0.02) return t('trades.h.riskAll', { risk })
    return t(share > 1 ? 'trades.h.riskOver' : 'trades.h.riskLost', { risk, money })
  }

  /** Stop loss on the left, best price on the right, with the way in and out marked between them. */
  function trackHtml(r: TradeRow): string {
    const x = r.raw
    const stop = x.initialStopLoss
    if (!r.risk || stop == null) return ''
    const dir = r.direction === 'long' ? 1 : -1
    const gain = (p: number) => (p - x.entryPrice) * dir
    const best = bestPrice(r)
    const low = gain(stop)
    const high = best == null ? 0 : gain(best)
    const place = (p: number) => Math.min(100, Math.max(0, ((gain(p) - low) / (high - low)) * 100))
    const a = place(x.entryPrice)
    const b = place(x.exitPrice)
    const tone = r.pnl < 0 ? ' tp-track--down' : ''
    const inText = price(x.entryPrice)
    const outText = price(x.exitPrice)
    return `<div class="tp-ends"><span><span class="ss-note">${te('trades.col.stopLoss')}</span>${esc(price(stop))}</span>${best == null ? '' : `<span><span class="ss-note">${te('trades.best')}</span>${esc(price(best))}</span>`}</div>
      <div class="tp-track${tone}" aria-hidden="true"><i style="left:${Math.min(a, b).toFixed(1)}%;width:${Math.abs(a - b).toFixed(1)}%"></i><i class="tp-track__in" style="left:${a.toFixed(1)}%"></i><i class="tp-track__out" style="left:${b.toFixed(1)}%"></i></div>
      <p class="ss-note">${te('trades.track', { in: inText, out: outText })}</p>`
  }

  function detailsHtml(r: TradeRow): string {
    const x = r.raw
    const j = x.journal
    const track = trackHtml(r)
    const all: [ColumnId, string, string][] = [
      ['closed', t('trades.fact.closed'), when(r.exitSec)],
      ['lots', t('trades.col.size'), lotsText(x.qty)],
      ['order', t('trades.f.order'), orderOf(r)],
      ['by', t('trades.f.by'), exitName(r)],
    ]
    if (look.table) {
      all.unshift(['opened', t('trades.col.opened'), when(r.entrySec)])
      all.push(['result', t('sessions.col.result'), usd(r.pnl, true)])
    }
    all.push(['session', t('trades.col.session'), r.sessionName])
    if (!isOdd(r)) all.push(['held', t('trades.fact.openFor'), lasted(r.exitSec - r.entrySec)])
    if (r.risk) all.push(['r', t('trades.fact.r'), rText(r.pnl / r.risk, 2)])
    if (!track) {
      all.push(['entry', t('trades.fact.in'), price(x.entryPrice)], ['exit', t('trades.fact.out'), price(x.exitPrice)])
      if (x.initialStopLoss != null) all.push(['stop', t('trades.col.stopLoss'), price(x.initialStopLoss)])
    }
    if (x.entryRealTime) all.push(['taken', t('trades.fact.taken'), when(x.entryRealTime / 1000)])
    // The row above already says what its own columns show.
    const facts = look.table ? all.filter(([id]) => !look.columns.has(id)) : all
    const chips = [...(j?.tags ?? []), ...(j?.reflectionWentWell ?? []), ...(j?.reflectionToImprove ?? []), ...(j?.emotions ?? [])]
    const note = r.note.length > NOTE_MAX ? `${r.note.slice(0, NOTE_MAX).trimEnd()}…` : r.note
    const review = [
      r.stars ? `<span><span class="tp-stars" aria-hidden="true">${starsText(r.stars)}</span> <span class="hb-mute">${esc(tCount('unit.stars', r.stars))}</span></span>` : '',
      note ? `<p class="ss-tip tp-note">${esc(note)}</p>` : '',
      chips.length ? `<ul class="tp-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '',
      r.reviewed ? '' : `<p>${te(r.pnl < 0 ? 'trades.ask.lost' : 'trades.ask.won')}</p>`,
    ].join('')
    return `<div class="ss-more tp-more-row">
      <div><h3 class="hb-h3">${esc(headline(r))}</h3>${r.hasStop ? '' : `<p class="ss-note">${te('trades.h.noStop')}</p>`}${isOdd(r) ? `<p class="tp-oddtext">${te('trades.odd.text')}</p>` : ''}${track}
        <dl class="ss-facts">${facts.map(([, k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>
      <div class="tp-own"><h3 class="hb-h3">${te('trades.col.review')}</h3>${review}<button type="button" class="hb-btn" data-tp="journal" data-tp-key="journal:${esc(r.key)}">${te(r.reviewed ? 'trades.journal' : 'trades.write')}</button></div>
    </div>`
  }

  function shownRows(): TradeRow[] {
    return listed.slice(page * perPage(), (page + 1) * perPage())
  }

  function listHtml(): string {
    const shown = shownRows()
    const total = listed.length
    if (!total) return `<p class="ss-nomatch">${te('trades.none')}</p>`
    const pages = Math.ceil(total / perPage())
    const every = shown.every((r) => selected.has(r.key))
    const col = (cls: string, id: ColumnId, key?: MessageKey) =>
      `<span class="${cls}${order.id === id ? ' tp-sorted' : ''}">${headHtml(id, key)}</span>`
    const jump =
      pages > 2
        ? `<select data-tp-field="page" data-tp-key="page" aria-label="${te('trades.pageOf', { n: num(page + 1), total: num(pages) })}">${Array.from({ length: pages }, (_, i) => option(String(i), t('trades.pageOf', { n: num(i + 1), total: num(pages) }), i === page)).join('')}</select>`
        : ''
    const pickAll = `<label class="tp-check"><input type="checkbox" data-tp-pick-page data-tp-key="pick-page" aria-label="${te('trades.pickAll')}"${every ? ' checked' : ''}></label>`
    const tradesHtml = look.table
      ? tableHtml(shown, pickAll)
      : `<div class="tp-grid ss-cols">
        ${pickAll}<span class="tp-col-arrow">${te('trades.col.details')}</span>${col('tp-col-name', 'name')}${col('tp-when', 'opened')}${col('tp-price', 'entry', 'trades.col.price')}${col('tp-result', 'result')}${col('tp-by', 'by')}${col('tp-review', 'stars', 'trades.col.review')}
      </div>
      <ul aria-label="${te('trades.title')}">${shown.map(rowHtml).join('')}</ul>`
    return `${tradesHtml}
      <div class="tp-foot"><span class="hb-mute">${te('trades.range', { from: num(page * perPage() + 1), to: num(page * perPage() + shown.length), total: num(total) })}</span>
        ${pages > 1 ? `<div class="ss-find">${jump}<button type="button" class="hb-btn" data-tp="prev" data-tp-key="prev"${page ? '' : ' disabled'}>${te('trades.prev')}</button><button type="button" class="hb-btn" data-tp="next" data-tp-key="next"${page < pages - 1 ? '' : ' disabled'}>${te('trades.next')}</button></div>` : ''}
      </div>`
  }

  function selectedHtml(): string {
    const chosen = listed.filter((r) => selected.has(r.key))
    if (!chosen.length) return ''
    const money = usd(chosen.reduce((a, r) => a + r.pnl, 0), true)
    return `<div class="tp-selected"><span>${te('trades.selected', { trades: tCount('unit.trades', chosen.length), money })}</span>
      ${chosen.length < listed.length ? `<button type="button" data-tp="pick-all" data-tp-key="pick-all">${te('trades.pickEvery', { n: num(listed.length) })}</button>` : ''}
      <button type="button" data-tp="csv-selected" data-tp-key="csv-selected">${te('trades.download')}</button>
      <button type="button" data-tp="delete" data-tp-key="delete">${te('trades.delete')}</button>
      <button type="button" data-tp="unpick" data-tp-key="unpick">${te('common.cancel')}</button></div>`
  }

  /* ── Drawing ──────────────────────────────────────────────────────────── */

  /** Redraws and puts the keyboard back on the control it was on. */
  function keepFocus(draw: () => void) {
    const was = document.activeElement
    const key = was && body.contains(was) ? was.getAttribute('data-tp-key') : null
    const caret = was instanceof HTMLInputElement && was.type === 'search' ? was.selectionStart : null
    draw()
    if (key == null) return
    const now = byKey(key)
    if (!now || now === document.activeElement) return
    now.focus({ preventScroll: true })
    if (now instanceof HTMLInputElement && caret != null) now.setSelectionRange(caret, caret)
  }

  function fill() {
    const put = (name: string, html: string) => {
      const el = part(name)
      if (el) el.innerHTML = html
    }
    put('tabs', tabsHtml())
    put('sum', sumHtml())
    put('info', infoHtml())
    const across = part('scroll')?.scrollLeft ?? 0
    put('list', listHtml())
    const scroll = part('scroll')
    if (scroll) scroll.scrollLeft = across
    put('sel', selectedHtml())
    const sorts = byKey('sort')
    if (sorts) sorts.innerHTML = sortHtml()
    const more = byKey('more')
    if (more) more.textContent = moreLabel()
  }

  /** After a click or a choice: the search box and the filter boxes stay as they are. */
  function update() {
    compute()
    keepFocus(fill)
  }

  function toggle(key: string) {
    if (!openKeys.delete(key)) openKeys.add(key)
    update()
  }

  function refilter() {
    page = 0
    openKeys.clear()
    selected.clear()
    update()
  }

  function render() {
    rows = readRows(deps.getSessions())
    const keys = new Set(rows.map((r) => r.key))
    for (const key of selected) if (!keys.has(key)) selected.delete(key)
    compute()
    keepFocus(() => {
      const has = rows.length > 0
      body.innerHTML = `<header class="ss-head">
          <div><h1 class="ss-title">${te('trades.title')}</h1><p class="hb-mute">${te(has ? 'trades.lead' : 'trades.leadNew')}</p></div>
          ${has ? `<button type="button" class="hb-btn" data-tp="csv" data-tp-key="csv">${te('trades.csv')}</button>` : ''}
        </header>${
          has
            ? `<section class="hb-card tp-sum" data-tp-sum></section>${toolsHtml()}
        <section class="hb-card tp-filters" data-tp-more aria-label="${te('trades.more')}"${moreOpen ? '' : ' hidden'}>${moreHtml()}</section>
        <div class="tp-info" role="status" data-tp-info></div>
        <section class="ss-list" data-tp-list></section><div class="tp-selhost" data-tp-sel></div>`
            : emptyHtml()
        }`
      if (has) fill()
    })
  }

  /** Opens one trade in the list and brings it into view. */
  function reveal(key: string) {
    const i = listed.findIndex((r) => r.key === key)
    if (i < 0) return
    page = Math.floor(i / perPage())
    openKeys.clear()
    openKeys.add(key)
    update()
    const button = byKey(`open:${key}`)
    button?.focus({ preventScroll: true })
    // Scroll the page area only: scrollIntoView would also move the fixed top bar.
    const area = host.closest('.sx-dash-shell__scroll')
    if (area && button) area.scrollBy({ top: button.getBoundingClientRect().top - area.getBoundingClientRect().top - 90 })
  }

  function removeSelected() {
    const gone = listed.filter((r) => selected.has(r.key))
    if (!gone.length) return
    const keys = new Set(gone.map((r) => r.key))
    const bySession = new Map<string, ClosedReplayTrade[]>()
    for (const r of gone) bySession.set(r.sessionId, [...(bySession.get(r.sessionId) ?? []), r.raw])
    const closed = (id: string) => deps.getSessions().find((s) => s.id === id)?.replayState?.account.closedTrades
    for (const id of bySession.keys()) {
      const now = closed(id)
      if (now) deps.saveTrades(id, now.filter((x) => !keys.has(`${id}:${x.tradeNum}`)))
    }
    selected.clear()
    openKeys.clear()
    render()
    toast.show(t('trades.deleted', { trades: tCount('unit.trades', gone.length) }), () => {
      for (const [id, trades] of bySession) {
        const now = closed(id)
        if (now) deps.saveTrades(id, [...now, ...trades].sort((a, b) => a.tradeNum - b.tradeNum))
      }
      render()
    })
  }

  /* ── Events ───────────────────────────────────────────────────────────── */

  body.addEventListener('click', (e) => {
    const target = e.target as Element
    const svg = target.closest('[data-tp-chart]')
    if (svg) {
      // A finger on the chart reads a value; only a mouse click opens the trade.
      const i = (e as PointerEvent).pointerType === 'touch' ? 0 : pointAt(svg, e.clientX)
      if (i > 0) reveal(kept[i - 1]!.key)
      return
    }
    const el = target.closest<HTMLElement>('[data-tp]')
    if (!el) {
      // Anywhere else on a row opens it too, unless the trader is marking text to copy.
      const row = target.closest('label, input, a, button, .tp-more-row') ? null : target.closest<HTMLElement>('.tp-row')
      if (row && !String(getSelection() ?? '')) toggle(row.dataset.trade!)
      return
    }
    const [what, value] = (el.dataset.tp ?? '').split(':')
    const key = el.closest<HTMLElement>('[data-trade]')?.dataset.trade ?? ''
    if (what === 'tab') {
      tab = value as Tab
      refilter()
    } else if (what === 'toggle') {
      toggle(key)
    } else if (what === 'view') {
      look.table = value === 'table'
      saveLook()
      page = 0
      compute()
      keepFocus(() => {
        part('look')!.innerHTML = viewHtml()
        fill()
      })
    } else if (what === 'usual') {
      look.columns = new Set(USUAL)
      saveLook()
      body.querySelectorAll<HTMLInputElement>('[data-tp-column]').forEach((box) => {
        box.checked = look.columns.has(box.dataset.tpColumn as ColumnId)
      })
      update()
    } else if (what === 'sort') {
      sortByColumn(value as ColumnId)
      page = 0
      update()
    } else if (what === 'journal') deps.openJournal(key)
    else if (what === 'more') {
      moreOpen = !moreOpen
      el.setAttribute('aria-expanded', String(moreOpen))
      const panel = part('more')
      if (panel) {
        panel.hidden = !moreOpen
        panel.innerHTML = moreHtml()
      }
    } else if (what === 'clear') {
      clearAll()
      render()
      byKey('query')?.focus({ preventScroll: true })
    } else if (what === 'prev' || what === 'next') {
      page += what === 'next' ? 1 : -1
      openKeys.clear()
      update()
    } else if (what === 'pick-all') {
      for (const r of listed) selected.add(r.key)
      update()
    } else if (what === 'unpick') {
      selected.clear()
      update()
    } else if (what === 'csv') downloadTradesCsv(listed)
    else if (what === 'csv-selected') downloadTradesCsv(listed.filter((r) => selected.has(r.key)))
    else if (what === 'delete') removeSelected()
  })

  body.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement
    const field = input.dataset.tpField
    if (field === 'query') query = input.value
    else if (field === 'words') words = input.value
    else return
    refilter()
  })

  body.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement
    const box = el instanceof HTMLInputElement && el.type === 'checkbox' ? el : null
    if (box?.matches('[data-tp-pick], [data-tp-pick-page]')) {
      const one = box.closest<HTMLElement>('[data-trade]')?.dataset.trade
      for (const key of one ? [one] : shownRows().map((r) => r.key)) {
        if (box.checked) selected.add(key)
        else selected.delete(key)
      }
      update()
      return
    }
    const column = box?.dataset.tpColumn as ColumnId | undefined
    if (box && column) {
      if (box.checked) look.columns.add(column)
      else look.columns.delete(column)
      saveLook()
      update()
      return
    }
    const details = box?.closest<HTMLElement>('[data-tp-group]')
    if (box && details) {
      const group = GROUPS.find((g) => g.id === details.dataset.tpGroup)!
      const chosen = picks.get(group.id) ?? new Set<string>()
      if (box.checked) chosen.add(box.value)
      else chosen.delete(box.value)
      picks.set(group.id, chosen)
      details.querySelector('summary span')!.textContent = choiceText(group)
      refilter()
      return
    }
    const field = el.dataset.tpField
    if (field === 'session') sessionId = el.value
    else if (field === 'sort') {
      const choice = SORTS.find((s) => s.value === el.value)
      if (!choice) return
      order = choice.order
    } else if (field === 'from') from = el.value
    else if (field === 'to') to = el.value
    else if (field === 'page') {
      page = Number(el.value)
      openKeys.clear()
      update()
      return
    } else return
    refilter()
  })

  function closeChoices(except?: Element | null) {
    let closed: HTMLElement | null = null
    body.querySelectorAll<HTMLDetailsElement>('.tp-multi[open]').forEach((d) => {
      if (d === except) return
      d.open = false
      closed = d.querySelector('summary')
    })
    return closed as HTMLElement | null
  }

  document.addEventListener('pointerdown', (e) => closeChoices((e.target as Element).closest?.('.tp-multi')))
  body.addEventListener('focusin', (e) => closeChoices((e.target as Element).closest('.tp-multi')))
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    const summary = closeChoices()
    if (!summary) return
    e.stopPropagation()
    summary.focus()
  })

  /** Which trade the pointer is nearest to; 0 is the start. */
  function pointAt(svg: Element, clientX: number): number {
    const box = svg.getBoundingClientRect()
    const x = ((clientX - box.left) / box.width) * CHART.w
    return Math.max(0, Math.min(sum.count, Math.round(((x - CHART.pad) / (CHART.w - CHART.pad * 2)) * sum.count)))
  }

  function readChart(svg: Element, clientX: number | null) {
    const i = clientX == null ? sum.count : pointAt(svg, clientX)
    const g = linePath(sum.curve.map((c) => c.total), CHART)
    const hair = svg.querySelector('[data-tp-hair]')
    hair?.setAttribute('d', `M${g.x(i).toFixed(1)} 6V${CHART.h - 6}`)
    hair?.setAttribute('visibility', clientX == null ? 'hidden' : 'visible')
    const dot = svg.querySelector('[data-tp-dot]')
    dot?.setAttribute('cx', g.x(i).toFixed(1))
    dot?.setAttribute('cy', g.y(i).toFixed(1))
    const read = part('read')
    const money = usd(sum.curve[i]!.total, true)
    if (read)
      read.textContent =
        clientX == null
          ? t('sessions.now', { money })
          : i === 0
            ? t('sessions.start', { money })
            : t('sessions.afterTrade', { n: num(i), money })
  }

  const onPoint = (e: PointerEvent) => {
    const svg = (e.target as Element).closest('[data-tp-chart]')
    if (svg) readChart(svg, e.clientX)
  }
  body.addEventListener('pointermove', onPoint)
  body.addEventListener('pointerdown', onPoint)
  body.addEventListener('pointerout', (e) => {
    const svg = (e.target as Element).closest('[data-tp-chart]')
    if (svg && !svg.contains(e.relatedTarget as Node | null)) readChart(svg, null)
  })

  return {
    sync: render,
    showSession(id) {
      clearAll()
      sessionId = id
      render()
    },
    keys() {
      rows = readRows(deps.getSessions())
      compute()
      return listed.map((r) => r.key)
    },
  }
}
