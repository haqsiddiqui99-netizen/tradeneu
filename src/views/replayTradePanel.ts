import './replayTradePanel.css'
import {
  lotsForRiskAmount,
  riskAmountForLots,
  type ReplayInstrumentSizing,
} from '../replay/replayInstrumentSizing'
import {
  isValidPendingOrderPrice,
  orderMarginUsd,
  type PositionDirection,
} from '../replay/replayPositions'

export type TradePanelMarket = {
  symbol: string
  price: number
  sizing: ReplayInstrumentSizing
  equity: number
  /** Money not yet tied up in open trades. */
  cash: number
  /** Average candle size, used to suggest a first stop loss. */
  candleSize: number
}

/** What the trader has asked for, in chart prices. */
export type TradeTicket = {
  type: 'market' | 'limit' | 'stop'
  qty: number
  entry: number
  stopLoss: number | null
  takeProfit: number | null
}

export type TradePanelChallenge = {
  status: 'active' | 'passed' | 'failed'
  dayLeft: number
  dayLimit: number
  totalLeft: number
  totalLimit: number
  profitLeft: number
  profitGoal: number
}

type Prefs = { mode: 'risk' | 'lots'; risk: number; slOn: boolean; tpOn: boolean; hidden: boolean }

const PREFS_KEY = 'rw.tradePanel.v1'
const RISK_CHOICES = [0.5, 1, 2, 3]
/** Below this the panel is a sheet over the chart instead of a column beside it. */
const SHEET_QUERY = '(max-width: 999px)'

const ICON_HIDE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14M19 12H9M14 7l5 5-5 5"/></svg>'

function readPrefs(): Prefs {
  const base: Prefs = { mode: 'risk', risk: 1, slOn: true, tpOn: true, hidden: false }
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<Prefs>
    return {
      mode: saved.mode === 'lots' ? 'lots' : 'risk',
      risk: RISK_CHOICES.includes(Number(saved.risk)) ? Number(saved.risk) : base.risk,
      slOn: saved.slOn !== false,
      tpOn: saved.tpOn !== false,
      hidden: saved.hidden === true,
    }
  } catch {
    return base
  }
}

const floorLots = (n: number) => Math.floor(n * 100 + 1e-6) / 100

export type MountReplayTradePanelOpts = {
  /** The page root; the panel becomes a grid column of it. */
  root: HTMLElement
  /** Trade bar controls that move into the panel and stay the source of truth. */
  qtyInput: HTMLInputElement
  orderTypeSelect: HTMLSelectElement
  scalperButton: HTMLElement | null
  /** Button in the trade bar that shows the size and opens the panel. */
  openButton: HTMLButtonElement
  getMarket: () => TradePanelMarket | null
  /** Stop and target distances forced by Scalper mode, or null where it sets none. */
  getScalperDistances: (price: number) => { stop: number | null; target: number | null }
  getCommission: () => number
  formatPrice: (n: number) => string
  onOrder: (direction: PositionDirection) => void
  onMoreOptions: () => void
  onPreview: (direction: PositionDirection | null) => void
  onLayoutChange: () => void
}

export type ReplayTradePanel = ReturnType<typeof mountReplayTradePanel>

export function mountReplayTradePanel(opts: MountReplayTradePanelOpts) {
  const prefs = readPrefs()
  const sheet = window.matchMedia(SHEET_QUERY)
  let sheetOpen = false
  let entry: number | null = null
  let stopDistance = 0
  let targetDistance = 0
  let lots = 1
  let edited = false
  let suggestedFor = ''
  let challenge: TradePanelChallenge | null = null

  const el = document.createElement('aside')
  el.className = 'rw-tp'
  el.setAttribute('aria-label', 'Trade')
  const levelRow = (key: 'sl' | 'tp', label: string) => `
    <div class="rw-tp__row">
      <button type="button" class="rw-tp__switch" role="switch" data-tp-switch="${key}" aria-label="${label}"></button>
      <label for="rw-tp-${key}">${label}</label>
      <div class="rw-tp__field"><input id="rw-tp-${key}" inputmode="decimal" autocomplete="off" data-tp-distance="${key}" /><span data-tp-unit></span></div>
    </div>`
  el.innerHTML = `
    <div class="rw-tp__sheet-head"><strong>Trade settings</strong><button type="button" data-tp-close>Done</button></div>
    <section class="rw-tp__challenge" data-tp-challenge hidden aria-label="Prop challenge">
      <h3>Prop challenge <span data-tp-status></span></h3>
      ${(
        [
          ['day', 'Loss left today'],
          ['total', 'Total loss left'],
          ['goal', 'Profit left to pass'],
        ] as const
      )
        .map(
          ([key, label]) =>
            `<div class="rw-tp__limit" data-tp-limit="${key}"><span>${label}</span><b></b><i><u></u></i></div>`,
        )
        .join('')}
    </section>
    <div class="rw-tp__top">
      <div class="rw-tp__seg" role="group" aria-label="Order type">
        ${(['market', 'limit', 'stop'] as const)
          .map((type) => `<button type="button" data-tp-type="${type}">${type[0]!.toUpperCase()}${type.slice(1)}</button>`)
          .join('')}
      </div>
      <span data-tp-scalper-slot></span>
      <button type="button" class="rw-tp__hide" data-tp-hide title="Hide the trade panel" aria-label="Hide the trade panel">${ICON_HIDE}</button>
    </div>
    <div class="rw-tp__row" data-tp-entry-row hidden>
      <label for="rw-tp-entry" class="rw-tp__wide">Entry price</label>
      <div class="rw-tp__field"><input id="rw-tp-entry" inputmode="decimal" autocomplete="off" data-tp-entry /></div>
    </div>
    <div class="rw-tp__size">
      <div class="rw-tp__size-head"><strong>Size by</strong>
        <div class="rw-tp__seg" role="group" aria-label="Size by">
          <button type="button" data-tp-mode="risk">Risk</button>
          <button type="button" data-tp-mode="lots">Lots</button>
        </div>
      </div>
      <div class="rw-tp__chips" role="group" aria-label="Risk for each trade" data-tp-risks>
        ${RISK_CHOICES.map((r) => `<button type="button" data-tp-risk="${r}">${r}%</button>`).join('')}
      </div>
      <div class="rw-tp__row" data-tp-lots-row>
        <label for="rw-order-qty" class="rw-tp__wide">Lots</label>
        <div class="rw-tp__field" data-tp-lots-slot></div>
      </div>
    </div>
    ${levelRow('sl', 'Stop loss')}
    ${levelRow('tp', 'Take profit')}
    <p class="rw-tp__note" data-tp-note hidden></p>
    <div class="rw-tp__sum">
      <div><small>Lots</small><b data-tp-sum="lots"></b></div>
      <div><small>If wrong</small><b data-tp-sum="wrong"></b></div>
      <div><small>If right</small><b data-tp-sum="right"></b></div>
    </div>
    <p class="rw-tp__warn" data-tp-warn hidden></p>
    <p class="rw-tp__error" data-tp-error role="alert" hidden></p>
    <div class="rw-tp__go">
      <button type="button" class="rw-tp__buy" data-tp-order="long">Buy<small></small></button>
      <button type="button" class="rw-tp__sell" data-tp-order="short">Sell<small></small></button>
    </div>
    <button type="button" class="rw-tp__more" data-tp-more hidden title="Part targets and break-even">More options</button>`
  opts.root.appendChild(el)

  const q = <T extends HTMLElement>(selector: string) => el.querySelector(selector) as T
  const qa = (selector: string) => [...el.querySelectorAll<HTMLElement>(selector)]
  q('[data-tp-lots-slot]').appendChild(opts.qtyInput)
  if (opts.scalperButton) q('[data-tp-scalper-slot]').appendChild(opts.scalperButton)

  const stopInput = q<HTMLInputElement>('[data-tp-distance="sl"]')
  const targetInput = q<HTMLInputElement>('[data-tp-distance="tp"]')
  const entryInput = q<HTMLInputElement>('[data-tp-entry]')

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
    } catch {
      /* storage can be full or blocked */
    }
  }

  const usd = (n: number) => {
    const digits = Math.abs(n) < 100 ? 2 : 0
    return `$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
  }
  const lotText = (n: number) =>
    n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const setText = (node: Element | null, text: string) => {
    if (node && node.textContent !== text) node.textContent = text
  }
  /** Forex traders think in pips; every other market is quoted in its own price. */
  const inPips = (m: TradePanelMarket) => m.sizing.contractSize === 100_000
  const unitSize = (m: TradePanelMarket) => (inPips(m) ? m.sizing.pipSize : 1)
  const parse = (value: string) => {
    const n = Number(value.replace(/,/g, '').trim())
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  const type = () => {
    const v = opts.orderTypeSelect.value
    return v === 'limit' || v === 'stop' ? v : 'market'
  }

  function suggestLevels(m: TradePanelMarket) {
    if (m.symbol !== suggestedFor) {
      edited = false
      entry = null
      suggestedFor = m.symbol
      stopDistance = 0
    }
    if (edited || stopDistance > 0 || !(m.price > 0)) return
    const raw = (m.candleSize > 0 ? m.candleSize * 1.5 : m.price * 0.001) / unitSize(m)
    const nice = Number(Math.max(inPips(m) ? 2 : 0, raw).toPrecision(2))
    stopDistance = nice * unitSize(m)
    targetDistance = stopDistance * 2
  }

  /** Everything the panel shows and an order needs, worked out from one place. */
  function plan(m: TradePanelMarket) {
    const at = type() === 'market' ? m.price : (entry ?? 0)
    const scalper = opts.getScalperDistances(at || m.price)
    const stop = scalper.stop ?? (prefs.slOn ? stopDistance : null)
    const target = scalper.target ?? (prefs.tpOn ? targetDistance : null)
    const fee = opts.getCommission()
    const byRisk = prefs.mode === 'risk' && stop != null && stop > 0
    const perLotMargin = at > 0 ? orderMarginUsd(1, at, m.sizing) : 0
    const maxLots = perLotMargin > 0 ? Math.max(0, floorLots(m.cash / perLotMargin)) : 0
    let qty = lots
    let note = ''
    if (byRisk && at > 0) {
      const wanted = lotsForRiskAmount((m.equity * prefs.risk) / 100 - fee, at, at - stop, m.sizing)
      qty = Math.max(0.01, wanted)
      if (wanted < 0.01) note = 'This is the smallest size you can trade.'
      if (qty > maxLots && maxLots >= 0.01) {
        qty = maxLots
        note = 'Your balance allows no more lots, so the risk is lower.'
      }
    }
    const wrong = stop != null && at > 0 ? riskAmountForLots(qty, at, at - stop, m.sizing) + fee : null
    const right = target != null && at > 0 ? riskAmountForLots(qty, at, at + target, m.sizing) - fee : null
    return { at, stop, target, scalper, byRisk, qty, wrong, right, maxLots, note }
  }

  function error(message = '') {
    const box = q('[data-tp-error]')
    box.textContent = message
    box.hidden = !message
  }

  const isShown = () => (sheet.matches ? sheetOpen : !prefs.hidden)

  function sync() {
    const m = opts.getMarket()
    if (!m) return
    suggestLevels(m)
    if (type() !== 'market' && entry == null) entry = m.price
    const p = plan(m)
    const active = document.activeElement
    const setInput = (input: HTMLInputElement, value: string) => {
      if (input !== active && input.value !== value) input.value = value
    }

    qa('[data-tp-type]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tpType === type())))
    qa('[data-tp-mode]').forEach((b) =>
      b.setAttribute('aria-pressed', String((b.dataset.tpMode === 'risk') === p.byRisk)),
    )
    qa('[data-tp-risk]').forEach((b) =>
      b.setAttribute('aria-pressed', String(Number(b.dataset.tpRisk) === prefs.risk)),
    )
    q('[data-tp-risks]').hidden = !p.byRisk
    q('[data-tp-lots-row]').hidden = p.byRisk
    q('[data-tp-entry-row]').hidden = type() === 'market'
    q('[data-tp-more]').hidden = type() === 'market'
    setInput(opts.qtyInput, String(p.qty))
    if (entry != null) setInput(entryInput, opts.formatPrice(entry).replace(/,/g, ''))

    const unit = unitSize(m)
    const levels = [
      ['sl', prefs.slOn, p.scalper.stop, stopDistance, stopInput],
      ['tp', prefs.tpOn, p.scalper.target, targetDistance, targetInput],
    ] as const
    for (const [key, on, forced, distance, input] of levels) {
      const toggle = q<HTMLButtonElement>(`[data-tp-switch="${key}"]`)
      toggle.setAttribute('aria-checked', String(forced != null || on))
      toggle.disabled = forced != null
      input.disabled = forced != null
      setInput(input, String(Number(((forced ?? distance) / unit).toPrecision(5))))
      ;(input.parentElement as HTMLElement).style.visibility = forced != null || on ? '' : 'hidden'
    }
    qa('[data-tp-unit]').forEach((u) => setText(u, inPips(m) ? 'pips' : 'away'))

    const note = q('[data-tp-note]')
    const noteText =
      p.scalper.stop != null || p.scalper.target != null
        ? 'Scalper mode sets these levels.'
        : p.note
    note.hidden = !noteText
    setText(note, noteText)

    setText(q('[data-tp-sum="lots"]'), lotText(p.qty))
    const wrong = q('[data-tp-sum="wrong"]')
    setText(wrong, p.wrong == null ? 'No limit' : `-${usd(p.wrong)}`)
    const right = q('[data-tp-sum="right"]')
    setText(right, p.right == null ? 'Open' : `${p.right < 0 ? '-' : '+'}${usd(p.right)}`)
    right.classList.toggle('rw-tp__down', p.right != null && p.right < 0)

    const priceText = opts.formatPrice(p.at || m.price)
    qa('[data-tp-order] small').forEach((s) => setText(s, priceText))
    setText(opts.openButton.querySelector('b'), `${lotText(p.qty)} lots`)
    setText(opts.openButton.querySelector('small'), p.wrong == null ? 'No stop loss' : `Risk ${usd(p.wrong)}`)
    syncChallenge(p.wrong)
  }

  function syncChallenge(wrong: number | null) {
    const box = q('[data-tp-challenge]')
    const warn = q('[data-tp-warn]')
    box.hidden = !challenge
    warn.hidden = true
    if (!challenge) return
    const c = challenge
    const status = q('[data-tp-status]')
    setText(status, c.status === 'passed' ? 'Passed' : c.status === 'failed' ? 'Failed' : 'In progress')
    status.dataset.tpStatus = c.status
    for (const [key, left, limit] of [
      ['day', c.dayLeft, c.dayLimit],
      ['total', c.totalLeft, c.totalLimit],
      ['goal', c.profitLeft, c.profitGoal],
    ] as const) {
      const row = q(`[data-tp-limit="${key}"]`)
      setText(row.querySelector('b'), `$${left.toLocaleString('en-US', { maximumFractionDigits: 0 })}`)
      const bar = row.querySelector('u') as HTMLElement
      bar.style.width = `${limit > 0 ? Math.max(0, Math.min(100, (left / limit) * 100)) : 0}%`
    }
    const least = Math.min(c.dayLeft, c.totalLeft)
    if (c.status === 'active' && wrong != null && wrong >= least) {
      warn.hidden = false
      setText(
        warn,
        `This trade can lose more than your ${c.dayLeft <= c.totalLeft ? 'loss left today' : 'total loss left'}.`,
      )
    }
  }

  /** The order as chart prices, or null after telling the trader what is wrong with it. */
  function readTicket(direction: PositionDirection): TradeTicket | { error: string } {
    const m = opts.getMarket()
    if (!m) return { error: 'There is no candle to trade yet. Choose a start point first.' }
    const p = plan(m)
    const kind = type()
    if (!(p.qty >= 0.01)) return { error: 'Enter a size of 0.01 lots or more.' }
    if (!(p.at > 0)) return { error: 'Enter an entry price.' }
    if (p.stop != null && !(p.stop > 0)) return { error: 'Enter how far away the stop loss is.' }
    if (p.target != null && !(p.target > 0)) return { error: 'Enter how far away the take profit is.' }
    if (p.qty > p.maxLots) {
      return {
        error:
          p.maxLots < 0.01
            ? 'All your balance is in use. Close a trade first.'
            : `Too big for your balance. The most you can trade now is ${lotText(p.maxLots)} lots.`,
      }
    }
    if (kind !== 'market' && !isValidPendingOrderPrice(direction, kind, p.at, m.price)) {
      const below = (kind === 'limit') === (direction === 'long')
      return {
        error: `A ${kind} ${direction === 'long' ? 'buy' : 'sell'} must be ${below ? 'below' : 'above'} the price now.`,
      }
    }
    const sign = direction === 'long' ? 1 : -1
    const stopLoss = p.stop == null ? null : p.at - sign * p.stop
    const takeProfit = p.target == null ? null : p.at + sign * p.target
    if ((stopLoss != null && stopLoss <= 0) || (takeProfit != null && takeProfit <= 0)) {
      return { error: 'The stop loss or take profit is too far away.' }
    }
    return { type: kind, qty: p.qty, entry: p.at, stopLoss, takeProfit }
  }

  function applyLayout() {
    opts.root.classList.toggle('rw-root--tp-open', !sheet.matches && !prefs.hidden)
    opts.root.classList.toggle('rw-root--tp-sheet', sheet.matches && sheetOpen)
    opts.openButton.setAttribute('aria-expanded', String(isShown()))
    opts.onLayoutChange()
  }

  function setShown(show: boolean) {
    if (sheet.matches) sheetOpen = show
    else {
      prefs.hidden = !show
      savePrefs()
    }
    opts.onPreview(null)
    applyLayout()
    if (show) q<HTMLElement>(sheet.matches ? '[data-tp-close]' : '[data-tp-hide]').focus({ preventScroll: true })
    else opts.openButton.focus({ preventScroll: true })
  }

  function onClick(event: MouseEvent) {
    const b = (event.target as HTMLElement).closest<HTMLButtonElement>('button')
    if (!b) return
    const d = b.dataset
    if (d.tpOrder) return opts.onOrder(d.tpOrder === 'short' ? 'short' : 'long')
    if (d.tpClose !== undefined || d.tpHide !== undefined) return setShown(false)
    if (d.tpMore !== undefined) return opts.onMoreOptions()
    error()
    if (d.tpType) {
      if (type() === 'market') entry = null
      opts.orderTypeSelect.value = d.tpType
      opts.orderTypeSelect.dispatchEvent(new Event('change', { bubbles: true }))
    } else if (d.tpMode) {
      const m = opts.getMarket()
      if (d.tpMode === 'risk') {
        if (m && plan(m).stop == null) return error('Turn on the stop loss to size by risk.')
        prefs.mode = 'risk'
      } else {
        if (m) lots = plan(m).qty
        prefs.mode = 'lots'
      }
    } else if (d.tpRisk) {
      prefs.risk = Number(d.tpRisk)
    } else if (d.tpSwitch === 'sl') {
      const m = opts.getMarket()
      if (prefs.slOn && m) lots = plan(m).qty
      prefs.slOn = !prefs.slOn
    } else if (d.tpSwitch === 'tp') {
      prefs.tpOn = !prefs.tpOn
    } else return
    savePrefs()
    sync()
  }

  function onInput(event: Event) {
    const input = event.target as HTMLInputElement
    const m = opts.getMarket()
    if (!m) return
    if (input === opts.qtyInput) lots = Math.round(parse(input.value) * 100) / 100
    else if (input === entryInput) entry = parse(input.value)
    else if (input === stopInput) stopDistance = parse(input.value) * unitSize(m)
    else if (input === targetInput) targetDistance = parse(input.value) * unitSize(m)
    else return
    if (input === stopInput || input === targetInput) edited = true
    error()
    sync()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && sheet.matches && sheetOpen) {
      event.stopPropagation()
      setShown(false)
    }
  }
  const onScrim = (event: PointerEvent) => {
    if (sheet.matches && sheetOpen && event.target === el.previousElementSibling) setShown(false)
  }
  const onOpen = () => setShown(true)
  const onMedia = () => {
    sheetOpen = false
    applyLayout()
  }

  const scrim = document.createElement('div')
  scrim.className = 'rw-tp-scrim'
  el.before(scrim)

  el.addEventListener('click', onClick)
  el.addEventListener('input', onInput)
  el.addEventListener('focusout', sync)
  el.addEventListener('keydown', onKeydown)
  scrim.addEventListener('pointerdown', onScrim)
  opts.openButton.addEventListener('click', onOpen)
  sheet.addEventListener('change', onMedia)
  qa('[data-tp-order]').forEach((b) => {
    const direction = b.dataset.tpOrder === 'short' ? 'short' : 'long'
    b.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'mouse') opts.onPreview(direction)
    })
    b.addEventListener('pointerleave', () => opts.onPreview(null))
  })
  applyLayout()

  return {
    sync,
    error,
    readTicket,
    isShown,
    /** After an order: clear the error, close the phone sheet, go back to Market. */
    orderPlaced() {
      error()
      opts.onPreview(null)
      if (type() !== 'market') {
        opts.orderTypeSelect.value = 'market'
        opts.orderTypeSelect.dispatchEvent(new Event('change', { bubbles: true }))
      }
      entry = null
      if (sheet.matches && sheetOpen) setShown(false)
      sync()
    },
    setChallenge(next: TradePanelChallenge | null) {
      challenge = next
      sync()
    },
    dispose() {
      sheet.removeEventListener('change', onMedia)
      opts.openButton.removeEventListener('click', onOpen)
      el.remove()
      scrim.remove()
    },
  }
}
