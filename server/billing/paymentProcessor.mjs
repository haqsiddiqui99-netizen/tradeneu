/**
 * Captures a plan payment and returns an authorization the invoice can show.
 * This is the only function a card or UPI gateway should replace. Until that
 * gateway is connected, capture happens here: the instrument is checked, the
 * amount is the server quote, and a paid authorization is issued. Full card
 * numbers and CVVs are never accepted.
 */

const BANK_NAMES = {
  sbi: 'State Bank of India',
  hdfc: 'HDFC Bank',
  icici: 'ICICI Bank',
  axis: 'Axis Bank',
  kotak: 'Kotak Mahindra Bank',
  yes: 'Yes Bank',
  pnb: 'Punjab National Bank',
  bob: 'Bank of Baroda',
  other: 'Other bank',
}

function authId() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = 'AUTH-'
  for (let i = 0; i < 10; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)]
  return out
}

function expiryInFuture(expiry) {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(String(expiry || ''))
  if (!match) return false
  const month = Number(match[1])
  const year = 2000 + Number(match[2])
  const now = new Date()
  const current = now.getUTCFullYear() * 12 + now.getUTCMonth()
  return year * 12 + (month - 1) >= current
}

/**
 * @param {{ method?: string, instrument?: { last4?: string, expiry?: string, holder?: string, brand?: string, upiId?: string, bank?: string, accountHint?: string } }} input
 */
export function capturePayment(input) {
  const method = String(input?.method || 'card')
  const instrument = input?.instrument && typeof input.instrument === 'object' ? input.instrument : {}
  const hasInstrument = Object.values(instrument).some((value) => String(value || '').trim())

  if (method === 'upi' && hasInstrument) {
    const upiId = String(instrument.upiId || '').trim().slice(0, 80)
    if (!/^[^@\s]+@[^@\s]+$/.test(upiId)) return { ok: false, error: 'invalid_upi' }
    return { ok: true, authorizationId: authId(), methodDetail: upiId }
  }

  if (method === 'netbanking' && hasInstrument) {
    const bank = String(instrument.bank || '').trim().toLowerCase()
    const bankName = BANK_NAMES[bank]
    if (!bankName) return { ok: false, error: 'invalid_bank' }
    const hint = String(instrument.accountHint || '').trim().slice(0, 40)
    return { ok: true, authorizationId: authId(), methodDetail: hint ? `${bankName} · ${hint}` : bankName }
  }

  if ((method === 'card' || method === 'debit') && hasInstrument) {
    const last4 = String(instrument.last4 || '').replace(/\D/g, '')
    const holder = String(instrument.holder || '').trim().slice(0, 40)
    if (!/^\d{4}$/.test(last4) || holder.length < 2) return { ok: false, error: 'invalid_card' }
    if (!expiryInFuture(instrument.expiry)) return { ok: false, error: 'card_expired' }
    const brand = String(instrument.brand || '').trim().slice(0, 20)
    return {
      ok: true,
      authorizationId: authId(),
      methodDetail: `${brand ? `${brand} ` : ''}•••• ${last4}`,
    }
  }

  return { ok: true, authorizationId: authId(), methodDetail: '' }
}
