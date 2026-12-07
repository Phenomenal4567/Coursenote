import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { campusWorker } from '../lib/pwa'
import { campusFetch } from '../lib/campus-client'
import {
  evaluatePushPromptEligibility,
  markPushAlertActivated,
  openPushAlertSetupModal,
  readPushAlertSchedule,
  snoozePushAlertForSevenDays,
  type PushPromptKind,
} from '../lib/push-prompt-schedule'

export default function PushOptInBanner() {
  const [mode, setMode] = useState<'hidden' | 'prompt' | 'ios-install'>('hidden')
  const [promptKind, setPromptKind] = useState<PushPromptKind>('initial-setup')

  const inspect = useCallback(async () => {
    const schedule = readPushAlertSchedule(window.localStorage)

    const ua = navigator.userAgent || ''
    const isIos =
      /iPad|iPhone|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone)

    if (isIos && !isStandalone) {
      const eligibility = evaluatePushPromptEligibility(schedule, false)
      if (!eligibility.due) {
        setMode('hidden')
        return
      }
      setPromptKind(eligibility.kind)
      setMode('ios-install')
      return
    }

    if (
      !window.isSecureContext ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      setMode('hidden')
      return
    }

    try {
      const config = await campusFetch<{ publicKey: string | null; subscribed: boolean }>('/api/campus/push')
      if (!config.publicKey) {
        setMode('hidden')
        return
      }

      const reg = await campusWorker()
      const existing = await reg.pushManager.getSubscription()
      const isSubscribed =
        Notification.permission === 'granted' &&
        Boolean(existing) &&
        Boolean(config.subscribed) &&
        window.localStorage.getItem('campus.push.intent') !== 'off'

      if (isSubscribed) {
        markPushAlertActivated(window.localStorage)
        setMode('hidden')
        return
      }

      const eligibility = evaluatePushPromptEligibility(schedule, false)
      if (!eligibility.due) {
        setMode('hidden')
        return
      }

      setPromptKind(eligibility.kind)
      setMode('prompt')
    } catch {
      /* Ignore transient network errors */
    }
  }, [])

  useEffect(() => {
    void inspect()
    const onStateChange = () => {
      void inspect()
    }
    window.addEventListener('campus:push-alert-state', onStateChange)
    window.addEventListener('campus:profile-updated', onStateChange)
    return () => {
      window.removeEventListener('campus:push-alert-state', onStateChange)
      window.removeEventListener('campus:profile-updated', onStateChange)
    }
  }, [inspect])

  function dismissForSevenDays() {
    snoozePushAlertForSevenDays(window.localStorage)
    setMode('hidden')
  }

  if (mode === 'hidden') return null

  if (mode === 'ios-install') {
    return (
      <section
        className="ads-toggle-card"
        aria-label="iOS push notification setup"
        style={{ marginBottom: '1rem' }}
        data-testid="push-optin-banner"
      >
        <div>
          <strong style={{ display: 'block', marginBottom: '.2rem' }}>
            {promptKind === 'seven-day-reminder'
              ? '⏰ Reminder: You haven’t enabled iPhone alerts yet'
              : '🔔 Get campus alerts on iPhone / iPad'}
          </strong>
          <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
            Tap <strong>Share → Add to Home Screen</strong> in Safari, then open MELNEST Campus from your Home Screen to enable background notifications.
          </p>
        </div>
        <div className="campus-actions">
          <Link href="/install" className="onboarding-btn-primary">
            How to Install
          </Link>
          <button type="button" className="onboarding-btn-secondary" onClick={dismissForSevenDays}>
            Remind me in 7 days
          </button>
        </div>
      </section>
    )
  }

  return (
    <section
      className="ads-toggle-card"
      aria-label="Enable push notifications"
      style={{ marginBottom: '1rem' }}
      data-testid="push-optin-banner"
    >
      <div>
        <strong style={{ display: 'block', marginBottom: '.2rem' }}>
          {promptKind === 'seven-day-reminder'
            ? '⏰ Reminder: You haven’t turned on notifications yet'
            : '🔔 Set up instant class & deadline alerts'}
        </strong>
        <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
          {promptKind === 'seven-day-reminder'
            ? 'Notifications are still off on this device. Turn them on now so you don’t miss assignment submissions, test dates, or urgent updates for your class.'
            : 'Get examination timetables, assignment deadlines, and emergency announcements for your department & level — even when the app is closed.'}
        </p>
      </div>
      <div className="campus-actions">
        <button
          type="button"
          className="onboarding-btn-primary"
          onClick={openPushAlertSetupModal}
          data-testid="push-banner-open-setup"
        >
          {promptKind === 'seven-day-reminder' ? 'Turn On Notifications' : 'Enable Notifications'}
        </button>
        <button type="button" className="onboarding-btn-secondary" onClick={dismissForSevenDays}>
          Remind me in 7 days
        </button>
      </div>
    </section>
  )
}
