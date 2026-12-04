import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import BrandMark from './BrandMark'
import { brand } from '../lib/brand'
import { CAMPUS_FEATURES } from '../lib/features'
import { usePlatformStatus } from './MaintenanceGate'

interface NavItem {
  label: string
  href: string
  path: string
  match?: (pathname: string) => boolean
}

const allPages: (NavItem & { enabled: boolean })[] = [
  {
    label: 'Home',
    href: '/',
    path: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
    enabled: true,
    match: p => p === '/',
  },
  {
    label: 'Materials',
    href: '/materials',
    path: 'M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14',
    enabled: CAMPUS_FEATURES.materials,
    match: p => p === '/materials',
  },
  {
    label: 'Agenda',
    href: '/agenda',
    path: 'M3.5 6.5h17v14h-17zM7 3v6m10-6v6M4 11.5h16',
    enabled: CAMPUS_FEATURES.agenda,
    match: p => p === '/agenda',
  },
  {
    label: 'Student Voice',
    href: '/voice',
    path: 'M21 11a8.5 8.5 0 0 1-9 8.5c-1.1 0-2.2-.2-3.3-.5L3 21l1.7-5A8 8 0 0 1 3 11a9 9 0 0 1 18 0Z',
    enabled: CAMPUS_FEATURES.studentVoice,
    match: p => p === '/voice',
  },
  {
    label: 'More',
    href: '/more',
    path: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
    enabled: CAMPUS_FEATURES.more,
    match: p => ['/more', '/preferences', '/install', '/about', '/exam'].includes(p),
  },
]

const pages = allPages.filter(p => p.enabled)

function Icon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  )
}

export default function Navbar() {
  const { pathname } = useRouter()
  const platform = usePlatformStatus()
  const [theme, setTheme] = useState('light')
  const [unreadCount, setUnreadCount] = useState(0)

  const visiblePages = pages.filter(p => {
    if (p.href === '/materials') return platform.features.materials
    if (p.href === '/agenda') return platform.features.agenda
    if (p.href === '/voice') return platform.features.discussions || platform.features.polls
    return true
  })
  const showBell = CAMPUS_FEATURES.notifications && platform.features.notifications

  useEffect(() => {
    const current = () => setTheme(document.documentElement.dataset.theme || 'light')
    current()
    const observer = new MutationObserver(current)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!CAMPUS_FEATURES.notifications) return
    let active = true
    const loadUnread = async () => {
      try {
        const res = await fetch('/api/campus/inbox?summary=1', { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        const count = Number(data?.unread || 0)
        if (!active) return
        setUnreadCount(count)
        if ('setAppBadge' in navigator) {
          if (count > 0) navigator.setAppBadge(count).catch(() => {})
          else if ('clearAppBadge' in navigator) navigator.clearAppBadge().catch(() => {})
        }
      } catch {
        /* Silent fallback when offline */
      }
    }
    void loadUnread()
    const onInboxEvent = () => void loadUnread()
    const onSwMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'CAMPUS_INBOX_CHANGED') void loadUnread()
    }
    window.addEventListener('campus:inbox', onInboxEvent)
    window.addEventListener('focus', onInboxEvent)
    navigator.serviceWorker?.addEventListener('message', onSwMessage)
    return () => {
      active = false
      window.removeEventListener('campus:inbox', onInboxEvent)
      window.removeEventListener('focus', onInboxEvent)
      navigator.serviceWorker?.removeEventListener('message', onSwMessage)
    }
  }, [pathname])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('__cn_theme__', next)
    } catch {
      /* Session-only appearance. */
    }
  }

  return (
    <header className="campus-header">
      <div className="campus-header-inner">
        <Link className="campus-home-link" href="/" aria-label={`${brand.name} home`}>
          <BrandMark />
        </Link>

        <nav className="campus-nav" aria-label="Campus navigation">
          {visiblePages.map(page => {
            const active = page.match ? page.match(pathname) : pathname === page.href
            return (
              <Link href={page.href} key={page.href} aria-current={active ? 'page' : undefined}>
                <Icon path={page.path} />
                <span>{page.label}</span>
              </Link>
            )
          })}
        </nav>

        <div className="campus-tools">
          {showBell && (
            <Link
              href="/notifications"
              className="campus-tool nav-bell-wrap"
              aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
              title={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
              aria-current={pathname === '/notifications' ? 'page' : undefined}
            >
              <Icon path="M18 8a6 6 0 1 0-12 0c0 5-2.5 7-3 9h18c-.5-2-3-4-3-9Zm-8.5 12a3 3 0 0 0 5 0" />
              {unreadCount > 0 && (
                <span className="nav-bell-badge" aria-hidden="true">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>
          )}
          <button
            type="button"
            className="campus-tool"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            <Icon
              path={
                theme === 'dark'
                  ? 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5'
                  : 'M20 15.6A8.7 8.7 0 0 1 8.4 4a8.8 8.8 0 1 0 11.6 11.6Z'
              }
            />
          </button>
        </div>
      </div>
    </header>
  )
}
