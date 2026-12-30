/**
 * Billing information, shown under Billing → Billing information. The account on the server
 * holds it; this browser keeps a copy so checkout can show it at once.
 */
import { saveBillingAddresses, type MyBilling } from './billingApi'

export type LocalBillingAddress = {
  id: string
  name: string
  company: string
  email: string
  mobile: string
  /** Single line used on invoices. Built from the structured fields when those are set. */
  address: string
  taxId: string
  line1: string
  line2: string
  city: string
  region: string
  postalCode: string
  country: string
}

export type CheckoutAddressInput = {
  name: string
  line1: string
  line2: string
  city: string
  region: string
  postalCode: string
  country: string
}

const ADDRESS_KEY = 'suplexity-billing-address-v1'
/** Accounts whose copy here is newer than the server's, because sending it failed. */
const UNSENT_KEY = 'suplexity-billing-address-unsent-v1'

/** The server keeps at most this many. */
export const MAX_BILLING_ADDRESSES = 10

export function newAddressId(): string {
  return `addr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

export function formatBillingAddress(address: Pick<LocalBillingAddress, 'address' | 'line1' | 'line2' | 'city' | 'region' | 'postalCode' | 'country'>): string {
  const structured = [address.line1, address.line2, address.city, address.region, address.postalCode, address.country]
    .map((part) => part.trim())
    .filter(Boolean)
  if (structured.length) return structured.join(', ')
  return address.address.trim()
}

function normalizeAddress(raw: unknown, index: number): LocalBillingAddress | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Partial<LocalBillingAddress>
  const name = String(row.name ?? '').trim()
  if (!name) return null
  const next: LocalBillingAddress = {
    id: String(row.id || `addr_legacy_${index}`),
    name,
    company: String(row.company ?? '').trim(),
    email: String(row.email ?? '').trim(),
    mobile: String(row.mobile ?? '').trim(),
    address: String(row.address ?? '').trim(),
    taxId: String(row.taxId ?? '').trim(),
    line1: String(row.line1 ?? '').trim(),
    line2: String(row.line2 ?? '').trim(),
    city: String(row.city ?? '').trim(),
    region: String(row.region ?? '').trim(),
    postalCode: String(row.postalCode ?? '').trim(),
    country: String(row.country ?? '').trim(),
  }
  if (!next.line1 && next.address) next.line1 = next.address
  next.address = formatBillingAddress(next)
  return next
}

export function readLocalBillingAddresses(email: string): LocalBillingAddress[] {
  if (!email) return []
  try {
    const all = JSON.parse(localStorage.getItem(ADDRESS_KEY) ?? '{}') as Record<string, unknown>
    const raw = all[email.toLowerCase()]
    const list = Array.isArray(raw) ? raw : raw ? [raw] : []
    return list.map(normalizeAddress).filter((row): row is LocalBillingAddress => row !== null)
  } catch {
    return []
  }
}

function readUnsent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(UNSENT_KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.map(String) : []
  } catch {
    return []
  }
}

function markUnsent(email: string, unsent: boolean): void {
  const key = email.toLowerCase()
  const next = readUnsent().filter((row) => row !== key)
  if (unsent) next.push(key)
  try {
    localStorage.setItem(UNSENT_KEY, JSON.stringify(next))
  } catch {
    /* Storage is optional. */
  }
}

let sending: Promise<unknown> = Promise.resolve()

/** Keeps a copy here and saves to the account. Resolves false when the account was not reached. */
export function storeBillingAddresses(email: string, addresses: LocalBillingAddress[]): Promise<boolean> {
  writeLocalBillingAddresses(email, addresses)
  markUnsent(email, true)
  // One at a time, so an older list can never land after a newer one.
  const job = sending.then(async () => {
    const result = await saveBillingAddresses(addresses)
    if (result.ok) markUnsent(email, false)
    return result.ok
  })
  sending = job.catch(() => undefined)
  return job
}

/** Brings this browser and the account in line after billing was loaded. */
export function syncBillingAddresses(email: string, billing: MyBilling): void {
  if (!email) return
  const local = readLocalBillingAddresses(email)
  if (readUnsent().includes(email.toLowerCase()) || (!billing.addresses && local.length)) {
    void storeBillingAddresses(email, local)
    return
  }
  if (billing.addresses) writeLocalBillingAddresses(email, billing.addresses)
}

function writeLocalBillingAddresses(email: string, addresses: LocalBillingAddress[]): void {
  if (!email) return
  try {
    const all = JSON.parse(localStorage.getItem(ADDRESS_KEY) ?? '{}') as Record<string, unknown>
    const key = email.toLowerCase()
    if (addresses.length) all[key] = addresses
    else delete all[key]
    localStorage.setItem(ADDRESS_KEY, JSON.stringify(all))
  } catch {
    /* Storage is optional. */
  }
}

/** Add a checkout address and use it on invoices. Earlier addresses stay on file. */
export function addCheckoutBillingAddress(email: string, input: CheckoutAddressInput): LocalBillingAddress | null {
  if (!email || !input.name.trim() || !input.line1.trim()) return null
  const list = readLocalBillingAddresses(email)
  const next: LocalBillingAddress = {
    id: newAddressId(),
    name: input.name.trim(),
    company: '',
    email,
    mobile: '',
    address: '',
    taxId: '',
    line1: input.line1.trim(),
    line2: input.line2.trim(),
    city: input.city.trim(),
    region: input.region.trim(),
    postalCode: input.postalCode.trim(),
    country: input.country.trim(),
  }
  next.address = formatBillingAddress(next)
  void storeBillingAddresses(email, [next, ...list].slice(0, MAX_BILLING_ADDRESSES))
  window.dispatchEvent(new CustomEvent('sx-billing-address-saved'))
  return next
}

/** Make a saved address the one printed on invoices. */
export function useBillingAddress(email: string, id: string): void {
  if (!email || !id) return
  const list = readLocalBillingAddresses(email)
  const index = list.findIndex((row) => row.id === id)
  if (index <= 0) return
  const [chosen] = list.splice(index, 1)
  if (!chosen) return
  void storeBillingAddresses(email, [chosen, ...list])
  window.dispatchEvent(new CustomEvent('sx-billing-address-saved'))
}
