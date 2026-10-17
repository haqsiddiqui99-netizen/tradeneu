import type { BillingTransaction } from './billingApi'

/**
 * Razorpay Standard Checkout (hosted). Razorpay's own window collects the card, UPI or
 * bank details, so none of that ever touches Tradeneu. The server prices the order and
 * only activates a plan after it has checked the payment with Razorpay.
 */

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js'

type RazorpaySuccess = {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

type RazorpayFailure = { error?: { description?: string } }

type RazorpayInstance = {
  open: () => void
  on: (event: 'payment.failed', handler: (response: RazorpayFailure) => void) => void
}

type RazorpayOptions = {
  key: string
  order_id: string
  amount: number
  currency: 'INR'
  name: string
  description: string
  prefill?: { email?: string }
  theme?: { color?: string }
  handler: (response: RazorpaySuccess) => void
  modal?: { ondismiss?: () => void; confirm_close?: boolean }
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance
  }
}

let scriptPromise: Promise<boolean> | null = null

/** Loads checkout.js once. Resolves false when it cannot be reached (offline, blocked). */
export function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (window.Razorpay) return Promise.resolve(true)
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise<boolean>((resolve) => {
    const script = document.createElement('script')
    script.src = CHECKOUT_SRC
    script.async = true
    script.onload = () => resolve(Boolean(window.Razorpay))
    script.onerror = () => {
      script.remove()
      scriptPromise = null
      resolve(false)
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

export type RazorpayOrderInfo = {
  orderId: string
  keyId: string
  amountPaise: number
  currency: 'INR'
  usdTotal: number
  fxRate: number
  description: string
  prefillEmail: string
}

export type RazorpayOutcome =
  | { status: 'paid'; response: RazorpaySuccess }
  | { status: 'dismissed'; lastError: string | null }
  | { status: 'unavailable' }

/** Opens the Razorpay window for a server-created order. */
export async function openRazorpayCheckout(order: RazorpayOrderInfo): Promise<RazorpayOutcome> {
  const loaded = await loadRazorpayScript()
  if (!loaded || !window.Razorpay) return { status: 'unavailable' }
  const Razorpay = window.Razorpay

  return new Promise<RazorpayOutcome>((resolve) => {
    let lastError: string | null = null
    let settled = false
    const done = (outcome: RazorpayOutcome) => {
      if (settled) return
      settled = true
      resolve(outcome)
    }
    const rzp = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amountPaise,
      currency: order.currency,
      name: 'Tradeneu',
      description: order.description,
      prefill: { email: order.prefillEmail },
      theme: { color: '#4f46e5' },
      handler: (response) => done({ status: 'paid', response }),
      modal: {
        confirm_close: true,
        ondismiss: () => done({ status: 'dismissed', lastError }),
      },
    })
    // The window stays open after a failed attempt so the customer can retry; remember the
    // reason in case they close it instead.
    rzp.on('payment.failed', (response) => {
      lastError = response.error?.description?.trim() || 'The payment did not go through.'
    })
    rzp.open()
  })
}

export type PayWithRazorpayResult = { error: string | null; transaction: BillingTransaction | null }
