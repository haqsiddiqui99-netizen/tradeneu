import { fetchGatewayInfo, fetchMyBilling, formatInr, usdToInr, type GatewayInfo } from '../billing/billingApi'
import {
  addCheckoutBillingAddress,
  readLocalBillingAddresses,
  syncBillingAddresses,
  useBillingAddress,
  type LocalBillingAddress,
} from '../billing/localBillingAddress'
import { getAuthUser } from '../auth/authSession'
import { tradeneuMarkSvg } from '../brand/tradeneuMark'
import { activeDeskTheme } from '../feedback/deskTheme'

export type CheckoutPlan = 'intermediate' | 'pro'
export type CheckoutCycle = 'monthly' | 'quarterly' | 'yearly'
export type CheckoutPaymentMethod = 'upi' | 'card' | 'debit' | 'netbanking' | 'paypal' | 'autopay'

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

/** Demo GST / sales tax applied at checkout. */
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

export function planDisplayName(plan: CheckoutPlan): string {
  return plan === 'pro' ? 'Premium Plan' : 'Ultra Plan'
}

export function planFullLabel(plan: CheckoutPlan): string {
  return plan === 'pro' ? 'Tradeneu Premium Plan' : 'Tradeneu Ultra Plan'
}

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

export function cycleLabel(cycle: CheckoutCycle): string {
  if (cycle === 'yearly') return 'Yearly'
  if (cycle === 'quarterly') return 'Quarterly'
  return 'Monthly'
}

export type CheckoutOpenOptions = {
  /** Credit already on screen, so the first price shown here matches it. */
  credit?: number
  /** Skip the address step when a complete address is saved. It can still be changed. */
  skipSavedAddress?: boolean
}

export type MountCheckoutOverlayOptions = {
  /**
   * Runs before the success screen. Resolve `null` to proceed, or an error message to keep
   * the user on the payment form (e.g. the server refused to activate the plan).
   */
  beforeComplete?: (order: CheckoutOrder, method: CheckoutPaymentMethod) => Promise<string | null>
  onComplete: (order: CheckoutOrder, method: CheckoutPaymentMethod) => void
  onDismissAfterComplete?: () => void
}

/**
 * Checkout has two steps: confirm a billing address, then pay through Razorpay.
 */
export function createCheckoutOverlay(opts: MountCheckoutOverlayOptions): {
  el: HTMLElement
  open: (plan: CheckoutPlan, cycle: CheckoutCycle, openOpts?: CheckoutOpenOptions) => void
  close: () => void
  dispose: () => void
} {
  let plan: CheckoutPlan = 'intermediate'
  let cycle: CheckoutCycle = 'monthly'
  let coupon: { code: string; pct: number } | null = null
  let credit = 0
  let openCount = 0
  let completed = false
  let addingAddress = false
  let selectedAddressId = ''

  const el = document.createElement('div')
  el.className = 'sx-checkout'
  el.hidden = true
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-modal', 'true')
  el.setAttribute('aria-label', 'Checkout')
  el.innerHTML = `
    <div class="sx-checkout__backdrop" data-sx-checkout-close></div>
    <div class="sx-checkout__shell" data-sx-checkout-shell>
      <header class="sx-checkout__top">
        <div class="sx-checkout__top-row">
          <div class="sx-checkout__brand">
            <span class="sx-checkout__logo" aria-hidden="true">${tradeneuMarkSvg()}</span>
            <div>
              <p class="sx-checkout__product">Tradeneu checkout</p>
              <p class="sx-checkout__eyebrow" data-sx-checkout-order-line>Pro · $19.00 · Monthly</p>
            </div>
          </div>
          <button type="button" class="sx-checkout__x" data-sx-checkout-close aria-label="Close checkout">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>
        <ol class="sx-checkout__steps" data-sx-checkout-steps>
          <li class="sx-checkout__step is-current" data-sx-checkout-step="address"><span>1</span> Billing address</li>
          <li class="sx-checkout__step" data-sx-checkout-step="payment"><span>2</span> Payment</li>
        </ol>
      </header>

      <div class="sx-checkout__stage" data-sx-checkout-view="pay">
        <div class="sx-checkout__scroll" data-sx-checkout-scroll>
          <div class="sx-checkout__layout">
            <section class="sx-checkout__section" data-sx-checkout-pane="address" aria-labelledby="sx-checkout-billing-title">
              <h2 id="sx-checkout-billing-title" class="sx-checkout__section-title">Billing address</h2>
              <p class="sx-checkout__addr-lead" data-sx-checkout-addr-lead hidden></p>
              <div class="sx-checkout__addr-list" data-sx-checkout-addr-list hidden></div>
              <div class="sx-checkout__grid" data-sx-checkout-addr-form>
                  <label class="sx-checkout__field sx-checkout__field--full">
                    <span>Full name</span>
                    <input type="text" name="fullName" autocomplete="name" placeholder="First and last name" data-sx-checkout-full-name />
                  </label>
                  <label class="sx-checkout__field sx-checkout__field--full">
                    <span>Address line 1</span>
                    <input type="text" name="address1" autocomplete="address-line1" placeholder="Street, building" data-sx-checkout-address1 />
                  </label>
                  <label class="sx-checkout__field sx-checkout__field--full">
                    <span>Address line 2</span>
                    <input type="text" name="address2" autocomplete="address-line2" placeholder="Apartment, suite (optional)" data-sx-checkout-address2 />
                  </label>
                  <label class="sx-checkout__field">
                    <span>PIN code</span>
                    <input type="text" name="postal" autocomplete="postal-code" placeholder="PIN code" data-sx-checkout-postal />
                  </label>
                  <label class="sx-checkout__field">
                    <span>City</span>
                    <input type="text" name="city" autocomplete="address-level2" placeholder="City" data-sx-checkout-city />
                  </label>
                  <label class="sx-checkout__field">
                    <span>State</span>
                    <select name="state" data-sx-checkout-state>
                      <option value="">Select an option</option>
                      ${INDIA_STATES.map((s) => `<option value="${s}">${s}</option>`).join('')}
                    </select>
                  </label>
                  <label class="sx-checkout__field">
                    <span>Country</span>
                    <select name="country" data-sx-checkout-country>
                      ${COUNTRIES.map((c) => `<option value="${c}" ${c === 'India' ? 'selected' : ''}>${c}</option>`).join('')}
                    </select>
                  </label>
                </div>
                <p class="sx-checkout__err" data-sx-checkout-addr-err aria-live="polite"></p>
                <div class="sx-checkout__addr-actions">
                  <button type="button" class="sx-checkout__cta" data-sx-checkout-confirm>
                    <span data-sx-checkout-confirm-label>Continue to payment</span>
                  </button>
                  <button type="button" class="sx-checkout__ghost" data-sx-checkout-add hidden>Add another address</button>
                </div>
              </section>

            <aside class="sx-checkout__summary" data-sx-checkout-pane="payment" hidden>
              <button type="button" class="sx-checkout__back" data-sx-checkout-back>
                <i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Change address
              </button>
              <p class="sx-checkout__recap" data-sx-checkout-recap></p>

              <div class="sx-checkout__totals" aria-label="Price breakdown">
                <div class="sx-checkout__totals-row">
                  <span>Amount</span>
                  <strong data-sx-checkout-subtotal>$19.00</strong>
                </div>
                <div class="sx-checkout__totals-row" data-sx-checkout-coupon-row hidden>
                  <span>Coupon</span>
                  <strong data-sx-checkout-coupon-off></strong>
                </div>
                <div class="sx-checkout__totals-row" data-sx-checkout-credit-row hidden>
                  <span>Unused Ultra days</span>
                  <strong data-sx-checkout-credit></strong>
                </div>
                <div class="sx-checkout__totals-row">
                  <span>GST ${(TAX_RATE * 100).toFixed(0)}%</span>
                  <strong data-sx-checkout-tax>$3.42</strong>
                </div>
                <div class="sx-checkout__totals-row sx-checkout__totals-row--total">
                  <span>Total</span>
                  <strong data-sx-checkout-total>$22.42</strong>
                </div>
              </div>

              <label class="sx-checkout__coupon">
                <i class="fa-solid fa-ticket sx-checkout__coupon-icon" aria-hidden="true"></i>
                <input type="text" placeholder="Coupon code" autocomplete="off" spellcheck="false" data-sx-checkout-coupon />
                <button type="button" data-sx-checkout-apply-coupon>Apply</button>
              </label>
              <p class="sx-checkout__coupon-msg" data-sx-checkout-coupon-msg aria-live="polite"></p>
              <p class="sx-checkout__inr" data-sx-checkout-inr hidden></p>
              <p class="sx-checkout__err" data-sx-checkout-err aria-live="polite"></p>
              <button type="button" class="sx-checkout__cta" data-sx-checkout-submit>
                <span data-sx-checkout-cta-label>Pay $19.00</span>
              </button>
              <p class="sx-checkout__secure" data-sx-checkout-secure><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> <span>Pay continues in Razorpay.</span></p>
              <p class="sx-checkout__hosted" data-sx-checkout-hosted hidden>
                Cards, UPI, and net banking are collected in Razorpay's secure window.
              </p>
            </aside>
          </div>
        </div>
      </div>

      <div class="sx-checkout__done" data-sx-checkout-view="done" hidden>
        <div class="sx-checkout__done-icon" aria-hidden="true"><i class="fa-solid fa-check"></i></div>
        <h2 class="sx-checkout__done-title">Payment complete</h2>
        <p class="sx-checkout__done-plan" data-sx-checkout-done-plan>Tradeneu Premium Plan is active</p>
        <p class="sx-checkout__done-msg">Your backtesting workspace now includes this plan’s limits and tools.</p>
        <button type="button" class="sx-checkout__cta" data-sx-checkout-finish>Done</button>
      </div>
    </div>
  `

  const syncTheme = () => el.setAttribute('data-dashboard-theme', activeDeskTheme())
  syncTheme()
  const themeObs = new MutationObserver(syncTheme)
  const themeApp = document.getElementById('sx-app-root')
  const themeChart = document.getElementById('view-chart')
  if (themeApp) themeObs.observe(themeApp, { attributes: true, attributeFilter: ['data-dashboard-theme'] })
  if (themeChart) themeObs.observe(themeChart, { attributes: true, attributeFilter: ['data-chart-theme', 'hidden'] })

  const payView = el.querySelector<HTMLElement>('[data-sx-checkout-view="pay"]')!
  const payScroll = el.querySelector<HTMLElement>('[data-sx-checkout-scroll]')!
  const syncFootInset = () => {
    const gutter = Math.max(0, payScroll.offsetWidth - payScroll.clientWidth)
    el.style.setProperty('--sx-checkout-scroll', `${gutter}px`)
  }
  const footObs = new ResizeObserver(syncFootInset)
  footObs.observe(payScroll)
  const doneView = el.querySelector<HTMLElement>('[data-sx-checkout-view="done"]')!
  const orderLine = el.querySelector('[data-sx-checkout-order-line]')!
  const subtotalEl = el.querySelector('[data-sx-checkout-subtotal]')!
  const taxEl = el.querySelector('[data-sx-checkout-tax]')!
  const couponRow = el.querySelector<HTMLElement>('[data-sx-checkout-coupon-row]')!
  const couponOffEl = el.querySelector('[data-sx-checkout-coupon-off]')!
  const creditRow = el.querySelector<HTMLElement>('[data-sx-checkout-credit-row]')!
  const creditEl = el.querySelector('[data-sx-checkout-credit]')!
  const totalEl = el.querySelector('[data-sx-checkout-total]')!
  const couponInput = el.querySelector<HTMLInputElement>('[data-sx-checkout-coupon]')!
  const couponMsg = el.querySelector('[data-sx-checkout-coupon-msg]')!
  const ctaLabel = el.querySelector('[data-sx-checkout-cta-label]')!
  const errEl = el.querySelector('[data-sx-checkout-err]')!
  const submitBtn = el.querySelector<HTMLButtonElement>('[data-sx-checkout-submit]')!
  const donePlan = el.querySelector('[data-sx-checkout-done-plan]')!
  const stepsEl = el.querySelector<HTMLElement>('[data-sx-checkout-steps]')!
  const stepAddress = el.querySelector<HTMLElement>('[data-sx-checkout-step="address"]')!
  const stepPayment = el.querySelector<HTMLElement>('[data-sx-checkout-step="payment"]')!
  const addressPane = el.querySelector<HTMLElement>('[data-sx-checkout-pane="address"]')!
  const paymentPane = el.querySelector<HTMLElement>('[data-sx-checkout-pane="payment"]')!
  const addrLead = el.querySelector<HTMLElement>('[data-sx-checkout-addr-lead]')!
  const addrList = el.querySelector<HTMLElement>('[data-sx-checkout-addr-list]')!
  const addrErr = el.querySelector<HTMLElement>('[data-sx-checkout-addr-err]')!
  const confirmLabel = el.querySelector<HTMLElement>('[data-sx-checkout-confirm-label]')!
  const addBtn = el.querySelector<HTMLButtonElement>('[data-sx-checkout-add]')!
  const recapEl = el.querySelector<HTMLElement>('[data-sx-checkout-recap]')!

  /** Set when the server has Razorpay configured. Pay opens that window. */
  let gateway: GatewayInfo | null = null
  const hostedNote = el.querySelector<HTMLElement>('[data-sx-checkout-hosted]')!
  const inrNote = el.querySelector<HTMLElement>('[data-sx-checkout-inr]')!
  const secureNote = el.querySelector<HTMLElement>('[data-sx-checkout-secure] span')!

  function applyGateway() {
    const hosted = Boolean(gateway?.razorpay)
    el.classList.toggle('is-hosted', hosted)
    hostedNote.hidden = false
    secureNote.textContent = 'Pay continues in Razorpay.'
    if (hosted && gateway?.fx) {
      const inr = formatInr(usdToInr(currentTotal(), gateway.fx.rate))
      inrNote.textContent = `You pay in INR at 1 USD = ₹${gateway.fx.rate.toFixed(2)}, about ${inr}.`
      inrNote.hidden = false
    } else {
      inrNote.hidden = true
    }
  }

  function currentTotal(): number {
    return buildOrder().total
  }

  function refreshAmounts() {
    const order = buildOrder()
    const taxMoney = formatMoney(order.taxAmount)
    const totalMoney = formatMoney(order.total)
    subtotalEl.textContent = formatMoney(order.baseAmount)
    const couponOff = order.baseAmount - order.creditUsed - order.amount
    couponRow.hidden = couponOff < 0.005
    couponOffEl.textContent = `-${formatMoney(couponOff)}`
    creditRow.hidden = order.creditUsed <= 0
    creditEl.textContent = `-${formatMoney(order.creditUsed)}`
    taxEl.textContent = taxMoney
    totalEl.textContent = totalMoney
    ctaLabel.textContent = `Pay ${totalMoney}`
    orderLine.textContent = `${planDisplayName(plan)} · ${totalMoney} · ${cycleLabel(cycle)}`
    applyGateway()
  }

  function showStep(step: 'address' | 'payment') {
    addressPane.hidden = step !== 'address'
    paymentPane.hidden = step !== 'payment'
    stepAddress.classList.toggle('is-current', step === 'address')
    stepAddress.classList.toggle('is-done', step === 'payment')
    stepPayment.classList.toggle('is-current', step === 'payment')
    stepPayment.classList.toggle('is-done', false)
    payScroll.scrollTop = 0
  }

  function showPay() {
    payView.hidden = false
    doneView.hidden = true
    stepsEl.hidden = false
  }

  function showDone() {
    payView.hidden = true
    doneView.hidden = false
    stepsEl.hidden = true
  }

  function open(nextPlan: CheckoutPlan, nextCycle: CheckoutCycle, openOpts: CheckoutOpenOptions = {}) {
    const visit = ++openCount
    plan = nextPlan
    cycle = nextCycle
    coupon = null
    credit = openOpts.credit ?? 0
    completed = false
    couponInput.value = ''
    couponMsg.textContent = ''
    couponMsg.className = 'sx-checkout__coupon-msg'
    errEl.textContent = ''
    el.querySelectorAll<HTMLInputElement>(
      '[data-sx-checkout-full-name], [data-sx-checkout-address1], [data-sx-checkout-address2], [data-sx-checkout-city], [data-sx-checkout-postal]',
    ).forEach((n) => {
      n.value = ''
    })
    const country = el.querySelector<HTMLSelectElement>('[data-sx-checkout-country]')
    const state = el.querySelector<HTMLSelectElement>('[data-sx-checkout-state]')
    if (country) country.value = 'India'
    if (state) state.value = ''
    addingAddress = false
    selectedAddressId = ''
    addrErr.textContent = ''
    showAddressStep()
    donePlan.textContent = `${planFullLabel(plan)} is active`
    refreshAmounts()
    // The account knows the unused days and the saved addresses, also on a new device.
    void fetchMyBilling().then((billing) => {
      if (!billing || el.hidden || visit !== openCount) return
      credit = billing.upgradeCredit
      const hadNone = savedAddresses().length === 0
      syncBillingAddresses(checkoutEmail(), billing)
      if (hadNone && !addressPane.hidden && !readFormAddress().name && !readFormAddress().line1) showAddressStep()
      refreshAmounts()
    })
    // Learn whether Razorpay is live before Pay opens its window.
    void fetchGatewayInfo().then((info) => {
      gateway = info
      applyGateway()
    })
    showPay()
    const ready = openOpts.skipSavedAddress ? savedAddresses()[0] : undefined
    if (ready && ready.line1 && ready.city && ready.postalCode) {
      selectedAddressId = ready.id
      recapEl.textContent = addressPreview(ready)
      showStep('payment')
    } else {
      showStep('address')
    }
    syncTheme()
    syncFootInset()
    payScroll.scrollTop = 0
    el.scrollTop = 0
    el.hidden = false
    document.body.classList.add('sx-checkout-open')
    // Ensure the order summary / billing section is the first thing visible.
    window.requestAnimationFrame(() => {
      payScroll.scrollTop = 0
      el.scrollTop = 0
    })
  }

  function close() {
    const wasCompleted = completed
    el.hidden = true
    document.body.classList.remove('sx-checkout-open')
    showPay()
    showStep('address')
    if (wasCompleted) opts.onDismissAfterComplete?.()
  }

  function buildOrder(): CheckoutOrder {
    return priceOrder(plan, cycle, credit, coupon)
  }

  let submitting = false

  function finish(paidWith: CheckoutPaymentMethod) {
    if (submitting) return
    const order = buildOrder()
    const complete = () => {
      completed = true
      donePlan.textContent = `${planFullLabel(plan)} is active`
      showDone()
      opts.onComplete(order, paidWith)
    }
    if (!opts.beforeComplete) {
      complete()
      return
    }
    submitting = true
    submitBtn.disabled = true
    errEl.textContent = ''
    void opts
      .beforeComplete(order, paidWith)
      .catch(() => 'Could not complete checkout. Please try again.')
      .then((error) => {
        submitting = false
        submitBtn.disabled = false
        if (error) {
          errEl.textContent = error
          return
        }
        complete()
      })
  }

  function applyCoupon() {
    const resolved = resolveCoupon(couponInput.value)
    if (!resolved) {
      coupon = null
      couponMsg.textContent = couponInput.value.trim()
        ? 'Invalid coupon code.'
        : 'Enter a code to apply a discount.'
      couponMsg.classList.add('is-error')
      couponMsg.classList.remove('is-ok')
      refreshAmounts()
      return
    }
    coupon = resolved
    couponMsg.textContent = `${resolved.pct}% off · ${resolved.code}`
    couponMsg.classList.remove('is-error')
    couponMsg.classList.add('is-ok')
    refreshAmounts()
  }

  function addressPreview(saved: {
    name: string
    line1: string
    line2: string
    city: string
    region: string
    postalCode: string
    country: string
    address: string
  }): string {
    const street = [saved.line1, saved.line2].map((part) => part.trim()).filter(Boolean).join(', ')
    const regionPin = [saved.region, saved.postalCode].map((part) => part.trim()).filter(Boolean).join(' ')
    const place = [saved.city.trim(), regionPin].filter(Boolean).join(', ')
    const last = [place, saved.country.trim()].filter(Boolean).join(', ')
    const lines = [saved.name.trim(), street, last].filter(Boolean)
    if (lines.length < 2 && saved.address.trim()) lines.push(saved.address.trim())
    return lines.slice(0, 3).join('\n')
  }

  function requireBilling(): string | null {
    const fullName = el.querySelector<HTMLInputElement>('[data-sx-checkout-full-name]')?.value.trim() ?? ''
    const address1 = el.querySelector<HTMLInputElement>('[data-sx-checkout-address1]')?.value.trim() ?? ''
    const city = el.querySelector<HTMLInputElement>('[data-sx-checkout-city]')?.value.trim() ?? ''
    const state = el.querySelector<HTMLSelectElement>('[data-sx-checkout-state]')?.value ?? ''
    const postal = el.querySelector<HTMLInputElement>('[data-sx-checkout-postal]')?.value.trim() ?? ''
    if (!fullName) return 'Enter your full name.'
    if (!address1) return 'Enter address line 1.'
    if (!postal) return 'Enter your PIN code.'
    if (!city) return 'Enter your city.'
    if (!state) return 'Select a state.'
    return null
  }

  function checkoutEmail(): string {
    return getAuthUser()?.email ?? ''
  }

  function savedAddresses(): LocalBillingAddress[] {
    return readLocalBillingAddresses(checkoutEmail())
  }

  function readFormAddress() {
    return {
      name: el.querySelector<HTMLInputElement>('[data-sx-checkout-full-name]')?.value.trim() ?? '',
      line1: el.querySelector<HTMLInputElement>('[data-sx-checkout-address1]')?.value.trim() ?? '',
      line2: el.querySelector<HTMLInputElement>('[data-sx-checkout-address2]')?.value.trim() ?? '',
      city: el.querySelector<HTMLInputElement>('[data-sx-checkout-city]')?.value.trim() ?? '',
      region: el.querySelector<HTMLSelectElement>('[data-sx-checkout-state]')?.value ?? '',
      postalCode: el.querySelector<HTMLInputElement>('[data-sx-checkout-postal]')?.value.trim() ?? '',
      country: el.querySelector<HTMLSelectElement>('[data-sx-checkout-country]')?.value ?? '',
    }
  }

  function renderSavedAddresses(list: LocalBillingAddress[]) {
    addrList.replaceChildren()
    if (!selectedAddressId || !list.some((row) => row.id === selectedAddressId)) {
      selectedAddressId = list[0]?.id ?? ''
    }
    list.forEach((row) => {
      const choice = document.createElement('label')
      choice.className = 'sx-checkout__addr-choice'
      const input = document.createElement('input')
      input.type = 'radio'
      input.name = 'sx-checkout-address'
      input.value = row.id
      input.checked = row.id === selectedAddressId
      if (input.checked) choice.classList.add('is-selected')
      const text = document.createElement('span')
      text.textContent = addressPreview(row)
      choice.append(input, text)
      addrList.append(choice)
    })
  }

  function showAddressStep() {
    const list = savedAddresses()
    const form = el.querySelector<HTMLElement>('[data-sx-checkout-addr-form]')
    const showForm = addingAddress || list.length === 0
    addrErr.textContent = ''
    if (!showForm) {
      addrLead.hidden = false
      addrLead.textContent = 'Confirm this billing address, or add another.'
      renderSavedAddresses(list)
      addrList.hidden = false
      if (form) form.hidden = true
      confirmLabel.textContent = 'Confirm and continue'
      addBtn.hidden = false
      addBtn.textContent = 'Add another address'
      return
    }
    addrList.hidden = true
    addrList.replaceChildren()
    if (form) form.hidden = false
    addrLead.hidden = false
    addrLead.textContent = list.length
      ? 'Add another billing address. It is saved under Billing information.'
      : 'Add a billing address. It is saved under Billing information.'
    confirmLabel.textContent = list.length ? 'Save and continue' : 'Continue to payment'
    addBtn.hidden = list.length === 0
    addBtn.textContent = 'Use saved address'
  }

  function confirmAddress() {
    addrErr.textContent = ''
    const email = checkoutEmail()
    const form = el.querySelector<HTMLElement>('[data-sx-checkout-addr-form]')
    if (form && !form.hidden) {
      const billingErr = requireBilling()
      if (billingErr) {
        addrErr.textContent = billingErr
        return
      }
      if (!email) {
        addrErr.textContent = 'Sign in to save a billing address.'
        return
      }
      const saved = addCheckoutBillingAddress(email, readFormAddress())
      if (!saved) {
        addrErr.textContent = 'Could not save this address.'
        return
      }
      selectedAddressId = saved.id
      addingAddress = false
      recapEl.textContent = addressPreview(saved)
      showStep('payment')
      return
    }
    const checked = addrList.querySelector<HTMLInputElement>('input[name="sx-checkout-address"]:checked')
    const id = checked?.value || selectedAddressId
    const chosen = savedAddresses().find((row) => row.id === id)
    if (!chosen) {
      addrErr.textContent = 'Confirm a billing address to continue.'
      return
    }
    selectedAddressId = chosen.id
    if (email) useBillingAddress(email, chosen.id)
    recapEl.textContent = addressPreview(chosen)
    showStep('payment')
  }

  async function submitPay() {
    if (submitting) return
    if (paymentPane.hidden) return
    submitting = true
    submitBtn.disabled = true
    errEl.textContent = ''
    if (!gateway) {
      gateway = await fetchGatewayInfo()
      applyGateway()
    }
    if (!gateway?.razorpay) {
      submitting = false
      submitBtn.disabled = false
      errEl.textContent = 'Online payments are not available right now. You have not been charged.'
      return
    }
    submitting = false
    submitBtn.disabled = false
    finish('card')
  }

  const onClick = (e: MouseEvent) => {
    const t = e.target as HTMLElement | null
    if (!t) return
    if (t.closest('[data-sx-checkout-close]')) {
      close()
      return
    }
    if (t.closest('[data-sx-checkout-apply-coupon]')) {
      applyCoupon()
      return
    }
    if (t.closest('[data-sx-checkout-confirm]')) {
      confirmAddress()
      return
    }
    if (t.closest('[data-sx-checkout-add]')) {
      const form = el.querySelector<HTMLElement>('[data-sx-checkout-addr-form]')
      addingAddress = Boolean(form?.hidden)
      if (addingAddress) {
        el.querySelectorAll<HTMLInputElement>(
          '[data-sx-checkout-full-name], [data-sx-checkout-address1], [data-sx-checkout-address2], [data-sx-checkout-city], [data-sx-checkout-postal]',
        ).forEach((n) => {
          n.value = ''
        })
        const state = el.querySelector<HTMLSelectElement>('[data-sx-checkout-state]')
        if (state) state.value = ''
      }
      showAddressStep()
      return
    }
    if (t.closest('[data-sx-checkout-back]')) {
      addingAddress = false
      showAddressStep()
      showStep('address')
      return
    }
    if (t.closest('[data-sx-checkout-submit]')) {
      void submitPay()
      return
    }
    if (t.closest('[data-sx-checkout-finish]')) {
      close()
    }
  }

  const onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !el.hidden) {
      e.stopPropagation()
      close()
    }
  }

  const onCouponKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      applyCoupon()
    }
  }

  const onAddressPick = (event: Event) => {
    const input = event.target
    if (!(input instanceof HTMLInputElement) || input.name !== 'sx-checkout-address') return
    selectedAddressId = input.value
    addrList.querySelectorAll<HTMLElement>('.sx-checkout__addr-choice').forEach((choice) => {
      choice.classList.toggle('is-selected', choice.querySelector('input')?.checked === true)
    })
  }

  el.addEventListener('click', onClick)
  el.addEventListener('keydown', onKeydown)
  addrList.addEventListener('change', onAddressPick)
  couponInput.addEventListener('keydown', onCouponKey)
  document.body.append(el)

  return {
    el,
    open,
    close,
    dispose: () => {
      themeObs.disconnect()
      footObs.disconnect()
      document.body.classList.remove('sx-checkout-open')
      el.removeEventListener('click', onClick)
      el.removeEventListener('keydown', onKeydown)
      addrList.removeEventListener('change', onAddressPick)
      couponInput.removeEventListener('keydown', onCouponKey)
      el.remove()
    },
  }
}
