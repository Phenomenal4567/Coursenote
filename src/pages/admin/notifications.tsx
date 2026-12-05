import { FormEvent, useRef, useState } from 'react'
import CampusLayout from '../../components/CampusLayout'
import AudienceGroups from '../../components/AudienceGroups'
import { adminPage, type Audience } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import { formatLagosDateTime, lagosInputToISO } from '../../lib/agenda'
import { noticeTypes } from '../../lib/notice-types'
import { describeAudienceGroups } from '../../lib/targeting'
import type { AcademicCatalogue } from '../../lib/academics'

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
  priority?: 'normal' | 'important' | 'urgent'
  title: string
  publish_at: string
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
}

type Overview = {
  totalNotices: number
  totalAttempts: number
  totalAccepted: number
  totalFailed: number
  totalExpired: number
  totalReads: number
}

export default function NotificationCentre() {
  const { data, error, reload } = useCampus<{
    items: History[]
    stats: Stats[]
    subscriptions: number
    subscribedDevices?: number
    overview?: Overview
    configured: boolean
    migrationRequired?: boolean
  }>('/api/admin/notifications')
  const { data: catalogue } = useCampus<AcademicCatalogue>('/api/academics')

  const [form, setForm] = useState(defaults)
  const [audiences, setAudiences] = useState<Audience[]>([])
  const [preview, setPreview] = useState(false)
  const [estimatedSubs, setEstimatedSubs] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const request = useRef('')

  function edit(key: keyof typeof defaults, value: string) {
    setForm(f => ({ ...f, [key]: value }))
    setPreview(false)
    setEstimatedSubs(null)
    request.current = ''
  }

  const audienceSummary = form.device_id
    ? 'Single anonymous device profile'
    : audiences.length
    ? describeAudienceGroups(audiences, catalogue || undefined)
    : 'All students (University-wide / Everyone)'

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMessage('')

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
      setMessage(form.publish_at ? 'Notification scheduled.' : 'Notification published and dispatch queued.')
      setForm(defaults)
      setAudiences([])
      setPreview(false)
      setEstimatedSubs(null)
      request.current = ''
      reload()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not publish notification.')
    } finally {
      setBusy(false)
    }
  }

  async function action(body: Record<string, string>) {
    setBusy(true)
    try {
      const result = await campusFetch('/api/admin/notifications', body)
      setMessage(body.action === 'test' ? 'Test queued for the selected device.' : body.action === 'cancel' ? 'Scheduled notification cancelled.' : String(result.retried) + ' eligible deliveries requeued.')
      reload()
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Request failed.') }
    finally { setBusy(false) }
  }

  async function dispatch() {
    setBusy(true)
    setMessage('')
    try {
      const result = await campusFetch<{ configured: boolean; attempted: number }>('/api/admin/dispatch', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setMessage(
        result.configured
          ? `Dispatch attempted for ${result.attempted} subscription${result.attempted === 1 ? '' : 's'}.`
          : 'Configure VAPID environment variables to enable Web Push delivery.'
      )
      reload()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Dispatch failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CampusLayout admin title="Notification Centre">
      {data?.migrationRequired && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          <strong>Database migration pending:</strong> Apply <code>prisma/campus-notifications.sql</code> in Supabase SQL Editor to enable persistent notifications, subscriptions, and delivery analytics.
        </div>
      )}

      {data && !data.configured && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          <strong>In-app inbox ready · Web Push awaiting VAPID keys:</strong> Set <code>VAPID_PUBLIC_KEY</code>, <code>VAPID_PRIVATE_KEY</code>, and <code>VAPID_SUBJECT</code> in your deployment environment to deliver background Web Push notifications.
        </div>
      )}

      {(error || message) && (
        <div
          role="status"
          style={{
            padding: '.75rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            background: error ? 'rgba(220,38,38,.12)' : 'rgba(124,58,237,.12)',
            border: `1px solid ${error ? 'rgba(220,38,38,.35)' : 'rgba(124,58,237,.35)'}`,
          }}
        >
          {message || error}
        </div>
      )}

      {/* Analytics Overview */}
      <section className="ads-admin-grid" aria-label="Notification analytics overview">
        <div className="ads-stat-card">
          <div className="ads-stat-label">Active Push Subscriptions</div>
          <div className="ads-stat-value">{data?.subscriptions ?? 0}</div>
        </div>
        <div className="ads-stat-card">
          <div className="ads-stat-label">Subscribed Devices</div>
          <div className="ads-stat-value">{data?.subscribedDevices ?? data?.subscriptions ?? 0}</div>
          <div className="ads-stat-sub">Anonymous browser devices</div>
        </div>
        <div className="ads-stat-card">
          <div className="ads-stat-label">Dispatch Attempts</div>
          <div className="ads-stat-value">{data?.overview?.totalAttempts ?? 0}</div>
        </div>
        <div className="ads-stat-card">
          <div className="ads-stat-label">Push Service Accepted</div>
          <div className="ads-stat-value">{data?.overview?.totalAccepted ?? 0}</div>
          <div className="ads-stat-sub">HTTP 201/202 from push provider</div>
        </div>
        <div className="ads-stat-card">
          <div className="ads-stat-label">Failed Attempts</div>
          <div className="ads-stat-value">{data?.overview?.totalFailed ?? 0}</div>
        </div>
        <div className="ads-stat-card">
          <div className="ads-stat-label">Expired Subscriptions</div>
          <div className="ads-stat-value">{data?.overview?.totalExpired ?? 0}</div>
          <div className="ads-stat-sub">Auto-cleaned on 404 / 410</div>
        </div>
        <div className="ads-stat-card">
          <div className="ads-stat-label">In-App Inbox Reads</div>
          <div className="ads-stat-value">{data?.overview?.totalReads ?? 0}</div>
        </div>
      </section>

      <div className="campus-grid">
        {/* Composer */}
        <section className="campus-panel">
          <h2 style={{ marginTop: 0 }}>Compose Special Notification</h2>
          <p className="campus-muted" style={{ fontSize: '.84rem', marginTop: 0 }}>
            All scheduled times use <strong>Africa/Lagos (WAT)</strong>.
          </p>

          <form onSubmit={submit} style={{ display: 'grid', gap: '.85rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.65rem' }}>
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
                  <option value="important">Important</option>
                  <option value="urgent">Urgent / Emergency</option>
                </select>
              </label>
            </div>

            <label className="campus-field">
              <span>Title *</span>
              <input value={form.title} required maxLength={160} onChange={e => edit('title', e.target.value)} />
            </label>

            <label className="campus-field">
              <span>Message *</span>
              <textarea
                rows={4}
                value={form.body}
                required
                maxLength={1000}
                onChange={e => edit('body', e.target.value)}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.65rem' }}>
              <label className="campus-field">
                <span>Destination Page (student path)</span>
                <input
                  value={form.path}
                  placeholder="/notifications, /agenda, /materials…"
                  onChange={e => edit('path', e.target.value)}
                />
              </label>

              <label className="campus-field">
                <span>Notification Icon</span>
                <select value={form.icon} onChange={e => edit('icon', e.target.value)}>
                  <option value="">Default MELNEST Campus icon</option>
                  <option value="/branding/campus/icon-512.png">High-res Campus icon</option>
                </select>
              </label>
            </div>

            <label className="campus-field">
              <span>Schedule Delivery (WAT, optional — leave blank to send now)</span>
              <input
                type="datetime-local"
                value={form.publish_at}
                onChange={e => edit('publish_at', e.target.value)}
              />
            </label>

            <label className="campus-field">Expiry (WAT)
              <input type="datetime-local" required={form.kind === 'Examination reminder'} value={form.expires_at} onChange={e => edit('expires_at', e.target.value)} />
            </label>
            <label className="campus-field">Notification image
              <select value={form.image} onChange={e => edit('image', e.target.value)}>
                <option value="">None</option>
                <option value="/branding/campus/social.png">MELNEST Campus</option>
              </select>
            </label>
            <AudienceGroups
              value={audiences}
              onChange={a => {
                setAudiences(a)
                setPreview(false)
                setEstimatedSubs(null)
                request.current = ''
              }}
            />

            {!audiences.length && (
              <label className="campus-field">
                <span>Individual Anonymous Device Hash (optional, 64-char hex)</span>
                <input
                  value={form.device_id}
                  onChange={e => edit('device_id', e.target.value)}
                  pattern="[a-f0-9]{64}"
                  placeholder="Leave blank to target Everyone"
                />
              </label>
            )}

            {!audiences.length && /^[a-f0-9]{64}$/.test(form.device_id) && <button type="button" disabled={busy}
              onClick={() => void action({ action: 'test', device_id: form.device_id })}>Send test notification to selected device</button>}
            {preview && (
              <section className="ads-task-editor" aria-label="Notification preview and audience confirmation">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem' }}>
                  <strong>Preview &amp; Audience Confirmation</strong>
                  <span className={`dash-pill ${form.priority === 'urgent' ? 'upcoming' : 'pinned'}`}>
                    {form.kind} · {form.priority}
                  </span>
                </div>
                <h3 style={{ margin: '.2rem 0' }}>{form.title}</h3>
                <p style={{ margin: 0, fontSize: '.88rem' }}>{form.body}</p>
                <p style={{ margin: '.25rem 0 0', fontSize: '.82rem', color: 'var(--text2)' }}>
                  <strong>Target audience:</strong> {audienceSummary}
                  {estimatedSubs !== null && (
                    <> · <strong>{estimatedSubs}</strong> active push subscription{estimatedSubs === 1 ? '' : 's'} currently match</>
                  )}
                </p>
                <p style={{ margin: 0, fontSize: '.82rem', color: 'var(--text2)' }}>
                  <strong>Delivery time:</strong>{' '}
                  {form.publish_at ? formatLagosDateTime(lagosInputToISO(form.publish_at)) : 'Immediate'}
                  {' · '}
                  <strong>Destination:</strong> <code>{form.path || '/notifications'}</code>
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem', marginBottom: '.75rem' }}>
            <h2 style={{ margin: 0 }}>Notification History</h2>
            <button
              type="button"
              className="onboarding-btn-secondary"
              disabled={busy || !data?.configured}
              onClick={() => void dispatch()}
            >
              Process Pending Deliveries
            </button>
          </div>

          {!data?.items.length ? (
            <p className="campus-muted">No notifications published yet.</p>
          ) : (
            <div style={{ display: 'grid', gap: '.75rem' }}>
              {data.items.map(item => {
                const s = data.stats.find(row => row.notice_id === item.id)
                const isScheduled = new Date(item.publish_at) > new Date()
                return (
                  <article key={item.id} className="ads-campaign-item">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '.4rem', flexWrap: 'wrap' }}>
                      <span className="dash-uni-badge">{item.kind}</span>
                      {item.priority === 'urgent' && <span className="dash-pill upcoming">Urgent</span>}
                      <span className={`dash-pill ${isScheduled ? 'upcoming' : item.expanded_at ? 'pinned' : 'past'}`}>
                        {isScheduled ? 'Scheduled' : item.expanded_at ? 'Processed' : 'Queued'}
                      </span>
                      <small className="campus-muted" style={{ marginLeft: 'auto' }}>
                        {formatLagosDateTime(item.publish_at, false)}
                      </small>
                    </div>
                    <strong style={{ fontSize: '.96rem' }}>{item.title}</strong>
                    <p style={{ margin: 0, fontSize: '.8rem', color: 'var(--text2)' }}>
                      Targeted: <strong>{s?.targeted ?? 0}</strong> · Attempts: <strong>{s?.attempts ?? 0}</strong> · Push Accepted: <strong>{s?.accepted ?? 0}</strong> · Pending: <strong>{s?.remaining ?? 0}</strong> · Failed: <strong>{s?.failed ?? 0}</strong> · Expired: <strong>{s?.expired ?? 0}</strong> · Inbox Reads: <strong>{s?.read_count ?? 0}</strong>
                    </p>
                    <p>Awaiting retry: {s?.temporary ?? 0} · Device display reports: {s?.shown ?? 0} · Notification clicks reported: {s?.clicked ?? 0}</p>
                    {isScheduled && item.event_key.startsWith('admin:') && <button disabled={busy} onClick={() => void action({ action: 'cancel', id: item.id })}>Cancel scheduled notification</button>}
                    {!!s?.failed && <button disabled={busy} onClick={() => void action({ action: 'retry', id: item.id })}>Retry eligible failures</button>}
                    {s?.last_failure != null && (
                      <p style={{ margin: 0, fontSize: '.78rem', color: 'var(--text3)' }}>
                        Provider failure code: {s.last_failure || 'network/timeout error'}
                      </p>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          <p className="campaign-honesty-note">
            <strong>Delivery transparency:</strong> &ldquo;Push Service Accepted&rdquo; means the browser push provider (FCM, APNs, Mozilla, or WNS) accepted the encrypted payload; actual on-screen delivery still depends on device connectivity, OS battery policies, and user permissions. &ldquo;Subscribed Devices&rdquo; counts anonymous browser endpoints, not verified unique individuals.
          </p>
        </section>
      </div>
    </CampusLayout>
  )
}
