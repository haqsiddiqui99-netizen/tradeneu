import './app.css'
import './styles/switch.css'
import '@fortawesome/fontawesome-free/css/all.min.css'
import {
  appPath,
  applyLocaleFromPath,
  canonicalPathFromLegacy,
  dashboardPathForUser,
  DEFAULT_LOCALE_TAG,
  normalizeAppPath,
  parseAppPath,
  parseLegalPath,
  resolveAppPath,
} from './appPaths'
import { resolveAuthSession, getAuthUser, isAdminUser } from './auth/authSession'
import { fetchAdminMe, resolveAuthedHomePath } from './admin/adminApi'
import { syncAccountTierFromServer } from './billing/billingApi'
import { mountDashboardApp } from './home/mountDashboardApp'
import { mountLandingPage } from './landing/mountLandingPage'
import { mountLegalPage } from './legal/mountLegalPage'
import { setSeo } from './seo'
import { mountLoginGate } from './login/mountLoginGate'
import { mountAdminPage } from './views/mountAdminPage'

const root = document.querySelector('#root') as HTMLElement

async function bootstrap(): Promise<void> {
  const legacyRedirect = canonicalPathFromLegacy(window.location.pathname)
  if (legacyRedirect) {
    window.location.replace(legacyRedirect + window.location.search + window.location.hash)
    return
  }

  // Public policy pages: no auth, no shell.
  const legal = parseLegalPath(window.location.pathname)
  if (legal) {
    applyLocaleFromPath(window.location.pathname)
    mountLegalPage(root, legal.localeTag, legal.doc)
    return
  }

  const parsed = parseAppPath(normalizeAppPath(window.location.pathname))
  const authed = await resolveAuthSession()
  let isAdmin = isAdminUser(getAuthUser())
  if (authed && !isAdmin) {
    const admin = await fetchAdminMe()
    isAdmin = admin?.isAdmin === true
  }

  if (!parsed) {
    window.location.replace(
      authed
        ? isAdmin
          ? resolveAppPath('admin')
          : resolveAppPath('dashboard')
        : appPath(DEFAULT_LOCALE_TAG, 'landing'),
    )
    return
  }

  applyLocaleFromPath(window.location.pathname)

  // Only the landing page (and the policy pages above) belong in search results.
  setSeo(
    parsed.page === 'landing'
      ? { path: appPath(parsed.localeTag, 'landing'), index: true }
      : { index: false },
  )

  // Signed-in users skip the marketing page entirely.
  if (parsed.page === 'landing') {
    if (authed) {
      window.location.replace(isAdmin ? resolveAppPath('admin', parsed.localeTag) : dashboardPathForUser())
      return
    }
    mountLandingPage(root)
    return
  }

  if (parsed.page === 'login') {
    if (authed) {
      window.location.replace(isAdmin ? resolveAppPath('admin', parsed.localeTag) : dashboardPathForUser())
      return
    }
    mountLoginGate(root, () => {
      void resolveAuthedHomePath().then((path) => window.location.assign(path))
    })
    return
  }

  if (parsed.page === 'dashboard' || parsed.page === 'chart') {
    if (!authed) {
      window.location.replace(resolveAppPath('login', parsed.localeTag))
      return
    }
    if (isAdmin) {
      window.location.replace(resolveAppPath('admin', parsed.localeTag))
      return
    }
    // Refresh the cached plan tier from the server before any tier-gated UI renders.
    await syncAccountTierFromServer()
    await mountDashboardApp(root)
    return
  }

  if (parsed.page === 'admin') {
    if (!authed) {
      window.location.replace(resolveAppPath('login', parsed.localeTag))
      return
    }
    if (!isAdmin) {
      window.location.replace(resolveAppPath('dashboard', parsed.localeTag))
      return
    }
    mountAdminPage(root)
    return
  }

  window.location.replace(authed ? await resolveAuthedHomePath() : resolveAppPath('login'))
}

void bootstrap()
