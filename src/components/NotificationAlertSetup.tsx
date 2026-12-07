import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { campusFetch } from '../lib/campus-client'
import { syncPush } from '../lib/push-client'
import { campusWorker, getPwaState } from '../lib/pwa'
import { readLocalProfile } from './OnboardingWizard'
import {
  evaluatePushPromptEligibility,
  markPushAlertActivated,
  readPushAlertSchedule,
  snoozePushAlertForSevenDays,
  writePushAlertSchedule,
  type PushPromptKind,
} from '../lib/push-prompt-schedule'

type ViewMode = 'hidden' | 'ready' | 'ios-install' | 'blocked' | 'activated'

function detectIosNotInstalled(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const pwa = getPwaState()
  const ua = navigator.userAgent || ''
  const isIos =
    pwa.isIos ||
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const isStandalone =
    pwa.isInstalled ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  return isIos && !isStandalone
}

export default function NotificationAlertSetup() {
  const { pathname } = useRouter()
  const [viewMode, setViewMode] = useState<ViewMode>('hidden')
  const [promptKind, setPromptKind] = useState<PushPromptKind>('initial-setup')
  const [daysSinceFirst, setDaysSinceFirst] = useState(0)
  const [groupLabel, setGroupLabel] = useState('')
  const [urgentOnly, setUrgentOnly] = useState(false)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [testStatus, setTestStatus] = useState('')
  const [snoozeToast, setSnoozeToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isExcludedAutoRoute =
    pathname.startsWith('/admin') ||
    pathname === '/notifications' ||
    pathname === '/preferences' ||
    pathname === '/install'

  const evaluateAndOpen = useCallback(
    async (manualTrigger = false) => {
      if (typeof window === 'undefined') return
      if (!manualTrigger && isExcludedAutoRoute) return
      if (pathname.startsWith('/admin')) return

      setErrorMsg('')
      setTestStatus('')

      // Ensure firstSeenAt is recorded on first visit so 7-day tracking works even if onboarding was skipped
      const existingRaw = window.localStorage.getItem('melnest.push-alert-setup.v1')
      const schedule = readPushAlertSchedule(window.localStorage)
      if (!existingRaw) {
        writePushAlertSchedule(schedule, window.localStorage)
      }

      const localProfile = readLocalProfile()

      // Handle iOS Safari (before Add to Home Screen)
      if (detectIosNotInstalled()) {
        const eligibility = evaluatePushPromptEligibility(schedule, false)
        if (!manualTrigger) {
          if (!eligibility.due) return
          if (!localProfile && eligibility.kind !== 'seven-day-reminder') return
        }
        setPromptKind(eligibility.kind)
        setDaysSinceFirst(eligibility.daysSinceFirstPrompt)
        setViewMode('ios-install')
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

      try {
        const config = await campusFetch<{
          publicKey: string | null
          subscribed: boolean
          academicGroup?: Record<string, string> | null
          academicGroupLabel?: string | null
          preferences?: { urgentOnly?: boolean }
        }>('/api/campus/push')

        if (!config.publicKey) return

        const resolvedLabel =
          config.academicGroupLabel ||
          (config.academicGroup
            ? Object.values(config.academicGroup).filter(Boolean).join(' · ')
            : '')
        setGroupLabel(resolvedLabel)
        if (typeof config.preferences?.urgentOnly === 'boolean') {
          setUrgentOnly(config.preferences.urgentOnly)
        }

        const reg = await campusWorker()
        const browserSub = await reg.pushManager.getSubscription()
        const isSubscribed =
          Notification.permission === 'granted' &&
          Boolean(browserSub) &&
          Boolean(config.subscribed) &&
          window.localStorage.getItem('campus.push.intent') !== 'off'

        if (isSubscribed) {
          markPushAlertActivated(window.localStorage)
          if (!manualTrigger) setViewMode('hidden')
          return
        }

        const eligibility = evaluatePushPromptEligibility(schedule, false)
        const hasAcademicProfile = Boolean(localProfile || config.academicGroup)

        if (!manualTrigger) {
          if (!eligibility.due) return
          // Wait until onboarding is completed before auto-popping first-time setup,
          // unless 7+ days have elapsed without notifications turned on.
          if (!hasAcademicProfile && eligibility.kind !== 'seven-day-reminder') return
        }

        setPromptKind(eligibility.kind)
        setDaysSinceFirst(eligibility.daysSinceFirstPrompt)

        if (Notification.permission === 'denied') {
          setViewMode('blocked')
        } else {
          setViewMode('ready')
        }
      } catch {
        /* Network offline or temporary error — fail silently */
      }
    },
    [isExcludedAutoRoute, pathname]
  )

  // Automatic check after mount / route change (slight delay so onboarding / page transitions settle cleanly)
  useEffect(() => {
    if (isExcludedAutoRoute) {
      setViewMode('hidden')
      return
    }
    const timer = setTimeout(() => {
      void evaluateAndOpen(false)
    }, 550)
    return () => clearTimeout(timer)
  }, [evaluateAndOpen, isExcludedAutoRoute])

  // Open immediately after onboarding finishes or when user clicks any "Enable Notifications" trigger
  useEffect(() => {
    const onProfileSaved = () => {
      setTimeout(() => {
        void evaluateAndOpen(false)
      }, 450)
    }
    const onManualOpen = () => {
      void evaluateAndOpen(true)
    }
    window.addEventListener('campus:profile-updated', onProfileSaved)
    window.addEventListener('campus:open-alert-setup', onManualOpen)
    return () => {
      window.removeEventListener('campus:profile-updated', onProfileSaved)
      window.removeEventListener('campus:open-alert-setup', onManualOpen)
    }
  }, [evaluateAndOpen])

  // Escape key dismisses with 7-day snooze
  useEffect(() => {
    if (viewMode === 'hidden') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (viewMode === 'activated') setViewMode('hidden')
        else handleRemindLater()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode])

  function handleRemindLater() {
    snoozePushAlertForSevenDays(window.localStorage)
    setViewMode('hidden')
    setSnoozeToast('Reminder set — we’ll remind you in 7 days if notifications are still off.')
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setSnoozeToast(''), 4200)
  }

  async function handleEnableAlerts() {
    if (busy) return
    setBusy(true)
    setErrorMsg('')
    try {
      const permission =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission()

      if (permission === 'denied') {
        setViewMode('blocked')
        return
      }
      if (permission !== 'granted') {
        setErrorMsg('Please allow notifications in the browser prompt to receive class alerts.')
        return
      }

      window.localStorage.setItem('campus.push.urgent', urgentOnly ? '1' : '0')
      const reg = await campusWorker()
      await syncPush(reg, true)
      if (urgentOnly) {
        await campusFetch('/api/campus/push', {
          method: 'PATCH',
          body: JSON.stringify({ urgentOnly: true }),
        }).catch(() => {})
      }

      markPushAlertActivated(window.localStorage)
      setViewMode('activated')
    } catch (e) {
      setErrorMsg(
        e instanceof Error
          ? e.message
          : 'Could not activate notifications. Check your browser settings and try again.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleSendTestAlert() {
    if (busy) return
    setBusy(true)
    setTestStatus('')
    try {
      await campusFetch('/api/campus/push', { action: 'test' })
      setTestStatus('Test notification sent! Check your device notification banner or tray.')
    } catch (e) {
      setTestStatus(e instanceof Error ? e.message : 'Could not send test notification.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {snoozeToast && (
        <div className="campus-toast" role="status" aria-live="polite" data-testid="push-snooze-toast">
          {snoozeToast}
        </div>
      )}

      {viewMode !== 'hidden' && (
        <div
          className="modal-overlay alert-setup-overlay"
          style={{ display: 'flex' }}
          onClick={e => {
            if (e.target === e.currentTarget) {
              if (viewMode === 'activated') setViewMode('hidden')
              else handleRemindLater()
            }
          }}
        >
          <div
            className="alert-setup-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="push-alert-setup-title"
            data-testid="push-alert-setup-modal"
            data-prompt-kind={promptKind}
          >
            <div className="alert-setup-top">
              {viewMode === 'activated' ? (
                <span className="alert-setup-pill active">✅ Alerts Enabled</span>
              ) : promptKind === 'seven-day-reminder' ? (
                <span className="alert-setup-pill reminder" data-testid="push-alert-reminder-pill">
                  ⏰ 7-Day Reminder · Alerts Off
                </span>
              ) : (
                <span className="alert-setup-pill">🔔 Campus Alert Setup</span>
              )}

              <button
                type="button"
                className="alert-setup-close"
                aria-label={viewMode === 'activated' ? 'Close dialog' : 'Remind me in 7 days'}
                onClick={() => {
                  if (viewMode === 'activated') setViewMode('hidden')
                  else handleRemindLater()
                }}
              >
                ✕
              </button>
            </div>

            {viewMode === 'ready' && (
              <>
                <h2 id="push-alert-setup-title" className="alert-setup-title">
                  {promptKind === 'seven-day-reminder'
                    ? 'You haven’t turned on notifications yet'
                    : 'Enable Class & Deadline Notifications'}
                </h2>

                <p className="alert-setup-desc">
                  {promptKind === 'seven-day-reminder'
                    ? `It’s been ${daysSinceFirst >= 7 ? `${daysSinceFirst} days` : 'a week'} and notifications are still off on this device. Turn them on now so you don’t miss assignment submissions, test dates, or urgent faculty updates.`
                    : 'Receive real-time system alerts for assignment submissions, test dates, practicals, and urgent announcements — even when MELNEST Campus is closed.'}
                </p>

                <div className="alert-setup-cohort">
                  <span>🎓</span>
                  <div>
                    <span className="alert-setup-cohort-label">Scoped to your academic group</span>
                    <strong>{groupLabel || 'Your selected College, Department & Level'}</strong>
                  </div>
                </div>

                <div className="alert-setup-modes" role="radiogroup" aria-label="Notification alert preference">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!urgentOnly}
                    className={`alert-mode-card${!urgentOnly ? ' selected' : ''}`}
                    onClick={() => setUrgentOnly(false)}
                  >
                    <div className="alert-mode-radio" aria-hidden="true" />
                    <div>
                      <strong>
                        All Class Updates &amp; Deadlines{' '}
                        <span className="alert-mode-tag">Recommended</span>
                      </strong>
                      <span>Assignments, tests, lab practicals, materials &amp; announcements for your level.</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={urgentOnly}
                    className={`alert-mode-card${urgentOnly ? ' selected' : ''}`}
                    onClick={() => setUrgentOnly(true)}
                  >
                    <div className="alert-mode-radio" aria-hidden="true" />
                    <div>
                      <strong>Urgent &amp; Emergency Alerts Only</strong>
                      <span>Only critical examination changes and high-priority notices.</span>
                    </div>
                  </button>
                </div>

                {errorMsg && (
                  <p className="alert-setup-error" role="alert">
                    {errorMsg}
                  </p>
                )}

                <div className="alert-setup-actions">
                  <button
                    type="button"
                    className="onboarding-btn-primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    disabled={busy}
                    onClick={() => void handleEnableAlerts()}
                    data-testid="push-alert-enable-btn"
                  >
                    {busy
                      ? 'Activating Notifications…'
                      : promptKind === 'seven-day-reminder'
                      ? 'Turn On Notifications Now'
                      : 'Enable Notifications'}
                  </button>

                  <button
                    type="button"
                    className="onboarding-btn-secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    disabled={busy}
                    onClick={handleRemindLater}
                    data-testid="push-alert-snooze-btn"
                  >
                    Remind me in 7 days
                  </button>
                </div>
              </>
            )}

            {viewMode === 'ios-install' && (
              <>
                <h2 id="push-alert-setup-title" className="alert-setup-title">
                  {promptKind === 'seven-day-reminder'
                    ? 'You haven’t enabled iPhone alerts yet'
                    : 'Set Up Campus Alerts on iPhone / iPad'}
                </h2>
                <p className="alert-setup-desc">
                  Apple requires adding <strong>MELNEST Campus</strong> to your Home Screen before background notifications can be turned on:
                </p>
                <ol className="install-steps" style={{ margin: '0 0 .5rem' }}>
                  <li>Tap <strong>Share</strong> in Safari&apos;s toolbar.</li>
                  <li>Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</li>
                  <li>Open <strong>MELNEST Campus</strong> from your Home Screen and tap <strong>Enable Notifications</strong>.</li>
                </ol>
                <div className="alert-setup-actions">
                  <Link
                    href="/install"
                    className="onboarding-btn-primary"
                    style={{ width: '100%', justifyContent: 'center', textDecoration: 'none' }}
                    onClick={() => setViewMode('hidden')}
                  >
                    Open iOS Setup Guide
                  </Link>
                  <button
                    type="button"
                    className="onboarding-btn-secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={handleRemindLater}
                    data-testid="push-alert-snooze-btn"
                  >
                    Remind me in 7 days
                  </button>
                </div>
              </>
            )}

            {viewMode === 'blocked' && (
              <>
                <h2 id="push-alert-setup-title" className="alert-setup-title">
                  Notifications are blocked in your browser
                </h2>
                <p className="alert-setup-desc">
                  You haven&apos;t turned on notifications because browser permission is currently set to <strong>Block</strong>. To receive class deadlines and announcements:
                </p>
                <ol className="install-steps" style={{ margin: '0 0 .5rem' }}>
                  <li>Tap the <strong>lock / site settings icon</strong> next to your browser&apos;s address bar.</li>
                  <li>Change <strong>Notifications</strong> from <em>Block</em> to <strong>Allow</strong>.</li>
                  <li>Tap <strong>Try Again</strong> below.</li>
                </ol>
                <div className="alert-setup-actions">
                  <button
                    type="button"
                    className="onboarding-btn-primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    disabled={busy}
                    onClick={() => void handleEnableAlerts()}
                  >
                    {busy ? 'Checking…' : 'Try Again'}
                  </button>
                  <button
                    type="button"
                    className="onboarding-btn-secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={handleRemindLater}
                    data-testid="push-alert-snooze-btn"
                  >
                    Remind me in 7 days
                  </button>
                </div>
              </>
            )}

            {viewMode === 'activated' && (
              <>
                <h2 id="push-alert-setup-title" className="alert-setup-title">
                  Notifications Activated!
                </h2>
                <p className="alert-setup-desc">
                  This device is now set up to receive{' '}
                  <strong>{urgentOnly ? 'urgent & emergency' : 'all class & deadline'}</strong> alerts for{' '}
                  <strong>{groupLabel || 'your academic group'}</strong>.
                </p>
                {testStatus && (
                  <p className="alert-setup-test-msg" role="status">
                    {testStatus}
                  </p>
                )}
                <div className="alert-setup-actions">
                  <button
                    type="button"
                    className="onboarding-btn-primary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={() => setViewMode('hidden')}
                    data-testid="push-alert-done-btn"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    className="onboarding-btn-secondary"
                    style={{ width: '100%', justifyContent: 'center' }}
                    disabled={busy}
                    onClick={() => void handleSendTestAlert()}
                  >
                    {busy ? 'Sending…' : 'Send a Test Alert'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
