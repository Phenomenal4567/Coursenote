import { useState } from 'react'
import AdminShell from '../../components/AdminShell'
import { adminPage } from '../../lib/campus-api'
import { useCampus } from '../../lib/campus-client'
import { formatLagosDateTime } from '../../lib/agenda'

export const getServerSideProps = adminPage

const ENTITIES = ['', 'auth', 'settings', 'courses', 'agenda', 'notification', 'help', 'voice', 'devices', 'storage', 'campus_campaigns', 'campus_polls']

export default function AdminAuditPage() {
  const [entity, setEntity] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)

  const queryStr = `/api/admin/audit?page=${page}&entity=${encodeURIComponent(entity)}&q=${encodeURIComponent(q)}`
  const { data, error, reload } = useCampus<any>(queryStr)

  return (
    <AdminShell title="Administrative Audit Logs">
      <p className="campus-muted" style={{ marginTop: 0 }}>
        Records administrative sign-ins, setting updates, content publications, moderation actions, and storage cleanups without storing passwords, private keys, or session tokens.
      </p>

      {data?.migrationPending && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          Apply <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to enable persistent administrative audit logs.
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      <div className="campus-panel" style={{ marginBottom: '1rem', display: 'flex', gap: '.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="search"
          placeholder="Search action, entity, or record ID…"
          value={q}
          onChange={e => {
            setQ(e.target.value)
            setPage(0)
          }}
          style={{ flex: '1 1 200px' }}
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
        <button type="button" className="onboarding-btn-secondary" onClick={reload}>
          Refresh
        </button>
        <button
          type="button"
          className="onboarding-btn-primary"
          onClick={() => {
            window.location.href = `/api/admin/audit?export=csv&entity=${encodeURIComponent(entity)}&q=${encodeURIComponent(q)}`
          }}
        >
          Export CSV
        </button>
      </div>

      <div className="campus-panel" style={{ overflowX: 'auto' }}>
        {!data?.items?.length ? (
          <p className="campus-muted">No audit events recorded yet.</p>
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
      </div>
    </AdminShell>
  )
}
