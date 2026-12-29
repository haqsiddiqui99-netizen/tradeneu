import crypto from 'crypto'

const MIN_LENGTH = 16
const DEV_SECRET = 'suplexity-dev-session-secret-change-me'
/** Values printed in this repo: long enough to pass, but anyone can read them. */
const PUBLIC_SECRETS = new Set([DEV_SECRET, 'change-me-to-a-long-random-string'])

let ephemeralSecret = null

function isProduction() {
  return (
    process.env.NODE_ENV === 'production' ||
    process.env.SERVE_SPA === '1' ||
    Boolean(process.env.RAILWAY_ENVIRONMENT)
  )
}

/**
 * Key that signs session and guest cookies.
 *
 * Without a private AUTH_SESSION_SECRET, production signs with a random key made
 * at startup: the site stays up, but everyone is signed out on each restart. It
 * must never fall back to a value that is readable in the source.
 */
export function sessionSecret() {
  const s = process.env.AUTH_SESSION_SECRET?.trim() || ''
  const longEnough = s.length >= MIN_LENGTH
  if (!isProduction()) return longEnough ? s : DEV_SECRET
  if (longEnough && !PUBLIC_SECRETS.has(s)) return s
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('base64url')
    console.error(
      '[auth] AUTH_SESSION_SECRET is missing, too short, or still the example value. ' +
        'Using a temporary random key: everyone is signed out on each restart until it is set.',
    )
  }
  return ephemeralSecret
}
