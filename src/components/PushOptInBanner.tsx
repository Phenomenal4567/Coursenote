import { useEffect, useState } from 'react'
import { campusWorker } from '../lib/pwa'
import Link from 'next/link'
import { campusFetch } from '../lib/campus-client'

const DISMISS_KEY = 'melnest.push-prompt-dismissed-until'
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000

export default function PushOptInBanner() {
  const [mode, setMode] = useState<'hidden' | 'prompt' | 'ios-install'>('hidden')

  useEffect(() => {
    let active = true
    async function inspect() {
      try {
        const until = Number(localStorage.getItem(DISMISS_KEY) || 0)
        if (until > Date.now() || localStorage.getItem('campus.push.intent') === 'off') return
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

      const reg = await campusWorker()
      const existing = await reg.pushManager.getSubscription()
      if (!active) return

      if (Notification.permission === 'granted' && existing && config.subscribed) return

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

  if (mode === 'hidden') return null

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
      </div>
      <div className="campus-actions">
        <Link href="/notifications" className="onboarding-btn-primary">Notification settings</Link>
        <button type="button" className="onboarding-btn-secondary" onClick={dismiss}>
          Not now
        </button>
      </div>
    </section>
  )
}
