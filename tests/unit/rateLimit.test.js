import { describe, it, expect } from 'vitest'
import { LIMITS, rateLimit, networkOf, visitorOf, tooManyMessage } from '../../functions/lib/rateLimit.js'

// A stand-in for D1 that keeps the counters the way the upsert does (the real statement
// runs against the local database in tests/e2e/rate-limit.spec.js)
function fakeDb({ missingTable = false, broken = false } = {}) {
  const db = {
    rows: new Map(),
    hasTable: !missingTable,
    created: 0,
    prepare(sql) {
      return {
        bind: (...args) => ({
          async first() {
            if (broken) throw new Error('D1_ERROR: internal error')
            if (!db.hasTable) throw new Error('D1_ERROR: no such table: rate_limits: SQLITE_ERROR')
            const [key, now, windowMs] = args
            const row = db.rows.get(key)
            const next = !row || row.window_start + windowMs <= now ? { count: 1, window_start: now } : { count: row.count + 1, window_start: row.window_start }
            db.rows.set(key, next)
            return next
          },
          run: async () => ({ meta: { changes: 0 } }),
        }),
        async run() { if (sql.startsWith('CREATE TABLE')) { db.hasTable = true; db.created++ } return {} },
      }
    },
  }
  return db
}

const ctx = (db, { ip = '203.0.113.7', url = 'https://1490doomcompanybuilder.com/api/x', headers = {} } = {}) => ({
  env: { DB: db },
  request: new Request(url, { method: 'POST', headers: { 'CF-Connecting-IP': ip, ...headers } }),
})

describe('rate limits', () => {
  it('lets a visitor through up to the limit, then answers 429 with when to come back', async () => {
    const db = fakeDb()
    const { limit, windowSec } = LIMITS.login[0]
    const t0 = 1_000_000
    for (let i = 0; i < limit; i++) expect(await rateLimit(ctx(db), 'login', t0 + i)).toBe(null)
    const res = await rateLimit(ctx(db), 'login', t0 + 60_000)
    expect(res.status).toBe(429)
    expect(Number(res.headers.get('Retry-After'))).toBe(windowSec - 60)
    expect((await res.json()).error).toMatch(/^Too many attempts\. Try again in \d+ minutes\.$/)
  })

  it('starts counting again when the window has passed', async () => {
    const db = fakeDb()
    const { limit, windowSec } = LIMITS.forgot[0]
    for (let i = 0; i <= limit; i++) await rateLimit(ctx(db), 'forgot', 5000)
    expect((await rateLimit(ctx(db), 'forgot', 5001)).status).toBe(429)
    expect(await rateLimit(ctx(db), 'forgot', 5000 + windowSec * 1000)).toBe(null)
  })

  it('counts each visitor and each action on its own', async () => {
    const db = fakeDb()
    for (let i = 0; i <= LIMITS.forgot[0].limit; i++) await rateLimit(ctx(db), 'forgot', 1)
    expect((await rateLimit(ctx(db), 'forgot', 2)).status).toBe(429)
    expect(await rateLimit(ctx(db, { ip: '203.0.113.8' }), 'forgot', 2)).toBe(null)
    expect(await rateLimit(ctx(db), 'login', 2)).toBe(null)
  })

  it('applies the longer window too (share links: per 10 minutes and per day)', async () => {
    const db = fakeDb()
    const [short, long] = LIMITS.share
    let t = 0
    let allowed = 0
    // stay under the short limit by spreading requests over fresh 10-minute windows
    while (allowed < long.limit) {
      for (let i = 0; i < short.limit && allowed < long.limit; i++, allowed++) expect(await rateLimit(ctx(db), 'share', t)).toBe(null)
      t += short.windowSec * 1000
    }
    expect((await rateLimit(ctx(db), 'share', t)).status).toBe(429)
  })

  it('never blocks a request when the limiter itself fails', async () => {
    expect(await rateLimit(ctx(fakeDb({ broken: true })), 'login')).toBe(null)
  })

  it('creates its table on a database that does not have it yet', async () => {
    const db = fakeDb({ missingTable: true })
    expect(await rateLimit(ctx(db), 'login')).toBe(null)
    expect(db.created).toBe(1)
    expect(db.rows.size).toBe(1)
  })

  it('is off on a local server unless the request names a test bucket', async () => {
    const db = fakeDb()
    const local = { url: 'http://localhost:8788/api/auth/email/login' }
    for (let i = 0; i < 50; i++) expect(await rateLimit(ctx(db, local), 'login')).toBe(null)
    expect(db.rows.size).toBe(0)
    expect(visitorOf(ctx(db, { ...local, headers: { 'X-Rate-Limit-Test': 'bucket-1' } }).request)).toBe('bucket-1')
    // the header means nothing anywhere else
    expect(visitorOf(ctx(db, { headers: { 'X-Rate-Limit-Test': 'bucket-1' } }).request)).toBe('203.0.113.7')
  })

  it('treats an IPv6 /64 as one visitor', () => {
    expect(networkOf('2001:db8:aa:1::5')).toBe('2001:db8:aa:1::/64')
    expect(networkOf('2001:0db8:00aa:0001:ffff:ffff:ffff:ffff')).toBe('2001:db8:aa:1::/64')
    expect(networkOf('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(networkOf('::1')).toBe('0:0:0:0::/64')
    expect(networkOf('203.0.113.7')).toBe('203.0.113.7')
    expect(networkOf(null)).toBe('')
  })

  it('says how long to wait in plain words', () => {
    expect(tooManyMessage(20)).toBe('Too many attempts. Try again in a minute.')
    expect(tooManyMessage(600)).toBe('Too many attempts. Try again in 10 minutes.')
    expect(tooManyMessage(20 * 3600)).toBe('Too many attempts. Try again in 20 hours.')
  })
})
