/**
 * The still replay on the login page: real gold prices, saved here so the page opens without
 * asking the server for them. 58 one-hour bars, the last at 02:00 UTC on 28 March 2025.
 */
import { activeLocaleTag, te, type MessageKey } from '../i18n'

/** Open, high, low, close, in cents. */
const BARS = [
  [302798, 303590, 302484, 302486], [302488, 302792, 301777, 302130], [302140, 302544, 302118, 302300],
  [302306, 302312, 301956, 302254], [302252, 302274, 301758, 301836], [301835, 302062, 301758, 301955],
  [301954, 302058, 301866, 301968], [301874, 302204, 301870, 302095], [302100, 302166, 302030, 302078],
  [302076, 302202, 301762, 301786], [301784, 302524, 301621, 302460], [302464, 302696, 302264, 302402],
  [302398, 302398, 301621, 301738], [301736, 301738, 301402, 301502], [301506, 302388, 301305, 302266],
  [302262, 302616, 302188, 302604], [302604, 303063, 302484, 303036], [303034, 303194, 302344, 302390],
  [302394, 302406, 301726, 301850], [301837, 302476, 301686, 302310], [302308, 303028, 302306, 302730],
  [302734, 302992, 302504, 302692], [302694, 302728, 301558, 301646], [301645, 302156, 301468, 301726],
  [301734, 301872, 301212, 301578], [301578, 301990, 301502, 301550], [301549, 301890, 301512, 301856],
  [301860, 302068, 301794, 301816], [301816, 301888, 301554, 301710], [301714, 302168, 301704, 301868],
  [301867, 302075, 301774, 301922], [301920, 302160, 301730, 302140], [302137, 302560, 302136, 302512],
  [302514, 302816, 302270, 302330], [302336, 303268, 302305, 303144], [303148, 303408, 302944, 303346],
  [303344, 303850, 303152, 303392], [303396, 303572, 302910, 302950], [302950, 303316, 302654, 302990],
  [302982, 303654, 302910, 303572], [303582, 303785, 303356, 303590], [303592, 304098, 303446, 303982],
  [303982, 305566, 303965, 305116], [305123, 305554, 304865, 305444], [305446, 305580, 304696, 304988],
  [304984, 305202, 303330, 304036], [304040, 305952, 304040, 305736], [305747, 305898, 305102, 305188],
  [305187, 305405, 304746, 304820], [304822, 305304, 304758, 305266], [305260, 305730, 305236, 305572],
  [305570, 305768, 305476, 305736], [305736, 305748, 305476, 305552], [305550, 305745, 305425, 305475],
  [305485, 305588, 305388, 305528], [305518, 306334, 305468, 306188], [306164, 307382, 306164, 307366],
  [307368, 307736, 306984, 307170],
] as const

/** The example trade: bought at the close of this bar. */
const ENTRY = 45
const BOUGHT_AT = Date.UTC(2025, 2, 27, 13)
const TAKE_PROFIT = 310200
const STOP_LOSS = 300900

const WIDTH = 800
const HEIGHT = 300
const HIGH = TAKE_PROFIT + 250
const LOW = STOP_LOSS - 250
const x = (i: number) => ((i + 0.5) * WIDTH) / (BARS.length + 2)
const y = (cents: number) => 10 + ((HIGH - cents) / (HIGH - LOW)) * (HEIGHT - 20)
const n = (v: number) => v.toFixed(1)

function barPaths(up: boolean): { wicks: string; bodies: string } {
  let wicks = ''
  let bodies = ''
  BARS.forEach(([open, high, low, close], i) => {
    if (close >= open !== up) return
    const top = y(Math.max(open, close))
    const bottom = Math.max(y(Math.min(open, close)), top + 1.5)
    wicks += `M${n(x(i))} ${n(y(high))}V${n(y(low))}`
    bodies += `M${n(x(i))} ${n(top)}V${n(bottom)}`
  })
  return { wicks, bodies }
}

function drawing(): string {
  const up = barPaths(true)
  const down = barPaths(false)
  const thin = 'vector-effect="non-scaling-stroke"'
  const level = (cents: number) => `M${n(x(ENTRY))} ${n(y(cents))}H${WIDTH}`
  const grid = [60, 120, 180, 240].map((v) => `M0 ${v}H${WIDTH}`).join('')
  return `
    <path class="sx-login__grid" d="${grid}" ${thin}/>
    <path class="sx-login__up" d="${up.wicks}" ${thin}/>
    <path class="sx-login__down" d="${down.wicks}" ${thin}/>
    <path class="sx-login__up" stroke-width="8.4" d="${up.bodies}"/>
    <path class="sx-login__down" stroke-width="8.4" d="${down.bodies}"/>
    <path class="sx-login__up" stroke-dasharray="5 5" d="${level(TAKE_PROFIT)}" ${thin}/>
    <path class="sx-login__entry" d="${level(BARS[ENTRY]![3])}" ${thin}/>
    <path class="sx-login__down" stroke-dasharray="5 5" d="${level(STOP_LOSS)}" ${thin}/>`
}

const DRAWING = drawing()

function tag(key: MessageKey, cents: number, tone: string): string {
  const left = ((x(ENTRY) - 8) / WIDTH) * 100
  return `<span class="sx-login__tag sx-login__tag--${tone}" style="top:${n((y(cents) / HEIGHT) * 100)}%;left:${n(left)}%">${te(key)}</span>`
}

/** The picture in the active language. */
export function loginPictureHtml(): string {
  const locale = activeLocaleTag()
  const price = (cents: number) =>
    (cents / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const bought = BARS[ENTRY]![3]
  const now = BARS[BARS.length - 1]![3]
  const gain = (now / bought - 1).toLocaleString(locale, {
    style: 'percent',
    signDisplay: 'always',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  const date = new Date(BOUGHT_AT).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return `
    <div class="sx-login__pic-head"><b>${te('login.pic.market')}</b><span>${te('login.pic.example', { date })}</span></div>
    <div class="sx-login__chart">
      <svg viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none" fill="none" role="img" aria-label="${te('login.pic.aria')}">${DRAWING}</svg>
      ${tag('trades.col.takeProfit', TAKE_PROFIT, 'up')}
      ${tag('login.pic.bought', bought, 'entry')}
      ${tag('trades.col.stopLoss', STOP_LOSS, 'down')}
    </div>
    <dl class="sx-login__facts">
      <div><dt>${te('login.pic.boughtAt')}</dt><dd>${price(bought)}</dd></div>
      <div><dt>${te('login.pic.now')}</dt><dd>${price(now)}</dd></div>
      <div><dt>${te('login.pic.open')}</dt><dd class="is-up">${gain}</dd></div>
    </dl>`
}
