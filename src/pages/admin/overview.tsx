import { useState } from 'react'
import Link from 'next/link'
import AdminShell from '../../components/AdminShell'
import AdminSkeleton from '../../components/AdminSkeleton'
import { adminPage } from '../../lib/campus-api'
import { useCampus } from '../../lib/campus-client'
import { formatLagosDateTime } from '../../lib/agenda'

export const getServerSideProps = adminPage

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function BarList({ rows, empty }: { rows: [string, number][]; empty: string }) {
  if (!rows.length) return <p className="campus-muted" style={{ margin: 0 }}>{empty}</p>
  const max = Math.max(...rows.map(r => r[1]), 1)
  return (
    <div style={{ display: 'grid', gap: '.5rem' }}>
      {rows.map(([label, val]) => (
        <div key={label}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.84rem', marginBottom: '.2rem' }}>
            <span>{label}</span>
            <strong>{val}</strong>
          </div>
          <div className="onboarding-bar-track" aria-hidden="true">
            <div className="onboarding-bar-fill" style={{ width: `${Math.round((val / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function AdminOverviewPage() {
  const [days, setDays] = useState<'7' | '30' | '90' | 'all'>('30')
  const { data, error, reload } = useCampus<any>(`/api/admin/overview?days=${days}`)

  const acceptanceRate =
    data?.communication?.notificationAttempts > 0
      ? Math.round((data.communication.notificationAccepted / data.communication.notificationAttempts) * 100)
      : 0

  return (
    <AdminShell
      title="Platform Overview & Analytics"
      subtitle="Live telemetry across anonymous student cohorts, course downloads, notifications, and campus engagement."
      actions={
        <button type="button" className="onboarding-btn-secondary" onClick={reload}>
          Refresh Metrics
        </button>
      }
    >
      <div className="campus-actions" style={{ marginBottom: '1rem' }}>
        {(['7', '30', '90', 'all'] as const).map(d => (
          <button
            key={d}
            type="button"
            className={`ads-preset-btn${days === d ? ' active' : ''}`}
            onClick={() => setDays(d)}
          >
            {d === 'all' ? 'All Time' : `Last ${d} Days`}
          </button>
        ))}
      </div>

      {error && <div className="admin-banner error" role="alert">{error}</div>}
      {!data && !error && <AdminSkeleton cards={6} rows={4} />}
      {data?.migrationsPending && (
        <div className="dash-empty-box" role="status" style={{ marginBottom: '1rem', textAlign: 'left' }}>
          <strong>Note:</strong> Live course materials, downloads, and agenda figures are shown directly from Supabase. Apply <code>prisma/campus-academics.sql</code>, <code>prisma/campus-notifications.sql</code>, and <code>prisma/campus-platform.sql</code> when approved to activate profile, push, request, voice, and campaign telemetry.
        </div>
      )}

      {data && (
        <div style={{ display: 'grid', gap: '1.25rem' }}>
          {/* 1. Student & Device Analytics */}
          <section>
            <h2 style={{ margin: '0 0 .65rem', fontSize: '1.05rem' }}>Anonymous Profiles &amp; Devices</h2>
            <div className="ads-admin-grid">
              <div className="ads-stat-card">
                <div className="ads-stat-label">Anonymous Profiles</div>
                <div className="ads-stat-value">{data.student.totalProfiles}</div>
                <div className="ads-stat-sub">Not verified individuals</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Registered Devices</div>
                <div className="ads-stat-value">{data.student.totalDevices}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Active (24h / 7d / 30d)</div>
                <div className="ads-stat-value">
                  {data.student.dau} / {data.student.wau} / {data.student.mau}
                </div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">New / Returning</div>
                <div className="ads-stat-value">
                  {data.student.newProfiles} / {data.student.returningProfiles}
                </div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">PWA Installs (Opt-in)</div>
                <div className="ads-stat-value">{data.student.pwaInstalls}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Push Subscriptions</div>
                <div className="ads-stat-value">{data.student.activePushSubscriptions}</div>
              </div>
            </div>

            <div className="campus-grid">
              <div className="campus-panel">
                <h3 style={{ marginTop: 0, fontSize: '.95rem' }}>Distribution by College</h3>
                <BarList rows={data.student.byCollege} empty="No anonymous profiles recorded yet." />
              </div>
              <div className="campus-panel">
                <h3 style={{ marginTop: 0, fontSize: '.95rem' }}>Distribution by Academic Level</h3>
                <BarList rows={data.student.byLevel} empty="No academic level distribution yet." />
              </div>
            </div>
          </section>

          {/* 2. Academic Resources */}
          <section>
            <h2 style={{ margin: '0 0 .65rem', fontSize: '1.05rem' }}>Academic Resources</h2>
            <div className="ads-admin-grid">
              <div className="ads-stat-card">
                <div className="ads-stat-label">Uploaded Materials</div>
                <div className="ads-stat-value">{data.resources.totalMaterials}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Total Downloads</div>
                <div className="ads-stat-value">{data.resources.totalDownloads.toLocaleString()}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Course PDF Storage</div>
                <div className="ads-stat-value">{formatBytes(data.resources.courseStorageBytes)}</div>
                <div className="ads-stat-sub">
                  <Link href="/admin/storage">Full storage breakdown →</Link>
                </div>
              </div>
            </div>

            <div className="campus-grid">
              <div className="campus-panel">
                <h3 style={{ marginTop: 0, fontSize: '.95rem' }}>Most Downloaded Materials</h3>
                {data.resources.topMaterials.length === 0 ? (
                  <p className="campus-muted">No materials yet.</p>
                ) : (
                  <table className="ads-table">
                    <thead>
                      <tr>
                        <th>Course</th>
                        <th>Downloads</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.resources.topMaterials.map((m: any) => (
                        <tr key={m.id}>
                          <td>
                            <strong>{m.course_code}</strong> — {m.title}
                          </td>
                          <td>{m.downloads}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="campus-panel">
                <h3 style={{ marginTop: 0, fontSize: '.95rem' }}>Frequently Requested Categories</h3>
                <BarList rows={data.resources.frequentRequests} empty="No student requests recorded yet." />
              </div>
            </div>
          </section>

          {/* 3. Communication & Engagement */}
          <section>
            <h2 style={{ margin: '0 0 .65rem', fontSize: '1.05rem' }}>Communication &amp; Student Engagement</h2>
            <div className="ads-admin-grid">
              <div className="ads-stat-card">
                <div className="ads-stat-label">Agenda (Live / Scheduled)</div>
                <div className="ads-stat-value">
                  {data.communication.publishedAgendas} / {data.communication.scheduledAgendas}
                </div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Push Acceptance Rate</div>
                <div className="ads-stat-value">{acceptanceRate}%</div>
                <div className="ads-stat-sub">
                  {data.communication.notificationAccepted} accepted / {data.communication.notificationAttempts} attempts
                </div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Unread / Pending Requests</div>
                <div className="ads-stat-value">
                  {data.communication.unreadRequests} / {data.communication.pendingRequests}
                </div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Discussions (Live / Pending)</div>
                <div className="ads-stat-value">
                  {data.communication.activeDiscussions} / {data.communication.pendingModeration}
                </div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Active Polls / Votes</div>
                <div className="ads-stat-value">
                  {data.communication.activePolls} / {data.communication.totalPollVotes}
                </div>
              </div>
            </div>
          </section>

          {/* 4. Advertisements */}
          <section>
            <h2 style={{ margin: '0 0 .65rem', fontSize: '1.05rem' }}>Advertisements &amp; Access Grants</h2>
            <div className="ads-admin-grid">
              <div className="ads-stat-card">
                <div className="ads-stat-label">Active Campaigns</div>
                <div className="ads-stat-value">{data.advertisements.activeCampaigns}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Impressions</div>
                <div className="ads-stat-value">{data.advertisements.impressions}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Recorded Task Completions</div>
                <div className="ads-stat-value">{data.advertisements.taskCompletions}</div>
              </div>
              <div className="ads-stat-card">
                <div className="ads-stat-label">Grants (Active / Expired)</div>
                <div className="ads-stat-value">
                  {data.advertisements.activeGrants} / {data.advertisements.expiredGrants}
                </div>
              </div>
            </div>
          </section>

          <p className="campaign-honesty-note">
            Updated {formatLagosDateTime(data.generatedAt)} (Africa/Lagos WAT). Profile and device figures count anonymous browser sessions, not verified unique individuals. Push acceptance indicates push provider HTTP 201/202 acceptance, not guaranteed on-screen delivery.
          </p>
        </div>
      )}
    </AdminShell>
  )
}
