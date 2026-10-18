import './legalDocModal.css'
import './legalPage.css'
import { legalPath, resolveAppPath, type LegalPathDoc } from '../appPaths'
import { tradeneuBrandHtml } from '../brand/tradeneuMark'
import { setSeo } from '../seo'
import { legalDocContent } from './legalDocModal'

const TABS: ReadonlyArray<{ doc: LegalPathDoc; label: string }> = [
  { doc: 'terms', label: 'Terms & Conditions' },
  { doc: 'privacy', label: 'Privacy Policy' },
  { doc: 'refund', label: 'Refund Policy' },
  { doc: 'grievance', label: 'Grievance' },
]

const DESCRIPTIONS: Record<LegalPathDoc, string> = {
  terms: 'The terms and conditions for using Tradeneu, the bar-by-bar market replay and trading practice platform.',
  privacy: 'How Tradeneu collects, uses and protects your personal information.',
  refund: 'How cancellations and refunds work for Tradeneu paid plans, including the first-purchase refund window.',
  grievance: 'How to register a complaint with Tradeneu, how fast we respond, and how to escalate to the Grievance Officer.',
}

/** Public, signed-out-friendly page for one legal document. */
export function mountLegalPage(root: HTMLElement, localeTag: string, doc: LegalPathDoc): void {
  const { title, html } = legalDocContent(doc)
  setSeo({
    title: `${title} | Tradeneu`,
    description: DESCRIPTIONS[doc],
    path: legalPath(localeTag, doc),
    index: true,
  })

  const tabs = TABS.map(
    (t) =>
      `<a class="sx-legalpage__tab${t.doc === doc ? ' is-active' : ''}" href="${legalPath(localeTag, t.doc)}"${
        t.doc === doc ? ' aria-current="page"' : ''
      }>${t.label}</a>`,
  ).join('')

  root.innerHTML = `
    <div class="sx-legalpage">
      <header class="sx-legalpage__bar">
        <a class="sx-legalpage__brand" href="${resolveAppPath('landing', localeTag)}">${tradeneuBrandHtml()}</a>
        <a class="sx-legalpage__back" href="${resolveAppPath('landing', localeTag)}">Back to Tradeneu</a>
      </header>
      <main class="sx-legalpage__main">
        <nav class="sx-legalpage__tabs" aria-label="Legal documents">${tabs}</nav>
        <article class="sx-legalpage__card">
          <h1 class="sx-legalpage__title">${title}</h1>
          <div class="sx-legal__body sx-legalpage__body">${html}</div>
        </article>
      </main>
    </div>
  `
}
