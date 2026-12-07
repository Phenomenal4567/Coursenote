import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import AdminSkeleton from './AdminSkeleton'
import { RequestListSkeleton } from './PageSkeleton'
import { useConfirm } from './ConfirmDialog'
import { campusFetch, useCampus } from '../lib/campus-client'
import { requestCategories, requestStates } from '../lib/campus-content'
import { formatLagosDateTime } from '../lib/agenda'
import type { AcademicCatalogue } from '../lib/academics'

export default function HelpDesk({ admin = false }: { admin?: boolean }) {
  const router = useRouter()
  const { confirm, confirmDialog } = useConfirm()
  const base = '/api/campus/help?admin=' + (admin ? '1' : '0')

  const [id, setId] = useState('')
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [catFilter, setCatFilter] = useState('')
  const [collegeFilter, setCollegeFilter] = useState('')
  const [levelFilter, setLevelFilter] = useState('')

  const [category, setCategory] = useState(requestCategories[0])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [adminNotes, setAdminNotes] = useState('')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (typeof router.query.id === 'string') setId(router.query.id)
    if (typeof router.query.subject === 'string') setSubject(router.query.subject.slice(0, 180))
  }, [router.query.id, router.query.subject])

  const queryStr =
    `${base}&page=${page}` +
    `&q=${encodeURIComponent(q)}` +
    `&status=${encodeURIComponent(statusFilter)}` +
    `&category=${encodeURIComponent(catFilter)}` +
    (admin && collegeFilter ? `&college_id=${encodeURIComponent(collegeFilter)}` : '') +
    (admin && levelFilter ? `&level=${encodeURIComponent(levelFilter)}` : '')

  const list = useCampus<any>(queryStr)
  const detail = useCampus<any>(id ? `${base}&id=${encodeURIComponent(id)}` : '')
  const { data: catalogue } = useCampus<AcademicCatalogue>(admin ? '/api/academics' : '')

  const current = detail.data?.thread?.id === id ? detail.data : null
  const threadId = current?.thread?.id
  const threadAdminNotes = current?.thread?.admin_notes

  useEffect(() => {
    if (admin && threadId) {
      setAdminNotes(threadAdminNotes || '')
    }
  }, [admin, threadId, threadAdminNotes])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setNote('')
    try {
      const result = await campusFetch<{ id: string; messageId?: string }>(base, {
        method: 'POST',
        body: JSON.stringify({
          action: id ? 'reply' : 'create',
          id,
          category,
          subject,
          body,
        }),
      })
      setId(result.id)
      setBody('')
      setSubject('')
      list.reload()
      detail.reload()

      if (file) {
        let messageId = result.messageId
        if (!messageId) {
          const fetched = await campusFetch<any>(`${base}&id=${encodeURIComponent(result.id)}`)
          messageId = fetched?.messages?.[0]?.id
        }
        if (messageId) {
          const fd = new FormData()
          fd.append('file', file)
          const r = await fetch(`/api/campus/help-file?admin=${admin ? '1' : '0'}&id=${messageId}`, {
            method: 'POST',
            body: fd,
          })
          if (!r.ok) throw new Error('Message saved, but the attachment could not be uploaded.')
          setFile(null)
          detail.reload()
        }
      }
      setNote(id ? 'Reply sent.' : 'Request submitted! You will be notified when an administrator responds.')
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not save message.')
    } finally {
      setBusy(false)
    }
  }

  async function updateRequest(patch: { status?: string; category?: string; admin_notes?: string }) {
    if (!id) return
    if (patch.status === 'archived') {
      const ok = await confirm({
        title: 'Archive Request',
        message: 'Archive this student request? It will be closed for new student replies.',
        confirmLabel: 'Archive Request',
      })
      if (!ok) return
    }
    setBusy(true)
    setNote('')
    try {
      await campusFetch(base, {
        method: 'POST',
        body: JSON.stringify({ id, action: 'update', ...patch }),
      })
      setNote('Request updated.')
      detail.reload()
      list.reload()
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not update request.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteRequest() {
    if (!id || !admin) return
    const ok = await confirm({
      title: 'Delete Spam Request',
      message: 'Permanently delete this spam or abusive request and all its messages? This cannot be undone.',
      confirmLabel: 'Delete Request',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      await campusFetch(`${base}&id=${encodeURIComponent(id)}`, { method: 'DELETE' })
      setId('')
      setNote('Request deleted.')
      list.reload()
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not delete request.')
    } finally {
      setBusy(false)
    }
  }

  const analytics = list.data?.analytics

  return (
    <>
      {confirmDialog}

      {!admin && (
        <p className="campus-muted" style={{ marginTop: 0 }}>
          Request lecture notes, past questions, report broken links, or ask campus administrators directly. Conversations are strictly private between this browser and administrators — no account required.
        </p>
      )}

      {list.data?.migrationPending && (
        <div className="admin-banner warn" role="status">
          <strong>Database migration pending:</strong> Apply <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to enable Help &amp; Requests persistence.
        </div>
      )}

      {admin && !list.data && !list.error && <AdminSkeleton cards={6} rows={4} />}

      {/* Admin Analytics Overview */}
      {admin && analytics && (
        <section className="ads-admin-grid" aria-label="Help and requests analytics">
          <div className="ads-stat-card">
            <div className="ads-stat-label">Total Requests</div>
            <div className="ads-stat-value">{analytics.total}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Unread by Admin</div>
            <div className="ads-stat-value">{list.data?.unreadCount ?? 0}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Pending</div>
            <div className="ads-stat-value">{analytics.pending}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">In Progress / Awaiting</div>
            <div className="ads-stat-value">{analytics.inProgress + analytics.awaitingStudent}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Resolved</div>
            <div className="ads-stat-value">{analytics.resolved}</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Avg First Response</div>
            <div className="ads-stat-value">
              {analytics.avgResponseMinutes !== null ? `${analytics.avgResponseMinutes}m` : '—'}
            </div>
          </div>
        </section>
      )}

      <div className="campus-grid">
        {/* Left: Request List */}
        <section className="campus-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap', marginBottom: '.75rem' }}>
            <h2 style={{ margin: 0 }}>{admin ? 'Student Requests' : 'My Requests'}</h2>
            {!admin && id && (
              <button
                type="button"
                className="onboarding-btn-primary"
                onClick={() => {
                  setId('')
                  setBody('')
                  setFile(null)
                  setNote('')
                }}
              >
                + New Request
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gap: '.55rem', marginBottom: '.85rem' }}>
            <input
              type="search"
              placeholder="Search by subject or #reference…"
              value={q}
              onChange={e => {
                setQ(e.target.value)
                setPage(0)
              }}
              aria-label="Search requests"
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '.5rem' }}>
              <select
                value={statusFilter}
                aria-label="Filter by status"
                onChange={e => {
                  setStatusFilter(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">All Statuses</option>
                {requestStates.map(s => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={catFilter}
                aria-label="Filter by category"
                onChange={e => {
                  setCatFilter(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">All Categories</option>
                {requestCategories.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              {admin && (
                <>
                  <select
                    value={collegeFilter}
                    aria-label="Filter by college"
                    onChange={e => {
                      setCollegeFilter(e.target.value)
                      setPage(0)
                    }}
                  >
                    <option value="">All Colleges</option>
                    {(catalogue?.colleges || []).map(c => (
                      <option key={c.id} value={c.id}>
                        {c.code || c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={levelFilter}
                    aria-label="Filter by level"
                    onChange={e => {
                      setLevelFilter(e.target.value)
                      setPage(0)
                    }}
                  >
                    <option value="">All Levels</option>
                    {['100', '200', '300', '400', '500'].map(lv => (
                      <option key={lv} value={lv}>
                        {lv}L
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>

          {list.error && <p role="alert">{list.error}</p>}
          {!list.data && !list.error && <RequestListSkeleton count={4} />}

          <div style={{ display: 'grid', gap: '.55rem' }}>
            {(list.data?.items || []).map((r: any) => {
              const unread = admin ? r.admin_unread : r.student_unread
              const selected = r.id === id
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`ads-campaign-item${unread ? ' unread-notice-card' : ''}`}
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: selected ? 'var(--accent)' : undefined,
                  }}
                  onClick={() => {
                    setId(r.id)
                    setBody('')
                    setFile(null)
                    setNote('')
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.4rem', flexWrap: 'wrap' }}>
                    <strong>
                      #{r.reference} · {r.subject}
                    </strong>
                    {unread && <span className="dash-pill pinned">New</span>}
                  </div>
                  <div style={{ display: 'flex', gap: '.45rem', flexWrap: 'wrap', fontSize: '.78rem', color: 'var(--text2)' }}>
                    <span className="dash-uni-badge">{r.category}</span>
                    <span className="dash-pill upcoming">{r.status}</span>
                    <span style={{ marginLeft: 'auto' }}>{formatLagosDateTime(r.updated_at, false)}</span>
                  </div>
                </button>
              )
            })}
          </div>

          {list.data?.items?.length === 0 && (
            <p className="campus-muted" style={{ textAlign: 'center', padding: '1rem 0' }}>
              No requests found.
            </p>
          )}

          <div className="campus-actions" style={{ marginTop: '.75rem' }}>
            {page > 0 && (
              <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(page - 1)}>
                ← Previous
              </button>
            )}
            {list.data?.items?.length === 30 && (
              <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(page + 1)}>
                Next →
              </button>
            )}
          </div>
        </section>

        {/* Right: Active Conversation or New Request Form */}
        <section className="campus-panel">
          <h2 style={{ marginTop: 0 }}>
            {id
              ? current
                ? `#${current.thread.reference} · ${current.thread.subject}`
                : 'Loading conversation…'
              : admin
              ? 'Select a Student Request'
              : 'Submit a New Request'}
          </h2>

          {detail.error && <p role="alert">{detail.error}</p>}

          {current && (
            <div style={{ display: 'grid', gap: '.85rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="dash-uni-badge">{current.thread.category}</span>
                <span className="dash-pill pinned">{current.thread.status}</span>
                <small className="campus-muted">
                  Submitted {formatLagosDateTime(current.thread.created_at, false)}
                </small>
              </div>

              {admin && (
                <fieldset className="ads-task-editor">
                  <legend style={{ fontWeight: 700, fontSize: '.85rem' }}>Administrator Controls</legend>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.55rem' }}>
                    <label className="campus-field">
                      <span>Status</span>
                      <select
                        value={current.thread.status}
                        disabled={busy}
                        onChange={e => void updateRequest({ status: e.target.value })}
                      >
                        {requestStates.map(s => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="campus-field">
                      <span>Category</span>
                      <select
                        value={current.thread.category}
                        disabled={busy}
                        onChange={e => void updateRequest({ category: e.target.value })}
                      >
                        {requestCategories.map(c => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="campus-field">
                    <span>Private Admin Notes (never visible to students)</span>
                    <textarea
                      rows={2}
                      value={adminNotes}
                      onChange={e => setAdminNotes(e.target.value)}
                      placeholder="Internal notes for campus administrators…"
                    />
                  </label>

                  <div className="campus-actions">
                    <button
                      type="button"
                      className="onboarding-btn-secondary"
                      disabled={busy}
                      onClick={() => void updateRequest({ admin_notes: adminNotes })}
                    >
                      Save Private Notes
                    </button>
                    {current.thread.status === 'closed' && (
                      <button
                        type="button"
                        className="onboarding-btn-secondary"
                        disabled={busy}
                        onClick={() => void updateRequest({ status: 'in progress' })}
                      >
                        Reopen Request
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-danger"
                      disabled={busy}
                      onClick={() => void deleteRequest()}
                    >
                      Delete Spam
                    </button>
                  </div>
                </fieldset>
              )}

              {/* Messages Thread */}
              <div style={{ display: 'grid', gap: '.65rem' }}>
                {current.messages.map((m: any) => (
                  <article
                    key={m.id}
                    className={`ads-campaign-item${m.staff ? ' unread-notice-card' : ''}`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '.8rem' }}>
                      <strong>{m.staff ? 'Campus Administrator' : 'Student'}</strong>
                      <span className="campus-muted">{formatLagosDateTime(m.created_at, false)}</span>
                    </div>
                    <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{m.body}</p>
                    {m.campus_attachments?.length > 0 && (
                      <div className="campus-actions">
                        {m.campus_attachments.map((a: any) => (
                          <a
                            key={a.id}
                            href={`/api/campus/help-file?admin=${admin ? '1' : '0'}&id=${a.id}`}
                            className="onboarding-btn-secondary"
                          >
                            📎 {a.name}
                          </a>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )}

          {((!id && !admin) || (current && !['closed', 'archived'].includes(current.thread.status))) && (
            <form onSubmit={send} style={{ display: 'grid', gap: '.75rem' }}>
              {!id && (
                <>
                  <label className="campus-field">
                    <span>Category *</span>
                    <select value={category} onChange={e => setCategory(e.target.value)}>
                      {requestCategories.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="campus-field">
                    <span>Subject *</span>
                    <input
                      required
                      maxLength={180}
                      placeholder="e.g. Request for CSC 201 Past Questions or broken PDF link"
                      value={subject}
                      onChange={e => setSubject(e.target.value)}
                    />
                  </label>
                </>
              )}
              <label className="campus-field">
                <span>{id ? 'Reply Message *' : 'Details *'}</span>
                <textarea
                  required
                  rows={4}
                  maxLength={4000}
                  placeholder={id ? 'Write your reply…' : 'Include course code, level, or details to help us respond quickly…'}
                  value={body}
                  onChange={e => setBody(e.target.value)}
                />
              </label>
              <label className="campus-field">
                <span>Optional Supporting File (PDF, PNG, JPEG, WebP · max 4 MB)</span>
                <input
                  key={id || 'new'}
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={e => setFile(e.target.files?.[0] || null)}
                />
              </label>
              <button className="onboarding-btn-primary" disabled={busy} type="submit">
                {busy ? 'Saving…' : id ? 'Send Reply' : 'Submit Request'}
              </button>
            </form>
          )}

          {note && (
            <p role="status" style={{ marginTop: '.75rem', fontSize: '.86rem', color: 'var(--accent2)' }}>
              {note}
            </p>
          )}
        </section>
      </div>
    </>
  )
}
