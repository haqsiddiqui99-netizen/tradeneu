import type { LocalBillingAddress } from './localBillingAddress'
import type { CheckoutOrder, CheckoutPaymentMethod } from '../views/subscriptionCheckout'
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
  return 'Could not start the payment. You have not been charged.'
}

/**
 * Pays for a plan through Razorpay Checkout. The price is set by the server (USD converted
 * to INR on the order); only the plan, cycle and coupon are sent from here.
 */
export async function payWithRazorpay(
  order: CheckoutOrder,
): Promise<{ error: string | null; transaction: BillingTransaction | null }> {
  const created = await postBillingAction<RazorpayOrderInfo>('/api/billing/razorpay/order', {
    plan: order.plan,
    cycle: order.cycle,
    couponCode: order.couponCode,
    expectedTotal: order.total,
  })
  if (!created.ok) return { error: gatewayErrorMessage(created.error), transaction: null }

  const outcome = await openRazorpayCheckout(created)
  if (outcome.status === 'unavailable') {
    return { error: 'Could not load the payment window. Check your connection and try again. You have not been charged.', transaction: null }
  }
  if (outcome.status === 'dismissed') {
    return {
      error: outcome.lastError
        ? `${outcome.lastError} You have not been charged.`
        : 'Payment was cancelled. You have not been charged.',
      transaction: null,
    }
  }

  const verified = await postBillingAction<{ transaction?: BillingTransaction }>('/api/billing/razorpay/verify', {
    razorpay_order_id: outcome.response.razorpay_order_id,
    razorpay_payment_id: outcome.response.razorpay_payment_id,
    razorpay_signature: outcome.response.razorpay_signature,
  })
  if (!verified.ok) {
    // The money has moved, so never tell the customer they were not charged. The webhook
    // finishes activation on its own if this confirmation call failed.
    return {
      error: `Your payment went through (ID ${outcome.response.razorpay_payment_id}) but we could not confirm it yet. Your plan will activate automatically in a few minutes. If it does not, email support@tradeneu.com with this ID.`,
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
