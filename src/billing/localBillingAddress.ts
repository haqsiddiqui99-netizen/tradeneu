/** Billing information saved on this browser, shown under Billing → Billing information. */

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

function newAddressId(): string {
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

export function writeLocalBillingAddresses(email: string, addresses: LocalBillingAddress[]): void {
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

/** Address printed on invoices: the first saved billing address. */
export function invoiceBillingAddress(email: string): LocalBillingAddress | null {
  return readLocalBillingAddresses(email)[0] ?? null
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
  writeLocalBillingAddresses(email, [next, ...list])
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
  writeLocalBillingAddresses(email, [chosen, ...list])
  window.dispatchEvent(new CustomEvent('sx-billing-address-saved'))
}

/** Save the checkout address onto the invoice address, or create Billing information when none exists. */
export function saveCheckoutBillingAddress(email: string, input: CheckoutAddressInput): void {
  if (!email || !input.name.trim() || !input.line1.trim()) return
  const list = readLocalBillingAddresses(email)
  const current = list[0]
  const next: LocalBillingAddress = {
    id: current?.id || newAddressId(),
    name: input.name.trim(),
    company: current?.company ?? '',
    email: current?.email || email,
    mobile: current?.mobile ?? '',
    address: '',
    taxId: current?.taxId ?? '',
    line1: input.line1.trim(),
    line2: input.line2.trim(),
    city: input.city.trim(),
    region: input.region.trim(),
    postalCode: input.postalCode.trim(),
    country: input.country.trim(),
  }
  next.address = formatBillingAddress(next)
  if (list.length) list[0] = next
  else list.push(next)
  writeLocalBillingAddresses(email, list)
  window.dispatchEvent(new CustomEvent('sx-billing-address-saved'))
}
