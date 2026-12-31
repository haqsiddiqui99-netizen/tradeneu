import { activeLocaleTag, onLocaleChange, t, te, type MessageKey } from '../i18n'
import { esc, money, num, usd } from '../home/homeFormat'
import { GOLD_BARS, type LandBar } from './landingData'

/**
 * The two live parts of the landing page: the replay a visitor can trade on, and
 * the five example trades. Both run on saved gold prices and practice money, so
 * nothing here talks to the server or to a session.
 */

/** The replay window: first bar shown, bars visible at the start, bars in total. */
const FROM = 70
const SEEN = 46
const ALL = 78
const PLOT_W = 920
const PLOT_H = 330
const START_BALANCE = 50000
/** 0.10 lots of gold is 10 ounces, so one dollar of price is ten dollars of result. */
const OUNCES = 10
const PLAY_MS = 450

type Levels = { entry: number; target: number; stop: number; from: number; to: number }

function draw(bars: readonly LandBar[], slots: number, w: number, h: number, lv: Levels | null) {
  const prices = bars.flatMap((b) => [b[2], b[3]])
  if (lv) prices.push(lv.entry, lv.target, lv.stop)
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const pad = (max - min) * 0.08
  const lo = min - pad
  const hi = max + pad
  const x = (i: number) => ((i + 0.5) * w) / slots
  const y = (p: number) => ((hi - p) / (hi - lo)) * h
  const f = (n: number) => n.toFixed(1)
  const path = (up: boolean, part: (b: LandBar, cx: number) => string) =>
    bars.map((b, i) => (b[4] >= b[1] === up ? part(b, x(i)) : '')).join('')
  const wick = (b: LandBar, cx: number) => `M${f(cx)} ${f(y(b[2]))}V${f(y(b[3]))}`
  const body = (b: LandBar, cx: number) => {
    const top = y(Math.max(b[1], b[4]))
    return `M${f(cx)} ${f(top)}V${f(Math.max(y(Math.min(b[1], b[4])), top + 1.5))}`
  }
  const box = (a: number, b: number) =>
    lv ? `M${f(x(lv.from))} ${f(y(a))}H${f(x(lv.to))}V${f(y(b))}H${f(x(lv.from))}Z` : ''
  return {
    x,
    y,
    lo,
    hi,
    paths: {
      upWick: path(true, wick),
      downWick: path(false, wick),
      upBody: path(true, body),
      downBody: path(false, body),
      goalZone: lv ? box(lv.entry, lv.target) : '',
      stopZone: lv ? box(lv.entry, lv.stop) : '',
      entry: lv ? `M${f(x(lv.from))} ${f(y(lv.entry))}H${f(x(lv.to))}` : '',
    },
  }
}

const STILL = 'vector-effect="non-scaling-stroke"'

function candlePaths(width: number): string {
  return `<path data-lr-path="goalZone" class="sx-app__zone--tp"/><path data-lr-path="stopZone" class="sx-app__zone--sl"/><path data-lr-path="entry" class="sx-app__entry"/>
        <path data-lr-path="upWick" stroke="var(--up)" stroke-width="1.3" ${STILL}/><path data-lr-path="downWick" stroke="var(--down)" stroke-width="1.3" ${STILL}/>
        <path data-lr-path="upBody" stroke="var(--up)" stroke-width="${width}"/><path data-lr-path="downBody" stroke="var(--down)" stroke-width="${width}"/>`
}

function setPaths(host: ParentNode, paths: Record<string, string>): void {
  for (const [name, d] of Object.entries(paths)) {
    host.querySelector(`[data-lr-path="${name}"]`)?.setAttribute('d', d)
  }
}

/** A closing price's direction as the class the page colours by. */
function tone(v: number): string {
  return v > 0 ? 'is-up' : v < 0 ? 'is-down' : ''
}

/* ——— Example trades ——— */

type ExampleTrade = {
  at: number
  end: number
  dir: 1 | -1
  entry: number
  stop: number
  target: number
  out: number
  best: number
  won: boolean
  result: number
  note: MessageKey
}

/** Plays one trade forward to its stop or target. A bar that touches both counts as the stop. */
function playOut(at: number, dir: 1 | -1, note: MessageKey): ExampleTrade {
  const entry = GOLD_BARS[at]![4]
  const stop = entry - dir * 8
  const target = entry + dir * 16
  let end = at
  let out = entry
  let won = false
  for (let i = at + 1; i < GOLD_BARS.length; i++) {
    const [, , high, low] = GOLD_BARS[i]!
    if (dir > 0 ? low <= stop : high >= stop) {
      end = i
      out = stop
      break
    }
    if (dir > 0 ? high >= target : low <= target) {
      end = i
      out = target
      won = true
      break
    }
  }
  const held = GOLD_BARS.slice(at + 1, end)
  const best = won
    ? target
    : dir > 0
      ? Math.max(entry, ...held.map((b) => b[2]))
      : Math.min(entry, ...held.map((b) => b[3]))
  return { at, end, dir, entry, stop, target, out, best, won, result: (out - entry) * dir * OUNCES, note }
}

export const EXAMPLE_TRADES: readonly ExampleTrade[] = [
  playOut(16, 1, 'landing.x.note1'),
  playOut(31, -1, 'landing.x.note2'),
  playOut(88, 1, 'landing.x.note3'),
  playOut(109, 1, 'landing.x.note4'),
  playOut(115, 1, 'landing.x.note5'),
]

export const EXAMPLE_NET = EXAMPLE_TRADES.reduce((sum, trade) => sum + trade.result, 0)
export const EXAMPLE_WINS = EXAMPLE_TRADES.filter((trade) => trade.won).length

/** Running result, starting from zero. */
export function exampleCurve(): number[] {
  let sum = 0
  return [0, ...EXAMPLE_TRADES.map((trade) => (sum += trade.result))]
}

function tradeName(trade: ExampleTrade): string {
  const day = new Intl.DateTimeFormat(activeLocaleTag(), { day: 'numeric', month: 'long', timeZone: 'UTC' })
  const side = t(trade.dir > 0 ? 'landing.app.buy' : 'landing.app.sell')
  return `${side} XAUUSD, ${day.format(GOLD_BARS[trade.at]![0] * 1000)}`
}

export function exampleJournalHtml(): string {
  return `<ul class="sx-feat-journal" data-lr-journal></ul>`
}

export function exampleTradeHtml(): string {
  return `
    <div class="sx-lr-pick" role="group" data-lr-pick aria-label="${te('landing.x.pick')}" data-i18n-aria-label="landing.x.pick">${EXAMPLE_TRADES.map(
      (trade, i) => `<button type="button" data-lr-trade="${i}" class="${tone(trade.result)}"></button>`,
    ).join('')}</div>
    <strong data-lr-t="head"></strong>
    <div class="sx-lr-pic"><svg viewBox="0 0 1000 200" preserveAspectRatio="none" fill="none" aria-hidden="true">${candlePaths(22)}</svg></div>
    <dl data-lr-t="facts"></dl>
    <p data-lr-t="note"></p>`
}

function paintTrade(host: HTMLElement, pick: number): void {
  const trade = EXAMPLE_TRADES[pick]!
  const from = Math.max(0, trade.at - 9)
  const bars = GOLD_BARS.slice(from, trade.end + 6)
  const { paths } = draw(bars, bars.length, 1000, 200, {
    entry: trade.entry,
    target: trade.target,
    stop: trade.stop,
    from: trade.at - from,
    to: trade.end - from,
  })
  setPaths(host, paths)
  host.querySelectorAll<HTMLButtonElement>('[data-lr-trade]').forEach((button, i) => {
    const item = EXAMPLE_TRADES[i]!
    button.textContent = money(item.result, { sign: true })
    button.setAttribute('aria-label', `${tradeName(item)}, ${button.textContent}`)
    button.setAttribute('aria-pressed', String(i === pick))
  })
  const risk = Math.abs(trade.entry - trade.stop) * OUNCES
  const hours = new Intl.NumberFormat(activeLocaleTag(), { style: 'unit', unit: 'hour', unitDisplay: 'long' })
  const facts: Array<[MessageKey, string]> = [
    ['trades.fact.in', num(trade.entry, 2)],
    ['trades.fact.out', num(trade.out, 2)],
    ['trades.best', num(trade.best, 2)],
    ['trades.fact.openFor', hours.format(trade.end - trade.at)],
  ]
  const put = (name: string, html: string) => {
    const el = host.querySelector(`[data-lr-t="${name}"]`)
    if (el) el.innerHTML = html
  }
  put(
    'head',
    trade.won
      ? te('trades.h.riskMade', { risk: money(risk), money: money(trade.result), x: num(trade.result / risk) })
      : te('trades.h.riskAll', { risk: money(risk) }),
  )
  put('facts', facts.map(([key, value]) => `<div><dt>${te(key)}</dt><dd>${esc(value)}</dd></div>`).join(''))
  put('note', te('landing.x.note', { note: t(trade.note) }))
}

function paintJournal(host: HTMLElement): void {
  host.innerHTML = EXAMPLE_TRADES.map(
    (trade) =>
      `<li><span>${esc(tradeName(trade))}</span><b class="${tone(trade.result)}">${esc(money(trade.result, { sign: true }))}</b></li>`,
  ).join('')
}

/* ——— Replay window ——— */

type Position = { dir: 1 | -1; entry: number; stop: number; target: number; at: number }
type Ending = 'stop' | 'goal' | 'shut' | 'end'

type Replay = {
  seen: number
  position: Position | null
  balance: number
  peak: number
  drawdown: number
  ended: { by: Ending; result: number } | null
}

function freshReplay(): Replay {
  return { seen: SEEN, position: null, balance: START_BALANCE, peak: START_BALANCE, drawdown: 0, ended: null }
}

/** Order ticket and account row, below the chart. */
export function replayPlotHtml(): string {
  const cell = (key: MessageKey, name: string) =>
    `<div><dt data-i18n="${key}">${te(key)}</dt><dd data-lr="${name}"></dd></div>`
  return `
    <div class="sx-app__plot" role="img" aria-label="${te('landing.x.chart')}" data-i18n-aria-label="landing.x.chart">
      <svg viewBox="0 0 1000 ${PLOT_H}" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <defs>
          <pattern id="sx-app-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(120,150,255,0.10)" stroke-width="3"/>
          </pattern>
        </defs>
        <path data-lr-path="grid" class="sx-app__grid" ${STILL}/>
        ${candlePaths(7.6)}
        <path data-lr-path="future" fill="url(#sx-app-hatch)"/>
        <path data-lr-path="last" class="sx-app__last" ${STILL}/>
      </svg>
      <i class="sx-lr-cursor" data-lr="cursorLine"></i>
      <span data-lr="axis"></span>
      <span class="sx-lr-axis sx-lr-axis--now" data-lr="now"></span>
      <span class="sx-app__tag sx-app__tag--pos" data-lr="tag" hidden></span>
      <span class="sx-app__tag sx-app__tag--cursor" data-lr="cursorTag"><span data-i18n="landing.terminal.cursor">${te('landing.terminal.cursor')}</span></span>
      <span class="sx-app__tag sx-app__tag--hidden" data-lr="hiddenTag"><span data-i18n="landing.terminal.hidden">${te('landing.terminal.hidden')}</span></span>
    </div>
    <p class="sx-lr-say" data-lr="say" aria-live="polite"></p>
    <div class="sx-app__order">
      <button type="button" class="sx-app__buy" data-lr-do="buy" data-i18n="landing.app.buy">${te('landing.app.buy')}</button>
      <button type="button" class="sx-app__sell" data-lr-do="sell" data-i18n="landing.app.sell">${te('landing.app.sell')}</button>
      <button type="button" class="sx-app__step sx-lr-close" data-lr-do="shut" data-i18n="landing.x.close" hidden>${te('landing.x.close')}</button>
      <button type="button" class="sx-app__step sx-lr-close" data-lr-do="again" data-i18n="landing.x.again" hidden>${te('landing.x.again')}</button>
      <span class="sx-app__qty"><span data-i18n="landing.app.qty">${te('landing.app.qty')}</span><b data-lr="lots"></b></span>
      <dl class="sx-app__acct">
        ${cell('landing.app.balance', 'balance')}
        ${cell('landing.app.realized', 'realized')}
        ${cell('landing.app.unrealized', 'open')}
        ${cell('landing.stat.drawdown', 'drawdown')}
      </dl>
    </div>`
}

export function replayStepsHtml(nextIcon: string): string {
  return `<button type="button" class="sx-app__step sx-lr-play" data-lr-do="play"></button>
      <button type="button" class="sx-app__step sx-lr-next" data-lr-do="next">${nextIcon}<span data-i18n="landing.app.nextBar">${te('landing.app.nextBar')}</span></button>`
}

/** Wires both live parts. `root` holds the page; the listeners go away with it. */
export function mountLandingReplay(root: HTMLElement): void {
  const page = root.querySelector<HTMLElement>('.sx-land')
  if (!page) return
  let state = freshReplay()
  let pick = 1
  let timer = 0
  const el = (name: string) => page.querySelector<HTMLElement>(`[data-lr="${name}"]`)
  const button = (name: string) => page.querySelector<HTMLButtonElement>(`[data-lr-do="${name}"]`)
  const say = (name: string, text: string, cls?: string) => {
    const node = el(name)
    if (!node) return
    node.textContent = text
    if (cls !== undefined) node.classList.remove('is-up', 'is-down')
    if (cls) node.classList.add(cls)
  }

  const close = (at: number, by: Ending) => {
    const p = state.position
    if (!p) return
    const result = (at - p.entry) * p.dir * OUNCES
    const balance = state.balance + result
    const peak = Math.max(state.peak, balance)
    state = {
      ...state,
      position: null,
      balance,
      peak,
      drawdown: Math.max(state.drawdown, peak - balance),
      ended: { by, result },
    }
    pause()
  }

  const step = () => {
    if (state.seen >= ALL) return pause()
    state = { ...state, seen: state.seen + 1, ended: null }
    const [, , high, low, last] = GOLD_BARS[FROM + state.seen - 1]!
    const p = state.position
    if (p) {
      if (p.dir > 0 ? low <= p.stop : high >= p.stop) close(p.stop, 'stop')
      else if (p.dir > 0 ? high >= p.target : low <= p.target) close(p.target, 'goal')
      else if (state.seen >= ALL) close(last, 'end')
    }
    if (state.seen >= ALL) pause()
  }

  const pause = () => {
    window.clearInterval(timer)
    timer = 0
  }
  const play = () => {
    timer = window.setInterval(() => {
      if (!page.isConnected) return pause()
      step()
      paint()
    }, PLAY_MS)
  }
  const enter = (dir: 1 | -1) => {
    const entry = GOLD_BARS[FROM + state.seen - 1]![4]
    state = {
      ...state,
      ended: null,
      position: { dir, entry, stop: entry - dir * 12, target: entry + dir * 24, at: state.seen - 1 },
    }
  }

  const message = (over: boolean): string => {
    const { ended, position } = state
    if (ended) {
      const first = { stop: 'landing.x.stop', goal: 'landing.x.goal', shut: 'landing.x.shut', end: 'landing.x.end' } as const
      return `${t(first[ended.by])} ${t(ended.result < 0 ? 'landing.x.lost' : 'landing.x.made', { money: usd(Math.abs(ended.result)) })}`
    }
    if (over) return t('landing.x.over')
    if (position) return t(position.dir > 0 ? 'landing.x.bought' : 'landing.x.sold', { price: num(position.entry, 2) })
    return t('landing.x.start')
  }

  const paint = () => {
    const bars = GOLD_BARS.slice(FROM, FROM + state.seen)
    const newest = bars[bars.length - 1]!
    const last = newest[4]
    const p = state.position
    const over = state.seen >= ALL
    const latest = state.seen - 1
    const view = draw(
      bars,
      ALL,
      PLOT_W,
      PLOT_H,
      p && { entry: p.entry, target: p.target, stop: p.stop, from: p.at, to: latest === p.at ? latest + 1 : latest },
    )
    const cursor = (state.seen * PLOT_W) / ALL
    const lastY = view.y(last)
    const left = (x: number) => `${(x / 10).toFixed(2)}%`
    const top = (y: number) => `calc(14px + (100% - 20px) * ${(y / PLOT_H).toFixed(4)})`
    const ticks = [0.12, 0.37, 0.62, 0.87].map((k) => ({ y: k * PLOT_H, p: view.hi - (view.hi - view.lo) * k }))
    setPaths(page.querySelector('.sx-app') ?? page, {
      ...view.paths,
      grid: ticks.map((tick) => `M0 ${tick.y.toFixed(1)}H${PLOT_W}`).join(''),
      future: `M${cursor.toFixed(1)} 0H${PLOT_W}V${PLOT_H}H${cursor.toFixed(1)}Z`,
      last: `M0 ${lastY.toFixed(1)}H${PLOT_W}`,
    })
    const axis = el('axis')
    if (axis) {
      axis.innerHTML = ticks
        .filter((tick) => Math.abs(tick.y - lastY) > 22)
        .map((tick) => `<span class="sx-lr-axis" style="top:${top(tick.y)}">${esc(num(tick.p, 2))}</span>`)
        .join('')
    }
    const place = (name: string, css: Partial<CSSStyleDeclaration>) => Object.assign(el(name)?.style ?? {}, css)
    place('now', { top: top(lastY) })
    place('cursorLine', { left: left(cursor) })
    place('cursorTag', { left: left(cursor) })
    place('hiddenTag', { left: left((cursor + PLOT_W) / 2) })
    place('meter', { width: `${((state.seen / ALL) * 100).toFixed(1)}%` })
    const hiddenTag = el('hiddenTag')
    if (hiddenTag) hiddenTag.hidden = ALL - state.seen <= 8
    const tag = el('tag')
    if (tag) {
      tag.hidden = !p
      if (p) {
        tag.textContent = t(p.dir > 0 ? 'landing.app.long' : 'landing.x.short')
        tag.style.left = left(view.x(p.at))
        tag.style.top = top(Math.min(view.y(p.target), view.y(p.stop)))
      }
    }

    const change = (last / bars[0]![1] - 1) * 100
    const realized = state.balance - START_BALANCE
    const open = p ? (last - p.entry) * p.dir * OUNCES : 0
    say('count', t('landing.x.count', { n: state.seen, all: ALL }))
    say('now', num(last, 2))
    say('price', num(last, 2))
    say('change', `${change < 0 ? '−' : '+'}${num(Math.abs(change), 2)}%`, tone(change))
    say('say', message(over))
    say('lots', num(0.1, 2))
    say('balance', usd(state.balance))
    say('realized', usd(realized, true), tone(realized))
    say('open', usd(open, true), tone(open))
    say('drawdown', usd(-state.drawdown || 0))
    const date = new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' })
    say('when', t('landing.x.when', { date: `${date.format(newest[0] * 1000)} UTC` }))

    const playButton = button('play')
    if (playButton) playButton.textContent = t(timer ? 'landing.x.pause' : 'landing.x.play')
    const focused = document.activeElement
    for (const name of ['play', 'next', 'buy', 'sell']) {
      const node = button(name)
      if (node) node.disabled = over
    }
    for (const [name, show] of [['buy', !p && !over], ['sell', !p && !over], ['shut', !!p], ['again', over]] as const) {
      const node = button(name)
      if (node) node.hidden = !show
    }
    // A button that hides or stops working hands the keyboard to the next useful one.
    if (focused instanceof HTMLButtonElement && focused.dataset.lrDo && (focused.hidden || focused.disabled)) {
      button(over ? 'again' : 'next')?.focus({ preventScroll: true })
    }
  }

  const tradeHost = page.querySelector<HTMLElement>('[data-lr-example]')
  const journalHost = page.querySelector<HTMLElement>('[data-lr-journal]')
  const paintAll = () => {
    paint()
    if (tradeHost) paintTrade(tradeHost, pick)
    if (journalHost) paintJournal(journalHost)
  }

  page.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const trade = event.target.closest<HTMLElement>('[data-lr-trade]')
    if (trade && tradeHost) {
      pick = Number(trade.dataset.lrTrade)
      paintTrade(tradeHost, pick)
      return
    }
    const action = event.target.closest<HTMLElement>('[data-lr-do]')?.dataset.lrDo
    if (!action) return
    if (action === 'next') step()
    else if (action === 'play') {
      if (timer) pause()
      else play()
    } else if (action === 'buy') enter(1)
    else if (action === 'sell') enter(-1)
    else if (action === 'shut') close(GOLD_BARS[FROM + state.seen - 1]![4], 'shut')
    else if (action === 'again') {
      pause()
      state = freshReplay()
    }
    paint()
  })

  const stop = onLocaleChange(() => {
    if (page.isConnected) paintAll()
    else stop()
  })
  paintAll()
}
