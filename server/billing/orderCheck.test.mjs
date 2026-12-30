/**
 * Failed, slow and lost payments, against a stand-in for Razorpay.
 * Run: node server/billing/orderCheck.test.mjs
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import express from 'express'

process.env.RAZORPAY_KEY_ID = 'rzp_test_unit'
process.env.RAZORPAY_KEY_SECRET = 'unit-secret'
process.env.RAZORPAY_WEBHOOK_SECRET = 'unit-hook'
process.env.USD_INR_RATE = '90'
process.env.AUTH_SESSION_SECRET ||= 'unit-test-session-secret-0123456789abcdef'

const { mountBillingRoutes } = await import('./billingRoutes.mjs')
const { createSessionToken } = await import('../auth/sessionCookie.mjs')
const { readBillingForEmail, recordCheckout } = await import('./billingStore.mjs')

const buildSessionCookie = (email) =>
  `suplexity_session=${encodeURIComponent(createSessionToken({ email, exp: realNow() + 3_600_000 }))}`

const realFetch = globalThis.fetch
const realNow = Date.now
let down = false
let captures = 0
const orders = new Map()
const payments = new Map()
let count = 0
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status })

globalThis.fetch = async (url, options = {}) => {
  const target = String(url)
  if (target.startsWith('http://127.0.0.1')) return realFetch(url, options)
  if (!target.startsWith('https://api.razorpay.com/v1')) throw new Error(`unexpected ${target}`)
  if (down) throw new Error('razorpay is down')
  const p = new URL(target).pathname.replace('/v1', '')
  if (p === '/orders') {
    const body = JSON.parse(options.body)
    const id = `order_UNIT${String(++count).padStart(8, '0')}`
    orders.set(id, body)
    return reply({ id, ...body })
  }
  let m = p.match(/^\/orders\/(\w+)\/payments$/)
  if (m) return reply({ items: [...payments.values()].filter((row) => row.order_id === m[1]) })
  m = p.match(/^\/payments\/(\w+)(\/capture)?$/)
  const payment = m && payments.get(m[1])
  if (!payment) return reply({ error: {} }, 404)
  if (m[2]) {
    captures += 1
    payment.status = 'captured'
  }
  return reply(payment)
}

function addPayment(orderId, status, extra = {}) {
  const id = `pay_UNIT${String(++count).padStart(8, '0')}`
  const order = orders.get(orderId)
  payments.set(id, { id, order_id: orderId, status, amount: order.amount, currency: 'INR', method: 'upi', vpa: 'a@upi', notes: order.notes, ...extra })
  return payments.get(id)
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'order-check-'))
const app = express()
app.use(express.json({ verify: (req, _res, buf) => (req.rawBody = buf) }))
mountBillingRoutes(app, { dataDir })
const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s))
})
const base = `http://127.0.0.1:${server.address().port}/api/billing/razorpay`

async function post(email, route, body = {}, headers = {}) {
  const res = await realFetch(`${base}/${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(email ? { Cookie: buildSessionCookie(email) } : {}), ...headers },
    body: JSON.stringify(body),
  })
  return { http: res.status, ...(await res.json()) }
}
const order = (email, plan = 'intermediate', extra = {}) => post(email, 'order', { plan, cycle: 'monthly', ...extra })
const check = async (email, orderId) => (await post(email, 'check', orderId ? { orderId } : {})).payments
const later = (ms) => {
  const at = Date.now() + ms
  Date.now = () => at
}
const paidCount = (email) => readBillingForEmail(dataDir, email).transactions.length
const planOf = (email) => readBillingForEmail(dataDir, email).subscription?.plan ?? 'free'

try {
  assert.equal((await post(null, 'check')).http, 401)

  // Opened the window and closed it: nothing to report, and paying again is free of questions.
  let mail = 'closed@example.test'
  let o = await order(mail)
  assert.equal((await check(mail, o.orderId))[0].status, 'unpaid')
  assert.deepEqual(await check(mail), [])
  assert.equal((await order(mail)).ok, true)

  // Failed: plan unchanged, reason shown, may try again.
  mail = 'failed@example.test'
  o = await order(mail)
  const bad = addPayment(o.orderId, 'failed', { error_description: 'Bank declined.' })
  let row = (await check(mail, o.orderId))[0]
  assert.deepEqual([row.status, row.reason, row.paymentId], ['failed', 'Bank declined.', bad.id])
  assert.deepEqual([row.method, row.methodDetail, row.amountPaise], ['upi', 'a@upi', orders.get(o.orderId).amount])
  assert.equal(planOf(mail), 'free')
  o = await order(mail)
  assert.equal(o.ok, true)
  // A later payment that works hides the failed one.
  later(4000)
  addPayment(o.orderId, 'captured')
  const done = (await check(mail, o.orderId))[0]
  assert.equal(done.status, 'paid')
  assert.ok(done.transaction.orderedAt > 0 && done.transaction.orderedAt <= done.transaction.ts)
  later(4000)
  assert.deepEqual(await check(mail), [])

  // Waiting: warned before paying again; when money arrives the plan starts with no webhook.
  mail = 'slow@example.test'
  o = await order(mail)
  const slow = addPayment(o.orderId, 'created')
  assert.equal((await check(mail))[0].status, 'waiting')
  assert.equal((await order(mail)).error, 'payment_waiting')
  assert.equal((await order(mail, 'intermediate', { payAgain: true })).ok, true)
  slow.status = 'captured'
  later(4000)
  const both = await Promise.all([check(mail), check(mail)])
  // Two tabs at once: at least one reports it, and it still counts once.
  assert.ok(both.some((list) => list[0]?.status === 'paid'))
  assert.equal(planOf(mail), 'intermediate')
  assert.equal(paidCount(mail), 1)

  // The late payment is found when they press Pay, before they pay twice.
  mail = 'late@example.test'
  o = await order(mail)
  addPayment(o.orderId, 'captured')
  assert.equal((await order(mail)).error, 'earlier_payment_arrived')
  assert.equal(paidCount(mail), 1)

  // Held by the bank: taken once, but left alone when another order was paid since.
  mail = 'held@example.test'
  o = await order(mail)
  addPayment(o.orderId, 'authorized')
  captures = 0
  assert.equal((await check(mail, o.orderId))[0].status, 'paid')
  assert.equal(captures, 1)
  mail = 'held2@example.test'
  const first = await order(mail)
  const waiting = addPayment(first.orderId, 'created')
  const second = await order(mail, 'intermediate', { payAgain: true })
  later(4000)
  addPayment(second.orderId, 'captured')
  assert.equal((await check(mail, second.orderId))[0].status, 'paid')
  waiting.status = 'authorized'
  later(4000)
  captures = 0
  assert.equal((await check(mail, first.orderId))[0].status, 'failed')
  assert.equal(captures, 0)
  assert.equal(paidCount(mail), 1)

  // Someone else's order, and a wrong amount.
  assert.equal((await post('thief@example.test', 'check', { orderId: first.orderId })).http, 404)
  mail = 'amount@example.test'
  o = await order(mail)
  addPayment(o.orderId, 'captured', { amount: 100 })
  assert.equal((await check(mail, o.orderId))[0].status, 'waiting')
  assert.equal(planOf(mail), 'free')

  // Razorpay unreachable: say unknown, never "not charged".
  mail = 'down@example.test'
  o = await order(mail)
  down = true
  assert.equal((await check(mail, o.orderId))[0].status, 'unknown')
  down = false

  // The webhook and the check together count one payment once, even without the duplicate list.
  const paid = addPayment(o.orderId, 'captured')
  const hook = { event: 'payment.captured', payload: { payment: { entity: paid } } }
  const signature = crypto.createHmac('sha256', 'unit-hook').update(JSON.stringify(hook)).digest('hex')
  const [hooked] = await Promise.all([post(null, 'webhook', hook, { 'x-razorpay-signature': signature }), check(mail, o.orderId)])
  assert.equal(hooked.ok, true)
  assert.equal(paidCount(mail), 1)
  for (const file of fs.readdirSync(path.join(dataDir, 'billing'))) {
    if (/idem/i.test(file)) fs.rmSync(path.join(dataDir, 'billing', file))
  }
  await post(null, 'webhook', hook, { 'x-razorpay-signature': signature })
  assert.equal(paidCount(mail), 1)

  // A late Ultra payment never takes Premium away; it adds Premium days.
  mail = 'premium@example.test'
  o = await order(mail)
  const ultra = addPayment(o.orderId, 'created')
  recordCheckout(dataDir, mail, { plan: 'pro', cycle: 'monthly', idempotencyKey: 'x', gateway: { provider: 'razorpay', orderId: 'o', paymentId: 'pay_x', currency: 'INR', amountMinor: 1, fxRate: 90 } })
  const end = readBillingForEmail(dataDir, mail).subscription.currentPeriodEnd
  ultra.status = 'captured'
  later(4000)
  assert.equal((await check(mail, o.orderId))[0].status, 'paid')
  const sub = readBillingForEmail(dataDir, mail).subscription
  assert.equal(sub.plan, 'pro')
  const added = (sub.currentPeriodEnd - end) / 86_400_000
  assert.ok(added > 14 && added < 14.5, `added ${added}`)

  console.log('orderCheck: all tests passed')
} finally {
  Date.now = realNow
  globalThis.fetch = realFetch
  server.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
}
