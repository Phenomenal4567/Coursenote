import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import BrandMark from './BrandMark'
import { brand } from '../lib/brand'

const pages = [
  { label: 'Home', href: '/', path: 'm3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z' },
  { label: 'Agenda', href: '/agenda', path: 'M3.5 6.5h17v14h-17zM7 3v6m10-6v6M4 11.5h16' },
  { label: 'Exam Practice', href: '/exam', path: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' },
  { label: 'Settings', href: '/preferences', path: 'M12 15.5A3.5 3.5 0 1 0 12 8.5a3.5 3.5 0 0 0 0 7Zm7.4-2.5a7.6 7.6 0 0 0 .1-1 7.6 7.6 0 0 0-.1-1l2.1-1.6-2-3.5-2.5 1a7.8 7.8 0 0 0-1.7-1l-.4-2.6h-4l-.4 2.6a7.8 7.8 0 0 0-1.7 1l-2.5-1-2 3.5L4.6 11a7.6 7.6 0 0 0-.1 1c0 .3 0 .7.1 1l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5-2.1-1.6Z' },
] as const

function Icon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}

export default function Navbar() {
  const { pathname } = useRouter()
  const [theme, setTheme] = useState('light')

  useEffect(() => {
    const current = () => setTheme(document.documentElement.dataset.theme || 'light')
    current()
    const observer = new MutationObserver(current)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('__cn_theme__', next) } catch { /* Session-only appearance. */ }
  }

  return (
    <header className="campus-header">
      <div className="campus-header-inner">
        <Link className="campus-home-link" href="/" aria-label={`${brand.name} home`}>
          <BrandMark />
        </Link>
        <nav className="campus-nav" aria-label="Campus navigation">
          {pages.map(page => (
            <Link href={page.href} key={page.href} aria-current={pathname === page.href ? 'page' : undefined}>
              <Icon path={page.path} /><span>{page.label}</span>
            </Link>
          ))}
        </nav>
        <div className="campus-tools">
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
