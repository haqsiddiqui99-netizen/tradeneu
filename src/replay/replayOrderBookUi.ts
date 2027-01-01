import { resolveChartTimezone } from '../data/sessionDateRange'
import { icons } from '../icons'
import {
  positionMarkPrice,
  positionUnrealized,
  type ClosedReplayTrade,
  type OpenPosition,
  type PendingOrder,
} from './replayPositions'

export type OrderBookTab = 'open' | 'pending' | 'closed'

export type HistoricalTradesVisualization = 'drawing' | 'arrows'

export type OrderBookSyncInput = {
  asset: string
  provider: string
  positions: OpenPosition[]
  pendingOrders: PendingOrder[]
  closedTrades: ClosedReplayTrade[]
  markPrice: number
  bidAsk: { bid: number; ask: number } | null
}

export type MountReplayOrderBookOpts = {
  formatPrice: (n: number) => string
  formatMoney: (n: number) => string
  /** Holds the tabs, so they stay visible while the list is closed. */
  tabsHost: HTMLElement
  /** A tab was pressed; the page opens the list when it is closed. */
  onTabPicked?: (tab: OrderBookTab) => void
  onClosePosition: (id: string) => void
  onCloseHalf: (id: string) => void
  onStopToEntry: (id: string) => void
  onCancelPendingOrder: (id: string) => void
  onJumpToTime: (timeSec: number) => void
  onOpenJournal: (tradeNum: number) => void
  /** Mark a closed trade's start/end candles on the chart (null clears). */
  onHighlightTrade?: (tradeNum: number | null, mode: HistoricalTradesVisualization) => void
}

const ROWS_PER_PAGE = 10

// Same icon markup as the dashboard Trades table's "Action" column button, so the
// journal entry point looks identical everywhere it appears.
const RW_JOURNAL_ICON_SVG =
  '<svg width="15" height="15" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="2.5" y="1.75" width="13" height="14.5" rx="1.75" stroke="currentColor" stroke-width="1.35"/><path d="M5.75 5.75h6.5M5.75 8.75h6.5M5.75 11.75h4" stroke="currentColor" stroke-width="1.25" stroke-linecap="round"/></svg>'

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatObDateTime(sec: number): string {
  if (!Number.isFinite(sec)) return '—'
  try {
    return new Date(sec * 1000).toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: resolveChartTimezone(),
    })
  } catch {
    return '—'
  }
}

function naPrice(n: number | null | undefined, fmt: (v: number) => string): string {
  return n == null || !Number.isFinite(n) ? 'None' : escapeHtml(fmt(n))
}

function pnlClass(n: number): string {
  if (n > 0) return ' rw-order-book__pnl--up'
  if (n < 0) return ' rw-order-book__pnl--down'
  return ''
}

const lots = (n: number) => String(Number(n.toFixed(2)))

/** Profit measured against the money first put at risk: +2.0R is twice the risk. */
function resultInR(
  pnl: number,
  trade: { entryPrice: number; initialStopLoss?: number | null },
  size: number,
): number | null {
  if (trade.initialStopLoss == null) return null
  const risk = Math.abs(trade.entryPrice - trade.initialStopLoss) * size
  return risk > 0 ? pnl / risk : null
}

function rText(r: number | null, digits = 1): string {
  if (r == null || !Number.isFinite(r)) return ''
  const size = Math.abs(r).toFixed(digits)
  return `${Number(size) === 0 ? '' : r > 0 ? '+' : '-'}${size}R`
}

/**
 * R of a closed trade from its prices alone, less its share of commission. Works for trades
 * saved before the contract size was kept with them.
 */
function closedTradeR(t: ClosedReplayTrade): number | null {
  const move = t.direction === 'long' ? t.exitPrice - t.entryPrice : t.entryPrice - t.exitPrice
  const r = resultInR(move, t, 1)
  const gross = t.pnl + (t.commission ?? 0)
  return r == null ? null : gross !== 0 && t.commission ? r * (t.pnl / gross) : r
}

type Column<T> = { head: string; cell: (row: T) => string; cls?: string }

function pageSlice<T>(rows: T[], page: number, size: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size) || 1)
  const p = Math.min(Math.max(1, page), pages)
  const start = (p - 1) * size
  return { rows: rows.slice(start, start + size), page: p, pages }
}

export function mountReplayOrderBook(root: HTMLElement, opts: MountReplayOrderBookOpts) {
  const STORAGE_KEY = 'rw-ob-historical-viz'
  const loadedMode = localStorage.getItem(STORAGE_KEY) as HistoricalTradesVisualization | null
  let historicalVizMode: HistoricalTradesVisualization =
    loadedMode === 'arrows' || loadedMode === 'drawing' ? loadedMode : 'drawing'

  function saveHistoricalVizMode() {
    try {
      localStorage.setItem(STORAGE_KEY, historicalVizMode)
    } catch {
      /* ignore quota errors */
    }
  }

  let tab: OrderBookTab = 'open'
  let page = 1
  let moreColumns = false
  let highlightedTrade: number | null = null
  let last: OrderBookSyncInput = {
    asset: '—',
    provider: '',
    positions: [],
    pendingOrders: [],
    closedTrades: [],
    markPrice: 0,
    bidAsk: null,
  }
  let lastSig = ''

  const tabsEl = opts.tabsHost
  tabsEl.classList.add('rw-order-book__tabs')
  tabsEl.setAttribute('role', 'tablist')
  tabsEl.setAttribute('aria-label', 'Positions and orders')
  tabsEl.innerHTML = (
    [
      ['open', 'Open', 'Positions'],
      ['pending', 'Pending', 'Orders'],
      ['closed', 'Closed', 'Positions'],
    ] as const
  )
    .map(
      ([id, word, rest]) =>
        `<button type="button" class="rw-order-book__tab" role="tab" data-rw-ob-tab="${id}" aria-label="${word} ${rest}">${word}<span class="rw-order-book__tab-more"> ${rest}</span><span class="rw-order-book__count">0</span></button>`,
    )
    .join('')
  root.innerHTML = `
    <div data-rw-ob-head></div>
    <div class="rw-order-book__body" data-rw-ob-body></div>
    <div class="rw-order-book__foot" data-rw-ob-foot></div>
  `

  const headEl = root.querySelector('[data-rw-ob-head]') as HTMLElement
  const bodyEl = root.querySelector('[data-rw-ob-body]') as HTMLElement
  const footEl = root.querySelector('[data-rw-ob-foot]') as HTMLElement

  function currentRows(): number {
    if (tab === 'open') return last.positions.length
    if (tab === 'pending') return last.pendingOrders.length
    if (tab === 'closed') return last.closedTrades.length
    return 0
  }

  function signature(data: OrderBookSyncInput): string {
    const pos = data.positions
      .map((p) => `${p.id}:${p.qty}:${p.realizedPnL ?? 0}:${p.takeProfit ?? ''}:${p.stopLoss ?? ''}:${p.takeProfitTargets?.filter((target) => !target.filled).length ?? 0}`)
      .join('|')
    const closed = data.closedTrades.length
      ? data.closedTrades
          .map(
            (trade) =>
              `${trade.tradeNum}:${trade.initialStopLoss ?? ''}:${trade.maxTakeProfit ?? ''}:${trade.maxRiskReward ?? ''}`,
          )
          .join('|')
      : '0'
    const pending = data.pendingOrders
      .map((order) => `${order.id}:${order.kind}:${order.qty}:${order.triggerPrice}:${order.stopLoss ?? ''}:${order.takeProfit ?? ''}:${order.takeProfitTargets?.length ?? 0}`)
      .join('|')
    return `${tab}|${page}|${moreColumns}|${data.provider}|${data.asset}|${pos}|${pending}|${closed}|${highlightedTrade ?? ''}|${historicalVizMode}`
  }

  function assetLabel(): string {
    const asset = last.asset.trim() || '—'
    const provider = last.provider.trim()
    return escapeHtml(provider ? `${provider}:${asset}` : asset)
  }

  const pnlHtml = (pnl: number, r: number | null) =>
    `<span class="${pnlClass(pnl).trim()}">${pnl > 0 ? '+' : ''}${escapeHtml(opts.formatMoney(pnl))}${r == null ? '' : ` <small>${rText(r)}</small>`}</span>`

  const nameHtml = (row: { direction: OpenPosition['direction'] }) =>
    `<span class="rw-order-book__name"><b>${row.direction === 'long' ? 'Buy' : 'Sell'}</b> ${assetLabel()}</span>`

  function positionPnl(pos: OpenPosition): number {
    const mark = last.bidAsk
      ? positionMarkPrice(pos.direction, last.bidAsk.bid, last.bidAsk.ask)
      : last.markPrice
    return positionUnrealized(pos, mark)
  }

  function positionResultHtml(pos: OpenPosition): string {
    const pnl = positionPnl(pos)
    const risk =
      pos.initialStopLoss == null
        ? 0
        : Math.abs(positionUnrealized({ ...pos, direction: 'long' }, pos.initialStopLoss))
    return pnlHtml(pnl, risk > 0 ? pnl / risk : null)
  }

  function tableHtml<T>(columns: Column<T>[], rows: T[], rowAttr: (row: T) => string): string {
    return `<table class="rw-order-book__table"><thead><tr>${columns
      .map((c) => `<th scope="col">${c.head || '<span class="rw-order-book__sr">Actions</span>'}</th>`)
      .join('')}</tr></thead><tbody>${rows
      .map(
        (row) =>
          `<tr ${rowAttr(row)}>${columns
            .map((c) => `<td${c.cls ? ` class="${c.cls}"` : ''}${c.head ? ` data-label="${c.head}"` : ''}>${c.cell(row)}</td>`)
            .join('')}</tr>`,
      )
      .join('')}</tbody></table>`
  }

  const emptyHtml = (text: string) => `<p class="rw-order-book__none">${text}</p>`
  const FULL = 'rw-order-book__full'

  function renderOpen(): string {
    const { rows, page: p, pages } = pageSlice(last.positions, page, ROWS_PER_PAGE)
    page = p
    if (!rows.length) return emptyHtml('No open trades. Press Buy or Sell to start one.')
    const columns: Column<OpenPosition>[] = [
      { head: 'Trade', cell: nameHtml },
      { head: 'Lots', cell: (pos) => lots(pos.qty) },
      {
        head: 'Entry',
        cell: (pos) =>
          `<button type="button" class="rw-order-book__link" data-rw-ob-jump="${pos.entryTime}" title="Jump to entry">${escapeHtml(opts.formatPrice(pos.entryPrice))}</button>`,
      },
      { head: 'Stop loss', cell: (pos) => naPrice(pos.stopLoss, opts.formatPrice) },
      {
        head: 'Take profit',
        cell: (pos) => {
          const left = pos.takeProfitTargets?.filter((target) => !target.filled).length ?? 0
          return left ? `${left} targets` : naPrice(pos.takeProfit, opts.formatPrice)
        },
      },
      // Only once part of a trade has been closed is there anything to show here.
      ...(rows.some((pos) => pos.realizedPnL)
        ? [{ head: 'Realized', cell: (pos: OpenPosition) => pnlHtml(pos.realizedPnL ?? 0, null) }]
        : []),
      {
        head: 'Result now',
        cls: FULL,
        cell: (pos) => `<span data-rw-ob-upnl="${escapeHtml(pos.id)}">${positionResultHtml(pos)}</span>`,
      },
      {
        head: '',
        cls: FULL,
        cell: (pos) => {
          const id = escapeHtml(pos.id)
          return `<div class="rw-order-book__acts">
            <button type="button" data-rw-ob-entry="${id}"${pos.stopLoss === pos.entryPrice ? ' disabled' : ''}>Stop to entry</button>
            <button type="button" data-rw-ob-half="${id}"${pos.qty < 0.02 ? ' disabled' : ''}>Close half</button>
            <button type="button" class="rw-order-book__acts-main" data-rw-ob-close="${id}">Close</button>
          </div>`
        },
      },
    ]
    return tableHtml(columns, rows, (pos) => `data-rw-ob-pos="${escapeHtml(pos.id)}"`) + pagerHtml(pages)
  }

  function renderPending(): string {
    const { rows, page: p, pages } = pageSlice(last.pendingOrders, page, ROWS_PER_PAGE)
    page = p
    if (!rows.length) return emptyHtml('No waiting orders. Choose Limit or Stop to place one.')
    const columns: Column<PendingOrder>[] = [
      { head: 'Trade', cell: nameHtml },
      { head: 'Type', cell: (order) => (order.kind === 'limit' ? 'Limit' : 'Stop') },
      { head: 'Lots', cell: (order) => lots(order.qty) },
      {
        head: 'Entry',
        cell: (order) =>
          `<button type="button" class="rw-order-book__link" data-rw-ob-jump="${order.createdTime}" title="Jump to created time">${escapeHtml(opts.formatPrice(order.triggerPrice))}</button>`,
      },
      { head: 'Stop loss', cell: (order) => naPrice(order.stopLoss, opts.formatPrice) },
      {
        head: 'Take profit',
        cell: (order) =>
          order.takeProfitTargets?.length
            ? `${order.takeProfitTargets.length} targets`
            : naPrice(order.takeProfit, opts.formatPrice),
      },
      {
        head: '',
        cls: FULL,
        cell: (order) =>
          `<div class="rw-order-book__acts"><button type="button" data-rw-ob-cancel="${escapeHtml(order.id)}">Cancel order</button></div>`,
      },
    ]
    return tableHtml(columns, rows, (order) => `data-rw-ob-pending="${escapeHtml(order.id)}"`) + pagerHtml(pages)
  }

  const EXIT_REASON: Record<ClosedReplayTrade['exitReason'], string> = {
    manual: 'You closed it',
    take_profit: 'Take profit',
    stop_loss: 'Stop loss',
  }

  function resultsHtml(): string {
    const trades = last.closedTrades
    const total = trades.reduce((sum, t) => sum + t.pnl, 0)
    const wins = trades.filter((t) => t.pnl > 0).length
    const inR = trades.map(closedTradeR).filter((r): r is number => r != null)
    const average = inR.length ? inR.reduce((sum, r) => sum + r, 0) / inR.length : null
    const mode = (value: HistoricalTradesVisualization, label: string) =>
      `<button type="button" data-rw-ob-viz="${value}" aria-pressed="${historicalVizMode === value}">${label}</button>`
    return `<div class="rw-order-book__results">
      <span>Trades <b>${trades.length}</b></span>
      <span>Win rate <b>${Math.round((wins / trades.length) * 100)}%</b></span>
      ${average == null ? '' : `<span>Average <b class="${pnlClass(average).trim()}">${rText(average, 2)}</b></span>`}
      <span>Total ${pnlHtml(total, null)}</span>
      <div class="rw-order-book__viz" role="group" aria-label="Show Historical Trades as">${mode('drawing', 'Position Drawing')}${mode('arrows', 'Arrows')}</div>
      <button type="button" data-rw-ob-columns aria-pressed="${moreColumns}">${moreColumns ? 'Fewer columns' : 'More columns'}</button>
    </div>`
  }

  function renderClosed(): string {
    const { rows, page: p, pages } = pageSlice([...last.closedTrades].reverse(), page, ROWS_PER_PAGE)
    page = p
    if (!rows.length) return emptyHtml('No closed trades yet.')
    const extra = (columns: Column<ClosedReplayTrade>[]) => (moreColumns ? columns : [])
    const price = (n: number) => escapeHtml(opts.formatPrice(n))
    const columns: Column<ClosedReplayTrade>[] = [
      { head: 'Trade', cell: (t) => `<span class="rw-order-book__trade-id">T${t.tradeNum}</span> ${nameHtml(t)}` },
      ...extra([{ head: 'Opened', cls: FULL, cell: (t) => escapeHtml(formatObDateTime(t.entryTime)) }]),
      {
        head: 'Closed',
        cls: FULL,
        cell: (t) =>
          `<button type="button" class="rw-order-book__link" data-rw-ob-mark="${t.tradeNum}" title="Mark this trade on the chart" aria-pressed="${highlightedTrade === t.tradeNum}">${escapeHtml(formatObDateTime(t.exitTime))}</button>`,
      },
      ...extra([{ head: 'Lots', cell: (t) => lots(t.qty) }]),
      { head: 'Entry', cell: (t) => price(t.entryPrice) },
      { head: 'Exit', cell: (t) => price(t.exitPrice) },
      ...extra([
        { head: 'Initial SL', cell: (t) => naPrice(t.initialStopLoss, opts.formatPrice) },
        { head: 'Max TP', cell: (t) => naPrice(t.maxTakeProfit, opts.formatPrice) },
        { head: 'Max RR', cell: (t) => (t.maxRiskReward == null ? 'None' : `${t.maxRiskReward.toFixed(2)}R`) },
        { head: 'Commission', cell: (t) => escapeHtml(opts.formatMoney(t.commission ?? 0)) },
      ]),
      { head: 'Why it closed', cls: FULL, cell: (t) => EXIT_REASON[t.exitReason] ?? '' },
      { head: 'Result', cls: FULL, cell: (t) => pnlHtml(t.pnl, closedTradeR(t)) },
      {
        head: 'Journal',
        cls: FULL,
        cell: (t) =>
          `<button type="button" class="rw-order-book__journal-btn" data-rw-ob-journal="${t.tradeNum}" title="Open journal" aria-label="Open journal for trade ${t.tradeNum}">${RW_JOURNAL_ICON_SVG}</button>`,
      },
    ]
    return (
      tableHtml(
        columns,
        rows,
        (t) => `data-rw-ob-trade="${t.tradeNum}"${highlightedTrade === t.tradeNum ? ' class="rw-order-book__row--marked"' : ''}`,
      ) + pagerHtml(pages)
    )
  }

  function pagerHtml(pages: number): string {
    if (pages <= 1) return ''
    const prevDisabled = page <= 1 ? 'disabled' : ''
    const nextDisabled = page >= pages ? 'disabled' : ''
    const pageOpts = Array.from({ length: pages }, (_, i) => {
      const n = i + 1
      return `<option value="${n}"${n === page ? ' selected' : ''}>${n}</option>`
    }).join('')
    return `<div class="rw-order-book__pager">
      <div class="rw-order-book__pager-nav">
        <button type="button" class="rw-order-book__page-btn" data-rw-ob-page="prev" ${prevDisabled} aria-label="Previous page">${icons.chartNavLeft}</button>
        <label class="rw-order-book__pager-page">
          <select data-rw-ob-page-jump aria-label="Page">${pageOpts}</select>
          <span>of ${pages}</span>
        </label>
        <button type="button" class="rw-order-book__page-btn" data-rw-ob-page="next" ${nextDisabled} aria-label="Next page">${icons.chartNavRight}</button>
      </div>
    </div>`
  }

  function paintTabs() {
    const counts = {
      open: last.positions.length,
      pending: last.pendingOrders.length,
      closed: last.closedTrades.length,
    }
    tabsEl.querySelectorAll<HTMLButtonElement>('[data-rw-ob-tab]').forEach((btn) => {
      const on = btn.dataset.rwObTab === tab
      btn.setAttribute('aria-selected', on ? 'true' : 'false')
      const count = btn.querySelector('.rw-order-book__count')
      if (count) count.textContent = String(counts[btn.dataset.rwObTab as OrderBookTab])
    })
  }

  function fullRender() {
    paintTabs()
    const table =
      tab === 'open' ? renderOpen() : tab === 'pending' ? renderPending() : renderClosed()
    const wrapEnd = table.indexOf('</table>')
    const markup = wrapEnd >= 0 ? table.slice(0, wrapEnd + 8) : table
    const pager = wrapEnd >= 0 ? table.slice(wrapEnd + 8) : ''
    headEl.innerHTML = tab === 'closed' && last.closedTrades.length ? resultsHtml() : ''
    bodyEl.innerHTML = markup
    footEl.innerHTML = pager
    lastSig = signature(last)
  }

  function patchUnrealized() {
    last.positions.forEach((pos) => {
      const cell = bodyEl.querySelector(`[data-rw-ob-upnl="${CSS.escape(pos.id)}"]`)
      if (!cell) return
      cell.innerHTML = positionResultHtml(pos)
    })
  }

  function sync(data: OrderBookSyncInput) {
    last = data
    const pages = Math.max(1, Math.ceil(currentRows() / ROWS_PER_PAGE) || 1)
    if (page > pages) page = pages
    const sig = signature(data)
    if (sig === lastSig) {
      if (tab === 'open') patchUnrealized()
      return
    }
    fullRender()
  }

  function onRootClick(ev: Event) {
    const t = ev.target as HTMLElement | null
    if (!t) return
    const tabBtn = t.closest<HTMLElement>('[data-rw-ob-tab]')
    if (tabBtn?.dataset.rwObTab) {
      const next = tabBtn.dataset.rwObTab as OrderBookTab
      if (next !== tab) {
        tab = next
        page = 1
        fullRender()
      }
      opts.onTabPicked?.(next)
      return
    }
    const viz = t.closest<HTMLElement>('[data-rw-ob-viz]')?.dataset.rwObViz
    if (viz === 'drawing' || viz === 'arrows') {
      historicalVizMode = viz
      saveHistoricalVizMode()
      if (highlightedTrade != null) opts.onHighlightTrade?.(highlightedTrade, viz)
      fullRender()
      return
    }
    if (t.closest('[data-rw-ob-columns]')) {
      moreColumns = !moreColumns
      fullRender()
      return
    }
    const half = t.closest<HTMLElement>('[data-rw-ob-half]')?.dataset.rwObHalf
    if (half) return opts.onCloseHalf(half)
    const entry = t.closest<HTMLElement>('[data-rw-ob-entry]')?.dataset.rwObEntry
    if (entry) return opts.onStopToEntry(entry)
    const closeBtn = t.closest<HTMLElement>('[data-rw-ob-close]')
    if (closeBtn?.dataset.rwObClose) {
      opts.onClosePosition(closeBtn.dataset.rwObClose)
      return
    }
    const cancelBtn = t.closest<HTMLElement>('[data-rw-ob-cancel]')
    if (cancelBtn?.dataset.rwObCancel) {
      opts.onCancelPendingOrder(cancelBtn.dataset.rwObCancel)
      return
    }
    const mark = t.closest<HTMLElement>('[data-rw-ob-mark]')
    if (mark?.dataset.rwObMark) {
      const tradeNum = Number(mark.dataset.rwObMark)
      const clearing = highlightedTrade === tradeNum
      highlightedTrade = clearing ? null : tradeNum
      // No replay seek here: rewinding the cursor would drop the very candles the
      // highlight spans. The chart pans to the trade instead.
      opts.onHighlightTrade?.(highlightedTrade, historicalVizMode)
      fullRender()
      return
    }
    const jump = t.closest<HTMLElement>('[data-rw-ob-jump]')
    if (jump?.dataset.rwObJump) {
      const sec = Number(jump.dataset.rwObJump)
      if (Number.isFinite(sec)) opts.onJumpToTime(sec)
      return
    }
    const journal = t.closest<HTMLElement>('[data-rw-ob-journal]')
    if (journal?.dataset.rwObJournal) {
      opts.onOpenJournal(Number(journal.dataset.rwObJournal))
      return
    }
    const pageBtn = t.closest<HTMLElement>('[data-rw-ob-page]')
    if (pageBtn?.dataset.rwObPage) {
      if (pageBtn.hasAttribute('disabled')) return
      page += pageBtn.dataset.rwObPage === 'next' ? 1 : -1
      fullRender()
      return
    }
  }

  function onChange(ev: Event) {
    const t = ev.target as HTMLElement | null
    if (!t) return
    if (t.matches('[data-rw-ob-page-jump]')) {
      page = Math.max(1, Number((t as HTMLSelectElement).value) || 1)
      fullRender()
      return
    }
  }

  root.addEventListener('click', onRootClick)
  tabsEl.addEventListener('click', onRootClick)
  root.addEventListener('change', onChange)

  fullRender()

  return {
    sync,
    selectTab(next: OrderBookTab) {
      tab = next
      page = 1
      fullRender()
    },
    destroy() {
      root.removeEventListener('click', onRootClick)
      root.removeEventListener('change', onChange)
      tabsEl.removeEventListener('click', onRootClick)
    },
  }
}
