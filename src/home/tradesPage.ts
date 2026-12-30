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
 * The Trades page: every closed trade in one short list. Clicking a trade shows
 * what was risked, where it got in and out, and the trader's own review.
 *
 * Shares the filter buttons, search, chart and message styles of the Sessions
 * page (`.ss-*`); its own parts are `.tp-*`.
 */

const PER_PAGE = 10
const NOTE_MAX = 400
const CHART = { w: 640, h: 170, pad: 10 }

const TABS = ['all', 'won', 'lost', 'even', 'todo'] as const
type Tab = (typeof TABS)[number]
const SORTS = ['new', 'old', 'best', 'worst'] as const
type Sort = (typeof SORTS)[number]

const SORT_KEYS: Record<Sort, MessageKey> = {
  new: 'trades.sort.new',
  old: 'trades.sort.old',
  best: 'sessions.sort.best',
  worst: 'sessions.sort.worst',
}
const EXIT_KEYS: Record<ClosedReplayTrade['exitReason'], MessageKey> = {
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
  { id: 'tag', part: 'journal', label: 'trades.f.tag', values: (r) => r.raw.journal?.tags ?? [], name: asIs },
  { id: 'tagNot', part: 'journal', label: 'trades.f.tagNot', values: (r) => r.raw.journal?.tags ?? [], name: asIs, not: true },
  { id: 'stars', part: 'journal', label: 'trades.f.stars', values: (r) => (r.stars ? [String(r.stars)] : []), name: (v) => tCount('unit.stars', Number(v)), order: downward },
  { id: 'emotion', part: 'journal', label: 'trades.filter.emotions', values: (r) => r.raw.journal?.emotions ?? [], name: asIs },
  { id: 'well', part: 'journal', label: 'trades.f.well', values: (r) => r.raw.journal?.reflectionWentWell ?? [], name: asIs },
  { id: 'improve', part: 'journal', label: 'trades.f.improve', values: (r) => r.raw.journal?.reflectionToImprove ?? [], name: asIs },
  { id: 'chart', part: 'journal', label: 'trades.f.chart', values: (r) => [hasPicture(r, true)], name: yesNo, order: (a, b) => b.localeCompare(a) },
  { id: 'image', part: 'journal', label: 'trades.f.image', values: (r) => [hasPicture(r, false)], name: yesNo, order: (a, b) => b.localeCompare(a) },
]
const PARTS = ['trade', 'time', 'journal'] as const

function sideName(direction: string): string {
  return t(direction === 'long' ? 'trades.side.buy' : 'trades.side.sell')
}

function orderName(kind: string): string {
  return t(ORDER_KEYS[kind as keyof typeof ORDER_KEYS] ?? 'trades.entryKind.market')
}

function rText(r: number, digits = 1): string {
  const text = num(Math.abs(r), digits)
  return `${r < 0 ? '−\u2060' : r > 0 ? '+' : ''}${text}R`
}

function lotsText(qty: number): string {
  const n = new Intl.NumberFormat(activeLocaleTag(), qty >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 }).format(qty)
  return t('trades.lots', { n })
}

/** "11 min", "3 hr 10 min", "2 days 4 hr". */
function lasted(sec: number): string {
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

function readRows(sessions: StoredSession[]): TradeRow[] {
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
  if (tab === 'todo') return !r.reviewed
  return true
}

const CHEVRON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'

export function mountTradesPage(host: HTMLElement, deps: TradesPageDeps): TradesPage {
  let rows: TradeRow[] = []
  let tab: Tab = 'all'
  let sort: Sort = 'new'
  let sessionId = ''
  let query = ''
  let words = ''
  let from = ''
  let to = ''
  const picks = new Map<string, Set<string>>()
  let moreOpen = false
  let page = 0
  let openKey: string | null = null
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
    if (tab === 'even' && !rows.some((r) => r.pnl === 0)) tab = 'all'
    kept = base.filter((r) => inTab(r, tab))
    sum = summarizeTrades(kept)
    listed =
      sort === 'old'
        ? kept
        : sort === 'new'
          ? [...kept].reverse()
          : [...kept].sort((a, b) => (sort === 'best' ? b.pnl - a.pnl : a.pnl - b.pnl))
    page = Math.min(page, Math.max(0, Math.ceil(listed.length / PER_PAGE) - 1))
  }

  function clearAll() {
    tab = 'all'
    sessionId = query = words = from = to = ''
    picks.clear()
    page = 0
    openKey = null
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
      todo: t('trades.tab.todo'),
    }
    return TABS.filter((id) => id !== 'even' || rows.some((r) => r.pnl === 0))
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
      <div class="ss-find">
        <input type="search" autocomplete="off" data-tp-field="query" data-tp-key="query" aria-label="${te('trades.find')}" placeholder="${te('trades.find')}" value="${esc(query)}">
        <select data-tp-field="session" data-tp-key="session" aria-label="${te('trades.allSessions')}">${option('', t('trades.allSessions'), !sessionId)}${[...names].map(([id, name]) => option(id, name, id === sessionId)).join('')}</select>
        <select data-tp-field="sort" data-tp-key="sort" aria-label="${te('sessions.sort')}">${SORTS.map((s) => option(s, t(SORT_KEYS[s]), s === sort)).join('')}</select>
        <button type="button" class="hb-btn" data-tp="more" data-tp-key="more" aria-expanded="${moreOpen}">${esc(moreLabel())}</button>
      </div>
    </div>`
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
    const input = (id: 'from' | 'to' | 'words', label: MessageKey, type: string, value: string) =>
      `<label class="tp-field"><span>${te(label)}</span><input type="${type}" data-tp-field="${id}" value="${esc(value)}"></label>`
    const own = {
      trade: '',
      time: input('from', 'trades.filter.from', 'date', from) + input('to', 'trades.filter.to', 'date', to),
      journal: input('words', 'trades.f.words', 'search', words),
    }
    return PARTS.map(
      (p) =>
        `<fieldset><legend class="hb-h3">${te(`trades.part.${p}`)}</legend><div class="tp-fields">${own[p]}${GROUPS.filter((g) => g.part === p)
          .map(groupHtml)
          .join('')}</div></fieldset>`,
    ).join('')
  }

  function infoHtml(): string {
    if (tab === 'all' && !sessionId && !query.trim() && !extraCount()) return ''
    return `<span class="hb-mute">${te('trades.showing', { n: num(kept.length), total: num(rows.length) })}</span> <button type="button" class="hb-link" data-tp="clear">${te('trades.clearFilters')}</button>`
  }

  function rowHtml(r: TradeRow): string {
    const x = r.raw
    const open = r.key === openKey
    const side = sideName(r.direction)
    const title = `${side} ${r.symbol}, ${when(r.entrySec)}`
    const tone = r.pnl > 0 ? ' hb-t-up' : r.pnl < 0 ? ' hb-t-down' : ''
    const link = t(r.reviewed ? 'trades.seeNote' : 'trades.addNote')
    const review = r.stars
      ? `<span class="tp-stars" role="img" aria-label="${esc(tCount('unit.stars', r.stars))}">${starsText(r.stars)}</span>`
      : `<button type="button" class="hb-link" data-tp="journal" data-tp-key="note:${esc(r.key)}" aria-label="${esc(`${link}: ${title}`)}">${esc(link)}</button>`
    return `<li class="tp-row" data-trade="${esc(r.key)}"><div class="tp-grid">
      <label class="tp-check"><input type="checkbox" data-tp-pick data-tp-key="pick:${esc(r.key)}" aria-label="${te('trades.pick', { trade: title })}"${selected.has(r.key) ? ' checked' : ''}></label>
      <div class="ss-name"><button type="button" data-tp="toggle" data-tp-key="open:${esc(r.key)}" aria-expanded="${open}">${CHEVRON}<span><strong>${esc(r.symbol)} <span class="tp-side">${esc(side)}</span></strong><span class="ss-note">${esc(r.sessionName)}</span></span></button></div>
      <div class="tp-when"><span>${esc(when(r.entrySec))}</span><span class="ss-note">${te('trades.held', { time: lasted(r.exitSec - r.entrySec) })}</span></div>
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
    const best = x.maxTakeProfit != null && gain(x.maxTakeProfit) > gain(x.exitPrice) ? x.maxTakeProfit : x.exitPrice
    const known = x.maxTakeProfit != null || gain(best) > 0
    const low = gain(stop)
    const high = Math.max(0, gain(best))
    const place = (p: number) => Math.min(100, Math.max(0, ((gain(p) - low) / (high - low)) * 100))
    const a = place(x.entryPrice)
    const b = place(x.exitPrice)
    const tone = r.pnl < 0 ? ' tp-track--down' : ''
    const inText = price(x.entryPrice)
    const outText = price(x.exitPrice)
    return `<div class="tp-ends"><span><span class="ss-note">${te('trades.col.stopLoss')}</span>${esc(price(stop))}</span>${known ? `<span><span class="ss-note">${te('trades.best')}</span>${esc(price(gain(best) > 0 ? best : x.entryPrice))}</span>` : ''}</div>
      <div class="tp-track${tone}" aria-hidden="true"><i style="left:${Math.min(a, b).toFixed(1)}%;width:${Math.abs(a - b).toFixed(1)}%"></i><i class="tp-track__in" style="left:${a.toFixed(1)}%"></i><i class="tp-track__out" style="left:${b.toFixed(1)}%"></i></div>
      <p class="ss-note">${te('trades.track', { in: inText, out: outText })}</p>`
  }

  function detailsHtml(r: TradeRow): string {
    const x = r.raw
    const j = x.journal
    const track = trackHtml(r)
    const facts: [string, string][] = [
      [t('trades.fact.closed'), when(r.exitSec)],
      [t('trades.col.size'), lotsText(x.qty)],
      [t('trades.f.order'), orderName(x.entryKind ?? 'market')],
      [t('trades.fact.openFor'), lasted(r.exitSec - r.entrySec)],
      [t('trades.f.by'), t(EXIT_KEYS[x.exitReason] ?? 'trades.by.hand')],
    ]
    if (r.risk) facts.push([t('trades.fact.r'), rText(r.pnl / r.risk, 2)])
    if (!track) {
      facts.push([t('trades.fact.in'), price(x.entryPrice)], [t('trades.fact.out'), price(x.exitPrice)])
      if (x.initialStopLoss != null) facts.push([t('trades.col.stopLoss'), price(x.initialStopLoss)])
    }
    if (x.entryRealTime) facts.push([t('trades.fact.taken'), when(x.entryRealTime / 1000)])
    const chips = [...(j?.tags ?? []), ...(j?.reflectionWentWell ?? []), ...(j?.reflectionToImprove ?? []), ...(j?.emotions ?? [])]
    const note = r.note.length > NOTE_MAX ? `${r.note.slice(0, NOTE_MAX).trimEnd()}…` : r.note
    const review = [
      r.stars ? `<span><span class="tp-stars" aria-hidden="true">${starsText(r.stars)}</span> <span class="hb-mute">${esc(tCount('unit.stars', r.stars))}</span></span>` : '',
      note ? `<p class="ss-tip tp-note">${esc(note)}</p>` : '',
      chips.length ? `<ul class="tp-chips">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '',
      r.reviewed ? '' : `<p>${te(r.pnl < 0 ? 'trades.ask.lost' : 'trades.ask.won')}</p>`,
    ].join('')
    return `<div class="ss-more tp-more-row">
      <div><h3 class="hb-h3">${esc(headline(r))}</h3>${r.hasStop ? '' : `<p class="ss-note">${te('trades.h.noStop')}</p>`}${track}
        <dl class="ss-facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>
      <div class="tp-own"><h3 class="hb-h3">${te('trades.col.review')}</h3>${review}<button type="button" class="hb-btn" data-tp="journal" data-tp-key="journal:${esc(r.key)}">${te(r.reviewed ? 'trades.journal' : 'trades.write')}</button></div>
    </div>`
  }

  function shownRows(): TradeRow[] {
    return listed.slice(page * PER_PAGE, (page + 1) * PER_PAGE)
  }

  function listHtml(): string {
    const shown = shownRows()
    const total = listed.length
    if (!total) return `<p class="ss-nomatch">${te('trades.none')}</p>`
    const pages = Math.ceil(total / PER_PAGE)
    const every = shown.every((r) => selected.has(r.key))
    const col = (cls: string, key: MessageKey) => `<span class="${cls}">${te(key)}</span>`
    const jump =
      pages > 2
        ? `<select data-tp-field="page" data-tp-key="page" aria-label="${te('trades.pageOf', { n: num(page + 1), total: num(pages) })}">${Array.from({ length: pages }, (_, i) => option(String(i), t('trades.pageOf', { n: num(i + 1), total: num(pages) }), i === page)).join('')}</select>`
        : ''
    return `<div class="tp-grid ss-cols">
        <label class="tp-check"><input type="checkbox" data-tp-pick-page data-tp-key="pick-page" aria-label="${te('trades.pickAll')}"${every ? ' checked' : ''}></label>
        ${col('ss-col-session', 'trades.col.trade')}${col('tp-when', 'trades.col.opened')}${col('tp-price', 'trades.col.price')}${col('tp-result', 'sessions.col.result')}${col('tp-by', 'trades.f.by')}${col('tp-review', 'trades.col.review')}
      </div>
      <ul aria-label="${te('trades.title')}">${shown.map(rowHtml).join('')}</ul>
      <div class="tp-foot"><span class="hb-mute">${te('trades.range', { from: num(page * PER_PAGE + 1), to: num(page * PER_PAGE + shown.length), total: num(total) })}</span>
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
    put('list', listHtml())
    put('sel', selectedHtml())
    const more = byKey('more')
    if (more) more.textContent = moreLabel()
  }

  /** After a click or a choice: the search box and the filter boxes stay as they are. */
  function update() {
    compute()
    keepFocus(fill)
  }

  function refilter() {
    page = 0
    openKey = null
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
    page = Math.floor(i / PER_PAGE)
    openKey = key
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
    openKey = null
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
    if (!el) return
    const [what, value] = (el.dataset.tp ?? '').split(':')
    const key = el.closest<HTMLElement>('[data-trade]')?.dataset.trade ?? ''
    if (what === 'tab') {
      tab = value as Tab
      refilter()
    } else if (what === 'toggle') {
      openKey = openKey === key ? null : key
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
      openKey = null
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
    else if (field === 'sort') sort = el.value as Sort
    else if (field === 'from') from = el.value
    else if (field === 'to') to = el.value
    else if (field === 'page') {
      page = Number(el.value)
      openKey = null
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
