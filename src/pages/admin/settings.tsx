import { FormEvent, useEffect, useState } from 'react'
import Link from 'next/link'
import AdminShell from '../../components/AdminShell'
import { adminPage } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import { lagosInputToISO, toLagosInputDateTime } from '../../lib/agenda'
import { DEFAULT_FEATURE_FLAGS, type PlatformFeatureFlags } from '../../lib/features'

export const getServerSideProps = adminPage

const FEATURE_META: Array<{ key: keyof PlatformFeatureFlags; label: string; desc: string }> = [
  { key: 'materials', label: 'Course Materials', desc: 'Student PDF library, search, and downloads' },
  { key: 'ads', label: 'Advertisements', desc: 'Task-based ad gating for protected materials' },
  { key: 'agenda', label: 'School Agenda', desc: 'Announcements, timetables, deadlines, and attachments' },
  { key: 'notifications', label: 'Push & In-App Notifications', desc: 'Notification bell, student inbox, and Web Push' },
  { key: 'helpRequests', label: 'Help & Requests', desc: 'Private anonymous student-to-admin support threads' },
  { key: 'discussions', label: 'Anonymous Discussions', desc: 'Student Voice anonymous campus threads' },
  { key: 'polls', label: 'Interactive Polls', desc: 'Anonymous student polling in Student Voice' },
  { key: 'reactions', label: 'Message Reactions', desc: 'Emoji reactions on anonymous discussions' },
  { key: 'replies', label: 'Discussion Replies', desc: 'Threaded replies inside Student Voice' },
  { key: 'bookmarks', label: 'Material Bookmarks', desc: 'Allow students to save favourite PDFs' },
  { key: 'downloadHistory', label: 'Download History', desc: 'Track recently downloaded materials on device' },
]

export default function AdminSettingsPage() {
  const { data, error, reload } = useCampus<any>('/api/admin/settings')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)

  const [displayName, setDisplayName] = useState('MELNEST Campus')
  const [platformDescription, setPlatformDescription] = useState('Everything campus. One place.')
  const [support, setSupport] = useState('')
  const [defaultUniversity, setDefaultUniversity] = useState('lasustech')
  const [maintenance, setMaintenance] = useState(false)
  const [maintenanceMessage, setMaintenanceMessage] = useState('')
  const [maintenanceReopens, setMaintenanceReopens] = useState('')
  const [uploadMb, setUploadMb] = useState(4)
  const [hourlyLimit, setHourlyLimit] = useState(12)
  const [maxMessageLength, setMaxMessageLength] = useState(1800)
  const [helpAutoReply, setHelpAutoReply] = useState('')
  const [agendaAutoNotify, setAgendaAutoNotify] = useState(true)
  const [features, setFeatures] = useState<PlatformFeatureFlags>({ ...DEFAULT_FEATURE_FLAGS })

  useEffect(() => {
    const c = data?.config
    if (!c) return
    setDisplayName(c.displayName || 'MELNEST Campus')
    setPlatformDescription(c.platformDescription || 'Everything campus. One place.')
    setSupport(c.support || '')
    setDefaultUniversity(c.defaultUniversity || 'lasustech')
    setMaintenance(Boolean(c.maintenance))
    setMaintenanceMessage(c.maintenanceMessage || '')
    setMaintenanceReopens(toLagosInputDateTime(c.maintenanceReopensAt))
    setUploadMb(Number(c.uploadMb || 4))
    setHourlyLimit(Number(c.hourlyLimit || 12))
    setMaxMessageLength(Number(c.maxMessageLength || 1800))
    setHelpAutoReply(c.helpAutoReply || '')
    setAgendaAutoNotify(c.agendaAutoNotify !== false)
    setFeatures({ ...DEFAULT_FEATURE_FLAGS, ...(c.features || {}) })
  }, [data?.config])

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      await campusFetch('/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({
          displayName,
          platformDescription,
          support,
          defaultUniversity,
          maintenance,
          maintenanceMessage,
          maintenanceReopensAt: maintenanceReopens ? lagosInputToISO(maintenanceReopens) : null,
          uploadMb: Number(uploadMb),
          hourlyLimit: Number(hourlyLimit),
          maxMessageLength: Number(maxMessageLength),
          helpAutoReply,
          agendaAutoNotify,
          features,
        }),
      })
      setMsg({ text: 'Platform settings saved and enforced live across the application.', kind: 'ok' })
      reload()
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : 'Could not save settings.', kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AdminShell title="Platform Settings & Feature Management">
      {data?.migrationPending && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          <strong>Database migration pending:</strong> Apply <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to persist centralized settings and feature toggles.
        </div>
      )}

      {(error || msg) && (
        <div
          role="status"
          style={{
            padding: '.75rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            background: error || msg?.kind === 'err' ? 'rgba(220,38,38,.12)' : 'rgba(124,58,237,.12)',
            border: `1px solid ${error || msg?.kind === 'err' ? 'rgba(220,38,38,.35)' : 'rgba(124,58,237,.35)'}`,
          }}
        >
          {msg?.text || error}
        </div>
      )}

      <form onSubmit={save} style={{ display: 'grid', gap: '1.15rem' }}>
        {/* 1. General Settings */}
        <section className="campus-panel" style={{ display: 'grid', gap: '.8rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>General Settings</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.75rem' }}>
            <label className="campus-field">
              <span>Application Display Name</span>
              <input value={displayName} maxLength={80} onChange={e => setDisplayName(e.target.value)} />
            </label>
            <label className="campus-field">
              <span>Default Academic Institution ID</span>
              <input value={defaultUniversity} maxLength={64} onChange={e => setDefaultUniversity(e.target.value)} />
            </label>
          </div>
          <label className="campus-field">
            <span>Platform Description / Tagline</span>
            <input value={platformDescription} maxLength={240} onChange={e => setPlatformDescription(e.target.value)} />
          </label>
          <label className="campus-field">
            <span>Support Contact Information</span>
            <input
              value={support}
              maxLength={300}
              placeholder="e.g. support@melnest.com.ng or Campus Help Desk"
              onChange={e => setSupport(e.target.value)}
            />
          </label>
        </section>

        {/* 2. Maintenance Mode */}
        <section className="campus-panel" style={{ display: 'grid', gap: '.8rem', borderColor: maintenance ? 'rgba(220,38,38,.45)' : undefined }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Maintenance Mode</h2>
            <span className={`dash-pill ${maintenance ? 'upcoming' : 'pinned'}`}>
              {maintenance ? 'Active — Students Blocked' : 'Normal Operation'}
            </span>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '.55rem', fontWeight: 650 }}>
            <input type="checkbox" checked={maintenance} onChange={e => setMaintenance(e.target.checked)} />
            Enable Maintenance Mode (administrators retain full dashboard access)
          </label>
          <label className="campus-field">
            <span>Maintenance Announcement</span>
            <textarea
              rows={2}
              maxLength={500}
              value={maintenanceMessage}
              onChange={e => setMaintenanceMessage(e.target.value)}
            />
          </label>
          <label className="campus-field">
            <span>Estimated Reopening Time (Africa/Lagos WAT, optional)</span>
            <input
              type="datetime-local"
              value={maintenanceReopens}
              onChange={e => setMaintenanceReopens(e.target.value)}
            />
          </label>
        </section>

        {/* 3. Feature Management (11 Independent Switches) */}
        <section className="campus-panel" style={{ display: 'grid', gap: '.75rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Feature Management (Live Backend &amp; UI Enforcement)</h2>
          <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
            Disabling a feature immediately hides it from students and blocks direct API access without deleting data. Security and authorization controls cannot be disabled here.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '.65rem' }}>
            {FEATURE_META.map(item => (
              <label key={item.key} className="ads-task-editor" style={{ cursor: 'pointer' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '.5rem', fontWeight: 700 }}>
                  <input
                    type="checkbox"
                    checked={features[item.key]}
                    onChange={e => setFeatures(prev => ({ ...prev, [item.key]: e.target.checked }))}
                  />
                  {item.label}
                </span>
                <small className="campus-muted">{item.desc}</small>
              </label>
            ))}
          </div>
        </section>

        {/* 4. Limits, Notifications & Help Defaults */}
        <section className="campus-panel" style={{ display: 'grid', gap: '.8rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Limits, Agenda &amp; Help Defaults</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.75rem' }}>
            <label className="campus-field">
              <span>Attachment Limit (1–4 MB)</span>
              <input type="number" min={1} max={4} value={uploadMb} onChange={e => setUploadMb(Number(e.target.value))} />
            </label>
            <label className="campus-field">
              <span>Hourly Student Rate Limit (1–100)</span>
              <input type="number" min={1} max={100} value={hourlyLimit} onChange={e => setHourlyLimit(Number(e.target.value))} />
            </label>
            <label className="campus-field">
              <span>Max Discussion Length (100–5000)</span>
              <input type="number" min={100} max={5000} value={maxMessageLength} onChange={e => setMaxMessageLength(Number(e.target.value))} />
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem', fontSize: '.9rem' }}>
            <input type="checkbox" checked={agendaAutoNotify} onChange={e => setAgendaAutoNotify(e.target.checked)} />
            Automatically queue notifications when new agenda entries are published
          </label>
          <label className="campus-field">
            <span>Help &amp; Requests Automatic Acknowledgement Message (optional)</span>
            <textarea
              rows={2}
              maxLength={1000}
              placeholder="e.g. Thanks for reaching out! Campus administrators usually reply within 24 hours."
              value={helpAutoReply}
              onChange={e => setHelpAutoReply(e.target.value)}
            />
          </label>
          <div className="campus-actions">
            <Link href="/admin/ads" className="onboarding-btn-secondary">Advertisement Settings →</Link>
            <Link href="/admin/voice" className="onboarding-btn-secondary">Student Voice Schedule →</Link>
            <Link href="/admin/academics" className="onboarding-btn-secondary">Academic Structure →</Link>
          </div>
        </section>

        <div>
          <button type="submit" className="onboarding-btn-primary" disabled={busy}>
            {busy ? 'Saving Settings…' : 'Save Platform Settings'}
          </button>
        </div>
      </form>
    </AdminShell>
  )
}
