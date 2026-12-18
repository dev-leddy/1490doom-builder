// When this SW replaces an older one, force-navigate any tabs stuck at '/' (old quiz cache
// bug) to the same URL so the new SW can serve the correct index.html.
// Not on a first install: there is no old worker to recover from, and navigating would
// reload a first-time visitor a few seconds after they arrive.
const replacesOlderWorker = !!self.registration.active

self.addEventListener('activate', event => {
  if (!replacesOlderWorker) return
  event.waitUntil(
    self.clients.claim()
      .then(() => self.clients.matchAll({ type: 'window' }))
      .then(clients =>
        Promise.all(
          clients.map(client =>
            new URL(client.url).pathname === '/' ? client.navigate(client.url) : undefined
          )
        )
      )
  )
})
