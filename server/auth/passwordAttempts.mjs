import { createAttemptLimiter, limiterIp } from './attemptLimiter.mjs'

const WINDOW_MS = 15 * 60 * 1000

/** Someone retrying one account from one place. */
const perAccountAndIp = createAttemptLimiter({ windowMs: WINDOW_MS, max: 10 })
/** One account guessed from many addresses. Higher, so it is harder to lock the owner out. */
const perAccount = createAttemptLimiter({ windowMs: WINDOW_MS, max: 50 })
/** One address trying many accounts. Higher, because offices share an address. */
const perIp = createAttemptLimiter({ windowMs: WINDOW_MS, max: 100 })

function keysFor(req, account) {
  const ip = limiterIp(req)
  const who = String(account || '').trim().toLowerCase().slice(0, 254)
  return { pair: `${who}|${ip}`, who, ip }
}

/** Sends a 429 and returns true when this caller has failed too often. Call before checking a password. */
export function passwordAttemptsBlocked(req, res, account) {
  const { pair, who, ip } = keysFor(req, account)
  const wait = Math.max(
    perAccountAndIp.retryAfterSec(pair),
    perAccount.retryAfterSec(who),
    perIp.retryAfterSec(ip),
  )
  if (!wait) return false
  const minutes = Math.ceil(wait / 60)
  res.setHeader('Retry-After', String(wait))
  res.status(429).json({
    ok: false,
    error: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
  })
  return true
}

/** Counts a wrong password or unknown account (401); other errors are not guesses. */
export function recordPasswordResult(req, account, result) {
  const { pair, who, ip } = keysFor(req, account)
  if (result.ok) {
    perAccountAndIp.clear(pair)
    return
  }
  if (result.status !== 401) return
  perAccountAndIp.record(pair)
  perAccount.record(who)
  perIp.record(ip)
}
