/** One-page tax invoice. ASCII only so the built-in Helvetica font can draw it. */

function pdfEscape(value) {
  return String(value ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function money(value) {
  const n = Number(value) || 0
  return `$${n.toFixed(2)}`
}

function invoiceDate(ts) {
  const d = new Date(Number(ts) || Date.now())
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${months[d.getMonth()]} ${String(d.getDate()).padStart(2, '0')}, ${d.getFullYear()}`
}

export function invoiceNumberFor(tx) {
  if (tx?.invoiceNumber) return String(tx.invoiceNumber)
  const d = new Date(Number(tx?.ts) || Date.now())
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const tail = String(tx?.id || 'invoice').replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase()
  return `TN-${y}${m}${day}-${tail || 'INVOICE'}`
}

function wrapText(value, width = 78) {
  const out = []
  for (const part of String(value || '').replace(/\r/g, '').split('\n')) {
    const words = part.split(/\s+/).filter(Boolean)
    let line = ''
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (next.length > width && line) {
        out.push(line)
        line = word
      } else {
        line = next
      }
    }
    if (line) out.push(line)
  }
  return out
}

function cycleLabel(cycle) {
  const value = String(cycle || 'monthly')
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function n(value) {
  return Math.round(value * 100) / 100
}

/** Outline T from the in-app mark. x,y is the bottom-left of the 32 viewBox. */
function logoCommands(x, y, size) {
  const s = size / 32
  const px = (svgX) => n(x + svgX * s)
  const py = (svgY) => n(y + size - svgY * s)
  const r = 7 * s
  const k = r * 0.5522847498
  const left = px(3.2)
  const right = px(28.8)
  const bottom = py(28.8)
  const top = py(3.2)
  return [
    'q',
    '0.07 0.09 0.12 RG',
    `${n(1.4 * s)} w`,
    '1 J',
    '1 j',
    `${n(left + r)} ${n(bottom)} m`,
    `${n(right - r)} ${n(bottom)} l`,
    `${n(right - r + k)} ${n(bottom)} ${n(right)} ${n(bottom + r - k)} ${n(right)} ${n(bottom + r)} c`,
    `${n(right)} ${n(top - r)} l`,
    `${n(right)} ${n(top - r + k)} ${n(right - r + k)} ${n(top)} ${n(right - r)} ${n(top)} c`,
    `${n(left + r)} ${n(top)} l`,
    `${n(left + r - k)} ${n(top)} ${n(left)} ${n(top - r + k)} ${n(left)} ${n(top - r)} c`,
    `${n(left)} ${n(bottom + r)} l`,
    `${n(left)} ${n(bottom + r - k)} ${n(left + r - k)} ${n(bottom)} ${n(left + r)} ${n(bottom)} c`,
    'S',
    `${n(1.7 * s)} w`,
    `${px(10)} ${py(11.2)} m ${px(22)} ${py(11.2)} l S`,
    `${px(16)} ${py(11.2)} m ${px(16)} ${py(22.2)} l S`,
    'Q',
  ]
}

/**
 * @param {{
 *   id?: string, invoiceNumber?: string, ts?: number, email?: string,
 *   planLabel?: string, cycle?: string, baseAmount?: number, amount?: number,
 *   taxAmount?: number, total?: number, methodLabel?: string, methodDetail?: string,
 *   authorizationId?: string, status?: string, method?: string, gateway?: string,
 *   couponCode?: string | null, creditUsed?: number,
 *   chargedCurrency?: string, chargedAmountMinor?: number, fxRate?: number,
 *   billedName?: string, billedCompany?: string, billedAddress?: string,
 *   billedMobile?: string, billedEmail?: string, billedTaxId?: string
 * }} invoice
 * @returns {Uint8Array}
 */
export function renderInvoicePdf(invoice) {
  const number = invoiceNumberFor(invoice)
  const subtotal = Number(invoice.baseAmount ?? invoice.amount ?? invoice.total) || 0
  const tax = Number(invoice.taxAmount) || 0
  const cgst = Math.round((tax / 2) * 100) / 100
  const sgst = Math.round((tax - cgst) * 100) / 100
  const mail = invoice.billedEmail || invoice.email || ''
  const party = []
  if (invoice.billedName && invoice.billedName !== mail) party.push(invoice.billedName)
  if (invoice.billedCompany) party.push(invoice.billedCompany)
  party.push(...wrapText(invoice.billedAddress))
  if (invoice.billedMobile) party.push(invoice.billedMobile)
  if (mail) party.push(mail)
  if (invoice.billedTaxId) party.push(`GSTIN ${invoice.billedTaxId}`)
  if (!party.length) party.push('Account holder')

  const lines = []
  const rules = []
  const mark = 26
  const markX = 48
  const markY = 768
  const wordSize = 20
  const wordX = markX + mark + 8
  // Cap-height of Helvetica-Bold sits on the same center as the mark.
  const wordY = n(markY + (mark - wordSize * 0.729) / 2)
  let y = markY - 16
  const add = (size, x, text) => {
    if (!text) return
    lines.push({ size, x, y, text })
  }
  lines.push({
    size: wordSize,
    x: wordX,
    y: wordY,
    text: 'Tradeneu',
    font: 'F2',
    track: n(-0.045 * wordSize),
    color: '0.07 0.09 0.12',
  })
  add(11, 340, number)
  lines[lines.length - 1].y = wordY
  add(11, wordX, 'Tax invoice')
  add(10, 340, invoiceDate(invoice.ts))
  y -= 14
  add(10, 340, `Status: ${String(invoice.status || 'paid').toUpperCase()}`)
  y -= 28
  add(12, 48, 'Billing address')
  y -= 16
  for (const line of party) {
    add(10, 48, line)
    y -= 14
  }
  y -= 12
  rules.push(y + 10)
  add(11, 48, 'Description')
  add(11, 430, 'Amount')
  y -= 20
  add(10, 48, `${invoice.planLabel || 'Plan'} - ${cycleLabel(invoice.cycle)}`)
  add(10, 430, money(subtotal))
  y -= 16
  const credit = Number(invoice.creditUsed) || 0
  const net = Number(invoice.amount ?? subtotal) || 0
  const discount = Math.round((subtotal - credit - net) * 100) / 100
  if (discount > 0) {
    add(10, 48, `Discount${invoice.couponCode ? ` ${invoice.couponCode}` : ''}`)
    add(10, 430, `-${money(discount)}`)
    y -= 16
  }
  if (credit > 0) {
    add(10, 48, 'Unused days of your earlier plan')
    add(10, 430, `-${money(credit)}`)
    y -= 16
  }
  add(10, 48, 'CGST 9%')
  add(10, 430, money(cgst))
  y -= 16
  add(10, 48, 'SGST 9%')
  add(10, 430, money(sgst))
  y -= 8
  rules.push(y)
  y -= 18
  add(12, 48, 'Total paid')
  add(12, 430, money(invoice.total))
  y -= 28
  const methodLabel =
    invoice.methodLabel ||
    { card: 'Card', debit: 'Debit card', upi: 'UPI', netbanking: 'Net banking' }[String(invoice.method || '')] ||
    'Card'
  const paidWith = `Paid with ${methodLabel}${invoice.methodDetail ? ` - ${invoice.methodDetail}` : ''}`
  add(10, 48, paidWith)
  y -= 14
  if (invoice.chargedCurrency === 'INR' && Number(invoice.chargedAmountMinor) > 0) {
    const inr = (Number(invoice.chargedAmountMinor) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    const rate = Number(invoice.fxRate) > 0 ? ` at 1 USD = ${Number(invoice.fxRate).toFixed(2)} INR` : ''
    add(10, 48, `Charged in Indian rupees: INR ${inr}${rate}`)
    y -= 14
  }
  if (invoice.id) add(10, 48, `Transaction ID ${invoice.id}`)
  y -= 14
  if (invoice.authorizationId) add(10, 48, `${invoice.gateway ? 'Payment ID' : 'Authorization'} ${invoice.authorizationId}`)
  lines.push({ size: 9, x: 48, y: 56, text: 'Tradeneu. This invoice is the receipt for the plan payment above.' })

  const commands = [
    ...logoCommands(markX, markY, mark),
    '0.09 0.13 0.2 rg',
    '0.09 0.13 0.2 RG',
    '0.6 w',
    ...rules.map((ry) => `48 ${ry} m 547 ${ry} l S`),
    'BT',
  ]
  for (const line of lines) {
    commands.push(`/${line.font || 'F1'} ${line.size} Tf`)
    if (line.color) commands.push(`${line.color} rg`)
    if (line.track) commands.push(`${line.track} Tc`)
    commands.push(`1 0 0 1 ${line.x} ${line.y} Tm`)
    commands.push(`(${pdfEscape(line.text)}) Tj`)
    if (line.track) commands.push('0 Tc')
    if (line.color) commands.push('0.09 0.13 0.2 rg')
  }
  commands.push('ET')
  const stream = commands.join('\n')
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj',
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
  ]
  let body = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of objects) {
    offsets.push(body.length)
    body += `${obj}\n`
  }
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n`
  body += '0000000000 65535 f \n'
  for (let i = 1; i < offsets.length; i++) body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(body)
}
