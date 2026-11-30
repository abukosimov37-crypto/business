// Push-уведомления (подключается в сервис-воркер приложения через workbox importScripts).
// Сервер присылает JSON: { title, body, url, tag }.
self.addEventListener('push', (event) => {
  let d = {}
  try {
    d = event.data ? event.data.json() : {}
  } catch {
    d = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(d.title || 'NYXO', {
      body: d.body || '',
      tag: d.tag || undefined,
      renotify: !!d.tag,
      icon: '/icon-192.png',
      badge: '/favicon-64.png',
      data: { url: d.url || '/' },
    }),
  )
})

// Нажали на уведомление — открываем нужный раздел приложения (или переключаемся на уже открытое)
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      for (const c of list) {
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          await c.focus()
          if ('navigate' in c) await c.navigate(url).catch(() => {})
          return
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})
