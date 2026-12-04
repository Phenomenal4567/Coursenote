import { useState } from 'react'
import AdminShell from '../../components/AdminShell'
import { adminPage } from '../../lib/campus-api'
import { campusFetch, useCampus } from '../../lib/campus-client'
import { formatLagosDateTime } from '../../lib/agenda'

export const getServerSideProps = adminPage

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export default function AdminStoragePage() {
  const { data, error, reload } = useCampus<any>('/api/admin/storage')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function deleteOrphan(path: string) {
    if (
      !confirm(
        `Delete unreferenced storage object "${path}"?\n\nThe server will re-verify it is not linked to any live course, agenda item, campaign, or student request before removing it.`
      )
    ) {
      return
    }
    setBusy(true)
    setMsg('')
    try {
      await campusFetch(`/api/admin/storage?path=${encodeURIComponent(path)}`, { method: 'DELETE' })
      setMsg(`Removed orphaned file: ${path}`)
      reload()
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not delete file.')
    } finally {
      setBusy(false)
    }
  }

  const t = data?.totals

  return (
    <AdminShell title="Storage Management">
      <p className="campus-muted" style={{ marginTop: 0 }}>
        Live consumption across the private Supabase Storage bucket (<code>course-pdfs</code>). Potentially orphaned files are never removed automatically — deletion requires explicit confirmation and server-side relationship verification.
      </p>

      {(error || msg) && <p role="status">{msg || error}</p>}

      {t && (
        <div className="ads-admin-grid">
          <div className="ads-stat-card">
            <div className="ads-stat-label">Total Storage Used</div>
            <div className="ads-stat-value">{formatBytes(t.totalBytes)}</div>
            <div className="ads-stat-sub">{t.totalFiles} files total</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Course Materials</div>
            <div className="ads-stat-value">{formatBytes(t.coursesBytes)}</div>
            <div className="ads-stat-sub">{t.coursesCount} PDFs</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Agenda Attachments</div>
            <div className="ads-stat-value">{formatBytes(t.agendaBytes)}</div>
            <div className="ads-stat-sub">{t.agendaCount} files</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Campaign Flyers</div>
            <div className="ads-stat-value">{formatBytes(t.campaignsBytes)}</div>
            <div className="ads-stat-sub">{t.campaignsCount} images</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Help Attachments</div>
            <div className="ads-stat-value">{formatBytes(t.helpBytes)}</div>
            <div className="ads-stat-sub">{t.helpCount} files</div>
          </div>
          <div className="ads-stat-card">
            <div className="ads-stat-label">Potentially Orphaned</div>
            <div className="ads-stat-value">{t.orphanCount}</div>
            <div className="ads-stat-sub">{formatBytes(t.orphanBytes)} reclaimable</div>
          </div>
        </div>
      )}

      <div className="campus-grid">
        <section className="campus-panel" style={{ overflowX: 'auto' }}>
          <h2 style={{ marginTop: 0, fontSize: '1rem' }}>Largest Stored Files</h2>
          {!data?.largeFiles?.length ? (
            <p className="campus-muted">No files found.</p>
          ) : (
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Path</th>
                  <th>Area</th>
                  <th>Size</th>
                  <th>DB Link</th>
                </tr>
              </thead>
              <tbody>
                {data.largeFiles.map((f: any) => (
                  <tr key={f.path}>
                    <td><code style={{ fontSize: '.78rem' }}>{f.path}</code></td>
                    <td>{f.category}</td>
                    <td>{formatBytes(f.size)}</td>
                    <td>
                      <span className={`dash-pill ${f.referenced ? 'pinned' : 'upcoming'}`}>
                        {f.referenced ? 'Linked' : 'Unreferenced'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="campus-panel" style={{ overflowX: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '.6rem' }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Potentially Orphaned Files</h2>
            <button type="button" className="onboarding-btn-secondary" onClick={reload}>
              Rescan
            </button>
          </div>
          {!data?.orphans?.length ? (
            <p className="campus-muted">All stored files are cleanly linked to database records.</p>
          ) : (
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Path</th>
                  <th>Size</th>
                  <th>Uploaded</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.orphans.map((f: any) => (
                  <tr key={f.path}>
                    <td><code style={{ fontSize: '.78rem' }}>{f.path}</code></td>
                    <td>{formatBytes(f.size)}</td>
                    <td>{f.createdAt ? formatLagosDateTime(f.createdAt, false) : '—'}</td>
                    <td>
                      <button
                        type="button"
                        className="onboarding-btn-secondary"
                        disabled={busy}
                        onClick={() => void deleteOrphan(f.path)}
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </AdminShell>
  )
}
