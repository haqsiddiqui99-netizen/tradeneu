import './subscriptionPage.css'
import { createCheckoutOverlay, type CheckoutPlan, type CheckoutCycle } from './subscriptionCheckout'
import {
  cancelBillingSubscription,
  changeBillingCycle,
  entitledPlanFromSubscription,
  fetchMyBilling,
  keepBillingSubscription,
  pauseBillingSubscription,
  recordCheckoutComplete,
  resumeBillingSubscription,
  saveBillingAddress,
  type BillingAddress,
  type BillingSubscription,
} from '../billing/billingApi'
import { FEATURE_GROUPS, isBillingCycle, PRICING, type AccountTier as PlanTier } from './planCatalog'

export type AccountTier = PlanTier

export type MountSubscriptionPageOptions = {
  onBack?: () => void
  readTier?: () => AccountTier
  /** Persist plan after a successful (demo) checkout. */
  writeTier?: (tier: AccountTier) => void
  /** Called after checkout payment succeeds (tier already written). */
  onCheckoutComplete?: (tier: AccountTier) => void
  /** Called when checkout closes after a successful payment — host should remount. */
  onCheckoutDismissed?: () => void
  /** Render inside home Subscription tab (no overlay / no back button chrome). */
  embedded?: boolean
}

type BillingCycle = CheckoutCycle

function cell(value: string): string {
  if (value === '✓') return '<span class="sx-sub__ok" aria-label="Included">✓</span>'
  if (value === '×') return '<span class="sx-sub__no" aria-label="Not included">×</span>'
  if (value === '∞') return '<span class="sx-sub__inf">∞</span>'
  if (value === '—') return '<span class="sx-sub__no" aria-label="Not applicable">—</span>'
  return `<span class="sx-sub__val">${value}</span>`
}

function featureTable(
  title: string,
  rows: ReadonlyArray<{ label: string; free: string; mid: string; pro: string }>,
  open: boolean,
): string {
  const body = rows
    .map(
      (r) => `<tr>
      <th scope="row">${r.label}</th>
      <td>${cell(r.free)}</td>
      <td>${cell(r.mid)}</td>
      <td>${cell(r.pro)}</td>
    </tr>`,
    )
    .join('')
  return `
  <details class="sx-sub-accordion" ${open ? 'open' : ''}>
    <summary class="sx-sub-accordion__summary">
      <span>${title}</span>
      <i class="fa-solid fa-chevron-down sx-sub-accordion__chev" aria-hidden="true"></i>
    </summary>
    <div class="sx-sub-accordion__body">
      <table class="sx-sub-table">
        <thead>
          <tr>
            <th scope="col" class="sx-sub-table__feature">Feature</th>
            <th scope="col">Free</th>
            <th scope="col">Ultra Plan</th>
            <th scope="col">Premium Plan</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>
    </div>
  </details>`
}

export function mountSubscriptionPage(root: HTMLElement, opts: MountSubscriptionPageOptions): () => void {
  root.replaceChildren()
  const tier = opts.readTier?.() ?? 'free'
  let cycle: BillingCycle = 'monthly'
  let serverSub: BillingSubscription | null = null

  const planLabel = tier === 'pro' ? 'Premium Plan' : tier === 'intermediate' ? 'Ultra Plan' : 'Basic Plan'
  const planPrice =
    tier === 'pro' ? '$19/month' : tier === 'intermediate' ? '$9/month' : '$0'
  const planBlurb =
    tier === 'pro'
      ? 'Everything you need to achieve profitability'
      : tier === 'intermediate'
        ? 'Optimize and scale your trading game'
        : 'Start improving your trading skills'

  /** The active plan's button manages billing; every other card offers a move. */
  const manageCta = '<button type="button" class="sx-sub-card__cta" data-sx-manage="billing">Manage Plan</button>'

  const shell = document.createElement('div')
  shell.className = opts.embedded ? 'sx-sub-page sx-sub-page--embedded' : 'sx-sub-page'
  shell.innerHTML = `
    <header class="sx-sub-page__head">
      <div class="sx-sub-page__head-left">
        ${opts.onBack ? `<button type="button" class="sx-sub-page__back" data-sx-sub-back aria-label="Back to dashboard"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span>Dashboard</span></button>` : ''}
        <div class="sx-sub-page__head-copy${opts.onBack ? '' : ' sx-sub-page__head-copy--solo'}">
          <p class="sx-sub-page__status"><strong>${planLabel}</strong> <span class="sx-sub-page__status-price">${planPrice}</span></p>
          <p class="sx-sub-page__subtitle">${planBlurb}</p>
        </div>
      </div>
      <div class="sx-sub-page__head-center">
        <div class="sx-sub-cycle" role="group" aria-label="Billing cycle">
          <button type="button" class="sx-sub-cycle__btn sx-sub-cycle__btn--active" data-sx-billing="monthly">Monthly</button>
          <button type="button" class="sx-sub-cycle__btn" data-sx-billing="quarterly">Quarterly</button>
          <button type="button" class="sx-sub-cycle__btn" data-sx-billing="yearly">Yearly</button>
        </div>
      </div>
      <div class="sx-sub-page__head-actions">
        <div class="sx-sub-manage">
          <button type="button" class="sx-sub-manage__btn" data-sx-manage-toggle aria-expanded="false" aria-haspopup="true" aria-controls="sx-sub-manage-menu">
            <i class="fa-regular fa-credit-card" aria-hidden="true"></i>
            Manage Subscription
            <i class="fa-solid fa-chevron-down sx-sub-manage__chev" aria-hidden="true"></i>
          </button>
          <div class="sx-sub-manage__menu" id="sx-sub-manage-menu" hidden role="menu" aria-label="Manage Subscription">
            <button type="button" role="menuitem" class="sx-sub-manage__item" data-sx-manage="billing">
              <i class="fa-solid fa-rotate" aria-hidden="true"></i>
              <span>
                <strong>Billing option</strong>
                <em>Change your billing cycle</em>
              </span>
            </button>
            <button type="button" role="menuitem" class="sx-sub-manage__item" data-sx-manage="history">
              <i class="fa-regular fa-clock" aria-hidden="true"></i>
              <span>
                <strong>Payment history</strong>
                <em>Invoices and receipts</em>
              </span>
            </button>
            <button type="button" role="menuitem" class="sx-sub-manage__item" data-sx-manage="address">
              <i class="fa-regular fa-map" aria-hidden="true"></i>
              <span>
                <strong>Billing &amp; shipping address</strong>
                <em>Update your contact details</em>
              </span>
            </button>
            <button type="button" role="menuitem" class="sx-sub-manage__item" data-sx-manage="pause">
              <i class="fa-solid fa-pause" aria-hidden="true"></i>
              <span>
                <strong>Pause subscription</strong>
                <em>Temporarily stop billing</em>
              </span>
            </button>
            <button type="button" role="menuitem" class="sx-sub-manage__item sx-sub-manage__item--danger" data-sx-manage="cancel">
              <i class="fa-regular fa-circle-xmark" aria-hidden="true"></i>
              <span>
                <strong>Cancel subscription</strong>
                <em>End renewals at period end</em>
              </span>
            </button>
          </div>
        </div>
      </div>
    </header>

    <div class="sx-sub-manage-panel" data-sx-manage-panel hidden>
      <div class="sx-sub-manage-panel__card">
        <div class="sx-sub-manage-panel__bar">
          <h2 class="sx-sub-manage-panel__title" data-sx-manage-title>Manage Subscription</h2>
          <button type="button" class="sx-sub-manage-panel__close" data-sx-manage-close aria-label="Close">Close</button>
        </div>
        <div class="sx-sub-manage-panel__body" data-sx-manage-body></div>
      </div>
    </div>

    <div class="sx-sub-page__scroll">
    <div class="sx-sub-page__body">
      <div class="sx-sub-plans" data-sx-plans>
        <article class="sx-sub-card-shell${tier === 'free' ? ' sx-sub-card-shell--current' : ''}" data-plan="free">
          <div class="sx-sub-card__ai-border" aria-hidden="true"><div class="sx-sub-card__ai-ring"></div></div>
          <div class="sx-sub-card__ai-glow" aria-hidden="true"></div>
          <div class="sx-sub-card">
            <div class="sx-sub-card__flag">${tier === 'free' ? '<span class="sx-sub-card__badge">Current Plan</span>' : ''}</div>
            <div class="sx-sub-card__top">
              <h2 class="sx-sub-card__name">Basic Plan</h2>
            </div>
            <p class="sx-sub-card__price"><span class="sx-sub-card__amount">Free</span></p>
            <p class="sx-sub-card__desc">Start improving your trading skills</p>
            <ul class="sx-sub-card__features">
              <li>2 Backtesting Sessions</li>
              <li>1 Indicator</li>
              <li>1 week Data Retention</li>
            </ul>
            ${
              tier === 'free'
                ? '<button type="button" class="sx-sub-card__cta" disabled>Included with your account</button>'
                : '<button type="button" class="sx-sub-card__cta" data-sx-manage="cancel">Switch to Basic</button>'
            }
          </div>
        </article>

        <article class="sx-sub-card-shell${tier === 'intermediate' ? ' sx-sub-card-shell--current' : ''}" data-plan="intermediate">
          <div class="sx-sub-card__ai-border" aria-hidden="true"><div class="sx-sub-card__ai-ring"></div></div>
          <div class="sx-sub-card__ai-glow" aria-hidden="true"></div>
          <div class="sx-sub-card">
            <div class="sx-sub-card__flag">${tier === 'intermediate' ? '<span class="sx-sub-card__badge">Current Plan</span>' : ''}</div>
            <div class="sx-sub-card__top">
              <h2 class="sx-sub-card__name">Ultra Plan</h2>
              <span class="sx-sub-card__save-badge" data-sx-save-mid>${tier === 'intermediate' ? 'You saved $10/monthly' : PRICING.monthly.intermediate.save}</span>
            </div>
            <p class="sx-sub-card__price">
              <span class="sx-sub-card__amount" data-sx-price-mid>9</span>
              <span class="sx-sub-card__unit">$<span data-sx-period-mid>/month</span></span>
              <span class="sx-sub-card__was">Original Price <span class="sx-sub-card__was-amount" data-sx-was-mid>$19</span></span>
            </p>
            <p class="sx-sub-card__tax">*Taxes may apply</p>
            <p class="sx-sub-card__billed" data-sx-billed-mid hidden></p>
            <p class="sx-sub-card__desc">Optimize and scale your trading game</p>
            <ul class="sx-sub-card__features sx-sub-card__features--check">
              <li>10 Backtesting Sessions</li>
              <li>3 Indicators</li>
              <li>6 Months Data Retention</li>
              <li>2 Charts</li>
            </ul>
            ${
              tier === 'intermediate'
                ? manageCta
                : tier === 'pro'
                  ? '<button type="button" class="sx-sub-card__cta" disabled>Included in Premium Plan</button>'
                  : '<button type="button" class="sx-sub-card__cta sx-sub-card__cta--primary" data-sx-upgrade="intermediate">Upgrade to Ultra</button>'
            }
          </div>
        </article>

        <article class="sx-sub-card-shell sx-sub-card-shell--pro${tier === 'pro' ? ' sx-sub-card-shell--current' : ''}" data-plan="pro">
          <div class="sx-sub-card__ai-border" aria-hidden="true"><div class="sx-sub-card__ai-ring"></div></div>
          <div class="sx-sub-card__ai-glow" aria-hidden="true"></div>
          <div class="sx-sub-card">
            <div class="sx-sub-card__flag">${tier === 'pro' ? '<span class="sx-sub-card__badge">Current Plan</span>' : ''}</div>
            <div class="sx-sub-card__top">
              <h2 class="sx-sub-card__name">Premium Plan</h2>
              <span class="sx-sub-card__save-badge" data-sx-save-pro>${tier === 'pro' ? 'You saved $10/monthly' : PRICING.monthly.pro.save}</span>
            </div>
            <p class="sx-sub-card__price">
              <span class="sx-sub-card__amount" data-sx-price-pro>19</span>
              <span class="sx-sub-card__unit">$<span data-sx-period-pro>/month</span></span>
              <span class="sx-sub-card__was">Original Price <span class="sx-sub-card__was-amount" data-sx-was-pro>$29</span></span>
            </p>
            <p class="sx-sub-card__tax">*Taxes may apply</p>
            <p class="sx-sub-card__billed" data-sx-billed-pro hidden></p>
            <p class="sx-sub-card__desc">Everything you need to achieve profitability</p>
            <ul class="sx-sub-card__features sx-sub-card__features--inf">
              <li>Backtesting Sessions</li>
              <li>Indicators</li>
              <li>Data Retention</li>
              <li>Charts</li>
            </ul>
            ${
              tier === 'pro'
                ? manageCta
                : '<button type="button" class="sx-sub-card__cta sx-sub-card__cta--primary" data-sx-upgrade="pro">Upgrade to Premium</button>'
            }
          </div>
        </article>
      </div>

      <section class="sx-sub-compare" aria-label="Feature comparison">
        ${FEATURE_GROUPS.map((group, i) => featureTable(group.title, group.rows, i === 0)).join('')}
      </section>
    </div>
    </div>
  `
  root.append(shell)

  const priceMid = shell.querySelector('[data-sx-price-mid]')
  const pricePro = shell.querySelector('[data-sx-price-pro]')
  const periodMid = shell.querySelector('[data-sx-period-mid]')
  const periodPro = shell.querySelector('[data-sx-period-pro]')
  const wasMid = shell.querySelector('[data-sx-was-mid]')
  const wasPro = shell.querySelector('[data-sx-was-pro]')
  const saveMid = shell.querySelector('[data-sx-save-mid]')
  const savePro = shell.querySelector('[data-sx-save-pro]')
  const billedMid = shell.querySelector<HTMLElement>('[data-sx-billed-mid]')
  const billedPro = shell.querySelector<HTMLElement>('[data-sx-billed-pro]')

  function applyCycle(next: BillingCycle) {
    cycle = next
    shell.querySelectorAll<HTMLButtonElement>('.sx-sub-cycle [data-sx-billing]').forEach((btn) => {
      btn.classList.toggle('sx-sub-cycle__btn--active', btn.getAttribute('data-sx-billing') === next)
    })
    const mid = PRICING[next].intermediate
    const max = PRICING[next].pro
    if (priceMid) priceMid.textContent = mid.label
    if (pricePro) pricePro.textContent = max.label
    if (periodMid) periodMid.textContent = mid.period
    if (periodPro) periodPro.textContent = max.period
    if (wasMid) wasMid.textContent = mid.original
    if (wasPro) wasPro.textContent = max.original
    if (saveMid) saveMid.textContent = tier === 'intermediate' ? mid.save.replace(/^Save /, 'You saved ') : mid.save
    if (savePro) savePro.textContent = tier === 'pro' ? max.save.replace(/^Save /, 'You saved ') : max.save
    if (billedMid) {
      billedMid.hidden = !('billed' in mid)
      billedMid.textContent = 'billed' in mid ? mid.billed : ''
    }
    if (billedPro) {
      billedPro.hidden = !('billed' in max)
      billedPro.textContent = 'billed' in max ? max.billed : ''
    }
  }

  const manageToggle = shell.querySelector<HTMLButtonElement>('[data-sx-manage-toggle]')
  const manageMenu = shell.querySelector<HTMLElement>('#sx-sub-manage-menu')
  const managePanel = shell.querySelector<HTMLElement>('[data-sx-manage-panel]')
  const manageTitle = shell.querySelector('[data-sx-manage-title]')
  const manageBody = shell.querySelector('[data-sx-manage-body]')

  function setManageMenuOpen(open: boolean) {
    if (!manageToggle || !manageMenu) return
    manageMenu.hidden = !open
    manageToggle.setAttribute('aria-expanded', open ? 'true' : 'false')
    manageToggle.classList.toggle('sx-sub-manage__btn--open', open)
  }

  function closeManagePanel() {
    if (!managePanel) return
    managePanel.hidden = true
  }

  const checkout = createCheckoutOverlay({
    // The plan is only granted once the server accepts the checkout.
    beforeComplete: (order, method) => recordCheckoutComplete(order, method),
    onComplete: (order) => {
      const nextTier: AccountTier = order.plan
      opts.writeTier?.(nextTier)
      opts.onCheckoutComplete?.(nextTier)
    },
    onDismissAfterComplete: () => {
      opts.onCheckoutDismissed?.()
    },
  })

  function cycleRank(c: BillingCycle): number {
    return c === 'yearly' ? 2 : c === 'quarterly' ? 1 : 0
  }

  function billingPanelHtml(current: BillingCycle): string {
    const labels: Record<BillingCycle, string> = {
      monthly: 'Monthly Plan',
      quarterly: 'Quarterly Plan',
      yearly: 'Yearly Plan',
    }
    const others: BillingCycle[] = (['monthly', 'quarterly', 'yearly'] as const).filter((c) => c !== current)
    const recommended: BillingCycle = others.includes('yearly') ? 'yearly' : others[0]!
    const actions = others
      .map((c) => {
        const primary = c === recommended ? ' sx-sub-card__cta--primary' : ''
        const verb = cycleRank(c) > cycleRank(current) ? 'Pay for' : 'Switch to'
        return `<button type="button" class="sx-sub-card__cta${primary}" data-sx-manage-cycle="${c}">${verb} ${labels[c]}</button>`
      })
      .join('')
    const paidHint =
      tier === 'pro'
        ? 'Quarterly Premium Plan is $17/mo · Yearly Premium Plan is $15/mo.'
        : 'Quarterly Ultra Plan is $8/mo · Yearly Ultra Plan is $7/mo.'
    return `
      <p class="sx-sub-manage-panel__lead">You're on ${labels[current]}. A longer cycle is charged now. A shorter cycle takes effect without a refund of the current period.</p>
      <p class="sx-sub-manage-panel__hint">Current: ${labels[current]}</p>
      <div class="sx-sub-manage-panel__actions">
        ${actions}
      </div>
      <p class="sx-sub-manage-panel__hint">${paidHint}</p>
    `
  }

  function openManagePanel(kind: string) {
    if (!managePanel || !manageTitle || !manageBody) return
    setManageMenuOpen(false)
    const subscribedCycle = serverSub && isBillingCycle(serverSub.cycle) ? serverSub.cycle : null
    if (kind === 'billing' && subscribedCycle) applyCycle(subscribedCycle)
    const copy: Record<string, { title: string; html: string }> = {
      billing: {
        title: 'Billing option',
        html: billingPanelHtml(subscribedCycle ?? cycle),
      },
      history: {
        title: 'Payment history',
        html: `<p class="sx-sub-manage-panel__lead">Loading invoices…</p>`,
      },
      address: {
        title: 'Billing & shipping address',
        html: `<p class="sx-sub-manage-panel__lead">Loading address…</p>`,
      },
      pause: {
        title: 'Pause subscription',
        html: `<p class="sx-sub-manage-panel__lead">Loading…</p>`,
      },
      cancel: {
        title: 'Cancel subscription',
        html: `<p class="sx-sub-manage-panel__lead">Loading…</p>`,
      },
    }
    const entry = copy[kind]
    if (!entry) return
    manageTitle.textContent = entry.title
    manageBody.innerHTML = entry.html
    managePanel.hidden = false
    if (kind === 'cancel') void renderCancelPanel()
    if (kind === 'pause') void renderPausePanel()
    if (kind === 'history') void renderHistoryPanel()
    if (kind === 'address') void renderAddressPanel()
  }

  function planName(plan: BillingSubscription['plan']): string {
    return plan === 'pro' ? 'Premium Plan' : 'Ultra Plan'
  }

  function formatWhen(ms: number): string {
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  }

  function esc(value: string): string {
    return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)
  }

  function syncStatusPrice(sub: BillingSubscription) {
    if ((sub.plan !== 'pro' && sub.plan !== 'intermediate') || !isBillingCycle(sub.cycle)) return
    applyCycle(sub.cycle)
    const priceEl = shell.querySelector('.sx-sub-page__status-price')
    const priced = PRICING[sub.cycle][sub.plan]
    if (priceEl) priceEl.textContent = `$${priced.label}${priced.period}`
  }

  async function renderHistoryPanel() {
    if (!manageBody) return
    const data = await fetchMyBilling()
    if (data) serverSub = data.subscription
    const rows = data?.transactions ?? []
    if (!rows.length) {
      manageBody.innerHTML = `<p class="sx-sub-manage-panel__lead">Invoices show up here after the first payment.</p><div class="sx-sub-manage-empty">No payments yet.</div>`
      return
    }
    manageBody.innerHTML = `<div class="sx-sub-manage-empty" style="display:block;text-align:left">
      <table class="sx-sub-table"><thead><tr><th>Date</th><th>Plan</th><th>Total</th><th>Invoice</th></tr></thead><tbody>
      ${rows
        .map((row) => {
          const name = row.plan === 'pro' ? 'Premium' : 'Ultra'
          return `<tr><td>${esc(formatWhen(row.ts))}</td><td>${name}</td><td>$${row.total.toFixed(2)}</td><td><a href="/api/billing/invoices/${encodeURIComponent(row.id)}">PDF</a></td></tr>`
        })
        .join('')}
      </tbody></table></div>`
  }

  function addressFormHtml(address: BillingAddress | null, note: string): string {
    const v = (value: string) => esc(value)
    return `
      <p class="sx-sub-manage-panel__lead">${esc(note)}</p>
      <label class="sx-sub-field">Full name<input type="text" data-sx-sub-addr="fullName" value="${v(address?.fullName ?? '')}" placeholder="Your name" autocomplete="name" /></label>
      <label class="sx-sub-field">Address line 1<input type="text" data-sx-sub-addr="line1" value="${v(address?.line1 ?? '')}" placeholder="Street address" autocomplete="address-line1" /></label>
      <label class="sx-sub-field">City<input type="text" data-sx-sub-addr="city" value="${v(address?.city ?? '')}" placeholder="City" autocomplete="address-level2" /></label>
      <label class="sx-sub-field">Region<input type="text" data-sx-sub-addr="region" value="${v(address?.region ?? '')}" placeholder="State / region" autocomplete="address-level1" /></label>
      <label class="sx-sub-field">Postal code<input type="text" data-sx-sub-addr="postalCode" value="${v(address?.postalCode ?? '')}" placeholder="ZIP / Postal" autocomplete="postal-code" /></label>
      <label class="sx-sub-field">Country<input type="text" data-sx-sub-addr="country" value="${v(address?.country ?? '')}" placeholder="Country" autocomplete="country-name" /></label>
      <p class="sx-sub-manage-panel__hint" data-sx-sub-addr-msg></p>
      <button type="button" class="sx-sub-card__cta sx-sub-card__cta--primary" data-sx-manage-save-address>Save address</button>`
  }

  async function renderAddressPanel() {
    if (!manageBody) return
    const data = await fetchMyBilling()
    if (data) serverSub = data.subscription
    manageBody.innerHTML = addressFormHtml(data?.address ?? null, 'This address is printed on your invoices.')
  }

  function panelMessage(text: string, actionHtml = ''): string {
    return `<p class="sx-sub-manage-panel__lead">${text}</p>${actionHtml}`
  }

  async function renderCancelPanel() {
    if (!manageBody || !manageTitle) return
    const sub = (await fetchMyBilling())?.subscription ?? null
    if (!sub || (sub.status !== 'active' && sub.status !== 'paused')) {
      manageBody.innerHTML = panelMessage("You're on the Basic plan, so there's nothing to cancel.")
      return
    }
    if (sub.status === 'active' && sub.cancelAtPeriodEnd) {
      manageTitle.textContent = 'Undo cancellation'
      manageBody.innerHTML = panelMessage(
        `Renewal is off. You keep ${planName(sub.plan)} until ${formatWhen(sub.currentPeriodEnd)}, then the account moves to Basic.`,
        `<button type="button" class="sx-sub-card__cta sx-sub-card__cta--primary" data-sx-manage-confirm="keep">Keep my subscription</button>`,
      )
      return
    }
    const ends = sub.status === 'paused' && sub.accessUntil ? sub.accessUntil : sub.currentPeriodEnd
    manageBody.innerHTML = panelMessage(
      `Cancel renewal for ${planName(sub.plan)}? You keep it until ${formatWhen(ends)}. After that it will not renew and the account moves to Basic.`,
      `<button type="button" class="sx-sub-card__cta sx-sub-manage-danger-btn" data-sx-manage-confirm="cancel">Cancel renewal</button>
       <p class="sx-sub-manage-panel__hint">You can re-subscribe later from the plans below.</p>`,
    )
  }

  async function renderPausePanel() {
    if (!manageBody || !manageTitle) return
    const sub = (await fetchMyBilling())?.subscription ?? null
    if (!sub || (sub.status !== 'active' && sub.status !== 'paused')) {
      manageBody.innerHTML = panelMessage("You're on the Basic plan, so there's nothing to pause.")
      return
    }
    if (sub.status === 'paused') {
      manageTitle.textContent = 'Resume subscription'
      const until = sub.accessUntil && Date.now() < sub.accessUntil ? ` You keep it until ${formatWhen(sub.accessUntil)}.` : ''
      manageBody.innerHTML = panelMessage(
        `${planName(sub.plan)} is paused.${until}`,
        `<button type="button" class="sx-sub-card__cta sx-sub-card__cta--primary" data-sx-manage-confirm="resume">Resume subscription</button>`,
      )
      return
    }
    const until = formatWhen(sub.currentPeriodEnd)
    manageBody.innerHTML = panelMessage(
      `Pause ${planName(sub.plan)}. You keep it until ${until}, which is already paid. After that, billing stays off and the account moves to Basic limits.`,
      `<div class="sx-sub-manage-panel__actions">
        <button type="button" class="sx-sub-card__cta" data-sx-manage-confirm="pause" data-sx-pause-months="1">1 month</button>
        <button type="button" class="sx-sub-card__cta" data-sx-manage-confirm="pause" data-sx-pause-months="2">2 months</button>
        <button type="button" class="sx-sub-card__cta" data-sx-manage-confirm="pause" data-sx-pause-months="3">3 months</button>
        <button type="button" class="sx-sub-card__cta" data-sx-manage-confirm="pause" data-sx-pause-months="0">Until I resume</button>
      </div>`,
    )
  }

  const onClick = (e: MouseEvent) => {
    const t = e.target as HTMLElement | null
    if (!t) return

    if (t.closest('[data-sx-manage-toggle]')) {
      setManageMenuOpen(!!manageMenu?.hidden)
      return
    }
    if (t.closest('[data-sx-manage-close]')) {
      closeManagePanel()
      return
    }
    const manageItem = t.closest<HTMLButtonElement>('[data-sx-manage]')
    if (manageItem) {
      const kind = manageItem.getAttribute('data-sx-manage')
      if (kind) openManagePanel(kind)
      return
    }
    if (t.closest('[data-sx-manage-save-address]')) {
      const read = (key: string) => manageBody?.querySelector<HTMLInputElement>(`[data-sx-sub-addr="${key}"]`)?.value.trim() ?? ''
      const msg = manageBody?.querySelector<HTMLElement>('[data-sx-sub-addr-msg]')
      const payload = {
        fullName: read('fullName'),
        line1: read('line1'),
        line2: '',
        city: read('city'),
        region: read('region'),
        postalCode: read('postalCode'),
        country: read('country'),
      }
      if (!payload.fullName || !payload.line1 || !payload.city || !payload.postalCode || !payload.country) {
        if (msg) msg.textContent = 'Fill in name, address, city, postal code, and country.'
        return
      }
      const btn = t.closest<HTMLButtonElement>('[data-sx-manage-save-address]')
      if (btn) btn.disabled = true
      if (msg) msg.textContent = 'Saving…'
      void saveBillingAddress(payload).then((result) => {
        if (btn) btn.disabled = false
        if (!result.ok) {
          if (msg) msg.textContent = 'Could not save your address. Try again.'
          return
        }
        if (msg) msg.textContent = 'Address saved.'
      })
      return
    }
    const switchCycle = t.closest<HTMLButtonElement>('[data-sx-manage-cycle]')
    if (switchCycle) {
      const next = switchCycle.getAttribute('data-sx-manage-cycle')
      const plan = serverSub?.plan
      const current = serverSub?.cycle
      if (!isBillingCycle(next) || !current || (plan !== 'pro' && plan !== 'intermediate')) return
      if (cycleRank(next) > cycleRank(current)) {
        closeManagePanel()
        checkout.open(plan, next)
        return
      }
      switchCycle.disabled = true
      void changeBillingCycle(next).then((result) => {
        if (!result.ok) {
          if (result.error === 'payment_required') {
            closeManagePanel()
            checkout.open(plan, next)
            return
          }
          switchCycle.disabled = false
          return
        }
        serverSub = result.subscription
        syncStatusPrice(result.subscription)
        closeManagePanel()
      })
      return
    }
    const confirm = t.closest<HTMLButtonElement>('[data-sx-manage-confirm]')
    if (confirm) {
      const kind = confirm.getAttribute('data-sx-manage-confirm')
      confirm.disabled = true
      if (manageBody) manageBody.querySelectorAll('button').forEach((b) => (b.disabled = true))
      void (async () => {
        const fail = (text: string) => {
          if (!manageBody) return
          manageBody.innerHTML = panelMessage(text)
        }
        if (kind === 'cancel') {
          const result = await cancelBillingSubscription()
          if (!result.ok) {
            fail(result.error === 'already_canceling' ? 'Renewal is already off.' : 'Could not cancel. Try again.')
            if (result.error === 'already_canceling') void renderCancelPanel()
            return
          }
          opts.writeTier?.(entitledPlanFromSubscription(result.subscription))
          const ends = formatWhen(result.subscription.currentPeriodEnd)
          if (manageTitle) manageTitle.textContent = 'Renewal canceled'
          if (manageBody) {
            manageBody.innerHTML = panelMessage(
              `Renewal is off. You keep ${planName(result.subscription.plan)} until ${ends}, then the account moves to Basic.`,
            )
          }
          return
        }
        if (kind === 'keep') {
          const result = await keepBillingSubscription()
          if (!result.ok) {
            fail('Could not restore renewal. Try again.')
            return
          }
          opts.writeTier?.(entitledPlanFromSubscription(result.subscription))
          if (manageTitle) manageTitle.textContent = 'Subscription kept'
          if (manageBody) {
            manageBody.innerHTML = panelMessage(
              `${planName(result.subscription.plan)} will renew on ${formatWhen(result.subscription.currentPeriodEnd)}.`,
            )
          }
          return
        }
        if (kind === 'resume') {
          const result = await resumeBillingSubscription()
          if (!result.ok) {
            fail('Could not resume. Try again.')
            return
          }
          opts.writeTier?.(entitledPlanFromSubscription(result.subscription))
          if (manageTitle) manageTitle.textContent = 'Subscription resumed'
          if (manageBody) {
            manageBody.innerHTML = panelMessage(
              `${planName(result.subscription.plan)} is active again and renews on ${formatWhen(result.subscription.currentPeriodEnd)}.`,
            )
          }
          return
        }
        const months = Number(confirm.getAttribute('data-sx-pause-months') || '0')
        const result = await pauseBillingSubscription(months > 0 ? months : null)
        if (!result.ok) {
          fail('Could not pause. Try again.')
          return
        }
        opts.writeTier?.(entitledPlanFromSubscription(result.subscription))
        const until = result.subscription.accessUntil ? formatWhen(result.subscription.accessUntil) : 'the end of this period'
        if (manageTitle) manageTitle.textContent = 'Subscription paused'
        if (manageBody) {
          manageBody.innerHTML = panelMessage(
            `${planName(result.subscription.plan)} is paused. You keep it until ${until}.`,
          )
        }
      })()
      return
    }

    if (!t.closest('.sx-sub-manage')) setManageMenuOpen(false)

    const billing = t.closest<HTMLButtonElement>('[data-sx-billing]')
    if (billing) {
      const v = billing.getAttribute('data-sx-billing')
      if (isBillingCycle(v)) {
        applyCycle(v)
        closeManagePanel()
      }
      return
    }
    if (t.closest('[data-sx-sub-back]')) {
      opts.onBack?.()
      return
    }
    const upgrade = t.closest<HTMLButtonElement>('[data-sx-upgrade]')
    if (upgrade && !upgrade.disabled) {
      const plan = upgrade.getAttribute('data-sx-upgrade')
      if (plan === 'intermediate' || plan === 'pro') {
        checkout.open(plan as CheckoutPlan, cycle)
      }
    }
  }

  shell.addEventListener('click', onClick)
  applyCycle('monthly')
  void fetchMyBilling().then((data) => {
    serverSub = data?.subscription ?? null
    if (
      serverSub &&
      (serverSub.status === 'active' || serverSub.status === 'paused') &&
      serverSub.plan === tier
    ) {
      syncStatusPrice(serverSub)
    }
  })

  return () => {
    checkout.dispose()
    shell.removeEventListener('click', onClick)
    root.replaceChildren()
  }
}
