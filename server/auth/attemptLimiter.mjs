/**
 * In-memory sliding-window counter. Counts reset on restart and are not shared
 * between processes, which is fine while the API runs as a single process.
 */

const MAX_KEYS = 5000

/** @param {{ windowMs: number, max: number }} opts */
export function createAttemptLimiter({ windowMs, max }) {
  /** @type {Map<string, number[]>} */
  const hits = new Map()

  function recent(key, now) {
    const kept = (hits.get(key) || []).filter((t) => now - t < windowMs)
    if (kept.length) hits.set(key, kept)
    else hits.delete(key)
    return kept
  }

  return {
    /** Seconds until another attempt is allowed; 0 when allowed now. */
    retryAfterSec(key) {
      const now = Date.now()
      const kept = recent(key, now)
      if (kept.length < max) return 0
      return Math.max(1, Math.ceil((kept[kept.length - max] + windowMs - now) / 1000))
    },
    record(key) {
      const now = Date.now()
      hits.set(key, [...recent(key, now), now])
      if (hits.size > MAX_KEYS) {
        for (const k of [...hits.keys()]) recent(k, now)
      }
    },
    clear(key) {
      hits.delete(key)
    },
  }
}

/**
 * Address used for limits. `req.ip` is the hop our trusted proxy reported; the
 * first X-Forwarded-For entry is written by the caller and could be changed on
 * every request to dodge a limit.
 */
export function limiterIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown')
}
