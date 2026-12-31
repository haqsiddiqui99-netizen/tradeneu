import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { BILLING_CYCLES, PAID_PLANS, cycleDays, planLabel, planMrr, quotePlan } from './planCatalog.mjs'

const BILLING_DIR = 'billing'
const SUBSCRIPTIONS_FILE = 'subscriptions.json'
const TRANSACTIONS_FILE = 'transactions.jsonl'
const ADDRESSES_FILE = 'addresses.json'
const MAX_TX_READ_BYTES = 512 * 1024

function billingDir(dataDir) {
  return path.join(dataDir, BILLING_DIR)
}

function subscriptionsPath(dataDir) {
  return path.join(billingDir(dataDir), SUBSCRIPTIONS_FILE)
}

function transactionsPath(dataDir) {
  return path.join(billingDir(dataDir), TRANSACTIONS_FILE)
}

function addressesPath(dataDir) {
  return path.join(billingDir(dataDir), ADDRESSES_FILE)
}

function newId(prefix) {
  if (typeof crypto.randomUUID === 'function') return `${prefix}-${crypto.randomUUID()}`
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    return parsed ?? fallback
  } catch {
    return fallback
  }
}

function writeJsonFile(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
}

/** @param {string} dataDir */
export function readSubscriptionsMap(dataDir) {
  const raw = readJsonFile(subscriptionsPath(dataDir), {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return raw
}

/** @param {string} dataDir @param {Record<string, object>} map */
function writeSubscriptionsMap(dataDir, map) {
  writeJsonFile(subscriptionsPath(dataDir), map)
}

/** @param {string} dataDir */
function readAddressesMap(dataDir) {
  const raw = readJsonFile(addressesPath(dataDir), {})
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return raw
}

/** @param {string} dataDir @param {Record<string, object>} map */
function writeAddressesMap(dataDir, map) {
  writeJsonFile(addressesPath(dataDir), map)
}

/** @param {string} dataDir @param {{ limit?: number, since?: number }} opts */
export function readTransactions(dataDir, opts = {}) {
  const filePath = transactionsPath(dataDir)
  if (!fs.existsSync(filePath)) return []
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500)
  const since = opts.since ?? 0
  try {
    const stat = fs.statSync(filePath)
    const start = Math.max(0, stat.size - MAX_TX_READ_BYTES)
    const fd = fs.openSync(filePath, 'r')
    let text
    try {
      const buf = Buffer.alloc(stat.size - start)
      fs.readSync(fd, buf, 0, buf.length, start)
      text = buf.toString('utf8')
    } finally {
      fs.closeSync(fd)
    }
    const lines = text.split('\n').filter((l) => l.trim())
    if (start > 0 && lines.length) lines.shift()
    const rows = []
    for (let i = lines.length - 1; i >= 0 && rows.length < limit; i--) {
      try {
        const row = JSON.parse(lines[i])
        if (!row || typeof row !== 'object') continue
        if (since && typeof row.ts === 'number' && row.ts < since) continue
        rows.push(row)
      } catch {
        /* skip */
      }
    }
    return rows
  } catch {
    return []
  }
}

const DAY_MS = 86_400_000
const PAUSE_MONTH_DAYS = 30

/** When the time already paid for runs out. 0 when the record has no end date. */
function paidUntilOf(sub) {
  if (!sub) return 0
  if (sub.status === 'paused' && Number(sub.accessUntil || 0) > 0) return Number(sub.accessUntil)
  return Number(sub.currentPeriodEnd || 0)
}

/**
 * The subscription as it stands at `now`. Every payment is a one-time charge, so a plan
 * ends when its paid time ends, whether or not the trader asked to cancel. Nothing turns
 * it back on except another payment.
 * @param {object | null} sub @param {number} now
 */
export function currentSubscription(sub, now = Date.now()) {
  if (!sub || (sub.status !== 'active' && sub.status !== 'paused')) return sub ?? null
  const until = paidUntilOf(sub)
  if (!until || now < until) return sub
  return {
    ...sub,
    status: 'canceled',
    canceledAt: until,
    cancelAtPeriodEnd: false,
    pausedAt: null,
    resumeAt: null,
    accessUntil: null,
    updatedAt: now,
  }
}

/**
 * Applies an ending that is due and stores it. Persists only when something changed.
 * @param {string} dataDir @param {string} key @param {object | null} sub
 */
function settleSubscription(dataDir, key, sub) {
  if (!sub) return null
  const next = currentSubscription(sub)
  if (next !== sub) {
    const subs = readSubscriptionsMap(dataDir)
    subs[key] = next
    writeSubscriptionsMap(dataDir, subs)
  }
  return next
}

/** Plan and end date of the time already paid for, or null when nothing is running. */
export function paidCoverage(dataDir, email, now = Date.now()) {
  const key = String(email || '').trim().toLowerCase()
  const sub = currentSubscription(readSubscriptionsMap(dataDir)[key] ?? null, now)
  if (!sub || !PAID_PLANS.has(sub.plan)) return null
  if (sub.status !== 'active' && sub.status !== 'paused') return null
  const until = paidUntilOf(sub)
  return until > now ? { plan: sub.plan, until } : null
}

/** Every payment of one account, newest first. Reads the whole file, unlike readTransactions. */
function readPaymentsForEmail(dataDir, key) {
  const filePath = transactionsPath(dataDir)
  if (!fs.existsSync(filePath)) return []
  const rows = []
  for (const line of fs.readFileSync(filePath, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const row = JSON.parse(line)
      if (row?.status === 'paid' && String(row.email || '').trim().toLowerCase() === key) rows.push(row)
    } catch {
      /* skip */
    }
  }
  return rows.reverse()
}

/**
 * What the unused days of Ultra (today included, as the page counts them) are worth towards Premium, before tax. The newest
 * payments cover the last days, so they are walked backwards at the price paid for each.
 * @param {string} dataDir @param {string} email
 */
export function upgradeCredit(dataDir, email, now = Date.now()) {
  const key = String(email || '').trim().toLowerCase()
  const covered = paidCoverage(dataDir, key, now)
  if (covered?.plan !== 'intermediate') return 0
  let days = Math.ceil((covered.until - now) / DAY_MS)
  let credit = 0
  for (const tx of readPaymentsForEmail(dataDir, key)) {
    if (days <= 0) break
    if (tx.plan !== 'intermediate') continue
    const span = cycleDays(tx.cycle)
    const take = Math.min(days, span)
    credit += ((Number(tx.amount) || 0) * take) / span
    days -= take
  }
  return Math.floor(credit * 100) / 100
}

/** @param {string} dataDir @param {string} email */
export function readBillingForEmail(dataDir, email) {
  const key = String(email || '')
    .trim()
    .toLowerCase()
  if (!key) return { subscription: null, transactions: [], address: null, addresses: null, upgradeCredit: 0 }

  const subscription = settleSubscription(dataDir, key, readSubscriptionsMap(dataDir)[key] ?? null)
  // The whole file, so other customers' payments never push this account's invoices out.
  const transactions = readPaymentsForEmail(dataDir, key).slice(0, 500)
  const { address, addresses } = readBillingAddresses(dataDir, key)
  return { subscription, transactions, address, addresses, upgradeCredit: upgradeCredit(dataDir, key) }
}

/** Longer prepaid cycles are charged through checkout, not this free switch. */
const CYCLE_RANK = { monthly: 0, quarterly: 1, yearly: 2 }

/**
 * Picks a shorter billing cycle for the next payment. The time already paid for does not
 * move. A longer cycle is refused so it has to be paid.
 * @param {string} dataDir @param {string} email @param {string} cycle
 */
export function changeSubscriptionCycle(dataDir, email, cycle) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }
  if (!BILLING_CYCLES.has(cycle)) return { ok: false, error: 'invalid_cycle' }

  const subs = readSubscriptionsMap(dataDir)
  const sub = settleSubscription(dataDir, key, subs[key] ?? null)
  if (!sub || !PAID_PLANS.has(sub.plan)) return { ok: false, error: 'no_subscription' }
  if (sub.status !== 'active') return { ok: false, error: 'not_active' }
  if ((CYCLE_RANK[cycle] ?? 0) > (CYCLE_RANK[sub.cycle] ?? 0)) return { ok: false, error: 'payment_required' }

  const now = Date.now()
  subs[key] = {
    ...sub,
    cycle,
    mrr: planMrr(sub.plan, cycle),
    cancelAtPeriodEnd: false,
    cancelRequestedAt: null,
    updatedAt: now,
  }
  writeSubscriptionsMap(dataDir, subs)
  return { ok: true, subscription: subs[key] }
}

/**
 * Marks the plan as paused. The time already paid for stays available (`accessUntil`) and
 * the plan ends after it. The app no longer offers this; it stays for older open pages.
 * @param {string} dataDir @param {string} email @param {number | null} months
 */
export function pauseSubscription(dataDir, email, months = null) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }
  const span = months === null || months === undefined || months === 0 ? null : Number(months)
  if (span !== null && span !== 1 && span !== 2 && span !== 3) return { ok: false, error: 'invalid_pause' }

  const subs = readSubscriptionsMap(dataDir)
  const sub = settleSubscription(dataDir, key, subs[key] ?? null)
  if (!sub || !PAID_PLANS.has(sub.plan)) return { ok: false, error: 'no_subscription' }
  if (sub.status === 'canceled') return { ok: false, error: 'canceled' }
  if (sub.status !== 'active' && sub.status !== 'paused') return { ok: false, error: 'not_active' }

  const now = Date.now()
  const paidUntil = Number(sub.currentPeriodEnd || 0) > now ? Number(sub.currentPeriodEnd) : now
  const accessUntil = sub.status === 'paused' && Number(sub.accessUntil || 0) > 0 ? Number(sub.accessUntil) : paidUntil
  subs[key] = {
    ...sub,
    status: 'paused',
    pausedAt: sub.pausedAt || now,
    accessUntil,
    resumeAt: span === null ? null : accessUntil + span * PAUSE_MONTH_DAYS * DAY_MS,
    cancelAtPeriodEnd: false,
    cancelRequestedAt: null,
    updatedAt: now,
  }
  writeSubscriptionsMap(dataDir, subs)
  return { ok: true, subscription: subs[key] }
}

/** @param {string} dataDir @param {string} email */
export function resumeSubscription(dataDir, email) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }

  const subs = readSubscriptionsMap(dataDir)
  const sub = settleSubscription(dataDir, key, subs[key] ?? null)
  if (!sub || !PAID_PLANS.has(sub.plan)) return { ok: false, error: 'no_subscription' }
  if (sub.status !== 'paused') return { ok: false, error: 'not_paused' }

  const now = Date.now()
  // Still paused means the paid time is still running: once it is over the plan has ended.
  subs[key] = {
    ...sub,
    status: 'active',
    pausedAt: null,
    resumeAt: null,
    accessUntil: null,
    currentPeriodEnd: paidUntilOf(sub),
    updatedAt: now,
  }
  writeSubscriptionsMap(dataDir, subs)
  return { ok: true, subscription: subs[key] }
}

/**
 * Ends renewal at the end of the time already paid for. Access stays until
 * `currentPeriodEnd`; the plan becomes canceled on the next read after that.
 * @param {string} dataDir @param {string} email
 */
export function cancelSubscription(dataDir, email) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }

  const subs = readSubscriptionsMap(dataDir)
  const sub = settleSubscription(dataDir, key, subs[key] ?? null)
  if (!sub || !PAID_PLANS.has(sub.plan)) return { ok: false, error: 'no_subscription' }
  if (sub.status === 'canceled') return { ok: false, error: 'already_canceled' }
  if (sub.status === 'active' && sub.cancelAtPeriodEnd) return { ok: false, error: 'already_canceling' }

  const now = Date.now()
  if (sub.status === 'paused') {
    const accessUntil = Number(sub.accessUntil || 0)
    if (accessUntil > now) {
      subs[key] = {
        ...sub,
        status: 'active',
        cancelAtPeriodEnd: true,
        cancelRequestedAt: now,
        currentPeriodEnd: accessUntil,
        pausedAt: null,
        resumeAt: null,
        accessUntil: null,
        updatedAt: now,
      }
      writeSubscriptionsMap(dataDir, subs)
      return { ok: true, subscription: subs[key] }
    }
    subs[key] = { ...sub, status: 'canceled', canceledAt: now, cancelAtPeriodEnd: false, updatedAt: now }
    writeSubscriptionsMap(dataDir, subs)
    return { ok: true, subscription: subs[key] }
  }
  if (sub.status !== 'active') return { ok: false, error: 'not_active' }

  subs[key] = { ...sub, cancelAtPeriodEnd: true, cancelRequestedAt: now, updatedAt: now }
  writeSubscriptionsMap(dataDir, subs)
  return { ok: true, subscription: subs[key] }
}

/** Clears a pending end-of-period cancellation so the plan renews again. */
export function keepSubscription(dataDir, email) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }

  const subs = readSubscriptionsMap(dataDir)
  const sub = settleSubscription(dataDir, key, subs[key] ?? null)
  if (!sub || !PAID_PLANS.has(sub.plan)) return { ok: false, error: 'no_subscription' }
  if (sub.status !== 'active' || !sub.cancelAtPeriodEnd) return { ok: false, error: 'not_canceling' }

  subs[key] = { ...sub, cancelAtPeriodEnd: false, cancelRequestedAt: null, updatedAt: Date.now() }
  writeSubscriptionsMap(dataDir, subs)
  return { ok: true, subscription: subs[key] }
}

/**
 * @param {string} dataDir @param {string} email
 * @param {{ fullName?: string, line1?: string, line2?: string, city?: string, region?: string, postalCode?: string, country?: string }} address
 */
export function saveBillingAddress(dataDir, email, address) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }

  const clean = {
    fullName: String(address?.fullName || '').trim().slice(0, 120),
    line1: String(address?.line1 || '').trim().slice(0, 160),
    line2: String(address?.line2 || '').trim().slice(0, 160),
    city: String(address?.city || '').trim().slice(0, 100),
    region: String(address?.region || '').trim().slice(0, 100),
    postalCode: String(address?.postalCode || '').trim().slice(0, 20),
    country: String(address?.country || '').trim().slice(0, 100),
    updatedAt: Date.now(),
  }
  if (!clean.fullName || !clean.line1 || !clean.city || !clean.postalCode || !clean.country) {
    return { ok: false, error: 'incomplete_address' }
  }

  const map = readAddressesMap(dataDir)
  const list = readBillingAddresses(dataDir, key).addresses ?? []
  const { updatedAt: _at, ...parts } = clean
  const first = cleanBillingAddress({ ...list[0], ...parts, name: clean.fullName, address: '' }, 0)
  map[key] = { ...clean, list: [first, ...list.slice(1)] }
  writeAddressesMap(dataDir, map)
  return { ok: true, address: clean }
}

const MAX_ADDRESSES = 10

function cleanBillingAddress(raw, index) {
  const text = (value, max) => String(value ?? '').trim().slice(0, max)
  return {
    id: text(raw?.id, 60) || `addr_${Date.now().toString(36)}_${index}`,
    name: text(raw?.name, 80),
    company: text(raw?.company, 100),
    email: text(raw?.email, 120),
    mobile: text(raw?.mobile, 20),
    address: text(raw?.address, 700),
    taxId: text(raw?.taxId, 40),
    line1: text(raw?.line1, 160),
    line2: text(raw?.line2, 160),
    city: text(raw?.city, 100),
    region: text(raw?.region, 100),
    postalCode: text(raw?.postalCode, 20),
    country: text(raw?.country, 100),
  }
}

/** `addresses` is null until the account has saved any, so the browser knows to send its own. */
function readBillingAddresses(dataDir, key) {
  const row = readAddressesMap(dataDir)[key] ?? null
  if (!row) return { address: null, addresses: null }
  const { list, ...address } = row
  if (Array.isArray(list)) return { address: address.fullName ? address : null, addresses: list }
  return { address, addresses: [cleanBillingAddress({ ...address, id: 'addr_account', name: address.fullName }, 0)] }
}

/**
 * Replaces the billing addresses of an account. The first one is printed on invoices.
 * @param {string} dataDir @param {string} email @param {unknown} rows
 */
export function saveBillingAddresses(dataDir, email, rows) {
  const key = String(email || '').trim().toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }
  if (!Array.isArray(rows) || rows.length > MAX_ADDRESSES) return { ok: false, error: 'invalid_addresses' }
  const list = rows.map(cleanBillingAddress)
  if (list.some((row) => !row.name)) return { ok: false, error: 'incomplete_address' }
  const first = list[0]
  const map = readAddressesMap(dataDir)
  map[key] = {
    fullName: first?.name ?? '',
    line1: first?.line1 ?? '',
    line2: first?.line2 ?? '',
    city: first?.city ?? '',
    region: first?.region ?? '',
    postalCode: first?.postalCode ?? '',
    country: first?.country ?? '',
    updatedAt: Date.now(),
    list,
  }
  writeAddressesMap(dataDir, map)
  return { ok: true, addresses: list }
}

const IDEMPOTENCY_FILE = 'idempotency.json'

function idempotencyPath(dataDir) {
  return path.join(billingDir(dataDir), IDEMPOTENCY_FILE)
}

/** Rewrites the account key on payments and on the duplicate-payment list. */
function rekeyPayments(dataDir, from, to, extra = {}) {
  const file = transactionsPath(dataDir)
  if (fs.existsSync(file)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter((line) => line.trim())
    const next = lines.map((line) => {
      try {
        const row = JSON.parse(line)
        if (String(row?.email || '').trim().toLowerCase() !== from) return line
        return JSON.stringify({ ...row, email: to, ...extra })
      } catch {
        return line
      }
    })
    if (next.some((line, i) => line !== lines[i])) {
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, `${next.join('\n')}\n`, 'utf8')
      fs.renameSync(tmp, file)
    }
  }
  const seen = readJsonFile(idempotencyPath(dataDir), {})
  const keys = Object.keys(seen).filter((k) => k.startsWith(`${from}:`))
  if (!keys.length) return
  for (const k of keys) {
    seen[`${to}${k.slice(from.length)}`] = seen[k]
    delete seen[k]
  }
  writeJsonFile(idempotencyPath(dataDir), seen)
}

/** Moves plan, payments and addresses to the account's new email address. */
export function moveBilling(dataDir, oldEmail, newEmail) {
  const from = String(oldEmail || '').trim().toLowerCase()
  const to = String(newEmail || '').trim().toLowerCase()
  if (!from || !to || from === to) return
  const subs = readSubscriptionsMap(dataDir)
  if (subs[from]) {
    // Something may be left under the new address from an earlier change. The longer paid time wins.
    if (!subs[to] || paidUntilOf(subs[from]) >= paidUntilOf(subs[to])) subs[to] = { ...subs[from], email: to }
    delete subs[from]
    writeSubscriptionsMap(dataDir, subs)
  }
  const addresses = readAddressesMap(dataDir)
  if (addresses[from]) {
    addresses[to] = addresses[from]
    delete addresses[from]
    writeAddressesMap(dataDir, addresses)
  }
  rekeyPayments(dataDir, from, to)
}

/**
 * Ends a deleted account's plan and forgets its addresses. Payments have to be kept for the
 * books, but under a key nobody can sign in with, so a later owner of the address never sees them.
 * @returns {string} the key the payments are kept under
 */
export function detachBilling(dataDir, email) {
  const key = String(email || '').trim().toLowerCase()
  const kept = `deleted-${crypto.randomBytes(8).toString('hex')}`
  const subs = readSubscriptionsMap(dataDir)
  if (subs[key]) {
    delete subs[key]
    writeSubscriptionsMap(dataDir, subs)
  }
  const addresses = readAddressesMap(dataDir)
  if (addresses[key]) {
    delete addresses[key]
    writeAddressesMap(dataDir, addresses)
  }
  rekeyPayments(dataDir, key, kept, { formerEmail: key })
  return kept
}

function invoiceNumberFrom(id, ts) {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const tail = String(id).replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase()
  return `TN-${y}${m}${day}-${tail}`
}

/** @param {string} dataDir @param {string} email @param {string} id */
export function readTransactionForEmail(dataDir, email, id) {
  const key = String(email || '').trim().toLowerCase()
  const wanted = String(id || '')
  if (!key || !wanted) return null
  return readPaymentsForEmail(dataDir, key).find((row) => row.id === wanted) ?? null
}

/**
 * @param {string} dataDir
 * @param {string} email
 * @param {{ plan: string, cycle: string, couponCode?: string|null, method?: string, authorizationId?: string, methodDetail?: string, idempotencyKey?: string, credit?: { used: number, left: number }, gateway?: { provider: string, orderId: string, paymentId: string, currency: string, amountMinor: number, fxRate: number } }} order
 */
export function recordCheckout(dataDir, email, order) {
  const key = String(email || '')
    .trim()
    .toLowerCase()
  if (!key) return { ok: false, error: 'missing_email' }

  const plan = String(order.plan || 'free')
  const cycle = String(order.cycle || 'monthly')
  if (!PAID_PLANS.has(plan)) return { ok: false, error: 'invalid_plan' }
  if (!BILLING_CYCLES.has(cycle)) return { ok: false, error: 'invalid_cycle' }

  if (!quotePlan(plan, cycle, order.couponCode)) return { ok: false, error: 'invalid_plan' }

  const idempotencyKey = String(order.idempotencyKey || '').trim().slice(0, 80)
  if (idempotencyKey) {
    const seen = readJsonFile(idempotencyPath(dataDir), {})
    const previousId = seen[`${key}:${idempotencyKey}`]
    if (previousId) {
      const previous = readTransactionForEmail(dataDir, key, previousId)
      if (previous) {
        return { ok: true, subscription: readSubscriptionsMap(dataDir)[key] ?? null, transaction: previous, replayed: true }
      }
    }
  }
  // The payment list itself is the last word: one gateway payment never counts twice.
  const paymentId = String(order.gateway?.paymentId || '')
  const counted = paymentId ? readPaymentsForEmail(dataDir, key).find((row) => row.gatewayPaymentId === paymentId) : null
  if (counted) {
    return { ok: true, subscription: readSubscriptionsMap(dataDir)[key] ?? null, transaction: counted, replayed: true }
  }

  const now = Date.now()
  const gateway = order.gateway && typeof order.gateway === 'object' ? order.gateway : null
  // Gateway payments are deduplicated by their payment id (idempotencyKey), not by timing.
  const recent = gateway
    ? null
    : readTransactions(dataDir, { limit: 20 }).find(
        (row) =>
          String(row?.email || '').trim().toLowerCase() === key &&
          row.plan === plan &&
          row.cycle === cycle &&
          row.status === 'paid' &&
          now - Number(row.ts || 0) < 12_000,
      )
  if (recent) {
    return { ok: true, subscription: readSubscriptionsMap(dataDir)[key] ?? null, transaction: recent, replayed: true }
  }

  // The credit is locked when the order is priced. If it has been spent or used up since,
  // the payment buys the part of the period it really covers.
  const creditNow = plan === 'pro' ? upgradeCredit(dataDir, key, now) : 0
  const locked = order.credit ? Math.max(0, (Number(order.credit.used) || 0) + (Number(order.credit.left) || 0)) : creditNow
  const quote = quotePlan(plan, cycle, order.couponCode, locked)
  const stillGood = locked > 0 && creditNow + 1 >= locked
  const usable = stillGood ? quote.creditUsed : Math.min(quote.creditUsed, creditNow)
  const share = (quote.amount + usable) / (quote.amount + quote.creditUsed)
  const extraDays = stillGood ? (quote.creditLeft / quote.baseAmount) * cycleDays(cycle) : 0

  // Paying early adds to the time already paid for. Moving up to Premium starts now.
  const covered = paidCoverage(dataDir, key, now)
  const periodStart = covered && !(covered.plan === 'intermediate' && plan === 'pro') ? covered.until : now
  // An Ultra payment that arrives late, when Premium is already running, must not take
  // Premium away. Its value buys more Premium days instead.
  const keepsPremium = covered?.plan === 'pro' && plan === 'intermediate'
  const days = keepsPremium
    ? (quote.amount / quotePlan('pro', 'monthly').baseAmount) * cycleDays('monthly')
    : cycleDays(cycle) * share + extraDays
  const periodEnd = Math.round(periodStart + days * DAY_MS)

  const subs = readSubscriptionsMap(dataDir)
  const before = subs[key]
  const nextPlan = keepsPremium ? 'pro' : plan
  const nextCycle = keepsPremium ? before.cycle : cycle
  const mrr = planMrr(nextPlan, nextCycle)
  subs[key] = {
    email: key,
    plan: nextPlan,
    cycle: nextCycle,
    status: 'active',
    mrr,
    startedAt: subs[key]?.startedAt ?? now,
    currentPeriodEnd: periodEnd,
    updatedAt: now,
  }
  writeSubscriptionsMap(dataDir, subs)

  const id = newId('pay')
  const tx = {
    id,
    invoiceNumber: invoiceNumberFrom(id, now),
    email: key,
    plan,
    cycle,
    amount: quote.amount,
    baseAmount: quote.baseAmount,
    taxAmount: quote.taxAmount,
    total: quote.total,
    couponCode: quote.couponCode,
    discountPct: quote.discountPct,
    creditUsed: quote.creditUsed,
    periodStart,
    periodEnd,
    method: order.method || 'card',
    methodDetail: String(order.methodDetail || '').slice(0, 80),
    authorizationId: String(order.authorizationId || ''),
    status: 'paid',
    ts: now,
  }
  if (gateway) {
    tx.gateway = String(gateway.provider || '').slice(0, 20)
    tx.gatewayOrderId = String(gateway.orderId || '').slice(0, 60)
    tx.gatewayPaymentId = String(gateway.paymentId || '').slice(0, 60)
    tx.chargedCurrency = String(gateway.currency || '').slice(0, 3)
    tx.chargedAmountMinor = Number(gateway.amountMinor) || 0
    tx.fxRate = Number(gateway.fxRate) || 0
    // When the order was made and when the customer started paying it, for the payment's timeline.
    if (Number(gateway.orderedAt) > 0) tx.orderedAt = Number(gateway.orderedAt)
    if (Number(gateway.startedAt) > 0) tx.startedAt = Number(gateway.startedAt)
  }

  try {
    fs.mkdirSync(billingDir(dataDir), { recursive: true })
    fs.appendFileSync(transactionsPath(dataDir), `${JSON.stringify(tx)}\n`, 'utf8')
  } catch (e) {
    console.warn('[billing] transaction append failed:', e?.message || e)
    // Without the payment on record a retry would add the time twice, so take it back.
    if (before) subs[key] = before
    else delete subs[key]
    writeSubscriptionsMap(dataDir, subs)
    return { ok: false, error: 'persist_failed' }
  }
  try {
    if (idempotencyKey) {
      const seen = readJsonFile(idempotencyPath(dataDir), {})
      seen[`${key}:${idempotencyKey}`] = id
      writeJsonFile(idempotencyPath(dataDir), seen)
    }
  } catch (e) {
    console.warn('[billing] duplicate-payment list not updated:', e?.message || e)
  }

  return { ok: true, subscription: subs[key], transaction: tx }
}

/** @param {string} dataDir @param {Array<{ email: string, createdAt?: number|null, lastLoginAt?: number|null, provider?: string }>} users */
export function summarizeGrowth(users) {
  const now = Date.now()
  const d7 = now - 7 * 86_400_000
  const d30 = now - 30 * 86_400_000
  let signupsLast7d = 0
  let signupsLast30d = 0
  let activeLast7d = 0
  let activeLast30d = 0
  const byProvider = { local: 0, google: 0, other: 0 }

  for (const u of users) {
    const created = u.createdAt ?? 0
    const lastLogin = u.lastLoginAt ?? 0
    if (created >= d7) signupsLast7d++
    if (created >= d30) signupsLast30d++
    if (lastLogin >= d7) activeLast7d++
    if (lastLogin >= d30) activeLast30d++
    const p = String(u.provider || 'local').toLowerCase()
    if (p === 'google') byProvider.google++
    else if (p === 'local') byProvider.local++
    else byProvider.other++
  }

  return {
    totalUsers: users.length,
    signupsLast7d,
    signupsLast30d,
    activeLast7d,
    activeLast30d,
    byProvider,
  }
}

/**
 * @param {string} dataDir
 * @param {Array<{ email: string, name?: string, createdAt?: number|null, lastLoginAt?: number|null, provider?: string }>} users
 */
export function summarizeRevenue(dataDir, users) {
  const now = Date.now()
  const subs = Object.fromEntries(
    Object.entries(readSubscriptionsMap(dataDir)).map(([key, sub]) => [key, currentSubscription(sub, now)]),
  )
  const transactions = readTransactions(dataDir, { limit: 500 })
  const d30 = now - 30 * 86_400_000

  const byPlan = { free: 0, intermediate: 0, pro: 0 }
  let mrr = 0
  let payingUsers = 0
  const subscriptionRows = []

  for (const u of users) {
    const key = String(u.email || '').toLowerCase()
    const sub = subs[key]
    const plan = sub?.status === 'active' && PAID_PLANS.has(sub.plan) ? sub.plan : 'free'
    byPlan[plan] = (byPlan[plan] ?? 0) + 1

    if (plan !== 'free' && sub?.status === 'active') {
      payingUsers++
      mrr += sub.mrr ?? planMrr(sub.plan, sub.cycle)
    }

    subscriptionRows.push({
      email: key,
      name: u.name || '',
      provider: u.provider || 'local',
      plan,
      planLabel: planLabel(plan),
      cycle: sub?.cycle ?? null,
      status: sub?.status ?? (plan === 'free' ? 'free' : 'active'),
      mrr: plan === 'free' ? 0 : (sub?.mrr ?? planMrr(plan, sub?.cycle)),
      currentPeriodEnd: sub?.currentPeriodEnd ?? null,
      startedAt: sub?.startedAt ?? null,
      lastLoginAt: u.lastLoginAt ?? null,
      createdAt: u.createdAt ?? null,
    })
  }

  // Orphan subscriptions (paid but user deleted)
  for (const [key, sub] of Object.entries(subs)) {
    if (!users.some((u) => String(u.email).toLowerCase() === key) && sub?.status === 'active') {
      payingUsers++
      mrr += sub.mrr ?? planMrr(sub.plan, sub.cycle)
      if (sub.plan in byPlan) byPlan[sub.plan]++
      subscriptionRows.push({
        email: key,
        name: '',
        provider: 'unknown',
        plan: sub.plan,
        planLabel: planLabel(sub.plan),
        cycle: sub.cycle ?? null,
        status: sub.status,
        mrr: sub.mrr ?? planMrr(sub.plan, sub.cycle),
        currentPeriodEnd: sub.currentPeriodEnd ?? null,
        startedAt: sub.startedAt ?? null,
        lastLoginAt: null,
        createdAt: null,
      })
    }
  }

  subscriptionRows.sort((a, b) => (b.mrr ?? 0) - (a.mrr ?? 0) || String(a.email).localeCompare(b.email))

  let totalRevenue = 0
  let revenueLast30d = 0
  for (const tx of transactions) {
    const total = Number(tx.total) || 0
    totalRevenue += total
    if (typeof tx.ts === 'number' && tx.ts >= d30) revenueLast30d += total
  }

  const totalUsers = users.length
  const conversionRate = totalUsers > 0 ? Math.round((payingUsers / totalUsers) * 1000) / 10 : 0
  const arpu = payingUsers > 0 ? Math.round((mrr / payingUsers) * 100) / 100 : 0

  return {
    mrr: Math.round(mrr * 100) / 100,
    arr: Math.round(mrr * 12 * 100) / 100,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    revenueLast30d: Math.round(revenueLast30d * 100) / 100,
    payingUsers,
    freeUsers: byPlan.free,
    proUsers: byPlan.intermediate,
    proMaxUsers: byPlan.pro,
    byPlan,
    conversionRate,
    arpu,
    transactionCount: transactions.length,
    subscriptions: subscriptionRows,
    recentTransactions: transactions.slice(0, 50),
  }
}
