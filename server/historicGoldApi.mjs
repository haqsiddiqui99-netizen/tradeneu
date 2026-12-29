/**
 * Market + historic data API (Node). Run: npm run server:historic
 *
 * Gold CSV:
 *   POST /api/historic/gold/upload — multipart field "file" (CSV body)
 *   GET  /api/historic/gold/bars  — uploaded JSON (404 if none)
 *   DELETE /api/historic/gold/upload
 *   Upload and delete need an admin session (ADMIN_EMAILS).
 *
 * Third-party chain (extend providers in server/providers/):
 *   GET /api/market/bars?symbol=EURUSD&chain=dukascopy,twelvedata (default; add upload if needed)
 *   GET /api/market/ticks?symbol=EURUSD&start=&end=&cursor=&limit=
 *   GET /api/market/providers — provider ids + hints
 *
 * Twelve Data: set TWELVE_DATA_API_KEY (server env only). Optional `.env.local` at repo root
 * is loaded here (gitignored via `*.local`). Override chain with MARKET_BAR_CHAIN.
 * Optional: TWELVE_DATA_OUTPUT_SIZE, MARKET_CHART_RANGE / MARKET_CHART_INTERVAL (or legacy MARKET_YAHOO_*).
 * Optional cache: MARKET_BARS_CACHE_TTL_MS (default 120000), MARKET_BARS_CACHE_HISTORICAL_TTL_MS (default 600000).
 *
 * Port: HISTORIC_API_PORT or 3100 (avoids Windows Hyper-V reserved 2921–3020). Dev: Vite proxies /api → this server.
 */

import compression from 'compression'
import express from 'express'
import fs from 'fs'
import multer from 'multer'
import path from 'path'
import { fileURLToPath } from 'url'
import { parseXauCsvText } from '../scripts/xauCsvParse.mjs'
import { resolveHistoricApiPort } from '../scripts/historicApiPort.mjs'
import { resolveMarketBars } from './providers/resolveChain.mjs'
import { getCachedMarketBars, invalidateMarketBarsCache, marketBarsCacheKey } from './providers/marketBarsCache.mjs'
import { initMarketBarsDiskCache } from './providers/marketBarsDiskCache.mjs'
import { getCachedMarketTicks, marketTicksCacheKey } from './providers/marketTicksCache.mjs'
import { resolveMarketTicks } from './providers/marketLocalResolve.mjs'
import { tickArchiveStats } from './providers/tickArchive.mjs'
import {
  getLocalBarTimeBounds,
  getLocalStoreStats,
  marketDbPath,
  marketLocalEnabled,
  normalizeMarketSymbol,
} from './providers/marketLocalDb.mjs'
import { mountLocalAuthRoutes } from './auth/localAuth.mjs'
import { mountGoogleAuthRoutes } from './auth/googleOAuth.mjs'
import { mountAdminRoutes } from './admin/adminRoutes.mjs'
import { mountBillingRoutes } from './billing/billingRoutes.mjs'
import { mountFeedbackRoutes } from './feedback/feedbackRoutes.mjs'
import { mountDemoRoutes } from './demo/demoRoutes.mjs'
import { parseAdminEmails, requireAdminSession } from './auth/adminAccess.mjs'
import { rejectRevokedDevices } from './auth/deviceRegistry.mjs'
import { mountTelemetryRoutes } from './telemetry/telemetryRoutes.mjs'
import { mountGuestRoutes } from './guest/guestRoutes.mjs'
import { mountStrategyAiRoutes } from './ai/strategyAiRoutes.mjs'
import { getMarketWarmupStatus, isMarketWarmupEnabled, scheduleMarketWarmup } from './marketWarmup.mjs'
import { authStorageStatus } from './auth/userPersistence.mjs'
import { bootstrapAdminUsers } from './auth/bootstrapAdmin.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** Load `.env.local` so `TWELVE_DATA_API_KEY` works without exporting in the shell. Does not override existing env. */
function loadEnvLocal() {
  const envPath = path.join(__dirname, '..', '.env.local')
  try {
    if (!fs.existsSync(envPath)) return
    const text = fs.readFileSync(envPath, 'utf8')
    for (const line of text.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const key = trimmed.slice(0, eq).trim()
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
      let val = trimmed.slice(eq + 1).trim()
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1)
      }
      if (process.env[key] === undefined || process.env[key] === '') process.env[key] = val
    }
  } catch {
    /* ignore */
  }
}
loadEnvLocal()

/** Persistent data root: Railway volume `/data`, else repo `server-data`. */
function resolveDataDir() {
  const fromEnv = process.env.MARKET_DATA_DIR?.trim()
  if (fromEnv) return fromEnv
  if (process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_VOLUME_MOUNT_PATH) {
    return path.join('/data', 'server-data')
  }
  if (fs.existsSync('/data') && (process.env.NODE_ENV === 'production' || process.env.SERVE_SPA === '1')) {
    return path.join('/data', 'server-data')
  }
  return path.join(__dirname, '..', 'server-data')
}

const DATA_DIR = resolveDataDir()
const GOLD_FILE = path.join(DATA_DIR, 'gold-bars.json')

/** Default SQLite + Dukascopy cache onto the persistent volume in production. */
function applyProductionDataDefaults() {
  const useVolumeDefaults =
    Boolean(process.env.RAILWAY_ENVIRONMENT) ||
    Boolean(process.env.RAILWAY_VOLUME_MOUNT_PATH) ||
    process.env.SERVE_SPA === '1' ||
    (process.env.NODE_ENV === 'production' && fs.existsSync('/data'))
  if (!useVolumeDefaults) return
  if (!process.env.MARKET_DB_PATH?.trim()) {
    process.env.MARKET_DB_PATH = path.join(DATA_DIR, 'market.db')
  }
  if (!process.env.DUKASCOPY_CACHE_PATH?.trim()) {
    process.env.DUKASCOPY_CACHE_PATH = path.join(DATA_DIR, 'dukascopy-cache')
  }
  if (!process.env.DUKASCOPY_CLI_WORK_DIR?.trim()) {
    process.env.DUKASCOPY_CLI_WORK_DIR = path.join(DATA_DIR, 'sync-tmp')
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.mkdirSync(process.env.DUKASCOPY_CACHE_PATH, { recursive: true })
    fs.mkdirSync(process.env.DUKASCOPY_CLI_WORK_DIR, { recursive: true })
  } catch {
    /* ignore */
  }
}
applyProductionDataDefaults()
initMarketBarsDiskCache(DATA_DIR)

const app = express()
// Railway terminates TLS in front of this process. Trust that one hop so the
// public Host is tradeneu.com / www.tradeneu.com, not the internal proxy host.
app.set('trust proxy', 1)

// Bar JSON and the TradingView bundles shrink ~4-6x; brotli when the browser accepts it, else gzip.
app.use(compression({ threshold: 1024 }))

/** Lets Vite / dev scripts confirm this port is our historic server, not some other process. */
app.get('/api/historic/identity', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const adminEmails = parseAdminEmails()
  res.json({
    ok: true,
    app: 'suplexity-historic-api',
    adminEmailsConfigured: adminEmails.length,
  })
})

app.get('/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json({ ok: true, service: 'tradeneu' })
})

function publicHost(req) {
  const forwarded = req.get('x-forwarded-host')
  const raw = String(forwarded || req.hostname || '')
    .split(',')[0]
    .trim()
    .toLowerCase()
  return raw.replace(/:\d+$/, '').replace(/\.$/, '')
}

// One public host for search engines: the bare domain permanently redirects to www.
app.use((req, res, next) => {
  if ((req.method === 'GET' || req.method === 'HEAD') && publicHost(req) === 'tradeneu.com') {
    res.redirect(301, `https://www.tradeneu.com${req.originalUrl || '/'}`)
    return
  }
  next()
})

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 80 * 1024 * 1024 },
})

app.use(
  express.json({
    limit: '32kb',
    // The Razorpay webhook signature is computed over the exact bytes sent, so keep them.
    verify(req, _res, buf) {
      if (req.originalUrl?.startsWith('/api/billing/razorpay/webhook')) req.rawBody = buf
    },
  }),
)

/**
 * URL migration — permanent redirects to canonical, locale-prefixed paths.
 * Keep in sync with `legacyTarget()` in `src/appPaths.ts`.
 */
const LEGACY_SPA_REDIRECTS = {
  '/': '/en-US',
  '/loginPage': '/en-US/login',
  '/loginpage': '/en-US/login',
  '/login': '/en-US/login',
  '/HomePage': '/en-US/testing/dashboard',
  '/homepage': '/en-US/testing/dashboard',
  '/home': '/en-US/testing/dashboard',
  '/dashboard': '/en-US/testing/dashboard',
  '/Chart': '/en-US/chart',
  '/chart': '/en-US/chart',
  '/admin': '/en-US/admin',
}
/** Pre-`/testing` canonical path: /{locale}/dashboard → /{locale}/testing/dashboard. */
const LEGACY_LOCALE_DASHBOARD_RE = /^\/([A-Za-z]{2}(?:-[A-Za-z0-9]{2,4})?)\/dashboard$/

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next()
  const p = (req.path || '/').replace(/\/$/, '') || '/'
  const localeDash = LEGACY_LOCALE_DASHBOARD_RE.exec(p)
  const target = LEGACY_SPA_REDIRECTS[p] ?? (localeDash ? `/${localeDash[1]}/testing/dashboard` : null)
  if (!target) return next()
  const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
  res.redirect(301, `${target}${q}`)
})

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }
  next()
})

app.use(rejectRevokedDevices(DATA_DIR))
mountLocalAuthRoutes(app, { dataDir: DATA_DIR })
mountGoogleAuthRoutes(app, { dataDir: DATA_DIR })
mountTelemetryRoutes(app, { dataDir: DATA_DIR })
mountGuestRoutes(app, { dataDir: DATA_DIR })
mountBillingRoutes(app, { dataDir: DATA_DIR })
mountAdminRoutes(app, { dataDir: DATA_DIR })
mountFeedbackRoutes(app, { dataDir: DATA_DIR })
mountDemoRoutes(app)
mountStrategyAiRoutes(app)
const authStorage = authStorageStatus()
if (authStorage.ready) {
  console.log(`[auth] user storage: ${authStorage.backend}`)
} else {
  console.warn(`[auth] user storage not ready: ${authStorage.message || authStorage.backend}`)
}

app.get('/api/historic/gold/bars', (req, res) => {
  try {
    if (!fs.existsSync(GOLD_FILE)) {
      res.status(404).json({ ok: false, error: 'no_upload' })
      return
    }
    const raw = fs.readFileSync(GOLD_FILE, 'utf8')
    const j = JSON.parse(raw)
    res.json(j)
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) })
  }
})

/** Runs before multer, so a rejected upload is never read into memory. */
function adminOnly(req, res, next) {
  const auth = requireAdminSession(req)
  if (!auth.ok) {
    res.status(auth.status).json({ ok: false, error: auth.error })
    return
  }
  next()
}

app.post('/api/historic/gold/upload', adminOnly, upload.single('file'), (req, res) => {
  if (!req.file?.buffer) {
    res.status(400).json({ ok: false, error: 'Expected multipart field "file" (CSV).' })
    return
  }
  const text = req.file.buffer.toString('utf8')
  const parsed = parseXauCsvText(text, { maxBars: 250_000 })
  if (!parsed.ok) {
    res.status(400).json({ ok: false, error: parsed.error })
    return
  }
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const payload = {
    ok: true,
    symbol: 'XAUUSD',
    timeframe: parsed.timeframe,
    source: `upload:${req.file.originalname}`,
    bars: parsed.bars,
  }
  fs.writeFileSync(GOLD_FILE, JSON.stringify(payload))
  invalidateMarketBarsCache('XAUUSD')
  invalidateMarketBarsCache('GC')
  res.json({
    ok: true,
    barCount: parsed.bars.length,
    timeframe: parsed.timeframe,
    stored: path.relative(process.cwd(), GOLD_FILE),
  })
})

app.delete('/api/historic/gold/upload', adminOnly, (req, res) => {
  try {
    if (fs.existsSync(GOLD_FILE)) fs.unlinkSync(GOLD_FILE)
    invalidateMarketBarsCache('XAUUSD')
    invalidateMarketBarsCache('GC')
    res.json({ ok: true })
  } catch {
    res.status(500).json({ ok: false })
  }
})

const DEFAULT_CHAIN = process.env.MARKET_BAR_CHAIN?.trim() || 'local,dukascopy,twelvedata'

function barsHttpCacheSec(endSec) {
  const nowSec = Math.floor(Date.now() / 1000)
  if (Number.isFinite(endSec) && endSec < nowSec - 300) return 3600
  return 120
}

/** Express may give `string | string[]` for repeated keys. */
function firstQueryString(q, key) {
  const v = q?.[key]
  if (typeof v === 'string' && v.trim()) return v.trim()
  if (Array.isArray(v) && typeof v[0] === 'string' && v[0].trim()) return v[0].trim()
  return undefined
}

app.get('/api/market/bars', async (req, res) => {
  const symbol = String(req.query.symbol || 'GC').trim() || 'GC'
  const chain = String(req.query.chain || DEFAULT_CHAIN).trim()
  const chartRange = firstQueryString(req.query, 'range')
  const chartInterval = firstQueryString(req.query, 'interval')
  const startRaw = firstQueryString(req.query, 'start')
  const endRaw = firstQueryString(req.query, 'end')
  const sessionStartRaw = firstQueryString(req.query, 'sessionStart')
  const startSec = startRaw != null ? Number.parseInt(startRaw, 10) : undefined
  const endSec = endRaw != null ? Number.parseInt(endRaw, 10) : undefined
  const sessionStartSec = sessionStartRaw != null ? Number.parseInt(sessionStartRaw, 10) : undefined
  const cacheKey = marketBarsCacheKey({
    symbol,
    chain,
    chartRange,
    chartInterval,
    startSec: Number.isFinite(startSec) ? startSec : undefined,
    endSec: Number.isFinite(endSec) ? endSec : undefined,
    sessionStartSec: Number.isFinite(sessionStartSec) ? sessionStartSec : undefined,
  })
  try {
    const out = await getCachedMarketBars(
      cacheKey,
      () =>
        resolveMarketBars({
          symbol,
          chain,
          chartRange,
          chartInterval,
          startSec: Number.isFinite(startSec) ? startSec : undefined,
          endSec: Number.isFinite(endSec) ? endSec : undefined,
          sessionStartSec: Number.isFinite(sessionStartSec) ? sessionStartSec : undefined,
        }),
      { endSec: Number.isFinite(endSec) ? endSec : undefined },
    )
    if (!out.ok) {
      res.setHeader('Cache-Control', 'no-store')
      res.status(404).json({
        ok: false,
        error: out.error,
        provider_chain: out.chain,
        chain: out.chain,
      })
      return
    }
    res.setHeader('Cache-Control', `private, max-age=${barsHttpCacheSec(Number.isFinite(endSec) ? endSec : undefined)}`)
    if (out.cache) res.setHeader('X-Market-Bars-Cache', out.cache)
    res.json({
      ok: true,
      symbol,
      timeframe: out.timeframe,
      source: out.source,
      provider_chain: out.chain,
      twelve_data_request: out.twelve_data_request,
      dukascopy_request: out.dukascopy_request,
      bars: out.bars,
    })
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) })
  }
})

app.get('/api/market/ticks', async (req, res) => {
  const symbol = String(req.query.symbol || 'EURUSD').trim() || 'EURUSD'
  const startRaw = firstQueryString(req.query, 'start')
  const endRaw = firstQueryString(req.query, 'end')
  const cursorRaw = firstQueryString(req.query, 'cursor')
  const limitRaw = firstQueryString(req.query, 'limit')
  const sideRaw = firstQueryString(req.query, 'side')

  const startSec = startRaw != null ? Number.parseInt(startRaw, 10) : NaN
  const endSec = endRaw != null ? Number.parseInt(endRaw, 10) : NaN
  const cursor = cursorRaw != null ? Number.parseInt(cursorRaw, 10) : undefined
  const limit = limitRaw != null ? Number.parseInt(limitRaw, 10) : undefined
  const side = sideRaw === 'bid' || sideRaw === 'ask' ? sideRaw : 'both'

  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    res.status(400).json({ ok: false, error: 'start and end (unix seconds) are required', code: 'invalid_range' })
    return
  }

  const cacheKey = marketTicksCacheKey({
    symbol,
    startSec,
    endSec,
    cursor: Number.isFinite(cursor) ? cursor : undefined,
    limit: Number.isFinite(limit) ? limit : undefined,
  })

  try {
    const out = await getCachedMarketTicks(
      cacheKey,
      () =>
        resolveMarketTicks({
          symbol,
          startSec,
          endSec,
          cursor: Number.isFinite(cursor) ? cursor : undefined,
          limit: Number.isFinite(limit) ? limit : undefined,
          side,
        }),
      { endSec },
    )

    if (!out.ok) {
      const code = out.code || 'error'
      const status =
        code === 'unmapped_symbol' || code === 'no_ticks'
          ? 404
          : code === 'range_too_large' || code === 'invalid_range'
            ? 400
            : 502
      res.status(status).json({
        ok: false,
        error: out.error,
        code,
        maxRangeSec: out.maxRangeSec,
      })
      return
    }

    res.setHeader('Cache-Control', 'private, max-age=60')
    if (out.cache) res.setHeader('X-Market-Ticks-Cache', out.cache)
    res.json({
      ok: true,
      symbol: out.symbol,
      source: out.source,
      count: out.count,
      truncated: out.truncated ?? false,
      nextCursor: out.nextCursor,
      ticks: out.ticks,
      dukascopy_request: out.dukascopy_request,
    })
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) })
  }
})

app.get('/api/market/local/stats', (req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=30')
  try {
    const symbol = String(req.query.symbol || 'XAUUSD').trim().toUpperCase()
    const timeframesRaw = firstQueryString(req.query, 'timeframes')
    const onlyTimeframes = timeframesRaw
      ? timeframesRaw
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      : null
    res.json({
      ok: true,
      enabled: marketLocalEnabled(),
      dbPath: marketDbPath(),
      stats: getLocalStoreStats(symbol, onlyTimeframes),
    })
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) })
  }
})

/** Railway volume + warmup diagnostics — open in browser to verify SQLite persistence. */
app.get('/api/market/storage', (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  try {
    const symbol = normalizeMarketSymbol(req.query.symbol || 'XAUUSD')
    const dbPath = marketDbPath()
    let dbExists = false
    let dbSizeBytes = 0
    let dataDirWritable = false
    try {
      dbExists = fs.existsSync(dbPath)
      if (dbExists) dbSizeBytes = fs.statSync(dbPath).size
      fs.accessSync(DATA_DIR, fs.constants.W_OK)
      dataDirWritable = true
    } catch {
      /* ignore */
    }
    const m1Bounds = marketLocalEnabled() ? getLocalBarTimeBounds(symbol, 'm1') : null
    const volumeRoot = fs.existsSync('/data')
    const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_VOLUME_MOUNT_PATH)
    const ready =
      marketLocalEnabled() &&
      dbExists &&
      dbSizeBytes > 0 &&
      Boolean(m1Bounds) &&
      (volumeRoot || !onRailway)

    res.json({
      ok: true,
      ready,
      volume: {
        mountPath: '/data',
        mounted: volumeRoot,
        railway: onRailway,
        dataDir: DATA_DIR,
        writable: dataDirWritable,
      },
      sqlite: {
        enabled: marketLocalEnabled(),
        path: dbPath,
        exists: dbExists,
        sizeBytes: dbSizeBytes,
      },
      symbol,
      m1: m1Bounds
        ? {
            minSec: m1Bounds.minSec,
            maxSec: m1Bounds.maxSec,
            minIso: new Date(m1Bounds.minSec * 1000).toISOString(),
            maxIso: new Date(m1Bounds.maxSec * 1000).toISOString(),
          }
        : null,
      tickArchive: marketLocalEnabled() ? tickArchiveStats(symbol) : null,
      warmup: getMarketWarmupStatus(),
      hints: ready
        ? []
        : [
            !volumeRoot && onRailway
              ? 'Mount a Railway volume at /data on the tradeneu service (Settings → Volumes → Mount path /data).'
              : null,
            !marketLocalEnabled()
              ? 'Local SQLite disabled — ensure better-sqlite3 built and MARKET_LOCAL_FIRST is not 0.'
              : null,
            !dbExists || dbSizeBytes === 0
              ? 'market.db missing or empty — set MARKET_WARMUP_SYNC=1 and redeploy; check Deploy Logs for [market-warmup].'
              : null,
            !m1Bounds
              ? `No m1 bars for ${symbol} — wait for warmup or run market:sync locally and copy DB to the volume.`
              : null,
          ].filter(Boolean),
    })
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) })
  }
})

/** Fast min/max bar times for session date pickers (avoids loading full 10y daily series). */
app.get('/api/market/coverage', (req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=300')
  try {
    const symbol = normalizeMarketSymbol(req.query.symbol || 'XAUUSD')
    if (!marketLocalEnabled()) {
      res.status(404).json({ ok: false, error: 'local_disabled' })
      return
    }
    for (const tf of ['m1', 'h1', 'd1']) {
      const bounds = getLocalBarTimeBounds(symbol, tf)
      if (bounds) {
        res.json({
          ok: true,
          symbol,
          timeframe: tf,
          source: `local:sqlite:${tf}`,
          minSec: bounds.minSec,
          maxSec: bounds.maxSec,
        })
        return
      }
    }
    res.status(404).json({ ok: false, error: 'no_local_coverage', symbol })
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) })
  }
})

app.get('/api/market/providers', (_req, res) => {
  res.json({
    ok: true,
    providers: [
      {
        id: 'dukascopy',
        description:
          'Dukascopy historical OHLCV (FX, metals, crypto via dukascopy-node; disk cache in server-data/dukascopy-cache)',
      },
      {
        id: 'local_sqlite',
        description:
          'Local SQLite market store (server-data/market.db) — sync with npm run market:sync; served before Dukascopy when MARKET_LOCAL_FIRST=1',
      },
      {
        id: 'dukascopy_ticks',
        description:
          'Dukascopy historical quote ticks (bid/ask) — GET /api/market/ticks for FX/metals/crypto',
      },
      { id: 'twelvedata', description: 'Twelve Data time_series (stocks, FX, crypto, metals; TWELVE_DATA_API_KEY)' },
      { id: 'upload', description: 'CSV uploaded to server (gold-bars.json)' },
      { id: 'tv', description: 'TradingView / UDF stub — implement licensed feed' },
    ],
    default_chain: DEFAULT_CHAIN,
    env: {
      MARKET_BAR_CHAIN: process.env.MARKET_BAR_CHAIN || null,
      DUKASCOPY_USE_CACHE: process.env.DUKASCOPY_USE_CACHE ?? '(default:on)',
      DUKASCOPY_CACHE_PATH: process.env.DUKASCOPY_CACHE_PATH || null,
      DUKASCOPY_BATCH_SIZE: process.env.DUKASCOPY_BATCH_SIZE || null,
      DUKASCOPY_TICK_PAGE_SIZE: process.env.DUKASCOPY_TICK_PAGE_SIZE || null,
      DUKASCOPY_MAX_TICK_RANGE_SEC: process.env.DUKASCOPY_MAX_TICK_RANGE_SEC || null,
      MARKET_TICKS_CACHE_TTL_MS: process.env.MARKET_TICKS_CACHE_TTL_MS || null,
      MARKET_LOCAL_FIRST: process.env.MARKET_LOCAL_FIRST ?? '(default:on)',
      MARKET_FALLBACK_DUKASCOPY: process.env.MARKET_FALLBACK_DUKASCOPY ?? '(default:on)',
      MARKET_DB_PATH: process.env.MARKET_DB_PATH || null,
      MARKET_SYNC_SYMBOLS: process.env.MARKET_SYNC_SYMBOLS || 'XAUUSD',
      TWELVE_DATA_API_KEY: process.env.TWELVE_DATA_API_KEY ? '(set)' : null,
      TWELVE_DATA_OUTPUT_SIZE: process.env.TWELVE_DATA_OUTPUT_SIZE || null,
      MARKET_CHART_RANGE: process.env.MARKET_CHART_RANGE || null,
      MARKET_CHART_INTERVAL: process.env.MARKET_CHART_INTERVAL || null,
      MARKET_GOLD_RANGE: process.env.MARKET_GOLD_RANGE || null,
      MARKET_GOLD_INTERVAL: process.env.MARKET_GOLD_INTERVAL || null,
      MARKET_YAHOO_RANGE: process.env.MARKET_YAHOO_RANGE || null,
      MARKET_YAHOO_INTERVAL: process.env.MARKET_YAHOO_INTERVAL || null,
      MARKET_YAHOO_GOLD_RANGE: process.env.MARKET_YAHOO_GOLD_RANGE || null,
      MARKET_YAHOO_GOLD_INTERVAL: process.env.MARKET_YAHOO_GOLD_INTERVAL || null,
    },
  })
})

export default app

const PORT = resolveHistoricApiPort()
const isProdServe =
  process.env.SERVE_SPA === '1' ||
  process.env.NODE_ENV === 'production' ||
  Boolean(process.env.RAILWAY_ENVIRONMENT)
const HOST =
  process.env.HISTORIC_API_HOST?.trim() || (isProdServe ? '0.0.0.0' : '127.0.0.1')

// Production: serve Vite build + SPA routes from the same process as /api.
if (isProdServe) {
  const distDir = path.join(__dirname, '..', 'dist')
  const indexHtml = path.join(distDir, 'index.html')
  if (fs.existsSync(distDir) && fs.existsSync(indexHtml)) {
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
        setHeaders(res, filePath) {
          const rel = path.relative(distDir, filePath).split(path.sep).join('/')
          // Content-hashed names: a new build ships new file names, so these never change in place.
          if (rel.startsWith('assets/') || rel.startsWith('charting_library/bundles/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
          } else if (rel.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache')
          }
        },
      }),
    )
    app.get(/^(?!\/api\/).*/, (req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      const p = req.path.toLowerCase()
      if (p.startsWith('/charting_library/')) return next()
      if (/\.(js|css|map|woff2?|ttf|png|svg|ico|json|txt|webmanifest)(\?|$)/.test(p)) return next()
      // Always revalidate so a deploy's new asset hashes are picked up immediately.
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(indexHtml, (err) => {
        if (err) next(err)
      })
    })
    console.log(`[market-data] Serving SPA from ${distDir}`)
  } else {
    console.warn(`[market-data] dist/ missing — API only (run npm run build)`)
  }
}

void (async () => {
  try {
    await bootstrapAdminUsers(DATA_DIR)
  } catch (err) {
    console.error('[auth] Admin bootstrap failed:', err?.message || err)
  }

  const server = app.listen(PORT, HOST, () => {
    const keyOk = Boolean(process.env.TWELVE_DATA_API_KEY?.trim())
    console.log(`[market-data] http://${HOST}:${PORT}`)
    console.log(`  Default MARKET_BAR_CHAIN: ${DEFAULT_CHAIN}`)
    console.log(`  Data dir: ${DATA_DIR}`)
    console.log(`  Dukascopy cache: ${process.env.DUKASCOPY_CACHE_PATH?.trim() || 'server-data/dukascopy-cache'}`)
    console.log(`  Disk bars cache: ${process.env.MARKET_BARS_DISK_CACHE_PATH?.trim() || path.join(DATA_DIR, 'market-bars-cache')}`)
    const volumeMounted = fs.existsSync('/data')
    console.log(`  Volume /data: ${volumeMounted ? 'mounted' : 'not mounted'} → data dir ${DATA_DIR}`)
    console.log(`  Local SQLite: ${marketDbPath()} (local-first: ${marketLocalEnabled() ? 'on' : 'off'})`)
    console.log(`  MARKET_WARMUP_SYNC: ${isMarketWarmupEnabled() ? 'on' : 'off'} — GET /api/market/storage to verify`)
    scheduleMarketWarmup()
    if (!keyOk) {
      console.warn(
        '  [WARN] TWELVE_DATA_API_KEY is not set — /api/market/bars will fail for Twelve Data. Set env or .env.local at repo root.',
      )
    } else {
      console.log('  TWELVE_DATA_API_KEY: loaded')
    }
    console.log(
      `  Default chart query: range=${process.env.MARKET_CHART_RANGE || process.env.MARKET_YAHOO_RANGE || '5d'} interval=${process.env.MARKET_CHART_INTERVAL || process.env.MARKET_YAHOO_INTERVAL || '1m'} (override with ?range=&interval=)`,
    )
    console.log(`  GET /health  |  GET /api/historic/identity  |  GET /api/market/bars?symbol=AAPL  |  GET /api/market/ticks?symbol=EURUSD&start=&end=  |  GET /api/market/providers`)
    const adminEmails = parseAdminEmails()
    console.log(
      `  Admin operators: ${adminEmails.length ? adminEmails.join(', ') : '(none — set ADMIN_EMAILS in .env.local)'}`,
    )
    console.log(`  GET /api/auth/me  |  POST /api/auth/register  |  POST /api/auth/login  |  POST /api/auth/logout`)
    console.log(`  Gold CSV: POST/GET/DELETE /api/historic/gold/*`)
  })
  server.on('error', (err) => {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'EADDRINUSE') {
      console.error(
        `[market-data] Port ${PORT} is already in use. Stop the other process or set HISTORIC_API_PORT.`,
      )
      process.exit(1)
    }
    if (err && typeof err === 'object' && 'code' in err && err.code === 'EACCES') {
      console.error(
        `[market-data] Permission denied binding ${HOST}:${PORT} (EACCES).\n` +
          '  On Windows this often means the port is in a Hyper-V / WinNAT excluded range.\n' +
          '  Check: netsh interface ipv4 show excludedportrange protocol=tcp\n' +
          '  Fix: set HISTORIC_API_PORT to a free port outside those ranges (default is now 3100).',
      )
      process.exit(1)
    }
    console.error('[market-data] Server error:', err)
    process.exit(1)
  })
})()
