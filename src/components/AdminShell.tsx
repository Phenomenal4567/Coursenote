import { useEffect, useState, type ReactNode } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import BrandMark from './BrandMark'
import { brand } from '../lib/brand'

interface Badges {
  unreadRequests: number
  pendingModeration: number
  openReports: number
}

interface AdminNavItem {
  label: string
  href: string
  icon: string
  matchPath?: string
  badgeKey?: 'unreadRequests' | 'voicePending'
}

const NAV_GROUPS: Array<{ label: string; items: AdminNavItem[] }> = [
  {
    label: 'Insights',
    items: [
      { label: 'Overview & Analytics', href: '/admin/overview', icon: '📊' },
    ],
  },
  {
    label: 'Academics & Content',
    items: [
      { label: 'Course Materials', href: '/admin/dashboard#courses', matchPath: '/admin/dashboard', icon: '📚' },
      { label: 'Agenda & Notices', href: '/admin/dashboard?tab=agenda', icon: '📅' },
      { label: 'Academic Structure', href: '/admin/academics', icon: '🎓' },
    ],
  },
  {
    label: 'Engagement',
    items: [
      { label: 'Notifications', href: '/admin/notifications', icon: '🔔' },
      { label: 'Advertisements', href: '/admin/ads', icon: '📢' },
      { label: 'Help & Requests', href: '/admin/help', badgeKey: 'unreadRequests' as const, icon: '🆘' },
      { label: 'Student Voice & Polls', href: '/admin/voice', badgeKey: 'voicePending' as const, icon: '💬' },
    ],
  },
  {
    label: 'Platform & Control',
    items: [
      { label: 'Profiles & Devices', href: '/admin/devices', icon: '📱' },
      { label: 'Storage Management', href: '/admin/storage', icon: '💾' },
      { label: 'Audit Logs', href: '/admin/audit', icon: '🧾' },
      { label: 'Platform Settings', href: '/admin/settings', icon: '⚙️' },
    ],
  },
]

export default function AdminShell({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [badges, setBadges] = useState<Badges>({ unreadRequests: 0, pendingModeration: 0, openReports: 0 })

  useEffect(() => {
    setDrawerOpen(false)
  }, [router.asPath])

  useEffect(() => {
    let active = true
    fetch('/api/admin/overview?badges=1', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (active && d) {
          setBadges({
            unreadRequests: Number(d.unreadRequests || 0),
            pendingModeration: Number(d.pendingModeration || 0),
            openReports: Number(d.openReports || 0),
          })
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [router.pathname])

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' })
    void router.push('/admin')
  }

  function getBadgeCount(key?: 'unreadRequests' | 'voicePending') {
    if (key === 'unreadRequests') return badges.unreadRequests
    if (key === 'voicePending') return badges.pendingModeration + badges.openReports
    return 0
  }

  return (
    <>
      <Head>
        <title>{`${title} · Admin · ${brand.name}`}</title>
      </Head>

      <div className="admin-shell">
        {/* Top Mobile/Desktop Admin Bar */}
        <header className="admin-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '.75rem' }}>
            <button
              type="button"
              className="admin-menu-btn"
              aria-label="Toggle admin navigation"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(v => !v)}
            >
              ☰
            </button>
            <Link href="/admin/overview" className="campus-home-link" aria-label="Admin Overview">
              <BrandMark />
            </Link>
            <span className="dash-uni-badge">Admin</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}>
            <Link href="/" target="_blank" className="onboarding-btn-secondary" style={{ fontSize: '.8rem', padding: '.35rem .7rem' }}>
              Student View ↗
            </Link>
            <button
              type="button"
              className="onboarding-btn-secondary"
              style={{ fontSize: '.8rem', padding: '.35rem .7rem' }}
              onClick={() => void logout()}
            >
              Logout
            </button>
          </div>
        </header>

        <div className="admin-shell-body">
          {/* Sidebar Navigation */}
          <aside className={`admin-sidebar${drawerOpen ? ' open' : ''}`} aria-label="Administrative navigation">
            {NAV_GROUPS.map(group => (
              <div key={group.label} className="admin-nav-group">
                <div className="admin-nav-group-label">{group.label}</div>
                {group.items.map(item => {
                  const basePath = item.href.split(/[?#]/)[0]
                  const active = router.pathname === basePath && (item.matchPath ? true : !item.href.includes('?tab='))
                  const count = getBadgeCount(item.badgeKey)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`admin-nav-link${active ? ' active' : ''}`}
                    >
                      <span>
                        <span aria-hidden="true" style={{ marginRight: '.45rem' }}>{item.icon}</span>
                        {item.label}
                      </span>
                      {count > 0 && <span className="admin-nav-badge">{count}</span>}
                    </Link>
                  )
                })}
              </div>
            ))}
          </aside>

          {/* Main Admin Content */}
          <main className="admin-shell-main">
            <h1 style={{ marginTop: 0, marginBottom: '1rem' }}>{title}</h1>
            {children}
          </main>
        </div>
      </div>
    </>
  )
}
