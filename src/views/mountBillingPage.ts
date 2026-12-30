import './billingPage.css'
import type { AuthUser } from '../auth/authSession'
import { resolveLegalPath } from '../appPaths'
import {
  checkOpenPayments,
  entitledPlanFromSubscription,
  fetchGatewayInfo,
  fetchMyBilling,
  formatInr,
  usdToInr,
  type GatewayInfo,
  type MyBilling,
  type OpenPayment,
} from '../billing/billingApi'
import {
  formatBillingAddress,
  MAX_BILLING_ADDRESSES,
  newAddressId,
  readLocalBillingAddresses,
  storeBillingAddresses,
  syncBillingAddresses,
  type LocalBillingAddress,
} from '../billing/localBillingAddress'
import type { StoredSession } from '../data/sessionStore'
import { collectHomeTrades } from '../home/homeStats'
import { activeLocaleTag, onLocaleChange, t, tCount, te } from '../i18n'
import { TRADENEU_REFUND_WINDOW_DAYS } from '../legal/tradeneuRefundContent'
import { createBillingPay } from './billingPay'
import {
  amountOf, CYCLE_DAYS, CYCLE_KEYS, CYCLE_MONTHS, cycleName, cycleSaving, day, DAY_MS, dayRange, downloadPayments, esc, featureRows,
  linesHtml, methodName, moneyLines, orderSpan, planName, runningPlan, totalHtml,
} from './billingShared'
import { confirmDialog } from './confirmDialog'
import { BILLING_CYCLES, isBillingCycle, type AccountTier, type BillingCycle } from './planCatalog'
import { baseCheckoutAmount, COUNTRIES, formatMoney, INDIA_STATES, priceOrder, type CheckoutPlan } from './subscriptionCheckout'

export type MountBillingPageOptions = {
  readTier: () => AccountTier
  getAuthUser: () => AuthUser | null
  getSessions: () => StoredSession[]
  /** How many sessions a plan allows; Infinity when there is no limit. */
  sessionLimit: (tier: AccountTier) => number
  onNewSession: () => void
  /** Called when the server reports another plan than the one this browser remembers. */
  onTierChange?: (tier: AccountTier) => void
  /** Start on the payment page for this plan. */
  pay?: { plan: CheckoutPlan; cycle: BillingCycle }
}

export type BillingPageHandle = {
  /** Opens the payment page for a plan. */
  pay: (plan: CheckoutPlan, cycle: BillingCycle) => void
  dispose: () => void
}

const INVOICES_SHOWN = 5
/** How often a waiting payment is checked while the page is open. */
const RECHECK_MS = 30_000
const ADD_KEYS = {
  monthly: 'billing.add.monthly',
  quarterly: 'billing.add.quarterly',
  yearly: 'billing.add.yearly',
} as const

const ADDRESS_FIELDS = [
  ['name', 'billing.a.name', 80],
  ['company', 'billing.a.company', 100],
  ['email', 'billing.a.email', 120],
  ['mobile', 'billing.a.mobile', 20],
  ['line1', 'billing.a.line1', 160],
  ['line2', 'billing.a.line2', 160],
  ['postalCode', 'billing.a.postal', 20],
  ['city', 'billing.a.city', 80],
  ['region', 'billing.a.region', 80],
  ['country', 'billing.a.country', 80],
  ['taxId', 'billing.a.taxId', 40],
] as const

const FAQ = ['stop', 'auto', 'early', 'refund', 'upgrade', 'rupees'] as const
const DAYS_SHOWN = 30

export function mountBillingPage(root: HTMLElement, opts: MountBillingPageOptions): BillingPageHandle {
  let active = true
  let billing: MyBilling = { subscription: null, transactions: [], address: null, addresses: null, upgradeCredit: 0 }
  let state: 'loading' | 'ready' | 'failed' = 'loading'
  let gateway: GatewayInfo | null = null
  let gatewayKnown = false
  let plan: CheckoutPlan = 'intermediate'
  let cycle: BillingCycle = 'monthly'
  let compareOpen = window.innerWidth > 760
  let allInvoices = false
  let notice = ''
  let addressNote = ''
  let openPayments: OpenPayment[] = []
  let checking = false
  /** The customer pressed Check again and waits for an answer. */
  let asked = false
  let checkNote = ''
  const auth = opts.getAuthUser()
  const email = auth?.email?.trim() || 'guest@tradeneu.local'

  const addresses = () => readLocalBillingAddresses(email)

  /** Trades the trader took, by day, for the paid time or the last 30 days of a longer one. */
  function activityHtml(from: number, until: number): string {
    const trades = collectHomeTrades(opts.getSessions())
    const short = until - from <= 31 * DAY_MS
    const today = new Date()
    const first = short ? new Date(from) : new Date(today.getFullYear(), today.getMonth(), today.getDate() - DAYS_SHOWN + 1)
    const dayAt = (i: number) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i).getTime()
    let gone = 1
    while (dayAt(gone) <= today.getTime()) gone += 1
    const counts = Array.from({ length: Math.max(DAYS_SHOWN, gone) }, (_, i) =>
      trades.filter((trade) => trade.takenAt >= dayAt(i) && trade.takenAt < dayAt(i + 1)).length,
    )
    const most = Math.max(1, ...counts)
    const active = counts.filter(Boolean).length
    // On the first day there are no "last days" to count yet.
    const head = gone > 1 ? te('billing.act.title', { n: active, m: gone }) : te('billing.got.trades')
    const boxes = counts
      .map((n, i) => {
        const tip = i < gone ? `${day(dayAt(i))}: ${tCount('unit.trades', n)}` : day(dayAt(i))
        const strength = n ? ` style="opacity:${(0.35 + (n / most) * 0.65).toFixed(2)}"` : ''
        return `<span class="${i >= gone ? 'is-next' : n ? 'is-busy' : ''}${i === gone - 1 ? ' is-today' : ''}" title="${esc(tip)}"><i${strength}></i></span>`
      })
      .join('')
    const paid = billing.transactions.find((tx) => (tx.periodStart ?? 0) <= from && (tx.periodEnd ?? 0) >= until)
    const since = trades.filter((trade) => trade.takenAt >= from)
    const sub = runningPlan(billing)!
    const longer: BillingCycle | null = sub.cycle === 'monthly' ? 'quarterly' : sub.cycle === 'quarterly' ? 'yearly' : null
    const saving = longer
      ? (baseCheckoutAmount(sub.plan, sub.cycle) * CYCLE_MONTHS[longer]) / CYCLE_MONTHS[sub.cycle] - baseCheckoutAmount(sub.plan, longer)
      : 0
    const box = (label: string, value: string, note: string) =>
      `<div><dt>${label}</dt><dd><strong>${value}</strong><span class="hb-mute hb-small">${note}</span></dd></div>`
    return `<div class="bl-act"><div class="bl-card__head"><h3 class="hb-h3">${head}</h3></div>
        <div class="bl-days" role="img" aria-label="${head}">${boxes}</div>
        <div class="bl-act__foot hb-mute hb-small"><span>${esc(day(dayAt(0)))}</span><span>${te('billing.act.more')}</span><span>${esc(day(dayAt(counts.length - 1)))}</span></div></div>
      <dl class="bl-stats">
        ${box(te('billing.got.trades'), String(since.length), te('billing.got.since', { date: day(from) }))}
        ${box(te('billing.got.sessions'), String(new Set(since.map((trade) => trade.sessionId)).size), te('billing.got.since', { date: day(from) }))}
        ${paid && since.length ? box(te('billing.got.cost'), formatMoney(paid.total / since.length), te('billing.got.costNote')) : ''}
        ${longer && saving > 0 ? box(te('billing.got.save'), formatMoney(saving), te(longer === 'quarterly' ? 'billing.got.save3' : 'billing.got.save12')) : ''}
      </dl>`
  }

  function sessionsHtml(tier: AccountTier): string {
    const used = opts.getSessions().length
    const max = opts.sessionLimit(tier)
    const open = Number.isFinite(max)
    const full = open && used >= max
    return `<div class="bl-use"><div class="bl-use__top"><span>${te('billing.use.sessions')}</span><span><b>${open ? te('billing.use.of', { n: used, max }) : used}</b></span></div>
      ${open ? `<div class="bl-bar${full ? ' is-full' : ''}" aria-hidden="true"><i style="width:${Math.min(100, (used / max) * 100)}%"></i></div>` : ''}
      <span class="hb-mute hb-small">${full ? te('billing.use.full') : open ? te('billing.use.room', { n: max - used }) : te('billing.v.noLimit')}</span></div>`
  }

  function planNowHtml(): string {
    const running = runningPlan(billing)
    if (!running) {
      const full = opts.getSessions().length >= opts.sessionLimit('free')
      return `<section class="hb-card" aria-labelledby="bl-now-title">
        <h2 class="hb-h2" id="bl-now-title">${te(full ? 'billing.free.full' : 'billing.free.room')}</h2>${sessionsHtml('free')}</section>`
    }
    const left = Math.max(0, Math.ceil((running.until - Date.now()) / DAY_MS))
    const now = Date.now()
    const covering = billing.transactions.find((tx) => (tx.periodStart ?? Infinity) <= now && (tx.periodEnd ?? 0) > now)
    const from = covering?.periodStart ?? Math.min(now, running.until - CYCLE_DAYS[running.cycle] * DAY_MS)
    const price = priceOrder(running.plan, running.cycle).total
    return `<section class="hb-card" aria-labelledby="bl-now-title">
      <div class="bl-now"><div><h2 class="hb-h2" id="bl-now-title">${te('billing.left', { plan: planName(running.plan), days: amountOf(left, 'day') })}</h2>
        <p class="hb-mute">${te('billing.noAuto', { date: day(running.until) })}</p></div>
        <div class="bl-actions"><button type="button" class="hb-btn hb-btn--fill" data-bl="extend">${te(ADD_KEYS[running.cycle])}, ${formatMoney(price)}</button>
          ${running.plan === 'pro' ? '' : `<button type="button" class="hb-btn" data-bl="change">${te('billing.change')}</button>`}</div></div>
      ${activityHtml(from, covering?.periodEnd ?? running.until)}${sessionsHtml(running.plan)}</section>`
  }

  function planCardHtml(id: CheckoutPlan): string {
    const running = runningPlan(billing)
    const locked = id === 'intermediate' && running?.plan === 'pro'
    const monthly = baseCheckoutAmount(id, cycle) / CYCLE_MONTHS[cycle]
    const price = `$${Number.isInteger(monthly) ? monthly : monthly.toFixed(2)}`
    const tag = running?.plan === id ? 'billing.now' : plan === id ? 'billing.picked' : 'billing.choose'
    return `<button type="button" class="bl-plan" data-bl="plan:${id}" aria-pressed="${plan === id}"${locked ? ' disabled' : ''}>
      <span class="bl-plan__top"><b>${esc(planName(id))}</b>${locked ? '' : `<em>${te(tag)}</em>`}</span>
      <span class="bl-plan__price">${te('billing.perMonth', { price })}</span>
      <span class="hb-mute hb-small">${te('billing.plusGst', { amount: formatMoney(baseCheckoutAmount(id, cycle)) })}</span>
      <span class="bl-plan__who">${te(id === 'pro' ? 'billing.who.premium' : 'billing.who.ultra')}</span>
      <span class="bl-plan__list">${featureRows()
        .filter((row) => row.values[id] !== t('billing.v.no'))
        .map((row) => `<span><span>${esc(row.label)}</span><b>${esc(row.values[id])}</b></span>`)
        .join('')}</span>
      ${locked && running ? `<span class="hb-mute hb-small">${te('billing.locked', { date: day(running.until) })}</span>` : ''}
    </button>`
  }

  function compareHtml(): string {
    const plans = ['free', 'intermediate', 'pro'] as const
    return `<details class="hb-card bl-more" data-bl-compare${compareOpen ? ' open' : ''}><summary>${te('billing.compare')}<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary>
      <div class="bl-scroll"><table class="bl-table"><thead><tr><th scope="col">${te('billing.feature')}</th>${plans.map((id) => `<th scope="col">${esc(planName(id))}</th>`).join('')}</tr></thead>
        <tbody>${featureRows().map((row) => `<tr><th scope="row">${esc(row.label)}</th>${plans.map((id) => `<td>${esc(row.values[id])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`
  }

  /** Sits in the order box, so the time and the price it changes stay together. */
  function cycleHtml(): string {
    return `<div class="hb-seg bl-seg" role="group" aria-label="${te('billing.period')}">${BILLING_CYCLES.map((id) => {
      const saved = cycleSaving(plan, id)
      return `<button type="button" data-bl="cycle:${id}" aria-pressed="${cycle === id}">${te(CYCLE_KEYS[id])}${saved > 0 ? `<small>${te('billing.saves', { amount: `$${saved}` })}</small>` : ''}</button>`
    }).join('')}</div>`
  }

  function orderHtml(): string {
    const order = priceOrder(plan, cycle, billing.upgradeCredit)
    const span = orderSpan(order, billing)
    const inr = gateway?.fx ? te('billing.inrAbout', { inr: formatInr(usdToInr(order.total, gateway.fx.rate)) }) : te('billing.inr')
    const notes = [span.added ? te('billing.after', { date: day(span.from) }) : te('billing.order.now')]
    if (order.creditUsed > 0) notes.push(te('billing.credit', { amount: formatMoney(order.creditUsed) }))
    if (span.extraDays > 0) notes.push(te('billing.extra', { n: span.extraDays }))
    const closed = gatewayKnown && !gateway?.razorpay
    return `<aside class="hb-card bl-side" aria-labelledby="bl-order-title"><h3 class="hb-h3" id="bl-order-title">${te('billing.order.title')}</h3>
      ${cycleHtml()}${linesHtml(moneyLines(order))}${totalHtml(order.total, `<p class="hb-mute hb-small">${inr}</p>`)}
      <div class="bl-until"><b>${te('billing.order.until', { plan: planName(plan), date: day(span.to) })}</b>${notes.map((note) => `<span class="hb-mute hb-small">${note}</span>`).join('')}</div>
      <button type="button" class="hb-btn hb-btn--fill" data-bl="pay">${te('billing.pay', { amount: formatMoney(order.total) })}</button>
      ${closed ? `<p class="bl-warn" role="status">${te('billing.noPay')}</p>` : ''}
      <ul class="bl-notes hb-mute hb-small"><li>${te('billing.how')}</li><li>${te('billing.order.once')}</li>
        ${billing.transactions.length ? '' : `<li>${te('billing.refund', { days: TRADENEU_REFUND_WINDOW_DAYS })}</li>`}
        ${gateway?.razorpay?.testMode ? `<li><b>${te('billing.test')}</b></li>` : ''}</ul></aside>`
  }

  function chooserHtml(): string {
    const running = runningPlan(billing)
    if (running?.plan === 'pro') plan = 'pro'
    return `<section class="bl-choose" aria-labelledby="bl-choose-title" data-bl-plans>
      <h2 class="hb-h2 hb-h2--sm" id="bl-choose-title" tabindex="-1">${te(running ? 'billing.addOrChange' : 'billing.choosePlan')}</h2>
      <div class="bl-split"><div class="bl-left"><div class="bl-plans">${planCardHtml('intermediate')}${planCardHtml('pro')}</div>${compareHtml()}</div>${orderHtml()}</div>
    </section>`
  }

  function faqHtml(): string {
    return `<section class="hb-card" aria-labelledby="bl-faq-title"><h2 class="hb-h2 hb-h2--sm" id="bl-faq-title">${te('billing.q.title')}</h2>
      <div class="bl-faq">${FAQ.map(
        (id) => `<details class="bl-more" name="bl-faq"><summary>${te(`billing.q.${id}`)}<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary>
          <p>${te(`billing.a.${id}`, { days: TRADENEU_REFUND_WINDOW_DAYS })}</p></details>`,
      ).join('')}</div>
      <p class="bl-foot"><a href="${resolveLegalPath('grievance')}" target="_blank" rel="noopener">${te('billing.complaint')}</a>
        <a href="${resolveLegalPath('refund')}" target="_blank" rel="noopener">${te('billing.refundLink')}</a></p></section>`
  }

  /** Payments that failed, wait for a bank, or could not be checked. */
  function openPaymentsHtml(): string {
    if (!openPayments.length) return ''
    const text = (row: OpenPayment) =>
      row.status === 'waiting' ? te('billing.open.waiting') : row.status === 'failed' ? te('billing.open.failed') : te('billing.open.unknown')
    return `<section class="hb-card bl-card" aria-labelledby="bl-open-title">
      <div class="bl-card__head"><h2 class="hb-h2 hb-h2--sm" id="bl-open-title">${te('billing.open.title')}</h2>
        <button type="button" class="hb-btn" data-bl="check"${asked ? ' aria-disabled="true"' : ''}>${te(asked ? 'billing.open.checking' : 'billing.open.check')}</button></div>
      <ul class="bl-open">${openPayments
        .map(
          (row) => `<li>
            <p><b>${text(row)}</b></p>
            <p class="hb-mute hb-small">${esc(day(row.createdAt))} · ${esc(planName(row.plan))} · ${esc(cycleName(row.cycle))} · ${formatMoney(row.total)} · ID ${esc(row.paymentId || row.orderId)}</p>
            <button type="button" class="bl-link" data-bl="open:${esc(row.orderId)}">${te('billing.open.details')}</button>
          </li>`,
        )
        .join('')}</ul>
      <p class="hb-mute hb-small" role="status">${esc(checkNote)}</p>
    </section>`
  }

  function invoicesHtml(): string {
    const rows = billing.transactions
    const shown = allInvoices ? rows : rows.slice(0, INVOICES_SHOWN)
    const year = new Date().getFullYear()
    const now = rows.filter((tx) => new Date(tx.ts).getFullYear() === year)
    const sum = (pick: (tx: (typeof rows)[number]) => number) => formatMoney(now.reduce((total, tx) => total + pick(tx), 0))
    const lead = !rows.length ? te('billing.noInvoices') : now.length ? te('billing.inv.lead', { total: sum((tx) => tx.total), year, gst: sum((tx) => tx.taxAmount) }) : ''
    const table = `<div class="bl-scroll"><table class="bl-table bl-table--inv"><thead><tr><th scope="col">${te('billing.inv.on')}</th><th scope="col">${te('billing.inv.plan')}</th>
        <th scope="col" class="bl-wide-only">${te('billing.inv.days')}</th><th scope="col" class="bl-wide-only">${te('billing.inv.with')}</th>
        <th scope="col" class="bl-wide-only bl-num">${te('billing.inv.price')}</th><th scope="col" class="bl-wide-only bl-num">GST</th><th scope="col" class="bl-num">${te('billing.order.total')}</th><td></td></tr></thead>
      <tbody>${shown
        .map(
          (tx) => `<tr><th scope="row">${esc(day(tx.ts))}</th><td>${esc(planName(tx.plan))}</td>
            <td class="bl-wide-only">${tx.periodStart && tx.periodEnd ? esc(dayRange(tx.periodStart, tx.periodEnd)) : esc(cycleName(tx.cycle))}</td><td class="bl-wide-only">${esc(methodName(tx.method))}</td>
            <td class="bl-wide-only bl-num">${formatMoney(tx.amount)}</td><td class="bl-wide-only bl-num">${formatMoney(tx.taxAmount)}</td><td class="bl-num"><b>${formatMoney(tx.total)}</b></td>
            <td class="bl-num"><button type="button" class="hb-btn" data-bl="tx:${esc(tx.id)}" aria-label="${te('billing.inv.view', { date: day(tx.ts) })}">${te('billing.view')}</button></td></tr>`,
        )
        .join('')}</tbody></table></div>
      ${rows.length > shown.length ? `<button type="button" class="bl-link" data-bl="all">${te('billing.showAll', { n: rows.length })}</button>` : ''}`
    return `<section class="hb-card" aria-labelledby="bl-invoices-title">
      <div class="bl-card__head"><div><h2 class="hb-h2 hb-h2--sm" id="bl-invoices-title">${te('billing.invoices')}</h2><p class="hb-mute hb-small">${lead}</p></div>
        ${rows.length ? `<button type="button" class="hb-btn" data-bl="csv">${te('billing.inv.csv')}</button>` : ''}</div>${rows.length ? table : ''}</section>`
  }

  function infoHtml(): string {
    const [first, ...others] = addresses()
    const head = (button: string) =>
      `<div class="bl-card__head"><h2 class="hb-h2 hb-h2--sm" id="bl-info-title">${te('billing.info')}</h2>${button}</div>`
    const note = addressNote ? `<p class="bl-warn" role="status">${esc(addressNote)}</p>` : ''
    if (!first) {
      return `<section class="hb-card bl-card" aria-labelledby="bl-info-title">
        ${head(`<button type="button" class="hb-btn" data-bl="address:">${te('billing.addOne')}</button>`)}
        <p class="hb-mute">${te('billing.noInfo')}</p>${note}</section>`
    }
    const row = (label: string, value: string) => (value ? `<dt>${label}</dt><dd>${esc(value)}</dd>` : '')
    const full = addresses().length >= MAX_BILLING_ADDRESSES
    return `<section class="hb-card bl-card" aria-labelledby="bl-info-title">
      ${head(`<button type="button" class="hb-btn" data-bl="address:${esc(first.id)}">${te('billing.edit')}</button>`)}
      <dl class="bl-info">
        ${row(te('billing.a.name'), first.name)}
        ${row(te('billing.a.company'), first.company)}
        ${row(te('billing.a.email'), first.email || auth?.email || '')}
        ${row(te('billing.a.mobile'), first.mobile)}
        ${row(te('billing.a.address'), formatBillingAddress(first) || t('billing.notAdded'))}
        ${row(te('billing.a.taxId'), first.taxId || t('billing.notAdded'))}
      </dl>
      <p class="hb-mute hb-small">${te('billing.printed')}</p>${note}
      <div class="bl-links">
        ${full ? '' : `<button type="button" class="bl-link" data-bl="address:">${te('billing.addMore')}</button>`}
        <button type="button" class="bl-link" data-bl="remove:${esc(first.id)}">${te('billing.delete')}</button>
      </div>
      ${others.length ? `<h3 class="hb-h3">${te('billing.others')}</h3>` : ''}
      ${others
        .map(
          (item) => `<div class="bl-other"><p><b>${esc(item.name)}</b> <span class="hb-mute">${esc(formatBillingAddress(item))}</span></p>
          <div class="bl-links">
            <button type="button" class="bl-link" data-bl="use:${esc(item.id)}">${te('billing.use')}</button>
            <button type="button" class="bl-link" data-bl="address:${esc(item.id)}">${te('billing.edit')}</button>
            <button type="button" class="bl-link" data-bl="remove:${esc(item.id)}">${te('billing.delete')}</button>
          </div></div>`,
        )
        .join('')}
    </section>`
  }

  root.innerHTML = '<div data-bl-home></div><div data-bl-pay></div>'
  const home = root.querySelector<HTMLElement>('[data-bl-home]')!

  function render(): void {
    home.hidden = pay.isOpen()
    if (pay.isOpen()) return
    const focused = home.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.bl : undefined
    const sub = billing.subscription
    const ended = sub?.status === 'canceled' ? sub.canceledAt || sub.currentPeriodEnd : 0
    let body: string
    if (state === 'loading') body = `<p class="hb-mute" role="status">${te('billing.loading')}</p>`
    else if (state === 'failed') {
      body = `<section class="hb-card bl-now" role="alert"><p>${te('billing.loadError')}</p>
        <button type="button" class="hb-btn hb-btn--fill" data-bl="retry">${te('billing.retry')}</button></section>`
    } else {
      body = `${notice ? `<p class="bl-ok" role="status">${esc(notice)}</p>` : ''}
        ${!notice && sub && ended ? `<p class="bl-ended">${te('billing.ended', { plan: planName(sub.plan), date: day(ended) })}</p>` : ''}
        ${openPaymentsHtml()}${planNowHtml()}${chooserHtml()}${invoicesHtml()}
        <div class="bl-two">${infoHtml()}${faqHtml()}</div>`
    }
    const lead = state !== 'ready' ? '' : `<p class="hb-mute">${te(runningPlan(billing) ? 'billing.lead.paid' : 'billing.lead.free')}</p>`
    home.innerHTML = `<div class="hb bl"><div><h1 class="bl-title">${te('billing.title')}</h1>${lead}</div>${body}</div>`
    if (focused) home.querySelector<HTMLElement>(`[data-bl="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }

  function accept(data: MyBilling): void {
    billing = data
    syncBillingAddresses(email, data)
    const tier = entitledPlanFromSubscription(data.subscription)
    if (tier !== opts.readTier()) opts.onTierChange?.(tier)
  }

  /** Reads the account again after a payment or a refused price. */
  async function refresh(): Promise<void> {
    // In this order, so a payment that arrives during the check is in the account data.
    const open = await checkOpenPayments()
    const fresh = await fetchMyBilling()
    if (!active) return
    if (fresh) accept(fresh)
    if (open) openPayments = open.filter((row) => row.status !== 'paid')
    render()
  }

  async function load(): Promise<void> {
    const [data, gw] = await Promise.all([auth ? fetchMyBilling() : null, fetchGatewayInfo()])
    if (!active) return
    gateway = gw
    gatewayKnown = gw !== null
    if (auth && !data) {
      state = 'failed'
      render()
      return
    }
    state = 'ready'
    if (data) {
      accept(data)
      const running = runningPlan(data)
      if (running) ({ plan, cycle } = running)
    }
    if (payFirst) startPay(payFirst.plan, payFirst.cycle)
    payFirst = undefined
    render()
    void checkPayments()
  }

  function startPay(nextPlan: CheckoutPlan, nextCycle: BillingCycle): void {
    // Premium is already paid for, so buying Ultra now is refused by the server.
    if (nextPlan === 'intermediate' && runningPlan(billing)?.plan === 'pro') return
    notice = ''
    pay.start(nextPlan, nextCycle)
    render()
  }

  /** Asks Razorpay, through the server, what happened to payments that are not finished. */
  async function checkPayments(byHand = false): Promise<void> {
    if (!auth) return
    if (byHand) {
      asked = true
      render()
    }
    // A check already running answers the button too.
    if (checking) return
    checking = true
    const rows = await checkOpenPayments()
    const arrived = rows?.some((row) => row.status === 'paid') === true
    const fresh = arrived ? await fetchMyBilling() : null
    checking = false
    if (!active) return
    const answer = asked
    asked = false
    const stateOf = () => openPayments.map((row) => row.orderId + row.status).join()
    const before = stateOf()
    if (rows) openPayments = rows.filter((row) => row.status !== 'paid')
    if (answer || stateOf() !== before) checkNote = ''
    if (fresh) showPaid(fresh)
    else if (answer && !rows) checkNote = t('billing.open.unknown')
    else if (answer && openPayments.some((row) => row.status !== 'unknown')) {
      checkNote = t('billing.open.checked', { time: new Date().toLocaleTimeString(activeLocaleTag(), { hour: 'numeric', minute: '2-digit' }) })
    }
    if (state === 'ready') render()
  }

  function showPaid(fresh: MyBilling): void {
    accept(fresh)
    const running = runningPlan(fresh)
    if (running) notice = t('billing.paid', { plan: planName(running.plan), date: day(running.until) })
  }

  async function saveAddresses(next: LocalBillingAddress[]): Promise<void> {
    addressNote = ''
    const job = storeBillingAddresses(email, next)
    render()
    const ok = await job.catch(() => false)
    if (!active || ok) return
    addressNote = t('billing.saveFailed')
    render()
  }

  function editAddress(id: string): void {
    const current = addresses().find((row) => row.id === id) ?? null
    const values: Record<string, string> = {
      ...(current ?? {}),
      email: current?.email || auth?.email || '',
      country: current ? current.country : 'India',
    }
    const dialog = document.createElement('dialog')
    dialog.className = 'bl-dlg'
    dialog.setAttribute('aria-labelledby', 'bl-dlg-title')
    const lists: Record<string, readonly string[]> = { region: INDIA_STATES, country: COUNTRIES }
    dialog.innerHTML = `<form class="hb bl-dlg__form">
      <h2 class="hb-h2 hb-h2--sm" id="bl-dlg-title">${te(current ? 'billing.editTitle' : 'billing.addTitle')}</h2>
      <div class="bl-dlg__grid">
        ${ADDRESS_FIELDS.map(
          ([name, key, max]) => `<label class="${name === 'line1' || name === 'line2' ? 'bl-wide' : ''}"><span>${te(key)}</span>
            <input name="${name}" maxlength="${max}" value="${esc(values[name] ?? '')}"${name === 'name' || name === 'email' ? ' required' : ''}${name === 'email' ? ' type="email"' : name === 'mobile' ? ' type="tel"' : ''}${lists[name] ? ` list="bl-list-${name}"` : ''} /></label>`,
        ).join('')}
      </div>
      ${Object.entries(lists).map(([name, list]) => `<datalist id="bl-list-${name}">${list.map((item) => `<option value="${esc(item)}"></option>`).join('')}</datalist>`).join('')}
      <div class="bl-actions bl-actions--end">
        <button type="button" class="hb-btn" data-bl-cancel>${te('billing.cancel')}</button>
        <button type="submit" class="hb-btn hb-btn--fill">${te('billing.saveInfo')}</button>
      </div>
    </form>`
    const form = dialog.querySelector('form')!
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const data = new FormData(form)
      const read = (name: string) => String(data.get(name) ?? '').trim()
      if (!read('name')) return
      const next: LocalBillingAddress = {
        id: current?.id ?? newAddressId(),
        name: read('name'),
        company: read('company'),
        email: read('email'),
        mobile: read('mobile'),
        address: '',
        taxId: read('taxId'),
        line1: read('line1'),
        line2: read('line2'),
        city: read('city'),
        region: read('region'),
        postalCode: read('postalCode'),
        country: read('country'),
      }
      next.address = formatBillingAddress(next)
      const list = addresses()
      void saveAddresses(current ? list.map((row) => (row.id === current.id ? next : row)) : [...list, next])
      dialog.close()
    })
    dialog.querySelector('[data-bl-cancel]')?.addEventListener('click', () => dialog.close())
    dialog.addEventListener('close', () => dialog.remove())
    const host = document.getElementById('sx-app-root') ?? document.body
    host.append(dialog)
    dialog.showModal()
  }

  let payFirst = opts.pay
  const pay = createBillingPay(root.querySelector<HTMLElement>('[data-bl-pay]')!, {
    billing: () => billing,
    gateway: () => gateway,
    addresses,
    saveAddresses,
    refresh,
    onClose: (text = '') => {
      notice = text
      render()
      root.scrollIntoView({ block: 'start' })
      home.querySelector<HTMLElement>('[data-bl]')?.focus({ preventScroll: true })
    },
    onNewSession: opts.onNewSession,
  })

  const onClick = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-bl]')
    if (!button) return
    const [action, id = ''] = (button.dataset.bl ?? '').split(/:(.*)/s)
    const running = runningPlan(billing)
    if (action === 'retry') {
      state = 'loading'
      render()
      void load()
    } else if (action === 'check') void checkPayments(true)
    else if (action === 'extend' && running) startPay(running.plan, running.cycle)
    else if (action === 'pay') startPay(plan, cycle)
    else if (action === 'change') {
      // Someone on Ultra who wants a change most likely wants Premium.
      plan = 'pro'
      render()
      home.querySelector('[data-bl-plans]')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      home.querySelector<HTMLElement>('[data-bl="plan:pro"]')?.focus({ preventScroll: true })
    } else if (action === 'plan' && (id === 'pro' || id === 'intermediate')) {
      plan = id
      render()
    } else if (action === 'cycle' && isBillingCycle(id)) {
      cycle = id
      render()
    } else if (action === 'all') {
      allInvoices = true
      render()
    } else if (action === 'tx') {
      const tx = billing.transactions.find((row) => row.id === id)
      if (!tx) return
      pay.showTransaction(tx)
      render()
    } else if (action === 'open') {
      const payment = openPayments.find((row) => row.orderId === id)
      if (!payment) return
      pay.showProblem(payment)
      render()
    } else if (action === 'csv') {
      downloadPayments(billing.transactions)
    } else if (action === 'address') editAddress(id)
    else if (action === 'use') {
      const list = addresses()
      const picked = list.find((row) => row.id === id)
      if (picked) void saveAddresses([picked, ...list.filter((row) => row.id !== id)])
    } else if (action === 'remove') {
      const item = addresses().find((row) => row.id === id)
      if (!item) return
      void confirmDialog({
        title: t('billing.deleteAsk'),
        message: [item.name, formatBillingAddress(item)].filter(Boolean).join(', '),
        confirmLabel: t('billing.delete'),
        cancelLabel: t('billing.cancel'),
        danger: true,
      }).then((yes) => {
        if (yes && active) void saveAddresses(addresses().filter((row) => row.id !== id))
      })
    }
  }

  const onToggle = (event: Event) => {
    const box = event.target as HTMLDetailsElement
    if (box.matches?.('[data-bl-compare]')) compareOpen = box.open
  }
  root.addEventListener('click', onClick)
  root.addEventListener('toggle', onToggle, true)
  const unsubLocale = onLocaleChange(() => {
    render()
    pay.render()
  })
  const recheck = window.setInterval(() => {
    if (!document.hidden && openPayments.some((row) => row.status === 'waiting')) void checkPayments()
  }, RECHECK_MS)
  render()
  void load()

  const dispose = () => {
    active = false
    window.clearInterval(recheck)
    pay.dispose()
    unsubLocale()
    root.removeEventListener('click', onClick)
    root.removeEventListener('toggle', onToggle, true)
    root.replaceChildren()
  }

  return {
    dispose,
    pay: (nextPlan, nextCycle) => {
      if (state === 'ready') startPay(nextPlan, nextCycle)
      else payFirst = { plan: nextPlan, cycle: nextCycle }
    },
  }
}
