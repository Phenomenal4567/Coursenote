import { FormEvent, useEffect, useRef, useState } from 'react'
import AdminShell from '../../components/AdminShell'
import AudienceGroups from '../../components/AudienceGroups'
import AdminSkeleton from '../../components/AdminSkeleton'
import { useConfirm } from '../../components/ConfirmDialog'
import { adminPage, type Audience } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import { formatLagosDateTime, lagosInputToISO } from '../../lib/agenda'
import { noticeTypes } from '../../lib/notice-types'
import { describeAudienceGroups } from '../../lib/targeting'
import type { AcademicCatalogue } from '../../lib/academics'
import { campusWorker } from '../../lib/pwa'
import { syncPush } from '../../lib/push-client'

export const getServerSideProps = adminPage

const defaults = {
  title: '',
  body: '',
  kind: noticeTypes[0] as string,
  priority: 'normal' as 'low' | 'normal' | 'important' | 'urgent',
  path: '/notifications',
  icon: '',
  image: '',
  publish_at: '',
  expires_at: '',
  device_id: '',
}

type History = {
  id: string
  event_key: string
  kind: string
  priority?: 'low' | 'normal' | 'important' | 'urgent'
  title: string
  body?: string
  path?: string
  publish_at: string
  expires_at?: string | null
  expanded_at: string | null
  device_id?: string | null
  audiences?: Audience[]
}

type Stats = {
  notice_id: string
  targeted?: number
  accepted: number
  failed: number
  expired?: number
  remaining: number
  attempts: number
  read_count: number
  temporary?: number
  shown?: number
  clicked?: number
  last_failure: number | null
  failure_reasons?: string[]
}

type Overview = {
  totalNotices: number
  totalTargeted: number
  totalAttempts: number
  totalAccepted: number
  totalFailed: number
  totalExpired: number
  totalReads: number
  totalDisplayed: number
  totalClicked: number
}

type SubscribedDeviceItem = {
  device: string
  shortId: string
  academicLabel: string
  urgentOnly: boolean
  updatedAt: string
}

type FailureItem = {
  code: number
  reason: string
  count: number
}

export default function NotificationCentre() {
  const { data, error, reload } = useCampus<{
    items: History[]
    stats: Stats[]
    subscriptions: number
    subscribedDevices?: number
    totalRegisteredSubscriptions?: number
    urgentOnlySubscriptions?: number
    expiredSubscriptions?: number
    subscribedDeviceList?: SubscribedDeviceItem[]
    failureBreakdown?: FailureItem[]
    overview?: Overview
    configured: boolean
    channel?: string
    migrationRequired?: boolean
  }>('/api/admin/notifications')
  const { data: catalogue } = useCampus<AcademicCatalogue>('/api/academics')
  const { confirm, confirmDialog } = useConfirm()

  const [form, setForm] = useState(defaults)
  const [audiences, setAudiences] = useState<Audience[]>([{ university_id: 'lasustech' }])
  const [preview, setPreview] = useState(false)
  const [estimatedSubs, setEstimatedSubs] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)
  const [selectedTestDevice, setSelectedTestDevice] = useState('')
  const [browserSubActive, setBrowserSubActive] = useState(false)
  const request = useRef('')

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) return
    campusFetch<{ subscribed: boolean }>('/api/campus/push')
      .then(c => setBrowserSubActive(Boolean(c.subscribed && Notification.permission === 'granted')))
      .catch(() => {})
  }, [])

  function edit(key: keyof typeof defaults, value: string) {
    setForm(f => ({ ...f, [key]: value }))
    setPreview(false)
    setEstimatedSubs(null)
    request.current = ''
  }

  const hasSpecificAudienceUnit = audiences.some(
    g => Boolean(g.college_id || g.department_id || g.programme_id || g.level)
  )

  const audienceSummary = form.device_id
    ? `Single anonymous device (${form.device_id.slice(0, 10)}…)`
    : audiences.length
    ? hasSpecificAudienceUnit
      ? describeAudienceGroups(audiences, catalogue || undefined)
      : 'Select a College, Department, or Level below'
    : 'All students (Campus-wide broadcast)'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setFeedback(null)

    if (!form.device_id && audiences.length > 0 && !hasSpecificAudienceUnit) {
      setFeedback({
        text: 'Select at least a College, Department, or Level to isolate this notification, or switch to "Campus-Wide Broadcast (Everyone)".',
        kind: 'err',
      })
      return
    }

    if (!preview) {
      setBusy(true)
      try {
        const est = await campusFetch<{ estimatedSubscriptions: number }>('/api/admin/notifications', {
          method: 'POST',
          body: JSON.stringify({
            action: 'estimate',
            priority: form.priority,
            audiences,
            device_id: form.device_id || undefined,
          }),
        })
        setEstimatedSubs(est.estimatedSubscriptions)
      } catch {
        setEstimatedSubs(null)
      } finally {
        setBusy(false)
        setPreview(true)
      }
      return
    }

    setBusy(true)
    try {
      request.current ||= crypto.randomUUID()
      await campusFetch('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          expires_at: form.expires_at ? lagosInputToISO(form.expires_at) : null,
          publish_at: form.publish_at ? lagosInputToISO(form.publish_at) : null,
          audiences,
          requestId: request.current,
        }),
      })
      setFeedback({
        text: form.publish_at
          ? 'Notification scheduled cleanly in Africa/Lagos (WAT).'
          : 'Notification published and Web Push dispatch executed.',
        kind: 'ok',
      })
      setForm(defaults)
      setAudiences([{ university_id: 'lasustech' }])
      setPreview(false)
      setEstimatedSubs(null)
      request.current = ''
      reload()
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Could not publish notification.',
        kind: 'err',
      })
    } finally {
      setBusy(false)
    }
  }

  async function runAction(body: Record<string, string>) {
    if (body.action === 'cancel') {
      const ok = await confirm({
        title: 'Cancel Scheduled Notification',
        message: 'Remove this scheduled notification before it is dispatched to student devices?',
        confirmLabel: 'Cancel Notification',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setFeedback(null)
    try {
      const result = await campusFetch<{ retried?: number }>('/api/admin/notifications', body)
      setFeedback({
        text:
          body.action === 'test'
            ? 'System test push dispatched to the selected device.'
            : body.action === 'cancel'
            ? 'Scheduled notification cancelled.'
            : `${result.retried ?? 0} eligible failed delivery attempt(s) requeued and dispatched.`,
        kind: 'ok',
      })
      reload()
    } catch (e) {
      setFeedback({ text: e instanceof Error ? e.message : 'Request failed.', kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  async function testThisBrowser() {
    setBusy(true)
    setFeedback(null)
    try {
      if (
        typeof window === 'undefined' ||
        !window.isSecureContext ||
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        throw new Error('This browser context does not support Web Push notifications.')
      }
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
      if (perm !== 'granted') {
        throw new Error('Notification permission was not granted in this browser.')
      }
      const reg = await campusWorker()
      await syncPush(reg, true)
      setBrowserSubActive(true)
      await campusFetch('/api/campus/push', { action: 'test' })
      setFeedback({
        text: 'Live OS test notification dispatched to this browser! Check your system notification banner/tray.',
        kind: 'ok',
      })
      reload()
    } catch (e) {
      setFeedback({ text: e instanceof Error ? e.message : 'Could not send browser test notification.', kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  async function dispatch() {
    setBusy(true)
    setFeedback(null)
    try {
      const result = await campusFetch<{ configured: boolean; attempted: number }>('/api/admin/dispatch', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setFeedback({
        text: result.configured
          ? `Processed pending queue (${result.attempted} delivery attempt${result.attempted === 1 ? '' : 's'} executed).`
          : 'Configure VAPID environment variables to enable Web Push delivery.',
        kind: result.configured ? 'ok' : 'err',
      })
      reload()
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : 'Dispatch failed.', kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  const activeSubs = data?.subscriptions ?? 0
  const totalRegistered = data?.totalRegisteredSubscriptions ?? activeSubs
  const expiredSubs = data?.expiredSubscriptions ?? data?.overview?.totalExpired ?? 0

  return (
    <AdminShell
      title="Notification Centre & Push Diagnostics"
      subtitle="Broadcast or target academic groups, monitor real-time Web Push provider delivery, and run live device diagnostics."
      actions={
        <button
          type="button"
          className="onboarding-btn-secondary"
          disabled={busy || !data?.configured}
          onClick={() => void dispatch()}
        >
          Process Delivery Queue
        </button>
      }
    >
      {confirmDialog}

      {data?.migrationRequired && (
        <div className="admin-banner warn" role="status">
          <strong>Database migration pending:</strong> Apply <code>prisma/campus-notifications.sql</code> in Supabase SQL Editor to enable persistent notifications and push diagnostics.
        </div>
      )}

      {data && !data.configured && (
        <div className="admin-banner warn" role="status">
          <strong>Web Push awaiting VAPID keys:</strong> Set <code>VAPID_PUBLIC_KEY</code>, <code>VAPID_PRIVATE_KEY</code>, and <code>VAPID_SUBJECT</code> in your environment to activate OS background push delivery.
        </div>
      )}

      {(error || feedback) && (
        <div className={`admin-banner ${error || feedback?.kind === 'err' ? 'error' : 'success'}`} role="status">
          {feedback?.text || error}
        </div>
      )}

      {!data && !error ? (
        <AdminSkeleton cards={8} rows={3} />
      ) : (
        <>
          {/* Complete 8-Card Diagnostics Grid */}
          <section className="ads-admin-grid" aria-label="Push notification diagnostics">
            <div className="ads-stat-card">
              <div className="ads-stat-label">Total Registered</div>
              <div className="ads-stat-value">{totalRegistered}</div>
              <div className="ads-stat-sub">Active + retired endpoints</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Active Subscriptions</div>
              <div className="ads-stat-value">{activeSubs}</div>
              <div className="ads-stat-sub">
                {data?.urgentOnlySubscriptions ? `${data.urgentOnlySubscriptions} urgent-only` : 'All updates enabled'}
              </div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Invalid / Expired</div>
              <div className="ads-stat-value">{expiredSubs}</div>
              <div className="ads-stat-sub">Auto-cleaned on 404 / 410</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Targeted Recipients</div>
              <div className="ads-stat-value">{data?.overview?.totalTargeted ?? 0}</div>
              <div className="ads-stat-sub">Across recent dispatches</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Push Service Accepted</div>
              <div className="ads-stat-value">{data?.overview?.totalAccepted ?? 0}</div>
              <div className="ads-stat-sub">HTTP 201/202 provider ack</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Failed Submissions</div>
              <div className="ads-stat-value">{data?.overview?.totalFailed ?? 0}</div>
              <div className="ads-stat-sub">{data?.overview?.totalAttempts ?? 0} total attempts</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Device Displayed / Clicked</div>
              <div className="ads-stat-value">
                {data?.overview?.totalDisplayed ?? 0} / {data?.overview?.totalClicked ?? 0}
              </div>
              <div className="ads-stat-sub">Signed SW receipts</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">In-App Inbox Reads</div>
              <div className="ads-stat-value">{data?.overview?.totalReads ?? 0}</div>
              <div className="ads-stat-sub">Channel: {data?.channel || 'default'}</div>
            </div>
          </section>

          {/* Live Test Notification Diagnostics Card */}
          <section className="campus-panel" aria-label="Test push notification tools">
            <div className="admin-section-header">
              <div>
                <h2 style={{ margin: 0 }}>Test Push Notification Delivery</h2>
                <p className="campus-muted" style={{ margin: '.2rem 0 0', fontSize: '.84rem' }}>
                  Verify end-to-end VAPID encryption, push service acceptance, service worker wakeup, and OS banner presentation.
                </p>
              </div>
              <span className={`dash-pill ${data?.configured ? 'pinned' : 'upcoming'}`}>
                {data?.configured ? 'VAPID Configured' : 'VAPID Unconfigured'}
              </span>
            </div>

            <div className="admin-toolbar" style={{ marginTop: '.75rem' }}>
              <button
                type="button"
                className="onboarding-btn-primary"
                disabled={busy || !data?.configured}
                onClick={() => void testThisBrowser()}
              >
                {browserSubActive ? 'Send Test Push to This Browser' : 'Subscribe & Test This Browser'}
              </button>

              {(data?.subscribedDeviceList?.length || 0) > 0 && (
                <>
                  <select
                    value={selectedTestDevice}
                    aria-label="Select a subscribed device to test"
                    onChange={e => setSelectedTestDevice(e.target.value)}
                    style={{ flex: '1 1 260px' }}
                  >
                    <option value="">Select subscribed student device ({data!.subscribedDeviceList!.length})…</option>
                    {data!.subscribedDeviceList!.map(dev => (
                      <option key={dev.device} value={dev.device}>
                        {dev.shortId} — {dev.academicLabel}{dev.urgentOnly ? ' (Urgent only)' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="onboarding-btn-secondary"
                    disabled={busy || !selectedTestDevice || !data?.configured}
                    onClick={() => void runAction({ action: 'test', device_id: selectedTestDevice })}
                  >
                    Test Selected Device
                  </button>
                </>
              )}
            </div>

            {(data?.failureBreakdown?.length || 0) > 0 && (
              <div className="ads-task-editor" style={{ marginTop: '.85rem' }}>
                <strong style={{ fontSize: '.85rem' }}>Recorded Failure Reasons Breakdown</strong>
                <div style={{ display: 'grid', gap: '.35rem', fontSize: '.83rem' }}>
                  {data!.failureBreakdown!.map(f => (
                    <div key={f.code} style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem' }}>
                      <span>{f.reason}</span>
                      <strong>{f.count}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className="campus-grid">
            {/* Composer */}
            <section className="campus-panel">
              <h2 style={{ marginTop: 0 }}>Compose Notification</h2>
              <p className="campus-muted" style={{ fontSize: '.84rem', marginTop: 0 }}>
                Target specific colleges, departments, and levels or broadcast university-wide. Scheduled times use <strong>Africa/Lagos (WAT)</strong>.
              </p>

              <form onSubmit={submit} style={{ display: 'grid', gap: '.85rem' }}>
                <div className="form-grid">
                  <label className="campus-field">
                    <span>Category *</span>
                    <select value={form.kind} onChange={e => edit('kind', e.target.value)}>
                      {noticeTypes.map(type => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="campus-field">
                    <span>Priority *</span>
                    <select value={form.priority} onChange={e => edit('priority', e.target.value)}>
                      <option value="low">Low</option>
                      <option value="normal">Normal</option>
                      <option value="important">Important (High push urgency)</option>
                      <option value="urgent">Urgent / Emergency</option>
                    </select>
                  </label>
                </div>

                <label className="campus-field">
                  <span>Title *</span>
                  <input
                    type="text"
                    value={form.title}
                    required
                    maxLength={160}
                    placeholder="e.g. Second Semester Examination Timetable Released"
                    onChange={e => edit('title', e.target.value)}
                  />
                </label>

                <label className="campus-field">
                  <span>Message *</span>
                  <textarea
                    rows={4}
                    value={form.body}
                    required
                    maxLength={1000}
                    placeholder="Write a concise, actionable update for students…"
                    onChange={e => edit('body', e.target.value)}
                  />
                </label>

                <div className="form-grid">
                  <label className="campus-field">
                    <span>Destination Page</span>
                    <input
                      type="text"
                      value={form.path}
                      placeholder="/notifications, /agenda, /materials…"
                      onChange={e => edit('path', e.target.value)}
                    />
                  </label>

                  <label className="campus-field">
                    <span>Notification Icon</span>
                    <select value={form.icon} onChange={e => edit('icon', e.target.value)}>
                      <option value="">Standard Campus icon (192px)</option>
                      <option value="/branding/campus/icon-512.png">High-res Campus icon (512px)</option>
                    </select>
                  </label>
                </div>

                <div className="form-grid">
                  <label className="campus-field">
                    <span>Schedule Delivery (WAT, optional)</span>
                    <input
                      type="datetime-local"
                      value={form.publish_at}
                      onChange={e => edit('publish_at', e.target.value)}
                    />
                  </label>

                  <label className="campus-field">
                    <span>Expiry Time (WAT{form.kind === 'Examination reminder' ? ' *' : ', optional'})</span>
                    <input
                      type="datetime-local"
                      required={form.kind === 'Examination reminder'}
                      value={form.expires_at}
                      onChange={e => edit('expires_at', e.target.value)}
                    />
                  </label>
                </div>

                <label className="campus-field">
                  <span>Rich Banner Image (optional)</span>
                  <select value={form.image} onChange={e => edit('image', e.target.value)}>
                    <option value="">None</option>
                    <option value="/branding/campus/social.png">MELNEST Campus Banner</option>
                  </select>
                </label>

                <AudienceGroups
                  value={audiences}
                  strictByDefault
                  onChange={a => {
                    setAudiences(a)
                    setPreview(false)
                    setEstimatedSubs(null)
                    request.current = ''
                  }}
                />

                {!audiences.length && (
                  <label className="campus-field">
                    <span>Single Anonymous Device Hash (optional, 64-char hex)</span>
                    <input
                      type="text"
                      value={form.device_id}
                      onChange={e => edit('device_id', e.target.value)}
                      pattern="[a-f0-9]{64}"
                      placeholder="Leave blank to broadcast to Everyone"
                    />
                  </label>
                )}

                {preview && (
                  <section className="ads-task-editor" aria-label="Notification preview and audience confirmation">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap' }}>
                      <strong>Preview &amp; Audience Check</strong>
                      <span className={`dash-pill ${form.priority === 'urgent' ? 'upcoming' : 'pinned'}`}>
                        {form.kind} · {form.priority}
                      </span>
                    </div>
                    <h3 style={{ margin: '.2rem 0' }}>{form.title}</h3>
                    <p style={{ margin: 0, fontSize: '.88rem' }}>{form.body}</p>
                    <p style={{ margin: '.25rem 0 0', fontSize: '.82rem', color: 'var(--text2)' }}>
                      <strong>Target audience:</strong> {audienceSummary}
                      {estimatedSubs !== null && (
                        <> · <strong>{estimatedSubs}</strong> active push subscription{estimatedSubs === 1 ? '' : 's'} match</>
                      )}
                    </p>
                    <p style={{ margin: 0, fontSize: '.82rem', color: 'var(--text2)' }}>
                      <strong>Delivery:</strong>{' '}
                      {form.publish_at ? formatLagosDateTime(lagosInputToISO(form.publish_at)) : 'Immediate'} ·{' '}
                      <strong>Opens:</strong> <code>{form.path || '/notifications'}</code>
                    </p>
                  </section>
                )}

                <div className="campus-actions">
                  <button type="submit" className="onboarding-btn-primary" disabled={busy}>
                    {busy ? 'Working…' : preview ? 'Confirm & Publish Notification' : 'Preview & Check Audience'}
                  </button>
                  {preview && (
                    <button
                      type="button"
                      className="onboarding-btn-secondary"
                      onClick={() => setPreview(false)}
                    >
                      Edit Draft
                    </button>
                  )}
                </div>
              </form>
            </section>

            {/* Dispatch History */}
            <section className="campus-panel">
              <div className="admin-section-header" style={{ marginBottom: '.85rem' }}>
                <h2 style={{ margin: 0 }}>Notification History ({data?.items.length ?? 0})</h2>
                <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={reload}>
                  Refresh
                </button>
              </div>

              {!data?.items.length ? (
                <div className="dash-empty-box">
                  <p style={{ margin: 0 }}>No notifications published in this channel yet.</p>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '.75rem' }}>
                  {data.items.map(item => {
                    const s = data.stats.find(row => row.notice_id === item.id)
                    const isScheduled = new Date(item.publish_at) > new Date()
                    const audText = item.device_id
                      ? `Device dev_${item.device_id.slice(0, 10)}`
                      : item.audiences?.length
                      ? describeAudienceGroups(item.audiences, catalogue || undefined)
                      : 'Everyone'

                    return (
                      <article key={item.id} className="ads-campaign-item">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', flexWrap: 'wrap' }}>
                          <span className="dash-uni-badge">{item.kind}</span>
                          {item.priority === 'urgent' && <span className="dash-pill upcoming">Urgent</span>}
                          {item.priority === 'important' && <span className="dash-pill pinned">Important</span>}
                          <span className={`dash-pill ${isScheduled ? 'upcoming' : item.expanded_at ? 'pinned' : 'past'}`}>
                            {isScheduled ? 'Scheduled' : item.expanded_at ? 'Dispatched' : 'Queued'}
                          </span>
                          <small className="campus-muted" style={{ marginLeft: 'auto' }}>
                            {formatLagosDateTime(item.publish_at, false)}
                          </small>
                        </div>

                        <strong style={{ fontSize: '.96rem' }}>{item.title}</strong>
                        <small className="campus-muted">Audience: {audText}</small>

                        <div className="notif-metrics-strip">
                          <span>Targeted: <strong>{s?.targeted ?? 0}</strong></span>
                          <span>Accepted: <strong>{s?.accepted ?? 0}</strong></span>
                          <span>Displayed: <strong>{s?.shown ?? 0}</strong></span>
                          <span>Clicked: <strong>{s?.clicked ?? 0}</strong></span>
                          <span>Inbox Reads: <strong>{s?.read_count ?? 0}</strong></span>
                          <span>Failed: <strong>{s?.failed ?? 0}</strong></span>
                          <span>Expired: <strong>{s?.expired ?? 0}</strong></span>
                          {(s?.remaining ?? 0) > 0 && <span>Pending/Retry: <strong>{s?.remaining}</strong></span>}
                        </div>

                        {(s?.failure_reasons?.length || 0) > 0 && (
                          <p style={{ margin: 0, fontSize: '.79rem', color: 'var(--danger)' }}>
                            Failure reason: {s!.failure_reasons!.join(' · ')}
                          </p>
                        )}

                        {((isScheduled && item.event_key.startsWith('admin:')) || Boolean(s?.failed)) && (
                          <div className="campus-actions">
                            {isScheduled && item.event_key.startsWith('admin:') && (
                              <button
                                type="button"
                                className="btn-danger"
                                disabled={busy}
                                onClick={() => void runAction({ action: 'cancel', id: item.id })}
                              >
                                Cancel Scheduled
                              </button>
                            )}
                            {Boolean(s?.failed) && (
                              <button
                                type="button"
                                className="onboarding-btn-secondary"
                                disabled={busy}
                                onClick={() => void runAction({ action: 'retry', id: item.id })}
                              >
                                Retry Eligible Failures
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}

              <p className="campaign-honesty-note">
                <strong>Delivery transparency:</strong> &ldquo;Push Service Accepted&rdquo; confirms HTTP 201/202 acceptance by FCM, APNs, Mozilla, or WNS. &ldquo;Device Displayed&rdquo; and &ldquo;Clicked&rdquo; count HMAC-signed service worker receipts; actual presentation remains governed by device connectivity, OS battery policies, and notification permissions.
              </p>
            </section>
          </div>
        </>
      )}
    </AdminShell>
  )
}
