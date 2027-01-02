// Deep-dive Analytics page: Performance / Drawdown / Simulation. All numbers are
// computed live from the caller's real closed-trade data — nothing here is demo data.
import {
  Chart,
  ArcElement,
  DoughnutController,
  RadarController,
  RadialLinearScale,
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  LinearScale,
  CategoryScale,
  Legend,
  Tooltip,
  Filler,
  type ChartConfiguration,
} from 'chart.js'
import { sxAxisLinePlugin } from './dashboardChartAxis'
import { fetchMarketBarsSeries } from '../data/marketDataClient'
import { isAnalyticsTabSegment, type AnalyticsTabSegment } from '../appPaths'
import { activeLocaleTag, tCount, t as translate, te, type MessageKey } from '../i18n'

Chart.register(
  ArcElement,
  DoughnutController,
  RadarController,
  RadialLinearScale,
  LineController,
  LineElement,
  PointElement,
  BarController,
  BarElement,
  LinearScale,
  CategoryScale,
  Legend,
  Tooltip,
  Filler,
)

export type SxaTrade = {
  id: string
  entryTimeMs: number
  exitTimeMs: number
  side: 'Buy' | 'Sell'
  asset: string
  tag: string | null
  pnl: number
  /** Realized R-multiple (reward / risk), null when no stop was set. */
  returnR: number | null
  durationMin: number
  /** The backtesting session (created on the Sessions page, e.g. "aa", "ll") this trade
   *  belongs to \u2014 used by the "Session" filter, distinct from the intraday market
   *  session (London/New York/Asia) computed by `sessionForHour`. */
  sessionId: string
  sessionName: string
  /** Fill price at entry, null if not recorded. Needed to compute Ideal RR (the best
   *  R-multiple the trade could have reached within a week of opening). */
  entryPrice: number | null
  /** Initial stop-loss price at entry, null if none was set. */
  initialStopLoss: number | null
}

// Filter bar option lists. Side/Outcome/Session/Day/Timezone are derived from real
// fields on SxaTrade (side, pnl, entryTimeMs) and actually narrow the trades used
// across every chart/KPI below. Type and Strategy have no matching field on
// SxaTrade yet, so those two selects are UI-only placeholders for now.
type SxaSideVal = 'long' | 'short'
type SxaOutcomeVal = 'wins' | 'losses' | 'breakeven'

// Option `value`s are stable ids used for filter state; only the labels are
// localized, so switching language never invalidates a selection.
const sxaSideOpts = (): { value: SxaSideVal; label: string }[] => [
  { value: 'long', label: translate('trades.filter.long') },
  { value: 'short', label: translate('trades.filter.short') },
]
const sxaOutcomeOpts = (): { value: SxaOutcomeVal; label: string }[] => [
  { value: 'wins', label: translate('analytics.outcome.wins') },
  { value: 'losses', label: translate('analytics.outcome.losses') },
  { value: 'breakeven', label: translate('trades.filter.breakeven') },
]
/** Weekday short names come from `Intl`, keyed by JS day number (0 = Sunday). */
const sxaDayOpts = (): { value: number; label: string }[] =>
  [1, 2, 3, 4, 5, 6, 0].map((value) => ({
    value,
    // 2024-01-07 was a Sunday, so adding the day number lands on that weekday.
    label: new Intl.DateTimeFormat(activeLocaleTag(), { weekday: 'short' }).format(new Date(2024, 0, 7 + value)),
  }))
// A broad set of IANA zones with friendly city labels, ordered west→east by UTC offset —
// matches the reference timezone picker. "UTC" itself has no offset prefix; every other
// entry is labelled "(UTC±H) City", with the offset computed live (so it stays DST-correct).
export const TIME_ZONES: { value: string; city: string }[] = [
  { value: 'Etc/UTC', city: 'UTC' },
  { value: 'Pacific/Honolulu', city: 'Honolulu' },
  { value: 'America/Anchorage', city: 'Anchorage' },
  { value: 'America/Juneau', city: 'Juneau' },
  { value: 'America/Los_Angeles', city: 'Los Angeles' },
  { value: 'America/Tijuana', city: 'Tijuana' },
  { value: 'America/Vancouver', city: 'Vancouver' },
  { value: 'America/Phoenix', city: 'Phoenix' },
  { value: 'America/Denver', city: 'Denver' },
  { value: 'America/Edmonton', city: 'Edmonton' },
  { value: 'America/Chihuahua', city: 'Chihuahua' },
  { value: 'America/Mexico_City', city: 'Mexico City' },
  { value: 'America/Regina', city: 'Regina' },
  { value: 'America/Chicago', city: 'Chicago' },
  { value: 'America/Winnipeg', city: 'Winnipeg' },
  { value: 'America/Bogota', city: 'Bogota' },
  { value: 'America/Lima', city: 'Lima' },
  { value: 'America/New_York', city: 'New York' },
  { value: 'America/Toronto', city: 'Toronto' },
  { value: 'America/Indiana/Indianapolis', city: 'Indianapolis' },
  { value: 'America/Caracas', city: 'Caracas' },
  { value: 'America/Halifax', city: 'Halifax' },
  { value: 'America/Santiago', city: 'Santiago' },
  { value: 'America/Argentina/Buenos_Aires', city: 'Buenos Aires' },
  { value: 'America/Sao_Paulo', city: 'Sao Paulo' },
  { value: 'Atlantic/South_Georgia', city: 'South Georgia' },
  { value: 'Atlantic/Azores', city: 'Azores' },
  { value: 'Atlantic/Cape_Verde', city: 'Cape Verde' },
  { value: 'Europe/London', city: 'London' },
  { value: 'Europe/Lisbon', city: 'Lisbon' },
  { value: 'Africa/Casablanca', city: 'Casablanca' },
  { value: 'Europe/Paris', city: 'Paris' },
  { value: 'Europe/Berlin', city: 'Berlin' },
  { value: 'Europe/Madrid', city: 'Madrid' },
  { value: 'Africa/Lagos', city: 'Lagos' },
  { value: 'Europe/Athens', city: 'Athens' },
  { value: 'Europe/Helsinki', city: 'Helsinki' },
  { value: 'Africa/Cairo', city: 'Cairo' },
  { value: 'Africa/Johannesburg', city: 'Johannesburg' },
  { value: 'Europe/Moscow', city: 'Moscow' },
  { value: 'Europe/Istanbul', city: 'Istanbul' },
  { value: 'Asia/Dubai', city: 'Dubai' },
  { value: 'Asia/Tehran', city: 'Tehran' },
  { value: 'Asia/Karachi', city: 'Karachi' },
  { value: 'Asia/Kolkata', city: 'Mumbai, Kolkata' },
  { value: 'Asia/Kathmandu', city: 'Kathmandu' },
  { value: 'Asia/Dhaka', city: 'Dhaka' },
  { value: 'Asia/Bangkok', city: 'Bangkok' },
  { value: 'Asia/Jakarta', city: 'Jakarta' },
  { value: 'Asia/Shanghai', city: 'Shanghai' },
  { value: 'Asia/Singapore', city: 'Singapore' },
  { value: 'Asia/Hong_Kong', city: 'Hong Kong' },
  { value: 'Asia/Tokyo', city: 'Tokyo' },
  { value: 'Asia/Seoul', city: 'Seoul' },
  { value: 'Australia/Perth', city: 'Perth' },
  { value: 'Australia/Adelaide', city: 'Adelaide' },
  { value: 'Australia/Sydney', city: 'Sydney' },
  { value: 'Australia/Brisbane', city: 'Brisbane' },
  { value: 'Pacific/Guam', city: 'Guam' },
  { value: 'Pacific/Noumea', city: 'Noumea' },
  { value: 'Pacific/Auckland', city: 'Auckland' },
  { value: 'Pacific/Fiji', city: 'Fiji' },
  { value: 'Pacific/Tongatapu', city: "Nuku'alofa" },
]

// Computes a live, DST-correct "(UTC±H)" prefix for a given IANA zone (returns '' for UTC
// itself, since it never gets an offset prefix in the reference design).
export function timeZoneOffset(tz: string): string {
  if (tz === 'Etc/UTC') return ''
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date())
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+0'
    return `(${raw.replace('GMT', 'UTC')}) `
  } catch {
    return ''
  }
}
const SXA_TYPE_VALUES = ['All', 'Backtesting', 'Battles', 'Prop Firm'] as const
const SXA_TYPE_KEYS: Record<string, MessageKey> = {
  All: 'common.all',
  Backtesting: 'analytics.type.backtesting',
  Battles: 'analytics.type.battles',
  'Prop Firm': 'analytics.type.propFirm',
}
const SXA_STRATEGY_VALUES = ['All', 'Breakout', 'Reversal', 'Trend follow'] as const
const SXA_STRATEGY_KEYS: Record<string, MessageKey> = {
  All: 'common.all',
  Breakout: 'analytics.strategy.breakout',
  Reversal: 'analytics.strategy.reversal',
  'Trend follow': 'analytics.strategy.trendFollow',
}
const sxaTypeOpts = (): { value: string; label: string }[] =>
  SXA_TYPE_VALUES.map((value) => ({ value, label: translate(SXA_TYPE_KEYS[value]!) }))
const sxaStrategyOpts = (): { value: string; label: string }[] =>
  SXA_STRATEGY_VALUES.map((value) => ({ value, label: translate(SXA_STRATEGY_KEYS[value]!) }))

const GAIN = '#1f9d72'
const LOSS = '#d2544a'
const AMBER = '#b6690a'
const BRAND = '#7c3aed'
const GRID = '#f0f1f4'
const AXIS = '#6b7280'

// Chart.js draws tick labels straight onto <canvas>, so they can't pick up CSS colors
// automatically the way DOM text does. This reads the Analytics page's own text-color
// token (`--sxa-ink-800`, which already flips between dark and light values based on
// `#sx-app-root[data-dashboard-theme]`) so axis labels stay legible in both themes,
// matching the rest of the dashboard's text color.
function sxaAxisLabelColor(root: HTMLElement): string {
  const host = root.querySelector('.sxa-analytics') ?? root
  const v = getComputedStyle(host).getPropertyValue('--sxa-ink-800').trim()
  return v || AXIS
}

// Same trick as sxaAxisLabelColor, but for hairline/gridline strokes. Reads
// `--sxa-line` (`#e7e9ee` light / `rgba(255,255,255,0.1)` dark) so Chart.js
// canvases — which can't see CSS like DOM elements can — pick up the same
// faint divider color the rest of the Analytics page uses, instead of a
// hardcoded light-mode grey that all but disappears on a dark card.
function sxaLineColor(root: HTMLElement): string {
  const host = root.querySelector('.sxa-analytics') ?? root
  const v = getComputedStyle(host).getPropertyValue('--sxa-line').trim()
  return v || GRID
}

/** Faint horizontal grid so the colored series stay in front of the dots. */
function sxaFaintGridColor(root: HTMLElement): string {
  const theme = root.closest('[data-dashboard-theme]')?.getAttribute('data-dashboard-theme')
  return theme === 'dark' ? 'rgba(255, 255, 255, 0.07)' : 'rgba(17, 18, 20, 0.07)'
}

// Chart.js v4 doesn't support dashing the actual y-axis gridlines out of the box (only the
// axis border / tick marks). This tiny plugin draws them manually so we can render dotted
// horizontal gridlines while leaving Chart.js's own grid disabled (y.grid.display: false).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sxaDashedGridPlugin: any = {
  id: 'sxaDashedGrid',
  beforeDraw(chart: any) {
    const yScale = chart.scales?.y
    if (!yScale) return
    const { ctx, chartArea } = chart
    const host = chart.canvas?.closest?.('.sxa-analytics') as HTMLElement | null
    const line = host ? getComputedStyle(host).getPropertyValue('--sxa-line').trim() : ''
    ctx.save()
    ctx.strokeStyle = line || '#d7dae1'
    ctx.lineWidth = 1
    ctx.setLineDash([3, 3])
    for (const tick of yScale.ticks) {
      const y = yScale.getPixelForValue(tick.value)
      ctx.beginPath()
      ctx.moveTo(chartArea.left, y)
      ctx.lineTo(chartArea.right, y)
      ctx.stroke()
    }
    ctx.restore()
  },
}

const fmtMoney = (v: number) => `${v >= 0 ? '+' : '\u2212'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtPlain = (v: number) => `${v >= 0 ? '' : '-'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
function fmtDuration(mins: number): string {
  if (!Number.isFinite(mins) || mins <= 0) return '0m'
  if (mins < 60) return `${Math.round(mins)}m`
  const h = Math.floor(mins / 60)
  const m = Math.round(mins % 60)
  if (h < 24) return `${h}h ${m}m`
  const d = Math.floor(h / 24)
  return `${d}d ${h % 24}h`
}

function sessionForHour(h: number): 'Asia' | 'London' | 'New York' | 'Out Of Session' {
  if (h >= 0 && h < 8) return 'Asia'
  if (h >= 8 && h < 13) return 'London'
  if (h >= 13 && h < 21) return 'New York'
  return 'Out Of Session'
}

function pctMove(t: SxaTrade): number {
  // Percent P&L relative to the trade's own notional isn't tracked per-trade, so
  // approximate using R (already risk-normalized) scaled to a readable %.
  return t.returnR != null ? t.returnR * 1.5 : 0
}

function sxaEscapeAttrTopLevel(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * The 12 month names in the active language, index 0 = January. Comes from `Intl`
 * rather than the message catalog so it stays correct for every locale we ship.
 */
function sxaMonthNames(width: 'short' | 'long'): string[] {
  const fmt = new Intl.DateTimeFormat(activeLocaleTag(), { month: width })
  return Array.from({ length: 12 }, (_, m) => fmt.format(new Date(2024, m, 1)))
}

/** Sunday-first two-letter weekday headers for the date-range picker grid. */
function sxaNarrowWeekdaysSunFirst(): string[] {
  const fmt = new Intl.DateTimeFormat(activeLocaleTag(), { weekday: 'short' })
  // Dec 31 2023 was a Sunday, so offsets 0..6 give Sun..Sat.
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2023, 11, 31 + i)).slice(0, 2))
}

/**
 * Info bubble next to a metric. The tooltip body is keyed so it follows the
 * active language; `data-i18n-data-tip` lets `translateDom()` swap it in place
 * for the parts of this page that are only rendered once, at mount.
 */
function infoDot(tipKey: MessageKey): string {
  return `<button type="button" class="sx-dash-pulse__kpi-info" data-tip="${sxaEscapeAttrTopLevel(translate(tipKey))}" data-i18n-data-tip="${tipKey}" aria-label="${sxaEscapeAttrTopLevel(translate('common.moreInfo'))}" data-i18n-aria-label="common.moreInfo"><img src="/icons/kpi-info.png" alt="" aria-hidden="true" /></button>`
}

function buildFilterBarHtml(): string {
  // Each filter is its own small pill + its own anchored combobox-style popover (title, a
  // chip/placeholder readout, a search box, and a checkbox list with an "All" row) — matching
  // the reference look. Combo popovers are rendered dynamically (see renderMiniPopover) so they
  // always reflect current selection; only the plain containers are baked in here.
  // Small up/down spinner picker for a Start/End time field — opened by clicking the field
  // itself (it's read-only; the spinner is the only way to adjust it).
  const timeSpinCol = (which: 'start' | 'end', unit: 'hh' | 'mm', value: string) => `
          <div class="sxa-time-spin__col">
            <button type="button" class="sxa-time-spin__btn" data-sxa-time-spin-step="${which}:${unit}:1" aria-label="Increase ${unit === 'hh' ? 'hour' : 'minute'}">
              <i class="fa-solid fa-chevron-up" aria-hidden="true"></i>
            </button>
            <div class="sxa-time-spin__val" data-sxa-time-spin-val="${which}:${unit}">${value}</div>
            <button type="button" class="sxa-time-spin__btn" data-sxa-time-spin-step="${which}:${unit}:-1" aria-label="Decrease ${unit === 'hh' ? 'hour' : 'minute'}">
              <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
            </button>
          </div>`
  const timeSpinHtml = (which: 'start' | 'end') => `
          <div class="sxa-time-spin" data-sxa-time-spin="${which}">
            ${timeSpinCol(which, 'hh', which === 'start' ? '00' : '23')}
            <div class="sxa-time-spin__sep">:</div>
            ${timeSpinCol(which, 'mm', which === 'start' ? '00' : '59')}
          </div>`

  const comboChip = (key: string, label: string, withBadge = false, msgKey?: MessageKey) => `
          <div class="sxa-chip" data-sxa-mini-chip="${key}">
            <span${msgKey ? ` data-i18n="${msgKey}"` : ''}>${label}</span>
            ${withBadge ? `<span class="sxa-count-badge" data-sxa-chip-badge="${key}" hidden>0</span>` : ''}
            <i class="fa-solid fa-chevron-down sxa-chip__chevron" aria-hidden="true"></i>
            <div class="sxa-mini-popover sxa-mini-popover--combo" data-sxa-mini-popover="${key}"></div>
          </div>`

  return `
      <div class="sxa-filter-bar">
        <div class="sxa-filter-top">
          <div class="sxa-filter-row sxa-filter-row--pills">
            ${comboChip('type', te('analytics.filter.type'), false, 'analytics.filter.type')}
            ${comboChip('assets', te('analytics.filter.assets'), true, 'analytics.filter.assets')}
            ${comboChip('side', te('analytics.filter.side'), true, 'analytics.filter.side')}
            ${comboChip('outcome', te('analytics.filter.outcome'), true, 'analytics.filter.outcome')}
            ${comboChip('tags', te('analytics.filter.tags'), false, 'analytics.filter.tags')}
            ${comboChip('session', te('analytics.filter.session'), true, 'analytics.filter.session')}
            ${comboChip('strategy', te('analytics.filter.strategy'), false, 'analytics.filter.strategy')}

            <div class="sxa-filter-row-break" aria-hidden="true"></div>

            ${comboChip('day', te('analytics.filter.day'), true, 'analytics.filter.day')}
            <div class="sxa-chip" data-sxa-mini-chip="time">
              <span data-i18n="analytics.filter.time">${te('analytics.filter.time')}</span>
              <i class="fa-solid fa-chevron-down sxa-chip__chevron" aria-hidden="true"></i>
              <div class="sxa-mini-popover sxa-mini-popover--time" data-sxa-mini-popover="time">
                <div class="sxa-time-row">
                  <div class="sxa-time-field">
                    <label class="sxa-time-field__label" data-i18n="analytics.start">${te('analytics.start')}</label>
                    <div class="sxa-time-field__wrap" data-sxa-time-spin-toggle="start">
                      <input class="sxa-time-field__input" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="00:00" data-sxa-fp-time-start value="00:00" readonly>
                    </div>
                    ${timeSpinHtml('start')}
                  </div>
                  <div class="sxa-time-row__sep">&ndash;</div>
                  <div class="sxa-time-field">
                    <label class="sxa-time-field__label" data-i18n="analytics.end">${te('analytics.end')}</label>
                    <div class="sxa-time-field__wrap" data-sxa-time-spin-toggle="end">
                      <input class="sxa-time-field__input" type="text" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="23:59" data-sxa-fp-time-end value="23:59" readonly>
                    </div>
                    ${timeSpinHtml('end')}
                  </div>
                </div>
              </div>
            </div>

            ${comboChip('timezone', te('analytics.filter.timezone'), false, 'analytics.filter.timezone')}

            <div class="sxa-chip" data-sxa-mini-chip="dateRange">
              <span data-i18n="analytics.filter.backtestingDate">${te('analytics.filter.backtestingDate')}</span>
              <i class="fa-solid fa-chevron-down sxa-chip__chevron" aria-hidden="true"></i>
              <div class="sxa-mini-popover sxa-mini-popover--date" data-sxa-mini-popover="dateRange"></div>
            </div>
          </div>

          <div class="sxa-filter-actions">
            <button type="button" class="sxa-apply-btn" data-sxa-filter-apply data-i18n="analytics.apply">${te('analytics.apply')}</button>
            <button type="button" class="sxa-export-btn sxa-export-btn--icon" data-sxa-export-csv title="${te('analytics.exportCsv')}" aria-label="${te('analytics.exportCsv')}" data-i18n-title="analytics.exportCsv" data-i18n-aria-label="analytics.exportCsv">
              <i class="fa-solid fa-download" aria-hidden="true"></i>
            </button>
          </div>
        </div>

        <div class="sxa-active-filters" data-sxa-active-filters hidden>
          <span class="sxa-active-filters__label" data-i18n="analytics.active">${te('analytics.active')}</span>
          <div class="sxa-active-filters__pills" data-sxa-active-pills></div>
          <div class="sxa-spacer"></div>
          <div class="sxa-clear-link" data-sxa-filter-clear>
            <i class="fa-regular fa-trash-can" aria-hidden="true"></i>
            <span data-i18n="analytics.clearFilters">${te('analytics.clearFilters')}</span>
          </div>
        </div>
      </div>`
}

/** The Monte Carlo part, shared with the new Analytics page. */
function monteCarloHtml(): string {
  return `
        <div class="sxa-section-title sxa-section-title--sim-header"><span data-i18n="analytics.montecarlo">${te('analytics.montecarlo')}</span> ${infoDot('analytics.tip.montecarlo')}</div>
        <div class="sxa-card" style="margin-bottom:20px;">
          <div class="sxa-mc-input-grid" data-sxa-mc-input-grid></div>
          <div style="position:relative;">
            <canvas data-sxa-mc-canvas style="margin-top:18px;"></canvas>
            <div class="sxa-mc-tooltip-panel" data-sxa-mc-tooltip></div>
          </div>
          <p class="sxa-mc-note" data-i18n="analytics.mc.chartNote">${te('analytics.mc.chartNote')}</p>
          <div class="sxa-section-title" style="margin:18px 0 10px;" data-i18n="analytics.simulationResults">${te('analytics.simulationResults')}</div>
          <div class="sxa-sim-stats sxa-sim-stats--wide" data-sxa-mc-stats></div>
        </div>
`
}

export function buildAnalyticsPageHtml(): string {
  return `
    <div class="sxa-analytics" data-sxa-root>
      <div class="sxa-tab-nav" data-sxa-main-tabs>
        <button type="button" class="sxa-tab-nav__btn sxa-tab-nav__btn--active" data-sxa-tab="performance">
          <i class="fa-solid fa-arrow-trend-up" aria-hidden="true"></i> <span data-i18n="analytics.tab.performance">${te('analytics.tab.performance')}</span>
        </button>
        <button type="button" class="sxa-tab-nav__btn" data-sxa-tab="drawdown">
          <i class="fa-solid fa-arrow-trend-down" aria-hidden="true"></i> <span data-i18n="analytics.tab.drawdown">${te('analytics.tab.drawdown')}</span>
        </button>
        <button type="button" class="sxa-tab-nav__btn" data-sxa-tab="simulation">
          <i class="fa-solid fa-dice" aria-hidden="true"></i> <span data-i18n="analytics.tab.simulation">${te('analytics.tab.simulation')}</span>
        </button>
      </div>

      ${buildFilterBarHtml()}

      <div class="sxa-tab-panel sxa-tab-panel--active" data-sxa-panel="performance">
        <div class="sxa-kpi-strip" data-sxa-kpi-strip></div>

        <div class="sxa-section-title">
          <span data-i18n="analytics.pnlOverTime">${te('analytics.pnlOverTime')}</span>
          ${infoDot('analytics.tip.pnlOverTime')}
          <div class="sxa-breakeven-box" style="margin-left:auto;">
            <div class="sxa-breakeven-box__label">
              ${infoDot('analytics.tip.breakevenThreshold')}
              <span data-i18n="analytics.breakevenThreshold">${te('analytics.breakevenThreshold')}</span>
            </div>
            <div class="sxa-breakeven-box__row">
              <input type="text" inputmode="decimal" class="sxa-breakeven-box__input" data-sxa-breakeven-input value="0.1" aria-label="${te('analytics.breakevenThresholdAria')}" data-i18n-aria-label="analytics.breakevenThresholdAria" />
              <button type="button" class="sxa-breakeven-box__submit" data-sxa-breakeven-submit data-i18n="analytics.submit">${te('analytics.submit')}</button>
            </div>
          </div>
          <div class="sxa-tab-row" data-sxa-granularity>
            <button type="button" class="sxa-tab-row__btn sxa-tab-row__btn--active" data-sxa-g="all" data-i18n="analytics.granularity.all">${te('analytics.granularity.all')}</button>
            <button type="button" class="sxa-tab-row__btn" data-sxa-g="day" data-i18n="analytics.granularity.day">${te('analytics.granularity.day')}</button>
            <button type="button" class="sxa-tab-row__btn" data-sxa-g="hour" data-i18n="analytics.granularity.hour1">${te('analytics.granularity.hour1')}</button>
            <button type="button" class="sxa-tab-row__btn" data-sxa-g="15min" data-i18n="analytics.granularity.min15">${te('analytics.granularity.min15')}</button>
          </div>
        </div>
        <div class="sxa-card" style="position:relative;">
          <canvas data-sxa-pnl-canvas></canvas>
          <div class="sxa-pnl-tooltip" data-sxa-pnl-tooltip></div>
        </div>
        <p class="sxa-mc-note" data-sxa-pnl-note></p>

        <div class="sxa-section-title" data-i18n="analytics.riskReward">${te('analytics.riskReward')}</div>
        <div class="sxa-grid-3">
          <div class="sxa-card sxa-rr-card">
            <svg class="sxa-rr-spark" data-sxa-spark-avgrr viewBox="0 0 200 60" preserveAspectRatio="none"></svg>
            <div class="sxa-rr-row">
              <div class="sxa-rr-item"><div class="sxa-rr-label"><span data-i18n="analytics.averageRR">${te('analytics.averageRR')}</span> ${infoDot('analytics.tip.averageRR')}</div><div class="sxa-rr-value" data-sxa-stat="avgrr">\u2013</div></div>
              <div class="sxa-rr-item"><div class="sxa-rr-label"><span data-i18n="analytics.maxRR">${te('analytics.maxRR')}</span> ${infoDot('analytics.tip.maxRR')}</div><div class="sxa-rr-value" data-sxa-stat="maxrr">\u2013</div></div>
            </div>
          </div>
          <div class="sxa-card">
            <div class="sxa-rr-label"><span data-i18n="analytics.averageRisk">${te('analytics.averageRisk')}</span> ${infoDot('analytics.tip.averageRisk')}</div>
            <div class="sxa-rr-value" data-sxa-stat="avgrisk" style="margin-top:6px;">\u2013</div>
            <div class="sxa-hint" data-sxa-stat="avgriskhint" data-i18n="analytics.tip.averageRisk">${te('analytics.tip.averageRisk')}</div>
          </div>
          <div class="sxa-card">
            <div class="sxa-rr-label"><span data-i18n="analytics.winRRvsLossRR">${te('analytics.winRRvsLossRR')}</span> ${infoDot('analytics.tip.winRRvsLossRR')}</div>
            <div class="sxa-rr-row" style="margin-top:6px;">
              <div class="sxa-rr-item"><div class="sxa-rr-label" data-i18n="analytics.outcome.wins">${te('analytics.outcome.wins')}</div><div class="sxa-rr-value" style="color:${GAIN};" data-sxa-stat="winrr">\u2013</div></div>
              <div class="sxa-rr-item"><div class="sxa-rr-label" data-i18n="analytics.outcome.losses">${te('analytics.outcome.losses')}</div><div class="sxa-rr-value" style="color:${LOSS};" data-sxa-stat="lossrr">\u2013</div></div>
            </div>
            <div class="sxa-hint" data-sxa-stat="payoffhint"></div>
          </div>
        </div>

        <div class="sxa-section-title">
          <span data-i18n="analytics.idealRR">${te('analytics.idealRR')}</span>
          ${infoDot('analytics.tip.idealRR')}
        </div>
        <div class="sxa-grid-3">
          <div class="sxa-card sxa-rr-card">
            <svg class="sxa-rr-spark" data-sxa-spark-idealrr viewBox="0 0 200 60" preserveAspectRatio="none"></svg>
            <div class="sxa-rr-label"><span data-i18n="analytics.idealAverageRR">${te('analytics.idealAverageRR')}</span> ${infoDot('analytics.tip.idealAverageRR')}</div>
            <div class="sxa-kpi-value" data-sxa-stat="idealavgrr" style="margin-top:6px;">\u2013</div>
            <div class="sxa-hint" data-sxa-stat="idealgap">&nbsp;</div>
          </div>
          <div class="sxa-card">
            <div class="sxa-rr-label"><span data-i18n="analytics.maxIdealRR">${te('analytics.maxIdealRR')}</span> ${infoDot('analytics.tip.maxIdealRR')}</div>
            <div class="sxa-kpi-value" data-sxa-stat="maxidealrr" style="margin-top:6px;">\u2013</div>
          </div>
          <div class="sxa-card">
            <div class="sxa-rr-label"><span data-i18n="analytics.couldHaveProfit">${te('analytics.couldHaveProfit')}</span> ${infoDot('analytics.tip.couldHaveProfit')}</div>
            <div class="sxa-kpi-value" data-sxa-stat="couldhaveprofit" style="margin-top:6px;">\u2013</div>
            <div class="sxa-hint" data-sxa-stat="couldhaveprofithint">&nbsp;</div>
          </div>
        </div>

        <div class="sxa-section-title">
          <span data-i18n="analytics.expectancyAndPf">${te('analytics.expectancyAndPf')}</span>
          ${infoDot('analytics.tip.expectancyAndPf')}
        </div>
        <div class="sxa-grid-2">
          <div class="sxa-card">
            <div class="sxa-card-head"><h3><span data-i18n="analytics.expectancyPerTrade">${te('analytics.expectancyPerTrade')}</span> ${infoDot('analytics.tip.expectancyPerTrade')}</h3></div>
            <div class="sxa-kpi-value" data-sxa-stat="expectancy">\u2013</div>
            <div class="sxa-exp-track"><div class="sxa-exp-seg-win" data-sxa-exp-win></div><div class="sxa-exp-seg-loss" data-sxa-exp-loss></div></div>
            <div class="sxa-exp-labels"><span class="sxa-win" data-sxa-exp-win-label>\u2013</span><span class="sxa-loss" data-sxa-exp-loss-label>\u2013</span></div>
            <div class="sxa-hint" data-sxa-exp-read></div>
          </div>
          <div class="sxa-card sxa-pf-card">
            <div>
              <div class="sxa-card-head" style="margin-bottom:6px;"><h3><span data-i18n="analytics.profitFactor">${te('analytics.profitFactor')}</span> ${infoDot('analytics.tip.profitFactor')}</h3></div>
              <div class="sxa-kpi-value" data-sxa-stat="pf">\u2013</div>
              <div class="sxa-hint" data-i18n="analytics.profitFactorHint">${te('analytics.profitFactorHint')}</div>
            </div>
            <div class="sxa-gauge-wrap"><svg width="110" height="110" viewBox="0 0 110 110" data-sxa-pf-gauge></svg></div>
          </div>
        </div>

        <div class="sxa-section-title" data-i18n="analytics.winnersAndLosers">${te('analytics.winnersAndLosers')}</div>
        <div class="sxa-grid-2">
          <div class="sxa-wl-card sxa-wl-card--win" data-sxa-winners-card></div>
          <div class="sxa-wl-card sxa-wl-card--loss" data-sxa-losers-card></div>
        </div>
        <div class="sxa-streak-strip" data-sxa-streak-strip></div>

        <div class="sxa-section-title" data-i18n="analytics.performanceBySide">${te('analytics.performanceBySide')}</div>
        <div class="sxa-grid-2" data-sxa-side-cards></div>

        <div class="sxa-section-title">
          <span data-i18n="analytics.performanceBySession">${te('analytics.performanceBySession')}</span>
          ${infoDot('analytics.tip.performanceBySession')}
        </div>
        <div class="sxa-grid-4" data-sxa-session-radars></div>
        <p class="sxa-mc-note" data-sxa-session-note></p>

        <div class="sxa-section-title">
          <span data-i18n="analytics.performanceByTime">${te('analytics.performanceByTime')}</span>
          ${infoDot('analytics.tip.performanceByTime')}
          <div class="sxa-chart-type-toggle" style="margin-left:auto;" data-sxa-time-chart-toggle role="group" aria-label="${te('analytics.chartStyle')}" data-i18n-aria-label="analytics.chartStyle">
            <button type="button" class="sxa-chart-type-toggle__btn sxa-chart-type-toggle__btn--active sx-dash-pulse__kpi-info" data-sxa-time-chart-type="bar" aria-label="${te('analytics.showAsBlocks')}" data-i18n-aria-label="analytics.showAsBlocks" data-tip="${te('analytics.showAsBlocks')}" data-i18n-data-tip="analytics.showAsBlocks" data-tip-variant="grey">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="1.5" y="8" width="3" height="6.5" rx="0.8" fill="currentColor"/><rect x="6.5" y="4" width="3" height="10.5" rx="0.8" fill="currentColor"/><rect x="11.5" y="1.5" width="3" height="13" rx="0.8" fill="currentColor"/></svg>
            </button>
            <button type="button" class="sxa-chart-type-toggle__btn sx-dash-pulse__kpi-info" data-sxa-time-chart-type="line" aria-label="${te('analytics.showAsLine')}" data-i18n-aria-label="analytics.showAsLine" data-tip="${te('analytics.showAsLine')}" data-i18n-data-tip="analytics.showAsLine" data-tip-variant="grey">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M1.5 12.5L5.5 7.5L9 10L14.5 2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.5" cy="7.5" r="1.2" fill="currentColor"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/></svg>
            </button>
          </div>
          <div class="sxa-metric-dd" data-sxa-metric-dd="time">
            <button type="button" class="sxa-metric-dd__btn" data-sxa-metric-dd-btn>
              <span data-sxa-metric-dd-label data-i18n="analytics.metric.pnl">${te('analytics.metric.pnl')}</span>
              <svg width="10" height="7" viewBox="0 0 10 7" fill="none"><path d="M1 1.5L5 5.5L9 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div class="sxa-metric-dd__menu" data-sxa-metric-dd-menu>
              <button type="button" class="sxa-metric-dd__item sxa-metric-dd__item--active" data-sxa-metric-dd-value="pnl" data-i18n="analytics.metric.pnl">${te('analytics.metric.pnl')}</button>
              <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="rr" data-i18n="analytics.metric.rr">${te('analytics.metric.rr')}</button>
              <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="pct" data-i18n="analytics.metric.pct">${te('analytics.metric.pct')}</button>
              <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="winrate" data-i18n="analytics.metric.winrate">${te('analytics.metric.winrate')}</button>
            </div>
          </div>
        </div>
        <div class="sxa-card" style="padding-left:8px;"><canvas data-sxa-time-bar-canvas></canvas></div>
        <p class="sxa-mc-note" data-sxa-time-note></p>

        <div class="sxa-section-title">
          <span data-i18n="analytics.performanceByDay">${te('analytics.performanceByDay')}</span>
          ${infoDot('analytics.tip.performanceByDay')}
          <div class="sxa-chart-type-toggle" style="margin-left:auto;" data-sxa-day-chart-toggle role="group" aria-label="${te('analytics.chartStyle')}" data-i18n-aria-label="analytics.chartStyle">
            <button type="button" class="sxa-chart-type-toggle__btn sxa-chart-type-toggle__btn--active sx-dash-pulse__kpi-info" data-sxa-day-chart-type="bar" aria-label="${te('analytics.showAsBlocks')}" data-i18n-aria-label="analytics.showAsBlocks" data-tip="${te('analytics.showAsBlocks')}" data-i18n-data-tip="analytics.showAsBlocks" data-tip-variant="grey">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="1.5" y="8" width="3" height="6.5" rx="0.8" fill="currentColor"/><rect x="6.5" y="4" width="3" height="10.5" rx="0.8" fill="currentColor"/><rect x="11.5" y="1.5" width="3" height="13" rx="0.8" fill="currentColor"/></svg>
            </button>
            <button type="button" class="sxa-chart-type-toggle__btn sx-dash-pulse__kpi-info" data-sxa-day-chart-type="line" aria-label="${te('analytics.showAsLine')}" data-i18n-aria-label="analytics.showAsLine" data-tip="${te('analytics.showAsLine')}" data-i18n-data-tip="analytics.showAsLine" data-tip-variant="grey">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M1.5 12.5L5.5 7.5L9 10L14.5 2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.5" cy="7.5" r="1.2" fill="currentColor"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/></svg>
            </button>
          </div>
          <div class="sxa-metric-dd" data-sxa-metric-dd="day">
            <button type="button" class="sxa-metric-dd__btn" data-sxa-metric-dd-btn>
              <span data-sxa-metric-dd-label data-i18n="analytics.metric.pnl">${te('analytics.metric.pnl')}</span>
              <svg width="10" height="7" viewBox="0 0 10 7" fill="none"><path d="M1 1.5L5 5.5L9 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div class="sxa-metric-dd__menu" data-sxa-metric-dd-menu>
              <button type="button" class="sxa-metric-dd__item sxa-metric-dd__item--active" data-sxa-metric-dd-value="pnl" data-i18n="analytics.metric.pnl">${te('analytics.metric.pnl')}</button>
              <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="rr" data-i18n="analytics.metric.rr">${te('analytics.metric.rr')}</button>
              <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="pct" data-i18n="analytics.metric.pct">${te('analytics.metric.pct')}</button>
              <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="winrate" data-i18n="analytics.metric.winrate">${te('analytics.metric.winrate')}</button>
            </div>
          </div>
        </div>
        <div class="sxa-card"><canvas data-sxa-day-bar-canvas></canvas></div>
        <p class="sxa-mc-note" data-sxa-day-note></p>

        <div class="sxa-section-title">
          <span data-i18n="analytics.performanceByMonth">${te('analytics.performanceByMonth')}</span>
          ${infoDot('analytics.tip.performanceByMonth')}
          <div class="sxa-tab-row" data-sxa-month-basis style="margin-left:auto;">
            <button type="button" class="sxa-tab-row__btn sxa-tab-row__btn--active" data-sxa-mb="initial" data-i18n="analytics.initialBalance">${te('analytics.initialBalance')}</button>
            <button type="button" class="sxa-tab-row__btn" data-sxa-mb="current" data-i18n="analytics.currentBalance">${te('analytics.currentBalance')}</button>
          </div>
        </div>
        <div class="sxa-card" style="overflow-x:auto;">
          <table class="sxa-month-grid" data-sxa-month-grid></table>
        </div>
        <p class="sxa-mc-note" data-sxa-month-note></p>

        <div class="sxa-section-title">
          <span data-i18n="analytics.performanceCalendar">${te('analytics.performanceCalendar')}</span>
          ${infoDot('analytics.tip.performanceCalendar')}
          <div style="margin-left:auto; display:flex; align-items:center; gap:10px;">
            <div class="sxa-metric-dd" data-sxa-metric-dd="cal">
              <button type="button" class="sxa-metric-dd__btn" data-sxa-metric-dd-btn>
                <span data-sxa-metric-dd-label data-i18n="analytics.metric.dollar">${te('analytics.metric.dollar')}</span>
                <svg width="10" height="7" viewBox="0 0 10 7" fill="none"><path d="M1 1.5L5 5.5L9 1.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </button>
              <div class="sxa-metric-dd__menu" data-sxa-metric-dd-menu>
                <button type="button" class="sxa-metric-dd__item sxa-metric-dd__item--active" data-sxa-metric-dd-value="dollar" data-i18n="analytics.metric.dollar">${te('analytics.metric.dollar')}</button>
                <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="pct" data-i18n="analytics.metric.pct">${te('analytics.metric.pct')}</button>
                <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="rr" data-i18n="analytics.metric.rr">${te('analytics.metric.rr')}</button>
                <button type="button" class="sxa-metric-dd__item" data-sxa-metric-dd-value="winrate" data-i18n="analytics.metric.winrate">${te('analytics.metric.winrate')}</button>
              </div>
            </div>
            <div class="sxa-tab-row" data-sxa-cal-basis>
              <button type="button" class="sxa-tab-row__btn sxa-tab-row__btn--active" data-sxa-cb="current" data-i18n="analytics.currentBalance">${te('analytics.currentBalance')}</button>
              <button type="button" class="sxa-tab-row__btn" data-sxa-cb="initial" data-i18n="analytics.initialBalance">${te('analytics.initialBalance')}</button>
            </div>
            <div class="sxa-tab-row" data-sxa-cal-view>
              <button type="button" class="sxa-tab-row__btn sxa-tab-row__btn--active" data-sxa-cv="month" data-i18n="analytics.view.month">${te('analytics.view.month')}</button>
              <button type="button" class="sxa-tab-row__btn" data-sxa-cv="year" data-i18n="analytics.view.year">${te('analytics.view.year')}</button>
            </div>
          </div>
        </div>
        <div class="sxa-card">
          <div class="sxa-cal-nav">
            <button type="button" class="sxa-cal-nav__btn" data-sxa-cal-prev aria-label="${te('analytics.prevPeriod')}" data-i18n-aria-label="analytics.prevPeriod">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.2 3.1 5.3 8l4.9 4.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div class="sxa-cal-label" data-sxa-cal-label></div>
            <button type="button" class="sxa-cal-nav__btn" data-sxa-cal-next aria-label="${te('analytics.nextPeriod')}" data-i18n-aria-label="analytics.nextPeriod">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.8 3.1 10.7 8l-4.9 4.9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
          </div>
          <div data-sxa-cal-container></div>
          <p class="sxa-mc-note" data-sxa-cal-read></p>
        </div>
      </div>

      <div class="sxa-tab-panel" data-sxa-panel="drawdown">
        <div class="sxa-section-title">
          <span data-i18n="analytics.drawdownOnEquity">${te('analytics.drawdownOnEquity')}</span>
          ${infoDot('analytics.tip.drawdownOnEquity')}
          <div style="margin-left:auto; display:flex; align-items:center; gap:14px; position:relative;">
            <a href="#" class="sxa-how-link" data-sxa-dd-how data-i18n="analytics.howThisWorks">${te('analytics.howThisWorks')}</a>
            <div class="sxa-how-popover" data-sxa-dd-how-popover hidden data-i18n="analytics.how.drawdown">${te('analytics.how.drawdown')}</div>
            <div class="sxa-tab-row" data-sxa-dd-unit>
              <button type="button" class="sxa-tab-row__btn sxa-tab-row__btn--active" data-sxa-dd-u="pct">%</button>
              <button type="button" class="sxa-tab-row__btn" data-sxa-dd-u="dollar">$</button>
            </div>
          </div>
        </div>
        <div class="sxa-card"><canvas data-sxa-drawdown-canvas></canvas></div>
        <p class="sxa-mc-note" data-i18n="analytics.dd.curveNote">${te('analytics.dd.curveNote')}</p>
        <div class="sxa-grid-4" data-sxa-drawdown-stats style="margin-top:14px;"></div>
        <div class="sxa-dd-episodes" data-sxa-dd-episodes></div>

        <div class="sxa-section-title"><span data-i18n="analytics.mae">${te('analytics.mae')}</span> ${infoDot('analytics.tip.mae')}</div>
        <div class="sxa-card">
          <canvas data-sxa-mae-canvas></canvas>
        </div>
        <p class="sxa-mc-note" data-sxa-mae-note></p>
        <div class="sxa-grid-4" data-sxa-mae-stats style="margin-top:14px;"></div>
        <div class="sxa-dd-episodes" data-sxa-mae-trades></div>
      </div>

      <div class="sxa-tab-panel" data-sxa-panel="simulation">
${monteCarloHtml()}
        <div class="sxa-section-title sxa-section-title--sim-header">
          <span data-i18n="analytics.rrSimulator">${te('analytics.rrSimulator')}</span>
          ${infoDot('analytics.tip.rrSimulator')}
          <a href="#" class="sxa-how-link" data-sxa-rr-how style="margin-left:auto;" data-i18n="analytics.howThisWorks">${te('analytics.howThisWorks')}</a>
        </div>
        <div class="sxa-card">
          <div class="sxa-heat-sub" data-i18n="analytics.rrSimulatorSub">${te('analytics.rrSimulatorSub')}</div>
          <div class="sxa-rr-chip-toolbar">
            <div class="sxa-rr-chip-row" data-sxa-rr-chip-row></div>
            <button type="button" class="sxa-run-btn" data-sxa-rr-run style="margin-left:auto;">${te('analytics.mc.startSimulation')}</button>
            <button type="button" class="sxa-run-btn" data-sxa-rr-add-new data-i18n="analytics.addNew">${te('analytics.addNew')}</button>
          </div>
          <canvas data-sxa-rr-multi-canvas></canvas>
          <div class="sxa-rr-best-line" data-sxa-rr-best-line></div>
          <div class="sxa-section-title" style="margin:18px 0 10px;" data-i18n="analytics.results">${te('analytics.results')}</div>
          <div style="overflow-x:auto;">
            <table class="sxa-rr-results-table" data-sxa-rr-results-table></table>
          </div>
        </div>

        <div class="sxa-section-title sxa-section-title--sim-header">
          <span data-i18n="analytics.slSimulator">${te('analytics.slSimulator')}</span>
          ${infoDot('analytics.tip.slSimulator')}
          <a href="#" class="sxa-how-link" data-sxa-sl-how style="margin-left:auto;" data-i18n="analytics.howThisWorks">${te('analytics.howThisWorks')}</a>
        </div>
        <div class="sxa-card">
          <div class="sxa-heat-sub" data-i18n="analytics.slSimulatorSub">${te('analytics.slSimulatorSub')}</div>
          <div class="sxa-rr-chip-toolbar">
            <div class="sxa-rr-chip-row" data-sxa-sl-chip-row></div>
            <button type="button" class="sxa-run-btn" data-sxa-sl-run style="margin-left:auto;">${te('analytics.mc.startSimulation')}</button>
            <button type="button" class="sxa-run-btn" data-sxa-sl-add-new data-i18n="analytics.addNew">${te('analytics.addNew')}</button>
          </div>
          <canvas data-sxa-sl-multi-canvas></canvas>
          <div class="sxa-rr-best-line" data-sxa-sl-best-line></div>
          <div class="sxa-hint" data-sxa-sl-coverage-hint style="margin-top:6px;">&nbsp;</div>
          <div class="sxa-section-title" style="margin:18px 0 10px;" data-i18n="analytics.results">${te('analytics.results')}</div>
          <div style="overflow-x:auto;">
            <table class="sxa-rr-results-table" data-sxa-sl-results-table></table>
          </div>
        </div>
      </div>
    </div>`
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ChartMap = Record<string, Chart<any, any, any>>

export function initAnalyticsPage(
  root: HTMLElement,
  opts: {
    getTrades: () => SxaTrade[]
    getStartingBalance: () => number
    /** Fired when the user picks an inner tab, so the host can mirror it in the URL. */
    onTabChange?: (tab: AnalyticsTabSegment) => void
  },
) {
  const charts: ChartMap = {}
  function destroyChart(key: string) {
    charts[key]?.destroy()
    delete charts[key]
  }

  let activeTag = '__all__'

  // Committed filter state. Side/Outcome/Session/Day use "empty set = no
  // restriction" semantics (matching the reference UI, where an option group
  // with nothing toggled just means "don't filter on this"). Type/Strategy have
  // no matching field on SxaTrade yet, so they're kept but don't narrow results.
  const filters = {
    side: new Set<SxaSideVal>(['long', 'short']),
    outcome: new Set<SxaOutcomeVal>(['wins', 'losses']),
    // Backtesting session ids (from the Sessions page, e.g. "aa", "ll") \u2014 not the
    // intraday market session (London/NY/Asia).
    session: new Set<string>(),
    day: new Set<number>(),
    timezone: 'Etc/UTC',
    timeStart: '00:00',
    timeEnd: '23:59',
    type: SXA_TYPE_VALUES[0] as string,
    strategy: SXA_STRATEGY_VALUES[0] as string,
    // `null` = "all assets, no restriction". Unlike side/outcome/session/day, assets needs a
    // way to represent "the user explicitly unchecked everything" too (which should show zero
    // trades) — a plain empty Set can't distinguish that from "nothing restricted yet", so an
    // explicit Set (even an empty one) always means "restrict to exactly these values".
    assets: null as Set<string> | null,
    // Backtesting Date range — start-of-day/end-of-day ms (local time) bounds, or `null` for
    // "no restriction" ("All time"). `dateFrom` set with `dateTo` still `null` means the user
    // has picked a start day but not finished the range yet.
    dateFrom: null as number | null,
    dateTo: null as number | null,
  }

  function resetFilters() {
    filters.side = new Set(['long', 'short'])
    filters.outcome = new Set(['wins', 'losses'])
    filters.session = new Set()
    filters.day = new Set()
    filters.timezone = 'Etc/UTC'
    filters.timeStart = '00:00'
    filters.timeEnd = '23:59'
    filters.type = SXA_TYPE_VALUES[0]
    filters.strategy = SXA_STRATEGY_VALUES[0]
    filters.assets = null
    filters.dateFrom = null
    filters.dateTo = null
    activeTag = '__all__'
  }

  function sxaTzParts(ms: number, tz: string): { hour: number; minute: number; day: number } {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).formatToParts(
        new Date(ms),
      )
      const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '00'
      const minuteStr = parts.find((p) => p.type === 'minute')?.value ?? '00'
      const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun'
      const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
      return { hour: parseInt(hourStr, 10) % 24, minute: parseInt(minuteStr, 10), day: dayMap[weekdayStr] ?? 0 }
    } catch {
      const d = new Date(ms)
      return { hour: d.getUTCHours(), minute: d.getUTCMinutes(), day: d.getUTCDay() }
    }
  }

  function timeStrToMinutes(s: string): number {
    const [h, m] = s.split(':').map((v) => parseInt(v, 10))
    return (h || 0) * 60 + (m || 0)
  }

  function passesTimeRange(hour: number, minute: number): boolean {
    const startMin = timeStrToMinutes(filters.timeStart)
    const endMin = timeStrToMinutes(filters.timeEnd)
    const cur = hour * 60 + minute
    if (startMin <= endMin) return cur >= startMin && cur <= endMin
    return cur >= startMin || cur <= endMin
  }

  function distinctAssets(): string[] {
    return Array.from(new Set(getAllTrades().map((t) => t.asset))).sort()
  }

  function distinctTags(): string[] {
    return Array.from(
      new Set(getAllTrades().map((t) => t.tag).filter((t): t is string => !!t)),
    ).sort()
  }

  // The user-named backtesting sessions (created on the Sessions page, e.g. "aa", "ll")
  // that actually have trades in them \u2014 keyed by sessionId, labelled by sessionName.
  function distinctSessions(): { value: string; label: string }[] {
    const byId = new Map<string, string>()
    for (const t of getAllTrades()) {
      if (t.sessionId && !byId.has(t.sessionId)) byId.set(t.sessionId, t.sessionName || t.sessionId)
    }
    return Array.from(byId, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
  }

  // Which month the Backtesting Date popover's mini calendar is currently showing (navigated
  // independently of any selection — starts on the selected/current month when opened).
  let datePickerMonth = new Date()

  let currentGranularity: 'all' | 'day' | 'hour' | '15min' = 'all'
  let timeMetric: 'pnl' | 'rr' | 'pct' | 'winrate' = 'pnl'
  let timeChartType: 'bar' | 'line' = 'bar'
  let dayChartType: 'bar' | 'line' = 'bar'
  let dayMetric: 'pnl' | 'rr' | 'pct' | 'winrate' = 'pnl'
  let monthBalanceBasis: 'initial' | 'current' = 'initial'
  let calView: 'month' | 'year' = 'month'
  let calMetric: 'dollar' | 'pct' | 'rr' | 'winrate' = 'dollar'
  let calBasis: 'current' | 'initial' = 'current'
  let calDate = new Date()
  let ddUnit: 'pct' | 'dollar' = 'pct'
  let mcSeed = 1
  let mcTooltipHovered = false
  // RR threshold that defines a "breakeven" trade: any trade whose Return (R) falls
  // within [-breakevenThresholdR, +breakevenThresholdR] counts as breakeven.
  let breakevenThresholdR = 0.1

  function mulberry32(seed: number) {
    return function () {
      seed |= 0
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  function getAllTrades(): SxaTrade[] {
    return opts.getTrades().slice().sort((a, b) => a.entryTimeMs - b.entryTimeMs)
  }

  function getFilteredTrades(): SxaTrade[] {
    const all = getAllTrades()
    return all.filter((t) => {
      if (activeTag !== '__all__' && activeTag !== '' && t.tag !== activeTag) return false

      const sideVal: SxaSideVal = t.side === 'Buy' ? 'long' : 'short'
      if (filters.side.size > 0 && !filters.side.has(sideVal)) return false

      const outcomeVal: SxaOutcomeVal = Math.abs(t.pnl) < 1 ? 'breakeven' : t.pnl > 0 ? 'wins' : 'losses'
      if (filters.outcome.size > 0 && !filters.outcome.has(outcomeVal)) return false

      if (filters.assets !== null && !filters.assets.has(t.asset)) return false

      if (filters.dateFrom !== null && t.entryTimeMs < filters.dateFrom) return false
      if (filters.dateTo !== null && t.entryTimeMs > filters.dateTo) return false

      const { hour, minute, day } = sxaTzParts(t.entryTimeMs, filters.timezone)
      if (filters.day.size > 0 && !filters.day.has(day)) return false
      if (!passesTimeRange(hour, minute)) return false
      if (filters.session.size > 0 && !filters.session.has(t.sessionId)) return false

      // Type / Strategy have no matching field on SxaTrade yet, so they don't
      // narrow results below \u2014 see the note above the option lists.
      return true
    })
  }

  function escapeAttr(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  }

  // Custom-styled replacement for window.prompt(), used by the RR simulator and Stop Loss
  // Simulator "+ Add new" buttons so the input dialog matches the app's own look instead of
  // the browser's native prompt box. Resolves with the parsed number, or null if cancelled.
  function showSxaNumberPrompt(opts: { label: string; placeholder?: string }): Promise<number | null> {
    return new Promise((resolve) => {
      const overlay = document.createElement('div')
      overlay.className = 'sxa-prompt-modal'
      overlay.innerHTML = `
        <button type="button" class="sxa-prompt-modal__backdrop" aria-label="${escapeAttr(translate('common.close'))}"></button>
        <div class="sxa-prompt-modal__panel" role="dialog" aria-modal="true">
          <label class="sxa-prompt-modal__label" for="sxa-prompt-modal-input">${escapeAttr(opts.label)}</label>
          <input id="sxa-prompt-modal-input" type="number" step="any" inputmode="decimal" class="sxa-prompt-modal__input" placeholder="${escapeAttr(opts.placeholder ?? '')}" />
          <div class="sxa-prompt-modal__actions">
            <button type="button" class="sxa-prompt-modal__btn sxa-prompt-modal__btn--primary" data-sxa-prompt-ok>${te('common.ok')}</button>
            <button type="button" class="sxa-prompt-modal__btn sxa-prompt-modal__btn--secondary" data-sxa-prompt-cancel>${te('common.cancel')}</button>
          </div>
        </div>`
      // Mount inside the .sxa-analytics scope (not document.body) so the panel inherits the
      // theme's CSS custom properties, including dark-mode overrides.
      const mountHost = root.querySelector<HTMLElement>('[data-sxa-root]') ?? root
      mountHost.append(overlay)
      const input = overlay.querySelector<HTMLInputElement>('.sxa-prompt-modal__input')!

      let settled = false
      const cleanup = (val: number | null) => {
        if (settled) return
        settled = true
        document.removeEventListener('keydown', onKey, true)
        overlay.remove()
        resolve(val)
      }
      const submit = () => {
        const v = parseFloat(input.value)
        cleanup(Number.isFinite(v) ? v : null)
      }
      const onKey = (ke: KeyboardEvent) => {
        if (ke.key === 'Enter') {
          ke.preventDefault()
          submit()
        } else if (ke.key === 'Escape') {
          ke.preventDefault()
          cleanup(null)
        }
      }
      document.addEventListener('keydown', onKey, true)
      overlay.querySelector('[data-sxa-prompt-ok]')?.addEventListener('click', submit)
      overlay.querySelector('[data-sxa-prompt-cancel]')?.addEventListener('click', () => cleanup(null))
      overlay.querySelector('.sxa-prompt-modal__backdrop')?.addEventListener('click', () => cleanup(null))
      requestAnimationFrame(() => input.focus())
    })
  }

  function sxaFmtShortDate(ms: number): string {
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  }

  function startOfDayMs(y: number, m: number, d: number): number {
    return new Date(y, m, d, 0, 0, 0, 0).getTime()
  }

  function endOfDayMs(y: number, m: number, d: number): number {
    return new Date(y, m, d, 23, 59, 59, 999).getTime()
  }

  // Renders the Backtesting Date popover: a readout (placeholder/selected-range chip) plus a
  // single-month calendar grid. Click a day to start a range, click a second day to complete
  // it (order doesn't matter — it's normalized to earliest/latest); clicking again after a
  // complete range starts a brand new selection.
  function renderDateRangePopover() {
    const panel = root.querySelector<HTMLElement>('[data-sxa-mini-popover="dateRange"]')
    if (!panel) return
    const { dateFrom, dateTo } = filters
    const hasRange = dateFrom !== null

    const chipHtml = hasRange
      ? `<span class="sxa-mp-chip" data-sxa-date-clear>${escapeAttr(dateTo !== null ? `${sxaFmtShortDate(dateFrom!)} \u2013 ${sxaFmtShortDate(dateTo)}` : sxaFmtShortDate(dateFrom!))}<i class="fa-solid fa-xmark" aria-hidden="true"></i></span>`
      : `<span class="sxa-mp-placeholder">${te('analytics.selectDateRange')}</span>`

    const year = datePickerMonth.getFullYear()
    const month = datePickerMonth.getMonth()
    const monthLabel = datePickerMonth.toLocaleDateString(undefined, { month: 'long' })
    const firstWeekday = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const daysInPrevMonth = new Date(year, month, 0).getDate()
    const today = new Date()
    const todayKey = startOfDayMs(today.getFullYear(), today.getMonth(), today.getDate())

    const cells: { label: number; ms: number; outside: boolean }[] = []
    for (let i = firstWeekday - 1; i >= 0; i--) cells.push({ label: daysInPrevMonth - i, ms: startOfDayMs(year, month - 1, daysInPrevMonth - i), outside: true })
    for (let d = 1; d <= daysInMonth; d++) cells.push({ label: d, ms: startOfDayMs(year, month, d), outside: false })
    for (let d = 1; cells.length % 7 !== 0; d++) cells.push({ label: d, ms: startOfDayMs(year, month + 1, d), outside: true })

    // `dateTo` is stored as an end-of-day timestamp (23:59:59.999) for filtering purposes, but
    // every calendar cell's `ms` is start-of-day — normalize dateTo back to start-of-day here
    // purely for same-day comparisons against cells.
    const dateToDayKey =
      dateTo !== null ? (() => {
        const d = new Date(dateTo)
        return startOfDayMs(d.getFullYear(), d.getMonth(), d.getDate())
      })() : null

    const dayCellHtml = (cell: (typeof cells)[number]) => {
      const isToday = cell.ms === todayKey
      const isStart = dateFrom !== null && cell.ms === dateFrom
      const isEnd = dateToDayKey !== null && cell.ms === dateToDayKey
      const inRange = dateFrom !== null && dateToDayKey !== null && cell.ms > dateFrom && cell.ms < dateToDayKey
      const classes = ['sxa-cal-day']
      if (cell.outside) classes.push('sxa-cal-day--outside')
      if (isToday) classes.push('sxa-cal-day--today')
      if (isStart || isEnd) classes.push('sxa-cal-day--selected')
      if (inRange) classes.push('sxa-cal-day--in-range')
      return `<button type="button" class="${classes.join(' ')}" data-sxa-cal-day="${cell.ms}">${cell.label}</button>`
    }

    panel.innerHTML = `
      <div class="sxa-mp-title">${te('analytics.backtestingDateFilter')}</div>
      <div class="sxa-mp-select sxa-mp-select--static">
        <div class="sxa-mp-select-chips">${chipHtml}</div>
        <i class="fa-regular fa-calendar" aria-hidden="true"></i>
      </div>
      <div class="sxa-cal">
        <div class="sxa-cal__nav">
          <button type="button" class="sxa-cal__nav-btn" data-sxa-cal-prev aria-label="${escapeAttr(translate('analytics.previousMonth'))}"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button>
          <div class="sxa-cal__nav-label">${escapeAttr(monthLabel)} ${year}</div>
          <button type="button" class="sxa-cal__nav-btn" data-sxa-cal-next aria-label="${escapeAttr(translate('analytics.nextMonth'))}"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
        </div>
        <div class="sxa-cal__weekdays">
          ${sxaNarrowWeekdaysSunFirst().map((w) => `<span>${w}</span>`).join('')}
        </div>
        <div class="sxa-cal__grid">
          ${cells.map(dayCellHtml).join('')}
        </div>
      </div>`
  }

  // ---------- Filter bar: combobox-style popovers (title + readout box + search + checkbox
  // list with an "All" row) shared by every filter chip except Time (a plain time-range input). ----------
  type SxaComboKey = 'assets' | 'tags' | 'type' | 'strategy' | 'timezone' | 'side' | 'outcome' | 'session' | 'day'

  // Tags/Type/Strategy/Timezone are single-value fields: picking one option replaces the whole
  // selection instead of toggling membership. The rest (Assets/Side/Outcome/Session/Day) are
  // real multi-selects with their own dedicated "All" row to reset the group in one click.
  const SXA_COMBO_ALL_ROW = new Set<SxaComboKey>(['assets', 'side', 'outcome', 'session', 'day'])
  // Timezone is a plain single-choice list (no checkboxes, no removable chip) — picking a row
  // immediately applies it and collapses the popover, like a native <select>.
  const SXA_COMBO_SELECT_STYLE = new Set<SxaComboKey>(['timezone'])
  // Two-level popover: opening a filter chip first shows just the title + readout box
  // (collapsed); clicking that readout box expands it to reveal the search box + option list.
  const comboExpanded = new Set<SxaComboKey>()
  const SXA_COMBO_TITLE_KEYS: Record<SxaComboKey, MessageKey> = {
    assets: 'analytics.filter.assets',
    tags: 'analytics.filter.tags',
    type: 'analytics.filter.type',
    strategy: 'analytics.filter.strategy',
    timezone: 'analytics.filter.timezone',
    side: 'analytics.filter.side',
    outcome: 'analytics.filter.outcome',
    session: 'analytics.filter.session',
    day: 'analytics.filter.day',
  }

  // Parses/clamps whatever the user typed in a Start/End time field into a valid "HH:MM"
  // (24h), falling back to the given default when the text doesn't resemble a time at all.
  function normalizeTimeFieldValue(raw: string, fallback: string): string {
    const m = raw.trim().match(/^(\d{1,2}):?(\d{0,2})$/)
    if (!m) return fallback
    let hh = parseInt(m[1] || '0', 10)
    let mm = m[2] ? parseInt(m[2], 10) : 0
    if (Number.isNaN(hh) || hh > 23) hh = Math.min(hh || 0, 23)
    if (Number.isNaN(mm) || mm > 59) mm = Math.min(mm || 0, 59)
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
  }

  function comboOptionsFor(key: SxaComboKey): { value: string; label: string }[] {
    switch (key) {
      case 'assets':
        return distinctAssets().map((a) => ({ value: a, label: a }))
      case 'tags':
        return ['__all__', ...distinctTags()].map((t) => ({ value: t, label: t === '__all__' ? translate('common.all') : t }))
      case 'type':
        return sxaTypeOpts()
      case 'strategy':
        return sxaStrategyOpts()
      case 'timezone':
        return TIME_ZONES.map((z) => ({ value: z.value, label: `${timeZoneOffset(z.value)}${z.city}` }))
      case 'side':
        return sxaSideOpts()
      case 'outcome':
        return sxaOutcomeOpts()
      case 'session':
        return distinctSessions()
      case 'day':
        return sxaDayOpts().map((o) => ({ value: String(o.value), label: o.label }))
    }
  }

  function comboSelectedFor(key: SxaComboKey): Set<string> {
    switch (key) {
      case 'assets':
        return filters.assets === null ? new Set(distinctAssets()) : filters.assets
      case 'tags':
        return activeTag ? new Set([activeTag]) : new Set()
      case 'type':
        return filters.type ? new Set([filters.type]) : new Set()
      case 'strategy':
        return filters.strategy ? new Set([filters.strategy]) : new Set()
      case 'timezone':
        return new Set([filters.timezone])
      case 'side':
        return filters.side
      case 'outcome':
        return filters.outcome
      case 'session':
        return filters.session
      case 'day':
        return new Set(Array.from(filters.day).map(String))
    }
  }

  function renderMiniPopover(key: SxaComboKey) {
    const panel = root.querySelector<HTMLElement>(`[data-sxa-mini-popover="${key}"]`)
    if (!panel) return
    const options = comboOptionsFor(key)
    const title = translate(SXA_COMBO_TITLE_KEYS[key])
    if (!options.length) {
      panel.innerHTML = `<div class="sxa-mp-title">${escapeAttr(translate('analytics.mp.title', { label: title }))}</div><div class="sxa-filter-empty">${escapeAttr(translate('analytics.mp.empty', { label: title }))}</div>`
      return
    }
    const selected = comboSelectedFor(key)
    const showAllRow = SXA_COMBO_ALL_ROW.has(key)
    const selectStyle = SXA_COMBO_SELECT_STYLE.has(key)
    const expanded = comboExpanded.has(key)
    // Whatever is currently selected shows as a chip in the readout box — including the
    // sentinel/default value (e.g. "All" itself), matching the reference UI.
    const chipValues = Array.from(selected)
    const allChecked = showAllRow && selected.size === options.length

    // Timezone's readout is a removable chip too — clicking its 'x' resets back to the UTC
    // default (there's always exactly one timezone in effect, so "removed" really means "back
    // to the default" rather than "nothing selected"). Multi-select groups collapse down to a
    // single "All" chip once every option is checked, instead of listing each one out.
    const chipsHtml = allChecked
      ? `<span class="sxa-mp-chip" data-sxa-mp-chip-rm="__all__" data-sxa-mp-chip-key="${key}">${escapeAttr(translate('common.all'))}<i class="fa-solid fa-xmark" aria-hidden="true"></i></span>`
      : chipValues.length
        ? chipValues
            .map((v) => {
              const label = options.find((o) => o.value === v)?.label ?? v
              return `<span class="sxa-mp-chip" data-sxa-mp-chip-rm="${escapeAttr(v)}" data-sxa-mp-chip-key="${key}">${escapeAttr(label)}<i class="fa-solid fa-xmark" aria-hidden="true"></i></span>`
            })
            .join('')
        : `<span class="sxa-mp-placeholder">${escapeAttr(translate('analytics.mp.placeholder', { label: title }))}</span>`

    const rowHtml = (value: string, label: string, checked: boolean) =>
      selectStyle
        ? `<label class="sxa-mp-opt sxa-mp-opt--plain${checked ? ' sxa-mp-opt--selected' : ''}" data-sxa-mp-row data-sxa-mp-key="${key}" data-sxa-mp-val="${escapeAttr(value)}" data-sxa-mp-text="${escapeAttr(label.toLowerCase())}">
        <span>${escapeAttr(label)}</span>
        ${checked ? '<i class="fa-solid fa-check" aria-hidden="true"></i>' : ''}
      </label>`
        : `<label class="sxa-mp-opt${checked ? ' sxa-mp-opt--selected' : ''}" data-sxa-mp-row data-sxa-mp-key="${key}" data-sxa-mp-val="${escapeAttr(value)}" data-sxa-mp-text="${escapeAttr(label.toLowerCase())}">
        <span class="sxa-mp-checkbox${checked ? ' sxa-mp-checkbox--checked' : ''}"><i class="fa-solid fa-check" aria-hidden="true"></i></span>
        <span>${escapeAttr(label)}</span>
      </label>`

    // Level 1: title + readout box only. Level 2 (search + option list) only renders once the
    // readout box itself has been clicked — a second, nested level within the same popover.
    panel.innerHTML = `
      <div class="sxa-mp-title">${escapeAttr(translate('analytics.mp.title', { label: title }))}</div>
      <div class="sxa-mp-select${expanded ? ' sxa-mp-select--open' : ''}" data-sxa-mp-select data-sxa-mp-key="${key}">
        <div class="sxa-mp-select-chips">${chipsHtml}</div>
        <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
      </div>
      ${
        expanded
          ? `<div class="sxa-mp-search">
        ${
          showAllRow
            ? `<label class="sxa-mp-opt-all-inline${allChecked ? ' sxa-mp-opt-all-inline--selected' : ''}" data-sxa-mp-all data-sxa-mp-key="${key}">
                 <span class="sxa-mp-checkbox${allChecked ? ' sxa-mp-checkbox--checked' : ''}"><i class="fa-solid fa-check" aria-hidden="true"></i></span>
               </label>`
            : ''
        }
        <input type="text" class="sxa-mp-search-input" placeholder="${escapeAttr(translate('common.searchEllipsis'))}" data-sxa-mp-search="${key}">
        <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
      </div>
      <div class="sxa-mp-list" data-sxa-mp-list="${key}">
        ${options.map((o) => rowHtml(o.value, o.label, selected.has(o.value))).join('')}
      </div>`
          : ''
      }`
  }

  function comboToggleValue(key: SxaComboKey, value: string, nowSelected: boolean) {
    // Tags/Type/Strategy can be unchecked down to "nothing selected" (empty string / no active
    // tag) — that's a distinct, removable state from explicitly picking "All", and functions
    // exactly the same as "All" for filtering purposes (see the checks that use it below).
    if (key === 'tags') {
      activeTag = nowSelected ? value : ''
      return
    }
    if (key === 'type') {
      filters.type = nowSelected ? value : ''
      return
    }
    if (key === 'strategy') {
      filters.strategy = nowSelected ? value : ''
      return
    }
    if (key === 'timezone') {
      // Timezone always needs exactly one value in effect: picking a row sets it, and removing
      // the chip (or unchecking the active row) resets it back to the UTC default rather than
      // leaving nothing selected.
      filters.timezone = nowSelected ? value : 'Etc/UTC'
      return
    }
    if (key === 'assets') {
      // Start from the explicit set (or a fully-populated one if we were at "all"), apply the
      // toggle, then only collapse back to `null` ("all") if that leaves every asset checked —
      // an explicit empty set (the user unchecked the last one) is a real, distinct state that
      // should filter down to zero trades, not silently bounce back to "all".
      const next = filters.assets === null ? new Set(distinctAssets()) : new Set(filters.assets)
      nowSelected ? next.add(value) : next.delete(value)
      filters.assets = next.size === distinctAssets().length ? null : next
      return
    }
    if (key === 'side') {
      nowSelected ? filters.side.add(value as SxaSideVal) : filters.side.delete(value as SxaSideVal)
      return
    }
    if (key === 'outcome') {
      nowSelected ? filters.outcome.add(value as SxaOutcomeVal) : filters.outcome.delete(value as SxaOutcomeVal)
      return
    }
    if (key === 'session') {
      nowSelected ? filters.session.add(value) : filters.session.delete(value)
      return
    }
    if (key === 'day') {
      const n = parseInt(value, 10)
      nowSelected ? filters.day.add(n) : filters.day.delete(n)
    }
  }

  // The "All" row is a real toggle, not a one-way reset: clicking it while everything is
  // already selected unchecks the whole group; clicking it while anything is unchecked selects
  // every option. (For Assets specifically, "unchecked" is a real, distinct state — see the
  // filters.assets comment above — so toggling it off correctly shows zero trades.)
  function comboResetAll(key: SxaComboKey) {
    const options = comboOptionsFor(key)
    const currentlyAll = comboSelectedFor(key).size === options.length
    if (key === 'assets') filters.assets = currentlyAll ? new Set() : null
    else if (key === 'side') filters.side = currentlyAll ? new Set() : new Set(sxaSideOpts().map((o) => o.value))
    else if (key === 'outcome') filters.outcome = currentlyAll ? new Set() : new Set(sxaOutcomeOpts().map((o) => o.value))
    else if (key === 'session') filters.session = currentlyAll ? new Set() : new Set(distinctSessions().map((o) => o.value))
    else if (key === 'day') filters.day = currentlyAll ? new Set() : new Set(sxaDayOpts().map((o) => o.value))
  }

  function closeAllPopovers() {
    root.querySelectorAll<HTMLElement>('.sxa-mini-popover').forEach((p) => p.classList.remove('sxa-popover--open'))
    root.querySelectorAll<HTMLElement>('.sxa-time-spin').forEach((p) => p.classList.remove('sxa-time-spin--open'))
    root.querySelectorAll<HTMLElement>('.sxa-metric-dd__menu').forEach((p) => p.classList.remove('sxa-popover--open'))
  }

  // Reflects filters.timeStart/timeEnd into the Start/End spin picker's hour/minute readouts.
  function syncTimeSpinDisplay() {
    const parts: [('start' | 'end'), string][] = [
      ['start', filters.timeStart],
      ['end', filters.timeEnd],
    ]
    for (const [which, val] of parts) {
      const [hh, mm] = val.split(':')
      const hhEl = root.querySelector<HTMLElement>(`[data-sxa-time-spin-val="${which}:hh"]`)
      if (hhEl) hhEl.textContent = hh ?? '00'
      const mmEl = root.querySelector<HTMLElement>(`[data-sxa-time-spin-val="${which}:mm"]`)
      if (mmEl) mmEl.textContent = mm ?? '00'
    }
  }

  function syncFilterPopoverSelects() {
    const timeStart = root.querySelector<HTMLInputElement>('[data-sxa-fp-time-start]')
    if (timeStart) timeStart.value = filters.timeStart
    const timeEnd = root.querySelector<HTMLInputElement>('[data-sxa-fp-time-end]')
    if (timeEnd) timeEnd.value = filters.timeEnd
    syncTimeSpinDisplay()
  }

  // Nudges a Start/End time field's hour or minute up/down by one (wrapping 23→0 / 59→0 etc.)
  // via the spin picker's chevron buttons, keeping the read-only text input and filters synced.
  function stepTimeField(which: 'start' | 'end', unit: 'hh' | 'mm', delta: number) {
    const current = which === 'start' ? filters.timeStart : filters.timeEnd
    const [hStr, mStr] = current.split(':')
    let hh = parseInt(hStr, 10) || 0
    let mm = parseInt(mStr, 10) || 0
    if (unit === 'hh') hh = (hh + delta + 24) % 24
    else mm = (mm + delta + 60) % 60
    const next = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
    if (which === 'start') filters.timeStart = next
    else filters.timeEnd = next
    const input = root.querySelector<HTMLInputElement>(`[data-sxa-fp-time-${which}]`)
    if (input) input.value = next
    syncTimeSpinDisplay()
    renderAll()
  }

  // Multi-select groups (Side/Outcome/Session/Day) render one removable chip per selected
  // value instead of one combined "Long, Short ×" chip \u2014 each chip still visually clusters
  // with its own filter type since they're rendered together, back to back, in a tight group.
  function syncActiveFiltersUi() {
    const groups: { key: string; opts: { value: string; label: string }[]; selected: Set<string> }[] = [
      // Assets always shows its full current selection in the Active row \u2014 every asset when
      // `null` ("All"), or just the explicitly chosen subset otherwise.
      { key: 'assets', opts: distinctAssets().map((a) => ({ value: a, label: a })), selected: filters.assets === null ? new Set(distinctAssets()) : filters.assets },
      { key: 'side', opts: sxaSideOpts(), selected: filters.side },
      { key: 'outcome', opts: sxaOutcomeOpts(), selected: filters.outcome },
      { key: 'session', opts: distinctSessions(), selected: filters.session },
      {
        key: 'day',
        opts: sxaDayOpts().map((o) => ({ value: String(o.value), label: o.label })),
        selected: new Set(Array.from(filters.day).map(String)),
      },
    ]
    const groupHtml = groups
      .filter((g) => g.selected.size > 0)
      .map((g) => {
        const items = g.opts
          .filter((o) => g.selected.has(o.value))
          .map(
            (o) =>
              `<span class="sxa-active-group__item" data-sxa-active-pill-group="${g.key}" data-sxa-active-pill-value="${escapeAttr(o.value)}">${escapeAttr(o.label)}<span class="sxa-active-pill__rm" data-sxa-active-pill-rm="${g.key}" data-sxa-active-pill-rm-value="${escapeAttr(o.value)}">\u2715</span></span>`,
          )
          .join('')
        return `<span class="sxa-active-group">${items}</span>`
      })

    // Type / Strategy / Timezone / Time / Backtesting Date each get their own badge chip in the
    // toolbar now, but once a non-default value is chosen it also shows up here as a single
    // active-filter summary pill (there's only ever one value in effect for these, so removing
    // it always clears the whole thing).
    const singlePills: { key: string; text: string }[] = []
    if (filters.type && filters.type !== SXA_TYPE_VALUES[0]) {
      const key = SXA_TYPE_KEYS[filters.type]
      singlePills.push({ key: 'type', text: key ? translate(key) : filters.type })
    }
    if (filters.strategy && filters.strategy !== SXA_STRATEGY_VALUES[0]) {
      const key = SXA_STRATEGY_KEYS[filters.strategy]
      singlePills.push({ key: 'strategy', text: key ? translate(key) : filters.strategy })
    }
    if (filters.timezone !== 'Etc/UTC') {
      const zone = TIME_ZONES.find((z) => z.value === filters.timezone)
      singlePills.push({ key: 'timezone', text: zone ? `${timeZoneOffset(zone.value)}${zone.city}` : filters.timezone })
    }
    if (filters.timeStart !== '00:00' || filters.timeEnd !== '23:59') singlePills.push({ key: 'time', text: `${filters.timeStart} \u2013 ${filters.timeEnd}` })
    if (filters.dateFrom !== null) {
      singlePills.push({
        key: 'dateRange',
        text: filters.dateTo !== null ? `${sxaFmtShortDate(filters.dateFrom)} \u2013 ${sxaFmtShortDate(filters.dateTo)}` : sxaFmtShortDate(filters.dateFrom),
      })
    }
    const singleHtml = singlePills.map(
      (p) => `<span class="sxa-active-pill" data-sxa-active-pill-group="${p.key}">${escapeAttr(p.text)}<span class="sxa-active-pill__rm" data-sxa-active-pill-rm="${p.key}">\u2715</span></span>`,
    )

    // Assets/Side/Outcome/Session/Day each show their selection count as a small badge right
    // on their own toolbar chip (e.g. "Side 2"), instead of one combined "Filters" badge.
    const setBadge = (key: string, count: number) => {
      const el = root.querySelector<HTMLElement>(`[data-sxa-chip-badge="${key}"]`)
      if (!el) return
      el.textContent = String(count)
      el.hidden = count === 0
    }
    setBadge('assets', filters.assets === null ? 0 : filters.assets.size)
    setBadge('side', filters.side.size)
    setBadge('outcome', filters.outcome.size)
    setBadge('session', filters.session.size)
    setBadge('day', filters.day.size)

    const row = root.querySelector<HTMLElement>('[data-sxa-active-filters]')
    const container = root.querySelector<HTMLElement>('[data-sxa-active-pills]')
    if (!row || !container) return
    const allHtml = [...groupHtml, ...singleHtml]
    if (!allHtml.length) {
      row.hidden = true
      return
    }
    row.hidden = false
    container.innerHTML = allHtml.join('')
  }

  // Removes a single value out of a multi-select filter group (Assets/Side/Outcome/Session/Day)
  // without touching the rest of that group's selection.
  function removeSingleFilterValue(group: string, value: string) {
    if (group === 'assets') comboToggleValue('assets', value, false)
    else if (group === 'side') filters.side.delete(value as SxaSideVal)
    else if (group === 'outcome') filters.outcome.delete(value as SxaOutcomeVal)
    else if (group === 'session') filters.session.delete(value)
    else if (group === 'day') filters.day.delete(parseInt(value, 10))
  }

  function clearFilterGroup(group: string) {
    if (group === 'assets') filters.assets = null
    else if (group === 'side') filters.side.clear()
    else if (group === 'outcome') filters.outcome.clear()
    else if (group === 'session') filters.session.clear()
    else if (group === 'day') filters.day.clear()
    else if (group === 'type') filters.type = SXA_TYPE_VALUES[0]
    else if (group === 'strategy') filters.strategy = SXA_STRATEGY_VALUES[0]
    else if (group === 'timezone') filters.timezone = 'Etc/UTC'
    else if (group === 'time') {
      filters.timeStart = '00:00'
      filters.timeEnd = '23:59'
    } else if (group === 'dateRange') {
      filters.dateFrom = null
      filters.dateTo = null
    }
  }

  function syncFilterBarUi() {
    syncFilterPopoverSelects()
    syncActiveFiltersUi()
  }

  function applyBreakevenThreshold() {
    const input = root.querySelector<HTMLInputElement>('[data-sxa-breakeven-input]')
    if (!input) return
    const parsed = parseFloat(input.value)
    breakevenThresholdR = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0.1
    input.value = String(breakevenThresholdR)
    renderKPIs(getFilteredTrades())
  }

  function renderKPIs(trades: SxaTrade[]) {
    const totalPnl = trades.reduce((s, t) => s + t.pnl, 0)
    const startingBalance = opts.getStartingBalance()
    const balance = startingBalance + totalPnl
    const wins = trades.filter((t) => t.pnl > 0)
    const losses = trades.filter((t) => t.pnl < 0)
    const winRate = trades.length ? (wins.length / trades.length) * 100 : 0
    const avgDurationMin = trades.length ? trades.reduce((s, t) => s + t.durationMin, 0) / trades.length : 0
    const breakeven = trades.filter((t) => (t.returnR != null ? Math.abs(t.returnR) <= breakevenThresholdR : Math.abs(t.pnl) < 1)).length

    const items: [string, string, string, string | null, string, string][] = [
      [
        translate('analytics.kpi.totalPnl'),
        fmtMoney(totalPnl),
        totalPnl >= 0 ? 'sxa-gain' : 'sxa-loss',
        startingBalance > 0 ? `${((totalPnl / startingBalance) * 100).toFixed(2)}%` : null,
        translate('analytics.kpi.totalPnl.tip'),
        totalPnl >= 0 ? 'sxa-gain' : 'sxa-loss',
      ],
      [
        translate('analytics.kpi.accountBalance'),
        `$${balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        '',
        null,
        translate('analytics.kpi.accountBalance.tip'),
        '',
      ],
      [
        translate('analytics.kpi.winRate'),
        `${winRate.toFixed(0)}%`,
        winRate > 50 ? 'sxa-gain' : winRate < 50 ? 'sxa-loss' : '',
        trades.length ? translate('analytics.kpi.winLoss', { wins: wins.length, losses: losses.length }) : null,
        translate('analytics.kpi.winRate.tip'),
        'sxa-kpi-delta--plain',
      ],
      [translate('analytics.kpi.totalTrades'), String(trades.length), '', null, translate('analytics.kpi.totalTrades.tip'), ''],
      [translate('analytics.kpi.avgDuration'), fmtDuration(avgDurationMin), '', null, translate('analytics.kpi.avgDuration.tip'), ''],
      [
        translate('analytics.kpi.breakevenTrades'),
        String(breakeven),
        '',
        null,
        translate('analytics.kpi.breakevenTrades.tip', { threshold: breakevenThresholdR }),
        '',
      ],
    ]

    const host = root.querySelector<HTMLElement>('[data-sxa-kpi-strip]')
    if (host) {
      host.innerHTML = items
        .map(
          ([label, value, cls, delta, tip, deltaCls]) => `
        <div class="sxa-kpi">
          <div class="sxa-kpi-label">
            ${label}
            <button type="button" class="sx-dash-pulse__kpi-info" data-tip="${escapeAttr(tip)}" aria-label="${escapeAttr(translate('common.aboutLabel', { label }))}"><img src="/icons/kpi-info.png" alt="" aria-hidden="true" /></button>
          </div>
          <div class="sxa-kpi-value ${cls}">${value}</div>
          ${delta ? `<div class="sxa-kpi-delta ${deltaCls}">${delta}</div>` : ''}
        </div>`,
        )
        .join('')
    }
  }

  function renderPnlChart(trades: SxaTrade[]) {
    const axisColor = sxaAxisLabelColor(root)
    destroyChart('pnl')
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-pnl-canvas]')
    const tooltipPanel = root.querySelector<HTMLElement>('[data-sxa-pnl-tooltip]')
    if (!canvas) return
    const startingBalance = opts.getStartingBalance()
    const when = (ms: number) =>
      new Date(ms).toLocaleString(activeLocaleTag(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

    // The first point is the account before any close. Without it, a loss then a
    // smaller win draws as a rising line and hides that the account is still down.
    const points: { t: number; balance: number; tradePnl: number | null }[] = [
      { t: trades[0]?.entryTimeMs ?? Date.now(), balance: startingBalance, tradePnl: null },
    ]
    if (currentGranularity === 'all') {
      let running = startingBalance
      for (const t of trades) {
        running += t.pnl
        points.push({ t: t.exitTimeMs || t.entryTimeMs, balance: running, tradePnl: t.pnl })
      }
    } else {
      const bucketMs = currentGranularity === 'day' ? 86_400_000 : currentGranularity === 'hour' ? 3_600_000 : 900_000
      const bucketPnl = new Map<number, number>()
      for (const t of trades) {
        const key = Math.floor(t.exitTimeMs / bucketMs) * bucketMs
        bucketPnl.set(key, (bucketPnl.get(key) ?? 0) + t.pnl)
      }
      let running = startingBalance
      for (const key of Array.from(bucketPnl.keys()).sort((a, b) => a - b)) {
        const pnl = bucketPnl.get(key) ?? 0
        running += pnl
        points.push({ t: key, balance: running, tradePnl: pnl })
      }
    }

    const labels = points.map((p, i) => (i === 0 ? translate('analytics.pnl.start') : when(p.t)))
    const data = points.map((p) => p.balance)
    const showPoints = points.length <= 24
    const pointColor = (pnl: number | null) => (pnl == null ? axisColor : pnl > 0 ? GAIN : pnl < 0 ? LOSS : AMBER)

    const dataMin = data.length ? Math.min(...data) : 0
    const dataMax = data.length ? Math.max(...data) : 0
    const isFlat = dataMax - dataMin < 1e-9
    const flatBand = isFlat ? Math.max(1, niceStep(Math.abs(dataMin) * 0.1)) : 0
    const yMin = isFlat ? dataMin - flatBand : undefined
    const yMax = isFlat ? dataMax + flatBand : undefined

    function fmtBalanceTick(v: number, stepAbs: number): string {
      const abs = Math.abs(v)
      const digits = stepAbs > 0 && stepAbs < 1 ? 2 : 0
      const body = abs.toLocaleString(activeLocaleTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
      return `${v < 0 ? '-' : ''}$${body}`
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    function pnlExternalTooltip(context: any) {
      if (!tooltipPanel) return
      const { tooltip, chart } = context
      const hit = tooltip.dataPoints?.find((p: { datasetIndex: number }) => p.datasetIndex === 0)
      if (tooltip.opacity === 0 || !hit) {
        tooltipPanel.classList.remove('sxa-pnl-tooltip--visible')
        return
      }
      const idx = hit.dataIndex as number
      const point = points[idx]
      if (!point) return
      const vsStart = point.balance - startingBalance
      const closeRow =
        point.tradePnl == null
          ? ''
          : `<div class="sxa-pnl-tooltip__row"><span class="sxa-dot" style="background:${pointColor(point.tradePnl)}"></span>${te('analytics.pnl.thisClose')}: <b>${fmtMoney(point.tradePnl)}</b></div>`
      tooltipPanel.innerHTML = `
        <div class="sxa-pnl-tooltip__time">${escapeAttr(labels[idx] ?? '')}</div>
        <div class="sxa-pnl-tooltip__row"><span class="sxa-dot" style="background:${axisColor}"></span>${te('analytics.pnl.balance')}: <b>${fmtPlain(point.balance)}</b></div>
        ${closeRow}
        <div class="sxa-pnl-tooltip__row"><span class="sxa-dot" style="background:${vsStart >= 0 ? GAIN : LOSS}"></span>${te('analytics.pnl.vsStart')}: <b>${fmtMoney(vsStart)}</b></div>`

      const chartRect = chart.canvas.getBoundingClientRect()
      const tipRect = tooltipPanel.getBoundingClientRect()
      const gap = 14
      let left = tooltip.caretX - tipRect.width / 2
      left = Math.max(4, Math.min(chartRect.width - tipRect.width - 4, left))
      let top = tooltip.caretY - tipRect.height - gap
      if (top < 4) top = tooltip.caretY + gap
      tooltipPanel.style.left = `${left}px`
      tooltipPanel.style.top = `${top}px`
      tooltipPanel.classList.add('sxa-pnl-tooltip--visible')
    }

    const config: ChartConfiguration<'line'> = {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            data,
            borderColor: axisColor,
            borderWidth: 2,
            tension: 0,
            fill: {
              target: { value: startingBalance },
              above: 'rgba(31, 157, 114, 0.16)',
              below: 'rgba(210, 84, 74, 0.14)',
            },
            pointRadius: showPoints ? 4 : 0,
            pointHoverRadius: 6,
            pointBackgroundColor: points.map((p) => pointColor(p.tradePnl)),
            pointBorderColor: '#fff',
            pointBorderWidth: showPoints ? 1.5 : 0,
            pointHoverBorderColor: '#fff',
            pointHoverBorderWidth: 2,
            segment: {
              borderColor: (ctx) => {
                const prev = ctx.p0.parsed.y
                const next = ctx.p1.parsed.y
                if (prev == null || next == null) return axisColor
                return next >= prev ? GAIN : LOSS
              },
            },
          },
          {
            data: points.map(() => startingBalance),
            borderColor: axisColor,
            borderDash: [5, 4],
            borderWidth: 1.25,
            pointRadius: 0,
            pointHoverRadius: 0,
            fill: false,
            tension: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { enabled: false, external: pnlExternalTooltip, filter: (item) => item.datasetIndex === 0 },
        },
        scales: {
          y: {
            min: yMin,
            max: yMax,
            afterFit: (scale) => {
              scale.width += 8
            },
            ticks: {
              font: { family: 'IBM Plex Mono', size: 10.5 },
              color: axisColor,
              stepSize: isFlat ? flatBand : undefined,
              callback: (v, _idx, ticks) => {
                const stepAbs = ticks.length > 1 ? Math.abs(Number(ticks[1]!.value) - Number(ticks[0]!.value)) : 0
                return fmtBalanceTick(Number(v), stepAbs)
              },
            },
            grid: { display: false },
            border: { display: false },
          },
          x: {
            ticks: { font: { size: 10 }, color: axisColor, maxTicksLimit: 8, maxRotation: 0 },
            grid: { display: false },
            border: { display: false },
          },
        },
      },
      plugins: [sxaDashedGridPlugin],
    }
    charts.pnl = new Chart(canvas, config)

    const note = root.querySelector<HTMLElement>('[data-sxa-pnl-note]')
    if (note) {
      if (!trades.length) {
        note.textContent = translate('analytics.pnl.noTrades')
      } else {
        const net = points[points.length - 1]!.balance - startingBalance
        const up = points.filter((p) => (p.tradePnl ?? 0) > 0.005).length
        const down = points.filter((p) => (p.tradePnl ?? 0) < -0.005).length
        const readKey = Math.abs(net) < 0.005 ? 'analytics.pnl.readFlat' : net > 0 ? 'analytics.pnl.readAbove' : 'analytics.pnl.readBelow'
        note.textContent = `${translate('analytics.pnl.note')} ${translate(readKey, { delta: fmtPlain(Math.abs(net)), up, down })}`
      }
    }
  }

  function sparklinePath(values: number[], w: number, h: number): string {
    if (!values.length) return ''
    const min = Math.min(...values)
    const max = Math.max(...values)
    const range = max - min || 1
    const step = w / (values.length - 1 || 1)
    const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(h - ((v - min) / range) * h).toFixed(1)}`)
    return `M${pts.join(' L')}`
  }

  function setStat(key: string, text: string) {
    const el = root.querySelector<HTMLElement>(`[data-sxa-stat="${key}"]`)
    if (el) el.textContent = text
  }

  function renderRRCards(trades: SxaTrade[]) {
    const rValues = trades.map((t) => t.returnR).filter((v): v is number => v != null)
    const avgRR = rValues.length ? rValues.reduce((a, b) => a + b, 0) / rValues.length : 0
    const maxRR = rValues.length ? Math.max(...rValues) : 0
    const winR = rValues.filter((v) => v > 0)
    const lossR = rValues.filter((v) => v < 0)
    const avgWinR = winR.length ? winR.reduce((a, b) => a + b, 0) / winR.length : 0
    const avgLossR = lossR.length ? lossR.reduce((a, b) => a + b, 0) / lossR.length : 0
    const dash = '\u2013'

    setStat('avgrr', rValues.length ? avgRR.toFixed(2) + 'R' : dash)
    setStat('maxrr', rValues.length ? maxRR.toFixed(2) + 'R' : dash)
    const avgEl = root.querySelector<HTMLElement>('[data-sxa-stat="avgrr"]')
    if (avgEl) avgEl.className = 'sxa-rr-value' + (rValues.length ? (avgRR > 0 ? ' sxa-gain' : avgRR < 0 ? ' sxa-loss' : '') : '')

    const risks = trades
      .map((t) => (t.returnR != null && Math.abs(t.returnR) > 1e-6 ? Math.abs(t.pnl / t.returnR) : null))
      .filter((v): v is number => v != null)
    const avgRisk = risks.length ? risks.reduce((a, b) => a + b, 0) / risks.length : 0
    const startingBalance = opts.getStartingBalance()
    const riskPct = startingBalance > 0 ? (avgRisk / startingBalance) * 100 : 0
    setStat('avgrisk', risks.length ? `${riskPct.toFixed(2)}%` : dash)
    setStat('avgriskhint', risks.length ? translate('analytics.risk.perTrade', { money: fmtPlain(avgRisk) }) : translate('analytics.tip.averageRisk'))

    setStat('winrr', winR.length ? '+' + avgWinR.toFixed(2) + 'R' : dash)
    setStat('lossrr', lossR.length ? avgLossR.toFixed(2) + 'R' : dash)
    const payoff = winR.length && lossR.length && avgLossR !== 0 ? avgWinR / Math.abs(avgLossR) : null
    setStat(
      'payoffhint',
      payoff == null ? (rValues.length ? translate('analytics.risk.noPayoff') : '') : translate('analytics.risk.payoff', { value: payoff.toFixed(2) }),
    )

    const spark = root.querySelector<SVGElement>('[data-sxa-spark-avgrr]')
    if (spark) {
      if (rValues.length < 1) spark.innerHTML = ''
      else {
        const cum = [0]
        for (const v of rValues) cum.push(cum[cum.length - 1]! + v)
        const end = cum[cum.length - 1]!
        spark.innerHTML = sparkWithZero(cum, end >= 0 ? GAIN : LOSS)
      }
    }
  }

  function sparkWithZero(values: number[], color: string): string {
    if (values.length < 2) return ''
    const min = Math.min(...values, 0)
    const max = Math.max(...values, 0)
    const range = max - min || 1
    const y0 = (60 - ((0 - min) / range) * 60).toFixed(1)
    return `<line x1="0" y1="${y0}" x2="200" y2="${y0}" stroke="currentColor" stroke-opacity="0.28" stroke-dasharray="3 3" stroke-width="1"/><path d="${sparklinePath(values, 200, 60)}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
  }

  // Ideal RR looks ahead up to a week after each trade's entry to find the best price it
  // reached, so we know the R-multiple the trade could have hit if held longer. This needs
  // historical bars fetched on demand (not something already sitting on the trade record),
  // so results are cached per trade id and filled in asynchronously once bars come back.
  const idealRCache = new Map<string, number | null>()
  let idealRrGeneration = 0
  // A stop-loss distance smaller than this fraction of the entry price is almost certainly
  // tick/rounding noise rather than an intentionally tight stop, and dividing by it produces
  // wildly inflated (and meaningless) R-multiples. Trades below this floor are excluded.
  // Floor is a millionth of price so a tight gold scalp stop still counts, while a
  // dust stop cannot explode the R-multiple.
  const IDEAL_RR_MIN_RISK_PCT = 0.000001

  function priceIntervalForSpan(spanSec: number): { interval: '1m' | '15m' | '1h' | '4h'; barSec: number } {
    if (spanSec <= 14 * 86_400) return { interval: '1m', barSec: 60 }
    if (spanSec <= 45 * 86_400) return { interval: '15m', barSec: 15 * 60 }
    if (spanSec <= 180 * 86_400) return { interval: '1h', barSec: 60 * 60 }
    return { interval: '4h', barSec: 4 * 60 * 60 }
  }
  // Even for legitimate tight stops, cap the per-trade ideal R-multiple so a single volatile
  // outlier can't dominate the plain average across all trades.
  const IDEAL_RR_CAP = 15

  function applyIdealRrStats(trades: SxaTrade[]) {
    const idealValues = trades.map((t) => idealRCache.get(t.id)).filter((v): v is number => v != null)
    const avgIdeal = idealValues.length ? idealValues.reduce((a, b) => a + b, 0) / idealValues.length : 0
    const maxIdeal = idealValues.length ? Math.max(...idealValues) : 0
    const pricedLosers = trades.filter((t) => t.pnl < 0 && idealRCache.get(t.id) != null)
    const couldHave = pricedLosers.filter((t) => (idealRCache.get(t.id) ?? 0) > 1.2)
    const paired = trades.filter((t) => t.returnR != null && idealRCache.get(t.id) != null)
    const avgRealized = paired.length ? paired.reduce((s, t) => s + (t.returnR ?? 0), 0) / paired.length : 0
    const avgIdealPaired = paired.length ? paired.reduce((s, t) => s + (idealRCache.get(t.id) ?? 0), 0) / paired.length : 0

    setStat('idealavgrr', idealValues.length ? avgIdeal.toFixed(2) + 'R' : '\u2013')
    setStat('maxidealrr', idealValues.length ? maxIdeal.toFixed(2) + 'R' : '\u2013')
    setStat('couldhaveprofit', pricedLosers.length ? `${Math.round((couldHave.length / pricedLosers.length) * 100)}%` : '\u2013')
    setStat(
      'couldhaveprofithint',
      pricedLosers.length
        ? couldHave.length
          ? translate('analytics.ideal.couldHint', { n: couldHave.length, losses: pricedLosers.length })
          : translate('analytics.ideal.noRoom')
        : '\u00a0',
    )
    setStat(
      'idealgap',
      paired.length
        ? translate('analytics.ideal.left', {
            realized: `${avgRealized >= 0 ? '+' : ''}${avgRealized.toFixed(2)}R`,
            gap: `${Math.max(0, avgIdealPaired - avgRealized).toFixed(2)}R`,
          })
        : '\u00a0',
    )

    const spark = root.querySelector<SVGElement>('[data-sxa-spark-idealrr]')
    if (spark) spark.innerHTML = idealValues.length >= 3 ? sparkWithZero(idealValues, AMBER) : ''
  }

  async function computeIdealRrStats(trades: SxaTrade[]) {
    const myGen = ++idealRrGeneration
    // Show whatever's already cached immediately, then fetch the rest in the background.
    applyIdealRrStats(trades)

    const pending = trades.filter(
      (t) => !idealRCache.has(t.id) && t.entryPrice != null && t.initialStopLoss != null && Math.abs(t.entryPrice - t.initialStopLoss) > 0,
    )
    if (!pending.length) return

    const WEEK_SEC = 7 * 86_400
    const byAsset = new Map<string, SxaTrade[]>()
    for (const t of pending) {
      const list = byAsset.get(t.asset)
      if (list) list.push(t)
      else byAsset.set(t.asset, [t])
    }

    await Promise.all(
      Array.from(byAsset.entries()).map(async ([asset, assetTrades]) => {
        const startSec = Math.floor(Math.min(...assetTrades.map((t) => t.entryTimeMs)) / 1000)
        const endSec = Math.ceil(Math.max(...assetTrades.map((t) => t.entryTimeMs)) / 1000) + WEEK_SEC
        const { interval, barSec } = priceIntervalForSpan(endSec - startSec)
        let series: Awaited<ReturnType<typeof fetchMarketBarsSeries>> = null
        try {
          series = await fetchMarketBarsSeries(asset, undefined, { startSec, endSec, interval, minBars: 1, timeoutMs: 20_000 })
        } catch {
          series = null
        }
        for (const t of assetTrades) {
          if (!series || !series.bars.length || t.entryPrice == null || t.initialStopLoss == null) {
            idealRCache.set(t.id, null)
            continue
          }
          const risk = Math.abs(t.entryPrice - t.initialStopLoss)
          const minRisk = Math.abs(t.entryPrice) * IDEAL_RR_MIN_RISK_PCT
          const windowStartSec = Math.floor(t.entryTimeMs / 1000)
          const windowEndSec = windowStartSec + WEEK_SEC
          const windowBars = series.bars
            .filter((b) => b.time < windowEndSec && b.time + barSec > windowStartSec)
            .sort((a, b) => a.time - b.time)
          if (!windowBars.length || risk <= minRisk) {
            // Stop distance is at/near zero (or too small to be a real intentional stop) -
            // skip rather than divide by a near-zero risk and produce a runaway R-multiple.
            idealRCache.set(t.id, null)
            continue
          }
          // Walk bars in chronological order and stop tracking favorable movement the moment
          // the trade's own original stop-loss would have been hit. Without this, a trade that
          // actually lost on day 1 could still get credited with an unrelated rally on day 4 -
          // a classic MFE look-ahead bias, since that trade would already be closed by then and
          // could never have captured that later move.
          const stopLevel = t.side === 'Buy' ? t.entryPrice - risk : t.entryPrice + risk
          let bestFavorable = 0
          let stopHitAt: number | null = null
          for (const b of windowBars) {
            const favorableHere = t.side === 'Buy' ? b.high - t.entryPrice : t.entryPrice - b.low
            if (favorableHere > bestFavorable) bestFavorable = favorableHere
            const stopHit = t.side === 'Buy' ? b.low <= stopLevel : b.high >= stopLevel
            if (stopHit) {
              stopHitAt = b.time
              break
            }
          }
          // eslint-disable-next-line no-console
          console.debug('[idealRR debug]', {
            id: t.id,
            asset: t.asset,
            side: t.side,
            entryPrice: t.entryPrice,
            initialStopLoss: t.initialStopLoss,
            risk,
            entryTime: new Date(t.entryTimeMs).toISOString(),
            windowBarsCount: windowBars.length,
            firstBarTime: windowBars[0] ? new Date(windowBars[0].time * 1000).toISOString() : null,
            lastBarTime: windowBars[windowBars.length - 1] ? new Date(windowBars[windowBars.length - 1].time * 1000).toISOString() : null,
            stopHitAt: stopHitAt != null ? new Date(stopHitAt * 1000).toISOString() : null,
            bestFavorable,
            rawIdealR: bestFavorable / risk,
            realizedPnl: t.pnl,
            realizedR: t.returnR,
          })
          idealRCache.set(t.id, Math.min(bestFavorable / risk, IDEAL_RR_CAP))
        }
      }),
    )

    // Ignore results if filters changed (and a newer computation started) while we waited.
    if (myGen === idealRrGeneration) applyIdealRrStats(trades)
  }

  // Maximum Adverse Excursion (MAE) - how far a trade moved against its entry price, in
  // R-multiples, at its worst point during the trade's own actual entry-to-exit window
  // (unlike Ideal RR above, this never looks past the trade's real exit - it's asking
  // "how much heat did this trade take before it worked out", not "what could have been").
  const maeRCache = new Map<string, number | null>()
  const mfeRCache = new Map<string, number | null>()
  let maeRrGeneration = 0

  function applyMaeStats(trades: SxaTrade[]) {
    const rows = trades
      .map((trade) => {
        const mae = maeRCache.get(trade.id)
        const mfe = mfeRCache.get(trade.id)
        if (mae == null || mfe == null) return null
        return { trade, mae, mfe }
      })
      .filter((row): row is { trade: SxaTrade; mae: number; mfe: number } => row != null)
      .sort((a, b) => a.trade.entryTimeMs - b.trade.entryTimeMs)

    const when = (ms: number) =>
      new Date(ms).toLocaleString(activeLocaleTag(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    const rText = (n: number) => `${n.toFixed(2)}R`
    const resultText = (t: SxaTrade) => {
      const money = fmtMoney(t.pnl)
      return t.returnR != null ? `${t.returnR >= 0 ? '+' : ''}${t.returnR.toFixed(2)}R \u00b7 ${money}` : money
    }
    const avgOf = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

    destroyChart('mae')
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-mae-canvas]')
    if (canvas && rows.length) {
      const axisColor = sxaAxisLabelColor(root)
      const labels = rows.map((row) => when(row.trade.entryTimeMs))
      const showStop = rows.some((row) => row.mae >= 0.5)
      const barColor = (pnl: number) => (pnl > 0 ? GAIN : pnl < 0 ? LOSS : AMBER)
      // A Chart.js line series needs two points, so a single trade would hide the 1R stop.
      const maeStopLine = {
        id: 'sxaMaeStopLine',
        afterDraw(chart: { scales?: { y?: { getPixelForValue: (v: number) => number } }; chartArea?: { top: number; bottom: number; left: number; right: number }; ctx: CanvasRenderingContext2D }) {
          const yScale = chart.scales?.y
          const area = chart.chartArea
          if (!showStop || !yScale || !area) return
          const y = yScale.getPixelForValue(1)
          if (y < area.top || y > area.bottom) return
          const ctx = chart.ctx
          ctx.save()
          ctx.strokeStyle = AMBER
          ctx.globalAlpha = 1
          ctx.setLineDash([6, 4])
          ctx.lineWidth = 1.75
          ctx.beginPath()
          ctx.moveTo(area.left, y)
          ctx.lineTo(area.right, y)
          ctx.stroke()
          ctx.restore()
        },
      }
      charts.mae = new Chart(canvas, {
        type: 'bar',
        plugins: [sxAxisLinePlugin, maeStopLine],
        data: {
          labels,
          datasets: [
            {
              data: rows.map((row) => row.mae),
              backgroundColor: rows.map((row) => barColor(row.trade.pnl)),
              borderColor: rows.map((row) => barColor(row.trade.pnl)),
              borderWidth: 1,
              borderRadius: 3,
              maxBarThickness: 36,
            },
          ],
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              filter: (item) => item.datasetIndex === 0,
              callbacks: {
                title: (items) => labels[items[0]?.dataIndex ?? 0] ?? '',
                label: (item) => {
                  const row = rows[item.dataIndex]
                  if (!row) return ''
                  return [
                    `${te('analytics.mae.heat')} ${rText(row.mae)}`,
                    `${te('analytics.mae.best')} ${rText(row.mfe)}`,
                    `${te('analytics.mae.result')} ${resultText(row.trade)}`,
                  ]
                },
              },
            },
          },
          scales: {
            y: {
              beginAtZero: true,
              suggestedMax: showStop ? Math.max(1, ...rows.map((row) => row.mae)) : undefined,
              title: { display: true, text: te('analytics.mae.axis'), color: axisColor, font: { size: 11 } },
              ticks: {
                font: { family: 'IBM Plex Mono', size: 10.5 },
                color: axisColor,
                callback: (v) => {
                  const n = Number(v)
                  return Number.isFinite(n) ? rText(n) : ''
                },
              },
              grid: { color: sxaFaintGridColor(root), lineWidth: 1, drawTicks: false },
              border: { display: false },
            },
            x: {
              ticks: { font: { size: 10.5 }, color: axisColor, maxTicksLimit: 8, maxRotation: 0 },
              grid: { display: false },
              border: { display: false },
            },
          },
        },
      })
    }

    const note = root.querySelector<HTMLElement>('[data-sxa-mae-note]')
    if (note) {
      if (!rows.length) note.textContent = translate('analytics.mae.none')
      else if (rows.length < trades.length)
        note.textContent = `${translate('analytics.mae.note')} ${translate('analytics.mae.coverage', { with: rows.length, total: trades.length })}`
      else note.textContent = translate('analytics.mae.note')
    }

    const winners = rows.filter((row) => row.trade.pnl > 0)
    const losers = rows.filter((row) => row.trade.pnl < 0)
    const past = rows.filter((row) => row.mae >= 0.995)
    const pastWins = past.filter((row) => row.trade.pnl > 0).length
    const avgWin = avgOf(winners.map((row) => row.mae))
    const avgLoss = avgOf(losers.map((row) => row.mae))
    const avgMfe = avgOf(rows.map((row) => row.mfe))
    const avgWinMfe = avgOf(winners.map((row) => row.mfe))
    const dash = '\u2014'
    const statsHost = root.querySelector<HTMLElement>('[data-sxa-mae-stats]')
    if (statsHost) {
      statsHost.innerHTML = `
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.mae.heatWinners')} ${infoDot('analytics.tip.heatWinners')}</div><div class="sxa-a-value">${avgWin == null ? dash : rText(avgWin)}</div><div class="sxa-dd-sub">${tCount('unit.trades', winners.length)}</div></div>
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.mae.heatLosers')} ${infoDot('analytics.tip.heatLosers')}</div><div class="sxa-a-value">${avgLoss == null ? dash : rText(avgLoss)}</div><div class="sxa-dd-sub">${tCount('unit.trades', losers.length)}</div></div>
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.mae.pastStop')} ${infoDot('analytics.tip.pastStop')}</div><div class="sxa-a-value">${past.length}</div><div class="sxa-dd-sub">${past.length ? te('analytics.mae.stillWon', { n: pastWins }) : dash}</div></div>
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.mae.avgMfe')} ${infoDot('analytics.tip.avgMfe')}</div><div class="sxa-a-value">${avgMfe == null ? dash : rText(avgMfe)}</div><div class="sxa-dd-sub">${avgWinMfe == null ? dash : te('analytics.mae.winnersMfe', { value: rText(avgWinMfe) })}</div></div>`
    }

    const listHost = root.querySelector<HTMLElement>('[data-sxa-mae-trades]')
    if (listHost) {
      if (!rows.length) listHost.innerHTML = ''
      else {
        const body = rows
          .map((row) => {
            const outcome = row.trade.pnl > 0 ? te('analytics.outcome.wins') : row.trade.pnl < 0 ? te('analytics.outcome.losses') : te('trades.filter.breakeven')
            return `<tr>
              <td>${when(row.trade.entryTimeMs)}</td>
              <td>${row.trade.side === 'Buy' ? te('analytics.buy') : te('analytics.sell')}</td>
              <td>${rText(row.mae)}</td>
              <td>${rText(row.mfe)}</td>
              <td>${resultText(row.trade)}</td>
              <td>${outcome}</td>
            </tr>`
          })
          .join('')
        listHost.innerHTML = `
          <div class="sxa-section-title" style="margin:18px 0 10px;">${te('analytics.mae.tradeTitle')}</div>
          <div style="overflow-x:auto;">
            <table class="sxa-rr-results-table">
              <thead><tr><th>${te('analytics.mae.opened')}</th><th>${te('analytics.filter.side')}</th><th>${te('analytics.mae.heat')}</th><th>${te('analytics.mae.best')}</th><th>${te('analytics.mae.result')}</th><th>${te('analytics.dd.status')}</th></tr></thead>
              <tbody>${body}</tbody>
            </table>
          </div>`
      }
    }

    // Both simulators read this price-path cache, so a finished fetch updates them in place.
    renderSlSimulator(trades)
    renderRRSimulator(trades)
  }

  async function computeMaeStats(trades: SxaTrade[]) {
    const myGen = ++maeRrGeneration
    // Show whatever's already cached immediately, then fetch the rest in the background.
    applyMaeStats(trades)

    const pending = trades.filter(
      (t) =>
        !maeRCache.has(t.id) &&
        t.entryPrice != null &&
        t.initialStopLoss != null &&
        Math.abs(t.entryPrice - t.initialStopLoss) > 0 &&
        t.exitTimeMs > t.entryTimeMs,
    )
    if (!pending.length) return

    const byAsset = new Map<string, SxaTrade[]>()
    for (const t of pending) {
      const list = byAsset.get(t.asset)
      if (list) list.push(t)
      else byAsset.set(t.asset, [t])
    }

    await Promise.all(
      Array.from(byAsset.entries()).map(async ([asset, assetTrades]) => {
        const startSec = Math.floor(Math.min(...assetTrades.map((t) => t.entryTimeMs)) / 1000)
        const endSec = Math.ceil(Math.max(...assetTrades.map((t) => t.exitTimeMs)) / 1000)
        const { interval, barSec } = priceIntervalForSpan(Math.max(60, endSec - startSec))
        let series: Awaited<ReturnType<typeof fetchMarketBarsSeries>> = null
        try {
          series = await fetchMarketBarsSeries(asset, undefined, {
            startSec: startSec - barSec,
            endSec: endSec + barSec,
            interval,
            minBars: 1,
            timeoutMs: 20_000,
          })
        } catch {
          series = null
        }
        for (const t of assetTrades) {
          if (!series || !series.bars.length || t.entryPrice == null || t.initialStopLoss == null) {
            maeRCache.set(t.id, null)
            mfeRCache.set(t.id, null)
            continue
          }
          const risk = Math.abs(t.entryPrice - t.initialStopLoss)
          const minRisk = Math.abs(t.entryPrice) * IDEAL_RR_MIN_RISK_PCT
          const windowStartSec = Math.floor(t.entryTimeMs / 1000)
          const windowEndSec = Math.ceil(t.exitTimeMs / 1000)
          const windowBars = series.bars.filter((b) => b.time < windowEndSec && b.time + barSec > windowStartSec)
          if (!windowBars.length || risk <= minRisk) {
            maeRCache.set(t.id, null)
            mfeRCache.set(t.id, null)
            continue
          }
          // Heat and the best open profit, both measured only while the trade was actually open.
          const lows = windowBars.map((b) => b.low)
          const highs = windowBars.map((b) => b.high)
          const worstAdverse = t.side === 'Buy' ? Math.max(0, t.entryPrice - Math.min(...lows)) : Math.max(0, Math.max(...highs) - t.entryPrice)
          const bestFavorable = t.side === 'Buy' ? Math.max(0, Math.max(...highs) - t.entryPrice) : Math.max(0, t.entryPrice - Math.min(...lows))
          maeRCache.set(t.id, worstAdverse / risk)
          mfeRCache.set(t.id, bestFavorable / risk)
        }
      }),
    )

    if (myGen === maeRrGeneration) applyMaeStats(trades)
  }

  function renderExpectancy(trades: SxaTrade[]) {
    const wins = trades.filter((t) => t.pnl > 0)
    const losses = trades.filter((t) => t.pnl < 0)
    const winRate = trades.length ? wins.length / trades.length : 0
    const lossRate = 1 - winRate
    const avgWin = wins.length ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0
    const avgLoss = losses.length ? Math.abs(losses.reduce((s, t) => s + t.pnl, 0) / losses.length) : 0
    const expectancy = winRate * avgWin - lossRate * avgLoss
    const grossProfit = wins.reduce((s, t) => s + t.pnl, 0)
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0))
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0

    const expEl = root.querySelector<HTMLElement>('[data-sxa-stat="expectancy"]')
    if (expEl) {
      expEl.textContent = fmtMoney(expectancy)
      expEl.className = 'sxa-kpi-value ' + (expectancy >= 0 ? 'sxa-gain' : 'sxa-loss')
    }
    const total = grossProfit + grossLoss || 1
    const winSeg = root.querySelector<HTMLElement>('[data-sxa-exp-win]')
    const lossSeg = root.querySelector<HTMLElement>('[data-sxa-exp-loss]')
    if (winSeg) winSeg.style.width = (grossProfit / total) * 100 + '%'
    if (lossSeg) lossSeg.style.width = (grossLoss / total) * 100 + '%'
    const winLbl = root.querySelector<HTMLElement>('[data-sxa-exp-win-label]')
    const lossLbl = root.querySelector<HTMLElement>('[data-sxa-exp-loss-label]')
    if (winLbl) winLbl.textContent = fmtPlain(grossProfit)
    if (lossLbl) lossLbl.textContent = '-' + fmtPlain(grossLoss)

    const read = root.querySelector<HTMLElement>('[data-sxa-exp-read]')
    if (read) {
      read.textContent = !trades.length
        ? ''
        : expectancy >= 0
          ? translate('analytics.exp.readUp', { money: fmtPlain(expectancy) })
          : translate('analytics.exp.readDown', { money: fmtPlain(Math.abs(expectancy)) })
    }

    const pfDisplay = Number.isFinite(profitFactor) ? profitFactor.toFixed(2) : '\u221e'
    const pfEl = root.querySelector<HTMLElement>('[data-sxa-stat="pf"]')
    if (pfEl) {
      pfEl.textContent = pfDisplay
      pfEl.style.color = profitFactor >= 1.5 ? GAIN : profitFactor >= 1 ? AMBER : LOSS
    }

    const pfCapped = Math.min(Number.isFinite(profitFactor) ? profitFactor : 5, 5)
    const pct = pfCapped / 5
    const r = 46
    const circumference = 2 * Math.PI * r
    const dash = circumference * pct
    const color = profitFactor >= 1.5 ? GAIN : profitFactor >= 1 ? AMBER : LOSS
    const track = sxaLineColor(root)
    const tick = sxaAxisLabelColor(root)
    const gauge = root.querySelector<SVGElement>('[data-sxa-pf-gauge]')
    if (gauge) {
      const tickAngle = -Math.PI / 2 + (1 / 5) * 2 * Math.PI
      const x1 = 55 + Math.cos(tickAngle) * 38
      const y1 = 55 + Math.sin(tickAngle) * 38
      const x2 = 55 + Math.cos(tickAngle) * 54
      const y2 = 55 + Math.sin(tickAngle) * 54
      gauge.innerHTML = `
        <circle cx="55" cy="55" r="${r}" fill="none" stroke="${track}" stroke-width="10"/>
        <circle cx="55" cy="55" r="${r}" fill="none" stroke="${color}" stroke-width="10"
          stroke-dasharray="${dash} ${circumference}" stroke-linecap="round"
          transform="rotate(-90 55 55)"/>
        <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${tick}" stroke-width="2"/>`
    }
  }

  function renderWinnersLosers(trades: SxaTrade[]) {
    const wins = trades.filter((t) => t.pnl > 0)
    const losses = trades.filter((t) => t.pnl < 0)
    const startingBalance = opts.getStartingBalance()
    const moneyPct = (v: number) => {
      const pct = startingBalance > 0 ? (v / startingBalance) * 100 : 0
      return `${fmtMoney(v)} \u00b7 ${fmtPct(pct)}`
    }
    const bestWin = wins.length ? Math.max(...wins.map((t) => t.pnl)) : 0
    const avgWin = wins.length ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0
    const avgWinDur = wins.length ? wins.reduce((s, t) => s + t.durationMin, 0) / wins.length : 0
    const worstLoss = losses.length ? Math.min(...losses.map((t) => t.pnl)) : 0
    const avgLoss = losses.length ? losses.reduce((s, t) => s + t.pnl, 0) / losses.length : 0
    const avgLossDur = losses.length ? losses.reduce((s, t) => s + t.durationMin, 0) / losses.length : 0

    let curWinStreak = 0
    let curLossStreak = 0
    let maxWinStreak = 0
    let maxLossStreak = 0
    const winStreaks: number[] = []
    const lossStreaks: number[] = []
    for (const t of trades) {
      if (t.pnl > 0) {
        curWinStreak++
        if (curLossStreak > 0) lossStreaks.push(curLossStreak)
        curLossStreak = 0
        maxWinStreak = Math.max(maxWinStreak, curWinStreak)
      } else {
        curLossStreak++
        if (curWinStreak > 0) winStreaks.push(curWinStreak)
        curWinStreak = 0
        maxLossStreak = Math.max(maxLossStreak, curLossStreak)
      }
    }
    if (curWinStreak > 0) winStreaks.push(curWinStreak)
    if (curLossStreak > 0) lossStreaks.push(curLossStreak)
    const avgWinStreak = winStreaks.length ? winStreaks.reduce((a, b) => a + b, 0) / winStreaks.length : 0
    const avgLossStreak = lossStreaks.length ? lossStreaks.reduce((a, b) => a + b, 0) / lossStreaks.length : 0

    const winnersHost = root.querySelector<HTMLElement>('[data-sxa-winners-card]')
    if (winnersHost) {
      winnersHost.innerHTML = `
        <h4>${te('analytics.winners')}</h4>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.totalWinners')} ${infoDot('analytics.tip.totalWinners')}</span><span class="sxa-wl-val">${wins.length}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.bestWin')} ${infoDot('analytics.tip.bestWin')}</span><span class="sxa-wl-val">${wins.length ? moneyPct(bestWin) : '\u2013'}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.averageWin')} ${infoDot('analytics.tip.averageWin')}</span><span class="sxa-wl-val">${wins.length ? moneyPct(avgWin) : '\u2013'}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.averageDuration')} ${infoDot('analytics.tip.averageDurationWin')}</span><span class="sxa-wl-val">${fmtDuration(avgWinDur)}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.maxConsecutiveWins')} ${infoDot('analytics.tip.maxConsecutiveWins')}</span><span class="sxa-wl-val">${maxWinStreak}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.avgConsecutiveWins')} ${infoDot('analytics.tip.avgConsecutiveWins')}</span><span class="sxa-wl-val">${avgWinStreak.toFixed(1)}</span></div>`
    }
    const losersHost = root.querySelector<HTMLElement>('[data-sxa-losers-card]')
    if (losersHost) {
      losersHost.innerHTML = `
        <h4>${te('analytics.losers')}</h4>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.totalLosers')} ${infoDot('analytics.tip.totalLosers')}</span><span class="sxa-wl-val">${losses.length}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.worstLoss')} ${infoDot('analytics.tip.worstLoss')}</span><span class="sxa-wl-val">${losses.length ? moneyPct(worstLoss) : '\u2013'}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.averageLoss')} ${infoDot('analytics.tip.averageLoss')}</span><span class="sxa-wl-val">${losses.length ? moneyPct(avgLoss) : '\u2013'}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.averageDuration')} ${infoDot('analytics.tip.averageDurationLoss')}</span><span class="sxa-wl-val">${fmtDuration(avgLossDur)}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.maxConsecutiveLosses')} ${infoDot('analytics.tip.maxConsecutiveLosses')}</span><span class="sxa-wl-val">${maxLossStreak}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.avgConsecutiveLosses')} ${infoDot('analytics.tip.avgConsecutiveLosses')}</span><span class="sxa-wl-val">${avgLossStreak.toFixed(1)}</span></div>`
    }

    const streakHost = root.querySelector<HTMLElement>('[data-sxa-streak-strip]')
    if (streakHost) {
      const payoff = avgLoss < 0 ? avgWin / Math.abs(avgLoss) : null
      streakHost.innerHTML = `
        <div class="sxa-streak-pill"><div class="sxa-sp-label">${te('analytics.longestWinStreak')}</div><div class="sxa-sp-value" style="color:${GAIN}">${sxaEscapeAttrTopLevel(tCount('unit.trades', maxWinStreak, { count: maxWinStreak }))}</div></div>
        <div class="sxa-streak-pill"><div class="sxa-sp-label">${te('analytics.longestLossStreak')}</div><div class="sxa-sp-value" style="color:${LOSS}">${sxaEscapeAttrTopLevel(tCount('unit.trades', maxLossStreak, { count: maxLossStreak }))}</div></div>
        <div class="sxa-streak-pill"><div class="sxa-sp-label">${te('analytics.streak.payoff')}</div><div class="sxa-sp-value">${payoff == null ? '\u2013' : payoff.toFixed(2)}</div></div>`
    }
  }

  function renderSideDonuts(trades: SxaTrade[]) {
    destroyChart('sideTotal')
    destroyChart('sideWin')
    const host = root.querySelector<HTMLElement>('[data-sxa-side-cards]')
    if (!host) return
    const card = (side: 'Buy' | 'Sell') => {
      const list = trades.filter((t) => t.side === side)
      const label = side === 'Buy' ? te('analytics.buy') : te('analytics.sell')
      if (!list.length) {
        return `<div class="sxa-card"><div class="sxa-card-head"><h3>${label}</h3></div><p class="sxa-hint">${te('analytics.side.none', { side: label })}</p></div>`
      }
      const wins = list.filter((t) => t.pnl > 0)
      const losses = list.filter((t) => t.pnl < 0)
      const net = list.reduce((s, t) => s + t.pnl, 0)
      const rs = list.map((t) => t.returnR).filter((v): v is number => v != null)
      const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null
      const grossWin = wins.reduce((s, t) => s + t.pnl, 0)
      const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0))
      const factor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0
      const factorText = Number.isFinite(factor) ? factor.toFixed(2) : '\u221e'
      const winRate = Math.round((wins.length / list.length) * 100)
      return `<div class="sxa-card">
        <div class="sxa-card-head"><h3>${label}</h3></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.side.trades')}</span><span class="sxa-wl-val">${list.length}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.side.winRate')}</span><span class="sxa-wl-val">${winRate}% \u00b7 ${te('analytics.kpi.winLoss', { wins: wins.length, losses: losses.length })}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.side.net')}</span><span class="sxa-wl-val ${net >= 0 ? 'sxa-gain' : 'sxa-loss'}">${fmtMoney(net)}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.side.avgR')}</span><span class="sxa-wl-val">${avgR == null ? '\u2013' : `${avgR >= 0 ? '+' : ''}${avgR.toFixed(2)}R`}</span></div>
        <div class="sxa-wl-row"><span class="sxa-wl-lbl">${te('analytics.side.factor')}</span><span class="sxa-wl-val">${factorText}</span></div>
      </div>`
    }
    host.innerHTML = card('Buy') + card('Sell')
  }

  function renderSessionRadars(trades: SxaTrade[]) {
    for (const key of ['radarWinRate', 'radarTotalTrades', 'radarAvgRR', 'radarProfit']) destroyChart(key)
    const sessions: Array<'London' | 'New York' | 'Asia' | 'Out Of Session'> = ['London', 'New York', 'Asia', 'Out Of Session']
    const sessionName = (s: (typeof sessions)[number]): string => {
      if (s === 'London') return translate('analytics.session.london')
      if (s === 'New York') return translate('analytics.session.newYork')
      if (s === 'Asia') return translate('analytics.session.asia')
      return `${translate('analytics.session.outOf1')} ${translate('analytics.session.outOf2')}`
    }
    const rows = sessions.map((s) => {
      const list = trades.filter((t) => sessionForHour(new Date(t.entryTimeMs).getUTCHours()) === s)
      const wins = list.filter((t) => t.pnl > 0).length
      const losses = list.filter((t) => t.pnl < 0).length
      const net = list.reduce((sum, t) => sum + t.pnl, 0)
      const rs = list.map((t) => t.returnR).filter((v): v is number => v != null)
      const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null
      return { name: sessionName(s), n: list.length, wins, losses, net, avgR }
    })

    const host = root.querySelector<HTMLElement>('[data-sxa-session-radars]')
    if (host) {
      host.innerHTML = rows
        .map((row) => {
          const title = sxaEscapeAttrTopLevel(row.name)
          if (!row.n) {
            return `<div class="sxa-card sxa-session-card">
              <h4>${title}</h4>
              <div class="sxa-a-value">\u2013</div>
              <div class="sxa-dd-sub">${te('analytics.session.none')}</div>
            </div>`
          }
          const winRate = Math.round((row.wins / row.n) * 100)
          const avgText = row.avgR == null ? '\u2013' : `${row.avgR >= 0 ? '+' : ''}${row.avgR.toFixed(2)}R`
          const avgClass = row.avgR == null || Math.abs(row.avgR) < 0.005 ? '' : row.avgR > 0 ? 'sxa-gain' : 'sxa-loss'
          const netClass = row.net > 0.005 ? 'sxa-gain' : row.net < -0.005 ? 'sxa-loss' : ''
          return `<div class="sxa-card sxa-session-card">
            <h4>${title}</h4>
            <div class="sxa-a-value ${netClass}">${fmtMoney(row.net)}</div>
            <div class="sxa-dd-sub">${sxaEscapeAttrTopLevel(tCount('unit.trades', row.n, { count: row.n }))} \u00b7 ${winRate}%</div>
            <div class="sxa-dd-sub">${te('analytics.side.avgR')} <span class="${avgClass}">${avgText}</span></div>
          </div>`
        })
        .join('')
    }

    const note = root.querySelector<HTMLElement>('[data-sxa-session-note]')
    if (!note) return
    const active = rows.filter((row) => row.n > 0)
    if (!active.length) {
      note.textContent = translate('analytics.bucket.empty')
      return
    }
    if (active.length === 1) {
      const only = active[0]!
      note.textContent = translate('analytics.session.readOne', { session: only.name, money: fmtMoney(only.net) })
      return
    }
    const best = active.reduce((a, b) => (b.net > a.net ? b : a))
    const worst = active.reduce((a, b) => (b.net < a.net ? b : a))
    if (Math.abs(best.net - worst.net) < 0.005) {
      note.textContent = translate('analytics.session.readTied', { n: active.length, money: fmtMoney(best.net) })
      return
    }
    note.textContent = translate('analytics.session.readBest', {
      best: best.name,
      bestMoney: fmtMoney(best.net),
      worst: worst.name,
      worstMoney: fmtMoney(worst.net),
    })
  }

  function computeHourMetric(list: SxaTrade[], metric: typeof timeMetric): number {
    if (!list.length) return 0
    if (metric === 'pnl') return list.reduce((s, t) => s + t.pnl, 0)
    if (metric === 'rr') {
      const rs = list.map((t) => t.returnR).filter((v): v is number => v != null)
      return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0
    }
    if (metric === 'winrate') return (list.filter((t) => t.pnl > 0).length / list.length) * 100
    return list.reduce((s, t) => s + pctMove(t), 0) / list.length
  }

  type BucketMetric = 'pnl' | 'rr' | 'pct' | 'winrate'

  function fmtBucketValue(metric: BucketMetric, v: number): string {
    if (metric === 'pnl') return fmtMoney(v)
    if (metric === 'rr') return `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`
    if (metric === 'winrate') return `${Math.round(v)}%`
    return fmtPct(v)
  }

  /** Names the hours or weekdays that actually have trades, so a chart full of empty buckets still has a readable result. */
  function writeBucketNote(selector: string, labels: string[], lists: SxaTrade[][], values: number[], metric: BucketMetric, unitKey: MessageKey) {
    const note = root.querySelector<HTMLElement>(selector)
    if (!note) return
    const active = labels.map((label, i) => ({ label, n: lists[i]?.length ?? 0, v: values[i] ?? 0 })).filter((b) => b.n > 0)
    if (!active.length) {
      note.textContent = translate('analytics.bucket.empty')
      return
    }
    const best = active.reduce((a, b) => (b.v > a.v ? b : a))
    const worst = active.reduce((a, b) => (b.v < a.v ? b : a))
    if (active.length === 1) {
      const only = active[0]!
      note.textContent = translate('analytics.bucket.only', {
        label: only.label,
        value: fmtBucketValue(metric, only.v),
        count: tCount('unit.trades', only.n, { count: only.n }),
      })
      return
    }
    if (Math.abs(best.v - worst.v) < (metric === 'winrate' ? 0.5 : 0.005)) {
      note.textContent = translate('analytics.bucket.tied', { n: active.length, unit: translate(unitKey), value: fmtBucketValue(metric, best.v) })
      return
    }
    note.textContent = translate('analytics.bucket.spread', {
      n: active.length,
      unit: translate(unitKey),
      best: best.label,
      bestValue: fmtBucketValue(metric, best.v),
      worst: worst.label,
      worstValue: fmtBucketValue(metric, worst.v),
    })
  }

  function chartGridColors(): { zero: string; faint: string } {
    const theme = root.closest('[data-dashboard-theme]')?.getAttribute('data-dashboard-theme')
    return {
      zero: theme === 'dark' ? 'rgba(255, 255, 255, 0.38)' : 'rgba(17, 18, 20, 0.28)',
      faint: sxaFaintGridColor(root),
    }
  }

  // Rounds a step size up to a "nice" round number (1/2/5 \u00d7 10^n) so axis ticks
  // land on clean values like 5k/10k/15k instead of odd numbers like 3.6k/7.2k.
  function niceStep(rawStep: number): number {
    if (rawStep <= 0) return 1
    const pow10 = Math.pow(10, Math.floor(Math.log10(rawStep)))
    const frac = rawStep / pow10
    const niceFrac = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10
    return niceFrac * pow10
  }

  // Formats a $ axis tick, adapting precision to how far apart adjacent ticks
  // actually are (stepAbs). Blindly dividing by 1000 and rounding to whole "k"
  // (the old behaviour) collapses distinct ticks onto the same label whenever
  // the step is under ~$1k — e.g. $200/$400/$600 all became "$0k"/"$1k", and a
  // near-$100k balance range with a ~$450 spread showed "$100k" for every tick.
  function sxaAxisMoneyLabel(raw: number, stepAbs: number): string {
    const v = Number(raw)
    // Zero stays unsigned; everything above it gets an explicit "+" to match
    // the "-" that negative ticks already carry, instead of positive values
    // looking unsigned/default while negative ones are visibly marked.
    const sign = v < 0 ? '-' : v > 0 ? '+' : ''
    const abs = Math.abs(v)
    const step = Math.abs(stepAbs) || abs || 1
    if (step < 1000) {
      // Sub-$1k spacing — show plain dollar amounts instead of a lossy "k" label.
      return `${sign}$${Math.round(abs).toLocaleString()}`
    }
    // Wide range — "k" is fine, but keep enough decimals that ticks spaced
    // `step` apart never collapse onto an identical rounded label.
    const decimals = step % 1000 === 0 ? 0 : step < 10000 ? 2 : 1
    return `${sign}$${(abs / 1000).toFixed(decimals)}k`
  }

  function renderTimeBarChart(trades: SxaTrade[]) {
    const axisColor = sxaAxisLabelColor(root)
    const grid = chartGridColors()
    const buckets: SxaTrade[][] = Array.from({ length: 24 }, () => [])
    for (const t of trades) buckets[new Date(t.entryTimeMs).getUTCHours()]!.push(t)
    const values = buckets.map((list) => computeHourMetric(list, timeMetric))
    // Win rate is always 0-100%, so it gets a fixed 0-100 axis instead of the
    // zero-mirrored scaling used for P/L, RR and % Profit (which can go negative).
    const isWinRate = timeMetric === 'winrate'
    // Mirror the axis around zero so the positive and negative ranges are symmetric
    // (i.e. max === -min), instead of Chart.js's default asymmetric auto-scaling.
    // Also snap the step size to a "nice" round number so ticks read like
    // 0/5k/10k/15k/20k instead of uneven values like 0/-5k/-10k/-14k.
    const maxAbs = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    const step = isWinRate ? 25 : maxAbs === 0 ? 1 : niceStep((maxAbs * 1.1) / 4)
    const axisMin = isWinRate ? 0 : maxAbs === 0 ? -1 : -Math.ceil((maxAbs * 1.1) / step) * step
    const axisBound = isWinRate ? 100 : maxAbs === 0 ? 1 : Math.ceil((maxAbs * 1.1) / step) * step

    destroyChart('timeBar')
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-time-bar-canvas]')
    if (!canvas) return
    const barDataset = { data: values, backgroundColor: values.map((v) => (isWinRate ? BRAND : v >= 0 ? GAIN : LOSS)), borderRadius: 3, maxBarThickness: 22, barPercentage: 0.7, categoryPercentage: 0.85 }
    const lineDataset = {
      data: values,
      borderColor: BRAND,
      backgroundColor: BRAND + '22',
      fill: true,
      tension: 0.3,
      borderWidth: 2,
      pointRadius: 3,
      pointBackgroundColor: values.map((v) => (isWinRate ? BRAND : v >= 0 ? GAIN : LOSS)),
      pointBorderColor: values.map((v) => (isWinRate ? BRAND : v >= 0 ? GAIN : LOSS)),
    }
    // Each bucket covers the full hour (e.g. a trade at 4:37 falls in the "4:00-4:59" bucket),
    // so the label spells out the whole span to avoid implying trades only land on the hour.
    charts.timeBar = new Chart(canvas, {
      type: timeChartType,
      plugins: [sxAxisLinePlugin],
      data: {
        labels: Array.from({ length: 24 }, (_, h) => `${h}:00-${h}:59`),
        datasets: [timeChartType === 'bar' ? barDataset : lineDataset],
      },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (i) => {
                const n = buckets[i.dataIndex]?.length ?? 0
                return `${fmtBucketValue(timeMetric, Number(i.parsed.y))} \u00b7 ${tCount('unit.trades', n, { count: n })}`
              },
            },
          },
        },
        scales: {
          y: {
            min: axisMin,
            max: axisBound,
            afterFit: (scale) => {
              // Chart.js sometimes measures the tick label width before the
              // mono font has fully loaded, reserving a hair too little space
              // and clipping the leading "$" off negative values. Pad it out
              // just enough to avoid clipping without leaving a visible gutter.
              scale.width += 4
            },
            ticks: {
              font: { family: 'IBM Plex Mono', size: 10.5 },
              color: axisColor,
              stepSize: timeMetric === 'pnl' || isWinRate ? step : undefined,
              callback: (v) => (timeMetric === 'pnl' ? sxaAxisMoneyLabel(Number(v), step) : isWinRate ? Number(v).toFixed(0) + '%' : Number(v).toFixed(1)),
            },
            // The zero line doubles as the chart's x-axis (bars grow up/down from it), so
            // it stays solid; every other horizontal gridline is dotted for less visual noise.
            // Chart.js draws gridlines using the scale's `border.dash`, not `grid.borderDash`.
            // `drawTicks` is off so no tick stubs poke out to the left of the
            // y-axis line into the label gutter.
            grid: {
              color: (ctx) => (ctx.tick?.value === 0 ? grid.zero : grid.faint),
              lineWidth: (ctx) => (ctx.tick?.value === 0 ? 1.25 : 1),
              drawTicks: false,
            },
            border: { display: false, dash: (ctx) => (ctx.tick?.value === 0 ? [] : [4, 4]) },
          },
          x: { ticks: { font: { size: 9 }, color: axisColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { display: false }, border: { display: false } },
        },
      },
    })
    writeBucketNote('[data-sxa-time-note]', Array.from({ length: 24 }, (_, h) => `${h}:00`), buckets, values, timeMetric, 'analytics.bucket.hours')
  }

  function renderDayBarChart(trades: SxaTrade[]) {
    const axisColor = sxaAxisLabelColor(root)
    const grid = chartGridColors()
    const dowFmt = new Intl.DateTimeFormat(activeLocaleTag(), { weekday: 'short' })
    // Jan 7 2024 was a Sunday, so index 0 matches getUTCDay().
    const days = Array.from({ length: 7 }, (_, i) => dowFmt.format(new Date(2024, 0, 7 + i)))
    const dayBuckets = days.map((_, i) => trades.filter((t) => new Date(t.entryTimeMs).getUTCDay() === i))
    const totals = dayBuckets.map((list) => computeHourMetric(list, dayMetric))
    // Win rate is always 0-100%, so it gets a fixed 0-100 axis instead of the
    // zero-mirrored scaling used for P/L, RR and % Profit (which can go negative).
    const isWinRate = dayMetric === 'winrate'
    // Mirror the axis around zero (max === -min) with a "nice" round step size,
    // same treatment as the Performance by time chart.
    const maxAbs = totals.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    const step = isWinRate ? 25 : maxAbs === 0 ? 1 : niceStep((maxAbs * 1.1) / 4)
    const axisMin = isWinRate ? 0 : maxAbs === 0 ? -1 : -Math.ceil((maxAbs * 1.1) / step) * step
    const axisBound = isWinRate ? 100 : maxAbs === 0 ? 1 : Math.ceil((maxAbs * 1.1) / step) * step

    destroyChart('dayBar')
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-day-bar-canvas]')
    if (!canvas) return
    const dayBarDataset = { data: totals, backgroundColor: totals.map((v) => (isWinRate ? BRAND : v >= 0 ? GAIN : LOSS)), borderRadius: 6, maxBarThickness: 48, barPercentage: 0.6, categoryPercentage: 0.8 }
    const dayLineDataset = {
      data: totals,
      borderColor: BRAND,
      backgroundColor: BRAND + '22',
      fill: true,
      tension: 0.3,
      borderWidth: 2,
      pointRadius: 4,
      pointBackgroundColor: totals.map((v) => (isWinRate ? BRAND : v >= 0 ? GAIN : LOSS)),
      pointBorderColor: totals.map((v) => (isWinRate ? BRAND : v >= 0 ? GAIN : LOSS)),
    }
    charts.dayBar = new Chart(canvas, {
      type: dayChartType,
      plugins: [sxAxisLinePlugin],
      data: { labels: days, datasets: [dayChartType === 'bar' ? dayBarDataset : dayLineDataset] },
      options: {
        responsive: true,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (i) => {
                const n = dayBuckets[i.dataIndex]?.length ?? 0
                return `${fmtBucketValue(dayMetric, Number(i.parsed.y))} \u00b7 ${tCount('unit.trades', n, { count: n })}`
              },
            },
          },
        },
        scales: {
          y: {
            min: axisMin,
            max: axisBound,
            afterFit: (scale) => {
              scale.width += 4
            },
            ticks: {
              font: { family: 'IBM Plex Mono', size: 10.5 },
              color: axisColor,
              stepSize: dayMetric === 'pnl' || isWinRate ? step : undefined,
              callback: (v) => (dayMetric === 'pnl' ? sxaAxisMoneyLabel(Number(v), step) : isWinRate ? Number(v).toFixed(0) + '%' : Number(v).toFixed(1)),
            },
            // The zero line doubles as the chart's x-axis (bars grow up/down from it), so
            // it stays solid; every other horizontal gridline is dotted for less visual noise.
            // Chart.js draws gridlines using the scale's `border.dash`, not `grid.borderDash`.
            // `drawTicks` is off so no tick stubs poke out to the left of the
            // y-axis line into the label gutter.
            grid: {
              color: (ctx) => (ctx.tick?.value === 0 ? grid.zero : grid.faint),
              lineWidth: (ctx) => (ctx.tick?.value === 0 ? 1.25 : 1),
              drawTicks: false,
            },
            border: { display: false, dash: (ctx) => (ctx.tick?.value === 0 ? [] : [4, 4]) },
          },
          x: { ticks: { font: { size: 12 }, color: axisColor }, grid: { display: false }, border: { display: false } },
        },
      },
    })
    writeBucketNote('[data-sxa-day-note]', days, dayBuckets, totals, dayMetric, 'analytics.bucket.days')
  }

  function renderMonthGrid(trades: SxaTrade[]) {
    const startingBalance = opts.getStartingBalance()
    const monthNames = sxaMonthNames('short')
    const years = Array.from(new Set(trades.map((t) => new Date(t.entryTimeMs).getUTCFullYear()))).sort()

    const monthlyPnl: Record<number, (number | null)[]> = {}
    for (const y of years) monthlyPnl[y] = new Array(12).fill(null)
    for (const t of trades) {
      const d = new Date(t.entryTimeMs)
      const y = d.getUTCFullYear()
      const m = d.getUTCMonth()
      if (monthlyPnl[y]![m] === null) monthlyPnl[y]![m] = 0
      monthlyPnl[y]![m] = (monthlyPnl[y]![m] ?? 0) + t.pnl
    }

    let runningBalance = startingBalance
    const monthlyPct: Record<number, (number | null)[]> = {}
    for (const y of years) monthlyPct[y] = new Array(12).fill(null)
    for (const y of years) {
      for (let m = 0; m < 12; m++) {
        const pnl = monthlyPnl[y]![m]
        if (pnl === null) continue
        const base = monthBalanceBasis === 'initial' ? startingBalance : runningBalance
        monthlyPct[y]![m] = base !== 0 ? (pnl / base) * 100 : 0
        runningBalance += pnl
      }
    }

    const cellColor = (pct: number | null) => {
      if (pct === null) return ''
      const intensity = Math.min(Math.abs(pct) / 15, 1)
      return pct >= 0
        ? `background:rgba(26,157,92,${0.12 + intensity * 0.5}); color:${intensity > 0.4 ? '#fff' : '#0b6b3a'};`
        : `background:rgba(214,69,90,${0.12 + intensity * 0.5}); color:${intensity > 0.4 ? '#fff' : '#a3313f'};`
    }

    let html = '<thead><tr><th></th>' + monthNames.map((m) => `<th>${m}</th>`).join('') + `<th>${te('analytics.ytd')}</th></tr></thead><tbody>`
    for (const y of years) {
      const ytdPnl = monthlyPnl[y]!.reduce((s: number, v) => s + (v ?? 0), 0)
      const ytdPct = startingBalance !== 0 ? (ytdPnl / startingBalance) * 100 : 0
      html +=
        `<tr><td class="sxa-year-label">${y}</td>` +
        monthlyPct[y]!.map((pct) => `<td><div class="sxa-month-cell${pct === null ? ' sxa-month-cell--empty' : ''}" style="${cellColor(pct)}">${pct === null ? '\u2013' : fmtPct(pct)}</div></td>`).join('') +
        `<td><div class="sxa-month-cell" style="${cellColor(ytdPct)}">${fmtPct(ytdPct)}</div></td></tr>`
    }
    const grandTotalPnl = trades.reduce((s, t) => s + t.pnl, 0)
    const grandTotalPct = startingBalance !== 0 ? (grandTotalPnl / startingBalance) * 100 : 0
    html +=
      `<tr><td></td><td colspan="12" class="sxa-month-total-label">${te('analytics.total')}</td>` +
      `<td><div class="sxa-month-cell" style="${cellColor(grandTotalPct)}">${fmtPct(grandTotalPct)}</div></td></tr>`
    html += '</tbody>'

    const table = root.querySelector<HTMLElement>('[data-sxa-month-grid]')
    if (table) table.innerHTML = years.length ? html : ''

    const note = root.querySelector<HTMLElement>('[data-sxa-month-note]')
    if (!note) return
    const active: Array<{ label: string; pct: number }> = []
    for (const y of years) {
      for (let m = 0; m < 12; m++) {
        const pct = monthlyPct[y]![m]
        if (pct == null) continue
        active.push({ label: `${monthNames[m]} ${y}`, pct })
      }
    }
    if (!active.length) {
      note.textContent = translate('analytics.bucket.empty')
      return
    }
    const best = active.reduce((a, b) => (b.pct > a.pct ? b : a))
    const worst = active.reduce((a, b) => (b.pct < a.pct ? b : a))
    if (active.length === 1) {
      note.textContent = translate('analytics.month.only', { month: best.label, pct: fmtPct(best.pct) })
      return
    }
    if (Math.abs(best.pct - worst.pct) < 0.005) {
      note.textContent = translate('analytics.month.tied', { n: active.length, pct: fmtPct(best.pct) })
      return
    }
    note.textContent = translate('analytics.month.spread', {
      best: best.label,
      bestPct: fmtPct(best.pct),
      worst: worst.label,
      worstPct: fmtPct(worst.pct),
    })
  }

  function tradesOnDay(trades: SxaTrade[], y: number, m: number, d: number): SxaTrade[] {
    return trades.filter((t) => {
      const dt = new Date(t.entryTimeMs)
      return dt.getUTCFullYear() === y && dt.getUTCMonth() === m && dt.getUTCDate() === d
    })
  }

  function dayCellValue(dayTrades: SxaTrade[], balanceRef: { value: number }): { display: string; raw: number; count: number } | null {
    if (!dayTrades.length) return null
    const pnl = dayTrades.reduce((s, t) => s + t.pnl, 0)
    if (calMetric === 'dollar') return { display: fmtPlain(pnl), raw: pnl, count: dayTrades.length }
    if (calMetric === 'rr') {
      const rs = dayTrades.map((t) => t.returnR).filter((v): v is number => v != null)
      const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0
      return { display: avgR.toFixed(2) + 'R', raw: avgR, count: dayTrades.length }
    }
    if (calMetric === 'winrate') {
      const winRate = (dayTrades.filter((t) => t.pnl > 0).length / dayTrades.length) * 100
      return { display: winRate.toFixed(0) + '%', raw: winRate, count: dayTrades.length }
    }
    const base = calBasis === 'initial' ? opts.getStartingBalance() : balanceRef.value
    const pct = base !== 0 ? (pnl / base) * 100 : 0
    return { display: (pct >= 0 ? '+' : '') + pct.toFixed(2) + '%', raw: pct, count: dayTrades.length }
  }

  function renderCalendarMonth(allTrades: SxaTrade[], trades: SxaTrade[], year: number, month: number, container: HTMLElement, mini: boolean) {
    const startingBalance = opts.getStartingBalance()
    const firstDay = new Date(Date.UTC(year, month, 1))
    const startOffset = (firstDay.getUTCDay() + 6) % 7
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()

    let runningBalance = startingBalance
    for (const t of allTrades) {
      if (t.entryTimeMs < firstDay.getTime()) runningBalance += t.pnl
    }
    const balanceRef = { value: runningBalance }

    const cellClass = mini ? 'sxa-cal-mini-cell' : 'sxa-cal-cell'
    let html = ''
    if (!mini) {
      // Jan 1 2024 was a Monday, so offsets 0..6 give Mon..Sun in the active language.
      const dowFmt = new Intl.DateTimeFormat(activeLocaleTag(), { weekday: 'short' })
      for (let i = 0; i < 7; i++) html += `<div class="sxa-cal-dow">${dowFmt.format(new Date(2024, 0, 1 + i))}</div>`
    }
    for (let i = 0; i < startOffset; i++) html += `<div class="${cellClass} sxa-cal-cell--other"></div>`

    for (let d = 1; d <= daysInMonth; d++) {
      const dayTrades = tradesOnDay(trades, year, month, d)
      const val = dayCellValue(dayTrades, balanceRef)
      balanceRef.value += dayTrades.reduce((s, t) => s + t.pnl, 0)

      if (!val) {
        html += `<div class="${cellClass}">${mini ? d : `<div class="sxa-cd-num">${d}</div>`}</div>`
      } else {
        // Win rate is a 0-100% scale with no natural positive/negative sign, so it's
        // recentered on 50% (above = green/"good", below = red/"bad") instead of using
        // the signed-value coloring the other metrics (P/L, RR, % return) already have.
        const isWinRate = calMetric === 'winrate'
        const colorVal = isWinRate ? val.raw - 50 : val.raw
        const intensity = mini ? 0.85 : Math.min(Math.abs(colorVal) / (calMetric === 'dollar' ? 2000 : calMetric === 'rr' ? 2 : isWinRate ? 50 : 3), 1)
        const bg = colorVal >= 0 ? `rgba(26,157,92,${0.35 + intensity * 0.55})` : `rgba(214,69,90,${0.35 + intensity * 0.55})`
        if (mini) {
          html += `<div class="${cellClass} sxa-cal-cell--data" style="background:${bg};" title="${val.display} \u00b7 ${sxaEscapeAttrTopLevel(tCount('unit.trades', val.count, { count: val.count }))}">${d}</div>`
        } else {
          html += `<div class="${cellClass} sxa-cal-cell--data" style="background:${bg};">
            <div class="sxa-cd-num">${d}</div>
            <div class="sxa-cd-val">${val.display}</div>
            <div class="sxa-cd-count">${sxaEscapeAttrTopLevel(tCount('unit.trades', val.count, { count: val.count }))}</div>
          </div>`
        }
      }
    }
    container.innerHTML = mini ? html : `<div class="sxa-cal-grid">${html}</div>`
  }

  function renderCalendar(trades: SxaTrade[]) {
    const container = root.querySelector<HTMLElement>('[data-sxa-cal-container]')
    const label = root.querySelector<HTMLElement>('[data-sxa-cal-label]')
    if (!container || !label) return
    const monthNames = sxaMonthNames('long')

    const year = calDate.getUTCFullYear()
    const month = calDate.getUTCMonth()
    if (calView === 'month') {
      label.textContent = `${monthNames[month]} ${year}`
      renderCalendarMonth(trades, trades, year, month, container, false)
    } else {
      label.textContent = `${year}`
      container.innerHTML = `<div class="sxa-cal-year-grid">${monthNames.map((_, m) => `<div class="sxa-cal-mini-month"><h5>${monthNames[m]}</h5><div class="sxa-cal-mini-grid" data-sxa-mini-cal="${m}"></div></div>`).join('')}</div>`
      monthNames.forEach((_, m) => {
        const host = container.querySelector<HTMLElement>(`[data-sxa-mini-cal="${m}"]`)
        if (host) renderCalendarMonth(trades, trades, year, m, host, true)
      })
    }

    const read = root.querySelector<HTMLElement>('[data-sxa-cal-read]')
    if (read) {
      const periodTrades = trades.filter((t) => {
        const d = new Date(t.entryTimeMs)
        if (d.getUTCFullYear() !== year) return false
        return calView === 'year' || d.getUTCMonth() === month
      })
      const period = calView === 'month' ? `${monthNames[month]} ${year}` : String(year)
      if (!periodTrades.length) {
        read.textContent = translate('analytics.cal.empty', { period })
      } else {
        const net = periodTrades.reduce((s, t) => s + t.pnl, 0)
        read.textContent = translate('analytics.cal.read', {
          count: tCount('unit.trades', periodTrades.length, { count: periodTrades.length }),
          period,
          money: fmtMoney(net),
        })
      }
    }
  }

  type DrawdownEpisode = {
    peakTimeMs: number
    troughTimeMs: number
    endTimeMs: number
    depthPct: number
    depthDollar: number
    recovered: boolean
  }

  /** Splits the equity curve into drawdown episodes: each run from a peak down
   * to its deepest point, ending either when a new equity high is made
   * (recovered) or at the last trade (still open). */
  function detectDrawdownEpisodes(trades: SxaTrade[], startingBalance: number): DrawdownEpisode[] {
    let equity = startingBalance
    let peak = startingBalance
    let peakTimeMs = trades.length ? trades[0]!.entryTimeMs : Date.now()
    let inEpisode = false
    let troughDepthPct = 0
    let troughDepthDollar = 0
    let troughTimeMs = peakTimeMs
    const episodes: DrawdownEpisode[] = []
    const stamp = (t: SxaTrade) => t.exitTimeMs || t.entryTimeMs

    for (const t of trades) {
      equity += t.pnl
      const at = stamp(t)
      if (equity >= peak) {
        if (inEpisode) {
          episodes.push({ peakTimeMs, troughTimeMs, endTimeMs: at, depthPct: troughDepthPct, depthDollar: troughDepthDollar, recovered: true })
        }
        peak = equity
        peakTimeMs = at
        inEpisode = false
        troughDepthPct = 0
        troughDepthDollar = 0
      } else {
        const depthDollar = peak - equity
        const depthPct = peak > 0 ? (depthDollar / peak) * 100 : 0
        if (!inEpisode || depthPct > troughDepthPct) {
          troughDepthPct = depthPct
          troughDepthDollar = depthDollar
          troughTimeMs = at
        }
        inEpisode = true
      }
    }
    if (inEpisode && trades.length) {
      episodes.push({
        peakTimeMs,
        troughTimeMs,
        endTimeMs: stamp(trades[trades.length - 1]!),
        depthPct: troughDepthPct,
        depthDollar: troughDepthDollar,
        recovered: false,
      })
    }
    return episodes
  }

  function fmtDrawdownSpan(ms: number): string {
    const abs = Math.max(0, ms)
    const min = abs / 60_000
    if (min < 90) return `${Math.max(1, Math.round(min))}m`
    const hr = abs / 3_600_000
    if (hr < 48) return `${hr < 10 ? hr.toFixed(1) : Math.round(hr)}h`
    return `${(abs / 86_400_000).toFixed(1)}d`
  }

  function renderDrawdown(trades: SxaTrade[]) {
    const startingBalance = opts.getStartingBalance()
    const episodes = detectDrawdownEpisodes(trades, startingBalance)
    let equity = startingBalance
    let peak = startingBalance
    const curve = [{ t: trades[0]?.entryTimeMs ?? Date.now(), ddPct: 0, ddDollar: 0, equity }]
    for (const t of trades) {
      equity += t.pnl
      peak = Math.max(peak, equity)
      const ddDollar = Math.max(0, peak - equity)
      const ddPct = peak > 0 ? (ddDollar / peak) * 100 : 0
      curve.push({ t: t.exitTimeMs || t.entryTimeMs, ddPct, ddDollar, equity })
    }
    const last = curve[curve.length - 1]!

    destroyChart('drawdown')
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-drawdown-canvas]')
    if (canvas) {
      const axisColor = sxaAxisLabelColor(root)
      const labels = curve.map((p) =>
        new Date(p.t).toLocaleString(activeLocaleTag(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
      )
      const values = curve.map((p) => -(ddUnit === 'pct' ? p.ddPct : p.ddDollar))
      const showPoints = curve.length <= 12
      charts.drawdown = new Chart(canvas, {
        type: 'line',
        plugins: [sxAxisLinePlugin],
        data: {
          labels,
          datasets: [
            {
              data: values,
              borderColor: LOSS,
              backgroundColor: 'rgba(210, 84, 74, 0.16)',
              borderWidth: 2,
              pointRadius: showPoints ? 3 : 0,
              pointHoverRadius: 4,
              pointBackgroundColor: LOSS,
              fill: 'origin',
              tension: 0,
            },
          ],
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => labels[items[0]?.dataIndex ?? 0] ?? '',
                label: (item) => {
                  const p = curve[item.dataIndex]
                  if (!p) return ''
                  return [`${p.ddPct.toFixed(2)}%`, fmtPlain(p.ddDollar), `${te('analytics.kpi.accountBalance')} ${fmtPlain(p.equity)}`]
                },
              },
            },
          },
          scales: {
            y: {
              max: 0,
              afterFit: (scale) => {
                scale.width += 8
              },
              ticks: {
                font: { family: 'IBM Plex Mono', size: 10.5 },
                color: axisColor,
                callback: (v) => {
                  const n = Math.abs(Number(v))
                  if (ddUnit === 'pct') return n === 0 ? '0%' : `${n.toFixed(n >= 10 ? 1 : 2)}%`
                  if (n === 0) return '$0'
                  const digits = n >= 1000 ? 0 : 2
                  return '$' + n.toLocaleString(activeLocaleTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
                },
              },
              grid: { color: sxaFaintGridColor(root), lineWidth: 1, drawTicks: false },
              border: { display: false },
            },
            x: {
              ticks: { font: { size: 10.5 }, color: axisColor, maxTicksLimit: 6, maxRotation: 0 },
              grid: { display: false },
              border: { display: false },
            },
          },
        },
      })
    }

    const maxDD = episodes.length ? Math.max(...episodes.map((e) => e.depthPct)) : 0
    const maxDDDollar = episodes.length ? Math.max(...episodes.map((e) => e.depthDollar)) : 0
    const avgDD = episodes.length ? episodes.reduce((s, e) => s + e.depthPct, 0) / episodes.length : 0
    const avgDDDollar = episodes.length ? episodes.reduce((s, e) => s + e.depthDollar, 0) / episodes.length : 0
    const recovered = episodes.filter((e) => e.recovered)
    const openCount = episodes.length - recovered.length
    const avgRecoveryMs = recovered.length ? recovered.reduce((s, e) => s + (e.endTimeMs - e.troughTimeMs), 0) / recovered.length : 0
    const spanDays = trades.length > 1 ? (curve[curve.length - 1]!.t - curve[0]!.t) / 86_400_000 : 0
    const weekly = spanDays >= 1 ? (episodes.length / spanDays) * 7 : null
    const moneyShort = (n: number) => {
      const digits = Math.abs(n) >= 1000 ? 0 : 2
      return '$' + Math.abs(n).toLocaleString(activeLocaleTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
    }
    const recoveryLabel = !episodes.length ? '\u2014' : recovered.length ? fmtDrawdownSpan(avgRecoveryMs) : te('analytics.dd.stillOpen')
    const episodeSub = openCount
      ? te('analytics.dd.openCount', { n: openCount }) + (weekly != null ? ` \u00b7 ${weekly.toFixed(1)}/${te('analytics.unitWeek')}` : '')
      : weekly != null
        ? `${weekly.toFixed(1)}/${te('analytics.unitWeek')}`
        : te('analytics.dd.recovered')

    const statsHost = root.querySelector<HTMLElement>('[data-sxa-drawdown-stats]')
    if (statsHost) {
      const atHigh = last.ddDollar <= 0.005
      const primaryMax = maxDD <= 0 ? (ddUnit === 'pct' ? '0%' : '$0') : ddUnit === 'pct' ? `-${maxDD.toFixed(2)}%` : `-${moneyShort(maxDDDollar)}`
      const subMax = ddUnit === 'pct' ? moneyShort(maxDDDollar) : `${maxDD.toFixed(2)}%`
      const subAvg = avgDD <= 0 ? (ddUnit === 'pct' ? '$0' : '0%') : ddUnit === 'pct' ? moneyShort(avgDDDollar) : `${avgDD.toFixed(2)}%`
      const primaryNow = atHigh ? (ddUnit === 'pct' ? '0%' : '$0') : ddUnit === 'pct' ? `-${last.ddPct.toFixed(2)}%` : `-${moneyShort(last.ddDollar)}`
      const subNow = atHigh ? te('analytics.dd.atHigh') : ddUnit === 'pct' ? moneyShort(last.ddDollar) : `${last.ddPct.toFixed(2)}%`
      statsHost.innerHTML = `
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.maxDrawdown')} ${infoDot('analytics.tip.maxDrawdown')}</div><div class="sxa-a-value">${primaryMax}</div><div class="sxa-dd-sub">${subMax}</div></div>
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.dd.current')} ${infoDot('analytics.tip.currentDrawdown')}</div><div class="sxa-a-value">${primaryNow}</div><div class="sxa-dd-sub">${subNow}</div></div>
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.timeToRecovery')} ${infoDot('analytics.tip.timeToRecovery')}</div><div class="sxa-a-value">${recoveryLabel}</div><div class="sxa-dd-sub">${te('analytics.avgDrawdownEquity')} ${subAvg}</div></div>
        <div class="sxa-accent-card"><div class="sxa-a-label">${te('analytics.drawdownFrequency')} ${infoDot('analytics.tip.drawdownFrequency')}</div><div class="sxa-a-value">${episodes.length}</div><div class="sxa-dd-sub">${episodes.length ? episodeSub : '\u2014'}</div></div>`
    }

    const listHost = root.querySelector<HTMLElement>('[data-sxa-dd-episodes]')
    if (listHost) {
      if (!episodes.length) {
        listHost.innerHTML = `<p class="sxa-mc-note">${te('analytics.dd.none')}</p>`
      } else {
        const when = (ms: number) => new Date(ms).toLocaleString(activeLocaleTag(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
        const rows = episodes
          .map(
            (e) => `
          <tr>
            <td>${when(e.peakTimeMs)}</td>
            <td>-${e.depthPct.toFixed(2)}%</td>
            <td>${fmtPlain(-e.depthDollar)}</td>
            <td>${fmtDrawdownSpan(e.endTimeMs - e.peakTimeMs)}</td>
            <td>${e.recovered ? te('analytics.dd.recovered') : te('analytics.dd.stillOpen')}</td>
          </tr>`,
          )
          .join('')
        listHost.innerHTML = `
          <div class="sxa-section-title" style="margin:18px 0 10px;">${te('analytics.dd.episodeTitle')}</div>
          <div style="overflow-x:auto;">
            <table class="sxa-rr-results-table">
              <thead><tr><th>${te('analytics.dd.started')}</th><th>${te('analytics.dd.depth')}</th><th>${te('analytics.dd.loss')}</th><th>${te('analytics.dd.length')}</th><th>${te('analytics.dd.status')}</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>`
      }
    }
  }

  function computeMcDefaults(trades: SxaTrade[]) {
    const wins = trades.filter((t) => t.pnl > 0)
    const losses = trades.filter((t) => t.pnl < 0)
    const avgGain = wins.length ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 500
    const avgLoss = losses.length ? Math.abs(losses.reduce((s, t) => s + t.pnl, 0) / losses.length) : 300
    const winRate = trades.length ? (wins.length / trades.length) * 100 : 50
    return { avgGain, avgLoss, winRate }
  }

  // Number box + up/down stepper, matching the chart page footer's market quantity box.
  const mcNumField = (attr: string, value: string | number, extraAttrs: string): string => `
      <div class="sxa-mc-num">
        <input type="number" ${attr} value="${value}" ${extraAttrs}>
        <div class="sxa-mc-num__stepper">
          <button type="button" class="sxa-mc-num__btn" data-sxa-mc-num-step="${attr}:1" aria-label="${te('analytics.increase')}"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i></button>
          <button type="button" class="sxa-mc-num__btn" data-sxa-mc-num-step="${attr}:-1" aria-label="${te('analytics.decrease')}"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
        </div>
      </div>`

  function renderMcInputs(trades: SxaTrade[]) {
    const d = computeMcDefaults(trades)
    const startingBalance = opts.getStartingBalance()
    const host = root.querySelector<HTMLElement>('[data-sxa-mc-input-grid]')
    if (!host) return
    host.innerHTML = `
      <div class="sxa-mc-field sxa-mc-field--nsim"><label>${te('analytics.mc.nSimulations')}</label>${mcNumField('data-sxa-mc-nsim', 200, 'min="1" max="1000" step="10"')}</div>
      <div class="sxa-mc-field"><label>${te('analytics.mc.tradesPerSim')}</label>${mcNumField('data-sxa-mc-trades', 200, 'min="10" max="1000" step="10"')}</div>
      <div class="sxa-mc-field"><label>${te('analytics.mc.startBalance')}</label>${mcNumField('data-sxa-mc-start', startingBalance, 'step="1000"')}</div>
      <div class="sxa-mc-field"><label>${te('analytics.mc.avgGain')}</label>${mcNumField('data-sxa-mc-gain', d.avgGain.toFixed(2), 'step="1"')}</div>
      <div class="sxa-mc-field"><label>${te('analytics.mc.avgLoss')}</label>${mcNumField('data-sxa-mc-loss', d.avgLoss.toFixed(2), 'step="1"')}</div>
      <div class="sxa-mc-field"><label>${te('analytics.mc.winRatePct')}</label>${mcNumField('data-sxa-mc-winrate', d.winRate.toFixed(2), 'step="0.1" min="0" max="100"')}</div>
      <button type="button" class="sxa-export-btn" data-sxa-mc-reset>${te('analytics.mc.resetValues')}</button>
      <button type="button" class="sxa-run-btn" data-sxa-mc-run>${te('analytics.mc.startSimulation')}</button>`
  }

  function runMonteCarloFromInputs() {
    const trades = getFilteredTrades()
    const startingBalance = opts.getStartingBalance()
    const readNum = (sel: string, fallback: number) => {
      const raw = root.querySelector<HTMLInputElement>(sel)?.value ?? ''
      const n = Number(raw)
      return Number.isFinite(n) ? n : fallback
    }
    const nSim = Math.min(1000, Math.max(1, Math.round(readNum('[data-sxa-mc-nsim]', 200))))
    const tradesPerSim = Math.min(1000, Math.max(2, Math.round(readNum('[data-sxa-mc-trades]', 200))))
    const startBalance = readNum('[data-sxa-mc-start]', startingBalance)
    const avgGain = Math.max(0, readNum('[data-sxa-mc-gain]', 500))
    const avgLoss = Math.max(0, readNum('[data-sxa-mc-loss]', 300))
    const winRate = Math.min(1, Math.max(0, readNum('[data-sxa-mc-winrate]', 50) / 100))
    const rand = mulberry32(mcSeed++)
    const winPool = trades.filter((t) => t.pnl > 0).map((t) => t.pnl)
    const lossPool = trades.filter((t) => t.pnl < 0).map((t) => Math.abs(t.pnl))
    const poolMean = (pool: number[]) => (pool.length ? pool.reduce((a, b) => a + b, 0) / pool.length : 0)
    const winMean = poolMean(winPool)
    const lossMean = poolMean(lossPool)
    const pickSize = (pool: number[], mean: number, target: number) => {
      if (!pool.length || mean <= 0 || target === 0) return target
      return pool[Math.floor(rand() * pool.length)]! * (target / mean)
    }

    const paths: number[][] = []
    const finals: number[] = []
    const maxDrawdowns: number[] = []
    const profitFactors: number[] = []
    const maxLossStreaks: number[] = []

    for (let p = 0; p < nSim; p++) {
      let equity = startBalance
      let peak = startBalance
      let maxDd = 0
      const path = [equity]
      let grossProfit = 0
      let grossLoss = 0
      let curLossStreak = 0
      let maxLossStreak = 0

      for (let i = 0; i < tradesPerSim; i++) {
        const isWin = rand() < winRate
        const delta = isWin ? pickSize(winPool, winMean, avgGain) : -pickSize(lossPool, lossMean, avgLoss)
        equity += delta
        if (delta > 0) {
          grossProfit += delta
          curLossStreak = 0
        } else if (delta < 0) {
          grossLoss += -delta
          curLossStreak++
          maxLossStreak = Math.max(maxLossStreak, curLossStreak)
        } else {
          curLossStreak = 0
        }
        peak = Math.max(peak, equity)
        maxDd = Math.max(maxDd, peak > 0 ? ((peak - equity) / peak) * 100 : 0)
        path.push(equity)
      }
      paths.push(path)
      finals.push(equity)
      maxDrawdowns.push(maxDd)
      profitFactors.push(grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Number.POSITIVE_INFINITY : 0)
      maxLossStreaks.push(maxLossStreak)
    }

    const percentile = (sorted: number[], p: number) => {
      if (!sorted.length) return 0
      const idx = (sorted.length - 1) * p
      const lo = Math.floor(idx)
      const hi = Math.ceil(idx)
      if (lo === hi) return sorted[lo]!
      return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo)
    }
    const steps = tradesPerSim + 1
    const band = (p: number) => {
      const out = new Array<number>(steps)
      for (let i = 0; i < steps; i++) {
        const col = paths.map((path) => path[i]!).sort((a, b) => a - b)
        out[i] = percentile(col, p)
      }
      return out
    }
    const p05 = band(0.05)
    const p25 = band(0.25)
    const medianPath = band(0.5)
    const p75 = band(0.75)
    const p95 = band(0.95)
    const sortedFinals = [...finals].sort((a, b) => a - b)
    const avgFinal = finals.reduce((a, b) => a + b, 0) / finals.length
    const medianFinal = percentile(sortedFinals, 0.5)
    const p05Final = percentile(sortedFinals, 0.05)
    const p95Final = percentile(sortedFinals, 0.95)
    const chanceOfProfit = (finals.filter((v) => v > startBalance).length / finals.length) * 100
    const medianDrawdown = percentile([...maxDrawdowns].sort((a, b) => a - b), 0.5)
    const sortedPf = [...profitFactors].sort((a, b) => a - b)
    const medianPf = percentile(sortedPf, 0.5)
    const medianLossStreak = percentile([...maxLossStreaks].sort((a, b) => a - b), 0.5)

    destroyChart('mc')
    const axisColor = sxaAxisLabelColor(root)
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-mc-canvas]')
    const tooltipPanel = root.querySelector<HTMLElement>('[data-sxa-mc-tooltip]')
    if (tooltipPanel && !tooltipPanel.dataset.hoverBound) {
      tooltipPanel.dataset.hoverBound = '1'
      // Keep the panel open while the cursor is over it, so the user can reach and drag
      // the scrollbar to see simulations further down the list.
      tooltipPanel.addEventListener('mouseenter', () => {
        mcTooltipHovered = true
      })
      tooltipPanel.addEventListener('mouseleave', () => {
        mcTooltipHovered = false
        tooltipPanel.classList.remove('sxa-mc-tooltip-panel--visible')
      })
    }
    if (canvas) {
      const labels = Array.from({ length: tradesPerSim + 1 }, (_, i) => i)
      const appRoot = root.closest('#sx-app-root') ?? document.getElementById('sx-app-root')
      const dark = appRoot?.getAttribute('data-dashboard-theme') === 'dark'
      const ink = dark ? '#e7e4de' : '#2a2e34'
      const bandOuter = dark ? 'rgba(231,228,222,0.14)' : 'rgba(42,46,52,0.10)'
      const bandInner = dark ? 'rgba(231,228,222,0.30)' : 'rgba(42,46,52,0.18)'
      const sampleInk = dark ? 'rgba(231,228,222,0.32)' : 'rgba(42,46,52,0.22)'
      const tipInk = dark ? '#b7bcc6' : '#5c6370'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const datasets: any[] = []
      const sampleCount = Math.min(8, paths.length)
      const sampleStep = Math.max(1, Math.floor(paths.length / sampleCount))
      for (let s = 0; s < sampleCount; s++) {
        datasets.push({
          data: paths[Math.min(paths.length - 1, s * sampleStep)],
          borderColor: sampleInk,
          borderWidth: 1,
          pointRadius: 0,
          fill: false,
          tension: 0,
          order: 3,
        })
      }
      const bandLine = (data: number[], role: string, label: string, fill: false | string, background: string, tipColor: string) => ({
        mcRole: role,
        label,
        data,
        borderColor: role === 'median' ? ink : 'transparent',
        borderWidth: role === 'median' ? 2.4 : 0,
        pointRadius: 0,
        backgroundColor: background,
        fill,
        tension: 0,
        order: role === 'median' ? 0 : 1,
        tipColor,
      })
      datasets.push(bandLine(p95, 'p95', te('analytics.mc.p95'), false, 'transparent', tipInk))
      datasets.push(bandLine(p05, 'p05', te('analytics.mc.p05'), '-1', bandOuter, tipInk))
      datasets.push(bandLine(p75, 'p75', te('analytics.mc.p75'), false, 'transparent', tipInk))
      datasets.push(bandLine(p25, 'p25', te('analytics.mc.p25'), '-1', bandInner, tipInk))
      datasets.push(bandLine(medianPath, 'median', te('analytics.mc.median'), false, 'transparent', ink))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      function mcExternalTooltip(context: any) {
        if (!tooltipPanel) return
        // Cursor moved off the canvas onto the panel itself — leave it exactly where it is
        // (still visible) so the user can scroll it instead of it vanishing underneath them.
        if (mcTooltipHovered) return
        const { tooltip, chart } = context
        if (tooltip.opacity === 0 || !tooltip.dataPoints || !tooltip.dataPoints.length) {
          tooltipPanel.classList.remove('sxa-mc-tooltip-panel--visible')
          return
        }
        const roleOrder = ['p95', 'p75', 'median', 'p25', 'p05']
        const points = tooltip.dataPoints
          .filter((p: any) => p.dataset?.mcRole)
          .sort((a: any, b: any) => roleOrder.indexOf(a.dataset.mcRole) - roleOrder.indexOf(b.dataset.mcRole))
        const rows = points
          .map((p: any) => {
            return `<div class="sxa-mc-tip-row">
              <span class="sxa-dot" style="background:${p.dataset.tipColor}"></span>
              <span class="sxa-mc-tip-lbl">${p.dataset.label}</span>
              <span class="sxa-mc-tip-val">$${Number(p.parsed.y).toLocaleString(activeLocaleTag(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            </div>`
          })
          .join('')
        tooltipPanel.innerHTML = `<div class="sxa-mc-tip-index">${te('analytics.mc.tradeN', { n: tooltip.dataPoints[0].label })}</div>${rows}`
        tooltipPanel.classList.add('sxa-mc-tooltip-panel--visible')

        // Follow the cursor: sit beside the hovered point, flipping to the opposite side
        // when there isn't enough room, so the panel never covers the area under the cursor.
        const chartRect = chart.canvas.getBoundingClientRect()
        const tipRect = tooltipPanel.getBoundingClientRect()
        const gap = 14
        let left = tooltip.caretX + gap
        if (left + tipRect.width > chartRect.width - 4) {
          left = tooltip.caretX - tipRect.width - gap
        }
        left = Math.max(4, Math.min(chartRect.width - tipRect.width - 4, left))
        let top = tooltip.caretY - tipRect.height / 2
        top = Math.max(4, Math.min(chartRect.height - tipRect.height - 4, top))
        tooltipPanel.style.left = `${left}px`
        tooltipPanel.style.top = `${top}px`
      }
      charts.mc = new Chart(canvas, {
        type: 'line',
        plugins: [sxAxisLinePlugin],
        data: { labels, datasets },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { display: false }, tooltip: { enabled: false, external: mcExternalTooltip } },
          scales: {
            y: {
              afterFit: (scale) => {
                scale.width += 4
              },
              ticks: {
                font: { family: 'IBM Plex Mono', size: 10.5 },
                color: axisColor,
                callback: (v, _idx, ticks) => {
                  const stepAbs = ticks.length > 1 ? Math.abs(Number(ticks[1]!.value) - Number(ticks[0]!.value)) : 0
                  return sxaAxisMoneyLabel(Number(v), stepAbs)
                },
              },
              // Faint dots only — the colored simulation paths should stay in front.
              grid: {
                color: sxaFaintGridColor(root),
                lineWidth: 1,
                drawTicks: false,
              },
              border: { display: false, dash: [2, 6] },
            },
            x: { ticks: { font: { size: 10 }, color: axisColor }, grid: { display: false }, border: { display: false } },
          },
        },
      })
    }

    const statsHost = root.querySelector<HTMLElement>('[data-sxa-mc-stats]')
    if (statsHost) {
      const money = (n: number) => {
        const digits = Math.abs(n) >= 1000 ? 0 : 2
        return '$' + n.toLocaleString(activeLocaleTag(), { minimumFractionDigits: digits, maximumFractionDigits: digits })
      }
      const balanceColor = (n: number) => (n > startBalance ? GAIN : n < startBalance ? LOSS : 'inherit')
      const pfText = Number.isFinite(medianPf) ? medianPf.toFixed(2) : '\u221e'
      statsHost.innerHTML = `
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.medianBalance')}</div><div class="sxa-s-value" style="color:${balanceColor(medianFinal)}">${money(medianFinal)}</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.averageBalance')}</div><div class="sxa-s-value">${money(avgFinal)}</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.p95')}</div><div class="sxa-s-value" style="color:${balanceColor(p95Final)}">${money(p95Final)}</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.p05')}</div><div class="sxa-s-value" style="color:${balanceColor(p05Final)}">${money(p05Final)}</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.chanceOfProfit')}</div><div class="sxa-s-value" style="color:${chanceOfProfit >= 50 ? GAIN : LOSS}">${chanceOfProfit.toFixed(1)}%</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.medianDrawdown')}</div><div class="sxa-s-value" style="color:${medianDrawdown > 0 ? LOSS : 'inherit'}">${medianDrawdown > 0 ? '-' : ''}${medianDrawdown.toFixed(1)}%</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.avgProfitFactor')}</div><div class="sxa-s-value">${pfText}</div></div>
        <div class="sxa-sim-stat"><div class="sxa-s-label">${te('analytics.mc.typicalLossStreak')}</div><div class="sxa-s-value" style="color:${medianLossStreak > 0 ? LOSS : 'inherit'}">${medianLossStreak.toFixed(0)}</div></div>`
    }
  }

  const RR_PALETTE = [AMBER, LOSS, GAIN, BRAND, '#8b5cf6', '#0ea5b4', '#ec4899', '#22c55e', '#f97316']
  const RR_PRESETS = [1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0]
  type RRChip = { value: number; color: string; active: boolean; isCurrent: boolean }
  let rrChips: RRChip[] = []

  function initRRChips(trades: SxaTrade[]) {
    const rValues = trades.map((t) => t.returnR).filter((v): v is number => v != null)
    const avgRR = rValues.length ? rValues.reduce((a, b) => a + b, 0) / rValues.length : 1.0
    rrChips = [
      { value: avgRR, color: BRAND, active: true, isCurrent: true },
      ...RR_PRESETS.map((v, i) => ({ value: v, color: RR_PALETTE[i % RR_PALETTE.length]!, active: i < 3, isCurrent: false })),
    ]
  }

  function simInk(): string {
    const app = root.closest('#sx-app-root') ?? document.getElementById('sx-app-root')
    return app?.getAttribute('data-dashboard-theme') === 'dark' ? '#e7e4de' : '#2a2e34'
  }

  function distinctCell(val: number, best: number, worst: number, format: (v: number) => string) {
    return best !== worst && val === best ? `<span class="sxa-best-cell">${format(val)}</span>` : format(val)
  }

  function deltaText(profit: number, base: number, isCurrent: boolean) {
    if (isCurrent) return '\u2014'
    const d = profit - base
    if (Math.abs(d) < 0.005) return fmtPlain(0)
    const color = d > 0 ? GAIN : LOSS
    return `<span style="color:${color}">${d > 0 ? '+' : ''}${fmtPlain(d)}</span>`
  }

  /** Replays a take-profit at `targetR`. When the trade's own price path reached that
   * target before the real exit, it books the target. Otherwise the real result stands.
   * Trades with no path data only shrink winners that already closed beyond the target. */
  function computeRRScenario(trades: SxaTrade[], targetR: number, isCurrent: boolean) {
    const startingBalance = opts.getStartingBalance()
    let equity = startingBalance
    let peak = startingBalance
    let maxDD = 0
    const cumRSeries: number[] = [0]
    let cumR = 0
    let grossProfit = 0
    let grossLoss = 0
    let wins = 0
    let hits = 0
    let priced = 0

    for (const t of trades) {
      let effectiveR = t.returnR ?? 0
      let dollar = t.pnl
      if (!isCurrent && t.returnR != null && t.returnR !== 0) {
        const riskDollar = Math.abs(t.pnl / t.returnR)
        const mfe = mfeRCache.get(t.id)
        const reached = mfe != null ? mfe >= targetR : t.pnl > 0 && t.returnR > targetR
        if (mfe != null) priced++
        if (reached) {
          effectiveR = targetR
          dollar = targetR * riskDollar
          hits++
        }
      }
      cumR += effectiveR
      cumRSeries.push(cumR)
      equity += dollar
      peak = Math.max(peak, equity)
      maxDD = Math.max(maxDD, peak > 0 ? ((peak - equity) / peak) * 100 : 0)
      if (dollar > 0) {
        grossProfit += dollar
        wins++
      } else if (dollar < 0) {
        grossLoss += Math.abs(dollar)
      }
    }

    const winRate = trades.length ? (wins / trades.length) * 100 : 0
    const profit = equity - startingBalance
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0
    const avgR = trades.length ? cumR / trades.length : 0
    return { cumRSeries, winRate, profit, profitFactor, avgDrawdown: maxDD, avgR, hits, priced }
  }

  function fmtRR(v: number): string {
    return v.toFixed(2).replace(/\.00$/, '')
  }

  function renderRRChipRow() {
    const host = root.querySelector<HTMLElement>('[data-sxa-rr-chip-row]')
    if (!host) return
    host.innerHTML = rrChips
      .map(
        (c, i) => `
      <button type="button" class="sxa-rr-chip${c.active ? ' sxa-rr-chip--active' : ''}${c.isCurrent ? ' sxa-rr-chip--current' : ''}" data-sxa-rr-chip="${i}" style="${c.active ? `border-color:${c.color}; background:${c.color}18;` : ''}">
        <span class="sxa-rr-chip-dot" style="background:${c.color}"></span>
        ${fmtRR(c.value)}${c.isCurrent ? ` ${te('analytics.currentRR')}` : ''}
      </button>`,
      )
      .join('')
  }

  function renderRRSimulator(trades: SxaTrade[]) {
    if (!rrChips.length) initRRChips(trades)
    const activeChips = rrChips.filter((c) => c.active)
    const scenarios = activeChips.map((c) => ({ chip: c, ...computeRRScenario(trades, c.value, c.isCurrent) }))

    destroyChart('rrMulti')
    const axisColor = sxaAxisLabelColor(root)
    const ink = simInk()
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-rr-multi-canvas]')
    if (canvas && scenarios.length) {
      const maxLen = Math.max(1, ...scenarios.map((s) => s.cumRSeries.length))
      const labels = Array.from({ length: maxLen }, (_, i) => String(i))
      const showPoints = maxLen <= 12
      charts.rrMulti = new Chart(canvas, {
        type: 'line',
        plugins: [sxAxisLinePlugin],
        data: {
          labels,
          datasets: scenarios.map((s) => ({
            label: s.chip.isCurrent ? te('analytics.current') : `${fmtRR(s.chip.value)}R`,
            data: s.cumRSeries,
            borderColor: s.chip.isCurrent ? ink : s.chip.color,
            borderWidth: s.chip.isCurrent ? 2.6 : 1.75,
            pointRadius: showPoints ? 3 : 0,
            pointHoverRadius: 4,
            pointBackgroundColor: s.chip.isCurrent ? ink : s.chip.color,
            fill: false,
            tension: 0,
          })),
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => te('analytics.mc.tradeN', { n: items[0]?.label ?? '0' }),
                label: (item) => `${item.dataset.label}: ${Number(item.parsed.y).toFixed(2)}R`,
              },
            },
          },
          scales: {
            y: {
              title: { display: true, text: 'Cumulative R', color: axisColor, font: { size: 11 } },
              ticks: { font: { family: 'IBM Plex Mono', size: 10.5 }, color: axisColor },
              grid: { color: sxaFaintGridColor(root), lineWidth: 1, drawTicks: false },
              border: { display: false, dash: [2, 6] },
            },
            x: { ticks: { font: { size: 10 }, color: axisColor, maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false }, border: { display: false } },
          },
        },
      })
    }

    const current = scenarios.find((s) => s.chip.isCurrent)
    const baseProfit = current?.profit ?? 0
    const pfScore = (v: number) => (Number.isFinite(v) ? v : 1e9)
    const bestWinRate = scenarios.length ? Math.max(...scenarios.map((s) => s.winRate)) : 0
    const worstWinRate = scenarios.length ? Math.min(...scenarios.map((s) => s.winRate)) : 0
    const bestProfit = scenarios.length ? Math.max(...scenarios.map((s) => s.profit)) : 0
    const worstProfit = scenarios.length ? Math.min(...scenarios.map((s) => s.profit)) : 0
    const bestPF = scenarios.length ? Math.max(...scenarios.map((s) => pfScore(s.profitFactor))) : 0
    const worstPF = scenarios.length ? Math.min(...scenarios.map((s) => pfScore(s.profitFactor))) : 0
    const bestDD = scenarios.length ? Math.min(...scenarios.map((s) => s.avgDrawdown)) : 0
    const worstDD = scenarios.length ? Math.max(...scenarios.map((s) => s.avgDrawdown)) : 0
    const bestAvgR = scenarios.length ? Math.max(...scenarios.map((s) => s.avgR)) : 0
    const worstAvgR = scenarios.length ? Math.min(...scenarios.map((s) => s.avgR)) : 0
    const fmtPf = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '\u221e')

    const rows = scenarios
      .map(
        (s) => `
      <tr class="${s.chip.isCurrent ? 'sxa-current-row' : ''}">
        <td><div class="sxa-rr-row-label"><span class="sxa-dot" style="background:${s.chip.isCurrent ? ink : s.chip.color}"></span>${fmtRR(s.chip.value)}${s.chip.isCurrent ? ` <span class="sxa-rr-row-current">${te('analytics.currentRR')}</span>` : ''}</div></td>
        <td>${distinctCell(s.avgR, bestAvgR, worstAvgR, (v) => v.toFixed(2))}</td>
        <td>${distinctCell(s.winRate, bestWinRate, worstWinRate, (v) => v.toFixed(0) + '%')}</td>
        <td>${distinctCell(s.profit, bestProfit, worstProfit, (v) => fmtPlain(v))}</td>
        <td>${deltaText(s.profit, baseProfit, s.chip.isCurrent)}</td>
        <td>${distinctCell(pfScore(s.profitFactor), bestPF, worstPF, () => fmtPf(s.profitFactor))}</td>
        <td>${distinctCell(s.avgDrawdown, bestDD, worstDD, (v) => v.toFixed(1) + '%')}</td>
        <td>${s.chip.isCurrent ? '\u2014' : String(s.hits)}</td>
      </tr>`,
      )
      .join('')

    const table = root.querySelector<HTMLElement>('[data-sxa-rr-results-table]')
    if (table) {
      table.innerHTML = `
        <thead><tr><th>${te('analytics.rrTarget')}</th><th>${te('analytics.avgR')}</th><th>${te('analytics.winRate')}</th><th>${te('analytics.profit')}</th><th>${te('analytics.vsCurrent')}</th><th>${te('analytics.profitFactor')}</th><th>${te('analytics.avgDrawdown')}</th><th>${te('analytics.hitTarget')}</th></tr></thead>
        <tbody>${rows}</tbody>`
    }

    const bestLine = root.querySelector<HTMLElement>('[data-sxa-rr-best-line]')
    if (bestLine) {
      const presetScenarios = scenarios.filter((s) => !s.chip.isCurrent)
      if (!presetScenarios.length) {
        bestLine.textContent = ''
      } else {
        const best = presetScenarios.reduce((a, b) => (b.profit > a.profit ? b : a))
        if (!current || best.profit <= current.profit + 0.005) {
          bestLine.textContent = te('analytics.rrActualBest')
        } else {
          bestLine.innerHTML = translate('analytics.bestRRLine', {
            value: `<strong style="color:${best.chip.color}">${fmtRR(best.chip.value)}R</strong>`,
            delta: `<strong>${fmtPlain(best.profit - current.profit)}</strong>`,
          })
        }
      }
    }
  }

  // Stop Loss Simulator - replays trades with each stop pulled in by a % of its original
  // distance. Uses the same per-trade Maximum Adverse Excursion data computed for the
  // Drawdown tab (maeRCache: worst adverse move during the trade's own real entry-to-exit
  // window, as a ratio of its original risk) to determine whether the tighter stop would
  // have been hit before the trade's actual exit - a real historical-price replay, not a
  // guess. Trades without price data yet are left at their real, unmodified result.
  const SL_PALETTE = [AMBER, LOSS, GAIN, BRAND, '#8b5cf6', '#0ea5b4', '#ec4899', '#22c55e', '#f97316']
  const SL_PRESETS = [10, 25, 50, 75]
  type SLChip = { value: number; color: string; active: boolean; isCurrent: boolean }
  let slChips: SLChip[] = []

  function initSlChips() {
    slChips = [
      { value: 0, color: BRAND, active: true, isCurrent: true },
      ...SL_PRESETS.map((v, i) => ({ value: v, color: SL_PALETTE[i % SL_PALETTE.length]!, active: i < 3, isCurrent: false })),
    ]
  }

  /** Replays trades with the stop pulled in by `reductionPct`% of its original distance.
   * A trade only changes outcome if its own real MAE (worst adverse move during its actual
   * holding window) reached the new, tighter stop level before the trade's real exit -
   * otherwise it plays out exactly as it actually did. The "current" scenario reproduces
   * the actual realized result exactly (0% reduction). */
  function computeSlScenario(trades: SxaTrade[], reductionPct: number, isCurrent: boolean) {
    const startingBalance = opts.getStartingBalance()
    let equity = startingBalance
    let peak = startingBalance
    let maxDD = 0
    const cumRSeries: number[] = [0]
    let cumR = 0
    let grossProfit = 0
    let grossLoss = 0
    let wins = 0
    let flipped = 0
    let winnersCut = 0
    let evaluable = 0
    const stopFactor = 1 - reductionPct / 100

    for (const t of trades) {
      let dollar = t.pnl
      let effectiveR = t.returnR ?? 0

      if (!isCurrent) {
        const maeR = maeRCache.get(t.id)
        if (maeR != null && t.returnR != null) {
          evaluable++
          if (maeR >= stopFactor) {
            const dollarPerR = t.returnR !== 0 ? Math.abs(t.pnl / t.returnR) : Math.abs(t.pnl)
            dollar = -stopFactor * dollarPerR
            effectiveR = -stopFactor
            flipped++
            if (t.pnl > 0) winnersCut++
          }
        }
      }

      cumR += effectiveR
      cumRSeries.push(cumR)
      equity += dollar
      peak = Math.max(peak, equity)
      maxDD = Math.max(maxDD, peak > 0 ? ((peak - equity) / peak) * 100 : 0)
      if (dollar > 0) {
        grossProfit += dollar
        wins++
      } else {
        grossLoss += Math.abs(dollar)
      }
    }

    const winRate = trades.length ? (wins / trades.length) * 100 : 0
    const profit = equity - startingBalance
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0
    return { cumRSeries, winRate, profit, profitFactor, avgDrawdown: maxDD, flipped, winnersCut, evaluable }
  }

  function renderSlChipRow() {
    const host = root.querySelector<HTMLElement>('[data-sxa-sl-chip-row]')
    if (!host) return
    host.innerHTML = slChips
      .map(
        (c, i) => `
      <button type="button" class="sxa-rr-chip${c.active ? ' sxa-rr-chip--active' : ''}${c.isCurrent ? ' sxa-rr-chip--current' : ''}" data-sxa-sl-chip="${i}" style="${c.active ? `border-color:${c.color}; background:${c.color}18;` : ''}">
        <span class="sxa-rr-chip-dot" style="background:${c.color}"></span>
        ${c.isCurrent ? 'Current' : `\u2212${c.value.toFixed(0)}%`}
      </button>`,
      )
      .join('')
  }

  function renderSlSimulator(trades: SxaTrade[]) {
    if (!root.querySelector('[data-sxa-sl-chip-row]')) return
    if (!slChips.length) initSlChips()
    const activeChips = slChips.filter((c) => c.active)
    const scenarios = activeChips.map((c) => ({ chip: c, ...computeSlScenario(trades, c.value, c.isCurrent) }))

    destroyChart('slMulti')
    const axisColor = sxaAxisLabelColor(root)
    const ink = simInk()
    const canvas = root.querySelector<HTMLCanvasElement>('[data-sxa-sl-multi-canvas]')
    if (canvas && scenarios.length) {
      const maxLen = Math.max(1, ...scenarios.map((s) => s.cumRSeries.length))
      const labels = Array.from({ length: maxLen }, (_, i) => String(i))
      const showPoints = maxLen <= 12
      charts.slMulti = new Chart(canvas, {
        type: 'line',
        plugins: [sxAxisLinePlugin],
        data: {
          labels,
          datasets: scenarios.map((s) => ({
            label: s.chip.isCurrent ? te('analytics.current') : `\u2212${s.chip.value.toFixed(0)}%`,
            data: s.cumRSeries,
            borderColor: s.chip.isCurrent ? ink : s.chip.color,
            borderWidth: s.chip.isCurrent ? 2.6 : 1.75,
            pointRadius: showPoints ? 3 : 0,
            pointHoverRadius: 4,
            pointBackgroundColor: s.chip.isCurrent ? ink : s.chip.color,
            fill: false,
            tension: 0,
          })),
        },
        options: {
          responsive: true,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => te('analytics.mc.tradeN', { n: items[0]?.label ?? '0' }),
                label: (item) => `${item.dataset.label}: ${Number(item.parsed.y).toFixed(2)}R`,
              },
            },
          },
          scales: {
            y: {
              title: { display: true, text: 'Cumulative R', color: axisColor, font: { size: 11 } },
              ticks: { font: { family: 'IBM Plex Mono', size: 10.5 }, color: axisColor },
              grid: { color: sxaFaintGridColor(root), lineWidth: 1, drawTicks: false },
              border: { display: false, dash: [2, 6] },
            },
            x: { ticks: { font: { size: 10 }, color: axisColor, maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false }, border: { display: false } },
          },
        },
      })
    }

    const current = scenarios.find((s) => s.chip.isCurrent)
    const baseProfit = current?.profit ?? 0
    const pfScore = (v: number) => (Number.isFinite(v) ? v : 1e9)
    const bestWinRate = scenarios.length ? Math.max(...scenarios.map((s) => s.winRate)) : 0
    const worstWinRate = scenarios.length ? Math.min(...scenarios.map((s) => s.winRate)) : 0
    const bestProfit = scenarios.length ? Math.max(...scenarios.map((s) => s.profit)) : 0
    const worstProfit = scenarios.length ? Math.min(...scenarios.map((s) => s.profit)) : 0
    const bestPF = scenarios.length ? Math.max(...scenarios.map((s) => pfScore(s.profitFactor))) : 0
    const worstPF = scenarios.length ? Math.min(...scenarios.map((s) => pfScore(s.profitFactor))) : 0
    const bestDD = scenarios.length ? Math.min(...scenarios.map((s) => s.avgDrawdown)) : 0
    const worstDD = scenarios.length ? Math.max(...scenarios.map((s) => s.avgDrawdown)) : 0
    const fmtPf = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '\u221e')

    const rows = scenarios
      .map(
        (s) => `
      <tr class="${s.chip.isCurrent ? 'sxa-current-row' : ''}">
        <td><div class="sxa-rr-row-label"><span class="sxa-dot" style="background:${s.chip.isCurrent ? ink : s.chip.color}"></span>${s.chip.isCurrent ? `${te('analytics.current')} <span class="sxa-rr-row-current">${te('analytics.noChange')}</span>` : te('analytics.stopReducedBy', { pct: s.chip.value.toFixed(0) })}</div></td>
        <td>${distinctCell(s.winRate, bestWinRate, worstWinRate, (v) => v.toFixed(0) + '%')}</td>
        <td>${distinctCell(s.profit, bestProfit, worstProfit, (v) => fmtPlain(v))}</td>
        <td>${deltaText(s.profit, baseProfit, s.chip.isCurrent)}</td>
        <td>${distinctCell(pfScore(s.profitFactor), bestPF, worstPF, () => fmtPf(s.profitFactor))}</td>
        <td>${distinctCell(s.avgDrawdown, bestDD, worstDD, (v) => v.toFixed(1) + '%')}</td>
        <td>${s.chip.isCurrent ? '\u2014' : String(s.flipped)}</td>
        <td>${s.chip.isCurrent ? '\u2014' : String(s.winnersCut)}</td>
      </tr>`,
      )
      .join('')

    const table = root.querySelector<HTMLElement>('[data-sxa-sl-results-table]')
    if (table) {
      table.innerHTML = `
        <thead><tr><th>${te('analytics.stopReduction')}</th><th>${te('analytics.winRate')}</th><th>${te('analytics.profit')}</th><th>${te('analytics.vsCurrent')}</th><th>${te('analytics.profitFactor')}</th><th>${te('analytics.avgDrawdown')}</th><th>${te('analytics.stoppedEarly')}</th><th>${te('analytics.winnersCut')}</th></tr></thead>
        <tbody>${rows}</tbody>`
    }

    const bestLine = root.querySelector<HTMLElement>('[data-sxa-sl-best-line]')
    if (bestLine) {
      const withPrice = trades.filter((t) => maeRCache.get(t.id) != null).length
      const presetScenarios = scenarios.filter((s) => !s.chip.isCurrent)
      if (!presetScenarios.length) {
        bestLine.textContent = ''
      } else if (!withPrice) {
        bestLine.textContent = te('analytics.slNoPrice')
      } else {
        const best = presetScenarios.reduce((a, b) => (b.profit > a.profit ? b : a))
        if (!current || best.profit <= current.profit + 0.005) {
          bestLine.textContent = te('analytics.slActualBest')
        } else {
          bestLine.innerHTML = translate('analytics.bestStopLine', {
            value: `<strong style="color:${best.chip.color}">${best.chip.value.toFixed(0)}%</strong>`,
            delta: `<strong>${fmtPlain(best.profit - current.profit)}</strong>`,
            count: String(best.flipped),
          })
        }
      }
    }

    const hint = root.querySelector<HTMLElement>('[data-sxa-sl-coverage-hint]')
    if (hint) {
      const withPrice = trades.filter((t) => maeRCache.get(t.id) != null).length
      hint.textContent = trades.length ? translate('analytics.priceDataCoverage', { with: withPrice, total: trades.length }) : '\u00a0'
    }
  }

  const EXPORT_COLUMNS: Array<[string, (t: SxaTrade) => string | number]> = [
    ['Entry Time', (t) => new Date(t.entryTimeMs).toISOString()],
    ['Exit Time', (t) => new Date(t.exitTimeMs).toISOString()],
    ['Asset', (t) => t.asset],
    ['Side', (t) => t.side],
    ['Tag', (t) => t.tag ?? ''],
    ['Return ($)', (t) => t.pnl.toFixed(2)],
    ['Return (R)', (t) => (t.returnR != null ? t.returnR.toFixed(2) : '')],
    ['Duration (min)', (t) => Math.round(t.durationMin)],
  ]
  function csvEscape(v: unknown): string {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }

  function exportCsv() {
    const trades = getFilteredTrades()
    const header = EXPORT_COLUMNS.map(([l]) => csvEscape(l)).join(',')
    const rows = trades.map((t) => EXPORT_COLUMNS.map(([, fn]) => csvEscape(fn(t))).join(','))
    const csv = [header, ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `analytics-export-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  let calInitialized = false

  function renderPerformanceTab() {
    const trades = getFilteredTrades()
    renderKPIs(trades)
    renderPnlChart(trades)
    renderRRCards(trades)
    void computeIdealRrStats(trades)
    renderExpectancy(trades)
    renderWinnersLosers(trades)
    renderSideDonuts(trades)
    renderSessionRadars(trades)
    renderTimeBarChart(trades)
    renderDayBarChart(trades)
    renderMonthGrid(trades)
    if (!calInitialized) {
      calInitialized = true
      const latest = trades.length ? trades.reduce((a, b) => (b.entryTimeMs > a.entryTimeMs ? b : a)) : null
      const stamp = latest ? new Date(latest.entryTimeMs) : new Date()
      calDate = new Date(Date.UTC(stamp.getUTCFullYear(), stamp.getUTCMonth(), 1))
    }
    renderCalendar(trades)
  }

  function renderDrawdownTab() {
    const trades = getFilteredTrades()
    renderDrawdown(trades)
    void computeMaeStats(trades)
  }

  /** Draws only the Monte Carlo part. Boxes that are already there keep what was typed in them. */
  function renderMonteCarlo() {
    if (!root.querySelector('[data-sxa-mc-nsim]')) renderMcInputs(getFilteredTrades())
    runMonteCarloFromInputs()
  }

  function renderSimulationTab() {
    const trades = getFilteredTrades()
    if (!root.querySelector('[data-sxa-mc-nsim]')) renderMcInputs(trades)
    runMonteCarloFromInputs()
    if (!rrChips.length) {
      initRRChips(trades)
      renderRRChipRow()
    }
    renderRRSimulator(trades)
    if (!slChips.length) {
      initSlChips()
      renderSlChipRow()
    }
    void computeMaeStats(trades)
    renderSlSimulator(trades)
  }

  // Sub-tabs that haven't been drawn since the data/filters last changed.
  // Drawing all three on every refresh (Monte Carlo included) made switching to
  // Analytics take over half a second, so only the visible one is drawn and the
  // others catch up when they are opened.
  const staleTabs = new Set<AnalyticsTabSegment>(['performance', 'drawdown', 'simulation'])

  function activeMainTab(): AnalyticsTabSegment {
    const key = root.querySelector('[data-sxa-panel].sxa-tab-panel--active')?.getAttribute('data-sxa-panel') ?? ''
    return isAnalyticsTabSegment(key) ? key : 'performance'
  }

  function renderMainTab(tab: AnalyticsTabSegment) {
    if (tab === 'performance') renderPerformanceTab()
    else if (tab === 'drawdown') renderDrawdownTab()
    else renderSimulationTab()
    staleTabs.delete(tab)
  }

  function invalidateAll() {
    staleTabs.add('performance')
    staleTabs.add('drawdown')
    staleTabs.add('simulation')
  }

  /** Draw the visible sub-tab if it is out of date. Cheap when nothing changed. */
  function renderStale() {
    const tab = activeMainTab()
    if (!staleTabs.has(tab)) return
    syncFilterBarUi()
    renderMainTab(tab)
  }

  function renderAll() {
    syncFilterBarUi()
    invalidateAll()
    renderMainTab(activeMainTab())
  }

  function activateMainTab(tab: AnalyticsTabSegment) {
    root
      .querySelectorAll('[data-sxa-main-tabs] [data-sxa-tab]')
      .forEach((b) => b.classList.toggle('sxa-tab-nav__btn--active', b.getAttribute('data-sxa-tab') === tab))
    root.querySelectorAll('[data-sxa-panel]').forEach((p) => p.classList.toggle('sxa-tab-panel--active', p.getAttribute('data-sxa-panel') === tab))
  }

  function showMainTab(tab: AnalyticsTabSegment) {
    activateMainTab(tab)
    if (staleTabs.has(tab)) renderMainTab(tab)
  }

  /** Router entry: flip the visible sub-tab now, draw it after the frame is on screen. */
  function showMainTabDeferred(tab: AnalyticsTabSegment) {
    // The new page has more tabs than this one.
    activateMainTab(tab === 'drawdown' || tab === 'simulation' ? tab : 'performance')
    requestAnimationFrame(() => window.setTimeout(renderStale, 0))
  }

  // Wire events once.
  root.querySelectorAll<HTMLButtonElement>('[data-sxa-main-tabs] [data-sxa-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-sxa-tab') ?? ''
      if (!isAnalyticsTabSegment(tab)) return
      showMainTab(tab)
      opts.onTabChange?.(tab)
    })
  })

  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement | null
    if (!t) return
    const gBtn = t.closest<HTMLButtonElement>('[data-sxa-granularity] [data-sxa-g]')
    if (gBtn && root.contains(gBtn)) {
      root.querySelectorAll('[data-sxa-granularity] [data-sxa-g]').forEach((b) => b.classList.remove('sxa-tab-row__btn--active'))
      gBtn.classList.add('sxa-tab-row__btn--active')
      currentGranularity = (gBtn.getAttribute('data-sxa-g') as typeof currentGranularity) ?? 'all'
      renderPnlChart(getFilteredTrades())
      return
    }
    const timeChartTypeBtn = t.closest<HTMLButtonElement>('[data-sxa-time-chart-toggle] [data-sxa-time-chart-type]')
    if (timeChartTypeBtn && root.contains(timeChartTypeBtn)) {
      root
        .querySelectorAll('[data-sxa-time-chart-toggle] [data-sxa-time-chart-type]')
        .forEach((b) => b.classList.remove('sxa-chart-type-toggle__btn--active'))
      timeChartTypeBtn.classList.add('sxa-chart-type-toggle__btn--active')
      timeChartType = (timeChartTypeBtn.getAttribute('data-sxa-time-chart-type') as typeof timeChartType) ?? 'bar'
      renderTimeBarChart(getFilteredTrades())
      return
    }
    const dayChartTypeBtn = t.closest<HTMLButtonElement>('[data-sxa-day-chart-toggle] [data-sxa-day-chart-type]')
    if (dayChartTypeBtn && root.contains(dayChartTypeBtn)) {
      root
        .querySelectorAll('[data-sxa-day-chart-toggle] [data-sxa-day-chart-type]')
        .forEach((b) => b.classList.remove('sxa-chart-type-toggle__btn--active'))
      dayChartTypeBtn.classList.add('sxa-chart-type-toggle__btn--active')
      dayChartType = (dayChartTypeBtn.getAttribute('data-sxa-day-chart-type') as typeof dayChartType) ?? 'bar'
      renderDayBarChart(getFilteredTrades())
      return
    }
    if (t.closest('[data-sxa-export-csv]')) {
      exportCsv()
      return
    }
    if (t.closest('[data-sxa-breakeven-submit]')) {
      applyBreakevenThreshold()
      return
    }
    // Every filter chip (Type/Assets/Side/Outcome/Tags/Session/Strategy/Day/Time/Timezone)
    // toggles its own anchored popover open; clicking one closes any other open popover first.
    const isComboKey = (k: string): k is SxaComboKey =>
      k === 'assets' || k === 'tags' || k === 'type' || k === 'strategy' || k === 'timezone' || k === 'side' || k === 'outcome' || k === 'session' || k === 'day'
    const miniChip = t.closest<HTMLElement>('[data-sxa-mini-chip]')
    if (miniChip && root.contains(miniChip) && !t.closest('.sxa-mini-popover')) {
      const key = miniChip.getAttribute('data-sxa-mini-chip') ?? ''
      const popover = root.querySelector<HTMLElement>(`[data-sxa-mini-popover="${key}"]`)
      const wasOpen = popover ? popover.classList.contains('sxa-popover--open') : false
      closeAllPopovers()
      if (popover && !wasOpen) {
        if (isComboKey(key)) {
          // Every fresh open starts collapsed at level 1 (title + readout box only) — the
          // search box + option list only appear once the readout box itself is clicked.
          comboExpanded.delete(key)
          renderMiniPopover(key)
        } else if (key === 'dateRange') {
          // Open showing the selected start month (or today's month if nothing's picked yet).
          datePickerMonth = filters.dateFrom !== null ? new Date(filters.dateFrom) : new Date()
          renderDateRangePopover()
        }
        popover.classList.add('sxa-popover--open')
      }
      return
    }
    // Clicks inside an open popover (chips/search/checkbox rows) shouldn't bubble up and
    // close it via the outside-click fallback below.
    if (t.closest('.sxa-mini-popover')) {
      const calPrev = t.closest<HTMLElement>('[data-sxa-cal-prev]')
      if (calPrev && root.contains(calPrev)) {
        datePickerMonth = new Date(datePickerMonth.getFullYear(), datePickerMonth.getMonth() - 1, 1)
        renderDateRangePopover()
        return
      }
      const calNext = t.closest<HTMLElement>('[data-sxa-cal-next]')
      if (calNext && root.contains(calNext)) {
        datePickerMonth = new Date(datePickerMonth.getFullYear(), datePickerMonth.getMonth() + 1, 1)
        renderDateRangePopover()
        return
      }
      const calDay = t.closest<HTMLElement>('[data-sxa-cal-day]')
      if (calDay && root.contains(calDay)) {
        const ms = parseInt(calDay.getAttribute('data-sxa-cal-day') ?? '', 10)
        if (!Number.isNaN(ms)) {
          if (filters.dateFrom === null || filters.dateTo !== null) {
            // Starting a brand new selection (nothing picked yet, or the previous range was
            // already complete) — this click becomes the new, single-day-only start.
            filters.dateFrom = ms
            filters.dateTo = null
          } else {
            // Completing a range — normalize so the earlier day is always `dateFrom`.
            const d = new Date(ms)
            const endMs = endOfDayMs(d.getFullYear(), d.getMonth(), d.getDate())
            if (ms < filters.dateFrom) {
              filters.dateTo = endOfDayMs(new Date(filters.dateFrom).getFullYear(), new Date(filters.dateFrom).getMonth(), new Date(filters.dateFrom).getDate())
              filters.dateFrom = ms
            } else {
              filters.dateTo = endMs
            }
          }
          renderDateRangePopover()
          renderAll()
        }
        return
      }
      const dateClear = t.closest<HTMLElement>('[data-sxa-date-clear]')
      if (dateClear && root.contains(dateClear)) {
        filters.dateFrom = null
        filters.dateTo = null
        renderDateRangePopover()
        renderAll()
        return
      }
      const spinToggle = t.closest<HTMLElement>('[data-sxa-time-spin-toggle]')
      if (spinToggle && root.contains(spinToggle)) {
        const which = spinToggle.getAttribute('data-sxa-time-spin-toggle') ?? ''
        const otherWhich = which === 'start' ? 'end' : 'start'
        const otherPanel = root.querySelector<HTMLElement>(`[data-sxa-time-spin="${otherWhich}"]`)
        if (otherPanel) otherPanel.classList.remove('sxa-time-spin--open')
        const panel = root.querySelector<HTMLElement>(`[data-sxa-time-spin="${which}"]`)
        if (panel) panel.classList.toggle('sxa-time-spin--open')
        return
      }
      const spinStep = t.closest<HTMLElement>('[data-sxa-time-spin-step]')
      if (spinStep && root.contains(spinStep)) {
        const [which, unit, deltaStr] = (spinStep.getAttribute('data-sxa-time-spin-step') ?? '').split(':')
        if (which === 'start' || which === 'end') {
          stepTimeField(which, unit === 'hh' ? 'hh' : 'mm', parseInt(deltaStr, 10) || 0)
        }
        return
      }
      const chipRm = t.closest<HTMLElement>('[data-sxa-mp-chip-rm]')
      if (chipRm && root.contains(chipRm)) {
        const key = chipRm.getAttribute('data-sxa-mp-chip-key') ?? ''
        const val = chipRm.getAttribute('data-sxa-mp-chip-rm') ?? ''
        if (isComboKey(key)) {
          // The collapsed "All" chip removes the whole group at once (same as unchecking the
          // "All" row) rather than a single value.
          if (val === '__all__') comboResetAll(key)
          else comboToggleValue(key, val, false)
          renderMiniPopover(key)
          renderAll()
        }
        return
      }
      // The readout box is the level-1 → level-2 toggle: click it to reveal (or re-hide) the
      // search box + option list nested underneath it.
      const selectBox = t.closest<HTMLElement>('[data-sxa-mp-select]')
      if (selectBox && root.contains(selectBox)) {
        const key = selectBox.getAttribute('data-sxa-mp-key') ?? ''
        if (isComboKey(key)) {
          comboExpanded.has(key) ? comboExpanded.delete(key) : comboExpanded.add(key)
          renderMiniPopover(key)
        }
        return
      }
      const allRow = t.closest<HTMLElement>('[data-sxa-mp-all]')
      if (allRow && root.contains(allRow)) {
        const key = allRow.getAttribute('data-sxa-mp-key') ?? ''
        if (isComboKey(key)) {
          comboResetAll(key)
          renderMiniPopover(key)
          renderAll()
        }
        return
      }
      const optRow = t.closest<HTMLElement>('[data-sxa-mp-row]')
      if (optRow && root.contains(optRow)) {
        const key = optRow.getAttribute('data-sxa-mp-key') ?? ''
        const val = optRow.getAttribute('data-sxa-mp-val') ?? ''
        const nowSelected = !optRow.classList.contains('sxa-mp-opt--selected')
        if (isComboKey(key)) {
          comboToggleValue(key, val, nowSelected)
          if (SXA_COMBO_SELECT_STYLE.has(key)) {
            // Plain single-choice list (Timezone): picking a value applies it immediately and
            // closes the popover, like a native <select> — there's nothing left to adjust.
            comboExpanded.delete(key)
            closeAllPopovers()
          } else {
            renderMiniPopover(key)
          }
          renderAll()
        }
      }
      return
    }
    if (t.closest('[data-sxa-filter-apply]')) {
      closeAllPopovers()
      renderAll()
      return
    }
    if (t.closest('[data-sxa-filter-clear]')) {
      resetFilters()
      closeAllPopovers()
      renderAll()
      return
    }
    const pillRm = t.closest<HTMLElement>('[data-sxa-active-pill-rm]')
    if (pillRm && root.contains(pillRm)) {
      const group = pillRm.getAttribute('data-sxa-active-pill-rm') ?? ''
      const value = pillRm.getAttribute('data-sxa-active-pill-rm-value')
      if (value !== null) removeSingleFilterValue(group, value)
      else clearFilterGroup(group)
      renderAll()
      return
    }
    const metricDdBtn = t.closest<HTMLElement>('[data-sxa-metric-dd-btn]')
    if (metricDdBtn && root.contains(metricDdBtn)) {
      const menu = metricDdBtn.closest<HTMLElement>('[data-sxa-metric-dd]')?.querySelector<HTMLElement>('[data-sxa-metric-dd-menu]')
      const wasOpen = menu ? menu.classList.contains('sxa-popover--open') : false
      closeAllPopovers()
      if (menu && !wasOpen) menu.classList.add('sxa-popover--open')
      return
    }
    const metricDdItem = t.closest<HTMLElement>('[data-sxa-metric-dd-value]')
    if (metricDdItem && root.contains(metricDdItem)) {
      const dd = metricDdItem.closest<HTMLElement>('[data-sxa-metric-dd]')
      const ddKey = dd?.getAttribute('data-sxa-metric-dd')
      const value = metricDdItem.getAttribute('data-sxa-metric-dd-value') ?? 'pnl'
      const label = dd?.querySelector<HTMLElement>('[data-sxa-metric-dd-label]')
      if (label) label.textContent = metricDdItem.textContent
      dd?.querySelectorAll('[data-sxa-metric-dd-value]').forEach((el) => el.classList.remove('sxa-metric-dd__item--active'))
      metricDdItem.classList.add('sxa-metric-dd__item--active')
      if (ddKey === 'time') {
        timeMetric = value as typeof timeMetric
        renderTimeBarChart(getFilteredTrades())
      } else if (ddKey === 'day') {
        dayMetric = value as typeof dayMetric
        renderDayBarChart(getFilteredTrades())
      } else if (ddKey === 'cal') {
        calMetric = value as typeof calMetric
        renderCalendar(getFilteredTrades())
      }
      closeAllPopovers()
      return
    }
    closeAllPopovers()
    if (t.closest('[data-sxa-mc-run]')) {
      runMonteCarloFromInputs()
      return
    }
    if (t.closest('[data-sxa-mc-reset]')) {
      renderMcInputs(getFilteredTrades())
      runMonteCarloFromInputs()
      return
    }
    const mcStepBtn = t.closest<HTMLButtonElement>('[data-sxa-mc-num-step]')
    if (mcStepBtn && root.contains(mcStepBtn)) {
      const [attr, dirStr] = (mcStepBtn.getAttribute('data-sxa-mc-num-step') ?? '').split(':')
      const dir = parseInt(dirStr ?? '1', 10) || 1
      const input = root.querySelector<HTMLInputElement>(`[${attr}]`)
      if (input) {
        const step = parseFloat(input.step) || 1
        const min = input.min !== '' ? parseFloat(input.min) : -Infinity
        const max = input.max !== '' ? parseFloat(input.max) : Infinity
        const next = Math.min(max, Math.max(min, (parseFloat(input.value) || 0) + dir * step))
        input.value = String(Math.round(next * 100) / 100)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      return
    }
    const mbBtn = t.closest<HTMLButtonElement>('[data-sxa-month-basis] [data-sxa-mb]')
    if (mbBtn && root.contains(mbBtn)) {
      root.querySelectorAll('[data-sxa-month-basis] [data-sxa-mb]').forEach((b) => b.classList.remove('sxa-tab-row__btn--active'))
      mbBtn.classList.add('sxa-tab-row__btn--active')
      monthBalanceBasis = (mbBtn.getAttribute('data-sxa-mb') as typeof monthBalanceBasis) ?? 'initial'
      renderMonthGrid(getFilteredTrades())
      return
    }
    const cbBtn = t.closest<HTMLButtonElement>('[data-sxa-cal-basis] [data-sxa-cb]')
    if (cbBtn && root.contains(cbBtn)) {
      root.querySelectorAll('[data-sxa-cal-basis] [data-sxa-cb]').forEach((b) => b.classList.remove('sxa-tab-row__btn--active'))
      cbBtn.classList.add('sxa-tab-row__btn--active')
      calBasis = (cbBtn.getAttribute('data-sxa-cb') as typeof calBasis) ?? 'current'
      renderCalendar(getFilteredTrades())
      return
    }
    const cvBtn = t.closest<HTMLButtonElement>('[data-sxa-cal-view] [data-sxa-cv]')
    if (cvBtn && root.contains(cvBtn)) {
      root.querySelectorAll('[data-sxa-cal-view] [data-sxa-cv]').forEach((b) => b.classList.remove('sxa-tab-row__btn--active'))
      cvBtn.classList.add('sxa-tab-row__btn--active')
      calView = (cvBtn.getAttribute('data-sxa-cv') as typeof calView) ?? 'month'
      renderCalendar(getFilteredTrades())
      return
    }
    if (t.closest('[data-sxa-cal-prev]')) {
      const y = calDate.getUTCFullYear()
      const m = calDate.getUTCMonth()
      calDate = calView === 'month' ? new Date(Date.UTC(y, m - 1, 1)) : new Date(Date.UTC(y - 1, 0, 1))
      renderCalendar(getFilteredTrades())
      return
    }
    if (t.closest('[data-sxa-cal-next]')) {
      const y = calDate.getUTCFullYear()
      const m = calDate.getUTCMonth()
      calDate = calView === 'month' ? new Date(Date.UTC(y, m + 1, 1)) : new Date(Date.UTC(y + 1, 0, 1))
      renderCalendar(getFilteredTrades())
      return
    }
    const ddUnitBtn = t.closest<HTMLButtonElement>('[data-sxa-dd-unit] [data-sxa-dd-u]')
    if (ddUnitBtn && root.contains(ddUnitBtn)) {
      root.querySelectorAll('[data-sxa-dd-unit] [data-sxa-dd-u]').forEach((b) => b.classList.remove('sxa-tab-row__btn--active'))
      ddUnitBtn.classList.add('sxa-tab-row__btn--active')
      ddUnit = (ddUnitBtn.getAttribute('data-sxa-dd-u') as typeof ddUnit) ?? 'pct'
      renderDrawdown(getFilteredTrades())
      return
    }
    const howLink = t.closest<HTMLAnchorElement>('[data-sxa-dd-how]')
    if (howLink && root.contains(howLink)) {
      e.preventDefault()
      const popover = root.querySelector<HTMLElement>('[data-sxa-dd-how-popover]')
      if (popover) popover.hidden = !popover.hidden
      return
    }
    const howPopover = root.querySelector<HTMLElement>('[data-sxa-dd-how-popover]')
    if (howPopover && !howPopover.hidden && !t.closest('[data-sxa-dd-how-popover]') && !t.closest('[data-sxa-dd-how]')) {
      howPopover.hidden = true
    }
    const rrChipBtn = t.closest<HTMLButtonElement>('[data-sxa-rr-chip]')
    if (rrChipBtn && root.contains(rrChipBtn)) {
      const idx = parseInt(rrChipBtn.getAttribute('data-sxa-rr-chip') ?? '-1', 10)
      if (rrChips[idx]) {
        rrChips[idx]!.active = !rrChips[idx]!.active
        renderRRChipRow()
        renderRRSimulator(getFilteredTrades())
      }
      return
    }
    if (t.closest('[data-sxa-rr-run]')) {
      renderRRSimulator(getFilteredTrades())
      return
    }
    if (t.closest('[data-sxa-rr-add-new]')) {
      void showSxaNumberPrompt({ label: translate('analytics.promptCustomR'), placeholder: '2.75' }).then((val) => {
        if (val != null && val > 0) {
          const color = RR_PALETTE[rrChips.length % RR_PALETTE.length]!
          rrChips.push({ value: val, color, active: true, isCurrent: false })
          renderRRChipRow()
          renderRRSimulator(getFilteredTrades())
        }
      })
      return
    }
    const slChipBtn = t.closest<HTMLButtonElement>('[data-sxa-sl-chip]')
    if (slChipBtn && root.contains(slChipBtn)) {
      const idx = parseInt(slChipBtn.getAttribute('data-sxa-sl-chip') ?? '-1', 10)
      if (slChips[idx]) {
        slChips[idx]!.active = !slChips[idx]!.active
        renderSlChipRow()
        renderSlSimulator(getFilteredTrades())
      }
      return
    }
    if (t.closest('[data-sxa-sl-run]')) {
      renderSlSimulator(getFilteredTrades())
      return
    }
    if (t.closest('[data-sxa-sl-add-new]')) {
      void showSxaNumberPrompt({ label: translate('analytics.promptCustomStop'), placeholder: '40' }).then((val) => {
        if (val != null && val > 0 && val < 100) {
          const color = SL_PALETTE[slChips.length % SL_PALETTE.length]!
          slChips.push({ value: val, color, active: true, isCurrent: false })
          renderSlChipRow()
          renderSlSimulator(getFilteredTrades())
        }
      })
      return
    }
    const slHowLink = t.closest<HTMLAnchorElement>('[data-sxa-sl-how]')
    if (slHowLink && root.contains(slHowLink)) {
      e.preventDefault()
      window.alert(
        'Each line replays your real trade history with the stop loss pulled in by that %. Using real historical price data, a trade only flips outcome if it actually moved against you far enough to hit the tighter stop before its real exit \u2014 otherwise it plays out exactly as it really did. "Current" reproduces your actual results exactly.',
      )
      return
    }
    const rrHowLink = t.closest<HTMLAnchorElement>('[data-sxa-rr-how]')
    if (rrHowLink && root.contains(rrHowLink)) {
      e.preventDefault()
      window.alert(
        'Each line replays your real trade history, capping every winning trade at that R-multiple target (as if a take-profit order sat there). Losing trades are unaffected \u2014 a different exit target only changes how far winners run. "Current RR" reproduces your actual results exactly.',
      )
      return
    }
  })

  root.addEventListener('change', (e) => {
    const t = e.target as HTMLElement | null
    if (!t) return
    if (t.hasAttribute('data-sxa-fp-time-start') && t instanceof HTMLInputElement) {
      filters.timeStart = normalizeTimeFieldValue(t.value, '00:00')
      t.value = filters.timeStart
      renderAll()
      return
    }
    if (t.hasAttribute('data-sxa-fp-time-end') && t instanceof HTMLInputElement) {
      filters.timeEnd = normalizeTimeFieldValue(t.value, '23:59')
      t.value = filters.timeEnd
      renderAll()
      return
    }
  })

  // Pressing Enter in the Breakeven Threshold input submits it, same as clicking Submit.
  root.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null
    if (t && t.hasAttribute('data-sxa-breakeven-input') && (e as KeyboardEvent).key === 'Enter') {
      e.preventDefault()
      applyBreakevenThreshold()
    }
  })

  // Live-masks the Start/End time fields into "HH:MM" as the user types (digits only, colon
  // auto-inserted after the hour) — no native <input type="time"> picker involved.
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLElement | null
    if (!t || !(t instanceof HTMLInputElement)) return
    if (t.hasAttribute('data-sxa-fp-time-start') || t.hasAttribute('data-sxa-fp-time-end')) {
      const digits = t.value.replace(/\D/g, '').slice(0, 4)
      t.value = digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits
    }
  })

  // Live-filters the checkbox rows inside an open combo popover as the user types.
  root.addEventListener('input', (e) => {
    const t = e.target as HTMLElement | null
    if (!t || !(t instanceof HTMLInputElement) || !t.matches('.sxa-mp-search-input')) return
    const key = t.getAttribute('data-sxa-mp-search') ?? ''
    const query = t.value.trim().toLowerCase()
    const list = root.querySelector<HTMLElement>(`[data-sxa-mp-list="${key}"]`)
    if (!list) return
    list.querySelectorAll<HTMLElement>('[data-sxa-mp-row]').forEach((row) => {
      const text = row.getAttribute('data-sxa-mp-text') ?? ''
      row.classList.toggle('sxa-mp-opt--hidden', !!query && !text.includes(query))
    })
  })

  /** Shows one backtesting session only; every other filter is cleared. */
  function showSession(id: string) {
    resetFilters()
    filters.session = new Set([id])
    syncFilterBarUi()
    invalidateAll()
  }

  return { renderAll, showSession, invalidate: invalidateAll, renderStale, showTab: showMainTabDeferred, renderMonteCarlo }
}

/** The Monte Carlo part on its own, for the new Analytics page. */
export function mountMonteCarlo(
  host: HTMLElement,
  opts: { getTrades: () => SxaTrade[]; getStartingBalance: () => number },
): { render: (fresh: boolean) => void } {
  host.innerHTML = '<div class="sxa-analytics" data-sxa-root></div>'
  const frame = host.firstElementChild!
  const page = initAnalyticsPage(host, opts)
  return {
    /** `fresh` starts over, with boxes filled from the trades; otherwise it only draws again. */
    render(fresh) {
      if (fresh) frame.innerHTML = monteCarloHtml()
      page.renderMonteCarlo()
    },
  }
}
