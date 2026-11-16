import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'

export default function Navbar() {
  const router = useRouter()
  const [theme, setTheme] = useState('dark')

  useEffect(() => {
    const saved = localStorage.getItem('__cn_theme__') || 'dark'
    setTheme(saved)
    document.documentElement.setAttribute('data-theme', saved)
  }, [])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.setAttribute('data-theme', next)
    localStorage.setItem('__cn_theme__', next)
  }

  return (
    <nav>
      <Link href="/" className="nav-logo">
        <div className="nav-logo-icon">📚</div>
        Course<span>Notes</span>
      </Link>
      <div className="nav-right">
        <Link
          href="/agenda"
          className={`nav-agenda-link ${router.pathname === '/agenda' ? 'active' : ''}`}
        >
          <span>📅</span> <span className="nav-link-text">Agenda</span>
        </Link>
        <Link
          href="/exam"
          className={`nav-exam-link ${router.pathname === '/exam' ? 'active' : ''}`}
        >
          <span>✍️</span>{' '}
          <span className="nav-link-full-text">Exam Practice</span>
          <span className="nav-link-short-text">Exam</span>
        </Link>
        <span className="badge-free">Free</span>
        <button
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        />
      </div>
    </nav>
  )
}
