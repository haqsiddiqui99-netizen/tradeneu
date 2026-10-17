/**
 * Per-page search metadata. `index.html` carries the defaults for the landing page; this
 * adjusts them as the single-page app moves between public pages and private app screens.
 */

export const SITE_ORIGIN = 'https://www.tradeneu.com'

type SeoOptions = {
  /** Omit to keep the current title / description. */
  title?: string
  description?: string
  /** Path of this page on the site. Sets the canonical and `og:url`. */
  path?: string
  /** False for signed-in screens and the login form: asks search engines to skip them. */
  index: boolean
}

function metaTag(attr: 'name' | 'property', key: string): HTMLMetaElement {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  return el
}

export function setSeo(opts: SeoOptions): void {
  if (opts.title) {
    document.title = opts.title
    metaTag('property', 'og:title').content = opts.title
    metaTag('name', 'twitter:title').content = opts.title
  }
  if (opts.description) {
    metaTag('name', 'description').content = opts.description
    metaTag('property', 'og:description').content = opts.description
    metaTag('name', 'twitter:description').content = opts.description
  }
  if (opts.path) {
    const url = `${SITE_ORIGIN}${opts.path.replace(/\/+$/, '')}`
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!link) {
      link = document.createElement('link')
      link.rel = 'canonical'
      document.head.appendChild(link)
    }
    link.href = url
    metaTag('property', 'og:url').content = url
  }
  metaTag('name', 'robots').content = opts.index
    ? 'index, follow, max-image-preview:large'
    : 'noindex, nofollow'
}
