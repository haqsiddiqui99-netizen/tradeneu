import './homeBoard.css'
import type { Bar } from '../types'
import type { StoredSession } from '../data/sessionStore'
import type { OpenPosition } from '../replay/replayPositions'
import { quoteToUsd, replayInstrumentSizing } from '../replay/replayInstrumentSizing'
import { bidAskAround, positionMarkPrice, positionUnrealized } from '../replay/replayPositions'
import { fetchMarketBarsSeries } from '../data/marketDataClient'
import { normalizePropRules } from '../prop/propRuleEngine'
import { primarySessionSymbol } from '../sessionTypes'
import { activeLocaleTag, t, tCount, te, type MessageKey } from '../i18n'
import { candleChartHtml, type Level } from './homeCharts'
import { esc, money, num, price, segHtml, when } from './homeFormat'
import { challengeHtml, costsHtml, hoursHtml, sureHtml, type ChallengeView, type RuleSetId } from './homeInsightCards'
import { homePositions, type HabitId, type HomePosition } from './homeInsights'
import { createSurprise, type SurpriseReplayDraft } from './homeSurprise'
import { tellHtml } from './homeTell'
import { computeSessionPulseStats, formatPulseDuration, monthShortLabel } from './dashboardPerfStats'
import {
  collectHomeTrades,
  lossesToReview,
  marketHoursBetween,
  monthRows,
  previewBars,
  resultsBySession,
  sessionProgress,
  summarizeTrades,
  symbolRows,
  tradesInRange,
  tradesUntilClear,
  type HomeRange,
  type HomeSummary,
  type HomeTrade,
} from './homeStats'

/**
 * The dashboard home page: a new trader gets two ways in plus a surprise market,
 * a trader with sessions gets them back in one click along with what their
 * trades say so far.
 *
 * Buttons that start, resume or open things use the dashboard's own
 * `data-action` hooks, so they behave exactly as they do elsewhere.
 */

const BAR_SEC = 900
const BARS_SHOWN = 62
/** Reaches back over a weekend plus a holiday. */
const PREVIEW_LOOKBACK_SEC = 5 * 86_400
/** One-minute bars that finish the candle still forming at the replay position. */
const MINUTES_LOOKBACK_SEC = 3 * 3_600
/** Second try: far enough back to reach Friday's last minutes from a weekend. */
const MINUTES_LOOKBACK_CLOSED_SEC = 4 * 86_400
/** Enough for a one-day market holiday or an overnight stock-index close. */
const MAX_GAP_HOURS = 28
const MAX_RUNS_SHOWN = 4
const MIN_TRADES_FOR_STATS = 10
const MIN_TRADES_TO_JUDGE = 30
/** Beyond this, "keep testing" is no longer useful advice. */
const MAX_TRADES_TO_SUGGEST = 300

type TimeTab = 'daily' | 'weekly' | 'monthly' | 'yearly'
type HelpId = 'avg' | 'win' | 'pf' | 'dd'

export type HomeBoardDeps = {
  getSessions: () => StoredSession[]
  getLastSessionId: () => string | null
  openJournal: (tradeKey: string) => void
  /** Opens the new-session form with these fields filled in. */
  startReplay: (draft: SurpriseReplayDraft) => void
}

export type HomeBoard = { sync: () => void }

const ARROW = '<span class="hb-path__arrow" aria-hidden="true"><i class="fa-solid fa-arrow-right"></i></span>'

/** Splits the equity chart: running total on top, drop from the peak below. */
function equityGeometry(s: HomeSummary) {
  const W = 600
  const totals = s.curve.map((c) => c.total)
  const max = Math.max(...totals, 0)
  const min = Math.min(...totals, 0)
  const span = max - min || 1
  const x = (i: number) => (i / Math.max(1, s.curve.length - 1)) * W
  const y = (v: number) => 8 + ((max - v) / span) * 186
  const dropY = (v: number) => 222 + (s.worstDrop ? v / s.worstDrop : 0) * 60
  return { W, H: 290, max, min, span, x, y, dropY }
}

function equityChartHtml(s: HomeSummary): string {
  const g = equityGeometry(s)
  const path = (f: (c: { total: number; drop: number }) => number) =>
    s.curve.map((c, i) => `${i ? 'L' : 'M'}${g.x(i).toFixed(1)} ${f(c).toFixed(1)}`).join('')
  const eq = path((c) => g.y(c.total))
  const dd = path((c) => g.dropY(c.drop))
  const raw = g.span / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((m) => m >= raw) ?? raw
  const ticks: { y: number; label: string }[] = []
  for (let v = Math.ceil(g.min / step) * step; v <= g.max; v += step) {
    ticks.push({ y: g.y(v), label: money(Math.abs(v) < step / 1000 ? 0 : v) })
  }
  if (s.worstDrop < 0) ticks.push({ y: g.dropY(s.worstDrop), label: money(s.worstDrop) })
  return `<div class="hb-eq" data-hb-eq>
    <svg viewBox="0 0 ${g.W} ${g.H}" preserveAspectRatio="none" role="img" aria-label="${te('home.equityAria')}">
      ${ticks.map((k) => `<line x1="0" x2="${g.W}" y1="${k.y.toFixed(1)}" y2="${k.y.toFixed(1)}" class="hb-grid" vector-effect="non-scaling-stroke"/>`).join('')}
      <path d="${eq}L${g.W} ${g.y(0).toFixed(1)}L0 ${g.y(0).toFixed(1)}Z" class="hb-eq__area"/>
      <path d="${eq}" class="hb-eq__line" vector-effect="non-scaling-stroke"/>
      <path d="${dd}L${g.W} 222L0 222Z" class="hb-eq__drop-area"/>
      <path d="${dd}" class="hb-eq__drop" vector-effect="non-scaling-stroke"/>
      <line x1="-10" x2="-10" y1="0" y2="${g.H}" class="hb-eq__hair" data-hb-eq-hair vector-effect="non-scaling-stroke"/>
    </svg>
    ${ticks.map((k) => `<span class="hb-eq__tick" style="top:${((k.y / g.H) * 100).toFixed(2)}%">${esc(k.label)}</span>`).join('')}
  </div>
  <div class="hb-eq__ends"><span>${te('home.tradeNo', { n: 1 })}</span>${s.count > 1 ? `<span>${te('home.tradeNo', { n: num(s.count) })}</span>` : ''}</div>`
}

/* ── Board ──────────────────────────────────────────────────────────────── */

export function mountHomeBoard(host: HTMLElement, deps: HomeBoardDeps): HomeBoard {
  let range: HomeRange = 'all'
  let help: HelpId | null = null
  let reviewing = false
  let timeTab: TimeTab = 'daily'
  let pickedId: string | null = null
  let summary: HomeSummary = summarizeTrades([])
  let habit: HabitId | null = null
  const challenge: ChallengeView = { sessionId: '', risk: 1, rules: 'mine' }
  const surprise = createSurprise(() => (deps.getSessions().length ? null : host.querySelector<HTMLElement>('[data-hb-replay]')), deps.startReplay)

  /** Bars per session and replay position. `null` while loading, `[]` when there are none. */
  const previews = new Map<string, Bar[] | null>()
  const retried = new Set<string>()

  function loadPreview(session: StoredSession, cursorSec: number): Bar[] | null {
    const symbol = primarySessionSymbol(session.assets)
    const key = `${session.id}|${symbol}|${cursorSec}`
    const hit = previews.get(key)
    if (hit !== undefined) return hit
    previews.set(key, null)
    const done = (bars: Bar[]) => {
      previews.set(key, bars)
      if (host.isConnected) renderReplay()
    }
    // A failed request must not stick: try once more now, then on any later refresh.
    const failed = () => {
      if (retried.has(key)) {
        retried.delete(key)
        done([])
        window.setTimeout(() => previews.delete(key), 15_000)
        return
      }
      retried.add(key)
      window.setTimeout(() => {
        previews.delete(key)
        if (host.isConnected) renderReplay()
      }, 1_500)
    }
    const get = (interval: string, back: number) =>
      fetchMarketBarsSeries(symbol, undefined, {
        interval,
        startSec: cursorSec - back,
        endSec: cursorSec,
        minBars: 2,
      })
    const minutesBack = retried.has(key) ? MINUTES_LOOKBACK_CLOSED_SEC : MINUTES_LOOKBACK_SEC
    Promise.all([get('15m', PREVIEW_LOOKBACK_SEC), get('1m', minutesBack)]).then(
      ([quarters, minutes]) => {
        const bars = (previewBars(quarters?.bars ?? [], minutes?.bars ?? [], cursorSec) ?? []).slice(-BARS_SHOWN)
        const last = bars[bars.length - 1]
        // The server may answer with a partly filled range while it fetches the rest.
        // An old bar must not pass for the current price.
        if (last && marketHoursBetween(last.time, cursorSec) <= MAX_GAP_HOURS) done(bars)
        else failed()
      },
      failed,
    )
    return null
  }

  function runs(): { list: StoredSession[]; anyRunning: boolean; total: number } {
    const all = deps.getSessions()
    const running = all.filter((s) => !sessionProgress(s).finished)
    const source = running.length ? running : all
    // The session the trader had open last always leads.
    const lastId = deps.getLastSessionId()
    const ordered = [...source].sort((a, b) => Number(b.id === lastId) - Number(a.id === lastId))
    return { list: ordered.slice(0, MAX_RUNS_SHOWN), anyRunning: running.length > 0, total: source.length }
  }

  function pathHtml(o: {
    no: string
    title: string
    sub: string
    desc: string
    attrs: string
    lead?: boolean
  }): string {
    return `<button type="button" class="hb-path${o.lead ? ' hb-path--lead' : ''}" ${o.attrs}>
      <span class="hb-path__no" aria-hidden="true">${o.no}</span>
      <span class="hb-path__main"><span class="hb-path__title">${esc(o.title)}</span><span class="hb-path__sub">${esc(o.sub)}</span><span class="hb-path__desc">${esc(o.desc)}</span></span>
      ${ARROW}
    </button>`
  }

  function takenLine(s: StoredSession): string {
    const closed = s.replayState?.account.closedTrades.length ?? 0
    const open = s.replayState?.account.positions.length ?? 0
    const taken = closed + open ? t('home.taken', { count: num(closed + open) }) : t('home.noneTaken')
    return open ? `${taken} ${t('home.openNow', { count: num(open) })}` : taken
  }

  /* Replay card */

  function rowsHtml(rows: [string, string][]): string {
    return `<dl class="hb-facts">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`
  }

  function levelRows(entry: number, stop: number | null, target: number | null, long: boolean): [string, string][] {
    return [
      [t(long ? 'home.boughtAt' : 'home.soldAt'), price(entry)],
      [t('home.exitIfWrong'), stop == null ? t('home.notSet') : price(stop)],
      [t('home.takeProfit'), target == null ? t('home.notSet') : price(target)],
    ]
  }

  function resultHtml(state: string, value: string, tone: 'up' | 'down' | '', note: string): string {
    return `<div><div class="hb-mute">${esc(state)}</div><div class="hb-result ${tone ? `hb-t-${tone}` : ''}">${esc(value)}</div><div class="hb-result__note">${esc(note)}</div></div>`
  }

  function positionLevels(p: OpenPosition, bars: Bar[]): Level[] {
    const found = bars.findIndex((b) => b.time + BAR_SEC > p.entryTime)
    const fromBar = found < 0 ? bars.length - 1 : found
    const out: Level[] = [{ price: p.entryPrice, label: t('home.entry'), tone: 'flat', fromBar }]
    if (p.takeProfit != null) out.push({ price: p.takeProfit, label: t('home.target'), tone: 'up', fromBar })
    if (p.stopLoss != null) out.push({ price: p.stopLoss, label: t('home.stop'), tone: 'down', fromBar })
    return out
  }

  function sessionReplayHtml(session: StoredSession): string {
    const prog = sessionProgress(session)
    const symbol = primarySessionSymbol(session.assets) || session.assets
    const bars = prog.cursorSec != null ? loadPreview(session, prog.cursorSec) : []
    const last = bars?.length ? bars[bars.length - 1]! : null
    const account = session.replayState?.account
    const positions = account?.positions ?? []
    const closed = account?.closedTrades ?? []
    const position = positions[positions.length - 1]

    let side: string
    if (position) {
      const long = position.direction === 'long'
      const rows = levelRows(position.entryPrice, position.stopLoss, position.takeProfit, long)
      const state = positions.length > 1 ? t('home.openNow', { count: num(positions.length) }) : t('home.stillOpen')
      const size = position.qty * (position.contractSize ?? 1)
      const risk = position.stopLoss != null ? Math.abs(position.entryPrice - position.stopLoss) * size * quoteToUsd(position.quoteUsd, position.stopLoss) : null
      const reward = position.takeProfit != null ? Math.abs(position.takeProfit - position.entryPrice) * size * quoteToUsd(position.quoteUsd, position.takeProfit) : null
      const note =
        positions.length === 1 && risk && reward
          ? t('home.riskedFor', { risk: money(risk), reward: money(reward) })
          : t('home.openInReplay')
      if (last) {
        // Same buy and sell prices as the chart, so both show the same profit.
        const { bid, ask } = bidAskAround(last.close, replayInstrumentSizing(symbol))
        const pnl = positions.reduce((sum, p) => sum + positionUnrealized(p, positionMarkPrice(p.direction, bid, ask)), 0)
        const value = t(pnl >= 0 ? 'home.youreUp' : 'home.youreDown', { amount: money(Math.abs(pnl)) })
        side = resultHtml(state, value, pnl >= 0 ? 'up' : 'down', note)
      } else {
        side = resultHtml(state, symbol, '', note)
      }
      side += rowsHtml(rows)
    } else {
      const net = closed.reduce((sum, x) => sum + x.pnl, 0)
      side = closed.length
        ? resultHtml(
            t('home.sessionSoFar'),
            t(net >= 0 ? 'home.youreUp' : 'home.youreDown', { amount: money(Math.abs(net)) }),
            net >= 0 ? 'up' : 'down',
            t('home.noOpenTrade'),
          )
        : resultHtml(t('home.noOpenTrade'), t('home.ready'), '', t('home.waitForSetup'))
      side += rowsHtml([[t('home.takenLabel'), num(closed.length)]])
    }

    const chart =
      bars === null
        ? `<div class="hb-chart hb-chart--empty" aria-busy="true"><p>${te('home.previewLoading')}</p></div>`
        : bars.length < 2
          ? `<div class="hb-chart hb-chart--empty"><p>${te('home.previewMissing')}</p></div>`
          : candleChartHtml(bars, position ? positionLevels(position, bars) : [], prog.finished ? bars.length : Math.round(BARS_SHOWN * 1.5))

    return `
      <div class="hb-replay__main">
        <div class="hb-replay__head"><strong>${esc(symbol)}</strong><span class="hb-mute">${te('home.min15')}</span>${last ? `<strong>${price(last.close)}</strong>` : ''}${prog.cursorSec != null ? `<span class="hb-mute">${esc(when(prog.cursorSec))}</span>` : ''}</div>
        ${chart}
      </div>
      <div class="hb-replay__side">
        ${side}
        <div class="hb-progress">
          ${prog.percent != null ? `<div class="hb-progress__row"><span>${te('home.progress')}</span><strong>${prog.percent}%</strong></div><div class="hb-bar"><span style="width:${prog.percent}%"></span></div>` : ''}
          <button type="button" class="hb-btn hb-btn--fill" data-action="resume-session" data-session-id="${esc(session.id)}">${te(prog.finished ? 'home.openSession' : 'home.resumeSession')}</button>
        </div>
      </div>`
  }

  function pickedSession(): StoredSession | null {
    const { list } = runs()
    return list.find((s) => s.id === pickedId) ?? list[0] ?? null
  }

  function renderReplay() {
    const slot = host.querySelector<HTMLElement>('[data-hb-replay]')
    if (!slot) return
    const session = pickedSession()
    if (!session) return surprise.render()
    keepFocus(() => {
      slot.innerHTML = sessionReplayHtml(session)
    })
  }

  /* Results */

  function helpRows(id: HelpId, s: HomeSummary): [MessageKey, string][] {
    const goodAbove = s.breakEvenPct != null && s.winPct > s.breakEvenPct
    const good: Record<HelpId, string> = {
      avg: t(s.low > 0 ? 'home.help.avgGood' : s.average > 0 ? 'home.help.avgMaybe' : 'home.help.avgBad'),
      win:
        s.breakEvenPct == null
          ? t('home.oneWay')
          : t(goodAbove ? 'home.help.winGood' : 'home.help.winBad', {
              even: num(Math.round(s.breakEvenPct)),
              win: num(Math.round(s.winPct)),
            }),
      pf: t(s.net > 0 ? 'home.help.pfGood' : 'home.help.pfBad'),
      dd: t(s.net > -s.worstDrop ? 'home.help.ddGood' : 'home.help.ddBad'),
    }
    return [
      ['home.help.means', t(`home.help.${id}` as MessageKey)],
      ...(s.count >= MIN_TRADES_FOR_STATS ? ([['home.help.isGood', good[id]]] as [MessageKey, string][]) : []),
    ]
  }

  function resultsHtml(s: HomeSummary, everTraded: boolean, bots: string): string {
    const head = `<div class="hb-card__head"><h2 class="hb-h2">${te('home.working')}</h2>${segHtml(
      'range',
      [
        { id: '30', label: t('home.days', { n: 30 }) },
        { id: '90', label: t('home.days', { n: 90 }) },
        { id: 'all', label: t('perf.rangeAll') },
      ],
      range,
      t('home.periodAria'),
    )}</div>`
    if (!s.count) {
      return `<div class="hb-card hb-results">${head}<p class="hb-lead">${te(everTraded ? 'home.noneInPeriod' : 'home.noneYet')}</p>${bots}</div>`
    }

    const oftenKey = s.wins > s.losses ? 'more' : s.wins < s.losses ? 'less' : 'even'
    const sizeKey = s.averageWin > s.averageLoss ? 'big' : 'small'
    const sentence =
      s.wins && s.losses
        ? t(`home.say.${oftenKey}.${sizeKey}` as MessageKey, { win: money(s.averageWin), loss: money(s.averageLoss) })
        : t('home.oneWay')

    const few = s.count < MIN_TRADES_TO_JUDGE
    const tone = few ? '' : s.low > 0 ? 'hb-luck--good' : s.high < 0 ? 'hb-luck--bad' : ''
    const luck = few ? 'few' : s.low > 0 ? 'good' : s.high < 0 ? 'bad' : 'early'
    const luckWhy = t(`home.luck.${luck}Why` as MessageKey, {
      count: num(MIN_TRADES_TO_JUDGE - s.count),
      low: money(s.low, { sign: true }),
      high: money(s.high, { sign: true }),
    })

    const enough = s.count >= MIN_TRADES_FOR_STATS
    const winPct = Math.round(s.winPct)
    const tiles: { id: HelpId; label: string; value: string; note: string }[] = [
      {
        id: 'avg',
        label: t('home.kpi.avg'),
        value: money(s.average, { sign: true }),
        note:
          s.averageR != null
            ? `${s.averageR < 0 ? '−' : '+'}${num(Math.abs(s.averageR), 2)}R`
            : t('home.kpi.avgNote'),
      },
      {
        id: 'pf',
        label: t('home.kpi.pf'),
        value: s.profitFactor == null ? '–' : num(s.profitFactor, 2),
        note: t('home.kpi.pfNote', { won: money(s.grossWin), lost: money(s.grossLoss) }),
      },
      {
        id: 'win',
        label: t('home.kpi.win'),
        value: `${winPct}%`,
        note: t('home.kpi.winNote', { won: num(s.wins), lost: num(s.losses) }),
      },
      {
        id: 'dd',
        label: t('home.kpi.dd'),
        value: money(Math.abs(s.worstDrop)),
        note: t('home.kpi.ddNote'),
      },
    ]

    return `<div class="hb-card hb-results">${head}
      <div>
        <p class="hb-headline">${te(s.net >= 0 ? 'home.upAfter' : 'home.downAfter', { amount: money(Math.abs(s.net)), trades: tCount('unit.trades', s.count) })}</p>
        <p class="hb-sentence">${esc(sentence)}</p>
        <p class="hb-luck ${tone}"><strong>${te(`home.luck.${luck}` as MessageKey)}</strong> ${esc(luckWhy)}</p>
        ${bots}
      </div>
      <div class="hb-kpis">${tiles
        .map(
          (k) => `<button type="button" class="hb-kpi" data-hb="help:${k.id}" aria-expanded="${help === k.id}">
            <span class="hb-kpi__label"><span>${esc(k.label)}</span><span class="hb-kpi__q" aria-hidden="true">?</span></span>
            <span class="hb-kpi__value${enough ? '' : ' hb-kpi__value--wait'}">${enough ? esc(k.value) : te('home.after10')}</span>
            <span class="hb-kpi__note">${enough ? esc(k.note) : te('home.toGo', { count: MIN_TRADES_FOR_STATS - s.count })}</span>
          </button>`,
        )
        .join('')}</div>
      ${help ? `<dl class="hb-help" role="status">${helpRows(help, s).map(([k, v]) => `<div><dt>${te(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
      <div class="hb-eqwrap">
        <h3 class="hb-h3">${te('home.equity')}</h3>
        <div class="hb-mute" data-hb-eq-read aria-live="polite">${te('home.equityRead')}</div>
        ${equityChartHtml(s)}
      </div>
    </div>`
  }

  function nextHtml(all: HomeTrade[], session: StoredSession): string {
    type Step = { title: string; desc: string; btn: string; attrs: string; extra?: string }
    const steps: Step[] = []
    const resume = (id: string) => `data-action="resume-session" data-session-id="${esc(id)}"`
    const total = summarizeTrades(all)
    if (!all.length) {
      steps.push({ title: t('home.next.first'), desc: t('home.next.firstDesc'), btn: t('home.resumeSession'), attrs: resume(session.id) })
    } else if (all.length < MIN_TRADES_TO_JUDGE) {
      steps.push({
        title: t('home.next.more', { count: num(MIN_TRADES_TO_JUDGE - all.length) }),
        desc: t('home.next.moreDesc'),
        btn: t('home.resumeSession'),
        attrs: resume(session.id),
      })
    }
    const losses = lossesToReview(all)
    if (losses.length && all.length >= MIN_TRADES_FOR_STATS) {
      steps.push({
        title: t('home.next.review'),
        desc: t('home.next.reviewDesc'),
        btn: t(reviewing ? 'home.next.hide' : 'home.next.show'),
        attrs: `data-hb="review:toggle" aria-expanded="${reviewing}"`,
        extra: reviewing
          ? `<ul class="hb-losses">${losses
              .map(
                (l) => `<li><strong>${esc(money(l.pnl))}</strong><span class="hb-losses__what"><span>${esc(l.symbol)}</span><span class="hb-mute">${esc(l.sessionName)}</span></span>
                  <button type="button" class="hb-btn" data-hb="journal:${esc(l.key)}" aria-label="${te('home.next.reviewAria', { symbol: l.symbol, amount: money(l.pnl) })}">${te('home.next.reviewBtn')}</button></li>`,
              )
              .join('')}</ul>`
          : undefined,
      })
    }
    if (total.count >= MIN_TRADES_TO_JUDGE) {
      const results = resultsBySession(all).filter((r) => r.summary.count >= MIN_TRADES_FOR_STATS)
      const maybe = results.find(
        (r) => r.summary.average > 0 && r.summary.low <= 0 && tradesUntilClear(r.summary) <= MAX_TRADES_TO_SUGGEST,
      )
      if (maybe) {
        // A finished replay has no bars left, so more trades need a fresh one.
        const source = deps.getSessions().find((s) => s.id === maybe.id)
        const done = !source || sessionProgress(source).finished
        steps.push({
          title: t('home.next.keep', { name: maybe.name }),
          desc: t('home.next.keepDesc', { count: num(tradesUntilClear(maybe.summary)) }),
          btn: t(done ? 'dash.hero.pathNewTitle' : 'home.openSession'),
          attrs: done ? 'data-action="backtest"' : resume(maybe.id),
        })
      }
      const worst = results[results.length - 1]
      if (worst && worst !== maybe && worst.summary.net < 0 && worst.summary.count >= 20) {
        steps.push({
          title: t('home.next.rethink', { name: worst.name }),
          desc: t('home.next.rethinkDesc', { amount: money(Math.abs(worst.summary.net)), trades: tCount('unit.trades', worst.summary.count) }),
          btn: t('home.next.details'),
          attrs: 'data-hb="go:analytics"',
        })
      }
    }
    if (!steps.length) {
      steps.push({ title: t('home.next.going'), desc: t('home.next.moreDesc'), btn: t('dash.hero.pathNewTitle'), attrs: 'data-action="backtest"' })
    }
    // The open list needs the room, so the other suggestions step aside for it.
    const shown = reviewing ? steps.filter((s) => s.extra) : steps.slice(0, 3)
    return `<div class="hb-card hb-next"><h2 class="hb-h2">${te('home.next')}</h2>${(shown.length ? shown : steps.slice(0, 3))
      .map(
        (s, i) => `<div class="hb-step${i ? '' : ' hb-step--lead'}"><span class="hb-step__title">${esc(s.title)}</span><span class="hb-mute">${esc(s.desc)}</span>
          <button type="button" class="hb-btn${i ? '' : ' hb-btn--fill'}" ${s.attrs}>${esc(s.btn)}</button>${s.extra ?? ''}</div>`,
      )
      .join('')}</div>`
  }

  function timeHtml(sessions: StoredSession[]): string {
    const pulse = computeSessionPulseStats(sessions, 'lifetime')
    const points: { label: string; full: string; ms: number }[] =
      timeTab === 'daily'
        ? pulse.practiceDays.map((d) => ({
            label: new Intl.DateTimeFormat(activeLocaleTag(), { weekday: 'short' }).format(new Date(d.year, d.month, d.date)),
            full: d.fullLabel,
            ms: d.practiceMs,
          }))
        : timeTab === 'weekly'
          ? pulse.practiceWeeks.map((w) => ({ label: w.label, full: w.fullLabel, ms: w.practiceMs }))
          : timeTab === 'monthly'
            ? pulse.practiceMonths.map((m) => ({ label: monthShortLabel(m.year, m.month), full: `${monthShortLabel(m.year, m.month)} ${m.year}`, ms: m.practiceMs }))
            : pulse.practiceYears.map((y) => ({ label: y.label, full: y.label, ms: y.practiceMs }))
    const max = Math.max(...points.map((p) => p.ms), 1)
    const total = points.reduce((sum, p) => sum + p.ms, 0)
    const dur = (ms: number) => (ms > 0 ? formatPulseDuration(ms) : '0m')
    const short = (ms: number) => {
      if (ms <= 0) return ''
      const h = ms / 3_600_000
      return h < 1 ? `${Math.max(1, Math.round(h * 60))}m` : `${num(h, h < 10 ? 1 : 0)}h`
    }
    const tabs: TimeTab[] = ['daily', 'weekly', 'monthly', 'yearly']
    return `<div class="hb-card hb-time">
      <div class="hb-card__head"><div><h2 class="hb-h2 hb-h2--sm">${te('charts.timeInvested')}</h2><div class="hb-mute hb-small">${te(`home.time.${timeTab}` as MessageKey, { time: dur(total) })}</div></div>
      ${segHtml('time', tabs.map((id) => ({ id, label: id[0]!.toUpperCase(), aria: t(`charts.${id}` as MessageKey) })), timeTab, t('charts.timeInvestedRangeAria'), 'hb-seg--sm')}</div>
      <div class="hb-cols" role="img" aria-label="${esc(points.map((p) => `${p.full}: ${dur(p.ms)}`).join(', '))}">${points
        .map((p) => {
          const size = Math.round((p.ms / max) * 100)
          return `<div class="hb-col" title="${esc(`${p.full}: ${dur(p.ms)}`)}"><div class="hb-col__plot"><span style="flex:${100 - size} 0 0"></span><span class="hb-col__value">${short(p.ms)}</span><span class="hb-col__bar" style="flex:${size} 0 0"></span></div><span class="hb-mute">${esc(p.label)}</span></div>`
        })
        .join('')}</div>
    </div>`
  }

  function symbolsHtml(trades: HomeTrade[]): string {
    const rows = symbolRows(trades)
    const top = rows[0]!
    const low = rows[rows.length - 1]!
    const read =
      rows.length === 1
        ? t('home.sym.one')
        : [
            top.net > 0 ? t('home.sym.best', { symbol: top.symbol }) : t('home.sym.none'),
            low.net < 0 ? t('home.sym.worst', { symbol: low.symbol }) : '',
          ]
            .filter(Boolean)
            .join(' ')
    // Keep the winner and the loser in view when there are many markets.
    const shown = rows.length > 6 ? [...rows.slice(0, 3), ...rows.slice(-3)] : rows
    const max = Math.max(...shown.map((r) => r.count))
    const w = (n: number) => `calc((100% - 40px) * ${(n / max).toFixed(3)})`
    return `<div class="hb-card"><div><h2 class="hb-h2 hb-h2--sm">${te('charts.tradesBySymbol')}</h2><div class="hb-mute hb-small">${esc(read)}</div></div>
      <div class="hb-syms">${shown
        .map(
          (r) => `<div class="hb-sym" title="${esc(`${r.symbol}: ${t('home.kpi.winNote', { won: num(r.wins), lost: num(r.count - r.wins) })}`)}"><span class="hb-sym__name">${esc(r.symbol)}</span><span class="hb-sym__bars">${r.wins ? `<span class="hb-sym__won" style="width:${w(r.wins)}"></span>` : ''}${r.count > r.wins ? `<span class="hb-sym__lost" style="width:${w(r.count - r.wins)}"></span>` : ''}<span class="hb-mute hb-small">${num(r.count)}</span></span><span class="hb-sym__net hb-t-${r.net >= 0 ? 'up' : 'down'}">${esc(money(r.net, { sign: true }))}</span></div>`,
        )
        .join('')}</div>
      <div class="hb-legend"><span><i class="hb-key hb-key--won"></i>${te('home.sym.won')}</span><span><i class="hb-key hb-key--lost"></i>${te('home.sym.lost')}</span><span>${te('home.sym.count')}</span></div>
    </div>`
  }

  function monthsHtml(trades: HomeTrade[], s: HomeSummary): string {
    const enough = s.count >= MIN_TRADES_FOR_STATS
    const even = s.breakEvenPct
    const read = !enough
      ? t('home.month.wait', { count: MIN_TRADES_FOR_STATS - s.count })
      : even != null
        ? t('home.month.even', { percent: num(Math.round(even)) })
        : t('home.oneWay')
    let body = ''
    if (enough) {
      const rows = monthRows(trades).map((m) => ({ ...m, pct: Math.round((m.wins / m.count) * 100), few: m.count < 10 }))
      const px = 104 / Math.max(even ?? 1, 1, ...rows.map((r) => r.pct))
      body = `<div class="hb-months">${even != null ? `<div class="hb-months__even" aria-hidden="true" style="top:${Math.round(130 - even * px)}px"></div>` : ''}${rows
        .map((r) => {
          const label = monthShortLabel(r.year, r.month)
          return `<div class="hb-month" title="${esc(`${label} ${r.year}: ${t('home.kpi.winNote', { won: num(r.wins), lost: num(r.count - r.wins) })}`)}"><div class="hb-month__plot"><span class="hb-month__value">${r.pct}%</span><span class="hb-month__bar${r.few ? ' hb-month__bar--few' : ''}" style="height:${Math.round(r.pct * px)}px"></span></div><span class="hb-month__name">${esc(label)}</span><span class="hb-mute hb-month__n">${esc(tCount('unit.trades', r.count))}${r.few ? `<br>${te('home.month.few')}` : ''}</span></div>`
        })
        .join('')}</div>`
    }
    return `<div class="hb-card"><div><h2 class="hb-h2 hb-h2--sm">${te('home.month.title')}</h2><div class="hb-mute hb-small">${esc(read)}</div></div>${body}</div>`
  }

  /** Automated tests keep only a total, so they are reported beside the trades, not mixed in. */
  function botsHtml(sessions: StoredSession[]): string {
    const bots = sessions.filter((s) => s.lastBacktest && !s.replayState?.account.closedTrades.length)
    if (!bots.length) return ''
    const net = bots.reduce((sum, s) => sum + s.lastBacktest!.netPnl, 0)
    const trades = bots.reduce((sum, s) => sum + s.lastBacktest!.totalTrades, 0)
    return `<p class="hb-mute hb-bots">${te('home.bots', { amount: money(net, { sign: true }), trades: tCount('unit.trades', trades) })}</p>`
  }

  /* Page */

  function titleHtml(lead: string, accent: string): string {
    return `<h1 class="hb-title">${esc(lead)}<br><span>${esc(accent)}</span></h1>`
  }

  function newUserHtml(): string {
    return `<header class="hb-top"><div class="hb-top__text"><h1>${te('home.sp.title')}</h1><p class="hb-mute">${te('home.sp.sub')}</p></div>
        <div class="hb-top__go">
          <button type="button" class="hb-btn hb-btn--fill" data-action="backtest"><i class="fa-solid fa-play" aria-hidden="true"></i> ${te('dash.hero.pathFirstTitle')}</button>
          <button type="button" class="hb-btn" data-action="open-strategy">${te('dash.hero.pathStrategyTitle')}</button>
        </div></header>
      <section class="hb-card hb-replay" data-hb-replay aria-label="${te('home.sp.title')}"></section>
      ${tellHtml()}`
  }

  function challengeRowHtml(sessions: StoredSession[], positions: HomePosition[]): string {
    const names = sessions.filter((s) => positions.some((p) => p.sessionId === s.id)).map((s) => ({ id: s.id, name: s.name }))
    // The trader's own challenge rules, from the challenge session opened last.
    const mine = sessions
      .filter((s) => s.sessionType === 'prop' && s.propRules)
      .sort((a, b) => (b.lastOpenedAt ?? b.createdAt) - (a.lastOpenedAt ?? a.createdAt))[0]
    return `<section class="hb-split">${challengeHtml(positions, names, challenge, mine ? normalizePropRules(mine.propRules) : null)}${sureHtml(positions, names)}</section>`
  }

  function activeHtml(sessions: StoredSession[]): string {
    const { list, anyRunning, total } = runs()
    const picked = pickedSession()!
    // The big card always goes back to the last replay, whichever one is previewed below.
    const lead = list[0]!
    const prog = sessionProgress(lead)
    const all = collectHomeTrades(sessions)
    const trades = tradesInRange(all, range)
    summary = summarizeTrades(trades)
    const positions = homePositions(all)
    return `${anyRunning ? titleHtml(t('dash.hero.resumeTitle'), t('dash.hero.resumeAccent')) : titleHtml(t('home.doneTitle'), t('home.doneAccent'))}
      <div class="hb-paths">
        ${pathHtml({
          no: '01',
          title: anyRunning ? t('dash.hero.resumeSession', { name: lead.name }) : lead.name,
          sub: !anyRunning ? t('home.finished') : prog.percent != null ? t('home.runningAt', { percent: prog.percent }) : t('home.running'),
          desc: takenLine(lead),
          attrs: `data-action="resume-session" data-session-id="${esc(lead.id)}"`,
          lead: true,
        })}
        ${pathHtml({ no: '02', title: t('dash.hero.pathNewTitle'), sub: t('dash.hero.pathNewLink'), desc: t('dash.hero.pathNewDesc'), attrs: 'data-action="backtest"' })}
      </div>
      ${all.length ? challengeRowHtml(sessions, positions) : ''}
      <div class="hb-section">
        <div class="hb-card__head"><div><h2 class="hb-h2">${te(anyRunning ? 'home.runs' : 'home.runsDone')}</h2><div class="hb-mute">${esc(tCount('unit.sessions', total))}. ${te('home.runsSub')}</div></div>
        ${total > list.length ? `<button type="button" class="hb-btn" data-hb="go:sessions">${te('home.seeAll')}</button>` : ''}</div>
        <div class="hb-runs" role="group" aria-label="${te(anyRunning ? 'home.runs' : 'home.runsDone')}">${list
          .map((s) => {
            const p = sessionProgress(s)
            return `<button type="button" class="hb-run" data-hb="run:${esc(s.id)}" aria-pressed="${s.id === picked.id}"><span class="hb-run__row"><strong>${esc(s.name)}</strong>${p.percent != null ? `<strong>${p.percent}%</strong>` : ''}</span><span class="hb-bar hb-bar--thin"><span style="width:${p.percent ?? 0}%"></span></span><span class="hb-mute hb-small">${esc(primarySessionSymbol(s.assets) || s.assets)}. ${esc(takenLine(s))}</span></button>`
          })
          .join('')}</div>
      </div>
      <section class="hb-card hb-replay" data-hb-replay aria-label="${te('home.previewAria')}"></section>
      <section class="hb-split">
        ${resultsHtml(summary, all.length > 0, botsHtml(sessions))}
        <div class="hb-split__side">${nextHtml(all, lead)}${trades.length ? costsHtml(positions, homePositions(trades), summary.net, habit, MIN_TRADES_FOR_STATS) : timeHtml(sessions)}</div>
      </section>
      ${trades.length ? `<section class="hb-split hb-split--low">${hoursHtml(trades)}<div class="hb-split__side">${timeHtml(sessions)}</div></section>` : ''}
      ${trades.length ? `<section class="hb-pair">${symbolsHtml(trades)}${monthsHtml(trades, summary)}</section>` : ''}`
  }

  /** Re-rendering replaces the pressed button; put keyboard focus back on its replacement. */
  function keepFocus(draw: () => void) {
    const el = document.activeElement as HTMLElement | null
    const id = el && host.contains(el) ? el.getAttribute('data-hb') : null
    draw()
    if (!id) return
    const next = [...host.querySelectorAll<HTMLElement>('[data-hb]')].find((b) => b.getAttribute('data-hb') === id)
    if (next && next !== document.activeElement) next.focus({ preventScroll: true })
  }

  function sync() {
    const sessions = deps.getSessions()
    if (sessions.length) surprise.stop()
    keepFocus(() => {
      host.innerHTML = `<div class="hb${sessions.length ? '' : ' hb--new'}">${sessions.length ? activeHtml(sessions) : newUserHtml()}</div>`
      renderReplay()
    })
  }

  function onAction(e: Event) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-hb]')
    if (!btn) return
    const id = btn.getAttribute('data-hb')!
    const at = id.indexOf(':')
    const kind = id.slice(0, at)
    const value = id.slice(at + 1)
    switch (kind) {
      case 'range':
        range = value as HomeRange
        break
      case 'help':
        help = help === value ? null : (value as HelpId)
        break
      case 'time':
        timeTab = value as TimeTab
        break
      case 'run':
        pickedId = value
        break
      case 'review':
        reviewing = !reviewing
        break
      case 'journal':
        deps.openJournal(value)
        return
      case 'go':
        document.querySelector<HTMLButtonElement>(`[data-sx-side-link="${value}"]`)?.click()
        return
      case 'habit':
        habit = habit === value ? null : (value as HabitId)
        break
      case 'ch-risk':
        challenge.risk = Number(value)
        break
      case 'ch-rules':
        challenge.rules = value as RuleSetId
        break
      case 'sp':
        surprise.act(value)
        return
      default:
        return
    }
    sync()
  }

  host.addEventListener('click', onAction)
  host.addEventListener('change', (e) => {
    const el = e.target as HTMLElement
    if (!(el instanceof HTMLSelectElement) || el.dataset.hb !== 'ch-session:') return
    challenge.sessionId = el.value
    sync()
  })

  const readEquity = (e: PointerEvent) => {
    const plot = (e.target as HTMLElement).closest<HTMLElement>('[data-hb-eq]')
    const read = host.querySelector<HTMLElement>('[data-hb-eq-read]')
    const hair = host.querySelector<SVGLineElement>('[data-hb-eq-hair]')
    if (!read || !hair) return
    if (!plot || e.type === 'pointerleave') {
      if (hair.getAttribute('x1') !== '-10') {
        hair.setAttribute('x1', '-10')
        hair.setAttribute('x2', '-10')
        read.textContent = t('home.equityRead')
      }
      return
    }
    const box = plot.getBoundingClientRect()
    const share = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width))
    const i = Math.round(share * (summary.curve.length - 1))
    const point = summary.curve[i]!
    const x = String(equityGeometry(summary).x(i))
    hair.setAttribute('x1', x)
    hair.setAttribute('x2', x)
    read.textContent = t(point.drop < 0 ? 'home.equityAt' : 'home.equityAtBest', {
      n: num(i),
      total: money(point.total),
      drop: money(Math.abs(point.drop)),
    })
  }
  host.addEventListener('pointermove', readEquity)
  host.addEventListener('pointerleave', readEquity)

  return { sync }
}
