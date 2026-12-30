import type { LocalBillingAddress } from './localBillingAddress'
import type { CheckoutOrder, CheckoutPaymentMethod } from '../views/subscriptionCheckout'
import { confirmDialog } from '../views/confirmDialog'
import { openRazorpayCheckout, type RazorpayOrderInfo } from './razorpayCheckout'

export type PaymentInstrument = {
  last4?: string
  expiry?: string
  holder?: string
  brand?: string
  upiId?: string
  bank?: string
  accountHint?: string
}
import type { BillingCycle } from '../views/planCatalog'

export type BillingSubscription = {
  email: string
  plan: 'intermediate' | 'pro'
  cycle: BillingCycle
  status: 'active' | 'paused' | 'canceled' | string
  mrr: number
  startedAt: number
  currentPeriodEnd: number
  updatedAt: number
  pausedAt?: number | null
  canceledAt?: number | null
  /** Paid access continues until this timestamp while status is paused. */
  accessUntil?: number | null
  /** When a timed pause turns the plan back on. Null means resume by hand. */
  resumeAt?: number | null
  /** Renewal is off; access lasts until currentPeriodEnd, then the plan ends. */
  cancelAtPeriodEnd?: boolean
  cancelRequestedAt?: number | null
}

/** Plan the subscription currently grants. Paused keeps access until accessUntil. */
export function entitledPlanFromSubscription(sub: BillingSubscription | null | undefined): AccountTierValue {
  if (!sub || (sub.plan !== 'pro' && sub.plan !== 'intermediate')) return 'free'
  if (sub.status === 'active') return sub.plan
  if (sub.status === 'paused' && typeof sub.accessUntil === 'number' && Date.now() < sub.accessUntil) return sub.plan
  return 'free'
}

export type BillingTransaction = {
  id: string
  email: string
  plan: 'intermediate' | 'pro'
  cycle: BillingCycle
  amount: number
  baseAmount: number
  taxAmount: number
  total: number
  couponCode: string | null
  discountPct: number
  method: string
  methodDetail?: string
  authorizationId?: string
  invoiceNumber?: string
  status: string
  ts: number
  /** Set for gateway payments: what was actually charged, in INR minor units (paise). */
  gateway?: string
  gatewayPaymentId?: string
  chargedCurrency?: string
  chargedAmountMinor?: number
  fxRate?: number
}

export type BillingAddress = {
  fullName: string
  line1: string
  line2: string
  city: string
  region: string
  postalCode: string
  country: string
  updatedAt: number
}

export type MyBilling = {
  subscription: BillingSubscription | null
  transactions: BillingTransaction[]
  address: BillingAddress | null
  /** Addresses saved to the account, invoice address first. Null when none were ever saved. */
  addresses: LocalBillingAddress[] | null
  /** What the unused Ultra days take off a Premium payment, before tax. */
  upgradeCredit: number
}

type ActionResult<T extends object = object> = { ok: true } & T | { ok: false; error: string }

async function postBillingAction<T extends object = object>(path: string, body?: object): Promise<ActionResult<T>> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const parsed = (await res.json().catch(() => null)) as (ActionResult<T> & { ok?: boolean }) | null
    if (!parsed) return { ok: false, error: 'network_error' }
    if (parsed.ok !== true) return { ok: false, error: (parsed as { error?: string }).error || 'request_failed' }
    return parsed as ActionResult<T>
  } catch {
    return { ok: false, error: 'network_error' }
  }
}

export async function fetchMyBilling(): Promise<MyBilling | null> {
  try {
    const res = await fetch('/api/billing/me', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) return null
    const body = (await res.json()) as { ok?: boolean } & Partial<MyBilling>
    if (body.ok !== true) return null
    return {
      subscription: body.subscription ?? null,
      transactions: Array.isArray(body.transactions) ? body.transactions : [],
      address: body.address ?? null,
      addresses: Array.isArray(body.addresses) ? body.addresses : null,
      upgradeCredit: Number(body.upgradeCredit) || 0,
    }
  } catch {
    return null
  }
}

/** User-facing message for a failed checkout call, or `null` when the server accepted it. */
function checkoutErrorMessage(error: string): string {
  if (error === 'payments_unavailable') {
    return 'Online payments are not available yet. Please check back soon — you have not been charged.'
  }
  if (error === 'not_authenticated') return 'Your session expired. Sign in again to upgrade.'
  if (error === 'network_error') return 'Network problem — you have not been charged. Please try again.'
  if (error === 'premium_still_active') return PREMIUM_ACTIVE
  if (error === 'card_expired') return 'This card is expired. You have not been charged.'
  if (error === 'invalid_card') return 'Check the card number, expiry, and name. You have not been charged.'
  if (error === 'invalid_upi') return 'Enter a UPI ID such as name@upi. You have not been charged.'
  if (error === 'invalid_bank') return 'Choose a bank to continue. You have not been charged.'
  return 'Could not complete checkout. You have not been charged.'
}

export async function completePlanPayment(
  order: CheckoutOrder,
  method: CheckoutPaymentMethod,
  instrument?: PaymentInstrument,
  idempotencyKey?: string,
): Promise<{ error: string | null; transaction: BillingTransaction | null }> {
  const result = await postBillingAction<{ transaction?: BillingTransaction }>('/api/billing/checkout-complete', {
    plan: order.plan,
    cycle: order.cycle,
    amount: order.amount,
    baseAmount: order.baseAmount,
    taxAmount: order.taxAmount,
    total: order.total,
    couponCode: order.couponCode,
    discountPct: order.discountPct,
    method,
    instrument,
    idempotencyKey,
  })
  if (!result.ok) return { error: checkoutErrorMessage(result.error), transaction: null }
  return { error: null, transaction: result.transaction ?? null }
}

export type GatewayInfo = {
  /** Present when Razorpay is configured on the server. Only the public key id is shared. */
  razorpay: { keyId: string; testMode: boolean } | null
  /** USD to INR rate the server is currently charging at. */
  fx: { currency: 'INR'; rate: number } | null
  demoCheckout: boolean
}

/** Which checkout the server offers. `null` when the server cannot be reached. */
export async function fetchGatewayInfo(): Promise<GatewayInfo | null> {
  try {
    const res = await fetch('/api/billing/gateway', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) return null
    const body = (await res.json()) as { ok?: boolean } & Partial<GatewayInfo>
    if (body.ok !== true) return null
    return {
      razorpay: body.razorpay ?? null,
      fx: body.fx && Number(body.fx.rate) > 0 ? body.fx : null,
      demoCheckout: body.demoCheckout === true,
    }
  } catch {
    return null
  }
}

/** USD total as the INR amount Razorpay will ask for, using the same rounding as the server. */
export function usdToInr(usd: number, rate: number): number {
  return Math.round(usd * rate * 100) / 100
}

export function formatInr(amount: number): string {
  return `\u20b9${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const PREMIUM_ACTIVE = 'Your Premium plan is still running. You can choose Ultra when it ends. You have not been charged.'

function gatewayErrorMessage(error: string): string {
  if (error === 'not_authenticated') return 'Your session expired. Sign in again to upgrade.'
  if (error === 'network_error') return 'Network problem. You have not been charged. Please try again.'
  if (error === 'fx_unavailable') return 'Could not fetch the USD to INR rate. You have not been charged. Please try again shortly.'
  if (error === 'gateway_unavailable') return 'Online payments are not available right now. You have not been charged.'
  if (error === 'price_changed') return 'The price has changed. Close this window and open it again to see the new price. You have not been charged.'
  if (error === 'premium_still_active') return PREMIUM_ACTIVE
  if (error === 'earlier_payment_arrived') return 'Your earlier payment has arrived and your plan is on. You do not need to pay again.'
  if (error === 'payment_waiting') return 'Your earlier payment is still waiting for the bank. You can check it on the Billing page.'
  return 'Could not start the payment. You have not been charged.'
}

/** A payment that is not finished, as Razorpay reported it to the server. */
export type OpenPayment = {
  orderId: string
  paymentId: string
  status: 'paid' | 'waiting' | 'failed' | 'unpaid' | 'unknown'
  reason: string
  plan: 'intermediate' | 'pro'
  cycle: BillingCycle
  total: number
  createdAt: number
  transaction?: BillingTransaction
}

/** Asks the server to check unfinished payments with Razorpay. `null` when it cannot be reached. */
export async function checkOpenPayments(orderId?: string): Promise<OpenPayment[] | null> {
  const result = await postBillingAction<{ payments?: OpenPayment[] }>('/api/billing/razorpay/check', orderId ? { orderId } : {})
  return result.ok && Array.isArray(result.payments) ? result.payments : null
}

/** Tells open pages that a plan or an unfinished payment changed outside a finished checkout. */
function announceBillingChange(): void {
  void syncAccountTierFromServer().then(() => window.dispatchEvent(new Event('sx-billing-changed')))
}

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** The customer closed the payment window. Only Razorpay knows if money moved, so ask first. */
async function afterClosedWindow(
  orderId: string,
  lastError: string | null,
): Promise<{ error: string | null; transaction: BillingTransaction | null }> {
  const payment = (await checkOpenPayments(orderId))?.[0]
  if (payment?.status === 'paid') return { error: null, transaction: payment.transaction ?? null }
  if (payment?.status === 'unpaid' && !lastError) return { error: 'You closed the payment window. Nothing was charged for this try.', transaction: null }
  announceBillingChange()
  if (payment?.status === 'waiting') {
    return {
      error: 'Your bank has not confirmed this payment yet. Please do not pay again. If the money arrives, your plan starts by itself. You can check it on the Billing page.',
      transaction: null,
    }
  }
  if (payment?.status === 'failed' || payment?.status === 'unpaid') {
    const reason = payment.reason || lastError || 'The payment did not go through.'
    const id = payment.paymentId ? ` (ID ${payment.paymentId})` : ''
    return {
      error: `${reason} Your plan did not change. If your bank shows the money as taken, contact us with this payment${id} before you pay again.`,
      transaction: null,
    }
  }
  return {
    error: 'We could not check this payment with Razorpay yet. Please look at the Billing page before you pay again.',
    transaction: null,
  }
}

/**
 * Pays for a plan through Razorpay Checkout. The price is set by the server (USD converted
 * to INR on the order); only the plan, cycle and coupon are sent from here.
 */
export async function payWithRazorpay(
  order: CheckoutOrder,
): Promise<{ error: string | null; transaction: BillingTransaction | null }> {
  const request = { plan: order.plan, cycle: order.cycle, couponCode: order.couponCode, expectedTotal: order.total }
  let created = await postBillingAction<RazorpayOrderInfo>('/api/billing/razorpay/order', request)
  if (!created.ok && created.error === 'payment_waiting') {
    const again = await confirmDialog({
      title: 'You have a payment that is still waiting',
      message: 'Your bank may still take that money. If you pay again now, you could pay twice.',
      confirmLabel: 'Pay again anyway',
      cancelLabel: 'Wait',
    })
    if (again) created = await postBillingAction<RazorpayOrderInfo>('/api/billing/razorpay/order', { ...request, payAgain: true })
  }
  if (!created.ok && created.error === 'earlier_payment_arrived') announceBillingChange()
  if (!created.ok) return { error: gatewayErrorMessage(created.error), transaction: null }

  const outcome = await openRazorpayCheckout(created)
  if (outcome.status === 'unavailable') {
    return { error: 'Could not load the payment window. Check your connection and try again. You have not been charged.', transaction: null }
  }
  if (outcome.status === 'dismissed') return afterClosedWindow(created.orderId, outcome.lastError)

  const verified = await postBillingAction<{ transaction?: BillingTransaction }>('/api/billing/razorpay/verify', {
    razorpay_order_id: outcome.response.razorpay_order_id,
    razorpay_payment_id: outcome.response.razorpay_payment_id,
    razorpay_signature: outcome.response.razorpay_signature,
  })
  if (!verified.ok) {
    // The money has moved, so never tell the customer they were not charged. Try again
    // through Razorpay's own record of the order before giving up.
    for (const wait of [1500, 4000]) {
      await pause(wait)
      const payment = (await checkOpenPayments(created.orderId))?.[0]
      if (payment?.status === 'paid') return { error: null, transaction: payment.transaction ?? null }
    }
    announceBillingChange()
    return {
      error: `Your payment went through (ID ${outcome.response.razorpay_payment_id}) but we could not confirm it yet. Please do not pay again. Open the Billing page in a few minutes to check it. If your plan is still not on, email support@tradeneu.com with this ID.`,
      transaction: null,
    }
  }
  return { error: null, transaction: verified.transaction ?? null }
}

/**
 * Asks the server to activate the plan. Resolves `null` on success, otherwise a message to
 * show on the payment form. The server is the only authority on whether a plan is active.
 * Uses Razorpay when the server has it configured, the dev-only demo checkout otherwise.
 */
export async function recordCheckoutComplete(
  order: CheckoutOrder,
  method: CheckoutPaymentMethod,
): Promise<string | null> {
  const gateway = await fetchGatewayInfo()
  if (gateway?.razorpay) return (await payWithRazorpay(order)).error
  const result = await completePlanPayment(order, method)
  return result.error
}

export type AccountTierValue = 'free' | 'intermediate' | 'pro'

const LS_ACCOUNT_TIER = 'suplexity-account-tier'

/**
 * Makes the server's subscription the source of truth for the locally cached plan tier
 * (`suplexity-account-tier`). Without this the tier is just a localStorage flag anyone can
 * edit, and it would leak between accounts that share a browser. Network failures leave the
 * cached value alone; an authenticated "no active paid plan" answer resets it to free.
 */
export async function syncAccountTierFromServer(): Promise<AccountTierValue | null> {
  try {
    const res = await fetch('/api/billing/me', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    })
    let tier: AccountTierValue
    if (res.status === 401) {
      tier = 'free'
    } else if (res.ok) {
      const body = (await res.json()) as { ok?: boolean; subscription?: BillingSubscription | null }
      if (body.ok !== true) return null
      tier = entitledPlanFromSubscription(body.subscription)
    } else {
      return null
    }
    try {
      localStorage.setItem(LS_ACCOUNT_TIER, tier)
    } catch {
      /* storage unavailable */
    }
    return tier
  } catch {
    return null
  }
}

/** Picks a shorter cycle for the next payment. The paid time does not move. */
export async function changeBillingCycle(
  cycle: BillingCycle,
): Promise<ActionResult<{ subscription: BillingSubscription }>> {
  return postBillingAction('/api/billing/change-cycle', { cycle })
}

/** Replaces the addresses saved to the account. The first one is printed on invoices. */
export async function saveBillingAddresses(
  addresses: LocalBillingAddress[],
): Promise<ActionResult<{ addresses: LocalBillingAddress[] }>> {
  return postBillingAction('/api/billing/addresses', { addresses })
}

export async function saveBillingAddress(
  address: Omit<BillingAddress, 'updatedAt'>,
): Promise<ActionResult<{ address: BillingAddress }>> {
  return postBillingAction('/api/billing/address', address)
}
