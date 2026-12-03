// Version the cache when shell assets change. Keep private pages, files and API data online-only.
const CACHE = 'melnest-campus-shell-1'
const SHELL = ['/offline.html', '/branding/campus/icon-192.png']
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)))
})
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith('melnest-campus-shell-') && key !== CACHE).map(key => caches.delete(key)))
    await self.clients.claim()
  })())
})
async function storePublic(cache, request, response) {
  if (!response.ok || response.redirected || /no-store|private/i.test(response.headers.get('cache-control') || '')) return
  await cache.put(request,response.clone())
  const keys = await cache.keys()
  const expendable = keys.filter(key => !SHELL.includes(new URL(key.url).pathname))
  await Promise.all(expendable.slice(0,Math.max(0,keys.length-70)).map(key => cache.delete(key)))
}
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || /^\/(?:api|admin)(?:\/|$)/.test(url.pathname)) return
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const exam = url.pathname === '/exam' && !url.search
      try {
        const response = await fetch(request)
        if (exam) await storePublic(cache,request,response)
        return response
      } catch {
        return exam && await cache.match(request) || await cache.match('/offline.html') || Response.error()
      }
    })())
  } else if (SHELL.includes(url.pathname) || url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/branding/campus/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const previous = await cache.match(request)
      if (previous) return previous
      const response = await fetch(request)
      await storePublic(cache,request,response)
      return response
    })())
  }
})
function studentPath(value) {
  try {
    const url = new URL(value || '/notifications',self.location.origin)
    return url.origin === self.location.origin && !/^\/(?:api|admin)(?:\/|$)/.test(url.pathname)
      ? url.pathname+url.search+url.hash : '/notifications'
  } catch { return '/notifications' }
}
self.addEventListener('push', event => {
  let data = {}
  try { data = event.data?.json() || {} } catch { /* Older push payloads have no JSON. */ }
  event.waitUntil((async () => {
    await self.registration.showNotification(data.title || 'MELNEST Campus',{
      body:data.body || 'Open your campus notifications.',
      tag:data.id,icon: data.icon?.startsWith('/branding/campus/') ? data.icon : SHELL[1],
      data:{ path:studentPath(data.path),id:data.id },
    })
    const tabs = await self.clients.matchAll({type:'window',includeUncontrolled:true})
    tabs.forEach(tab=>tab.postMessage({type:'CAMPUS_INBOX_CHANGED'}))
    if ('setAppBadge' in self.navigator) {
      try {
        const status = await fetch('/api/campus/inbox?summary=1',{cache:'no-store'})
        if (status.ok) await self.navigator.setAppBadge((await status.json()).unread || 0)
      } catch { /* Notification display works offline. */ }
    }
  })())
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  const destination = new URL(studentPath(event.notification.data?.path),self.location.origin)
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({type:'window',includeUncontrolled:true})
    const open = tabs.find(tab=>tab.url===destination.href)
    if (open) await open.focus()
    else await self.clients.openWindow(destination.href)
    if (event.notification.data?.id) {
      await fetch('/api/campus/inbox',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:event.notification.data.id})}).catch(()=>{})
    }
  })())
})
