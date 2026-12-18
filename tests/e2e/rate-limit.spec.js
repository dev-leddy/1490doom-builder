import { test, expect } from '@playwright/test'

// The local server is not rate limited (every test signs up from the same address) unless a
// request names its own bucket with X-Rate-Limit-Test. These run the real counters in the
// local database. Limits: functions/lib/rateLimit.js.
const bucket = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`

test.describe('rate limits', () => {
  test('sign-in: 20 tries in ten minutes, then 429 until the window passes', async ({ request }) => {
    const headers = { 'X-Rate-Limit-Test': bucket() }
    const attempt = () => request.post('/api/auth/email/login', { headers, data: { email: 'nobody@example.com', password: 'wrong-password' } })
    for (let i = 0; i < 20; i++) expect((await attempt()).status()).toBe(401)
    const blocked = await attempt()
    expect(blocked.status()).toBe(429)
    expect(Number(blocked.headers()['retry-after'])).toBeGreaterThan(0)
    expect((await blocked.json()).error).toMatch(/^Too many attempts\. Try again in/)
    // someone else is not affected
    const other = await request.post('/api/auth/email/login', { headers: { 'X-Rate-Limit-Test': bucket() }, data: { email: 'nobody@example.com', password: 'wrong-password' } })
    expect(other.status()).toBe(401)
  })

  test('short links: 30 in ten minutes', async ({ request }) => {
    const headers = { 'X-Rate-Limit-Test': bucket() }
    const encoded = Buffer.from('_|Rate%20Limit%20Co|3|0:0:-:-:-:-:1:-:-:-:-:-:-:-').toString('base64').replace(/=/g, '')
    for (let i = 0; i < 30; i++) expect((await request.post('/api/s', { headers, data: { encoded } })).status()).toBe(200)
    expect((await request.post('/api/s', { headers, data: { encoded } })).status()).toBe(429)
  })

  test('password reset emails: 5 an hour', async ({ request }) => {
    const headers = { 'X-Rate-Limit-Test': bucket() }
    for (let i = 0; i < 5; i++) expect((await request.post('/api/auth/email/forgot', { headers, data: { email: 'nobody@example.com' } })).status()).toBe(200)
    expect((await request.post('/api/auth/email/forgot', { headers, data: { email: 'nobody@example.com' } })).status()).toBe(429)
  })
})
