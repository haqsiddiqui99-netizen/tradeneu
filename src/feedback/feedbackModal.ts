import './feedbackModal.css'
import { getAuthUser } from '../auth/authSession'
import { te } from '../i18n'
import { bindDeskTheme, unbindDeskTheme } from './deskTheme'
import {
  FEEDBACK_MAX_MESSAGE,
  FEEDBACK_MIN_MESSAGE,
  submitFeedback,
  type FeedbackCategory,
} from './feedbackApi'

const CATEGORIES: { id: FeedbackCategory; icon: string }[] = [
  { id: 'idea', icon: 'fa-regular fa-lightbulb' },
  { id: 'bug', icon: 'fa-solid fa-bug' },
  { id: 'praise', icon: 'fa-regular fa-heart' },
  { id: 'other', icon: 'fa-regular fa-comment' },
]

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Feedback dialog — used from the dashboard menu and the public landing page. */
export function openFeedbackModal(): void {
  document.querySelector('.sx-fb')?.remove()

  const signedIn = !!getAuthUser()?.email
  let category: FeedbackCategory = 'idea'
  let rating = 0

  const root = document.createElement('div')
  root.className = 'sx-fb'
  bindDeskTheme(root)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'sx-fb-title')
  root.innerHTML = `
    <div class="sx-fb__backdrop" data-sx-fb-close></div>
    <div class="sx-fb__panel">
      <header class="sx-fb__head">
        <h2 class="sx-fb__title" id="sx-fb-title">${escapeHtml(te('feedback.title'))}</h2>
        <button type="button" class="sx-fb__x" data-sx-fb-close aria-label="${escapeHtml(te('feedback.close'))}">×</button>
      </header>
      <form class="sx-fb__form" data-sx-fb-form novalidate>
        <p class="sx-fb__sub">${escapeHtml(te('feedback.sub'))}</p>

        <div class="sx-fb__field">
          <span class="sx-fb__label">${escapeHtml(te('feedback.category'))}</span>
          <div class="sx-fb__cats" role="radiogroup">
            ${CATEGORIES.map(
              (c) => `
              <button type="button" role="radio" class="sx-fb__cat${c.id === category ? ' sx-fb__cat--on' : ''}" data-sx-fb-cat="${c.id}" aria-checked="${c.id === category}">
                <i class="${c.icon}" aria-hidden="true"></i>${escapeHtml(te(`feedback.cat.${c.id}` as 'feedback.cat.idea'))}
              </button>`,
            ).join('')}
          </div>
        </div>

        <div class="sx-fb__field">
          <span class="sx-fb__label">${escapeHtml(te('feedback.rating'))} <span class="sx-fb__opt">${escapeHtml(te('feedback.ratingOptional'))}</span></span>
          <div class="sx-fb__stars" role="radiogroup" aria-label="${escapeHtml(te('feedback.rating'))}">
            ${[1, 2, 3, 4, 5]
              .map(
                (n) =>
                  `<button type="button" role="radio" class="sx-fb__star" data-sx-fb-star="${n}" aria-checked="false" aria-label="${n} / 5"><i class="fa-solid fa-star" aria-hidden="true"></i></button>`,
              )
              .join('')}
          </div>
        </div>

        <label class="sx-fb__field">
          <span class="sx-fb__label">${escapeHtml(te('feedback.message'))}</span>
          <textarea class="sx-fb__textarea" data-sx-fb-message rows="5" maxlength="${FEEDBACK_MAX_MESSAGE}" placeholder="${escapeHtml(te('feedback.placeholder'))}"></textarea>
          <span class="sx-fb__count" data-sx-fb-count>${escapeHtml(te('feedback.count', { n: '0', max: String(FEEDBACK_MAX_MESSAGE) }))}</span>
        </label>

        ${
          signedIn
            ? ''
            : `<label class="sx-fb__field">
          <span class="sx-fb__label">${escapeHtml(te('feedback.email'))}</span>
          <input type="email" class="sx-fb__input" data-sx-fb-email autocomplete="email" maxlength="200" />
        </label>`
        }

        <input type="text" name="website" tabindex="-1" autocomplete="off" class="sx-fb__hp" aria-hidden="true" data-sx-fb-hp />

        <p class="sx-fb__error" data-sx-fb-error role="alert" hidden></p>

        <footer class="sx-fb__foot">
          <button type="button" class="sx-fb__btn sx-fb__btn--ghost" data-sx-fb-close>${escapeHtml(te('feedback.cancel'))}</button>
          <button type="submit" class="sx-fb__btn sx-fb__btn--primary" data-sx-fb-submit>${escapeHtml(te('feedback.submit'))}</button>
        </footer>
      </form>

      <div class="sx-fb__done" data-sx-fb-done hidden>
        <div class="sx-fb__done-ico" aria-hidden="true"><i class="fa-solid fa-check"></i></div>
        <h3 class="sx-fb__done-title">${escapeHtml(te('feedback.thanksTitle'))}</h3>
        <p class="sx-fb__sub">${escapeHtml(te('feedback.thanksSub'))}</p>
        <button type="button" class="sx-fb__btn sx-fb__btn--primary" data-sx-fb-close>${escapeHtml(te('feedback.close'))}</button>
      </div>
    </div>
  `

  const form = root.querySelector<HTMLFormElement>('[data-sx-fb-form]')!
  const done = root.querySelector<HTMLElement>('[data-sx-fb-done]')!
  const messageEl = root.querySelector<HTMLTextAreaElement>('[data-sx-fb-message]')!
  const emailEl = root.querySelector<HTMLInputElement>('[data-sx-fb-email]')
  const hpEl = root.querySelector<HTMLInputElement>('[data-sx-fb-hp]')!
  const countEl = root.querySelector<HTMLElement>('[data-sx-fb-count]')!
  const errorEl = root.querySelector<HTMLElement>('[data-sx-fb-error]')!
  const submitBtn = root.querySelector<HTMLButtonElement>('[data-sx-fb-submit]')!
  const starEls = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-sx-fb-star]'))
  const catEls = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-sx-fb-cat]'))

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
  const paintStars = () => {
    starEls.forEach((el) => {
      const n = Number(el.dataset.sxFbStar)
      el.classList.toggle('sx-fb__star--on', n <= rating)
      el.setAttribute('aria-checked', n === rating ? 'true' : 'false')
    })
  }

  root.querySelectorAll('[data-sx-fb-close]').forEach((el) => el.addEventListener('click', close))
  document.addEventListener('keydown', onKey)

  catEls.forEach((el) =>
    el.addEventListener('click', () => {
      category = el.dataset.sxFbCat as FeedbackCategory
      catEls.forEach((b) => {
        const on = b === el
        b.classList.toggle('sx-fb__cat--on', on)
        b.setAttribute('aria-checked', on ? 'true' : 'false')
      })
    }),
  )
  starEls.forEach((el) =>
    el.addEventListener('click', () => {
      const n = Number(el.dataset.sxFbStar)
      rating = rating === n ? 0 : n
      paintStars()
    }),
  )
  messageEl.addEventListener('input', () => {
    countEl.textContent = te('feedback.count', {
      n: String(messageEl.value.length),
      max: String(FEEDBACK_MAX_MESSAGE),
    })
    if (!errorEl.hidden) showError('')
  })

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    if (hpEl.value) return
    const message = messageEl.value.trim()
    if (message.length < FEEDBACK_MIN_MESSAGE) {
      showError(te('feedback.errShort'))
      messageEl.focus()
      return
    }
    showError('')
    submitBtn.disabled = true
    submitBtn.textContent = te('feedback.sending')
    void submitFeedback({
      category,
      rating: rating || null,
      message,
      email: emailEl?.value.trim() || undefined,
    }).then((result) => {
      if (result.ok) {
        form.hidden = true
        done.hidden = false
        done.querySelector<HTMLButtonElement>('button')?.focus()
        return
      }
      submitBtn.disabled = false
      submitBtn.textContent = te('feedback.submit')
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
  messageEl.focus()
}
