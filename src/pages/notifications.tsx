import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import PushPreferences from '../components/PushPreferences'
import { InboxListSkeleton } from '../components/PageSkeleton'
import { campusFetch, useCampus } from '../lib/campus-client'
import { formatLagosDateTime } from '../lib/agenda'

type Item = {
  id: string
  title: string
  body: string
  path: string
  kind: string
  priority?: 'normal' | 'important' | 'urgent'
  is_read: boolean
  publish_at: string
}

export default function Notifications() {
  const [page, setPage] = useState(0)
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const { data, error, reload } = useCampus<{
    unread: number
    items: Item[]
    more: boolean
    migrationPending?: boolean
  }>('/api/campus/inbox?page=' + page)
  const [problem, setProblem] = useState('')

  useEffect(() => {
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'CAMPUS_INBOX_CHANGED') reload()
    }
    navigator.serviceWorker?.addEventListener('message', onPush)
    return () => navigator.serviceWorker?.removeEventListener('message', onPush)
  }, [reload])

  useEffect(() => {
    if (data && 'setAppBadge' in navigator) {
      if (data.unread > 0) navigator.setAppBadge(data.unread).catch(() => {})
      else if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {})
    }
  }, [data])

  const visibleItems = useMemo(() => {
    const items = data?.items || []
    return filter === 'unread' ? items.filter(i => !i.is_read) : items
  }, [data, filter])

  async function mark(id?: string) {
    setProblem('')
    try {
      await campusFetch('/api/campus/inbox', {
        method: 'POST',
        body: JSON.stringify(id ? { id } : { all: true }),
      })
      reload()
      window.dispatchEvent(new Event('campus:inbox'))
    } catch {
      setProblem('Could not update your read status.')
    }
  }

  return (
    <CampusLayout title="Notification Inbox">
      <div className="campus-grid">
        <section className="campus-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.65rem', marginBottom: '.85rem' }}>
            <h2 style={{ margin: 0 }}>
              Inbox{data ? ` · ${data.unread} unread` : ''}
            </h2>
            <div className="campus-actions">
              <button
                type="button"
                className={`ads-preset-btn${filter === 'all' ? ' active' : ''}`}
                onClick={() => setFilter('all')}
              >
                All
              </button>
              <button
                type="button"
                className={`ads-preset-btn${filter === 'unread' ? ' active' : ''}`}
                onClick={() => setFilter('unread')}
              >
                Unread ({data?.unread ?? 0})
              </button>
              {data && data.unread > 0 && (
                <button type="button" className="onboarding-btn-secondary" onClick={() => void mark()}>
                  Mark all as read
                </button>
              )}
            </div>
          </div>

          {(error || problem) && <p role="alert">{error || problem}</p>}
          {!data && !error && <InboxListSkeleton count={4} />}

          {data && visibleItems.length === 0 && (
            <div className="dash-empty-box">
              <p>
                {filter === 'unread'
                  ? 'You have caught up on all unread notifications.'
                  : 'Campus announcements, examination updates, and alerts for your academic group will appear here.'}
              </p>
            </div>
          )}

          <div style={{ display: 'grid', gap: '.75rem' }}>
            {visibleItems.map(item => (
              <article
                key={item.id}
                className={`ads-campaign-item${!item.is_read ? ' unread-notice-card' : ''}`}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '.45rem', flexWrap: 'wrap' }}>
                  <span className="dash-uni-badge">{item.kind}</span>
                  {item.priority === 'urgent' && <span className="dash-pill upcoming">Urgent</span>}
                  {item.priority === 'important' && <span className="dash-pill pinned">Important</span>}
                  {!item.is_read && <span className="dash-pill pinned">Unread</span>}
                  <small className="campus-muted" style={{ marginLeft: 'auto' }}>
                    {formatLagosDateTime(item.publish_at, false)}
                  </small>
                </div>

                <h3 style={{ margin: '.15rem 0', fontSize: '1rem' }}>{item.title}</h3>
                <p style={{ margin: 0, fontSize: '.9rem', color: 'var(--text2)', lineHeight: 1.5 }}>{item.body}</p>

                <div className="campus-actions">
                  {item.path && item.path !== '/notifications' && (
                    <Link
                      href={item.path}
                      className="onboarding-btn-primary"
                      onClick={() => {
                        if (!item.is_read) void mark(item.id)
                      }}
                    >
                      Open Update →
                    </Link>
                  )}
                  {!item.is_read && (
                    <button type="button" className="onboarding-btn-secondary" onClick={() => void mark(item.id)}>
                      Mark as read
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>

          <div className="campus-actions" style={{ marginTop: '1rem' }}>
            {page > 0 && (
              <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p - 1)}>
                ← Previous
              </button>
            )}
            {data?.more && (
              <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p + 1)}>
                Next →
              </button>
            )}
          </div>
        </section>

        <PushPreferences />
      </div>
    </CampusLayout>
  )
}
