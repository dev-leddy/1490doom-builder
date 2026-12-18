// Rate limits for the endpoints anyone can call: sign-up, sign-in, password reset and
// short share links. Counted per visitor (their network address) in D1, in fixed windows.
// Generous on purpose: a player, or a game shop's shared Wi-Fi, should never meet one.

const MIN = 60
const HOUR = 60 * MIN
const DAY = 24 * HOUR

// action → [{ limit, windowSec }]; every rule must pass
export const LIMITS = {
  share:    [{ limit: 30, windowSec: 10 * MIN }, { limit: 200, windowSec: DAY }],
  register: [{ limit: 10, windowSec: HOUR }, { limit: 30, windowSec: DAY }],
  login:    [{ limit: 20, windowSec: 10 * MIN }],
  forgot:   [{ limit: 5, windowSec: HOUR }],
  reset:    [{ limit: 10, windowSec: HOUR }],
}

const CREATE = `CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)`

// One statement: start a new window when the old one has run out, otherwise count up
const BUMP = `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
  ON CONFLICT(key) DO UPDATE SET
    count = CASE WHEN rate_limits.window_start + ?3 <= ?2 THEN 1 ELSE rate_limits.count + 1 END,
    window_start = CASE WHEN rate_limits.window_start + ?3 <= ?2 THEN ?2 ELSE rate_limits.window_start END
  RETURNING count, window_start`

// An IPv6 visitor usually has a whole /64 to themselves, so the first four groups identify them
export function networkOf(ip) {
  if (!ip || !ip.includes(':')) return ip || ''
  const [head, tail = ''] = ip.toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':') + '::/64'
}

// Who is asking. Local development is not limited (every e2e test signs up from one address),
// unless a request names a bucket of its own, which is how the limiter itself is tested.
export function visitorOf(request) {
  const host = new URL(request.url).hostname
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') {
    return request.headers.get('X-Rate-Limit-Test') || null
  }
  return networkOf(request.headers.get('CF-Connecting-IP')) || 'unknown'
}

async function bump(db, key, windowMs, now) {
  const run = () => db.prepare(BUMP).bind(key, now, windowMs).first()
  try {
    return await run()
  } catch (err) {
    // a database from before this table existed (migration 010): make it and carry on
    if (!/no such table/i.test(String(err?.message || err))) throw err
    await db.prepare(CREATE).run()
    return run()
  }
}

// Resolves to a 429 response when the visitor is over a limit for this action, otherwise null.
// A failure of the limiter itself never blocks the request.
export async function rateLimit(context, action, now = Date.now()) {
  const visitor = visitorOf(context.request)
  if (!visitor) return null
  const db = context.env.DB
  try {
    for (const { limit, windowSec } of LIMITS[action]) {
      const windowMs = windowSec * 1000
      const row = await bump(db, `${action}:${windowSec}:${visitor}`, windowMs, now)
      if (row && row.count > limit) {
        const retryAfter = Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000))
        return new Response(JSON.stringify({ error: tooManyMessage(retryAfter) }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': String(retryAfter) },
        })
      }
    }
    // now and then, clear out windows that ended more than a day ago
    if (Math.random() < 0.02) {
      const sweep = db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now - 2 * DAY * 1000).run().catch(() => {})
      context.waitUntil?.(sweep)
    }
  } catch (err) {
    console.warn('[rate-limit] skipped:', err)
  }
  return null
}

export function tooManyMessage(retryAfterSec) {
  const minutes = Math.ceil(retryAfterSec / 60)
  const wait = minutes >= 90 ? `${Math.round(minutes / 60)} hours` : minutes > 1 ? `${minutes} minutes` : 'a minute'
  return `Too many attempts. Try again in ${wait}.`
}
