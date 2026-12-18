// ── Auth Store ────────────────────────────────────────────────────────────────
// Tracks the current authenticated user.
// status: 'loading' | 'authed' | 'guest'

import { create } from 'zustand'

// Asking again after a check that got no answer (offline, server error): on reconnecting,
// and on a timer that backs off
const RETRY_MS = [5_000, 15_000, 60_000]
let retryTimer = null
let retryCount = 0
let listening = false

export const useAuthStore = create((set, get) => ({
  user: null,
  status: 'loading',

  fetchMe: async () => {
    clearTimeout(retryTimer)
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' })
      if (res.ok) {
        const user = await res.json()
        retryCount = 0
        set({ user, status: 'authed' })
        return
      }
      // The server says there is no session: signed out
      if (res.status === 401 || res.status === 403) {
        retryCount = 0
        set({ user: null, status: 'guest' })
        return
      }
    } catch { /* no answer: handled below */ }
    // No answer either way. Someone who was signed in stays signed in (their edits keep
    // queueing for the cloud); otherwise show the guest view for now. Ask again shortly.
    if (!get().user) set({ status: 'guest' })
    retryTimer = setTimeout(() => get().fetchMe(), RETRY_MS[Math.min(retryCount++, RETRY_MS.length - 1)])
    if (!listening && typeof window !== 'undefined') {
      listening = true
      window.addEventListener('online', () => get().fetchMe())
    }
  },

  logout: async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' })
    } catch { /* ignore */ }
    clearTimeout(retryTimer)
    set({ user: null, status: 'guest' })
  },

  // Resolves to null on success, or an error message to show
  updateDisplayName: async (displayName) => {
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ displayName }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return data.error || 'Could not save the name'
      set(state => ({ user: state.user ? { ...state.user, username: data.username } : state.user }))
      return null
    } catch {
      return 'Could not save the name (offline?)'
    }
  },

  updateAvatar: async (avatarKey) => {
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ avatar: avatarKey }),
      })
      if (res.ok) {
        set(state => ({ user: state.user ? { ...state.user, avatar_url: avatarKey } : state.user }))
      }
    } catch { /* ignore */ }
  },
}))
