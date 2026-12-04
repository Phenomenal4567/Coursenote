// MELNEST Campus Service Worker (v2)
// - Caches only public shell assets and eligible static pages.
// - Never caches /api/*, /admin/*, private responses, or ad-gated downloads.
// - Automatically cleans old/legacy caches on activation and supports Phase 6 Web Push.

const CACHE = 'melnest-campus-shell-v2'
const MAX_DYNAMIC_ENTRIES = 80
const SHELL = [
  '/offline.html',
  '/manifest.webmanifest',
  '/branding/campus/icon-192.png',
  '/branding/campus/mark-light.png',
  '/branding/campus/mark-dark.png',
  '/branding/campus/favicon-32.png',
  '/branding/campus/badge-72.png',
]
const ELIGIBLE_OFFLINE_PAGES = new Set(['/exam', '/about', '/install', '/more', '/preferences'])

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache =>
      Promise.allSettled(SHELL.map(asset => cache.add(new Request(asset, { cache: 'reload' }))))
    )
  )
})

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting())
  }
})

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))
      await self.clients.claim()
    })()
  )
})

async function storePublic(cache, request, response) {
  if (!response || !response.ok || response.redirected || response.type === 'opaque') return
  const cc = response.headers.get('cache-control') || ''
  if (/no-store|private/i.test(cc)) return
  await cache.put(request, response.clone())
  const keys = await cache.keys()
  if (keys.length > MAX_DYNAMIC_ENTRIES) {
    const expendable = keys.filter(key => !SHELL.includes(new URL(key.url).pathname))
    const excess = keys.length - MAX_DYNAMIC_ENTRIES
    await Promise.all(expendable.slice(0, excess).map(key => cache.delete(key)))
  }
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Strictly bypass API routes, admin routes, and download endpoints
  if (/^\/(?:api|admin)(?:\/|$)/.test(url.pathname)) return

  // HTML page navigations: network-first, falling back to eligible cached page or /offline.html
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE)
        const isEligible = ELIGIBLE_OFFLINE_PAGES.has(url.pathname) && !url.search
        try {
          const response = await fetch(request)
          if (isEligible) await storePublic(cache, request, response)
          return response
        } catch {
          if (isEligible) {
            const cached = await cache.match(request)
            if (cached) return cached
          }
          return (await cache.match('/offline.html')) || Response.error()
        }
      })()
    )
    return
  }

  // Immutable static assets & branding icons: cache-first with bounded storage
  if (
    SHELL.includes(url.pathname) ||
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/branding/campus/')
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE)
        const cached = await cache.match(request)
        if (cached) return cached
        const response = await fetch(request)
        await storePublic(cache, request, response)
        return response
      })()
    )
  }
})

// ─── PHASE 6 WEB PUSH ARCHITECTURE (READY FOR VAPID SUBSCRIPTIONS) ───────────

function studentPath(value) {
  try {
    const url = new URL(value || '/notifications', self.location.origin)
    return url.origin === self.location.origin && !/^\/(?:api|admin)(?:\/|$)/.test(url.pathname)
      ? url.pathname + url.search + url.hash
      : '/notifications'
  } catch {
    return '/notifications'
  }
}

self.addEventListener('push', event => {
  let data = {}
  try {
    data = event.data?.json() || {}
  } catch {
    /* Non-JSON push payloads fallback gracefully. */
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(data.title || 'MELNEST Campus', {
        body: data.body || 'Open MELNEST Campus for your latest update.',
        tag: data.id || 'melnest-campus-update',
        icon: data.icon?.startsWith('/branding/campus/') ? data.icon : '/branding/campus/icon-192.png',
        badge: '/branding/campus/badge-72.png',
        requireInteraction: data.priority === 'urgent',
        data: { path: studentPath(data.path), id: data.id },
      })
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      tabs.forEach(tab => tab.postMessage({ type: 'CAMPUS_INBOX_CHANGED' }))
      if ('setAppBadge' in self.navigator) {
        try {
          const status = await fetch('/api/campus/inbox?summary=1', { cache: 'no-store' })
          if (status.ok) await self.navigator.setAppBadge((await status.json()).unread || 0)
        } catch {
          /* Notification display remains resilient offline. */
        }
      }
    })()
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const destination = new URL(studentPath(event.notification.data?.path), self.location.origin)
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = tabs.find(tab => tab.url === destination.href)
      if (open) await open.focus()
      else await self.clients.openWindow(destination.href)
      if (event.notification.data?.id) {
        await fetch('/api/campus/inbox', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: event.notification.data.id }),
        }).catch(() => {})
      }
    })()
  )
})
