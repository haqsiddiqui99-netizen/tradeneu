/**
 * Google OAuth 2.0 redirect flow.
 *
 * Required env (set in .env.local or Railway Variables):
 *   GOOGLE_CLIENT_ID
 *   GOOGLE_CLIENT_SECRET
 *   AUTH_SESSION_SECRET   — min 16 chars, random string
 *   AUTH_BASE_URL         — e.g. http://localhost:5199 (dev via Vite) or https://tradeneu.com
 *
 * Google Cloud Console → OAuth client → Authorized redirect URI:
 *   {AUTH_BASE_URL}/api/auth/google/callback
 */

import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import {
  clearOAuthStateCookie,
  clearSessionCookie,
  readOAuthState,
  readSessionFromRequest,
  setOAuthStateCookie,
  setSessionCookie,
} from './sessionCookie.mjs'
import { recordAuthLogin } from '../telemetry/telemetryRoutes.mjs'
import { isAdminEmail } from './adminAccess.mjs'
import { clientIp, newDeviceId, recordDeviceLogin } from './deviceRegistry.mjs'
import { claimAccountForGoogle } from './userStore.mjs'

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo'

function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim())
}

function requestBaseUrl(req) {
  const fromEnv = process.env.AUTH_BASE_URL?.trim()
  if (fromEnv) return fromEnv.replace(/\/$/, '')
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http'
  const host = req.get('x-forwarded-host') || req.get('host') || 'localhost'
  return `${proto}://${host}`
}

function isSecureRequest(req) {
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http'
  return proto === 'https'
}

/** URL language tags (src/appLocale.ts). The state carries one, so people come back in their language. */
const LOCALE_TAGS = ['en-US', 'es', 'de', 'fr', 'tr', 'uk', 'pt', 'ru', 'ja', 'ko']

function localeTag(value) {
  return LOCALE_TAGS.includes(value) ? value : 'en-US'
}

function loginPath(tag) {
  return `/${tag}/login`
}

function homePath(email, tag) {
  if (email && isAdminEmail(email)) return `/${tag}/admin`
  return `/${tag}/testing/dashboard`
}

function redirectUri(req) {
  return `${requestBaseUrl(req)}/api/auth/google/callback`
}

const googleUsersPath = (dataDir) => path.join(dataDir, 'google-users.json')

function readGoogleUsers(dataDir) {
  const file = googleUsersPath(dataDir)
  if (!fs.existsSync(file)) return []
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  return Array.isArray(parsed) ? parsed : []
}

/** @returns {{ email: string, name: string, customName?: string, createdAt?: number } | null} */
export function findGoogleUser(dataDir, email) {
  try {
    return readGoogleUsers(dataDir).find((r) => r && r.email === email) ?? null
  } catch {
    return null
  }
}

/**
 * Whether the address belongs to someone who signs in with Google. Plans and invoices are stored by
 * address, so nobody else may take it. Throws when the list cannot be read, rather than say no.
 */
export function isGoogleAddress(dataDir, email) {
  const key = String(email ?? '').trim().toLowerCase()
  return Boolean(key) && readGoogleUsers(dataDir).some((r) => r?.email === key)
}

/** Keeps a name chosen in this app, so the next Google sign-in does not replace it. */
export function renameGoogleUser(dataDir, email, name) {
  const rows = readGoogleUsers(dataDir)
  const row = rows.find((r) => r && r.email === email)
  if (!row) return false
  row.customName = name
  fs.writeFileSync(googleUsersPath(dataDir), JSON.stringify(rows, null, 2))
  return true
}

export function deleteGoogleUser(dataDir, email) {
  const rows = readGoogleUsers(dataDir)
  const next = rows.filter((r) => r?.email !== email)
  if (next.length !== rows.length) fs.writeFileSync(googleUsersPath(dataDir), JSON.stringify(next, null, 2))
}

function appendUsersFile(dataDir, user) {
  try {
    const file = googleUsersPath(dataDir)
    const rows = readGoogleUsers(dataDir)
    const idx = rows.findIndex((r) => r && r.email === user.email)
    const row = {
      email: user.email,
      name: user.name ?? '',
      picture: user.picture ?? '',
      sub: user.sub ?? '',
      provider: 'google',
      lastLoginAt: Date.now(),
      createdAt: idx >= 0 ? rows[idx].createdAt ?? Date.now() : Date.now(),
      ...(rows[idx]?.customName ? { customName: rows[idx].customName } : {}),
    }
    if (idx >= 0) rows[idx] = row
    else rows.push(row)
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(file, JSON.stringify(rows, null, 2))
  } catch (e) {
    console.warn('[auth] could not persist google user:', e?.message || e)
  }
}

async function exchangeCodeForTokens(code, redirect) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) throw new Error('google_not_configured')

  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirect,
    grant_type: 'authorization_code',
  })

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
  const json = await res.json()
  if (!res.ok) {
    throw new Error(json?.error_description || json?.error || 'token_exchange_failed')
  }
  return json
}

async function verifyIdToken(idToken) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
  const res = await fetch(`${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(idToken)}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json?.error_description || 'invalid_id_token')
  if (json.aud !== clientId) throw new Error('invalid_audience')
  const iss = String(json.iss || '')
  if (iss !== 'accounts.google.com' && iss !== 'https://accounts.google.com') {
    throw new Error('invalid_issuer')
  }
  return {
    email: String(json.email || '').toLowerCase(),
    name: String(json.name || ''),
    picture: String(json.picture || ''),
    sub: String(json.sub || ''),
    emailVerified: json.email_verified === 'true' || json.email_verified === true,
  }
}

function publicUser(session) {
  return {
    email: session.email,
    name: session.name || '',
    picture: session.picture || '',
    provider: session.provider || 'google',
    loggedInAt: session.loggedInAt ?? Date.now(),
  }
}

export function mountGoogleAuthRoutes(app, { dataDir }) {
  app.set('trust proxy', 1)

  app.get('/api/auth/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json({
      ok: true,
      googleEnabled: googleConfigured(),
    })
  })

  app.get('/api/auth/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const session = readSessionFromRequest(req)
    if (!session) {
      res.status(401).json({ ok: false, error: 'not_authenticated' })
      return
    }
    res.json({ ok: true, user: publicUser(session) })
  })

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res)
    res.json({ ok: true })
  })

  app.get('/api/auth/google', (req, res) => {
    const tag = localeTag(req.query.lang)
    if (!googleConfigured()) {
      res.redirect(`${loginPath(tag)}?auth_error=google_not_configured`)
      return
    }
    const state = `${crypto.randomBytes(24).toString('base64url')}.${tag}`
    const secure = isSecureRequest(req)
    setOAuthStateCookie(res, state, { secure })

    const params = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID.trim(),
      redirect_uri: redirectUri(req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'online',
      prompt: 'select_account',
    })
    res.redirect(`${GOOGLE_AUTH_URL}?${params}`)
  })

  app.get('/api/auth/google/callback', async (req, res) => {
    const secure = isSecureRequest(req)
    const tag = localeTag(String(req.query.state ?? '').split('.')[1])
    const fail = (code) => {
      clearOAuthStateCookie(res)
      res.redirect(`${loginPath(tag)}?auth_error=${encodeURIComponent(code)}`)
    }

    if (!googleConfigured()) {
      fail('google_not_configured')
      return
    }

    const err = typeof req.query.error === 'string' ? req.query.error : null
    if (err) {
      fail(err === 'access_denied' ? 'access_denied' : err)
      return
    }

    const code = typeof req.query.code === 'string' ? req.query.code : ''
    const state = typeof req.query.state === 'string' ? req.query.state : ''
    const savedState = readOAuthState(req)
    clearOAuthStateCookie(res)

    if (!code || !state || !savedState || state !== savedState) {
      fail('invalid_state')
      return
    }

    try {
      const tokens = await exchangeCodeForTokens(code, redirectUri(req))
      if (!tokens.id_token) {
        fail('missing_id_token')
        return
      }
      const profile = await verifyIdToken(tokens.id_token)
      if (!profile.email) {
        fail('missing_email')
        return
      }
      if (!profile.emailVerified) {
        fail('email_not_verified')
        return
      }

      const user = {
        email: profile.email,
        name: findGoogleUser(dataDir, profile.email)?.customName || profile.name,
        picture: profile.picture,
        sub: profile.sub,
        provider: 'google',
        loggedInAt: Date.now(),
      }
      // First, and a failure stops the sign-in: a stranger's password must not outlive it.
      await claimAccountForGoogle(dataDir, user.email)
      appendUsersFile(dataDir, user)
      recordAuthLogin(dataDir, user, 'google')
      user.did = newDeviceId()
      await recordDeviceLogin(dataDir, user.email, {
        deviceId: user.did,
        userAgent: req.headers['user-agent'],
        ip: clientIp(req),
      })
      setSessionCookie(res, user, { secure })
      res.redirect(homePath(user.email, tag))
    } catch (e) {
      console.error('[auth] google callback error:', e?.message || e)
      fail('oauth_failed')
    }
  })
}

export { googleConfigured }
