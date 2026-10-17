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

/** Server price for a paid plan. The client total is not trusted. */
export function quotePlan(plan, cycle, couponCode) {
  const p = PLANS[plan]
  if (!p || !PAID_PLANS.has(plan) || !BILLING_CYCLES.has(cycle)) return null
  const baseAmount = cycle === 'yearly' ? p.yearlyTotal : cycle === 'quarterly' ? p.quarterlyTotal : p.monthlyPrice
  const code = String(couponCode || '').trim().toUpperCase()
  const discountPct = COUPONS[code] || 0
  const amount = discountPct ? Math.round(baseAmount * (100 - discountPct)) / 100 : baseAmount
  const taxAmount = Math.round(amount * TAX_RATE * 100) / 100
  return {
    baseAmount,
    amount,
    taxAmount,
    taxRate: TAX_RATE,
    total: Math.round((amount + taxAmount) * 100) / 100,
    couponCode: discountPct ? code : null,
    discountPct,
  }
}

/** @param {'monthly'|'quarterly'|'yearly'} cycle @param {number} ts */
export function periodEndMs(cycle, ts = Date.now()) {
  const days = cycle === 'yearly' ? 365 : cycle === 'quarterly' ? 90 : 30
  return ts + days * 86_400_000
}
