import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import Head from 'next/head'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { GetServerSideProps } from 'next'

import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import PDFCard from '../components/PDFCard'
import AdGateModal from '../components/AdGateModal'
import ShareToast from '../components/ShareToast'
import MaterialPreviewModal from '../components/MaterialPreviewModal'
import OnboardingWizard, { persistLocalProfile, readLocalProfile } from '../components/OnboardingWizard'
import AcademicSummaryHeader from '../components/dashboard/AcademicSummaryHeader'
import AnnouncementsSection from '../components/dashboard/AnnouncementsSection'
import PushOptInBanner from '../components/PushOptInBanner'

import { supabaseAdmin, type AgendaItem, type Course } from '../lib/supabase'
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
import { agendaForDevice } from '../lib/agenda-publication'
import { describeAudienceGroups, matchesAudiences, matchesCourseMaterial, normalizeAudienceGroups } from '../lib/targeting'
import { campusFetch } from '../lib/campus-client'
import {
  fetchServerBookmarks,
  getLocalBookmarks,
  recordLocalDownload,
  setLocalBookmarks,
  syncBookmark,
  toggleLocalBookmark,
} from '../lib/student-materials'

interface Props {
  alertMessage: string | null
  initialCourses: Course[]
  initialAgenda: AgendaItem[]
  catalogue: AcademicCatalogue
  initialProfile: AcademicProfile | null
}

export default function Home({
  initialCourses,
  initialAgenda,
  alertMessage,
  catalogue,
  initialProfile,
}: Props) {
  const router = useRouter()
  const [courses] = useState<Course[]>(initialCourses)
  const [profile, setProfile] = useState<AcademicProfile | null>(initialProfile)
  const [skippedOnboarding, setSkippedOnboarding] = useState(false)
  const [materialScope, setMaterialScope] = useState<'group' | 'all'>(initialProfile ? 'group' : 'all')

  const [bookmarks, setBookmarks] = useState<string[]>([])
  const [previewCourse, setPreviewCourse] = useState<Course | null>(null)
  const [access, setAccess] = useState<UnifiedAccessState | null>(null)
  const statusVersion = useRef(0)
  const isUnlocked = Boolean(access?.unlocked)
  const [pendingFileId, setPendingFileId] = useState<string | null>(null)

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null)
  const toastTimer = useRef<NodeJS.Timeout | null>(null)

  // Hydrate bookmarks + auto-restore local academic preferences if cookie rotated
  useEffect(() => {
    setBookmarks(getLocalBookmarks())
    fetchServerBookmarks().then(serverSaved => {
      if (serverSaved && serverSaved.length > 0) {
        const merged = setLocalBookmarks([...serverSaved, ...getLocalBookmarks()])
        setBookmarks(merged)
      }
    })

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
          setMaterialScope('group')
          void router.replace(router.asPath)
        })
        .catch(() => {
          if (!active) return
          setProfile(stored)
          setMaterialScope('group')
        })
    }
    return () => {
      active = false
    }
  }, [initialProfile, catalogue, router])

  const [unreadHelp, setUnreadHelp] = useState(0)
  const [activePolls, setActivePolls] = useState<Array<{ id: string; question: string; closes: string | null }>>([])

  useEffect(() => {
    let mounted = true
    fetch('/api/campus/help?summary=1')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (mounted && d?.unreadCount) setUnreadHelp(Number(d.unreadCount))
      })
      .catch(() => {})
    fetch('/api/campus/voice')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!mounted || !d?.flags?.polls || !Array.isArray(d.polls)) return
        const open = d.polls.filter(
          (p: any) => !p.closed && !p.archived && (!p.closes || Date.parse(p.closes) > Date.now())
        )
        setActivePolls(open.slice(0, 2))
      })
      .catch(() => {})
    return () => {
      mounted = false
    }
  }, [])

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
    toastTimer.current = setTimeout(() => setToast(null), 3500)
  }

  const profileSummary = useMemo(() => describeProfile(catalogue, profile), [catalogue, profile])

  const scopedAgenda = useMemo(
    () =>
      initialAgenda.filter(item =>
        matchesAudiences(normalizeAudienceGroups(item.audiences), profile)
      ),
    [initialAgenda, profile]
  )

  const myGroupMaterials = useMemo(() => {
    if (!profile) return []
    return courses.filter(c => matchesCourseMaterial(c, profile))
  }, [courses, profile])

  const recentMaterials = useMemo(() => {
    const base = profile && materialScope === 'group' ? myGroupMaterials : courses
    return base.slice(0, 6)
  }, [courses, myGroupMaterials, profile, materialScope])

  function handleToggleBookmark(courseId: string) {
    const { ids, saved } = toggleLocalBookmark(courseId)
    setBookmarks(ids)
    void syncBookmark(courseId, saved)
    showToast(saved ? 'Saved to bookmarks.' : 'Removed from bookmarks.')
  }

  async function handleDownload(id: string) {
    try {
      const course = courses.find(c => c.id === id)
      if (course?.protected === false) {
        await executeDownload(id)
        return
      }
      const current = access?.unlocked ? access : await refreshAccess()
      if (current.unlocked) await executeDownload(id)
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

      const courseObj = courses.find(c => c.id === fileId)
      if (courseObj) recordLocalDownload(courseObj)

      const link = document.createElement('a')
      link.href = data.url
      link.download = data.filename
      document.body.appendChild(link)
      link.click()
      link.remove()

      showToast(`Download started for ${data.filename}`)
      void refreshAccess().catch(() => {})
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Download failed. Please try again.', 'error')
    }
  }

  function handleClaim(current: UnifiedAccessState) {
    ++statusVersion.current
    setAccess(current)
    setPendingFileId(null)
    if (pendingFileId) void executeDownload(pendingFileId)
  }

  function handleOnboardingComplete(savedProfile: AcademicProfile) {
    setProfile(savedProfile)
    setSkippedOnboarding(false)
    setMaterialScope('group')
    showToast('Academic preferences saved! Welcome to MELNEST Campus.')
    void router.replace(router.asPath)
  }

  const showOnboarding = !profile && !skippedOnboarding

  return (
    <>
      <Head>
        <title>{`${brand.name} — ${brand.tagline}`}</title>
        <meta name="description" content={brand.description} />
      </Head>

      <Navbar />

      <main className={showOnboarding ? '' : 'dash-main'}>
        {showOnboarding ? (
          <OnboardingWizard
            catalogue={catalogue}
            onComplete={handleOnboardingComplete}
            onSkip={() => {
              setSkippedOnboarding(true)
              setMaterialScope('all')
            }}
          />
        ) : (
          <div className="dash-container">
            <AcademicSummaryHeader
              hasProfile={Boolean(profile)}
              universityShort={profileSummary.universityShort}
              college={profileSummary.college}
              collegeCode={profileSummary.collegeCode}
              department={profileSummary.department}
              programme={profileSummary.programme}
              level={profileSummary.level}
              onOpenOnboarding={() => setSkippedOnboarding(false)}
            />

            {/* Quick Access Strip */}
            <nav className="dash-quick-grid" aria-label="Quick access">
              <Link href="/materials" className="dash-quick-item">
                <strong>Materials</strong>
                <span>{courses.length} files</span>
              </Link>
              <Link href="/agenda" className="dash-quick-item">
                <strong>Agenda</strong>
                <span>{scopedAgenda.length} updates</span>
              </Link>
              <Link href="/voice" className="dash-quick-item">
                <strong>Student Voice</strong>
                <span>Discussions &amp; Polls</span>
              </Link>
              <Link href="/help" className="dash-quick-item">
                <strong>Help &amp; Requests</strong>
                <span>{unreadHelp > 0 ? `${unreadHelp} new reply` : 'Ask admin'}</span>
              </Link>
            </nav>

            {/* Non-intrusive Push Notification Opt-In Banner (shown when VAPID is configured & not yet subscribed) */}
            <PushOptInBanner />

            {/* Unread Administrator Response Alert */}
            {unreadHelp > 0 && (
              <div className="unlock-banner show" style={{ margin: '0 0 1rem' }}>
                <span>
                  You have <strong>{unreadHelp}</strong> unread administrator response
                  {unreadHelp === 1 ? '' : 's'} in Help &amp; Requests.{' '}
                  <Link href="/help" style={{ fontWeight: 700, textDecoration: 'underline' }}>
                    Open conversation →
                  </Link>
                </span>
              </div>
            )}

            {/* Active Campus Polls Widget */}
            {activePolls.length > 0 && (
              <section className="dash-section" aria-labelledby="dash-active-polls">
                <div className="dash-section-head">
                  <h2 id="dash-active-polls">Active Campus Polls</h2>
                  <Link href="/voice?tab=polls" className="dash-see-all">
                    Vote in Student Voice →
                  </Link>
                </div>
                <div style={{ display: 'grid', gap: '.6rem' }}>
                  {activePolls.map(poll => (
                    <Link key={poll.id} href="/voice?tab=polls" className="ads-campaign-item" style={{ textDecoration: 'none', color: 'inherit' }}>
                      <strong>📊 {poll.question}</strong>
                      <span className="campus-muted" style={{ fontSize: '.8rem' }}>
                        Tap to cast your anonymous vote →
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {/* Ad-Free Unlock Banner (shown only when ads are enabled and a grant is active) */}
            {access?.adsEnabled && access?.expiresAt && (
              <div className="unlock-banner show" style={{ margin: '0 0 1.25rem' }}>
                <span>
                  Unrestricted downloads active · <strong>{formatRemainingDuration(access.expiresAt)}</strong>{' '}
                  (expires{' '}
                  <time dateTime={access.expiresAt}>
                    {new Date(access.expiresAt).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                  ).
                </span>
              </div>
            )}

            {/* Pinned Notice & Upcoming Agendas / Announcements */}
            <AnnouncementsSection pinnedAlert={alertMessage} agendaItems={scopedAgenda} catalogue={catalogue} />

            {/* Recently Uploaded Course Materials */}
            <section className="dash-section" aria-labelledby="dash-recent-materials">
              <div className="dash-section-head">
                <h2 id="dash-recent-materials">Recently Uploaded Materials</h2>
                <Link href="/materials" className="dash-see-all">
                  All materials →
                </Link>
              </div>

              {profile && (
                <div className="dash-scope-row" role="tablist" aria-label="Dashboard material scope">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={materialScope === 'group'}
                    className={`dash-scope-chip${materialScope === 'group' ? ' active' : ''}`}
                    onClick={() => setMaterialScope('group')}
                  >
                    My Group ({myGroupMaterials.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={materialScope === 'all'}
                    className={`dash-scope-chip${materialScope === 'all' ? ' active' : ''}`}
                    onClick={() => setMaterialScope('all')}
                  >
                    All {profileSummary.universityShort || 'Campus'} ({courses.length})
                  </button>
                </div>
              )}

              {recentMaterials.length === 0 ? (
                <div className="dash-empty-box">
                  <p>
                    No {profileSummary.level} Level materials uploaded for {profileSummary.department} yet.
                  </p>
                  <div className="campus-actions" style={{ justifyContent: 'center', marginTop: '.6rem' }}>
                    <button
                      type="button"
                      className="onboarding-btn-secondary"
                      onClick={() => setMaterialScope('all')}
                    >
                      Show all {courses.length} campus materials
                    </button>
                    <Link href="/materials?tab=all" className="dash-see-all">
                      Browse other departments →
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="pdf-grid">
                  {recentMaterials.map(course => {
                    const groups = normalizeAudienceGroups(course.audiences, course.audience)
                    const targeted = groups.some(g => g.college_id || g.department_id || g.programme_id)
                    return (
                      <PDFCard
                        key={course.id}
                        course={course}
                        isUnlocked={isUnlocked}
                        isBookmarked={bookmarks.includes(course.id)}
                        audienceBadge={targeted ? describeAudienceGroups(groups, catalogue) : null}
                        onDownload={handleDownload}
                        onPreview={setPreviewCourse}
                        onToggleBookmark={handleToggleBookmark}
                      />
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {previewCourse && (
        <MaterialPreviewModal
          course={previewCourse}
          isUnlocked={isUnlocked}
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

      <ShareToast />

      {toast && (
        <div className="campus-toast" role="status" aria-live="polite">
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
      sb.from('courses').select('*').order('created_at', { ascending: false }).limit(120),
      sb.from('homepage_alert').select('message').eq('id', 1).eq('enabled', true).maybeSingle(),
    ])
    const { device, profile } = await loadStudentProfile(req, res, catalogue)
    const agendaRes = await agendaForDevice(device, 1, 6, '').catch(() => ({ updates: [] as AgendaItem[] }))

    const visibleCourses = (courses || []).filter(
      (c: Course & { archived?: boolean; visible?: boolean }) => c.archived !== true && c.visible !== false
    )

    return {
      props: {
        initialCourses: visibleCourses,
        initialAgenda: agendaRes.updates || [],
        alertMessage: alert?.message ?? null,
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
        initialAgenda: [],
        alertMessage: null,
        catalogue,
        initialProfile: null,
      },
    }
  }
}
