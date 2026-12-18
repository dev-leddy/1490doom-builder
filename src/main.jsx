import { createRoot } from 'react-dom/client'
import './styles/global.css'
import App from './App'
import { initTheme } from './utils/theme'
import { useBuilderStore } from './store/builderStore'
import { encodeCompany } from './store/builderEncoding'

// Apply stored theme before React mounts to prevent flash
initTheme()

// When a new service worker replaces the one this page loaded with, reload so users get the
// latest version. A first visit has no worker yet: its first one taking over is not an update,
// and reloading then would interrupt a visitor seconds after they arrive.
if ('serviceWorker' in navigator) {
  const hadWorker = !!navigator.serviceWorker.controller
  let reloading = false

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker || reloading) return
    reloading = true
    // A shared company on screen lives only in memory: hand it to the reloaded page (App.jsx)
    try {
      const s = useBuilderStore.getState()
      if (s.viewingShare) sessionStorage.setItem('__pendingShare', encodeCompany(s))
    } catch { /* storage unavailable */ }
    window.location.reload()
  })

  navigator.serviceWorker.ready.then(reg => {
    // If a new SW installed but is waiting (e.g. iOS didn't activate it yet), kick it now.
    if (reg.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' })
    }

    // Force a network check for a newer SW on every load.
    reg.update()

    // If a new SW installs while the page is open, activate it immediately.
    reg.addEventListener('updatefound', () => {
      const next = reg.installing
      if (!next) return
      next.addEventListener('statechange', () => {
        if (next.state === 'installed' && navigator.serviceWorker.controller) {
          next.postMessage({ type: 'SKIP_WAITING' })
        }
      })
    })
  })
}

createRoot(document.getElementById('root')).render(<App />)
