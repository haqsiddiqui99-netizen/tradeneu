import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

/**
 * Razorpay hosted checkout, server side.
 *
 * Plan prices stay in USD. Razorpay settles UPI and net banking in INR only, so the
 * server converts the USD total to INR when the order is created and locks the rate on
 * that order. The browser never supplies an amount: the server prices the plan, converts
 * it, and only trusts a payment after the HMAC signature (or webhook) checks out.
 *
 * Env (never commit real values):
 *   RAZORPAY_KEY_ID          public key id (also sent to the browser)
 *   RAZORPAY_KEY_SECRET      secret, server only
 *   RAZORPAY_WEBHOOK_SECRET  secret set on the webhook in the Razorpay dashboard
 *   USD_INR_RATE             optional fixed rate, e.g. 88.5 (skips the live lookup)
 *   USD_INR_MARKUP_PCT       optional markup on the live rate, default 0
 */

const API_BASE = 'https://api.razorpay.com/v1'
const ORDERS_FILE = 'razorpay-orders.json'
const RATE_TTL_MS = 60 * 60 * 1000
const RATE_STALE_OK_MS = 24 * 60 * 60 * 1000
const MAX_PENDING_ORDERS = 2000

export function razorpayConfig() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim()
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim()
  if (!keyId || !keySecret) return null
  return {
    keyId,
    keySecret,
    webhookSecret: String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim(),
    testMode: keyId.startsWith('rzp_test_'),
  }
}

export function razorpayEnabled() {
  return razorpayConfig() !== null
}

function authHeader(cfg) {
  return `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64')}`
}

function safeEqualHex(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8')
  const y = Buffer.from(String(b || ''), 'utf8')
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y)
}

/** Checkout success signature: HMAC-SHA256(order_id|payment_id) with the key secret. */
export function verifyPaymentSignature(cfg, orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', cfg.keySecret).update(`${orderId}|${paymentId}`).digest('hex')
  return safeEqualHex(expected, signature)
}

/** Webhook signature: HMAC-SHA256 of the raw request body with the webhook secret. */
export function verifyWebhookSignature(cfg, rawBody, signature) {
  if (!cfg.webhookSecret || !rawBody) return false
  const expected = crypto.createHmac('sha256', cfg.webhookSecret).update(rawBody).digest('hex')
  return safeEqualHex(expected, signature)
}

// ---------------------------------------------------------------------------
// USD -> INR
// ---------------------------------------------------------------------------

let rateCache = null

function markupFactor() {
  const pct = Number(process.env.USD_INR_MARKUP_PCT || 0)
  return Number.isFinite(pct) && pct > 0 && pct < 20 ? 1 + pct / 100 : 1
}

async function fetchLiveRate() {
  const res = await fetch('https://open.er-api.com/v6/latest/USD', {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(`fx_http_${res.status}`)
  const body = await res.json()
  const inr = Number(body?.rates?.INR)
  if (!Number.isFinite(inr) || inr < 30 || inr > 300) throw new Error('fx_bad_rate')
  return inr
}

/** @returns {Promise<{ rate: number, source: 'env'|'live'|'stale' } | null>} */
export async function getUsdInrRate() {
  const fixed = Number(process.env.USD_INR_RATE || 0)
  if (Number.isFinite(fixed) && fixed > 30 && fixed < 300) return { rate: round4(fixed), source: 'env' }

  const now = Date.now()
  if (rateCache && now - rateCache.at < RATE_TTL_MS) return { rate: rateCache.rate, source: 'live' }
  try {
    const live = round4(await fetchLiveRate() * markupFactor())
    rateCache = { rate: live, at: now }
    return { rate: live, source: 'live' }
  } catch (e) {
    console.warn('[razorpay] FX lookup failed:', e?.message || e)
    if (rateCache && now - rateCache.at < RATE_STALE_OK_MS) return { rate: rateCache.rate, source: 'stale' }
    return null
  }
}

function round4(n) {
  return Math.round(n * 10_000) / 10_000
}

/** USD total (dollars) -> INR paise at a locked rate. Rounds to the nearest paisa. */
export function usdToPaise(usdTotal, rate) {
  return Math.round(Number(usdTotal) * Number(rate) * 100)
}

// ---------------------------------------------------------------------------
// Razorpay REST
// ---------------------------------------------------------------------------

async function rzpFetch(cfg, method, pathname, body) {
  const res = await fetch(`${API_BASE}${pathname}`, {
    method,
    headers: {
      Authorization: authHeader(cfg),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    const desc = json?.error?.description || `razorpay_http_${res.status}`
    const err = new Error(desc)
    err.status = res.status
    throw err
  }
  return json
}

export function createRazorpayOrder(cfg, { amountPaise, receipt, notes }) {
  return rzpFetch(cfg, 'POST', '/orders', {
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes,
  })
}

export function fetchRazorpayPayment(cfg, paymentId) {
  return rzpFetch(cfg, 'GET', `/payments/${encodeURIComponent(paymentId)}`)
}

/** Every try to pay one order, as Razorpay sees it now. */
export async function fetchRazorpayOrderPayments(cfg, orderId) {
  const list = await rzpFetch(cfg, 'GET', `/orders/${encodeURIComponent(orderId)}/payments`)
  return Array.isArray(list?.items) ? list.items : []
}

export function captureRazorpayPayment(cfg, paymentId, amountPaise) {
  return rzpFetch(cfg, 'POST', `/payments/${encodeURIComponent(paymentId)}/capture`, {
    amount: amountPaise,
    currency: 'INR',
  })
}

/** Short, invoice-friendly description of how the customer paid. */
export function describePayment(payment) {
  const method = String(payment?.method || '')
  if (method === 'card') {
    const network = String(payment?.card?.network || '').trim()
    const last4 = String(payment?.card?.last4 || '').trim()
    const kind = payment?.card?.type === 'debit' ? 'debit' : 'card'
    return {
      method: kind === 'debit' ? 'debit' : 'card',
      detail: `${network ? `${network} ` : ''}•••• ${last4}`.trim(),
    }
  }
  if (method === 'upi') return { method: 'upi', detail: String(payment?.vpa || '').slice(0, 80) }
  if (method === 'netbanking') return { method: 'netbanking', detail: String(payment?.bank || '').slice(0, 40) }
  return { method: method || 'card', detail: '' }
}

// ---------------------------------------------------------------------------
// Pending orders (what we asked Razorpay to charge, and for whom)
// ---------------------------------------------------------------------------

function ordersPath(dataDir) {
  return path.join(dataDir, 'billing', ORDERS_FILE)
}

function readOrders(dataDir) {
  try {
    const p = ordersPath(dataDir)
    if (!fs.existsSync(p)) return {}
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function writeOrders(dataDir, map) {
  const entries = Object.entries(map)
  if (entries.length > MAX_PENDING_ORDERS) {
    entries.sort((a, b) => Number(a[1]?.createdAt || 0) - Number(b[1]?.createdAt || 0))
    map = Object.fromEntries(entries.slice(entries.length - MAX_PENDING_ORDERS))
  }
  const p = ordersPath(dataDir)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, `${JSON.stringify(map, null, 2)}\n`, 'utf8')
}

export function savePendingOrder(dataDir, orderId, record) {
  const map = readOrders(dataDir)
  map[orderId] = { ...record, createdAt: Date.now() }
  writeOrders(dataDir, map)
}

export function readPendingOrder(dataDir, orderId) {
  return readOrders(dataDir)[orderId] ?? null
}

export function markOrderPaid(dataDir, orderId, paymentId) {
  const map = readOrders(dataDir)
  if (!map[orderId]) return
  map[orderId] = { ...map[orderId], status: 'paid', reason: '', paymentId, paidAt: Date.now() }
  writeOrders(dataDir, map)
}

/** Remembers what Razorpay last said about an unpaid order. A paid order never changes back. */
export function noteOrderState(dataDir, orderId, state) {
  const map = readOrders(dataDir)
  if (!map[orderId] || map[orderId].paidAt) return
  map[orderId] = { ...map[orderId], ...state, checkedAt: Date.now() }
  writeOrders(dataDir, map)
}

/** Hands one account's orders to another key. */
export function moveOrders(dataDir, from, to) {
  const map = readOrders(dataDir)
  let moved = false
  for (const row of Object.values(map)) {
    if (row?.email !== from) continue
    row.email = to
    moved = true
  }
  if (moved) writeOrders(dataDir, map)
}

/** One account's orders, newest first. */
export function listOrdersForEmail(dataDir, email) {
  const key = String(email || '').trim().toLowerCase()
  return Object.entries(readOrders(dataDir))
    .filter(([, row]) => row?.email === key)
    .map(([orderId, row]) => ({ ...row, orderId }))
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
}
