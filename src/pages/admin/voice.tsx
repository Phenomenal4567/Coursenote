import { FormEvent, useEffect, useState } from 'react'
import AdminShell from '../../components/AdminShell'
import AdminSkeleton from '../../components/AdminSkeleton'
import { useConfirm } from '../../components/ConfirmDialog'
import AudienceGroups from '../../components/AudienceGroups'
import { adminPage, type Audience } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import { formatLagosDateTime, lagosInputToISO, toLagosInputDateTime } from '../../lib/agenda'
import type { VoiceSchedule } from '../../lib/campus-content'

export const getServerSideProps = adminPage

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function AdminVoicePage() {
  const { confirm, confirmDialog } = useConfirm()
  const [section, setSection] = useState<'moderation' | 'polls' | 'controls'>('moderation')
  const [statusFilter, setStatusFilter] = useState<string>('pending')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)

  const { data, error, reload } = useCampus<any>(
    `/api/campus/voice?admin=1${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ''}`
  )

  // Settings form state
  const [cfg, setCfg] = useState({
    voice: true,
    discussions: true,
    polls: true,
    posting: true,
    comments: true,
    reactions: true,
    moderate: true,
    hourly_limit: 12,
    max_message_length: 1800,
    voice_opens: '',
    voice_closes: '',
    scheduleEnabled: false,
    scheduleDays: [5] as number[], // Default Friday
    scheduleStart: '18:00',
    scheduleEnd: '23:59',
  })

  useEffect(() => {
    if (!data?.config) return
    const c = data.config
    const sc = (c.voice_schedule || {}) as VoiceSchedule
    setCfg({
      voice: Boolean(c.voice),
      discussions: Boolean(c.discussions),
      polls: Boolean(c.polls),
      posting: Boolean(c.posting),
      comments: Boolean(c.comments),
      reactions: c.reactions !== false,
      moderate: Boolean(c.moderate),
      hourly_limit: Number(c.hourly_limit || 12),
      max_message_length: Number(c.max_message_length || 1800),
      voice_opens: toLagosInputDateTime(c.voice_opens),
      voice_closes: toLagosInputDateTime(c.voice_closes),
      scheduleEnabled: Boolean(sc.enabled),
      scheduleDays: Array.isArray(sc.days) && sc.days.length ? sc.days : [5],
      scheduleStart: sc.startTime || '18:00',
      scheduleEnd: sc.endTime || '23:59',
    })
  }, [data?.config])

  // Poll builder state
  const [editPollId, setEditPollId] = useState<string | null>(null)
  const [pollQ, setPollQ] = useState('')
  const [pollDesc, setPollDesc] = useState('')
  const [pollOptions, setPollOptions] = useState(['', ''])
  const [pollMultiple, setPollMultiple] = useState(false)
  const [pollResults, setPollResults] = useState(true)
  const [pollDraft, setPollDraft] = useState(false)
  const [pollNotify, setPollNotify] = useState(true)
  const [pollOpens, setPollOpens] = useState('')
  const [pollCloses, setPollCloses] = useState('')
  const [pollAudiences, setPollAudiences] = useState<Audience[]>([])

  function notify(text: string, kind: 'ok' | 'err' = 'ok') {
    setMsg({ text, kind })
  }

  async function saveSettings(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      await campusFetch('/api/campus/voice?admin=1', {
        method: 'POST',
        body: JSON.stringify({
          action: 'settings',
          voice: cfg.voice,
          discussions: cfg.discussions,
          polls: cfg.polls,
          posting: cfg.posting,
          comments: cfg.comments,
          reactions: cfg.reactions,
          moderate: cfg.moderate,
          hourly_limit: Number(cfg.hourly_limit),
          max_message_length: Number(cfg.max_message_length),
          voice_opens: cfg.voice_opens ? lagosInputToISO(cfg.voice_opens) : null,
          voice_closes: cfg.voice_closes ? lagosInputToISO(cfg.voice_closes) : null,
          voice_schedule: {
            enabled: cfg.scheduleEnabled,
            days: cfg.scheduleDays,
            startTime: cfg.scheduleStart,
            endTime: cfg.scheduleEnd,
          },
        }),
      })
      notify('Student Voice settings & schedule saved immediately.')
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save settings.', 'err')
    } finally {
      setBusy(false)
    }
  }

  async function moderate(id: string, action: string) {
    if (action === 'delete') {
      const ok = await confirm({
        title: 'Delete Discussion Message',
        message: 'Permanently delete this anonymous student message?',
        confirmLabel: 'Delete Message',
        danger: true,
      })
      if (!ok) return
    }
    if (action === 'restrict') {
      const ok = await confirm({
        title: 'Restrict Anonymous Session',
        message: 'Restrict this anonymous browser session from posting in Student Voice and voting in polls?',
        confirmLabel: 'Restrict Session',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setMsg(null)
    try {
      await campusFetch('/api/campus/voice?admin=1', {
        method: 'POST',
        body: JSON.stringify({ action, id }),
      })
      notify(`Action "${action}" applied.`)
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Moderation failed.', 'err')
    } finally {
      setBusy(false)
    }
  }

  function resetPollForm() {
    setEditPollId(null)
    setPollQ('')
    setPollDesc('')
    setPollOptions(['', ''])
    setPollMultiple(false)
    setPollResults(true)
    setPollDraft(false)
    setPollNotify(true)
    setPollOpens('')
    setPollCloses('')
    setPollAudiences([])
  }

  function startEditPoll(p: any) {
    setEditPollId(p.id)
    setPollQ(p.question)
    setPollDesc(p.description || '')
    setPollOptions(Array.isArray(p.options) && p.options.length >= 2 ? [...p.options] : ['', ''])
    setPollMultiple(Boolean(p.multiple))
    setPollResults(p.results !== false)
    setPollDraft(Boolean(p.draft))
    setPollNotify(false)
    setPollOpens(toLagosInputDateTime(p.opens))
    setPollCloses(toLagosInputDateTime(p.closes))
    setPollAudiences(p.audience && Object.keys(p.audience).length ? [p.audience] : [])
    setSection('polls')
  }

  async function savePoll(e: FormEvent) {
    e.preventDefault()
    const cleanOpts = pollOptions.map(o => o.trim()).filter(Boolean)
    if (cleanOpts.length < 2) return notify('Add at least 2 distinct options.', 'err')
    setBusy(true)
    setMsg(null)
    try {
      await campusFetch('/api/campus/voice?admin=1', {
        method: 'POST',
        body: JSON.stringify({
          action: editPollId ? 'editPoll' : 'poll',
          id: editPollId || undefined,
          question: pollQ,
          description: pollDesc,
          options: cleanOpts,
          multiple: pollMultiple,
          results: pollResults,
          draft: pollDraft,
          notifyStudents: !editPollId && !pollDraft && pollNotify,
          opens: pollOpens ? lagosInputToISO(pollOpens) : new Date().toISOString(),
          closes: pollCloses ? lagosInputToISO(pollCloses) : null,
          audience: pollAudiences[0] || {},
        }),
      })
      notify(editPollId ? 'Poll updated.' : pollDraft ? 'Poll draft saved.' : 'Poll published!')
      resetPollForm()
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save poll.', 'err')
    } finally {
      setBusy(false)
    }
  }

  async function pollAction(id: string, action: string, extra: Record<string, unknown> = {}) {
    if (action === 'deletePoll') {
      const ok = await confirm({
        title: 'Delete Poll',
        message: 'Permanently delete this poll and all its anonymous votes? This action cannot be undone.',
        confirmLabel: 'Delete Poll',
        danger: true,
      })
      if (!ok) return
    }
    setBusy(true)
    setMsg(null)
    try {
      await campusFetch('/api/campus/voice?admin=1', {
        method: 'POST',
        body: JSON.stringify({ action, id, ...extra }),
      })
      notify('Poll updated.')
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Poll action failed.', 'err')
    } finally {
      setBusy(false)
    }
  }

  const analytics = data?.analytics

  return (
    <AdminShell
      title="Student Voice & Polls"
      subtitle="Moderate anonymous student discussions, publish targeted campus polls, and enforce opening-hour schedules."
    >
      {confirmDialog}

      {data?.migrationPending && (
        <div className="admin-banner warn" role="status">
          <strong>Database migration pending:</strong> Apply <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to enable Student Voice, Polls, Reactions, and Moderation.
        </div>
      )}

      {(error || msg) && (
        <div className={`admin-banner ${error || msg?.kind === 'err' ? 'error' : 'success'}`} role="status">
          {msg?.text || error}
        </div>
      )}

      {!data && !error && <AdminSkeleton cards={5} rows={4} />}

      {/* Analytics Overview */}
      {analytics && (
        <section className="ads-admin-grid" aria-label="Student Voice analytics">
          <div className="ads-stat-card">
            <div className="ads-stat-label">Total Discussions</div>
            <div className="ads-stat-value">{analytics.totalPosts}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Pending Approval</div>
            <div className="ads-stat-value">{analytics.pendingModeration}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Open Reports</div>
            <div className="ads-stat-value">{analytics.reportedMessages}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Active Polls</div>
            <div className="ads-stat-value">{analytics.activePolls}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Total Poll Votes</div>
            <div className="ads-stat-value">{analytics.totalVotes}</div>
            <div className="ads-stat-sub">Anonymous browser devices</div>
          </div>
        </section>
      )}

      <div className="materials-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'moderation'}
          className={`dash-scope-chip${section === 'moderation' ? ' active' : ''}`}
          onClick={() => setSection('moderation')}
        >
          Moderation ({analytics?.pendingModeration ?? 0} pending · {analytics?.reportedMessages ?? 0} reports)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'polls'}
          className={`dash-scope-chip${section === 'polls' ? ' active' : ''}`}
          onClick={() => setSection('polls')}
        >
          Polls ({data?.polls?.length ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'controls'}
          className={`dash-scope-chip${section === 'controls' ? ' active' : ''}`}
          onClick={() => setSection('controls')}
        >
          Controls &amp; Schedule
        </button>
      </div>

      {/* ─── TAB 1: MODERATION ─────────────────────────────────────────────── */}
      {section === 'moderation' && (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {(data?.reports?.length || 0) > 0 && (
            <section className="campus-panel">
              <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Open Reports ({data.reports.length})</h2>
              <div style={{ display: 'grid', gap: '.6rem' }}>
                {data.reports.map((rep: any) => (
                  <article key={rep.id} className="ads-campaign-item">
                    <p style={{ margin: 0 }}>
                      <strong>Reason:</strong> {rep.reason}
                    </p>
                    <div className="campus-actions">
                      <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void moderate(rep.id, 'review')}>
                        Mark Report Reviewed
                      </button>
                      {rep.post_id && (
                        <>
                          <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void moderate(rep.post_id, 'hide')}>
                            Hide Post
                          </button>
                          <button type="button" className="btn-danger" disabled={busy} onClick={() => void moderate(rep.post_id, 'restrict')}>
                            Restrict Session
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section className="campus-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem', marginBottom: '.85rem' }}>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>Anonymous Discussions</h2>
              <div className="campus-actions">
                {['pending', 'published', 'hidden', 'rejected', ''].map(st => (
                  <button
                    key={st || 'all'}
                    type="button"
                    className={`ads-preset-btn${statusFilter === st ? ' active' : ''}`}
                    onClick={() => setStatusFilter(st)}
                  >
                    {st || 'All'}
                  </button>
                ))}
              </div>
            </div>

            {(data?.posts || []).length === 0 ? (
              <p className="campus-muted">No discussions in this queue.</p>
            ) : (
              <div style={{ display: 'grid', gap: '.75rem' }}>
                {data.posts.map((p: any) => (
                  <article key={p.id} className="ads-campaign-item">
                    <div style={{ display: 'flex', gap: '.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <strong>{p.authorLabel}</strong>
                      <span className="dash-pill pinned">{p.status}</span>
                      {p.pinned && <span className="dash-pill upcoming">Pinned</span>}
                      {p.closed && <span className="dash-pill past">Closed</span>}
                      <small className="campus-muted" style={{ marginLeft: 'auto' }}>
                        {formatLagosDateTime(p.created_at, false)}
                      </small>
                    </div>
                    <p style={{ margin: '.2rem 0', whiteSpace: 'pre-wrap' }}>{p.body}</p>
                    <div className="campus-actions">
                      {p.status !== 'published' && (
                        <button type="button" className="onboarding-btn-primary" disabled={busy} onClick={() => void moderate(p.id, 'approve')}>
                          Approve
                        </button>
                      )}
                      {p.status === 'pending' && (
                        <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void moderate(p.id, 'reject')}>
                          Reject
                        </button>
                      )}
                      {p.status === 'published' && (
                        <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void moderate(p.id, 'hide')}>
                          Hide
                        </button>
                      )}
                      <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void moderate(p.id, p.pinned ? 'unpin' : 'pin')}>
                        {p.pinned ? 'Unpin' : 'Pin'}
                      </button>
                      <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void moderate(p.id, p.closed ? 'reopen' : 'close')}>
                        {p.closed ? 'Reopen' : 'Close'}
                      </button>
                      <button type="button" className="btn-danger" disabled={busy} onClick={() => void moderate(p.id, 'restrict')}>
                        Restrict Session
                      </button>
                      <button type="button" className="btn-danger" disabled={busy} onClick={() => void moderate(p.id, 'delete')}>
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ─── TAB 2: POLLS MANAGER ──────────────────────────────────────────── */}
      {section === 'polls' && (
        <div className="campus-grid">
          <form onSubmit={savePoll} className="campus-panel" style={{ display: 'grid', gap: '.8rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0 }}>{editPollId ? 'Edit Poll' : 'Create Poll'}</h2>
              {editPollId && (
                <button type="button" className="onboarding-btn-secondary" onClick={resetPollForm}>
                  Cancel Edit
                </button>
              )}
            </div>

            <label className="campus-field">
              <span>Poll Question / Title *</span>
              <input required maxLength={240} value={pollQ} onChange={e => setPollQ(e.target.value)} />
            </label>

            <label className="campus-field">
              <span>Description (optional)</span>
              <textarea rows={2} maxLength={1000} value={pollDesc} onChange={e => setPollDesc(e.target.value)} />
            </label>

            <div className="campus-field">
              <span>Answer Options (2–10 · locked after first vote)</span>
              <div style={{ display: 'grid', gap: '.45rem' }}>
                {pollOptions.map((opt, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '.45rem' }}>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      placeholder={`Option ${idx + 1}`}
                      value={opt}
                      onChange={e => setPollOptions(prev => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                      style={{ flex: 1 }}
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        className="onboarding-btn-secondary"
                        onClick={() => setPollOptions(prev => prev.filter((_, i) => i !== idx))}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {pollOptions.length < 10 && (
                <button
                  type="button"
                  className="ads-preset-btn"
                  style={{ width: 'fit-content', marginTop: '.35rem' }}
                  onClick={() => setPollOptions(prev => [...prev, ''])}
                >
                  + Add Option
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '.6rem' }}>
              <label className="campus-field">
                <span>Opens (WAT, optional)</span>
                <input type="datetime-local" value={pollOpens} onChange={e => setPollOpens(e.target.value)} />
              </label>
              <label className="campus-field">
                <span>Closes (WAT, optional)</span>
                <input type="datetime-local" value={pollCloses} onChange={e => setPollCloses(e.target.value)} />
              </label>
            </div>

            <AudienceGroups value={pollAudiences} onChange={a => setPollAudiences(a.slice(0, 1))} />

            <div style={{ display: 'grid', gap: '.45rem', fontSize: '.86rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}>
                <input type="checkbox" checked={pollMultiple} onChange={e => setPollMultiple(e.target.checked)} />
                Allow multiple-choice selection
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}>
                <input type="checkbox" checked={pollResults} onChange={e => setPollResults(e.target.checked)} />
                Allow students to view live vote totals &amp; percentages
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}>
                <input type="checkbox" checked={pollDraft} onChange={e => setPollDraft(e.target.checked)} />
                Save as Draft (hidden until published)
              </label>
              {!editPollId && !pollDraft && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '.45rem' }}>
                  <input type="checkbox" checked={pollNotify} onChange={e => setPollNotify(e.target.checked)} />
                  Send push &amp; inbox notification to eligible students
                </label>
              )}
            </div>

            <button type="submit" className="onboarding-btn-primary" disabled={busy}>
              {busy ? 'Saving…' : editPollId ? 'Save Poll Changes' : pollDraft ? 'Save Draft Poll' : 'Publish Poll'}
            </button>
          </form>

          <section className="campus-panel">
            <h2 style={{ marginTop: 0 }}>Existing Polls ({data?.polls?.length ?? 0})</h2>
            <div style={{ display: 'grid', gap: '.75rem' }}>
              {(data?.polls || []).map((p: any) => (
                <article key={p.id} className="ads-campaign-item">
                  <div style={{ display: 'flex', gap: '.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong>{p.question}</strong>
                    <span className="dash-pill pinned">
                      {p.archived ? 'Archived' : p.draft ? 'Draft' : p.closed ? 'Closed' : 'Live'}
                    </span>
                    <span className="dash-uni-badge">{p.totalVotes ?? 0} votes</span>
                  </div>
                  <div style={{ fontSize: '.82rem', color: 'var(--text2)' }}>
                    {p.options.map((opt: string, i: number) => (
                      <div key={i}>
                        • {opt}: <strong>{p.totals?.[i] ?? 0}</strong>
                      </div>
                    ))}
                  </div>
                  <div className="campus-actions">
                    <button type="button" className="onboarding-btn-secondary" onClick={() => startEditPoll(p)}>
                      Edit
                    </button>
                    <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void pollAction(p.id, 'duplicatePoll')}>
                      Duplicate
                    </button>
                    {p.draft && (
                      <button type="button" className="onboarding-btn-primary" disabled={busy} onClick={() => void pollAction(p.id, 'publishPoll')}>
                        Publish
                      </button>
                    )}
                    {!p.draft && !p.archived && (
                      <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void pollAction(p.id, p.closed ? 'reopenPoll' : 'closePoll')}>
                        {p.closed ? 'Reopen' : 'Close'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="onboarding-btn-secondary"
                      disabled={busy}
                      onClick={() => void pollAction(p.id, 'toggleResults', { results: !p.results })}
                    >
                      Results: {p.results ? 'Visible' : 'Hidden'}
                    </button>
                    {!p.archived && (
                      <button type="button" className="onboarding-btn-secondary" disabled={busy} onClick={() => void pollAction(p.id, 'archivePoll')}>
                        Archive
                      </button>
                    )}
                    <button type="button" className="btn-danger" disabled={busy} onClick={() => void pollAction(p.id, 'deletePoll')}>
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ─── TAB 3: CONTROLS & RECURRING SCHEDULE ──────────────────────────── */}
      {section === 'controls' && (
        <form onSubmit={saveSettings} className="campus-panel" style={{ display: 'grid', gap: '1rem' }}>
          <h2 style={{ margin: 0 }}>Feature Toggles, Limits &amp; Weekly Schedule (Africa/Lagos WAT)</h2>
          <p className="campus-muted" style={{ margin: 0, fontSize: '.85rem' }}>
            Every toggle is enforced strictly on the backend and takes effect immediately without redeployment.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '.6rem', fontSize: '.9rem' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.voice} onChange={e => setCfg(c => ({ ...c, voice: e.target.checked }))} />
              <strong>Enable Student Voice globally</strong>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.discussions} onChange={e => setCfg(c => ({ ...c, discussions: e.target.checked }))} />
              Enable Anonymous Discussions
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.polls} onChange={e => setCfg(c => ({ ...c, polls: e.target.checked }))} />
              Enable Interactive Polls
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.posting} onChange={e => setCfg(c => ({ ...c, posting: e.target.checked }))} />
              Allow New Anonymous Messages
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.comments} onChange={e => setCfg(c => ({ ...c, comments: e.target.checked }))} />
              Allow Discussion Replies
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.reactions} onChange={e => setCfg(c => ({ ...c, reactions: e.target.checked }))} />
              Allow Message Reactions
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <input type="checkbox" checked={cfg.moderate} onChange={e => setCfg(c => ({ ...c, moderate: e.target.checked }))} />
              Require Moderator Approval Before Public Visibility
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '.75rem' }}>
            <label className="campus-field">
              <span>Max Message Length (100–5000 chars)</span>
              <input
                type="number"
                min={100}
                max={5000}
                value={cfg.max_message_length}
                onChange={e => setCfg(c => ({ ...c, max_message_length: Number(e.target.value) }))}
              />
            </label>
            <label className="campus-field">
              <span>Hourly Submission Limit per Device (1–100)</span>
              <input
                type="number"
                min={1}
                max={100}
                value={cfg.hourly_limit}
                onChange={e => setCfg(c => ({ ...c, hourly_limit: Number(e.target.value) }))}
              />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.75rem' }}>
            <label className="campus-field">
              <span>One-Off Open Window Start (WAT, optional)</span>
              <input
                type="datetime-local"
                value={cfg.voice_opens}
                onChange={e => setCfg(c => ({ ...c, voice_opens: e.target.value }))}
              />
            </label>
            <label className="campus-field">
              <span>One-Off Open Window End (WAT, optional)</span>
              <input
                type="datetime-local"
                value={cfg.voice_closes}
                onChange={e => setCfg(c => ({ ...c, voice_closes: e.target.value }))}
              />
            </label>
          </div>

          <fieldset className="ads-task-editor">
            <legend style={{ fontWeight: 700, fontSize: '.88rem' }}>Recurring Weekly Schedule (e.g. Friday Evenings WAT)</legend>
            <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem', fontSize: '.88rem' }}>
              <input
                type="checkbox"
                checked={cfg.scheduleEnabled}
                onChange={e => setCfg(c => ({ ...c, scheduleEnabled: e.target.checked }))}
              />
              Enforce recurring weekly opening hours
            </label>
            <div style={{ display: 'flex', gap: '.4rem', flexWrap: 'wrap' }}>
              {DAY_LABELS.map((label, dayIdx) => {
                const active = cfg.scheduleDays.includes(dayIdx)
                return (
                  <button
                    key={label}
                    type="button"
                    className={`ads-preset-btn${active ? ' active' : ''}`}
                    onClick={() =>
                      setCfg(c => ({
                        ...c,
                        scheduleDays: active
                          ? c.scheduleDays.filter(d => d !== dayIdx)
                          : [...c.scheduleDays, dayIdx].sort(),
                      }))
                    }
                  >
                    {label}
                  </button>
                )
              })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '.6rem' }}>
              <label className="campus-field">
                <span>Opens at (WAT)</span>
                <input
                  type="time"
                  value={cfg.scheduleStart}
                  onChange={e => setCfg(c => ({ ...c, scheduleStart: e.target.value }))}
                />
              </label>
              <label className="campus-field">
                <span>Closes at (WAT)</span>
                <input
                  type="time"
                  value={cfg.scheduleEnd}
                  onChange={e => setCfg(c => ({ ...c, scheduleEnd: e.target.value }))}
                />
              </label>
            </div>
          </fieldset>

          <div>
            <button type="submit" className="onboarding-btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Student Voice Controls'}
            </button>
          </div>
        </form>
      )}
    </AdminShell>
  )
}
