import {
  fallbackBarCoverage,
  resolveBarCoverageForSymbols,
  type BarCoverageBounds,
} from './data/symbolBarCoverage'
import { icons } from './icons'
import {
  ASSET_CATALOG,
  ASSET_PILLS,
  RECENT_SYMBOLS,
  assetPlanLabel,
  assetProviderLabel,
  findAsset,
  type AssetCategory,
  type CatalogAsset,
} from './assetCatalog'
import type { SessionCreatedPayload } from './sessionTypes'
import { DEFAULT_PROP_RULES, normalizePropRules } from './prop/propRuleEngine'
import {
  closeSessionDatetimePicker,
  isSessionDatetimePickerOpen,
  openSessionDatetimePicker,
} from './sessionDatetimePicker'
import { fetchMarketDataHealth } from './data/marketDataHealth'
import {
  buildCoverageFallbackHint,
  buildSessionModalHealthMessage,
} from './data/sessionModalHealth'
import { readDefaultSessionBalance } from './home/dashboardUserPrefs'
import { formatChartLayoutMeta, getChartLayout, listChartLayouts } from './chart/chartLayoutStore'
import { listAllStrategies, strategySelectLabel } from './strategy/strategyCatalog'

export type { SessionCreatedPayload } from './sessionTypes'

function nowDatetimeLocal(): string {
  const d = new Date()
  d.setSeconds(0, 0)
  return formatDatetimeLocal(d)
}

function formatHintDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function formatDatetimeLocalDisplay(iso: string): string {
  const t = iso.trim()
  if (!t) return ''
  const d = new Date(t)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function parseIsoLocal(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y!, m! - 1, d!)
  return Number.isNaN(dt.getTime()) ? null : dt
}

function toIsoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function formatDatetimeLocal(d: Date): string {
  const y = d.getFullYear()
  const mo = String(d.getMonth() + 1).padStart(2, '0')
  const da = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${mo}-${da}T${hh}:${mm}`
}

function clampDateTimeLocal(value: string, minStr: string, maxStr: string): string {
  const v = new Date(value)
  const lo = new Date(minStr)
  const hi = new Date(maxStr)
  if (Number.isNaN(v.getTime()) || Number.isNaN(lo.getTime()) || Number.isNaN(hi.getTime())) return value
  const t = Math.min(Math.max(v.getTime(), lo.getTime()), hi.getTime())
  return formatDatetimeLocal(new Date(t))
}

function clampIsoToRange(iso: string, minIso: string, maxIso: string): string {
  const a = parseIsoLocal(iso)
  const lo = parseIsoLocal(minIso)
  const hi = parseIsoLocal(maxIso)
  if (!a || !lo || !hi) return iso
  if (a < lo) return minIso
  if (a > hi) return maxIso
  return toIsoLocal(a)
}

function endFromStartPlusDays(startLocal: string, days: number, maxLocal: string): string {
  const s = new Date(startLocal)
  if (Number.isNaN(s.getTime())) return maxLocal
  const e = new Date(s)
  e.setDate(e.getDate() + days)
  const maxT = new Date(maxLocal).getTime()
  if (Number.isNaN(maxT)) return maxLocal
  if (e.getTime() > maxT) return maxLocal
  return formatDatetimeLocal(e)
}

function endFromStartPlusOneMonth(startLocal: string, maxLocal: string): string {
  const s = new Date(startLocal)
  if (Number.isNaN(s.getTime())) return maxLocal
  const e = new Date(s)
  e.setMonth(e.getMonth() + 1)
  const maxT = new Date(maxLocal).getTime()
  if (Number.isNaN(maxT)) return maxLocal
  if (e.getTime() > maxT) return maxLocal
  return formatDatetimeLocal(e)
}

function categoryDotClass(cat: AssetCategory): string {
  const map: Record<AssetCategory, string> = {
    forex: 'sx-assetdd__tag-dot--forex',
    futures: 'sx-assetdd__tag-dot--futures',
    stocks: 'sx-assetdd__tag-dot--stocks',
    crypto: 'sx-assetdd__tag-dot--crypto',
    indices: 'sx-assetdd__tag-dot--indices',
    metals: 'sx-assetdd__tag-dot--metals',
    energies: 'sx-assetdd__tag-dot--energies',
    agriculture: 'sx-assetdd__tag-dot--agriculture',
  }
  return map[cat] ?? 'sx-assetdd__tag-dot--def'
}

function el(html: string) {
  const t = document.createElement('template')
  t.innerHTML = html.trim()
  return t.content.firstElementChild as HTMLElement
}

export type SessionModalOpenOpts = {
  sessionType?: 'backtest' | 'prop'
  /** When set, submit updates an existing session instead of creating one. */
  editSessionId?: string
  /** Pre-fill fields when resuming a saved draft (e.g. from dashboard). */
  draft?: Partial<
    Pick<
      SessionCreatedPayload,
      'name' | 'balance' | 'assets' | 'layout' | 'strategyId' | 'sessionType' | 'startDate' | 'endDate' | 'propRules'
    >
  >
  /**
   * Opens the asset picker straight onto this category instead of the default
   * "All" — used by the dashboard's "Or browse" shortcuts.
   */
  assetCategory?: AssetCategory
}

const CATEGORY_HEADINGS: Record<AssetCategory, string> = {
  forex: 'Forex',
  futures: 'Futures',
  stocks: 'Stocks',
  crypto: 'Crypto',
  indices: 'Indices',
  metals: 'Metals',
  energies: 'Energies',
  agriculture: 'Agriculture',
}

const CATEGORY_ORDER: AssetCategory[] = [
  'forex',
  'futures',
  'indices',
  'metals',
  'energies',
  'agriculture',
  'crypto',
  'stocks',
]

const BALANCE_PRESETS = [10_000, 50_000, 100_000, 250_000] as const

function escapeSessionText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function createSessionModal(options?: {
  onSessionCreate?: (payload: SessionCreatedPayload) => void
  onSessionUpdate?: (id: string, payload: SessionCreatedPayload) => void
  /** Leave the dialog and open the strategy builder. */
  onCreateStrategy?: () => void
}) {
  let editingSessionId: string | null = null
  const wrap = el(`
    <div class="sx-modal" id="sx-session-modal" hidden>
      <div class="sx-modal__backdrop" data-close="backdrop"></div>
      <div
        class="sx-modal__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sx-modal-title"
        tabindex="-1"
      >
        <div class="sx-modal__head">
          <div class="sx-modal__titles">
            <h2 class="sx-modal__title" id="sx-modal-title">Create a quick session</h2>
            <p class="sx-modal__lead" id="sx-modal-lead">A paper account on real history. The bars ahead stay hidden until you step forward.</p>
          </div>
          <div class="sx-modal__head-right">
            <button type="button" class="sx-modal__close" aria-label="Close dialog">${icons.close}</button>
          </div>
        </div>

        <div class="sx-modal__seg" role="group" aria-label="Session type">
          <button type="button" class="sx-modal__seg-btn sx-modal__seg-btn--on" data-seg="backtest">
            <span class="sx-modal__seg-ico" aria-hidden="true">${icons.play}</span>
            <span class="sx-modal__seg-copy">
              <strong>Backtesting</strong>
              <small>Replay one window and journal the trades you take.</small>
            </span>
          </button>
          <button type="button" class="sx-modal__seg-btn" data-seg="prop">
            <span class="sx-modal__seg-ico" aria-hidden="true">${icons.bolt}</span>
            <span class="sx-modal__seg-copy">
              <strong>Target challenge <span class="sx-pro-mini" title="Premium plan"><span>Premium</span></span></strong>
              <small>Same replay, with a profit target and loss limits.</small>
            </span>
          </button>
        </div>

        <div class="sx-modal__health" id="sx-session-health-banner" hidden role="status"></div>
        <div class="sx-modal__health sx-modal__health--muted" id="sx-session-coverage-hint" hidden role="status"></div>

        <div class="sx-modal__scroll">
          <div class="sx-modal__body">
            <div class="sx-field">
              <label class="sx-label sx-label--required" for="sx-session-name">Name</label>
              <input
                type="text"
                id="sx-session-name"
                class="sx-input"
                autocomplete="off"
                placeholder="Name your session"
              />
              <p class="sx-field-error" id="sx-session-name-err" hidden>This field is required.</p>
            </div>

            <div class="sx-choice-card">
              <label class="sx-label sx-label--required" for="sx-session-balance">Account balance</label>
              <div class="sx-bal-presets" role="group" aria-label="Common balances">
                <button type="button" data-bal="10000">$10K</button>
                <button type="button" data-bal="50000">$50K</button>
                <button type="button" data-bal="100000">$100K</button>
                <button type="button" data-bal="250000">$250K</button>
                <button type="button" data-bal="custom">Custom</button>
              </div>
              <div class="sx-input-wrap sx-input-wrap--prefix">
                <span class="sx-input__prefix sx-input__prefix--money" aria-hidden="true">$</span>
                <input type="text" id="sx-session-balance" class="sx-input sx-input--with-prefix" inputmode="numeric" value="100000" />
              </div>
            </div>

            <div class="sx-choice-card">
              <label class="sx-label" id="sx-strategy-label">Strategy</label>
              <div class="sx-laypick" id="sx-stratpick">
                <button
                  type="button"
                  class="sx-laypick__trigger is-empty"
                  id="sx-strategy-trigger"
                  aria-haspopup="listbox"
                  aria-expanded="false"
                  aria-labelledby="sx-strategy-label"
                >
                  <span id="sx-strategy-current">Select a strategy or create new one</span>
                  <span class="sx-laypick__chev" aria-hidden="true">${icons.chevronDown}</span>
                </button>
                <div class="sx-laypick__panel sx-laypick__panel--below" id="sx-strategy-panel" hidden>
                  <input type="text" class="sx-laypick__search" id="sx-strategy-search" placeholder="Search strategies" autocomplete="off" aria-label="Search strategies" />
                  <div class="sx-laypick__list" id="sx-strategy-list" role="listbox" aria-labelledby="sx-strategy-label"></div>
                </div>
                <input type="hidden" id="sx-session-strategy" value="" />
              </div>
              <button type="button" class="sx-strategy-create" id="sx-create-strategy">+ Create new strategy</button>
            </div>

            <div class="sx-prop-rules" id="sx-prop-rules" hidden>
              <h3 class="sx-prop-rules__title">Challenge rules</h3>
              <p class="sx-prop-rules__hint">Limits are checked on each replay bar against your paper account equity.</p>
              <div class="sx-prop-rules__grid">
                <div class="sx-field sx-field--compact">
                  <label class="sx-label" for="sx-prop-profit">Profit target (%)</label>
                  <input type="number" id="sx-prop-profit" class="sx-input" min="1" max="100" step="0.5" value="10" />
                </div>
                <div class="sx-field sx-field--compact">
                  <label class="sx-label" for="sx-prop-drawdown">Max drawdown (%)</label>
                  <input type="number" id="sx-prop-drawdown" class="sx-input" min="0.5" max="50" step="0.5" value="5" />
                </div>
                <div class="sx-field sx-field--compact">
                  <label class="sx-label" for="sx-prop-daily">Max daily loss (%)</label>
                  <input type="number" id="sx-prop-daily" class="sx-input" min="0.5" max="20" step="0.5" value="2" />
                </div>
              </div>
            </div>

            <div class="sx-field sx-field--asset">
              <div class="sx-label-row">
                <label class="sx-label sx-label--required" id="sx-asset-label" for="sx-assetdd-trigger">Assets</label>
                <button type="button" class="sx-label-link" id="sx-request-asset">Request asset</button>
              </div>
              <div class="sx-assetdd" id="sx-assetdd">
                <input type="hidden" id="sx-session-assets" name="assets" value="" />
                <button
                  type="button"
                  class="sx-assetdd__trigger"
                  id="sx-assetdd-trigger"
                  aria-expanded="false"
                  aria-haspopup="listbox"
                  aria-labelledby="sx-asset-label"
                >
                  <span class="sx-assetdd__trigger-inner">
                    <span class="sx-assetdd__trigger-tags" id="sx-asset-tags" aria-live="polite"></span>
                    <span class="sx-assetdd__trigger-ph" id="sx-asset-ph">Type to search for assets</span>
                  </span>
                  <span class="sx-assetdd__chev" aria-hidden="true">${icons.chevronDown}</span>
                </button>
                <div class="sx-assetdd__panel" id="sx-assetdd-panel" hidden>
                  <div class="sx-assetdd__sheet">
                    <div class="sx-assetdd__sheet-sticky">
                      <input
                        type="text"
                        class="sx-assetdd__search"
                        placeholder="Search symbol, name, or provider"
                        autocomplete="off"
                        aria-label="Search assets"
                      />
                      <div class="sx-assetdd__pills" role="tablist" aria-label="Asset categories"></div>
                    </div>
                    <div class="sx-assetdd__list" role="listbox" aria-labelledby="sx-asset-label"></div>
                  </div>
                </div>
              </div>
              <p class="sx-field-error" id="sx-session-assets-err" hidden>Please select at least one asset.</p>
            </div>

            <div class="sx-field sx-field--dates">
              <div class="sx-date-2col">
                <label class="sx-label sx-label--required" for="sx-session-start-display">Initial Date</label>
                <div class="sx-date-end-label-row">
                  <label class="sx-label sx-label--required" for="sx-session-end-display">End Date</label>
                  <div class="sx-date-quick" role="group" aria-label="Set end date from start">
                    <button type="button" class="sx-date-quick__btn" data-date-quick="1d">+1D</button>
                    <button type="button" class="sx-date-quick__btn" data-date-quick="1w">+1W</button>
                    <button type="button" class="sx-date-quick__btn" data-date-quick="1m">+1M</button>
                  </div>
                </div>
                <span class="sx-date-2col__pad" aria-hidden="true"></span>

                <div class="sx-dt-field" id="sx-session-start-dt">
                  <div class="sx-dt-field__inner">
                    <input
                      type="text"
                      id="sx-session-start-display"
                      class="sx-input sx-dt-display"
                      readonly
                      autocomplete="off"
                      placeholder="Select date &amp; time"
                    />
                    <button type="button" class="sx-dt-cal" id="sx-session-start-cal" aria-label="Open calendar">${icons.calendar}</button>
                  </div>
                  <input type="hidden" id="sx-session-start-date" />
                </div>
                <div class="sx-dt-field" id="sx-session-end-dt">
                  <div class="sx-dt-field__inner">
                    <input
                      type="text"
                      id="sx-session-end-display"
                      class="sx-input sx-dt-display"
                      readonly
                      autocomplete="off"
                      placeholder="Select date &amp; time"
                    />
                    <button type="button" class="sx-dt-cal" id="sx-session-end-cal" aria-label="Open calendar">${icons.calendar}</button>
                  </div>
                  <input type="hidden" id="sx-session-end-date" />
                </div>
                <label class="sx-random-tab">
                  <input type="checkbox" id="sx-session-end-random" />
                  <span>Random</span>
                </label>

                <p class="sx-field-hint" id="sx-session-start-hint"></p>
                <p class="sx-field-hint" id="sx-session-end-hint"></p>
                <span class="sx-date-2col__pad" aria-hidden="true"></span>
              </div>
              <p class="sx-field-error" id="sx-session-dates-err" hidden></p>
              <div class="sx-auto-end-bar">
                <button
                  type="button"
                  class="sx-auto-end-switch"
                  id="sx-session-auto-end"
                  role="switch"
                  aria-checked="false"
                  aria-labelledby="sx-auto-end-label"
                >
                  <span class="sx-auto-end-switch__thumb" aria-hidden="true"></span>
                </button>
                <span class="sx-auto-end-text" id="sx-auto-end-label">
                  <span class="sx-auto-end-title">Auto-update end date</span>
                  <span
                    class="sx-label__info sx-auto-end-info"
                    title="When on, changing the start sets the end to today 23:59 (local, latest selectable)."
                  >${icons.info}</span>
                </span>
              </div>
            </div>

            <div class="sx-field sx-laypick" id="sx-laypick">
              <label class="sx-label" id="sx-layout-label">Chart layout</label>
              <button
                type="button"
                class="sx-laypick__trigger"
                id="sx-layout-trigger"
                aria-haspopup="listbox"
                aria-expanded="false"
                aria-labelledby="sx-layout-label"
              >
                <span id="sx-layout-current">No layouts yet</span>
                <span class="sx-laypick__chev" aria-hidden="true">${icons.chevronDown}</span>
              </button>
              <div class="sx-laypick__panel" id="sx-layout-panel" hidden>
                <input type="text" class="sx-laypick__search" id="sx-layout-search" placeholder="Search layouts" autocomplete="off" aria-label="Search layouts" />
                <div class="sx-laypick__list" id="sx-layout-list" role="listbox" aria-labelledby="sx-layout-label"></div>
              </div>
              <input type="hidden" id="sx-session-layout" value="" />
              <p class="sx-field-hint">Layouts you save from the chart while replaying.</p>
            </div>
          </div>
        </div>

        <div class="sx-modal__foot">
          <p class="sx-modal__summary" id="sx-session-summary"></p>
          <div class="sx-modal__foot-actions">
            <button type="button" class="sx-modal__cancel">Cancel</button>
            <button type="button" class="sx-modal__submit" disabled>Create session</button>
          </div>
        </div>
      </div>
    </div>
  `)

  document.body.appendChild(wrap)

  const backdrop = wrap.querySelector('[data-close="backdrop"]')!
  const panel = wrap.querySelector('.sx-modal__panel') as HTMLElement
  const btnClose = wrap.querySelector('.sx-modal__close')!
  const btnCancel = wrap.querySelector('.sx-modal__cancel')!
  const btnSubmit = wrap.querySelector('.sx-modal__submit') as HTMLButtonElement
  const segBtns = wrap.querySelectorAll<HTMLButtonElement>('.sx-modal__seg-btn')
  const nameInput = wrap.querySelector('#sx-session-name') as HTMLInputElement
  const balanceInput = wrap.querySelector('#sx-session-balance') as HTMLInputElement
  const propRulesWrap = wrap.querySelector('#sx-prop-rules') as HTMLElement
  const propProfitInput = wrap.querySelector('#sx-prop-profit') as HTMLInputElement
  const propDrawdownInput = wrap.querySelector('#sx-prop-drawdown') as HTMLInputElement
  const propDailyInput = wrap.querySelector('#sx-prop-daily') as HTMLInputElement
  const layoutSelect = wrap.querySelector('#sx-session-layout') as HTMLInputElement
  const layoutTrigger = wrap.querySelector('#sx-layout-trigger') as HTMLButtonElement
  const layoutPanel = wrap.querySelector('#sx-layout-panel') as HTMLElement
  const layoutList = wrap.querySelector('#sx-layout-list') as HTMLElement
  const layoutSearch = wrap.querySelector('#sx-layout-search') as HTMLInputElement
  const layoutCurrent = wrap.querySelector('#sx-layout-current') as HTMLElement
  const strategySelect = wrap.querySelector('#sx-session-strategy') as HTMLInputElement
  const strategyTrigger = wrap.querySelector('#sx-strategy-trigger') as HTMLButtonElement
  const strategyPanel = wrap.querySelector('#sx-strategy-panel') as HTMLElement
  const strategyList = wrap.querySelector('#sx-strategy-list') as HTMLElement
  const strategySearch = wrap.querySelector('#sx-strategy-search') as HTMLInputElement
  const strategyCurrent = wrap.querySelector('#sx-strategy-current') as HTMLElement
  const nameErr = wrap.querySelector('#sx-session-name-err')!
  const assetsErr = wrap.querySelector('#sx-session-assets-err')!

  const assetdd = wrap.querySelector('#sx-assetdd') as HTMLElement
  const assetHidden = wrap.querySelector('#sx-session-assets') as HTMLInputElement
  const assetTrigger = wrap.querySelector('#sx-assetdd-trigger') as HTMLButtonElement
  const assetPanel = wrap.querySelector('#sx-assetdd-panel') as HTMLElement
  const assetSheet = wrap.querySelector('.sx-assetdd__sheet') as HTMLElement
  const assetSearch = wrap.querySelector('.sx-assetdd__search') as HTMLInputElement
  const assetPills = wrap.querySelector('.sx-assetdd__pills') as HTMLElement
  const assetList = wrap.querySelector('.sx-assetdd__list') as HTMLElement
  const tagsContainer = wrap.querySelector('#sx-asset-tags') as HTMLElement
  const triggerPh = wrap.querySelector('#sx-asset-ph') as HTMLElement
  const startDateInput = wrap.querySelector('#sx-session-start-date') as HTMLInputElement
  const endDateInput = wrap.querySelector('#sx-session-end-date') as HTMLInputElement
  const startDtWrap = wrap.querySelector('#sx-session-start-dt') as HTMLElement
  const startDateDisplay = wrap.querySelector('#sx-session-start-display') as HTMLInputElement
  const startCalBtn = wrap.querySelector('#sx-session-start-cal') as HTMLButtonElement
  const endDtWrap = wrap.querySelector('#sx-session-end-dt') as HTMLElement
  const endDateDisplay = wrap.querySelector('#sx-session-end-display') as HTMLInputElement
  const endCalBtn = wrap.querySelector('#sx-session-end-cal') as HTMLButtonElement
  const datesErr = wrap.querySelector('#sx-session-dates-err') as HTMLElement
  const randomEndCb = wrap.querySelector('#sx-session-end-random') as HTMLInputElement
  const autoEndSwitch = wrap.querySelector('#sx-session-auto-end') as HTMLButtonElement
  const startHint = wrap.querySelector('#sx-session-start-hint') as HTMLElement
  const endHint = wrap.querySelector('#sx-session-end-hint') as HTMLElement
  const healthBanner = wrap.querySelector('#sx-session-health-banner') as HTMLElement
  const coverageHint = wrap.querySelector('#sx-session-coverage-hint') as HTMLElement
  const modalScroll = wrap.querySelector('.sx-modal__scroll') as HTMLElement | null

  const isProd = import.meta.env.PROD

  let marketHealthCache: Awaited<ReturnType<typeof fetchMarketDataHealth>> | null = null

  async function syncHealthBanner() {
    if (!healthBanner) return
    if (!marketHealthCache) marketHealthCache = await fetchMarketDataHealth()
    const msg = buildSessionModalHealthMessage(marketHealthCache, selectedSymbols, isProd)
    if (msg) {
      healthBanner.hidden = false
      healthBanner.textContent = msg
    } else {
      healthBanner.hidden = true
      healthBanner.textContent = ''
    }
  }

  function syncCoverageHint() {
    if (!coverageHint) return
    const hint = buildCoverageFallbackHint(barCoverage.minIso)
    if (hint && selectedSymbols.length > 0) {
      coverageHint.hidden = false
      coverageHint.textContent = hint
    } else {
      coverageHint.hidden = true
      coverageHint.textContent = ''
    }
  }

  let barCoverage: BarCoverageBounds = fallbackBarCoverage()
  let coverageRequestId = 0

  function applyDateBounds() {
    startHint.textContent = `Min: ${formatHintDate(barCoverage.minIso)}`
    endHint.textContent = `Max: ${formatHintDate(barCoverage.maxIso)}`
  }

  function clampDatesToCoverage() {
    const minDt = barCoverage.minDatetimeLocal
    const maxDt = barCoverage.maxDatetimeLocal
    if (startDateInput.value) {
      assignStartValue(clampDateTimeLocal(startDateInput.value, minDt, maxDt), false)
    }
    if (endDateInput.value) {
      assignEndValue(clampDateTimeLocal(endDateInput.value, minDt, maxDt), false)
    }
  }

  async function refreshBarCoverage() {
    const req = ++coverageRequestId
    const bounds = await resolveBarCoverageForSymbols(selectedSymbols)
    if (req !== coverageRequestId) return
    barCoverage = bounds
    applyDateBounds()
    clampDatesToCoverage()
    syncCoverageHint()
    syncSubmit()
  }

  function syncStartDisplayOnly() {
    const v = startDateInput.value
    startDateDisplay.value = v ? formatDatetimeLocalDisplay(v) : ''
  }

  function syncEndDisplayOnly() {
    const v = endDateInput.value
    endDateDisplay.value = v ? formatDatetimeLocalDisplay(v) : ''
  }

  function assignStartValue(v: string, fireInput = true) {
    startDateInput.value = v
    syncStartDisplayOnly()
    requestAnimationFrame(() => {
      syncStartDisplayOnly()
      startDateDisplay.scrollLeft = startDateDisplay.scrollWidth
    })
    if (fireInput) startDateInput.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function assignEndValue(v: string, fireInput = true) {
    endDateInput.value = v
    syncEndDisplayOnly()
    requestAnimationFrame(() => {
      syncEndDisplayOnly()
      endDateDisplay.scrollLeft = endDateDisplay.scrollWidth
    })
    if (fireInput) endDateInput.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function openStartDatetimePicker() {
    if (startDateInput.disabled || randomEndCb.checked) return
    applyDateBounds()
    openSessionDatetimePicker({
      anchor: startDtWrap,
      value: startDateInput.value,
      min: barCoverage.minDatetimeLocal,
      max: barCoverage.maxDatetimeLocal,
      onChange: (v) => assignStartValue(v),
    })
  }

  function openEndDatetimePicker() {
    if (endDateInput.disabled || randomEndCb.checked) return
    applyDateBounds()
    openSessionDatetimePicker({
      anchor: endDtWrap,
      value: endDateInput.value,
      min: barCoverage.minDatetimeLocal,
      max: barCoverage.maxDatetimeLocal,
      onChange: (v) => assignEndValue(v),
    })
  }

  let activePill: 'all' | AssetCategory = 'all'
  let assetPanelOpen = false
  let onDocDown: ((e: MouseEvent) => void) | null = null
  /** Selection order preserved; comma-joined in hidden field. */
  let selectedSymbols: string[] = []

  const onAssetSheetWheel = (e: WheelEvent) => {
    e.stopPropagation()
  }

  const onRepositionAssetPanel = () => {
    syncAssetPanelPosition()
  }

  /** Fixed to viewport; wide popover + tall sheet; opens upward if more room above (e.g. after modal scroll). */
  function syncAssetPanelPosition() {
    if (!assetPanelOpen) return
    const pr = panel.getBoundingClientRect()
    const r = assetTrigger.getBoundingClientRect()
    const vwPad = 14
    const maxPopoverW = Math.min(820, window.innerWidth - vwPad)
    const inset = 10
    const rawW = pr.width - inset * 2
    const minW = Math.min(620, maxPopoverW)
    const w = Math.min(Math.max(rawW, minW), maxPopoverW)
    let left = pr.left + (pr.width - w) / 2
    left = Math.max(vwPad / 2, Math.min(left, window.innerWidth - w - vwPad / 2))

    const gap = 8
    const bottomPad = 16
    const topPad = 10
    const spaceBelow = window.innerHeight - r.bottom - gap - bottomPad
    const spaceAbove = r.top - gap - topPad
    const cap = 680
    const maxBelow = Math.min(cap, Math.max(0, spaceBelow))
    const maxAbove = Math.min(cap, Math.max(0, spaceAbove))
    const openBelow = maxBelow >= 260 || maxBelow >= maxAbove
    let topPx: number
    let maxH: number
    if (openBelow) {
      topPx = r.bottom + gap
      maxH = Math.max(200, maxBelow)
    } else {
      maxH = Math.max(200, maxAbove)
      topPx = Math.max(topPad, r.top - gap - maxH)
    }

    assetPanel.style.position = 'fixed'
    assetPanel.style.left = `${left}px`
    assetPanel.style.top = `${topPx}px`
    assetPanel.style.width = `${w}px`
    assetPanel.style.maxHeight = 'none'
    assetPanel.style.right = 'auto'
    assetSheet.style.maxHeight = `${maxH}px`
  }

  function clearAssetPanelPosition() {
    assetPanel.style.removeProperty('position')
    assetPanel.style.removeProperty('left')
    assetPanel.style.removeProperty('top')
    assetPanel.style.removeProperty('width')
    assetPanel.style.removeProperty('max-height')
    assetPanel.style.removeProperty('right')
    assetSheet.style.removeProperty('max-height')
  }

  ASSET_PILLS.forEach((p, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'sx-assetdd__pill' + (i === 0 ? ' sx-assetdd__pill--on' : '')
    b.dataset.pill = p.id
    b.setAttribute('role', 'tab')
    b.textContent = p.label
    b.addEventListener('click', () => {
      activePill = p.id as 'all' | AssetCategory
      assetPills.querySelectorAll('.sx-assetdd__pill').forEach((el) => {
        el.classList.toggle('sx-assetdd__pill--on', (el as HTMLElement).dataset.pill === activePill)
      })
      renderAssetList()
    })
    assetPills.appendChild(b)
  })

  function sectionsToRender(): { heading: string; rows: CatalogAsset[] }[] {
    const q = assetSearch.value.trim().toLowerCase()
    const matchCat = (a: CatalogAsset) => activePill === 'all' || a.category === activePill
    const matchQ = (a: CatalogAsset) => {
      if (!q) return true
      const plan = assetPlanLabel(a)?.toLowerCase() ?? ''
      return (
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        assetProviderLabel(a).toLowerCase().includes(q) ||
        plan.includes(q) ||
        (a.note?.toLowerCase().includes(q) ?? false)
      )
    }
    const filtered = ASSET_CATALOG.filter((a) => matchCat(a) && matchQ(a))

    if (activePill === 'all' && !q) {
      const recent = RECENT_SYMBOLS.map((s) => findAsset(s)).filter((x): x is CatalogAsset => Boolean(x))
      const seen = new Set(recent.map((r) => r.symbol))
      const rest = ASSET_CATALOG.filter((a) => !seen.has(a.symbol))
      const buckets: Record<AssetCategory, CatalogAsset[]> = {
        stocks: [],
        futures: [],
        forex: [],
        crypto: [],
        indices: [],
        metals: [],
        energies: [],
        agriculture: [],
      }
      for (const a of rest) buckets[a.category].push(a)
      const out: { heading: string; rows: CatalogAsset[] }[] = []
      if (recent.length) out.push({ heading: 'Recently used', rows: recent })
      for (const c of CATEGORY_ORDER) {
        if (buckets[c].length) out.push({ heading: CATEGORY_HEADINGS[c], rows: buckets[c] })
      }
      return out
    }

    const heading =
      activePill === 'all'
        ? 'Results'
        : ASSET_PILLS.find((p) => p.id === activePill)?.label ?? 'Results'
    if (!filtered.length) return [{ heading: 'No matches', rows: [] }]
    return [{ heading, rows: filtered }]
  }

  function renderAssetSide(a: CatalogAsset): HTMLElement {
    const side = document.createElement('span')
    side.className = 'sx-assetdd__side'
    const top = document.createElement('span')
    top.className = 'sx-assetdd__side-top'
    const provider = document.createElement('span')
    provider.className = 'sx-assetdd__provider'
    provider.textContent = assetProviderLabel(a)
    top.appendChild(provider)
    const plan = assetPlanLabel(a)
    if (plan && a.plan) {
      const pill = document.createElement('span')
      pill.className = `sx-assetdd__plan sx-assetdd__plan--${a.plan}`
      pill.textContent = plan
      top.appendChild(pill)
    }
    side.appendChild(top)
    if (a.note) {
      const note = document.createElement('span')
      note.className = 'sx-assetdd__note'
      note.textContent = a.note
      side.appendChild(note)
    }
    return side
  }

  function renderAssetList() {
    assetList.replaceChildren()
    for (const { heading, rows } of sectionsToRender()) {
      const h = document.createElement('div')
      h.className = 'sx-assetdd__section'
      h.textContent = heading
      assetList.appendChild(h)
      for (const r of rows) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'sx-assetdd__row'
        if (selectedSymbols.includes(r.symbol)) btn.classList.add('sx-assetdd__row--picked')
        btn.setAttribute('role', 'option')
        btn.dataset.symbol = r.symbol
        const main = document.createElement('span')
        main.className = 'sx-assetdd__row-main'
        const sym = document.createElement('span')
        sym.className = 'sx-assetdd__sym'
        sym.textContent = r.symbol
        const nm = document.createElement('span')
        nm.className = 'sx-assetdd__name'
        nm.textContent = r.name
        main.appendChild(sym)
        main.appendChild(nm)
        btn.appendChild(main)
        btn.appendChild(renderAssetSide(r))
        btn.addEventListener('click', () => addAsset(r.symbol))
        assetList.appendChild(btn)
      }
    }
    if (assetPanelOpen) requestAnimationFrame(() => syncAssetPanelPosition())
  }

  function syncAssetTags() {
    tagsContainer.replaceChildren()
    for (const sym of selectedSymbols) {
      const a = findAsset(sym)
      const tag = document.createElement('span')
      tag.className = 'sx-assetdd__tag'
      const dot = document.createElement('span')
      dot.className = `sx-assetdd__tag-dot ${a ? categoryDotClass(a.category) : 'sx-assetdd__tag-dot--def'}`
      dot.setAttribute('aria-hidden', 'true')
      const lbl = document.createElement('span')
      lbl.className = 'sx-assetdd__tag-sym'
      lbl.textContent = sym
      const rm = document.createElement('button')
      rm.type = 'button'
      rm.className = 'sx-assetdd__tag-remove'
      rm.setAttribute('aria-label', `Remove ${sym}`)
      rm.innerHTML = icons.close
      rm.addEventListener('click', (ev) => {
        ev.stopPropagation()
        removeAsset(sym)
      })
      tag.append(dot, lbl, rm)
      tagsContainer.appendChild(tag)
    }
    assetHidden.value = selectedSymbols.join(',')
    const empty = selectedSymbols.length === 0
    triggerPh.hidden = !empty
    syncSubmit()
  }

  function addAsset(symbol: string) {
    const a = findAsset(symbol)
    if (!a) return
    const u = a.symbol.toUpperCase()
    if (selectedSymbols.includes(u)) return
    selectedSymbols.push(u)
    clearAssetsError()
    assetdd.classList.remove('sx-assetdd--error')
    syncAssetTags()
    renderAssetList()
    void refreshBarCoverage()
    void syncHealthBanner()
    closeAssetPanel()
  }

  function removeAsset(symbol: string) {
    const u = symbol.toUpperCase()
    selectedSymbols = selectedSymbols.filter((s) => s !== u)
    syncAssetTags()
    renderAssetList()
    void refreshBarCoverage()
    void syncHealthBanner()
  }

  function clearAssetSelection() {
    selectedSymbols = []
    syncAssetTags()
    renderAssetList()
    void refreshBarCoverage()
    void syncHealthBanner()
  }

  function openAssetPanel() {
    assetPanelOpen = true
    assetdd.classList.add('sx-assetdd--open')
    assetTrigger.setAttribute('aria-expanded', 'true')
    assetSearch.value = ''
    renderAssetList()
    syncAssetPanelPosition()
    assetPanel.removeAttribute('hidden')
    window.addEventListener('resize', onRepositionAssetPanel)
    modalScroll?.addEventListener('scroll', onRepositionAssetPanel, true)
    onDocDown = (e: MouseEvent) => {
      if (!assetdd.contains(e.target as Node)) closeAssetPanel()
    }
    document.addEventListener('mousedown', onDocDown, true)
    assetPanel.addEventListener('wheel', onAssetSheetWheel, { passive: true })
    requestAnimationFrame(() => {
      syncAssetPanelPosition()
      assetSearch.focus()
    })
  }

  function closeAssetPanel() {
    if (!assetPanelOpen) return
    assetPanelOpen = false
    assetPanel.removeEventListener('wheel', onAssetSheetWheel)
    window.removeEventListener('resize', onRepositionAssetPanel)
    modalScroll?.removeEventListener('scroll', onRepositionAssetPanel, true)
    assetPanel.setAttribute('hidden', '')
    clearAssetPanelPosition()
    assetdd.classList.remove('sx-assetdd--open')
    assetTrigger.setAttribute('aria-expanded', 'false')
    if (onDocDown) {
      document.removeEventListener('mousedown', onDocDown, true)
      onDocDown = null
    }
  }

  assetTrigger.addEventListener('click', () => {
    if (assetPanelOpen) closeAssetPanel()
    else openAssetPanel()
  })

  assetSearch.addEventListener('input', () => {
    renderAssetList()
  })

  assetSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeAssetPanel()
    }
  })

  function setSeg(type: 'backtest' | 'prop') {
    segBtns.forEach((b) => {
      const on = b.dataset.seg === type
      b.classList.toggle('sx-modal__seg-btn--on', on)
    })
    if (propRulesWrap) propRulesWrap.hidden = type !== 'prop'
    syncSubmit()
  }

  function readPropRulesFromForm(): SessionCreatedPayload['propRules'] {
    return normalizePropRules({
      profitTargetPct: Number(propProfitInput?.value),
      maxDrawdownPct: Number(propDrawdownInput?.value),
      maxDailyLossPct: Number(propDailyInput?.value),
    })
  }

  function applyPropRulesToForm(rules?: SessionCreatedPayload['propRules'] | null) {
    const r = normalizePropRules(rules ?? DEFAULT_PROP_RULES)
    if (propProfitInput) propProfitInput.value = String(r.profitTargetPct)
    if (propDrawdownInput) propDrawdownInput.value = String(r.maxDrawdownPct)
    if (propDailyInput) propDailyInput.value = String(r.maxDailyLossPct)
  }

  segBtns.forEach((b) => {
    b.addEventListener('click', () => {
      const t = b.dataset.seg as 'backtest' | 'prop'
      if (t) setSeg(t)
    })
  })

  function clearNameError() {
    nameErr.setAttribute('hidden', '')
    nameInput.classList.remove('sx-input--error')
  }

  function showNameError() {
    nameErr.removeAttribute('hidden')
    nameInput.classList.add('sx-input--error')
  }

  function clearAssetsError() {
    assetsErr.setAttribute('hidden', '')
    assetdd.classList.remove('sx-assetdd--error')
  }

  function showAssetsError() {
    assetsErr.removeAttribute('hidden')
    assetdd.classList.add('sx-assetdd--error')
  }

  function assetValid() {
    return selectedSymbols.length > 0 && selectedSymbols.every((s) => Boolean(findAsset(s)))
  }

  function clearDatesError() {
    datesErr.setAttribute('hidden', '')
    datesErr.textContent = ''
    startDtWrap.classList.remove('sx-dt-field--error')
    endDtWrap.classList.remove('sx-dt-field--error')
  }

  function showDatesError(msg: string) {
    datesErr.textContent = msg
    datesErr.removeAttribute('hidden')
    startDtWrap.classList.add('sx-dt-field--error')
    endDtWrap.classList.add('sx-dt-field--error')
  }

  function datesValid(): boolean {
    const s = startDateInput.value
    const e = endDateInput.value
    if (!s || !e) return false
    const ds = new Date(s)
    const de = new Date(e)
    const minD = new Date(barCoverage.minDatetimeLocal)
    const maxD = new Date(barCoverage.maxDatetimeLocal)
    if (Number.isNaN(ds.getTime()) || Number.isNaN(de.getTime())) return false
    if (ds < minD || de > maxD) return false
    if (ds > de) return false
    return true
  }

  function canSubmit() {
    return nameInput.value.trim().length > 0 && assetValid() && datesValid()
  }

  const summaryEl = wrap.querySelector('#sx-session-summary') as HTMLElement | null

  function balanceNumber(): number {
    const n = Number(String(balanceInput.value).replace(/[^\d.]/g, ''))
    return Number.isFinite(n) ? n : NaN
  }

  function syncBalPresets() {
    const n = balanceNumber()
    const preset = BALANCE_PRESETS.find((amount) => amount === n)
    wrap.querySelectorAll<HTMLButtonElement>('[data-bal]').forEach((button) => {
      const key = button.dataset.bal
      const on = key === 'custom' ? preset == null : Number(key) === n
      button.classList.toggle('is-on', on)
    })
  }

  function renderLayoutMenu() {
    const layouts = listChartLayouts()
    const q = layoutSearch.value.trim().toLowerCase()
    const rows = layouts.filter((layout) => !q || layout.name.toLowerCase().includes(q))
    const selected = getChartLayout(layoutSelect.value)
    layoutCurrent.textContent = selected?.name ?? (layouts.length ? 'Select a layout' : 'No layouts yet')
    layoutTrigger.classList.toggle('is-empty', !selected)
    if (!rows.length) {
      layoutList.innerHTML = `<p class="sx-laypick__empty">${
        layouts.length ? 'No matching layouts.' : 'No layouts yet. Save one from the chart while you replay.'
      }</p>`
      return
    }
    layoutList.innerHTML = rows
      .map((layout) => {
        const on = layout.id === layoutSelect.value ? ' is-on' : ''
        return `<button type="button" class="sx-laypick__row${on}" data-layout-id="${escapeSessionText(layout.id)}" role="option" aria-selected="${layout.id === layoutSelect.value}">
          <strong>${escapeSessionText(layout.name)}</strong>
          <span>${escapeSessionText(formatChartLayoutMeta(layout))}</span>
        </button>`
      })
      .join('')
  }

  function closeLayoutPanel() {
    layoutPanel.hidden = true
    layoutTrigger.setAttribute('aria-expanded', 'false')
  }

  function fillStrategies(selectedId: string) {
    const strategies = listAllStrategies()
    strategySelect.value = strategies.some((strategy) => strategy.id === selectedId) ? selectedId : ''
    renderStrategyMenu()
  }

  function renderStrategyMenu() {
    const strategies = listAllStrategies()
    const q = strategySearch.value.trim().toLowerCase()
    const selected = strategies.find((strategy) => strategy.id === strategySelect.value)
    strategyCurrent.textContent = selected ? strategySelectLabel(selected) : 'Select a strategy or create new one'
    strategyTrigger.classList.toggle('is-empty', !selected)
    const rows = strategies.filter((strategy) => {
      if (!q) return true
      return strategySelectLabel(strategy).toLowerCase().includes(q) || strategy.name.toLowerCase().includes(q)
    })
    const clearOn = strategySelect.value ? '' : ' is-on'
    const clearRow = q
      ? ''
      : `<button type="button" class="sx-laypick__row${clearOn}" data-strategy-id="" role="option" aria-selected="${!strategySelect.value}">
      <strong>Select a strategy or create new one</strong>
    </button>`
    if (!rows.length) {
      strategyList.innerHTML =
        clearRow +
        `<p class="sx-laypick__empty">${strategies.length ? 'No matching strategies.' : 'No strategies yet.'}</p>`
      return
    }
    strategyList.innerHTML =
      clearRow +
      rows
        .map((strategy) => {
          const on = strategy.id === strategySelect.value ? ' is-on' : ''
          return `<button type="button" class="sx-laypick__row${on}" data-strategy-id="${escapeSessionText(strategy.id)}" role="option" aria-selected="${strategy.id === strategySelect.value}">
            <strong>${escapeSessionText(strategySelectLabel(strategy))}</strong>
          </button>`
        })
        .join('')
  }

  function closeStrategyPanel() {
    strategyPanel.hidden = true
    strategyTrigger.setAttribute('aria-expanded', 'false')
  }

  function sessionSpanLabel(): string {
    const start = new Date(startDateInput.value)
    const end = new Date(endDateInput.value)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return ''
    const minutes = Math.round((end.getTime() - start.getTime()) / 60000)
    if (minutes < 60 * 36) {
      const hours = Math.max(1, Math.round(minutes / 60))
      return hours === 1 ? '1 hour' : `${hours} hours`
    }
    const days = Math.max(1, Math.round(minutes / (60 * 24)))
    return days === 1 ? '1 day' : `${days} days`
  }

  function syncSummary() {
    if (!summaryEl) return
    if (!canSubmit()) {
      const missing: string[] = []
      if (!nameInput.value.trim()) missing.push('a name')
      if (!assetValid()) missing.push('a market')
      if (!datesValid()) missing.push('a valid date range')
      const list =
        missing.length < 2
          ? (missing[0] ?? '')
          : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`
      summaryEl.textContent = list ? `Still needs ${list}.` : ''
      summaryEl.classList.add('is-wait')
      return
    }
    const kind = (wrap.querySelector('.sx-modal__seg-btn--on') as HTMLButtonElement | null)?.dataset.seg === 'prop'
      ? 'Challenge'
      : 'Replay'
    const strategyName = strategySelect.value ? strategyCurrent.textContent?.trim() : ''
    const markets = selectedSymbols.join(', ')
    const amount = balanceNumber()
    const money = Number.isFinite(amount)
      ? amount.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
      : balanceInput.value.trim()
    summaryEl.textContent = [kind, strategyName, markets, money, sessionSpanLabel()].filter(Boolean).join(' · ')
    summaryEl.classList.remove('is-wait')
  }

  function syncSubmit() {
    btnSubmit.disabled = !canSubmit()
    syncSummary()
  }

  nameInput.addEventListener('input', () => {
    clearNameError()
    syncSubmit()
  })
  nameInput.addEventListener('blur', () => {
    if (!nameInput.value.trim()) showNameError()
  })

  balanceInput.addEventListener('input', () => {
    syncBalPresets()
    syncSubmit()
  })
  wrap.querySelectorAll<HTMLButtonElement>('[data-bal]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.bal === 'custom') {
        balanceInput.focus()
        balanceInput.select()
        return
      }
      balanceInput.value = button.dataset.bal ?? balanceInput.value
      syncBalPresets()
      syncSubmit()
    })
  })
  strategyTrigger.addEventListener('click', () => {
    const open = strategyPanel.hidden
    if (!open) {
      closeStrategyPanel()
      return
    }
    closeLayoutPanel()
    strategySearch.value = ''
    renderStrategyMenu()
    strategyPanel.hidden = false
    strategyTrigger.setAttribute('aria-expanded', 'true')
    strategySearch.focus()
  })
  strategySearch.addEventListener('input', renderStrategyMenu)
  strategySearch.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeStrategyPanel()
    }
  })
  strategyList.addEventListener('click', (event) => {
    const row = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-strategy-id]')
    if (!row) return
    strategySelect.value = row.dataset.strategyId ?? ''
    renderStrategyMenu()
    closeStrategyPanel()
    syncSubmit()
  })
  layoutTrigger.addEventListener('click', () => {
    const open = layoutPanel.hidden
    if (!open) {
      closeLayoutPanel()
      return
    }
    closeStrategyPanel()
    layoutSearch.value = ''
    renderLayoutMenu()
    layoutPanel.hidden = false
    layoutTrigger.setAttribute('aria-expanded', 'true')
    layoutSearch.focus()
  })
  layoutSearch.addEventListener('input', renderLayoutMenu)
  layoutSearch.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeLayoutPanel()
    }
  })
  layoutList.addEventListener('click', (event) => {
    const row = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-layout-id]')
    if (!row) return
    layoutSelect.value = row.dataset.layoutId ?? ''
    renderLayoutMenu()
    closeLayoutPanel()
    syncSubmit()
  })
  wrap.querySelector('#sx-create-strategy')?.addEventListener('click', () => {
    close()
    options?.onCreateStrategy?.()
  })

  wrap.querySelector('#sx-request-asset')?.addEventListener('click', () => {
    window.alert('Request asset — link this to your intake form or support channel when ready.')
  })

  function setAutoEndOn(on: boolean) {
    autoEndSwitch.setAttribute('aria-checked', on ? 'true' : 'false')
    autoEndSwitch.classList.toggle('sx-auto-end-switch--on', on)
  }

  /** Pick a random window of 1–30 days inside the coverage range, starting on a weekday. */
  function applyRandomDateRange() {
    const minDt = barCoverage.minDatetimeLocal
    const maxDt = barCoverage.maxDatetimeLocal
    const lo = new Date(minDt)
    const hi = new Date(maxDt)
    if (Number.isNaN(lo.getTime()) || Number.isNaN(hi.getTime())) return
    const dayMs = 86_400_000
    const minWindowMs = dayMs
    const maxWindowMs = 30 * dayMs
    const spanMs = hi.getTime() - lo.getTime()
    if (spanMs <= minWindowMs) {
      assignStartValue(minDt, false)
      assignEndValue(maxDt, false)
      syncSubmit()
      return
    }
    const start = new Date(lo.getTime() + Math.random() * (spanMs - minWindowMs))
    const dow = start.getDay()
    if (dow === 6) start.setDate(start.getDate() + 2)
    else if (dow === 0) start.setDate(start.getDate() + 1)
    const startT = Math.min(start.getTime(), hi.getTime() - minWindowMs)
    const windowMs = minWindowMs + Math.random() * (maxWindowMs - minWindowMs)
    const endT = Math.min(startT + windowMs, hi.getTime())
    assignStartValue(clampDateTimeLocal(formatDatetimeLocal(new Date(startT)), minDt, maxDt), false)
    assignEndValue(clampDateTimeLocal(formatDatetimeLocal(new Date(endT)), minDt, maxDt), false)
    syncSubmit()
  }

  function syncDateControlsDisabledState() {
    const randomOn = randomEndCb.checked
    if (randomOn) setAutoEndOn(false)
    const autoEndOn = !randomOn && autoEndSwitch.getAttribute('aria-checked') === 'true'
    startDateInput.disabled = randomOn
    endDateInput.disabled = randomOn || autoEndOn
    startDateDisplay.disabled = randomOn
    endDateDisplay.disabled = randomOn || autoEndOn
    startCalBtn.disabled = randomOn
    endCalBtn.disabled = randomOn || autoEndOn
    wrap.querySelectorAll<HTMLButtonElement>('[data-date-quick]').forEach((b) => {
      b.disabled = randomOn || autoEndOn
    })
    autoEndSwitch.disabled = randomOn
  }

  startDateInput.addEventListener('input', () => {
    if (randomEndCb.checked) return
    clearDatesError()
    randomEndCb.checked = false
    const maxDt = barCoverage.maxDatetimeLocal
    const s = startDateInput.value
    const e = endDateInput.value
    wrap.querySelectorAll('[data-date-quick]').forEach((item) => item.classList.remove('is-on'))
    if (s && e) {
      const ds = new Date(s)
      const de = new Date(e)
      if (!Number.isNaN(ds.getTime()) && !Number.isNaN(de.getTime()) && ds > de) {
        const maxT = new Date(maxDt).getTime()
        assignEndValue(formatDatetimeLocal(new Date(Math.min(ds.getTime(), maxT))))
      }
    }
    if (autoEndSwitch.getAttribute('aria-checked') === 'true') {
      assignEndValue(maxDt, false)
    }
    syncSubmit()
  })

  endDateInput.addEventListener('input', () => {
    if (randomEndCb.checked || endDateInput.disabled) return
    wrap.querySelectorAll('[data-date-quick]').forEach((item) => item.classList.remove('is-on'))
    clearDatesError()
    randomEndCb.checked = false
    setAutoEndOn(false)
    syncDateControlsDisabledState()
    syncSubmit()
  })

  startCalBtn.addEventListener('click', (e) => {
    e.preventDefault()
    openStartDatetimePicker()
  })
  startDateDisplay.addEventListener('click', () => openStartDatetimePicker())
  endCalBtn.addEventListener('click', (e) => {
    e.preventDefault()
    openEndDatetimePicker()
  })
  endDateDisplay.addEventListener('click', () => openEndDatetimePicker())

  wrap.querySelectorAll<HTMLButtonElement>('[data-date-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (randomEndCb.checked) return
      setAutoEndOn(false)
      randomEndCb.checked = false
      clearDatesError()
      const maxDt = barCoverage.maxDatetimeLocal
      const start = startDateInput.value
      if (!start) {
        showDatesError('Choose an initial date and time first.')
        return
      }
      const q = btn.getAttribute('data-date-quick')
      let next: string
      if (q === '1d') next = endFromStartPlusDays(start, 1, maxDt)
      else if (q === '1w') next = endFromStartPlusDays(start, 7, maxDt)
      else if (q === '1m') next = endFromStartPlusOneMonth(start, maxDt)
      else return
      wrap.querySelectorAll('[data-date-quick]').forEach((item) => item.classList.toggle('is-on', item === btn))
      assignEndValue(next)
      syncDateControlsDisabledState()
      syncSubmit()
    })
  })

  randomEndCb.addEventListener('change', () => {
    wrap.querySelectorAll('[data-date-quick]').forEach((item) => item.classList.remove('is-on'))
    clearDatesError()
    if (!randomEndCb.checked) {
      syncDateControlsDisabledState()
      syncSubmit()
      return
    }
    setAutoEndOn(false)
    applyRandomDateRange()
    syncDateControlsDisabledState()
    syncSubmit()
  })

  autoEndSwitch.addEventListener('click', () => {
    wrap.querySelectorAll('[data-date-quick]').forEach((item) => item.classList.remove('is-on'))
    if (autoEndSwitch.disabled) return
    const next = autoEndSwitch.getAttribute('aria-checked') !== 'true'
    setAutoEndOn(next)
    if (next) {
      syncDateControlsDisabledState()
      const maxDt = barCoverage.maxDatetimeLocal
      assignEndValue(maxDt, false)
      const s = startDateInput.value
      const ds = s ? new Date(s) : null
      const dm = new Date(maxDt)
      if (ds && !Number.isNaN(ds.getTime()) && !Number.isNaN(dm.getTime()) && ds > dm) {
        assignStartValue(maxDt, false)
      }
    }
    clearDatesError()
    syncDateControlsDisabledState()
    syncSubmit()
  })

  function close() {
    editingSessionId = null
    closeSessionDatetimePicker()
    closeAssetPanel()
    closeLayoutPanel()
    closeStrategyPanel()
    wrap.setAttribute('hidden', '')
    document.body.classList.remove('sx-modal-open')
    document.removeEventListener('keydown', onKey)
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (isSessionDatetimePickerOpen()) {
        e.preventDefault()
        closeSessionDatetimePicker()
        return
      }
      if (assetPanelOpen) {
        e.preventDefault()
        closeAssetPanel()
        return
      }
      if (!layoutPanel.hidden) {
        e.preventDefault()
        closeLayoutPanel()
        return
      }
      if (!strategyPanel.hidden) {
        e.preventDefault()
        closeStrategyPanel()
        return
      }
      e.preventDefault()
      close()
    }
  }

  const modalTitle = wrap.querySelector('#sx-modal-title') as HTMLElement | null
  const modalLead = wrap.querySelector('#sx-modal-lead') as HTMLElement | null

  function open(opts?: SessionModalOpenOpts) {
    editingSessionId = opts?.editSessionId?.trim() || null
    if (modalTitle) {
      modalTitle.textContent = editingSessionId ? 'Edit session' : 'Create a quick session'
    }
    if (modalLead) {
      modalLead.textContent = editingSessionId
        ? 'Change the market, the window, or the paper balance. The replay keeps the bars ahead hidden.'
        : 'A paper account on real history. The bars ahead stay hidden until you step forward.'
    }
    btnSubmit.textContent = editingSessionId ? 'Save session' : 'Create session'
    const d = opts?.draft
    const seg: 'backtest' | 'prop' =
      d?.sessionType === 'prop' || opts?.sessionType === 'prop' ? 'prop' : 'backtest'
    setSeg(seg)
    applyPropRulesToForm(d?.propRules)
    nameInput.value = d?.name?.trim() ?? ''
    balanceInput.value = d?.balance?.trim() || String(readDefaultSessionBalance())
    const requestedLayout = d?.layout?.trim() ?? ''
    layoutSelect.value = getChartLayout(requestedLayout) ? requestedLayout : ''
    layoutSearch.value = ''
    renderLayoutMenu()
    closeLayoutPanel()
    fillStrategies(d?.strategyId?.trim() ?? '')
    syncBalPresets()
    wrap.querySelectorAll('[data-date-quick]').forEach((item) => item.classList.remove('is-on'))
    barCoverage = fallbackBarCoverage()
    applyDateBounds()
    clearAssetSelection()
    if (d?.assets?.trim()) {
      const parts = d.assets
        .split(/[,;]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
      for (const sym of parts) {
        if (findAsset(sym)) addAsset(sym)
      }
    }
    const minDt = barCoverage.minDatetimeLocal
    const maxDt = barCoverage.maxDatetimeLocal
    const ds = d?.startDate?.trim()
    const de = d?.endDate?.trim()
    const dtPat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
    const todayNow = nowDatetimeLocal()
    if (ds && dtPat.test(ds)) assignStartValue(clampDateTimeLocal(ds, minDt, maxDt), false)
    else if (ds && /^\d{4}-\d{2}-\d{2}$/.test(ds)) {
      const maxD = barCoverage.maxIso
      assignStartValue(`${clampIsoToRange(ds, barCoverage.minIso, maxD)}T00:00`, false)
    } else assignStartValue(todayNow, false)
    if (de && dtPat.test(de)) assignEndValue(clampDateTimeLocal(de, minDt, maxDt), false)
    else if (de && /^\d{4}-\d{2}-\d{2}$/.test(de)) {
      const maxD = barCoverage.maxIso
      assignEndValue(`${clampIsoToRange(de, barCoverage.minIso, maxD)}T23:59`, false)
    } else assignEndValue(todayNow, false)
    randomEndCb.checked = false
    setAutoEndOn(false)
    syncDateControlsDisabledState()
    activePill = opts?.assetCategory ?? 'all'
    assetPills.querySelectorAll('.sx-assetdd__pill').forEach((el) => {
      el.classList.toggle('sx-assetdd__pill--on', (el as HTMLElement).dataset.pill === activePill)
    })
    assetSearch.value = ''
    clearNameError()
    clearAssetsError()
    clearDatesError()
    renderAssetList()
    syncSubmit()
    void refreshBarCoverage()
    void syncHealthBanner()
    wrap.removeAttribute('hidden')
    document.body.classList.add('sx-modal-open')
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => {
      // Arriving from a category shortcut, the picker is the thing they came for.
      if (opts?.assetCategory) openAssetPanel()
      else nameInput.focus()
    })
  }

  backdrop.addEventListener('click', close)
  btnClose.addEventListener('click', close)
  btnCancel.addEventListener('click', close)

  btnSubmit.addEventListener('click', () => {
    if (!nameInput.value.trim()) {
      showNameError()
      return
    }
    if (!assetValid()) {
      showAssetsError()
      return
    }
    applyDateBounds()
    const s = startDateInput.value
    const e = endDateInput.value
    if (!s || !e) {
      showDatesError('Initial Date and End Date are required.')
      return
    }
    const ds = new Date(s)
    const de = new Date(e)
    const minD = new Date(barCoverage.minDatetimeLocal)
    const maxD = new Date(barCoverage.maxDatetimeLocal)
    if (Number.isNaN(ds.getTime()) || Number.isNaN(de.getTime())) {
      showDatesError('Enter valid dates and times.')
      return
    }
    if (ds < minD) {
      showDatesError(`Initial Date cannot be before ${formatHintDate(barCoverage.minIso)}.`)
      return
    }
    if (de > maxD) {
      showDatesError(`End Date cannot be after ${formatHintDate(barCoverage.maxIso)}.`)
      return
    }
    if (ds > de) {
      showDatesError('Initial Date must be on or before End Date.')
      return
    }
    clearDatesError()
    const sessionType =
      (wrap.querySelector('.sx-modal__seg-btn--on') as HTMLButtonElement | null)?.dataset.seg ?? 'backtest'
    const payload: SessionCreatedPayload = {
      name: nameInput.value.trim(),
      balance: balanceInput.value.trim(),
      assets: selectedSymbols.join(','),
      layout: getChartLayout(layoutSelect.value) ? layoutSelect.value : null,
      strategyId: strategySelect.value || undefined,
      sessionType: sessionType === 'prop' ? 'prop' : 'backtest',
      startDate: s,
      endDate: e,
      ...(sessionType === 'prop' ? { propRules: readPropRulesFromForm() } : {}),
    }
    if (editingSessionId) {
      options?.onSessionUpdate?.(editingSessionId, payload)
    } else {
      options?.onSessionCreate?.(payload)
    }
    close()
  })

  panel.addEventListener('click', (e) => {
    e.stopPropagation()
    const hit = e.target as HTMLElement
    if (!hit.closest('#sx-laypick')) closeLayoutPanel()
    if (!hit.closest('#sx-stratpick')) closeStrategyPanel()
  })

  renderAssetList()
  syncDateControlsDisabledState()

  return { open, close }
}
