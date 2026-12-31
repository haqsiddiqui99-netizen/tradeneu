import { detachBilling } from '../billing/billingStore.mjs'
import { moveOrders } from '../billing/razorpay.mjs'
import { deleteTelemetryForEmail } from '../telemetry/telemetryStore.mjs'
import { deleteGoogleUser } from './googleOAuth.mjs'
import { deleteUserRecord } from './userPersistence.mjs'
import { findUserByEmail, normalizeEmail, verifyPassword } from './userStore.mjs'

/**
 * Deletes an account: profile, devices, plan, billing addresses and activity. Payments stay for
 * the books, cut loose from the address. The profile goes last, so a failure can be tried again.
 *
 * An account with a password needs it, even from a Google sign-in on the same address.
 *
 * @returns {Promise<{ ok: true } | { ok: false, error: string, status: number, needsPassword?: boolean }>}
 */
export async function deleteAccount(dataDir, email, password) {
  const key = normalizeEmail(email)
  const user = await findUserByEmail(dataDir, key)
  if (user?.passwordHash) {
    if (!password) {
      return { ok: false, error: 'Enter your password to confirm.', status: 400, needsPassword: true }
    }
    if (!verifyPassword(String(password), user.passwordSalt, user.passwordHash)) {
      return { ok: false, error: 'Password is incorrect.', status: 401, needsPassword: true }
    }
  }
  const kept = detachBilling(dataDir, key)
  moveOrders(dataDir, key, kept)
  deleteTelemetryForEmail(dataDir, key)
  deleteGoogleUser(dataDir, key)
  await deleteUserRecord(dataDir, key)
  return { ok: true }
}
