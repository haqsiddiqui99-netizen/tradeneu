import { findAsset } from '../assetCatalog'

export type ReplayInstrumentSizing = {
  contractSize: number
  pipSize: number
  marginRate: number
  /**
   * Turns money in the pair's quote currency into dollars. 'inverse' is for USDxxx pairs,
   * where the chart price itself is the rate. Missing means the pair is already in dollars.
   */
  quoteUsd?: number | 'inverse'
}

/**
 * Dollar value of one unit of the quote currency, for pairs without USD in them (EURJPY,
 * EURGBP...). The replay only loads the traded pair, so these are long-run averages.
 */
const CROSS_QUOTE_USD: Record<string, number> = { JPY: 0.0072, GBP: 1.28, CHF: 1.12, CAD: 0.74 }

function forexQuoteUsd(symbol: string): ReplayInstrumentSizing['quoteUsd'] {
  if (symbol.endsWith('USD')) return undefined
  if (symbol.startsWith('USD')) return 'inverse'
  return CROSS_QUOTE_USD[symbol.slice(3, 6)]
}

/** Dollars per unit of quote currency at a given chart price. */
export function quoteToUsd(quoteUsd: number | 'inverse' | undefined, price: number): number {
  if (quoteUsd === 'inverse') return price > 0 ? 1 / price : 1
  return quoteUsd ?? 1
}

const EXACT: Record<string, ReplayInstrumentSizing> = {
  XAUUSD: { contractSize: 100, pipSize: 0.01, marginRate: 0.05 },
  XAGUSD: { contractSize: 5_000, pipSize: 0.001, marginRate: 0.05 },
  BTCUSD: { contractSize: 1, pipSize: 1, marginRate: 0.2 },
  ETHUSD: { contractSize: 1, pipSize: 0.1, marginRate: 0.2 },
}

export function replayInstrumentSizing(symbol: string): ReplayInstrumentSizing {
  const normalized = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  const exact = EXACT[normalized]
  if (exact) return { ...exact }
  const asset = findAsset(normalized)
  if (asset?.category === 'forex') {
    return {
      contractSize: 100_000,
      pipSize: normalized.endsWith('JPY') ? 0.01 : 0.0001,
      marginRate: 0.03,
      quoteUsd: forexQuoteUsd(normalized),
    }
  }
  if (asset?.category === 'futures') {
    return { contractSize: 1, pipSize: 0.01, marginRate: 0.1 }
  }
  if (asset?.category === 'stocks') {
    return { contractSize: 1, pipSize: 0.01, marginRate: 1 }
  }
  if (asset?.category === 'indices') {
    return { contractSize: 1, pipSize: 0.1, marginRate: 0.05 }
  }
  if (asset?.category === 'metals') {
    return { contractSize: 100, pipSize: 0.01, marginRate: 0.05 }
  }
  return { contractSize: 1, pipSize: 0.001, marginRate: 0.05 }
}

export function priceDistanceInPips(
  entryPrice: number,
  price: number,
  sizing: Pick<ReplayInstrumentSizing, 'pipSize'>,
): number {
  if (!(sizing.pipSize > 0)) return 0
  return Math.abs(price - entryPrice) / sizing.pipSize
}

export function priceFromPips(
  entryPrice: number,
  pips: number,
  direction: 'long' | 'short',
  kind: 'stopLoss' | 'takeProfit',
  sizing: Pick<ReplayInstrumentSizing, 'pipSize'>,
): number {
  const distance = Math.max(0, pips) * sizing.pipSize
  const favorable = kind === 'takeProfit'
  const add = direction === 'long' ? favorable : !favorable
  return add ? entryPrice + distance : entryPrice - distance
}

export function riskAmountForLots(
  lots: number,
  entryPrice: number,
  stopLoss: number,
  sizing: Pick<ReplayInstrumentSizing, 'contractSize' | 'quoteUsd'>,
): number {
  return Math.abs(entryPrice - stopLoss) * Math.max(0, lots) * sizing.contractSize * quoteToUsd(sizing.quoteUsd, stopLoss)
}

export function lotsForRiskAmount(
  riskAmount: number,
  entryPrice: number,
  stopLoss: number,
  sizing: Pick<ReplayInstrumentSizing, 'contractSize' | 'quoteUsd'>,
): number {
  const perLot = Math.abs(entryPrice - stopLoss) * sizing.contractSize * quoteToUsd(sizing.quoteUsd, stopLoss)
  if (!(perLot > 0) || !(riskAmount > 0)) return 0
  return Math.floor((riskAmount / perLot) * 100) / 100
}
