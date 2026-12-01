import './billingPage.css'
import type { AuthUser } from '../auth/authSession'
import { resolveLegalPath } from '../appPaths'
import {
  completePlanPayment,
  fetchGatewayInfo,
  fetchMyBilling,
  formatInr,
  payWithRazorpay,
  recordCheckoutComplete,
  syncAccountTierFromServer,
  usdToInr,
  type BillingSubscription,
  type GatewayInfo,
  type BillingTransaction,
  type MyBilling,
  type PaymentInstrument,
} from '../billing/billingApi'
import { invoiceNumberFor, renderInvoicePdf } from '../../server/billing/invoicePdf.mjs'
import type { AccountTier } from './mountSubscriptionPage'
import { BILLING_CYCLES, CYCLE_LABELS, PLAN_HIGHLIGHTS, type BillingCycle } from './planCatalog'
import {
  baseCheckoutAmount,
  calcTax,
  COUNTRIES,
  createCheckoutOverlay,
  formatMoney,
  INDIA_STATES,
  type CheckoutOrder,
  type CheckoutPaymentMethod,
  type CheckoutPlan,
} from './subscriptionCheckout'
import {
  formatBillingAddress,
  readLocalBillingAddresses,
  writeLocalBillingAddresses,
  type LocalBillingAddress,
} from '../billing/localBillingAddress'
import { onLocaleChange, t as translate, te } from '../i18n'

type BillingAddress = LocalBillingAddress

type CardKind = 'credit' | 'debit'

type SavedCard = {
  id: string
  brand: 'visa' | 'mastercard' | 'amex' | 'other'
  last4: string
  expiry: string
  nickname: string
  kind?: CardKind
}

type PayMode = 'credit' | 'debit' | 'netbanking' | 'upi' | 'autopay'
type AutopayFrom = 'credit' | 'debit' | 'upi' | 'netbanking'

type PayPrefs = {
  mode: PayMode
  upiId: string
  bank: string
  accountHint: string
  autopay: boolean
  autopayFrom: AutopayFrom
}

export type MountBillingPageOptions = {
  readTier: () => AccountTier
  getAuthUser: () => AuthUser | null
  onOpenSubscription: () => void
  /** Called after the server accepts a payment so the rest of the desk picks up the plan. */
  onPaid?: (tier: 'intermediate' | 'pro') => void
}

const CARDS_KEY = 'suplexity-billing-cards-v1'
const PAY_KEY = 'suplexity-billing-pay-v1'

const PAY_MODES: PayMode[] = ['credit', 'debit', 'netbanking', 'upi', 'autopay']
const AUTOPAY_FROMS: AutopayFrom[] = ['credit', 'debit', 'upi', 'netbanking']

type BankOption = { id: string; name: string; mark: string; color: string; featured?: boolean }

const BANKS: BankOption[] = [
  { id: 'sbi', name: 'State Bank of India', mark: 'SBI', color: '#22409a', featured: true },
  { id: 'hdfc', name: 'HDFC Bank', mark: 'HDFC', color: '#004c8f', featured: true },
  { id: 'icici', name: 'ICICI Bank', mark: 'ICICI', color: '#b85c00', featured: true },
  { id: 'axis', name: 'Axis Bank', mark: 'AXIS', color: '#97144d', featured: true },
  { id: 'kotak', name: 'Kotak Mahindra Bank', mark: 'KMB', color: '#ed1c24' },
  { id: 'yes', name: 'Yes Bank', mark: 'YES', color: '#0054a6' },
  { id: 'pnb', name: 'Punjab National Bank', mark: 'PNB', color: '#a20a3a' },
  { id: 'bob', name: 'Bank of Baroda', mark: 'BOB', color: '#f15a22' },
  { id: 'other', name: 'Other bank', mark: 'BANK', color: '#475467' },
]

function bankById(id: string): BankOption | undefined {
  return BANKS.find((bank) => bank.id === id)
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function money(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0)
}

function date(value: number | null | undefined, long = false): string {
  if (!value || !Number.isFinite(value)) return '—'
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    ...(long ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(new Date(value))
}

function planName(tier: AccountTier): string {
  if (tier === 'pro') return translate('billing.plan.premium')
  if (tier === 'intermediate') return translate('billing.plan.ultra')
  return translate('billing.plan.basic')
}

function readAddresses(email: string): BillingAddress[] {
  return readLocalBillingAddresses(email)
}

function writeAddresses(email: string, addresses: BillingAddress[]): void {
  writeLocalBillingAddresses(email, addresses)
}

function newAddressId(): string {
  return `addr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function readCards(email: string): SavedCard[] {
  try {
    const all = JSON.parse(localStorage.getItem(CARDS_KEY) ?? '{}') as Record<string, SavedCard[]>
    return Array.isArray(all[email.toLowerCase()]) ? all[email.toLowerCase()]! : []
  } catch {
    return []
  }
}

function writeCards(email: string, cards: SavedCard[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(CARDS_KEY) ?? '{}') as Record<string, SavedCard[]>
    all[email.toLowerCase()] = cards
    localStorage.setItem(CARDS_KEY, JSON.stringify(all))
  } catch {
    /* Storage is optional. */
  }
}

function newCardId(): string {
  return `card_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function defaultPay(): PayPrefs {
  return { mode: 'credit', upiId: '', bank: '', accountHint: '', autopay: false, autopayFrom: 'credit' }
}

function readPay(email: string): PayPrefs {
  try {
    const all = JSON.parse(localStorage.getItem(PAY_KEY) ?? '{}') as Record<string, Partial<PayPrefs>>
    const raw = all[email.toLowerCase()]
    const base = defaultPay()
    if (!raw || typeof raw !== 'object') return base
    const mode = PAY_MODES.includes(raw.mode as PayMode) ? (raw.mode as PayMode) : base.mode
    const autopayFrom = AUTOPAY_FROMS.includes(raw.autopayFrom as AutopayFrom)
      ? (raw.autopayFrom as AutopayFrom)
      : base.autopayFrom
    return {
      mode,
      upiId: String(raw.upiId ?? '').trim().slice(0, 80),
      bank: String(raw.bank ?? '').slice(0, 40),
      accountHint: String(raw.accountHint ?? '').trim().slice(0, 40),
      autopay: Boolean(raw.autopay),
      autopayFrom,
    }
  } catch {
    return defaultPay()
  }
}

function writePay(email: string, prefs: PayPrefs): void {
  try {
    const all = JSON.parse(localStorage.getItem(PAY_KEY) ?? '{}') as Record<string, PayPrefs>
    all[email.toLowerCase()] = prefs
    localStorage.setItem(PAY_KEY, JSON.stringify(all))
  } catch {
    /* Storage is optional. */
  }
}

function cardsOf(cards: SavedCard[], kind: CardKind): SavedCard[] {
  return cards.filter((card) => (card.kind ?? 'credit') === kind)
}

function modeReady(mode: PayMode, prefs: PayPrefs, cards: SavedCard[]): boolean {
  if (mode === 'credit') return cardsOf(cards, 'credit').length > 0
  if (mode === 'debit') return cardsOf(cards, 'debit').length > 0
  if (mode === 'netbanking') return Boolean(prefs.bank)
  if (mode === 'upi') return Boolean(prefs.upiId)
  return prefs.autopay
}

function payGlyph(body: string): string {
  return `<svg class="sx-billing-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

const CARD_GLYPH = payGlyph('<rect x="3" y="6" width="18" height="12" rx="2.2"/><path d="M3 10.2h18"/><rect x="6.1" y="13.1" width="3.3" height="2.3" rx="0.45"/>')

function cardBrandIcon(brand: SavedCard['brand']): string {
  if (brand === 'visa') return 'fa-brands fa-cc-visa'
  if (brand === 'mastercard') return 'fa-brands fa-cc-mastercard'
  if (brand === 'amex') return 'fa-brands fa-cc-amex'
  return ''
}

function cardRows(cards: SavedCard[]): string {
  if (!cards.length) {
    return `<div class="sx-billing__empty sx-billing__empty--compact">
      <span class="sx-billing__empty-icon">${CARD_GLYPH}</span>
      <div><strong>${te('billing.noSavedCards')}</strong><p>${te('billing.noSavedCardsSub')}</p></div>
    </div>`
  }
  return cards
    .map((c) => {
      const brand = cardBrandIcon(c.brand)
      return `<article class="sx-billing-savedcard">
        <span class="sx-billing-savedcard__icon">${brand ? `<i class="${brand}" aria-hidden="true"></i>` : CARD_GLYPH}</span>
        <div class="sx-billing-savedcard__copy">
          <strong>${'\u2022\u2022\u2022\u2022 '.repeat(3)}${escapeHtml(c.last4)}</strong>
          <span>${escapeHtml(c.nickname || 'Card')}${c.expiry ? ` \u00b7 Exp ${escapeHtml(c.expiry)}` : ''}</span>
        </div>
        <button type="button" class="sx-billing-savedcard__edit" data-billing-action="delete-card" data-card-id="${escapeHtml(c.id)}" aria-label="Remove card">
          <i class="fa-solid fa-trash" aria-hidden="true"></i>
        </button>
      </article>`
    })
    .join('')
}

function brandFromNumber(digits: string): SavedCard['brand'] {
  if (/^4/.test(digits)) return 'visa'
  if (/^3[47]/.test(digits)) return 'amex'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'mastercard'
  return 'other'
}

function luhnOk(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false
  let sum = 0
  let alt = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

function methodLabel(method: string | undefined): string {
  if (method === 'paypal') return 'PayPal'
  if (method === 'upi') return 'UPI'
  if (method === 'netbanking') return translate('billing.mode.netbanking')
  if (method === 'debit') return translate('billing.mode.debit')
  return translate('billing.mode.credit')
}

type ChargeTarget = {
  plan: CheckoutPlan
  cycle: BillingCycle
  locked: boolean
}

function isCheckoutPlan(value: string): value is CheckoutPlan {
  return value === 'intermediate' || value === 'pro'
}

function chargeTargetOf(sub: BillingSubscription | null, pickedPlan: CheckoutPlan, pickedCycle: BillingCycle): ChargeTarget {
  if (sub && isCheckoutPlan(sub.plan) && (sub.status === 'active' || sub.status === 'paused')) {
    const cycle: BillingCycle = sub.cycle === 'quarterly' || sub.cycle === 'yearly' ? sub.cycle : 'monthly'
    return { plan: sub.plan, cycle, locked: true }
  }
  return { plan: pickedPlan, cycle: pickedCycle, locked: false }
}

function orderFor(plan: CheckoutPlan, cycle: BillingCycle): CheckoutOrder {
  const baseAmount = baseCheckoutAmount(plan, cycle)
  const taxAmount = calcTax(baseAmount)
  return {
    plan,
    cycle,
    amount: baseAmount,
    baseAmount,
    taxAmount,
    taxRate: 0.18,
    total: Math.round((baseAmount + taxAmount) * 100) / 100,
    couponCode: null,
    discountPct: 0,
  }
}

function periodCovered(sub: BillingSubscription | null): boolean {
  if (!sub) return false
  const now = Date.now()
  if (sub.status === 'active' && now < sub.currentPeriodEnd) return true
  return sub.status === 'paused' && typeof sub.accessUntil === 'number' && now < sub.accessUntil
}

function coveredLead(sub: BillingSubscription): string {
  const until = date(sub.status === 'paused' && sub.accessUntil ? sub.accessUntil : sub.currentPeriodEnd)
  if (sub.cancelAtPeriodEnd) return `Renewal is off. You keep this plan until ${until}. Nothing is due today.`
  if (sub.status === 'paused') return `Billing is paused. You keep this plan until ${until}. Nothing is due today.`
  return `You're paid through ${until}. Nothing is due today.`
}

type PickOption = { value: string; label: string }

/**
 * In-app dropdown. A hidden <select> stays behind it as the source of truth, so form
 * submission and the existing change handlers keep working. `label` values are HTML-safe.
 */
function billingPickHtml(name: string, labelKey: Parameters<typeof te>[0], options: PickOption[], selected: string, attrs = '', cls = ''): string {
  const current = options.find((option) => option.value === selected) ?? options[0]
  const native = options
    .map((option) => `<option value="${option.value}"${option.value === current?.value ? ' selected' : ''}>${option.label}</option>`)
    .join('')
  const items = options
    .map(
      (option) =>
        `<button type="button" role="option" class="sx-billing-pick__opt${option.value === current?.value ? ' is-selected' : ''}" aria-selected="${option.value === current?.value ? 'true' : 'false'}" data-billing-action="pick-option" data-pick-value="${option.value}">${option.label}</button>`,
    )
    .join('')
  return `<div class="sx-billing-pick${cls ? ` ${cls}` : ''}" data-billing-pick>
    <span class="sx-billing-pick__label" data-i18n="${labelKey}">${te(labelKey)}</span>
    <select class="sx-billing-pick__native" name="${name}" ${attrs} tabindex="-1" aria-hidden="true">${native}</select>
    <button type="button" class="sx-billing-pick__btn" data-billing-action="pick-toggle" aria-haspopup="listbox" aria-expanded="false">
      <span class="sx-billing-pick__value" data-billing-pick-value>${current?.label ?? ''}</span>
      <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
    </button>
    <div class="sx-billing-pick__list" role="listbox" data-billing-pick-list hidden>${items}</div>
  </div>`
}

function dueHtml(target: ChargeTarget, _notice: string, settledNote = '', owed = false): string {
  if (settledNote) {
    return `<p class="sx-billing-pay__note">${escapeHtml(settledNote)}</p>`
  }
  const order = orderFor(target.plan, target.cycle)
  const planOptions: PickOption[] = (['intermediate', 'pro'] as const).map((plan) => ({
    value: plan,
    label: te(plan === 'pro' ? 'billing.plan.premium' : 'billing.plan.ultra'),
  }))
  const cycleOptions: PickOption[] = BILLING_CYCLES.map((cycle) => ({ value: cycle, label: escapeHtml(CYCLE_LABELS[cycle]) }))
  const chooser = target.locked
    ? `<p class="sx-billing-pay__due-plan">${te(target.plan === 'pro' ? 'billing.plan.premium' : 'billing.plan.ultra')} · ${escapeHtml(CYCLE_LABELS[target.cycle])}</p>
       <input type="hidden" name="plan" value="${target.plan}" />
       <input type="hidden" name="cycle" value="${target.cycle}" />`
    : `${billingPickHtml('plan', 'billing.pay.plan', planOptions, target.plan, 'data-billing-charge-plan')}
       ${billingPickHtml('cycle', 'billing.pay.cycle', cycleOptions, target.cycle, 'data-billing-charge-cycle')}`
  const totalLabel = owed ? 'billing.pay.due' : 'billing.pay.orderTotal'
  return `<div class="sx-billing-pay__due${target.locked ? ' sx-billing-pay__due--locked' : ''}">
    ${chooser}
    <div class="sx-billing-pay__breakdown" aria-label="${te('billing.pay.orderTotal')}">
      <p><span data-i18n="billing.pay.subtotal">${te('billing.pay.subtotal')}</span><strong data-billing-due-sub>${formatMoney(order.baseAmount)}</strong></p>
      <p><span data-i18n="billing.pay.gst">${te('billing.pay.gst')}</span><strong data-billing-due-tax>${formatMoney(order.taxAmount)}</strong></p>
      <p class="is-total"><span data-i18n="${totalLabel}">${te(totalLabel)}</span><strong data-billing-due-total>${formatMoney(order.total)}</strong></p>
    </div>
  </div>`
}

function readCardFields(form: HTMLFormElement): SavedCard | null {
  const data = new FormData(form)
  const digits = String(data.get('number') ?? '').replace(/\D/g, '')
  const expiry = String(data.get('expiry') ?? '').trim()
  const cvv = String(data.get('cvv') ?? '').replace(/\D/g, '')
  const holder = String(data.get('holder') ?? '').trim().slice(0, 40)
  const numberInput = form.querySelector<HTMLInputElement>('input[name="number"]')
  if (!luhnOk(digits)) {
    numberInput?.setCustomValidity('Enter a valid card number')
    numberInput?.reportValidity()
    return null
  }
  numberInput?.setCustomValidity('')
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry) || !/^\d{3,4}$/.test(cvv) || holder.length < 2) {
    form.reportValidity()
    return null
  }
  const kind: CardKind = String(data.get('kind')) === 'debit' ? 'debit' : 'credit'
  return {
    id: newCardId(),
    brand: brandFromNumber(digits),
    last4: digits.slice(-4),
    expiry,
    nickname: holder,
    kind,
  }
}

function payButtonHtml(
  target: ChargeTarget,
  notice: string,
  hintKey: 'billing.pay.cardFoot' | 'billing.pay.bankFoot' | 'billing.pay.upiFoot' | 'billing.pay.autopayFoot' | 'billing.pay.hostedFoot',
  saveCard = false,
  settled = false,
): string {
  const order = orderFor(target.plan, target.cycle)
  const aside = saveCard
    ? `<label class="sx-billing-pay__save"><input type="checkbox" data-billing-action="save-card" /><span>${te('billing.pay.saveCard')}</span></label>`
    : `<p class="sx-billing-pay__hint" data-i18n="${hintKey}">${te(hintKey)}</p>`
  const saveLabel =
    hintKey === 'billing.pay.bankFoot'
      ? te('billing.pay.saveBank')
      : hintKey === 'billing.pay.upiFoot'
        ? te('billing.pay.saveUpi')
        : hintKey === 'billing.pay.autopayFoot'
          ? te('billing.pay.saveAutopay')
          : hintKey === 'billing.pay.hostedFoot'
            ? te('billing.pay.saveCard')
            : te('billing.pay.saveCard')
  const submit = settled
    ? `<button type="submit" class="sx-billing__btn sx-billing__btn--dark" data-billing-save-method><span>${saveLabel}</span></button>`
    : `<button type="submit" class="sx-billing__btn sx-billing__btn--dark" data-billing-pay-submit>
        <span data-billing-pay-label>${te('billing.pay.payNow', { amount: formatMoney(order.baseAmount) })}</span>
      </button>
      <p class="sx-billing-pay__gst" data-i18n="billing.pay.gstApplies">${te('billing.pay.gstApplies')}</p>`
  return `<div class="sx-billing-pay__foot">
    ${aside}
    <div class="sx-billing-pay__submit">
      ${submit}
    </div>
  </div>
  <p class="sx-billing-pay__error" data-billing-pay-error role="alert"></p>
  ${notice ? `<p class="sx-billing-pay__ok">${escapeHtml(notice)}</p>` : ''}`
}

function payModeIcon(mode: PayMode): string {
  if (mode === 'debit') {
    return payGlyph('<rect x="3" y="6" width="18" height="12" rx="2.2"/><path d="M3 10.2h18"/><path d="M7 14.4h4.2"/><path d="m9.6 12.7 1.8 1.7-1.8 1.7"/>')
  }
  if (mode === 'netbanking') {
    return payGlyph('<path d="M4 10.2 12 4.8l8 5.4"/><path d="M6.2 10.2V17M10 10.2V17M14 10.2V17M17.8 10.2V17"/><path d="M4 17.2h16"/>')
  }
  if (mode === 'upi') {
    return payGlyph('<rect x="7" y="3.2" width="10" height="17.6" rx="2"/><path d="M11 17.6h2"/><path d="M12 7.2v5.2"/><path d="m9.8 10.2 2.2 2.2 2.2-2.2"/>')
  }
  if (mode === 'autopay') {
    return `<svg class="sx-billing-ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.93 7.98 3.97 6.16 5.75 4.33 6.51 3.77 7.78 3.06 8.89 2.6 10 2.3 11.47 2.1 12.38 2.1 13.44 2.2 15.06 2.6 16.68 3.31 17.79 4.02 18.6 4.68 19.43 5.55 19.54 5.35 19.69 3.97 19.98 3.57 20.36 3.41 20.74 3.46 21.13 3.74 21.3 4.17 20.79 8.17 20.51 8.56 20.23 8.68 19.5 8.63 15.92 7.77 15.63 7.49 15.52 7.2 15.57 6.73 15.87 6.38 16.55 6.27 18 6.62 18.12 6.52 16.89 5.38 15.47 4.52 14.3 4.06 12.23 3.71 10.71 3.81 9.8 4.01 8.48 4.52 7.57 5.02 5.94 6.35 5.08 7.42 4.5 8.43 2.92 7.98Z"/><path d="M2.75 19.81 2.91 20.29 3.1 20.49 3.68 20.64 4.07 20.48 4.36 20.08 4.51 18.7 4.62 18.5 5.45 19.37 6.26 20.03 7.37 20.74 8.99 21.45 10.61 21.85 11.67 21.95 12.58 21.95 14.05 21.75 15.16 21.45 16.27 20.99 17.53 20.28 18.3 19.72 20.08 17.89 21.13 16.07 19.55 15.62 18.97 16.63 18.11 17.7 17.19 18.52 16.23 19.18 14.25 20.04 13.34 20.24 11.87 20.34 10.56 20.19 8.58 19.53 7.16 18.67 5.93 17.53 6.1 17.43 7.5 17.78 8.19 17.67 8.48 17.33 8.53 16.9 8.42 16.57 8.13 16.28 4.55 15.42 3.82 15.37 3.54 15.49 3.26 15.88 2.75 19.81Z"/></svg>`
  }
  return CARD_GLYPH
}

function payModeKey(mode: PayMode): 'billing.mode.credit' | 'billing.mode.debit' | 'billing.mode.netbanking' | 'billing.mode.upi' | 'billing.mode.autopay' {
  if (mode === 'debit') return 'billing.mode.debit'
  if (mode === 'netbanking') return 'billing.mode.netbanking'
  if (mode === 'upi') return 'billing.mode.upi'
  if (mode === 'autopay') return 'billing.mode.autopay'
  return 'billing.mode.credit'
}

function cardPaneHtml(kind: CardKind, cards: SavedCard[], target: ChargeTarget, notice: string, settledNote = ''): string {
  const list = cardsOf(cards, kind)
  const settled = settledNote ? ' data-billing-save-only' : ''
  return `<form class="sx-billing-pay__form sx-billing-pay__cardform" data-billing-inline-card-form${settled}>
    <input type="hidden" name="kind" value="${kind}" />
    ${dueHtml(target, notice, settledNote)}
    <div class="sx-billing-pay__cardgrid">
      <label class="sx-billing-pay__cardgrid-number"><span data-i18n="billing.pay.cardNumber">${te('billing.pay.cardNumber')}</span>
        <input name="number" required inputmode="numeric" autocomplete="cc-number" maxlength="23" placeholder="1234 5678 9012 3456" />
      </label>
      <label class="sx-billing-pay__cardgrid-name"><span data-i18n="billing.pay.nameOnCard">${te('billing.pay.nameOnCard')}</span>
        <input name="holder" required autocomplete="cc-name" maxlength="40" minlength="2" placeholder="Name on card" />
      </label>
      <label><span data-i18n="billing.pay.expiry">${te('billing.pay.expiry')}</span>
        <input name="expiry" required inputmode="numeric" autocomplete="cc-exp" maxlength="5" placeholder="MM/YY" pattern="(0[1-9]|1[0-2])/\\d{2}" />
      </label>
      <label><span data-i18n="billing.pay.cvv">${te('billing.pay.cvv')}</span>
        <input name="cvv" required inputmode="numeric" autocomplete="cc-csc" maxlength="4" placeholder="123" pattern="\\d{3,4}" />
      </label>
    </div>
    ${payButtonHtml(target, notice, 'billing.pay.cardFoot', true, !!settledNote)}
  </form>
  <div class="sx-billing-cards">${cardRows(list)}</div>`
}

function bankChipHtml(bank: BankOption | undefined): string {
  if (!bank) return `<span class="sx-billing-bankpick__placeholder">${te('billing.pay.chooseBank')}</span>`
  return `<span class="sx-billing-bank__mark" style="background:${bank.color}">${escapeHtml(bank.mark)}</span>
    <span class="sx-billing-bank__name">${escapeHtml(bank.name)}</span>`
}

function bankPaneHtml(prefs: PayPrefs, target: ChargeTarget, notice: string, settledNote = ''): string {
  const picked = bankById(prefs.bank)
  const options = BANKS.map(
    (bank) => `<button type="button" role="option" class="sx-billing-bankpick__opt${bank.id === picked?.id ? ' is-selected' : ''}" aria-selected="${bank.id === picked?.id ? 'true' : 'false'}" data-billing-action="bank-pick" data-bank-id="${escapeHtml(bank.id)}">${bankChipHtml(bank)}</button>`,
  ).join('')
  return `<form class="sx-billing-pay__form" data-billing-bank-form${settledNote ? ' data-billing-save-only' : ''}>
    ${dueHtml(target, notice, settledNote)}
    <div class="sx-billing-pay__split">
      <div class="sx-billing-bankpick" data-billing-bankpick>
        <span class="sx-billing-bankpick__label" data-i18n="billing.pay.bank">${te('billing.pay.bank')}</span>
        <input type="hidden" name="bank" value="${escapeHtml(picked?.id ?? '')}" />
        <button type="button" class="sx-billing-bankpick__btn" data-billing-action="bank-toggle" aria-haspopup="listbox" aria-expanded="false">
          <span class="sx-billing-bankpick__value" data-billing-bank-value>${bankChipHtml(picked)}</span>
          <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
        </button>
        <div class="sx-billing-bankpick__list" role="listbox" data-billing-bank-list hidden>${options}</div>
      </div>
      <label><span data-i18n="billing.pay.accountRef">${te('billing.pay.accountRef')}</span>
        <input name="accountHint" maxlength="40" placeholder="${te('billing.pay.accountHint')}" value="${escapeHtml(prefs.accountHint)}" />
      </label>
    </div>
    ${payButtonHtml(target, notice, 'billing.pay.bankFoot', false, !!settledNote)}
  </form>`
}

function upiPaneHtml(prefs: PayPrefs, target: ChargeTarget, notice: string, settledNote = ''): string {
  return `<form class="sx-billing-pay__form" data-billing-upi-form${settledNote ? ' data-billing-save-only' : ''}>
    ${dueHtml(target, notice, settledNote)}
    <label><span data-i18n="billing.pay.upiId">${te('billing.pay.upiId')}</span>
      <input name="upiId" required maxlength="80" inputmode="email" autocomplete="off" placeholder="name@upi" pattern="^[^@\\s]+@[^@\\s]+$" value="${escapeHtml(prefs.upiId)}" />
    </label>
    ${payButtonHtml(target, notice, 'billing.pay.upiFoot', false, !!settledNote)}
  </form>`
}

function autopayPaneHtml(prefs: PayPrefs, target: ChargeTarget, notice: string, settledNote = ''): string {
  const options: PickOption[] = AUTOPAY_FROMS.map((from) => ({ value: from, label: te(payModeKey(from)) }))
  return `<form class="sx-billing-pay__form sx-billing-pay__autopay" data-billing-autopay-form${settledNote ? ' data-billing-save-only' : ''}>
    ${dueHtml(target, notice, settledNote)}
    <div class="sx-billing-pay__autopay-row">
      <label class="sx-billing-pay__switch">
        <input type="checkbox" name="autopay" ${prefs.autopay ? 'checked' : ''} />
        <span data-i18n="billing.pay.autopayToggle">${te('billing.pay.autopayToggle')}</span>
      </label>
      ${billingPickHtml('autopayFrom', 'billing.pay.chargeFrom', options, prefs.autopayFrom, '', 'sx-billing-pay__autopay-from')}
    </div>
    ${payButtonHtml(target, notice, 'billing.pay.autopayFoot', false, !!settledNote)}
  </form>`
}

function payDetailHtml(prefs: PayPrefs, cards: SavedCard[], target: ChargeTarget, notice: string, settledNote = ''): string {
  if (prefs.mode === 'debit') return cardPaneHtml('debit', cards, target, notice, settledNote)
  if (prefs.mode === 'netbanking') return bankPaneHtml(prefs, target, notice, settledNote)
  if (prefs.mode === 'upi') return upiPaneHtml(prefs, target, notice, settledNote)
  if (prefs.mode === 'autopay') return autopayPaneHtml(prefs, target, notice, settledNote)
  return cardPaneHtml('credit', cards, target, notice, settledNote)
}

function methodSummary(prefs: PayPrefs, cards: SavedCard[]): string {
  if (prefs.mode === 'credit' || prefs.mode === 'debit') {
    const last = cardsOf(cards, prefs.mode).at(-1)
    return last ? `\u2022\u2022\u2022\u2022 ${escapeHtml(last.last4)}` : te('billing.pay.notSet')
  }
  if (prefs.mode === 'upi') return prefs.upiId ? escapeHtml(prefs.upiId) : te('billing.pay.notSet')
  if (prefs.mode === 'netbanking') {
    const bank = bankById(prefs.bank)
    return bank ? escapeHtml(bank.name) : te('billing.pay.notSet')
  }
  return prefs.autopay ? te(payModeKey(prefs.autopayFrom)) : te('billing.pay.notSet')
}

function inrNoteHtml(usdTotal: number, gw: GatewayInfo | null): string {
  if (!gw?.fx) return ''
  const rate = gw.fx.rate.toFixed(2)
  return te('billing.pay.hostedInr', { rate, inr: formatInr(usdToInr(usdTotal, gw.fx.rate)) })
}

/** One pane for every method: Razorpay's own window lists cards, UPI, net banking and wallets. */
function hostedPayHtml(target: ChargeTarget, notice: string, gw: GatewayInfo, settledNote = ''): string {
  const order = orderFor(target.plan, target.cycle)
  const chips = (['credit', 'upi', 'netbanking'] as const)
    .map((mode) => `<span class="sx-billing-hosted__chip"><span class="sx-billing-pay__mode-icon">${payModeIcon(mode)}</span>${te(mode === 'credit' ? 'billing.pay.hostedCards' : payModeKey(mode))}</span>`)
    .join('')
  return `<section class="sx-billing-card sx-billing-pay" aria-labelledby="sx-billing-pay-title">
    <header class="sx-billing-pay__head">
      <div>
        <h2 id="sx-billing-pay-title" data-i18n="billing.pay.title">${te('billing.pay.title')}</h2>
      </div>
    </header>
    <form class="sx-billing-pay__form sx-billing-hosted" data-billing-hosted-form${settledNote ? ' data-billing-save-only' : ''}>
      ${dueHtml(target, notice, settledNote)}
      <div class="sx-billing-hosted__chips">${chips}</div>
      ${settledNote ? '' : `<p class="sx-billing-hosted__inr" data-billing-inr>${inrNoteHtml(order.total, gw)}</p>`}
      ${settledNote ? (notice ? `<p class="sx-billing-pay__ok">${escapeHtml(notice)}</p>` : '') : payButtonHtml(target, notice, 'billing.pay.hostedFoot')}
      <p class="sx-billing-hosted__legal"><a href="${resolveLegalPath('refund')}" target="_blank" rel="noopener" data-i18n="billing.pay.hostedRefund">${te('billing.pay.hostedRefund')}</a> · <a href="${resolveLegalPath('grievance')}" target="_blank" rel="noopener" data-i18n="billing.pay.hostedGrievance">${te('billing.pay.hostedGrievance')}</a>${gw.razorpay?.testMode ? ` · <span class="sx-billing-hosted__test">${te('billing.pay.hostedTest')}</span>` : ''}</p>
    </form>
  </section>`
}

/** Plan and cycle on the left. Subtotal, GST, total, and checkout share the right. */
function upgradePaneHtml(target: ChargeTarget, notice: string, gw: GatewayInfo | null, owed: boolean): string {
  const order = orderFor(target.plan, target.cycle)
  const planOptions: PickOption[] = (['intermediate', 'pro'] as const).map((plan) => ({
    value: plan,
    label: te(plan === 'pro' ? 'billing.plan.premium' : 'billing.plan.ultra'),
  }))
  const cycleOptions: PickOption[] = BILLING_CYCLES.map((cycle) => ({ value: cycle, label: escapeHtml(CYCLE_LABELS[cycle]) }))
  const choices = target.locked
    ? `<p class="sx-billing-pay__due-plan">${te(target.plan === 'pro' ? 'billing.plan.premium' : 'billing.plan.ultra')} · ${escapeHtml(CYCLE_LABELS[target.cycle])}</p>
       <input type="hidden" name="plan" value="${target.plan}" />
       <input type="hidden" name="cycle" value="${target.cycle}" />`
    : `${billingPickHtml('plan', 'billing.pay.plan', planOptions, target.plan, 'data-billing-charge-plan')}
       ${billingPickHtml('cycle', 'billing.pay.cycle', cycleOptions, target.cycle, 'data-billing-charge-cycle')}`
  const totalLabel = owed ? 'billing.pay.due' : 'billing.pay.orderTotal'
  return `<section class="sx-billing-card sx-billing-pay" aria-labelledby="sx-billing-pay-title">
    <header class="sx-billing-pay__head">
      <div>
        <h2 id="sx-billing-pay-title" data-i18n="billing.pay.title">${te('billing.pay.title')}</h2>
      </div>
    </header>
    <form class="sx-billing-pay__form sx-billing-upgrade" data-billing-upgrade-form>
      <div class="sx-billing-upgrade__choices">${choices}</div>
      <div class="sx-billing-upgrade__summary">
        <div class="sx-billing-pay__breakdown" aria-label="${te('billing.pay.orderTotal')}">
          <p><span data-i18n="billing.pay.subtotal">${te('billing.pay.subtotal')}</span><strong data-billing-due-sub>${formatMoney(order.baseAmount)}</strong></p>
          <p><span data-i18n="billing.pay.gst">${te('billing.pay.gst')}</span><strong data-billing-due-tax>${formatMoney(order.taxAmount)}</strong></p>
          <p class="is-total"><span data-i18n="${totalLabel}">${te(totalLabel)}</span><strong data-billing-due-total>${formatMoney(order.total)}</strong></p>
        </div>
        ${gw?.fx ? `<p class="sx-billing-hosted__inr" data-billing-inr>${inrNoteHtml(order.total, gw)}</p>` : ''}
        <button type="button" class="sx-billing__btn sx-billing__btn--dark" data-billing-action="checkout">
          <span data-billing-pay-label data-i18n="billing.pay.checkoutCta">${te('billing.pay.checkoutCta')}</span>
        </button>
      </div>
      ${notice ? `<p class="sx-billing-pay__ok">${escapeHtml(notice)}</p>` : ''}
    </form>
  </section>`
}

function payModesHtml(prefs: PayPrefs, cards: SavedCard[], target: ChargeTarget, notice: string, gw: GatewayInfo | null, settledNote = '', owed = false): string {
  if (!settledNote) return upgradePaneHtml(target, notice, gw, owed)
  if (gw?.razorpay) return hostedPayHtml(target, notice, gw, settledNote)
  const modes = PAY_MODES.map((mode) => {
    const key = payModeKey(mode)
    const active = prefs.mode === mode
    const ready = modeReady(mode, prefs, cards)
    return `<button type="button" class="sx-billing-pay__mode${active ? ' is-active' : ''}" role="tab" aria-selected="${active ? 'true' : 'false'}" data-billing-action="pay-mode" data-pay-mode="${mode}">
      <span class="sx-billing-pay__mode-icon">${payModeIcon(mode)}</span>
      <span data-i18n="${key}">${te(key)}</span>
      ${ready ? '<i class="sx-billing-pay__dot" title="Saved"></i>' : ''}
    </button>`
  }).join('')
  return `<section class="sx-billing-card sx-billing-pay" aria-labelledby="sx-billing-pay-title">
    <header class="sx-billing-pay__head">
      <div>
        <h2 id="sx-billing-pay-title" data-i18n="billing.pay.title">${te('billing.pay.title')}</h2>
      </div>
    </header>
    <div class="sx-billing-pay__modes" role="tablist" aria-label="${te('billing.pay.title')}">${modes}</div>
    ${payDetailHtml(prefs, cards, target, notice, settledNote)}
  </section>`
}

function statsHtml(prefs: PayPrefs, cards: SavedCard[], tier: AccountTier, sub: BillingSubscription | null, invoiceCount: number): string {
  const cycle = sub?.cycle ? sub.cycle[0].toUpperCase() + sub.cycle.slice(1) : ''
  const planMeta = sub?.mrr ? `${money(sub.mrr)}${cycle ? ` \u00b7 ${escapeHtml(cycle)}` : ''}` : tier === 'free' ? te('billing.freeForever') : te('billing.noActiveBilling')
  const renews = sub?.currentPeriodEnd ? date(sub.currentPeriodEnd) : '\u2014'
  const ending = sub?.status === 'active' && sub.cancelAtPeriodEnd
  const renewMeta = ending
    ? 'Renewal off'
    : sub?.status
      ? escapeHtml(sub.status[0].toUpperCase() + sub.status.slice(1))
      : tier === 'free'
        ? te('billing.freeForever')
        : te('billing.noActiveBilling')
  const invoiceMeta = invoiceCount ? `${invoiceCount} on file` : te('billing.stats.noneYet')
  return `<section class="sx-billing-stats" aria-label="Billing summary">
    <article class="sx-billing-stats__item">
      <span class="sx-billing-stats__label" data-i18n="billing.stats.plan">${te('billing.stats.plan')}</span>
      <strong>${escapeHtml(planName(tier))}</strong>
      <em>${planMeta}</em>
    </article>
    <article class="sx-billing-stats__item">
      <span class="sx-billing-stats__label"${ending ? '' : ' data-i18n="billing.stats.renews"'}>${ending ? 'Ends' : te('billing.stats.renews')}</span>
      <strong>${renews}</strong>
      <em>${renewMeta}</em>
    </article>
    <article class="sx-billing-stats__item">
      <span class="sx-billing-stats__label" data-i18n="billing.stats.method">${te('billing.stats.method')}</span>
      <strong>${te(payModeKey(prefs.mode))}</strong>
      <em>${methodSummary(prefs, cards)}</em>
    </article>
    <article class="sx-billing-stats__item">
      <span class="sx-billing-stats__label" data-i18n="billing.stats.invoices">${te('billing.stats.invoices')}</span>
      <strong>${invoiceCount}</strong>
      <em>${invoiceMeta}</em>
    </article>
  </section>`
}

function addressCardHtml(address: BillingAddress, fallbackEmail: string, onInvoices: boolean, several: boolean): string {
  return `<article class="sx-billing-address">
    <div class="sx-billing-address__copy">
      <strong>${escapeHtml(address.name)}${onInvoices ? '<em class="sx-billing-address__badge">On invoices</em>' : ''}</strong>
      ${address.company ? `<p><span>Company</span>${escapeHtml(address.company)}</p>` : ''}
      <p><span>Email</span>${escapeHtml(address.email || fallbackEmail)}</p>
      ${address.mobile ? `<p><span>Mobile</span>${escapeHtml(address.mobile)}</p>` : ''}
      ${formatBillingAddress(address) ? `<p><span>Address</span>${escapeHtml(formatBillingAddress(address))}</p>` : ''}
      ${address.taxId ? `<p><span>GST No.</span>${escapeHtml(address.taxId)}</p>` : ''}
    </div>
    <div class="sx-billing-address__actions">
      <button type="button" data-billing-action="delete-address" data-address-id="${escapeHtml(address.id)}"><i class="fa-regular fa-trash-can" aria-hidden="true"></i> Delete</button>
      <button type="button" data-billing-action="edit-address" data-address-id="${escapeHtml(address.id)}"><i class="fa-solid fa-pen" aria-hidden="true"></i> Edit</button>
      ${several && !onInvoices ? `<button type="button" data-billing-action="use-address" data-address-id="${escapeHtml(address.id)}">Use on invoices</button>` : ''}
    </div>
  </article>`
}

function addressesHtml(list: BillingAddress[], fallbackEmail: string): string {
  if (!list.length) {
    return `<div class="sx-billing__empty sx-billing__empty--address">
      <span class="sx-billing__empty-icon"><i class="fa-regular fa-address-card" aria-hidden="true"></i></span>
      <div>
        <strong>No billing information saved</strong>
        <p>Add your name, email, mobile number, address, and GST number for your records.</p>
      </div>
    </div>`
  }
  const several = list.length > 1
  return `<div class="sx-billing-addresses">${list
    .map((address, index) => addressCardHtml(address, fallbackEmail, index === 0 && several, several))
    .join('')}</div>`
}

function invoiceRows(transactions: BillingTransaction[]): string {
  if (!transactions.length) {
    return `<div class="sx-billing__empty sx-billing__empty--compact">
      <span class="sx-billing__empty-icon"><i class="fa-regular fa-file-lines" aria-hidden="true"></i></span>
      <div><strong>${te('billing.noInvoicesYet')}</strong><p>${te('billing.noInvoicesSub')}</p></div>
    </div>`
  }
  return transactions
    .slice(0, 6)
    .map(
      (tx) => `<article class="sx-billing-invoice">
        <div>
          <strong>${date(tx.ts)}</strong>
          <span>${escapeHtml(invoiceNumberFor(tx))}</span>
        </div>
        <b>${money(tx.total)}</b>
        <button type="button" data-billing-action="invoice" data-transaction-id="${escapeHtml(tx.id)}" aria-label="Open invoice">
          <i class="fa-regular fa-file-pdf" aria-hidden="true"></i> PDF
        </button>
      </article>`,
    )
    .join('')
}

function transactionRows(transactions: BillingTransaction[]): string {
  if (!transactions.length) {
    return `<div class="sx-billing__empty">
      <span class="sx-billing__empty-icon"><i class="fa-solid fa-arrow-right-arrow-left" aria-hidden="true"></i></span>
      <div><strong>No transactions yet</strong><p>Your successful plan payments will be listed here.</p></div>
    </div>`
  }
  return transactions
    .map((tx) => {
      const positive = tx.status === 'paid'
      return `<article class="sx-billing-transaction">
        <span class="sx-billing-transaction__mark ${positive ? 'sx-billing-transaction__mark--in' : ''}">
          <i class="fa-solid ${positive ? 'fa-arrow-up' : 'fa-arrow-down'}" aria-hidden="true"></i>
        </span>
        <div class="sx-billing-transaction__copy">
          <strong>${escapeHtml(planName(tx.plan))}</strong>
          <span>${date(tx.ts, true)} · ${escapeHtml(methodLabel(tx.method))}</span>
        </div>
        <b class="${positive ? 'sx-billing-transaction__amount--in' : ''}">${positive ? '+' : '-'} ${money(tx.total)}</b>
      </article>`
    })
    .join('')
}

function optionList(values: readonly string[], selected: string, blank = ''): string {
  const known = selected && !values.includes(selected) ? [selected, ...values] : [...values]
  const blankOpt = blank ? `<option value="">${escapeHtml(blank)}</option>` : ''
  return blankOpt + known.map((value) => `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(value)}</option>`).join('')
}

function addressDialogHtml(address: BillingAddress | null, auth: AuthUser | null): string {
  const editing = Boolean(address)
  const line1 = address?.line1 || address?.address || ''
  const country = address?.country || 'India'
  return `<div class="sx-billing-dialog" data-billing-dialog role="dialog" aria-modal="true" aria-labelledby="sx-billing-dialog-title">
    <button type="button" class="sx-billing-dialog__backdrop" data-billing-action="close-address" aria-label="Close"></button>
    <form class="sx-billing-dialog__panel sx-billing-dialog__panel--address" data-billing-address-form>
      <header>
        <div>
          <h3 id="sx-billing-dialog-title">${editing ? 'Edit billing information' : 'Add billing information'}</h3>
          <p>${editing ? 'Update this saved address.' : 'This is saved as another billing address.'}</p>
        </div>
        <button type="button" class="sx-billing-dialog__x" data-billing-action="close-address" aria-label="Close">&times;</button>
      </header>
      ${editing ? `<input type="hidden" name="id" value="${escapeHtml(address?.id ?? '')}" />` : ''}
      <div class="sx-billing-address-form">
        <label>Full name<input name="name" required maxlength="80" value="${escapeHtml(address?.name ?? '')}" /></label>
        <label>Company name<input name="company" maxlength="100" value="${escapeHtml(address?.company ?? '')}" /></label>
        <label>Billing email<input name="email" type="email" required maxlength="120" value="${escapeHtml(address?.email ?? auth?.email ?? '')}" /></label>
        <label>Mobile number<input name="mobile" type="tel" maxlength="20" value="${escapeHtml(address?.mobile ?? '')}" /></label>
        <label class="sx-billing-address-form__wide">Address line 1<input name="line1" maxlength="160" value="${escapeHtml(line1)}" /></label>
        <label class="sx-billing-address-form__wide">Address line 2<input name="line2" maxlength="160" value="${escapeHtml(address?.line2 ?? '')}" /></label>
        <label>PIN code<input name="postalCode" maxlength="20" value="${escapeHtml(address?.postalCode ?? '')}" /></label>
        <label>City<input name="city" maxlength="80" value="${escapeHtml(address?.city ?? '')}" /></label>
        <label>State<select name="region">${optionList(INDIA_STATES, address?.region ?? '', 'Select an option')}</select></label>
        <label>Country<select name="country">${optionList(COUNTRIES, country)}</select></label>
        <label>GST No. / Tax ID<input name="taxId" maxlength="40" value="${escapeHtml(address?.taxId ?? '')}" /></label>
      </div>
      <footer>
        <button type="button" class="sx-billing__btn sx-billing__btn--ghost" data-billing-action="close-address">Cancel</button>
        <button type="submit" class="sx-billing__btn sx-billing__btn--dark">Save information</button>
      </footer>
    </form>
  </div>`
}

function savePdf(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function downloadInvoice(tx: BillingTransaction, billed: BillingAddress | null): void {
  const bytes = renderInvoicePdf({
    ...tx,
    planLabel: planName(tx.plan),
    methodLabel: methodLabel(tx.method),
    billedName: billed?.name || '',
    billedCompany: billed?.company || '',
    billedAddress: billed ? formatBillingAddress(billed) : '',
    billedMobile: billed?.mobile || '',
    billedEmail: billed?.email || tx.email,
    billedTaxId: billed?.taxId || '',
  })
  savePdf(bytes, `${invoiceNumberFor(tx)}.pdf`)
}

function gatewayHtml(bank: BankOption, amount: string): string {
  return `<div class="sx-billing-dialog" data-billing-gateway role="dialog" aria-modal="true" aria-labelledby="sx-billing-gateway-title">
    <button type="button" class="sx-billing-dialog__backdrop" data-billing-action="close-gateway" aria-label="Close"></button>
    <div class="sx-billing-dialog__panel sx-billing-gateway">
      <header>
        <h3 id="sx-billing-gateway-title" data-i18n="billing.pay.gatewayTitle">${te('billing.pay.gatewayTitle')}</h3>
        <button type="button" class="sx-billing-dialog__x" data-billing-action="close-gateway" aria-label="Close">&times;</button>
      </header>
      <div class="sx-billing-gateway__bank">
        <span class="sx-billing-bank__mark" style="background:${bank.color}">${escapeHtml(bank.mark)}</span>
        <strong>${escapeHtml(bank.name)}</strong>
      </div>
      <p>${te('billing.pay.gatewayLead', { bank: bank.name, amount })}</p>
      <footer>
        <button type="button" class="sx-billing__btn sx-billing__btn--ghost" data-billing-action="gateway-back" data-i18n="billing.pay.gatewayBack">${te('billing.pay.gatewayBack')}</button>
        <button type="button" class="sx-billing__btn sx-billing__btn--dark" data-billing-action="gateway-continue">${te('billing.pay.gatewayGo', { bank: bank.mark })}</button>
      </footer>
    </div>
  </div>`
}

function orderSummaryHtml(order: CheckoutOrder, gw: GatewayInfo | null = null): string {
  const inr = gw?.razorpay && gw.fx ? `<p class="sx-billing-order__inr">${inrNoteHtml(order.total, gw)}</p>` : ''
  return `<div class="sx-billing-dialog" data-billing-order role="dialog" aria-modal="true" aria-labelledby="sx-billing-order-title">
    <button type="button" class="sx-billing-dialog__backdrop" data-billing-action="close-order" aria-label="Close"></button>
    <div class="sx-billing-dialog__panel sx-billing-order">
      <header>
        <h3 id="sx-billing-order-title" data-i18n="billing.pay.orderTitle">${te('billing.pay.orderTitle')}</h3>
        <button type="button" class="sx-billing-dialog__x" data-billing-action="close-order" aria-label="Close">&times;</button>
      </header>
      <p class="sx-billing-order__row"><span>${escapeHtml(planName(order.plan))} · ${escapeHtml(CYCLE_LABELS[order.cycle])}</span><b>${formatMoney(order.baseAmount)}</b></p>
      <div class="sx-billing-order__rule"></div>
      <p class="sx-billing-order__row"><span data-i18n="billing.pay.subtotal">${te('billing.pay.subtotal')}</span><b>${formatMoney(order.baseAmount)}</b></p>
      <p class="sx-billing-order__row"><span data-i18n="billing.pay.gst">${te('billing.pay.gst')}</span><b>${formatMoney(order.taxAmount)}</b></p>
      <div class="sx-billing-order__rule"></div>
      <p class="sx-billing-order__row sx-billing-order__total"><span data-i18n="billing.pay.orderTotal">${te('billing.pay.orderTotal')}</span><b>${formatMoney(order.total)}</b></p>
      ${inr}
      <footer>
        <button type="button" class="sx-billing__btn sx-billing__btn--ghost" data-billing-action="close-order" data-i18n="billing.pay.cancel">${te('billing.pay.cancel')}</button>
        <button type="button" class="sx-billing__btn sx-billing__btn--dark" data-billing-action="confirm-pay">${te('billing.pay.payNow', { amount: formatMoney(order.total) })}</button>
      </footer>
    </div>
  </div>`
}

function receiptDialogHtml(tx: BillingTransaction): string {
  const number = invoiceNumberFor(tx)
  const name = planName(tx.plan)
  const cycle = tx.cycle === 'monthly' || tx.cycle === 'quarterly' || tx.cycle === 'yearly' ? CYCLE_LABELS[tx.cycle] : tx.cycle
  const access = PLAN_HIGHLIGHTS[tx.plan]
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join('')
  return `<div class="sx-billing-dialog" data-billing-receipt role="dialog" aria-modal="true" aria-labelledby="sx-billing-receipt-title">
    <button type="button" class="sx-billing-dialog__backdrop" data-billing-action="close-receipt" aria-label="Close"></button>
    <div class="sx-billing-dialog__panel">
      <header>
        <div>
          <h3 id="sx-billing-receipt-title" data-i18n="billing.pay.thanks">${te('billing.pay.thanks')}</h3>
          <p>${te('billing.pay.thanksLead', { plan: name })}</p>
        </div>
        <button type="button" class="sx-billing-dialog__x" data-billing-action="close-receipt" aria-label="Close">&times;</button>
      </header>
      <ul class="sx-billing-receipt__access">${access}</ul>
      <p class="sx-billing-receipt__auth">${te('billing.pay.invoiceReady', { number })}</p>
      <p class="sx-billing-receipt__line"><span>${escapeHtml(name)} · ${escapeHtml(cycle)}</span><b>${money(tx.total)}</b></p>
      <p class="sx-billing-receipt__line"><span>${escapeHtml(methodLabel(tx.method))}</span><b>${escapeHtml(tx.methodDetail || tx.status)}</b></p>
      ${tx.chargedCurrency === 'INR' && tx.chargedAmountMinor ? `<p class="sx-billing-receipt__auth">${te('billing.pay.receiptInr', { inr: formatInr(tx.chargedAmountMinor / 100), rate: (tx.fxRate ?? 0).toFixed(2) })}</p>` : ''}
      <p class="sx-billing-receipt__auth">Transaction ID ${escapeHtml(tx.id)}</p>
      ${tx.authorizationId ? `<p class="sx-billing-receipt__auth">${escapeHtml(tx.authorizationId)}</p>` : ''}
      <footer>
        <button type="button" class="sx-billing__btn sx-billing__btn--ghost" data-billing-action="close-receipt">${te('billing.pay.close')}</button>
        <button type="button" class="sx-billing__btn sx-billing__btn--dark" data-billing-action="invoice" data-transaction-id="${escapeHtml(tx.id)}">${te('billing.pay.downloadInvoice')}</button>
      </footer>
    </div>
  </div>`
}

export function mountBillingPage(root: HTMLElement, opts: MountBillingPageOptions): () => void {
  let active = true
  let billing: MyBilling = { subscription: null, transactions: [], address: null }
  const auth = opts.getAuthUser()
  const email = auth?.email?.trim() || 'guest@tradeneu.local'
  let addresses = readAddresses(email)
  let cards = readCards(email)
  let pay = readPay(email)
  let chargePlan: CheckoutPlan = 'intermediate'
  let chargeCycle: BillingCycle = 'monthly'
  let payNotice = ''
  let paying = false
  let gateway: GatewayInfo | null = null
  let receipt: BillingTransaction | null = null
  let pendingCharge: {
    form: HTMLFormElement
    data: FormData
    method: CheckoutPaymentMethod
    instrument: PaymentInstrument
    persist: () => void
  } | null = null

  root.innerHTML = `<section class="sx-billing" aria-labelledby="sx-billing-title">
    <header class="sx-billing__head">
      <div>
        <h1 id="sx-billing-title" data-i18n="billing.title">${te('billing.title')}</h1>
        <p data-i18n="billing.subtitle">${te('billing.subtitle')}</p>
      </div>
      <button type="button" class="sx-billing__btn sx-billing__btn--dark" data-billing-action="upgrade">
        <i class="fa-solid fa-crown" aria-hidden="true"></i> <span data-i18n="billing.managePlan">${te('billing.managePlan')}</span>
      </button>
    </header>
    <div class="sx-billing__loading" data-billing-loading><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> <span data-i18n="billing.loading">${te('billing.loading')}</span></div>
    <div class="sx-billing__content" data-billing-content hidden></div>
  </section>`

  const content = root.querySelector<HTMLElement>('[data-billing-content]')
  const loading = root.querySelector<HTMLElement>('[data-billing-loading]')

  const render = () => {
    if (!content) return
    addresses = readAddresses(email)
    const tier = opts.readTier()
    const sub: BillingSubscription | null = billing.subscription
    const target = chargeTargetOf(sub, chargePlan, chargeCycle)
    const notice = payNotice
    payNotice = ''
    const covered = periodCovered(sub)
    const settledNote = covered && sub ? coveredLead(sub) : ''
    const owed = Boolean(sub) && !covered
    content.innerHTML = `${statsHtml(pay, cards, tier, sub, billing.transactions.length)}
    <div class="sx-billing__top-grid">
      ${payModesHtml(pay, cards, target, notice, gateway, settledNote, owed)}

      <aside class="sx-billing-invoices">
        <header><h2 data-i18n="billing.invoices">${te('billing.invoices')}</h2><button type="button" data-billing-action="view-all" data-i18n="billing.viewAll">${te('billing.viewAll')}</button></header>
        <div>${invoiceRows(billing.transactions)}</div>
      </aside>
    </div>

    <div class="sx-billing__lower-grid">
      <section class="sx-billing-card">
        <header class="sx-billing-card__head">
          <div><h2 data-i18n="billing.info.title">${te('billing.info.title')}</h2><p data-i18n="billing.info.sub">${te('billing.info.sub')}</p></div>
          <button type="button" class="sx-billing__text-btn" data-billing-action="add-address"><i class="fa-solid fa-plus" aria-hidden="true"></i> Add</button>
        </header>
        <div data-billing-address>${addressesHtml(addresses, email)}</div>
      </section>

      <section class="sx-billing-card" data-billing-transactions>
        <header class="sx-billing-card__head">
          <div><h2 data-i18n="billing.tx.title">${te('billing.tx.title')}</h2><p>${billing.transactions.length} completed payment${billing.transactions.length === 1 ? '' : 's'}</p></div>
          <span class="sx-billing-card__date"><i class="fa-regular fa-calendar" aria-hidden="true"></i>${billing.transactions.length ? `${date(billing.transactions.at(-1)?.ts)} – ${date(billing.transactions[0]?.ts)}` : te('billing.tx.none')}</span>
        </header>
        <div class="sx-billing-transactions">${transactionRows(billing.transactions)}</div>
      </section>
    </div>
    ${receipt ? receiptDialogHtml(receipt) : ''}`
    content.hidden = false
    if (loading) loading.hidden = true
  }

  function closeBankList() {
    const list = root.querySelector<HTMLElement>('[data-billing-bank-list]')
    if (!list || list.hidden) return
    list.hidden = true
    root.querySelector('[data-billing-action="bank-toggle"]')?.setAttribute('aria-expanded', 'false')
  }

  function closePicks(except?: HTMLElement | null) {
    root.querySelectorAll<HTMLElement>('[data-billing-pick]').forEach((pick) => {
      if (pick === except) return
      const list = pick.querySelector<HTMLElement>('[data-billing-pick-list]')
      if (!list || list.hidden) return
      list.hidden = true
      pick.querySelector('[data-billing-action="pick-toggle"]')?.setAttribute('aria-expanded', 'false')
    })
  }

  const onPickKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closePicks()
  }

  const onDocClick = (event: Event) => {
    const el = event.target as HTMLElement | null
    if (!el?.closest('[data-billing-pick]')) closePicks()
  }

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement
    const actionEl = target.closest<HTMLElement>('[data-billing-action]')
    const action = actionEl?.dataset.billingAction
    if (!target.closest('[data-billing-bankpick]')) closeBankList()
    closePicks(target.closest<HTMLElement>('[data-billing-pick]'))
    if (!action) return
    if (action === 'upgrade') opts.onOpenSubscription()
    if (action === 'checkout') {
      const target = chargeTargetOf(billing.subscription, chargePlan, chargeCycle)
      checkout.open(target.plan, target.cycle)
    }
    if (action === 'pick-toggle') {
      const pick = actionEl?.closest<HTMLElement>('[data-billing-pick]')
      const list = pick?.querySelector<HTMLElement>('[data-billing-pick-list]')
      if (!pick || !list || !actionEl) return
      list.hidden = !list.hidden
      actionEl.setAttribute('aria-expanded', list.hidden ? 'false' : 'true')
      if (!list.hidden) list.querySelector<HTMLElement>('.is-selected')?.scrollIntoView({ block: 'nearest' })
    }
    if (action === 'pick-option') {
      const pick = actionEl?.closest<HTMLElement>('[data-billing-pick]')
      const select = pick?.querySelector<HTMLSelectElement>('select')
      const value = actionEl?.dataset.pickValue
      if (!pick || !select || value === undefined) return
      select.value = value
      const shown = pick.querySelector<HTMLElement>('[data-billing-pick-value]')
      if (shown && actionEl) shown.innerHTML = actionEl.innerHTML
      pick.querySelectorAll<HTMLElement>('.sx-billing-pick__opt').forEach((opt) => {
        const on = opt.dataset.pickValue === value
        opt.classList.toggle('is-selected', on)
        opt.setAttribute('aria-selected', on ? 'true' : 'false')
      })
      const list = pick.querySelector<HTMLElement>('[data-billing-pick-list]')
      if (list) list.hidden = true
      pick.querySelector('[data-billing-action="pick-toggle"]')?.setAttribute('aria-expanded', 'false')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }
    if (action === 'bank-toggle') {
      const list = root.querySelector<HTMLElement>('[data-billing-bank-list]')
      if (!list || !actionEl) return
      list.hidden = !list.hidden
      actionEl.setAttribute('aria-expanded', list.hidden ? 'false' : 'true')
      list.querySelector<HTMLElement>('.is-selected')?.scrollIntoView({ block: 'nearest' })
    }
    if (action === 'bank-pick') {
      const bank = bankById(actionEl?.dataset.bankId ?? '')
      const pick = actionEl?.closest<HTMLElement>('[data-billing-bankpick]')
      if (!bank || !pick) return
      const input = pick.querySelector<HTMLInputElement>('input[name="bank"]')
      if (input) input.value = bank.id
      const value = pick.querySelector<HTMLElement>('[data-billing-bank-value]')
      if (value) value.innerHTML = bankChipHtml(bank)
      pick.querySelectorAll<HTMLElement>('.sx-billing-bankpick__opt').forEach((opt) => {
        const on = opt.dataset.bankId === bank.id
        opt.classList.toggle('is-selected', on)
        opt.setAttribute('aria-selected', on ? 'true' : 'false')
      })
      const err = pick.closest('form')?.querySelector<HTMLElement>('[data-billing-pay-error]')
      if (err) err.textContent = ''
      closeBankList()
    }
    if (action === 'add-address' || action === 'edit-address') {
      if (root.querySelector('[data-billing-dialog]')) return
      const current = action === 'edit-address' ? addresses.find((row) => row.id === actionEl?.dataset.addressId) ?? null : null
      if (action === 'edit-address' && !current) return
      root.insertAdjacentHTML('beforeend', addressDialogHtml(current, auth))
      root.querySelector<HTMLInputElement>('[data-billing-address-form] input:not([type="hidden"])')?.focus()
    }
    if (action === 'close-address') root.querySelector('[data-billing-dialog]')?.remove()
    if (action === 'delete-address') {
      const id = actionEl?.dataset.addressId
      if (!id || !window.confirm('Delete this billing address?')) return
      addresses = addresses.filter((row) => row.id !== id)
      writeAddresses(email, addresses)
      render()
    }
    if (action === 'use-address') {
      const id = actionEl?.dataset.addressId
      const picked = addresses.find((row) => row.id === id)
      if (!picked) return
      addresses = [picked, ...addresses.filter((row) => row.id !== id)]
      writeAddresses(email, addresses)
      render()
    }
    if (action === 'close-receipt') {
      receipt = null
      root.querySelector('[data-billing-receipt]')?.remove()
    }
    if (action === 'close-order' || action === 'close-gateway') {
      pendingCharge = null
      root.querySelector('[data-billing-order]')?.remove()
      root.querySelector('[data-billing-gateway]')?.remove()
    }
    if (action === 'confirm-pay') {
      const job = pendingCharge
      if (!job || paying) return
      root.querySelector('[data-billing-order]')?.remove()
      if (job.method === 'netbanking') {
        const bank = bankById(String(job.instrument.bank || ''))
        const order = orderFromForm(job.data)
        if (!bank || !order) {
          pendingCharge = null
          return
        }
        root.insertAdjacentHTML('beforeend', gatewayHtml(bank, formatMoney(order.total)))
        return
      }
      pendingCharge = null
      job.persist()
      void settle(job.form, job.data, job.method, job.instrument)
    }
    if (action === 'gateway-back') {
      const job = pendingCharge
      root.querySelector('[data-billing-gateway]')?.remove()
      if (!job) return
      const order = orderFromForm(job.data)
      if (order) root.insertAdjacentHTML('beforeend', orderSummaryHtml(order, gateway))
    }
    if (action === 'gateway-continue') {
      const job = pendingCharge
      pendingCharge = null
      root.querySelector('[data-billing-gateway]')?.remove()
      if (!job || paying) return
      job.persist()
      void settle(job.form, job.data, job.method, job.instrument)
    }
    if (action === 'invoice') {
      const tx = billing.transactions.find((row) => row.id === actionEl?.dataset.transactionId) ?? (receipt?.id === actionEl?.dataset.transactionId ? receipt : null)
      if (tx) downloadInvoice(tx, addresses[0] ?? null)
    }
    if (action === 'view-all') {
      root.querySelector<HTMLElement>('[data-billing-transactions]')?.scrollIntoView({ behavior: 'smooth' })
    }
    if (action === 'pay-mode') {
      const next = actionEl?.dataset.payMode
      if (next === 'credit' || next === 'debit' || next === 'netbanking' || next === 'upi' || next === 'autopay') {
        pay = { ...pay, mode: next }
        writePay(email, pay)
        render()
      }
    }
    if (action === 'save-card') {
      const box = actionEl instanceof HTMLInputElement ? actionEl : null
      if (!box?.checked) return
      const form = box.closest<HTMLFormElement>('[data-billing-inline-card-form]')
      if (!form) return
      const card = readCardFields(form)
      if (!card) {
        box.checked = false
        return
      }
      cards = [...cards.filter((row) => !(row.kind === card.kind && row.last4 === card.last4 && row.expiry === card.expiry)), card]
      writeCards(email, cards)
      payNotice = translate('billing.pay.cardSaved')
      render()
    }
    if (action === 'delete-card') {
      const id = actionEl?.dataset.cardId
      if (!id) return
      if (!window.confirm('Remove this saved card?')) return
      cards = cards.filter((c) => c.id !== id)
      writeCards(email, cards)
      root.querySelector('[data-billing-card-dialog]')?.remove()
      render()
    }
  }

  function orderFromForm(data: FormData): CheckoutOrder | null {
    const planRaw = String(data.get('plan') ?? chargePlan)
    const cycleRaw = String(data.get('cycle') ?? chargeCycle)
    if (!isCheckoutPlan(planRaw)) return null
    if (cycleRaw !== 'monthly' && cycleRaw !== 'quarterly' && cycleRaw !== 'yearly') return null
    chargePlan = planRaw
    chargeCycle = cycleRaw
    return orderFor(planRaw, cycleRaw)
  }

  function showPayError(form: HTMLFormElement, message: string) {
    const err = form.querySelector<HTMLElement>('[data-billing-pay-error]')
    if (err) err.textContent = message
    const btn = form.querySelector<HTMLButtonElement>('[data-billing-pay-submit]')
    if (btn) btn.disabled = false
    const label = form.querySelector<HTMLElement>('[data-billing-pay-label]')
    if (label) label.textContent = translate('billing.pay.payNow', { amount: formatMoney(orderFor(chargePlan, chargeCycle).baseAmount) })
  }

  async function settle(
    form: HTMLFormElement,
    data: FormData,
    method: CheckoutPaymentMethod,
    instrument: PaymentInstrument,
  ): Promise<boolean> {
    if (paying) return false
    const order = orderFromForm(data)
    if (!order) return false
    paying = true
    const btn = form.querySelector<HTMLButtonElement>('[data-billing-pay-submit]')
    const label = form.querySelector<HTMLElement>('[data-billing-pay-label]')
    const err = form.querySelector<HTMLElement>('[data-billing-pay-error]')
    if (btn) btn.disabled = true
    if (label) label.textContent = translate('billing.pay.paying')
    if (err) err.textContent = ''
    const idempotencyKey = `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    // With Razorpay configured the server prices and charges the order in INR; our own
    // card/UPI/bank fields are only used by the dev demo checkout.
    const result = gateway?.razorpay
      ? await payWithRazorpay(order)
      : await completePlanPayment(order, method, instrument, idempotencyKey)
    paying = false
    if (!active) return false
    if (result.error) {
      showPayError(form, result.error)
      return false
    }
    const synced = await syncAccountTierFromServer()
    if (synced === 'pro' || synced === 'intermediate') opts.onPaid?.(synced)
    const fresh = await fetchMyBilling()
    if (fresh) billing = fresh
    const paid = result.transaction ?? billing.transactions.find((row) => row.plan === order.plan) ?? null
    if (paid) {
      receipt = paid
      downloadInvoice(paid, addresses[0] ?? null)
    }
    payNotice = translate('billing.pay.paid', { plan: planName(order.plan) })
    render()
    return true
  }

  function reviewPayment(
    form: HTMLFormElement,
    data: FormData,
    method: CheckoutPaymentMethod,
    instrument: PaymentInstrument,
    persist: () => void,
  ) {
    const order = orderFromForm(data)
    if (!order) return
    pendingCharge = { form, data, method, instrument, persist }
    root.querySelector('[data-billing-order]')?.remove()
    root.insertAdjacentHTML('beforeend', orderSummaryHtml(order, gateway))
  }

  function methodForSource(from: AutopayFrom): CheckoutPaymentMethod {
    if (from === 'upi') return 'upi'
    if (from === 'netbanking') return 'netbanking'
    if (from === 'debit') return 'debit'
    return 'card'
  }

  const onSubmit = (event: SubmitEvent) => {
    const addressForm = (event.target as HTMLElement).closest<HTMLFormElement>('[data-billing-address-form]')
    if (addressForm) {
      event.preventDefault()
      const data = new FormData(addressForm)
      const id = String(data.get('id') ?? '').trim()
      const next: BillingAddress = {
        id: id || newAddressId(),
        name: String(data.get('name') ?? '').trim(),
        company: String(data.get('company') ?? '').trim(),
        email: String(data.get('email') ?? '').trim(),
        mobile: String(data.get('mobile') ?? '').trim(),
        address: '',
        taxId: String(data.get('taxId') ?? '').trim(),
        line1: String(data.get('line1') ?? '').trim(),
        line2: String(data.get('line2') ?? '').trim(),
        city: String(data.get('city') ?? '').trim(),
        region: String(data.get('region') ?? '').trim(),
        postalCode: String(data.get('postalCode') ?? '').trim(),
        country: String(data.get('country') ?? '').trim(),
      }
      next.address = formatBillingAddress(next)
      const existing = id ? addresses.findIndex((row) => row.id === id) : -1
      if (existing >= 0) addresses = addresses.map((row, index) => (index === existing ? next : row))
      else addresses = [...addresses, next]
      writeAddresses(email, addresses)
      root.querySelector('[data-billing-dialog]')?.remove()
      render()
      return
    }

    const cardForm = (event.target as HTMLElement).closest<HTMLFormElement>('[data-billing-inline-card-form]')
    if (cardForm) {
      event.preventDefault()
      const data = new FormData(cardForm)
      const card = readCardFields(cardForm)
      if (!card) return
      const kind = card.kind ?? 'credit'
      const persistCard = () => {
        cards = [...cards.filter((row) => !(row.kind === kind && row.last4 === card.last4 && row.expiry === card.expiry)), card]
        writeCards(email, cards)
        pay = { ...pay, mode: kind }
        writePay(email, pay)
      }
      if (cardForm.hasAttribute('data-billing-save-only')) {
        persistCard()
        payNotice = translate('billing.pay.saved')
        render()
        return
      }
      reviewPayment(
        cardForm,
        data,
        kind === 'debit' ? 'debit' : 'card',
        { last4: card.last4, expiry: card.expiry, holder: card.nickname, brand: card.brand },
        persistCard,
      )
      return
    }

    const hostedForm = (event.target as HTMLElement).closest<HTMLFormElement>('[data-billing-hosted-form]')
    if (hostedForm) {
      event.preventDefault()
      if (hostedForm.hasAttribute('data-billing-save-only')) return
      reviewPayment(hostedForm, new FormData(hostedForm), 'card', {}, () => {})
      return
    }

    const bankForm = (event.target as HTMLElement).closest<HTMLFormElement>('[data-billing-bank-form]')
    if (bankForm) {
      event.preventDefault()
      const data = new FormData(bankForm)
      const bank = String(data.get('bank') ?? '')
      if (!bankById(bank)) {
        showPayError(bankForm, translate('billing.pay.chooseBank'))
        return
      }
      const accountHint = String(data.get('accountHint') ?? '').trim().slice(0, 40)
      const persistBank = () => {
        pay = { ...pay, mode: 'netbanking', bank, accountHint }
        writePay(email, pay)
      }
      if (bankForm.hasAttribute('data-billing-save-only')) {
        persistBank()
        payNotice = translate('billing.pay.saved')
        render()
        return
      }
      reviewPayment(bankForm, data, 'netbanking', { bank, accountHint }, persistBank)
      return
    }

    const upiForm = (event.target as HTMLElement).closest<HTMLFormElement>('[data-billing-upi-form]')
    if (upiForm) {
      event.preventDefault()
      const data = new FormData(upiForm)
      const upiId = String(data.get('upiId') ?? '').trim().slice(0, 80)
      if (!/^[^@\s]+@[^@\s]+$/.test(upiId)) return
      const persistUpi = () => {
        pay = { ...pay, mode: 'upi', upiId }
        writePay(email, pay)
      }
      if (upiForm.hasAttribute('data-billing-save-only')) {
        persistUpi()
        payNotice = translate('billing.pay.saved')
        render()
        return
      }
      reviewPayment(upiForm, data, 'upi', { upiId }, persistUpi)
      return
    }

    const autopayForm = (event.target as HTMLElement).closest<HTMLFormElement>('[data-billing-autopay-form]')
    if (autopayForm) {
      event.preventDefault()
      const data = new FormData(autopayForm)
      const from = String(data.get('autopayFrom') ?? 'credit')
      const autopayFrom: AutopayFrom = AUTOPAY_FROMS.includes(from as AutopayFrom) ? (from as AutopayFrom) : 'credit'
      if (!modeReady(autopayFrom, pay, cards)) {
        showPayError(autopayForm, translate('billing.pay.autopayNeed'))
        return
      }
      const autopay = data.get('autopay') === 'on'
      const persistAutopay = () => {
        pay = { ...pay, mode: 'autopay', autopay, autopayFrom }
        writePay(email, pay)
      }
      if (autopayForm.hasAttribute('data-billing-save-only')) {
        persistAutopay()
        payNotice = translate('billing.pay.saved')
        render()
        return
      }
      reviewPayment(autopayForm, data, methodForSource(autopayFrom), {}, persistAutopay)
    }
  }

  const onInput = (event: Event) => {
    const target = event.target as HTMLInputElement
    if (!(target instanceof HTMLInputElement) || !target.closest('[data-billing-inline-card-form]')) return
    if (target.name === 'number') {
      target.setCustomValidity('')
      const digits = target.value.replace(/\D/g, '').slice(0, 19)
      const grouped = digits.replace(/(\d{4})(?=\d)/g, '$1 ')
      if (target.value !== grouped) target.value = grouped
    } else if (target.name === 'expiry') {
      const digits = target.value.replace(/\D/g, '').slice(0, 4)
      const next = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
      if (target.value !== next) target.value = next
    } else if (target.name === 'cvv') {
      const next = target.value.replace(/\D/g, '').slice(0, 4)
      if (target.value !== next) target.value = next
    }
  }

  const onChargeChange = (event: Event) => {
    const select = event.target
    if (!(select instanceof HTMLSelectElement)) return
    if (select.name !== 'plan' && select.name !== 'cycle') return
    const form = select.closest('form')
    if (!form) return
    if (select.name === 'plan' && isCheckoutPlan(select.value)) chargePlan = select.value
    if (select.name === 'cycle' && (select.value === 'monthly' || select.value === 'quarterly' || select.value === 'yearly')) {
      chargeCycle = select.value
    }
    const order = orderFor(chargePlan, chargeCycle)
    const sub = form.querySelector<HTMLElement>('[data-billing-due-sub]')
    const tax = form.querySelector<HTMLElement>('[data-billing-due-tax]')
    const total = form.querySelector<HTMLElement>('[data-billing-due-total]')
    const label = form.querySelector<HTMLElement>('[data-billing-pay-submit] [data-billing-pay-label]')
    const inrNote = form.querySelector<HTMLElement>('[data-billing-inr]')
    if (inrNote) inrNote.innerHTML = inrNoteHtml(order.total, gateway)
    if (sub) sub.textContent = formatMoney(order.baseAmount)
    if (tax) tax.textContent = formatMoney(order.taxAmount)
    if (total) total.textContent = formatMoney(order.total)
    if (label && !paying) label.textContent = translate('billing.pay.payNow', { amount: formatMoney(order.total) })
  }

  const checkout = createCheckoutOverlay({
    beforeComplete: (order, method) => recordCheckoutComplete(order, method),
    onComplete: (order) => {
      void (async () => {
        const synced = await syncAccountTierFromServer()
        if (synced === 'pro' || synced === 'intermediate') opts.onPaid?.(synced)
        const fresh = await fetchMyBilling()
        if (!active) return
        if (fresh) billing = fresh
        chargePlan = order.plan
        chargeCycle = order.cycle
        payNotice = translate('billing.pay.paid', { plan: planName(order.plan) })
        const paid = billing.transactions.find((row) => row.plan === order.plan) ?? null
        if (paid) receipt = paid
        render()
      })()
    },
  })

  const onAddressSaved = () => {
    if (active) render()
  }

  root.addEventListener('click', onClick)
  root.addEventListener('keydown', onPickKey)
  document.addEventListener('click', onDocClick)
  root.addEventListener('input', onInput)
  root.addEventListener('change', onChargeChange)
  root.addEventListener('submit', onSubmit as EventListener)
  window.addEventListener('sx-billing-address-saved', onAddressSaved)

  void Promise.all([fetchMyBilling(), fetchGatewayInfo()]).then(([data, gw]) => {
    if (!active) return
    if (data) billing = data
    gateway = gw
    render()
  })

  // Header markup is static once the panel mounts, so re-render on locale
  // switch to pick up strings baked into `render()` via translate()/te().
  const unsubLocale = onLocaleChange(() => render())

  return () => {
    active = false
    checkout.dispose()
    unsubLocale()
    root.removeEventListener('click', onClick)
    root.removeEventListener('keydown', onPickKey)
    document.removeEventListener('click', onDocClick)
    root.removeEventListener('input', onInput)
    root.removeEventListener('change', onChargeChange)
    root.removeEventListener('submit', onSubmit as EventListener)
    window.removeEventListener('sx-billing-address-saved', onAddressSaved)
    root.replaceChildren()
  }
}
