import './loginGate.css'
import { appPath, dashCodeToLocaleTag } from '../appPaths'
import { fetchAuthServerStatus, loginUser, registerUser, type AuthApiResult } from '../auth/authApi'
import { mirrorServerUser } from '../auth/authSession'
import { tradeneuBrandHtml } from '../brand/tradeneuMark'
import { DASH_LOCALES } from '../home/dashboardLocales'
import { DASH_THEME_KEY, readDashTheme, writeDashTheme } from '../home/dashTheme'
import { activeLocaleTag, getLocale, onLocaleChange, setLocale, t, te, tRich, type MessageKey } from '../i18n'
import { openLegalDocModal, type LegalDocKind } from '../legal/legalDocModal'
import { featureRows } from '../views/billingShared'
import { countryName, dialOption, LOGIN_DIAL_OPTIONS, mobileProblem } from './loginCountryCodes'
import { loginPictureHtml } from './loginPicture'

type View = 'signin' | 'signup' | 'forgot'
type Field = 'name' | 'mail' | 'tel' | 'pass' | 'again'
type FieldErrors = Partial<Record<Field, MessageKey>>
type Banner = { title: MessageKey; text: MessageKey[] }

const FIELDS: Field[] = ['name', 'mail', 'tel', 'pass', 'again']
const MIN_PASSWORD = 8
const OFFLINE: Banner = { title: 'login.fail.offline', text: ['login.fail.offlineText'] }

/** `auth_error` codes the Google sign-in comes back with. */
const GOOGLE_ERRORS: Record<string, MessageKey> = {
  access_denied: 'login.g.cancelled',
  invalid_state: 'login.g.expired',
  email_not_verified: 'login.g.unverified',
  google_not_configured: 'login.g.off',
}

const googleMark = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>`

const text = (tag: string, key: MessageKey, attrs = '') => `<${tag} ${attrs} data-i18n="${key}">${te(key)}</${tag}>`
const aria = (key: MessageKey) => `aria-label="${te(key)}" data-i18n-aria-label="${key}"`
const errorLine = (field: Field) => `<p class="sx-login__error" id="sx-login-${field}-error" hidden></p>`
const googleButton = () =>
  `<button type="button" class="sx-login__btn" data-google>${googleMark}${text('span', 'login.google')}</button>`

function pageHtml(): string {
  const legal = (kind: LegalDocKind, key: MessageKey) =>
    text('button', key, `type="button" class="sx-login__link" data-legal="${kind}"`)
  return `
    <section class="sx-login__stage">
      <a class="sx-login__brand" data-home>${tradeneuBrandHtml()}</a>
      <div class="sx-login__say">
        <div data-only="signin forgot">
          ${text('h2', 'login.say.title')}
          ${text('p', 'login.say.text')}
        </div>
        <div data-only="signup">
          ${text('h2', 'login.free.title')}
          <ul data-free></ul>
        </div>
      </div>
      <div class="sx-login__pic" data-picture></div>
    </section>

    <main class="sx-login__side">
      <div class="sx-login__top">
        <a class="sx-login__brand sx-login__brand--phone" data-home>${tradeneuBrandHtml()}</a>
        <select data-locale ${aria('topbar.language')}>
          ${DASH_LOCALES.map((l) => `<option value="${l.code}">${l.name}</option>`).join('')}
        </select>
        <button type="button" data-theme-button ${aria('topbar.switchTheme')}>
          <i class="fa-solid fa-sun" aria-hidden="true"></i><i class="fa-solid fa-moon" aria-hidden="true"></i>
        </button>
      </div>

      <div class="sx-login__in" data-only="signin signup">
        <div class="sx-login__seg" role="group" ${aria('login.switch')}>
          ${text('button', 'login.signIn', 'type="button" data-view="signin"')}
          ${text('button', 'login.create', 'type="button" data-view="signup"')}
        </div>
        <h1 data-title></h1>
        <p class="sx-login__lead" data-lead></p>
        <div data-if-google hidden>
          ${googleButton()}
          ${text('p', 'login.or', 'class="sx-login__or"')}
        </div>
        <div class="sx-login__banner" role="alert" data-banner hidden><b></b><p></p></div>

        <form novalidate>
          <div class="sx-login__field" data-only="signup">
            ${text('label', 'login.name', 'for="sx-login-name"')}
            <input class="sx-login__input" id="sx-login-name" name="name" type="text" autocomplete="name" maxlength="80" />
            ${errorLine('name')}
          </div>
          <div class="sx-login__field">
            <label for="sx-login-mail" data-mail-label></label>
            <input class="sx-login__input" id="sx-login-mail" name="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" />
            ${errorLine('mail')}
          </div>
          <div class="sx-login__field" data-only="signup">
            ${text('label', 'login.mobile', 'for="sx-login-tel"')}
            <div class="sx-login__tel">
              <select class="sx-login__input" data-dial ${aria('login.dial')}></select>
              <input class="sx-login__input" id="sx-login-tel" name="mobile" type="tel" inputmode="tel" autocomplete="tel-national" />
            </div>
            ${errorLine('tel')}
          </div>
          <div class="sx-login__field">
            <div class="sx-login__label-row">
              ${text('label', 'login.password', 'for="sx-login-pass"')}
              ${text('button', 'login.forgot', 'type="button" class="sx-login__link" data-view="forgot" data-only="signin"')}
            </div>
            <div class="sx-login__pass">
              <input class="sx-login__input" id="sx-login-pass" name="password" type="password" />
              <button type="button" data-eye></button>
            </div>
            ${errorLine('pass')}
          </div>
          <div class="sx-login__field" data-only="signup">
            ${text('label', 'login.again', 'for="sx-login-again"')}
            <input class="sx-login__input" id="sx-login-again" name="passwordConfirm" type="password" autocomplete="new-password" />
            ${errorLine('again')}
            <ul class="sx-login__rules" ${aria('login.rules')}>
              <li data-rule="length"><i class="fa-solid fa-check" aria-hidden="true"></i>${text('span', 'login.rule.length')}</li>
              <li data-rule="same"><i class="fa-solid fa-check" aria-hidden="true"></i>${text('span', 'login.rule.same')}</li>
            </ul>
          </div>
          <button type="submit" class="sx-login__btn sx-login__btn--fill" data-submit></button>
          ${text('p', 'login.basic', 'class="sx-login__note" data-only="signup"')}
        </form>
      </div>

      <div class="sx-login__in" data-only="forgot">
        ${text('button', 'login.back', 'type="button" class="sx-login__link" data-view="signin"')}
        ${text('h1', 'login.forgot.title', 'tabindex="-1" data-forgot-title')}
        ${text('p', 'login.forgot.lead', 'class="sx-login__lead"')}
        <div class="sx-login__way" data-if-google hidden>
          ${text('h2', 'login.forgot.googleTitle')}
          ${text('p', 'login.forgot.googleText')}
          ${googleButton()}
        </div>
        <div class="sx-login__way">
          ${text('h2', 'login.forgot.otherTitle')}
          ${text('p', 'login.forgot.otherText')}
          ${text('button', 'login.support', 'type="button" class="sx-login__btn" data-support')}
        </div>
      </div>

      <footer class="sx-login__legal">
        ${legal('terms', 'login.terms')}
        ${legal('privacy', 'login.privacy')}
        ${legal('refund', 'login.refund')}
      </footer>
    </main>`
}

/** The login and sign-up page. `onEnter` runs once the person is signed in. */
export function mountLoginGate(root: HTMLElement, onEnter: () => void): void {
  const wrap = document.createElement('div')
  wrap.className = 'sx-login'
  wrap.innerHTML = pageHtml()
  root.replaceChildren(wrap)

  const el = <T extends HTMLElement>(selector: string) => wrap.querySelector<T>(selector)!
  const all = (selector: string) => wrap.querySelectorAll<HTMLElement>(selector)
  const input = Object.fromEntries(FIELDS.map((f) => [f, el<HTMLInputElement>(`#sx-login-${f}`)])) as Record<
    Field,
    HTMLInputElement
  >
  const dial = el<HTMLSelectElement>('[data-dial]')
  const localeSelect = el<HTMLSelectElement>('[data-locale]')
  const submit = el<HTMLButtonElement>('[data-submit]')

  let view: View = 'signin'
  /** Set by a failed submit. From then on the messages follow what is typed. */
  let tried = false
  /** What the server said about a field, until that field changes. */
  let refused: FieldErrors = {}
  let banner: Banner | null = null
  let offline = false
  let google = false
  let showPassword = false
  let busy = false

  function problems(): FieldErrors {
    const mail = input.mail.value.trim()
    const pass = input.pass.value
    if (view === 'signin') {
      return {
        ...(mail ? {} : { mail: 'login.err.mailOrUser' }),
        ...(pass ? {} : { pass: 'login.err.pass' }),
      }
    }
    const out: FieldErrors = {}
    if (input.name.value.trim().length < 2) out.name = 'login.err.name'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) out.mail = 'login.err.mail'
    const tel = mobileProblem(dialOption(dial.value), input.tel.value)
    if (tel) out.tel = ({ empty: 'login.err.mobile', tenDigits: 'login.err.mobileTen', invalid: 'login.err.mobileBad' } as const)[tel]
    if (pass.length < MIN_PASSWORD) out.pass = 'login.err.short'
    else if (pass !== input.again.value) out.again = 'login.err.same'
    return out
  }

  /** Paints everything that depends on the state above or on the language. */
  function render(): void {
    const signup = view === 'signup'
    all('[data-only]').forEach((node) => {
      node.hidden = !node.dataset.only!.split(' ').includes(view)
    })
    all('[data-if-google]').forEach((node) => {
      node.hidden = !google
    })
    all('.sx-login__seg [data-view]').forEach((node) => {
      node.setAttribute('aria-pressed', String(node.dataset.view === view))
    })
    el('[data-title]').textContent = t(signup ? 'login.up.title' : 'login.in.title')
    el('[data-lead]').textContent = t(!signup ? 'login.in.lead' : google ? 'login.up.lead' : 'login.up.leadForm')
    el('[data-mail-label]').textContent = t(signup ? 'login.email' : 'login.emailOrUser')
    input.mail.inputMode = signup ? 'email' : 'text'
    input.pass.autocomplete = signup ? 'new-password' : 'current-password'

    input.pass.type = input.again.type = showPassword ? 'text' : 'password'
    const eye = el('[data-eye]')
    eye.textContent = t(showPassword ? 'login.hide' : 'login.show')
    eye.setAttribute('aria-label', t(showPassword ? 'login.hidePassword' : 'login.showPassword'))

    const errors: FieldErrors = { ...(tried ? problems() : {}), ...refused }
    for (const field of FIELDS) {
      const key = errors[field]
      const line = el(`#sx-login-${field}-error`)
      line.hidden = !key
      line.textContent = key ? t(key, { country: countryName(dialOption(dial.value), activeLocaleTag()) }) : ''
      input[field].setAttribute('aria-invalid', String(Boolean(key)))
      if (key) input[field].setAttribute('aria-describedby', line.id)
      else input[field].removeAttribute('aria-describedby')
    }
    const pass = input.pass.value
    el('[data-rule="length"]').classList.toggle('is-met', pass.length >= MIN_PASSWORD)
    el('[data-rule="same"]').classList.toggle('is-met', pass !== '' && pass === input.again.value)

    const shown = banner ?? (offline ? OFFLINE : null)
    const box = el('[data-banner]')
    box.hidden = !shown
    if (shown) {
      box.querySelector('b')!.textContent = t(shown.title)
      box.querySelector('p')!.textContent = shown.text.map((key) => t(key)).join(' ')
    }

    submit.disabled = busy
    submit.textContent = busy
      ? t(signup ? 'login.busyUp' : 'login.busyIn')
      : t(signup ? 'login.create' : 'login.signIn')
  }

  /** The parts that change only with the language. */
  function renderLanguage(): void {
    const tag = activeLocaleTag()
    localeSelect.value = getLocale()
    wrap.querySelectorAll<HTMLAnchorElement>('[data-home]').forEach((a) => {
      a.href = appPath(tag, 'landing')
    })
    el('[data-picture]').innerHTML = loginPictureHtml()
    // The first rows of the Billing table: sessions, trades in one session.
    const [sessions, trades] = featureRows().map((row) => row.values.free)
    el('[data-free]').innerHTML = [
      tRich('login.free.sessions', { n: sessions! }),
      tRich('login.free.trades', { n: trades! }),
      tRich('login.free.length'),
    ]
      .map((line) => `<li>${line}</li>`)
      .join('')
    const picked = dial.value
    dial.replaceChildren(
      ...LOGIN_DIAL_OPTIONS.map((opt) => new Option(`+${opt.dial} ${countryName(opt, tag)}`, opt.iso)),
    )
    dial.value = dialOption(picked).iso
    render()
  }

  function show(next: View): void {
    if (next === view || busy) return
    view = next
    tried = false
    refused = {}
    banner = null
    render()
    if (next === 'forgot') el('[data-forgot-title]').focus()
  }

  function applyTheme(): void {
    wrap.dataset.dashboardTheme = readDashTheme()
  }

  /** Puts a refused sign-in or sign-up where the person can act on it. */
  function explain(result: Extract<AuthApiResult, { ok: false }>): void {
    const title: MessageKey = view === 'signup' ? 'login.fail.up' : 'login.fail.in'
    if (result.code === 'email_taken') refused = { mail: 'login.err.mailTaken' }
    else if (result.code === 'mobile_taken') refused = { tel: 'login.err.mobileTaken' }
    else if (result.offline) banner = OFFLINE
    else if (result.code === 'google_account' || result.status === 403) banner = { title, text: ['login.fail.google'] }
    else if (result.status === 401) {
      banner = { title, text: google ? ['login.fail.wrong', 'login.fail.wrongGoogle'] : ['login.fail.wrong'] }
    } else if (result.status === 429) banner = { title, text: ['login.fail.many'] }
    else banner = { title, text: ['login.fail.other'] }
  }

  function focusFirstError(): void {
    FIELDS.map((f) => input[f])
      .find((node) => node.getAttribute('aria-invalid') === 'true')
      ?.focus()
  }

  async function send(): Promise<void> {
    if (busy) return
    const signup = view === 'signup'
    banner = null
    refused = {}
    offline = false
    tried = true
    if (Object.keys(problems()).length) {
      render()
      focusFirstError()
      return
    }
    busy = true
    render()
    const country = dialOption(dial.value)
    const result = signup
      ? await registerUser({
          name: input.name.value.trim(),
          email: input.mail.value.trim(),
          mobile: country.dial + input.tel.value.replace(/\D/g, ''),
          country: country.name,
          password: input.pass.value,
        })
      : await loginUser(input.mail.value.trim(), input.pass.value)
    if (result.ok) {
      // Stays busy: the page is about to change.
      mirrorServerUser(result.user, { freshAccount: signup })
      onEnter()
      return
    }
    busy = false
    explain(result)
    render()
    focusFirstError()
  }

  el('form').addEventListener('submit', (e) => {
    e.preventDefault()
    void send()
  })
  FIELDS.forEach((field) => {
    input[field].addEventListener('input', () => {
      delete refused[field]
      banner = null
      render()
    })
  })
  dial.addEventListener('change', () => {
    delete refused.tel
    render()
  })
  all('[data-view]').forEach((node) => node.addEventListener('click', () => show(node.dataset.view as View)))
  all('[data-google]').forEach((node) =>
    node.addEventListener('click', () => window.location.assign(`/api/auth/google?lang=${activeLocaleTag()}`)),
  )
  all('[data-legal]').forEach((node) =>
    node.addEventListener('click', () => openLegalDocModal(node.dataset.legal as LegalDocKind)),
  )
  el('[data-support]').addEventListener('click', () => {
    void import('../feedback/contactModal').then((m) => m.openContactModal('support'))
  })
  el('[data-eye]').addEventListener('click', () => {
    showPassword = !showPassword
    render()
  })
  el('[data-theme-button]').addEventListener('click', () => {
    writeDashTheme(readDashTheme() === 'dark' ? 'light' : 'dark')
    applyTheme()
  })
  // The dashboard may be open in another tab.
  window.addEventListener('storage', (e) => {
    if (e.key === DASH_THEME_KEY) applyTheme()
  })
  localeSelect.addEventListener('change', () => {
    const code = setLocale(localeSelect.value)
    window.history.replaceState({}, '', appPath(dashCodeToLocaleTag(code), 'login'))
  })
  onLocaleChange(renderLanguage)

  const authError = new URLSearchParams(window.location.search).get('auth_error')
  if (authError) {
    banner = { title: 'login.g.title', text: [GOOGLE_ERRORS[authError] ?? 'login.g.failed'] }
    window.history.replaceState({}, '', window.location.pathname)
  }

  applyTheme()
  renderLanguage()

  void fetchAuthServerStatus().then((status) => {
    google = status.googleEnabled === true
    offline = !status.online || !status.localAuth || status.storageReady === false
    if (offline) console.warn('[login] account server:', status.reason, status.storageMessage ?? '')
    render()
  })
}
