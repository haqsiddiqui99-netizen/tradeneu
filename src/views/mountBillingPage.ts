import './billingPage.css'
import type { AuthUser } from '../auth/authSession'
import { resolveLegalPath } from '../appPaths'
import {
  checkOpenPayments,
  entitledPlanFromSubscription,
  fetchGatewayInfo,
  fetchMyBilling,
  formatInr,
  recordCheckoutComplete,
  usdToInr,
  type BillingTransaction,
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
import { invoiceNumberFor, renderInvoicePdf } from '../../server/billing/invoicePdf.mjs'
import { activeLocaleTag, onLocaleChange, t, te } from '../i18n'
import { TRADENEU_REFUND_WINDOW_DAYS } from '../legal/tradeneuRefundContent'
import { confirmDialog } from './confirmDialog'
import type { AccountTier } from './mountSubscriptionPage'
import { BILLING_CYCLES, isBillingCycle, PLAN_NAMES, type BillingCycle } from './planCatalog'
import {
  baseCheckoutAmount,
  COUNTRIES,
  createCheckoutOverlay,
  formatMoney,
  INDIA_STATES,
  priceOrder,
  type CheckoutPlan,
} from './subscriptionCheckout'

export type MountBillingPageOptions = {
  readTier: () => AccountTier
  getAuthUser: () => AuthUser | null
  /** Opens the page that compares every feature of the plans. */
  onOpenSubscription: () => void
  /** Called when the server reports another plan than the one this browser remembers. */
  onTierChange?: (tier: AccountTier) => void
}

const DAY_MS = 86_400_000
const INVOICES_SHOWN = 5
/** How often a waiting payment is checked while the page is open. */
const RECHECK_MS = 30_000
const CYCLE_MONTHS: Record<BillingCycle, number> = { monthly: 1, quarterly: 3, yearly: 12 }
const CYCLE_DAYS: Record<BillingCycle, number> = { monthly: 30, quarterly: 90, yearly: 365 }

const PLAN_FEATURES = {
  intermediate: ['billing.f.ultra1', 'billing.f.ultra2', 'billing.f.ultra3'],
  pro: ['billing.f.premium1', 'billing.f.premium2', 'billing.f.premium3'],
} as const

const CYCLE_KEYS = {
  monthly: 'billing.cycle.monthly',
  quarterly: 'billing.cycle.quarterly',
  yearly: 'billing.cycle.yearly',
} as const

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

function esc(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  )
}

function day(ts: number): string {
  return new Intl.DateTimeFormat(activeLocaleTag(), { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ts))
}

function planName(plan: AccountTier): string {
  return t(plan === 'pro' ? 'billing.plan.premium' : plan === 'intermediate' ? 'billing.plan.ultra' : 'billing.plan.basic')
}

function cycleName(cycle: string): string {
  return isBillingCycle(cycle) ? t(CYCLE_KEYS[cycle]) : cycle
}

function methodName(method: string | undefined): string {
  if (method === 'paypal') return 'PayPal'
  if (method === 'upi') return 'UPI'
  if (method === 'netbanking') return t('billing.method.netbanking')
  if (method === 'debit') return t('billing.method.debit')
  return t('billing.method.card')
}

/** The plan running now and the end of its paid time, or null on Basic. */
function runningPlan(billing: MyBilling): { plan: CheckoutPlan; cycle: BillingCycle; until: number } | null {
  const sub = billing.subscription
  const plan = entitledPlanFromSubscription(sub)
  if (!sub || plan === 'free') return null
  const until = sub.status === 'paused' && sub.accessUntil ? sub.accessUntil : sub.currentPeriodEnd
  return { plan, cycle: isBillingCycle(sub.cycle) ? sub.cycle : 'monthly', until }
}

function savePdf(bytes: Uint8Array, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** The PDF itself is always in English, so its labels do not follow the page language. */
function downloadInvoice(tx: BillingTransaction, billed: LocalBillingAddress | null): void {
  const methods: Record<string, string> = { debit: 'Debit card', upi: 'UPI', netbanking: 'Net banking', paypal: 'PayPal' }
  const bytes = renderInvoicePdf({
    ...tx,
    planLabel: PLAN_NAMES[tx.plan],
    methodLabel: methods[tx.method] ?? 'Card',
    billedName: billed?.name || '',
    billedCompany: billed?.company || '',
    billedAddress: billed ? formatBillingAddress(billed) : '',
    billedMobile: billed?.mobile || '',
    billedEmail: billed?.email || tx.email,
    billedTaxId: billed?.taxId || '',
  })
  savePdf(bytes, `${invoiceNumberFor(tx)}.pdf`)
}

export function mountBillingPage(root: HTMLElement, opts: MountBillingPageOptions): () => void {
  let active = true
  let billing: MyBilling = { subscription: null, transactions: [], address: null, addresses: null, upgradeCredit: 0 }
  let state: 'loading' | 'ready' | 'failed' = 'loading'
  let gateway: GatewayInfo | null = null
  let gatewayKnown = false
  let plan: CheckoutPlan = 'intermediate'
  let cycle: BillingCycle = 'monthly'
  let choosing = false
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

  function summaryHtml(): string {
    const running = runningPlan(billing)
    const box = (label: string, value: string, note: string) =>
      `<div><span class="hb-mute hb-small">${label}</span><strong>${value}</strong><span class="hb-mute hb-small">${note}</span></div>`
    if (!running) {
      return `<section class="hb-card bl-stats">
        ${box(te('billing.yourPlan'), esc(planName('free')), te('billing.free'))}
        ${box(te('billing.have'), te('billing.haveSessions'), te('billing.haveRest'))}
      </section>`
    }
    const last = billing.transactions[0]
    const left = Math.max(0, Math.ceil((running.until - Date.now()) / DAY_MS))
    return `<section class="hb-card bl-stats">
      ${box(te('billing.yourPlan'), esc(planName(running.plan)), esc(cycleName(running.cycle)))}
      ${box(te('billing.until'), esc(day(running.until)), te('billing.daysLeft', { n: left }))}
      ${last ? box(te('billing.last'), formatMoney(last.total), `${esc(day(last.ts))} · ${esc(methodName(last.method))}`) : ''}
    </section>`
  }

  function runningHtml(): string {
    const running = runningPlan(billing)
    if (!running) return ''
    return `<section class="hb-card bl-now">
      <p class="hb-mute">${te('billing.noAuto', { date: day(running.until) })}</p>
      <div class="bl-actions">
        <button type="button" class="hb-btn hb-btn--fill" data-bl="extend">${te(ADD_KEYS[running.cycle])}</button>
        <button type="button" class="hb-btn" data-bl="change" aria-expanded="${choosing}">${te('billing.change')}</button>
      </div>
    </section>`
  }

  function planCardHtml(id: CheckoutPlan): string {
    const running = runningPlan(billing)
    const locked = id === 'intermediate' && running?.plan === 'pro'
    const monthly = baseCheckoutAmount(id, cycle) / CYCLE_MONTHS[cycle]
    const price = `$${Number.isInteger(monthly) ? monthly : monthly.toFixed(2)}`
    return `<button type="button" class="bl-plan" data-bl="plan:${id}" aria-pressed="${plan === id}"${locked ? ' disabled' : ''}>
      <span class="bl-plan__top"><b>${esc(planName(id))}</b>${running?.plan === id ? `<em>${te('billing.now')}</em>` : ''}<i class="fa-${plan === id ? 'solid fa-circle-check' : 'regular fa-circle'}" aria-hidden="true"></i></span>
      <span class="bl-plan__price">${te('billing.perMonth', { price })}</span>
      ${PLAN_FEATURES[id].map((key) => `<span class="bl-plan__item">${te(key)}</span>`).join('')}
      ${locked && running ? `<span class="hb-mute hb-small">${te('billing.locked', { date: day(running.until) })}</span>` : ''}
    </button>`
  }

  function chooserHtml(): string {
    const running = runningPlan(billing)
    if (running && !choosing) return ''
    if (running?.plan === 'pro') plan = 'pro'
    const order = priceOrder(plan, cycle, billing.upgradeCredit)
    const saved = baseCheckoutAmount(plan, 'monthly') * CYCLE_MONTHS[cycle] - order.baseAmount
    const notes: string[] = []
    if (order.creditUsed > 0) {
      notes.push(te('billing.credit', { amount: formatMoney(order.creditUsed) }))
      const extra = Math.floor((order.creditLeft / order.baseAmount) * CYCLE_DAYS[cycle])
      if (extra > 0) notes.push(te('billing.extra', { n: extra }))
    } else if (running && running.plan === plan) {
      notes.push(te('billing.after', { date: day(running.until) }))
    }
    const parts = [formatMoney(order.baseAmount)]
    if (order.creditUsed > 0) parts.push(`− ${formatMoney(order.creditUsed)}`)
    parts.push(`+ ${formatMoney(order.taxAmount)} GST`)
    const inr = gateway?.fx ? te('billing.inrAbout', { inr: formatInr(usdToInr(order.total, gateway.fx.rate)) }) : te('billing.inr')
    const closed = gatewayKnown && !gateway?.razorpay
    return `<section class="bl-choose" aria-labelledby="bl-choose-title">
      <div class="bl-choose__head">
        <h2 class="hb-h2 hb-h2--sm" id="bl-choose-title">${te(running ? 'billing.change' : 'billing.more')}</h2>
        <div class="hb-seg" role="group" aria-label="${te('billing.period')}">
          ${BILLING_CYCLES.map((id) => `<button type="button" data-bl="cycle:${id}" aria-pressed="${cycle === id}">${te(CYCLE_KEYS[id])}</button>`).join('')}
        </div>
      </div>
      <p class="hb-mute hb-small bl-save">${saved > 0 ? te('billing.save', { amount: `$${saved}` }) : te('billing.saveHint')}</p>
      <div class="bl-plans">${planCardHtml('intermediate')}${planCardHtml('pro')}</div>
      <div class="hb-card bl-pay">
        <div class="bl-pay__row">
          <div aria-live="polite" aria-atomic="true">
            <strong class="bl-total">${te('billing.total', { amount: formatMoney(order.total) })}</strong>
            <p class="hb-mute hb-small">${parts.join(' ')}. ${inr}</p>
            ${notes.map((note) => `<p class="bl-note">${note}</p>`).join('')}
          </div>
          <button type="button" class="hb-btn hb-btn--fill" data-bl="pay">${te('billing.pay', { amount: formatMoney(order.total) })}</button>
        </div>
        ${closed ? `<p class="bl-warn" role="status">${te('billing.noPay')}</p>` : ''}
        <p class="hb-mute hb-small bl-foot">${te('billing.how')} ${te('billing.refund', { days: TRADENEU_REFUND_WINDOW_DAYS })}
          <a href="${resolveLegalPath('refund')}" target="_blank" rel="noopener">${te('billing.refundLink')}</a>
          <a href="${resolveLegalPath('grievance')}" target="_blank" rel="noopener">${te('billing.complaint')}</a>
          <button type="button" class="bl-link" data-bl="compare">${te('billing.compare')}</button>
          ${gateway?.razorpay?.testMode ? `<b>${te('billing.test')}</b>` : ''}</p>
      </div>
    </section>`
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
            ${row.status === 'failed' ? `<p class="hb-small">${esc(row.reason)} ${te('billing.open.help')} <a href="${resolveLegalPath('grievance')}" target="_blank" rel="noopener">${te('billing.complaint')}</a></p>` : ''}
          </li>`,
        )
        .join('')}</ul>
      <p class="hb-mute hb-small" role="status">${esc(checkNote)}</p>
    </section>`
  }

  function invoicesHtml(): string {
    const rows = billing.transactions
    const shown = allInvoices ? rows : rows.slice(0, INVOICES_SHOWN)
    const list = rows.length
      ? `<ul class="bl-invoices">${shown
          .map(
            (tx) => `<li>
              <span><b>${esc(day(tx.ts))}</b><small>${esc(planName(tx.plan))} · ${esc(cycleName(tx.cycle))}</small></span>
              <b>${formatMoney(tx.total)}</b>
              <button type="button" class="hb-btn" data-bl="pdf:${esc(tx.id)}" aria-label="${te('billing.download', { date: day(tx.ts) })}"><i class="fa-solid fa-download" aria-hidden="true"></i> PDF</button>
            </li>`,
          )
          .join('')}</ul>
        ${rows.length > shown.length ? `<button type="button" class="bl-link" data-bl="all">${te('billing.showAll', { n: rows.length })}</button>` : ''}`
      : `<p class="hb-mute">${te('billing.noInvoices')}</p>`
    return `<section class="hb-card bl-card" aria-labelledby="bl-invoices-title">
      <h2 class="hb-h2 hb-h2--sm" id="bl-invoices-title">${te('billing.invoices')}</h2>${list}</section>`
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

  function render(): void {
    const focused = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.bl : undefined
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
        ${openPaymentsHtml()}${summaryHtml()}${runningHtml()}${chooserHtml()}
        <div class="bl-two">${invoicesHtml()}${infoHtml()}</div>`
    }
    root.innerHTML = `<div class="hb bl"><h1 class="bl-title">${te('billing.title')}</h1>${body}</div>`
    if (focused) root.querySelector<HTMLElement>(`[data-bl="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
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
      billing = data
      syncBillingAddresses(email, data)
      const sub = data.subscription
      if (sub && (sub.plan === 'pro' || sub.plan === 'intermediate')) {
        plan = sub.plan
        if (isBillingCycle(sub.cycle)) cycle = sub.cycle
      }
      const tier = entitledPlanFromSubscription(sub)
      if (tier !== opts.readTier()) opts.onTierChange?.(tier)
    }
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
    billing = fresh
    const running = runningPlan(fresh)
    if (running) notice = t('billing.paid', { plan: planName(running.plan), date: day(running.until) })
    choosing = false
    opts.onTierChange?.(entitledPlanFromSubscription(fresh.subscription))
  }

  /** A checkout ended without a finished payment, or found that an earlier one arrived. */
  const onBillingChanged = () => {
    void fetchMyBilling().then((fresh) => {
      if (!active || !fresh) return
      if (fresh.transactions.length > billing.transactions.length) showPaid(fresh)
      if (state === 'ready') render()
      void checkPayments()
    })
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

  const checkout = createCheckoutOverlay({
    beforeComplete: (order, method) => recordCheckoutComplete(order, method),
    onComplete: (order) => {
      void fetchMyBilling().then((fresh) => {
        if (!active) return
        if (fresh) showPaid(fresh)
        else opts.onTierChange?.(order.plan)
        choosing = false
        render()
        void checkPayments()
      })
    },
    onDismissAfterComplete: () => root.scrollTo({ top: 0 }),
  })

  const pay = (nextPlan: CheckoutPlan, nextCycle: BillingCycle) =>
    checkout.open(nextPlan, nextCycle, { credit: billing.upgradeCredit, skipSavedAddress: true })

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
    else if (action === 'extend' && running) pay(running.plan, running.cycle)
    else if (action === 'pay') pay(plan, cycle)
    else if (action === 'compare') opts.onOpenSubscription()
    else if (action === 'change') {
      choosing = !choosing
      // Someone on Ultra who wants a change most likely wants Premium.
      if (choosing) plan = 'pro'
      render()
    } else if (action === 'plan' && (id === 'pro' || id === 'intermediate')) {
      plan = id
      render()
    } else if (action === 'cycle' && isBillingCycle(id)) {
      cycle = id
      render()
    } else if (action === 'all') {
      allInvoices = true
      render()
    } else if (action === 'pdf') {
      const tx = billing.transactions.find((row) => row.id === id)
      if (tx) downloadInvoice(tx, addresses()[0] ?? null)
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

  const onAddressSaved = () => {
    if (state === 'ready') render()
  }
  root.addEventListener('click', onClick)
  window.addEventListener('sx-billing-address-saved', onAddressSaved)
  const unsubLocale = onLocaleChange(render)
  window.addEventListener('sx-billing-changed', onBillingChanged)
  const recheck = window.setInterval(() => {
    if (!document.hidden && openPayments.some((row) => row.status === 'waiting')) void checkPayments()
  }, RECHECK_MS)
  render()
  void load().then(() => checkPayments())

  return () => {
    active = false
    window.clearInterval(recheck)
    window.removeEventListener('sx-billing-changed', onBillingChanged)
    checkout.dispose()
    unsubLocale()
    root.removeEventListener('click', onClick)
    window.removeEventListener('sx-billing-address-saved', onAddressSaved)
    root.replaceChildren()
  }
}
