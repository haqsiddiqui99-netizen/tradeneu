/**
 * Paying for a plan, inside the Billing page: check the order, Razorpay's own window, then
 * the transaction details, or a page that says what happened when it did not work.
 * The same details page shows earlier payments.
 */
import {
  checkOpenPayments,
  formatInr,
  payWithRazorpay,
  usdToInr,
  type BillingTransaction,
  type GatewayInfo,
  type MyBilling,
  type OpenPayment,
  type PayRefusal,
} from '../billing/billingApi'
import { formatBillingAddress, newAddressId, type LocalBillingAddress } from '../billing/localBillingAddress'
import { invoiceNumberFor } from '../../server/billing/invoicePdf.mjs'
import { resolveLegalPath } from '../appPaths'
import { activeLocaleTag, t, te } from '../i18n'
import { TRADENEU_REFUND_WINDOW_DAYS } from '../legal/tradeneuRefundContent'
import {
  cycleName, day, DAY_MS, dayRange, downloadInvoice, esc, featureRows, linesHtml, moneyLines, orderSpan, paidWith, planName,
  runningPlan, totalHtml, type RunningPlan,
} from './billingShared'
import { confirmDialog } from './confirmDialog'
import type { AccountTier, BillingCycle } from './planCatalog'
import { COUNTRIES, formatMoney, INDIA_STATES, priceOrder, resolveCoupon, type CheckoutPlan } from './subscriptionCheckout'

/** How often a payment that waits for a bank is checked while its page is open. */
const RECHECK_MS = 15_000

export type BillingPayDeps = {
  billing: () => MyBilling
  gateway: () => GatewayInfo | null
  /** Billing information, the one printed on invoices first. */
  addresses: () => LocalBillingAddress[]
  saveAddresses: (next: LocalBillingAddress[]) => Promise<void>
  /** Loads the account again, for a new plan or price. */
  refresh: () => Promise<void>
  /** Shows the Billing page, with a message on top when there is one. */
  onClose: (notice?: string) => void
  onNewSession: () => void
}

type Step = 'check' | 'window' | 'confirming' | 'details' | 'problem'
type Fact = { label: string; value: string; copy?: boolean }

const FIELDS = [
  ['name', 'billing.a.name', 'name', true],
  ['line1', 'billing.a.address', 'street-address', true],
  ['city', 'billing.a.city', 'address-level2', true],
  ['region', 'billing.a.region', 'address-level1', true],
  ['postalCode', 'billing.a.postal', 'postal-code', true],
  ['country', 'billing.a.country', 'country-name', true],
  ['taxId', 'billing.a.taxId', 'off', false],
] as const

type FieldName = (typeof FIELDS)[number][0]

export type BillingPay = {
  isOpen: () => boolean
  start: (plan: CheckoutPlan, cycle: BillingCycle) => void
  showTransaction: (tx: BillingTransaction) => void
  showProblem: (payment: OpenPayment) => void
  render: () => void
  dispose: () => void
}

export function createBillingPay(host: HTMLElement, deps: BillingPayDeps): BillingPay {
  let active = true
  let step: Step | null = null
  let plan: CheckoutPlan = 'intermediate'
  let cycle: BillingCycle = 'monthly'
  let coupon: ReturnType<typeof resolveCoupon> = null
  let couponText = ''
  let couponNote = ''
  let message = ''
  let form: Record<FieldName, string> = { name: '', line1: '', city: '', region: '', postalCode: '', country: '', taxId: '' }
  /** The address boxes are open. A complete saved address shows as text instead. */
  let editing = false
  let tx: BillingTransaction | null = null
  /** Set when the details follow a payment made just now, with the plan before it. */
  let before: { running: RunningPlan | null } | null = null
  let problem: OpenPayment | null = null
  let asked = false
  let checking = false
  let checkNote = ''

  const order = () => priceOrder(plan, cycle, deps.billing().upgradeCredit, coupon)

  function go(next: Step): void {
    step = next
    render()
    const title = host.querySelector<HTMLElement>('[data-bp-title]')
    title?.focus({ preventScroll: true })
    host.scrollIntoView({ block: 'start' })
  }

  function close(notice?: string): void {
    step = null
    host.replaceChildren()
    deps.onClose(notice)
  }

  /* ── Pages ────────────────────────────────────────────────────────────── */

  const title = (text: string) => `<h1 class="bl-title" tabindex="-1" data-bp-title>${text}</h1>`

  function stepsHtml(at: 0 | 1 | 2): string {
    const names = [te('billing.pay.s1'), te('billing.pay.s2'), te('billing.pay.s3')]
    return `<ol class="bp-steps">${names
      .map((name, i) => `<li class="${i <= at ? 'is-on' : ''}"${i === at ? ' aria-current="step"' : ''}><span aria-hidden="true">${i + 1}</span>${name}</li>`)
      .join('')}</ol>`
  }

  function inrText(): string {
    const rate = deps.gateway()?.fx?.rate
    return rate ? formatInr(usdToInr(order().total, rate)) : ''
  }

  function orderHtml(foot: string): string {
    const o = order()
    const rate = deps.gateway()?.fx?.rate
    const inr = rate
      ? `<div class="bl-lines"><div><span>${te('billing.pay.charged')}</span><b>${esc(inrText())}</b></div></div>
         <p class="hb-mute hb-small">${te('billing.pay.rate', { inr: formatInr(rate) })}</p>`
      : `<p class="hb-mute hb-small">${te('billing.inr')}</p>`
    return `<aside class="hb-card bl-side" aria-labelledby="bp-order">
      <h2 class="hb-h3" id="bp-order">${te('billing.order.title')}</h2>
      ${linesHtml(moneyLines(o))}${totalHtml(o.total, inr)}${foot}</aside>`
  }

  function infoHtml(): string {
    const saved = deps.addresses()[0]
    const head = (button: string) =>
      `<div class="bl-card__head"><div><h2 class="hb-h2 hb-h2--sm" id="bp-info">${te('billing.info')}</h2><p class="hb-mute hb-small">${te('billing.pay.infoLead')}</p></div>${button}</div>`
    if (!editing) {
      const taxId = form.taxId.trim()
      return `<section class="hb-card" aria-labelledby="bp-info">
          ${head(`<button type="button" class="hb-btn" data-bp="edit" aria-label="${te('billing.editTitle')}">${te('billing.edit')}</button>`)}
          <div class="bp-address"><b>${esc([form.name, saved?.company].filter(Boolean).join(', '))}</b>
            <span>${esc(formatBillingAddress({ address: '', line2: saved?.line2 ?? '', ...form }))}</span>
            ${taxId ? `<span class="hb-mute">${te('billing.a.taxId')}: ${esc(taxId)}</span>` : ''}</div>
        </section>`
    }
    const lists: Partial<Record<FieldName, readonly string[]>> = { region: INDIA_STATES, country: COUNTRIES }
    return `<section class="hb-card" aria-labelledby="bp-info">
          ${head('')}
          <div class="bl-fields">${FIELDS.map(
            ([name, key, auto]) => `<label><span>${te(key)}</span><input name="${name}" value="${esc(form[name])}" autocomplete="${auto}" maxlength="${name === 'line1' ? 160 : 80}"${lists[name] ? ` list="bp-list-${name}"` : ''} /></label>`,
          ).join('')}</div>
          ${Object.entries(lists).map(([name, list]) => `<datalist id="bp-list-${name}">${list.map((item) => `<option value="${esc(item)}"></option>`).join('')}</datalist>`).join('')}
          ${saved ? `<div class="bl-actions"><button type="button" class="hb-btn hb-btn--strong" data-bp="save">${te('billing.saveInfo')}</button>
            <button type="button" class="hb-btn" data-bp="cancel">${te('billing.cancel')}</button></div>` : ''}
        </section>`
  }

  function checkHtml(): string {
    const span = orderSpan(order(), deps.billing())
    const closed = deps.gateway() !== null && !deps.gateway()?.razorpay
    return `${title(te('billing.pay.check'))}<p class="hb-mute">${te('billing.pay.checkLead')}</p>
      ${message ? `<p class="bl-ended" role="alert">${esc(message)}</p>` : ''}
      <div class="bl-split"><div class="bp-main">
        <section class="hb-card bl-now"><div><h2 class="hb-h2 hb-h2--sm">${esc(planName(plan))}, ${esc(cycleName(cycle))}</h2>
          <p class="hb-mute">${esc(dayRange(span.from, span.to))}. ${span.added ? te('billing.after', { date: day(span.from) }) : te('billing.order.now')}</p></div>
          <button type="button" class="hb-btn" data-bp="back">${te('billing.pay.change')}</button></section>
        ${infoHtml()}
        <section class="hb-card"><label class="hb-h3" for="bp-coupon">${te('billing.pay.coupon')}</label>
          <div class="bp-coupon bl-fields"><input id="bp-coupon" name="coupon" value="${esc(couponText)}" autocomplete="off" maxlength="30" />
            <button type="button" class="hb-btn" data-bp="coupon">${te('billing.pay.apply')}</button></div>
          <p class="hb-small" role="status">${esc(couponNote)}</p></section>
      </div>
      ${orderHtml(`${closed ? `<p class="bl-warn" role="status">${te('billing.noPay')}</p>` : ''}
        <button type="button" class="hb-btn hb-btn--fill" data-bp="pay"${closed ? ' disabled' : ''}>${te('billing.pay.go')}</button>
        <p class="hb-mute hb-small">${te('billing.pay.safe')}</p>${deps.gateway()?.razorpay?.testMode ? `<p class="hb-small"><b>${te('billing.test')}</b></p>` : ''}`)}</div>`
  }

  function windowHtml(): string {
    const confirming = step === 'confirming'
    return `<div class="bl-split"><section class="hb-card bp-wait" role="status">
        <i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i>
        ${title(confirming ? te('billing.pay.confirming') : te('billing.pay', { amount: inrText() || formatMoney(order().total) }))}
        <p class="hb-mute">${confirming ? te('billing.pay.confirmLead') : te('billing.pay.window')}</p></section>${orderHtml('')}</div>`
  }

  function factsHtml(facts: Fact[]): string {
    return `<dl class="bp-facts">${facts
      .filter((fact) => fact.value)
      .map(
        (fact) => `<div><dt>${esc(fact.label)}</dt><dd><span>${esc(fact.value)}</span>${
          fact.copy ? `<button type="button" class="bl-link bp-noprint" data-bp="copy:${esc(fact.value)}" aria-label="${te('billing.tx.copy')}: ${esc(fact.label)}">${te('billing.tx.copy')}</button>` : ''
        }</dd></div>`,
      )
      .join('')}</dl>`
  }

  const moment = (ts: number) =>
    new Intl.DateTimeFormat(activeLocaleTag(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(ts))
  const clock = (ts: number) => new Intl.DateTimeFormat(activeLocaleTag(), { hour: 'numeric', minute: '2-digit' }).format(new Date(ts))
  const report = () => `<a class="bl-link" href="${resolveLegalPath('grievance')}" target="_blank" rel="noopener">${te('billing.tx.report')}</a>`

  /** The top of the details page right after paying: what the plan now allows. */
  function thanksHtml(paid: BillingTransaction, was: RunningPlan | null): string {
    const now = runningPlan(deps.billing())
    const until = now?.until ?? paid.periodEnd ?? 0
    const holds = now?.plan ?? paid.plan
    const old: AccountTier = was?.plan ?? 'free'
    const rows = featureRows()
    const gains = [rows[0]!, rows[1]!, rows[4]!].map((row) => ({
      label: row.label,
      value: row.values[holds],
      note: row.values[old] === row.values[holds] ? t('billing.done.same') : t('billing.done.had', { v: row.values[old] }),
    }))
    const added = paid.periodStart !== undefined && paid.periodStart > paid.ts + DAY_MS
    return `<section class="hb-card">
      <div class="bl-now bp-top"><div><span class="bp-tag bp-tag--ok"><i class="fa-solid fa-check" aria-hidden="true"></i>${te('billing.done.tag')}</span>
        ${title(te('billing.done.title', { plan: planName(holds), date: day(until) }))}
        <p class="hb-mute">${added ? te('billing.done.added', { date: day(paid.periodStart!) }) : te('billing.done.now')}</p></div>
        <div class="bl-actions bp-noprint"><button type="button" class="hb-btn hb-btn--fill" data-bp="session">${te('billing.done.new')}</button>
          <button type="button" class="hb-btn" data-bp="pdf">${te('billing.done.pdf')}</button></div></div>
      <dl class="bl-stats">${gains.map((g) => `<div><dt>${esc(g.label)}</dt><dd><strong>${esc(g.value)}</strong><span class="hb-mute hb-small">${esc(g.note)}</span></dd></div>`).join('')}</dl>
    </section>`
  }

  function detailsHtml(): string {
    const paid = tx!
    const billed = deps.addresses()[0]
    const inr = paid.chargedAmountMinor ? formatInr(paid.chargedAmountMinor / 100) : ''
    const all = deps.billing().transactions
    const refundUntil = paid.ts + TRADENEU_REFUND_WINDOW_DAYS * DAY_MS
    const first = all.length > 0 && all[all.length - 1]!.id === paid.id && Date.now() < refundUntil
    const events: [number | undefined, string][] = [
      [paid.orderedAt, t('billing.ev.order')],
      [paid.startedAt, t('billing.ev.started', { method: paidWith({ method: paid.method }) })],
      [paid.ts, t('billing.ev.on')],
    ]
    const happened = events.filter((row): row is [number, string] => Boolean(row[0])).sort((a, b) => a[0] - b[0])
    return `${before ? thanksHtml(paid, before.running) : `<div class="bl-now">${title(te('billing.tx.from', { date: day(paid.ts) }))}
        <button type="button" class="hb-btn bp-noprint" data-bp="pdf">${te('billing.done.pdf')}</button></div>`}
      <div class="bl-split"><section class="hb-card" aria-labelledby="bp-tx">
        <div class="bl-card__head"><h2 class="hb-h2 hb-h2--sm" id="bp-tx">${te('billing.tx.title')}</h2><button type="button" class="hb-btn bp-noprint" data-bp="print">${te('billing.tx.print')}</button></div>
        ${factsHtml([
          { label: t('billing.tx.status'), value: t('billing.tx.paid') },
          { label: t('billing.tx.when'), value: moment(paid.ts) },
          { label: t('billing.inv.plan'), value: `${planName(paid.plan)}, ${cycleName(paid.cycle)}` },
          { label: t('billing.inv.days'), value: paid.periodStart && paid.periodEnd ? dayRange(paid.periodStart, paid.periodEnd) : '' },
          { label: t('billing.inv.with'), value: paidWith(paid) },
          { label: t('billing.tx.rate'), value: paid.fxRate ? t('billing.pay.rate', { inr: formatInr(paid.fxRate) }) : '' },
          { label: t('billing.tx.invoice'), value: invoiceNumberFor(paid), copy: true },
          { label: t('billing.tx.payId'), value: paid.gatewayPaymentId ?? '', copy: true },
          { label: t('billing.tx.orderId'), value: paid.gatewayOrderId ?? '', copy: true },
          { label: t('billing.tx.billed'), value: billed ? [billed.name, billed.company, formatBillingAddress(billed)].filter(Boolean).join(', ') : t('billing.notAdded') },
          { label: t('billing.a.taxId'), value: billed?.taxId || t('billing.notAdded') },
        ])}<p class="hb-small" role="status" data-bp-copied></p></section>
      <div class="bp-main">
        <section class="hb-card" aria-labelledby="bp-paid"><h2 class="hb-h3" id="bp-paid">${te('billing.tx.what')}</h2>${linesHtml(moneyLines(paid))}
          ${totalHtml(paid.total, inr ? `<div class="bl-lines"><div><span>${te('billing.tx.taken')}</span><b>${esc(inr)}</b></div></div>` : '')}</section>
        <section class="hb-card" aria-labelledby="bp-ev"><h2 class="hb-h3" id="bp-ev">${te('billing.ev.title')}</h2>
          <ol class="bp-events">${happened.map(([ts, text]) => `<li><span class="hb-mute">${esc(clock(ts))}</span><span>${esc(text)}</span></li>`).join('')}</ol></section>
        <section class="hb-card bp-noprint" aria-labelledby="bp-help"><h2 class="hb-h3" id="bp-help">${te('billing.tx.help')}</h2>
          <p class="hb-mute">${first ? te('billing.tx.refund', { date: day(refundUntil) }) : te('billing.tx.giveId')}</p>${report()}</section>
      </div></div>`
  }

  function problemHtml(): string {
    const row = problem!
    const kind = row.status === 'failed' ? 'failed' : row.status === 'waiting' ? 'waiting' : 'unknown'
    const failed = kind === 'failed'
    const next = failed
      ? [t('billing.bad.n1'), t('billing.bad.n2'), t('billing.open.help')]
      : [t('billing.bad.w1'), t('billing.bad.w2'), t('billing.bad.w3')]
    return `<section class="hb-card"><div>
        <span class="bp-tag${failed ? ' bp-tag--bad' : ''}"><i class="fa-solid fa-${failed ? 'circle-exclamation' : 'clock'}" aria-hidden="true"></i>${te(`billing.bad.${kind}Tag`)}</span>
        ${title(te(`billing.bad.${kind}Title`))}<p>${te(`billing.open.${kind}`)}</p></div>
        <div class="bl-actions">${
          failed
            ? `<button type="button" class="hb-btn hb-btn--fill" data-bp="again">${te('billing.retry')}</button>`
            : `<button type="button" class="hb-btn hb-btn--fill" data-bp="recheck"${asked ? ' aria-disabled="true"' : ''}>${te(asked ? 'billing.open.checking' : 'billing.open.check')}</button>`
        }<button type="button" class="hb-btn" data-bp="back">${te('billing.pay.back')}</button></div>
        <p class="hb-small" role="status">${esc(checkNote)}</p></section>
      <div class="bl-two"><section class="hb-card" aria-labelledby="bp-try"><h2 class="hb-h2 hb-h2--sm" id="bp-try">${te('billing.bad.details')}</h2>
        ${factsHtml([
          { label: t('billing.tx.status'), value: t(`billing.bad.${kind}`) },
          { label: t('billing.bad.reason'), value: row.reason },
          { label: t('billing.tx.when'), value: moment(row.createdAt) },
          { label: t('billing.inv.plan'), value: `${planName(row.plan)}, ${cycleName(row.cycle)}` },
          { label: t('billing.bad.amount'), value: `${formatMoney(row.total)}${row.amountPaise ? ` (${formatInr(row.amountPaise / 100)})` : ''}` },
          { label: t('billing.bad.tried'), value: row.method ? paidWith(row) : '' },
          { label: t('billing.tx.payId'), value: row.paymentId, copy: true },
          { label: t('billing.tx.orderId'), value: row.orderId, copy: true },
        ])}<p class="hb-small" role="status" data-bp-copied></p></section>
      <section class="hb-card" aria-labelledby="bp-next"><h2 class="hb-h2 hb-h2--sm" id="bp-next">${te(failed ? 'billing.bad.can' : 'billing.bad.now')}</h2>
        <ol class="bp-next">${next.map((text) => `<li>${esc(text)}</li>`).join('')}</ol>${report()}</section></div>`
  }

  function render(): void {
    if (!step) return
    const focused = host.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
    const mark = focused?.dataset.bp ? `[data-bp="${CSS.escape(focused.dataset.bp)}"]` : focused?.getAttribute('name') ? `[name="${focused.getAttribute('name')}"]` : focused?.matches('[data-bp-title]') ? '[data-bp-title]' : ''
    const busy = step === 'window' || step === 'confirming'
    const at = step === 'check' ? 0 : step === 'details' ? 2 : 1
    const body = step === 'check' ? checkHtml() : busy ? windowHtml() : step === 'details' ? detailsHtml() : problemHtml()
    host.innerHTML = `<div class="hb bl bp"><div class="bl-now bp-bar bp-noprint">${busy ? '<span></span>' : `<button type="button" class="bl-link" data-bp="back">${te('billing.pay.back')}</button>`}
      ${step === 'details' && !before ? '' : stepsHtml(at)}</div>${body}</div>`
    if (mark) host.querySelector<HTMLElement>(mark)?.focus({ preventScroll: true })
  }

  /* ── Actions ──────────────────────────────────────────────────────────── */

  function start(nextPlan: CheckoutPlan, nextCycle: BillingCycle): void {
    plan = nextPlan
    cycle = nextCycle
    coupon = null
    couponText = ''
    couponNote = ''
    message = ''
    fillForm()
    editing = missing().length > 0
    go('check')
  }

  function fillForm(): void {
    const saved = deps.addresses()[0]
    for (const [name] of FIELDS) form[name] = saved?.[name] ?? ''
    if (!saved) form.country = 'India'
  }

  /** False, with a message on top, when the invoice still needs something. */
  function formReady(): boolean {
    const empty = missing()
    message = empty.length ? t('billing.pay.missing', { fields: empty.join(', ') }) : ''
    editing = empty.length > 0
    if (editing) go('check')
    return !editing
  }

  function editInfo(action: 'edit' | 'save' | 'cancel'): void {
    if (action === 'save') {
      if (!formReady()) return
      void saveForm()
    } else {
      fillForm()
      message = ''
      // A saved address with gaps keeps its boxes open.
      editing = action === 'edit' || missing().length > 0
    }
    render()
    host.querySelector<HTMLElement>(editing ? '.bl-fields input' : '[data-bp="edit"]')?.focus()
  }

  /** Names of the empty fields that an invoice needs. */
  function missing(): string[] {
    const india = form.country.trim().toLowerCase() === 'india'
    return FIELDS.filter(([name, , , needed]) => needed && !form[name].trim() && (india || (name !== 'region' && name !== 'postalCode'))).map(([, key]) => t(key))
  }

  async function saveForm(): Promise<void> {
    const [saved, ...others] = deps.addresses()
    if (saved && FIELDS.every(([name]) => saved[name] === form[name].trim())) return
    const next: LocalBillingAddress = {
      ...(saved ?? { id: newAddressId(), company: '', email: '', mobile: '', line2: '' }),
      ...(Object.fromEntries(FIELDS.map(([name]) => [name, form[name].trim()])) as Record<FieldName, string>),
      address: '',
    }
    next.address = formatBillingAddress(next)
    await deps.saveAddresses([next, ...others])
  }

  function refusalText(error: PayRefusal): string {
    if (error === 'not_authenticated') return t('billing.e.session')
    if (error === 'network_error') return t('billing.e.network')
    if (error === 'price_changed') return t('billing.e.price')
    if (error === 'gateway_unavailable') return t('billing.noPay')
    if (error === 'premium_still_active') return t('billing.locked', { date: day(runningPlan(deps.billing())?.until ?? Date.now()) })
    return t('billing.e.start')
  }

  async function pay(payAgain = false): Promise<void> {
    if (step !== 'check') return
    if (!formReady()) return
    before = { running: runningPlan(deps.billing()) }
    go('window')
    void saveForm()
    const result = await payWithRazorpay(order(), { payAgain, onConfirming: () => active && go('confirming') })
    if (!active) return
    if (result.status === 'paid') {
      await deps.refresh()
      if (!active) return
      const list = deps.billing().transactions
      tx = result.transaction ?? list[0] ?? null
      if (tx) go('details')
      else close()
    } else if (result.status === 'cancelled') {
      message = t('billing.pay.cancelled')
      go('check')
    } else if (result.status === 'open') {
      problem = result.payment
      checkNote = ''
      go('problem')
      void deps.refresh()
    } else if (result.error === 'earlier_payment_arrived') {
      await deps.refresh()
      if (active) close(t('billing.e.earlier'))
    } else if (result.error === 'payment_waiting') {
      go('check')
      const again = await confirmDialog({
        title: t('billing.dup.title'),
        message: t('billing.dup.text'),
        confirmLabel: t('billing.dup.again'),
        cancelLabel: t('billing.dup.wait'),
      })
      if (!active || step !== 'check') return
      if (again) void pay(true)
      else host.querySelector<HTMLElement>('[data-bp="pay"]')?.focus()
    } else {
      message = refusalText(result.error)
      if (result.error === 'price_changed' || result.error === 'premium_still_active') await deps.refresh()
      if (active) go('check')
    }
  }

  /** Asks Razorpay again about the payment on screen. */
  async function recheck(byHand: boolean): Promise<void> {
    if (step !== 'problem' || !problem || problem.status === 'failed') return
    if (byHand) {
      asked = true
      render()
    }
    // A check already running answers the button too.
    if (checking) return
    checking = true
    const { orderId } = problem
    const found = (await checkOpenPayments(orderId))?.[0]
    checking = false
    const answer = asked
    asked = false
    if (!active || step !== 'problem' || problem?.orderId !== orderId) return
    if (found?.status === 'paid') {
      before ??= { running: runningPlan(deps.billing()) }
      await deps.refresh()
      if (!active) return
      tx = found.transaction ?? deps.billing().transactions.find((row) => row.gatewayOrderId === orderId) ?? null
      if (tx) go('details')
      else close()
      return
    }
    const changed = found && found.status !== 'unknown' && found.status !== problem.status
    if (found && found.status !== 'unknown') problem = found
    if (changed) {
      checkNote = ''
      go('problem')
    } else if (answer) {
      checkNote = found && found.status !== 'unknown' ? t('billing.open.checked', { time: clock(Date.now()) }) : t('billing.open.unknown')
      render()
    }
  }

  const onInput = (event: Event) => {
    const field = event.target as HTMLInputElement
    if (field.name === 'coupon') couponText = field.value
    else if (field.name in form) form[field.name as FieldName] = field.value
  }

  function applyCoupon(): void {
    coupon = resolveCoupon(couponText)
    couponNote = coupon ? t('billing.pay.couponOk', { pct: coupon.pct }) : t('billing.pay.couponBad')
    render()
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && (event.target as HTMLInputElement).name === 'coupon') applyCoupon()
  }

  const onClick = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-bp]')
    if (!button) return
    const [action, value = ''] = (button.dataset.bp ?? '').split(/:(.*)/s)
    if (action === 'back') close()
    else if (action === 'coupon') applyCoupon()
    else if (action === 'pay') void pay()
    else if (action === 'edit' || action === 'save' || action === 'cancel') editInfo(action)
    else if (action === 'again') start(problem!.plan, problem!.cycle)
    else if (action === 'recheck') void recheck(true)
    else if (action === 'session') deps.onNewSession()
    else if (action === 'print') window.print()
    else if (action === 'pdf' && tx) downloadInvoice(tx, deps.addresses()[0] ?? null)
    else if (action === 'copy') {
      const note = host.querySelector<HTMLElement>('[data-bp-copied]')
      const say = (text: string) => note && (note.textContent = text)
      void (navigator.clipboard?.writeText(value) ?? Promise.reject()).then(
        () => say(t('billing.tx.copied', { value })),
        () => say(value),
      )
    }
  }

  host.addEventListener('click', onClick)
  host.addEventListener('input', onInput)
  host.addEventListener('keydown', onKey)
  const timer = window.setInterval(() => {
    if (!document.hidden) void recheck(false)
  }, RECHECK_MS)

  return {
    isOpen: () => step !== null,
    start,
    showTransaction: (row) => {
      tx = row
      before = null
      go('details')
    },
    showProblem: (payment) => {
      problem = payment
      before = null
      checkNote = ''
      go('problem')
    },
    render,
    dispose: () => {
      active = false
      window.clearInterval(timer)
      host.removeEventListener('click', onClick)
      host.removeEventListener('input', onInput)
      host.removeEventListener('keydown', onKey)
    },
  }
}
