import '../home/sessionsPage.css'
import './accountPage.css'
import { resolveAppPath, type SettingsTabSegment } from '../appPaths'
import {
  changeAuthEmail,
  changePassword,
  deleteAccount,
  fetchAuthDevices,
  fetchAuthProfile,
  revokeAuthDevice,
  signOutOtherDevices,
  updateAuthProfile,
  type AuthDevice,
} from '../auth/authApi'
import { GUEST_AUTH_EMAIL, resolveAuthSession, type AuthUser } from '../auth/authSession'
import { defaultBacktestSlippage } from '../backtest/backtestChartUi'
import { entitledPlanFromSubscription, fetchMyBilling, type MyBilling } from '../billing/billingApi'
import { downloadBackup, lastBackupAt, restoreBackup } from '../data/sessionBackup'
import {
  deletedSessionRetentionDays,
  listDeletedSessions,
  listSessions,
  purgeAllDeletedSessions,
  purgeDeletedSession,
  restoreSession,
} from '../data/sessionStore'
import {
  DEFAULT_DISPLAY_NAME,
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
import { esc, num } from '../home/homeFormat'
import { activeLocaleTag, onLocaleChange, t, tCount, te, type MessageKey } from '../i18n'
import { listAllStrategies, strategySelectLabel } from '../strategy/strategyCatalog'
import { CYCLE_DAYS, day, DAY_MS, featureRows, planName, runningPlan } from './billingShared'
import { PRICING, type AccountTier } from './planCatalog'

/**
 * Profile settings: who you are, security, plan, what new sessions start with, and backups.
 * Settings are saved together with the Save bar; actions like a new password or a backup have
 * their own button.
 */

export type ProfileSessionStats = {
  total: number
  backtest: number
  prop: number
  withBacktest: number
  withJournal: number
  memberSinceMs: number | null
}

export type AccountTabKey = SettingsTabSegment

export type MountAccountPageOptions = {
  initialTab?: AccountTabKey
  /** Fired when the user picks a section, so the host can mirror it in the URL. */
  onTabChange: (tab: AccountTabKey) => void
  readLocale: () => string
  writeLocale: (code: string) => void
  localeOptions: ReadonlyArray<{ code: string; name: string }>
  readTier: () => AccountTier
  /** How many sessions a plan allows; Infinity when there is no limit. */
  sessionLimit: (tier: AccountTier) => number
  /** Called when the server reports another plan than the one this browser remembers. */
  onTierChange: (tier: AccountTier) => void
  getSessionStats: () => ProfileSessionStats
  getAuthUser: () => AuthUser | null
  onSeePlans: () => void
  onOpenBilling: () => void
  /** The display name or the photo changed. */
  onProfileChange: () => void
  /** Sessions came back from the bin or from a backup. */
  onSessionsChange: () => void
  /** Resolves false (after offering an upgrade) when the plan has no free session slot. */
  ensureSessionSlot: () => Promise<boolean>
  /** The account no longer exists: clear this browser and leave. */
  onAccountDeleted: () => void
}

export type AccountPageHandle = {
  dispose: () => void
  /** Opens a section without firing `onTabChange`. */
  showTab: (tab: AccountTabKey) => void
}

const SECTIONS = ['account', 'security', 'subscription', 'backtesting', 'backup'] as const
type Section = (typeof SECTIONS)[number]

/** Every address the old page had still opens the section its content moved to. */
const SECTION_OF: Record<AccountTabKey, Section> = {
  account: 'account',
  security: 'security',
  devices: 'security',
  subscription: 'subscription',
  usage: 'subscription',
  backtesting: 'backtesting',
  costs: 'backtesting',
  backup: 'backup',
  deleted: 'backup',
}

type Settings = {
  name: string
  user: string
  tz: string
  lang: string
  bal: string
  tf: string
  strat: string
  ask: boolean
  com: string
  slip: 'auto' | 'fixed'
  fix: string
}
type Field = keyof Settings

const NAV: Record<Section, { label: MessageKey; short: MessageKey; fields: Field[]; icon: string }> = {
  account: {
    label: 'acct.tab.account',
    short: 'acct.tab.account',
    fields: ['name', 'user', 'tz', 'lang'],
    icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6 8-6s8 2 8 6',
  },
  security: {
    label: 'pf.nav.security',
    short: 'pf.short.security',
    fields: [],
    icon: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  },
  subscription: { label: 'pf.nav.plan', short: 'pf.plan', fields: [], icon: 'M3 6h18v12H3zM3 10h18M7 15h3' },
  backtesting: {
    label: 'pf.nav.backtest',
    short: 'pf.backtest',
    fields: ['bal', 'tf', 'strat', 'ask', 'com', 'slip', 'fix'],
    icon: 'M7 3v4M7 15v5M5 7h4v8H5zM17 4v5M17 16v4M15 9h4v7h-4z',
  },
  backup: { label: 'pf.nav.backup', short: 'pf.short.backup', fields: [], icon: 'M12 3v11M7.5 10l4.5 4.5 4.5-4.5M4 20h16' },
}

const FIELD_NAMES: Record<Field, MessageKey> = {
  name: 'acct.profile.displayName',
  user: 'acct.profile.username',
  tz: 'acct.regional.timezone',
  lang: 'acct.regional.language',
  bal: 'pf.bal',
  tf: 'pf.tf',
  strat: 'nav.strategy',
  ask: 'pf.ask',
  com: 'pf.com',
  slip: 'pf.slip',
  fix: 'pf.slip',
}

const QUICK_BALANCES = [10_000, 50_000, 100_000]
const PC_ICON = 'M4 5h16v11H4zM2 20h20'
const PHONE_ICON = 'M7 2h10v20H7zM11 18h2'
const SLIP_ROWS: [MessageKey, string][] = [
  ['pf.mk.fx', 'EURUSD'],
  ['pf.mk.gold', 'XAUUSD'],
  ['pf.mk.silver', 'XAGUSD'],
  ['pf.mk.oil', 'CL'],
  ['pf.mk.btc', 'BTCUSD'],
  ['pf.mk.rest', 'AAPL'],
]
const NOTE_MS = 7_000
const PHOTO_MAX_BYTES = 4 * 1024 * 1024
const PHOTO_SIZE = 256

const svg = (d: string, cls = '') =>
  `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"></path></svg>`

/** The picture as a small JPEG data URL. Rejects when the file is too big or not a picture. */
async function shrinkPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/') || file.size > PHOTO_MAX_BYTES) throw new Error('photo')
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, PHOTO_SIZE / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('photo')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The server answers in English; these are the answers a trader can do something about. */
function serverError(error: string): string {
  const known: [RegExp, MessageKey][] = [
    [/username is already taken/i, 'pf.e.taken'],
    [/password (is )?incorrect|password is incorrect/i, 'pf.e.pass'],
    [/email already exists|already your email/i, 'pf.e.mail'],
    [/too many attempts/i, 'pf.e.many'],
    [/google again/i, 'pf.google.again'],
    [/must be different/i, 'pf.e.samePass'],
  ]
  return t(known.find(([re]) => re.test(error))?.[1] ?? 'pf.e.other')
}

const inRange = (v: string, lo: number, hi: number) => v.trim() !== '' && Number(v) >= lo && Number(v) <= hi

function ago(ts: number): string {
  const format = new Intl.RelativeTimeFormat(activeLocaleTag(), { numeric: 'auto' })
  const minutes = Math.max(0, Math.round((Date.now() - ts) / 60_000))
  if (minutes < 60) return format.format(-minutes, 'minute')
  if (minutes < 24 * 60) return format.format(-Math.round(minutes / 60), 'hour')
  return format.format(-Math.round(minutes / 1440), 'day')
}

/** Dollars, with cents only when there are any. */
const money = (v: number) =>
  new Intl.NumberFormat(activeLocaleTag(), {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(v)

const month = (ts: number) =>
  new Intl.DateTimeFormat(activeLocaleTag(), { month: 'long', year: 'numeric' }).format(new Date(ts))

export function mountAccountPage(root: HTMLElement, opts: MountAccountPageOptions): AccountPageHandle {
  const auth = opts.getAuthUser()
  const isGuest = !auth?.email?.trim() || auth.provider === 'guest' || auth.email.trim() === GUEST_AUTH_EMAIL
  const isGoogle = !isGuest && auth?.provider === 'google'
  const hasPassword = !isGuest && !isGoogle
  /** A Google user may have a password here too, from signing up with one first. */
  let googlePassword: 'none' | 'off' | 'set' = 'none'
  const mustConfirm = () => hasPassword || googlePassword === 'set'

  let active = true
  let email = auth?.email ?? ''
  let section: Section = SECTION_OF[opts.initialTab ?? 'account']
  let memberSince = 0
  /** The username is only shown and saved once the server has sent it. */
  let profileState: 'loading' | 'ready' | 'failed' = isGuest ? 'ready' : 'loading'
  let billing: MyBilling | null = null
  let billingState: 'loading' | 'ready' | 'failed' = 'loading'
  let devices: AuthDevice[] = []
  let deviceState: 'loading' | 'ready' | 'failed' = 'loading'

  let base = readSettings()
  let now: Settings = { ...base }
  const blank = { mail: '', mailPass: '', p0: '', p1: '', p2: '', bye: '', byePass: '' }
  let form = { ...blank }
  let mailOpen = false
  let byeOpen = false
  let showPass = false
  /** The action that asks for a second click. */
  let asking = ''
  let busy = false
  let noteTimer = 0

  root.innerHTML = `<div class="hb ss pf" data-pf-body></div>
    <div class="hb pf-bar-host" data-pf-bar></div>
    <div class="hb ss-toast-host pf-note-host" role="status" data-pf-note></div>
    <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-pf-photo>
    <input type="file" accept="application/json,.json" hidden data-pf-file>`
  const body = root.querySelector<HTMLElement>('[data-pf-body]')!
  const bar = root.querySelector<HTMLElement>('[data-pf-bar]')!
  const noteHost = root.querySelector<HTMLElement>('[data-pf-note]')!
  const photoInput = root.querySelector<HTMLInputElement>('[data-pf-photo]')!
  const fileInput = root.querySelector<HTMLInputElement>('[data-pf-file]')!

  function readSettings(): Settings {
    const name = readDisplayName()
    return {
      name: name === DEFAULT_DISPLAY_NAME && auth?.name ? auth.name : name,
      user: '',
      tz: readUserTimezone(),
      lang: opts.readLocale(),
      bal: String(readDefaultSessionBalance()),
      tf: readDefaultChartInterval(),
      strat: readDefaultStrategyId() ?? '',
      ask: readConfirmCloseTrade(),
      com: String(readDefaultCommission()),
      slip: readSlippageMode(),
      fix: String(readFixedSlippage()),
    }
  }

  /* ── What changed, and what is wrong ─────────────────────────────────── */

  function changedFields(): Field[] {
    return (Object.keys(base) as Field[]).filter((k) => now[k] !== base[k] && !(k === 'fix' && now.slip === 'auto'))
  }

  function problems(): Partial<Record<Field, string>> {
    const out: Partial<Record<Field, string>> = {}
    const range = (lo: number, hi: number) => t('pf.e.range', { min: num(lo), max: num(hi) })
    if (now.name.trim().length < 2) out.name = t('pf.e.name')
    if (hasPassword && profileState === 'ready') {
      if (now.user.length < 3) out.user = t('pf.e.userShort')
      else if (!/^[a-z0-9-]+$/.test(now.user)) out.user = t('pf.e.userChars')
      else if (/^-|-$|--/.test(now.user)) out.user = t('pf.e.userHyphen')
    }
    if (!inRange(now.bal, 1_000, 10_000_000)) out.bal = range(1_000, 10_000_000)
    if (!inRange(now.com, 0, 1_000)) out.com = range(0, 1_000)
    if (now.slip === 'fixed' && !inRange(now.fix, 0, 100)) out.fix = range(0, 100)
    return out
  }

  const passwordRules = (): [MessageKey, boolean][] => [
    ['pf.r.len', form.p1.length >= 8],
    ['pf.r.upper', /[A-Z]/.test(form.p1)],
    ['pf.r.lower', /[a-z]/.test(form.p1)],
    ['pf.r.num', /\d/.test(form.p1)],
    ['pf.r.sign', /[^A-Za-z0-9]/.test(form.p1)],
    ['pf.r.same', form.p1 !== '' && form.p1 === form.p2],
  ]
  /** Buttons that wait for a complete form. */
  const blocked = {
    saveMail: () => !/^\S+@\S+\.\S+$/.test(form.mail) || !form.mailPass,
    savePass: () => (mustConfirm() && !form.p0) || passwordRules().some(([, ok]) => !ok),
    bye: () => form.bye.trim() !== 'DELETE' || (mustConfirm() && !form.byePass),
  }

  /* ── Pieces ──────────────────────────────────────────────────────────── */

  const card = (id: AccountTabKey | 'region' | 'leave' | 'join', title: string, lead: string, inner: string, side = '') =>
    `<section class="hb-card pf-card" data-pf-card="${id}" aria-labelledby="pf-${id}"><div class="pf-card__head"><h2 class="hb-h2 hb-h2--sm" id="pf-${id}">${title}</h2>${side}</div><p class="hb-mute pf-lead">${lead}</p>${inner}</section>`

  const row = (title: string, hint: string, control: string, cls = '') =>
    `<div class="pf-row ${cls}"><div><strong>${title}</strong><span class="hb-mute hb-small">${hint}</span></div><div class="pf-row__in">${control}</div></div>`

  const button = (action: string, label: string, cls = '', extra = '') =>
    `<button type="button" class="hb-btn ${cls}" data-pf="${esc(action)}" ${extra}>${label}</button>`

  /** Two clicks for anything that cannot be undone. */
  const twice = (action: string, first: MessageKey, second: MessageKey, cls = 'hb-btn') =>
    `<button type="button" class="${cls}${asking === action ? ' pf-danger' : ''}" data-pf="ask:${esc(action)}">${te(asking === action ? second : first)}</button>`

  const live = (name: string, html: string, tag = 'span', cls = '') =>
    `<${tag} class="${cls}" data-pf-live="${name}">${html}</${tag}>`

  const errorSlot = (field: Field) => `<span class="pf-error" role="status" data-pf-error="${field}"></span>`

  const settingInput = (field: Field, attrs: string) =>
    `<input class="pf-input" data-pf-set="${field}" value="${esc(String(now[field]))}" ${attrs}>`

  const formInput = (field: keyof typeof blank, label: MessageKey, attrs: string) =>
    `<label>${te(label)}<input class="pf-input" data-pf-form="${field}" value="${esc(form[field])}" ${attrs}></label>`

  const pick = (field: Field, label: MessageKey, options: [string, string][]) =>
    `<select class="pf-input" data-pf-set="${field}" aria-label="${te(label)}">${options
      .map(([v, name]) => `<option value="${esc(v)}"${now[field] === v ? ' selected' : ''}>${esc(name)}</option>`)
      .join('')}</select>`

  const seg = (field: Field, label: MessageKey, items: [string, string][], isOn: (v: string) => boolean) =>
    `<div class="hb-seg pf-seg" role="group" aria-label="${te(label)}">${items
      .map(([v, name]) => `<button type="button" data-pf="set:${field}:${v}" aria-pressed="${isOn(v)}">${esc(name)}</button>`)
      .join('')}</div>`

  const meter = (share: number) =>
    `<div class="ss-bar" aria-hidden="true"><i style="width:${Math.round(Math.min(1, Math.max(0, share)) * 100)}%"></i></div>`

  const loading = () => `<p class="hb-mute">${te('acct.loading')}</p>`
  const failed = (what: string) =>
    `<div class="pf-row"><div>${te('pf.loadFail')}</div><div class="pf-row__in">${button(`reload:${what}`, te('billing.retry'))}</div></div>`

  /* ── Top ─────────────────────────────────────────────────────────────── */

  const shownName = () => now.name.trim() || t('acct.guest')

  function avatarHtml(): string {
    const photo = readUserAvatar() || (auth?.picture?.startsWith('https://') ? auth.picture : '')
    if (photo) return `<img src="${esc(photo)}" alt="">`
    const letters = shownName().split(/[\s_]+/).filter(Boolean).slice(0, 2)
    return esc(letters.map((w) => [...w][0]!.toLocaleUpperCase()).join('') || 'TN')
  }

  function whoLine(): string {
    if (isGuest) return te('pf.guestLine')
    return esc([base.user ? `@${base.user}` : '', email].filter(Boolean).join(', '))
  }

  function backupTip(): { title: string; text: string } | null {
    const sessions = listSessions()
    if (!sessions.length) return null
    const last = lastBackupAt()
    if (!last) return { title: te('pf.tip.none'), text: te('pf.tip.noneText') }
    // Opening a session changes it a little, so give the day of the backup itself some room.
    const stale = sessions.some((s) => s.updatedAt > last + 60_000)
    return stale
      ? { title: te('pf.tip.old'), text: te('pf.backup.last', { date: day(last) }) }
      : { title: te('pf.tip.ok'), text: te('pf.tip.okText') }
  }

  function sessionsUsed(): string {
    const total = opts.getSessionStats().total
    const limit = opts.sessionLimit(opts.readTier())
    return Number.isFinite(limit) && !isGuest ? t('pf.of', { n: num(total), max: num(limit) }) : num(total)
  }

  function heroHtml(): string {
    const stats = opts.getSessionStats()
    const running = billing ? runningPlan(billing) : null
    const facts: [string, string][] = [[te('pf.plan'), isGuest ? te('acct.guest') : esc(planName(opts.readTier()))]]
    if (running) facts.push([te('pf.paidUntil'), esc(day(running.until))])
    facts.push([te('nav.sessions'), esc(sessionsUsed())], [te('pf.withTrades'), num(stats.withJournal)])
    if (facts.length < 4) facts.push([te('pf.backtest'), num(stats.backtest)])
    const since = memberSince
      ? te('pf.since', { date: month(memberSince) })
      : stats.memberSinceMs
        ? te('pf.firstSession', { date: month(stats.memberSinceMs) })
        : ''
    const tip = backupTip()
    return `<section class="pf-hero" aria-labelledby="pf-who"><div class="pf-hero__top">
      <div class="pf-photo"><button type="button" class="pf-avatar" data-pf="photo" aria-label="${te('pf.photo')}">${live('avatar', avatarHtml())}<i aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"></path><circle cx="12" cy="13" r="3.4"></circle></svg></i></button>
      ${readUserAvatar() ? `<button type="button" class="pf-photo__off" data-pf="photoOff">${te('pf.photoOff')}</button>` : ''}</div>
      <div class="pf-hero__who"><h2 id="pf-who" data-pf-live="name">${esc(shownName())}</h2><p>${whoLine()}</p>${since ? `<p>${since}</p>` : ''}</div>
      ${tip ? `<div class="pf-hero__tip"><div><strong>${tip.title}</strong><span>${tip.text}</span></div><button type="button" data-pf="download">${te('pf.download')}</button></div>` : ''}
    </div><dl class="pf-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`
  }

  const sections = () => SECTIONS.filter((s) => !isGuest || s !== 'security')

  function navHtml(): string {
    const changed = changedFields()
    return sections()
      .map((id) => {
        const { label, short, fields, icon } = NAV[id]
        const guestUsage = isGuest && id === 'subscription'
        const dirty = fields.some((f) => changed.includes(f))
        return `<button type="button" data-pf="go:${id}" aria-current="${id === section}">${svg(icon)}<span class="pf-long">${te(guestUsage ? 'acct.tab.usage' : label)}</span><span class="pf-short">${te(guestUsage ? 'pf.short.usage' : short)}</span>${
          dirty ? `<i class="pf-dot" aria-hidden="true"></i><span class="pf-hidden">, ${te('pf.notSaved')}</span>` : ''
        }</button>`
      })
      .join('')
  }

  /* ── Account ─────────────────────────────────────────────────────────── */

  function clockText(): string {
    const time = new Intl.DateTimeFormat(activeLocaleTag(), {
      hour: '2-digit',
      minute: '2-digit',
      ...(now.tz === 'local' ? {} : { timeZone: now.tz }),
    }).format(new Date())
    return te('pf.tz.hint', { time })
  }

  function accountHtml(): string {
    const userRow = !hasPassword
      ? ''
      : row(
          te('acct.profile.username'),
          te('pf.user.hint'),
          profileState === 'ready'
            ? settingInput('user', `type="text" maxlength="32" spellcheck="false" autocapitalize="none" autocomplete="username" aria-label="${te('acct.profile.username')}"`) + errorSlot('user')
            : profileState === 'loading'
              ? loading()
              : `<span>${te('pf.loadFail')}</span>${button('reload:profile', te('billing.retry'))}`,
          'pf-row--stack',
        )
    const mailRow = isGuest
      ? ''
      : row(
          te('billing.a.email'),
          te(isGoogle ? 'pf.email.google' : 'pf.email.hint'),
          `<div class="pf-inline"><span class="pf-break">${esc(email)}</span>${hasPassword ? button('mail', te(mailOpen ? 'common.cancel' : 'pf.email.change'), '', `aria-expanded="${mailOpen}"`) : ''}</div>`,
          'pf-row--stack',
        )
    const mailForm = mailOpen
      ? `<div class="pf-sub">${formInput('mail', 'pf.email.new', 'type="email" autocomplete="email"')}${formInput('mailPass', 'pf.yourPass', 'type="password" autocomplete="current-password"')}${button('saveMail', te('pf.email.save'), 'hb-btn--fill')}</div>`
      : ''
    const account = card(
      'account',
      te('acct.tab.account'),
      te('pf.account.lead'),
      row(
        te('acct.profile.displayName'),
        te('pf.name.hint'),
        settingInput('name', `type="text" maxlength="48" autocomplete="name" aria-label="${te('acct.profile.displayName')}"`) + errorSlot('name'),
        'pf-row--stack',
      ) + userRow + mailRow + mailForm,
    )
    const join = isGuest
      ? card('join', te('acct.createAccount'), te('pf.join.lead'), `<a class="hb-btn hb-btn--fill pf-link" href="${esc(resolveAppPath('login'))}">${te('acct.createAccount')}</a>`)
      : ''
    const zones = SETTINGS_TIMEZONE_OPTIONS.map((z): [string, string] => [z.id, z.id === 'local' ? t('pf.tz.local') : z.label])
    const region = card(
      'region',
      te('pf.region'),
      te('pf.region.lead'),
      `<div class="pf-row pf-row--stack"><div><strong>${te('acct.regional.timezone')}</strong>${live('clock', clockText(), 'span', 'hb-mute hb-small')}</div><div class="pf-row__in">${pick('tz', 'acct.regional.timezone', zones)}</div></div>` +
        row(te('acct.regional.language'), te('pf.lang.hint'), pick('lang', 'acct.regional.language', opts.localeOptions.map((l) => [l.code, l.name])), 'pf-row--stack'),
    )
    return `<div class="pf-two"><div class="pf-col">${account}${join}</div><div class="pf-col">${region}${isGuest ? '' : leaveHtml()}</div></div>`
  }

  function leaveHtml(): string {
    if (auth?.isAdmin) return card('leave', te('pf.del'), te('pf.del.admin'), '')
    const open = byeOpen
      ? `<div class="pf-sub">${formInput('bye', 'pf.del.type', 'type="text" autocomplete="off" spellcheck="false" autocapitalize="characters"')}${mustConfirm() ? formInput('byePass', 'pf.yourPass', 'type="password" autocomplete="current-password"') : ''}${button('bye', te('pf.del.go'), 'pf-danger')}</div>`
      : ''
    return card(
      'leave',
      te('pf.del'),
      te('pf.del.lead'),
      row(te('pf.del.mine'), te('pf.del.lost'), button('byeOpen', te(byeOpen ? 'common.cancel' : 'pf.del'), '', `aria-expanded="${byeOpen}"`)) + open,
    )
  }

  /* ── Security ────────────────────────────────────────────────────────── */

  const rulesHtml = () =>
    passwordRules()
      .map(([key, ok]) => `<li class="${ok ? 'hb-t-up' : 'hb-mute'}"><span aria-hidden="true">${ok ? '✓' : '○'}</span> ${te(key)}<span class="pf-hidden">, ${te(ok ? 'pf.r.done' : 'pf.r.todo')}</span></li>`)
      .join('')

  function securityHtml(): string {
    if (isGoogle && profileState !== 'ready') return `<div class="pf-two">${card('security', te('acct.tab.security'), '', profileState === 'loading' ? loading() : failed('profile'))}</div>`
    if (isGoogle && googlePassword === 'none') return `<div class="pf-two">${card('security', te('acct.tab.security'), te('pf.google'), '')}</div>`
    const type = `type="${showPass ? 'text' : 'password'}" spellcheck="false" autocapitalize="none"`
    const password = card(
      'security',
      te('acct.tab.security'),
      te(googlePassword === 'off' ? 'pf.google.set' : 'pf.security.lead'),
      `<div class="pf-form">${mustConfirm() ? formInput('p0', 'pf.p.now', `${type} autocomplete="current-password"`) : ''}${formInput('p1', 'pf.p.new', `${type} autocomplete="new-password"`)}${formInput('p2', 'pf.p.again', `${type} autocomplete="new-password"`)}
        <ul class="pf-rules" aria-label="${te('pf.r.needs')}" data-pf-live="rules">${rulesHtml()}</ul>
        <div class="pf-acts">${button('savePass', te('pf.p.save'), 'hb-btn--fill')}${button('showPass', te(showPass ? 'pf.p.hide' : 'pf.p.show'))}</div></div>`,
    )
    const others = devices.some((d) => !d.current)
    const list =
      deviceState === 'loading' ? loading() : deviceState === 'failed' ? failed('devices') : devices.map(deviceHtml).join('')
    return `<div class="pf-two">${password}${card(
      'devices',
      te('acct.tab.devices'),
      te('pf.devices.lead'),
      list,
      others ? twice('outAll', 'pf.devices.all', 'pf.devices.allSure', 'hb-link') : '',
    )}</div>`
  }

  const deviceName = (d: AuthDevice) => t('pf.devices.on', { browser: d.browser, os: d.os })

  function deviceHtml(d: AuthDevice): string {
    const seen = d.current ? te('pf.devices.now') : te('pf.devices.seen', { when: ago(d.lastSeenAt) })
    const first = d.firstSeenAt ? ` ${te('pf.devices.first', { date: day(d.firstSeenAt) })}` : ''
    return `<div class="pf-row pf-row--device"><span class="pf-device" aria-hidden="true">${svg(d.kind === 'desktop' ? PC_ICON : PHONE_ICON)}</span><div><strong>${esc(deviceName(d))}</strong><span class="hb-mute hb-small">${seen}${first}${d.ip ? ` IP ${esc(d.ip)}` : ''}</span></div><div class="pf-row__in">${
      d.current ? `<strong class="hb-t-up">${te('pf.devices.this')}</strong>` : twice(`out:${d.id}`, 'pf.devices.out', 'pf.devices.outSure')
    }</div></div>`
  }

  /* ── Plan and usage ──────────────────────────────────────────────────── */

  function planHtml(): string {
    if (billingState === 'loading') return loading()
    if (billingState === 'failed') return failed('billing')
    const tier = opts.readTier()
    const running = billing ? runningPlan(billing) : null
    const used = opts.getSessionStats().total
    const limit = opts.sessionLimit(tier)
    const price = running
      ? te(running.cycle === 'yearly' ? 'pf.sub.year' : running.cycle === 'quarterly' ? 'pf.sub.quarter' : 'pf.sub.month', {
          price: money(PRICING[running.cycle][running.plan].amount),
        })
      : te('pf.sub.free')
    let left = ''
    if (running) {
      const days = Math.max(0, Math.ceil((running.until - Date.now()) / DAY_MS))
      const all = Math.max(days, CYCLE_DAYS[running.cycle])
      left = `<div class="pf-meter"><div><strong>${te('pf.sub.left')}</strong><span>${esc(t('pf.of', { n: num(days), max: num(all) }))}</span></div>${meter(days / all)}<span class="hb-mute hb-small">${te('pf.sub.until', { date: day(running.until) })}</span></div>`
    }
    const room = !Number.isFinite(limit)
      ? te('pf.sub.any')
      : used >= limit
        ? te('pf.sub.full')
        : te('pf.sub.more', { n: num(limit - used) })
    return `<div class="pf-big"><strong>${esc(planName(tier))}</strong><span class="hb-mute">${price}</span></div>${left}
      <div class="pf-meter"><div><strong>${te('pf.sub.used')}</strong><span>${esc(sessionsUsed())}</span></div>${Number.isFinite(limit) ? meter(used / limit) : ''}<span class="hb-mute hb-small">${room}</span></div>
      <h3 class="hb-h3">${te('pf.sub.also')}</h3>
      <dl class="pf-pairs">${featureRows()
        .slice(1)
        .map((r) => `<div><dt>${esc(r.label)}</dt><dd>${esc(r.values[tier])}</dd></div>`)
        .join('')}</dl>
      <div class="pf-acts">${button('plans', te('pf.sub.plans'), 'hb-btn--fill')}${button('bills', te('pf.sub.bills'))}</div>`
  }

  function subscriptionHtml(): string {
    const s = opts.getSessionStats()
    const first = s.memberSinceMs
      ? new Intl.DateTimeFormat(activeLocaleTag(), { month: 'short', year: 'numeric' }).format(new Date(s.memberSinceMs))
      : '-'
    const cells: [MessageKey, string, MessageKey][] = [
      ['trades.allSessions', num(s.total), 'pf.use.here'],
      ['pf.backtest', num(s.backtest), 'pf.use.backtest'],
      ['pf.prop', num(s.prop), 'pf.use.prop'],
      ['pf.withTrades', num(s.withJournal), 'pf.use.trades'],
      ['pf.use.robot', num(s.withBacktest), 'pf.use.robotText'],
      ['pf.use.first', first, 'pf.use.here'],
    ]
    const usage = card(
      'usage',
      te('acct.tab.usage'),
      te('pf.use.lead'),
      `<div class="pf-numbers">${cells.map(([k, v, note]) => `<div><span class="hb-mute">${te(k)}</span><strong>${esc(v)}</strong><span class="hb-mute hb-small">${te(note)}</span></div>`).join('')}</div>`,
    )
    return `<div class="pf-two">${isGuest ? '' : card('subscription', te('acct.tab.subscription'), te('pf.sub.lead'), planHtml())}${usage}</div>`
  }

  /* ── Backtesting ─────────────────────────────────────────────────────── */

  const costText = () =>
    te('pf.com.hint', { amount: money(inRange(now.com, 0, 1_000) ? Number(now.com) * 100 : 0) })

  function backtestingHtml(): string {
    const strategies: [string, string][] = [['', t('pf.strat.none')], ...listAllStrategies().map((s): [string, string] => [s.id, strategySelectLabel(s)])]
    const start = card(
      'backtesting',
      te('acct.tab.backtesting'),
      te('pf.start.lead'),
      row(
        te('pf.bal'),
        te('pf.bal.hint', { min: money(1_000), max: money(10_000_000) }),
        seg('bal', 'pf.bal', QUICK_BALANCES.map((b) => [String(b), money(b)]), (v) => Number(now.bal) === Number(v)) +
          settingInput('bal', `type="number" min="1000" max="10000000" step="1000" inputmode="numeric" aria-label="${te('pf.bal')}"`) +
          errorSlot('bal'),
        'pf-row--stack',
      ) +
        row(te('pf.tf'), te('pf.tf.hint'), seg('tf', 'pf.tf', SETTINGS_INTERVAL_OPTIONS.map((i) => [i, i]), (v) => now.tf === v), 'pf-row--stack') +
        row(te('nav.strategy'), te('pf.strat.hint'), pick('strat', 'nav.strategy', strategies), 'pf-row--stack') +
        row(
          te('pf.ask'),
          te('pf.ask.hint'),
          `<button type="button" class="pf-switch" role="switch" aria-checked="${now.ask}" aria-label="${te('pf.ask')}" data-pf="flipAsk"><i class="app-switch" aria-hidden="true"></i><span>${te(now.ask ? 'pf.on' : 'pf.off')}</span></button>`,
        ),
    )
    const slippage =
      now.slip === 'fixed'
        ? settingInput('fix', `type="number" min="0" max="100" step="0.0001" inputmode="decimal" aria-label="${te('pf.slip')}"`) +
          `<span class="hb-mute hb-small">${te('pf.slip.fixedHint')}</span>` +
          errorSlot('fix')
        : ''
    const auto =
      now.slip === 'auto'
        ? `<dl class="pf-pairs">${SLIP_ROWS.map(([key, symbol]) => `<div><dt>${te(key)}<span class="hb-mute hb-small">${te('pf.mk.like', { symbol })}</span></dt><dd>${new Intl.NumberFormat(activeLocaleTag(), { maximumFractionDigits: 6 }).format(defaultBacktestSlippage(symbol))}</dd></div>`).join('')}</dl>`
        : ''
    const costs = card(
      'costs',
      te('acct.tab.costs'),
      te('pf.costs.lead'),
      `<div class="pf-row pf-row--stack"><div><strong>${te('pf.com')}</strong>${live('cost', costText(), 'span', 'hb-mute hb-small')}</div><div class="pf-row__in"><label class="pf-dollar">$${settingInput('com', `type="number" min="0" max="1000" step="0.5" inputmode="decimal" aria-label="${te('pf.com')}"`)}</label>${errorSlot('com')}</div></div>` +
        row(te('pf.slip'), te('pf.slip.hint'), seg('slip', 'pf.slip', [['auto', t('pf.slip.auto')], ['fixed', t('pf.slip.fixed')]], (v) => now.slip === v) + slippage, 'pf-row--stack') +
        auto,
    )
    return `<div class="pf-two">${start}${costs}</div>`
  }

  /* ── Backup and bin ──────────────────────────────────────────────────── */

  function backupHtml(): string {
    const last = lastBackupAt()
    const backup = card(
      'backup',
      te('pf.backup'),
      te('pf.backup.lead'),
      row(te('pf.backup.get'), last ? te('pf.backup.last', { date: day(last) }) : te('pf.backup.never'), button('download', te('pf.download'))) +
        row(te('pf.backup.bring'), te('pf.backup.bringHint'), button('choose', te('pf.backup.choose'))),
    )
    const days = deletedSessionRetentionDays()
    const bin = listDeletedSessions()
    const rows = bin
      .map((s) => {
        const trades = s.replayState?.account.closedTrades.length ?? 0
        const left = Math.max(0, Math.ceil((s.deletedAt + days * DAY_MS - Date.now()) / DAY_MS))
        return `<div class="pf-row"><div><strong class="pf-break">${esc(s.name)}</strong><span class="hb-mute hb-small">${esc(s.assets)}, ${esc(tCount('unit.trades', trades))}. ${te('pf.bin.when', { when: ago(s.deletedAt), n: num(left) })}</span></div><div class="pf-row__in pf-inline">${button(`restore:${s.id}`, te('pf.bin.restore'))}${twice(`purge:${s.id}`, 'pf.del.go', 'pf.bin.purgeSure')}</div></div>`
      })
      .join('')
    const deleted = card(
      'deleted',
      te('acct.tab.deleted'),
      te(bin.length ? 'pf.bin.lead' : 'pf.bin.none', { days: num(days) }),
      rows,
      bin.length ? twice('empty', 'pf.bin.empty', 'pf.bin.emptySure', 'hb-link') : '',
    )
    return `<div class="pf-two">${backup}${deleted}</div>`
  }

  /* ── Drawing ─────────────────────────────────────────────────────────── */

  const VIEWS: Record<Section, () => string> = {
    account: accountHtml,
    security: securityHtml,
    subscription: subscriptionHtml,
    backtesting: backtestingHtml,
    backup: backupHtml,
  }

  function render() {
    if (!active) return
    const on = document.activeElement
    const key = (['pf', 'pfSet', 'pfForm'] as const).flatMap((k) =>
      on instanceof HTMLElement && root.contains(on) && on.dataset[k] ? [[k, on.dataset[k]!] as const] : [],
    )[0]
    const caret = on instanceof HTMLInputElement && on.type !== 'number' && on.type !== 'email' ? on.selectionStart : null
    body.innerHTML = `<h1 class="ss-title">${te('acct.title')}</h1>${heroHtml()}
      <nav class="pf-nav" aria-label="${te('acct.tabsAria')}" data-pf-live="nav">${navHtml()}</nav>${VIEWS[section]()}`
    update()
    if (!key) return
    const again = [...root.querySelectorAll<HTMLElement>('[data-pf],[data-pf-set],[data-pf-form]')].find((el) => el.dataset[key[0]] === key[1])
    again?.focus({ preventScroll: true })
    if (caret !== null && again instanceof HTMLInputElement) again.setSelectionRange(caret, caret)
  }

  function setLive(name: string, html: string) {
    root.querySelectorAll(`[data-pf-live="${name}"]`).forEach((el) => {
      if (el.innerHTML !== html) el.innerHTML = html
    })
  }

  /** Refreshes what depends on typing, without touching the field being typed in. */
  function update() {
    const changed = changedFields()
    const wrong = problems()
    root.querySelectorAll<HTMLElement>('[data-pf-error]').forEach((el) => {
      const text = wrong[el.dataset.pfError as Field] ?? ''
      if (el.textContent !== text) el.textContent = text
    })
    root.querySelectorAll<HTMLElement>('[data-pf-set]').forEach((el) => {
      el.setAttribute('aria-invalid', String(Boolean(wrong[el.dataset.pfSet as Field])))
    })
    root.querySelectorAll<HTMLButtonElement>('[data-pf]').forEach((el) => {
      const rule = blocked[el.dataset.pf as keyof typeof blocked]
      if (rule) el.disabled = busy || rule()
    })
    setLive('name', esc(shownName()))
    setLive('avatar', avatarHtml())
    setLive('clock', clockText())
    setLive('cost', costText())
    setLive('rules', rulesHtml())
    if (!root.querySelector('.pf-nav')?.contains(document.activeElement)) setLive('nav', navHtml())

    root.classList.toggle('pf-has-bar', changed.length > 0)
    const names = (fields: Field[]) => [...new Set(fields.map((f) => t(FIELD_NAMES[f])))].join(', ')
    const bad = Object.keys(wrong) as Field[]
    const html = changed.length
      ? `<div class="pf-bar" role="region" aria-label="${te('pf.notSaved')}"><span><strong>${bad.length ? te('pf.bar.check', { list: names(bad) }) : te('pf.bar.count', { n: changed.length })}</strong><span>${esc(names(changed))}</span></span><button type="button" data-pf="revert">${te('sessions.undo')}</button><button type="button" class="pf-bar__save" data-pf="save"${bad.length || busy ? ' disabled' : ''}>${te('billing.saveInfo')}</button></div>`
      : ''
    if (bar.innerHTML !== html) {
      const key = bar.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.pf : ''
      bar.innerHTML = html
      if (key) bar.querySelector<HTMLElement>(`[data-pf="${key}"]`)?.focus()
    }
  }

  function say(text: string) {
    window.clearTimeout(noteTimer)
    noteHost.innerHTML = `<div class="ss-toast"><span></span><button type="button" data-pf="hideNote" aria-label="${te('common.close')}">×</button></div>`
    noteHost.querySelector('span')!.textContent = text
    noteTimer = window.setTimeout(() => (noteHost.innerHTML = ''), NOTE_MS)
  }

  /* ── Loading ─────────────────────────────────────────────────────────── */

  async function loadProfile() {
    if (isGuest) return
    const result = await fetchAuthProfile()
    if (!active) return
    profileState = result.ok ? 'ready' : 'failed'
    if (result.ok) {
      const { profile } = result
      memberSince = profile.createdAt ?? 0
      email = profile.email
      if (isGoogle) googlePassword = profile.password ?? 'none'
      if (googlePassword !== 'none') void loadDevices()
      takeOver({ name: profile.name.slice(0, 48) || base.name, user: profile.username })
    }
    render()
  }

  /** New saved values. A field the trader is changing keeps what they typed. */
  function takeOver(saved: Partial<Settings>) {
    const dirty = new Set(changedFields())
    base = { ...base, ...saved }
    now = Object.fromEntries((Object.keys(base) as Field[]).map((k) => [k, dirty.has(k) ? now[k] : base[k]])) as Settings
  }

  async function loadBilling() {
    if (isGuest) return
    const result = await fetchMyBilling()
    if (!active) return
    billing = result
    billingState = result ? 'ready' : 'failed'
    if (result) {
      const tier = entitledPlanFromSubscription(result.subscription)
      if (tier !== opts.readTier()) opts.onTierChange(tier)
    }
    render()
  }

  async function loadDevices() {
    if (!hasPassword && googlePassword === 'none') return
    const result = await fetchAuthDevices()
    if (!active) return
    deviceState = result.ok ? 'ready' : 'failed'
    if (result.ok) devices = [...result.devices].sort((a, b) => Number(b.current) - Number(a.current))
    if (section === 'security') render()
  }

  /* ── Actions ─────────────────────────────────────────────────────────── */

  async function save() {
    const changed = changedFields()
    if (busy || !changed.length || Object.keys(problems()).length) return
    const next = { ...now, name: now.name.trim() }
    const saved: Partial<Settings> = {}
    let error = ''
    const forServer = changed.includes('name') || changed.includes('user')
    if (forServer && !isGuest) {
      busy = true
      update()
      // Without the username the server would refuse, and we must not send an empty one.
      const result =
        hasPassword && profileState !== 'ready'
          ? ({ ok: false, error: '' } as const)
          : await updateAuthProfile({ name: next.name, username: next.user })
      busy = false
      if (!active) return
      if (result.ok) {
        saved.name = next.name
        saved.user = result.profile.username
        writeDisplayName(next.name)
        void resolveAuthSession()
      } else {
        error = serverError(result.error)
      }
    } else if (forServer) {
      saved.name = next.name
      writeDisplayName(next.name)
    }
    if (changed.includes('tz')) writeUserTimezone((saved.tz = next.tz))
    if (changed.includes('bal')) writeDefaultSessionBalance(Number((saved.bal = String(Math.round(Number(next.bal))))))
    if (changed.includes('tf')) writeDefaultChartInterval((saved.tf = next.tf))
    if (changed.includes('strat')) writeDefaultStrategyId((saved.strat = next.strat))
    if (changed.includes('ask')) writeConfirmCloseTrade((saved.ask = next.ask))
    if (changed.includes('com')) writeDefaultCommission(Number((saved.com = String(Number(next.com)))))
    if (changed.includes('slip')) writeSlippageMode((saved.slip = next.slip))
    if (next.slip === 'fixed' && (changed.includes('fix') || changed.includes('slip'))) {
      writeFixedSlippage(Number((saved.fix = String(Number(next.fix)))))
    }
    base = { ...base, ...saved }
    now = { ...now, ...saved }
    if (saved.name) opts.onProfileChange()
    if (changed.includes('lang')) {
      base.lang = next.lang
      opts.writeLocale(next.lang)
    }
    render()
    say(error || t('pf.saved'))
  }

  /** Runs a request once, with its button off meanwhile. */
  async function run<T>(work: () => Promise<T>, done: (result: T) => void) {
    if (busy) return
    busy = true
    update()
    const result = await work()
    busy = false
    if (!active) return
    done(result)
    render()
  }

  const actions: Record<string, (arg: string) => void> = {
    go(arg) {
      section = arg as Section
      asking = ''
      render()
      opts.onTabChange(section)
    },
    set(arg) {
      const [field, value] = arg.split(/:(.*)/s) as [Field, string]
      now = { ...now, [field]: value }
      render()
    },
    flipAsk() {
      now = { ...now, ask: !now.ask }
      render()
    },
    ask(arg) {
      if (asking !== arg) {
        asking = arg
        render()
        return
      }
      asking = ''
      const [name, id = ''] = arg.split(/:(.*)/s)
      sure[name!]?.(id)
    },
    save: () => void save(),
    revert() {
      now = { ...base }
      render()
    },
    hideNote() {
      noteHost.innerHTML = ''
    },
    photo: () => photoInput.click(),
    photoOff() {
      writeUserAvatar(null)
      opts.onProfileChange()
      render()
    },
    download() {
      say(t('pf.backup.saved', { sessions: tCount('unit.sessions', downloadBackup()) }))
      render()
    },
    choose: () => fileInput.click(),
    mail() {
      mailOpen = !mailOpen
      form = { ...form, mail: '', mailPass: '' }
      render()
      if (mailOpen) root.querySelector<HTMLElement>('[data-pf-form="mail"]')?.focus()
    },
    saveMail: () =>
      void run(
        () => changeAuthEmail(form.mailPass, form.mail.trim()),
        (result) => {
          if (!result.ok) return say(serverError(result.error))
          email = result.email
          mailOpen = false
          form = { ...form, mail: '', mailPass: '' }
          void resolveAuthSession()
          say(t('pf.email.done', { email }))
        },
      ),
    showPass() {
      showPass = !showPass
      render()
    },
    savePass: () =>
      void run(
        () => changePassword(form.p0, form.p1),
        (result) => {
          if (!result.ok) return say(serverError(result.error))
          form = { ...form, p0: '', p1: '', p2: '' }
          showPass = false
          if (isGoogle) googlePassword = 'set'
          say(t('pf.p.done'))
        },
      ),
    byeOpen() {
      byeOpen = !byeOpen
      form = { ...form, bye: '', byePass: '' }
      render()
      if (byeOpen) root.querySelector<HTMLElement>('[data-pf-form="bye"]')?.focus()
    },
    bye: () =>
      void run(
        () => deleteAccount(form.byePass),
        (result) => {
          if (result.ok) opts.onAccountDeleted()
          else say(serverError(result.error))
        },
      ),
    plans: () => opts.onSeePlans(),
    bills: () => opts.onOpenBilling(),
    restore: (id) =>
      void opts.ensureSessionSlot().then((ok) => {
        const session = ok && active ? restoreSession(id) : null
        if (!session) return
        opts.onSessionsChange()
        render()
        say(t('pf.bin.restored', { name: session.name }))
      }),
    reload(what) {
      if (what === 'profile') {
        profileState = 'loading'
        void loadProfile()
      } else if (what === 'devices') {
        deviceState = 'loading'
        void loadDevices()
      } else {
        billingState = 'loading'
        void loadBilling()
      }
      render()
    },
  }

  /** What runs on the second click. */
  const sure: Record<string, (id: string) => void> = {
    out: (id) =>
      void run(
        () => revokeAuthDevice(id),
        (result) => {
          const device = devices.find((d) => d.id === id)
          if (!result.ok) return say(serverError(result.error))
          devices = devices.filter((d) => d.id !== id)
          if (device) say(t('pf.devices.outDone', { name: deviceName(device) }))
        },
      ),
    outAll: () =>
      void run(signOutOtherDevices, (result) => {
        if (!result.ok) return say(serverError(result.error))
        devices = devices.filter((d) => d.current)
        say(t('pf.devices.allDone'))
      }),
    purge(id) {
      const name = listDeletedSessions().find((s) => s.id === id)?.name ?? ''
      purgeDeletedSession(id)
      render()
      say(t('pf.bin.purged', { name }))
    },
    empty() {
      purgeAllDeletedSessions()
      render()
      say(t('pf.bin.emptied'))
    },
  }

  const onClick = (e: Event) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-pf]')
    if (!el) {
      if (asking) {
        asking = ''
        render()
      }
      return
    }
    const [name, arg = ''] = el.dataset.pf!.split(/:(.*)/s)
    if (asking && name !== 'ask') asking = ''
    actions[name!]?.(arg)
  }

  const onInput = (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement
    const setting = el.dataset.pfSet as Field | undefined
    const field = el.dataset.pfForm as keyof typeof blank | undefined
    if (field) form = { ...form, [field]: el.value }
    else if (setting) {
      if (setting === 'user') {
        const small = el.value.toLowerCase()
        if (small !== el.value) el.value = small
      }
      now = { ...now, [setting]: el.value }
      if (setting === 'bal') {
        body.querySelectorAll<HTMLElement>('[data-pf^="set:bal:"]').forEach((b) => {
          b.setAttribute('aria-pressed', String(Number(b.dataset.pf!.slice(8)) === Number(el.value)))
        })
      }
    } else return
    update()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
    if (e.target.dataset.pfSet) void save()
    const sub = e.target.dataset.pfForm
    if (!sub || sub.startsWith('bye')) return
    root.querySelector<HTMLButtonElement>(`[data-pf="${sub.startsWith('mail') ? 'saveMail' : 'savePass'}"]:not(:disabled)`)?.click()
  }

  photoInput.addEventListener('change', () => {
    const file = photoInput.files?.[0]
    photoInput.value = ''
    if (!file) return
    shrinkPhoto(file)
      .then((photo) => {
        if (!active) return
        writeUserAvatar(photo)
        opts.onProfileChange()
        render()
        say(t('pf.photoDone'))
      })
      .catch(() => active && say(t('pf.photoBad')))
  })

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (!file) return
    void file
      .text()
      .catch(() => '')
      .then((text) => {
        if (!active) return
        const r = restoreBackup(text, opts.sessionLimit(opts.readTier()))
        if (!r.ok) return say(t(r.reason === 'full' ? 'pf.backup.full' : 'pf.backup.bad'))
        opts.onSessionsChange()
        render()
        say(
          [
            t('pf.backup.added', { sessions: tCount('unit.sessions', r.added) }),
            r.strategies ? t('pf.backup.strategies', { n: num(r.strategies) }) : '',
            r.already ? t('pf.backup.already', { n: num(r.already) }) : '',
            r.noRoom ? t('pf.backup.noRoom', { n: num(r.noRoom) }) : '',
            r.unreadable ? t('pf.backup.unreadable', { n: num(r.unreadable) }) : '',
          ]
            .filter(Boolean)
            .join(' '),
        )
      })
  })

  root.addEventListener('click', onClick)
  root.addEventListener('input', onInput)
  root.addEventListener('keydown', onKeyDown)
  const stopLocale = onLocaleChange((code) => {
    takeOver({ lang: code })
    render()
  })
  const clock = window.setInterval(() => setLive('clock', clockText()), 20_000)

  function showCard(tab: AccountTabKey) {
    // The first card of a section needs no scrolling.
    if ((SECTIONS as readonly string[]).includes(tab)) return
    root.querySelector(`[data-pf-card="${tab}"]`)?.scrollIntoView({ block: 'center' })
  }

  function openTab(tab: AccountTabKey) {
    const target = SECTION_OF[tab]
    section = (sections() as string[]).includes(target) ? target : 'account'
    asking = ''
    render()
    showCard(tab)
  }

  openTab(opts.initialTab ?? 'account')
  void loadProfile()
  void loadBilling()
  void loadDevices()

  return {
    showTab(tab) {
      if (SECTION_OF[tab] !== section) openTab(tab)
      else showCard(tab)
    },
    dispose() {
      active = false
      stopLocale()
      window.clearInterval(clock)
      window.clearTimeout(noteTimer)
      root.removeEventListener('click', onClick)
      root.removeEventListener('input', onInput)
      root.removeEventListener('keydown', onKeyDown)
      root.classList.remove('pf-has-bar')
    },
  }
}
