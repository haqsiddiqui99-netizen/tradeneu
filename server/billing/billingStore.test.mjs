/**
 * Unit tests for plan endings, early payment, upgrades and saved billing addresses.
 * Run: node server/billing/billingStore.test.mjs
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  paidCoverage,
  readBillingForEmail,
  recordCheckout,
  resumeSubscription,
  changeSubscriptionCycle,
  saveBillingAddress,
  saveBillingAddresses,
  summarizeRevenue,
  upgradeCredit,
} from './billingStore.mjs'
import { quotePlan } from './planCatalog.mjs'
import { renderInvoicePdf } from './invoicePdf.mjs'

const DAY = 86_400_000
const mail = 'trader@example.test'
const realNow = Date.now
let clock = realNow()
Date.now = () => clock
const dirs = []
let payments = 0

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'billing-test-'))
  dirs.push(dir)
  return dir
}
function pay(dir, plan, cycle, extra = {}) {
  const id = `pay_test${++payments}`
  return recordCheckout(dir, mail, {
    plan,
    cycle,
    idempotencyKey: `rzp:${id}`,
    gateway: { provider: 'razorpay', orderId: 'o', paymentId: id, currency: 'INR', amountMinor: 1, fxRate: 90 },
    ...extra,
  })
}
const daysLeft = (dir) => ((paidCoverage(dir, mail)?.until ?? clock) - clock) / DAY
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.02, `${msg}: ${a} vs ${b}`)

try {
  // A plan ends when its paid time ends, without a cancel.
  let dir = fresh()
  pay(dir, 'intermediate', 'monthly')
  near(daysLeft(dir), 30, 'one month')
  clock += 29 * DAY
  assert.equal(readBillingForEmail(dir, mail).subscription.status, 'active')
  clock += 2 * DAY
  assert.equal(summarizeRevenue(dir, [{ email: mail }]).payingUsers, 0)
  const ended = readBillingForEmail(dir, mail).subscription
  assert.equal(ended.status, 'canceled')
  assert.ok(ended.canceledAt < clock)
  assert.equal(paidCoverage(dir, mail), null)

  // Paying after it ended starts today; paying early keeps the days left.
  pay(dir, 'intermediate', 'monthly')
  near(daysLeft(dir), 30, 'pay after the end')
  clock += 10 * DAY
  pay(dir, 'intermediate', 'monthly')
  near(daysLeft(dir), 50, 'pay early')
  pay(dir, 'intermediate', 'yearly')
  near(daysLeft(dir), 415, 'add a year')

  // The same payment reported twice counts once.
  dir = fresh()
  const first = pay(dir, 'pro', 'monthly', { idempotencyKey: 'rzp:same' })
  const again = pay(dir, 'pro', 'monthly', { idempotencyKey: 'rzp:same' })
  assert.equal(again.replayed, true)
  assert.equal(again.transaction.id, first.transaction.id)
  near(daysLeft(dir), 30, 'reported twice')

  // Moving up: unused Ultra days come off the price.
  dir = fresh()
  pay(dir, 'intermediate', 'monthly')
  clock += 15 * DAY
  assert.equal(upgradeCredit(dir, mail), 4.5)
  const quote = quotePlan('pro', 'monthly', '', 4.5)
  assert.deepEqual([quote.amount, quote.taxAmount, quote.total], [14.5, 2.61, 17.11])
  const credit = { used: quote.creditUsed, left: quote.creditLeft }
  const up = pay(dir, 'pro', 'monthly', { credit })
  assert.equal(up.transaction.total, 17.11)
  assert.equal(up.subscription.plan, 'pro')
  near(daysLeft(dir), 30, 'upgrade starts now')
  assert.equal(upgradeCredit(dir, mail), 0)

  // The same credit cannot be used twice for a full month.
  pay(dir, 'pro', 'monthly', { credit })
  near(daysLeft(dir), 30 + 30 * (14.5 / 19), 'credit used twice')

  // Stacked payments are credited at the price paid for each.
  dir = fresh()
  pay(dir, 'intermediate', 'yearly')
  pay(dir, 'intermediate', 'monthly')
  assert.equal(upgradeCredit(dir, mail), 93)

  // Credit larger than the price leaves $1 to pay and turns into days.
  const big = quotePlan('pro', 'monthly', '', 93)
  assert.deepEqual([big.amount, big.creditUsed, big.creditLeft], [1, 18, 75])
  pay(dir, 'pro', 'monthly', { credit: { used: 18, left: 75 } })
  near(daysLeft(dir), 30 + (75 / 19) * 30, 'left over credit')

  // Coupon first, then credit.
  assert.equal(quotePlan('pro', 'monthly', 'WELCOME20', 5).amount, 10.2)

  // Free ways to restart a period are closed.
  dir = fresh()
  pay(dir, 'pro', 'yearly')
  clock += 5 * DAY
  changeSubscriptionCycle(dir, mail, 'monthly')
  near(daysLeft(dir), 360, 'cycle change keeps the end')
  const subsFile = path.join(dir, 'billing', 'subscriptions.json')
  const subs = JSON.parse(fs.readFileSync(subsFile, 'utf8'))
  subs[mail] = { ...subs[mail], status: 'paused', accessUntil: clock - DAY, resumeAt: clock - 1 }
  fs.writeFileSync(subsFile, JSON.stringify(subs))
  assert.equal(resumeSubscription(dir, mail).ok, false)
  assert.equal(readBillingForEmail(dir, mail).subscription.status, 'canceled')

  // Addresses.
  dir = fresh()
  assert.equal(readBillingForEmail(dir, mail).addresses, null)
  assert.equal(saveBillingAddresses(dir, mail, [{ id: 'a', name: 'A', taxId: 'GST1', line1: 'x' }, { id: 'b', name: 'B' }]).ok, true)
  assert.equal(readBillingForEmail(dir, mail).address.fullName, 'A')
  saveBillingAddress(dir, mail, { fullName: 'C', line1: 'l', city: 'c', postalCode: '1', country: 'India' })
  const list = readBillingForEmail(dir, mail).addresses
  assert.deepEqual(list.map((row) => [row.id, row.name, row.taxId]), [['a', 'C', 'GST1'], ['b', 'B', '']])
  assert.equal(saveBillingAddresses(dir, mail, []).ok, true)
  assert.deepEqual(readBillingForEmail(dir, mail).addresses, [])
  assert.equal(readBillingForEmail(dir, mail).address, null)
  assert.equal(saveBillingAddresses(dir, mail, [{ name: '' }]).ok, false)
  assert.equal(saveBillingAddresses(dir, mail, 'x').ok, false)

  const pdf = new TextDecoder().decode(renderInvoicePdf({ baseAmount: 19, amount: 14.5, taxAmount: 2.61, total: 17.11, creditUsed: 4.5 }))
  assert.match(pdf, /Unused days/)
  assert.doesNotMatch(pdf, /Discount/)
  console.log('billingStore: all tests passed')
} finally {
  Date.now = realNow
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true })
}
