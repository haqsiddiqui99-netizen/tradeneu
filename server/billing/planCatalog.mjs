/** Plan catalog — mirrors src/views/subscriptionCheckout.ts pricing. */
export const PLANS = {
  free: {
    id: 'free',
    label: 'Free',
    monthlyPrice: 0,
    quarterlyTotal: 0,
    quarterlyMonthlyEquiv: 0,
    yearlyTotal: 0,
    yearlyMonthlyEquiv: 0,
  },
  intermediate: {
    id: 'intermediate',
    label: 'Ultra Plan',
    monthlyPrice: 9,
    quarterlyTotal: 24,
    quarterlyMonthlyEquiv: 8,
    yearlyTotal: 84,
    yearlyMonthlyEquiv: 7,
  },
  pro: {
    id: 'pro',
    label: 'Premium Plan',
    monthlyPrice: 19,
    quarterlyTotal: 51,
    quarterlyMonthlyEquiv: 17,
    yearlyTotal: 180,
    yearlyMonthlyEquiv: 15,
  },
}

export const PAID_PLANS = new Set(['intermediate', 'pro'])
export const BILLING_CYCLES = new Set(['monthly', 'quarterly', 'yearly'])

/** @param {'free'|'intermediate'|'pro'} plan @param {'monthly'|'quarterly'|'yearly'|null|undefined} cycle */
export function planMrr(plan, cycle) {
  if (!plan || plan === 'free') return 0
  const p = PLANS[plan]
  if (!p) return 0
  if (cycle === 'yearly') return p.yearlyMonthlyEquiv
  if (cycle === 'quarterly') return p.quarterlyMonthlyEquiv
  return p.monthlyPrice
}

/** @param {'free'|'intermediate'|'pro'} plan */
export function planLabel(plan) {
  return PLANS[plan]?.label ?? plan
}

const COUPONS = { SAVE10: 10, WELCOME20: 20, TRADENEU15: 15 }
const TAX_RATE = 0.18

const cents = (value) => Math.round(value * 100) / 100

/** An order is never priced below this, so a large credit still leaves something to charge. */
export const MIN_CHARGE_USD = 1

/**
 * Server price for a paid plan. The client total is not trusted. `credit` is the unused
 * value of the plan being upgraded; what does not fit in this order comes back as
 * `creditLeft` and is turned into extra days when the payment is recorded.
 */
export function quotePlan(plan, cycle, couponCode, credit = 0) {
  const p = PLANS[plan]
  if (!p || !PAID_PLANS.has(plan) || !BILLING_CYCLES.has(cycle)) return null
  const baseAmount = cycle === 'yearly' ? p.yearlyTotal : cycle === 'quarterly' ? p.quarterlyTotal : p.monthlyPrice
  const code = String(couponCode || '').trim().toUpperCase()
  const discountPct = COUPONS[code] || 0
  const discounted = discountPct ? Math.round(baseAmount * (100 - discountPct)) / 100 : baseAmount
  const available = Math.max(0, cents(Number(credit) || 0))
  const creditUsed = cents(Math.min(available, Math.max(0, discounted - MIN_CHARGE_USD)))
  const amount = cents(discounted - creditUsed)
  const taxAmount = cents(amount * TAX_RATE)
  return {
    baseAmount,
    amount,
    taxAmount,
    taxRate: TAX_RATE,
    total: cents(amount + taxAmount),
    couponCode: discountPct ? code : null,
    discountPct,
    creditUsed,
    creditLeft: cents(available - creditUsed),
  }
}

/** Days one payment covers. */
export function cycleDays(cycle) {
  return cycle === 'yearly' ? 365 : cycle === 'quarterly' ? 90 : 30
}

/** @param {'monthly'|'quarterly'|'yearly'} cycle @param {number} ts */
export function periodEndMs(cycle, ts = Date.now()) {
  return ts + cycleDays(cycle) * 86_400_000
}
