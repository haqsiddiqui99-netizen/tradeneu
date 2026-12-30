import { readSessionFromRequest } from '../auth/sessionCookie.mjs'
import {
  cancelSubscription,
  changeSubscriptionCycle,
  keepSubscription,
  paidCoverage,
  pauseSubscription,
  readBillingForEmail,
  readTransactionForEmail,
  recordCheckout,
  resumeSubscription,
  saveBillingAddress,
  saveBillingAddresses,
  upgradeCredit,
} from './billingStore.mjs'
import { invoiceNumberFor, renderInvoicePdf } from './invoicePdf.mjs'
import { checkOneOrder, checkOpenOrders } from './orderCheck.mjs'
import { planLabel, quotePlan } from './planCatalog.mjs'
import { capturePayment } from './paymentProcessor.mjs'
import {
  captureRazorpayPayment,
  createRazorpayOrder,
  describePayment,
  fetchRazorpayPayment,
  getUsdInrRate,
  markOrderPaid,
  noteOrderState,
  razorpayConfig,
  readPendingOrder,
  savePendingOrder,
  usdToPaise,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from './razorpay.mjs'

/**
 * The built-in checkout is a demo: it activates a plan without taking any payment. It must
 * never be reachable in production, and it is switched off whenever a real gateway
 * (Razorpay) is configured. It is only enabled outside production without a gateway, or
 * when explicitly forced on for staging with ALLOW_DEMO_CHECKOUT=1.
 */
function demoCheckoutEnabled() {
  if (String(process.env.ALLOW_DEMO_CHECKOUT || '').trim() === '1') return true
  if (razorpayConfig()) return false
  return process.env.NODE_ENV !== 'production'
}

const ORDER_ID_RE = /^order_[A-Za-z0-9]{8,40}$/
const PAYMENT_ID_RE = /^pay_[A-Za-z0-9]{8,40}$/

/**
 * Confirms a Razorpay payment with Razorpay itself and, only then, activates the plan.
 * Shared by the browser callback and the webhook; safe to run twice for one payment
 * (recordCheckout is idempotent on the payment id).
 */
async function settleRazorpayPayment(cfg, dataDir, orderId, paymentId, expectedEmail) {
  let payment
  try {
    payment = await fetchRazorpayPayment(cfg, paymentId)
  } catch (e) {
    console.warn('[razorpay] payment lookup failed:', e?.message || e)
    return { ok: false, error: 'gateway_error', retryable: true }
  }
  if (payment?.order_id !== orderId || payment?.currency !== 'INR') {
    return { ok: false, error: 'order_mismatch' }
  }

  // Our own record of what was asked for. If it was lost (e.g. a wiped disk) fall back to
  // the notes we attached to the order; they came back from Razorpay's authenticated API.
  const stored = readPendingOrder(dataDir, orderId)
  const notes = payment.notes && typeof payment.notes === 'object' ? payment.notes : {}
  const pending = stored ?? {
    email: String(notes.email || '').trim().toLowerCase(),
    plan: String(notes.plan || ''),
    cycle: String(notes.cycle || ''),
    couponCode: notes.coupon ? String(notes.coupon) : null,
    amountPaise: Number(payment.amount),
    fxRate: Number(notes.fxRate) || 0,
    credit: { used: Number(notes.creditUsed) || 0, left: Number(notes.creditLeft) || 0 },
  }
  if (!pending.email) return { ok: false, error: 'unknown_order' }
  if (expectedEmail && pending.email !== String(expectedEmail).trim().toLowerCase()) {
    return { ok: false, error: 'order_mismatch' }
  }
  if (Number(payment.amount) !== Number(pending.amountPaise)) return { ok: false, error: 'amount_mismatch' }

  try {
    if (payment.status === 'authorized') {
      payment = await captureRazorpayPayment(cfg, paymentId, Number(pending.amountPaise))
    }
  } catch (e) {
    console.warn('[razorpay] capture failed:', e?.message || e)
    return { ok: false, error: 'gateway_error', retryable: true }
  }
  if (payment.status !== 'captured') return { ok: false, error: 'payment_not_captured' }

  const described = describePayment(payment)
  const result = recordCheckout(dataDir, pending.email, {
    plan: pending.plan,
    cycle: pending.cycle,
    couponCode: pending.couponCode ?? null,
    method: described.method,
    methodDetail: described.detail,
    authorizationId: paymentId,
    idempotencyKey: `rzp:${paymentId}`,
    credit: pending.credit ?? { used: 0, left: 0 },
    gateway: {
      provider: 'razorpay',
      orderId,
      paymentId,
      currency: 'INR',
      amountMinor: Number(payment.amount),
      fxRate: Number(pending.fxRate) || 0,
      orderedAt: Number(pending.createdAt) || 0,
      startedAt: (Number(payment.created_at) || 0) * 1000,
    },
  })
  if (result.ok) markOrderPaid(dataDir, orderId, paymentId)
  // The money is in but could not be written down: worth another try.
  if (result.error === 'persist_failed') return { ...result, retryable: true }
  return result
}

export function mountBillingRoutes(app, { dataDir }) {
  /** Premium is already paid for, so buying Ultra now would only take features away. */
  function isDowngrade(email, plan) {
    return plan === 'intermediate' && paidCoverage(dataDir, email)?.plan === 'pro'
  }

  function requireEmail(req, res) {
    const session = readSessionFromRequest(req)
    if (!session?.email) {
      res.status(401).json({ ok: false, error: 'not_authenticated' })
      return null
    }
    return session.email
  }

  function orderCheckContext(cfg) {
    return { cfg, dataDir, settle: (orderId, paymentId) => settleRazorpayPayment(cfg, dataDir, orderId, paymentId, null) }
  }

  app.get('/api/billing/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    res.json({ ok: true, ...readBillingForEmail(dataDir, email) })
  })

  app.post('/api/billing/checkout-complete', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    if (!demoCheckoutEnabled()) {
      res.status(403).json({ ok: false, error: 'payments_unavailable' })
      return
    }
    const body = req.body ?? {}
    if (isDowngrade(email, body.plan)) {
      res.status(409).json({ ok: false, error: 'premium_still_active' })
      return
    }
    const captured = capturePayment({ method: body.method, instrument: body.instrument })
    if (!captured.ok) {
      res.status(400).json(captured)
      return
    }
    const result = recordCheckout(dataDir, email, {
      plan: body.plan,
      cycle: body.cycle,
      couponCode: body.couponCode ?? null,
      method: body.method ?? 'card',
      authorizationId: captured.authorizationId,
      methodDetail: captured.methodDetail,
      idempotencyKey: body.idempotencyKey,
    })
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json({ ok: true, subscription: result.subscription, transaction: result.transaction })
  })

  // What the browser needs to choose between Razorpay and the dev-only demo checkout.
  app.get('/api/billing/gateway', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const cfg = razorpayConfig()
    if (!cfg) {
      res.json({ ok: true, razorpay: null, demoCheckout: demoCheckoutEnabled() })
      return
    }
    const fx = await getUsdInrRate()
    res.json({
      ok: true,
      razorpay: { keyId: cfg.keyId, testMode: cfg.testMode },
      fx: fx ? { currency: 'INR', rate: fx.rate } : null,
      demoCheckout: demoCheckoutEnabled(),
    })
  })

  // Prices the plan in USD, converts to INR at a rate locked on the order, and opens a
  // Razorpay order. The amount is entirely server-derived.
  app.post('/api/billing/razorpay/order', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const cfg = razorpayConfig()
    if (!cfg) {
      res.status(503).json({ ok: false, error: 'gateway_unavailable' })
      return
    }
    const body = req.body ?? {}
    const plan = String(body.plan || '')
    const cycle = String(body.cycle || '')
    // Nobody should pay twice because the first payment is slow.
    if (body.payAgain !== true) {
      const earlier = await checkOpenOrders(orderCheckContext(cfg), email)
      if (earlier.some((row) => row.status === 'paid')) {
        res.status(409).json({ ok: false, error: 'earlier_payment_arrived' })
        return
      }
      if (earlier.some((row) => row.status === 'waiting')) {
        res.status(409).json({ ok: false, error: 'payment_waiting' })
        return
      }
    }
    if (isDowngrade(email, plan)) {
      res.status(409).json({ ok: false, error: 'premium_still_active' })
      return
    }
    const quote = quotePlan(plan, cycle, body.couponCode, plan === 'pro' ? upgradeCredit(dataDir, email) : 0)
    if (!quote) {
      res.status(400).json({ ok: false, error: 'invalid_plan' })
      return
    }
    // Never charge a price other than the one on screen.
    if (body.expectedTotal !== undefined && Math.abs(Number(body.expectedTotal) - quote.total) > 0.005) {
      res.status(409).json({ ok: false, error: 'price_changed' })
      return
    }
    const fx = await getUsdInrRate()
    if (!fx) {
      res.status(503).json({ ok: false, error: 'fx_unavailable' })
      return
    }
    const amountPaise = usdToPaise(quote.total, fx.rate)
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      res.status(400).json({ ok: false, error: 'invalid_amount' })
      return
    }
    try {
      const order = await createRazorpayOrder(cfg, {
        amountPaise,
        receipt: `tn_${Date.now().toString(36)}`,
        notes: {
          email,
          plan,
          cycle,
          coupon: quote.couponCode || '',
          usdTotal: String(quote.total),
          fxRate: String(fx.rate),
          creditUsed: String(quote.creditUsed),
          creditLeft: String(quote.creditLeft),
        },
      })
      savePendingOrder(dataDir, order.id, {
        email: email.trim().toLowerCase(),
        plan,
        cycle,
        couponCode: quote.couponCode,
        usdTotal: quote.total,
        amountPaise,
        fxRate: fx.rate,
        credit: { used: quote.creditUsed, left: quote.creditLeft },
      })
      res.json({
        ok: true,
        orderId: order.id,
        keyId: cfg.keyId,
        amountPaise,
        currency: 'INR',
        usdTotal: quote.total,
        fxRate: fx.rate,
        description: `${planLabel(plan)} · ${cycle}`,
        prefillEmail: email,
      })
    } catch (e) {
      console.warn('[razorpay] order create failed:', e?.message || e)
      res.status(502).json({ ok: false, error: 'gateway_error' })
    }
  })

  // Browser callback after Razorpay Checkout succeeds. The signature proves the ids came
  // from Razorpay; settleRazorpayPayment then confirms the payment with Razorpay directly.
  app.post('/api/billing/razorpay/verify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const cfg = razorpayConfig()
    if (!cfg) {
      res.status(503).json({ ok: false, error: 'gateway_unavailable' })
      return
    }
    const body = req.body ?? {}
    const orderId = String(body.razorpay_order_id || '')
    const paymentId = String(body.razorpay_payment_id || '')
    const signature = String(body.razorpay_signature || '')
    if (!ORDER_ID_RE.test(orderId) || !PAYMENT_ID_RE.test(paymentId)) {
      res.status(400).json({ ok: false, error: 'invalid_payment' })
      return
    }
    if (!verifyPaymentSignature(cfg, orderId, paymentId, signature)) {
      res.status(400).json({ ok: false, error: 'bad_signature' })
      return
    }
    const result = await settleRazorpayPayment(cfg, dataDir, orderId, paymentId, email)
    if (!result.ok) {
      res.status(result.retryable ? 502 : 400).json({ ok: false, error: result.error })
      return
    }
    res.json({ ok: true, subscription: result.subscription, transaction: result.transaction })
  })

  // What really happened to an unfinished payment. With an orderId: that order. Without:
  // every recent order of this account that is not paid yet.
  app.post('/api/billing/razorpay/check', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const cfg = razorpayConfig()
    if (!cfg) {
      res.json({ ok: true, payments: [] })
      return
    }
    const orderId = String(req.body?.orderId || '')
    if (!orderId) {
      res.json({ ok: true, payments: await checkOpenOrders(orderCheckContext(cfg), email) })
      return
    }
    const payment = ORDER_ID_RE.test(orderId) ? await checkOneOrder(orderCheckContext(cfg), email, orderId) : null
    if (!payment) {
      res.status(404).json({ ok: false, error: 'unknown_order' })
      return
    }
    res.json({ ok: true, payments: [payment] })
  })

  // Server-to-server confirmation. Covers the customer closing the tab after paying.
  // Needs the raw body (captured in historicGoldApi.mjs) to check the signature.
  app.post('/api/billing/razorpay/webhook', async (req, res) => {
    const cfg = razorpayConfig()
    if (!cfg || !cfg.webhookSecret) {
      res.status(503).json({ ok: false, error: 'webhook_unavailable' })
      return
    }
    const signature = String(req.get('x-razorpay-signature') || '')
    if (!verifyWebhookSignature(cfg, req.rawBody, signature)) {
      res.status(400).json({ ok: false, error: 'bad_signature' })
      return
    }
    const event = String(req.body?.event || '')
    if (event === 'payment.captured' || event === 'order.paid') {
      const payment = req.body?.payload?.payment?.entity
      const orderId = String(payment?.order_id || '')
      const paymentId = String(payment?.id || '')
      if (ORDER_ID_RE.test(orderId) && PAYMENT_ID_RE.test(paymentId)) {
        const result = await settleRazorpayPayment(cfg, dataDir, orderId, paymentId, null)
        // A transient failure asks Razorpay to retry; anything else is final.
        if (!result.ok && result.retryable) {
          res.status(500).json({ ok: false, error: result.error })
          return
        }
        if (!result.ok) console.warn('[razorpay] webhook not applied:', result.error, orderId)
      }
    }
    if (event === 'payment.failed') {
      const payment = req.body?.payload?.payment?.entity
      const orderId = String(payment?.order_id || '')
      if (ORDER_ID_RE.test(orderId)) {
        noteOrderState(dataDir, orderId, {
          status: 'failed',
          paymentId: String(payment?.id || ''),
          reason: String(payment?.error_description || '').trim().slice(0, 200),
        })
      }
    }
    res.json({ ok: true })
  })

  app.get('/api/billing/invoices/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const tx = readTransactionForEmail(dataDir, email, req.params.id)
    if (!tx) {
      res.status(404).json({ ok: false, error: 'invoice_not_found' })
      return
    }
    const billing = readBillingForEmail(dataDir, email)
    const address = billing.address
    const details = billing.addresses?.[0]
    const billedAddress = [address?.line1, address?.line2, address?.city, address?.region, address?.postalCode, address?.country]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(', ')
    const pdf = renderInvoicePdf({
      ...tx,
      planLabel: planLabel(tx.plan),
      billedName: address?.fullName || '',
      billedAddress,
      billedCompany: details?.company || '',
      billedMobile: details?.mobile || '',
      billedTaxId: details?.taxId || '',
      billedEmail: details?.email || email,
    })
    const filename = `${invoiceNumberFor(tx)}.pdf`
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(Buffer.from(pdf))
  })

  app.post('/api/billing/change-cycle', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const cycle = String(req.body?.cycle || '')
    const result = changeSubscriptionCycle(dataDir, email, cycle)
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })

  app.post('/api/billing/pause', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const rawMonths = req.body?.months
    const months =
      rawMonths === null || rawMonths === undefined || rawMonths === '' || Number(rawMonths) === 0
        ? null
        : Number(rawMonths)
    const result = pauseSubscription(dataDir, email, months)
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })

  app.post('/api/billing/resume', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const result = resumeSubscription(dataDir, email)
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })

  app.post('/api/billing/keep', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const result = keepSubscription(dataDir, email)
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })

  app.post('/api/billing/cancel', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const result = cancelSubscription(dataDir, email)
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })

  app.post('/api/billing/addresses', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const result = saveBillingAddresses(dataDir, email, req.body?.addresses)
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })

  app.post('/api/billing/address', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const email = requireEmail(req, res)
    if (!email) return
    const body = req.body ?? {}
    const result = saveBillingAddress(dataDir, email, {
      fullName: body.fullName,
      line1: body.line1,
      line2: body.line2,
      city: body.city,
      region: body.region,
      postalCode: body.postalCode,
      country: body.country,
    })
    if (!result.ok) {
      res.status(400).json(result)
      return
    }
    res.json(result)
  })
}
