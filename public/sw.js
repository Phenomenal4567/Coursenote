// MELNEST Campus Service Worker (v2)
// - Caches only public shell assets and eligible static pages.
// - Never caches /api/*, /admin/*, private responses, or ad-gated downloads.
// - Automatically cleans old/legacy caches on activation and supports Phase 6 Web Push.

const CACHE = 'melnest-campus-shell-v4'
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
    ).catch(() => {})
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
      const keys = await caches.keys().catch(() => [])
      await Promise.allSettled(keys.filter(key => key.startsWith('melnest-campus-shell-') && key !== CACHE).map(key => caches.delete(key)))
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
    return url.origin === self.location.origin && !url.pathname.startsWith('//') && !/^\/(?:api|admin)(?:\/|$)/.test(url.pathname)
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
  const notice = data.notification || data
  const meta = data.notification?.data || data
  const text = (value, fallback) => typeof value === 'string' && value.trim() ? value : fallback
  event.waitUntil(
    (async () => {
      const tag = text(meta.id, '')
      const options = {
        body: text(notice.body, 'Open MELNEST Campus for your latest update.'),
        icon: notice.icon === '/branding/campus/icon-512.png' ? notice.icon : '/branding/campus/icon-192.png',
        badge: '/branding/campus/badge-72.png',
        requireInteraction: data.priority === 'urgent',
        data: { path: studentPath(meta.path || notice.navigate), id: meta.id, category: meta.category, receipt: meta.receipt },
      }
      if (tag) {
        options.tag = tag
        options.renotify = data.priority === 'urgent'
      }
      if (notice.image === '/branding/campus/social.png') {
        options.image = notice.image
      }
      await self.registration.showNotification(text(notice.title, 'MELNEST Campus'), options)
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (meta.id) await signal(meta.id, 'shown', meta.receipt)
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

async function signal(id, signal, receipt) {
  await fetch(receipt ? '/api/campus/push-receipt' : '/api/campus/inbox', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, signal, ...receipt }),
  }).catch(() => {})
}

self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil((async () => {
    try {
      const oldSub = event.oldSubscription
      if (!oldSub) return
      const sub =
        event.newSubscription ||
        (oldSub.options
          ? await self.registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: oldSub.options.applicationServerKey,
            })
          : null)
      if (!sub) return
      await fetch('/api/campus/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sub.toJSON(), previousEndpoint: oldSub.endpoint }),
      })
    } catch {
      /* Foreground reconciliation repairs subscription on next launch. */
    }
  })())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const destination = new URL(studentPath(event.notification.data?.path), self.location.origin)
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = tabs.find(tab => tab.url === destination.href)
      if (open) await open.focus()
      else {
        const tab = tabs.find(client => new URL(client.url).origin === self.location.origin && !new URL(client.url).pathname.startsWith('/admin'))
        const moved = tab && await tab.navigate(destination.href).catch(() => null)
        if (moved) await moved.focus()
        else await self.clients.openWindow(destination.href)
      }
      if (event.notification.data?.id) {
        await signal(event.notification.data.id, 'clicked', event.notification.data.receipt)
      }
    })()
  )
})
