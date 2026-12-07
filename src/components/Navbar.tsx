import { useEffect, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import BrandMark from './BrandMark'
import { brand } from '../lib/brand'
import { CAMPUS_FEATURES } from '../lib/features'
import { usePlatformStatus } from './MaintenanceGate'

interface NavItem {
  label: string
  mobileLabel?: string
  href: string
  path: string
  match?: (pathname: string) => boolean
}

const allPages: (NavItem & { enabled: boolean })[] = [
  {
    label: 'Home',
    href: '/',
    path: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.2v-6.2a.8.8 0 0 0-.8-.8h-4a.8.8 0 0 0-.8.8V21H4a1 1 0 0 1-1-1z',
    enabled: true,
    match: p => p === '/',
  },
  {
    label: 'Materials',
    href: '/materials',
    path: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5a1.5 1.5 0 0 1-1.5 1.5H6.5A2.5 2.5 0 0 1 4 18.5v-13Zm0 13A2.5 2.5 0 0 1 6.5 16H20',
    enabled: CAMPUS_FEATURES.materials,
    match: p => p === '/materials',
  },
  {
    label: 'Agenda',
    href: '/agenda',
    path: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-13ZM8 3v3.5M16 3v3.5M4 10.5h16',
    enabled: CAMPUS_FEATURES.agenda,
    match: p => p === '/agenda',
  },
  {
    label: 'Student Voice',
    mobileLabel: 'Voice',
    href: '/voice',
    path: 'M21 11.5a8.4 8.4 0 0 1-9 8.4c-1.15 0-2.26-.2-3.3-.58L3 21l1.65-4.85A8.1 8.1 0 0 1 3 11.5C3 6.8 7.03 3 12 3s9 3.8 9 8.5Z',
    enabled: CAMPUS_FEATURES.studentVoice,
    match: p => p === '/voice' || p === '/help',
  },
  {
    label: 'More',
    href: '/more',
    path: 'M4.5 4.5h6v6h-6v-6Zm9 0h6v6h-6v-6Zm-9 9h6v6h-6v-6Zm9 0h6v6h-6v-6Z',
    enabled: CAMPUS_FEATURES.more,
    match: p => ['/more', '/preferences', '/install', '/about', '/exam', '/privacy', '/terms', '/guidelines'].includes(p),
  },
]

const pages = allPages.filter(p => p.enabled)

function Icon({ path, active = false }: { path: string; active?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={active ? '2.05' : '1.75'}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="campus-nav-icon"
    >
      <path d={path} />
    </svg>
  )
}

export default function Navbar({ activePathname }: { activePathname?: string } = {}) {
  const router = useRouter()
  const { pathname } = router
  const platform = usePlatformStatus()
  const [theme, setTheme] = useState('light')
  const [unreadCount, setUnreadCount] = useState(0)
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const [pendingPath, setPendingPath] = useState<string | null>(null)

  useEffect(() => {
    const onStart = (url: string) => setPendingPath(url.split('?')[0].split('#')[0] || '/')
    const onDone = () => setPendingPath(null)
    router.events.on('routeChangeStart', onStart)
    router.events.on('routeChangeComplete', onDone)
    router.events.on('routeChangeError', onDone)
    return () => {
      router.events.off('routeChangeStart', onStart)
      router.events.off('routeChangeComplete', onDone)
      router.events.off('routeChangeError', onDone)
    }
  }, [router.events])

  const effectivePath = activePathname || pendingPath || pathname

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

  // Hide mobile floating dock cleanly when virtual keyboard opens on touch viewports
  useEffect(() => {
    if (typeof window === 'undefined') return
    const isEditable = (el: Element | null) => {
      if (!el) return false
      const tag = el.tagName
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type
        return !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(type)
      }
      return (el as HTMLElement).isContentEditable
    }

    let focusTimer: ReturnType<typeof setTimeout> | undefined
    const checkViewport = () => {
      const mobileViewport = window.matchMedia('(max-width: 54rem)').matches
      if (!mobileViewport) {
        setKeyboardOpen(false)
        return
      }
      const vv = window.visualViewport
      const shrunk = vv ? vv.height < window.innerHeight * 0.78 : false
      const focusedEditable = isEditable(document.activeElement)
      const coarsePointer = window.matchMedia('(pointer: coarse)').matches
      setKeyboardOpen(shrunk || (coarsePointer && focusedEditable))
    }

    const onFocusChange = () => {
      clearTimeout(focusTimer)
      focusTimer = setTimeout(checkViewport, 60)
    }

    window.visualViewport?.addEventListener('resize', checkViewport)
    document.addEventListener('focusin', onFocusChange)
    document.addEventListener('focusout', onFocusChange)
    return () => {
      clearTimeout(focusTimer)
      window.visualViewport?.removeEventListener('resize', checkViewport)
      document.removeEventListener('focusin', onFocusChange)
      document.removeEventListener('focusout', onFocusChange)
    }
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

  const activeIndex = visiblePages.findIndex(page =>
    page.match ? page.match(effectivePath) : effectivePath === page.href
  )

  return (
    <header className="campus-header">
      <div className="campus-header-inner">
        <Link className="campus-home-link" href="/" aria-label={`${brand.name} home`}>
          <BrandMark />
        </Link>

        <nav
          className="campus-nav"
          aria-label="Campus navigation"
          data-keyboard-open={keyboardOpen ? 'true' : undefined}
          style={
            {
              '--tab-count': Math.max(visiblePages.length, 1),
              '--active-index': activeIndex >= 0 ? activeIndex : 0,
            } as CSSProperties
          }
        >
          <span
            className={`campus-nav-glider${activeIndex >= 0 ? ' visible' : ''}`}
            aria-hidden="true"
          />
          {visiblePages.map(page => {
            const active = page.match ? page.match(effectivePath) : effectivePath === page.href
            return (
              <Link
                href={page.href}
                key={page.href}
                aria-current={active ? 'page' : undefined}
                aria-label={page.label}
                className={`campus-nav-item${active ? ' active' : ''}`}
              >
                <span className="campus-nav-icon-wrap">
                  <Icon path={page.path} active={active} />
                </span>
                <span className="campus-nav-label-desktop">{page.label}</span>
                <span className="campus-nav-label-mobile">{page.mobileLabel || page.label}</span>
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
