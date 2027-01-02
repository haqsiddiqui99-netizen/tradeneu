import './traderLocal.css'
import './dashboardTheme.css'
import './homeDesk.css'
import './surrealHero.css'
import { readDashTheme, writeDashTheme, type DashboardThemeMode } from './dashTheme'
import { tradeneuBrandHtml } from '../brand/tradeneuMark'
import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Filler,
} from 'chart.js'
import { makeAiFabDraggable } from './aiFabDrag'
import { mountHomeBoard, type HomeBoard } from './homeBoard'
import { mountSessionsPage, type SessionsPage } from './sessionsPage'
import { mountTradesPage, type TradesPage } from './tradesPage'

Chart.register(
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Filler,
)

import {
  appPageFromPath,
  appViewFromPath,
  applyLocaleFromPath,
  dashCodeToLocaleTag,
  resolveAppPath,
  resolveViewPath,
  type AnalyticsTabSegment,
  type AppView,
} from '../appPaths'
import {
  createSession,
  deletedSessionRetentionDays,
  deleteSession,
  restoreSession,
  duplicateSession,
  getLastSessionId,
  getSession,
  listSessions,
  saveSessionDraftCompat,
  sessionToPayload,
  setLastSessionId,
  touchSessionOpened,
  updateSession,
  updateSessionBacktest,
  updateSessionReplay,
  updateSessionProp,
  updateSessionChartIndicators,
  type StoredSession,
} from '../data/sessionStore'
import {
  openTradeJournalDialog,
  type TradeJournalDialogEntry,
  type TradeJournalListRow,
} from '../replay/tradeJournalDialog'
import { clearAllAuthSessions, forgetAccount, getAuthUser, GUEST_AUTH_EMAIL } from '../auth/authSession'
import { mountAiChatPanel } from '../ai/aiChatPanel'
import { primarySessionSymbol } from '../sessionTypes'
import { fetchMlHealth } from '../ml/mlApi'
import { getChartLayout, setActiveChartLayoutId } from '../chart/chartLayoutStore'
import { createSessionModal } from '../sessionModal'
import type { SessionCreatedPayload } from '../sessionTypes'
import { mountStockApp } from '../stocks/mountStockApp'
import { confirmDialog } from '../views/confirmDialog'
import { mountChartWorkspace } from '../views/chartWorkspace'
import { preloadTradingViewScript } from '../chart/tradingViewChart'
import { useTradingViewChart } from '../chart/tradingViewFeature'
import { prefetchSessionBars } from '../data/resolveSessionBars'
import { resolveStrategy } from '../strategy/strategyCatalog'
import { mountStrategyPage } from '../views/mountStrategyPage'
import { saveCustomStrategy } from '../strategy/strategyStore'
import type { StrategyDefinition } from '../backtest/BacktestTypes'
import { openStrategyTestDialog } from '../strategy/strategyTestDialog'
import { sessionProgress } from './homeStats'
import { mountAccountPage } from '../views/mountAccountPage'
import { mountSubscriptionPage } from '../views/mountSubscriptionPage'
import { mountBillingPage, type BillingPageHandle, type MountBillingPageOptions } from '../views/mountBillingPage'
import { mountAnalyticsPage } from './analyticsPage'
import { buildAnalyticsPageHtml, initAnalyticsPage, type SxaTrade } from './dashboardAnalyticsPage'
import type { AccountPageHandle, AccountTabKey, ProfileSessionStats } from '../views/mountAccountPage'
import { postTelemetryEvent } from '../telemetry/telemetryApi'
import { DASH_LOCALES, dashLocaleMenuLabel, isDashLocaleCode } from './dashboardLocales'
import {
  onLocaleChange,
  setLocale,
  te,
  t as translate,
  type MessageKey,
} from '../i18n'
import { readDisplayName, readUserAvatar } from './dashboardUserPrefs'

const LS_LOCALE = 'suplexity-dash-locale'
const LS_ACCOUNT_TIER = 'suplexity-account-tier'
const LS_TESTING_TAB = 'suplexity-dash-testing-tab'

const TESTING_TABS = ['dashboard', 'sessions', 'trades', 'analytics'] as const
type TestingTab = (typeof TESTING_TABS)[number]

/** Sidebar entries — the four testing tabs plus the standalone pages. */
type DashNavKey = TestingTab | 'strategy' | 'billing' | 'settings'

/** Dashboard UI languages — label shown as "Name (CODE)" in the menu. */

function buildDashLocalePanelHtml(): string {
  return DASH_LOCALES.map((l) => {
    const label = dashLocaleMenuLabel(l.code, l.name)
    return `<button type="button" role="option" class="sx-dash-locale-option" data-locale-option="${l.code}">${label}</button>`
  }).join('')
}

function readAccountTier(): 'free' | 'intermediate' | 'pro' {
  try {
    const v = localStorage.getItem(LS_ACCOUNT_TIER)
    if (v === 'pro' || v === 'intermediate') return v
  } catch {
    /* noop */
  }
  return 'free'
}

function writeAccountTier(tier: 'free' | 'intermediate' | 'pro') {
  try {
    localStorage.setItem(LS_ACCOUNT_TIER, tier)
  } catch {
    /* noop */
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Session slots per plan, as sold on the pricing page. Sessions live in this browser's
 * storage, so the cap is enforced here; the server never sees the session list.
 */
const SESSION_LIMIT_BY_TIER = { free: 2, intermediate: 10, pro: Number.POSITIVE_INFINITY } as const

function sessionLimitForTier(tier: 'free' | 'intermediate' | 'pro'): number {
  return SESSION_LIMIT_BY_TIER[tier]
}

function parseSessionBalanceNumber(raw: string): number | null {
  const n = Number(String(raw).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : null
}

function applyDashTheme(appRoot: HTMLElement, mode: DashboardThemeMode) {
  // Color and shadow transitions are for hover. While the theme attribute flips they
  // interpolate between the two palettes, which reads as a blink. Hold them off until
  // the new colors have painted, then turn them back on.
  appRoot.classList.add('sx-theme-switching')
  appRoot.dataset.dashboardTheme = mode
  if (mode === 'dark') {
    appRoot.classList.add('dark')
  } else {
    appRoot.classList.remove('dark')
  }
  const themeLabel = mode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  appRoot.querySelectorAll<HTMLButtonElement>('.sx-dash-theme-icon-btn').forEach((btn) => {
    btn.setAttribute('aria-label', themeLabel)
  })
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      appRoot.classList.remove('sx-theme-switching')
    })
  })
}

function syncDashFullscreenUi(appRoot: HTMLElement) {
  const fs = document.fullscreenElement != null
  appRoot.classList.toggle('sx-dash-ui-fullscreen', fs)
  const label = translate(fs ? 'topbar.exitFullscreen' : 'topbar.enterFullscreen')
  appRoot.querySelectorAll<HTMLButtonElement>('.sx-dash-fullscreen-btn').forEach((btn) => {
    btn.setAttribute('aria-label', label)
  })
}

function setAiChatOpen(appRoot: HTMLElement, open: boolean) {
  appRoot.classList.toggle('sx-dash-ai-chat--open', open)
  const drawer = appRoot.querySelector('#sx-dash-ai-chat-drawer')
  const backdrop = appRoot.querySelector('#sx-dash-ai-chat-backdrop')
  drawer?.setAttribute('aria-hidden', open ? 'false' : 'true')
  backdrop?.setAttribute('aria-hidden', open ? 'false' : 'true')
  if (open) {
    requestAnimationFrame(() => {
      appRoot.querySelector<HTMLButtonElement>('#sx-dash-ai-chat-drawer [data-action="ai-chat-close"]')?.focus()
    })
  }
}

function appendElementsFromHtml(host: HTMLElement, html: string) {
  const t = document.createElement('template')
  t.innerHTML = html.trim()
  for (const node of Array.from(t.content.children)) {
    host.appendChild(node)
  }
}

function saveSessionDraft(p: SessionCreatedPayload) {
  saveSessionDraftCompat(p)
}

function buildPartnersSectionHtml(): string {
  return `
            <section class="sx-dash-partners" aria-labelledby="sx-dash-partners-title">
              <div class="sx-dash-partners__head">
                <span class="sx-dash-partners__rule" aria-hidden="true"></span>
                <h3 id="sx-dash-partners-title" class="sx-dash-partners__title" data-i18n="partners.title">${te('partners.title')}</h3>
                <span class="sx-dash-partners__rule sx-dash-partners__rule--end" aria-hidden="true"></span>
              </div>
              <a
                class="sx-dash-partners__note"
                href="https://www.tradingview.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                <span class="sx-dash-partners__note-brand">
                  <svg class="sx-dash-partners__tv" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
                    <path d="M15.8654 8.2789c0 1.3541-1.0978 2.4519-2.452 2.4519-1.354 0-2.4519-1.0978-2.4519-2.452 0-1.354 1.0978-2.4518 2.452-2.4518 1.3541 0 2.4519 1.0977 2.4519 2.4519zM9.75 6H0v4.9038h4.8462v7.2692H9.75Zm8.5962 0H24l-5.1058 12.173h-5.6538z" />
                  </svg>
                  <span class="sx-dash-partners__note-name">TradingView</span>
                </span>
                <p class="sx-dash-partners__note-copy" data-i18n="partners.copy">${te('partners.copy')}</p>
              </a>
            </section>`
}

const DASH_NAV_KEYS: Record<DashNavKey, MessageKey> = {
  dashboard: 'nav.dashboard',
  sessions: 'nav.sessions',
  trades: 'nav.trades',
  analytics: 'nav.analytics',
  strategy: 'nav.strategy',
  billing: 'nav.billing',
  settings: 'nav.settings',
}

function sideIcon(body: string): string {
  return `<svg class="sx-dash-side__ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

function sideLinkHtml(
  key: DashNavKey,
  icon: string,
  attrs: string,
  active = false,
  iconHtml?: string,
): string {
  return `<button
              type="button"
              class="sx-dash-side__link${active ? ' sx-dash-side__link--active' : ''}"
              data-sx-side-link="${key}"
              ${attrs}
              ${active ? 'aria-current="page"' : ''}
            >
              ${iconHtml ?? `<i class="${icon} sx-dash-side__ico" aria-hidden="true"></i>`}
              <span data-i18n="${DASH_NAV_KEYS[key]}">${te(DASH_NAV_KEYS[key])}</span>
            </button>`
}

function buildDashSidebarHtml(): string {
  return `
      <aside class="sx-dash-side" aria-label="${te('nav.sectionsAria')}" data-i18n-aria-label="nav.sectionsAria">
        <div class="sx-dash-side__account">
          <span class="sx-dash-account-btn__icon sx-dash-side__avatar" data-sx-account-avatar>
            <i class="fa-solid fa-user" data-sx-account-avatar-fallback aria-hidden="true"></i>
          </span>
          <span class="sx-dash-account-btn__plan sx-dash-side__plan" data-sx-account-plan>Basic</span>
          <span class="sx-dash-side__username" data-sx-account-label>Guest</span>
        </div>

        <nav class="sx-dash-side__nav">
          ${sideLinkHtml('dashboard', '', 'data-action="dashboard" data-testing-tab="dashboard"', true, sideIcon('<rect x="3.5" y="3.5" width="17" height="17" rx="2.4"/><path d="M7.2 15.2 10.4 12l2.3 2 4.3-5"/>'))}
          ${sideLinkHtml('sessions', '', 'data-testing-tab="sessions"', false, sideIcon('<path d="M12 4.2 20 8 12 11.8 4 8 12 4.2z"/><path d="m4 12 8 3.8L20 12"/><path d="m4 16 8 3.8L20 16"/>'))}
          ${sideLinkHtml('trades', '', 'data-testing-tab="trades"', false, sideIcon('<path d="M7 18V7"/><path d="m4.4 9.4 2.6-2.6 2.6 2.6"/><path d="M17 6v11"/><path d="m14.4 14.6 2.6 2.6 2.6-2.6"/>'))}
          ${sideLinkHtml('analytics', '', 'data-testing-tab="analytics"', false, sideIcon('<path d="M4 19h16"/><path d="M7 16V11M12 16V7M17 16v-4"/><path d="m6.2 12.2 4.2-3.4 2.6 1.8 4.6-4.2"/>'))}
          ${sideLinkHtml('strategy', '', 'data-action="strategy"', false, sideIcon('<circle cx="6.2" cy="7" r="2.1"/><circle cx="17.2" cy="7" r="2.1"/><circle cx="12" cy="17.2" r="2.1"/><path d="m8 8.3 2.6 6.6M16 8.3 13.4 14.9"/>'))}
          ${sideLinkHtml('billing', '', 'data-action="billing"', false, sideIcon('<path d="M7 3.6h10a1 1 0 0 1 1 1V20l-2-1.15L14 20l-2-1.15L10 20l-2-1.15L6 20V4.6a1 1 0 0 1 1-1z"/><path d="M9 8h6M9 12h6M9 16h3.2"/>'))}
        </nav>

        <div class="sx-dash-side__foot">
          <p class="sx-dash-side__section" data-i18n="nav.accountPages">${te('nav.accountPages')}</p>
          ${sideLinkHtml('settings', '', 'data-action="settings"', false, sideIcon('<path d="M4 8h8.5"/><circle cx="15.8" cy="8" r="2.15"/><path d="M18.2 8H20"/><path d="M4 16h3.2"/><circle cx="10.4" cy="16" r="2.15"/><path d="M12.8 16H20"/>'))}
          <button type="button" class="sx-dash-side__link" data-nav="logout">
            ${sideIcon('<path d="M10 6.8V5.4A1.4 1.4 0 0 1 11.4 4H18a1.4 1.4 0 0 1 1.4 1.4v13.2A1.4 1.4 0 0 1 18 20h-6.6a1.4 1.4 0 0 1-1.4-1.4v-1.4"/><path d="M13.2 12H3.8"/><path d="m6.4 9.2-2.8 2.8 2.8 2.8"/>')}
            <span data-i18n="nav.signOut">${te('nav.signOut')}</span>
          </button>
        </div>
      </aside>`
}

function buildDashTopbarHtml(): string {
  return `
        <header class="sx-dash-bar" role="banner">
          <label for="sx-nav-drawer" class="sx-dash-bar__burger" aria-label="${te('topbar.openMenu')}" data-i18n-aria-label="topbar.openMenu">
            <i class="fa-solid fa-bars" aria-hidden="true"></i>
          </label>


          <div class="sx-dash-bar__brand">
            ${tradeneuBrandHtml()}
          </div>
          <span class="sr-only">Tradeneu Premium Backtesting</span>

          <div class="sx-dash-bar__tools" role="toolbar" aria-label="${te('topbar.actionsAria')}" data-i18n-aria-label="topbar.actionsAria">
            <span class="sx-dash-tip-wrap inline-flex">
              <button type="button" class="sx-dash-bar__upgrade" data-action="pro-upgrade" aria-label="${te('topbar.upgrade')}" data-i18n-aria-label="topbar.upgrade">
                <i class="fa-solid fa-crown" aria-hidden="true"></i>
              </button>
              <span class="sx-dash-tip" data-i18n="topbar.upgrade">${te('topbar.upgrade')}</span>
            </span>

            <span class="sx-dash-tip-wrap relative inline-flex">
              <div class="sx-dash-locale-dd relative" data-sx-locale-dropdown>
            <button
              type="button"
                  class="sx-dash-locale-trigger sx-dash-bar__locale"
              aria-expanded="false"
              aria-haspopup="listbox"
              aria-label="${te('topbar.language')}"
              data-i18n-aria-label="topbar.language"
            >
              <span class="sx-dash-locale-trigger__code">EN</span>
            </button>
            <div class="sx-dash-locale-panel hidden" role="listbox" aria-label="${te('topbar.chooseLanguage')}" data-i18n-aria-label="topbar.chooseLanguage"></div>
          </div>
          <span class="sx-dash-tip" data-i18n="topbar.translate">${te('topbar.translate')}</span>
        </span>

        <span class="sx-dash-tip-wrap inline-flex">
              <button type="button" class="sx-dash-bar__icon sx-dash-theme-icon-btn" aria-label="${te('topbar.switchTheme')}" data-i18n-aria-label="topbar.switchTheme">
                <i class="fa-solid fa-sun sx-dash-theme-icon--when-dark" aria-hidden="true"></i>
                <i class="fa-solid fa-moon sx-dash-theme-icon--when-light" aria-hidden="true"></i>
            </button>
              <span class="sx-dash-tip" data-i18n="topbar.changeTheme">${te('topbar.changeTheme')}</span>
          </span>

          <span class="sx-dash-tip-wrap inline-flex">
            <div class="sx-dash-help" data-sx-help>
              <button type="button" class="sx-dash-bar__icon" data-sx-help-trigger aria-haspopup="menu" aria-expanded="false" aria-label="${te('topbar.helpCenter')}" data-i18n-aria-label="topbar.helpCenter">
                <i class="fa-regular fa-circle-question" aria-hidden="true"></i>
              </button>
              <div class="sx-dash-help__menu" role="menu" hidden>
                <button type="button" class="sx-dash-help__item" role="menuitem" data-nav="feedback" data-i18n="nav.feedback">${te('nav.feedback')}</button>
                <button type="button" class="sx-dash-help__item" role="menuitem" data-nav="bug" data-i18n="nav.reportBug">${te('nav.reportBug')}</button>
              </div>
            </div>
            <span class="sx-dash-tip" data-i18n="topbar.helpCenter">${te('topbar.helpCenter')}</span>
          </span>

          <span class="sx-dash-tip-wrap inline-flex">
              <button type="button" data-action="dash-fullscreen" class="sx-dash-bar__icon sx-dash-fullscreen-btn" aria-label="${te('topbar.enterFullscreen')}">
                <i class="fa-solid fa-expand sx-dash-fs-icon-expand" aria-hidden="true"></i>
                <i class="fa-solid fa-compress sx-dash-fs-icon-compress" aria-hidden="true"></i>
            </button>
            <span class="sx-dash-tip" data-i18n="topbar.fullscreen">${te('topbar.fullscreen')}</span>
          </span>

        </div>
        </header>`
}

/**
 * TraderLocal-style dark dashboard — session launcher & markets.
 */
/** Set when the trader went back to the Analytics page as it was before. */
const OLD_ANALYTICS_KEY = 'suplexity-analytics-old'

export async function mountDashboardApp(root: HTMLElement): Promise<void> {
  document.documentElement.removeAttribute('data-theme')
  document.title = `Tradeneu — ${translate('nav.dashboard')}`

  root.replaceChildren()
  appendElementsFromHtml(
    root,
    `
<div class="sx-desk dark flex h-full min-h-0 flex-col overflow-hidden bg-[#07080b] text-slate-800" id="sx-app-root" data-dashboard-theme="dark">
  <div id="view-dash" class="sx-desk sx-dash relative flex min-h-0 flex-1 flex-col overflow-hidden font-sans text-slate-800 selection:bg-white/15">
    <div class="sx-dash__mesh" aria-hidden="true"></div>
    <div class="sx-dash__noise" aria-hidden="true"></div>
    <div class="sx-dash__orb sx-dash__orb--a" aria-hidden="true"></div>
    <div class="sx-dash__orb sx-dash__orb--b" aria-hidden="true"></div>
    <div class="sx-dash__orb sx-dash__orb--c" aria-hidden="true"></div>

    <input type="checkbox" id="sx-nav-drawer" class="sr-only" />
    <label for="sx-nav-drawer" class="sx-dash-side__scrim" aria-hidden="true"></label>

    <div class="sx-dash__layer sx-dash-shell">
      ${buildDashSidebarHtml()}

      <div class="sx-dash-shell__main">
        ${buildDashTopbarHtml()}

        <span class="sr-only" id="sx-dash-display-name">${escapeHtml(readDisplayName())}</span>
        <span class="sr-only" id="sx-dash-plan-badge">Free user</span>
        <span class="sr-only" id="sx-ml-pill" title="ML API">ML …</span>

      <main class="sx-dash-shell__scroll" id="sx-welcome">
        <div class="sx-dash-home-panel">

        <div class="sx-dash-testing" data-sx-testing>

          <div class="sx-dash-testing__panels">
          <div class="sx-dash-testing-panel sx-dash-testing-panel--dashboard" data-testing-panel="dashboard" role="tabpanel">
            <div data-sx-home-board></div>
          </div>

          <div class="sx-dash-testing-panel hidden" data-testing-panel="sessions" role="tabpanel" hidden>
            <div data-sx-sessions-page></div>
          </div>

          <div class="sx-dash-testing-panel hidden" data-testing-panel="analytics" role="tabpanel" hidden>
            <div data-sx-analytics-page></div>
            <div data-sx-analytics-old hidden>
              <div class="an-back"><span data-i18n="an.oldNote">${te('an.oldNote')}</span> <button type="button" class="hb-link" data-sx-analytics-new data-i18n="an.new">${te('an.new')}</button></div>
              <div class="sx-dash-analytics-deepdive" data-sxa-host>${buildAnalyticsPageHtml()}</div>
            </div>
                </div>

          <div class="sx-dash-testing-panel hidden" data-testing-panel="trades" role="tabpanel" hidden>
            <div data-sx-trades-page></div>
          </div>

                  </div>

          <div data-sx-partners-section>${buildPartnersSectionHtml()}</div>
                </div>
        <div id="sx-dash-billing-panel" class="sx-dash-billing-panel hidden" hidden></div>
        <div id="sx-dash-strategy-panel" class="sx-dash-strategy-panel hidden" hidden></div>
        <div id="sx-dash-settings-panel" class="sx-dash-settings-panel hidden" hidden></div>
        </div>
      </main>
    </div>
    </div>
  </div>

  <button type="button" class="sx-ai-fab" data-action="ai-chat" aria-label="${te('topbar.aiAssistantAria')}" data-i18n-aria-label="topbar.aiAssistantAria">
    <span class="sx-ai-fab__aura" aria-hidden="true"></span>
    <span class="sx-ai-fab__disc">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path fill="currentColor" d="M16 3.1c.35 4.7 1.55 7.35 4.15 9.35 2.35 1.8 5.35 2.4 8.55 2.55-3.2.2-6.2.85-8.55 2.7-2.6 2-3.8 4.65-4.15 9.2-.35-4.55-1.55-7.2-4.15-9.2-2.35-1.85-5.35-2.5-8.55-2.7 3.2-.15 6.2-.75 8.55-2.55 2.6-2 3.8-4.65 4.15-9.35z"/>
        <path fill="currentColor" d="M25.1 4.2c.16 1.55.58 2.4 1.45 3.05.82.62 1.85.82 2.85.88-1 .08-2.02.32-2.85.95-.87.66-1.29 1.5-1.45 3.05-.16-1.55-.58-2.39-1.45-3.05-.83-.63-1.85-.87-2.85-.95 1-.06 2.03-.26 2.85-.88.87-.65 1.29-1.5 1.45-3.05z"/>
      </svg>
    </span>
    <span class="sx-ai-fab__label" data-i18n="topbar.aiAssistant">${te('topbar.aiAssistant')}</span>
  </button>
  <div id="sx-dash-ai-chat-backdrop" class="sx-dash-ai-chat-backdrop fixed inset-0 z-[85] bg-black/50 opacity-0 backdrop-blur-[2px] transition-opacity duration-200 pointer-events-none" aria-hidden="true"></div>
  <aside id="sx-dash-ai-chat-drawer" class="sx-dash-ai-chat-drawer fixed bottom-0 right-0 top-0 z-[90] flex w-full max-w-[26rem] translate-x-full flex-col transition-transform duration-200 ease-out pointer-events-none" aria-hidden="true" aria-labelledby="sx-dash-ai-chat-title">
    <header class="sx-ai-chat__head">
      <div class="sx-ai-chat__brand">
        <span class="sx-ai-chat__mark" aria-hidden="true">
          <svg viewBox="0 0 32 32"><path fill="currentColor" d="M16 3.1c.35 4.7 1.55 7.35 4.15 9.35 2.35 1.8 5.35 2.4 8.55 2.55-3.2.2-6.2.85-8.55 2.7-2.6 2-3.8 4.65-4.15 9.2-.35-4.55-1.55-7.2-4.15-9.2-2.35-1.85-5.35-2.5-8.55-2.7 3.2-.15 6.2-.75 8.55-2.55 2.6-2 3.8-4.65 4.15-9.35z"/><path fill="currentColor" d="M25.1 4.2c.16 1.55.58 2.4 1.45 3.05.82.62 1.85.82 2.85.88-1 .08-2.02.32-2.85.95-.87.66-1.29 1.5-1.45 3.05-.16-1.55-.58-2.39-1.45-3.05-.83-.63-1.85-.87-2.85-.95 1-.06 2.03-.26 2.85-.88.87-.65 1.29-1.5 1.45-3.05z"/></svg>
        </span>
        <div>
          <h2 id="sx-dash-ai-chat-title">AI assistant</h2>
          <p>Sessions, replays, and rules.</p>
        </div>
      </div>
      <button type="button" data-action="ai-chat-close" class="sx-ai-chat__close" aria-label="Close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M7 7l10 10M17 7L7 17"/></svg>
      </button>
    </header>
    <div class="sx-ai-chat__body" data-sx-ai-chat-body>
    </div>
    <div class="sx-ai-chat__composer">
      <label class="sr-only" for="sx-dash-ai-chat-input">Message to AI</label>
      <textarea id="sx-dash-ai-chat-input" rows="1" disabled placeholder="Message AI (coming soon)…"></textarea>
    </div>
  </aside>

  <div id="view-chart" hidden class="hidden fixed inset-0 z-[160] flex min-h-0 w-full flex-col bg-zinc-950"></div>
  <div id="view-stocks" class="hidden min-h-0 min-w-0 flex-1"></div>
</div>
`,
  )

  const appRoot = root.querySelector('#sx-app-root') as HTMLElement | null
  const viewDash = root.querySelector('#view-dash') as HTMLElement
  const viewChart = root.querySelector('#view-chart') as HTMLElement
  const viewBillingPanel = root.querySelector('#sx-dash-billing-panel') as HTMLElement
  const viewStrategyPanel = root.querySelector('#sx-dash-strategy-panel') as HTMLElement
  const viewSettingsPanel = root.querySelector('#sx-dash-settings-panel') as HTMLElement
  const viewTesting = root.querySelector('[data-sx-testing]') as HTMLElement | null
  const viewStocks = root.querySelector('#view-stocks') as HTMLElement
  const mlPill = root.querySelector('#sx-ml-pill')
  const mlPillMobiles = root.querySelectorAll('[data-sx-ml-pill-mobile]')

  const homeBoardHost = root.querySelector<HTMLElement>('[data-sx-home-board]')
  const homeBoard: HomeBoard | null = homeBoardHost
    ? mountHomeBoard(homeBoardHost, {
        getSessions: listSessions,
        getLastSessionId,
        openJournal: (key) => sxOpenTradeJournalDialog(key),
        startReplay: (draft) => {
          void ensureSessionSlot().then((ok) => {
            if (ok) sessionModal.open({ sessionType: 'backtest', draft })
          })
        },
      })
    : null

  const sessionsHost = root.querySelector<HTMLElement>('[data-sx-sessions-page]')
  const sessionsPage: SessionsPage | null = sessionsHost
    ? mountSessionsPage(sessionsHost, {
        getSessions: listSessions,
        getLimit: () => sessionLimitForTier(readAccountTier()),
        isFreePlan: () => readAccountTier() === 'free',
        restoreDays: deletedSessionRetentionDays(),
        remove: (id) => {
          deleteSession(id)
          if (activeSessionId === id) activeSessionId = null
          syncRecentSessionsUi()
        },
        restore: (id) => {
          // The free slot may have been used since the delete.
          void ensureSessionSlot().then((ok) => {
            if (!ok) return
            restoreSession(id)
            syncRecentSessionsUi()
          })
        },
        openTrades: (id) => {
          tradesPage?.showSession(id)
          navigate({ view: 'testing', tab: 'trades' })
        },
        openAnalytics: (id) => {
          analytics.showSession(id)
          navigate({ view: 'testing', tab: 'analytics' })
        },
      })
    : null

  const tradesHost = root.querySelector<HTMLElement>('[data-sx-trades-page]')
  const tradesPage: TradesPage | null = tradesHost
    ? mountTradesPage(tradesHost, {
        getSessions: listSessions,
        openJournal: (key) => sxOpenTradeJournalDialog(key),
        saveTrades: (id, closedTrades) => {
          const state = getSession(id)?.replayState
          if (!state) return
          updateSessionReplay(id, { ...state, account: { ...state.account, closedTrades } })
          homeBoard?.sync()
        },
      })
    : null

  if (appRoot) {
    applyDashTheme(appRoot, readDashTheme())
    syncDashFullscreenUi(appRoot)

    appRoot.querySelectorAll<HTMLButtonElement>('.sx-dash-theme-icon-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cur = (appRoot.dataset.dashboardTheme === 'light' ? 'light' : 'dark') as DashboardThemeMode
        const next = cur === 'dark' ? 'light' : 'dark'
        writeDashTheme(next)
        applyDashTheme(appRoot, next)
        // Chart.js draws axis labels onto <canvas>, so they don't repaint on their own when
        // the CSS theme variables flip — force a redraw so they pick up the new text color.
        analytics.redraw()
      })
    })

    root.querySelectorAll<HTMLButtonElement>('[data-action="ai-chat"]').forEach((el) => {
      makeAiFabDraggable(el, () => setAiChatOpen(appRoot, true))
    })
    root.querySelectorAll<HTMLButtonElement>('[data-action="ai-chat-close"]').forEach((el) => {
      el.addEventListener('click', () => setAiChatOpen(appRoot, false))
    })
    const aiBackdrop = root.querySelector('#sx-dash-ai-chat-backdrop')
    aiBackdrop?.addEventListener('click', () => setAiChatOpen(appRoot, false))

    root.querySelectorAll<HTMLButtonElement>('[data-action="dash-fullscreen"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          if (!document.fullscreenElement) {
            await document.documentElement.requestFullscreen()
          } else {
            await document.exitFullscreen()
          }
        } catch {
          /* noop — e.g. denied */
        }
        syncDashFullscreenUi(appRoot)
      })
    })
    document.addEventListener('fullscreenchange', () => syncDashFullscreenUi(appRoot))

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && appRoot.classList.contains('sx-dash-ai-chat--open')) {
        setAiChatOpen(appRoot, false)
      }
    })

    const aiDrawer = root.querySelector('#sx-dash-ai-chat-drawer') as HTMLElement | null
    if (aiDrawer) {
      mountAiChatPanel({
        drawer: aiDrawer,
        getSessions: listSessions,
      })
    }
  }

  const closeDrawer = () => {
    const cb = document.getElementById('sx-nav-drawer') as HTMLInputElement | null
    if (cb) cb.checked = false
  }

  void fetchMlHealth().then((h) => {
    const text = h ? `${h.model} · ${h.device}` : 'ML offline'
    const title = h ? `torch ${h.torch} — npm run ml:api` : 'Start: npm run ml:api (port 8001)'
    if (mlPill) {
      mlPill.textContent = text
      mlPill.setAttribute('title', title)
    }
    mlPillMobiles.forEach((el) => {
      el.textContent = text
      el.setAttribute('title', title)
    })
  })

  let disposeChart: (() => void) | null = null
  let disposeStocks: (() => void) | null = null
  let disposeStrategy: (() => void) | null = null
  let accountPage: AccountPageHandle | null = null
  let activeTestingTab: TestingTab | null = null
  let billingPage: BillingPageHandle | null = null
  /** A plan chosen elsewhere, paid for on the Billing page that opens next. */
  let payNext: MountBillingPageOptions['pay']
  let activeSessionId: string | null = null
  let lastSessionPayload: SessionCreatedPayload | null = null
  let sessionModal: ReturnType<typeof createSessionModal>

  function syncSidebarProfile() {
    const auth = getAuthUser()
    const isGuest = !auth?.email?.trim() || auth.email.trim() === GUEST_AUTH_EMAIL
    const guestName = translate('acct.guest')
    const name = (readDisplayName() || auth?.name || guestName).trim() || guestName
    const label = isGuest ? guestName : name
    root.querySelectorAll('[data-sx-account-label]').forEach((el) => {
      el.textContent = label
    })
    const nameEl = root.querySelector('#sx-dash-display-name')
    if (nameEl) nameEl.textContent = name

    const avatarUrl = readUserAvatar() || auth?.picture || null
    root.querySelectorAll<HTMLElement>('[data-sx-account-avatar]').forEach((icon) => {
      const existingImg = icon.querySelector<HTMLImageElement>('[data-sx-account-avatar-img]')
      const fallback = icon.querySelector<HTMLElement>('[data-sx-account-avatar-fallback]')
      if (avatarUrl) {
        if (existingImg) {
          existingImg.src = avatarUrl
        } else {
          const img = document.createElement('img')
          img.className = 'sx-dash-account-btn__photo'
          img.setAttribute('data-sx-account-avatar-img', '')
          img.alt = ''
          img.src = avatarUrl
          icon.prepend(img)
        }
        icon.classList.add('sx-dash-account-btn__icon--photo')
        if (fallback) fallback.hidden = true
      } else {
        existingImg?.remove()
        icon.classList.remove('sx-dash-account-btn__icon--photo')
        if (fallback) fallback.hidden = false
      }
    })

    applyAccountTierUi()
  }

  function getProfileSessionStats(): ProfileSessionStats {
    const sessions = listSessions()
    let memberSinceMs: number | null = null
    for (const session of sessions) {
      if (memberSinceMs == null || session.createdAt < memberSinceMs) {
        memberSinceMs = session.createdAt
      }
    }
    return {
      total: sessions.length,
      backtest: sessions.filter((s) => s.sessionType === 'backtest').length,
      prop: sessions.filter((s) => s.sessionType === 'prop').length,
      withBacktest: sessions.filter((s) => s.lastBacktest).length,
      withJournal: sessions.filter((s) => (s.replayState?.account.closedTrades.length ?? 0) > 0).length,
      memberSinceMs,
    }
  }

  function hideOverlayViews() {
    if (viewChart) {
      viewChart.hidden = true
      viewChart.classList.add('hidden')
    }
    if (viewStocks) viewStocks.classList.add('hidden')
  }

  function setSideNavActive(key: DashNavKey) {
    root.querySelectorAll<HTMLElement>('[data-sx-side-link]').forEach((btn) => {
      const on = btn.getAttribute('data-sx-side-link') === key
      btn.classList.toggle('sx-dash-side__link--active', on)
      if (on) btn.setAttribute('aria-current', 'page')
      else btn.removeAttribute('aria-current')
    })
    const crumb = root.querySelector<HTMLElement>('[data-sx-crumb]')
    if (crumb) {
      crumb.setAttribute('data-i18n', DASH_NAV_KEYS[key])
      crumb.textContent = translate(DASH_NAV_KEYS[key])
    }
  }

  function setMainNavActive(action: 'dashboard' | 'billing' | 'strategy' | 'settings') {
    setSideNavActive(action)
  }

  function clearBillingPanel() {
    billingPage?.dispose()
    billingPage = null
    viewBillingPanel?.replaceChildren()
    if (viewBillingPanel) {
      viewBillingPanel.hidden = true
      viewBillingPanel.classList.add('hidden')
    }
  }

  function clearStrategyPanel() {
    disposeStrategy?.()
    disposeStrategy = null
    viewStrategyPanel?.replaceChildren()
    if (viewStrategyPanel) {
      viewStrategyPanel.hidden = true
      viewStrategyPanel.classList.add('hidden')
    }
  }

  function clearSettingsPanel() {
    accountPage?.dispose()
    accountPage = null
    viewSettingsPanel?.replaceChildren()
    if (viewSettingsPanel) {
      viewSettingsPanel.hidden = true
      viewSettingsPanel.classList.add('hidden')
    }
  }

  function showHomeTestingSection() {
    clearBillingPanel()
    clearStrategyPanel()
    clearSettingsPanel()
    if (viewTesting) {
      viewTesting.hidden = false
      viewTesting.classList.remove('hidden')
    }
    setMainNavActive('dashboard')
  }

  function showDashboardView() {
    hideOverlayViews()
    if (viewDash) viewDash.hidden = false
  }

  function sessionIdFromElement(el: Element | null): string | null {
    const row = el?.closest<HTMLElement>('[data-session-id]')
    const id = row?.getAttribute('data-session-id')?.trim()
    return id || null
  }

  function openChartWithStoredSession(
    session: StoredSession,
    chartOpts?: { autoRunBacktest?: boolean },
  ) {
    activeSessionId = session.id
    setLastSessionId(session.id)
    touchSessionOpened(session.id)
    if (session.layout && getChartLayout(session.layout)) setActiveChartLayoutId(session.layout)
    const payload = sessionToPayload(session)
    lastSessionPayload = payload
    saveSessionDraft(payload)
    syncRecentSessionsUi()
    closeDrawer()
    if (appRoot) setAiChatOpen(appRoot, false)
    disposeStrategy?.()
    disposeStrategy = null
    accountPage?.dispose()
    accountPage = null
    billingPage?.dispose()
    billingPage = null
    viewStrategyPanel?.replaceChildren()
    viewSettingsPanel?.replaceChildren()
    viewBillingPanel?.replaceChildren()
    hideOverlayViews()
    if (viewChart) {
      viewChart.hidden = false
      viewChart.classList.remove('hidden')
    }
    if (viewDash) viewDash.hidden = true
    const page = appPageFromPath(window.location.pathname)
    if (page !== 'chart') {
      history.pushState({ sx: 'chart', sessionId: session.id }, '', resolveAppPath('chart'))
    }
    disposeChart?.()
    disposeChart = mountChartWorkspace(viewChart, payload, {
      sessionId: session.id,
      lastStrategyId: session.lastStrategyId,
      replayState: session.replayState ?? null,
      propRules: session.propRules ?? null,
      propResult: session.propResult ?? null,
      activeChartIndicators: session.activeChartIndicators ?? [],
      onExit: () => navigate({ view: 'testing', tab: activeTestingTab ?? 'dashboard' }),
      onSymbolChange: (symbol) => {
        if (!activeSessionId || !lastSessionPayload) return
        const s = symbol.trim().toUpperCase()
        if (!s) return
        lastSessionPayload = { ...lastSessionPayload, assets: s }
        updateSession(activeSessionId, { assets: s })
        saveSessionDraft(lastSessionPayload)
      },
      onStrategyChange: (strategyId) => {
        if (!activeSessionId) return
        updateSession(activeSessionId, { lastStrategyId: strategyId })
      },
      onBacktestComplete: (snapshot) => {
        if (!activeSessionId) return
        updateSessionBacktest(activeSessionId, snapshot)
        syncRecentSessionsUi()
        void postTelemetryEvent('backtest_completed', {
          sessionId: activeSessionId,
          strategyId: snapshot.strategyId,
          netPnl: snapshot.netPnl,
          totalTrades: snapshot.totalTrades,
          winRate: snapshot.winRate,
        })
      },
      onReplayStateChange: (snapshot) => {
        if (!activeSessionId) return
        updateSessionReplay(activeSessionId, snapshot)
      },
      onPropStateChange: (propResult) => {
        if (!activeSessionId) return
        updateSessionProp(activeSessionId, propResult)
        syncRecentSessionsUi()
      },
      onChartIndicatorsChange: (ids) => {
        if (!activeSessionId) return
        updateSessionChartIndicators(activeSessionId, ids)
      },
      onSeeTrades: () => navigate({ view: 'testing', tab: 'trades' }),
      onNewSession: () => {
        void ensureSessionSlot().then((ok) => {
          if (ok) sessionModal.open({ sessionType: 'backtest' })
        })
      },
      onEditSession: () => {
        if (!activeSessionId) return
        const session = getSession(activeSessionId)
        if (!session) return
        sessionModal.open({ editSessionId: activeSessionId, draft: sessionToPayload(session) })
      },
      autoRunBacktest: chartOpts?.autoRunBacktest,
    })
  }

  function hasSessionSlot(): boolean {
    return listSessions().length < sessionLimitForTier(readAccountTier())
  }

  /** True when the plan has a free session slot; otherwise offers the upgrade instead. */
  async function ensureSessionSlot(): Promise<boolean> {
    if (hasSessionSlot()) return true
    const limit = sessionLimitForTier(readAccountTier())
    const upgrade = await confirmDialog({
      title: translate('sessions.limitTitle'),
      message: translate('sessions.limitMessage', { limit }),
      confirmLabel: translate('sessions.limitUpgrade'),
      cancelLabel: translate('sessions.limitDismiss'),
    })
    if (upgrade) openUpgradePlansModal()
    return false
  }

  function openChartWithPayload(payload: SessionCreatedPayload) {
    if (!hasSessionSlot()) {
      void ensureSessionSlot()
      return
    }
    openChartWithStoredSession(createSession(payload))
  }

  /** Opens the strategy's own unfinished session, or makes one. Other sessions are never changed. */
  function openChartWithStrategy(strategyId: string, opts?: { runBacktest?: boolean }) {
    const own = listSessions().find((s) => s.strategyId === strategyId && !sessionProgress(s).finished)
    if (!own) {
      void testStrategy(strategyId, opts)
      return
    }
    const session = updateSession(own.id, { lastStrategyId: strategyId })
    if (session) openChartWithStoredSession(session, { autoRunBacktest: opts?.runBacktest })
  }

  /** Takes a saved strategy's id, or a new strategy that is saved once the test starts. */
  async function testStrategy(target: string | StrategyDefinition, opts?: { runBacktest?: boolean }) {
    const strategy = typeof target === 'string' ? resolveStrategy(target) : target
    if (!strategy || !appRoot || !(await ensureSessionSlot())) return
    openStrategyTestDialog(appRoot, strategy, listSessions(), (payload) => {
      const strategyId = typeof target === 'string' ? target : saveCustomStrategy(target).id
      openChartWithStoredSession(createSession({ ...payload, strategyId }), { autoRunBacktest: opts?.runBacktest })
    })
  }

  function showSettingsPage(initialTab?: AccountTabKey) {
    if (!viewSettingsPanel) return
    // Already open: switch tabs in place so the panel keeps its state.
    if (accountPage && !viewSettingsPanel.hidden) {
      if (initialTab) accountPage.showTab(initialTab)
      return
    }
    disposeChart?.()
    disposeChart = null
    disposeStocks?.()
    disposeStocks = null
    clearStrategyPanel()
    clearBillingPanel()
    viewStocks?.replaceChildren()
    viewChart?.replaceChildren()
    hideOverlayViews()
    if (viewDash) viewDash.hidden = false
    if (viewTesting) {
      viewTesting.hidden = true
      viewTesting.classList.add('hidden')
    }
    viewSettingsPanel.hidden = false
    viewSettingsPanel.classList.remove('hidden')
    setMainNavActive('settings')
    closeDrawer()
    if (appRoot) setAiChatOpen(appRoot, false)
    accountPage?.dispose()
    accountPage = mountAccountPage(viewSettingsPanel, {
      initialTab,
      onTabChange: (tab) => navigate({ view: 'settings', tab }),
      readLocale: readDashLocale,
      writeLocale: (code) => {
        writeDashLocale(code)
        syncDashLocaleUi(code)
      },
      localeOptions: DASH_LOCALES,
      readTier: readAccountTier,
      sessionLimit: sessionLimitForTier,
      onTierChange: (tier) => {
        writeAccountTier(tier)
        applyAccountTierUi()
        syncSidebarProfile()
      },
      getSessionStats: getProfileSessionStats,
      getAuthUser: () => getAuthUser(),
      onSeePlans: openUpgradePlansModal,
      onOpenBilling: () => navigate({ view: 'billing' }),
      onProfileChange: () => syncSidebarProfile(),
      onSessionsChange: () => syncRecentSessionsUi(),
      ensureSessionSlot,
      onAccountDeleted: () => {
        forgetAccount()
        window.location.assign(resolveAppPath('login'))
      },
    })
  }

  let disposeUpgradeModal: (() => void) | null = null

  function closeUpgradePlansModal() {
    disposeUpgradeModal?.()
    disposeUpgradeModal = null
  }

  function openUpgradePlansModal() {
    closeUpgradePlansModal()
    if (appRoot) setAiChatOpen(appRoot, false)

    const overlay = document.createElement('div')
    overlay.className = 'sx-sub-upgrade-modal'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.setAttribute('aria-label', 'Upgrade plan')
    overlay.innerHTML = `
      <button type="button" class="sx-sub-upgrade-modal__backdrop" data-sx-sub-modal-close aria-label="Close"></button>
      <div class="sx-sub-upgrade-modal__panel">
        <button type="button" class="sx-sub-upgrade-modal__x" data-sx-sub-modal-close aria-label="Close">&times;</button>
        <div class="sx-sub-upgrade-modal__body" data-sx-sub-modal-body></div>
      </div>
    `
    document.body.append(overlay)

    const body = overlay.querySelector<HTMLElement>('[data-sx-sub-modal-body]')
    if (!body) {
      overlay.remove()
      return
    }

    const disposePage = mountSubscriptionPage(body, {
      embedded: true,
      readTier: readAccountTier,
      onPay: openPayPage,
    })

    const close = () => {
      document.removeEventListener('keydown', onKey)
      disposePage()
      overlay.remove()
      if (disposeUpgradeModal === closeWrapped) disposeUpgradeModal = null
    }
    const closeWrapped = () => {
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeWrapped()
    }

    overlay.querySelectorAll('[data-sx-sub-modal-close]').forEach((el) => {
      el.addEventListener('click', closeWrapped)
    })
    document.addEventListener('keydown', onKey)
    disposeUpgradeModal = closeWrapped
  }

  function showBillingPage() {
    if (!viewBillingPanel) return
    disposeChart?.()
    disposeChart = null
    disposeStocks?.()
    disposeStocks = null
    clearStrategyPanel()
    clearSettingsPanel()
    viewStocks?.replaceChildren()
    viewChart?.replaceChildren()
    hideOverlayViews()
    if (viewDash) viewDash.hidden = false
    if (viewTesting) {
      viewTesting.hidden = true
      viewTesting.classList.add('hidden')
    }
    viewBillingPanel.hidden = false
    viewBillingPanel.classList.remove('hidden')
    setMainNavActive('billing')
    closeDrawer()
    if (appRoot) setAiChatOpen(appRoot, false)
    billingPage?.dispose()
    billingPage = mountBillingPage(viewBillingPanel, {
      readTier: readAccountTier,
      getAuthUser: () => getAuthUser(),
      getSessions: listSessions,
      sessionLimit: sessionLimitForTier,
      onNewSession: () => {
        void ensureSessionSlot().then((ok) => {
          if (ok) sessionModal.open({ sessionType: 'backtest' })
        })
      },
      onTierChange: (tier) => {
        writeAccountTier(tier)
        applyAccountTierUi()
        syncSidebarProfile()
      },
      pay: payNext,
    })
    payNext = undefined
  }

  /** Every Pay button of the app leads to the payment page inside Billing. */
  function openPayPage(plan: 'intermediate' | 'pro', cycle: 'monthly' | 'quarterly' | 'yearly') {
    closeUpgradePlansModal()
    if (billingPage) {
      billingPage.pay(plan, cycle)
      return
    }
    payNext = { plan, cycle }
    navigate({ view: 'billing' })
  }

  function showStrategyPage() {
    if (!viewStrategyPanel) return
    disposeChart?.()
    disposeChart = null
    disposeStocks?.()
    disposeStocks = null
    clearSettingsPanel()
    clearBillingPanel()
    viewStocks?.replaceChildren()
    viewChart?.replaceChildren()
    hideOverlayViews()
    if (viewDash) viewDash.hidden = false
    if (viewTesting) {
      viewTesting.hidden = true
      viewTesting.classList.add('hidden')
    }
    viewStrategyPanel.hidden = false
    viewStrategyPanel.classList.remove('hidden')
    setMainNavActive('strategy')
    closeDrawer()
    if (appRoot) setAiChatOpen(appRoot, false)
    disposeStrategy?.()
    disposeStrategy = mountStrategyPage(viewStrategyPanel, {
      embedded: true,
      onOpenInChart: (strategyId, openOpts) => openChartWithStrategy(strategyId, openOpts),
      onTest: (strategy) => void testStrategy(strategy),
      onOpenSession: (sessionId) => {
        const session = getSession(sessionId)
        if (session) openChartWithStoredSession(session)
      },
    })
  }

  function showDashboard() {
    const page = appPageFromPath(window.location.pathname)
    if (page === 'chart') {
      history.pushState({ sx: 'dash' }, '', resolveAppPath('dashboard'))
    }
    if (appRoot) setAiChatOpen(appRoot, false)
    activeSessionId = null
    lastSessionPayload = null
    disposeChart?.()
    disposeChart = null
    disposeStocks?.()
    disposeStocks = null
    viewStocks?.replaceChildren()
    viewChart?.replaceChildren()
    hideOverlayViews()
    showDashboardView()
    showHomeTestingSection()
    document.documentElement.removeAttribute('data-theme')
    closeDrawer()
    syncSidebarProfile()
    syncRecentSessionsUi()
  }

  /**
   * Router for the dashboard shell. UI handlers call `navigate`, which writes
   * the URL and then renders; Back/Forward and boot call `applyView` alone, so
   * restoring a URL never pushes a new entry.
   */
  function navigate(view: AppView, navOpts?: { replace?: boolean }) {
    const path = resolveViewPath(view)
    if (path !== `${window.location.pathname}${window.location.search}`) {
      const state = { sx: 'view', view }
      if (navOpts?.replace) history.replaceState(state, '', path)
      else history.pushState(state, '', path)
    }
    applyView(view)
  }

  function applyView(view: AppView) {
    switch (view.view) {
      case 'strategy':
        showStrategyPage()
        return
      case 'billing':
        showBillingPage()
        return
      case 'settings':
        showSettingsPage(view.tab)
        return
      case 'testing': {
        // An Analytics sub-tab change must not re-run the whole tab switch.
        const inTesting = !!viewTesting && !viewTesting.hidden && (!viewChart || viewChart.hidden)
        if (!(inTesting && activeTestingTab === 'analytics' && view.tab === 'analytics')) {
          // Leaving the chart needs its teardown; otherwise just swap the tab.
          if (viewChart && !viewChart.hidden) showDashboard()
          else showHomeTestingSection()
          setTestingTab(view.tab)
        }
        if (view.tab === 'analytics') analytics.showTab(view.analyticsTab ?? 'performance')
        return
      }
      case 'chart': {
        const id = getLastSessionId()
        const session = id ? getSession(id) : listSessions()[0] ?? null
        // Deep link to /chart with nothing to replay: fall back to the home tab.
        if (!session) {
          navigate({ view: 'testing', tab: 'dashboard' }, { replace: true })
          return
        }
        if (viewChart && !viewChart.hidden && disposeChart && activeSessionId === session.id) return
        openChartWithStoredSession(session)
        return
      }
    }
  }

  function syncRecentSessionsUi() {
    homeBoard?.sync()
    // Only refresh panels that are on screen. `setTestingTab` re-syncs the
    // destination panel whenever you switch tabs, so doing the hidden ones here
    // just made every tab switch pay for work nobody could see.
    const tabNow = activeTestingTab
    if (tabNow === null || tabNow === 'sessions') sessionsPage?.sync()
    if (tabNow === null || tabNow === 'trades') tradesPage?.sync()
  }

  function readTestingTab(): TestingTab {
    try {
      const v = localStorage.getItem(LS_TESTING_TAB)
      if (v && (TESTING_TABS as readonly string[]).includes(v)) return v as TestingTab
    } catch {
      /* ignore */
    }
    return 'dashboard'
  }

  function setTestingTab(tab: TestingTab) {
    activeTestingTab = tab
    try {
      localStorage.setItem(LS_TESTING_TAB, tab)
    } catch {
      /* ignore */
    }
    // Only real tabs get the pill treatment; sidebar links are handled by setSideNavActive.
    root.querySelectorAll<HTMLButtonElement>('[data-testing-tab][role="tab"]').forEach((btn) => {
      const on = btn.getAttribute('data-testing-tab') === tab
      btn.classList.toggle('sx-dash-testing-tab--active', on)
      btn.setAttribute('aria-selected', on ? 'true' : 'false')
    })
    root.querySelectorAll<HTMLElement>('[data-testing-panel]').forEach((panel) => {
      const on = panel.getAttribute('data-testing-panel') === tab
      panel.classList.toggle('hidden', !on)
      panel.hidden = !on
    })
    const partnersSection = root.querySelector<HTMLElement>('[data-sx-partners-section]')
    if (partnersSection) {
      const hidePartners = tab === 'trades' || tab === 'sessions' || tab === 'analytics'
      partnersSection.hidden = hidePartners
      partnersSection.classList.toggle('hidden', hidePartners)
    }
    setSideNavActive(tab)
    if (tab === 'dashboard' || tab === 'sessions') syncRecentSessionsUi()
    if (tab === 'analytics') {
      // Let the new tab paint first; the charts fill in on the next frame.
      analytics.invalidate()
      requestAnimationFrame(() => {
        window.setTimeout(() => {
          if (activeTestingTab === 'analytics') analytics.draw()
        }, 0)
      })
    }
    if (tab === 'trades') tradesPage?.sync()
  }

  type SxTradeRow = {
    key: string
    sessionId: string
    sessionName: string
    direction: string
    entryPrice: number
    exitPrice: number
    pnl: number
    entryTime: number
    entryRealTime: number
    exitTime: number
    initialStopLoss: number | null
    asset: string
    tags: string[]
  }

  function sxCollectTradeRows(): SxTradeRow[] {
    const rows: SxTradeRow[] = []
    for (const session of listSessions()) {
      const closed = session.replayState?.account.closedTrades ?? []
      for (const trade of closed) {
        rows.push({
          key: `${session.id}:${trade.tradeNum}`,
          sessionId: session.id,
          sessionName: session.name,
          direction: trade.direction,
          entryPrice: trade.entryPrice,
          exitPrice: trade.exitPrice,
          pnl: trade.pnl,
          entryTime: trade.entryTime,
          entryRealTime: trade.entryRealTime ?? trade.entryTime * 1000,
          exitTime: trade.exitTime,
          initialStopLoss: trade.initialStopLoss ?? null,
          asset: primarySessionSymbol(session.assets) || session.assets || '-',
          tags: trade.journal?.tags ?? [],
        })
      }
    }
    return rows
  }

  function sxAnalyticsStartingBalance(sessionIds = new Set(sxCollectTradeRows().map((r) => r.sessionId))): number {
    let total = 0
    let counted = 0
    for (const session of listSessions()) {
      if (!sessionIds.has(session.id)) continue
      const bal = parseSessionBalanceNumber(session.balance)
      if (bal != null) {
        total += bal
        counted += 1
      }
    }
    return counted > 0 ? total : 100000
  }

  function sxCollectAnalyticsTrades(): SxaTrade[] {
    return sxCollectTradeRows().map((r) => {
      const risk = r.initialStopLoss != null ? Math.abs(r.entryPrice - r.initialStopLoss) : 0
      const reward = r.direction === 'long' ? r.exitPrice - r.entryPrice : r.entryPrice - r.exitPrice
      const returnR = risk > 0 ? reward / risk : null
      const durationMin = Math.max(0, (r.exitTime - r.entryTime) / 60)
      return {
        id: r.key,
        entryTimeMs: r.entryTime * 1000,
        exitTimeMs: r.exitTime * 1000,
        side: r.direction === 'long' ? 'Buy' : 'Sell',
        asset: r.asset,
        tag: r.tags[0] ?? null,
        pnl: r.pnl,
        returnR,
        durationMin,
        sessionId: r.sessionId,
        sessionName: r.sessionName,
        entryPrice: r.entryPrice,
        initialStopLoss: r.initialStopLoss,
      }
    })
  }

  function sxBuildJournalEntry(key: string): TradeJournalDialogEntry | null {
    const sep = key.lastIndexOf(':')
    if (sep < 0) return null
    const sessionId = key.slice(0, sep)
    const tradeNum = Number(key.slice(sep + 1))
    const session = getSession(sessionId)
    const trade = session?.replayState?.account.closedTrades.find((tr) => tr.tradeNum === tradeNum)
    if (!session || !trade) return null
    const asset = primarySessionSymbol(session.assets) || session.assets || '-'
    const keys = tradesPage?.keys() ?? []
    const rowIdx = keys.indexOf(key)
    const prevKey = rowIdx > 0 ? keys[rowIdx - 1]! : null
    const nextKey = rowIdx >= 0 ? (keys[rowIdx + 1] ?? null) : null
    return {
      trade,
      asset,
      onSave: (num, journal) => {
        const liveSession = getSession(sessionId)
        if (!liveSession?.replayState) return
        const closedTrades = liveSession.replayState.account.closedTrades.map((tr) =>
          tr.tradeNum === num ? { ...tr, journal } : tr,
        )
        updateSessionReplay(sessionId, {
          ...liveSession.replayState,
          account: { ...liveSession.replayState.account, closedTrades },
        })
        tradesPage?.sync()
        homeBoard?.sync()
      },
      getPrev: prevKey ? () => sxBuildJournalEntry(prevKey) : undefined,
      getNext: nextKey ? () => sxBuildJournalEntry(nextKey) : undefined,
      listAllTrades: (): TradeJournalListRow[] =>
        sxCollectTradeRows().map((r) => ({
          key: r.key,
          asset: r.asset,
          direction: r.direction === 'short' ? 'short' : 'long',
          status: r.pnl,
          timestampMs: r.entryRealTime,
        })),
      onSelectTradeFromList: (key) => sxOpenTradeJournalDialog(key),
      readOnly: true,
    }
  }

  function sxOpenTradeJournalDialog(key: string) {
    const entry = sxBuildJournalEntry(key)
    if (entry) openTradeJournalDialog(entry)
  }

  function showMarkets() {
    disposeChart?.()
    disposeChart = null
    disposeStrategy?.()
    disposeStrategy = null
    viewStrategyPanel?.replaceChildren()
    disposeStocks?.()
    closeDrawer()
    if (appRoot) setAiChatOpen(appRoot, false)
    viewChart?.replaceChildren()
    hideOverlayViews()
    if (viewDash) viewDash.hidden = true
    if (viewStocks) viewStocks.classList.remove('hidden')
    disposeStocks = mountStockApp(viewStocks, {
      onBack: () => {
        disposeStocks?.()
        disposeStocks = null
        viewStocks.replaceChildren()
        showDashboard()
      },
      onOpenInChart: (symbol) => {
        const sym = symbol.trim().toUpperCase()
        if (!sym) return
        let session =
          listSessions().find((s) => primarySessionSymbol(s.assets) === sym) ?? null
        if (!session) {
          if (!hasSessionSlot()) {
            void ensureSessionSlot()
            return
          }
          session = createSession({
            name: `${sym} Session`,
            balance: '100000',
            assets: sym,
            layout: null,
            sessionType: 'backtest',
          })
        }
        disposeStocks?.()
        disposeStocks = null
        viewStocks.replaceChildren()
        openChartWithStoredSession(session)
      },
    })
  }

  root.querySelectorAll<HTMLButtonElement>('[data-nav="markets"]').forEach((btn) => {
    btn.addEventListener('click', () => showMarkets())
  })

  root.querySelectorAll<HTMLButtonElement>('[data-nav="logout"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      void clearAllAuthSessions().then(() => {
        window.location.assign(resolveAppPath('login'))
      })
    })
  })

  function setAccountMenuOpen(open: boolean) {
    root.querySelectorAll('[data-sx-account-menu]').forEach((wrap) => {
      const toggle = wrap.querySelector<HTMLButtonElement>('[data-sx-account-toggle]')
      const panel = wrap.querySelector<HTMLElement>('.sx-dash-account__menu')
      if (!toggle || !panel) return
      panel.hidden = !open
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false')
      toggle.classList.toggle('sx-dash-account-btn--open', open)
    })
  }

  root.querySelectorAll('[data-sx-account-toggle]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      const wrap = btn.closest('[data-sx-account-menu]')
      const panel = wrap?.querySelector<HTMLElement>('.sx-dash-account__menu')
      const next = !!panel?.hidden
      setAccountMenuOpen(next)
    })
  })

  document.addEventListener('click', (e) => {
    const t = e.target
    if (!(t instanceof Node)) return
    if (root.querySelector('[data-sx-account-menu]')?.contains(t)) return
    setAccountMenuOpen(false)
  })

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setAccountMenuOpen(false)
  })

  function applyAccountTierUi() {
    const tier = readAccountTier()
    const label = translate(
      tier === 'pro' ? 'plan.user.premium' : tier === 'intermediate' ? 'plan.user.ultra' : 'plan.user.free',
    )
    const planTag = translate(
      tier === 'pro' ? 'plan.tag.premium' : tier === 'intermediate' ? 'plan.tag.ultra' : 'plan.tag.basic',
    )
    const planNote = translate(
      tier === 'pro' ? 'plan.note.premium' : tier === 'intermediate' ? 'plan.note.ultra' : 'plan.note.free',
    )
    const badge = root.querySelector('#sx-dash-plan-badge')
    if (badge) badge.textContent = label
    root.querySelectorAll<HTMLElement>('[data-sx-account-plan]').forEach((el) => {
      el.textContent = planTag
      el.classList.remove(
        'sx-dash-account-btn__plan--free',
        'sx-dash-account-btn__plan--pro',
        'sx-dash-account-btn__plan--pro-max',
      )
      el.classList.add(
        tier === 'pro'
          ? 'sx-dash-account-btn__plan--pro-max'
          : tier === 'intermediate'
            ? 'sx-dash-account-btn__plan--pro'
            : 'sx-dash-account-btn__plan--free',
      )
    })
    root.querySelectorAll<HTMLElement>('[data-sx-account-plan-note]').forEach((el) => {
      el.textContent = planNote
      el.classList.toggle('sx-dash-account-static__note--pro', tier !== 'free')
    })
    root.querySelectorAll('.sx-dash-pro-upgrade-btn').forEach((el) => {
      el.classList.toggle('hidden', tier === 'pro')
    })
  }
  applyAccountTierUi()
  syncSidebarProfile()

  function readDashLocale(): string {
    try {
      const v = localStorage.getItem(LS_LOCALE)
      if (v && /^[a-z]{2}$/i.test(v)) {
        const c = v.toLowerCase()
        if (isDashLocaleCode(c)) return c
      }
    } catch {
      /* noop */
    }
    return 'en'
  }

  /**
   * Applies the language everywhere: `setLocale` persists it and re-translates
   * the static markup, and the `onLocaleChange` hook below re-renders the parts
   * of the dashboard that are built imperatively.
   */
  function writeDashLocale(code: string) {
    setLocale(code)
  }

  function closeAllHelpMenus() {
    root.querySelectorAll('[data-sx-help]').forEach((wrap) => {
      wrap.classList.remove('sx-dash-help--open')
      wrap.querySelector('.sx-dash-help__menu')?.setAttribute('hidden', '')
      wrap.querySelector('[data-sx-help-trigger]')?.setAttribute('aria-expanded', 'false')
    })
  }

  function closeAllLocaleDropdowns() {
    root.querySelectorAll('[data-sx-locale-dropdown]').forEach((wrap) => {
      wrap.classList.remove('sx-dash-locale-dd--open')
      const panel = wrap.querySelector('.sx-dash-locale-panel')
      const trigger = wrap.querySelector<HTMLButtonElement>('.sx-dash-locale-trigger')
      panel?.classList.add('hidden')
      trigger?.setAttribute('aria-expanded', 'false')
    })
  }

  function syncDashLocaleUi(code: string) {
    root.querySelectorAll('.sx-dash-locale-trigger__code').forEach((el) => {
      el.textContent = code.toUpperCase()
    })
    root.querySelectorAll<HTMLButtonElement>('[data-locale-option]').forEach((btn) => {
      const sel = btn.getAttribute('data-locale-option') === code
      btn.classList.toggle('sx-dash-locale-option--selected', sel)
      btn.setAttribute('aria-selected', sel ? 'true' : 'false')
    })
  }

  root.querySelectorAll<HTMLElement>('.sx-dash-locale-panel').forEach((panel) => {
    panel.innerHTML = buildDashLocalePanelHtml()
  })

  function closeAllPerfDropdowns() {
    root.querySelectorAll('[data-sx-perf-dd]').forEach((wrap) => {
      wrap.classList.remove('sx-dash-perf-dd--open')
      const panel = wrap.querySelector('.sx-dash-perf-panel')
      const trigger = wrap.querySelector<HTMLButtonElement>('.sx-dash-perf-trigger')
      panel?.classList.add('hidden')
      trigger?.setAttribute('aria-expanded', 'false')
    })
  }

  sessionModal = createSessionModal({
    onSessionCreate(payload) {
      openChartWithPayload(payload)
    },
    onSessionUpdate(id, payload) {
      updateSession(id, {
        ...payload,
        lastStrategyId: payload.strategyId || undefined,
      })
      syncRecentSessionsUi()
    },
    onCreateStrategy() {
      navigate({ view: 'strategy' })
    },
  })

  const activityTip = document.createElement('div')
  activityTip.className = 'sx-dash-pulse-tip'
  activityTip.setAttribute('role', 'status')
  activityTip.hidden = true
  activityTip.innerHTML = `<span class="sx-dash-pulse-tip__label"></span><span class="sx-dash-pulse-tip__row"><span class="sx-dash-pulse-tip__dot"></span><span class="sx-dash-pulse-tip__value"></span></span>`
  document.body.appendChild(activityTip)
  const activityTipLabel = activityTip.querySelector<HTMLElement>('.sx-dash-pulse-tip__label')!
  const activityTipValue = activityTip.querySelector<HTMLElement>('.sx-dash-pulse-tip__value')!

  const positionActivityTip = (hit: SVGRectElement) => {
    const rect = hit.getBoundingClientRect()
    const tipRect = activityTip.getBoundingClientRect()
    let left = rect.left + rect.width / 2 - tipRect.width / 2
    left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, left))
    const top = rect.top - tipRect.height - 10
    activityTip.style.left = `${left}px`
    activityTip.style.top = `${Math.max(8, top)}px`
  }

  root.addEventListener('mouseover', (e) => {
    const t = e.target as Element | null
    const hit = t?.closest<SVGRectElement>('.sx-dash-pulse-hit')
    if (!hit || !root.contains(hit)) return
    activityTipLabel.textContent = hit.getAttribute('data-tip-label') || ''
    activityTipValue.textContent = hit.getAttribute('data-tip-value') || ''
    activityTip.hidden = false
    positionActivityTip(hit)
  })
  root.addEventListener('mousemove', (e) => {
    if (activityTip.hidden) return
    const t = e.target as Element | null
    const hit = t?.closest<SVGRectElement>('.sx-dash-pulse-hit')
    if (!hit) return
    positionActivityTip(hit)
  })
  root.addEventListener('mouseout', (e) => {
    const t = e.target as Element | null
    const hit = t?.closest<SVGRectElement>('.sx-dash-pulse-hit')
    if (!hit) return
    const related = (e as MouseEvent).relatedTarget as Element | null
    if (related && related.closest('.sx-dash-pulse-hit') === hit) return
    activityTip.hidden = true
  })

  const kpiInfoTip = document.createElement('div')
  kpiInfoTip.className = 'sx-dash-kpi-tip'
  kpiInfoTip.setAttribute('role', 'tooltip')
  document.body.appendChild(kpiInfoTip)

  const positionKpiInfoTip = (btn: HTMLElement) => {
    const rect = btn.getBoundingClientRect()
    const tipRect = kpiInfoTip.getBoundingClientRect()
    const iconCenter = rect.left + rect.width / 2
    let left = iconCenter - tipRect.width / 2
    left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, left))
    let top = rect.bottom + 10
    const flip = top + tipRect.height > window.innerHeight - 8
    kpiInfoTip.classList.toggle('sx-dash-kpi-tip--above', flip)
    if (flip) top = rect.top - tipRect.height - 10
    kpiInfoTip.style.left = `${left}px`
    kpiInfoTip.style.top = `${Math.max(8, top)}px`
    const arrowLeft = Math.max(12, Math.min(tipRect.width - 12, iconCenter - left))
    kpiInfoTip.style.setProperty('--sx-kpi-tip-arrow-left', `${arrowLeft}px`)
  }

  const showKpiInfoTip = (btn: HTMLElement) => {
    const text = btn.getAttribute('data-tip')
    if (!text) return
    kpiInfoTip.textContent = text
    kpiInfoTip.classList.toggle('sx-dash-kpi-tip--grey', btn.getAttribute('data-tip-variant') === 'grey')
    kpiInfoTip.classList.add('sx-dash-kpi-tip--visible')
    positionKpiInfoTip(btn)
  }
  const hideKpiInfoTip = () => {
    kpiInfoTip.classList.remove('sx-dash-kpi-tip--visible')
  }

  root.addEventListener('mouseover', (e) => {
    const t = e.target as Element | null
    const btn = t?.closest<HTMLElement>('.sx-dash-pulse__kpi-info')
    if (btn && root.contains(btn)) showKpiInfoTip(btn)
  })
  root.addEventListener('mousemove', (e) => {
    if (!kpiInfoTip.classList.contains('sx-dash-kpi-tip--visible')) return
    const t = e.target as Element | null
    const btn = t?.closest<HTMLElement>('.sx-dash-pulse__kpi-info')
    if (btn) positionKpiInfoTip(btn)
  })
  root.addEventListener('mouseout', (e) => {
    const t = e.target as Element | null
    const btn = t?.closest<HTMLElement>('.sx-dash-pulse__kpi-info')
    if (!btn) return
    const related = (e as MouseEvent).relatedTarget as Element | null
    if (related && related.closest('.sx-dash-pulse__kpi-info') === btn) return
    hideKpiInfoTip()
  })
  root.addEventListener('focusin', (e) => {
    const t = e.target as Element | null
    const btn = t?.closest<HTMLElement>('.sx-dash-pulse__kpi-info')
    if (btn) showKpiInfoTip(btn)
  })
  root.addEventListener('focusout', (e) => {
    const t = e.target as Element | null
    const btn = t?.closest<HTMLElement>('.sx-dash-pulse__kpi-info')
    if (btn) hideKpiInfoTip()
  })

  // Resting on a session row starts its chart download, so most of it is done by the click.
  // The dwell skips rows the pointer only passes over.
  const SESSION_PREFETCH_DWELL_MS = 120
  const SESSION_PREFETCH_REPEAT_MS = 30_000
  const sessionPrefetchedAt = new Map<string, number>()
  let sessionPrefetchTimer: ReturnType<typeof setTimeout> | null = null
  let sessionPrefetchId: string | null = null

  const scheduleSessionPrefetch = (target: Element | null) => {
    const id = sessionIdFromElement(target)
    if (id === sessionPrefetchId) return
    if (sessionPrefetchTimer) clearTimeout(sessionPrefetchTimer)
    sessionPrefetchTimer = null
    sessionPrefetchId = id
    if (!id) return
    sessionPrefetchTimer = setTimeout(() => {
      sessionPrefetchTimer = null
      const last = sessionPrefetchedAt.get(id)
      if (last != null && Date.now() - last < SESSION_PREFETCH_REPEAT_MS) return
      const session = getSession(id)
      if (!session) return
      sessionPrefetchedAt.set(id, Date.now())
      if (useTradingViewChart()) void preloadTradingViewScript().catch(() => {})
      prefetchSessionBars(
        primarySessionSymbol(session.assets),
        session.startDate,
        session.endDate,
        session.replayState?.replayCursorEndSec,
      )
    }, SESSION_PREFETCH_DWELL_MS)
  }

  root.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return
    scheduleSessionPrefetch(e.target as Element | null)
  })
  root.addEventListener('focusin', (e) => scheduleSessionPrefetch(e.target as Element | null))

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement | null
    if (!t) return

    const helpItem = t.closest<HTMLButtonElement>('[data-nav="feedback"], [data-nav="bug"]')
    if (helpItem && root.contains(helpItem)) {
      closeAllHelpMenus()
      if (helpItem.matches('[data-nav="feedback"]')) {
        void import('../feedback/feedbackModal').then((m) => m.openFeedbackModal())
      } else {
        void import('../feedback/bugReportModal').then((m) => m.openBugReportModal())
      }
      return
    }
    const helpTrigger = t.closest<HTMLButtonElement>('[data-sx-help-trigger]')
    if (helpTrigger && root.contains(helpTrigger)) {
      const wrap = helpTrigger.closest('[data-sx-help]')
      if (!wrap) return
      const willOpen = !wrap.classList.contains('sx-dash-help--open')
      closeAllLocaleDropdowns()
      closeAllPerfDropdowns()
      closeAllHelpMenus()
      if (willOpen) {
        wrap.classList.add('sx-dash-help--open')
        wrap.querySelector('.sx-dash-help__menu')?.removeAttribute('hidden')
        helpTrigger.setAttribute('aria-expanded', 'true')
      }
      return
    }
    if (!t.closest('[data-sx-help]')) closeAllHelpMenus()

    const newSessionBtn = t.closest<HTMLButtonElement>('[data-action="backtest"]')
    if (newSessionBtn && root.contains(newSessionBtn) && !newSessionBtn.disabled) {
      void ensureSessionSlot().then((ok) => {
        if (ok) sessionModal.open({ sessionType: 'backtest' })
      })
      return
    }

    const openStrategyBtn = t.closest<HTMLButtonElement>('[data-action="open-strategy"]')
    if (openStrategyBtn && root.contains(openStrategyBtn)) {
      navigate({ view: 'strategy' })
      return
    }

    const resumeBtn = t.closest<HTMLButtonElement>('[data-action="resume-session"]')
    if (resumeBtn && root.contains(resumeBtn)) {
      const id = sessionIdFromElement(resumeBtn)
      const s = id ? getSession(id) : null
      if (s) openChartWithStoredSession(s)
      return
    }
    const sessionAction = t.closest<HTMLButtonElement>('[data-action^="session-"]')
    if (sessionAction && root.contains(sessionAction)) {
      const act = sessionAction.getAttribute('data-action')
      const id = sessionIdFromElement(sessionAction)
      if (!id) return
      const session = getSession(id)
      if (!session) {
        syncRecentSessionsUi()
        return
      }
      if (act === 'session-edit') {
        sessionModal.open({ editSessionId: id, draft: sessionToPayload(session) })
      } else if (act === 'session-duplicate') {
        void ensureSessionSlot().then((ok) => {
          if (!ok) return
          duplicateSession(id)
          syncRecentSessionsUi()
        })
      }
      return
    }
    const optBtn = t.closest<HTMLButtonElement>('[data-locale-option]')
    if (optBtn && root.contains(optBtn)) {
      const code = optBtn.getAttribute('data-locale-option')
      if (code && isDashLocaleCode(code)) {
        writeDashLocale(code)
        syncDashLocaleUi(code)
        // Keep the trader on the same page; only the locale segment changes.
        const tag = dashCodeToLocaleTag(code)
        const view = appViewFromPath(window.location.pathname, window.location.search)
        const newPath = view
          ? resolveViewPath(view, tag)
          : resolveAppPath(appPageFromPath(window.location.pathname) ?? 'dashboard', tag)
        if (newPath !== `${window.location.pathname}${window.location.search}`) {
          history.pushState({ sx: 'locale', locale: code }, '', newPath)
        }
        closeAllLocaleDropdowns()
        closeAllPerfDropdowns()
      }
      return
    }
    const trigger = t.closest<HTMLButtonElement>('.sx-dash-locale-trigger')
    if (trigger && root.contains(trigger)) {
      const wrap = trigger.closest('[data-sx-locale-dropdown]')
      if (!wrap) return
      const willOpen = !wrap.classList.contains('sx-dash-locale-dd--open')
      closeAllPerfDropdowns()
      closeAllLocaleDropdowns()
      if (willOpen) {
        wrap.classList.add('sx-dash-locale-dd--open')
        const panel = wrap.querySelector('.sx-dash-locale-panel')
        panel?.classList.remove('hidden')
        trigger.setAttribute('aria-expanded', 'true')
      }
      return
    }
    if (t.closest('[data-sx-locale-dropdown]')) return
    if (t.closest('[data-sx-perf-dd]')) return
    closeAllLocaleDropdowns()
    closeAllPerfDropdowns()
  })

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    if (
      !root.querySelector('.sx-dash-locale-dd--open') &&
      !root.querySelector('.sx-dash-help--open') &&
      !root.querySelector('[data-sx-perf-dd].sx-dash-perf-dd--open')
    ) {
      return
    }
    closeAllHelpMenus()
    closeAllLocaleDropdowns()
    closeAllPerfDropdowns()
  })

  const fromUrl = applyLocaleFromPath(window.location.pathname)
  const initialLocale = fromUrl ?? readDashLocale()
  writeDashLocale(initialLocale)
  syncDashLocaleUi(initialLocale)

  // `setLocale` has already re-translated everything carrying a `data-i18n`
  // attribute; what is left is the text this file writes from script.
  const sxaHost = root.querySelector<HTMLElement>('[data-sxa-host]')
  const sxAnalyticsPage = sxaHost
    ? initAnalyticsPage(sxaHost, {
        getTrades: () => sxCollectAnalyticsTrades(),
        getStartingBalance: () => sxAnalyticsStartingBalance(),
        onTabChange: (analyticsTab) => navigate({ view: 'testing', tab: 'analytics', analyticsTab }),
      })
    : null

  const analyticsHost = root.querySelector<HTMLElement>('[data-sx-analytics-page]')
  const newAnalyticsPage = analyticsHost
    ? mountAnalyticsPage(analyticsHost, {
        getSessions: listSessions,
        getBalance: (ids) => sxAnalyticsStartingBalance(ids),
        onTabChange: (analyticsTab) => navigate({ view: 'testing', tab: 'analytics', analyticsTab }),
        openOldView: () => analytics.useOld(true),
      })
    : null

  /** The Analytics page, or the one before it for traders who still want that one. */
  const analytics = {
    old: localStorage.getItem(OLD_ANALYTICS_KEY) === '1',
    invalidate() {
      newAnalyticsPage?.invalidate()
      sxAnalyticsPage?.invalidate()
    },
    draw() {
      if (analytics.old) sxAnalyticsPage?.renderStale()
      else newAnalyticsPage?.sync()
    },
    redraw() {
      analytics.invalidate()
      if (activeTestingTab === 'analytics') analytics.draw()
    },
    showTab(tab: AnalyticsTabSegment) {
      newAnalyticsPage?.showTab(tab)
      sxAnalyticsPage?.showTab(tab)
    },
    showSession(id: string) {
      newAnalyticsPage?.showSession(id)
      sxAnalyticsPage?.showSession(id)
    },
    show() {
      if (analyticsHost) analyticsHost.hidden = analytics.old
      const before = root.querySelector<HTMLElement>('[data-sx-analytics-old]')
      if (before) before.hidden = !analytics.old
    },
    useOld(old: boolean) {
      analytics.old = old
      if (old) localStorage.setItem(OLD_ANALYTICS_KEY, '1')
      else localStorage.removeItem(OLD_ANALYTICS_KEY)
      analytics.show()
      analytics.redraw()
      const next = old ? '[data-sx-analytics-new]' : '[data-an="old"]'
      root.querySelector<HTMLElement>(next)?.focus({ preventScroll: true })
    },
  }
  analytics.show()
  root.querySelector('[data-sx-analytics-new]')?.addEventListener('click', () => analytics.useOld(false))

  onLocaleChange((code) => {
    document.title = `Tradeneu — ${translate('nav.dashboard')}`
    syncDashLocaleUi(code)
    syncRecentSessionsUi()
    // Chart.js labels and KPI tooltips are built from JS strings, not
    // data-i18n markup, so the deep-dive analytics tab needs a manual re-render.
    analytics.redraw()
    // Sidebar plan tag / note and the guest display name.
    applyAccountTierUi()
    syncSidebarProfile()
  })

  syncRecentSessionsUi()

  root.querySelectorAll<HTMLButtonElement>('[data-testing-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-testing-tab')
      if (!tab || !(TESTING_TABS as readonly string[]).includes(tab)) return
      closeDrawer()
      navigate({ view: 'testing', tab: tab as TestingTab })
    })
  })

  function onPopState() {
    const code = applyLocaleFromPath(window.location.pathname)
    if (code) syncDashLocaleUi(code)
    const view = appViewFromPath(window.location.pathname, window.location.search)
    if (view) applyView(view)
  }

  window.addEventListener('popstate', onPopState)

  // The initial view comes from the URL; a path the parser does not recognize
  // falls back to the last tab the trader used.
  showDashboardView()
  navigate(
    appViewFromPath(window.location.pathname, window.location.search) ?? {
      view: 'testing',
      tab: readTestingTab(),
    },
    { replace: true },
  )

  root.querySelectorAll('[data-action="dashboard"]').forEach((el) => {
    el.addEventListener('click', () => {
      navigate({ view: 'testing', tab: 'dashboard' })
    })
  })

  root.querySelectorAll('[data-action="prop"]').forEach((el) => {
    el.addEventListener('click', () => {
      const tier = readAccountTier()
      if (tier === 'free') {
        openUpgradePlansModal()
        return
      }
      void ensureSessionSlot().then((ok) => {
        if (ok) sessionModal.open({ sessionType: 'prop' })
      })
    })
  })

  root.querySelectorAll('[data-action="strategy"]').forEach((el) => {
    el.addEventListener('click', () => {
      navigate({ view: 'strategy' })
    })
  })

  root.querySelectorAll('[data-action="settings"]').forEach((el) => {
    el.addEventListener('click', () => {
      setAccountMenuOpen(false)
      navigate({ view: 'settings', tab: 'account' })
    })
  })

  root.querySelectorAll('[data-action="billing"]').forEach((el) => {
    el.addEventListener('click', () => {
      navigate({ view: 'billing' })
    })
  })

  root.querySelectorAll('[data-action="pro-upgrade"]').forEach((el) => {
    el.addEventListener('click', () => {
      // Land on Profile Settings → Subscription rather than popping the plans
      // modal straight over whatever page the trader was on — that tab already
      // shows the current plan, entitlements, and its own upgrade CTA.
      navigate({ view: 'settings', tab: 'subscription' })
    })
  })
}
