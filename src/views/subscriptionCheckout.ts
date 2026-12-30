/** Plan prices as shown before paying. The server prices every order itself (planCatalog.mjs). */

export type CheckoutPlan = 'intermediate' | 'pro'
export type CheckoutCycle = 'monthly' | 'quarterly' | 'yearly'

export type CheckoutOrder = {
  plan: CheckoutPlan
  cycle: CheckoutCycle
  amount: number
  baseAmount: number
  taxAmount: number
  taxRate: number
  total: number
  couponCode: string | null
  discountPct: number
  /** Taken off for unused Ultra days when moving to Premium. */
  creditUsed: number
}

/** GST. */
const TAX_RATE = 0.18

const YEARLY_TOTAL = { intermediate: 84, pro: 180 } as const
const QUARTERLY_TOTAL = { intermediate: 24, pro: 51 } as const
const MONTHLY_TOTAL = { intermediate: 9, pro: 19 } as const

const COUPONS: Record<string, number> = {
  SAVE10: 10,
  WELCOME20: 20,
  TRADENEU15: 15,
}

export const COUNTRIES = [
  'India',
  'United States',
  'United Kingdom',
  'United Arab Emirates',
  'Singapore',
  'Australia',
  'Canada',
  'Germany',
] as const

export const INDIA_STATES = [
  'Andhra Pradesh',
  'Delhi',
  'Gujarat',
  'Karnataka',
  'Kerala',
  'Maharashtra',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'West Bengal',
] as const

export function baseCheckoutAmount(plan: CheckoutPlan, cycle: CheckoutCycle): number {
  if (cycle === 'yearly') return YEARLY_TOTAL[plan]
  if (cycle === 'quarterly') return QUARTERLY_TOTAL[plan]
  return MONTHLY_TOTAL[plan]
}

export function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`
}

export function resolveCoupon(raw: string): { code: string; pct: number } | null {
  const code = raw.trim().toUpperCase()
  if (!code) return null
  const pct = COUPONS[code]
  if (!pct) return null
  return { code, pct }
}

export function applyDiscount(base: number, pct: number): number {
  if (pct <= 0) return base
  return Math.round(base * (100 - pct)) / 100
}

export function calcTax(subtotal: number, rate = TAX_RATE): number {
  return Math.round(subtotal * rate * 100) / 100
}

/** Prices an order the way the server does (quotePlan in planCatalog.mjs). */
export function priceOrder(
  plan: CheckoutPlan,
  cycle: CheckoutCycle,
  credit = 0,
  coupon: { code: string; pct: number } | null = null,
): CheckoutOrder & { creditLeft: number } {
  const cents = (value: number) => Math.round(value * 100) / 100
  const baseAmount = baseCheckoutAmount(plan, cycle)
  const discounted = applyDiscount(baseAmount, coupon?.pct ?? 0)
  const available = plan === 'pro' ? Math.max(0, credit) : 0
  const creditUsed = cents(Math.min(available, Math.max(0, discounted - 1)))
  const amount = cents(discounted - creditUsed)
  const taxAmount = calcTax(amount)
  return {
    plan,
    cycle,
    amount,
    baseAmount,
    taxAmount,
    taxRate: TAX_RATE,
    total: cents(amount + taxAmount),
    couponCode: coupon?.code ?? null,
    discountPct: coupon?.pct ?? 0,
    creditUsed,
    creditLeft: cents(available - creditUsed),
  }
}
