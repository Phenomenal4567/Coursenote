import { useState, useMemo } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { GetServerSideProps } from 'next'
import { useRouter } from 'next/router'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import { supabase, AgendaItem } from '../lib/supabase'
import {
  formatLagosDateTime,
  getEventStatus,
} from '../lib/agenda'

interface Props {
  initialUpdates: AgendaItem[]
  total: number
  currentPage: number
  totalPages: number
  error: string | null
}

const ITEMS_PER_PAGE = 10

export default function AgendaPage({
  initialUpdates,
  total,
  currentPage,
  totalPages,
  error: serverError,
}: Props) {
  const router = useRouter()
  const [search, setSearch] = useState((router.query.q as string) || '')
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'announcements' | 'past'>('all')
  const [isRefreshing, setIsRefreshing] = useState(false)

  // Local client-side filter based on current tab and search query
  const filteredUpdates = useMemo(() => {
    let list = [...initialUpdates]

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
  }, [initialUpdates, search, statusFilter])

  function handlePageChange(newPage: number) {
    if (newPage < 1 || newPage > totalPages) return
    const query: Record<string, string> = { page: String(newPage) }
    if (search.trim()) query.q = search.trim()
    router.push({ pathname: '/agenda', query }, undefined, { scroll: true })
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

  return (
    <>
      <Head>
        <title>School Agenda — CourseNotes</title>
        <meta
          name="description"
          content="Live school updates, assignment submission deadlines, test schedules, and faculty announcements in Africa/Lagos time."
        />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <Navbar />

      <main className="agenda-page-main">
        {/* Hero Section */}
        <div className="agenda-hero">
          <div className="agenda-pill-tag">
            <span>📅</span> School Agenda & Announcements
          </div>

          <h1>
            School Updates &amp; <br />
            <span className="highlight">Upcoming Deadlines</span>
          </h1>

          <p className="agenda-hero-sub">
            Stay informed on assignment submission dates, test dates, lab schedules,
            and faculty notices. Open to all students — no login or ad gate required.
          </p>

          <div className="agenda-tz-note">
            <span>🕒</span>
            <span>All dates &amp; times displayed in <strong>Africa/Lagos time (WAT)</strong></span>
          </div>
        </div>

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


          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.75rem' }}>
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
              <span style={{ display: 'inline-block', transform: isRefreshing ? 'rotate(180deg)' : 'none', transition: 'transform .4s' }}>
                🔄
              </span>
              {isRefreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* ERROR STATE */}
        {serverError ? (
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
              {search.trim() || statusFilter !== 'all'
                ? 'Try clearing your search query or filter to see all published updates.'
                : 'There are currently no updates or deadlines posted. Check back soon for announcements from the department.'}
            </p>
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
            {filteredUpdates.map(update => {
              const status = getEventStatus(update.event_date)

              return (
                <article key={update.id} className="agenda-card">
                  <div className="agenda-card-header">
                    <h2 className="agenda-card-title">{update.title}</h2>
                    <div className="agenda-badges">
                      {status === 'upcoming' && (
                        <span className="agenda-badge upcoming">⏳ Upcoming</span>
                      )}
                      {status === 'past' && (
                        <span className="agenda-badge past">Passed</span>
                      )}
                      {status === 'announcement' && (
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

                  {/* Card Meta Footer */}
                  <div className="agenda-card-meta">
                    <span className="agenda-meta-posted">
                      <span>🗓️</span> Posted on {formatLagosDateTime(update.created_at)}
                    </span>
                    {update.updated_at && update.updated_at !== update.created_at && (
                      <span>(Updated)</span>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}

        {/* PAGINATION */}
        {!serverError && totalPages > 1 && (
          <nav className="agenda-pagination" aria-label="Agenda pagination">
            <span className="agenda-page-info">
              Showing page <strong>{currentPage}</strong> of <strong>{totalPages}</strong> ({total} total update{total !== 1 ? 's' : ''})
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

      <Footer />
    </>
  )
}

export const getServerSideProps: GetServerSideProps = async ({ query }) => {
  const page = Math.max(1, parseInt(String(query.page || '1'), 10) || 1)
  const limit = ITEMS_PER_PAGE
  const from = (page - 1) * limit
  const to = from + limit - 1
  const search = typeof query.q === 'string' ? query.q.trim() : ''

  try {
    let dbQuery = supabase
      .from('agenda_items')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })

    if (search) {
      dbQuery = dbQuery.or(`title.ilike.%${search}%,message.ilike.%${search}%`)
    }

    dbQuery = dbQuery.range(from, to)

    const { data, count, error } = await dbQuery

    if (error) {
      return {
        props: {
          initialUpdates: [],
          total: 0,
          currentPage: page,
          totalPages: 1,
          error: error.message,
        },
      }
    }

    const total = count || 0
    const totalPages = Math.max(1, Math.ceil(total / limit))

    return {
      props: {
        initialUpdates: data || [],
        total,
        currentPage: page,
        totalPages,
        error: null,
      },
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Database connection error'
    return {
      props: {
        initialUpdates: [],
        total: 0,
        currentPage: page,
        totalPages: 1,
        error: message,
      },
    }
  }
}
