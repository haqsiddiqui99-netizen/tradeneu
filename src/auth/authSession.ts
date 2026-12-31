import { fetchServerAuthUser, logoutServerSession, type ServerAuthUser } from './authApi'
import { assignSessionsToUser, clearAllSessions, getSessionOwnerEmail } from '../data/sessionStore'
import { writeDisplayName } from '../home/dashboardUserPrefs'

const SS_SESSION = 'suplexity-auth'
export const GUEST_AUTH_EMAIL = 'guest@tradeneu.local'

export type AuthUser = {
  id?: string
  email: string
  loggedInAt: number
  name?: string
  mobile?: string
  country?: string
  picture?: string
  provider?: 'local' | 'google' | 'guest'
  isAdmin?: boolean
}

function serverUserToAuthUser(user: ServerAuthUser): AuthUser {
  return {
    id: user.id,
    email: user.email,
    loggedInAt: user.loggedInAt ?? Date.now(),
    name: user.name || undefined,
    mobile: user.mobile || undefined,
    country: user.country || undefined,
    picture: user.picture || undefined,
    provider: user.provider === 'google' ? 'google' : 'local',
    isAdmin: user.isAdmin === true,
  }
}

function writeLocalSession(user: AuthUser): void {
  try {
    sessionStorage.setItem(SS_SESSION, JSON.stringify(user))
  } catch {
    sessionStorage.setItem(SS_SESSION, '1')
  }
}

function readLocalSession(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(SS_SESSION)
    if (!raw || raw === '1') return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const u = parsed as AuthUser
    if (typeof u.email !== 'string') return null
    return {
      id: u.id,
      email: u.email,
      loggedInAt: u.loggedInAt ?? Date.now(),
      name: u.name,
      mobile: u.mobile,
      country: u.country,
      picture: u.picture,
      provider: u.provider === 'guest' || u.provider === 'google' ? u.provider : 'local',
      isAdmin: u.isAdmin === true,
    }
  } catch {
    return null
  }
}

function applyUserProfile(user: ServerAuthUser): void {
  const name = user.name?.trim()
  if (name) writeDisplayName(name)
  else {
    const localPart = user.email.split('@')[0]?.trim()
    if (localPart && localPart.length >= 2) writeDisplayName(localPart)
  }
}

export function hasLocalLoginSession(): boolean {
  return readLocalSession() !== null
}

/** Sync check — mirrored session only. Prefer resolveAuthSession() on boot. */
export function hasLoginSession(): boolean {
  return hasLocalLoginSession()
}

export function isAdminUser(user: AuthUser | null | undefined): boolean {
  return user?.isAdmin === true
}

export function getAuthUser(): AuthUser | null {
  return readLocalSession()
}

export function clearLoginSession(): void {
  try {
    sessionStorage.removeItem(SS_SESSION)
  } catch {
    /* noop */
  }
}

/** What a person leaves in this browser, next to their sessions. Theme and language stay. */
const PERSONAL_KEYS = [
  'suplexity-sessions-owner-v1',
  'suplexity-sessions-owner-id-v1',
  'suplexity-custom-strategies-v1',
  'suplexity-default-strategy-id',
  'suplexity-battles-v1',
  'suplexity-billing-address-v1',
  'suplexity-billing-address-unsent-v1',
  'suplexity-account-tier',
  'suplexity-user-display-name',
  'suplexity-user-avatar',
]

/** Clears a deleted account out of this browser. */
export function forgetAccount(): void {
  clearAllSessions()
  clearLoginSession()
  try {
    PERSONAL_KEYS.forEach((key) => localStorage.removeItem(key))
  } catch {
    /* noop */
  }
}

export async function clearAllAuthSessions(): Promise<void> {
  clearLoginSession()
  await logoutServerSession()
}

export function mirrorServerUser(user: ServerAuthUser, opts?: { freshAccount?: boolean }): void {
  // A guest's name lives only in this browser, so the same guest keeps it.
  const sameGuest = user.email === GUEST_AUTH_EMAIL && getSessionOwnerEmail() === GUEST_AUTH_EMAIL
  assignSessionsToUser(user.email, { id: user.id, reset: opts?.freshAccount ?? false })
  writeLocalSession(serverUserToAuthUser(user))
  if (!sameGuest) applyUserProfile(user)
}

/** Resolve auth from HTTP-only session cookie; mirror into sessionStorage. */
export async function resolveAuthSession(): Promise<boolean> {
  const serverUser = await fetchServerAuthUser()
  if (serverUser) {
    mirrorServerUser(serverUser)
    return true
  }
  clearLoginSession()
  return false
}
