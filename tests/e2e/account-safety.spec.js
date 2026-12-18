import { test, expect } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const wrangler = fileURLToPath(new URL('../../node_modules/wrangler/bin/wrangler.js', import.meta.url))

// Run SQL on the LOCAL database the test backend uses (never production). It can be busy
// while the backend writes for other tests, so try a few times.
function localDb(sql) {
  let r
  for (let i = 0; i < 4; i++) {
    r = spawnSync(process.execPath, [wrangler, 'd1', 'execute', 'doom-builder', '--local', '--json', '--command', sql], { encoding: 'utf8' })
    if (r.status === 0) return JSON.parse(r.stdout)[0].results
  }
  throw new Error(r.stderr || r.stdout)
}

const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`
const json = data => ({ data, headers: { 'Content-Type': 'application/json' } })

test.describe('account safety', () => {
  test('a password reset signs the account out everywhere and retires the old password', async ({ playwright, baseURL }) => {
    const email = `e2e-reset-${unique()}@example.com`
    const device = () => playwright.request.newContext({ baseURL })
    const [phone, laptop, visitor] = [await device(), await device(), await device()]

    // signed in on two devices
    expect((await phone.post('/api/auth/email/register', json({ email, username: 'Resetter', password: 'old-password-1' }))).status()).toBe(200)
    expect((await laptop.post('/api/auth/email/login', json({ email, password: 'not-the-password' }))).status()).toBe(401)
    expect((await laptop.post('/api/auth/email/login', json({ email, password: 'old-password-1' }))).status()).toBe(200)
    const me = await (await phone.get('/api/auth/me')).json()
    expect(me.id).toMatch(/^[\w-]+$/)
    expect((await laptop.get('/api/auth/me')).status()).toBe(200)

    // a reset link, as the email would carry it (written straight to the local database: no email is sent)
    const token = `e2e${unique().replace(/[^a-z0-9]/g, '')}`
    const spare = `${token}b`
    const now = Date.now()
    localDb(`INSERT INTO password_reset_tokens (token, user_id, created_at, expires_at) VALUES ('${token}', '${me.id}', ${now}, ${now + 3600_000}), ('${spare}', '${me.id}', ${now}, ${now + 3600_000})`)

    expect((await visitor.post('/api/auth/email/reset', json({ token, password: 'new-password-2' }))).status()).toBe(200)

    // both devices are signed out; whoever reset is signed in
    expect((await phone.get('/api/auth/me')).status()).toBe(401)
    expect((await laptop.get('/api/auth/me')).status()).toBe(401)
    expect((await visitor.get('/api/auth/me')).status()).toBe(200)
    // the old password and every reset link for the account are dead
    expect((await phone.post('/api/auth/email/login', json({ email, password: 'old-password-1' }))).status()).toBe(401)
    expect((await laptop.post('/api/auth/email/reset', json({ token, password: 'again-password-3' }))).status()).toBe(400)
    expect((await laptop.post('/api/auth/email/reset', json({ token: spare, password: 'again-password-3' }))).status()).toBe(400)
    expect((await phone.post('/api/auth/email/login', json({ email, password: 'new-password-2' }))).status()).toBe(200)

    // signing out ends that session
    expect((await phone.post('/api/auth/logout')).status()).toBe(200)
    expect((await phone.get('/api/auth/me')).status()).toBe(401)
  })

  test('a company or game too large to be real is refused; a normal one saves', async ({ playwright, baseURL }) => {
    const user = await playwright.request.newContext({ baseURL })
    expect((await user.post('/api/auth/email/register', json({ email: `e2e-size-${unique()}@example.com`, username: 'Sizer', password: 'password123' }))).status()).toBe(200)

    const id = `e2e-${unique()}`
    const slots = [{ type: 'Fighter', weapon1: 'Light Weapon', weapon2: null, consumable: null, climbing: null, ip: [], isCaptain: true, notes: [] }]
    const company = notes => ({ id, name: 'Size Co', mode: 'standard', data: { companyId: id, companyName: 'Size Co', companyMode: 'standard', mark: '', ipLimit: 3, slots: [{ ...slots[0], notes }] } })

    expect((await user.post('/api/companies', json(company([{ title: 'Oath', body: 'x'.repeat(5_000) }])))).status()).toBe(200)
    // just over the limit (read and measured), and far over it (refused by its declared size)
    for (const size of [1_100_000, 2_500_000]) {
      const res = await user.post('/api/companies', json(company([{ title: 'Oath', body: 'x'.repeat(size) }])))
      expect(res.status()).toBe(413)
      expect((await res.json()).error).toMatch(/too large/i)
    }
    expect((await user.post('/api/companies', json({ ...company([]), name: 'n'.repeat(500) }))).status()).toBe(400)
    // the stored company is still the normal one
    const stored = (await (await user.get('/api/companies')).json()).companies.find(c => c.id === id)
    expect(stored.data.slots[0].notes[0].body).toHaveLength(5_000)

    expect((await user.put(`/api/games/${id}`, json({ data: { active: true, round: 1, warriors: [] } }))).status()).toBe(200)
    expect((await user.put(`/api/games/${id}`, json({ data: { active: true, round: 1, warriors: [], pad: 'x'.repeat(1_100_000) } }))).status()).toBe(413)
    expect((await (await user.get(`/api/games/${id}`)).json()).data.pad).toBeUndefined()
  })
})
