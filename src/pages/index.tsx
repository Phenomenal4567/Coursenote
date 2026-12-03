import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import Head from 'next/head'
import { GetServerSideProps } from 'next'

import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import PDFCard from '../components/PDFCard'
import AdGateModal from '../components/AdGateModal'
import ShareToast from '../components/ShareToast'
import { supabase, Course } from '../lib/supabase'
import { brand } from '../lib/brand'
import HomepageAlert from '../components/HomepageAlert'

import { prepareRewardBrowser, type DownloadAccess } from '../lib/download-access'

interface Props {
  alertMessage: string | null
  initialCourses: Course[]
  totalDownloads: number
}

export default function Home({ initialCourses, totalDownloads, alertMessage }: Props) {
  const [courses] = useState<Course[]>(initialCourses)

  const [search, setSearch] = useState('')
  const [levelFilter, setLevel] = useState('')
  const [semFilter, setSem] = useState('')
  const [sortBy, setSort] = useState('')

  const [access, setAccess] = useState<DownloadAccess | null>(null)
  const statusVersion = useRef(0)
  const isUnlocked = Boolean(access?.expiresAt)
  const [pendingFileId, setPendingFileId] = useState<string | null>(null)

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)

  const toastTimer = useRef<NodeJS.Timeout | null>(null)

  const refreshAccess = useCallback(async () => {
    const version = ++statusVersion.current
    const res = await fetch('/api/download/status', { method: 'POST' })
    if (!res.ok) throw new Error('Could not check download access')
    const current: DownloadAccess = await res.json()
    if (version === statusVersion.current) setAccess(current)
    return current
  }, [])

  useEffect(() => {
    const refresh = () => { void refreshAccess().catch(() => {}) }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [refreshAccess])

  useEffect(() => {
    if (!access?.expiresAt) return
    const timer = setTimeout(() => {
      setAccess(null)
      void refreshAccess().catch(() => {})
    }, Math.max(0, Date.parse(access.expiresAt) - Date.parse(access.checkedAt)))
    return () => clearTimeout(timer)
  }, [access?.expiresAt, access?.checkedAt, refreshAccess])

  function showToast(msg: string, type: 'success' | 'error' = 'success') {
    setToast({ msg, type })

    if (toastTimer.current) clearTimeout(toastTimer.current)

    toastTimer.current = setTimeout(() => {
      setToast(null)
    }, 3500)
  }

  // ─────────────────────────────────────────
  // Filtering + sorting
  // ─────────────────────────────────────────
  const filtered = useMemo(() => {
    const q = search.toLowerCase()

    let list = courses.filter(c => {
      const matchQ =
        !q ||
        c.title?.toLowerCase().includes(q) ||
        c.course_code?.toLowerCase().includes(q)

      const matchL = !levelFilter || c.level === levelFilter
      const matchS = !semFilter || c.semester === semFilter

      return matchQ && matchL && matchS
    })

    switch (sortBy) {
      case 'downloads':
        list.sort((a, b) => (b.download_count ?? 0) - (a.download_count ?? 0))
        break
      case 'newest':
        list.sort(
          (a, b) =>
            new Date(b.created_at ?? 0).getTime() -
            new Date(a.created_at ?? 0).getTime()
        )
        break
      case 'level':
        list.sort((a, b) => Number(a.level || 0) - Number(b.level || 0))
        break
    }

    return list
  }, [courses, search, levelFilter, semFilter, sortBy])

  // ─────────────────────────────────────────
  // Download logic
  // ─────────────────────────────────────────
  async function handleDownload(id: string) {
    try {
      const current = access?.expiresAt ? access : await refreshAccess()
      if (current.expiresAt) await executeDownload(id)
      else setPendingFileId(id)
    } catch {
      showToast('Could not check download access. Please try again.', 'error')
    }
  }

  async function executeDownload(fileId: string) {
    try {
      const res = await fetch(`/api/download/request?fileId=${encodeURIComponent(fileId)}`, { method: 'POST' })
      const data = await res.json()
      if (res.status === 403) {
        ++statusVersion.current
        setAccess(null)
        setPendingFileId(fileId)
        return
      }
      if (!res.ok) throw new Error(data.error || 'Download failed')
      const pdf = await fetch(data.url)
      if (!pdf.ok) throw new Error('Could not download the PDF. Please try again.')
      const url = URL.createObjectURL(await pdf.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = data.filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      showToast(`Download started for ${data.filename}`)
      void refreshAccess().catch(() => {})
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Download failed. Please try again.', 'error')
    }
  }

  function handleClaim(current: DownloadAccess) {
    ++statusVersion.current
    setAccess(current)
    setPendingFileId(null)
    if (pendingFileId) void executeDownload(pendingFileId)
  }

  // ─────────────────────────────────────────
  // UI
  // ─────────────────────────────────────────
  return (
    <>
      <Head>
        <title>{`${brand.name} — ${brand.tagline}`}</title>
        <meta name="description" content={brand.description} />
      </Head>

      <Navbar />

      <main>
        {/* HERO */}
        <section className="hero">
          <div className="hero-glow" />
          <div className="hero-tag">
            <span>{brand.name}</span>
          </div>

          <h1>
            Everything campus.<br />
            <span className="highlight">One place.</span>
          </h1>

          <p className="hero-sub">
            {brand.statement} Download course materials for every level and semester — no account needed.
          </p>

          <div className="hero-stats">
            <div className="stat">
              <div className="stat-num">{courses.length}+</div>
              <div className="stat-label">Course PDFs</div>
            </div>

            <div className="stat">
              <div className="stat-num">{totalDownloads.toLocaleString()}</div>
              <div className="stat-label">Downloads</div>
            </div>

            <div className="stat">
              <div className="stat-num">Free</div>
              <div className="stat-label">Always</div>
            </div>
          </div>
        </section>

        {/* UNLOCK BANNER */}
        {access?.expiresAt && (
          <div className="unlock-banner show">
            <span>Ad-free downloads are active. The share prompt returns on{' '}
              <time dateTime={access.expiresAt}>{new Date(access.expiresAt).toLocaleString(undefined, {
                dateStyle: 'medium', timeStyle: 'short',
              })}</time>.
            </span>
          </div>
        )}

        {/* CONTROLS */}
        <div className="controls">
          <div className="search-wrap">
            <input
              className="search-input"
              placeholder="Search course..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <select value={levelFilter} onChange={e => setLevel(e.target.value)}>
            <option value="">All Levels</option>
            {['100', '200', '300', '400', '500'].map(l => (
              <option key={l} value={l}>{l} Level</option>
            ))}
          </select>

          <select value={semFilter} onChange={e => setSem(e.target.value)}>
            <option value="">All Semesters</option>
            <option value="1st">1st Semester</option>
            <option value="2nd">2nd Semester</option>
          </select>

          <select value={sortBy} onChange={e => setSort(e.target.value)}>
            <option value="">Default</option>
            <option value="newest">Newest</option>
            <option value="downloads">Most Downloaded</option>
            <option value="level">Level</option>
          </select>
        </div>

        {/* GRID */}
        <div className="grid-wrap">
          <p className="section-label">
            Showing {filtered.length} course{filtered.length !== 1 ? 's' : ''}
          </p>

          <div className="pdf-grid">
            {filtered.length === 0 ? (
              <div className="empty">
                🔍 No courses found
              </div>
            ) : (
              filtered.map((c, i) => (
                <PDFCard
                  key={c.id}
                  course={c}
                  isUnlocked={isUnlocked}
                  onDownload={handleDownload}
                  style={{ animationDelay: `${i * 0.05}s` }}
                />
              ))
            )}
          </div>
        </div>
      </main>

      {/* AD MODAL */}
      {pendingFileId && <AdGateModal initialStep={access?.step ?? 'copy'} onClose={() => setPendingFileId(null)} onClaim={handleClaim} />}

      {/* SHARE */}
      <ShareToast />
      {alertMessage && <HomepageAlert key={alertMessage} message={alertMessage} />}
      {/* TOAST */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: '1.5rem',
            right: '1.5rem',
            zIndex: 999,
            padding: '0.9rem 1.2rem',
            borderRadius: 10,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
          }}
        >
          {toast.msg}
        </div>
      )}

      <Footer />
    </>
  )
}


export const getServerSideProps: GetServerSideProps = async ({ req, res }) => {
  prepareRewardBrowser(req.cookies, res)
  try {
    const [{ data: courses }, { data: alert }] = await Promise.all([
      supabase.from('courses').select('*').order('created_at', { ascending: false }),
      supabase.from('homepage_alert').select('message').eq('id', 1).eq('enabled', true).maybeSingle(),
    ])

    const totalDownloads =
      (courses || []).reduce((sum, c) => sum + (c.download_count || 0), 0)

    return {
      props: {
        initialCourses: courses || [],
        alertMessage: alert?.message ?? null,
        totalDownloads,
      },
    }
  } catch {
    return {
      props: {
        initialCourses: [],
        alertMessage: null,
        totalDownloads: 0,
      },
    }
  }
}
