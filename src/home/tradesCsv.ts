import type { TradeRow } from './tradesPage'

/** Saves the given trades as a CSV file, with full numbers and fixed English headings. */
export function downloadTradesCsv(rows: TradeRow[]) {
  if (!rows.length) return
  const headers = [
    'Session',
    'Type',
    'Source',
    'Entry Date (Realtime)',
    'Entry Date (Chart)',
    'Asset',
    'Side',
    'Entry Type',
    'Entry Price',
    'Size',
    'Stop Loss',
    'Take Profit',
    'Exit Date',
    'Exit Price',
    'Return ($)',
    'Return (%)',
    'Return (R)',
    'Trade Rating',
    'Gross PnL',
    'Fees',
  ]
  const lines = [headers.join(',')]
  for (const r of rows) {
    const x = r.raw
    const cost = x.entryPrice * x.qty
    const cells = [
      r.sessionName,
      'Closed',
      'Replay',
      stamp(x.entryRealTime ?? x.entryTime * 1000),
      stamp(x.entryTime * 1000),
      r.symbol,
      r.direction === 'long' ? 'Buy' : 'Sell',
      x.entryKind ?? 'market',
      String(x.entryPrice),
      String(x.qty),
      x.initialStopLoss != null ? String(x.initialStopLoss) : '',
      x.exitReason === 'take_profit' ? String(x.exitPrice) : '',
      stamp(x.exitTime * 1000),
      String(x.exitPrice),
      signed(r.pnl),
      `${(cost ? (r.pnl / cost) * 100 : 0).toFixed(2)}%`,
      r.risk ? (r.pnl / r.risk).toFixed(2) : '',
      x.journal?.rating ?? '',
      signed(r.pnl),
      '0',
    ]
    lines.push(cells.map((c) => `"${c.replace(/"/g, '""')}"`).join(','))
  }
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `trades-export-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function stamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '-'
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function signed(v: number): string {
  return `${v >= 0 ? '+' : '\u2212'}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
