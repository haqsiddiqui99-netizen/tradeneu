export type InvoicePdfInput = {
  id?: string
  invoiceNumber?: string
  ts?: number
  email?: string
  planLabel?: string
  cycle?: string
  baseAmount?: number
  amount?: number
  taxAmount?: number
  total?: number
  methodLabel?: string
  methodDetail?: string
  authorizationId?: string
  status?: string
  billedName?: string
  billedCompany?: string
  billedAddress?: string
  billedMobile?: string
  billedEmail?: string
  billedTaxId?: string
  [key: string]: unknown
}

export function invoiceNumberFor(tx: { invoiceNumber?: string; ts?: number; id?: string }): string
export function renderInvoicePdf(invoice: InvoicePdfInput): Uint8Array
