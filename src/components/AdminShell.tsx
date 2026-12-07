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
  iconPath: string
  isActive: (pathname: string, asPath: string, tabQuery?: string) => boolean
  badgeKey?: 'unreadRequests' | 'voicePending'
}

const NAV_GROUPS: Array<{ label: string; items: AdminNavItem[] }> = [
  {
    label: 'Insights',
    items: [
      {
        label: 'Overview & Analytics',
        href: '/admin/overview',
        iconPath: 'M3 3v18h18M7 14l4-4 3 3 5-6',
        isActive: p => p === '/admin/overview',
      },
    ],
  },
  {
    label: 'Academics & Content',
    items: [
      {
        label: 'Course Materials',
        href: '/admin/dashboard',
        iconPath: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5V5a2 2 0 0 1 2-2h14v17H6.5a2.5 2.5 0 0 1-2.5-.5Z',
        isActive: (p, asPath, tab) =>
          p === '/admin/dashboard' && tab !== 'agenda' && tab !== 'alert' && !asPath.includes('#agenda') && !asPath.includes('#alert'),
      },
      {
        label: 'Agenda & Notices',
        href: '/admin/dashboard?tab=agenda',
        iconPath: 'M3.5 6.5h17v14h-17zM7 3v5m10-5v5M3.5 11h17',
        isActive: (p, asPath, tab) => p === '/admin/dashboard' && (tab === 'agenda' || asPath.includes('#agenda')),
      },
      {
        label: 'Homepage Alert',
        href: '/admin/dashboard?tab=alert',
        iconPath: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4m0 4h.01',
        isActive: (p, asPath, tab) => p === '/admin/dashboard' && (tab === 'alert' || asPath.includes('#alert')),
      },
      {
        label: 'Academic Structure',
        href: '/admin/academics',
        iconPath: 'M22 10 12 5 2 10l10 5 10-5ZM6 12.5v4.5c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5',
        isActive: p => p === '/admin/academics',
      },
    ],
  },
  {
    label: 'Engagement',
    items: [
      {
        label: 'Notifications',
        href: '/admin/notifications',
        iconPath: 'M18 8a6 6 0 1 0-12 0c0 5-2.5 7-3 9h18c-.5-2-3-4-3-9Zm-8.5 12a3 3 0 0 0 5 0',
        isActive: p => p === '/admin/notifications',
      },
      {
        label: 'Advertisements',
        href: '/admin/ads',
        iconPath: 'm3 11 18-5v12L3 13v-2Zm8.6 5.8a3 3 0 1 1-5.8-1.6',
        isActive: p => p === '/admin/ads',
      },
      {
        label: 'Help & Requests',
        href: '/admin/help',
        badgeKey: 'unreadRequests',
        iconPath: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
        isActive: p => p === '/admin/help',
      },
      {
        label: 'Student Voice & Polls',
        href: '/admin/voice',
        badgeKey: 'voicePending',
        iconPath: 'M18 20V10M12 20V4M6 20v-6',
        isActive: p => p === '/admin/voice',
      },
    ],
  },
  {
    label: 'Platform & Control',
    items: [
      {
        label: 'Profiles & Devices',
        href: '/admin/devices',
        iconPath: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm5 16h.01',
        isActive: p => p === '/admin/devices',
      },
      {
        label: 'Storage Management',
        href: '/admin/storage',
        iconPath: 'M4 6c0 1.66 3.58 3 8 3s8-1.34 8-3-3.58-3-8-3-8 1.34-8 3Zm0 6c0 1.66 3.58 3 8 3s8-1.34 8-3M4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6',
        isActive: p => p === '/admin/storage',
      },
      {
        label: 'Audit Logs',
        href: '/admin/audit',
        iconPath: 'M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.6a1 1 0 0 1 .7.3l5.4 5.4a1 1 0 0 1 .3.7V19a2 2 0 0 1-2 2Z',
        isActive: p => p === '/admin/audit',
      },
      {
        label: 'Platform Settings',
        href: '/admin/settings',
        iconPath: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-2.5a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V19a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H5a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V5a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H19a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
        isActive: p => p === '/admin/settings',
      },
    ],
  },
]

function NavSvg({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="admin-nav-svg"
    >
      <path d={d} />
    </svg>
  )
}

export default function AdminShell({
  title,
  subtitle,
  actions,
  activeUrl,
  children,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
  activeUrl?: string
  children: ReactNode
}) {
  const router = useRouter()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [theme, setTheme] = useState('light')
  const [badges, setBadges] = useState<Badges>({ unreadRequests: 0, pendingModeration: 0, openReports: 0 })
  const [pendingUrl, setPendingUrl] = useState<string | null>(null)

  useEffect(() => {
    const onStart = (url: string) => setPendingUrl(url)
    const onDone = () => setPendingUrl(null)
    router.events.on('routeChangeStart', onStart)
    router.events.on('routeChangeComplete', onDone)
    router.events.on('routeChangeError', onDone)
    return () => {
      router.events.off('routeChangeStart', onStart)
      router.events.off('routeChangeComplete', onDone)
      router.events.off('routeChangeError', onDone)
    }
  }, [router.events])

  useEffect(() => {
    setDrawerOpen(false)
  }, [router.asPath])

  useEffect(() => {
    const syncTheme = () => setTheme(document.documentElement.dataset.theme || 'light')
    syncTheme()
    const obs = new MutationObserver(syncTheme)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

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

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('__cn_theme__', next)
    } catch {}
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' })
    void router.push('/admin')
  }

  function getBadgeCount(key?: 'unreadRequests' | 'voicePending') {
    if (key === 'unreadRequests') return badges.unreadRequests
    if (key === 'voicePending') return badges.pendingModeration + badges.openReports
    return 0
  }

  const tabQuery = typeof router.query.tab === 'string' ? router.query.tab : undefined
  const activeSource = activeUrl || pendingUrl
  const effectiveAsPath = activeSource || router.asPath
  const effectivePathname = effectiveAsPath.split('?')[0].split('#')[0] || router.pathname
  const effectiveTab = activeSource
    ? new URLSearchParams(activeSource.split('?')[1]?.split('#')[0] || '').get('tab') || undefined
    : tabQuery

  return (
    <>
      <Head>
        <title>{`${title} · Admin · ${brand.name}`}</title>
      </Head>

      <div className="admin-shell">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              type="button"
              className="admin-menu-btn"
              aria-label="Toggle admin navigation"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(v => !v)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                {drawerOpen ? <path d="M18 6 6 18M6 6l12 12" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
            <Link href="/admin/overview" className="campus-home-link admin-brand-link" aria-label="Admin Overview">
              <BrandMark />
            </Link>
            <span className="admin-role-pill">Admin</span>
          </div>

          <div className="admin-topbar-right">
            <button
              type="button"
              className="admin-icon-btn"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path
                  d={
                    theme === 'dark'
                      ? 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5'
                      : 'M20 15.6A8.7 8.7 0 0 1 8.4 4a8.8 8.8 0 1 0 11.6 11.6Z'
                  }
                />
              </svg>
            </button>
            <Link href="/" target="_blank" className="admin-top-btn">
              <span className="admin-top-btn-label-full">Student View</span>
              <span className="admin-top-btn-label-short">App</span>
              <span aria-hidden="true">↗</span>
            </Link>
            <button type="button" className="admin-top-btn" onClick={() => void logout()}>
              Logout
            </button>
          </div>
        </header>

        <div className="admin-shell-body">
          {drawerOpen && (
            <div
              className="admin-sidebar-backdrop"
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
          )}

          <aside className={`admin-sidebar${drawerOpen ? ' open' : ''}`} aria-label="Administrative navigation">
            {NAV_GROUPS.map(group => (
              <div key={group.label} className="admin-nav-group">
                <div className="admin-nav-group-label">{group.label}</div>
                {group.items.map(item => {
                  const active = item.isActive(effectivePathname, effectiveAsPath, effectiveTab)
                  const count = getBadgeCount(item.badgeKey)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`admin-nav-link${active ? ' active' : ''}`}
                    >
                      <span className="admin-nav-link-inner">
                        <NavSvg d={item.iconPath} />
                        <span>{item.label}</span>
                      </span>
                      {count > 0 && <span className="admin-nav-badge">{count}</span>}
                    </Link>
                  )
                })}
              </div>
            ))}
          </aside>

          <main className="admin-shell-main">
            <div className="admin-page-header">
              <div>
                <h1 className="admin-page-title">{title}</h1>
                {subtitle && <p className="admin-page-subtitle">{subtitle}</p>}
              </div>
              {actions && <div className="admin-page-actions">{actions}</div>}
            </div>
            {children}
          </main>
        </div>
      </div>
    </>
  )
}
