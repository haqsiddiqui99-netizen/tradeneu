import type { StrategyDefinition } from '../backtest/BacktestTypes'
import { ASSET_CATALOG, RECENT_SYMBOLS } from '../assetCatalog'
import { localYmdFromSec } from '../data/sessionDateRange'
import type { StoredSession } from '../data/sessionStore'
import { resolveBarCoverageForSymbols } from '../data/symbolBarCoverage'
import { esc } from '../home/homeFormat'
import { t, te } from '../i18n'
import { parseSessionAssetList, type SessionCreatedPayload } from '../sessionTypes'
import { unusedWindow, usedSpans } from './strategyResults'
import './strategyHome.css'

const DEFAULT_BALANCE = '100000'

/** Asks for a market and dates, then hands back a new session for this strategy. */
export function openStrategyTestDialog(
  host: HTMLElement,
  strategy: StrategyDefinition,
  sessions: StoredSession[],
  onStart: (payload: SessionCreatedPayload) => void,
): void {
  const last = sessions.find((s) => s.strategyId === strategy.id)
  const lastSymbol = last ? parseSessionAssetList(last.assets)[0] : undefined
  const symbols = [...new Set([lastSymbol, strategy.market, ...RECENT_SYMBOLS, ...ASSET_CATALOG.map((a) => a.symbol)])].filter(
    (s): s is string => Boolean(s),
  )

  const dlg = document.createElement('dialog')
  dlg.className = 'st-dlg'
  dlg.setAttribute('aria-labelledby', 'st-dlg-title')
  dlg.innerHTML = `<form class="st-dlg__form" novalidate>
    <div><h2 class="hb-h2 hb-h2--sm" id="st-dlg-title">${te('strategy.my.dialogTitle', { name: strategy.name })}</h2>
      <p class="hb-mute">${te('strategy.my.dialogSub')}</p></div>
    <label class="st-field"><span>${te('strategy.my.market')}</span>
      <select name="symbol">${symbols.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}</select></label>
    <fieldset class="st-dates"><legend>${te('strategy.my.dates')}</legend>
      <label class="st-choice"><input type="radio" name="dates" value="unused" checked><span><strong>${te('strategy.my.unused')}</strong><span class="hb-mute">${te('strategy.my.unusedText')}</span></span></label>
      <label class="st-choice"><input type="radio" name="dates" value="own"><span><strong>${te('strategy.my.own')}</strong><span class="hb-mute">${te('strategy.my.ownText')}</span></span></label>
      <div class="st-range" data-st-own hidden>
        <label class="st-field"><span>${te('strategy.my.from')}</span><input type="date" name="from"></label>
        <label class="st-field"><span>${te('strategy.my.to')}</span><input type="date" name="to"></label>
      </div>
    </fieldset>
    <p class="st-dlg__error hb-t-down" role="alert" hidden></p>
    <div class="st-dlg__actions"><button type="button" class="hb-btn" data-st-cancel>${te('common.cancel')}</button>
      <button type="submit" class="hb-btn hb-btn--fill">${te('strategy.my.start')}</button></div>
  </form>`

  const form = dlg.querySelector('form')!
  const symbolEl = form.elements.namedItem('symbol') as HTMLSelectElement
  const fromEl = form.elements.namedItem('from') as HTMLInputElement
  const toEl = form.elements.namedItem('to') as HTMLInputElement
  const own = dlg.querySelector<HTMLElement>('[data-st-own]')!
  const error = dlg.querySelector<HTMLElement>('.st-dlg__error')!
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!
  const wantsOwn = () => new FormData(form).get('dates') === 'own'

  const fail = (text: string) => {
    error.textContent = text
    error.hidden = !text
  }
  form.addEventListener('change', () => {
    own.hidden = !wantsOwn()
    fail('')
  })

  async function pickDates(symbol: string): Promise<{ startDate: string; endDate: string } | null> {
    if (wantsOwn()) {
      if (!fromEl.value || !toEl.value || fromEl.value >= toEl.value) {
        fail(t('strategy.my.badDates'))
        return null
      }
      return { startDate: `${fromEl.value}T00:00`, endDate: `${toEl.value}T23:59` }
    }
    const span = await resolveBarCoverageForSymbols([symbol])
    const found = unusedWindow(
      new Date(span.minDatetimeLocal).getTime(),
      new Date(span.maxDatetimeLocal).getTime(),
      usedSpans(sessions, symbol),
    )
    if (!found) {
      fail(t('strategy.my.noUnused'))
      return null
    }
    return {
      startDate: `${localYmdFromSec(found.start.getTime() / 1000)}T00:00`,
      endDate: `${localYmdFromSec(found.end.getTime() / 1000)}T23:59`,
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (submit.disabled) return
    const symbol = symbolEl.value
    submit.disabled = true
    submit.textContent = t('strategy.my.finding')
    void pickDates(symbol).then((dates) => {
      submit.disabled = false
      submit.textContent = t('strategy.my.start')
      // Closed while the dates were loading.
      if (!dates || !dlg.open) return
      dlg.close()
      onStart({
        name: `${strategy.name}, ${symbol}`,
        balance: last?.balance ?? sessions[0]?.balance ?? DEFAULT_BALANCE,
        assets: symbol,
        layout: null,
        strategyId: strategy.id,
        sessionType: 'backtest',
        ...dates,
      })
    })
  })
  dlg.querySelector('[data-st-cancel]')!.addEventListener('click', () => dlg.close())
  dlg.addEventListener('close', () => dlg.remove())
  host.appendChild(dlg)
  dlg.showModal()
}
