import './feedbackModal.css'
import { getAuthUser } from '../auth/authSession'
import { te } from '../i18n'
import { bindDeskTheme, unbindDeskTheme } from './deskTheme'
import { submitBugReport } from './feedbackApi'

const SEVERITIES = [
  ['urgent', 'Urgent'],
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
] as const

const DEVICES: Array<[string, string[]]> = [
  [
    'Desktop',
    [
      'Desktop - Apple iMac',
      'Desktop - Apple MacBook',
      'Desktop - Dell XPS',
      'Desktop - HP Envy',
      'Desktop - Microsoft Surface Studio',
      'Desktop - Lenovo ThinkCentre',
      'Desktop - Other',
    ],
  ],
  [
    'Tablet',
    [
      'Tablet - Apple iPad',
      'Tablet - Samsung Galaxy',
      'Tablet - Microsoft Surface Pro',
      'Tablet - Amazon Fire HD',
      'Tablet - Lenovo',
      'Tablet - Other',
    ],
  ],
  [
    'Mobile',
    [
      'Mobile - Apple iPhone',
      'Mobile - Samsung Galaxy',
      'Mobile - Google Pixel',
      'Mobile - OnePlus',
      'Mobile - Xiaomi Redmi Note',
      'Mobile - Other',
    ],
  ],
]

const BROWSERS = ['Brave', 'Chrome', 'Firefox', 'Edge', 'Safari', 'Arc', 'Opera', 'Other']
const FEATURES = [
  'Backtesting',
  'Journal',
  'Analytics',
  'Strategy',
  'Indicators',
  'Markets',
  'Account / Billing',
  'Dashboard',
  'Other',
]
const PLANS = [
  ['free', 'Free'],
  ['intermediate', 'Intermediate'],
  ['pro', 'Pro'],
] as const

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const SEV_HINTS = {
  urgent: 'bug.sevUrgent',
  high: 'bug.sevHigh',
  medium: 'bug.sevMedium',
  low: 'bug.sevLow',
} as const

function guessBrowser(): string {
  const ua = navigator.userAgent
  if ('brave' in navigator) return 'Brave'
  if (/Edg\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera/.test(ua)) return 'Opera'
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Chrome\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua)) return 'Safari'
  return ''
}

function guessDeviceGroup(): string {
  const ua = navigator.userAgent
  const touchMac = navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)
  if (/iPad|Tablet/.test(ua) || touchMac) return 'Tablet'
  if (/Mobi|iPhone|Android/.test(ua)) return 'Mobile'
  return 'Desktop'
}

function chip(name: string, value: string, label: string, checked = false): string {
  return `
    <label class="sx-bug-chip">
      <input type="${name === 'feature' ? 'checkbox' : 'radio'}" name="${name}" value="${escapeHtml(value)}"${checked ? ' checked' : ''} />
      <span>${escapeHtml(label)}</span>
    </label>`
}

/** Detailed bug report. Opens from Help Center and the landing footer. */
export function openBugReportModal(): void {
  document.querySelector('.sx-fb')?.remove()
  const user = getAuthUser()
  const email = user?.email && !user.email.endsWith('@tradeneu.local') ? user.email : ''
  const browserGuess = guessBrowser()
  const deviceGroup = guessDeviceGroup()

  const root = document.createElement('div')
  root.className = 'sx-fb sx-fb--report'
  bindDeskTheme(root)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'sx-bug-title')
  root.innerHTML = `
    <div class="sx-fb__backdrop" data-sx-fb-close></div>
    <div class="sx-fb__panel">
      <header class="sx-fb__head">
        <div class="sx-bug-headcopy">
          <h2 class="sx-fb__title" id="sx-bug-title">${escapeHtml(te('bug.title'))}</h2>
          <p class="sx-fb__sub">${escapeHtml(te('bug.sub'))}</p>
        </div>
        <button type="button" class="sx-fb__x" data-sx-fb-close aria-label="${escapeHtml(te('feedback.close'))}">×</button>
      </header>
      <div class="sx-bug-meter" data-bug-meter>
        <span data-bug-meter-label></span>
        <span class="sx-bug-meter__track"><span data-bug-meter-bar></span></span>
      </div>
      <form class="sx-fb__form" data-sx-bug-form novalidate>
        <section class="sx-bug-card" data-bug-need="title">
          <label class="sx-fb__field">
            <span class="sx-fb__label">${escapeHtml(te('bug.what'))}</span>
            <input class="sx-fb__input" name="title" maxlength="200" required placeholder="${escapeHtml(te('bug.whatPh'))}" />
          </label>
          <label class="sx-fb__field">
            <span class="sx-fb__label">${escapeHtml(te('bug.description'))}</span>
            <span class="sx-fb__hint">${escapeHtml(te('bug.descHint'))}</span>
            <textarea class="sx-fb__textarea" name="description" rows="4" maxlength="4000" required placeholder="${escapeHtml(te('bug.descPh'))}"></textarea>
          </label>
        </section>

        <section class="sx-bug-card" data-bug-need="severity">
          <fieldset class="sx-fb__field">
            <legend class="sx-fb__label">${escapeHtml(te('bug.severity'))}</legend>
            <div class="sx-bug-sevs">
              ${SEVERITIES.map(
                ([value, label]) => `
                <label class="sx-bug-sev sx-bug-sev--${value}">
                  <input type="radio" name="severity" value="${value}" />
                  <strong>${escapeHtml(label)}</strong>
                  <em>${escapeHtml(te(SEV_HINTS[value]))}</em>
                </label>`,
              ).join('')}
            </div>
          </fieldset>
        </section>

        <section class="sx-bug-card" data-bug-need="device">
          <fieldset class="sx-fb__field">
            <legend class="sx-fb__label">${escapeHtml(te('bug.device'))}</legend>
            <div class="sx-bug-tabs" role="tablist">
              ${DEVICES.map(
                ([group]) => `
                <button type="button" class="sx-bug-tab${group === deviceGroup ? ' is-on' : ''}" role="tab" aria-selected="${group === deviceGroup ? 'true' : 'false'}" data-bug-device-tab="${escapeHtml(group)}">${escapeHtml(group)}</button>`,
              ).join('')}
            </div>
            ${DEVICES.map(
              ([group, items]) => `
              <div class="sx-bug-chips" data-bug-device-pane="${escapeHtml(group)}"${group === deviceGroup ? '' : ' hidden'}>
                ${items.map((item) => chip('device', item, item.replace(`${group} - `, ''))).join('')}
              </div>`,
            ).join('')}
          </fieldset>

          <fieldset class="sx-fb__field" data-bug-need="browser">
            <legend class="sx-fb__label">${escapeHtml(te('bug.browser'))}${browserGuess ? ` <span class="sx-fb__opt">${escapeHtml(te('bug.detected'))}</span>` : ''}</legend>
            <div class="sx-bug-chips">
              ${BROWSERS.map((name) => chip('browser', name, name, name === browserGuess)).join('')}
            </div>
          </fieldset>

          <fieldset class="sx-fb__field" data-bug-need="feature">
            <legend class="sx-fb__label">${escapeHtml(te('bug.feature'))}</legend>
            <span class="sx-fb__hint">${escapeHtml(te('bug.featureHint'))}</span>
            <div class="sx-bug-chips">
              ${FEATURES.map((name) => chip('feature', name, name)).join('')}
            </div>
          </fieldset>
        </section>

        <section class="sx-bug-card" data-bug-need="steps">
          <label class="sx-fb__field">
            <span class="sx-fb__label">${escapeHtml(te('bug.steps'))}</span>
            <span class="sx-fb__hint">${escapeHtml(te('bug.stepsHint'))}</span>
            <textarea class="sx-fb__textarea" name="steps" rows="3" maxlength="4000" required placeholder="${escapeHtml(te('bug.stepsPh'))}"></textarea>
          </label>
          <label class="sx-fb__field" data-bug-need="expected">
            <span class="sx-fb__label">${escapeHtml(te('bug.expected'))}</span>
            <textarea class="sx-fb__textarea" name="expected" rows="3" maxlength="4000" required placeholder="${escapeHtml(te('bug.expectedPh'))}"></textarea>
          </label>
        </section>

        <section class="sx-bug-card">
          <div class="sx-fb__field">
            <span class="sx-fb__label">${escapeHtml(te('bug.shots'))} <span class="sx-fb__opt">${escapeHtml(te('feedback.ratingOptional'))}</span></span>
            <label class="sx-bug-drop">
              <input class="sx-fb__file" name="shots" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple />
              <span>${escapeHtml(te('bug.drop'))}</span>
              <em>${escapeHtml(te('bug.shotsHint'))}</em>
            </label>
            <ul class="sx-bug-files" data-bug-files></ul>
          </div>
          <label class="sx-fb__field">
            <span class="sx-fb__label">${escapeHtml(te('bug.recording'))} <span class="sx-fb__opt">${escapeHtml(te('feedback.ratingOptional'))}</span></span>
            <input class="sx-fb__input" name="recordingUrl" type="url" maxlength="400" placeholder="${escapeHtml(te('bug.recordingPh'))}" />
          </label>
        </section>

        <section class="sx-bug-card" data-bug-need="plan">
          <fieldset class="sx-fb__field">
            <legend class="sx-fb__label">${escapeHtml(te('bug.plan'))}</legend>
            <div class="sx-bug-chips sx-bug-chips--plan">
              ${PLANS.map(([value, label]) => chip('plan', value, label)).join('')}
            </div>
          </fieldset>
          <label class="sx-fb__field" data-bug-need="email">
            <span class="sx-fb__label">${escapeHtml(te('bug.email'))}</span>
            <input class="sx-fb__input" name="email" type="email" maxlength="200" required value="${escapeHtml(email)}" autocomplete="email" />
          </label>
          <label class="sx-bug-ack" data-bug-need="ack">
            <input type="checkbox" name="ack" value="yes" />
            <span>${escapeHtml(te('bug.ack'))}</span>
          </label>
        </section>

        <input type="text" name="website" tabindex="-1" autocomplete="off" class="sx-fb__hp" aria-hidden="true" />
        <p class="sx-fb__error" data-sx-bug-error role="alert" hidden></p>
        <footer class="sx-fb__foot">
          <button type="button" class="sx-fb__btn sx-fb__btn--ghost" data-sx-fb-close>${escapeHtml(te('feedback.cancel'))}</button>
          <button type="submit" class="sx-fb__btn sx-fb__btn--primary" data-sx-bug-submit>${escapeHtml(te('bug.send'))}</button>
        </footer>
      </form>
      <div class="sx-fb__done" data-sx-bug-done hidden>
        <div class="sx-fb__done-ico" aria-hidden="true"><i class="fa-solid fa-check"></i></div>
        <h3 class="sx-fb__done-title">${escapeHtml(te('bug.thanksTitle'))}</h3>
        <p class="sx-fb__sub">${escapeHtml(te('bug.thanksSub'))}</p>
        <button type="button" class="sx-fb__btn sx-fb__btn--primary" data-sx-fb-close>${escapeHtml(te('feedback.close'))}</button>
      </div>
    </div>
  `

  const form = root.querySelector<HTMLFormElement>('[data-sx-bug-form]')!
  const done = root.querySelector<HTMLElement>('[data-sx-bug-done]')!
  const errorEl = root.querySelector<HTMLElement>('[data-sx-bug-error]')!
  const submitBtn = root.querySelector<HTMLButtonElement>('[data-sx-bug-submit]')!
  const fileInput = form.querySelector<HTMLInputElement>('input[name="shots"]')!
  const fileList = form.querySelector<HTMLElement>('[data-bug-files]')!
  const meterLabel = root.querySelector<HTMLElement>('[data-bug-meter-label]')!
  const meterBar = root.querySelector<HTMLElement>('[data-bug-meter-bar]')!
  let shotFiles: File[] = []
  let syncingShots = false

  const readyCount = () => {
    const data = new FormData(form)
    const emailValue = String(data.get('email') || '').trim()
    const checks = [
      String(data.get('title') || '').trim().length >= 3,
      String(data.get('description') || '').trim().length >= 5,
      Boolean(data.get('severity')),
      Boolean(data.get('device')),
      Boolean(data.get('browser')),
      form.querySelectorAll('input[name="feature"]:checked').length > 0,
      String(data.get('steps') || '').trim().length >= 5,
      String(data.get('expected') || '').trim().length >= 5,
      Boolean(data.get('plan')),
      /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailValue),
      Boolean(form.querySelector<HTMLInputElement>('input[name="ack"]')?.checked),
    ]
    return { done: checks.filter(Boolean).length, total: checks.length, checks }
  }

  const paintMeter = () => {
    const { done: filled, total } = readyCount()
    meterLabel.textContent = te('bug.meter', { done: filled, total })
    meterBar.style.width = `${Math.round((filled / total) * 100)}%`
  }

  const markMiss = (name: string | null) => {
    form.querySelectorAll('.is-miss').forEach((el) => el.classList.remove('is-miss'))
    if (!name) return
    const target = form.querySelector<HTMLElement>(`[data-bug-need="${name}"]`)
    target?.classList.add('is-miss')
    target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  const renderShots = () => {
    fileList.innerHTML = shotFiles
      .map(
        (file, index) => `
        <li>
          <span>${escapeHtml(file.name)}</span>
          <button type="button" data-bug-file-remove="${index}">${escapeHtml(te('bug.removeFile'))}</button>
        </li>`,
      )
      .join('')
  }

  const setShots = (list: FileList | File[]) => {
    const incoming = Array.from(list).filter((file) => file.type.startsWith('image/'))
    if (incoming.some((file) => file.size > 4 * 1024 * 1024)) {
      showError(te('bug.errUpload'))
      return
    }
    shotFiles = incoming.slice(0, 3)
    const transfer = new DataTransfer()
    for (const file of shotFiles) transfer.items.add(file)
    syncingShots = true
    fileInput.files = transfer.files
    syncingShots = false
    renderShots()
  }

  root.querySelectorAll<HTMLButtonElement>('[data-bug-device-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const group = tab.getAttribute('data-bug-device-tab')
      root.querySelectorAll<HTMLButtonElement>('[data-bug-device-tab]').forEach((other) => {
        const on = other === tab
        other.classList.toggle('is-on', on)
        other.setAttribute('aria-selected', on ? 'true' : 'false')
      })
      root.querySelectorAll<HTMLElement>('[data-bug-device-pane]').forEach((pane) => {
        pane.hidden = pane.getAttribute('data-bug-device-pane') !== group
      })
    })
  })

  const drop = form.querySelector<HTMLElement>('.sx-bug-drop')!
  drop.addEventListener('dragover', (event) => {
    event.preventDefault()
    drop.classList.add('is-over')
  })
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'))
  drop.addEventListener('drop', (event) => {
    event.preventDefault()
    drop.classList.remove('is-over')
    if (event.dataTransfer?.files?.length) setShots(event.dataTransfer.files)
  })
  fileInput.addEventListener('change', () => {
    if (syncingShots || !fileInput.files) return
    setShots(fileInput.files)
  })
  fileList.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-bug-file-remove]')
    if (!button) return
    const index = Number(button.getAttribute('data-bug-file-remove'))
    setShots(shotFiles.filter((_, i) => i !== index))
  })
  form.addEventListener('input', paintMeter)
  form.addEventListener('change', paintMeter)
  paintMeter()
  const close = () => {
    document.removeEventListener('keydown', onKey)
    unbindDeskTheme()
    root.remove()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }
  const showError = (msg: string) => {
    errorEl.textContent = msg
    errorEl.hidden = !msg
  }

  root.querySelectorAll('[data-sx-fb-close]').forEach((el) => el.addEventListener('click', close))
  document.addEventListener('keydown', onKey)

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (String(new FormData(form).get('website') || '')) return
    const data = new FormData(form)
    const title = String(data.get('title') || '').trim()
    const description = String(data.get('description') || '').trim()
    const steps = String(data.get('steps') || '').trim()
    const expected = String(data.get('expected') || '').trim()
    const emailValue = String(data.get('email') || '').trim()
    const recordingUrl = String(data.get('recordingUrl') || '').trim()
    const features = form.querySelectorAll<HTMLInputElement>('input[name="feature"]:checked')
    const shots = form.querySelector<HTMLInputElement>('input[name="shots"]')?.files
    const picked = shots ? Array.from(shots).slice(0, 3) : []
    const missing =
      title.length < 3 || description.length < 5
        ? 'title'
        : !data.get('severity')
          ? 'severity'
          : !data.get('device')
            ? 'device'
            : !data.get('browser')
              ? 'browser'
              : !features.length
                ? 'feature'
                : steps.length < 5
                  ? 'steps'
                  : expected.length < 5
                    ? 'expected'
                    : !data.get('plan')
                      ? 'plan'
                      : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailValue)
                        ? 'email'
                        : !form.querySelector<HTMLInputElement>('input[name="ack"]')?.checked
                          ? 'ack'
                          : ''
    if (missing) {
      markMiss(missing)
      const message =
        missing === 'feature'
          ? te('bug.errFeatures')
          : missing === 'email'
            ? te('contact.errEmail')
            : missing === 'ack'
              ? te('bug.errAck')
              : te('bug.errRequired')
      showError(message)
      return
    }
    if (recordingUrl && !/^https:\/\//i.test(recordingUrl)) {
      showError(te('bug.errLink'))
      return
    }
    if (picked.some((file) => file.size > 4 * 1024 * 1024)) {
      showError(te('bug.errUpload'))
      return
    }
    showError('')
    submitBtn.disabled = true
    submitBtn.textContent = te('feedback.sending')
    void submitBugReport({
      title,
      description,
      severity: String(data.get('severity')),
      device: String(data.get('device')),
      browser: String(data.get('browser')),
      features: Array.from(features).map((input) => input.value),
      steps,
      expected,
      recordingUrl,
      plan: String(data.get('plan')),
      email: emailValue,
      shots: picked,
    }).then((result) => {
      if (result.ok) {
        form.hidden = true
        root.querySelector<HTMLElement>('[data-bug-meter]')?.setAttribute('hidden', '')
        done.hidden = false
        done.querySelector<HTMLButtonElement>('button')?.focus()
        return
      }
      submitBtn.disabled = false
      submitBtn.textContent = te('bug.send')
      showError(result.error === 'rate_limited' ? te('feedback.errRate') : te('bug.errRequired'))
    })
  })

  document.body.appendChild(root)
  form.querySelector<HTMLInputElement>('input[name="title"]')?.focus()
}
