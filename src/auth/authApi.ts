export type ServerAuthUser = {
  id: string
  email: string
  name: string
  mobile: string
  country: string
  picture?: string
  provider: string
  loggedInAt: number
  isAdmin?: boolean
}

export type RegisterInput = {
  name: string
  email: string
  mobile: string
  country?: string
  password: string
}

export type AuthApiResult =
  | { ok: true; user: ServerAuthUser }
  | { ok: false; error: string; offline?: boolean; status?: number; code?: string }

export type AuthServerStatus = {
  online: boolean
  localAuth: boolean
  googleEnabled?: boolean
  storageReady?: boolean
  storageBackend?: string
  storageMessage?: string
  reason?: 'offline' | 'outdated_api' | 'storage'
}

async function readResponsePayload(res: Response): Promise<{ json: unknown | null; text: string }> {
  const text = await res.text()
  if (!text.trim()) return { json: null, text }
  try {
    return { json: JSON.parse(text) as unknown, text }
  } catch {
    return { json: null, text }
  }
}

function formatNonJsonError(res: Response, text: string): string {
  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 120)
  if (res.status === 502 || res.status === 503 || snippet.includes('ECONNREFUSED')) {
    return 'Account server is offline. Stop any old process on the historic API port (default 3100), then run: npm run dev'
  }
  if (res.status === 404 || snippet.includes('Cannot POST') || snippet.includes('<!DOCTYPE')) {
    return 'Account API not found. Restart with npm run dev so /api/auth/register is available.'
  }
  if (snippet) return `Server error (${res.status}): ${snippet}`
  return `Server error (${res.status}). Restart npm run dev and try again.`
}

async function parseAuthResponse(res: Response): Promise<AuthApiResult> {
  const { json, text } = await readResponsePayload(res)
  if (!json || typeof json !== 'object') {
    return { ok: false, error: formatNonJsonError(res, text), offline: res.status >= 502 }
  }
  const body = json as { ok?: boolean; user?: ServerAuthUser; error?: string; code?: string }
  if (!res.ok || !body.ok || !body.user?.email) {
    return {
      ok: false,
      error: body.error || `Request failed (${res.status}).`,
      offline: res.status >= 502,
      status: res.status,
      code: body.code,
    }
  }
  return { ok: true, user: { ...body.user, isAdmin: body.user.isAdmin === true } }
}

export async function fetchServerAuthUser(): Promise<ServerAuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' })
    if (!res.ok) return null
    const { json } = await readResponsePayload(res)
    if (!json || typeof json !== 'object') return null
    const body = json as { ok?: boolean; user?: ServerAuthUser }
    if (!body.ok || !body.user?.email) return null
    return {
      ...body.user,
      isAdmin: body.user.isAdmin === true,
    }
  } catch {
    return null
  }
}

export async function registerUser(input: RegisterInput): Promise<AuthApiResult> {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    })
    return parseAuthResponse(res)
  } catch {
    return {
      ok: false,
      error: 'Cannot reach the account server. Run npm run dev and try again.',
      offline: true,
    }
  }
}

export async function loginUser(email: string, password: string): Promise<AuthApiResult> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    return parseAuthResponse(res)
  } catch {
    return {
      ok: false,
      error: 'Cannot reach the account server. Run npm run dev and try again.',
      offline: true,
    }
  }
}

export async function logoutServerSession(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
  } catch {
    /* offline */
  }
}

export type ChangePasswordResult = { ok: true } | { ok: false; error: string; offline?: boolean }

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    })
    const { json, text } = await readResponsePayload(res)
    if (!json || typeof json !== 'object') {
      return { ok: false, error: formatNonJsonError(res, text), offline: res.status >= 502 }
    }
    const body = json as { ok?: boolean; error?: string }
    if (!res.ok || !body.ok) {
      return {
        ok: false,
        error: body.error || `Request failed (${res.status}).`,
        offline: res.status >= 502,
      }
    }
    return { ok: true }
  } catch {
    return {
      ok: false,
      error: 'Cannot reach the account server. Run npm run dev and try again.',
      offline: true,
    }
  }
}

export type AuthProfile = {
  name: string
  username: string
  email: string
  /** 0 when the server does not know. */
  createdAt?: number
  /** Google users only: 'off' means an older password was switched off, 'none' that there never was one. */
  password?: 'none' | 'off' | 'set'
}

export type AuthProfileResult =
  | { ok: true; profile: AuthProfile }
  | { ok: false; error: string; offline?: boolean }

function parseProfileResponse(res: Response, json: unknown, text: string): AuthProfileResult {
  if (!json || typeof json !== 'object') {
    return { ok: false, error: formatNonJsonError(res, text), offline: res.status >= 502 }
  }
  const body = json as { ok?: boolean; profile?: AuthProfile; error?: string }
  if (!res.ok || !body.ok || !body.profile) {
    return {
      ok: false,
      error: body.error || `Request failed (${res.status}).`,
      offline: res.status >= 502,
    }
  }
  return { ok: true, profile: body.profile }
}

export async function fetchAuthProfile(): Promise<AuthProfileResult> {
  try {
    const res = await fetch('/api/auth/profile', { credentials: 'include', cache: 'no-store' })
    const { json, text } = await readResponsePayload(res)
    return parseProfileResponse(res, json, text)
  } catch {
    return {
      ok: false,
      error: 'Cannot reach the account server. Run npm run dev and try again.',
      offline: true,
    }
  }
}

export async function updateAuthProfile(input: {
  name: string
  username: string
}): Promise<AuthProfileResult> {
  try {
    const res = await fetch('/api/auth/profile', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    })
    const { json, text } = await readResponsePayload(res)
    return parseProfileResponse(res, json, text)
  } catch {
    return {
      ok: false,
      error: 'Cannot reach the account server. Run npm run dev and try again.',
      offline: true,
    }
  }
}

export type ChangeEmailResult = { ok: true; email: string } | { ok: false; error: string }

export async function changeAuthEmail(
  password: string,
  newEmail: string,
): Promise<ChangeEmailResult> {
  try {
    const res = await fetch('/api/auth/change-email', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ password, newEmail }),
    })
    const { json, text } = await readResponsePayload(res)
    if (!json || typeof json !== 'object') {
      return { ok: false, error: formatNonJsonError(res, text) }
    }
    const body = json as { ok?: boolean; error?: string; email?: string }
    if (!res.ok || !body.ok || !body.email) {
      return { ok: false, error: body.error || `Request failed (${res.status}).` }
    }
    return { ok: true, email: body.email }
  } catch {
    return { ok: false, error: 'Cannot reach the account server. Try again.' }
  }
}

export type AuthDevice = {
  id: string
  browser: string
  os: string
  kind: 'desktop' | 'tablet' | 'phone'
  ip: string
  firstSeenAt: number
  lastSeenAt: number
  /** True for the browser making the request. */
  current: boolean
}

export type FetchDevicesResult =
  | { ok: true; devices: AuthDevice[] }
  | { ok: false; error: string; offline?: boolean }

export async function fetchAuthDevices(): Promise<FetchDevicesResult> {
  try {
    const res = await fetch('/api/auth/devices', { credentials: 'include', cache: 'no-store' })
    const { json, text } = await readResponsePayload(res)
    if (!json || typeof json !== 'object') {
      return { ok: false, error: formatNonJsonError(res, text), offline: res.status >= 502 }
    }
    const body = json as { ok?: boolean; devices?: AuthDevice[]; error?: string }
    if (!res.ok || !body.ok || !Array.isArray(body.devices)) {
      return {
        ok: false,
        error: body.error || `Request failed (${res.status}).`,
        offline: res.status >= 502,
      }
    }
    return { ok: true, devices: body.devices }
  } catch {
    return {
      ok: false,
      error: 'Cannot reach the account server. Run npm run dev and try again.',
      offline: true,
    }
  }
}

export type RevokeDeviceResult =
  | { ok: true; signedOutSelf: boolean }
  | { ok: false; error: string }

export async function revokeAuthDevice(id: string): Promise<RevokeDeviceResult> {
  try {
    const res = await fetch(`/api/auth/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    const { json, text } = await readResponsePayload(res)
    if (!json || typeof json !== 'object') {
      return { ok: false, error: formatNonJsonError(res, text) }
    }
    const body = json as { ok?: boolean; error?: string; signedOutSelf?: boolean }
    if (!res.ok || !body.ok) {
      return { ok: false, error: body.error || `Request failed (${res.status}).` }
    }
    return { ok: true, signedOutSelf: body.signedOutSelf === true }
  } catch {
    return { ok: false, error: 'Cannot reach the account server. Try again.' }
  }
}

type SimpleResult = { ok: true } | { ok: false; error: string }

async function sendSimple(url: string, method: 'POST' | 'DELETE', body?: unknown): Promise<SimpleResult> {
  try {
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const { json, text } = await readResponsePayload(res)
    if (!json || typeof json !== 'object') return { ok: false, error: formatNonJsonError(res, text) }
    const reply = json as { ok?: boolean; error?: string }
    if (res.ok && reply.ok) return { ok: true }
    return { ok: false, error: reply.error || `Request failed (${res.status}).` }
  } catch {
    return { ok: false, error: 'Cannot reach the account server. Try again.' }
  }
}

/** Signs out every device except this one. */
export function signOutOtherDevices(): Promise<SimpleResult> {
  return sendSimple('/api/auth/devices', 'DELETE')
}

/** Deletes the account for good. Accounts with a password need it. */
export function deleteAccount(password: string): Promise<SimpleResult> {
  return sendSimple('/api/auth/delete-account', 'POST', { confirm: 'DELETE', password })
}

export async function fetchAuthServerStatus(): Promise<AuthServerStatus> {
  try {
    const res = await fetch('/api/auth/config', { credentials: 'include', cache: 'no-store' })
    const { json } = await readResponsePayload(res)
    if (!res.ok || !json || typeof json !== 'object') {
      return { online: false, localAuth: false, reason: 'offline' }
    }
    const body = json as {
      ok?: boolean
      authMode?: string
      googleEnabled?: boolean
      storageReady?: boolean
      storageBackend?: string
      storageMessage?: string
    }
    if (body.authMode === 'local') {
      if (body.storageReady === false) {
        return {
          online: true,
          localAuth: true,
          googleEnabled: body.googleEnabled === true,
          storageReady: false,
          storageBackend: body.storageBackend,
          storageMessage: body.storageMessage,
          reason: 'storage',
        }
      }
      return {
        online: true,
        localAuth: true,
        googleEnabled: body.googleEnabled === true,
        storageReady: body.storageReady ?? true,
        storageBackend: body.storageBackend,
      }
    }
    // Old API build (Google-only config) — register route missing
    if ('googleEnabled' in body && body.authMode !== 'local') {
      return { online: true, localAuth: false, reason: 'outdated_api' }
    }
    if (!body.ok) return { online: false, localAuth: false, reason: 'offline' }
    return { online: true, localAuth: true }
  } catch {
    return { online: false, localAuth: false, reason: 'offline' }
  }
}

/** @deprecated use fetchAuthServerStatus */
export async function fetchAuthServerOnline(): Promise<boolean> {
  const s = await fetchAuthServerStatus()
  return s.online && s.localAuth
}
