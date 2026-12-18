import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useAuthStore } from '../../src/store/authStore.js'

const answer = (status, body = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const me = { id: 'u1', username: 'Aldric' }

describe('who is signed in', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    useAuthStore.setState({ user: null, status: 'loading' })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('a session answer signs in; "no session" signs out', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(answer(200, me)).mockResolvedValueOnce(answer(401)))
    await useAuthStore.getState().fetchMe()
    expect(useAuthStore.getState()).toMatchObject({ user: me, status: 'authed' })
    await useAuthStore.getState().fetchMe()
    expect(useAuthStore.getState()).toMatchObject({ user: null, status: 'guest' })
  })

  it('a check that gets no answer does not sign a player out (it used to, and edits stopped saving)', async () => {
    useAuthStore.setState({ user: me, status: 'authed' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(answer(503)))
    await useAuthStore.getState().fetchMe()
    expect(useAuthStore.getState()).toMatchObject({ user: me, status: 'authed' })
    await useAuthStore.getState().fetchMe()
    expect(useAuthStore.getState()).toMatchObject({ user: me, status: 'authed' })
  })

  it('asks again by itself after a check that got no answer', async () => {
    // (a real answer first: the wait before a retry grows with each check that got none)
    const fetch = vi.fn().mockResolvedValueOnce(answer(401)).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(answer(200, me))
    vi.stubGlobal('fetch', fetch)
    await useAuthStore.getState().fetchMe()
    await useAuthStore.getState().fetchMe()
    // nobody known yet: the guest view for now
    expect(useAuthStore.getState()).toMatchObject({ user: null, status: 'guest' })
    await vi.advanceTimersByTimeAsync(4_900)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(200)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(useAuthStore.getState()).toMatchObject({ user: me, status: 'authed' })
    // and stops asking once it has an answer
    await vi.advanceTimersByTimeAsync(120_000)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('signing out stops the retries', async () => {
    useAuthStore.setState({ user: me, status: 'authed' })
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(answer(200))
    vi.stubGlobal('fetch', fetch)
    await useAuthStore.getState().fetchMe()
    await useAuthStore.getState().logout()
    expect(useAuthStore.getState()).toMatchObject({ user: null, status: 'guest' })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(fetch).toHaveBeenCalledTimes(2) // the check and the logout call, no retry after
  })
})
