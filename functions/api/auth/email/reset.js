// POST /api/auth/email/reset
import { randomHex, json } from '../../../_middleware.js'
import { hashPassword } from '../../../lib/crypto.js'
import { rateLimit } from '../../../lib/rateLimit.js'

export async function onRequestPost(context) {
  const { env, request } = context

  const limited = await rateLimit(context, 'reset')
  if (limited) return limited

  let body
  try { body = await request.json() } catch { return json({ error: 'Invalid JSON' }, 400) }

  const { token, password } = body || {}

  if (!token || !password || password.length < 8) {
    return json({ error: 'Invalid request' }, 400)
  }

  const now = Date.now()
  const row = await env.DB.prepare(
    `SELECT user_id FROM password_reset_tokens WHERE token = ? AND expires_at > ?`
  ).bind(token, now).first()

  if (!row) {
    return json({ error: 'Reset link is invalid or has expired' }, 400)
  }

  // Set the new password, sign the account out everywhere, and drop every reset link for it
  // (one-time use). Whoever knew the old password, or was still signed in, is out.
  const passwordHash = await hashPassword(password)
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).bind(passwordHash, row.user_id),
    env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`).bind(row.user_id),
    env.DB.prepare(`DELETE FROM password_reset_tokens WHERE user_id = ?`).bind(row.user_id),
  ])

  // Auto-login: create session
  const sessionId = randomHex(32)
  const expiresAt = now + 30 * 24 * 60 * 60 * 1000
  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`
  ).bind(sessionId, row.user_id, now, expiresAt).run()

  const origin = new URL(request.url)
  const isSecure = origin.protocol === 'https:'
  const cookieFlags = isSecure ? '; Secure' : ''

  const headers = new Headers({ 'Content-Type': 'application/json' })
  headers.append('Set-Cookie', `session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${cookieFlags}`)

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers })
}
