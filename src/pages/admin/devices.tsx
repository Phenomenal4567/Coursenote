import { useState } from 'react'
import AdminShell from '../../components/AdminShell'
import { adminPage } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import { formatLagosDateTime } from '../../lib/agenda'
import type { AcademicCatalogue } from '../../lib/academics'

export const getServerSideProps = adminPage

export default function AdminDevicesPage() {
  const [page, setPage] = useState(0)
  const [college, setCollege] = useState('')
  const [level, setLevel] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const { data, error, reload } = useCampus<any>(
    `/api/admin/devices?page=${page}&college=${encodeURIComponent(college)}&level=${encodeURIComponent(level)}`
  )
  const { data: catalogue } = useCampus<AcademicCatalogue>('/api/academics')

  async function toggleRestriction(device: string, currentlyRestricted: boolean) {
    const action = currentlyRestricted ? 'unrestrict' : 'restrict'
    if (
      !confirm(
        currentlyRestricted
          ? 'Restore Student Voice & poll participation for this anonymous browser session?'
          : 'Restrict this anonymous browser session from posting and voting in Student Voice?'
      )
    ) {
      return
    }
    setBusy(true)
    setMsg('')
    try {
      await campusFetch('/api/admin/devices', {
        method: 'POST',
        body: JSON.stringify({ action, device }),
      })
      setMsg(currentlyRestricted ? 'Session restriction lifted.' : 'Session restricted.')
      reload()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Action failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AdminShell title="Anonymous Profiles & Devices">
      <p className="campus-muted" style={{ marginTop: 0 }}>
        Monitor anonymous browser profiles, academic group distribution, opt-in push subscriptions, active ad grants, and abuse restrictions. Raw cookie tokens and private push keys are never exposed.
      </p>

      {data?.migrationPending && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          Apply <code>prisma/campus-academics.sql</code> and <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to view stored anonymous profiles.
        </div>
      )}

      {(error || msg) && <p role="status">{msg || error}</p>}

      <div className="campus-panel" style={{ marginBottom: '1rem', display: 'flex', gap: '.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          value={college}
          aria-label="Filter by college"
          onChange={e => {
            setCollege(e.target.value)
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
          value={level}
          aria-label="Filter by level"
          onChange={e => {
            setLevel(e.target.value)
            setPage(0)
          }}
        >
          <option value="">All Levels</option>
          {['100', '200', '300', '400', '500'].map(lv => (
            <option key={lv} value={lv}>
              {lv} Level
            </option>
          ))}
        </select>

        <span className="campus-muted" style={{ marginLeft: 'auto', fontSize: '.84rem' }}>
          Total matching anonymous profiles: <strong>{data?.total ?? 0}</strong>
        </span>
      </div>

      <div className="campus-panel" style={{ overflowX: 'auto' }}>
        {!data?.items?.length ? (
          <p className="campus-muted">No anonymous profiles recorded yet.</p>
        ) : (
          <table className="ads-table">
            <thead>
              <tr>
                <th>Anonymous ID</th>
                <th>Academic Group</th>
                <th>Last Activity (WAT)</th>
                <th>PWA / Push / Ad Grant</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row: any) => (
                <tr key={row.device}>
                  <td><code>{row.shortId}</code></td>
                  <td>
                    {row.college} · {row.department} ({row.level === 'Unset' ? 'Unset' : `${row.level}L`})
                  </td>
                  <td>{formatLagosDateTime(row.lastActiveAt, false)}</td>
                  <td>
                    <span className="dash-uni-badge">{row.pwaInstalled ? 'PWA' : 'Web'}</span>{' '}
                    <span className="dash-uni-badge">{row.pushSubscribed ? 'Push On' : 'Push Off'}</span>{' '}
                    {row.adGrantExpiresAt && <span className="dash-pill pinned">Ad Unlocked</span>}
                  </td>
                  <td>
                    <span className={`dash-pill ${row.restricted ? 'upcoming' : 'pinned'}`}>
                      {row.restricted ? 'Restricted' : 'Active'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="onboarding-btn-secondary"
                      disabled={busy}
                      onClick={() => void toggleRestriction(row.device, row.restricted)}
                    >
                      {row.restricted ? 'Restore' : 'Restrict'}
                    </button>
                  </td>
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
          {(data?.items?.length || 0) === 30 && (
            <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p + 1)}>
              Next →
            </button>
          )}
        </div>
      </div>
    </AdminShell>
  )
}
