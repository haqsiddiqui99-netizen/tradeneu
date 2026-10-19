import './feedbackModal.css'
import { te } from '../i18n'
import { bindDeskTheme, unbindDeskTheme } from './deskTheme'
import { FEEDBACK_MAX_MESSAGE, FEEDBACK_MIN_MESSAGE, submitFeedback } from './feedbackApi'

export type ContactKind = 'support' | 'sales'

const MAILBOX: Record<ContactKind, string> = {
  support: 'support@tradeneu.com',
  sales: 'sales@tradeneu.com',
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function looksLikeEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 200
}

/** In-app message to support@ or sales@. Works without a mail app installed. */
export function openContactModal(kind: ContactKind): void {
  document.querySelector('.sx-fb')?.remove()

  const title = te(kind === 'sales' ? 'contact.salesTitle' : 'contact.supportTitle')
  const sub = te(kind === 'sales' ? 'contact.salesSub' : 'contact.supportSub')
  const placeholder = te(kind === 'sales' ? 'contact.salesPh' : 'contact.supportPh')
  const thanks = te(kind === 'sales' ? 'contact.salesThanks' : 'contact.supportThanks')
  const mailbox = MAILBOX[kind]
  const mailto = `mailto:${mailbox}?subject=${encodeURIComponent(title)}`

  const root = document.createElement('div')
  root.className = 'sx-fb'
  bindDeskTheme(root)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'sx-contact-title')
  root.innerHTML = `
    <div class="sx-fb__backdrop" data-sx-fb-close></div>
    <div class="sx-fb__panel">
      <header class="sx-fb__head">
        <h2 class="sx-fb__title" id="sx-contact-title">${escapeHtml(title)}</h2>
        <button type="button" class="sx-fb__x" data-sx-fb-close aria-label="${escapeHtml(te('feedback.close'))}">×</button>
      </header>
      <form class="sx-fb__form" data-sx-contact-form novalidate>
        <p class="sx-fb__sub">${escapeHtml(sub)}</p>
        <label class="sx-fb__field">
          <span class="sx-fb__label">${escapeHtml(te('contact.email'))}</span>
          <input type="email" class="sx-fb__input" data-sx-contact-email autocomplete="email" maxlength="200" required />
        </label>
        <label class="sx-fb__field">
          <span class="sx-fb__label">${escapeHtml(te('contact.message'))}</span>
          <textarea class="sx-fb__textarea" data-sx-contact-message rows="5" maxlength="${FEEDBACK_MAX_MESSAGE}" placeholder="${escapeHtml(placeholder)}"></textarea>
          <span class="sx-fb__count" data-sx-contact-count>${escapeHtml(te('feedback.count', { n: '0', max: String(FEEDBACK_MAX_MESSAGE) }))}</span>
        </label>
        <p class="sx-fb__error" data-sx-contact-error role="alert" hidden></p>
        <footer class="sx-fb__foot">
          <a class="sx-fb__btn sx-fb__btn--ghost" href="${mailto}">${escapeHtml(te('contact.mailApp'))}</a>
          <button type="submit" class="sx-fb__btn sx-fb__btn--primary" data-sx-contact-submit>${escapeHtml(te('contact.send'))}</button>
        </footer>
      </form>
      <div class="sx-fb__done" data-sx-contact-done hidden>
        <div class="sx-fb__done-ico" aria-hidden="true"><i class="fa-solid fa-check"></i></div>
        <h3 class="sx-fb__done-title">${escapeHtml(te('contact.thanksTitle'))}</h3>
        <p class="sx-fb__sub">${escapeHtml(thanks)}</p>
        <button type="button" class="sx-fb__btn sx-fb__btn--primary" data-sx-fb-close>${escapeHtml(te('feedback.close'))}</button>
      </div>
    </div>
  `

  const form = root.querySelector<HTMLFormElement>('[data-sx-contact-form]')!
  const done = root.querySelector<HTMLElement>('[data-sx-contact-done]')!
  const emailEl = root.querySelector<HTMLInputElement>('[data-sx-contact-email]')!
  const messageEl = root.querySelector<HTMLTextAreaElement>('[data-sx-contact-message]')!
  const countEl = root.querySelector<HTMLElement>('[data-sx-contact-count]')!
  const errorEl = root.querySelector<HTMLElement>('[data-sx-contact-error]')!
  const submitBtn = root.querySelector<HTMLButtonElement>('[data-sx-contact-submit]')!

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
  messageEl.addEventListener('input', () => {
    countEl.textContent = te('feedback.count', {
      n: String(messageEl.value.length),
      max: String(FEEDBACK_MAX_MESSAGE),
    })
    if (!errorEl.hidden) showError('')
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const email = emailEl.value.trim()
    const message = messageEl.value.trim()
    if (!looksLikeEmail(email)) {
      showError(te('contact.errEmail'))
      emailEl.focus()
      return
    }
    if (message.length < FEEDBACK_MIN_MESSAGE) {
      showError(te('feedback.errShort'))
      messageEl.focus()
      return
    }
    showError('')
    submitBtn.disabled = true
    submitBtn.textContent = te('feedback.sending')
    void submitFeedback({ category: kind, rating: null, message, email }).then((result) => {
      if (result.ok) {
        form.hidden = true
        done.hidden = false
        done.querySelector<HTMLButtonElement>('button')?.focus()
        return
      }
      submitBtn.disabled = false
      submitBtn.textContent = te('contact.send')
      showError(
        result.error === 'rate_limited'
          ? te('feedback.errRate')
          : result.error === 'too_short'
            ? te('feedback.errShort')
            : te('feedback.errGeneric'),
      )
    })
  })

  document.body.appendChild(root)
  emailEl.focus()
}
