import { defaultMarketDataProviderLabel } from './data/dukascopySymbols'

export type AssetCategory =
  | 'stocks'
  | 'futures'
  | 'forex'
  | 'crypto'
  | 'indices'
  | 'metals'
  | 'energies'
  | 'agriculture'

/** Who actually serves the history for this symbol. */
export type AssetProvider = 'dukascopy' | 'twelvedata'

/**
 * Plan gate shown in the session picker.
 * Premium is the old “Pro” CME book. Ultra is the wider futures book.
 * Leave it off when the market is included on every account.
 */
export type AssetPlan = 'ultra' | 'premium'

export type CatalogAsset = {
  symbol: string
  name: string
  category: AssetCategory
  provider: AssetProvider
  plan?: AssetPlan
  /** Short feed note, e.g. "Gold USD · 1m". Omit when the provider name is enough. */
  note?: string
}

const PROVIDER_LABEL: Record<AssetProvider, string> = {
  dukascopy: 'Dukascopy',
  twelvedata: 'Twelve Data',
}

const PLAN_LABEL: Record<AssetPlan, string> = {
  ultra: 'Ultra',
  premium: 'Premium',
}

function asset(
  symbol: string,
  name: string,
  category: AssetCategory,
  provider: AssetProvider,
  extra?: { plan?: AssetPlan; note?: string },
): CatalogAsset {
  return { symbol, name, category, provider, ...extra }
}

/** Shown first in “Recently used” when the panel opens. */
export const RECENT_SYMBOLS = ['XAUUSD', 'GC', 'XAGUSD', 'EURUSD', 'CL']

/**
 * The session asset book. Edit a row here and the picker, chart search, and
 * market panel all follow. `provider` is the history source. `plan` is optional.
 */
export const ASSET_CATALOG: CatalogAsset[] = [
  asset('AUDCAD', 'Australian Dollar / Canadian Dollar', 'forex', 'dukascopy'),
  asset('AUDCHF', 'Australian Dollar / Swiss Franc', 'forex', 'dukascopy'),
  asset('EURUSD', 'Euro / US Dollar', 'forex', 'dukascopy'),
  asset('GBPUSD', 'British Pound / US Dollar', 'forex', 'dukascopy'),
  asset('USDJPY', 'US Dollar / Japanese Yen', 'forex', 'dukascopy'),
  asset('USDCAD', 'US Dollar / Canadian Dollar', 'forex', 'dukascopy'),
  asset('AUDUSD', 'Australian Dollar / US Dollar', 'forex', 'dukascopy'),
  asset('NZDUSD', 'New Zealand Dollar / US Dollar', 'forex', 'dukascopy'),
  asset('EURGBP', 'Euro / British Pound', 'forex', 'dukascopy'),
  asset('EURJPY', 'Euro / Japanese Yen', 'forex', 'dukascopy'),
  asset('GBPJPY', 'British Pound / Japanese Yen', 'forex', 'dukascopy'),
  asset('USDCHF', 'US Dollar / Swiss Franc', 'forex', 'dukascopy'),

  asset('6E', 'Euro FX Futures', 'futures', 'twelvedata', { plan: 'premium', note: 'US futures' }),
  asset('6B', 'British Pound Futures', 'futures', 'twelvedata', { plan: 'premium', note: 'US futures' }),
  asset('6J', 'Japanese Yen Futures', 'futures', 'twelvedata', { plan: 'premium', note: 'US futures' }),
  asset('6A', 'Australian Dollar Futures', 'futures', 'twelvedata', { plan: 'premium', note: 'US futures' }),
  asset('6C', 'Canadian Dollar Futures', 'futures', 'twelvedata', { plan: 'ultra', note: 'US futures' }),

  asset('ES', 'E-mini S&P 500', 'indices', 'twelvedata', { plan: 'premium', note: 'US futures' }),
  asset('NQ', 'E-mini NASDAQ-100', 'indices', 'twelvedata', { plan: 'premium', note: 'US futures' }),
  asset('YM', 'E-mini Dow', 'indices', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('RTY', 'E-mini Russell 2000', 'indices', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('SPX', 'S&P 500 Index', 'indices', 'twelvedata'),
  asset('NDX', 'NASDAQ-100 Index', 'indices', 'twelvedata'),
  asset('DJI', 'Dow Jones Industrial Average', 'indices', 'twelvedata'),
  asset('VIX', 'CBOE Volatility Index', 'indices', 'twelvedata'),
  asset('UK100', 'FTSE 100 Index', 'indices', 'twelvedata'),
  asset('DE40', 'DAX Index', 'indices', 'twelvedata'),
  asset('JP225', 'Japan 225 Index', 'indices', 'twelvedata'),

  asset('CL', 'Crude Oil WTI', 'energies', 'dukascopy', { note: 'WTI USD · 1m' }),
  asset('NG', 'Natural Gas', 'energies', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('RB', 'RBOB Gasoline', 'energies', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('HO', 'Heating Oil', 'energies', 'twelvedata', { plan: 'ultra', note: 'US futures' }),

  asset('GC', 'Gold', 'metals', 'dukascopy', { plan: 'premium', note: 'Gold USD · 1m' }),
  asset('SI', 'Silver', 'metals', 'dukascopy', { note: 'Silver USD · 1m' }),
  asset('HG', 'Copper', 'metals', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('PL', 'Platinum', 'metals', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('XAUUSD', 'Gold Spot / US Dollar', 'metals', 'dukascopy', { note: 'Gold USD · 1m' }),
  asset('XAGUSD', 'Silver Spot / US Dollar', 'metals', 'dukascopy', { note: 'Silver USD · 1m' }),

  asset('ZC', 'Corn', 'agriculture', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('ZS', 'Soybeans', 'agriculture', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('ZW', 'Wheat', 'agriculture', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('KC', 'Coffee', 'agriculture', 'twelvedata', { plan: 'ultra', note: 'US futures' }),
  asset('CT', 'Cotton', 'agriculture', 'twelvedata', { plan: 'ultra', note: 'US futures' }),

  asset('BTCUSD', 'Bitcoin / US Dollar', 'crypto', 'dukascopy'),
  asset('ETHUSD', 'Ethereum / US Dollar', 'crypto', 'twelvedata'),
  asset('SOLUSD', 'Solana / US Dollar', 'crypto', 'twelvedata'),

  asset('AAPL', 'Apple Inc.', 'stocks', 'twelvedata'),
  asset('MSFT', 'Microsoft Corporation', 'stocks', 'twelvedata'),
  asset('GOOGL', 'Alphabet Inc.', 'stocks', 'twelvedata'),
  asset('AMZN', 'Amazon.com Inc.', 'stocks', 'twelvedata'),
  asset('META', 'Meta Platforms Inc.', 'stocks', 'twelvedata'),
  asset('NVDA', 'NVIDIA Corporation', 'stocks', 'twelvedata'),
  asset('TSLA', 'Tesla Inc.', 'stocks', 'twelvedata'),
]

export const ASSET_PILLS: { id: 'all' | AssetCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'futures', label: 'Futures' },
  { id: 'forex', label: 'Forex' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'indices', label: 'Indices' },
  { id: 'metals', label: 'Metals' },
  { id: 'energies', label: 'Energies' },
  { id: 'agriculture', label: 'Agriculture' },
]

export function findAsset(symbol: string): CatalogAsset | undefined {
  const u = symbol.trim().toUpperCase()
  return ASSET_CATALOG.find((a) => a.symbol.toUpperCase() === u)
}

export function assetProviderLabel(asset: CatalogAsset): string {
  return PROVIDER_LABEL[asset.provider]
}

export function assetPlanLabel(asset: CatalogAsset): string | null {
  return asset.plan ? PLAN_LABEL[asset.plan] : null
}

/** Session search / TV default exchange before live `source` is known. */
export function catalogMarketDataLabel(symbol: string): string {
  const asset = findAsset(symbol)
  if (asset) return assetProviderLabel(asset)
  return defaultMarketDataProviderLabel(symbol)
}

export function catalogHasDukascopyPrimary(symbol: string): boolean {
  const asset = findAsset(symbol)
  if (asset) return asset.provider === 'dukascopy'
  return defaultMarketDataProviderLabel(symbol) === 'Dukascopy'
}
