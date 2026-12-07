import { useState } from 'react'
import AdminShell from '../../components/AdminShell'
import AdminSkeleton from '../../components/AdminSkeleton'
import { adminPage } from '../../lib/campus-api'
import { useCampus } from '../../lib/campus-client'
import { formatLagosDateTime } from '../../lib/agenda'

export const getServerSideProps = adminPage

const ENTITIES = [
  '',
  'auth',
  'settings',
  'courses',
  'agenda',
  'notification',
  'help',
  'voice',
  'devices',
  'storage',
  'campus_campaigns',
  'campus_polls',
]

export default function AdminAuditPage() {
  const [entity, setEntity] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)

  const queryStr = `/api/admin/audit?page=${page}&entity=${encodeURIComponent(entity)}&q=${encodeURIComponent(q)}`
  const { data, error, reload } = useCampus<any>(queryStr)

  return (
    <AdminShell
      title="Administrative Audit Logs"
      subtitle="Immutable trail of administrative sign-ins, setting updates, content publications, moderation actions, and storage cleanups."
      actions={
        <button
          type="button"
          className="onboarding-btn-primary"
          onClick={() => {
            window.location.href = `/api/admin/audit?export=csv&entity=${encodeURIComponent(entity)}&q=${encodeURIComponent(q)}`
          }}
        >
          Export CSV
        </button>
      }
    >
      {data?.migrationPending && (
        <div className="admin-banner warn" role="status">
          Apply <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to enable persistent administrative audit logs.
        </div>
      )}

      {error && (
        <div className="admin-banner error" role="alert">
          {error}
        </div>
      )}

      <div className="campus-panel admin-toolbar">
        <input
          type="search"
          placeholder="Search action, entity, or record ID…"
          value={q}
          onChange={e => {
            setQ(e.target.value)
            setPage(0)
          }}
          style={{ flex: '1 1 220px' }}
          aria-label="Search audit logs"
        />
        <select
          value={entity}
          aria-label="Filter by entity"
          onChange={e => {
            setEntity(e.target.value)
            setPage(0)
          }}
        >
          {ENTITIES.map(ent => (
            <option key={ent || 'all'} value={ent}>
              {ent || 'All Domains'}
            </option>
          ))}
        </select>
        {(entity || q) && (
          <button
            type="button"
            className="onboarding-btn-secondary"
            onClick={() => {
              setEntity('')
              setQ('')
              setPage(0)
            }}
          >
            Clear
          </button>
        )}
        <button type="button" className="onboarding-btn-secondary" onClick={reload}>
          Refresh
        </button>
      </div>

      {!data && !error ? (
        <AdminSkeleton cards={0} rows={6} />
      ) : (
        <div className="campus-panel" style={{ overflowX: 'auto' }}>
          {!data?.items?.length ? (
            <div className="dash-empty-box">
              <p style={{ margin: 0 }}>No audit events match your current search or filter.</p>
            </div>
          ) : (
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Time (WAT)</th>
                  <th>Actor</th>
                  <th>Domain</th>
                  <th>Action</th>
                  <th>Target</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row: any) => (
                  <tr key={row.id}>
                    <td>{formatLagosDateTime(row.created_at, false)}</td>
                    <td><code>{row.actor || 'primary-admin'}</code></td>
                    <td><span className="dash-uni-badge">{row.entity}</span></td>
                    <td><strong>{row.operation}</strong></td>
                    <td><code style={{ fontSize: '.78rem' }}>{row.record_id || '—'}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {((page > 0) || (data?.items?.length || 0) === 40) && (
            <div className="campus-actions" style={{ marginTop: '.85rem' }}>
              {page > 0 && (
                <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p - 1)}>
                  ← Previous
                </button>
              )}
              {(data?.items?.length || 0) === 40 && (
                <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p + 1)}>
                  Next →
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </AdminShell>
  )
}
