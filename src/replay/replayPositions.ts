import { quoteToUsd, type ReplayInstrumentSizing } from './replayInstrumentSizing'

export type PositionDirection = 'long' | 'short'

export type ReplayExitReason = 'manual' | 'take_profit' | 'stop_loss'

export type PendingOrderKind = 'limit' | 'stop'

export type TakeProfitTarget = {
  id: string
  price: number
  percent: number
  filled?: boolean
}

export type OpenPosition = {
  id: string
  direction: PositionDirection
  qty: number
  initialQty?: number
  realizedPnL?: number
  entryPrice: number
  entryTime: number
  /** Wall-clock ms timestamp (Date.now()) captured when the position was opened. */
  entryRealTime?: number
  /** How the position was entered: straight market fill, or a filled limit/stop order. */
  entryKind?: 'market' | 'limit' | 'stop'
  /** The pending order filled at a bar's open, so that whole bar came after the fill. */
  filledAtOpen?: boolean
  /** Last second already on the chart when a market order was placed. */
  seenThrough?: number
  takeProfit: number | null
  stopLoss: number | null
  takeProfitTargets?: TakeProfitTarget[]
  initialStopLoss?: number | null
  breakEvenTime?: number | null
  /**
   * Bar the level was placed on. The wick of that bar has already printed, so it must
   * not stop out / take profit a level the trader only just dragged into it.
   */
  stopLossSetTime?: number | null
  takeProfitSetTime?: number | null
  maxTakeProfit?: number
  contractSize?: number
  pipSize?: number
  marginRate?: number
  /** How the pair's quote currency converts to dollars; see `quoteToUsd`. */
  quoteUsd?: number | 'inverse'
  remainingMargin?: number
  marginAccounting?: boolean
  /** Commission for the whole trade, charged as it closes. */
  commission?: number
  autoBreakEven?: boolean
}

export type PendingOrder = {
  id: string
  direction: PositionDirection
  kind: PendingOrderKind
  qty: number
  triggerPrice: number
  createdTime: number
  /** Last second already on the chart when the order was placed. */
  seenThrough?: number
  stopLoss?: number | null
  takeProfit?: number | null
  takeProfitTargets?: TakeProfitTarget[]
  contractSize?: number
  pipSize?: number
  marginRate?: number
  quoteUsd?: number | 'inverse'
  autoBreakEven?: boolean
}

export type ReplayJournalScreenshotAlign = 'left' | 'center' | 'right'

/** Where a journal screenshot came from: a live chart capture, or a manually uploaded/pasted image. */
export type ReplayJournalScreenshotSource = 'chart' | 'upload'

export type ReplayJournalScreenshot = {
  src: string
  caption: string
  align: ReplayJournalScreenshotAlign
  showCaption: boolean
  source?: ReplayJournalScreenshotSource
  /** Original/generated file name shown in the lightbox, e.g. "TradingView_XAUUSD.png". */
  name?: string
}

export type ReplayJournalVoiceNote = {
  src: string
  /** Wall-clock ms timestamp (Date.now()) captured when the note was recorded/added.
   *  Missing for notes saved before this was tracked. */
  recordedAt?: number
}

export type ReplayJournalBackground =
  | 'default'
  | 'gray'
  | 'brown'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'pink'

export type ReplayJournalBlockType =
  | 'paragraph'
  | 'heading'
  | 'quote'
  | 'toggle'
  | 'numbered-list'
  | 'bullet-list'
  | 'check-list'
  | 'code'
  | 'divider'
  | 'table'
  | 'image'
  | 'video'
  | 'audio'
  | 'file'

export type ReplayJournalBlock = {
  id: string
  type: ReplayJournalBlockType
  text?: string
  level?: number
  checked?: boolean
  open?: boolean
  rows?: string[][]
  src?: string
  name?: string
  caption?: string
}

export type ReplayTradeJournal = {
  notes: string
  rating: string
  tags: string[]
  background?: ReplayJournalBackground
  screenshots?: Array<string | ReplayJournalScreenshot>
  blocks?: ReplayJournalBlock[]
  /** Quick-reflection tap-chips the trader selected for this trade (no free typing required). */
  reflectionWentWell?: string[]
  reflectionToImprove?: string[]
  /** Emotion tap-chips selected for this trade (constructive/destructive/neutral, mixed together). */
  emotions?: string[]
  /** Recorded/uploaded voice-note clips, stored as playable audio data URLs. */
  voiceNotes?: Array<string | ReplayJournalVoiceNote>
  /** Short free-text summary of the trade, separate from the optional detailed note. */
  summary?: string
  updatedAt: number
}

export function normalizeJournalScreenshots(
  list?: Array<string | ReplayJournalScreenshot>,
): ReplayJournalScreenshot[] {
  return (list ?? []).flatMap((item) => {
    if (typeof item === 'string') {
      return item ? [{ src: item, caption: '', align: 'left' as const, showCaption: true, source: 'upload' as const, name: undefined }] : []
    }
    if (!item?.src) return []
    return [
      {
        src: item.src,
        caption: item.caption ?? '',
        align: item.align === 'center' || item.align === 'right' ? item.align : 'left',
        showCaption: item.showCaption !== false,
        source: item.source === 'chart' ? 'chart' : ('upload' as const),
        name: item.name,
      },
    ]
  })
}

export function normalizeJournalVoiceNotes(
  list?: Array<string | ReplayJournalVoiceNote>,
): ReplayJournalVoiceNote[] {
  return (list ?? []).flatMap((item) => {
    if (typeof item === 'string') {
      return item ? [{ src: item, recordedAt: undefined }] : []
    }
    if (!item?.src) return []
    return [{ src: item.src, recordedAt: typeof item.recordedAt === 'number' ? item.recordedAt : undefined }]
  })
}

export function normalizeJournalBlocks(list?: ReplayJournalBlock[]): ReplayJournalBlock[] {
  if (!Array.isArray(list)) return []
  return list.flatMap((block) => {
    if (!block?.id || !block.type) return []
    const normalized: ReplayJournalBlock = {
      ...block,
      id: String(block.id),
      text: typeof block.text === 'string' ? block.text : '',
    }
    if (block.type === 'table') {
      const rows = Array.isArray(block.rows)
        ? block.rows
            .filter(Array.isArray)
            .map((row) => row.map((cell) => String(cell ?? '')))
            .filter((row) => row.length)
        : []
      normalized.rows = rows.length ? rows : [['', ''], ['', '']]
    }
    return [normalized]
  })
}

export type ClosedReplayTrade = {
  tradeNum: number
  positionId: string
  direction: PositionDirection
  qty: number
  entryPrice: number
  exitPrice: number
  entryTime: number
  /** Wall-clock ms timestamp (Date.now()) captured when the position was opened. */
  entryRealTime?: number
  /** How the position was entered: straight market fill, or a filled limit/stop order. */
  entryKind?: 'market' | 'limit' | 'stop'
  exitTime: number
  /** Net of `commission`. */
  pnl: number
  commission?: number
  exitReason: ReplayExitReason
  initialStopLoss?: number | null
  maxTakeProfit?: number
  maxRiskReward?: number | null
  journal?: ReplayTradeJournal
}

export type ReplayAccountState = {
  cash: number
  realizedPnL: number
  positions: OpenPosition[]
  closedTrades: ClosedReplayTrade[]
  pendingOrders: PendingOrder[]
}

export type ReplayAccountSummary = ReplayAccountState & {
  unrealizedPnL: number
  equity: number
}

export type ReplayAccountPersisted = {
  cash: number
  realizedPnL: number
  positions: OpenPosition[]
  closedTrades: ClosedReplayTrade[]
  nextId: number
  pendingOrders?: PendingOrder[]
  nextPendingId?: number
}

export type BarRange = { high: number; low: number; open?: number }

export type ReplayEntryKind = 'market' | 'limit' | 'stop'

export type OpenPositionSetup = {
  stopLoss?: number | null
  takeProfit?: number | null
  takeProfitTargets?: TakeProfitTarget[]
  instrument?: ReplayInstrumentSizing
  autoBreakEven?: boolean
  entryKind?: ReplayEntryKind
}

function defaultTpSl(entry: number, direction: PositionDirection): { tp: number; sl: number } {
  const tpPct = 0.001
  const slPct = 0.0005
  if (direction === 'long') {
    return { tp: entry * (1 + tpPct), sl: entry * (1 - slPct) }
  }
  return { tp: entry * (1 - tpPct), sl: entry * (1 + slPct) }
}

export { defaultTpSl }

export type ReplayExitPriceKind = 'take_profit' | 'stop_loss'

export function isValidReplayExitPrice(
  direction: PositionDirection,
  kind: ReplayExitPriceKind,
  price: number,
  currentPrice: number,
): boolean {
  if (!Number.isFinite(price) || !Number.isFinite(currentPrice)) return false
  if (direction === 'long') {
    return kind === 'take_profit' ? price > currentPrice : price < currentPrice
  }
  return kind === 'take_profit' ? price < currentPrice : price > currentPrice
}

export function isValidPendingOrderPrice(
  direction: PositionDirection,
  kind: PendingOrderKind,
  price: number,
  currentPrice: number,
): boolean {
  if (!Number.isFinite(price) || !Number.isFinite(currentPrice)) return false
  if (direction === 'long') return kind === 'limit' ? price < currentPrice : price > currentPrice
  return kind === 'limit' ? price > currentPrice : price < currentPrice
}

export function positionUnrealized(pos: OpenPosition, markPrice: number): number {
  const multiplier = (pos.contractSize ?? 1) * quoteToUsd(pos.quoteUsd, markPrice)
  if (pos.direction === 'long') return (markPrice - pos.entryPrice) * pos.qty * multiplier
  return (pos.entryPrice - markPrice) * pos.qty * multiplier
}

/**
 * Bid/ask around a mid price (synthetic spread for replay fills). Forex pairs get one pip:
 * a flat 0.02 is 200 pips on EURUSD, which put a new 1 lot trade $1,000 down at once.
 */
export function bidAskAround(
  px: number,
  sizing?: Pick<ReplayInstrumentSizing, 'contractSize' | 'pipSize'>,
): { bid: number; ask: number; spread: number } {
  const spread =
    sizing?.contractSize === 100_000
      ? sizing.pipSize
      : Math.max(Math.min(0.02, px * 0.0007), px * 0.00004)
  return { bid: px - spread / 2, ask: px + spread / 2, spread }
}

/**
 * Mark-to-market price (FXReplay-style):
 * long → bid, short → ask. Using the same mid/close for fill AND mark always
 * yields 0 points at entry; opposite-side quotes produce the non-zero points chip.
 */
export function positionMarkPrice(
  direction: PositionDirection,
  bid: number,
  ask: number,
): number {
  return direction === 'long' ? bid : ask
}

function resultInR(
  pnl: number,
  trade: { entryPrice: number; initialStopLoss?: number | null },
  size: number,
): number | null {
  if (trade.initialStopLoss == null) return null
  const risk = Math.abs(trade.entryPrice - trade.initialStopLoss) * size
  return risk > 0 ? pnl / risk : null
}

/**
 * R of a closed trade from its prices alone, less its share of commission. Works for trades
 * saved before the contract size was kept with them.
 */
export function closedTradeR(t: ClosedReplayTrade): number | null {
  const move = t.direction === 'long' ? t.exitPrice - t.entryPrice : t.entryPrice - t.exitPrice
  const r = resultInR(move, t, 1)
  const gross = t.pnl + (t.commission ?? 0)
  return r == null ? null : gross !== 0 && t.commission ? r * (t.pnl / gross) : r
}

/** Result in dollars if every target still waiting is reached, or null when there is none. */
export function positionRewardUsd(pos: OpenPosition): number | null {
  const long = pos.direction === 'long'
  const targets = (pos.takeProfitTargets ?? [])
    .filter((target) => !target.filled)
    .sort((a, b) => (long ? a.price - b.price : b.price - a.price))
  if (!targets.length) return pos.takeProfit == null ? null : positionUnrealized(pos, pos.takeProfit)
  let left = pos.qty
  let total = 0
  targets.forEach((target, i) => {
    const share = normalizeReplayQty(((pos.initialQty ?? pos.qty) * target.percent) / 100)
    const qty = i === targets.length - 1 ? left : Math.min(left, share)
    total += positionUnrealized({ ...pos, qty }, target.price)
    left -= qty
  })
  return total
}

export function positionPoints(pos: OpenPosition, markPrice: number): number {
  const raw = pos.direction === 'long' ? markPrice - pos.entryPrice : pos.entryPrice - markPrice
  const pipSize = pos.pipSize ?? 0.001
  return Math.round(raw / pipSize)
}

export function longOrderCost(
  qty: number,
  ask: number,
  contractSize = 1,
  marginRate = 1,
): number {
  const q = normalizeReplayQty(qty)
  return q * ask * contractSize * marginRate
}

export function shortOrderMargin(
  qty: number,
  bid: number,
  contractSize = 1,
  marginRate = 0.05,
): number {
  const q = normalizeReplayQty(qty)
  return q * bid * contractSize * marginRate
}

/** Dollars set aside to hold an order of this size; the same for buys and sells. */
export function orderMarginUsd(
  qty: number,
  price: number,
  sizing: Pick<ReplayInstrumentSizing, 'contractSize' | 'marginRate' | 'quoteUsd'>,
): number {
  return longOrderCost(
    qty,
    price,
    sizing.contractSize * quoteToUsd(sizing.quoteUsd, price),
    sizing.marginRate,
  )
}

export function normalizeReplayQty(qty: number): number {
  if (!Number.isFinite(qty)) return 0.01
  return Math.max(0.01, Math.round(qty * 100) / 100)
}

function clonePositions(list: OpenPosition[]): OpenPosition[] {
  return list.map((p) => ({
    ...p,
    takeProfitTargets: (p.takeProfitTargets ?? []).map((target) => ({ ...target })),
    initialStopLoss: p.initialStopLoss ?? null,
    breakEvenTime: Number.isFinite(p.breakEvenTime) ? p.breakEvenTime : null,
    maxTakeProfit: Number.isFinite(p.maxTakeProfit) ? p.maxTakeProfit : p.entryPrice,
    initialQty: Number.isFinite(p.initialQty) ? p.initialQty : p.qty,
    realizedPnL: Number.isFinite(p.realizedPnL) ? p.realizedPnL : 0,
  }))
}

function cloneClosedTrades(list: ClosedReplayTrade[]): ClosedReplayTrade[] {
  return list.map((trade) => ({
    ...trade,
    journal: trade.journal
      ? {
          ...trade.journal,
          tags: [...trade.journal.tags],
          screenshots: normalizeJournalScreenshots(trade.journal.screenshots),
          blocks: normalizeJournalBlocks(trade.journal.blocks),
          reflectionWentWell: trade.journal.reflectionWentWell ? [...trade.journal.reflectionWentWell] : undefined,
          reflectionToImprove: trade.journal.reflectionToImprove ? [...trade.journal.reflectionToImprove] : undefined,
          emotions: trade.journal.emotions ? [...trade.journal.emotions] : undefined,
          voiceNotes: trade.journal.voiceNotes ? normalizeJournalVoiceNotes(trade.journal.voiceNotes) : undefined,
        }
      : undefined,
  }))
}

function clonePendingOrders(list: PendingOrder[]): PendingOrder[] {
  return list.map((order) => ({
    ...order,
    takeProfitTargets: (order.takeProfitTargets ?? []).map((target) => ({ ...target })),
  }))
}

export function createReplayAccount(
  initialCash: number,
  restored?: ReplayAccountPersisted | null,
  instrument?: ReplayInstrumentSizing,
  /** Commission for one trade, read when the trade opens. */
  commissionPerTrade: () => number = () => 0,
) {
  const defaultInstrument = instrument ?? { contractSize: 1, pipSize: 0.001, marginRate: 0.05 }
  let cash = restored?.cash ?? initialCash
  let realizedPnL = restored?.realizedPnL ?? 0
  const positions: OpenPosition[] = clonePositions(restored?.positions ?? [])
  const closedTrades: ClosedReplayTrade[] = cloneClosedTrades(restored?.closedTrades ?? [])
  const pendingOrders: PendingOrder[] = clonePendingOrders(restored?.pendingOrders ?? [])
  let nextId = restored?.nextId ?? 1
  let nextPendingId = restored?.nextPendingId ?? 1
  /** Last second the trader has seen — stamps orders and levels placed between bars. */
  let lastSeen = 0

  function getPositions(): OpenPosition[] {
    return clonePositions(positions)
  }

  function getClosedTrades(): ClosedReplayTrade[] {
    return cloneClosedTrades(closedTrades)
  }

  function getPendingOrders(): PendingOrder[] {
    return clonePendingOrders(pendingOrders)
  }

  function getPersisted(): ReplayAccountPersisted {
    return {
      cash,
      realizedPnL,
      positions: clonePositions(positions),
      closedTrades: getClosedTrades(),
      nextId,
      pendingOrders: getPendingOrders(),
      nextPendingId,
    }
  }

  function resetAccount() {
    cash = initialCash
    realizedPnL = 0
    positions.length = 0
    closedTrades.length = 0
    pendingOrders.length = 0
    nextId = 1
    nextPendingId = 1
  }

  function summary(markPrice: number, bidAsk?: { bid: number; ask: number }): ReplayAccountSummary {
    const unrealizedPnL = positions.reduce((a, p) => {
      const mark = bidAsk ? positionMarkPrice(p.direction, bidAsk.bid, bidAsk.ask) : markPrice
      return a + positionUnrealized(p, mark)
    }, 0)
    const reservedMargin = positions.reduce(
      (sum, position) =>
        sum + (position.marginAccounting ? Math.max(0, position.remainingMargin ?? 0) : 0),
      0,
    )
    return {
      cash,
      realizedPnL,
      positions: clonePositions(positions),
      closedTrades: getClosedTrades(),
      pendingOrders: getPendingOrders(),
      unrealizedPnL,
      equity: cash + reservedMargin + unrealizedPnL,
    }
  }

  function openLong(
    qty: number,
    ask: number,
    time: number,
    setup: OpenPositionSetup = {},
  ): OpenPosition | null {
    const q = normalizeReplayQty(qty)
    const sizing = setup.instrument ?? defaultInstrument
    const marginAccounting = instrument != null || setup.instrument != null
    const cost = longOrderCost(
      q,
      ask,
      sizing.contractSize * quoteToUsd(sizing.quoteUsd, ask),
      marginAccounting ? sizing.marginRate : 1,
    )
    if (cost > cash) return null
    const pos: OpenPosition = {
      id: String(nextId++),
      direction: 'long',
      qty: q,
      initialQty: q,
      realizedPnL: 0,
      entryPrice: ask,
      entryTime: time,
      entryRealTime: Date.now(),
      entryKind: setup.entryKind ?? 'market',
      seenThrough:
        (setup.entryKind ?? 'market') === 'market' ? Math.max(lastSeen, time) : undefined,
      takeProfit: setup.takeProfit ?? null,
      stopLoss: setup.stopLoss ?? null,
      takeProfitTargets: (setup.takeProfitTargets ?? []).map((target) => ({ ...target })),
      initialStopLoss: setup.stopLoss ?? null,
      breakEvenTime: null,
      stopLossSetTime: setup.stopLoss != null ? time : null,
      takeProfitSetTime:
        setup.takeProfit != null || (setup.takeProfitTargets?.length ?? 0) > 0 ? time : null,
      maxTakeProfit: ask,
      contractSize: sizing.contractSize,
      pipSize: sizing.pipSize,
      marginRate: sizing.marginRate,
      quoteUsd: sizing.quoteUsd,
      commission: commissionPerTrade(),
      remainingMargin: cost,
      marginAccounting,
      autoBreakEven: setup.autoBreakEven === true,
    }
    cash -= cost
    positions.push(pos)
    return pos
  }

  function openShort(
    qty: number,
    bid: number,
    time: number,
    setup: OpenPositionSetup = {},
  ): OpenPosition | null {
    const q = normalizeReplayQty(qty)
    const sizing = setup.instrument ?? defaultInstrument
    const marginAccounting = instrument != null || setup.instrument != null
    const margin = shortOrderMargin(
      q,
      bid,
      sizing.contractSize * quoteToUsd(sizing.quoteUsd, bid),
      sizing.marginRate,
    )
    if (margin > cash) return null
    const pos: OpenPosition = {
      id: String(nextId++),
      direction: 'short',
      qty: q,
      initialQty: q,
      realizedPnL: 0,
      entryPrice: bid,
      entryTime: time,
      entryRealTime: Date.now(),
      entryKind: setup.entryKind ?? 'market',
      seenThrough:
        (setup.entryKind ?? 'market') === 'market' ? Math.max(lastSeen, time) : undefined,
      takeProfit: setup.takeProfit ?? null,
      stopLoss: setup.stopLoss ?? null,
      takeProfitTargets: (setup.takeProfitTargets ?? []).map((target) => ({ ...target })),
      initialStopLoss: setup.stopLoss ?? null,
      breakEvenTime: null,
      stopLossSetTime: setup.stopLoss != null ? time : null,
      takeProfitSetTime:
        setup.takeProfit != null || (setup.takeProfitTargets?.length ?? 0) > 0 ? time : null,
      maxTakeProfit: bid,
      contractSize: sizing.contractSize,
      pipSize: sizing.pipSize,
      marginRate: sizing.marginRate,
      quoteUsd: sizing.quoteUsd,
      commission: commissionPerTrade(),
      remainingMargin: margin,
      marginAccounting,
      autoBreakEven: setup.autoBreakEven === true,
    }
    if (marginAccounting) cash -= margin
    else {
      cash += q * bid
      cash -= margin
    }
    positions.push(pos)
    return pos
  }

  function closePosition(
    id: string,
    exitPrice: number,
    meta?: { exitTime?: number; exitReason?: ReplayExitReason },
  ): ClosedReplayTrade | null {
    const pos = positions.find((item) => item.id === id)
    if (!pos) return null
    return closePartialPosition(id, pos.qty, exitPrice, meta)
  }

  function closePartialPosition(
    id: string,
    closeQty: number,
    exitPrice: number,
    meta?: { exitTime?: number; exitReason?: ReplayExitReason },
  ): ClosedReplayTrade | null {
    const idx = positions.findIndex((p) => p.id === id)
    if (idx < 0) return null
    const pos = positions[idx]!
    const qty = Math.min(pos.qty, Math.max(0, closeQty))
    if (!(qty > 0) || !Number.isFinite(qty)) return null
    // Closing in parts must not charge the commission more than once.
    const initialQty = pos.initialQty ?? pos.qty
    const commission = initialQty > 0 ? (pos.commission ?? 0) * Math.min(1, qty / initialQty) : 0
    const pnl = positionUnrealized({ ...pos, qty }, exitPrice) - commission
    if (pos.marginAccounting) {
      const marginBefore = Math.max(0, pos.remainingMargin ?? 0)
      const marginRelease = pos.qty > 0 ? marginBefore * (qty / pos.qty) : marginBefore
      cash += marginRelease + pnl
      pos.remainingMargin = Math.max(0, marginBefore - marginRelease)
    } else if (pos.direction === 'long') {
      cash += qty * exitPrice - commission
    } else {
      cash -= qty * exitPrice
      cash += qty * pos.entryPrice * 0.05 - commission
    }
    realizedPnL += pnl
    pos.realizedPnL = (pos.realizedPnL ?? 0) + pnl
    pos.qty = Math.max(0, Math.round((pos.qty - qty) * 1e8) / 1e8)
    if (pos.qty <= 1e-9) positions.splice(idx, 1)
    const trade: ClosedReplayTrade = {
      // Counting would reuse a number after an earlier trade was deleted.
      tradeNum: closedTrades.reduce((m, x) => Math.max(m, x.tradeNum), 0) + 1,
      positionId: pos.id,
      direction: pos.direction,
      qty,
      entryPrice: pos.entryPrice,
      exitPrice,
      entryTime: pos.entryTime,
      entryRealTime: pos.entryRealTime,
      entryKind: pos.entryKind ?? 'market',
      exitTime: meta?.exitTime ?? Math.floor(Date.now() / 1000),
      pnl,
      commission,
      exitReason: meta?.exitReason ?? 'manual',
      initialStopLoss: pos.initialStopLoss ?? null,
      maxTakeProfit: pos.maxTakeProfit ?? pos.entryPrice,
      maxRiskReward: maxRiskReward(pos),
    }
    closedTrades.push(trade)
    return trade
  }

  function setTakeProfit(id: string, tp: number | null) {
    const pos = positions.find((p) => p.id === id)
    if (!pos) return
    pos.takeProfit = tp
    pos.takeProfitTargets = []
    pos.takeProfitSetTime = tp == null ? null : Math.max(lastSeen, pos.entryTime)
  }

  function setStopLoss(id: string, sl: number | null) {
    const pos = positions.find((p) => p.id === id)
    if (!pos) return
    pos.stopLoss = sl
    if (sl != null && pos.initialStopLoss == null) pos.initialStopLoss = sl
    pos.stopLossSetTime = sl == null ? null : Math.max(lastSeen, pos.entryTime)
  }

  function setAutoBreakEven(id: string, enabled: boolean) {
    const pos = positions.find((p) => p.id === id)
    if (pos) pos.autoBreakEven = enabled
  }

  /** Attach or clear the bracket levels a working order carries into its fill. */
  function setPendingTakeProfit(id: string, tp: number | null): boolean {
    const order = pendingOrders.find((item) => item.id === id)
    if (!order) return false
    order.takeProfit = tp
    order.takeProfitTargets = []
    return true
  }

  function setPendingStopLoss(id: string, sl: number | null): boolean {
    const order = pendingOrders.find((item) => item.id === id)
    if (!order) return false
    order.stopLoss = sl
    if (sl == null) order.autoBreakEven = false
    return true
  }

  function updateTradeJournal(tradeNum: number, journal: ReplayTradeJournal): boolean {
    const trade = closedTrades.find((item) => item.tradeNum === tradeNum)
    if (!trade) return false
    trade.journal = {
      notes: journal.notes,
      rating: journal.rating,
      tags: [...journal.tags],
      screenshots: normalizeJournalScreenshots(journal.screenshots),
      blocks: normalizeJournalBlocks(journal.blocks),
      reflectionWentWell: journal.reflectionWentWell ? [...journal.reflectionWentWell] : undefined,
      reflectionToImprove: journal.reflectionToImprove ? [...journal.reflectionToImprove] : undefined,
      emotions: journal.emotions ? [...journal.emotions] : undefined,
      voiceNotes: journal.voiceNotes ? normalizeJournalVoiceNotes(journal.voiceNotes) : undefined,
      summary: journal.summary,
      updatedAt: journal.updatedAt,
    }
    return true
  }

  function maxRiskReward(pos: OpenPosition): number | null {
    const sl = pos.initialStopLoss
    if (sl == null) return null
    const risk = Math.abs(pos.entryPrice - sl)
    if (!(risk > 0)) return null
    const best = pos.maxTakeProfit ?? pos.entryPrice
    const favorable =
      pos.direction === 'long' ? Math.max(0, best - pos.entryPrice) : Math.max(0, pos.entryPrice - best)
    return favorable / risk
  }

  function updateExcursions(barTime: number, markPrice: number, range: BarRange) {
    if (!Number.isFinite(range.high) || !Number.isFinite(range.low)) return
    for (const pos of positions) {
      if (!isLive(pos, barTime)) continue
      const current = pos.maxTakeProfit ?? pos.entryPrice
      const after = wicksAfterEntry(pos, barTime).favorable
      pos.maxTakeProfit =
        pos.direction === 'long'
          ? Math.max(current, after ? range.high : markPrice)
          : Math.min(current, after ? range.low : markPrice)
    }
  }

  /** Everything up to `endSec` is on the chart: orders and levels set now only act after it. */
  function setSeenThrough(endSec: number) {
    if (Number.isFinite(endSec)) lastSeen = endSec - 1
  }

  function placePendingOrder(input: {
    direction: PositionDirection
    kind: PendingOrderKind
    qty: number
    triggerPrice: number
    currentPrice: number
    createdTime: number
    stopLoss?: number | null
    takeProfit?: number | null
    takeProfitTargets?: TakeProfitTarget[]
    instrument?: ReplayInstrumentSizing
    autoBreakEven?: boolean
  }): PendingOrder | null {
    const qty = normalizeReplayQty(input.qty)
    const orderInstrument = input.instrument ?? defaultInstrument
    if (!isValidPendingOrderPrice(input.direction, input.kind, input.triggerPrice, input.currentPrice)) {
      return null
    }
    const required =
      input.direction === 'long'
        ? longOrderCost(
            qty,
            input.triggerPrice,
            orderInstrument.contractSize * quoteToUsd(orderInstrument.quoteUsd, input.triggerPrice),
            instrument || input.instrument ? orderInstrument.marginRate : 1,
          )
        : shortOrderMargin(
            qty,
            input.triggerPrice,
            orderInstrument.contractSize * quoteToUsd(orderInstrument.quoteUsd, input.triggerPrice),
            orderInstrument.marginRate,
          )
    if (required > cash) return null
    const order: PendingOrder = {
      id: `pending-${nextPendingId++}`,
      direction: input.direction,
      kind: input.kind,
      qty,
      triggerPrice: input.triggerPrice,
      createdTime: input.createdTime,
      seenThrough: Math.max(lastSeen, input.createdTime),
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      takeProfitTargets: (input.takeProfitTargets ?? []).map((target) => ({ ...target })),
      contractSize: orderInstrument.contractSize,
      pipSize: orderInstrument.pipSize,
      marginRate: orderInstrument.marginRate,
      quoteUsd: orderInstrument.quoteUsd,
      autoBreakEven: input.autoBreakEven === true,
    }
    pendingOrders.push(order)
    return { ...order }
  }

  function cancelPendingOrder(id: string): boolean {
    const idx = pendingOrders.findIndex((order) => order.id === id)
    if (idx < 0) return false
    pendingOrders.splice(idx, 1)
    return true
  }

  function processPendingFills(
    barTime: number,
    markPrice: number,
    range?: BarRange,
  ): { filled: OpenPosition[]; cancelled: PendingOrder[] } {
    if (Number.isFinite(barTime)) lastSeen = barTime
    const high = Number.isFinite(range?.high) ? range!.high : markPrice
    const low = Number.isFinite(range?.low) ? range!.low : markPrice
    const open = Number.isFinite(range?.open) ? range!.open : undefined
    const filled: OpenPosition[] = []
    const cancelled: PendingOrder[] = []
    for (const order of [...pendingOrders]) {
      if (barTime <= (order.seenThrough ?? order.createdTime)) continue
      // Reached from above: a buy limit or a sell stop.
      const fromAbove = (order.direction === 'long') === (order.kind === 'limit')
      const trigger = order.triggerPrice
      const filledAtOpen = open != null && (fromAbove ? open <= trigger : open >= trigger)
      if (!filledAtOpen && !(fromAbove ? low <= trigger : high >= trigger)) continue
      // The bar opened past the order, so its own price never traded.
      const fillPrice = filledAtOpen ? open : trigger
      const setup: OpenPositionSetup = {
        stopLoss: order.stopLoss ?? null,
        takeProfit: order.takeProfit ?? null,
        takeProfitTargets: order.takeProfitTargets ?? [],
        autoBreakEven: order.autoBreakEven === true,
        entryKind: order.kind,
        instrument:
          instrument != null || order.contractSize != null
            ? {
                contractSize: order.contractSize ?? defaultInstrument.contractSize,
                pipSize: order.pipSize ?? defaultInstrument.pipSize,
                marginRate: order.marginRate ?? defaultInstrument.marginRate,
                quoteUsd: order.contractSize != null ? order.quoteUsd : defaultInstrument.quoteUsd,
              }
            : undefined,
      }
      const pos =
        order.direction === 'long'
          ? openLong(order.qty, fillPrice, barTime, setup)
          : openShort(order.qty, fillPrice, barTime, setup)
      if (pos) {
        pos.filledAtOpen = filledAtOpen
        // The bracket was waiting before this bar, so the part of it after the fill counts.
        pos.stopLossSetTime = null
        pos.takeProfitSetTime = null
      }
      cancelPendingOrder(order.id)
      if (pos) filled.push(pos)
      else cancelled.push(order)
    }
    return { filled, cancelled }
  }

  /**
   * Which wicks of this bar came after the trade opened. A limit is reached from its own far
   * side, so anything beyond it on the losing side is later; a stop is the mirror of that. The
   * other wick may have printed before the fill, so it proves nothing.
   */
  function wicksAfterEntry(pos: OpenPosition, barTime: number): { adverse: boolean; favorable: boolean } {
    if (barTime !== pos.entryTime || pos.filledAtOpen) return { adverse: true, favorable: true }
    return { adverse: pos.entryKind === 'limit', favorable: pos.entryKind === 'stop' }
  }

  /** False for bars the trader had already seen when the trade opened. */
  function isLive(pos: OpenPosition, barTime: number): boolean {
    if (pos.seenThrough != null) return barTime > pos.seenThrough
    return (pos.entryKind ?? 'market') === 'market' ? barTime > pos.entryTime : barTime >= pos.entryTime
  }

  /**
   * Move eligible stops to entry once price reaches 1R. If the same OHLC bar also
   * touches the original stop, leave it unchanged so the existing SL-first rule
   * remains deterministic.
   */
  function processBreakEven(barTime: number, markPrice: number, range: BarRange): string[] {
    if (!Number.isFinite(range.high) || !Number.isFinite(range.low)) return []
    const moved: string[] = []
    for (const pos of positions) {
      if (!pos.autoBreakEven || !isLive(pos, barTime)) continue
      const long = pos.direction === 'long'
      const initialStop = pos.initialStopLoss
      const currentStop = pos.stopLoss
      if (initialStop == null || currentStop == null) continue
      // A stop already at entry or better must never be loosened.
      if (long ? currentStop >= pos.entryPrice : currentStop <= pos.entryPrice) continue
      const risk = Math.abs(pos.entryPrice - initialStop)
      if (!(risk > 0)) continue

      const wicks = wicksAfterEntry(pos, barTime)
      const worst = wicks.adverse ? (long ? range.low : range.high) : markPrice
      const best = wicks.favorable ? (long ? range.high : range.low) : markPrice
      if (long ? worst <= currentStop : worst >= currentStop) continue
      if (long ? best < pos.entryPrice + risk : best > pos.entryPrice - risk) continue
      pos.stopLoss = pos.entryPrice
      pos.breakEvenTime = barTime
      moved.push(pos.id)
    }
    return moved
  }

  /** Close every target price reached. `openPrice` is set when the bar opened beyond them. */
  function takeTargets(
    pos: OpenPosition,
    reached: number,
    barTime: number,
    openPrice?: number,
  ): ClosedReplayTrade[] {
    const long = pos.direction === 'long'
    const touched = (price: number) => (long ? reached >= price : reached <= price)
    const meta = { exitTime: barTime, exitReason: 'take_profit' as const }
    const closed: ClosedReplayTrade[] = []
    const byDistance = (a: TakeProfitTarget, b: TakeProfitTarget) =>
      long ? a.price - b.price : b.price - a.price
    const targets = (pos.takeProfitTargets ?? []).filter((target) => !target.filled).sort(byDistance)
    if (!targets.length) {
      if (pos.takeProfit == null || !touched(pos.takeProfit)) return closed
      const trade = closePosition(pos.id, openPrice ?? pos.takeProfit, meta)
      if (trade) closed.push(trade)
      return closed
    }
    for (const target of targets) {
      if (!touched(target.price) || pos.qty <= 1e-9) continue
      target.filled = true
      const last = !(pos.takeProfitTargets ?? []).some((item) => !item.filled)
      const requested = last
        ? pos.qty
        : normalizeReplayQty(((pos.initialQty ?? pos.qty) * target.percent) / 100)
      const trade = closePartialPosition(
        pos.id,
        Math.min(pos.qty, requested),
        openPrice ?? target.price,
        meta,
      )
      if (trade) closed.push(trade)
    }
    pos.takeProfit = targets.find((target) => !target.filled)?.price ?? null
    return closed
  }

  /**
   * Auto-close when a bar tags TP/SL. A bar that opens beyond a level closes at its open: the
   * level itself never traded. When one bar touches both after that, SL wins.
   */
  function processExits(barTime: number, markPrice: number, range?: BarRange): ClosedReplayTrade[] {
    const high = Number.isFinite(range?.high) ? range!.high : markPrice
    const low = Number.isFinite(range?.low) ? range!.low : markPrice
    const open = Number.isFinite(range?.open) ? range!.open : undefined
    const closed: ClosedReplayTrade[] = []
    for (const pos of [...positions].reverse()) {
      if (!isLive(pos, barTime)) continue
      const long = pos.direction === 'long'
      const wicks = wicksAfterEntry(pos, barTime)
      // A level placed on this bar only reacts to price from here on: the bar's wick is
      // already history, so it must not retroactively hit a stop the trader just dragged.
      const slFresh =
        !wicks.adverse ||
        pos.breakEvenTime === barTime ||
        (pos.stopLossSetTime != null && pos.stopLossSetTime >= barTime)
      const tpFresh =
        !wicks.favorable || (pos.takeProfitSetTime != null && pos.takeProfitSetTime >= barTime)

      if (!tpFresh && open != null) {
        closed.push(...takeTargets(pos, open, barTime, open))
        if (pos.qty <= 1e-9) continue
      }

      const stop = pos.stopLoss
      const worst = slFresh ? markPrice : long ? low : high
      if (stop != null && (long ? worst <= stop : worst >= stop)) {
        const gapped = !slFresh && open != null && (long ? open < stop : open > stop)
        const trade = closePosition(pos.id, gapped ? open : stop, {
          exitTime: barTime,
          exitReason: 'stop_loss',
        })
        if (trade) closed.push(trade)
        continue
      }

      closed.push(...takeTargets(pos, tpFresh ? markPrice : long ? high : low, barTime))
    }
    return closed
  }

  return {
    getPositions,
    getClosedTrades,
    getPendingOrders,
    getPersisted,
    resetAccount,
    summary,
    openLong,
    openShort,
    closePosition,
    closePartialPosition,
    setTakeProfit,
    setStopLoss,
    setAutoBreakEven,
    updateTradeJournal,
    updateExcursions,
    setSeenThrough,
    placePendingOrder,
    setPendingTakeProfit,
    setPendingStopLoss,
    cancelPendingOrder,
    processPendingFills,
    processBreakEven,
    processExits,
  }
}
