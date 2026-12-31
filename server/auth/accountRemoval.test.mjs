/**
 * Unit tests for account deletion, email change and signing out other devices.
 * Run: node server/auth/accountRemoval.test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import express from 'express'

process.env.AUTH_SESSION_SECRET = 'unit-test-secret-not-real-0123456789'
process.env.ADMIN_EMAILS = 'admin@example.test'
process.env.GOOGLE_CLIENT_ID = 'cid'
process.env.GOOGLE_CLIENT_SECRET = 'unit-test'
const { bootstrapAdminUsers } = await import('./bootstrapAdmin.mjs')
const { mountGoogleAuthRoutes } = await import('./googleOAuth.mjs')
const { mountLocalAuthRoutes } = await import('./localAuth.mjs')
const { rejectRevokedDevices } = await import('./deviceRegistry.mjs')
const { setSessionCookie } = await import('./sessionCookie.mjs')
const { recordCheckout, readBillingForEmail, saveBillingAddresses, paidCoverage } = await import('../billing/billingStore.mjs')
const { savePendingOrder, listOrdersForEmail } = await import('../billing/razorpay.mjs')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'account-test-'))
const app = express()
app.use(express.json())
app.use(rejectRevokedDevices(dir))
mountLocalAuthRoutes(app, { dataDir: dir })
mountGoogleAuthRoutes(app, { dataDir: dir })
app.get('/as-old-local', (_req, res) => {
  setSessionCookie(res, { email: 'own@example.test', name: 'O', provider: 'local', loggedInAt: 1 }, { secure: false })
  res.json({ ok: true })
})
app.get('/as-stale-google', (_req, res) => {
  setSessionCookie(res, { email: 'own@example.test', name: 'O', provider: 'google', loggedInAt: Date.now() - 16 * 60_000 }, { secure: false })
  res.json({ ok: true })
})
app.get('/as-google', (_req, res) => {
  setSessionCookie(res, { email: 'g@example.test', name: 'G', provider: 'google', loggedInAt: 1, did: 'gd' }, { secure: false })
  res.json({ ok: true })
})
const server = app.listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const base = `http://127.0.0.1:${server.address().port}`

// Google's two answers, without the network.
const realFetch = globalThis.fetch
let googleEmail = ''
globalThis.fetch = (url, init) => {
  if (!String(url).startsWith('https://oauth2.googleapis.com/')) return realFetch(url, init)
  return Promise.resolve(
    Response.json(
      String(url).includes('tokeninfo')
        ? { aud: 'cid', iss: 'accounts.google.com', email: googleEmail, email_verified: 'true', name: 'Owner', sub: '1' }
        : { id_token: 'x' },
    ),
  )
}
/** The whole redirect round trip. Returns where Google sign-in ends. */
async function googleSignIn(c, email, lang = '') {
  googleEmail = email
  const go = await c('GET', `/api/auth/google${lang && `?lang=${lang}`}`)
  const state = new URL(go.location).searchParams.get('state')
  return (await c('GET', `/api/auth/google/callback?code=x&state=${state}`)).location
}

function client() {
  let cookie = ''
  return async (method, url, body) => {
    const res = await fetch(base + url, {
      method,
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const set = res.headers.getSetCookie?.() ?? []
    // Google's callback clears its state cookie and sets the session: keep only cookies with a value.
    if (set.length) cookie = set.map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ')
    if (res.status === 302) return { status: 302, location: res.headers.get('location') }
    return { status: res.status, ...(await res.json()) }
  }
}
const pass = 'Unit-test-1!'
const signUp = (c, email, mobile) => c('POST', '/api/auth/register', { name: 'Test Person', email, mobile, password: pass })
const pay = (email, id) =>
  recordCheckout(dir, email, { plan: 'intermediate', cycle: 'monthly', idempotencyKey: `rzp:${id}`, gateway: { provider: 'razorpay', orderId: 'o', paymentId: id, currency: 'INR', amountMinor: 1, fxRate: 90 } })

try {
  const a = client()
  const b = client()
  const c = client()
  assert.equal((await signUp(a, 'one@example.test', '9000000001')).ok, true)
  assert.equal((await b('POST', '/api/auth/login', { email: 'one@example.test', password: pass })).ok, true)
  assert.equal((await c('POST', '/api/auth/login', { email: 'one@example.test', password: pass })).ok, true)

  // Other devices go, this one stays.
  assert.equal((await a('DELETE', '/api/auth/devices')).signedOut, 2)
  assert.equal((await b('GET', '/api/auth/me')).status, 401)
  assert.equal((await a('GET', '/api/auth/me')).status, 200)
  assert.equal((await a('GET', '/api/auth/devices')).devices.length, 1)

  // A new email takes plan, invoices, orders and addresses along.
  pay('one@example.test', 'pay_1')
  savePendingOrder(dir, 'order_1', { email: 'one@example.test' })
  saveBillingAddresses(dir, 'one@example.test', [{ id: 'x', name: 'One' }])
  assert.equal((await a('POST', '/api/auth/change-email', { password: pass, newEmail: 'two@example.test' })).ok, true)
  const moved = readBillingForEmail(dir, 'two@example.test')
  assert.equal(moved.subscription.plan, 'intermediate')
  assert.equal(moved.transactions.length, 1)
  assert.equal(moved.addresses.length, 1)
  assert.equal(listOrdersForEmail(dir, 'two@example.test').length, 1)
  assert.equal(readBillingForEmail(dir, 'one@example.test').transactions.length, 0)
  assert.equal(pay('two@example.test', 'pay_1').replayed, true)

  // The account is also in the old single file.
  const userFile = fs.readdirSync(path.join(dir, 'users'))[0]
  fs.writeFileSync(path.join(dir, 'users.json'), `[${fs.readFileSync(path.join(dir, 'users', userFile), 'utf8')}]`)

  // Deleting needs the word and the right password.
  const del = (body) => a('POST', '/api/auth/delete-account', body)
  assert.equal((await del({ password: pass })).status, 400)
  assert.equal((await del({ confirm: 'DELETE' })).needsPassword, true)
  assert.equal((await del({ confirm: 'DELETE', password: 'wrong' })).status, 401)
  assert.equal((await a('GET', '/api/auth/me')).status, 200)
  assert.equal((await del({ confirm: 'DELETE', password: pass })).ok, true)
  assert.equal((await a('GET', '/api/auth/me')).status, 401)
  assert.equal((await a('POST', '/api/auth/login', { email: 'two@example.test', password: pass })).status, 401)
  assert.equal(paidCoverage(dir, 'two@example.test'), null)

  // The next owner of the address sees nothing, the books keep the payment.
  assert.equal((await signUp(a, 'two@example.test', '9000000001')).ok, true)
  const fresh = readBillingForEmail(dir, 'two@example.test')
  assert.deepEqual([fresh.subscription, fresh.transactions.length, fresh.addresses], [null, 0, null])
  const row = JSON.parse(fs.readFileSync(path.join(dir, 'billing', 'transactions.jsonl'), 'utf8').trim())
  assert.equal(row.formerEmail, 'two@example.test')
  assert.equal(row.gatewayPaymentId, 'pay_1')

  // Admins and guests cannot use it.
  const admin = client()
  await signUp(admin, 'admin@example.test', '9000000003')
  assert.equal((await admin('POST', '/api/auth/delete-account', { confirm: 'DELETE', password: pass })).status, 403)
  assert.equal((await client()('POST', '/api/auth/delete-account', { confirm: 'DELETE' })).status, 401)

  // Google: can rename and delete without a password; nobody can sign up on or move onto the address.
  fs.writeFileSync(path.join(dir, 'google-users.json'), JSON.stringify([{ email: 'g@example.test', name: 'G', createdAt: 5 }]))
  const g = client()
  await g('GET', '/as-google')
  assert.equal((await g('GET', '/api/auth/profile')).profile.createdAt, 5)
  assert.equal((await g('POST', '/api/auth/profile', { name: 'New Name' })).ok, true)
  assert.equal((await g('GET', '/api/auth/me')).user.name, 'New Name')
  assert.equal((await a('POST', '/api/auth/change-email', { password: pass, newEmail: 'G@example.test' })).status, 409)
  pay('g@example.test', 'pay_g')
  const thief = client()
  for (const email of ['g@example.test', ' G@Example.test ']) {
    assert.equal((await signUp(thief, email, '9000000004')).status, 409)
  }
  assert.equal((await thief('GET', '/api/auth/me')).status, 401)
  assert.equal((await thief('POST', '/api/auth/login', { email: 'g@example.test', password: pass })).ok, false)
  // An unreadable list must stop sign-ups, not open them.
  const googleFile = path.join(dir, 'google-users.json')
  const googleList = fs.readFileSync(googleFile, 'utf8')
  fs.writeFileSync(googleFile, '{broken')
  assert.equal((await signUp(thief, 'g@example.test', '9000000004')).status, 500)
  fs.writeFileSync(googleFile, googleList)
  assert.equal((await signUp(thief, 'free@example.test', '9000000004')).ok, true)
  assert.equal((await g('POST', '/api/auth/delete-account', { confirm: 'DELETE' })).ok, true)
  assert.equal(fs.readFileSync(path.join(dir, 'google-users.json'), 'utf8'), '[]')

  // A stranger signs up on someone's address first. Google then shows who owns it.
  const stranger = client()
  const phone = client()
  await signUp(stranger, 'own@example.test', '9000000005')
  await phone('POST', '/api/auth/login', { email: 'own@example.test', password: pass })
  const old = client()
  await old('GET', '/as-old-local')
  assert.equal((await old('GET', '/api/auth/me')).status, 200)
  const owner = client()
  const back = await googleSignIn(owner, 'own@example.test')
  assert.equal(back, '/en-US/testing/dashboard')
  // People come back in the language they left in; anything else in ?lang= is ignored.
  assert.equal(await googleSignIn(client(), 'lang@example.test', 'de'), '/de/testing/dashboard')
  assert.equal(await googleSignIn(client(), 'lang@example.test', '//evil.test'), '/en-US/testing/dashboard')
  assert.equal((await client()('GET', '/api/auth/google/callback?error=access_denied&state=x.ja')).location, '/ja/login?auth_error=access_denied')
  pay('own@example.test', 'pay_own')
  for (const c of [stranger, phone, old]) {
    assert.equal((await c('GET', '/api/auth/profile')).status, 401)
    assert.equal((await c('GET', '/api/auth/me')).status, 401)
  }
  const refused = await stranger('POST', '/api/auth/login', { email: 'own@example.test', password: pass })
  assert.equal(refused.status, 403)
  assert.match(refused.error, /Google/)
  assert.equal((await signUp(stranger, 'own@example.test', '9000000006')).status, 409)

  // The owner sets a password, but only soon after signing in; later Google sign-ins keep it.
  assert.equal((await owner('GET', '/api/auth/profile')).profile.password, 'off')
  const stale = client()
  await stale('GET', '/as-stale-google')
  const realList = JSON.parse(JSON.stringify(await owner('GET', '/api/auth/devices')))
  assert.equal(realList.devices.length, 1)
  assert.equal((await stale('POST', '/api/auth/change-password', { newPassword: 'Owner-pass-3!' })).status, 403)
  assert.equal((await owner('POST', '/api/auth/change-password', { newPassword: 'short' })).status, 400)
  assert.equal((await owner('POST', '/api/auth/change-password', { newPassword: 'Owner-pass-3!' })).ok, true)
  assert.equal((await owner('POST', '/api/auth/change-password', { newPassword: 'Other-pass-4!' })).status, 400)
  assert.equal((await owner('GET', '/api/auth/profile')).profile.password, 'set')
  const again = client()
  await googleSignIn(again, 'own@example.test')
  assert.equal((await owner('GET', '/api/auth/me')).status, 200)
  const byPass = client()
  assert.equal((await byPass('POST', '/api/auth/login', { email: 'own@example.test', password: 'Owner-pass-3!' })).ok, true)

  // Moving to a new address drops the proof, so the owner of that one is protected as well.
  assert.equal((await byPass('POST', '/api/auth/change-email', { password: 'Owner-pass-3!', newEmail: 'moved@example.test' })).ok, true)
  await googleSignIn(client(), 'moved@example.test')
  assert.equal((await byPass('GET', '/api/auth/me')).status, 401)
  assert.equal((await client()('POST', '/api/auth/login', { email: 'moved@example.test', password: 'Owner-pass-3!' })).status, 403)

  // With the password off, the owner can delete the account without one.
  const last = client()
  await googleSignIn(last, 'moved@example.test')
  assert.equal((await last('POST', '/api/auth/delete-account', { confirm: 'DELETE' })).ok, true)

  // The admin password from the server settings is trusted and stays.
  process.env.ADMIN_BOOTSTRAP_PASSWORD = pass
  await bootstrapAdminUsers(dir)
  await googleSignIn(client(), 'admin@example.test')
  assert.equal((await client()('POST', '/api/auth/login', { email: 'admin@example.test', password: pass })).ok, true)
  console.log('accountRemoval: all tests passed')
} finally {
  server.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
