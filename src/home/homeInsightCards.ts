import type { PropChallengeConfig } from '../prop/propTypes'
import { DEFAULT_PROP_RULES } from '../prop/propRuleEngine'
import { activeLocaleTag, t, tCount, te, type MessageKey } from '../i18n'
import { esc, money, num, segHtml } from './homeFormat'
import {
  bestAndWorstHours,
  CHALLENGE_DAYS,
  CHALLENGE_RISKS,
  CHALLENGE_TRIES,
  challengeInput,
  challengeOdds,
  costlyHabits,
  hourGrid,
  type ChallengeOdds,
  type HabitId,
  type HomePosition,
  type HourWindowId,
} from './homeInsights'
import type { HomeTrade } from './homeStats'

/** Markup for the home board's challenge, evidence, habits and hours cards. */

const MIN_TRADES_FOR_ODDS = 30
const MIN_TRADES_PER_WINDOW = 10
const MIN_TRADES_PER_CELL = 4
const GOALS = [30, 100, 200] as const
const MAX_SURE_ROWS = 4
const MAX_HABITS = 3

export type RuleSetId = 'common' | 'strict' | 'mine'
export type ChallengeView = { sessionId: string; risk: number; rules: RuleSetId }

const COMMON_RULES: PropChallengeConfig = { profitTargetPct: 8, maxDrawdownPct: 10, maxDailyLossPct: 5 }

/* ── Would you pass a challenge? ────────────────────────────────────────── */

const oddsCache = new Map<string, ChallengeOdds>()

function cachedOdds(input: ReturnType<typeof challengeInput>, risk: number, rules: PropChallengeConfig): ChallengeOdds {
  const key = JSON.stringify([input.results, input.perDay, risk, rules])
  const hit = oddsCache.get(key)
  if (hit) return hit
  if (oddsCache.size > 40) oddsCache.clear()
  const odds = challengeOdds(input, risk, rules)
  oddsCache.set(key, odds)
  return odds
}

const OUTCOMES = [
  { id: 'pass', label: 'home.ch.outPass' },
  { id: 'drop', label: 'home.ch.outDrop' },
  { id: 'day', label: 'home.ch.outDay' },
  { id: 'time', label: 'home.ch.outTime' },
] as const satisfies readonly { id: string; label: MessageKey }[]

function pathsHtml(odds: ChallengeOdds, rules: PropChallengeConfig): string {
  const W = 600
  const H = 200
  const top = rules.profitTargetPct
  const bottom = -rules.maxDrawdownPct
  const steps = Math.max(1, ...odds.paths.map((p) => p.points.length - 1))
  const y = (v: number) => 8 + ((top - Math.min(top, Math.max(bottom, v))) / (top - bottom)) * 184
  const zero = y(0)
  return `<div class="hb-odds">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${te('home.ch.aria', { n: num(odds.pass) })}">
      <line x1="0" x2="${W}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" class="hb-grid" vector-effect="non-scaling-stroke"/>
      ${odds.paths
        .map(
          (p) =>
            `<path d="${p.points.map((v, i) => `${i ? 'L' : 'M'}${((i / steps) * W).toFixed(1)} ${y(v).toFixed(1)}`).join('')}" class="hb-odds__path hb-out-${p.outcome}" vector-effect="non-scaling-stroke"/>`,
        )
        .join('')}
      <line x1="0" x2="${W}" y1="8" y2="8" class="hb-odds__target" vector-effect="non-scaling-stroke"/>
    </svg>
    <span class="hb-odds__label hb-t-up" style="top:4%"><strong>+${num(top)}%</strong></span>
    <span class="hb-odds__label hb-mute" style="top:${((zero / H) * 100).toFixed(1)}%">${te('home.ch.start')}</span>
  </div>`
}

function pct(v: number): string {
  return num(v, Number.isInteger(v) ? 0 : 1)
}

export function challengeHtml(
  positions: HomePosition[],
  names: { id: string; name: string }[],
  view: ChallengeView,
  myRules: PropChallengeConfig | null,
): string {
  const picked = positions.some((p) => p.sessionId === view.sessionId) ? view.sessionId : ''
  const ruleSets: { id: RuleSetId; label: string; rules: PropChallengeConfig }[] = [
    ...(myRules ? [{ id: 'mine' as const, label: t('home.ch.ruleMine'), rules: myRules }] : []),
    { id: 'common', label: t('home.ch.ruleCommon'), rules: COMMON_RULES },
    { id: 'strict', label: t('home.ch.ruleStrict'), rules: DEFAULT_PROP_RULES },
  ]
  const set = ruleSets.find((r) => r.id === view.rules) ?? ruleSets[0]!
  const { rules } = set
  const input = challengeInput(picked ? positions.filter((p) => p.sessionId === picked) : positions)
  const missing = MIN_TRADES_FOR_ODDS - input.results.length

  const head = `<div class="hb-card__head"><div><h2 class="hb-h2">${te('home.ch.title')}</h2><div class="hb-mute">${te('home.ch.rules', { target: pct(rules.profitTargetPct), drop: pct(rules.maxDrawdownPct), day: pct(rules.maxDailyLossPct) })}</div></div>
    ${
      names.length > 1
        ? `<label class="hb-pick"><span class="hb-mute">${te('home.ch.from')}</span><select data-hb="ch-session:"><option value="">${te('home.ch.all')}</option>${names
            .map((n) => `<option value="${esc(n.id)}"${n.id === picked ? ' selected' : ''}>${esc(n.name)}</option>`)
            .join('')}</select></label>`
        : ''
    }</div>`

  if (missing > 0) {
    return `<div class="hb-card hb-ch">${head}<div class="hb-locked"><strong>${te('home.ch.few', { count: num(missing) })}</strong><p>${te('home.ch.fewWhy')}</p></div></div>`
  }

  const odds = cachedOdds(input, view.risk, rules)
  const byRisk = CHALLENGE_RISKS.map((risk) => ({ risk, pass: cachedOdds(input, risk, rules).pass }))
  const top = Math.max(...byRisk.map((r) => r.pass))
  // Only ever suggests risking less: more risk can look better just because tries run out of days.
  const safer = byRisk.filter((r) => r.risk < view.risk).sort((a, b) => b.pass - a.pass)[0]
  const worst = OUTCOMES.filter((o) => o.id !== 'pass').sort((a, b) => odds[b.id] - odds[a.id])[0]!
  const why =
    odds.pass >= 100
      ? ''
      : worst.id === 'drop'
        ? t('home.ch.whyDrop', { percent: pct(rules.maxDrawdownPct) })
        : worst.id === 'day'
          ? t('home.ch.whyDay', { percent: pct(rules.maxDailyLossPct) })
          : t('home.ch.whyTime', { days: num(CHALLENGE_DAYS) })
  const advice =
    top === 0
      ? t('home.ch.none')
      : safer && safer.pass - odds.pass >= 3
        ? t('home.ch.lift', { risk: pct(safer.risk), pass: num(safer.pass) })
        : top - odds.pass < 3
          ? t('home.ch.best')
          : ''

  return `<div class="hb-card hb-ch">${head}
    <div class="hb-ch__top"><p class="hb-ch__pass" aria-live="polite">${te('home.ch.pass', { n: '\u0001' }).replace('\u0001', `<strong>${num(odds.pass)}</strong>`)}</p><p class="hb-ch__why">${esc([why, advice].filter(Boolean).join(' '))}</p></div>
    ${pathsHtml(odds, rules)}
    <div class="hb-split-bar" aria-hidden="true">${OUTCOMES.map((o) => (odds[o.id] ? `<span class="hb-out-${o.id}" style="flex:${odds[o.id]} 0 0"></span>` : '')).join('')}</div>
    <ul class="hb-outs">${OUTCOMES.map((o) => (odds[o.id] ? `<li><i class="hb-key hb-out-${o.id}"></i><strong>${num(odds[o.id])}</strong> <span class="hb-mute">${te(o.label)}</span></li>` : '')).join('')}</ul>
    <div class="hb-ch__controls">
      <div><span class="hb-mute">${te('home.ch.risk')}</span>${segHtml('ch-risk', CHALLENGE_RISKS.map((r) => ({ id: String(r), label: `${pct(r)}%` })), String(view.risk), t('home.ch.risk'))}</div>
      <div><span class="hb-mute">${te('home.ch.ruleset')}</span>${segHtml('ch-rules', ruleSets, set.id, t('home.ch.ruleset'))}</div>
    </div>
    <p class="hb-mute hb-small hb-note">${te('home.ch.note', { count: num(input.results.length), tries: num(CHALLENGE_TRIES), perDay: num(input.perDay), days: num(CHALLENGE_DAYS) })}${input.assumedRisk ? ` ${te('home.ch.noStop')}` : ''}</p>
  </div>`
}

/* ── How sure can you be? ───────────────────────────────────────────────── */

export function sureHtml(positions: HomePosition[], names: { id: string; name: string }[]): string {
  const rows = names
    .map((n) => ({ ...n, count: positions.filter((p) => p.sessionId === n.id).length }))
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_SURE_ROWS)
  const last = GOALS[GOALS.length - 1]!
  const label = (count: number): MessageKey =>
    count < 30 ? 'home.sure.early' : count < 100 ? 'home.sure.first' : count < 200 ? 'home.sure.good' : 'home.sure.strong'
  return `<div class="hb-card hb-sure"><div><h2 class="hb-h2">${te('home.sure.title')}</h2><div class="hb-mute">${te('home.sure.sub')}</div></div>
    <div class="hb-sure__rows">${rows
      .map((r) => {
        const goal = GOALS.find((g) => r.count < g)
        const note = [t(label(r.count)), goal ? t('home.sure.more', { count: num(goal - r.count), goal: num(goal) }) : ''].filter(Boolean)
        return `<div class="hb-sure__row"><div class="hb-progress__row"><strong class="hb-sure__name">${esc(r.name)}</strong><span>${esc(tCount('unit.trades', r.count))}</span></div>
          <div class="hb-sure__bar" aria-hidden="true"><span style="width:${Math.min(100, (r.count / last) * 100).toFixed(1)}%"></span>${GOALS.slice(0, -1)
            .map((g) => `<i style="left:${(g / last) * 100}%"></i>`)
            .join('')}</div>
          <span class="hb-mute hb-small">${esc(note.join(' · '))}</span></div>`
      })
      .join('')}</div>
    <dl class="hb-sure__key">${GOALS.map((g) => `<dt>${num(g)}</dt><dd>${te(label(g))}</dd>`).join('')}</dl>
  </div>`
}

/* ── What is costing you money ──────────────────────────────────────────── */

export function costsHtml(
  all: HomePosition[],
  shown: HomePosition[],
  net: number,
  open: HabitId | null,
  minTrades: number,
): string {
  const title = `<h2 class="hb-h2">${te('home.cost.title')}</h2>`
  if (shown.length < minTrades) {
    return `<div class="hb-card hb-costs"><div>${title}<p class="hb-sentence hb-mute">${te('home.month.wait', { count: num(minTrades - shown.length) })}</p></div></div>`
  }
  const habits = costlyHabits(all, shown).slice(0, MAX_HABITS)
  if (!habits.length) {
    return `<div class="hb-card hb-costs"><div>${title}<p class="hb-sentence">${te('home.cost.none')}</p></div></div>`
  }
  const total = habits.reduce((sum, h) => sum + h.cost, 0)
  const max = habits[0]!.cost
  return `<div class="hb-card hb-costs"><div>${title}<p class="hb-sentence">${te('home.cost.read', { now: money(net, { sign: true }), then: money(net - total, { sign: true }) })}</p></div>
    <div class="hb-costs__rows">${habits
      .map((h) => {
        const on = open === h.id
        return `<div class="hb-cost"><div class="hb-progress__row"><strong>${te(`home.cost.${h.id}` as MessageKey)}</strong><strong class="hb-t-down hb-nowrap">${esc(money(h.cost))}</strong></div>
          <div class="hb-cost__bar" aria-hidden="true"><span style="width:${((h.cost / max) * 100).toFixed(1)}%"></span></div>
          <div class="hb-progress__row"><span class="hb-mute hb-small">${te(`home.cost.${h.id}Note` as MessageKey, { trades: tCount('unit.trades', h.items.length) })}</span><button type="button" class="hb-link" data-hb="habit:${h.id}" aria-expanded="${on}">${te(on ? 'home.next.hide' : 'home.next.show')}</button></div>
          ${
            on
              ? `<ul class="hb-losses">${h.items
                  .slice(0, 4)
                  .map(
                    ({ position: p, cost }) => `<li><strong>${esc(money(cost, { sign: true }))}</strong><span class="hb-losses__what"><span>${esc(p.symbol)}</span><span class="hb-mute">${esc(new Intl.DateTimeFormat(activeLocaleTag(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(p.entrySec * 1000))}</span></span>
                      <button type="button" class="hb-btn" data-hb="journal:${esc(p.key)}" aria-label="${te('home.next.reviewAria', { symbol: p.symbol, amount: money(p.pnl) })}">${te('home.next.reviewBtn')}</button></li>`,
                  )
                  .join('')}</ul>`
              : ''
          }</div>`
      })
      .join('')}</div>
  </div>`
}

/* ── Your best and worst hours ──────────────────────────────────────────── */

const WINDOW_NAMES: Record<HourWindowId, MessageKey> = {
  asia: 'analytics.session.asia',
  london: 'analytics.session.london',
  newYork: 'analytics.session.newYork',
  late: 'home.hours.late',
}

/** Short enough for a phone-sized grid cell: whole dollars, or thousands as 1.2K. */
function cellMoney(v: number): string {
  const abs = Math.abs(v)
  const text = new Intl.NumberFormat(activeLocaleTag(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 0,
    maximumFractionDigits: abs >= 1_000 || abs < 1 ? 1 : 0,
    notation: abs >= 1_000 ? 'compact' : 'standard',
  }).format(abs)
  return `${v < 0 ? '−\u2060' : '+'}${text}`
}

export function hoursHtml(trades: HomeTrade[]): string {
  const grid = hourGrid(trades)
  const pair = bestAndWorstHours(grid, MIN_TRADES_PER_WINDOW)
  const say = (row: NonNullable<typeof pair>['best'], key: MessageKey) =>
    t(key, { name: t(WINDOW_NAMES[row.id]), amount: money(row.total.net, { sign: true }) })
  const read = pair
    ? `${say(pair.best, pair.best.total.net > 0 ? 'home.hours.best' : 'home.hours.least')} ${say(pair.worst, pair.worst.total.net < 0 ? 'home.hours.loses' : 'home.hours.makesLeast')}`
    : t('home.hours.wait')
  const averages = grid.rows.flatMap((r) => r.cells.filter((c) => c.count >= MIN_TRADES_PER_CELL).map((c) => Math.abs(c.net / c.count)))
  const strongest = Math.max(...averages, 1e-9)
  // 2024-01-01 was a Monday.
  const dayName = (d: number, weekday: 'short' | 'long') =>
    new Intl.DateTimeFormat(activeLocaleTag(), { weekday, timeZone: 'UTC' }).format(Date.UTC(2024, 0, d === 0 ? 7 : d))
  const hour = (h: number) => String(h).padStart(2, '0')
  return `<div class="hb-card hb-hours"><div><h2 class="hb-h2">${te('home.hours.title')}</h2><p class="hb-sentence">${esc(read)}</p></div>
    <table class="hb-heat"><thead><tr><td></td>${grid.days.map((d) => `<th scope="col"><abbr title="${esc(dayName(d, 'long'))}">${esc(dayName(d, 'short'))}</abbr></th>`).join('')}</tr></thead>
    <tbody>${grid.rows
      .map(
        (r) => `<tr><th scope="row">${te(WINDOW_NAMES[r.id])}<span class="hb-mute">${hour(r.from)}–${hour(r.to)}</span></th>${r.cells
          .map((c, i) => {
            const about = `${dayName(grid.days[i]!, 'long')}, ${t(WINDOW_NAMES[r.id])}: ${tCount('unit.trades', c.count)}`
            if (c.count < MIN_TRADES_PER_CELL) return `<td class="hb-heat__thin" title="${esc(about)}">–</td>`
            const avg = c.net / c.count
            const strength = Math.round(12 + (Math.abs(avg) / strongest) * 38)
            return `<td class="hb-heat__${avg >= 0 ? 'up' : 'down'}" style="--k:${strength}%" title="${esc(`${about}, ${money(avg, { sign: true })}`)}">${esc(cellMoney(avg))}</td>`
          })
          .join('')}</tr>`,
      )
      .join('')}</tbody></table>
    <p class="hb-mute hb-small hb-note">${te('home.hours.note')}</p>
  </div>`
}
