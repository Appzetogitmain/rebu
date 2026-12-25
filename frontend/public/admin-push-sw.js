// Shows admin panel notifications, also while the panel is closed.
// The server sends { data: { title, body, url, tag } } through Firebase.
self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data.json().data || {}
  } catch {
    // Not ours: still show something, browsers require it.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'REBU admin', {
      body: data.body || '',
      icon: '/rebu_logo.jpeg',
      tag: data.tag || undefined,
      renotify: !!data.tag,
      data: { url: data.url || '/admin' },
    }),
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/admin', self.location.origin)
  if (url.origin !== self.location.origin) return
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const tab = tabs.find(t => new URL(t.url).pathname.startsWith('/admin'))
      if (!tab) return self.clients.openWindow(url.href)
      await tab.focus()
      tab.postMessage({ type: 'admin-open', path: url.pathname })
    })(),
  )
})
