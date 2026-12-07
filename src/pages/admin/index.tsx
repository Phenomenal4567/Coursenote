import { useEffect, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import BrandMark from '../../components/BrandMark'
import { brand } from '../../lib/brand'

export default function AdminLogin() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [theme, setTheme] = useState('light')
  const router = useRouter()

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme || 'light')
  }, [])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('__cn_theme__', next)
    } catch {}
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const data = await res.json()

      if (!res.ok) {
        setError(data.error || 'Invalid password')
      } else {
        void router.push('/admin/overview')
      }
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Head>
        <title>{`Administrator Sign In · ${brand.name}`}</title>
      </Head>

      <div className="admin-login-shell">
        <header className="admin-login-topbar">
          <Link href="/" className="admin-top-btn">
            ← Student Portal
          </Link>
          <button
            type="button"
            className="admin-icon-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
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
        </header>

        <main className="login-page">
          <div className="login-card">
            <div className="login-logo">
              <BrandMark />
            </div>
            <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
              <span className="admin-role-pill" style={{ marginBottom: '.5rem' }}>
                Administration
              </span>
              <h1 className="admin-login-title">Sign in to Console</h1>
              <p className="admin-login-sub">
                Manage academic materials, schedules, push notifications, and campus moderation.
              </p>
            </div>

            {error && (
              <div className="alert alert-error" role="alert">
                <span>⚠️</span>
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleLogin} style={{ display: 'grid', gap: '1rem' }}>
              <label className="campus-field" htmlFor="password">
                <span>Administrator Password</span>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  required
                  autoFocus
                />
              </label>
              <button className="onboarding-btn-primary" type="submit" disabled={loading} style={{ width: '100%' }}>
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>

            <p className="admin-login-footer">{brand.attribution}</p>
          </div>
        </main>
      </div>
    </>
  )
}
