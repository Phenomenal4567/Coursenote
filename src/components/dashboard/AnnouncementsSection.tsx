import Link from 'next/link'
import type { AgendaItem } from '../../lib/supabase'
import type { AcademicCatalogue } from '../../lib/academics'
import { formatLagosDateTime, getEventStatus } from '../../lib/agenda'
import { describeAudienceGroups, normalizeAudienceGroups } from '../../lib/targeting'

interface Props {
  pinnedAlert: string | null
  agendaItems: AgendaItem[]
  catalogue?: AcademicCatalogue
}

export default function AnnouncementsSection({ pinnedAlert, agendaItems, catalogue }: Props) {
  const pinned = agendaItems.filter(item => item.pinned)
  const upcoming = agendaItems
    .filter(item => !item.pinned && getEventStatus(item.event_date) === 'upcoming')
    .slice(0, 3)
  const recent = agendaItems
    .filter(item => !item.pinned && getEventStatus(item.event_date) !== 'upcoming')
    .slice(0, Math.max(0, 3 - upcoming.length))

  const feed = [...pinned.slice(0, 2), ...upcoming, ...recent].slice(0, 4)

  return (
    <section className="dash-section" aria-labelledby="dash-announcements-title">
      <div className="dash-section-head">
        <h2 id="dash-announcements-title">Announcements &amp; Upcoming Agenda</h2>
        <Link href="/agenda" className="dash-see-all">
          View all →
        </Link>
      </div>

      {pinnedAlert && (
        <div className="dash-pinned-notice" role="status">
          <span className="dash-pill pinned">Pinned notice</span>
          <p>{pinnedAlert}</p>
        </div>
      )}

      {feed.length === 0 ? (
        <div className="dash-empty-box">
          <p>No upcoming agendas or announcements for your academic group right now.</p>
          <Link href="/agenda" className="dash-see-all">
            Open Campus Agenda →
          </Link>
        </div>
      ) : (
        <div className="dash-agenda-list">
          {feed.map(item => {
            const status = getEventStatus(item.event_date)
            const groups = normalizeAudienceGroups(item.audiences)
            const cohortLabel =
              groups.length > 0 ? describeAudienceGroups(groups, catalogue) : 'Campus-Wide'
            return (
              <Link href={`/agenda?item=${item.id}`} key={item.id} className="dash-agenda-item">
                <div className="dash-agenda-top">
                  <strong>{item.title}</strong>
                  <span className={`dash-pill ${item.pinned ? 'pinned' : status}`}>
                    {item.pinned ? 'Pinned' : status === 'upcoming' ? 'Upcoming' : status === 'past' ? 'Past' : 'Notice'}
                  </span>
                </div>
                <p className="dash-agenda-excerpt">
                  {item.message.length > 130 ? `${item.message.slice(0, 127)}…` : item.message}
                </p>
                <span className="dash-agenda-meta">
                  {cohortLabel} ·{' '}
                  {item.event_date
                    ? `Due ${formatLagosDateTime(item.event_date, false)}`
                    : `Posted ${formatLagosDateTime(item.publish_at || item.created_at, false)}`}
                </span>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
