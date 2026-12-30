/** Small pieces used by both the Billing page and the payment pages. */
import type { BillingSubscription, BillingTransaction, MyBilling } from '../billing/billingApi'
import { entitledPlanFromSubscription } from '../billing/billingApi'
import { formatBillingAddress, type LocalBillingAddress } from '../billing/localBillingAddress'
import { invoiceNumberFor, renderInvoicePdf } from '../../server/billing/invoicePdf.mjs'
import { activeLocaleTag, t, te } from '../i18n'
import { isBillingCycle, PLAN_NAMES, type AccountTier, type BillingCycle } from './planCatalog'
import { baseCheckoutAmount, formatMoney, type CheckoutOrder, type CheckoutPlan } from './subscriptionCheckout'

export const DAY_MS = 86_400_000
export const CYCLE_MONTHS: Record<BillingCycle, number> = { monthly: 1, quarterly: 3, yearly: 12 }
export const CYCLE_DAYS: Record<BillingCycle, number> = { monthly: 30, quarterly: 90, yearly: 365 }

export const CYCLE_KEYS = {
  monthly: 'billing.cycle.monthly',
  quarterly: 'billing.cycle.quarterly',
  yearly: 'billing.cycle.yearly',
} as const

export function esc(value: unknown): string {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  )
}

const dateFormat = () => new Intl.DateTimeFormat(activeLocaleTag(), { day: 'numeric', month: 'short', year: 'numeric' })

export function day(ts: number): string {
  return dateFormat().format(new Date(ts))
}

export function dayRange(from: number, to: number): string {
  return dateFormat().formatRange(new Date(from), new Date(to))
}

/** "14 days", "6 months" in the page language. */
export function amountOf(n: number, unit: 'day' | 'month'): string {
  return new Intl.NumberFormat(activeLocaleTag(), { style: 'unit', unit, unitDisplay: 'long' }).format(n)
}

export function planName(plan: AccountTier): string {
  return t(plan === 'pro' ? 'billing.plan.premium' : plan === 'intermediate' ? 'billing.plan.ultra' : 'billing.plan.basic')
}

export function cycleName(cycle: string): string {
  return isBillingCycle(cycle) ? t(CYCLE_KEYS[cycle]) : cycle
}

export function methodName(method: string | undefined): string {
  if (method === 'paypal') return 'PayPal'
  if (method === 'upi') return 'UPI'
  if (method === 'netbanking') return t('billing.method.netbanking')
  if (method === 'debit') return t('billing.method.debit')
  return t('billing.method.card')
}

export function paidWith(row: { method?: string; methodDetail?: string }): string {
  return [methodName(row.method), row.methodDetail].filter(Boolean).join(', ')
}

export type RunningPlan = { plan: CheckoutPlan; cycle: BillingCycle; until: number }

/** The plan running now and the end of its paid time, or null on Basic. */
export function runningPlan(billing: { subscription: BillingSubscription | null }): RunningPlan | null {
  const sub = billing.subscription
  const plan = entitledPlanFromSubscription(sub)
  if (!sub || plan === 'free') return null
  const until = sub.status === 'paused' && sub.accessUntil ? sub.accessUntil : sub.currentPeriodEnd
  return { plan, cycle: isBillingCycle(sub.cycle) ? sub.cycle : 'monthly', until }
}

/** What an order buys: the days it adds, from when, and until when. */
export function orderSpan(order: CheckoutOrder & { creditLeft: number }, billing: MyBilling, now = Date.now()) {
  const running = runningPlan(billing)
  const added = running !== null && running.plan === order.plan
  const extraDays = Math.floor((order.creditLeft / order.baseAmount) * CYCLE_DAYS[order.cycle])
  const from = added ? running.until : now
  return { added, extraDays, from, to: from + (CYCLE_DAYS[order.cycle] + extraDays) * DAY_MS }
}

export type MoneyLine = [label: string, value: string]

/** Price, everything taken off, and GST. The total is shown on its own. */
export function moneyLines(o: {
  plan: CheckoutPlan
  cycle: BillingCycle
  baseAmount: number
  amount: number
  taxAmount: number
  creditUsed?: number
  couponCode?: string | null
}): MoneyLine[] {
  const credit = o.creditUsed ?? 0
  const coupon = o.baseAmount - credit - o.amount
  const lines: MoneyLine[] = [[`${planName(o.plan)}, ${cycleName(o.cycle)}`, formatMoney(o.baseAmount)]]
  if (coupon > 0.004) lines.push([`${t('billing.pay.coupon')} ${o.couponCode ?? ''}`.trim(), `−${formatMoney(coupon)}`])
  if (credit > 0) lines.push([t('billing.order.credit'), `−${formatMoney(credit)}`])
  lines.push(['GST 18%', formatMoney(o.taxAmount)])
  return lines
}

export function linesHtml(lines: MoneyLine[]): string {
  return `<dl class="bl-lines">${lines.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`
}

/** What paying for longer saves against paying each month. */
export function cycleSaving(plan: CheckoutPlan, cycle: BillingCycle): number {
  return baseCheckoutAmount(plan, 'monthly') * CYCLE_MONTHS[cycle] - baseCheckoutAmount(plan, cycle)
}

export function saveFile(data: BlobPart, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** The PDF itself is always in English, so its labels do not follow the page language. */
export function downloadInvoice(tx: BillingTransaction, billed: LocalBillingAddress | null): void {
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
  saveFile(bytes as BlobPart, 'application/pdf', `${invoiceNumberFor(tx)}.pdf`)
}

/** Every payment as a spreadsheet file. Column names stay in English, like the invoices. */
export function downloadPayments(rows: BillingTransaction[]): void {
  const cell = (value: unknown) => {
    const text = String(value ?? '')
    // A leading = + - @ would run as a formula in a spreadsheet.
    return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
  }
  const iso = (ts?: number) => (ts ? new Date(ts).toISOString().slice(0, 10) : '')
  const lines = [
    ['Paid on', 'Invoice number', 'Plan', 'Period', 'From', 'To', 'Paid with', 'Price USD', 'GST USD', 'Total USD', 'Charged INR', 'USD to INR', 'Payment ID', 'Order ID'],
    ...rows.map((tx) => [
      iso(tx.ts), invoiceNumberFor(tx), PLAN_NAMES[tx.plan], tx.cycle, iso(tx.periodStart), iso(tx.periodEnd), tx.method,
      tx.amount.toFixed(2), tx.taxAmount.toFixed(2), tx.total.toFixed(2),
      tx.chargedAmountMinor ? (tx.chargedAmountMinor / 100).toFixed(2) : '', tx.fxRate || '', tx.gatewayPaymentId ?? '', tx.gatewayOrderId ?? '',
    ]),
  ]
  saveFile(`\ufeff${lines.map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`, 'text/csv', 'tradeneu-payments.csv')
}

/** Details of one feature for each plan, in the page language. */
export function featureRows(): { label: string; values: Record<AccountTier, string> }[] {
  const none = t('billing.v.noLimit')
  const yes = t('billing.v.yes')
  const no = t('billing.v.no')
  const row = (label: string, free: string, intermediate: string, pro: string) => ({ label, values: { free, intermediate, pro } })
  return [
    row(t('billing.r.sessions'), '2', '10', none),
    row(t('billing.r.trades'), '50', '200', none),
    row(t('billing.r.length'), amountOf(1, 'month'), amountOf(6, 'month'), none),
    row(t('billing.r.indicators'), '1', '3', none),
    row(t('billing.r.strategies'), '0', '3', none),
    row(t('billing.r.prop'), no, yes, yes),
    row(t('billing.r.monte'), no, yes, yes),
    row(t('billing.r.ai'), no, t('billing.v.messages', { n: 150 }), t('billing.v.messages', { n: 400 })),
    row(t('billing.r.seconds'), no, no, yes),
    row(t('billing.r.futures'), no, no, yes),
  ]
}

export function totalHtml(total: number, inr: string): string {
  return `<div class="bl-sum" aria-live="polite" aria-atomic="true"><span>${te('billing.order.total')}</span><strong>${formatMoney(total)}</strong></div>${inr}`
}
