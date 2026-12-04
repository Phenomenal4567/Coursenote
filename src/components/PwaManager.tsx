import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { applyAppUpdate, getPwaState, initPwa, promptInstallApp, subscribePwa, type PwaState } from '../lib/pwa'

const INSTALL_DISMISS_KEY = 'melnest.install-banner.dismissed.v1'

export default function PwaManager() {
  const { pathname } = useRouter()
  const [pwa, setPwa] = useState<PwaState>(getPwaState)
  const [dismissed, setDismissed] = useState(true)

  useEffect(() => {
    initPwa()
    setPwa(getPwaState())
    try {
      setDismissed(sessionStorage.getItem(INSTALL_DISMISS_KEY) === '1')
    } catch {
      setDismissed(false)
    }
    return subscribePwa(() => setPwa(getPwaState()))
  }, [])

  function dismissBanner() {
    setDismissed(true)
    try {
      sessionStorage.setItem(INSTALL_DISMISS_KEY, '1')
    } catch {}
  }

  const isAdmin = pathname.startsWith('/admin')
  const showInstallBanner = !isAdmin && !pwa.isInstalled && !dismissed && pwa.canInstall && pathname !== '/install'

  return (
    <>
      {pwa.isOffline && (
        <div className="pwa-status-strip offline" role="status" aria-live="polite">
          <span>You&apos;re offline — cached pages and your downloaded PDFs remain available.</span>
        </div>
      )}

      {pwa.updateAvailable && (
        <div className="pwa-toast" role="status" aria-live="polite">
          <span>A new version of MELNEST Campus is ready.</span>
          <button type="button" className="pwa-toast-btn" onClick={applyAppUpdate}>
            Update now
          </button>
        </div>
      )}

      {showInstallBanner && (
        <aside className="pwa-install-bar" aria-label="Install MELNEST Campus">
          <div className="pwa-install-text">
            <strong>Install MELNEST Campus</strong>
            <span>Fast app access from your home screen.</span>
          </div>
          <div className="pwa-install-actions">
            <button type="button" className="pwa-toast-btn" onClick={() => void promptInstallApp()}>
              Install
            </button>
            <Link href="/install" className="pwa-install-link">
              Guide
            </Link>
            <button
              type="button"
              className="pwa-dismiss-btn"
              onClick={dismissBanner}
              aria-label="Dismiss install banner"
            >
              ×
            </button>
          </div>
        </aside>
      )}
    </>
  )
}
