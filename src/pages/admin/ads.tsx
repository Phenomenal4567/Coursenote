import { ChangeEvent, FormEvent, useMemo, useState } from 'react'
import CampusLayout from '../../components/CampusLayout'
import AudienceGroups from '../../components/AudienceGroups'
import AdGateModal from '../../components/AdGateModal'
import { adminPage, type Audience } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import {
  CAMPAIGN_TASK_KINDS,
  DURATION_PRESETS,
  TASK_KIND_LABELS,
  campaignImageUrl,
  durationToMinutes,
  formatDurationMinutes,
  type AdSettings,
  type CampaignMetricRow,
  type CampaignRecord,
  type CampaignTask,
  type CampaignTaskKind,
  type DurationUnit,
  type GroupMetricRow,
  type UnifiedAccessState,
} from '../../lib/campaigns'
import { describeAudienceGroups } from '../../lib/targeting'
import { formatLagosDateTime, lagosInputToISO, toLagosInputDateTime } from '../../lib/agenda'
import type { AcademicCatalogue } from '../../lib/academics'

export const getServerSideProps = adminPage

interface AnalyticsPayload {
  active_campaigns: number
  impressions: number
  clicks: number
  task_completions: number
  grants_issued: number
  active_grants: number
  expired_grants: number
  campaigns: CampaignMetricRow[]
  by_group: GroupMetricRow[]
}

interface AdminAdsResponse {
  settings: AdSettings
  campaigns: CampaignRecord[]
  analytics: AnalyticsPayload | null
  source: 'supabase' | 'fallback'
  migrationRequired: boolean
}

function makeTask(kind: CampaignTaskKind = 'visit'): CampaignTask {
  const id = `task_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  return {
    id,
    kind,
    label: TASK_KIND_LABELS[kind],
    instructions: '',
    url: '',
    copyText: '',
    required: true,
  }
}

function getCampaignStatus(c: CampaignRecord): 'Archived' | 'Paused' | 'Disabled' | 'Scheduled' | 'Expired' | 'Live' {
  if (c.archived) return 'Archived'
  if (c.paused) return 'Paused'
  if (!c.enabled) return 'Disabled'
  const now = Date.now()
  if (c.starts_at && Date.parse(c.starts_at) > now) return 'Scheduled'
  if (c.ends_at && Date.parse(c.ends_at) <= now) return 'Expired'
  return 'Live'
}

export default function AdminAdsPage() {
  const { data, error, reload } = useCampus<AdminAdsResponse>('/api/admin/campaigns')
  const { data: catalogue } = useCampus<AcademicCatalogue>('/api/academics')

  const [section, setSection] = useState<'campaigns' | 'editor' | 'analytics'>('campaigns')
  const [listFilter, setListFilter] = useState<'active' | 'all' | 'archived'>('active')
  const [busy, setBusy] = useState(false)
  const [uploadingFlyer, setUploadingFlyer] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)

  // Campaign Editor State
  const [editId, setEditId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [externalUrl, setExternalUrl] = useState('')
  const [imagePath, setImagePath] = useState<string | null>(null)
  const [durationMinutes, setDurationMinutes] = useState<number>(1440)
  const [customAmount, setCustomAmount] = useState('24')
  const [customUnit, setCustomUnit] = useState<DurationUnit>('hours')
  const [startsAtInput, setStartsAtInput] = useState('')
  const [endsAtInput, setEndsAtInput] = useState('')
  const [audiences, setAudiences] = useState<Audience[]>([])
  const [tasks, setTasks] = useState<CampaignTask[]>([makeTask('visit')])
  const [enabled, setEnabled] = useState(true)
  const [paused, setPaused] = useState(false)

  // Live Preview State
  const [previewCampaign, setPreviewCampaign] = useState<UnifiedAccessState | null>(null)

  const settings = data?.settings
  const campaigns = data?.campaigns || []
  const analytics = data?.analytics

  const filteredCampaigns = useMemo(() => {
    return campaigns.filter(c => {
      if (listFilter === 'archived') return c.archived
      if (listFilter === 'active') return !c.archived
      return true
    })
  }, [campaigns, listFilter])

  const collegeMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of catalogue?.colleges || []) m.set(c.id, c.code || c.name)
    return m
  }, [catalogue])

  const deptMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const d of catalogue?.departments || []) m.set(d.id, d.name)
    return m
  }, [catalogue])

  function notify(text: string, kind: 'ok' | 'err' = 'ok') {
    setStatusMsg({ text, kind })
  }

  function resetEditor() {
    setEditId(null)
    setTitle('')
    setDescription('')
    setInstructions('')
    setExternalUrl('')
    setImagePath(null)
    setDurationMinutes(1440)
    setCustomAmount('24')
    setCustomUnit('hours')
    setStartsAtInput('')
    setEndsAtInput('')
    setAudiences([])
    setTasks([makeTask('visit')])
    setEnabled(true)
    setPaused(false)
  }

  function startCreate() {
    resetEditor()
    setSection('editor')
  }

  function startEdit(c: CampaignRecord) {
    setEditId(c.id)
    setTitle(c.title)
    setDescription(c.description || '')
    setInstructions(c.instructions || '')
    setExternalUrl(c.external_url || '')
    setImagePath(c.image_path || null)
    setDurationMinutes(c.duration_minutes || 1440)
    setCustomAmount(String(c.duration_minutes || 1440))
    setCustomUnit('minutes')
    setStartsAtInput(c.starts_at ? toLagosInputDateTime(c.starts_at) : '')
    setEndsAtInput(c.ends_at ? toLagosInputDateTime(c.ends_at) : '')
    setAudiences(c.audiences || [])
    setTasks(c.tasks.length ? c.tasks.map(t => ({ ...t })) : [makeTask('visit')])
    setEnabled(c.enabled !== false)
    setPaused(Boolean(c.paused))
    setSection('editor')
  }

  function openPreviewFromRecord(c: {
    id: string
    title: string
    description: string
    instructions: string
    image_path: string | null
    external_url: string
    tasks: CampaignTask[]
    duration_minutes: number
    revision?: number
  }) {
    setPreviewCampaign({
      mode: 'campaign',
      adsEnabled: true,
      unlocked: false,
      expiresAt: null,
      checkedAt: new Date().toISOString(),
      step: 'copy',
      completedTaskIds: [],
      campaign: {
        id: c.id || 'preview',
        title: c.title || 'Untitled Campaign Preview',
        description: c.description || '',
        instructions: c.instructions || '',
        imageUrl: campaignImageUrl(c.image_path),
        externalUrl: c.external_url || '',
        tasks: c.tasks.length ? c.tasks : [makeTask('view')],
        durationMinutes: c.duration_minutes || 1440,
        revision: c.revision || 1,
      },
    })
  }

  async function updateSettings(patch: Partial<AdSettings> & { resetExistingGrants?: boolean }) {
    setBusy(true)
    setStatusMsg(null)
    try {
      await campusFetch('/api/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({ action: 'settings', ...patch }),
      })
      notify(
        patch.resetExistingGrants
          ? 'Settings updated and all previously issued grants have been reset.'
          : 'Advertisement settings saved immediately.'
      )
      reload()
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to update settings', 'err')
    } finally {
      setBusy(false)
    }
  }

  async function handleFlyerUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      notify('Flyer image must be 5 MB or smaller (PNG, JPEG, or WebP).', 'err')
      return
    }
    setUploadingFlyer(true)
    setStatusMsg(null)
    try {
      const reader = new FileReader()
      const base64: string = await new Promise((resolve, reject) => {
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : ''
          const comma = result.indexOf(',')
          resolve(comma >= 0 ? result.slice(comma + 1) : result)
        }
        reader.onerror = () => reject(new Error('Could not read file'))
        reader.readAsDataURL(file)
      })

      const res = await campusFetch<{ path: string }>('/api/campus/campaign-image', {
        method: 'POST',
        body: JSON.stringify({
          base64,
          contentType: file.type,
          filename: file.name,
        }),
      })
      setImagePath(res.path)
      notify('Promotional flyer uploaded.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Flyer upload failed', 'err')
    } finally {
      setUploadingFlyer(false)
    }
  }

  function applyCustomDuration() {
    const mins = durationToMinutes(Number(customAmount), customUnit)
    if (!mins) {
      notify('Enter a valid duration between 1 minute and 365 days.', 'err')
      return
    }
    setDurationMinutes(mins)
  }

  function updateTask(index: number, patch: Partial<CampaignTask>) {
    setTasks(prev => prev.map((t, i) => (i === index ? { ...t, ...patch } : t)))
  }

  function moveTask(index: number, dir: -1 | 1) {
    setTasks(prev => {
      const nextIndex = index + dir
      if (nextIndex < 0 || nextIndex >= prev.length) return prev
      const copy = [...prev]
      const [item] = copy.splice(index, 1)
      copy.splice(nextIndex, 0, item)
      return copy
    })
  }

  function removeTask(index: number) {
    setTasks(prev => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)))
  }

  async function saveCampaign(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setStatusMsg(null)
    try {
      const starts_at = startsAtInput ? lagosInputToISO(startsAtInput) : null
      const ends_at = endsAtInput ? lagosInputToISO(endsAtInput) : null

      await campusFetch('/api/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_campaign',
          id: editId,
          title,
          description,
          instructions,
          external_url: externalUrl,
          image_path: imagePath,
          duration_minutes: durationMinutes,
          starts_at,
          ends_at,
          audiences,
          tasks,
          enabled,
          paused,
          archived: false,
        }),
      })
      notify(editId ? 'Campaign updated.' : 'Campaign published.')
      resetEditor()
      setSection('campaigns')
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save campaign', 'err')
    } finally {
      setBusy(false)
    }
  }

  async function runCampaignAction(id: string, action: 'pause' | 'resume' | 'archive' | 'unarchive') {
    setBusy(true)
    setStatusMsg(null)
    try {
      await campusFetch('/api/admin/campaigns', {
        method: 'POST',
        body: JSON.stringify({ action, id }),
      })
      notify(`Campaign ${action}d.`)
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : `Could not ${action} campaign`, 'err')
    } finally {
      setBusy(false)
    }
  }

  async function deleteCampaign(c: CampaignRecord) {
    if (!confirm(`Permanently delete "${c.title}" and its analytics records?`)) return
    setBusy(true)
    setStatusMsg(null)
    try {
      await campusFetch(`/api/admin/campaigns?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' })
      notify('Campaign deleted.')
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete campaign', 'err')
    } finally {
      setBusy(false)
    }
  }

  const completionRate =
    analytics && analytics.impressions > 0
      ? Math.round((analytics.grants_issued / analytics.impressions) * 100)
      : 0

  return (
    <CampusLayout title="Advertisement Management" admin>
      {error && (
        <div className="dash-empty-box" role="alert" style={{ marginBottom: '1rem' }}>
          <p>{error}</p>
        </div>
      )}

      {data?.migrationRequired && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          <strong>Database migration pending:</strong> Apply <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to enable live multi-campaign storage, settings persistence, and analytics. Existing downloads remain protected by the pre-migration fallback until applied.
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          style={{
            padding: '.75rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            background: statusMsg.kind === 'err' ? 'rgba(220,38,38,.12)' : 'rgba(124,58,237,.12)',
            border: `1px solid ${statusMsg.kind === 'err' ? 'rgba(220,38,38,.35)' : 'rgba(124,58,237,.35)'}`,
            color: 'var(--text)',
            fontSize: '.88rem',
          }}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Global Controls */}
      {settings && (
        <section className="ads-toggle-card" aria-label="Global advertisement controls">
          <div>
            <h2 style={{ margin: '0 0 .25rem', fontSize: '1rem' }}>
              Advertisement System: {settings.ads ? 'Enabled' : 'Disabled'}
            </h2>
            <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
              {settings.ads
                ? 'Protected course materials require completing an active targeted campaign before downloading.'
                : 'Advertisements are OFF. All students can download materials immediately without prompts.'}
            </p>
          </div>
          <div className="campus-actions">
            <button
              type="button"
              className="onboarding-btn-primary"
              disabled={busy}
              onClick={() => void updateSettings({ ads: !settings.ads })}
            >
              {settings.ads ? 'Disable Advertisements' : 'Enable Advertisements'}
            </button>
            <button
              type="button"
              className="onboarding-btn-secondary"
              disabled={busy}
              onClick={() => void updateSettings({ legacy_ad: !settings.legacy_ad })}
              title="Use the legacy EaseFlow WhatsApp flow when no custom campaign matches a student"
            >
              Legacy fallback: {settings.legacy_ad ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              className="onboarding-btn-secondary"
              disabled={busy}
              onClick={() => {
                if (confirm('Reset all currently active student download grants? Students will need to complete an active campaign again.')) {
                  void updateSettings({ resetExistingGrants: true })
                }
              }}
            >
              Reset Active Grants
            </button>
          </div>
        </section>
      )}

      {/* Section Tabs */}
      <div className="materials-tabs" role="tablist" aria-label="Advertisement sections">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'campaigns'}
          className={`dash-scope-chip${section === 'campaigns' ? ' active' : ''}`}
          onClick={() => setSection('campaigns')}
        >
          Campaigns ({campaigns.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'editor'}
          className={`dash-scope-chip${section === 'editor' ? ' active' : ''}`}
          onClick={() => (section === 'editor' ? null : startCreate())}
        >
          {editId ? 'Edit Campaign' : '+ New Campaign'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'analytics'}
          className={`dash-scope-chip${section === 'analytics' ? ' active' : ''}`}
          onClick={() => setSection('analytics')}
        >
          Analytics
        </button>
      </div>

      {/* SECTION 1: CAMPAIGNS LIST */}
      {section === 'campaigns' && (
        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.75rem', marginBottom: '1rem' }}>
            <div className="campus-actions">
              {(['active', 'all', 'archived'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  className={`ads-preset-btn${listFilter === f ? ' active' : ''}`}
                  onClick={() => setListFilter(f)}
                >
                  {f === 'active' ? 'Active & Drafts' : f === 'all' ? 'All Campaigns' : 'Archived'}
                </button>
              ))}
            </div>
            <button type="button" className="onboarding-btn-primary" onClick={startCreate}>
              + Create Campaign
            </button>
          </div>

          {filteredCampaigns.length === 0 ? (
            <div className="dash-empty-box">
              <p>No campaigns in this view yet.</p>
              <button type="button" className="onboarding-btn-primary" style={{ marginTop: '.75rem' }} onClick={startCreate}>
                Create your first campaign
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '.85rem' }}>
              {filteredCampaigns.map(c => {
                const status = getCampaignStatus(c)
                const audienceLabel = c.audiences.length
                  ? describeAudienceGroups(c.audiences, catalogue || undefined)
                  : 'All universities (University-wide)'
                const requiredCount = c.tasks.filter(t => t.required).length
                return (
                  <article key={c.id} className="ads-campaign-item">
                    <div className="ads-campaign-head">
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '1.02rem' }}>{c.title}</strong>
                          <span className={`dash-pill ${status === 'Live' ? 'pinned' : status === 'Paused' || status === 'Scheduled' ? 'upcoming' : 'past'}`}>
                            {status}
                          </span>
                          <span className="dash-uni-badge">
                            Unlocks {formatDurationMinutes(c.duration_minutes)}
                          </span>
                        </div>
                        <p className="campus-muted" style={{ margin: '.35rem 0 0', fontSize: '.84rem' }}>
                          Target: {audienceLabel} · {c.tasks.length} task{c.tasks.length === 1 ? '' : 's'} ({requiredCount} required) · Rev {c.revision}
                        </p>
                        {(c.starts_at || c.ends_at) && (
                          <p className="campus-muted" style={{ margin: '.2rem 0 0', fontSize: '.8rem' }}>
                            {c.starts_at ? `Starts: ${formatLagosDateTime(c.starts_at)}` : 'Starts immediately'}
                            {' · '}
                            {c.ends_at ? `Expires: ${formatLagosDateTime(c.ends_at)}` : 'No expiry'}
                          </p>
                        )}
                      </div>
                      <div className="campus-actions">
                        <button type="button" className="onboarding-btn-secondary" onClick={() => openPreviewFromRecord(c)}>
                          Preview
                        </button>
                        <button type="button" className="onboarding-btn-secondary" onClick={() => startEdit(c)}>
                          Edit
                        </button>
                        {!c.archived && (
                          <button
                            type="button"
                            className="onboarding-btn-secondary"
                            disabled={busy}
                            onClick={() => void runCampaignAction(c.id, c.paused ? 'resume' : 'pause')}
                          >
                            {c.paused ? 'Resume' : 'Pause'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="onboarding-btn-secondary"
                          disabled={busy}
                          onClick={() => void runCampaignAction(c.id, c.archived ? 'unarchive' : 'archive')}
                        >
                          {c.archived ? 'Unarchive' : 'Archive'}
                        </button>
                        <button
                          type="button"
                          className="onboarding-btn-secondary"
                          disabled={busy}
                          onClick={() => void deleteCampaign(c)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: CAMPAIGN BUILDER / EDITOR */}
      {section === 'editor' && (
        <form onSubmit={saveCampaign} className="campus-panel" style={{ display: 'grid', gap: '1.1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.75rem' }}>
            <h2 style={{ margin: 0 }}>{editId ? 'Edit Campaign' : 'Create Advertisement Campaign'}</h2>
            <div className="campus-actions">
              <button
                type="button"
                className="onboarding-btn-secondary"
                onClick={() =>
                  openPreviewFromRecord({
                    id: editId || 'draft',
                    title,
                    description,
                    instructions,
                    image_path: imagePath,
                    external_url: externalUrl,
                    tasks,
                    duration_minutes: durationMinutes,
                  })
                }
              >
                Live Student Preview
              </button>
              <button
                type="button"
                className="onboarding-btn-secondary"
                onClick={() => {
                  resetEditor()
                  setSection('campaigns')
                }}
              >
                Cancel
              </button>
            </div>
          </div>

          <label className="campus-field">
            <span>Campaign Title *</span>
            <input
              type="text"
              required
              maxLength={160}
              placeholder="e.g. Support our campus partner to unlock 24h ad-free downloads"
              value={title}
              onChange={e => setTitle(e.target.value)}
            />
          </label>

          <label className="campus-field">
            <span>Description</span>
            <textarea
              rows={2}
              placeholder="Short promotional message shown below the flyer…"
              value={description}
              onChange={e => setDescription(e.target.value)}
            />
          </label>

          <label className="campus-field">
            <span>Student Instructions</span>
            <textarea
              rows={2}
              placeholder="Explain clearly what students should do to unlock course materials…"
              value={instructions}
              onChange={e => setInstructions(e.target.value)}
            />
          </label>

          <label className="campus-field">
            <span>External Website Link (optional)</span>
            <input
              type="url"
              placeholder="https://example.com"
              value={externalUrl}
              onChange={e => setExternalUrl(e.target.value)}
            />
          </label>

          {/* Promotional Flyer Upload */}
          <div className="campus-field">
            <span>Promotional Flyer / Image (PNG, JPEG, WebP · max 5 MB)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '.75rem', flexWrap: 'wrap' }}>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={uploadingFlyer}
                onChange={e => void handleFlyerUpload(e)}
              />
              {uploadingFlyer && <span className="campus-muted">Uploading…</span>}
              {imagePath && (
                <button type="button" className="onboarding-btn-secondary" onClick={() => setImagePath(null)}>
                  Remove Flyer
                </button>
              )}
            </div>
            {imagePath && (
              <img
                src={campaignImageUrl(imagePath) || undefined}
                alt="Uploaded campaign flyer preview"
                className="campaign-flyer-img"
                style={{ marginTop: '.6rem', maxWidth: '320px' }}
              />
            )}
          </div>

          {/* Access Duration */}
          <div className="campus-field">
            <span>
              File Access Duration After Completion: <strong>{formatDurationMinutes(durationMinutes)}</strong>
            </span>
            <div className="ads-preset-row">
              {DURATION_PRESETS.map(p => (
                <button
                  key={p.minutes}
                  type="button"
                  className={`ads-preset-btn${durationMinutes === p.minutes ? ' active' : ''}`}
                  onClick={() => setDurationMinutes(p.minutes)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '.55rem' }}>
              <input
                type="number"
                min={1}
                max={525600}
                value={customAmount}
                onChange={e => setCustomAmount(e.target.value)}
                style={{ width: '110px' }}
                aria-label="Custom duration amount"
              />
              <select
                value={customUnit}
                onChange={e => setCustomUnit(e.target.value as DurationUnit)}
                aria-label="Custom duration unit"
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
              </select>
              <button type="button" className="onboarding-btn-secondary" onClick={applyCustomDuration}>
                Apply Custom Duration
              </button>
            </div>
          </div>

          {/* Schedule */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.75rem' }}>
            <label className="campus-field">
              <span>Start Date &amp; Time (WAT, optional)</span>
              <input
                type="datetime-local"
                value={startsAtInput}
                onChange={e => setStartsAtInput(e.target.value)}
              />
            </label>
            <label className="campus-field">
              <span>Expiration Date &amp; Time (WAT, optional)</span>
              <input
                type="datetime-local"
                value={endsAtInput}
                onChange={e => setEndsAtInput(e.target.value)}
              />
            </label>
          </div>

          {/* Targeting */}
          <AudienceGroups value={audiences} onChange={setAudiences} />

          {/* Ordered Task Builder */}
          <div className="campus-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
              <span>Campaign Tasks ({tasks.length})</span>
              <div className="campus-actions">
                {CAMPAIGN_TASK_KINDS.map(kind => (
                  <button
                    key={kind}
                    type="button"
                    className="ads-preset-btn"
                    onClick={() => setTasks(prev => [...prev, makeTask(kind)])}
                  >
                    + {kind}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gap: '.75rem', marginTop: '.5rem' }}>
              {tasks.map((task, idx) => (
                <div key={task.id} className="ads-task-editor">
                  <div className="ads-task-editor-head">
                    <strong>
                      Step {idx + 1}: {TASK_KIND_LABELS[task.kind]}
                    </strong>
                    <div className="campus-actions">
                      <button
                        type="button"
                        className="ads-preset-btn"
                        disabled={idx === 0}
                        onClick={() => moveTask(idx, -1)}
                        aria-label="Move task up"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="ads-preset-btn"
                        disabled={idx === tasks.length - 1}
                        onClick={() => moveTask(idx, 1)}
                        aria-label="Move task down"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="ads-preset-btn"
                        disabled={tasks.length <= 1}
                        onClick={() => removeTask(idx)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '.6rem' }}>
                    <label className="campus-field">
                      <span>Task Type</span>
                      <select
                        value={task.kind}
                        onChange={e => updateTask(idx, { kind: e.target.value as CampaignTaskKind })}
                      >
                        {CAMPAIGN_TASK_KINDS.map(k => (
                          <option key={k} value={k}>
                            {TASK_KIND_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="campus-field">
                      <span>Task Label</span>
                      <input
                        type="text"
                        required
                        value={task.label}
                        onChange={e => updateTask(idx, { label: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="campus-field">
                    <span>Instructions</span>
                    <input
                      type="text"
                      placeholder="Optional details shown on this task card…"
                      value={task.instructions}
                      onChange={e => updateTask(idx, { instructions: e.target.value })}
                    />
                  </label>

                  {(task.kind === 'visit' || task.kind === 'download' || task.kind === 'share') && (
                    <label className="campus-field">
                      <span>Target URL {task.kind === 'visit' ? '(falls back to campaign external link)' : '(optional)'}</span>
                      <input
                        type="url"
                        placeholder="https://…"
                        value={task.url || ''}
                        onChange={e => updateTask(idx, { url: e.target.value })}
                      />
                    </label>
                  )}

                  {(task.kind === 'copy' || task.kind === 'share') && (
                    <label className="campus-field">
                      <span>Promotional Text to Copy / Share</span>
                      <textarea
                        rows={2}
                        placeholder="Text copied to clipboard or pre-filled in share sheet…"
                        value={task.copyText || ''}
                        onChange={e => updateTask(idx, { copyText: e.target.value })}
                      />
                    </label>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem', fontSize: '.86rem' }}>
                    <input
                      type="checkbox"
                      checked={task.required}
                      onChange={e => updateTask(idx, { required: e.target.checked })}
                    />
                    Compulsory task (student must complete this step to unlock access)
                  </label>
                </div>
              ))}
            </div>
          </div>

          {/* Publish Status */}
          <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem', fontSize: '.88rem' }}>
              <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />
              Enabled
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem', fontSize: '.88rem' }}>
              <input type="checkbox" checked={paused} onChange={e => setPaused(e.target.checked)} />
              Paused (saved without showing to students yet)
            </label>
          </div>

          <div className="campus-actions">
            <button type="submit" className="onboarding-btn-primary" disabled={busy}>
              {busy ? 'Saving…' : editId ? 'Save Campaign Changes' : 'Publish Campaign'}
            </button>
          </div>
        </form>
      )}

      {/* SECTION 3: ANALYTICS */}
      {section === 'analytics' && (
        <section style={{ display: 'grid', gap: '1.1rem' }}>
          <div className="ads-admin-grid">
            <div className="ads-stat-card">
              <div className="ads-stat-label">Active Campaigns</div>
              <div className="ads-stat-value">{analytics?.active_campaigns ?? 0}</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Ad Impressions</div>
              <div className="ads-stat-value">{analytics?.impressions ?? 0}</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">External Link Clicks</div>
              <div className="ads-stat-value">{analytics?.clicks ?? 0}</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Recorded Task Completions</div>
              <div className="ads-stat-value">{analytics?.task_completions ?? 0}</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Grant Completion Rate</div>
              <div className="ads-stat-value">{completionRate}%</div>
              <div className="ads-stat-sub">Grants issued ÷ impressions</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Access Grants Issued</div>
              <div className="ads-stat-value">{analytics?.grants_issued ?? 0}</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Active Grants</div>
              <div className="ads-stat-value">{analytics?.active_grants ?? 0}</div>
            </div>
            <div className="ads-stat-card">
              <div className="ads-stat-label">Expired Grants</div>
              <div className="ads-stat-value">{analytics?.expired_grants ?? 0}</div>
            </div>
          </div>

          <div className="campus-panel" style={{ overflowX: 'auto' }}>
            <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Campaign Performance</h2>
            {!analytics?.campaigns?.length ? (
              <p className="campus-muted">No campaign activity recorded yet.</p>
            ) : (
              <table className="ads-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Impressions</th>
                    <th>Clicks</th>
                    <th>Task Completions</th>
                    <th>Grants Issued</th>
                    <th>Active</th>
                    <th>Expired</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.campaigns.map(row => (
                    <tr key={row.campaign_id}>
                      <td>{row.title}</td>
                      <td>{row.impressions}</td>
                      <td>{row.clicks}</td>
                      <td>{row.task_completions}</td>
                      <td>{row.grants_issued}</td>
                      <td>{row.active_grants}</td>
                      <td>{row.expired_grants}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="campus-panel" style={{ overflowX: 'auto' }}>
            <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Performance by Academic Group</h2>
            {!analytics?.by_group?.length ? (
              <p className="campus-muted">No academic group events recorded yet.</p>
            ) : (
              <table className="ads-table">
                <thead>
                  <tr>
                    <th>College</th>
                    <th>Department</th>
                    <th>Level</th>
                    <th>Impressions</th>
                    <th>Clicks</th>
                    <th>Tasks</th>
                    <th>Grants</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.by_group.map((g, i) => (
                    <tr key={`${g.college_id}-${g.department_id}-${g.level}-${i}`}>
                      <td>{g.college_id ? collegeMap.get(g.college_id) || g.college_id : 'Unset'}</td>
                      <td>{g.department_id ? deptMap.get(g.department_id) || g.department_id : 'Unset'}</td>
                      <td>{g.level ? `${g.level}L` : 'Unset'}</td>
                      <td>{g.impressions}</td>
                      <td>{g.clicks}</td>
                      <td>{g.task_completions}</td>
                      <td>{g.grants_issued}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <p className="campaign-honesty-note">
            <strong>Measurement transparency:</strong> Counts reflect anonymous browser devices rather than verified unique individuals. Task completions and external link clicks record actions taken inside MELNEST Campus; third-party platforms (such as WhatsApp or external websites) do not send independent posting verification back to MELNEST Campus.
          </p>
        </section>
      )}

      {/* Live Preview Modal */}
      {previewCampaign && (
        <AdGateModal
          access={previewCampaign}
          previewOnly
          onClose={() => setPreviewCampaign(null)}
          onClaim={() => setPreviewCampaign(null)}
        />
      )}
    </CampusLayout>
  )
}
