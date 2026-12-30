import {
  describePayment,
  fetchRazorpayOrderPayments,
  listOrdersForEmail,
  noteOrderState,
  readPendingOrder,
} from './razorpay.mjs'

/**
 * Finds out what really happened to an order by asking Razorpay, so a payment that arrives
 * late still turns the plan on when the webhook is missing or never comes.
 *
 * States: 'paid', 'waiting' (a bank has not answered yet), 'failed', 'unpaid' (nobody tried
 * to pay) and 'unknown' (Razorpay could not be reached).
 */

/** Razorpay settles or drops an open payment well within this time. */
export const OPEN_ORDER_MS = 3 * 24 * 60 * 60 * 1000
const MAX_CHECKED = 10
const FRESH_MS = 3000

/** Checks running now, so two tabs do not ask twice. */
const running = new Map()

/** How the customer tried to pay. A later try replaces an earlier one. */
function triedWith(payment) {
  const { method, detail } = describePayment(payment)
  return payment?.method ? { method, methodDetail: detail } : { method: '', methodDetail: '' }
}

function reasonOf(payment) {
  return String(payment?.error_description || '').trim().slice(0, 200)
}

async function askRazorpay({ cfg, dataDir, order, settle }) {
  const { orderId } = order
  let payments
  try {
    payments = await fetchRazorpayOrderPayments(cfg, orderId)
  } catch (e) {
    console.warn('[razorpay] order check failed:', e?.message || e)
    return { status: 'unknown' }
  }
  const arrived = payments.find((row) => row?.status === 'captured')
  const held = payments.find((row) => row?.status === 'authorized')
  // The bank holds this money but we have not taken it. If the customer has paid with
  // another order since, leave it: Razorpay returns money that is never captured.
  const paidSince = listOrdersForEmail(dataDir, order.email).some((row) => Number(row.paidAt || 0) > Number(order.createdAt || 0))
  const take = arrived ?? (paidSince ? null : held)
  if (take) {
    const result = await settle(orderId, take.id)
    if (result.ok) return { status: 'paid', paymentId: take.id, transaction: result.transaction }
    console.warn('[razorpay] order not applied:', result.error, orderId)
    // Money may have moved, so never report this as failed.
    const state = { status: 'waiting', paymentId: take.id, reason: '', ...triedWith(take) }
    noteOrderState(dataDir, orderId, state)
    return state
  }
  const open = payments.find((row) => row?.status === 'created')
  const failed = payments.find((row) => row?.status === 'failed') ?? held
  const state = open
    ? { status: 'waiting', paymentId: String(open.id || ''), reason: '', ...triedWith(open) }
    : failed
      ? { status: 'failed', paymentId: String(failed.id || ''), reason: reasonOf(failed), ...triedWith(failed) }
      : { status: 'unpaid', paymentId: '', reason: '' }
  noteOrderState(dataDir, orderId, state)
  return state
}

/** @returns {Promise<object>} the order as the browser may see it */
async function checkOrder(ctx, order) {
  const view = (state) => ({
    orderId: order.orderId,
    paymentId: state.paymentId || '',
    status: state.status,
    reason: state.reason || '',
    method: state.method || '',
    methodDetail: state.methodDetail || '',
    amountPaise: Number(order.amountPaise) || 0,
    plan: order.plan,
    cycle: order.cycle,
    total: Number(order.usdTotal) || 0,
    createdAt: Number(order.createdAt) || 0,
    ...(state.transaction ? { transaction: state.transaction } : {}),
  })
  if (order.paidAt) return view({ status: 'paid', paymentId: order.paymentId })
  if (order.status && Date.now() - Number(order.checkedAt || 0) < FRESH_MS) return view(order)
  let job = running.get(order.orderId)
  if (!job) {
    job = askRazorpay({ ...ctx, order }).finally(() => running.delete(order.orderId))
    running.set(order.orderId, job)
  }
  return view(await job)
}

/** One order of this account, or null when it is not theirs. */
export async function checkOneOrder(ctx, email, orderId) {
  const order = readPendingOrder(ctx.dataDir, orderId)
  if (!order || order.email !== String(email || '').trim().toLowerCase()) return null
  return checkOrder(ctx, { ...order, orderId })
}

/** This account's recent orders that are not paid yet. */
export async function checkOpenOrders(ctx, email) {
  const since = Date.now() - OPEN_ORDER_MS
  const open = listOrdersForEmail(ctx.dataDir, email)
    .filter((row) => !row.paidAt && Number(row.createdAt || 0) > since)
    .slice(0, MAX_CHECKED)
  const results = await Promise.all(open.map((order) => checkOrder(ctx, order)))
  const lastPaid = Math.max(0, ...listOrdersForEmail(ctx.dataDir, email).map((row) => Number(row.paidAt || 0)))
  // A failed try stops mattering once a later payment worked.
  return results.filter((row) => row.status !== 'unpaid' && !(row.status === 'failed' && row.createdAt < lastPaid))
}
