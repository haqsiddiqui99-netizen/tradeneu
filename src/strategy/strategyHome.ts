import { BUILT_IN_STRATEGIES } from '../backtest/ExampleStrategies'
import type { StrategyDefinition } from '../backtest/BacktestTypes'
import { listSessions } from '../data/sessionStore'
import { readDefaultStrategyId } from '../home/dashboardUserPrefs'
import { confirmDialog } from '../views/confirmDialog'
import { esc, money, num } from '../home/homeFormat'
import { onLocaleChange, t, tCount, te, type MessageKey } from '../i18n'
import { primarySessionSymbol } from '../sessionTypes'
import { manualRuleLines } from './manualStrategyBuilder'
import { formatStopLabel, formatTargetLabel, indicatorLabel, isIndicatorRhs, operatorLabel } from './strategyBuilderFields'
import { nextToTest, sortRows, strategyRows, unlinkedTrades, type StrategyRow, type StrategySort, type StrategyVerdict } from './strategyResults'
import { isCustomStrategy, listAllStrategies } from './strategyCatalog'
import { deleteCustomStrategy, listCustomStrategies, removeOldCopies } from './strategyStore'
import './strategyHome.css'

/** First screen of the Strategy page: the trader's strategies and how each one did. */

export type StrategyAddWay = 'need' | 'have' | 'builtin'

export type StrategyHomeDeps = {
  add: (way: StrategyAddWay) => void
  edit: (strategy: StrategyDefinition) => void
  test: (strategyId: string) => void
  openSession: (sessionId: string) => void
}

const WAYS: { id: StrategyAddWay; icon: string; title: MessageKey; text: MessageKey }[] = [
  { id: 'need', icon: 'fa-wand-magic-sparkles', title: 'strategy.my.addFind', text: 'strategy.my.addFindText' },
  { id: 'have', icon: 'fa-pen-to-square', title: 'strategy.my.addRules', text: 'strategy.my.addRulesText' },
  { id: 'builtin', icon: 'fa-table-cells-large', title: 'strategy.my.addTemplate', text: 'strategy.my.addTemplateText' },
]

const VERDICT: Record<StrategyVerdict, MessageKey> = {
  none: 'strategy.my.verdictNone',
  few: 'strategy.my.verdictFew',
  works: 'strategy.my.verdictWorks',
  losing: 'strategy.my.verdictLosing',
  early: 'strategy.my.verdictEarly',
}

const SORTS: { id: StrategySort; label: MessageKey }[] = [
  { id: 'best', label: 'strategy.my.sortBest' },
  { id: 'most', label: 'strategy.my.sortMost' },
  { id: 'near', label: 'strategy.my.sortNear' },
]

const DIRECTION: Record<StrategyDefinition['direction'], MessageKey> = {
  long: 'strategy.direction.long',
  short: 'strategy.direction.short',
  both: 'strategy.direction.both',
}

/** Shared scale, so the ranges of different strategies can be compared. */
type Scale = (value: number) => number

function scaleFor(ranges: { low: number; high: number }[]): Scale {
  const low = Math.min(0, ...ranges.map((r) => r.low))
  const high = Math.max(0, ...ranges.map((r) => r.high))
  const pad = (high - low) * 0.06 || 1
  return (v) => ((v - low + pad) / (high - low + pad * 2)) * 100
}

function waysHtml(isNew: boolean): string {
  return `<div class="st-ways">${WAYS.map(
    (w) => `<button type="button" class="st-way" data-st="add:${w.id}"><i class="fa-solid ${w.icon}" aria-hidden="true"></i>
      <span><strong>${te(w.title)}</strong>${isNew && w.id === 'need' ? `<em class="st-badge">${te('strategy.my.badge')}</em>` : ''}<span class="hb-mute">${te(w.text)}</span></span>
      <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>`,
  ).join('')}</div>`
}

function headHtml(scale: Scale): string {
  return `<div class="st-row st-row--head hb-mute hb-small" aria-hidden="true"><span>${te('strategy.my.colStrategy')}</span>
    <span class="st-axis"><span>${scale(0) > 25 ? te('strategy.my.loss') : ''}</span><span style="left:${scale(0).toFixed(1)}%">${money(0)}</span><span>${scale(0) < 75 ? te('strategy.my.profit') : ''}</span></span>
    <span>${te('strategy.my.average')}</span><span>${te('strategy.my.winRate')}</span><span>${te('strategy.my.trades')}</span><span></span></div>`
}

type Cells = {
  title: string
  verdict: StrategyVerdict
  summary: { count: number; average: number; low: number; high: number; winPct: number }
  goal: number
  action: string
}

function rowHtml(c: Cells, scale: Scale): string {
  const { summary: s, verdict } = c
  const pct = (v: number) => `${scale(v).toFixed(1)}%`
  const tone = verdict === 'works' ? 'up' : verdict === 'losing' ? 'down' : 'flat'
  const aria = te('strategy.my.rangeAria', {
    average: money(s.average, { sign: true }),
    low: money(s.low, { sign: true }),
    high: money(s.high, { sign: true }),
  })
  const label = (key: MessageKey) => `<span class="st-label hb-mute hb-small">${te(key)}</span>`
  // One trade has no spread, so it gets a dot without a range.
  return `<div class="st-row">
    <div class="st-c-name">${c.title}</div>
    <div class="st-c-range">${
      s.count
        ? `${label('strategy.my.rangeLabel')}<div class="st-plot st-plot--${tone}" role="img" aria-label="${aria}" title="${aria}"><i style="left:${pct(0)}"></i>${
            s.count > 1 ? `<b style="left:${pct(s.low)};width:${(scale(s.high) - scale(s.low)).toFixed(1)}%"></b>` : ''
          }<u style="left:${pct(s.average)}"></u></div>`
        : ''
    }<span class="hb-mute">${te(VERDICT[verdict])}</span></div>
    <div class="st-c-num">${label('strategy.my.average')}<strong class="st-avg ${s.count ? (s.average >= 0 ? 'hb-t-up' : 'hb-t-down') : ''}">${s.count ? money(s.average, { sign: true }) : '–'}</strong></div>
    <div class="st-c-num">${label('strategy.my.winRate')}<span class="st-win">${s.count ? `${num(s.winPct)}%` : '–'}</span></div>
    <div class="st-c-num">${label('strategy.my.trades')}<span>${te('strategy.my.of', { count: num(s.count), goal: num(c.goal) })}</span>
      <span class="hb-bar hb-bar--thin st-bar" aria-hidden="true"><span style="width:${Math.min(100, (s.count / c.goal) * 100).toFixed(1)}%"></span></span></div>
    <div class="st-c-act">${c.action}</div>
  </div>`
}

function ruleLines(s: StrategyDefinition): string[] {
  if (s.manual) return manualRuleLines(s.manual)
  const conditions = (list: StrategyDefinition['entryConditions']) =>
    list
      .map((c) => `${indicatorLabel(c.lhs)} ${operatorLabel(c.op)} ${isIndicatorRhs(c.rhs) ? indicatorLabel(c.rhs) : num(c.rhs, Number.isInteger(c.rhs) ? 0 : 2)}`)
      .join(` ${t('strategy.mb.join.and')} `)
  return [
    `${t('strategy.gen.rules.entry')}: ${conditions(s.entryConditions) || '–'}`,
    `${t('strategy.gen.rules.exit')}: ${conditions(s.exitConditions) || '–'}`,
    `${t('strategy.gen.rules.stop')}: ${formatStopLabel(s.stopLoss)}`,
    `${t('strategy.gen.rules.target')}: ${formatTargetLabel(s.takeProfit)}`,
  ]
}

const W = 600
const H = 190

function curveGeometry(row: StrategyRow) {
  const totals = row.summary.curve.map((c) => c.total)
  const max = Math.max(0, ...totals)
  const min = Math.min(0, ...totals)
  return {
    totals,
    x: (i: number) => (i / Math.max(1, totals.length - 1)) * W,
    y: (v: number) => 8 + ((max - v) / (max - min || 1)) * (H - 16),
  }
}

function curveText(row: StrategyRow): string {
  return t('strategy.my.total', {
    total: money(row.summary.net, { sign: true }),
    trades: tCount('unit.trades', row.summary.count),
  })
}

function curveHtml(row: StrategyRow): string {
  if (!row.summary.count) return `<p class="hb-mute">${te('strategy.my.moneyNone')}</p>`
  const { totals, x, y } = curveGeometry(row)
  const zero = y(0)
  const end = y(row.summary.net)
  const tag = Math.abs(end - zero) < 20 ? zero + (row.summary.net >= 0 ? -20 : 20) : end
  const pct = (v: number) => `${((v / H) * 100).toFixed(1)}%`
  return `<p class="hb-mute" data-st-read>${esc(curveText(row))}</p>
    <div class="st-curve" data-st-curve="${esc(row.strategy.id)}">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${esc(curveText(row))}">
        <line x1="0" x2="${W}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" class="st-curve__zero" vector-effect="non-scaling-stroke"/>
        <path d="${totals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')}" class="st-curve__line" vector-effect="non-scaling-stroke"/>
        <line x1="-10" x2="-10" y1="0" y2="${H}" class="st-curve__hair" data-st-hair vector-effect="non-scaling-stroke"/>
      </svg>
      <span class="hb-mute" style="top:${pct(zero)}">${money(0)}</span><strong style="top:${pct(tag)}">${money(row.summary.net, { sign: true })}</strong>
    </div>`
}

function detailHtml(row: StrategyRow): string {
  const sessions = row.sessions
    .map(
      ({ session, count, net }) => `<li><span><strong>${esc(session.name)}</strong><span class="hb-mute hb-small">${esc(tCount('unit.trades', count))}</span></span>
      <span class="${net > 0 ? 'hb-t-up' : net < 0 ? 'hb-t-down' : 'hb-mute'}">${money(net, { sign: true })}</span>
      <button type="button" class="hb-btn" data-st="session:${esc(session.id)}" aria-label="${te('strategy.my.openAria', { name: session.name })}">${te('strategy.my.open')}</button></li>`,
    )
    .join('')
  return `<div class="st-detail">
    <div><h3 class="hb-h3">${te('strategy.my.money')}</h3>${curveHtml(row)}</div>
    <div><h3 class="hb-h3">${te('strategy.my.rules')}</h3>
      <ul class="st-rules">${ruleLines(row.strategy).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="st-detail__actions"><button type="button" class="hb-btn" data-st="edit:${esc(row.strategy.id)}">${te('strategy.my.edit')}</button>
        ${row.open ? `<button type="button" class="hb-btn" data-st="test:${esc(row.strategy.id)}">${te('strategy.my.testAgain')}</button>` : ''}
        ${isCustomStrategy(row.strategy.id) ? `<button type="button" class="hb-btn" data-st="delete:${esc(row.strategy.id)}">${te('strategy.ui.delete')}</button>` : ''}</div></div>
    ${sessions ? `<div class="st-detail__wide"><h3 class="hb-h3">${te('strategy.my.sessions')}</h3><ul class="st-sessions">${sessions}</ul></div>` : ''}
  </div>`
}

function markets(row: StrategyRow): string {
  const list = [...new Set(row.sessions.map((s) => primarySessionSymbol(s.session.assets)))]
  if (!list.length && row.strategy.market) list.push(row.strategy.market)
  return [...list.slice(0, 3), t(DIRECTION[row.strategy.direction])].join(', ')
}

/** Continues the open replay, or starts a new one. */
function goHtml(row: StrategyRow, cls: string): string {
  return row.open
    ? `<button type="button" class="hb-btn ${cls}" data-st="session:${esc(row.open.id)}" aria-label="${te('strategy.my.continueAria', { name: row.strategy.name })}">${te('strategy.my.continue')}</button>`
    : `<button type="button" class="hb-btn ${cls}" data-st="test:${esc(row.strategy.id)}" aria-label="${te('strategy.my.testAria', { name: row.strategy.name })}">${te('strategy.my.test')}</button>`
}

export function mountStrategyHome(host: HTMLElement, deps: StrategyHomeDeps): { sync: () => void; dispose: () => void } {
  let sort: StrategySort = 'best'
  /** `undefined` until the trader opens or closes a row; then their choice stays. */
  let openId: string | null | undefined
  let rows: StrategyRow[] = []
  const removed = removeOldCopies(
    new Set(
      [readDefaultStrategyId(), ...listSessions().flatMap((s) => [s.strategyId, s.lastStrategyId, s.lastBacktest?.strategyId])].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  )

  function newHtml(): string {
    // Made-up numbers, labelled as an example on the page.
    const example = { count: 46, average: 63, low: 21, high: 106, winPct: 57 }
    const scale = scaleFor([{ low: -50, high: example.high }])
    const steps: MessageKey[] = ['strategy.my.step1', 'strategy.my.step2', 'strategy.my.step3']
    return `<header class="st-head"><div><h1 class="st-title">${te('strategy.my.newTitle')}</h1><p class="hb-mute">${te('strategy.my.newLead')}</p></div></header>
      <ol class="st-steps">${steps.map((k, i) => `<li><span aria-hidden="true">${num(i + 1)}</span>${te(k)}</li>`).join('')}</ol>
      ${waysHtml(true)}
      <section class="hb-card st-list"><div><h2 class="hb-h2 hb-h2--sm">${te('strategy.my.example')}</h2><p class="hb-mute">${te('strategy.my.exampleSub')} ${te('strategy.my.whichSub')}</p></div>
        ${headHtml(scale)}<div class="st-item">${rowHtml(
          { title: `<strong class="st-name">${te('strategy.my.exampleName')}</strong>`, verdict: 'works', summary: example, goal: 100, action: '' },
          scale,
        )}</div>
        <p class="st-foot">${te('strategy.my.exampleNote')}</p></section>`
  }

  function lead(): string {
    const works = rows.filter((r) => r.verdict === 'works').map((r) => r.strategy.name)
    if (works.length) return t('strategy.my.leadWorks', { names: works.join(', ') })
    return t(rows.some((r) => r.summary.count) ? 'strategy.my.leadNone' : 'strategy.my.leadUntested')
  }

  function nextHtml(): string {
    const next = nextToTest(rows)
    if (!next) return ''
    const name = next.strategy.name
    const first = !next.summary.count
    const title = first ? te('strategy.my.nextFirst', { name }) : te('strategy.my.next', { name, count: num(next.left), goal: num(next.goal) })
    const text: MessageKey = first ? 'strategy.my.nextFirstText' : next.goal === 30 ? 'strategy.my.next30' : 'strategy.my.nextMore'
    return `<section class="st-next"><div><h2>${title}</h2><p>${te(text)}</p></div>${goHtml(next, 'st-next__go')}</section>`
  }

  function listHtml(): string {
    const sorted = sortRows(rows, sort)
    if (openId === undefined) openId = sorted[0]!.strategy.id
    const scale = scaleFor(rows.filter((r) => r.summary.count).map((r) => r.summary))
    const loose = unlinkedTrades(listSessions(), new Set(listAllStrategies().map((s) => s.id)))
    return `<header class="st-head"><div><h1 class="st-title">${te('strategy.my.title')}</h1><p class="hb-mute">${esc(lead())}</p></div>
        <button type="button" class="hb-btn" data-st="jump:add"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${te('strategy.my.add')}</button></header>
      ${removed ? `<p class="hb-mute" role="status">${te('strategy.my.copiesRemoved', { count: num(removed) })}</p>` : ''}
      ${nextHtml()}
      <section class="hb-card st-list"><div class="hb-card__head"><div class="st-list__title"><h2 class="hb-h2">${te('strategy.my.which')}</h2><p class="hb-mute">${te('strategy.my.whichSub')}</p></div>
        ${rows.length > 1 ? `<label class="st-sort hb-mute">${te('strategy.my.sort')} <select data-st-sort>${SORTS.map((s) => `<option value="${s.id}"${s.id === sort ? ' selected' : ''}>${te(s.label)}</option>`).join('')}</select></label>` : ''}</div>
        ${headHtml(scale)}
        ${sorted
          .map((r) => {
            const open = openId === r.strategy.id
            const title = `<button type="button" class="st-toggle" aria-expanded="${open}" data-st="toggle:${esc(r.strategy.id)}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i><span><strong class="st-name">${esc(r.strategy.name)}</strong><span class="hb-mute">${esc(markets(r))}</span></span></button>`
            return `<article class="st-item" aria-label="${esc(r.strategy.name)}">${rowHtml({ title, verdict: r.verdict, summary: r.summary, goal: r.goal, action: goHtml(r, '') }, scale)}${open ? detailHtml(r) : ''}</article>`
          })
          .join('')}
        <p class="st-foot">${te('strategy.my.foot')}${loose ? ` ${te('strategy.my.unlinked', { count: num(loose) })}` : ''}</p></section>
      <section class="hb-section" data-st-add tabindex="-1"><h2 class="hb-h2 hb-h2--sm">${te('strategy.my.add')}</h2>${waysHtml(false)}</section>`
  }

  function sync(): void {
    rows = strategyRows(listCustomStrategies(), BUILT_IN_STRATEGIES, listSessions())
    const active = document.activeElement
    const focus = active instanceof HTMLElement && host.contains(active) ? (active.dataset.st ?? (active.matches('[data-st-sort]') ? 'sort' : null)) : null
    host.innerHTML = `<div class="hb st">${rows.length ? listHtml() : newHtml()}</div>`
    if (!focus) return
    const again = focus === 'sort' ? host.querySelector<HTMLElement>('[data-st-sort]') : [...host.querySelectorAll<HTMLElement>('[data-st]')].find((e) => e.dataset.st === focus)
    again?.focus({ preventScroll: true })
  }

  async function remove(id: string): Promise<void> {
    const row = rows.find((r) => r.strategy.id === id)
    if (!row) return
    const message = t('strategy.ui.deleteMessage', { name: row.strategy.name })
    const ok = await confirmDialog({
      title: t('strategy.ui.deleteTitle'),
      message: row.sessions.length ? `${message} ${t('strategy.my.deleteKeeps')}` : message,
      confirmLabel: t('strategy.ui.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    deleteCustomStrategy(id)
    openId = null
    sync()
    host.querySelector<HTMLElement>('.st-toggle, .st-way')?.focus({ preventScroll: true })
  }

  function onClick(e: Event): void {
    const btn = (e.target as Element).closest<HTMLElement>('[data-st]')
    if (!btn) return
    const raw = btn.dataset.st!
    const at = raw.indexOf(':')
    const action = raw.slice(0, at)
    const id = raw.slice(at + 1)
    if (action === 'add') deps.add(id as StrategyAddWay)
    else if (action === 'test') deps.test(id)
    else if (action === 'session') deps.openSession(id)
    else if (action === 'delete') void remove(id)
    else if (action === 'edit') {
      const row = rows.find((r) => r.strategy.id === id)
      if (row) deps.edit(row.strategy)
    } else if (action === 'jump') {
      const target = host.querySelector<HTMLElement>('[data-st-add]')
      target?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
      target?.focus({ preventScroll: true })
    } else if (action === 'toggle') {
      openId = openId === id ? null : id
      sync()
    }
  }

  function onChange(e: Event): void {
    const el = e.target as HTMLElement
    if (!el.matches('[data-st-sort]')) return
    sort = (el as HTMLSelectElement).value as StrategySort
    sync()
  }

  function onPointer(e: PointerEvent): void {
    const box = host.querySelector<HTMLElement>('[data-st-curve]')
    const row = box && rows.find((r) => r.strategy.id === box.dataset.stCurve)
    if (!box || !row) return
    const read = box.parentElement!.querySelector<HTMLElement>('[data-st-read]')!
    const hair = box.querySelector('[data-st-hair]')!
    const inside = e.type !== 'pointerleave' && box.contains(e.target as Node)
    const { totals, x } = curveGeometry(row)
    const rect = box.getBoundingClientRect()
    const i = Math.round(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * (totals.length - 1))
    const at = inside ? x(i).toFixed(1) : '-10'
    hair.setAttribute('x1', at)
    hair.setAttribute('x2', at)
    read.textContent = inside ? t('strategy.my.after', { n: num(i), total: money(totals[i]!, { sign: true }) }) : curveText(row)
  }

  host.addEventListener('click', onClick)
  host.addEventListener('change', onChange)
  host.addEventListener('pointermove', onPointer)
  host.addEventListener('pointerdown', onPointer)
  host.addEventListener('pointerleave', onPointer)
  const offLocale = onLocaleChange(sync)
  sync()

  return {
    sync,
    dispose: () => {
      offLocale()
      host.removeEventListener('click', onClick)
      host.removeEventListener('change', onChange)
      host.removeEventListener('pointermove', onPointer)
      host.removeEventListener('pointerdown', onPointer)
      host.removeEventListener('pointerleave', onPointer)
    },
  }
}
