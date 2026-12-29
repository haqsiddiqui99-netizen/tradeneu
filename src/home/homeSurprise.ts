import type { Bar } from '../types'
import { fetchMarketBarsSeries } from '../data/marketDataClient'
import { activeLocaleTag, t, te } from '../i18n'
import { candleChartHtml, type Candle, type Level } from './homeCharts'
import { esc, money, num } from './homeFormat'

/**
 * The surprise market on a new trader's home page: a stretch of real history
 * with its date hidden. The trader picks a side and the next bars play.
 */

const BAR_SEC = 900
const TOTAL = 96
/** Last bar on show before the trader picks a side. */
const AT = 61
const RISK = 100
const REWARD = 200
const TICK_MS = 140
const FETCH_TIMEOUT_MS = 6_000
const TRIES = 2
/** Keep clear of the newest weeks, which may not be downloaded yet. */
const NEWEST_DAYS_AGO = 90
const OLDEST_MS = Date.UTC(2024, 0, 8)
const SYMBOLS = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD', 'XAGUSD']

type Puzzle = {
  symbol: string
  bars: Candle[]
  /** Chart time of the last bar on show; null for the built-in example. */
  atSec: number | null
  /** Distance from entry to the stop, from how much this market was moving. */
  stopGap: number
}

export type SurpriseReplayDraft = { name: string; assets: string; startDate: string; endDate: string }

function makePuzzle(symbol: string, bars: Candle[], atSec: number | null): Puzzle {
  const recent = bars.slice(AT - 19, AT + 1)
  const range = recent.reduce((sum, b) => sum + (b.high - b.low), 0) / recent.length
  return { symbol, bars, atSec, stopGap: range * 1.8 }
}

/** Shown when no history can be loaded, and labelled as example prices. */
function examplePuzzle(): Puzzle {
  let seed = 59
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
  const bars: Candle[] = []
  let p = 2598
  for (let i = 0; i < TOTAL; i++) {
    const drift = i < 22 ? -0.35 : i < 44 ? 0.1 : i < 70 ? 0.42 : i < 78 ? -0.1 : 1.35
    const close = p + drift + (rnd() - 0.5) * 4.2
    bars.push({ open: p, close, high: Math.max(p, close) + rnd() * 1.5, low: Math.min(p, close) - rnd() * 1.5 })
    p = close
  }
  return makePuzzle('XAUUSD', bars, null)
}

/** Tuesday to Thursday, 08:00–14:00 UTC, so no weekend falls inside the window. */
export function randomMoment(random = Math.random, now = Date.now()): number {
  const newest = now - NEWEST_DAYS_AGO * 86_400_000
  const weeks = Math.floor((newest - OLDEST_MS) / (7 * 86_400_000))
  const day = OLDEST_MS + Math.floor(random() * weeks) * 7 * 86_400_000 + (1 + Math.floor(random() * 3)) * 86_400_000
  return day / 1000 + (8 + Math.floor(random() * 7)) * 3600
}

/** The bars around `atSec`, or null when the history there has gaps or never moves. */
export function puzzleBars(all: Bar[], atSec: number): Bar[] | null {
  const at = all.findIndex((b) => b.time === atSec)
  if (at < AT) return null
  const bars = all.slice(at - AT, at - AT + TOTAL)
  if (bars.length < TOTAL) return null
  // Some markets pause for an hour a day. Anything longer is a holiday or missing data.
  const span = bars[TOTAL - 1]!.time - bars[0]!.time
  if (span > (TOTAL - 1) * BAR_SEC + 3 * 3600) return null
  const moving = bars.filter((b) => b.high > b.low).length
  return moving >= TOTAL * 0.85 ? bars : null
}

async function loadPuzzle(avoid: string | null): Promise<Puzzle> {
  let pool = SYMBOLS.filter((s) => s !== avoid)
  for (let i = 0; i < TRIES; i++) {
    const symbol = pool[Math.floor(Math.random() * pool.length)]!
    pool = pool.filter((s) => s !== symbol)
    const atSec = randomMoment()
    const series = await fetchMarketBarsSeries(symbol, undefined, {
      interval: '15m',
      startSec: atSec - (AT + 10) * BAR_SEC,
      endSec: atSec + (TOTAL - AT + 8) * BAR_SEC,
      minBars: TOTAL,
      timeoutMs: FETCH_TIMEOUT_MS,
    })
    const bars = series && puzzleBars(series.bars, atSec)
    if (bars) return makePuzzle(symbol, bars, atSec)
  }
  return examplePuzzle()
}

/** Result once `cursor` is on show, in money. A bar that touches both levels counts as the stop. */
export function surpriseResult(
  bars: Candle[],
  stopGap: number,
  side: 1 | -1,
  cursor: number,
): { pnl: number; closed: 'target' | 'stop' | 'time' | null; at: number } {
  const entry = bars[AT]!.close
  for (let i = AT + 1; i <= cursor; i++) {
    const b = bars[i]!
    const against = side > 0 ? entry - b.low : b.high - entry
    const inFavour = side > 0 ? b.high - entry : entry - b.low
    if (against >= stopGap) return { pnl: -RISK, closed: 'stop', at: i }
    if (inFavour >= stopGap * 2) return { pnl: REWARD, closed: 'target', at: i }
  }
  const pnl = ((bars[cursor]!.close - entry) * side * RISK) / stopGap
  return { pnl, closed: cursor >= bars.length - 1 ? 'time' : null, at: cursor }
}

export function createSurprise(getSlot: () => HTMLElement | null, startReplay: (draft: SurpriseReplayDraft) => void) {
  let puzzle: Puzzle | null = null
  let upcoming: Promise<Puzzle> | null = null
  let loading = false
  let side: 1 | -1 | 0 = 0
  let cursor = AT
  let timer = 0
  let played = 0
  let won = 0

  const result = () => (puzzle && side ? surpriseResult(puzzle.bars, puzzle.stopGap, side, cursor) : null)
  const visible = () => Boolean(getSlot()?.getClientRects().length)

  function stop() {
    window.clearInterval(timer)
    timer = 0
  }

  function chartHtml(p: Puzzle): string {
    const entry = p.bars[AT]!.close
    const levels: Level[] = side
      ? [
          { price: entry + p.stopGap * 2 * side, label: t('home.target'), tone: 'up', fromBar: AT },
          { price: entry, label: t('home.entry'), tone: 'flat', fromBar: AT },
          { price: entry - p.stopGap * side, label: t('home.stop'), tone: 'down', fromBar: AT },
        ]
      : []
    const done = Boolean(result()?.closed)
    // Prices would give the date away.
    return candleChartHtml(p.bars.slice(0, cursor + 1), levels, TOTAL, {
      aria: done ? t('home.chartAria') : t('home.sp.aria', { name: p.symbol }),
      hidePrices: !done,
      hiddenNote: side ? null : '?',
    })
  }

  function nameAndDate(p: Puzzle): { name: string; date: string } {
    return {
      name: p.symbol,
      date:
        p.atSec == null
          ? t('home.examplePrices')
          : new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'medium', timeZone: 'UTC' }).format(p.atSec * 1000),
    }
  }

  /** The trade opens when the last bar on show closes. */
  function entryTime(atSec: number): string {
    const text = new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(
      (atSec + BAR_SEC) * 1000,
    )
    return `${text} UTC`
  }

  function readHtml(p: Puzzle): string {
    const r = result()
    if (!r) {
      return `<div class="hb-mute">${te('home.sp.call')}</div><div class="hb-result">${te('home.sp.ask')}</div><div>${te('home.sp.askText', { risk: money(RISK), reward: money(REWARD) })}</div>`
    }
    const up = r.pnl >= 0
    const amount = money(Math.abs(r.pnl))
    const { name, date } = nameAndDate(p)
    const state = r.closed ? `${name}, ${date}` : t(side > 0 ? 'home.sp.bought' : 'home.sp.sold')
    const value = t(r.closed ? (up ? 'home.youMade' : 'home.youLost') : up ? 'home.youreUp' : 'home.youreDown', { amount })
    const note =
      r.closed === 'target' ? t('home.hitTarget') : r.closed === 'stop' ? t('home.hitStop') : r.closed ? t('home.sp.timeUp') : t('home.sp.watch')
    return `<div class="hb-mute">${esc(state)}</div><div class="hb-result hb-t-${up ? 'up' : 'down'}">${esc(value)}</div><div>${esc(note)}</div>`
  }

  function headHtml(p: Puzzle): string {
    const known = nameAndDate(p)
    // Example prices say so from the start; there is no real date to guess.
    const date =
      p.atSec == null ? known.date : result()?.closed ? `${t('home.entry')}: ${entryTime(p.atSec)}` : t('home.sp.hiddenDate')
    return `<strong>${esc(known.name)}</strong><span class="hb-mute">${te('home.min15')}</span><span class="hb-mute">${esc(date)}</span>`
  }

  function buttonsHtml(): string {
    const btn = (id: string, label: string, cls = '', hint = '') =>
      `<button type="button" class="hb-btn ${cls}" data-hb="sp:${id}">${hint ? `<strong>${esc(label)}</strong> <span>${esc(hint)}</span>` : esc(label)}</button>`
    const r = result()
    if (!r) {
      return `<div class="hb-sp-sides">${btn('buy', t('home.sp.buy'), 'hb-btn--buy', t('home.sp.buyHint'))}${btn('sell', t('home.sp.sell'), 'hb-btn--sell', t('home.sp.sellHint'))}</div>${btn('next', t('home.sp.other'))}`
    }
    if (!r.closed) return btn('skip', t('home.sp.skip'))
    return btn('full', t('home.sp.full'), 'hb-btn--fill') + btn('next', t('home.sp.again'))
  }

  function draw() {
    const slot = getSlot()
    if (!slot) return
    if (!puzzle) {
      slot.innerHTML = `<div class="hb-replay__main"><div class="hb-chart hb-chart--empty" aria-busy="true"><p>${te('home.sp.loading')}</p></div></div>`
      return
    }
    const hadFocus = slot.contains(document.activeElement)
    slot.innerHTML = `
      <div class="hb-replay__main">
        <div class="hb-replay__head">${headHtml(puzzle)}</div>
        <div class="hb-sp-chart" data-hb-sp-chart>${chartHtml(puzzle)}</div>
      </div>
      <div class="hb-replay__side">
        <div class="hb-sp-read" data-hb-sp-read>${readHtml(puzzle)}</div>
        <div class="hb-sp-actions">${buttonsHtml()}
          <span class="hb-mute hb-small">${played ? te('home.sp.score', { won: num(won), total: num(played) }) : te('home.sp.free')}</span>
        </div>
      </div>`
    if (hadFocus) slot.querySelector<HTMLElement>('.hb-sp-actions button')?.focus({ preventScroll: true })
  }

  /** While bars play, only the chart and the result change, so the buttons stay clickable. */
  function drawFrame() {
    const slot = getSlot()
    const chart = slot?.querySelector<HTMLElement>('[data-hb-sp-chart]')
    const read = slot?.querySelector<HTMLElement>('[data-hb-sp-read]')
    if (!puzzle || !chart || !read) return draw()
    chart.innerHTML = chartHtml(puzzle)
    read.innerHTML = readHtml(puzzle)
  }

  function finish() {
    stop()
    const r = result()
    if (!r?.closed) return
    cursor = r.at
    played += 1
    if (r.pnl > 0) won += 1
    draw()
    // Said once at the end, not on every bar.
    getSlot()?.querySelector('[data-hb-sp-read]')?.setAttribute('role', 'status')
  }

  function tick() {
    if (!visible()) return stop()
    cursor += 1
    if (result()?.closed) finish()
    else drawFrame()
  }

  function pick(s: 1 | -1) {
    if (!puzzle || side) return
    side = s
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return skip()
    draw()
    play()
  }

  function play() {
    stop()
    timer = window.setInterval(tick, TICK_MS)
  }

  function skip() {
    if (!puzzle || !side || result()?.closed) return
    cursor = TOTAL - 1
    finish()
  }

  function load() {
    if (loading) return
    loading = true
    stop()
    const avoid = puzzle?.symbol ?? null
    const wanted = upcoming ?? loadPuzzle(avoid)
    upcoming = null
    puzzle = null
    draw()
    void wanted
      .catch(() => examplePuzzle())
      .then((p) => {
        loading = false
        puzzle = p
        side = 0
        cursor = AT
        draw()
        const slot = getSlot()
        // The pressed button went away while loading; give the keyboard its place back.
        if (slot && document.activeElement === document.body && avoid) {
          slot.querySelector<HTMLElement>('.hb-sp-actions button')?.focus({ preventScroll: true })
        }
        // Have the next one ready, so "another one" is instant.
        if (slot) upcoming = loadPuzzle(p.symbol)
      })
  }

  /** Opens the new-session form on the same market, from the day the surprise was taken. */
  function openFull() {
    if (!puzzle) return
    if (puzzle.atSec == null) return startReplay({ name: '', assets: puzzle.symbol, startDate: '', endDate: '' })
    const day = (add: number) => new Date((puzzle!.atSec! + add * 86_400) * 1000).toISOString().slice(0, 10)
    const { name, date } = nameAndDate(puzzle)
    startReplay({ name: `${name}, ${date}`, assets: puzzle.symbol, startDate: day(0), endDate: day(28) })
  }

  return {
    /** Draws into the current slot, and loads the first market when there is none. */
    render() {
      if (!puzzle && !loading) return load()
      draw()
      if (side && !result()?.closed && !timer) play()
    },
    stop,
    act(id: string) {
      if (id === 'buy') pick(1)
      else if (id === 'sell') pick(-1)
      else if (id === 'skip') skip()
      else if (id === 'next') load()
      else if (id === 'full') openFull()
    },
  }
}
