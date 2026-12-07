import { disablePush, syncPush } from '../lib/push-client'
import { markPushAlertActivated, snoozePushAlertForSevenDays } from '../lib/push-prompt-schedule'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { campusFetch } from '../lib/campus-client'
import { campusWorker, getPwaState } from '../lib/pwa'
import { InlinePanelSkeleton } from './PageSkeleton'

type State = 'loading' | 'ios-install' | 'unsupported' | 'setup' | 'off' | 'on' | 'blocked' | 'error'

function detectIosAndStandalone() {
  const pwa = getPwaState()
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  const isIos =
    pwa.isIos ||
    /iPad|iPhone|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isStandalone =
    pwa.isInstalled ||
    (typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone)))
  return { isIos, isStandalone }
}

export default function PushPreferences() {
  const [state, setState] = useState<State>('loading')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [group, setGroup] = useState('No academic profile saved yet')
  const [urgentOnly, setUrgentOnly] = useState(false)
  const [worker, setWorker] = useState<ServiceWorkerRegistration | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const onProfileChanged = () => setReload(n => n + 1)
    window.addEventListener('campus:profile-updated', onProfileChanged)
    return () => window.removeEventListener('campus:profile-updated', onProfileChanged)
  }, [])

  useEffect(() => {
    let active = true
    async function check() {
      const { isIos: ios, isStandalone: standalone } = detectIosAndStandalone()

      if (ios && !standalone) {
        if (active) setState('ios-install')
        return
      }

      if (
        !window.isSecureContext ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        if (active) setState('unsupported')
        return
      }

      const config = await campusFetch<{
        academicGroup?: Record<string, string> | null
        academicGroupLabel?: string | null
        publicKey: string | null
        subscribed: boolean
        preferences?: { urgentOnly?: boolean }
      }>('/api/campus/push')

      if (!active) return
      setGroup(
        config.academicGroupLabel ||
          (config.academicGroup
            ? Object.values(config.academicGroup).filter(Boolean).join(' · ')
            : 'No academic profile saved — receiving university-wide updates')
      )
      setUrgentOnly(Boolean(config.preferences?.urgentOnly))
      if (!config.publicKey) {
        setState('setup')
        return
      }

      const registration = await campusWorker()
      const subscription = await registration.pushManager.getSubscription()
      if (!active) return

      setWorker(registration)
      if (Notification.permission !== 'granted' && config.subscribed) {
        await campusFetch('/api/campus/push', { method: 'DELETE' })
      }
      if (Notification.permission === 'denied') {
        setState('blocked')
      } else if (
        Notification.permission === 'granted' &&
        localStorage.getItem('campus.push.intent') !== 'off' &&
        (subscription || config.subscribed || localStorage.getItem('campus.push.intent') === 'on')
      ) {
        const enabled = await syncPush(registration)
        if (active) setState(enabled ? 'on' : 'off')
      } else {
        setState('off')
      }
    }

    check().catch(() => {
      if (active) setState('error')
    })
    return () => {
      active = false
    }
  }, [reload])

  async function toggle() {
    if (!worker || busy) return
    setBusy(true)
    setMessage('')
    try {
      if (state === 'on') {
        await disablePush(worker)
        snoozePushAlertForSevenDays(window.localStorage)
        setState('off')
        setMessage('Push notifications turned off for this device. We will gently remind you in 7 days in case you want to turn them back on.')
      } else {
        const permission =
          Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
        if (permission !== 'granted') {
          setState(permission === 'denied' ? 'blocked' : 'off')
          return
        }
        await syncPush(worker, true)
        markPushAlertActivated(window.localStorage)
        setState('on')
        setReload(n => n + 1)
        setMessage('Notifications enabled for this device.')
      }
    } catch {
      setMessage('Could not update notifications. Check your browser notification settings and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function updateUrgentOnly(next: boolean) {
    setUrgentOnly(next)
    if (state !== 'on') return
    setBusy(true)
    setMessage('')
    try {
      await campusFetch('/api/campus/push', {
        method: 'PATCH',
        body: JSON.stringify({ urgentOnly: next }),
      })
      localStorage.setItem('campus.push.urgent', next ? '1' : '0')
      setMessage(
        next
          ? 'Updated: only urgent & emergency alerts will push to this device.'
          : 'Updated: all relevant updates for your academic group will push to this device.'
      )
    } catch {
      setUrgentOnly(!next)
      setMessage('Could not save your notification preference.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="campus-panel" aria-label="Device push notifications">
      <h2 style={{ marginTop: 0 }}>Device Push Notifications</h2>

      {state === 'loading' && <InlinePanelSkeleton lines={3} />}

      {state === 'ios-install' && (
        <div>
          <p>
            On iPhone and iPad (iOS / iPadOS 16.4+), Web Push notifications require installing{' '}
            <strong>MELNEST Campus</strong> to your Home Screen first.
          </p>
          <ol className="install-steps">
            <li>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
            <li>Select <strong>Add to Home Screen</strong> and tap <strong>Add</strong>.</li>
            <li>Open <strong>MELNEST Campus</strong> from your Home Screen icon, then return here to tap <strong>Enable Notifications</strong>.</li>
          </ol>
          <p style={{ marginTop: '.75rem' }}>
            <Link href="/install" className="onboarding-btn-secondary">
              View full iOS installation guide →
            </Link>
          </p>
        </div>
      )}

      {state === 'unsupported' && (
        <p className="campus-muted">
          This browser does not support Web Push notifications. Use Chrome, Edge, Firefox, or Safari (installed to Home Screen on iOS 16.4+) for background alerts, or check your{' '}
          <Link href="/notifications">Notification Inbox</Link> anytime.
        </p>
      )}

      {state === 'setup' && (
        <p className="campus-muted">
          Push delivery is not configured on this server yet. All campus announcements and updates remain available in your{' '}
          <Link href="/notifications">Notification Inbox</Link>.
        </p>
      )}

      {state === 'off' && (
        <div style={{ display: 'grid', gap: '.75rem' }}>
          <p style={{ margin: 0 }}>
            Get timely system alerts for examination timetables, assignment deadlines, timetable changes, and emergency announcements for your academic group — even when MELNEST Campus is minimised, closed, or your screen is locked.
          </p>
          <p className="campus-muted" style={{ fontSize: '.84rem', margin: 0 }}>
            Current audience: <strong>{group}</strong>. Changing your academic group in{' '}
            <Link href="/preferences">Academic Preferences</Link> automatically updates what alerts this device receives.
          </p>
          <div>
            <button type="button" className="onboarding-btn-primary" disabled={busy} onClick={() => void toggle()}>
              {busy ? 'Enabling…' : 'Enable Notifications'}
            </button>
          </div>
        </div>
      )}

      {state === 'on' && (
        <div style={{ display: 'grid', gap: '.75rem' }}>
          <p style={{ margin: 0 }}>
            <span className="dash-pill pinned">Active</span> Subscribed to push alerts for{' '}
            <strong>{group}</strong>.
          </p>
          <label className="campus-check-row">
            <input
              type="checkbox"
              checked={urgentOnly}
              disabled={busy}
              onChange={e => void updateUrgentOnly(e.target.checked)}
            />
            <span>Only send push alerts for urgent / emergency announcements (still show all updates in inbox)</span>
          </label>
          <div className="campus-actions">
            <button
              type="button"
              className="onboarding-btn-secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setMessage('')
                try {
                  await campusFetch('/api/campus/push', { action: 'test' })
                  setMessage('Test notification sent! Check your operating system notification banner or tray.')
                } catch (e) {
                  setMessage(e instanceof Error ? e.message : 'Test failed.')
                } finally {
                  setBusy(false)
                }
              }}
            >
              Send Test Notification
            </button>
            <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void toggle()}>
              {busy ? 'Updating…' : 'Turn Off Push'}
            </button>
          </div>
        </div>
      )}

      {state === 'blocked' && (
        <div style={{ display: 'grid', gap: '.65rem' }}>
          <p style={{ margin: 0 }}>
            Notifications are currently blocked for this site in your browser or OS settings. To re-enable them:
          </p>
          <ol className="install-steps">
            <li>Open the site permissions icon in your browser address bar (or device Settings → Apps → Notifications).</li>
            <li>Change Notifications to <strong>Allow</strong>, then click the button below.</li>
          </ol>
          <div>
            <button type="button" className="onboarding-btn-secondary" onClick={() => setReload(n => n + 1)}>
              Check Permission Again
            </button>
          </div>
        </div>
      )}

      {state === 'error' && (
        <div>
          <p className="campus-muted">Could not check notification settings right now.</p>
          <button type="button" className="onboarding-btn-secondary" onClick={() => setReload(n => n + 1)}>
            Retry
          </button>
        </div>
      )}

      {state !== 'loading' && typeof window !== 'undefined' && (
        <details style={{ marginTop: '.65rem' }}>
          <summary style={{ fontSize: '.86rem' }}>Device diagnostics &amp; background delivery tips</summary>
          <div style={{ display: 'grid', gap: '.5rem', marginTop: '.55rem', fontSize: '.84rem', color: 'var(--text2)' }}>
            <p style={{ margin: 0 }}>
              Installed PWA: <strong>{detectIosAndStandalone().isStandalone ? 'Yes' : 'No (Browser tab)'}</strong> ·
              Permission: <strong>{window.Notification?.permission || 'unavailable'}</strong> ·
              Service Worker: <strong>{worker?.active ? 'Active' : 'Pending'}</strong> ·
              Server Sync: <strong>{state === 'on' ? 'Verified' : 'Inactive'}</strong>
            </p>
            <p style={{ margin: 0 }}>
              Academic targeting: <strong>{group}</strong> · <Link href="/preferences">Change group</Link>
            </p>
            <p style={{ margin: 0 }}>
              Last verified sync: <code>{localStorage.getItem('campus.push.verified') || 'None'}</code>
            </p>
            <div className="campus-actions">
              <button
                type="button"
                className="onboarding-btn-secondary"
                disabled={busy}
                onClick={() => {
                  setState('loading')
                  setReload(n => n + 1)
                }}
              >
                Refresh Status
              </button>
              {worker && Notification.permission === 'granted' && (
                <button
                  type="button"
                  className="onboarding-btn-secondary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true)
                    try {
                      await syncPush(worker, true)
                      setState('on')
                      setMessage('Subscription repaired and synchronized.')
                    } catch {
                      setMessage('Repair failed. Check connectivity and try again.')
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  Repair Subscription
                </button>
              )}
            </div>
            <p style={{ margin: 0, fontSize: '.8rem', color: 'var(--text3)' }}>
              <strong>Background &amp; Lock Screen tips:</strong> Allow Lock Screen alerts and disable Focus / Do Not Disturb suppression for your browser or installed PWA. On Android devices with aggressive battery savers, allow unrestricted background data/activity and reopen the app if force-stopped.
            </p>
          </div>
        </details>
      )}
      {message && (
        <p role="status" style={{ marginTop: '.75rem', fontSize: '.86rem', color: 'var(--accent2)', fontWeight: 600 }}>
          {message}
        </p>
      )}
    </section>
  )
}
