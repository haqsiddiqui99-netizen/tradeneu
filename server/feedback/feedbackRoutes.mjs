import { requireAdminSession } from '../auth/adminAccess.mjs'
import { readSessionFromRequest } from '../auth/sessionCookie.mjs'
import { readGuestFromRequest } from '../guest/guestCookie.mjs'
import { requestClientCountry, requestClientIp, requestUserAgent } from '../guest/requestMeta.mjs'
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_MESSAGE,
  FEEDBACK_MIN_MESSAGE,
  appendFeedback,
  feedbackCounts,
  listFeedback,
  setFeedbackStatus,
} from './feedbackStore.mjs'

const RATE_WINDOW_MS = 60 * 60 * 1000
const RATE_MAX = 5

/** @type {Map<string, number[]>} */
const rateHits = new Map()

function rateLimited(key) {
  const now = Date.now()
  const hits = (rateHits.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS)
  if (hits.length >= RATE_MAX) {
    rateHits.set(key, hits)
    return true
  }
  hits.push(now)
  rateHits.set(key, hits)
  if (rateHits.size > 5000) {
    for (const [k, v] of rateHits) {
      if (!v.some((t) => now - t < RATE_WINDOW_MS)) rateHits.delete(k)
    }
  }
  return false
}

function cleanText(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, max)
}

function looksLikeEmail(s) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 200
}

function notifyOwner(entry) {
  const url = process.env.FEEDBACK_NOTIFY_WEBHOOK_URL?.trim()
  if (!url || !/^https:\/\//i.test(url)) return
  const stars = entry.rating ? ` · ${'★'.repeat(entry.rating)}${'☆'.repeat(5 - entry.rating)}` : ''
  const who = entry.email || (entry.kind === 'guest' ? 'guest' : 'anonymous')
  const text = `New Tradeneu feedback [${entry.category}${stars}] from ${who}:\n${entry.message.slice(0, 900)}`
  // Works for Slack-style (`text`) and Discord-style (`content`) incoming webhooks.
  void fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, content: text }),
    signal: AbortSignal.timeout(8000),
  }).catch((e) => console.warn('[feedback] notify failed:', e?.message || e))
}

export function mountFeedbackRoutes(app, { dataDir }) {
  // Submit — signed-in user, guest, or anonymous visitor (rate limited).
  app.post('/api/feedback', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const body = req.body && typeof req.body === 'object' ? req.body : {}

    // Honeypot: real users never fill this hidden field.
    if (cleanText(body.website, 100)) {
      res.json({ ok: true })
      return
    }

    const message = cleanText(body.message, FEEDBACK_MAX_MESSAGE)
    if (message.length < FEEDBACK_MIN_MESSAGE) {
      res.status(400).json({ ok: false, error: 'message_too_short' })
      return
    }

    const session = readSessionFromRequest(req)
    const guest = session?.email ? null : readGuestFromRequest(req)
    const ip = requestClientIp(req)
    const rateKeys = session?.email
      ? [`u:${session.email.toLowerCase()}`]
      : [...new Set([guest?.guestId ? `g:${guest.guestId}` : '', `ip:${ip || 'unknown'}`].filter(Boolean))]
    if (rateKeys.some((k) => rateLimited(k))) {
      res.status(429).json({ ok: false, error: 'rate_limited' })
      return
    }

    let email = ''
    let name = ''
    let kind = 'anonymous'
    if (session?.email) {
      email = String(session.email).toLowerCase()
      name = cleanText(session.name, 120)
      kind = 'user'
    } else {
      const contact = cleanText(body.email, 200).toLowerCase()
      if (contact && looksLikeEmail(contact)) email = contact
      name = cleanText(body.name, 120)
      if (guest?.guestId) kind = 'guest'
    }

    const category = FEEDBACK_CATEGORIES.has(body.category) ? body.category : 'other'
    const ratingNum = Number(body.rating)
    const rating = Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? ratingNum : null

    const result = appendFeedback(dataDir, {
      category,
      rating,
      message,
      email,
      name,
      kind,
      page: cleanText(body.page, 200),
      userAgent: requestUserAgent(req),
      country: requestClientCountry(req),
      ip,
    })
    if (!result.ok) {
      res.status(500).json({ ok: false, error: result.error || 'persist_failed' })
      return
    }
    notifyOwner(result.entry)
    res.json({ ok: true })
  })

  app.get('/api/admin/feedback', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const auth = requireAdminSession(req)
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error })
      return
    }
    const status = typeof req.query.status === 'string' ? req.query.status : ''
    res.json({
      ok: true,
      counts: feedbackCounts(dataDir),
      feedback: listFeedback(dataDir, { status }).slice(0, 500),
    })
  })

  app.patch('/api/admin/feedback/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const auth = requireAdminSession(req)
    if (!auth.ok) {
      res.status(auth.status).json({ ok: false, error: auth.error })
      return
    }
    const result = setFeedbackStatus(dataDir, String(req.params.id || ''), String(req.body?.status || ''))
    if (!result.ok) {
      const code = result.error === 'not_found' ? 404 : result.error === 'invalid_status' ? 400 : 500
      res.status(code).json({ ok: false, error: result.error })
      return
    }
    res.json({ ok: true, entry: result.entry })
  })
}
