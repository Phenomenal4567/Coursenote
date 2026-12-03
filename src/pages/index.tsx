import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { GetServerSideProps } from 'next'

import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import PDFCard from '../components/PDFCard'
import AdGateModal from '../components/AdGateModal'
import ShareToast from '../components/ShareToast'
import HomepageAlert from '../components/HomepageAlert'
import OnboardingWizard, { persistLocalProfile, readLocalProfile } from '../components/OnboardingWizard'

import { supabaseAdmin, Course } from '../lib/supabase'
import { brand } from '../lib/brand'
import { prepareRewardBrowser, type DownloadAccess } from '../lib/download-access'
import {
  describeProfile,
  validSelection,
  type AcademicCatalogue,
  type AcademicProfile,
} from '../lib/academics'
import { loadAcademicCatalogue, loadStudentProfile } from '../lib/academics-server'
import { describeAudienceGroups, matchesCourseMaterial, normalizeAudienceGroups } from '../lib/targeting'
import { campusFetch } from '../lib/campus-client'

interface Props {
  alertMessage: string | null
  initialCourses: Course[]
  totalDownloads: number
  catalogue: AcademicCatalogue
  initialProfile: AcademicProfile | null
}

export default function Home({
  initialCourses,
  totalDownloads,
  alertMessage,
  catalogue,
  initialProfile,
}: Props) {
  const [courses] = useState<Course[]>(initialCourses)
  const [profile, setProfile] = useState<AcademicProfile | null>(initialProfile)
  const [skippedOnboarding, setSkippedOnboarding] = useState(false)

  // Personalized vs. Browse Other Academic Groups mode
  const [browseAll, setBrowseAll] = useState(!initialProfile)
  const [browseCollege, setBrowseCollege] = useState('')
  const [browseDept, setBrowseDept] = useState('')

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

  // Sync or auto-restore preferences from localStorage if server cookie was cleared/rotated
  useEffect(() => {
    if (initialProfile) {
      persistLocalProfile(initialProfile)
      return
    }
    let active = true
    const stored = readLocalProfile()
    if (stored && validSelection(catalogue, stored)) {
      campusFetch<{ profile: AcademicProfile }>('/api/academics', stored, 'PUT')
        .then(res => {
          if (!active) return
          setProfile(res.profile)
          setBrowseAll(false)
        })
        .catch(() => {
          if (!active) return
          setProfile(stored)
          setBrowseAll(false)
        })
    }
    return () => {
      active = false
    }
  }, [initialProfile, catalogue])

  const refreshAccess = useCallback(async () => {
    const version = ++statusVersion.current
    const res = await fetch('/api/download/status', { method: 'POST' })
    if (!res.ok) throw new Error('Could not check download access')
    const current: DownloadAccess = await res.json()
    if (version === statusVersion.current) setAccess(current)
    return current
  }, [])

  useEffect(() => {
    const refresh = () => {
      void refreshAccess().catch(() => {})
    }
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

  const profileSummary = useMemo(() => describeProfile(catalogue, profile), [catalogue, profile])

  // Count how many materials match the student's exact academic group (for tab badges)
  const myGroupTotal = useMemo(() => {
    if (!profile) return 0
    return courses.filter(c => matchesCourseMaterial(c, profile)).length
  }, [courses, profile])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const effectiveBrowseAll = browseAll || !profile

    const list = courses.filter(c => {
      const targetedMatch = matchesCourseMaterial(c, profile, {
        browseAll: effectiveBrowseAll,
        browseFilter: effectiveBrowseAll
          ? {
              university_id: profile?.university_id || 'lasustech',
              college_id: browseCollege || undefined,
              department_id: browseDept || undefined,
              level: levelFilter || undefined,
            }
          : {
              level: levelFilter || profile?.level,
            },
      })
      if (!targetedMatch) return false

      const matchQ =
        !q ||
        c.title?.toLowerCase().includes(q) ||
        c.course_code?.toLowerCase().includes(q)

      const matchS = !semFilter || c.semester === semFilter
      return matchQ && matchS
    })

    switch (sortBy) {
      case 'downloads':
        list.sort((a, b) => (b.download_count ?? 0) - (a.download_count ?? 0))
        break
      case 'newest':
        list.sort(
          (a, b) =>
            new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
        )
        break
      case 'level':
        list.sort((a, b) => Number(a.level || 0) - Number(b.level || 0))
        break
    }

    return list
  }, [courses, profile, browseAll, browseCollege, browseDept, search, levelFilter, semFilter, sortBy])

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

  function handleOnboardingComplete(savedProfile: AcademicProfile) {
    setProfile(savedProfile)
    setSkippedOnboarding(false)
    setBrowseAll(false)
    setLevel('')
    showToast('Academic preferences saved! Welcome to MELNEST Campus.')
  }

  const showOnboarding = !profile && !skippedOnboarding
  const activeUniversityId = profile?.university_id || 'lasustech'
  const browseColleges = useMemo(
    () => catalogue.colleges.filter(c => c.university_id === activeUniversityId),
    [catalogue.colleges, activeUniversityId]
  )
  const browseDepartments = useMemo(
    () => catalogue.departments.filter(d => !browseCollege || d.college_id === browseCollege),
    [catalogue.departments, browseCollege]
  )

  return (
    <>
      <Head>
        <title>{`${brand.name} — ${brand.tagline}`}</title>
        <meta name="description" content={brand.description} />
      </Head>

      <Navbar />

      <main>
        {showOnboarding ? (
          <OnboardingWizard
            catalogue={catalogue}
            onComplete={handleOnboardingComplete}
            onSkip={() => {
              setSkippedOnboarding(true)
              setBrowseAll(true)
            }}
          />
        ) : (
          <>
            {/* HERO / PERSONALIZED PROFILE HEADER */}
            <section className="hero">
              <div className="hero-glow" />
              <div className="hero-tag">
                <span>
                  {profile
                    ? `${profileSummary.universityShort || 'LASUSTECH'} · ${profileSummary.collegeCode || profileSummary.college} · ${profileSummary.level}L`
                    : brand.name}
                </span>
              </div>

              <h1>
                Everything campus.<br />
                <span className="highlight">One place.</span>
              </h1>

              {profile ? (
                <div className="student-profile-bar" aria-label="Active academic preferences">
                  <div className="student-profile-details">
                    <strong>{profileSummary.department}</strong>
                    {profileSummary.programme && profileSummary.programme !== profileSummary.department && (
                      <span> · {profileSummary.programme}</span>
                    )}
                    <span> · {profileSummary.level} Level</span>
                  </div>
                  <Link href="/preferences" className="student-profile-edit">
                    Change preferences
                  </Link>
                </div>
              ) : (
                <div className="student-profile-bar">
                  <span>Browsing all campus materials without a saved group.</span>
                  <button
                    type="button"
                    className="student-profile-edit"
                    onClick={() => setSkippedOnboarding(false)}
                  >
                    Set up my department →
                  </button>
                </div>
              )}

              <div className="hero-stats">
                <div className="stat">
                  <div className="stat-num">{courses.length}</div>
                  <div className="stat-label">Course Materials</div>
                </div>

                <div className="stat">
                  <div className="stat-num">{totalDownloads.toLocaleString()}</div>
                  <div className="stat-label">Downloads</div>
                </div>

                <div className="stat">
                  <div className="stat-num">Free</div>
                  <div className="stat-label">No Account</div>
                </div>
              </div>
            </section>

            {/* UNLOCK BANNER */}
            {access?.expiresAt && (
              <div className="unlock-banner show">
                <span>
                  Ad-free downloads are active. The share prompt returns on{' '}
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

            {/* PERSONALIZED VS BROWSE OTHER GROUPS SWITCHER */}
            {profile && (
              <div className="scope-switcher-wrap">
                <div className="scope-switcher" role="tablist" aria-label="Material view scope">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!browseAll}
                    className={`scope-tab${!browseAll ? ' active' : ''}`}
                    onClick={() => {
                      setBrowseAll(false)
                      setLevel('')
                    }}
                  >
                    My Academic Group ({myGroupTotal})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={browseAll}
                    className={`scope-tab${browseAll ? ' active' : ''}`}
                    onClick={() => setBrowseAll(true)}
                  >
                    Browse Other Departments &amp; Levels ({courses.length})
                  </button>
                </div>
                {browseAll && (
                  <p className="scope-browse-hint">
                    Temporary browse mode — your saved <strong>{profileSummary.department} ({profileSummary.level}L)</strong> profile stays unchanged.
                  </p>
                )}
              </div>
            )}

            {/* CONTROLS */}
            <div className="controls">
              <div className="search-wrap">
                <input
                  className="search-input"
                  placeholder="Search course code or title…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>

              {(browseAll || !profile) && (
                <>
                  <select
                    value={browseCollege}
                    aria-label="Filter by college"
                    onChange={e => {
                      setBrowseCollege(e.target.value)
                      setBrowseDept('')
                    }}
                  >
                    <option value="">All Colleges</option>
                    {browseColleges.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} — ${c.name}` : c.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={browseDept}
                    aria-label="Filter by department"
                    onChange={e => setBrowseDept(e.target.value)}
                  >
                    <option value="">All Departments</option>
                    {browseDepartments.map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={levelFilter}
                    aria-label="Filter by academic level"
                    onChange={e => setLevel(e.target.value)}
                  >
                    <option value="">All Levels</option>
                    {['100', '200', '300', '400', '500'].map(l => (
                      <option key={l} value={l}>
                        {l} Level
                      </option>
                    ))}
                  </select>
                </>
              )}

              <select
                value={semFilter}
                aria-label="Filter by semester"
                onChange={e => setSem(e.target.value)}
              >
                <option value="">All Semesters</option>
                <option value="1st">1st Semester</option>
                <option value="2nd">2nd Semester</option>
              </select>

              <select value={sortBy} aria-label="Sort materials" onChange={e => setSort(e.target.value)}>
                <option value="">Default Sort</option>
                <option value="newest">Newest</option>
                <option value="downloads">Most Downloaded</option>
                <option value="level">Level</option>
              </select>
            </div>

            {/* GRID */}
            <div className="grid-wrap">
              <p className="section-label">
                Showing {filtered.length} material{filtered.length !== 1 ? 's' : ''}
                {profile && !browseAll ? ` for ${profileSummary.department} · ${profileSummary.level}L` : ''}
              </p>

              <div className="pdf-grid">
                {filtered.length === 0 ? (
                  <div className="empty">
                    <p style={{ marginBottom: '.75rem' }}>
                      {profile && !browseAll
                        ? `No ${profileSummary.level} Level materials uploaded for ${profileSummary.department} yet.`
                        : '🔍 No matching course materials found.'}
                    </p>
                    {profile && !browseAll && courses.length > 0 && (
                      <button
                        type="button"
                        className="onboarding-btn-secondary"
                        onClick={() => setBrowseAll(true)}
                      >
                        Browse all {courses.length} campus materials →
                      </button>
                    )}
                  </div>
                ) : (
                  filtered.map((c, i) => {
                    const groups = normalizeAudienceGroups(c.audiences, c.audience)
                    const hasSpecificTarget = groups.some(
                      g => g.college_id || g.department_id || g.programme_id
                    )
                    const badge = hasSpecificTarget
                      ? describeAudienceGroups(groups, catalogue)
                      : null

                    return (
                      <PDFCard
                        key={c.id}
                        course={c}
                        isUnlocked={isUnlocked}
                        onDownload={handleDownload}
                        audienceBadge={badge}
                        style={{ animationDelay: `${i * 0.05}s` }}
                      />
                    )
                  })
                )}
              </div>
            </div>
          </>
        )}
      </main>

      {/* AD MODAL */}
      {pendingFileId && (
        <AdGateModal
          initialStep={access?.step ?? 'copy'}
          onClose={() => setPendingFileId(null)}
          onClaim={handleClaim}
        />
      )}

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
    const sb = supabaseAdmin()
    const [{ catalogue }, { data: courses }, { data: alert }] = await Promise.all([
      loadAcademicCatalogue(),
      sb.from('courses').select('*').order('created_at', { ascending: false }),
      sb.from('homepage_alert').select('message').eq('id', 1).eq('enabled', true).maybeSingle(),
    ])
    const { profile } = await loadStudentProfile(req, res, catalogue)

    const totalDownloads = (courses || []).reduce((sum, c) => sum + (c.download_count || 0), 0)

    return {
      props: {
        initialCourses: courses || [],
        alertMessage: alert?.message ?? null,
        totalDownloads,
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
        alertMessage: null,
        totalDownloads: 0,
        catalogue,
        initialProfile: null,
      },
    }
  }
}
