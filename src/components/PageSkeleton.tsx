import Navbar from './Navbar'
import Footer from './Footer'
import AdminShell from './AdminShell'
import AdminSkeleton from './AdminSkeleton'

export type SkeletonRouteVariant =
  | 'home'
  | 'materials'
  | 'agenda'
  | 'voice'
  | 'notifications'
  | 'help'
  | 'exam'
  | 'more'
  | 'preferences'
  | 'admin'

export function resolveSkeletonMeta(pathname: string): {
  variant: SkeletonRouteVariant
  label: string
  adminTitle?: string
} {
  const clean = pathname.split('?')[0].split('#')[0] || '/'
  if (clean.startsWith('/admin')) {
    const titles: Record<string, string> = {
      '/admin/overview': 'Platform Overview & Analytics',
      '/admin/dashboard': 'Academics & School Updates',
      '/admin/academics': 'Academic Structure',
      '/admin/notifications': 'Notification Centre & Push Diagnostics',
      '/admin/ads': 'Advertisement Campaigns',
      '/admin/help': 'Student Help & Requests',
      '/admin/voice': 'Student Voice & Polls',
      '/admin/devices': 'Student Profiles & Devices',
      '/admin/storage': 'Storage Management',
      '/admin/audit': 'Administrator Audit Logs',
      '/admin/settings': 'Platform Settings',
    }
    const adminTitle = titles[clean] || 'Admin Workspace'
    return {
      variant: 'admin',
      label: `Opening ${adminTitle}…`,
      adminTitle,
    }
  }

  switch (clean) {
    case '/':
      return { variant: 'home', label: 'Opening your Campus Dashboard…' }
    case '/materials':
      return { variant: 'materials', label: 'Loading Course Materials Library…' }
    case '/agenda':
      return { variant: 'agenda', label: 'Loading School Agenda & Deadlines…' }
    case '/voice':
      return { variant: 'voice', label: 'Opening Student Voice & Polls…' }
    case '/notifications':
      return { variant: 'notifications', label: 'Loading Notification Inbox…' }
    case '/help':
      return { variant: 'help', label: 'Opening Help & Requests…' }
    case '/exam':
      return { variant: 'exam', label: 'Preparing CBT Practice Exam…' }
    case '/preferences':
      return { variant: 'preferences', label: 'Loading Academic & Alert Preferences…' }
    default:
      return { variant: 'more', label: 'Opening page…' }
  }
}

export function AgendaCardsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="skel-stack" role="status" aria-live="polite" aria-label="Loading agenda updates">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skel-card skel-stagger" style={{ animationDelay: `${idx * 70}ms` }}>
          <div className="skel-row-between">
            <div className="skel skel-line-lg" style={{ width: idx % 2 === 0 ? '62%' : '52%' }} />
            <div className="skel-pill-row">
              <div className="skel skel-pill" />
              <div className="skel skel-pill wide" />
            </div>
          </div>
          <div className="skel-event-strip">
            <div className="skel skel-circle" />
            <div style={{ flex: 1, display: 'grid', gap: '.35rem' }}>
              <div className="skel skel-line-xs" style={{ width: '28%' }} />
              <div className="skel skel-line-sm" style={{ width: '48%' }} />
            </div>
          </div>
          <div className="skel skel-line-sm" style={{ width: '96%' }} />
          <div className="skel skel-line-sm" style={{ width: '84%' }} />
          <div className="skel skel-line-sm" style={{ width: '64%' }} />
          <div className="skel-row-between" style={{ paddingTop: '.35rem' }}>
            <div className="skel skel-line-xs" style={{ width: '36%' }} />
            <div className="skel skel-line-xs" style={{ width: '14%' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function MaterialsGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="pdf-grid" role="status" aria-live="polite" aria-label="Loading course materials">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skel-card skel-pdf-card skel-stagger" style={{ animationDelay: `${idx * 55}ms` }}>
          <div className="skel-row-between">
            <div className="skel-pill-row">
              <div className="skel skel-pill" />
              <div className="skel skel-pill" style={{ width: '3.4rem' }} />
            </div>
            <div className="skel skel-icon-box" />
          </div>
          <div className="skel skel-line-md" style={{ width: '86%' }} />
          <div className="skel skel-line-sm" style={{ width: '58%' }} />
          <div className="skel skel-line-xs" style={{ width: '44%', marginTop: '.2rem' }} />
          <div className="skel-btn-row" style={{ marginTop: 'auto', paddingTop: '.5rem' }}>
            <div className="skel skel-btn" style={{ width: '5.5rem' }} />
            <div className="skel skel-btn" style={{ flex: 1 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function InboxListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="skel-stack" role="status" aria-live="polite" aria-label="Loading notifications">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skel-card compact skel-stagger" style={{ animationDelay: `${idx * 60}ms` }}>
          <div className="skel-row-between">
            <div className="skel skel-pill" style={{ width: '5.5rem' }} />
            <div className="skel skel-line-xs" style={{ width: '6.5rem' }} />
          </div>
          <div className="skel skel-line-md" style={{ width: idx % 2 === 0 ? '68%' : '54%' }} />
          <div className="skel skel-line-sm" style={{ width: '90%' }} />
          <div className="skel skel-line-sm" style={{ width: '62%' }} />
        </div>
      ))}
    </div>
  )
}

export function VoiceFeedSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="skel-stack" role="status" aria-live="polite" aria-label="Loading discussions and polls">
      <div className="skel-pill-row">
        <div className="skel skel-btn" style={{ width: '11.5rem', borderRadius: '999px' }} />
        <div className="skel skel-btn" style={{ width: '9rem', borderRadius: '999px' }} />
      </div>
      <div className="skel-card">
        <div className="skel skel-line-md" style={{ width: '42%' }} />
        <div className="skel" style={{ height: '4.8rem', width: '100%', borderRadius: '.65rem' }} />
        <div className="skel-row-between">
          <div className="skel skel-btn" style={{ width: '9rem' }} />
          <div className="skel skel-btn" style={{ width: '7.5rem' }} />
        </div>
      </div>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skel-card compact skel-stagger" style={{ animationDelay: `${idx * 65}ms` }}>
          <div className="skel-row-between">
            <div className="skel skel-line-xs" style={{ width: '38%' }} />
            <div className="skel skel-pill" />
          </div>
          <div className="skel skel-line-sm" style={{ width: '92%' }} />
          <div className="skel skel-line-sm" style={{ width: '74%' }} />
          <div className="skel-pill-row" style={{ paddingTop: '.25rem' }}>
            <div className="skel skel-pill" style={{ width: '3.2rem' }} />
            <div className="skel skel-pill" style={{ width: '3.2rem' }} />
            <div className="skel skel-pill" style={{ width: '4.5rem' }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function RequestListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="skel-stack" role="status" aria-live="polite" aria-label="Loading requests">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="skel-card compact skel-stagger" style={{ animationDelay: `${idx * 55}ms` }}>
          <div className="skel-row-between">
            <div className="skel skel-line-sm" style={{ width: '64%' }} />
            <div className="skel skel-pill" style={{ width: '4rem' }} />
          </div>
          <div className="skel skel-line-xs" style={{ width: '46%' }} />
        </div>
      ))}
    </div>
  )
}

export function InlinePanelSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skel-inline-panel" role="status" aria-live="polite" aria-label="Loading section">
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="skel skel-line-sm"
          style={{ width: idx === 0 ? '58%' : idx === lines - 1 ? '42%' : '86%' }}
        />
      ))}
    </div>
  )
}

export default function PageSkeleton({ pathname }: { pathname: string }) {
  const { variant, label, adminTitle } = resolveSkeletonMeta(pathname)

  if (variant === 'admin') {
    return (
      <div data-testid="page-transition-skeleton" data-skeleton-variant="admin">
        <AdminShell title={adminTitle || 'Admin Workspace'} subtitle={label} activeUrl={pathname}>
          <div className="skel-status-chip" role="status" aria-live="polite">
            <span className="skel-pulse-dot" aria-hidden="true" />
            <span>{label}</span>
          </div>
          <AdminSkeleton cards={4} rows={5} />
        </AdminShell>
      </div>
    )
  }

  return (
    <div data-testid="page-transition-skeleton" data-skeleton-variant={variant}>
      <Navbar activePathname={pathname.split('?')[0].split('#')[0] || '/'} />

      <main className={variant === 'home' ? 'dash-main' : 'campus-main'} aria-busy="true">
        <div className={variant === 'home' ? 'dash-container' : 'skel-page-container'}>
          <div className="skel-status-chip" role="status" aria-live="polite">
            <span className="skel-pulse-dot" aria-hidden="true" />
            <span>{label}</span>
          </div>

          {variant === 'home' && (
            <>
              {/* Context Hero Card */}
              <div className="skel-card">
                <div className="skel-row-between">
                  <div className="skel skel-pill wide" />
                  <div className="skel skel-btn" style={{ width: '7.5rem', height: '2rem' }} />
                </div>
                <div className="skel skel-line-lg" style={{ width: '58%' }} />
                <div className="skel skel-line-sm" style={{ width: '42%' }} />
              </div>

              {/* 4-Tile Quick Access Grid */}
              <div className="dash-quick-grid">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="skel-card compact">
                    <div className="skel skel-line-sm" style={{ width: '58%' }} />
                    <div className="skel skel-line-xs" style={{ width: '72%' }} />
                  </div>
                ))}
              </div>

              {/* Announcements Preview */}
              <div className="skel-stack">
                <div className="skel-row-between">
                  <div className="skel skel-line-md" style={{ width: '14rem' }} />
                  <div className="skel skel-line-xs" style={{ width: '5rem' }} />
                </div>
                <InboxListSkeleton count={2} />
              </div>

              {/* Recent Materials Grid */}
              <div className="skel-stack">
                <div className="skel-row-between">
                  <div className="skel skel-line-md" style={{ width: '13rem' }} />
                  <div className="skel skel-line-xs" style={{ width: '5.5rem' }} />
                </div>
                <MaterialsGridSkeleton count={3} />
              </div>
            </>
          )}

          {variant === 'materials' && (
            <>
              <div className="skel-row-between">
                <div style={{ display: 'grid', gap: '.45rem', flex: 1 }}>
                  <div className="skel skel-line-xl" style={{ width: '15rem' }} />
                  <div className="skel skel-line-sm" style={{ width: '21rem', maxWidth: '90%' }} />
                </div>
                <div className="skel-pill-row">
                  <div className="skel skel-btn" style={{ width: '7.5rem', borderRadius: '999px' }} />
                  <div className="skel skel-btn" style={{ width: '7.5rem', borderRadius: '999px' }} />
                </div>
              </div>
              <div className="skel-card compact">
                <div className="skel skel-input" />
                <div className="materials-filter-grid">
                  <div className="skel skel-input" />
                  <div className="skel skel-input" />
                  <div className="skel skel-input" />
                </div>
              </div>
              <MaterialsGridSkeleton count={6} />
            </>
          )}

          {variant === 'agenda' && (
            <>
              <div className="skel-hero-center">
                <div className="skel skel-pill wide" />
                <div className="skel skel-line-xl" style={{ width: 'min(22rem, 86%)' }} />
                <div className="skel skel-line-sm" style={{ width: 'min(28rem, 92%)' }} />
              </div>
              <div className="skel-card compact">
                <div className="skel-row-between">
                  <div className="skel skel-line-sm" style={{ width: '62%' }} />
                  <div className="skel skel-btn" style={{ width: '8.5rem', height: '2rem' }} />
                </div>
              </div>
              <div className="skel-card compact">
                <div className="skel skel-input" />
                <div className="skel-pill-row">
                  <div className="skel skel-pill wide" />
                  <div className="skel skel-pill wide" />
                  <div className="skel skel-pill wide" />
                </div>
              </div>
              <AgendaCardsSkeleton count={3} />
            </>
          )}

          {variant === 'voice' && (
            <>
              <div className="skel skel-line-xl" style={{ width: '14rem' }} />
              <VoiceFeedSkeleton count={3} />
            </>
          )}

          {variant === 'notifications' && (
            <>
              <div className="skel skel-line-xl" style={{ width: '15rem' }} />
              <div className="campus-grid">
                <InboxListSkeleton count={4} />
                <div className="skel-card">
                  <div className="skel skel-line-md" style={{ width: '55%' }} />
                  <div className="skel skel-line-sm" style={{ width: '92%' }} />
                  <div className="skel skel-line-sm" style={{ width: '76%' }} />
                  <div className="skel skel-btn" style={{ width: '10rem' }} />
                </div>
              </div>
            </>
          )}

          {variant === 'help' && (
            <>
              <div className="skel skel-line-xl" style={{ width: '14rem' }} />
              <div className="campus-grid">
                <div className="skel-card">
                  <div className="skel skel-line-md" style={{ width: '48%' }} />
                  <div className="skel skel-input" />
                  <div className="skel skel-input" />
                  <div className="skel" style={{ height: '6rem', width: '100%', borderRadius: '.6rem' }} />
                  <div className="skel skel-btn" style={{ width: '9rem' }} />
                </div>
                <RequestListSkeleton count={4} />
              </div>
            </>
          )}

          {variant === 'exam' && (
            <>
              <div className="skel-hero-center">
                <div className="skel skel-pill wide" />
                <div className="skel skel-line-xl" style={{ width: 'min(20rem, 84%)' }} />
                <div className="skel skel-line-sm" style={{ width: 'min(26rem, 90%)' }} />
              </div>
              <div className="skel-card" style={{ maxWidth: '38rem', margin: '0 auto', width: '100%' }}>
                <div className="dash-quick-grid">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="skel-card compact">
                      <div className="skel skel-line-md" style={{ width: '50%' }} />
                      <div className="skel skel-line-xs" style={{ width: '70%' }} />
                    </div>
                  ))}
                </div>
                <div className="skel skel-btn" style={{ width: '100%', height: '2.9rem' }} />
              </div>
            </>
          )}

          {(variant === 'more' || variant === 'preferences') && (
            <div className="more-stack">
              <div className="skel skel-line-xl" style={{ width: '15rem' }} />
              {Array.from({ length: 2 }).map((_, g) => (
                <div key={g} className="skel-card" style={{ gap: '.75rem' }}>
                  <div className="skel skel-line-xs" style={{ width: '7rem' }} />
                  {Array.from({ length: 3 }).map((__, r) => (
                    <div key={r} className="skel-row-between" style={{ padding: '.35rem 0' }}>
                      <div style={{ display: 'grid', gap: '.3rem', flex: 1 }}>
                        <div className="skel skel-line-sm" style={{ width: '48%' }} />
                        <div className="skel skel-line-xs" style={{ width: '70%' }} />
                      </div>
                      <div className="skel skel-icon-box" />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  )
}
