import type { LocalBillingAddress } from './localBillingAddress'
import type { CheckoutOrder } from '../views/subscriptionCheckout'
import { openRazorpayCheckout, type RazorpayOrderInfo } from './razorpayCheckout'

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
  creditUsed?: number
  /** The days this payment covers. */
  periodStart?: number
  periodEnd?: number
  authorizationId?: string
  invoiceNumber?: string
  status: string
  ts: number
  /** Set for gateway payments: what was actually charged, in INR minor units (paise). */
  gateway?: string
  gatewayPaymentId?: string
  gatewayOrderId?: string
  /** When the order was made, and when the customer started paying it. */
  orderedAt?: number
  startedAt?: number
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

/** A payment that is not finished, as Razorpay reported it to the server. */
export type OpenPayment = {
  orderId: string
  paymentId: string
  status: 'paid' | 'waiting' | 'failed' | 'unpaid' | 'unknown'
  reason: string
  method: string
  methodDetail: string
  amountPaise: number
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

const pause = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** Why the server did not start a payment. Nothing was charged. */
export type PayRefusal =
  | 'not_authenticated'
  | 'network_error'
  | 'fx_unavailable'
  | 'gateway_unavailable'
  | 'gateway_error'
  | 'price_changed'
  | 'premium_still_active'
  | 'earlier_payment_arrived'
  | 'payment_waiting'
  | 'window_unavailable'
  | (string & {})

export type PayResult =
  | { status: 'paid'; transaction: BillingTransaction | null }
  /** The customer closed the window and Razorpay confirmed that nobody tried to pay. */
  | { status: 'cancelled' }
  /** Failed, waiting for a bank, or not known yet. */
  | { status: 'open'; payment: OpenPayment }
  | { status: 'refused'; error: PayRefusal }

/**
 * Pays for a plan through Razorpay Checkout. The price is set by the server (USD converted
 * to INR on the order); only the plan, cycle and coupon are sent from here. Whatever the
 * payment window reports, Razorpay's own record of the order decides the result.
 */
export async function payWithRazorpay(
  order: CheckoutOrder,
  opts: { payAgain?: boolean; onConfirming?: () => void } = {},
): Promise<PayResult> {
  const created = await postBillingAction<RazorpayOrderInfo>('/api/billing/razorpay/order', {
    plan: order.plan,
    cycle: order.cycle,
    couponCode: order.couponCode,
    expectedTotal: order.total,
    payAgain: opts.payAgain === true,
  })
  if (!created.ok) return { status: 'refused', error: created.error }

  const outcome = await openRazorpayCheckout(created)
  if (outcome.status === 'unavailable') return { status: 'refused', error: 'window_unavailable' }
  opts.onConfirming?.()

  const guess: OpenPayment = {
    orderId: created.orderId,
    paymentId: '',
    status: 'unknown',
    reason: '',
    method: '',
    methodDetail: '',
    amountPaise: created.amountPaise,
    plan: order.plan,
    cycle: order.cycle,
    total: order.total,
    createdAt: Date.now(),
  }

  if (outcome.status === 'dismissed') {
    const payment = (await checkOpenPayments(created.orderId))?.[0] ?? guess
    if (payment.status === 'paid') return { status: 'paid', transaction: payment.transaction ?? null }
    if (payment.status !== 'unpaid') return { status: 'open', payment }
    return outcome.lastError
      ? { status: 'open', payment: { ...payment, status: 'failed', reason: outcome.lastError } }
      : { status: 'cancelled' }
  }

  const verified = await postBillingAction<{ transaction?: BillingTransaction }>('/api/billing/razorpay/verify', {
    razorpay_order_id: outcome.response.razorpay_order_id,
    razorpay_payment_id: outcome.response.razorpay_payment_id,
    razorpay_signature: outcome.response.razorpay_signature,
  })
  if (verified.ok) return { status: 'paid', transaction: verified.transaction ?? null }
  // The money has moved, so never report this as failed. Ask again through Razorpay's own
  // record of the order before giving up.
  for (const wait of [1500, 4000]) {
    await pause(wait)
    const payment = (await checkOpenPayments(created.orderId))?.[0]
    if (payment?.status === 'paid') return { status: 'paid', transaction: payment.transaction ?? null }
  }
  return { status: 'open', payment: { ...guess, status: 'waiting', paymentId: outcome.response.razorpay_payment_id } }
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
