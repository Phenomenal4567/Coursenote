import { useState, useMemo, useEffect } from 'react'
import Head from 'next/head'
import { brand } from '../lib/brand'
import Link from 'next/link'
import { GetServerSideProps } from 'next'
import { useRouter } from 'next/router'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import AudienceGroups from '../components/AudienceGroups'
import PushOptInBanner from '../components/PushOptInBanner'
import { AgendaCardsSkeleton } from '../components/PageSkeleton'
import { persistLocalProfile, readLocalProfile } from '../components/OnboardingWizard'
import { useConfirm } from '../components/ConfirmDialog'
import type { AgendaItem } from '../lib/supabase'
import type { Audience } from '../lib/campus-api'
import { agendaForDevice } from '../lib/agenda-publication'
import {
  describeProfile,
  LASUSTECH_SEED_CATALOGUE,
  validSelection,
  type AcademicCatalogue,
  type AcademicProfile,
} from '../lib/academics'
import { loadAcademicCatalogue, loadStudentProfile } from '../lib/academics-server'
import { describeAudienceGroups, matchesAudiences, normalizeAudienceGroups } from '../lib/targeting'
import { campusFetch } from '../lib/campus-client'
import {
  formatLagosDateTime,
  toLagosInputDateTime,
  lagosInputToISO,
  getEventStatus,
} from '../lib/agenda'
import { verifyAdminToken } from '../lib/auth'

interface Props {
  initialUpdates: AgendaItem[]
  total: number
  currentPage: number
  totalPages: number
  error: string | null
  isAdmin: boolean
  catalogue: AcademicCatalogue
  initialProfile: AcademicProfile | null
}

const ITEMS_PER_PAGE = 10

export default function AgendaPage({
  initialUpdates,
  total,
  currentPage,
  totalPages,
  error: serverError,
  isAdmin,
  catalogue,
  initialProfile,
}: Props) {
  const router = useRouter()
  const { confirm, confirmDialog } = useConfirm()
  const [updates, setUpdates] = useState<AgendaItem[]>(initialUpdates)
  const [profile, setProfile] = useState<AcademicProfile | null>(initialProfile)
  useEffect(() => setUpdates(initialUpdates), [initialUpdates])
  useEffect(() => setProfile(initialProfile), [initialProfile])
  const [search, setSearch] = useState((router.query.q as string) || '')
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'announcements' | 'past'>('all')
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Keep saved academic cohort synced between localStorage, cookie, and server
  useEffect(() => {
    const stored = readLocalProfile()
    if (initialProfile) {
      if (JSON.stringify(stored) !== JSON.stringify(initialProfile)) {
        persistLocalProfile(initialProfile)
      }
      return
    }
    let active = true
    if (stored && validSelection(catalogue, stored)) {
      campusFetch<{ profile: AcademicProfile }>('/api/academics', stored, 'PUT')
        .then(res => {
          if (!active) return
          setProfile(res.profile)
          void router.replace(router.asPath)
        })
        .catch(() => {
          if (!active) return
          setProfile(stored)
        })
    }
    return () => {
      active = false
    }
  }, [initialProfile, catalogue, router])

  useEffect(() => {
    const onProfileChange = () => {
      const latest = readLocalProfile()
      if (!latest || !validSelection(catalogue, latest)) return
      setProfile(latest)
      if (JSON.stringify(latest) !== JSON.stringify(initialProfile)) {
        void router.replace(router.asPath)
      }
    }
    window.addEventListener('campus:profile-updated', onProfileChange)
    return () => window.removeEventListener('campus:profile-updated', onProfileChange)
  }, [catalogue, initialProfile, router])

  const profileSummary = useMemo(() => describeProfile(catalogue, profile), [catalogue, profile])

  // ─── ADMIN INLINE EDIT & DELETE STATE ───────────────────────────────────────
  const [editModalItem, setEditModalItem] = useState<AgendaItem | null>(null)
  const [editForm, setEditForm] = useState({ title: '', message: '', event_date: '' })
  const [editAudiences, setEditAudiences] = useState<Audience[]>([])
  const [editSaving, setEditSaving] = useState(false)
  const [adminToast, setAdminToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null)

  function showAdminToast(text: string, type: 'success' | 'error' = 'success') {
    setAdminToast({ text, type })
    setTimeout(() => setAdminToast(null), 4000)
  }

  function handleOpenEditModal(item: AgendaItem) {
    setEditModalItem(item)
    setEditForm({
      title: item.title,
      message: item.message,
      event_date: toLagosInputDateTime(item.event_date),
    })
    setEditAudiences(normalizeAudienceGroups(item.audiences) as Audience[])
  }

  function handleCloseEditModal() {
    setEditModalItem(null)
    setEditForm({ title: '', message: '', event_date: '' })
    setEditAudiences([])
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!editModalItem) return
    if (!editForm.title.trim() || !editForm.message.trim()) {
      return showAdminToast('Title and message are required.', 'error')
    }
    const hasSpecificUnit = editAudiences.some(
      g => Boolean(g.college_id || g.department_id || g.programme_id || g.level)
    )
    if (editAudiences.length > 0 && !hasSpecificUnit) {
      return showAdminToast(
        'Select at least a College, Department, or Level, or switch to Campus-Wide Broadcast.',
        'error'
      )
    }

    setEditSaving(true)
    try {
      let isoDate: string | null = null
      if (editForm.event_date) {
        isoDate = lagosInputToISO(editForm.event_date)
      }

      const res = await fetch('/api/admin/agenda', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editModalItem.id,
          title: editForm.title.trim(),
          message: editForm.message.trim(),
          event_date: isoDate,
          category: editModalItem.category,
          priority: editModalItem.priority,
          pinned: editModalItem.pinned,
          audiences: editAudiences,
        }),
      })

      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update')

      setUpdates(prev =>
        prev.map(item => (item.id === editModalItem.id ? data.item : item))
      )
      showAdminToast('Update corrected successfully!')
      handleCloseEditModal()
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update'
      showAdminToast(message, 'error')
    } finally {
      setEditSaving(false)
    }
  }

  async function handleDelete(id: string, title: string) {
    const ok = await confirm({
      title: 'Delete School Update',
      message: `Delete "${title}"? This cannot be undone and will immediately remove it from the public School Agenda.`,
      confirmLabel: 'Delete Update',
      danger: true,
    })
    if (!ok) return

    try {
      const res = await fetch(`/api/admin/agenda?id=${id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to delete update')

      setUpdates(prev => prev.filter(item => item.id !== id))
      showAdminToast('Update deleted successfully.')
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to delete update'
      showAdminToast(message, 'error')
    }
  }

  // Local client-side double-lock cohort filter + tab and search query
  const filteredUpdates = useMemo(() => {
    let list = updates.filter(item =>
      matchesAudiences(normalizeAudienceGroups(item.audiences), profile)
    )

    if (search.trim()) {
      const q = search.toLowerCase().trim()
      list = list.filter(
        item =>
          item.title.toLowerCase().includes(q) ||
          item.message.toLowerCase().includes(q)
      )
    }

    if (statusFilter === 'upcoming') {
      list = list.filter(item => getEventStatus(item.event_date) === 'upcoming')
    } else if (statusFilter === 'announcements') {
      list = list.filter(item => getEventStatus(item.event_date) === 'announcement')
    } else if (statusFilter === 'past') {
      list = list.filter(item => getEventStatus(item.event_date) === 'past')
    }

    return list
  }, [updates, profile, search, statusFilter])

  async function handlePageChange(newPage: number) {
    if (newPage < 1 || newPage > totalPages) return
    const query: Record<string, string> = { page: String(newPage) }
    if (search.trim()) query.q = search.trim()
    setIsRefreshing(true)
    try {
      await router.push({ pathname: '/agenda', query }, undefined, { scroll: true })
    } finally {
      setIsRefreshing(false)
    }
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault()
    const query: Record<string, string> = { page: '1' }
    if (search.trim()) query.q = search.trim()
    router.push({ pathname: '/agenda', query }, undefined, { scroll: false })
  }

  async function handleRefresh() {
    setIsRefreshing(true)
    try {
      await router.replace(router.asPath)
    } finally {
      setIsRefreshing(false)
    }
  }

  const focusedItemId = typeof router.query.item === 'string' ? router.query.item : ''

  async function handleShareUpdate(update: AgendaItem) {
    const shareUrl = `${window.location.origin}/agenda?item=${encodeURIComponent(update.id)}`
    const shareText = `${update.title} — ${brand.name}`
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: update.title, text: shareText, url: shareUrl })
        return
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl)
      showAdminToast('Announcement link copied to clipboard.')
    } catch {
      showAdminToast('Copy this link from your browser address bar.', 'error')
    }
  }

  return (
    <>
      <Head>
        <title>{'Campus agenda · ' + brand.name}</title>
        <meta
          name="description"
          content="Live school updates, assignment submission deadlines, test schedules, and faculty notices in Africa/Lagos time."
        />
      </Head>

      <Navbar />
      {confirmDialog}

      <main className="agenda-page-main">
        {/* ADMIN NOTIFICATION TOAST */}
        {adminToast && (
          <div
            className={`alert alert-${adminToast.type}`}
            style={{
              position: 'fixed',
              top: '5rem',
              right: '1.5rem',
              zIndex: 9999,
              boxShadow: '0 8px 30px rgba(0,0,0,.4)',
            }}
          >
            {adminToast.type === 'success' ? '✅' : '⚠️'} {adminToast.text}
          </div>
        )}

        {/* ADMIN CONTROL BAR (Visible when logged in as admin) */}
        {isAdmin && (
          <div className="agenda-admin-banner">
            <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
              <span>🛡️</span>
              <span>
                <strong>Admin Mode:</strong> You can edit or delete updates directly from each card below.
              </span>
            </div>
            <Link
              href="/admin/dashboard#agenda"
              className="btn-secondary"
              style={{
                width: 'auto',
                padding: '.35rem .85rem',
                fontSize: '.78rem',
                textDecoration: 'none',
              }}
            >
              Manage agenda
            </Link>
          </div>
        )}

        {/* Hero Section */}
        <div className="agenda-hero">
          <div className="agenda-pill-tag">
            <span>📅</span> School Agenda &amp; Announcements
          </div>

          <h1>
            School Updates &amp; <br />
            <span className="highlight">Upcoming Deadlines</span>
          </h1>

          <p className="agenda-hero-sub">
            Tailored assignment deadlines, test schedules, lab notices, and announcements
            for your selected College, Department, and Level.
          </p>

          <div className="agenda-tz-note">
            <span>🕒</span>
            <span>
              All dates &amp; times displayed in <strong>Africa/Lagos time (WAT)</strong>
            </span>
          </div>
        </div>

        {/* Active Student Cohort Isolation Banner */}
        <div
          className="agenda-admin-banner"
          style={{ marginBottom: '1.1rem', gap: '.75rem', flexWrap: 'wrap' }}
          data-testid="agenda-cohort-banner"
        >
          {profile ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap' }}>
                <span>🎓</span>
                <span>
                  Showing updates for{' '}
                  <strong>
                    {[
                      profileSummary.collegeCode || profileSummary.college,
                      profileSummary.department,
                      profileSummary.level ? `${profileSummary.level} Level` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </strong>
                </span>
              </div>
              <Link
                href="/preferences"
                className="btn-secondary"
                style={{ width: 'auto', padding: '.35rem .85rem', fontSize: '.78rem', textDecoration: 'none' }}
              >
                Change Academic Group
              </Link>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem', flexWrap: 'wrap' }}>
                <span>🎯</span>
                <span>
                  <strong>Select your College, Department &amp; Level:</strong> Department and level agendas are strictly isolated so you only see updates for your class.
                </span>
              </div>
              <Link
                href="/preferences"
                className="onboarding-btn-primary"
                style={{ width: 'auto', padding: '.4rem .9rem', fontSize: '.78rem', textDecoration: 'none' }}
              >
                Set My Academic Group →
              </Link>
            </>
          )}
        </div>

        {/* Inline Push Alert Setup / 7-Day Reminder Banner */}
        <PushOptInBanner />

        {/* Search & Filter Controls */}
        <div className="agenda-controls-wrap">
          <form className="agenda-search-bar" onSubmit={handleSearchSubmit}>
            <svg
              className="agenda-search-icon"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="agenda-search-input"
              placeholder="Search updates by keyword, course, topic..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </form>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '.75rem',
            }}
          >
            <div className="agenda-filter-tabs">
              <button
                type="button"
                className={`agenda-filter-btn ${statusFilter === 'all' ? 'active' : ''}`}
                onClick={() => setStatusFilter('all')}
              >
                All Updates
              </button>
              <button
                type="button"
                className={`agenda-filter-btn ${statusFilter === 'upcoming' ? 'active' : ''}`}
                onClick={() => setStatusFilter('upcoming')}
              >
                ⏳ Upcoming Deadlines
              </button>
              <button
                type="button"
                className={`agenda-filter-btn ${statusFilter === 'announcements' ? 'active' : ''}`}
                onClick={() => setStatusFilter('announcements')}
              >
                📢 Announcements
              </button>
              <button
                type="button"
                className={`agenda-filter-btn ${statusFilter === 'past' ? 'active' : ''}`}
                onClick={() => setStatusFilter('past')}
              >
                📁 Past Deadlines
              </button>
            </div>

            <button
              type="button"
              className="agenda-filter-btn"
              onClick={handleRefresh}
              disabled={isRefreshing}
              title="Refresh latest updates"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '.35rem' }}
            >
              <span
                style={{
                  display: 'inline-block',
                  transform: isRefreshing ? 'rotate(180deg)' : 'none',
                  transition: 'transform .4s',
                }}
              >
                🔄
              </span>
              {isRefreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* SKELETON REFRESH / ERROR / EMPTY / LIST STATES */}
        {isRefreshing ? (
          <AgendaCardsSkeleton count={3} />
        ) : serverError ? (
          <div className="agenda-state-card error">
            <div className="agenda-state-icon">⚠️</div>
            <h2 className="agenda-state-title">Unable to Load School Agenda</h2>
            <p className="agenda-state-desc">
              We couldn’t retrieve the latest updates right now ({serverError}).
              Please check your network connection or try again.
            </p>
            <button className="btn-retry" onClick={handleRefresh} disabled={isRefreshing}>
              🔄 Try Again
            </button>
          </div>
        ) : filteredUpdates.length === 0 ? (
          /* EMPTY STATE */
          <div className="agenda-state-card">
            <div className="agenda-state-icon">📭</div>
            <h2 className="agenda-state-title">
              {search.trim() || statusFilter !== 'all' ? 'No Matching Updates' : 'No School Updates Yet'}
            </h2>
            <p className="agenda-state-desc">
              {focusedItemId ? 'This announcement has expired, was removed, or is unavailable for your academic group.' : search.trim() || statusFilter !== 'all'
                ? 'Try clearing your search query or filter to see all published updates.'
                : 'There are currently no updates or deadlines posted. Check back soon for announcements from the department.'}
            </p>
            {focusedItemId && <Link href="/agenda">View current agenda</Link>}
            {(search.trim() || statusFilter !== 'all') && (
              <button
                className="agenda-filter-btn active"
                onClick={() => {
                  setSearch('')
                  setStatusFilter('all')
                  router.push({ pathname: '/agenda' })
                }}
              >
                View All Updates
              </button>
            )}
          </div>
        ) : (
          /* LIST OF UPDATES - NEWEST FIRST */
          <div className="agenda-list">
            {focusedItemId && (
              <div className="agenda-admin-banner" style={{ marginBottom: '.5rem' }}>
                <span>Viewing a specific announcement opened from a notification or shared link.</span>
                <Link href="/agenda" className="btn-secondary" style={{ width: 'auto', padding: '.3rem .75rem', fontSize: '.78rem', textDecoration: 'none' }}>
                  View all agenda updates
                </Link>
              </div>
            )}
            {filteredUpdates.map(update => {
              const status = getEventStatus(update.event_date)
              const imageAttachments = (update.attachments || [])
                .map((file, index) => ({ file, index }))
                .filter(x => x.file.path && /\.(png|jpe?g|webp)$/i.test(x.file.path))
              const otherAttachments = (update.attachments || [])
                .map((file, index) => ({ file, index }))
                .filter(x => !(x.file.path && /\.(png|jpe?g|webp)$/i.test(x.file.path)))

              return (
                <article
                  key={update.id}
                  id={`agenda-${update.id}`}
                  className={`agenda-card${update.priority === 'urgent' ? ' agenda-card-urgent' : ''}`}
                >
                  <div className="agenda-card-header">
                    <h2 className="agenda-card-title">{update.title}</h2>
                    <div className="agenda-badges">
                      {update.pinned && <span className="dash-pill pinned">📌 Pinned</span>}
                      {update.priority === 'urgent' && <span className="dash-pill upcoming">🚨 Urgent</span>}
                      {update.priority === 'important' && <span className="dash-pill pinned">Important</span>}
                      {update.category && <span className="dash-uni-badge">{update.category}</span>}
                      <span className="dash-uni-badge" title="Target audience">
                        {normalizeAudienceGroups(update.audiences).length > 0
                          ? describeAudienceGroups(normalizeAudienceGroups(update.audiences), catalogue)
                          : 'Campus-Wide'}
                      </span>
                      {status === 'upcoming' && (
                        <span className="agenda-badge upcoming">⏳ Upcoming</span>
                      )}
                      {status === 'past' && (
                        <span className="agenda-badge past">Passed</span>
                      )}
                      {status === 'announcement' && !update.category && (
                        <span className="agenda-badge announcement">📢 Notice</span>
                      )}
                    </div>
                  </div>

                  {/* Optional Event or Deadline Date/Time */}
                  {update.event_date && (
                    <div className="agenda-event-box">
                      <div className="agenda-event-icon">⏰</div>
                      <div className="agenda-event-info">
                        <span className="agenda-event-label">
                          {status === 'past' ? 'Completed / Past Due' : 'Event / Deadline'}
                        </span>
                        <span className="agenda-event-value">
                          {formatLagosDateTime(update.event_date)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Message Body */}
                  <div className="agenda-message-text">{update.message}</div>

                  {/* Inline Image Attachments */}
                  {imageAttachments.length > 0 && (
                    <div className="agenda-image-grid">
                      {imageAttachments.map(({ file, index }) => {
                        const previewUrl = `/api/agenda/file?item=${encodeURIComponent(update.id)}&index=${index}&preview=1`
                        const downloadUrl = `/api/agenda/file?item=${encodeURIComponent(update.id)}&index=${index}`
                        return (
                          <figure key={index} className="agenda-image-figure">
                            <a href={previewUrl} target="_blank" rel="noopener noreferrer">
                              <img src={previewUrl} alt={file.name} loading="lazy" className="agenda-inline-img" />
                            </a>
                            <figcaption style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.5rem', fontSize: '.78rem', marginTop: '.35rem' }}>
                              <span className="campus-muted">{file.name}</span>
                              <a href={downloadUrl}>Download</a>
                            </figcaption>
                          </figure>
                        )
                      })}
                    </div>
                  )}

                  {/* Document & External Link Attachments (Always Ad-Free) */}
                  {otherAttachments.length > 0 && (
                    <div className="agenda-attachment-list">
                      {otherAttachments.map(({ file, index }) => (
                        <div key={index} className="agenda-attachment-row">
                          {file.url ? (
                            <a href={file.url} target="_blank" rel="noopener noreferrer" className="onboarding-btn-secondary">
                              🔗 {file.name} ↗
                            </a>
                          ) : (
                            <>
                              <a href={`/api/agenda/file?item=${encodeURIComponent(update.id)}&index=${index}`} className="onboarding-btn-secondary">
                                📎 Download {file.name}
                              </a>
                              {file.path && /\.pdf$/i.test(file.path) && (
                                <a
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  href={`/api/agenda/file?item=${encodeURIComponent(update.id)}&index=${index}&preview=1`}
                                  className="onboarding-btn-secondary"
                                >
                                  Preview PDF ↗
                                </a>
                              )}
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Card Meta Footer */}
                  <div className="agenda-card-meta" style={{ justifyContent: 'space-between' }}>
                    <span className="agenda-meta-posted">
                      <span>🗓️</span> Posted on {formatLagosDateTime(update.publish_at || update.created_at)}
                      {update.updated_at && update.updated_at !== update.created_at && ' (Updated)'}
                    </span>
                    <button
                      type="button"
                      className="onboarding-link-btn"
                      onClick={() => void handleShareUpdate(update)}
                    >
                      Share ↗
                    </button>
                  </div>

                  {/* ADMIN EDIT / DELETE ACTION BUTTONS */}
                  {isAdmin && (
                    <div className="agenda-card-admin-actions">
                      <button
                        type="button"
                        className="btn-edit"
                        onClick={() => handleOpenEditModal(update)}
                        title="Edit this update"
                      >
                        ✏️ Edit Update
                      </button>
                      <button
                        type="button"
                        className="btn-danger"
                        onClick={() => handleDelete(update.id, update.title)}
                        title="Delete this update"
                      >
                        🗑️ Delete
                      </button>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}

        {/* PAGINATION */}
        {!serverError && totalPages > 1 && (
          <nav className="agenda-pagination" aria-label="Agenda pagination">
            <span className="agenda-page-info">
              Showing page <strong>{currentPage}</strong> of <strong>{totalPages}</strong> ({total} total update
              {total !== 1 ? 's' : ''})
            </span>

            <div className="agenda-page-actions">
              <button
                className="agenda-page-btn"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage <= 1}
              >
                ← Previous
              </button>

              <button
                className="agenda-page-btn"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage >= totalPages}
              >
                Next →
              </button>
            </div>
          </nav>
        )}
      </main>

      {/* ─── INLINE ADMIN EDIT MODAL ─────────────────────────────────────────── */}
      {isAdmin && editModalItem && (
        <div className="modal-overlay" style={{ display: 'flex' }}>
          <div className="agenda-edit-modal-box">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '1.25rem',
              }}
            >
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.2rem', fontWeight: 700 }}>
                Edit School Update
              </h2>
              <button
                type="button"
                className="btn-secondary"
                style={{ width: 'auto', padding: '.25rem .6rem', fontSize: '.75rem' }}
                onClick={handleCloseEditModal}
              >
                ✕ Close
              </button>
            </div>

            <form onSubmit={handleSaveEdit}>
              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label htmlFor="modal-edit-title">Title *</label>
                <input
                  id="modal-edit-title"
                  type="text"
                  value={editForm.title}
                  onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))}
                  required
                  maxLength={200}
                />
              </div>

              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <label htmlFor="modal-edit-datetime">
                  Event / Deadline Date &amp; Time (Africa/Lagos WAT)
                </label>
                <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                  <input
                    id="modal-edit-datetime"
                    type="datetime-local"
                    value={editForm.event_date}
                    onChange={e => setEditForm(f => ({ ...f, event_date: e.target.value }))}
                  />
                  {editForm.event_date && (
                    <button
                      type="button"
                      className="btn-clear-date"
                      onClick={() => setEditForm(f => ({ ...f, event_date: '' }))}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: '1.1rem' }}>
                <label htmlFor="modal-edit-message">Message / Details *</label>
                <textarea
                  id="modal-edit-message"
                  value={editForm.message}
                  onChange={e => setEditForm(f => ({ ...f, message: e.target.value }))}
                  required
                  rows={5}
                  maxLength={5000}
                />
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <AudienceGroups value={editAudiences} onChange={setEditAudiences} strictByDefault />
              </div>

              <div style={{ display: 'flex', gap: '.6rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ width: 'auto', padding: '.6rem 1.1rem' }}
                  onClick={handleCloseEditModal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={editSaving}
                  style={{ width: 'auto', padding: '.6rem 1.3rem' }}
                >
                  {editSaving ? 'Saving…' : '💾 Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Footer />
    </>
  )
}

export const getServerSideProps: GetServerSideProps = async ({ req, res, query }) => {
  const isAdmin = Boolean(req.cookies.admin_token && verifyAdminToken(req.cookies.admin_token))
  const page = Math.max(1, Math.min(10000, parseInt(String(query.page), 10) || 1))
  try {
    const { catalogue } = await loadAcademicCatalogue()
    const { device, profile } = await loadStudentProfile(req, res, catalogue)
    const result = await agendaForDevice(
      device,
      page,
      ITEMS_PER_PAGE,
      String(query.q || ''),
      String(query.item || '')
    )
    return {
      props: {
        initialUpdates: result.updates,
        total: result.total,
        currentPage: page,
        totalPages: Math.max(1, result.totalPages),
        error: null,
        isAdmin,
        catalogue,
        initialProfile: profile,
      },
    }
  } catch {
    return {
      props: {
        initialUpdates: [],
        total: 0,
        currentPage: page,
        totalPages: 1,
        error: 'Please try again shortly.',
        isAdmin,
        catalogue: LASUSTECH_SEED_CATALOGUE,
        initialProfile: null,
      },
    }
  }
}
