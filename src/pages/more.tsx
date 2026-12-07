import { useEffect, useState } from 'react'
import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import { brand } from '../lib/brand'
import { describeProfile, LASUSTECH_SEED_CATALOGUE, type AcademicResponse } from '../lib/academics'
import { getLocalBookmarks, getLocalDownloadHistory } from '../lib/student-materials'
import { getPwaState, subscribePwa, type PwaState } from '../lib/pwa'
import { campusFetch } from '../lib/campus-client'

type ThemePref = 'light' | 'dark' | 'system'

export default function MorePage() {
  const [profileLabel, setProfileLabel] = useState('Not configured yet')
  const [bookmarkCount, setBookmarkCount] = useState(0)
  const [historyCount, setHistoryCount] = useState(0)
  const [pwa, setPwa] = useState<PwaState>(getPwaState)
  const [themePref, setThemePref] = useState<ThemePref>('system')

  useEffect(() => {
    setBookmarkCount(getLocalBookmarks().length)
    setHistoryCount(getLocalDownloadHistory().length)
    setPwa(getPwaState())
    const unsub = subscribePwa(() => setPwa(getPwaState()))

    try {
      const saved = localStorage.getItem('__cn_theme__')
      setThemePref(saved === 'light' || saved === 'dark' ? saved : 'system')
    } catch {}

    campusFetch<AcademicResponse>('/api/academics')
      .then(data => {
        if (data.profile) {
          const info = describeProfile(data, data.profile)
          setProfileLabel(`${info.department} · ${info.level} Level`)
        }
      })
      .catch(() => {
        try {
          const raw = JSON.parse(localStorage.getItem('melnest.academic-preferences.v1') || 'null')
          if (raw) {
            const info = describeProfile(LASUSTECH_SEED_CATALOGUE, raw)
            if (info.department) setProfileLabel(`${info.department} · ${info.level} Level`)
          }
        } catch {}
      })

    return unsub
  }, [])

  function selectTheme(next: ThemePref) {
    setThemePref(next)
    try {
      if (next === 'system') {
        localStorage.removeItem('__cn_theme__')
        const resolved = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
        document.documentElement.dataset.theme = resolved
      } else {
        localStorage.setItem('__cn_theme__', next)
        document.documentElement.dataset.theme = next
      }
    } catch {}
  }

  return (
    <CampusLayout title="More">
      <div className="more-stack">
        <section className="more-group" aria-labelledby="more-academic-heading">
          <h2 id="more-academic-heading" className="more-group-title">
            Academic &amp; Study
          </h2>
          <div className="more-list">
            <Link href="/preferences" className="more-row">
              <div>
                <strong>Academic Preferences</strong>
                <span>{profileLabel}</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>

            <Link href="/materials?tab=bookmarks" className="more-row">
              <div>
                <strong>Bookmarked Materials</strong>
                <span>Quick access to courses you&apos;ve saved</span>
              </div>
              <span className="more-meta-pill">{bookmarkCount}</span>
            </Link>

            <Link href="/materials?tab=history" className="more-row">
              <div>
                <strong>Download History</strong>
                <span>Previously downloaded course materials</span>
              </div>
              <span className="more-meta-pill">{historyCount}</span>
            </Link>

            <Link href="/help" className="more-row">
              <div>
                <strong>Help &amp; Requests</strong>
                <span>Request notes, report broken links, or message admins privately</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>

            <Link href="/notifications" className="more-row">
              <div>
                <strong>Notifications &amp; Push Alerts</strong>
                <span>View campus inbox and manage device push preferences</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>

            <Link href="/exam" className="more-row">
              <div>
                <strong>Exam Practice (CBT)</strong>
                <span>Timed exam simulation and study mode</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>
          </div>
        </section>

        <section className="more-group" aria-labelledby="more-app-heading">
          <h2 id="more-app-heading" className="more-group-title">
            App &amp; Appearance
          </h2>
          <div className="more-list">
            <Link href="/install" className="more-row">
              <div>
                <strong>Install {brand.name}</strong>
                <span>
                  {pwa.isInstalled
                    ? 'Running as an installed app on this device'
                    : pwa.isIos
                    ? 'Add to your iPhone or iPad Home Screen'
                    : 'Install for quick home-screen launch'}
                </span>
              </div>
              <span className="more-meta-pill">{pwa.isInstalled ? 'Installed' : 'Guide'}</span>
            </Link>

            <div className="more-row static">
              <div>
                <strong>Appearance</strong>
                <span>Switch between light, dark, or device theme</span>
              </div>
              <div className="theme-segment" role="group" aria-label="Appearance mode">
                {(['light', 'dark', 'system'] as ThemePref[]).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    className={`theme-seg-btn${themePref === mode ? ' active' : ''}`}
                    aria-pressed={themePref === mode}
                    onClick={() => selectTheme(mode)}
                  >
                    {mode[0].toUpperCase() + mode.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="more-group" aria-labelledby="more-info-heading">
          <h2 id="more-info-heading" className="more-group-title">
            About &amp; Legal
          </h2>
          <div className="more-list">
            <Link href="/about" className="more-row">
              <div>
                <strong>About {brand.name}</strong>
                <span>{brand.attribution} · Account-free architecture &amp; offline design</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>

            <Link href="/privacy" className="more-row">
              <div>
                <strong>Privacy Policy</strong>
                <span>Anonymous device cookies, zero PII collection, and NDPA compliance</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>

            <Link href="/terms" className="more-row">
              <div>
                <strong>Terms of Use &amp; Copyright</strong>
                <span>Acceptable use, institution disclaimer, and takedown reporting</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>

            <Link href="/guidelines" className="more-row">
              <div>
                <strong>Community Guidelines</strong>
                <span>Standards for Student Voice discussions, polls, and Help Desk</span>
              </div>
              <span className="more-chevron" aria-hidden="true">›</span>
            </Link>
          </div>
        </section>
      </div>
    </CampusLayout>
  )
}
