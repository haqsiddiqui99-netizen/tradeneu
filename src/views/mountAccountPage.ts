import './accountPage.css'
import { defaultBacktestSlippage } from '../backtest/backtestChartUi'
import { resolveAppPath } from '../appPaths'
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
  type MyBilling,
} from '../billing/billingApi'
import {
  BILLING_CYCLES,
  CYCLE_LABELS,
  FEATURE_GROUPS,
  isBillingCycle,
  PLAN_BLURBS,
  PLAN_HIGHLIGHTS,
  PLAN_NAMES,
  PRICING,
  type AccountTier,
  type BillingCycle,
  type FeatureRow,
} from './planCatalog'
import { createCheckoutOverlay, type CheckoutPlan } from './subscriptionCheckout'
import {
  changeAuthEmail,
  changePassword,
  fetchAuthDevices,
  fetchAuthProfile,
  revokeAuthDevice,
  updateAuthProfile,
  type AuthDevice,
} from '../auth/authApi'
import type { AuthUser } from '../auth/authSession'
import { GUEST_AUTH_EMAIL } from '../auth/authSession'
import { dashLocaleMenuLabel } from '../home/dashboardLocales'
import { te, type MessageKey } from '../i18n'
import {
  readConfirmCloseTrade,
  readDefaultChartInterval,
  readDefaultCommission,
  readDefaultSessionBalance,
  readDefaultStrategyId,
  readDisplayName,
  readFixedSlippage,
  readSlippageMode,
  readUserAvatar,
  readUserTimezone,
  SETTINGS_INTERVAL_OPTIONS,
  SETTINGS_TIMEZONE_OPTIONS,
  writeConfirmCloseTrade,
  writeDefaultChartInterval,
  writeDefaultCommission,
  writeDefaultSessionBalance,
  writeDefaultStrategyId,
  writeDisplayName,
  writeFixedSlippage,
  writeSlippageMode,
  writeUserAvatar,
  writeUserTimezone,
} from '../home/dashboardUserPrefs'
import { listAllStrategies, strategySelectLabel } from '../strategy/strategyCatalog'
import {
  deletedSessionRetentionDays,
  listDeletedSessions,
  purgeAllDeletedSessions,
  purgeDeletedSession,
  restoreSession,
  type DeletedSession,
} from '../data/sessionStore'

export type ProfileSessionStats = {
  total: number
  backtest: number
  prop: number
  withBacktest: number
  withJournal: number
  memberSinceMs: number | null
}

export type AccountTabKey =
  | 'account'
  | 'security'
  | 'devices'
  | 'subscription'
  | 'backtesting'
  | 'costs'
  | 'usage'
  | 'deleted'

export type MountAccountPageOptions = {
  onBack?: () => void
  embedded?: boolean
  initialTab?: AccountTabKey
  /** Fired when the user picks a tab, so the host can mirror it in the URL. */
  onTabChange?: (tab: AccountTabKey) => void
  readLocale: () => string
  writeLocale: (code: string) => void
  localeOptions: ReadonlyArray<{ code: string; name: string }>
  readTier?: () => AccountTier
  /** Persist the plan after a (demo) checkout completes in the Subscription tab. */
  writeTier?: (tier: AccountTier) => void
  /** Fired once the checkout overlay closes so the host can refresh tier-gated UI. */
  onTierChange?: (tier: AccountTier) => void
  getSessionStats?: () => ProfileSessionStats
  getAuthUser?: () => AuthUser | null
  onOpenSubscription?: () => void
  onDisplayNameChange?: (name: string) => void
  onAvatarChange?: () => void
  /** Fired when a session is restored from the recycle bin. */
  onSessionsChange?: () => void
  /** Resolves false (after offering an upgrade) when the plan has no free session slot. */
  ensureSessionSlot?: () => Promise<boolean>
  showAdminLink?: boolean
  adminHref?: string
}

function tabIcon(body: string): string {
  return `<svg class="sx-acct__tab-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

const TABS: ReadonlyArray<{ key: AccountTabKey; labelKey: MessageKey; icon: string }> = [
  {
    key: 'account',
    labelKey: 'acct.tab.account',
    icon: tabIcon('<circle cx="12" cy="8" r="3.25"/><path d="M5.6 19.25c.85-2.85 3.15-4.25 6.4-4.25s5.55 1.4 6.4 4.25"/>'),
  },
  {
    key: 'security',
    labelKey: 'acct.tab.security',
    icon: tabIcon('<path d="M12 3.25 19 6.1v5.15c0 4.15-2.75 7.05-7 8.6-4.25-1.55-7-4.45-7-8.6V6.1L12 3.25z"/><path d="m9.1 12.05 1.9 1.9 3.9-4"/>'),
  },
  {
    key: 'devices',
    labelKey: 'acct.tab.devices',
    icon: tabIcon('<rect x="3" y="5" width="12.5" height="9" rx="1.6"/><path d="M2.6 17.4h13.2"/><rect x="17" y="8.2" width="4" height="7.2" rx="1"/>'),
  },
  {
    key: 'subscription',
    labelKey: 'acct.tab.subscription',
    icon: tabIcon('<rect x="3" y="6" width="18" height="12" rx="2.2"/><path d="M3 10.2h18"/><path d="M6.2 14.2h3.4"/>'),
  },
  {
    key: 'backtesting',
    labelKey: 'acct.tab.backtesting',
    icon: tabIcon('<path d="M8 3.5v2.8M8 14.2V18"/><rect x="6.15" y="6.3" width="3.7" height="7.9" rx="0.7"/><path d="M16 6.2v2.2M16 16.2V20.5"/><rect x="14.15" y="8.4" width="3.7" height="7.8" rx="0.7"/>'),
  },
  {
    key: 'costs',
    labelKey: 'acct.tab.costs',
    icon: tabIcon('<path d="M7 8h9.5"/><path d="m13.8 5.2 2.7 2.8-2.7 2.8"/><path d="M17 16H7.5"/><path d="m10.2 13.2-2.7 2.8 2.7 2.8"/>'),
  },
  {
    key: 'usage',
    labelKey: 'acct.tab.usage',
    icon: tabIcon('<circle cx="12" cy="12" r="8"/><path d="M7.4 12.4h2.1l1.35-2.7 2.15 5.1 1.35-2.4h2.25"/>'),
  },
  {
    key: 'deleted',
    labelKey: 'acct.tab.deleted',
    icon: tabIcon('<path d="M4.5 8h15"/><path d="M6 8v9.6c0 .8.7 1.5 1.5 1.5h9c.8 0 1.5-.7 1.5-1.5V8"/><path d="M9.2 4.6h5.6l.8 3.4H8.4l.8-3.4z"/><path d="M10 12.2h4"/>'),
  },
]

const DEVICE_ICONS: Record<AuthDevice['kind'], string> = {
  desktop: 'fa-solid fa-desktop',
  tablet: 'fa-solid fa-tablet-screen-button',
  phone: 'fa-solid fa-mobile-screen',
}

/** Reference rows for the auto slippage estimate, mirroring defaultBacktestSlippage. */
const SLIPPAGE_REFERENCE = [
  { label: 'FX pairs', sample: 'EURUSD' },
  { label: 'Gold', sample: 'XAUUSD' },
  { label: 'Silver', sample: 'XAGUSD' },
  { label: 'Crude oil', sample: 'CL' },
  { label: 'Bitcoin', sample: 'BTCUSD' },
  { label: 'Everything else', sample: 'AAPL' },
]

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/'/g, '&#39;')
}

function formatMemberSince(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  } catch {
    return '—'
  }
}

function formatDateTime(ms: number): string {
  if (!ms) return '—'
  try {
    return new Date(ms).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  } catch {
    return '—'
  }
}

function formatRelative(ms: number): string {
  if (!ms) return 'unknown'
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  const mins = Math.round(diff / 60_000)
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

function initialsFrom(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'TN'
  )
}

const eyeIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>`

function passwordChecks(pw: string) {
  return {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /\d/.test(pw),
    special: /[^A-Za-z0-9]/.test(pw),
  }
}

function passwordStrengthLabel(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: '' }
  const c = passwordChecks(pw)
  const score = [c.length, c.upper, c.lower, c.number, c.special].filter(Boolean).length
  if (score <= 2) return { score, label: 'Weak' }
  if (score <= 4) return { score, label: 'Medium' }
  return { score, label: 'Strong' }
}

function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Choose an image file (PNG, JPG, or WebP).'))
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      reject(new Error('Image must be under 4 MB.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read that image.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Could not load that image.'))
      img.onload = () => {
        const max = 256
        const scale = Math.min(1, max / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Could not process image.'))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  })
}

/** Comparison cells carry ✓/× glyphs that deserve colour rather than raw text. */
function compareCell(value: string): string {
  if (value === '✓') return '<span class="sx-acct-cmp__yes" aria-label="Included">✓</span>'
  if (value === '×') return '<span class="sx-acct-cmp__no" aria-label="Not included">×</span>'
  if (value === '—') return '<span class="sx-acct-cmp__no" aria-label="Not applicable">—</span>'
  return `<span class="sx-acct-cmp__val">${escapeHtml(value)}</span>`
}

/** Full feature matrix, with the column the user is actually on called out. */
function comparisonHtml(tier: AccountTier): string {
  const columns: ReadonlyArray<{ key: AccountTier; pick: (row: FeatureRow) => string }> = [
    { key: 'free', pick: (r) => r.free },
    { key: 'intermediate', pick: (r) => r.mid },
    { key: 'pro', pick: (r) => r.pro },
  ]
  const head = columns
    .map(
      (c) =>
        `<th scope="col"${c.key === tier ? ' class="is-current"' : ''}>${escapeHtml(PLAN_NAMES[c.key])}${
          c.key === tier ? '<span class="sx-acct-cmp__tag">You</span>' : ''
        }</th>`,
    )
    .join('')
  return FEATURE_GROUPS.map(
    (group, i) => `
      <details class="sx-acct-accordion"${i === 0 ? ' open' : ''}>
        <summary class="sx-acct-accordion__summary">
          <span>${escapeHtml(group.title)}</span>
          <i class="fa-solid fa-chevron-down sx-acct-accordion__chev" aria-hidden="true"></i>
        </summary>
        <div class="sx-acct-accordion__body">
          <table class="sx-acct-table sx-acct-cmp">
            <thead><tr><th scope="col">Feature</th>${head}</tr></thead>
            <tbody>${group.rows
              .map(
                (row) =>
                  `<tr><th scope="row">${escapeHtml(row.label)}</th>${columns
                    .map((c) => `<td${c.key === tier ? ' class="is-current"' : ''}>${compareCell(c.pick(row))}</td>`)
                    .join('')}</tr>`,
              )
              .join('')}</tbody>
          </table>
        </div>
      </details>`,
  ).join('')
}

function formatDate(ms: number): string {
  if (!ms) return '—'
  try {
    return new Date(ms).toLocaleDateString(undefined, { dateStyle: 'medium' })
  } catch {
    return '—'
  }
}

function formatAmount(n: number): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(n)
  } catch {
    return `$${n.toFixed(2)}`
  }
}

function avatarMarkup(initials: string, avatarUrl: string | null): string {
  if (avatarUrl) return `<img src="${escapeAttr(avatarUrl)}" alt="" />`
  return `<span data-sx-acct-avatar-fallback>${escapeHtml(initials)}</span>`
}

export type AccountPageHandle = {
  dispose: () => void
  /**
   * Switch tabs from the host (Back/Forward, deep link) without firing
   * `onTabChange`, so restoring a URL cannot push a new history entry.
   */
  showTab: (tab: AccountTabKey) => void
}

const acctChevronDown = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`
const acctChevronUp = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>`

/** Custom list for a native select, matching the language menu on this page. */
function acctPick(labelId: string, selectHtml: string): string {
  return `<div class="sx-acct-pick" data-sx-acct-pick>
    ${selectHtml}
    <button type="button" class="sx-acct-pick__trigger" data-sx-acct-pick-trigger aria-labelledby="${labelId}" aria-haspopup="listbox" aria-expanded="false">
      <span data-sx-acct-pick-value></span>
      ${acctChevronDown}
    </button>
    <div class="sx-acct-pick__menu" data-sx-acct-pick-menu hidden role="listbox" aria-labelledby="${labelId}"></div>
  </div>`
}

/** Number field with the app stepper instead of the browser's up/down arrows. */
function acctStepper(label: string, inputHtml: string): string {
  return `<div class="sx-acct-stepper">
    ${inputHtml}
    <span class="sx-acct-stepper__btns">
      <button type="button" data-sx-acct-step="up" aria-label="Increase ${label}" tabindex="-1">${acctChevronUp}</button>
      <button type="button" data-sx-acct-step="down" aria-label="Decrease ${label}" tabindex="-1">${acctChevronDown}</button>
    </span>
  </div>`
}

export function mountAccountPage(root: HTMLElement, opts: MountAccountPageOptions): AccountPageHandle {
  root.replaceChildren()

  const tier = opts.readTier?.() ?? 'free'
  const stats = opts.getSessionStats?.()
  const authUser = opts.getAuthUser?.() ?? null
  const displayName = readDisplayName()
  const email = authUser?.email ?? '—'
  const isGuest = !authUser || authUser.provider === 'guest' || authUser.email === GUEST_AUTH_EMAIL
  const initials = initialsFrom(displayName)
  const avatarUrl = readUserAvatar()
  const memberSinceLabel = stats?.memberSinceMs ? formatMemberSince(stats.memberSinceMs) : '—'

  const strategies = listAllStrategies()
  const defaultStrategyId = readDefaultStrategyId()
  const defaultInterval = readDefaultChartInterval()
  const slippageMode = readSlippageMode()

  const shell = document.createElement('div')
  shell.className = opts.embedded ? 'sx-acct sx-acct--embedded' : 'sx-acct'
  shell.innerHTML = `
    <header class="sx-acct__head">
      ${opts.onBack ? `<button type="button" class="sx-acct__back" data-sx-acct-back aria-label="${te('acct.backAria')}" data-i18n-aria-label="acct.backAria"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span data-i18n="acct.back">${te('acct.back')}</span></button>` : ''}
      <div class="sx-acct__head-copy">
        <h1 class="sx-acct__title"><span data-i18n="acct.title">${te('acct.title')}</span></h1>
      </div>
      ${opts.showAdminLink && opts.adminHref ? `<div class="sx-acct__head-actions"><a class="sx-acct-btn" href="${escapeAttr(opts.adminHref)}">Admin</a></div>` : ''}
    </header>

    <nav class="sx-acct__tabs" role="tablist" aria-label="${te('acct.tabsAria')}" data-i18n-aria-label="acct.tabsAria">
      ${TABS.map(
        (tab) => `<button
        type="button"
        class="sx-acct__tab"
        role="tab"
        id="sx-acct-tab-${tab.key}"
        aria-controls="sx-acct-panel-${tab.key}"
        aria-selected="false"
        tabindex="-1"
        data-sx-acct-tab="${tab.key}"
      >${tab.icon}<span data-i18n="${tab.labelKey}">${te(tab.labelKey)}</span></button>`,
      ).join('')}
    </nav>

    <div class="sx-acct__body">
      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-account" aria-labelledby="sx-acct-tab-account" data-sx-acct-panel="account" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card sx-acct-card--span sx-acct-card--account">
            <div class="sx-acct-account">
              <div class="sx-acct-identity">
                <div class="sx-acct-avatar-wrap">
                  <div class="sx-acct-avatar" data-sx-acct-dp-preview>${avatarMarkup(initials, avatarUrl)}</div>
                  <button type="button" class="sx-acct-avatar-edit" data-sx-acct-dp-change aria-label="Change photo" title="Change photo"><i class="fa-solid fa-camera" aria-hidden="true"></i></button>
                </div>
                <button type="button" class="sx-acct-linkbtn" data-sx-acct-dp-remove ${avatarUrl ? '' : 'hidden'}>Remove photo</button>
              </div>
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-sx-acct-dp-file />
              <div class="sx-acct-fields sx-acct-fields--3">
                <div class="sx-acct-field">
                  <label class="sx-acct-label" for="sx-acct-displayname" data-i18n="acct.profile.displayName">${te('acct.profile.displayName')}</label>
                  <input id="sx-acct-displayname" class="sx-acct-input" type="text" maxlength="48" value="${escapeAttr(displayName)}" autocomplete="nickname" data-sx-acct-username />
                </div>
                <div class="sx-acct-field">
                  <label class="sx-acct-label" for="sx-acct-handle" data-i18n="acct.profile.username">${te('acct.profile.username')}</label>
                  <input id="sx-acct-handle" class="sx-acct-input" type="text" maxlength="32" spellcheck="false" autocapitalize="none" autocomplete="username" placeholder="${isGuest ? te('acct.profile.claimUsername') : te('acct.loading')}" data-i18n-placeholder="${isGuest ? 'acct.profile.claimUsername' : 'acct.loading'}" ${isGuest ? 'disabled' : ''} data-sx-acct-handle />
                </div>
                <div class="sx-acct-field">
                  <div class="sx-acct-label-row">
                    <label class="sx-acct-label" for="sx-acct-email">Email</label>
                    ${isGuest ? '' : `<button type="button" class="sx-acct-linkbtn" data-sx-acct-email-open>Change</button>`}
                  </div>
                  <input id="sx-acct-email" class="sx-acct-input" type="email" value="${escapeAttr(email)}" readonly data-sx-acct-email-current />
                </div>
              </div>
            </div>
            <p class="sx-acct-hint" data-sx-acct-handle-hint hidden></p>
            ${
              isGuest
                ? ''
                : `<div class="sx-acct-fields sx-acct-fields--2" data-sx-acct-email-form hidden>
                <div class="sx-acct-field">
                  <label class="sx-acct-label" for="sx-acct-email-new">New email</label>
                  <input id="sx-acct-email-new" class="sx-acct-input" type="email" autocomplete="email" data-sx-acct-email-new />
                </div>
                <div class="sx-acct-field">
                  <label class="sx-acct-label" for="sx-acct-email-pass">Current password</label>
                  <div class="sx-acct-input-row">
                    <input id="sx-acct-email-pass" class="sx-acct-input" type="password" autocomplete="current-password" data-sx-acct-email-pass />
                    <button type="button" class="sx-acct-icon-btn" data-sx-acct-pass-toggle="email" aria-label="Show password" title="Show password">${eyeIcon}</button>
                  </div>
                </div>
                <div class="sx-acct-actions">
                  <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-email-save>Update email</button>
                  <button type="button" class="sx-acct-btn" data-sx-acct-email-cancel>Cancel</button>
                </div>
              </div>`
            }
            <p class="sx-acct-saved" data-sx-acct-email-msg aria-live="polite"></p>
            <div class="sx-acct-account-foot">
              <div class="sx-acct-field">
                <label class="sx-acct-label" id="sx-acct-timezone-label" for="sx-acct-timezone" data-i18n="acct.regional.timezone">${te('acct.regional.timezone')}</label>
                ${acctPick(
                  'sx-acct-timezone-label',
                  `<select id="sx-acct-timezone" class="sx-acct-select" data-sx-acct-timezone hidden>
                  ${SETTINGS_TIMEZONE_OPTIONS.map((z) => `<option value="${z.id}">${escapeHtml(z.label)}</option>`).join('')}
                </select>`,
                )}
              </div>
              <div class="sx-acct-field">
                <span class="sx-acct-label" id="sx-acct-locale-label" data-i18n="acct.regional.language">${te('acct.regional.language')}</span>
                <div class="sx-acct-locale" data-sx-acct-locale-picker>
                  <button type="button" class="sx-acct-locale__trigger" id="sx-acct-locale-trigger" aria-labelledby="sx-acct-locale-label" aria-haspopup="listbox" aria-expanded="false">
                    <span data-sx-acct-locale-value>English (EN)</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
                  </button>
                  <div class="sx-acct-locale__menu" id="sx-acct-locale-menu" hidden role="listbox" aria-labelledby="sx-acct-locale-label"></div>
                </div>
              </div>
              <div class="sx-acct-savebar">
                <p class="sx-acct-saved" data-sx-acct-account-saved aria-live="polite"></p>
                <div class="sx-acct-savebar__actions">
                  ${isGuest ? `<a class="sx-acct-btn" href="${resolveAppPath('login')}" data-i18n="acct.createAccount">${te('acct.createAccount')}</a>` : ''}
                  <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-save-account data-i18n="acct.saveChanges">${te('acct.saveChanges')}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-security" aria-labelledby="sx-acct-tab-security" data-sx-acct-panel="security" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Password</h2>
            </div>
            ${
              isGuest
                ? `<div class="sx-acct-guest">
              <ul class="sx-acct-checklist">
                <li><i class="fa-solid fa-check" aria-hidden="true"></i> Sync strategies across devices</li>
                <li><i class="fa-solid fa-check" aria-hidden="true"></i> Keep session history after browser clears</li>
                <li><i class="fa-solid fa-check" aria-hidden="true"></i> Enable password + billing controls</li>
              </ul>
              <div class="sx-acct-actions" style="margin-top:0">
                <a class="sx-acct-btn sx-acct-btn--primary" href="${resolveAppPath('login')}">Sign in or create account</a>
              </div>
            </div>`
                : `<div class="sx-acct-fields">
              <div class="sx-acct-field">
                <label class="sx-acct-label" for="sx-acct-pass-current">Current password</label>
                <div class="sx-acct-input-row">
                  <input id="sx-acct-pass-current" class="sx-acct-input" type="password" autocomplete="current-password" data-sx-acct-pass-current />
                  <button type="button" class="sx-acct-icon-btn" data-sx-acct-pass-toggle="current" aria-label="Show password" title="Show password">${eyeIcon}</button>
                </div>
              </div>
              <div class="sx-acct-field">
                <label class="sx-acct-label" for="sx-acct-pass-new">New password</label>
                <div class="sx-acct-input-row">
                  <input id="sx-acct-pass-new" class="sx-acct-input" type="password" autocomplete="new-password" minlength="8" data-sx-acct-pass-new />
                  <button type="button" class="sx-acct-icon-btn" data-sx-acct-pass-toggle="new" aria-label="Show password" title="Show password">${eyeIcon}</button>
                </div>
                <div class="sx-acct-strength" data-sx-acct-strength hidden>
                  <div class="sx-acct-strength__bar" aria-hidden="true"><span data-sx-acct-strength-fill></span></div>
                  <p class="sx-acct-strength__label"><span data-sx-acct-strength-label></span></p>
                  <ul class="sx-acct-strength__rules" aria-label="Password requirements">
                    <li data-sx-acct-pass-rule="length">At least 8 characters</li>
                    <li data-sx-acct-pass-rule="upper">One uppercase letter</li>
                    <li data-sx-acct-pass-rule="lower">One lowercase letter</li>
                    <li data-sx-acct-pass-rule="number">One number</li>
                    <li data-sx-acct-pass-rule="special">One special character</li>
                  </ul>
                </div>
              </div>
              <div class="sx-acct-field">
                <label class="sx-acct-label" for="sx-acct-pass-confirm">Confirm password</label>
                <div class="sx-acct-input-row">
                  <input id="sx-acct-pass-confirm" class="sx-acct-input" type="password" autocomplete="new-password" minlength="8" data-sx-acct-pass-confirm />
                  <button type="button" class="sx-acct-icon-btn" data-sx-acct-pass-toggle="confirm" aria-label="Show password" title="Show password">${eyeIcon}</button>
                </div>
              </div>
            </div>
            <div class="sx-acct-actions">
              <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-pass-save>Update password</button>
            </div>
            <p class="sx-acct-saved" data-sx-acct-pass-msg aria-live="polite"></p>`
            }
          </div>

          <div class="sx-acct-card">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Where your data lives</h2>
            </div>
            <ul class="sx-acct-checklist">
              <li><i class="fa-solid fa-check" aria-hidden="true"></i> Market data is fetched locally and never leaves your machine</li>
              <li><i class="fa-solid fa-check" aria-hidden="true"></i> Clearing site data removes saved sessions permanently</li>
              <li class="${isGuest ? '' : 'is-muted'}"><i class="fa-solid ${isGuest ? 'fa-minus' : 'fa-check'}" aria-hidden="true"></i> ${isGuest ? 'Sign in to keep history across browsers' : 'Signed in — history survives a browser reset'}</li>
            </ul>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-devices" aria-labelledby="sx-acct-tab-devices" data-sx-acct-panel="devices" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card sx-acct-card--span">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Signed-in devices</h2>
            </div>
            <div data-sx-acct-devices></div>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-subscription" aria-labelledby="sx-acct-tab-subscription" data-sx-acct-panel="subscription" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card sx-acct-card--span" data-sx-acct-plans>
            <div class="sx-acct-card__head sx-acct-card__head--row">
              <div>
                <h2 class="sx-acct-card__title">Plans</h2>
              </div>
              <div class="sx-acct-cycle" role="group" aria-label="Billing cycle">
                ${BILLING_CYCLES.map(
                  (c) =>
                    `<button type="button" class="sx-acct-cycle__btn${c === 'monthly' ? ' is-active' : ''}" data-sx-acct-cycle="${c}">${CYCLE_LABELS[c]}</button>`,
                ).join('')}
              </div>
              <div class="sx-acct-manage" data-sx-acct-manage-picker>
                <button type="button" class="sx-acct-btn" id="sx-acct-manage-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="sx-acct-manage-menu" data-sx-acct-manage-toggle>
                  <i class="fa-regular fa-credit-card" aria-hidden="true"></i>
                  Manage Subscription
                  <i class="fa-solid fa-chevron-down sx-acct-manage__chev" aria-hidden="true"></i>
                </button>
                <div class="sx-acct-manage__menu" id="sx-acct-manage-menu" hidden role="menu" aria-label="Manage Subscription">
                  <button type="button" role="menuitem" class="sx-acct-manage__item" data-sx-acct-manage-item="billing">
                    <i class="fa-solid fa-rotate" aria-hidden="true"></i>
                    <span><strong>Billing option</strong><em>Change your billing cycle</em></span>
                  </button>
                  <button type="button" role="menuitem" class="sx-acct-manage__item" data-sx-acct-manage-item="history">
                    <i class="fa-regular fa-clock" aria-hidden="true"></i>
                    <span><strong>Payment history</strong><em>Invoices and receipts</em></span>
                  </button>
                  <button type="button" role="menuitem" class="sx-acct-manage__item" data-sx-acct-manage-item="address">
                    <i class="fa-regular fa-map" aria-hidden="true"></i>
                    <span><strong>Billing &amp; shipping address</strong><em>Update your contact details</em></span>
                  </button>
                  <button type="button" role="menuitem" class="sx-acct-manage__item" data-sx-acct-manage-item="pause">
                    <i class="fa-solid fa-pause" aria-hidden="true" data-sx-acct-manage-pause-ico></i>
                    <span><strong data-sx-acct-manage-pause-title>Pause subscription</strong><em data-sx-acct-manage-pause-sub>Temporarily stop billing</em></span>
                  </button>
                  <button type="button" role="menuitem" class="sx-acct-manage__item sx-acct-manage__item--danger" data-sx-acct-manage-item="cancel">
                    <i class="fa-regular fa-circle-xmark" aria-hidden="true"></i>
                    <span><strong data-sx-acct-manage-cancel-title>Cancel subscription</strong><em data-sx-acct-manage-cancel-sub>End renewals at period end</em></span>
                  </button>
                </div>
              </div>
            </div>

            <div class="sx-acct-manage-panel" data-sx-acct-manage-panel hidden>
              <div class="sx-acct-manage-panel__bar">
                <h3 class="sx-acct-manage-panel__title" data-sx-acct-manage-panel-title>Manage Subscription</h3>
                <button type="button" class="sx-acct-manage-panel__close" data-sx-acct-manage-panel-close aria-label="Close">
                  <i class="fa-solid fa-xmark" aria-hidden="true"></i>
                </button>
              </div>
              <div class="sx-acct-manage-panel__body" data-sx-acct-manage-panel-body></div>
            </div>

            <div class="sx-acct-plans">
              <article class="sx-acct-plan${tier === 'free' ? ' is-current' : ''}">
                <header class="sx-acct-plan__head">
                  <h3 class="sx-acct-plan__name">${PLAN_NAMES.free}</h3>
                  ${tier === 'free' ? '<span class="sx-acct-pill sx-acct-pill--ok">Current</span>' : ''}
                </header>
                <p class="sx-acct-plan__price"><strong>Free</strong><span class="sx-acct-plan__unit">forever</span></p>
                <p class="sx-acct-plan__desc">${PLAN_BLURBS.free}</p>
                <ul class="sx-acct-plan__features">
                  ${PLAN_HIGHLIGHTS.free.map((f) => `<li><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHtml(f)}</li>`).join('')}
                </ul>
                ${
                  tier === 'free'
                    ? '<button type="button" class="sx-acct-btn" disabled>Included with your account</button>'
                    : '<button type="button" class="sx-acct-btn" data-sx-acct-switch-basic>Switch to Basic</button>'
                }
              </article>

              <article class="sx-acct-plan${tier === 'intermediate' ? ' is-current' : ''}">
                <header class="sx-acct-plan__head">
                  <h3 class="sx-acct-plan__name">${PLAN_NAMES.intermediate}</h3>
                  ${
                    tier === 'intermediate'
                      ? '<span class="sx-acct-pill sx-acct-pill--ok">Current</span>'
                      : `<span class="sx-acct-plan__save" data-sx-acct-save="intermediate">${PRICING.monthly.intermediate.save}</span>`
                  }
                </header>
                <p class="sx-acct-plan__price">
                  <strong data-sx-acct-price="intermediate">${PRICING.monthly.intermediate.label}</strong>
                  <span class="sx-acct-plan__unit">$<span data-sx-acct-period="intermediate">${PRICING.monthly.intermediate.period}</span></span>
                </p>
                <p class="sx-acct-plan__meta">
                  <s data-sx-acct-was="intermediate">${PRICING.monthly.intermediate.original}</s>
                  <span data-sx-acct-billed="intermediate">${PRICING.monthly.intermediate.billed}</span>
                </p>
                <p class="sx-acct-plan__desc">${PLAN_BLURBS.intermediate}</p>
                <ul class="sx-acct-plan__features">
                  ${PLAN_HIGHLIGHTS.intermediate.map((f) => `<li><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHtml(f)}</li>`).join('')}
                </ul>
                ${
                  tier === 'intermediate'
                    ? '<button type="button" class="sx-acct-btn" data-sx-acct-manage-plan>Manage plan</button>'
                    : tier === 'pro'
                      ? '<button type="button" class="sx-acct-btn" disabled>Included in Premium Plan</button>'
                      : '<button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-upgrade="intermediate">Upgrade to Ultra</button>'
                }
              </article>

              <article class="sx-acct-plan sx-acct-plan--best${tier === 'pro' ? ' is-current' : ''}">
                <header class="sx-acct-plan__head">
                  <h3 class="sx-acct-plan__name">${PLAN_NAMES.pro}</h3>
                  ${
                    tier === 'pro'
                      ? '<span class="sx-acct-pill sx-acct-pill--ok">Current</span>'
                      : `<span class="sx-acct-plan__save" data-sx-acct-save="pro">${PRICING.monthly.pro.save}</span>`
                  }
                </header>
                <p class="sx-acct-plan__price">
                  <strong data-sx-acct-price="pro">${PRICING.monthly.pro.label}</strong>
                  <span class="sx-acct-plan__unit">$<span data-sx-acct-period="pro">${PRICING.monthly.pro.period}</span></span>
                </p>
                <p class="sx-acct-plan__meta">
                  <s data-sx-acct-was="pro">${PRICING.monthly.pro.original}</s>
                  <span data-sx-acct-billed="pro">${PRICING.monthly.pro.billed}</span>
                </p>
                <p class="sx-acct-plan__desc">${PLAN_BLURBS.pro}</p>
                <ul class="sx-acct-plan__features">
                  ${PLAN_HIGHLIGHTS.pro.map((f) => `<li><i class="fa-solid fa-check" aria-hidden="true"></i>${escapeHtml(f)}</li>`).join('')}
                </ul>
                ${
                  tier === 'pro'
                    ? '<button type="button" class="sx-acct-btn" data-sx-acct-manage-plan>Manage plan</button>'
                    : '<button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-upgrade="pro">Upgrade to Premium</button>'
                }
              </article>
            </div>
          </div>

          <div class="sx-acct-card sx-acct-card--span">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Compare plans</h2>
            </div>
            ${comparisonHtml(tier)}
          </div>

          <div class="sx-acct-card sx-acct-card--span" data-sx-acct-billing-card>
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Billing &amp; invoices</h2>
            </div>
            <div data-sx-acct-billing><p class="sx-acct-hint">Loading billing history…</p></div>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-backtesting" aria-labelledby="sx-acct-tab-backtesting" data-sx-acct-panel="backtesting" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card sx-acct-card--span">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">New session defaults</h2>
            </div>
            <div class="sx-acct-fields sx-acct-fields--3">
              <div class="sx-acct-field">
                <label class="sx-acct-label" for="sx-acct-balance">Default account balance</label>
                ${acctStepper(
                  'default account balance',
                  `<input id="sx-acct-balance" class="sx-acct-input" type="number" min="1000" max="10000000" step="1000" value="${readDefaultSessionBalance()}" data-sx-acct-balance />`,
                )}
              </div>
              <div class="sx-acct-field">
                <label class="sx-acct-label" id="sx-acct-interval-label" for="sx-acct-interval">Default timeframe</label>
                ${acctPick(
                  'sx-acct-interval-label',
                  `<select id="sx-acct-interval" class="sx-acct-select" data-sx-acct-interval hidden>
                  ${SETTINGS_INTERVAL_OPTIONS.map((p) => `<option value="${p}"${p === defaultInterval ? ' selected' : ''}>${p}</option>`).join('')}
                </select>`,
                )}
              </div>
              <div class="sx-acct-field">
                <label class="sx-acct-label" id="sx-acct-strategy-label" for="sx-acct-strategy">Default strategy</label>
                ${acctPick(
                  'sx-acct-strategy-label',
                  `<select id="sx-acct-strategy" class="sx-acct-select" data-sx-acct-strategy hidden>
                  <option value="">No strategy preselected</option>
                  ${strategies
                    .map(
                      (s) =>
                        `<option value="${escapeAttr(s.id)}"${s.id === defaultStrategyId ? ' selected' : ''}>${escapeHtml(strategySelectLabel(s))}</option>`,
                    )
                    .join('')}
                </select>`,
                )}
              </div>
            </div>
            <label class="sx-acct-toggle" for="sx-acct-confirm-close">
              <input id="sx-acct-confirm-close" type="checkbox" data-sx-acct-confirm-close ${readConfirmCloseTrade() ? 'checked' : ''} />
              <span>
                <strong>Confirm before closing trades</strong>
              </span>
            </label>
            <div class="sx-acct-actions">
              <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-save-backtesting>Save defaults</button>
            </div>
            <p class="sx-acct-saved" data-sx-acct-backtesting-saved aria-live="polite"></p>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-costs" aria-labelledby="sx-acct-tab-costs" data-sx-acct-panel="costs" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Trading costs</h2>
            </div>
            <div class="sx-acct-fields">
              <div class="sx-acct-field">
                <label class="sx-acct-label" for="sx-acct-commission">Commission per trade (USD)</label>
                ${acctStepper(
                  'commission',
                  `<input id="sx-acct-commission" class="sx-acct-input" type="number" min="0" max="1000" step="0.5" value="${readDefaultCommission()}" data-sx-acct-commission />`,
                )}
              </div>
              <div class="sx-acct-field">
                <label class="sx-acct-label" id="sx-acct-slippage-label" for="sx-acct-slippage-mode">Spread / slippage</label>
                ${acctPick(
                  'sx-acct-slippage-label',
                  `<select id="sx-acct-slippage-mode" class="sx-acct-select" data-sx-acct-slippage-mode hidden>
                  <option value="auto"${slippageMode === 'auto' ? ' selected' : ''}>Automatic per symbol</option>
                  <option value="fixed"${slippageMode === 'fixed' ? ' selected' : ''}>Fixed for all symbols</option>
                </select>`,
                )}
              </div>
              <div class="sx-acct-field" data-sx-acct-slippage-fixed-field ${slippageMode === 'fixed' ? '' : 'hidden'}>
                <label class="sx-acct-label" for="sx-acct-slippage-fixed">Fixed slippage (price units)</label>
                ${acctStepper(
                  'fixed slippage',
                  `<input id="sx-acct-slippage-fixed" class="sx-acct-input" type="number" min="0" max="100" step="0.0001" value="${readFixedSlippage()}" data-sx-acct-slippage-fixed />`,
                )}
              </div>
            </div>
            <div class="sx-acct-actions">
              <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-save-costs>Save costs</button>
            </div>
            <p class="sx-acct-saved" data-sx-acct-costs-saved aria-live="polite"></p>
          </div>

          <div class="sx-acct-card">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Automatic slippage</h2>
            </div>
            <table class="sx-acct-table">
              <thead><tr><th scope="col">Instrument</th><th scope="col">Example</th><th scope="col">Slippage</th></tr></thead>
              <tbody>
                ${SLIPPAGE_REFERENCE.map(
                  (r) =>
                    `<tr><td>${escapeHtml(r.label)}</td><td>${escapeHtml(r.sample)}</td><td>${defaultBacktestSlippage(r.sample)}</td></tr>`,
                ).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-usage" aria-labelledby="sx-acct-tab-usage" data-sx-acct-panel="usage" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card sx-acct-card--span">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Sessions</h2>
            </div>
            <dl class="sx-acct-stats">
              <div><dt>Total sessions</dt><dd>${stats?.total ?? 0}</dd></div>
              <div><dt>Backtest sessions</dt><dd>${stats?.backtest ?? 0}</dd></div>
              <div><dt>Prop sessions</dt><dd>${stats?.prop ?? 0}</dd></div>
              <div><dt>With backtest run</dt><dd>${stats?.withBacktest ?? 0}</dd></div>
              <div><dt>With paper journal</dt><dd>${stats?.withJournal ?? 0}</dd></div>
              <div><dt>Member since</dt><dd>${escapeHtml(memberSinceLabel)}</dd></div>
            </dl>
          </div>
        </div>
      </section>

      <section class="sx-acct__panel" role="tabpanel" id="sx-acct-panel-deleted" aria-labelledby="sx-acct-tab-deleted" data-sx-acct-panel="deleted" hidden tabindex="0">
        <div class="sx-acct__grid">
          <div class="sx-acct-card sx-acct-card--span">
            <div class="sx-acct-card__head">
              <h2 class="sx-acct-card__title">Recycle bin</h2>
            </div>
            <div data-sx-acct-deleted></div>
          </div>
        </div>
      </section>
    </div>
  `
  root.appendChild(shell)

  const q = <T extends HTMLElement>(sel: string) => shell.querySelector<T>(sel)

  /* ——— Tabs ——— */
  const tabButtons = Array.from(shell.querySelectorAll<HTMLButtonElement>('[data-sx-acct-tab]'))
  const panels = Array.from(shell.querySelectorAll<HTMLElement>('[data-sx-acct-panel]'))

  function selectTab(key: AccountTabKey, focus = false) {
    tabButtons.forEach((btn) => {
      const active = btn.dataset.sxAcctTab === key
      btn.setAttribute('aria-selected', active ? 'true' : 'false')
      btn.tabIndex = active ? 0 : -1
      if (active && focus) btn.focus()
    })
    panels.forEach((p) => {
      p.hidden = p.dataset.sxAcctPanel !== key
    })
    if (key === 'devices') void loadDevices()
    if (key === 'subscription') void loadBilling()
    if (key === 'deleted') renderDeleted()
  }

  /** Tab picked by the user — unlike `selectTab`, this reports back to the host. */
  function goToTab(key: AccountTabKey, focus = false) {
    selectTab(key, focus)
    opts.onTabChange?.(key)
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => goToTab(btn.dataset.sxAcctTab as AccountTabKey))
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      e.preventDefault()
      const i = tabButtons.indexOf(btn)
      const next = (i + (e.key === 'ArrowRight' ? 1 : tabButtons.length - 1)) % tabButtons.length
      goToTab(tabButtons[next]!.dataset.sxAcctTab as AccountTabKey, true)
    })
  })

  /* ——— Status lines. Each panel owns one, so they are keyed by element rather
     than sharing a single timer. Only success auto-clears: an error the user
     did not get to read is worse than one that lingers. ——— */
  const savedTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()

  function setStatus(el: HTMLElement | null, text: string, tone: 'ok' | 'busy' | 'error' = 'ok') {
    if (!el) return
    el.textContent = text
    el.classList.toggle('is-error', tone === 'error')
    el.classList.toggle('is-busy', tone === 'busy')
    const existing = savedTimers.get(el)
    if (existing) clearTimeout(existing)
    savedTimers.delete(el)
    if (tone !== 'ok') return
    savedTimers.set(
      el,
      setTimeout(() => {
        el.textContent = ''
        savedTimers.delete(el)
      }, 2200),
    )
  }

  const flashSaved = (el: HTMLElement | null, text = 'Saved') => setStatus(el, text)

  const accountSaved = q<HTMLElement>('[data-sx-acct-account-saved]')
  const backtestingSaved = q<HTMLElement>('[data-sx-acct-backtesting-saved]')
  const costsSaved = q<HTMLElement>('[data-sx-acct-costs-saved]')
  const passMsg = q<HTMLElement>('[data-sx-acct-pass-msg]')

  /* ——— Back / plan ——— */
  const onBack = () => opts.onBack?.()
  q('[data-sx-acct-back]')?.addEventListener('click', onBack)

  shell.querySelectorAll('[data-sx-acct-manage-plan]').forEach((b) => {
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const trigger = shell.querySelector<HTMLButtonElement>('#sx-acct-manage-trigger')
      const menu = shell.querySelector<HTMLElement>('#sx-acct-manage-menu')
      if (!trigger || !menu) return
      menu.hidden = false
      trigger.setAttribute('aria-expanded', 'true')
      trigger.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  })
  shell.querySelector('[data-sx-acct-switch-basic]')?.addEventListener('click', () => openCancelPanel())

  /* ——— Subscription tab: pricing switcher, checkout and invoices ——— */
  let cycle: BillingCycle = 'monthly'

  function applyCycle(next: BillingCycle) {
    cycle = next
    shell.querySelectorAll<HTMLButtonElement>('[data-sx-acct-cycle]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-sx-acct-cycle') === next)
    })
    ;(['intermediate', 'pro'] as const).forEach((plan) => {
      const price = PRICING[next][plan]
      const put = (field: string, text: string) => {
        const el = shell.querySelector(`[data-sx-acct-${field}="${plan}"]`)
        if (el) el.textContent = text
      }
      put('price', price.label)
      put('period', price.period)
      put('was', price.original)
      put('billed', price.billed)
      put('save', price.save)
    })
  }

  shell.querySelectorAll<HTMLButtonElement>('[data-sx-acct-cycle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-sx-acct-cycle')
      if (!isBillingCycle(next)) return
      const sub = latestBilling?.subscription ?? null
      const billingOpen = shell.querySelector('[data-sx-acct-manage-panel]:not([hidden]) [data-sx-acct-panel-cycle]')
      if (billingOpen && sub && isBillingCycle(sub.cycle)) {
        applyCycle(sub.cycle)
        return
      }
      applyCycle(next)
    })
  })
  applyCycle('monthly')

  /* ——— Manage Subscription dropdown: opens in place rather than navigating
     to the standalone subscription page. ——— */
  const managePicker = q<HTMLElement>('[data-sx-acct-manage-picker]')
  const manageTrigger = q<HTMLButtonElement>('#sx-acct-manage-trigger')
  const manageMenu = q<HTMLElement>('#sx-acct-manage-menu')

  function closeManageMenu() {
    if (!manageMenu) return
    manageMenu.hidden = true
    manageTrigger?.setAttribute('aria-expanded', 'false')
  }

  manageTrigger?.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!manageMenu) return
    if (manageMenu.hidden) {
      manageMenu.hidden = false
      manageTrigger.setAttribute('aria-expanded', 'true')
    } else {
      closeManageMenu()
    }
  })

  const managePanel = q<HTMLElement>('[data-sx-acct-manage-panel]')
  const managePanelTitle = q<HTMLElement>('[data-sx-acct-manage-panel-title]')
  const managePanelBody = q<HTMLElement>('[data-sx-acct-manage-panel-body]')

  function closeManagePanel() {
    if (managePanel) managePanel.hidden = true
  }

  function openManagePanel(title: string, html: string) {
    if (!managePanel || !managePanelTitle || !managePanelBody) return
    managePanelTitle.textContent = title
    managePanelBody.innerHTML = html
    managePanel.hidden = false
    managePanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }

  q('[data-sx-acct-manage-panel-close]')?.addEventListener('click', closeManagePanel)

  manageMenu?.querySelectorAll<HTMLButtonElement>('[data-sx-acct-manage-item]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.getAttribute('data-sx-acct-manage-item')
      closeManageMenu()
      if (kind === 'billing') openBillingCyclePanel()
      else if (kind === 'history') openHistoryPanel()
      else if (kind === 'address') openAddressPanel()
      else if (kind === 'pause') openPausePanel()
      else if (kind === 'cancel') openCancelPanel()
    })
  })

  const onDocumentClickManage = (e: MouseEvent) => {
    if (managePicker && !managePicker.contains(e.target as Node)) closeManageMenu()
  }
  document.addEventListener('click', onDocumentClickManage)

  const checkout = createCheckoutOverlay({
    // The plan is only granted once the server accepts the checkout.
    beforeComplete: (order, method) => recordCheckoutComplete(order, method),
    onComplete: (order) => {
      opts.writeTier?.(order.plan)
    },
    // The tab renders tier-dependent markup top to bottom, so the host remounts
    // it rather than us patching a dozen nodes in place.
    onDismissAfterComplete: () => opts.onTierChange?.(opts.readTier?.() ?? tier),
  })

  shell.querySelectorAll<HTMLButtonElement>('[data-sx-acct-upgrade]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const plan = btn.getAttribute('data-sx-acct-upgrade')
      if (plan === 'intermediate' || plan === 'pro') checkout.open(plan as CheckoutPlan, cycle)
    })
  })

  const billingHost = q<HTMLElement>('[data-sx-acct-billing]')
  let billingRequested = false
  let latestBilling: MyBilling | null = null

  function setPlanStat(field: string, text: string) {
    const el = q<HTMLElement>(`[data-sx-acct-plan-${field}]`)
    if (el) el.textContent = text
  }

  function applyBilling(data: MyBilling | null) {
    latestBilling = data
    const sub = data?.subscription ?? null
    const noSub = tier === 'free' ? 'No subscription' : 'Not recorded'
    if (sub && isBillingCycle(sub.cycle)) applyCycle(sub.cycle)
    setPlanStat('cycle', sub ? CYCLE_LABELS[sub.cycle] : tier === 'free' ? '—' : 'Monthly')
    setPlanStat('renews', sub ? formatDate(sub.currentPeriodEnd) : '—')
    setPlanStat('status', sub ? sub.status.charAt(0).toUpperCase() + sub.status.slice(1) : noSub)

    // The Pause menu item doubles as Resume once a subscription is actually
    // paused, so the entry point to get out of the state is the same one
    // that got you into it.
    const paused = sub?.status === 'paused'
    const canceling = sub?.status === 'active' && sub.cancelAtPeriodEnd === true
    const pauseTitle = q<HTMLElement>('[data-sx-acct-manage-pause-title]')
    const pauseSub = q<HTMLElement>('[data-sx-acct-manage-pause-sub]')
    const pauseIco = q<HTMLElement>('[data-sx-acct-manage-pause-ico]')
    if (pauseTitle) pauseTitle.textContent = paused ? 'Resume subscription' : 'Pause subscription'
    if (pauseSub) {
      pauseSub.textContent = paused
        ? sub?.resumeAt
          ? `Billing restarts ${formatDate(sub.resumeAt)}`
          : 'Billing is off until you resume'
        : 'Temporarily stop billing'
    }
    if (pauseIco) pauseIco.className = paused ? 'fa-solid fa-play' : 'fa-solid fa-pause'
    const cancelTitle = q<HTMLElement>('[data-sx-acct-manage-cancel-title]')
    const cancelSub = q<HTMLElement>('[data-sx-acct-manage-cancel-sub]')
    if (cancelTitle) cancelTitle.textContent = canceling ? 'Undo cancellation' : 'Cancel subscription'
    if (cancelSub) {
      cancelSub.textContent = canceling && sub ? `Access until ${formatDate(sub.currentPeriodEnd)}` : 'End renewals at period end'
    }
    if (sub?.status === 'active' && sub.cancelAtPeriodEnd) {
      setPlanStat('status', `Ends ${formatDate(sub.currentPeriodEnd)}`)
    } else if (sub?.status === 'paused') {
      const until = sub.accessUntil && Date.now() < sub.accessUntil ? ` · until ${formatDate(sub.accessUntil)}` : ''
      setPlanStat('status', `Paused${until}`)
    }

    if (!billingHost) return

    const summary = sub
      ? `<dl class="sx-acct-stats sx-acct-stats--tight" style="margin-bottom:16px">
          <div><dt>Subscription</dt><dd>${escapeHtml(PLAN_NAMES[sub.plan])}</dd></div>
          <div><dt>Billing cycle</dt><dd>${CYCLE_LABELS[sub.cycle]}</dd></div>
          <div><dt>Monthly value</dt><dd>${escapeHtml(formatAmount(sub.mrr))}</dd></div>
          <div><dt>${sub.cancelAtPeriodEnd ? 'Access until' : sub.status === 'paused' ? 'Paid through' : 'Next charge'}</dt><dd>${escapeHtml(formatDate(sub.status === 'paused' && sub.accessUntil ? sub.accessUntil : sub.currentPeriodEnd))}</dd></div>
        </dl>`
      : ''

    const rows = data?.transactions ?? []
    const history = rows.length
      ? `<div class="sx-acct-tablewrap">
          <table class="sx-acct-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Plan</th>
                <th scope="col">Cycle</th>
                <th scope="col">Method</th>
                <th scope="col">Status</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map(
                  (t) => `<tr>
                    <td>${escapeHtml(formatDate(t.ts))}</td>
                    <td>${escapeHtml(PLAN_NAMES[t.plan])}</td>
                    <td>${CYCLE_LABELS[t.cycle]}</td>
                    <td>${escapeHtml(t.method)}</td>
                    <td>${escapeHtml(t.status)}</td>
                    <td>${escapeHtml(formatAmount(t.total))}</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : `<div class="sx-acct-empty">
          <i class="fa-regular fa-file-lines" aria-hidden="true"></i>
          <strong>No payments yet</strong>
          <span>Invoices show up here as soon as your first upgrade goes through.</span>
        </div>`

    billingHost.innerHTML = `${summary}${history}`
  }

  async function loadBilling(force = false) {
    if (billingRequested && !force) return
    billingRequested = true
    if (isGuest) {
      setPlanStat('cycle', '—')
      setPlanStat('renews', '—')
      setPlanStat('status', 'Guest mode')
      if (billingHost) {
        billingHost.innerHTML = `<div class="sx-acct-empty">
          <i class="fa-regular fa-user" aria-hidden="true"></i>
          <strong>Guest mode has no billing</strong>
          <span>Create an account to subscribe and keep your invoices.</span>
        </div>`
      }
      return
    }
    applyBilling(await fetchMyBilling())
  }

  async function refreshBilling() {
    billingRequested = false
    await loadBilling(true)
  }

  /* ——— Manage Subscription panels: billing cycle, address, pause/resume,
     cancel. Each renders into the shared panel and wires its own controls
     right after, since innerHTML swaps discard any previous listeners. ——— */
  function upgradeHintPanel(title: string): string {
    return `<p class="sx-acct-hint">You're on the Basic plan, so there's nothing to manage yet.</p>
      <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-panel-scroll-plans>${escapeHtml(title)}</button>`
  }

  function wirePanelScrollToPlans() {
    managePanelBody?.querySelector('[data-sx-acct-panel-scroll-plans]')?.addEventListener('click', () => {
      closeManagePanel()
      q('[data-sx-acct-plans]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function openBillingCyclePanel() {
    const sub = latestBilling?.subscription ?? null
    if (sub && isBillingCycle(sub.cycle)) applyCycle(sub.cycle)
    if (!sub || sub.status !== 'active') {
      openManagePanel('Billing option', upgradeHintPanel('View plans'))
      wirePanelScrollToPlans()
      return
    }
    const others = BILLING_CYCLES.filter((c) => c !== sub.cycle)
    const cycleRank = (c: BillingCycle) => (c === 'yearly' ? 2 : c === 'quarterly' ? 1 : 0)
    const hasUpgrade = others.some((c) => cycleRank(c) > cycleRank(sub.cycle))
    const lead = hasUpgrade
      ? `You're on the ${CYCLE_LABELS[sub.cycle]} cycle for ${PLAN_NAMES[sub.plan]}. A longer cycle is charged today through checkout, the same way an upgrade is, and starts a fresh period. A shorter cycle switches today with no extra charge.`
      : `You're on the ${CYCLE_LABELS[sub.cycle]} cycle for ${PLAN_NAMES[sub.plan]}. Switching to a shorter cycle starts a fresh period today and is not charged.`
    const html = `
      <p class="sx-acct-manage-panel__lead">${escapeHtml(lead)}</p>
      <div class="sx-acct-manage-panel__actions">
        ${others
          .map((c) => {
            const upgrade = cycleRank(c) > cycleRank(sub.cycle)
            const price = PRICING[c][sub.plan].amount
            const label = upgrade
              ? `Switch to ${CYCLE_LABELS[c]} · $${price}`
              : `Switch to ${CYCLE_LABELS[c]}`
            return `<button type="button" class="sx-acct-btn${upgrade ? ' sx-acct-btn--primary' : ''}" data-sx-acct-panel-cycle="${c}">${escapeHtml(label)}</button>`
          })
          .join('')}
      </div>
      <p class="sx-acct-manage-panel__status" data-sx-acct-panel-msg></p>`
    openManagePanel('Billing option', html)
    const msg = managePanelBody?.querySelector<HTMLElement>('[data-sx-acct-panel-msg]')
    managePanelBody?.querySelectorAll<HTMLButtonElement>('[data-sx-acct-panel-cycle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.getAttribute('data-sx-acct-panel-cycle')
        if (!isBillingCycle(next)) return
        if (cycleRank(next) > cycleRank(sub.cycle)) {
          closeManagePanel()
          checkout.open(sub.plan, next)
          return
        }
        btn.disabled = true
        if (msg) msg.textContent = 'Updating…'
        void changeBillingCycle(next).then((result) => {
          if (!result.ok) {
            btn.disabled = false
            if (msg) {
              msg.textContent =
                result.error === 'payment_required'
                  ? 'That cycle has to be paid through checkout.'
                  : 'Could not update your billing cycle. Try again.'
            }
            return
          }
          applyCycle(next)
          void refreshBilling().then(() => openBillingCyclePanel())
        })
      })
    })
  }

  function openAddressPanel() {
    if (isGuest) {
      openManagePanel('Billing & shipping address', '<p class="sx-acct-hint">Create an account to save a billing address.</p>')
      return
    }
    const addr = latestBilling?.address
    const field = (label: string, key: keyof BillingAddress, value: string, required = true) =>
      `<label class="sx-acct-manage-panel__field">${escapeHtml(label)}<input type="text" data-sx-acct-panel-addr="${key}" value="${escapeAttr(value)}" ${required ? 'required' : ''} /></label>`
    const html = `
      ${field('Full name', 'fullName', addr?.fullName ?? '')}
      ${field('Address line 1', 'line1', addr?.line1 ?? '')}
      ${field('Address line 2', 'line2', addr?.line2 ?? '', false)}
      <div class="sx-acct-manage-panel__row">
        ${field('City', 'city', addr?.city ?? '')}
        ${field('State / region', 'region', addr?.region ?? '', false)}
      </div>
      <div class="sx-acct-manage-panel__row">
        ${field('Postal code', 'postalCode', addr?.postalCode ?? '')}
        ${field('Country', 'country', addr?.country ?? '')}
      </div>
      <p class="sx-acct-manage-panel__status" data-sx-acct-panel-msg></p>
      <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-panel-save-address>Save address</button>`
    openManagePanel('Billing & shipping address', html)
    const msg = managePanelBody?.querySelector<HTMLElement>('[data-sx-acct-panel-msg]')
    managePanelBody?.querySelector('[data-sx-acct-panel-save-address]')?.addEventListener('click', () => {
      const read = (key: keyof BillingAddress) =>
        managePanelBody?.querySelector<HTMLInputElement>(`[data-sx-acct-panel-addr="${key}"]`)?.value.trim() ?? ''
      const payload = {
        fullName: read('fullName'),
        line1: read('line1'),
        line2: read('line2'),
        city: read('city'),
        region: read('region'),
        postalCode: read('postalCode'),
        country: read('country'),
      }
      if (!payload.fullName || !payload.line1 || !payload.city || !payload.postalCode || !payload.country) {
        if (msg) msg.textContent = 'Fill in name, address, city, postal code, and country.'
        return
      }
      if (msg) msg.textContent = 'Saving…'
      void saveBillingAddress(payload).then((result) => {
        if (!result.ok) {
          if (msg) msg.textContent = 'Could not save your address. Try again.'
          return
        }
        if (latestBilling) latestBilling = { ...latestBilling, address: result.address }
        if (msg) msg.textContent = 'Address saved.'
      })
    })
  }

  function applySubscriptionResult(result: { ok: true; subscription: NonNullable<MyBilling['subscription']> } | { ok: false }) {
    if (!result.ok) return false
    const next = entitledPlanFromSubscription(result.subscription)
    opts.writeTier?.(next)
    void refreshBilling().then(() => {
      closeManagePanel()
      opts.onTierChange?.(next)
    })
    return true
  }

  function openHistoryPanel() {
    const rows = latestBilling?.transactions ?? []
    const html = rows.length
      ? `<div class="sx-acct-tablewrap">
          <table class="sx-acct-table">
            <thead><tr><th scope="col">Date</th><th scope="col">Plan</th><th scope="col">Total</th><th scope="col">Invoice</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (t) => `<tr>
                    <td>${escapeHtml(formatDate(t.ts))}</td>
                    <td>${escapeHtml(PLAN_NAMES[t.plan])}</td>
                    <td>${escapeHtml(formatAmount(t.total))}</td>
                    <td><a href="/api/billing/invoices/${encodeURIComponent(t.id)}">PDF</a></td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : `<div class="sx-acct-empty">
          <i class="fa-regular fa-file-lines" aria-hidden="true"></i>
          <strong>No payments yet</strong>
          <span>Invoices show up here as soon as your first upgrade goes through.</span>
        </div>`
    openManagePanel('Payment history', html)
  }

  function openPausePanel() {
    const sub = latestBilling?.subscription ?? null
    if (sub?.status === 'paused') {
      const accessLeft = sub.accessUntil && Date.now() < sub.accessUntil
      const restart = sub.resumeAt ? ` Billing turns back on ${formatDate(sub.resumeAt)}.` : ' It stays paused until you resume.'
      const html = `
        <p class="sx-acct-manage-panel__lead">${escapeHtml(PLAN_NAMES[sub.plan])} is paused.${accessLeft ? ` You keep it until ${escapeHtml(formatDate(sub.accessUntil!))}, which is already paid.` : ' Billing is off, so the account is on Basic limits.'}${escapeHtml(restart)}</p>
        <p class="sx-acct-manage-panel__status" data-sx-acct-panel-msg></p>
        <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-panel-resume>Resume subscription</button>`
      openManagePanel('Resume subscription', html)
      const msg = managePanelBody?.querySelector<HTMLElement>('[data-sx-acct-panel-msg]')
      managePanelBody?.querySelector<HTMLButtonElement>('[data-sx-acct-panel-resume]')?.addEventListener('click', (e) => {
        const btn = e.currentTarget as HTMLButtonElement
        btn.disabled = true
        if (msg) msg.textContent = 'Resuming…'
        void resumeBillingSubscription().then((result) => {
          if (!applySubscriptionResult(result)) {
            btn.disabled = false
            if (msg) msg.textContent = 'Could not resume. Try again.'
          }
        })
      })
      return
    }
    if (!sub || sub.status !== 'active') {
      openManagePanel('Pause subscription', upgradeHintPanel('View plans'))
      wirePanelScrollToPlans()
      return
    }
    const until = formatDate(sub.currentPeriodEnd)
    const html = `
      <p class="sx-acct-manage-panel__lead">Pause ${escapeHtml(PLAN_NAMES[sub.plan])}. You keep it until ${escapeHtml(until)}, which is already paid. After that, billing stays off and the account moves to Basic limits.</p>
      <div class="sx-acct-manage-panel__actions">
        <button type="button" class="sx-acct-btn" data-sx-acct-panel-pause="1">1 month</button>
        <button type="button" class="sx-acct-btn" data-sx-acct-panel-pause="2">2 months</button>
        <button type="button" class="sx-acct-btn" data-sx-acct-panel-pause="3">3 months</button>
        <button type="button" class="sx-acct-btn" data-sx-acct-panel-pause="0">Until I resume</button>
      </div>
      <p class="sx-acct-manage-panel__status" data-sx-acct-panel-msg></p>`
    openManagePanel('Pause subscription', html)
    const msg = managePanelBody?.querySelector<HTMLElement>('[data-sx-acct-panel-msg]')
    managePanelBody?.querySelectorAll<HTMLButtonElement>('[data-sx-acct-panel-pause]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const months = Number(btn.getAttribute('data-sx-acct-panel-pause'))
        managePanelBody?.querySelectorAll<HTMLButtonElement>('[data-sx-acct-panel-pause]').forEach((b) => {
          b.disabled = true
        })
        if (msg) msg.textContent = 'Pausing…'
        void pauseBillingSubscription(months > 0 ? months : null).then((result) => {
          if (!applySubscriptionResult(result)) {
            managePanelBody?.querySelectorAll<HTMLButtonElement>('[data-sx-acct-panel-pause]').forEach((b) => {
              b.disabled = false
            })
            if (msg) msg.textContent = 'Could not pause. Try again.'
          }
        })
      })
    })
  }

  function openCancelPanel() {
    const sub = latestBilling?.subscription ?? null
    if (sub?.status === 'canceled') {
      openManagePanel(
        'Cancel subscription',
        `<p class="sx-acct-hint">Your ${escapeHtml(PLAN_NAMES[sub.plan])} subscription ended${sub.canceledAt ? ` on ${escapeHtml(formatDate(sub.canceledAt))}` : ''}. Pick a plan below to subscribe again.</p>`,
      )
      return
    }
    if (sub?.status === 'active' && sub.cancelAtPeriodEnd) {
      const html = `
        <p class="sx-acct-manage-panel__lead">Renewal is off. You keep ${escapeHtml(PLAN_NAMES[sub.plan])} until ${escapeHtml(formatDate(sub.currentPeriodEnd))}, then the account moves to Basic.</p>
        <p class="sx-acct-manage-panel__status" data-sx-acct-panel-msg></p>
        <button type="button" class="sx-acct-btn sx-acct-btn--primary" data-sx-acct-panel-keep>Keep my subscription</button>`
      openManagePanel('Undo cancellation', html)
      const msg = managePanelBody?.querySelector<HTMLElement>('[data-sx-acct-panel-msg]')
      managePanelBody?.querySelector<HTMLButtonElement>('[data-sx-acct-panel-keep]')?.addEventListener('click', (e) => {
        const btn = e.currentTarget as HTMLButtonElement
        btn.disabled = true
        if (msg) msg.textContent = 'Restoring renewal…'
        void keepBillingSubscription().then((result) => {
          if (!applySubscriptionResult(result)) {
            btn.disabled = false
            if (msg) msg.textContent = 'Could not restore renewal. Try again.'
          }
        })
      })
      return
    }
    if (!sub || (sub.status !== 'active' && sub.status !== 'paused')) {
      openManagePanel('Cancel subscription', upgradeHintPanel('View plans'))
      wirePanelScrollToPlans()
      return
    }
    const ends = sub.status === 'paused' && sub.accessUntil ? sub.accessUntil : sub.currentPeriodEnd
    const html = `
      <p class="sx-acct-manage-panel__lead">Cancel renewal for ${escapeHtml(PLAN_NAMES[sub.plan])}? You keep it until ${escapeHtml(formatDate(ends))}. After that it will not renew and the account moves to Basic.</p>
      <p class="sx-acct-manage-panel__status" data-sx-acct-panel-msg></p>
      <button type="button" class="sx-acct-btn sx-acct-btn--danger" data-sx-acct-panel-cancel>Cancel renewal</button>`
    openManagePanel('Cancel subscription', html)
    const msg = managePanelBody?.querySelector<HTMLElement>('[data-sx-acct-panel-msg]')
    managePanelBody?.querySelector<HTMLButtonElement>('[data-sx-acct-panel-cancel]')?.addEventListener('click', (e) => {
      const btn = e.currentTarget as HTMLButtonElement
      btn.disabled = true
      if (msg) msg.textContent = 'Canceling renewal…'
      void cancelBillingSubscription().then((result) => {
        if (!applySubscriptionResult(result)) {
          btn.disabled = false
          if (msg) msg.textContent = 'Could not cancel. Try again.'
        }
      })
    })
  }

  /* ——— Avatar ——— */
  const dpPreview = q<HTMLElement>('[data-sx-acct-dp-preview]')
  const dpFile = q<HTMLInputElement>('[data-sx-acct-dp-file]')
  const dpRemove = q<HTMLButtonElement>('[data-sx-acct-dp-remove]')

  function applyAvatar(url: string | null) {
    const name = q<HTMLInputElement>('[data-sx-acct-username]')?.value ?? displayName
    if (dpPreview) dpPreview.innerHTML = avatarMarkup(initialsFrom(name), url)
    if (dpRemove) dpRemove.hidden = !url
  }

  q('[data-sx-acct-dp-change]')?.addEventListener('click', () => dpFile?.click())

  dpFile?.addEventListener('change', () => {
    const file = dpFile.files?.[0]
    if (!file) return
    void compressAvatarFile(file)
      .then((dataUrl) => {
        writeUserAvatar(dataUrl)
        applyAvatar(dataUrl)
        opts.onAvatarChange?.()
        flashSaved(accountSaved, 'Photo updated')
      })
      .catch((err: unknown) => {
        setStatus(accountSaved, err instanceof Error ? err.message : 'Could not update photo.', 'error')
      })
      .finally(() => {
        dpFile.value = ''
      })
  })

  dpRemove?.addEventListener('click', () => {
    writeUserAvatar(null)
    applyAvatar(null)
    opts.onAvatarChange?.()
    flashSaved(accountSaved, 'Photo removed')
  })

  /* ——— Account tab: name, username, timezone and language all commit together
     on "Save changes", so nothing on this tab applies until you ask for it. ——— */
  const usernameInput = q<HTMLInputElement>('[data-sx-acct-username]')
  const nameDisplay = q<HTMLElement>('[data-sx-acct-name-display]')
  const handleInput = q<HTMLInputElement>('[data-sx-acct-handle]')
  const handleHint = q<HTMLElement>('[data-sx-acct-handle-hint]')
  const timezoneSelect = q<HTMLSelectElement>('[data-sx-acct-timezone]')
  if (timezoneSelect) timezoneSelect.value = readUserTimezone()

  let pendingLocale = opts.readLocale()
  /** Username as the server last confirmed it, so we can skip a no-op write. */
  let savedHandle = ''

  const HANDLE_HELP =
    'Lowercase letters, numbers, and hyphens. You can sign in with this instead of your email.'

  function setHandleHint(text: string, tone: 'help' | 'ok' | 'error' = 'help') {
    if (!handleHint) return
    if (tone !== 'error' || !text) {
      handleHint.hidden = true
      handleHint.textContent = ''
      handleHint.classList.remove('is-error', 'is-ok')
      return
    }
    handleHint.hidden = false
    handleHint.textContent = text
    handleHint.classList.add('is-error')
    handleHint.classList.remove('is-ok')
  }

  if (!isGuest && handleInput) {
    void fetchAuthProfile().then((result) => {
      if (!result.ok) {
        handleInput.placeholder = ''
        setHandleHint(result.error, 'error')
        return
      }
      savedHandle = result.profile.username
      handleInput.value = savedHandle
      handleInput.placeholder = ''
      setHandleHint('You are using your current username.', 'ok')
    })
    handleInput.addEventListener('input', () => {
      const typed = handleInput.value.trim().toLowerCase()
      if (!savedHandle || typed === savedHandle) setHandleHint('You are using your current username.', 'ok')
      else setHandleHint(HANDLE_HELP)
    })
  }

  const onSaveAccount = () => {
    const next = usernameInput?.value.trim().slice(0, 48) || readDisplayName()
    writeDisplayName(next)
    if (usernameInput) usernameInput.value = next
    if (nameDisplay) nameDisplay.textContent = next
    shell.querySelectorAll('[data-sx-acct-avatar-fallback]').forEach((el) => {
      el.textContent = initialsFrom(next)
    })
    opts.onDisplayNameChange?.(next)

    if (timezoneSelect) writeUserTimezone(timezoneSelect.value)
    if (pendingLocale !== opts.readLocale()) opts.writeLocale(pendingLocale)

    // The username is the only part of this tab the server owns, so it is the
    // only part that can fail. Everything above has already been applied.
    const handle = handleInput?.value.trim().toLowerCase() ?? ''
    if (isGuest || !handleInput || !handle || handle === savedHandle) {
      flashSaved(accountSaved, 'Changes saved')
      return
    }
    setStatus(accountSaved, 'Saving…', 'busy')
    void updateAuthProfile({ name: next, username: handle }).then((result) => {
      if (!result.ok) {
        handleInput.value = savedHandle
        setHandleHint(result.error, 'error')
        setStatus(accountSaved, 'Everything else saved — username unchanged', 'error')
        return
      }
      savedHandle = result.profile.username
      handleInput.value = savedHandle
      setHandleHint('You are using your current username.', 'ok')
      flashSaved(accountSaved, 'Changes saved')
    })
  }
  q('[data-sx-acct-save-account]')?.addEventListener('click', onSaveAccount)
  const saveOnEnter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    onSaveAccount()
  }
  usernameInput?.addEventListener('keydown', saveOnEnter)
  handleInput?.addEventListener('keydown', saveOnEnter)

  /* ——— Change email. Separate from "Save changes" because it needs the
     password and re-issues the session. ——— */
  const emailForm = q<HTMLElement>('[data-sx-acct-email-form]')
  const emailCurrent = q<HTMLInputElement>('[data-sx-acct-email-current]')
  const emailNew = q<HTMLInputElement>('[data-sx-acct-email-new]')
  const emailPass = q<HTMLInputElement>('[data-sx-acct-email-pass]')
  const emailMsg = q<HTMLElement>('[data-sx-acct-email-msg]')
  const emailOpen = q<HTMLButtonElement>('[data-sx-acct-email-open]')
  const emailSave = q<HTMLButtonElement>('[data-sx-acct-email-save]')

  function closeEmailForm() {
    if (emailForm) emailForm.hidden = true
    if (emailOpen) emailOpen.hidden = false
    if (emailNew) emailNew.value = ''
    if (emailPass) emailPass.value = ''
  }

  emailOpen?.addEventListener('click', () => {
    if (emailForm) emailForm.hidden = false
    emailOpen.hidden = true
    if (emailMsg) emailMsg.textContent = ''
    emailNew?.focus()
  })
  q('[data-sx-acct-email-cancel]')?.addEventListener('click', () => {
    closeEmailForm()
    if (emailMsg) emailMsg.textContent = ''
  })

  const onChangeEmail = () => {
    if (!emailNew || !emailPass || !emailSave) return
    const next = emailNew.value.trim()
    const password = emailPass.value
    if (!next || !password) {
      setStatus(emailMsg, 'Enter the new address and your password.', 'error')
      return
    }
    emailSave.disabled = true
    setStatus(emailMsg, 'Updating…', 'busy')
    void changeAuthEmail(password, next)
      .then((result) => {
        if (!result.ok) {
          setStatus(emailMsg, result.error, 'error')
          return
        }
        if (emailCurrent) emailCurrent.value = result.email
        const headerEmail = shell.querySelector('.sx-acct__email')
        if (headerEmail) headerEmail.textContent = result.email
        closeEmailForm()
        flashSaved(emailMsg, 'Email updated')
      })
      .finally(() => {
        emailSave.disabled = false
      })
  }
  emailSave?.addEventListener('click', onChangeEmail)
  emailPass?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    onChangeEmail()
  })

  const localePicker = q<HTMLElement>('[data-sx-acct-locale-picker]')
  const localeTrigger = q<HTMLButtonElement>('#sx-acct-locale-trigger')
  const localeMenu = q<HTMLElement>('#sx-acct-locale-menu')
  const localeValue = q<HTMLElement>('[data-sx-acct-locale-value]')

  function localeLabel(code: string): string {
    const match = opts.localeOptions.find((l) => l.code === code)
    return match ? dashLocaleMenuLabel(match.code, match.name) : code.toUpperCase()
  }

  const floatedMenus = new Map<HTMLElement, { home: HTMLElement; trigger: HTMLElement }>()

  function paintFloatMenu(menu: HTMLElement) {
    const style = getComputedStyle(shell)
    for (const name of ['--panel', '--raise', '--raise2', '--line', '--line2', '--tx', '--dim', '--accent'] as const) {
      const value = style.getPropertyValue(name)
      if (value) menu.style.setProperty(name, value)
    }
    menu.style.fontFamily = style.fontFamily
  }

  function placeFloatMenu(menu: HTMLElement, trigger: HTMLElement): boolean {
    const rect = trigger.getBoundingClientRect()
    if (rect.bottom < 8 || rect.top > window.innerHeight - 8) return false
    const gap = 6
    const max = 280
    menu.hidden = false
    menu.style.left = `${rect.left}px`
    menu.style.width = `${rect.width}px`
    const needed = Math.min(menu.scrollHeight, max)
    const spaceBelow = window.innerHeight - rect.bottom - gap - 12
    const spaceAbove = rect.top - gap - 12
    if (spaceBelow >= Math.min(needed, 160) || spaceBelow >= spaceAbove) {
      menu.style.top = `${rect.bottom + gap}px`
      menu.style.maxHeight = `${Math.max(140, Math.min(max, spaceBelow))}px`
    } else {
      const height = Math.max(140, Math.min(max, spaceAbove))
      menu.style.maxHeight = `${height}px`
      menu.style.top = `${Math.max(8, rect.top - gap - height)}px`
    }
    return true
  }

  function dockFloatMenu(menu: HTMLElement) {
    const state = floatedMenus.get(menu)
    floatedMenus.delete(menu)
    menu.hidden = true
    menu.classList.remove('sx-acct-menu--float')
    menu.style.left = ''
    menu.style.top = ''
    menu.style.width = ''
    menu.style.maxHeight = ''
    if (state && menu.parentElement !== state.home) state.home.appendChild(menu)
  }

  function floatMenu(home: HTMLElement, trigger: HTMLElement, menu: HTMLElement) {
    floatedMenus.set(menu, { home, trigger })
    if (menu.parentElement !== document.body) document.body.appendChild(menu)
    menu.classList.add('sx-acct-menu--float')
    paintFloatMenu(menu)
    if (!placeFloatMenu(menu, trigger)) dockFloatMenu(menu)
  }

  function closeLocaleMenu() {
    if (!localeMenu) return
    dockFloatMenu(localeMenu)
    localeTrigger?.setAttribute('aria-expanded', 'false')
  }

  if (localeMenu) {
    localeMenu.innerHTML = opts.localeOptions
      .map((l) => {
        const active = l.code === opts.readLocale()
        return `<button type="button" class="sx-acct-locale__option${active ? ' sx-acct-locale__option--active' : ''}" role="option" data-locale-code="${l.code}" aria-selected="${active ? 'true' : 'false'}">${dashLocaleMenuLabel(l.code, l.name)}</button>`
      })
      .join('')
  }
  if (localeValue) localeValue.textContent = localeLabel(opts.readLocale())

  localeTrigger?.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    closeAcctPicks()
    if (!localeMenu) return
    if (!floatedMenus.has(localeMenu) && localePicker) {
      floatMenu(localePicker, localeTrigger, localeMenu)
      localeTrigger.setAttribute('aria-expanded', localeMenu.hidden ? 'false' : 'true')
    } else {
      closeLocaleMenu()
    }
  })

  localeMenu?.querySelectorAll<HTMLButtonElement>('.sx-acct-locale__option').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      const code = btn.dataset.localeCode
      if (!code) return
      pendingLocale = code
      if (localeValue) localeValue.textContent = localeLabel(code)
      localeMenu.querySelectorAll<HTMLButtonElement>('.sx-acct-locale__option').forEach((o) => {
        const active = o.dataset.localeCode === code
        o.classList.toggle('sx-acct-locale__option--active', active)
        o.setAttribute('aria-selected', active ? 'true' : 'false')
      })
      closeLocaleMenu()
    })
  })

  function pickMenu(pick: HTMLElement): HTMLElement | null {
    const inside = pick.querySelector<HTMLElement>('[data-sx-acct-pick-menu]')
    if (inside) return inside
    for (const [menu, state] of floatedMenus) {
      if (state.home === pick) return menu
    }
    return null
  }

  function closeAcctPicks(keep?: Node | null) {
    shell.querySelectorAll<HTMLElement>('[data-sx-acct-pick]').forEach((pick) => {
      const menu = pickMenu(pick)
      if (keep && (pick.contains(keep) || (menu?.contains(keep) ?? false))) return
      const trigger = pick.querySelector<HTMLButtonElement>('[data-sx-acct-pick-trigger]')
      if (menu) dockFloatMenu(menu)
      trigger?.setAttribute('aria-expanded', 'false')
    })
  }

  function syncAcctPick(pick: HTMLElement) {
    const select = pick.querySelector('select')
    const valueEl = pick.querySelector<HTMLElement>('[data-sx-acct-pick-value]')
    const menu = pickMenu(pick)
    if (!select || !valueEl || !menu) return
    const selected = select.selectedOptions[0]
    valueEl.textContent = selected?.textContent ?? ''
    menu.innerHTML = [...select.options]
      .map((opt, index) => {
        const active = index === select.selectedIndex
        return `<button type="button" class="sx-acct-pick__option${active ? ' is-active' : ''}" role="option" data-sx-acct-pick-option="${index}" aria-selected="${active ? 'true' : 'false'}">${escapeHtml(opt.textContent ?? '')}</button>`
      })
      .join('')
  }

  shell.querySelectorAll<HTMLElement>('[data-sx-acct-pick]').forEach((pick) => {
    syncAcctPick(pick)
    const select = pick.querySelector('select')
    const trigger = pick.querySelector<HTMLButtonElement>('[data-sx-acct-pick-trigger]')
    const menu = pick.querySelector<HTMLElement>('[data-sx-acct-pick-menu]')
    trigger?.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      closeLocaleMenu()
      const willOpen = !menu || !floatedMenus.has(menu)
      closeAcctPicks()
      if (willOpen && menu && trigger) {
        floatMenu(pick, trigger, menu)
        trigger.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true')
      }
    })
    menu?.addEventListener('click', (e) => {
      const option = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-sx-acct-pick-option]')
      if (!option || !select) return
      e.preventDefault()
      e.stopPropagation()
      const index = Number(option.getAttribute('data-sx-acct-pick-option'))
      if (!Number.isInteger(index) || !select.options[index]) return
      select.selectedIndex = index
      select.dispatchEvent(new Event('change', { bubbles: true }))
      syncAcctPick(pick)
      closeAcctPicks()
    })
  })

  shell.querySelectorAll<HTMLButtonElement>('[data-sx-acct-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = btn.closest('.sx-acct-stepper')?.querySelector<HTMLInputElement>('input')
      if (!input) return
      if (btn.getAttribute('data-sx-acct-step') === 'up') input.stepUp()
      else input.stepDown()
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
  })

  const onDocumentClick = (e: MouseEvent) => {
    const target = e.target as Node
    const inLocale = (localePicker?.contains(target) ?? false) || (localeMenu?.contains(target) ?? false)
    if (!inLocale) closeLocaleMenu()
    closeAcctPicks(target)
  }
  const onFloatLayout = () => {
    for (const [menu, state] of [...floatedMenus]) {
      if (!placeFloatMenu(menu, state.trigger)) dockFloatMenu(menu)
    }
  }
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onAcctPickKey)
  window.addEventListener('scroll', onFloatLayout, true)
  window.addEventListener('resize', onFloatLayout)

  function onAcctPickKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    closeLocaleMenu()
    closeAcctPicks()
  }

  /* ——— Backtesting defaults ——— */
  q('[data-sx-acct-save-backtesting]')?.addEventListener('click', () => {
    const balance = q<HTMLInputElement>('[data-sx-acct-balance]')
    const interval = q<HTMLSelectElement>('[data-sx-acct-interval]')
    const strategy = q<HTMLSelectElement>('[data-sx-acct-strategy]')
    const confirmClose = q<HTMLInputElement>('[data-sx-acct-confirm-close]')
    if (balance) writeDefaultSessionBalance(Number(balance.value))
    if (interval) writeDefaultChartInterval(interval.value)
    if (strategy?.value) writeDefaultStrategyId(strategy.value)
    if (confirmClose) writeConfirmCloseTrade(confirmClose.checked)
    flashSaved(backtestingSaved, 'Defaults saved')
  })

  /* ——— Spreads & commissions ——— */
  const slippageModeSelect = q<HTMLSelectElement>('[data-sx-acct-slippage-mode]')
  const slippageFixedField = q<HTMLElement>('[data-sx-acct-slippage-fixed-field]')

  slippageModeSelect?.addEventListener('change', () => {
    if (slippageFixedField) slippageFixedField.hidden = slippageModeSelect.value !== 'fixed'
  })

  q('[data-sx-acct-save-costs]')?.addEventListener('click', () => {
    const commission = q<HTMLInputElement>('[data-sx-acct-commission]')
    const fixed = q<HTMLInputElement>('[data-sx-acct-slippage-fixed]')
    if (commission) writeDefaultCommission(Number(commission.value))
    if (slippageModeSelect) writeSlippageMode(slippageModeSelect.value === 'fixed' ? 'fixed' : 'auto')
    if (fixed) writeFixedSlippage(Number(fixed.value))
    flashSaved(costsSaved, 'Costs saved')
  })

  /* ——— Devices ———
     The list lives on the account, not in this browser, so it has to be
     fetched. Loaded the first time the tab is opened rather than on mount. ——— */
  const devicesHost = q<HTMLElement>('[data-sx-acct-devices]')
  let devicesLoaded = false

  function renderDevicesMessage(icon: string, title: string, detail: string) {
    if (!devicesHost) return
    devicesHost.innerHTML = `<div class="sx-acct-empty"><i class="${icon}" aria-hidden="true"></i><strong>${escapeHtml(title)}</strong><span>${escapeHtml(detail)}</span></div>`
  }

  function renderDevices(devices: AuthDevice[]) {
    if (!devicesHost) return
    if (!devices.length) {
      renderDevicesMessage('fa-solid fa-desktop', 'No devices recorded yet', 'Sign in again and this browser will appear here.')
      return
    }
    devicesHost.innerHTML = `<div class="sx-acct-rows">${devices
      .map(
        (d) => `<div class="sx-acct-row${d.current ? ' sx-acct-row--current' : ''}">
        <div class="sx-acct-row__ico"><i class="${DEVICE_ICONS[d.kind] ?? DEVICE_ICONS.desktop}" aria-hidden="true"></i></div>
        <div class="sx-acct-row__copy">
          <p class="sx-acct-row__title">${escapeHtml(d.browser)} on ${escapeHtml(d.os)}${d.current ? '<span class="sx-acct-pill sx-acct-pill--ok">This device</span>' : ''}</p>
          <p class="sx-acct-row__meta">Last active ${escapeHtml(formatRelative(d.lastSeenAt))} · First seen ${escapeHtml(formatDateTime(d.firstSeenAt))}${d.ip ? ` · ${escapeHtml(d.ip)}` : ''}</p>
        </div>
        <div class="sx-acct-row__actions">
          <button type="button" class="sx-acct-btn sx-acct-btn--danger" data-sx-acct-revoke="${escapeAttr(d.id)}">${d.current ? 'Sign out' : 'Sign out device'}</button>
        </div>
      </div>`,
      )
      .join('')}</div>`

    devicesHost.querySelectorAll<HTMLButtonElement>('[data-sx-acct-revoke]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-sx-acct-revoke')
        if (!id) return
        const device = devices.find((d) => d.id === id)
        const label = device ? `${device.browser} on ${device.os}` : 'this device'
        if (!window.confirm(`Sign out ${label}? That browser will need to sign in again.`)) return
        btn.disabled = true
        btn.textContent = 'Signing out…'
        void revokeAuthDevice(id).then((result) => {
          if (!result.ok) {
            btn.disabled = false
            btn.textContent = 'Sign out device'
            renderDevicesMessage('fa-solid fa-triangle-exclamation', 'Could not sign that device out', result.error)
            return
          }
          // Revoking your own device invalidates this page's session, so send
          // the user to login rather than leaving a dead UI behind.
          if (result.signedOutSelf) {
            window.location.assign(resolveAppPath('login'))
            return
          }
          void loadDevices(true)
        })
      })
    })
  }

  async function loadDevices(force = false) {
    if (!devicesHost || (devicesLoaded && !force)) return
    devicesLoaded = true
    if (isGuest) {
      renderDevicesMessage('fa-solid fa-user-lock', 'Guest sessions are not tied to an account', 'Sign in to see and manage the devices holding your session.')
      return
    }
    renderDevicesMessage('fa-solid fa-circle-notch fa-spin', 'Loading devices…', 'Fetching the sessions on your account.')
    const result = await fetchAuthDevices()
    if (!result.ok) {
      renderDevicesMessage('fa-solid fa-triangle-exclamation', 'Could not load your devices', result.error)
      return
    }
    renderDevices(result.devices)
  }

  /* ——— Deleted sessions ——— */
  const deletedHost = q<HTMLElement>('[data-sx-acct-deleted]')

  function renderDeleted() {
    if (!deletedHost) return
    const rows: DeletedSession[] = listDeletedSessions()
    if (!rows.length) {
      deletedHost.innerHTML = `<div class="sx-acct-empty"><i class="fa-regular fa-trash-can" aria-hidden="true"></i><strong>Nothing in the bin</strong><span>Kept for ${deletedSessionRetentionDays()} days after you delete a session.</span></div>`
      return
    }
    deletedHost.innerHTML = `<div class="sx-acct-rows">${rows
      .map(
        (s) => `<div class="sx-acct-row">
        <div class="sx-acct-row__ico"><i class="fa-regular fa-chart-bar" aria-hidden="true"></i></div>
        <div class="sx-acct-row__copy">
          <p class="sx-acct-row__title">${escapeHtml(s.name || 'Untitled session')}<span class="sx-acct-pill">${s.sessionType === 'prop' ? 'Prop' : 'Backtest'}</span></p>
          <p class="sx-acct-row__meta">${escapeHtml(s.assets || '—')} · Deleted ${escapeHtml(formatRelative(s.deletedAt))} · Created ${escapeHtml(formatDateTime(s.createdAt))}</p>
        </div>
        <div class="sx-acct-row__actions">
          <button type="button" class="sx-acct-btn" data-sx-acct-restore="${escapeAttr(s.id)}"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i> Restore</button>
          <button type="button" class="sx-acct-btn sx-acct-btn--danger" data-sx-acct-purge="${escapeAttr(s.id)}">Delete forever</button>
        </div>
      </div>`,
      )
      .join('')}</div>
      <div class="sx-acct-rows__foot">
        <p class="sx-acct-hint" style="margin:0">${rows.length} session${rows.length === 1 ? '' : 's'} recoverable for up to ${deletedSessionRetentionDays()} days.</p>
        <button type="button" class="sx-acct-btn sx-acct-btn--danger" data-sx-acct-empty-bin>Empty bin</button>
      </div>`

    deletedHost.querySelectorAll<HTMLButtonElement>('[data-sx-acct-restore]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-sx-acct-restore')
        if (!id) return
        if (opts.ensureSessionSlot && !(await opts.ensureSessionSlot())) return
        restoreSession(id)
        renderDeleted()
        opts.onSessionsChange?.()
      })
    })

    deletedHost.querySelectorAll<HTMLButtonElement>('[data-sx-acct-purge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-sx-acct-purge')
        if (!id) return
        const row = rows.find((s) => s.id === id)
        if (!window.confirm(`Permanently delete "${row?.name || 'this session'}"? This cannot be undone.`)) return
        purgeDeletedSession(id)
        renderDeleted()
      })
    })

    deletedHost.querySelector('[data-sx-acct-empty-bin]')?.addEventListener('click', () => {
      if (!window.confirm(`Permanently delete all ${rows.length} session${rows.length === 1 ? '' : 's'} in the bin? This cannot be undone.`)) return
      purgeAllDeletedSessions()
      renderDeleted()
    })
  }

  /* ——— Password ——— */
  const passCurrent = q<HTMLInputElement>('[data-sx-acct-pass-current]')
  const passNew = q<HTMLInputElement>('[data-sx-acct-pass-new]')
  const passConfirm = q<HTMLInputElement>('[data-sx-acct-pass-confirm]')
  const passSaveBtn = q<HTMLButtonElement>('[data-sx-acct-pass-save]')
  const strengthBox = q<HTMLElement>('[data-sx-acct-strength]')
  const strengthFill = q<HTMLElement>('[data-sx-acct-strength-fill]')
  const strengthLabel = q<HTMLElement>('[data-sx-acct-strength-label]')

  function syncPasswordStrength() {
    if (!passNew || !strengthBox || !strengthFill || !strengthLabel) return
    const pw = passNew.value
    strengthBox.hidden = pw.length === 0
    const checks = passwordChecks(pw)
    const { score, label } = passwordStrengthLabel(pw)
    strengthFill.style.width = `${(score / 5) * 100}%`
    strengthFill.dataset.level = String(score)
    strengthLabel.textContent = label ? `Strength: ${label}` : ''
    ;(Object.keys(checks) as Array<keyof typeof checks>).forEach((key) => {
      shell.querySelector(`[data-sx-acct-pass-rule="${key}"]`)?.classList.toggle('is-met', checks[key])
    })
  }
  passNew?.addEventListener('input', syncPasswordStrength)

  const passInputs = {
    current: passCurrent,
    new: passNew,
    confirm: passConfirm,
    email: emailPass,
  } as const
  shell.querySelectorAll<HTMLButtonElement>('[data-sx-acct-pass-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-sx-acct-pass-toggle') as keyof typeof passInputs | null
      const input = key ? passInputs[key] : null
      if (!input) return
      const show = input.type === 'password'
      input.type = show ? 'text' : 'password'
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password')
      btn.setAttribute('title', show ? 'Hide password' : 'Show password')
      btn.classList.toggle('is-active', show)
    })
  })

  const onPassSave = async () => {
    if (!passCurrent || !passNew || !passConfirm || !passMsg) return
    const checks = passwordChecks(passNew.value)
    if (!passCurrent.value) {
      setStatus(passMsg, 'Enter your current password.', 'error')
      return
    }
    if (!checks.length || !checks.upper || !checks.lower || !checks.number || !checks.special) {
      setStatus(passMsg, 'New password must meet all strength rules.', 'error')
      return
    }
    if (passNew.value !== passConfirm.value) {
      setStatus(passMsg, 'New passwords do not match.', 'error')
      return
    }
    if (passSaveBtn) passSaveBtn.disabled = true
    setStatus(passMsg, 'Updating…', 'busy')
    const result = await changePassword(passCurrent.value, passNew.value)
    if (passSaveBtn) passSaveBtn.disabled = false
    if (!result.ok) {
      setStatus(passMsg, result.error, 'error')
      return
    }
    passCurrent.value = ''
    passNew.value = ''
    passConfirm.value = ''
    syncPasswordStrength()
    flashSaved(passMsg, 'Password updated')
  }
  passSaveBtn?.addEventListener('click', () => {
    void onPassSave()
  })

  // Last, so the panel renderers it may kick off are all defined by now.
  selectTab(opts.initialTab && TABS.some((t) => t.key === opts.initialTab) ? opts.initialTab : 'account')

  return {
    showTab(tab) {
      if (TABS.some((t) => t.key === tab)) selectTab(tab)
    },
    dispose() {
      savedTimers.forEach((t) => clearTimeout(t))
      savedTimers.clear()
      checkout.dispose()
      for (const menu of [...floatedMenus.keys()]) dockFloatMenu(menu)
      document.removeEventListener('click', onDocumentClick)
      document.removeEventListener('keydown', onAcctPickKey)
      window.removeEventListener('scroll', onFloatLayout, true)
      window.removeEventListener('resize', onFloatLayout)
      document.removeEventListener('click', onDocumentClickManage)
    },
  }
}
