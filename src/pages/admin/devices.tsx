import { useState } from 'react'
import AdminShell from '../../components/AdminShell'
import AdminSkeleton from '../../components/AdminSkeleton'
import { useConfirm } from '../../components/ConfirmDialog'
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
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)
  const { confirm, confirmDialog } = useConfirm()

  const { data, error, reload } = useCampus<any>(
    `/api/admin/devices?page=${page}&college=${encodeURIComponent(college)}&level=${encodeURIComponent(level)}`
  )
  const { data: catalogue } = useCampus<AcademicCatalogue>('/api/academics')

  async function toggleRestriction(device: string, currentlyRestricted: boolean) {
    const action = currentlyRestricted ? 'unrestrict' : 'restrict'
    const ok = await confirm({
      title: currentlyRestricted ? 'Restore Anonymous Session' : 'Restrict Anonymous Session',
      message: currentlyRestricted
        ? 'Allow this anonymous browser session to post discussions and vote in polls again?'
        : 'Block this anonymous browser session from posting in Student Voice and voting in polls?',
      confirmLabel: currentlyRestricted ? 'Restore Access' : 'Restrict Session',
      danger: !currentlyRestricted,
    })
    if (!ok) return

    setBusy(true)
    setMsg(null)
    try {
      await campusFetch('/api/admin/devices', {
        method: 'POST',
        body: JSON.stringify({ action, device }),
      })
      setMsg({ text: currentlyRestricted ? 'Session restriction lifted.' : 'Session restricted.', kind: 'ok' })
      reload()
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : 'Action failed.', kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AdminShell
      title="Anonymous Profiles & Devices"
      subtitle="Monitor anonymous browser profiles, academic group distribution, opt-in push subscriptions, active ad grants, and moderation restrictions."
    >
      {confirmDialog}

      {data?.migrationPending && (
        <div className="admin-banner warn" role="status">
          Apply <code>prisma/campus-academics.sql</code> and <code>prisma/campus-platform.sql</code> in Supabase SQL Editor to view stored anonymous profiles.
        </div>
      )}

      {(error || msg) && (
        <div className={`admin-banner ${error || msg?.kind === 'err' ? 'error' : 'success'}`} role="status">
          {msg?.text || error}
        </div>
      )}

      <div className="campus-panel admin-toolbar">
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
              {c.code ? `${c.code} — ${c.name}` : c.name}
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

        {(college || level) && (
          <button
            type="button"
            className="onboarding-btn-secondary"
            onClick={() => {
              setCollege('')
              setLevel('')
              setPage(0)
            }}
          >
            Reset Filters
          </button>
        )}

        <span className="campus-muted" style={{ marginLeft: 'auto', fontSize: '.84rem' }}>
          Matching profiles: <strong>{data?.total ?? 0}</strong>
        </span>
      </div>

      {!data && !error ? (
        <AdminSkeleton cards={0} rows={5} />
      ) : (
        <div className="campus-panel" style={{ overflowX: 'auto' }}>
          {!data?.items?.length ? (
            <div className="dash-empty-box">
              <p style={{ margin: 0 }}>No anonymous device profiles match the selected filters.</p>
            </div>
          ) : (
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Anonymous ID</th>
                  <th>Academic Group</th>
                  <th>Last Activity (WAT)</th>
                  <th>Capabilities</th>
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
                      <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                        <span className="dash-uni-badge">{row.pwaInstalled ? 'PWA' : 'Web'}</span>
                        <span className={`dash-pill ${row.pushSubscribed ? 'pinned' : 'past'}`}>
                          {row.pushSubscribed ? 'Push On' : 'Push Off'}
                        </span>
                        {row.adGrantExpiresAt && <span className="dash-pill pinned">Ad Unlocked</span>}
                      </div>
                    </td>
                    <td>
                      <span className={`dash-pill ${row.restricted ? 'upcoming' : 'pinned'}`}>
                        {row.restricted ? 'Restricted' : 'Active'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={row.restricted ? 'onboarding-btn-secondary' : 'btn-danger'}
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

          {((page > 0) || (data?.items?.length || 0) === 30) && (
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
          )}
        </div>
      )}
    </AdminShell>
  )
}
