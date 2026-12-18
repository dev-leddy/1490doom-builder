import { createRoot } from 'react-dom/client'
import QuizPage from './QuizPage'

// If quiz.html was served at the root URL (stale service worker bug), redirect to builder
if (window.location.pathname === '/') {
  window.location.replace('/index.html')
} else {
  // When a new service worker replaces the one this page loaded with, reload so users get the
  // latest version. Not on a first visit: that would restart the quiz under the visitor.
  if ('serviceWorker' in navigator) {
    const hadWorker = !!navigator.serviceWorker.controller
    let reloading = false

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadWorker || reloading) return
      reloading = true
      window.location.reload()
    })

    navigator.serviceWorker.ready.then(reg => {
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' })
      }
      reg.update()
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

  createRoot(document.getElementById('quiz-root')).render(<QuizPage />)
}
