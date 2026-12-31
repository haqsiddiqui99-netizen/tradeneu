import type { StrategyDefinition } from '../backtest/BacktestTypes'

const LS_CUSTOM_STRATEGIES = 'suplexity-custom-strategies-v1'

function readRaw(): StrategyDefinition[] {
  try {
    const raw = localStorage.getItem(LS_CUSTOM_STRATEGIES)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isValidStrategy)
  } catch {
    return []
  }
}

function writeRaw(strategies: StrategyDefinition[]): boolean {
  try {
    localStorage.setItem(LS_CUSTOM_STRATEGIES, JSON.stringify(strategies))
    return true
  } catch {
    /* quota / private mode */
    return false
  }
}

function isValidStrategy(v: unknown): v is StrategyDefinition {
  if (!v || typeof v !== 'object') return false
  const s = v as Partial<StrategyDefinition>
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    (s.direction === 'long' || s.direction === 'short' || s.direction === 'both') &&
    Array.isArray(s.entryConditions) &&
    Array.isArray(s.exitConditions) &&
    !!s.stopLoss &&
    !!s.takeProfit &&
    !!s.positionSize
  )
}

export function newCustomStrategyId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `custom_${crypto.randomUUID()}`
  }
  return `custom_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

export function listCustomStrategies(): StrategyDefinition[] {
  return readRaw()
}

export function getCustomStrategy(id: string): StrategyDefinition | null {
  return readRaw().find((s) => s.id === id) ?? null
}

/** JSON with sorted keys, so the same content always gives the same text. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  )
}

function rulesJson(s: StrategyDefinition): string {
  const { id: _id, name: _name, manual: _manual, market: _market, ...rules } = s
  return stableJson(rules)
}

function manualJson(s: StrategyDefinition): string {
  // Ids are random and the name is kept on the strategy itself; neither is part of the rules.
  const { name: _name, ...rules } = { name: '', ...s.manual }
  return JSON.stringify(JSON.parse(stableJson(rules)), (key, v: unknown) => (key === 'id' ? undefined : v))
}

/** Same name and same rules. Template rules are compared only when both have them. */
function isSameStrategy(a: StrategyDefinition, b: StrategyDefinition): boolean {
  return (
    a.name.trim() === b.name.trim() &&
    rulesJson(a) === rulesJson(b) &&
    (!a.manual || !b.manual || manualJson(a) === manualJson(b))
  )
}

/** Saves and returns the strategy; `stored` is false when the browser refused to keep it. */
export function storeCustomStrategy(strategy: StrategyDefinition): { strategy: StrategyDefinition; stored: boolean } {
  const all = readRaw()
  const idx = all.findIndex((s) => s.id === strategy.id)
  const same = idx < 0 ? all.find((s) => isSameStrategy(s, strategy)) : undefined
  if (same) {
    // Already saved: keep using that one instead of adding a copy.
    same.manual ??= strategy.manual
    same.market = strategy.market ?? same.market
    return { strategy: same, stored: writeRaw(all) }
  }
  const next = { ...strategy, id: strategy.id || newCustomStrategyId() }
  const prev = all[idx]
  // Rules changed outside the template editor: its copy no longer describes this strategy.
  if (prev && next.manual && JSON.stringify(prev.manual) === JSON.stringify(next.manual) && rulesJson(prev) !== rulesJson(next)) {
    delete next.manual
  }
  if (idx >= 0) all[idx] = next
  else all.unshift(next)
  return { strategy: next, stored: writeRaw(all) }
}

/** Adds strategies from a backup that are not here yet. Returns the added ids, or null when the browser is full. */
export function addCustomStrategies(rows: unknown[]): string[] | null {
  const all = readRaw()
  const fresh = rows
    .filter(isValidStrategy)
    .filter((s) => /^[\w-]{1,80}$/.test(s.id) && !all.some((have) => have.id === s.id || isSameStrategy(have, s)))
  if (!fresh.length) return []
  return writeRaw([...all, ...fresh]) ? fresh.map((s) => s.id) : null
}

export function saveCustomStrategy(strategy: StrategyDefinition): StrategyDefinition {
  return storeCustomStrategy(strategy).strategy
}

export function deleteCustomStrategy(id: string): boolean {
  const prev = readRaw()
  const next = prev.filter((s) => s.id !== id)
  if (next.length === prev.length) return false
  writeRaw(next)
  return true
}

const LS_COPIES_REMOVED = 'suplexity-strategy-copies-removed-v1'

/**
 * Earlier versions saved a new copy on every "Open in chart". Removes those copies once,
 * keeping one of each strategy and everything in `usedIds`. Returns how many were removed.
 */
export function removeOldCopies(usedIds: Set<string>): number {
  try {
    if (localStorage.getItem(LS_COPIES_REMOVED)) return 0
    const all = readRaw()
    const rank = (s: StrategyDefinition) => (usedIds.has(s.id) ? 0 : s.manual ? 1 : 2)
    const kept: StrategyDefinition[] = []
    for (const s of [...all].sort((a, b) => rank(a) - rank(b))) {
      // A copy with template rules may only go when the kept one has those rules too.
      const copy = !usedIds.has(s.id) && kept.some((k) => isSameStrategy(k, s) && (!s.manual || k.manual))
      if (!copy) kept.push(s)
    }
    const removed = all.length - kept.length
    if (removed && !writeRaw(all.filter((s) => kept.includes(s)))) return 0
    localStorage.setItem(LS_COPIES_REMOVED, '1')
    return removed
  } catch {
    return 0
  }
}
