import './legalDocModal.css'
import { activeDeskTheme } from '../feedback/deskTheme'
import { te } from '../i18n'
import { getTradeneuGrievanceHtml, TRADENEU_GRIEVANCE_TITLE } from './tradeneuGrievanceContent'
import { getTradeneuPrivacyHtml, TRADENEU_PRIVACY_TITLE } from './tradeneuPrivacyContent'
import { getTradeneuRefundHtml, TRADENEU_REFUND_TITLE } from './tradeneuRefundContent'
import { getTradeneuTermsHtml, TRADENEU_TERMS_TITLE } from './tradeneuTermsContent'

export type LegalDocKind = 'terms' | 'privacy' | 'refund' | 'grievance'

/** Title and body HTML for a legal document (shared by the modal and the public pages). */
export function legalDocContent(kind: LegalDocKind): { title: string; html: string } {
  switch (kind) {
    case 'privacy':
      return { title: TRADENEU_PRIVACY_TITLE, html: getTradeneuPrivacyHtml() }
    case 'refund':
      return { title: TRADENEU_REFUND_TITLE, html: getTradeneuRefundHtml() }
    case 'grievance':
      return { title: TRADENEU_GRIEVANCE_TITLE, html: getTradeneuGrievanceHtml() }
    default:
      return { title: TRADENEU_TERMS_TITLE, html: getTradeneuTermsHtml() }
  }
}

export function openLegalDocModal(kind: LegalDocKind = 'terms'): void {
  const existing = document.querySelector('.sx-legal')
  if (existing) existing.remove()

  const { title, html: bodyHtml } = legalDocContent(kind)

  const root = document.createElement('div')
  root.className = 'sx-legal'
  root.setAttribute('data-dashboard-theme', activeDeskTheme())
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-labelledby', 'sx-legal-title')
  root.innerHTML = `
    <div class="sx-legal__backdrop" data-sx-legal-close></div>
    <div class="sx-legal__panel">
      <header class="sx-legal__head">
        <h2 class="sx-legal__title" id="sx-legal-title">${title}</h2>
        <button type="button" class="sx-legal__close" data-sx-legal-close aria-label="${te('feedback.close')}">×</button>
      </header>
      <div class="sx-legal__body">${bodyHtml}</div>
      <footer class="sx-legal__foot">
        <button type="button" class="sx-legal__done" data-sx-legal-close>${te('feedback.close')}</button>
      </footer>
    </div>
  `

  const close = () => {
    document.removeEventListener('keydown', onKey)
    root.remove()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close()
  }

  root.querySelectorAll('[data-sx-legal-close]').forEach((el) => {
    el.addEventListener('click', close)
  })
  document.addEventListener('keydown', onKey)
  document.body.appendChild(root)
  ;(root.querySelector('.sx-legal__done') as HTMLButtonElement | null)?.focus()
}
