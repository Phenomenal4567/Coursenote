import { useEffect, useState } from 'react'
import Link from 'next/link'
import { campusFetch } from '../lib/campus-client'

const DISMISS_KEY = 'melnest.push-prompt-dismissed-until'
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const out = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) out[i] = rawData.charCodeAt(i)
  return out
}

export default function PushOptInBanner() {
  const [mode, setMode] = useState<'hidden' | 'prompt' | 'ios-install' | 'done'>('hidden')
  const [publicKey, setPublicKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')

  useEffect(() => {
    let active = true
    async function inspect() {
      try {
        const until = Number(localStorage.getItem(DISMISS_KEY) || 0)
        if (until > Date.now()) return
      } catch {}

      const ua = navigator.userAgent || ''
      const isIos =
        /iPad|iPhone|iPod/i.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      const isStandalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone)

      if (isIos && !isStandalone) {
        if (active) setMode('ios-install')
        return
      }

      if (
        !window.isSecureContext ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        return
      }

      if (Notification.permission === 'denied') return

      const config = await campusFetch<{ publicKey: string | null; subscribed: boolean }>('/api/campus/push')
      if (!active || !config.publicKey) return

      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const reg = await navigator.serviceWorker.ready
      const existing = await reg.pushManager.getSubscription()
      if (!active) return

      if (Notification.permission === 'granted' && existing && config.subscribed) return

      setPublicKey(config.publicKey)
      setMode('prompt')
    }

    inspect().catch(() => {})
    return () => {
      active = false
    }
  }, [])

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + DISMISS_MS))
    } catch {}
    setMode('hidden')
  }

  async function enablePush() {
    if (busy || !publicKey) return
    setBusy(true)
    setFeedback('')
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setFeedback(
          permission === 'denied'
            ? 'Notifications were blocked. You can allow them anytime in browser site settings.'
            : 'Permission dismissed. You can enable notifications anytime from Settings.'
        )
        return
      }

      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const reg = await navigator.serviceWorker.ready
      const existing = await reg.pushManager.getSubscription()
      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
        }))

      await campusFetch('/api/campus/push', {
        method: 'POST',
        body: JSON.stringify({ ...sub.toJSON(), preferences: { urgentOnly: false } }),
      })

      setMode('done')
    } catch {
      setFeedback('Could not enable push notifications right now. Try again from the Notifications page.')
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'hidden') return null

  if (mode === 'done') {
    return (
      <div className="unlock-banner show" style={{ margin: '0 0 1rem' }} role="status">
        <span>
          🔔 Push notifications enabled! You&apos;ll receive campus alerts for your academic group even when MELNEST Campus is closed.
        </span>
      </div>
    )
  }

  if (mode === 'ios-install') {
    return (
      <section className="ads-toggle-card" aria-label="iOS push notification setup" style={{ marginBottom: '1rem' }}>
        <div>
          <strong style={{ display: 'block', marginBottom: '.2rem' }}>
            🔔 Get campus alerts on iPhone / iPad
          </strong>
          <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
            Tap <strong>Share → Add to Home Screen</strong> in Safari, then open MELNEST Campus from your Home Screen to enable background notifications.
          </p>
        </div>
        <div className="campus-actions">
          <Link href="/install" className="onboarding-btn-primary">
            How to Install
          </Link>
          <button type="button" className="onboarding-btn-secondary" onClick={dismiss}>
            Not now
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="ads-toggle-card" aria-label="Enable push notifications" style={{ marginBottom: '1rem' }}>
      <div>
        <strong style={{ display: 'block', marginBottom: '.2rem' }}>
          🔔 Stay ahead with instant campus alerts
        </strong>
        <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
          Get examination timetables, assignment deadlines, and emergency announcements for your department — even when the app is closed.
        </p>
        {feedback && (
          <p role="status" style={{ margin: '.4rem 0 0', fontSize: '.82rem', color: 'var(--accent2)' }}>
            {feedback}
          </p>
        )}
      </div>
      <div className="campus-actions">
        <button type="button" className="onboarding-btn-primary" disabled={busy} onClick={() => void enablePush()}>
          {busy ? 'Enabling…' : 'Enable Notifications'}
        </button>
        <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={dismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
