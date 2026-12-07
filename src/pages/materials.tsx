import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import type { GetServerSideProps } from 'next'

import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import PDFCard from '../components/PDFCard'
import AdGateModal from '../components/AdGateModal'
import MaterialPreviewModal from '../components/MaterialPreviewModal'
import { readLocalProfile } from '../components/OnboardingWizard'

import { supabaseAdmin, type Course } from '../lib/supabase'
import { brand } from '../lib/brand'
import { prepareRewardBrowser } from '../lib/download-access'
import { formatRemainingDuration, type UnifiedAccessState } from '../lib/campaigns'
import {
  describeProfile,
  validSelection,
  type AcademicCatalogue,
  type AcademicProfile,
} from '../lib/academics'
import { loadAcademicCatalogue, loadStudentProfile } from '../lib/academics-server'
import { describeAudienceGroups, matchesCourseMaterial, normalizeAudienceGroups } from '../lib/targeting'
import {
  clearLocalDownloadHistory,
  fetchServerBookmarks,
  getLocalBookmarks,
  getLocalDownloadHistory,
  recordLocalDownload,
  setLocalBookmarks,
  syncBookmark,
  toggleLocalBookmark,
  type DownloadHistoryEntry,
} from '../lib/student-materials'

type Tab = 'group' | 'all' | 'bookmarks' | 'history'

const PAGE_SIZE = 12

interface Props {
  initialCourses: Course[]
  catalogue: AcademicCatalogue
  initialProfile: AcademicProfile | null
}

export default function MaterialsPage({ initialCourses, catalogue, initialProfile }: Props) {
  const router = useRouter()
  const [courses] = useState<Course[]>(initialCourses)
  const [profile, setProfile] = useState<AcademicProfile | null>(initialProfile)

  const [tab, setTab] = useState<Tab>(initialProfile ? 'group' : 'all')
  const [search, setSearch] = useState('')
  const [semFilter, setSemFilter] = useState('')
  const [courseCodeFilter, setCourseCodeFilter] = useState('')
  const [collegeFilter, setCollegeFilter] = useState('')
  const [deptFilter, setDeptFilter] = useState('')
  const [levelFilter, setLevelFilter] = useState('')
  const [sortBy, setSortBy] = useState<'newest' | 'downloads' | 'level' | 'code'>('newest')
  const [page, setPage] = useState(1)

  const [bookmarks, setBookmarks] = useState<string[]>([])
  const [history, setHistory] = useState<DownloadHistoryEntry[]>([])
  const [previewCourse, setPreviewCourse] = useState<Course | null>(null)

  const [access, setAccess] = useState<UnifiedAccessState | null>(null)
  const statusVersion = useRef(0)
  const isUnlocked = Boolean(access?.unlocked)
  const [pendingFileId, setPendingFileId] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<NodeJS.Timeout | null>(null)

  // Sync tab from URL query (?tab=bookmarks|history|all|group)
  useEffect(() => {
    const qTab = router.query.tab
    if (qTab === 'bookmarks' || qTab === 'history' || qTab === 'all' || qTab === 'group') {
      setTab(qTab)
      setPage(1)
    }
  }, [router.query.tab])

  useEffect(() => {
    setBookmarks(getLocalBookmarks())
    setHistory(getLocalDownloadHistory())
    fetchServerBookmarks().then(serverSaved => {
      if (serverSaved && serverSaved.length > 0) {
        setBookmarks(setLocalBookmarks([...serverSaved, ...getLocalBookmarks()]))
      }
    })
    if (!initialProfile) {
      const local = readLocalProfile()
      if (local && validSelection(catalogue, local)) {
        setProfile(local)
      }
    }
  }, [initialProfile, catalogue])

  const refreshAccess = useCallback(async () => {
    const version = ++statusVersion.current
    const res = await fetch('/api/download/status', { method: 'POST' })
    if (!res.ok) throw new Error('Could not check download access')
    const current: UnifiedAccessState = await res.json()
    if (version === statusVersion.current) setAccess(current)
    return current
  }, [])

  useEffect(() => {
    const refresh = () => {
      void refreshAccess().catch(() => {})
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refreshAccess])

  function showToast(msg: string) {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3200)
  }

  const profileSummary = useMemo(() => describeProfile(catalogue, profile), [catalogue, profile])
  const activeUniversityId = profile?.university_id || 'lasustech'

  const colleges = useMemo(
    () => catalogue.colleges.filter(c => c.university_id === activeUniversityId),
    [catalogue.colleges, activeUniversityId]
  )
  const departments = useMemo(
    () => catalogue.departments.filter(d => !collegeFilter || d.college_id === collegeFilter),
    [catalogue.departments, collegeFilter]
  )
  const distinctCourseCodes = useMemo(
    () => Array.from(new Set(courses.map(c => c.course_code).filter(Boolean))).sort(),
    [courses]
  )

  const historyMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const h of history) m.set(h.id, h.downloadedAt)
    return m
  }, [history])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()

    let list = courses.filter(c => {
      if (tab === 'bookmarks' && !bookmarks.includes(c.id)) return false
      if (tab === 'history' && !historyMap.has(c.id)) return false
      if (tab === 'group' && profile) {
        if (!matchesCourseMaterial(c, profile)) return false
      } else if (tab === 'all') {
        const ok = matchesCourseMaterial(c, profile, {
          browseAll: true,
          browseFilter: {
            university_id: activeUniversityId,
            college_id: collegeFilter || undefined,
            department_id: deptFilter || undefined,
            level: levelFilter || undefined,
          },
        })
        if (!ok) return false
      }

      if (semFilter && c.semester !== semFilter) return false
      if (courseCodeFilter && c.course_code !== courseCodeFilter) return false
      if (q) {
        const hay = `${c.title} ${c.course_code} ${c.description || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    list = [...list]
    if (tab === 'history') {
      list.sort(
        (a, b) =>
          Date.parse(historyMap.get(b.id) || '0') - Date.parse(historyMap.get(a.id) || '0')
      )
    } else if (sortBy === 'downloads') {
      list.sort((a, b) => (b.download_count || 0) - (a.download_count || 0))
    } else if (sortBy === 'level') {
      list.sort((a, b) => Number(a.level || 0) - Number(b.level || 0))
    } else if (sortBy === 'code') {
      list.sort((a, b) => a.course_code.localeCompare(b.course_code))
    } else {
      list.sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
      )
    }

    return list
  }, [
    courses,
    tab,
    bookmarks,
    historyMap,
    profile,
    activeUniversityId,
    collegeFilter,
    deptFilter,
    levelFilter,
    semFilter,
    courseCodeFilter,
    search,
    sortBy,
  ])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  )

  function switchTab(next: Tab) {
    setTab(next)
    setPage(1)
    void router.replace({ pathname: '/materials', query: { tab: next } }, undefined, { shallow: true })
  }

  function handleToggleBookmark(courseId: string) {
    const { ids, saved } = toggleLocalBookmark(courseId)
    setBookmarks(ids)
    void syncBookmark(courseId, saved)
    showToast(saved ? 'Saved to bookmarks.' : 'Removed from bookmarks.')
  }

  async function handleDownload(id: string) {
    try {
      const targetCourse = courses.find(c => c.id === id)
      if (targetCourse?.protected === false) {
        await executeDownload(id)
        return
      }
      const current = access?.unlocked ? access : await refreshAccess()
      if (current.unlocked) await executeDownload(id)
      else setPendingFileId(id)
    } catch {
      showToast('Could not check download access. Please try again.')
    }
  }

  async function executeDownload(fileId: string) {
    try {
      const res = await fetch(`/api/download/request?fileId=${encodeURIComponent(fileId)}`, { method: 'POST' })
      const data = await res.json()
      if (res.status === 403) {
        ++statusVersion.current
        setAccess(null)
        void refreshAccess().catch(() => {})
        setPendingFileId(fileId)
        return
      }
      if (!res.ok) throw new Error(data.error || 'Download failed')

      const courseObj = courses.find(c => c.id === fileId)
      if (courseObj) setHistory(recordLocalDownload(courseObj))

      const link = document.createElement('a')
      link.href = data.url
      link.download = data.filename
      document.body.appendChild(link)
      link.click()
      link.remove()

      showToast(`Download started for ${data.filename}`)
      void refreshAccess().catch(() => {})
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Download failed. Please try again.')
    }
  }

  function handleClaim(current: UnifiedAccessState) {
    ++statusVersion.current
    setAccess(current)
    setPendingFileId(null)
    if (pendingFileId) void executeDownload(pendingFileId)
  }

  function clearFilters() {
    setSearch('')
    setSemFilter('')
    setCourseCodeFilter('')
    setCollegeFilter('')
    setDeptFilter('')
    setLevelFilter('')
    setPage(1)
  }

  const hasActiveFilters = Boolean(search || semFilter || courseCodeFilter || collegeFilter || deptFilter || levelFilter)

  return (
    <>
      <Head>
        <title>{`Course Materials · ${brand.name}`}</title>
        <meta name="description" content={`Search, preview, bookmark, and download course materials on ${brand.name}.`} />
      </Head>

      <Navbar />

      <main className="dash-main">
        <div className="dash-container">
          <div className="materials-header">
            <div>
              <h1 className="dash-heading">Course Materials</h1>
              <p className="dash-sub">
                {profile
                  ? `${profileSummary.department} · ${profileSummary.level} Level`
                  : 'Search, preview, bookmark, and download campus PDFs.'}
              </p>
            </div>
            <Link href="/preferences" className="dash-context-action">
              {profile ? 'Academic Settings' : 'Set up my group'}
            </Link>
          </div>

          {access?.adsEnabled && access?.expiresAt && (
            <div className="unlock-banner show" style={{ margin: '0 0 1rem' }}>
              <span>
                Ad-free downloads active ({formatRemainingDuration(access.expiresAt)}) until{' '}
                <time dateTime={access.expiresAt}>
                  {new Date(access.expiresAt).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
                .
              </span>
            </div>
          )}

          {/* View Tabs */}
          <div className="materials-tabs" role="tablist" aria-label="Material views">
            {profile && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'group'}
                className={`dash-scope-chip${tab === 'group' ? ' active' : ''}`}
                onClick={() => switchTab('group')}
              >
                My Group
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              className={`dash-scope-chip${tab === 'all' ? ' active' : ''}`}
              onClick={() => switchTab('all')}
            >
              All Campus ({courses.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'bookmarks'}
              className={`dash-scope-chip${tab === 'bookmarks' ? ' active' : ''}`}
              onClick={() => switchTab('bookmarks')}
            >
              Bookmarked ({bookmarks.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'history'}
              className={`dash-scope-chip${tab === 'history' ? ' active' : ''}`}
              onClick={() => switchTab('history')}
            >
              History ({history.length})
            </button>
          </div>

          {/* Search & Filters */}
          <section className="materials-filter-panel" aria-label="Filter materials">
            <input
              type="search"
              className="materials-search-input"
              placeholder="Search by course code, title, or topic…"
              value={search}
              onChange={e => {
                setSearch(e.target.value)
                setPage(1)
              }}
              aria-label="Search course materials"
            />

            <div className="materials-filter-grid">
              <select
                value={semFilter}
                aria-label="Filter by semester"
                onChange={e => {
                  setSemFilter(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">All Semesters</option>
                <option value="1st">1st Semester</option>
                <option value="2nd">2nd Semester</option>
              </select>

              <select
                value={courseCodeFilter}
                aria-label="Filter by course code"
                onChange={e => {
                  setCourseCodeFilter(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">All Courses</option>
                {distinctCourseCodes.map(code => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>

              {tab === 'all' && (
                <>
                  <select
                    value={collegeFilter}
                    aria-label="Filter by college"
                    onChange={e => {
                      setCollegeFilter(e.target.value)
                      setDeptFilter('')
                      setPage(1)
                    }}
                  >
                    <option value="">All Colleges</option>
                    {colleges.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} — ${c.name}` : c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={deptFilter}
                    aria-label="Filter by department"
                    onChange={e => {
                      setDeptFilter(e.target.value)
                      setPage(1)
                    }}
                  >
                    <option value="">All Departments</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={levelFilter}
                    aria-label="Filter by level"
                    onChange={e => {
                      setLevelFilter(e.target.value)
                      setPage(1)
                    }}
                  >
                    <option value="">All Levels</option>
                    {['100', '200', '300', '400', '500'].map(lv => (
                      <option key={lv} value={lv}>
                        {lv} Level
                      </option>
                    ))}
                  </select>
                </>
              )}

              {tab !== 'history' && (
                <select
                  value={sortBy}
                  aria-label="Sort materials"
                  onChange={e => setSortBy(e.target.value as typeof sortBy)}
                >
                  <option value="newest">Recently Uploaded</option>
                  <option value="downloads">Most Downloaded</option>
                  <option value="level">Academic Level</option>
                  <option value="code">Course Code (A–Z)</option>
                </select>
              )}
            </div>

            {hasActiveFilters && (
              <button type="button" className="onboarding-link-btn" onClick={clearFilters}>
                Clear all filters
              </button>
            )}
          </section>

          {/* Results Summary Bar */}
          <div className="materials-meta-bar">
            <p className="section-label" style={{ margin: 0 }}>
              Showing {paginated.length} of {filtered.length} material{filtered.length !== 1 ? 's' : ''}
            </p>
            {tab === 'history' && history.length > 0 && (
              <button
                type="button"
                className="onboarding-link-btn"
                onClick={() => {
                  if (confirm('Clear your local download history list? Downloaded files on your device will not be deleted.')) {
                    clearLocalDownloadHistory()
                    setHistory([])
                  }
                }}
              >
                Clear history
              </button>
            )}
          </div>

          {/* Materials Grid or Empty State */}
          {paginated.length === 0 ? (
            <div className="dash-empty-box">
              <p>
                {tab === 'bookmarks'
                  ? 'No bookmarked materials yet. Tap the bookmark icon on any course card to save it here.'
                  : tab === 'history'
                  ? 'No downloaded materials recorded on this browser yet.'
                  : tab === 'group' && profile
                  ? `No ${profileSummary.level} Level materials uploaded for ${profileSummary.department} yet.`
                  : 'No course materials match your current search or filters.'}
              </p>
              <div className="campus-actions" style={{ justifyContent: 'center', marginTop: '.75rem' }}>
                {tab !== 'all' && (
                  <button type="button" className="onboarding-btn-secondary" onClick={() => switchTab('all')}>
                    Browse all campus materials
                  </button>
                )}
                {hasActiveFilters && (
                  <button type="button" className="onboarding-btn-secondary" onClick={clearFilters}>
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="pdf-grid">
              {paginated.map(course => {
                const groups = normalizeAudienceGroups(course.audiences, course.audience)
                const targeted = groups.some(g => g.college_id || g.department_id || g.programme_id)
                return (
                  <PDFCard
                    key={course.id}
                    course={course}
                    isUnlocked={isUnlocked || course.protected === false}
                    isBookmarked={bookmarks.includes(course.id)}
                    audienceBadge={targeted ? describeAudienceGroups(groups, catalogue) : null}
                    downloadedAt={tab === 'history' ? historyMap.get(course.id) || null : null}
                    onDownload={handleDownload}
                    onPreview={setPreviewCourse}
                    onToggleBookmark={handleToggleBookmark}
                  />
                )
              })}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <nav className="materials-pagination" aria-label="Materials pagination">
              <button
                type="button"
                className="onboarding-btn-secondary"
                disabled={safePage <= 1}
                onClick={() => {
                  setPage(p => Math.max(1, p - 1))
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              >
                ← Previous
              </button>
              <span className="campus-muted">
                Page <strong>{safePage}</strong> of <strong>{totalPages}</strong>
              </span>
              <button
                type="button"
                className="onboarding-btn-secondary"
                disabled={safePage >= totalPages}
                onClick={() => {
                  setPage(p => Math.min(totalPages, p + 1))
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              >
                Next →
              </button>
            </nav>
          )}
        </div>
      </main>

      {previewCourse && (
        <MaterialPreviewModal
          course={previewCourse}
          isUnlocked={isUnlocked || previewCourse.protected === false}
          isBookmarked={bookmarks.includes(previewCourse.id)}
          onClose={() => setPreviewCourse(null)}
          onDownload={c => {
            setPreviewCourse(null)
            void handleDownload(c.id)
          }}
          onToggleBookmark={handleToggleBookmark}
        />
      )}

      {pendingFileId && (
        <AdGateModal
          access={access}
          onClose={() => setPendingFileId(null)}
          onClaim={handleClaim}
        />
      )}

      {toast && (
        <div className="campus-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      <Footer />
    </>
  )
}

export const getServerSideProps: GetServerSideProps = async ({ req, res }) => {
  prepareRewardBrowser(req.cookies, res)
  try {
    const sb = supabaseAdmin()
    const [{ catalogue }, { data: courses }] = await Promise.all([
      loadAcademicCatalogue(),
      sb.from('courses').select('*').order('created_at', { ascending: false }).limit(250),
    ])
    const { profile } = await loadStudentProfile(req, res, catalogue)

    const visibleCourses = (courses || []).filter(
      (c: Course & { archived?: boolean; visible?: boolean }) => c.archived !== true && c.visible !== false
    )

    return {
      props: {
        initialCourses: visibleCourses,
        catalogue,
        initialProfile: profile,
      },
    }
  } catch {
    const { catalogue } = await loadAcademicCatalogue().catch(() => ({
      catalogue: { universities: [], colleges: [], departments: [], programmes: [], levels: [], semesters: [], courses: [] },
    }))
    return {
      props: {
        initialCourses: [],
        catalogue,
        initialProfile: null,
      },
    }
  }
}
