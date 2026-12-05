import { campusFetch } from './campus-client'

export type PushConfig = {
  publicKey: string | null
  subscribed: boolean
  preferences?: { urgentOnly?: boolean }
}

async function withSubscriptionLock<T>(operation: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request('campus-push-subscription', operation) : operation()
}

export function disablePush(reg: ServiceWorkerRegistration) {
  return withSubscriptionLock(async () => {
    await campusFetch('/api/campus/push', { method: 'DELETE' })
    localStorage.setItem('campus.push.intent', 'off')
    const sub = await reg.pushManager.getSubscription()
    if (sub) await sub.unsubscribe()
  })
}

export function syncPush(reg: ServiceWorkerRegistration, explicit = false) {
  return withSubscriptionLock(async () => {
    if (!explicit && localStorage.getItem('campus.push.intent') === 'off') return false
    const config = await campusFetch<PushConfig>('/api/campus/push')
    await syncCurrentSubscription(reg, config)
    return true
  })
}

async function syncCurrentSubscription(reg: ServiceWorkerRegistration, config: PushConfig) {
  if (!config.publicKey || Notification.permission !== 'granted') throw new Error('Push permission or configuration missing.')
  const key = Uint8Array.from(atob(config.publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  let sub = await reg.pushManager.getSubscription()
  const oldKey = sub?.options.applicationServerKey
  if (sub && (!config.subscribed || (sub.expirationTime && sub.expirationTime <= Date.now()) ||
      (oldKey && (oldKey.byteLength !== key.length || new Uint8Array(oldKey).some((b, i) => b !== key[i]))))) {
    await sub.unsubscribe()
    sub = null
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const urgentOnly = config.subscribed ? !!config.preferences?.urgentOnly : localStorage.getItem('campus.push.urgent') === '1'
  await campusFetch('/api/campus/push', { ...sub.toJSON(), preferences: { urgentOnly } })
  localStorage.setItem('campus.push.urgent', urgentOnly ? '1' : '0')
  localStorage.setItem('campus.push.intent', 'on')
  localStorage.setItem('campus.push.verified', new Date().toISOString())
}

export async function reconcilePush() {
  if (['/notifications','/preferences'].includes(location.pathname) || location.pathname.startsWith('/admin') || !('Notification' in window) ||
      !('serviceWorker' in navigator) || !('PushManager' in window) ||
      localStorage.getItem('campus.push.intent') === 'off') return
  if (Notification.permission !== 'granted') {
    if (localStorage.getItem('campus.push.intent') === 'on') {
      const config = await campusFetch<PushConfig>('/api/campus/push')
      if (config.subscribed) await campusFetch('/api/campus/push', { method: 'DELETE' })
    }
    return
  }
  const reg = await navigator.serviceWorker.ready
  const config = await campusFetch<PushConfig>('/api/campus/push')
  if (config.subscribed || await reg.pushManager.getSubscription() || localStorage.getItem('campus.push.intent') === 'on')
    await syncPush(reg)
}
