import { useState } from 'react'
import AdminShell from '../../components/AdminShell'
import AdminSkeleton from '../../components/AdminSkeleton'
import { useConfirm } from '../../components/ConfirmDialog'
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
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)
  const { confirm, confirmDialog } = useConfirm()

  async function deleteOrphan(path: string) {
    const ok = await confirm({
      title: 'Remove Unreferenced Storage File',
      message: `Delete "${path}" from private storage? The server will re-verify it is not referenced by any course, agenda item, campaign, or help thread before removing it.`,
      confirmLabel: 'Remove File',
      danger: true,
    })
    if (!ok) return

    setBusy(true)
    setMsg(null)
    try {
      await campusFetch(`/api/admin/storage?path=${encodeURIComponent(path)}`, { method: 'DELETE' })
      setMsg({ text: `Removed orphaned file: ${path}`, kind: 'ok' })
      reload()
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : 'Could not delete file.', kind: 'err' })
    } finally {
      setBusy(false)
    }
  }

  const t = data?.totals

  return (
    <AdminShell
      title="Storage Management"
      subtitle="Live consumption across the private Supabase Storage bucket (course-pdfs) with server-verified orphan detection."
      actions={
        <button type="button" className="onboarding-btn-secondary" onClick={reload}>
          Rescan Bucket
        </button>
      }
    >
      {confirmDialog}

      {(error || msg) && (
        <div className={`admin-banner ${error || msg?.kind === 'err' ? 'error' : 'success'}`} role="status">
          {msg?.text || error}
        </div>
      )}

      {!data && !error ? (
        <AdminSkeleton cards={6} rows={5} />
      ) : (
        <>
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
              <h2 style={{ marginTop: 0 }}>Largest Stored Files</h2>
              {!data?.largeFiles?.length ? (
                <div className="dash-empty-box">
                  <p style={{ margin: 0 }}>No files stored in bucket yet.</p>
                </div>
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
              <h2 style={{ marginTop: 0 }}>Potentially Orphaned Files</h2>
              {!data?.orphans?.length ? (
                <div className="dash-empty-box">
                  <p style={{ margin: 0 }}>All stored objects are cleanly linked to active database records.</p>
                </div>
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
                            className="btn-danger"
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
        </>
      )}
    </AdminShell>
  )
}
