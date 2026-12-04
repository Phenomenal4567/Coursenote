import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/router'
import BrandMark from './BrandMark'
import { brand } from '../lib/brand'
import { formatLagosDateTime } from '../lib/agenda'
import { DEFAULT_FEATURE_FLAGS, type PlatformFeatureFlags } from '../lib/features'

export interface PublicPlatformStatus {
  displayName: string
  description: string
  support: string
  defaultUniversity: string
  maintenance: boolean
  maintenanceMessage: string
  maintenanceReopensAt: string | null
  features: PlatformFeatureFlags
  loaded: boolean
}

const DEFAULT_STATUS: PublicPlatformStatus = {
  displayName: brand.name,
  description: brand.tagline,
  support: '',
  defaultUniversity: 'lasustech',
  maintenance: false,
  maintenanceMessage: 'MELNEST Campus is undergoing scheduled maintenance. Please check back shortly.',
  maintenanceReopensAt: null,
  features: DEFAULT_FEATURE_FLAGS,
  loaded: false,
}

const PlatformContext = createContext<PublicPlatformStatus>(DEFAULT_STATUS)

export function usePlatformStatus(): PublicPlatformStatus {
  return useContext(PlatformContext)
}

export default function MaintenanceGate({ children }: { children: ReactNode }) {
  const { pathname } = useRouter()
  const [status, setStatus] = useState<PublicPlatformStatus>(DEFAULT_STATUS)
  const isAdminRoute = pathname.startsWith('/admin')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const res = await fetch('/api/campus/status', { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (!active) return
        setStatus({
          displayName: data.displayName || brand.name,
          description: data.description || brand.tagline,
          support: data.support || '',
          defaultUniversity: data.defaultUniversity || 'lasustech',
          maintenance: data.maintenance === true,
          maintenanceMessage: data.maintenanceMessage || DEFAULT_STATUS.maintenanceMessage,
          maintenanceReopensAt: data.maintenanceReopensAt || null,
          features: { ...DEFAULT_FEATURE_FLAGS, ...(data.features || {}) },
          loaded: true,
        })
      } catch {
        /* Offline fallback keeps app usable */
      }
    }
    void load()

    // Report standalone PWA installation opt-in status once per session (no fingerprinting)
    try {
      const standalone =
        window.matchMedia?.('(display-mode: standalone)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
      if (standalone && !sessionStorage.getItem('__melnest_pwa_ping__')) {
        sessionStorage.setItem('__melnest_pwa_ping__', '1')
        void fetch('/api/campus/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pwaInstalled: true }),
        }).catch(() => {})
      }
    } catch {}

    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.removeEventListener('focus', onFocus)
    }
  }, [pathname])

  // Administrators always retain full access during maintenance mode
  if (!isAdminRoute && status.maintenance) {
    return (
      <PlatformContext.Provider value={status}>
        <main className="maintenance-shell" role="main">
          <div className="maintenance-card">
            <div style={{ marginBottom: '1rem' }}>
              <BrandMark />
            </div>
            <span className="dash-pill upcoming">Scheduled Maintenance</span>
            <h1 style={{ margin: '.75rem 0 .5rem', fontSize: '1.5rem' }}>
              {status.displayName} will be right back
            </h1>
            <p style={{ color: 'var(--text2)', lineHeight: 1.6, margin: '0 0 1rem' }}>
              {status.maintenanceMessage}
            </p>
            {status.maintenanceReopensAt && (
              <p className="dash-uni-badge" style={{ marginBottom: '1rem' }}>
                Estimated reopening: {formatLagosDateTime(status.maintenanceReopensAt)}
              </p>
            )}
            {status.support && (
              <p className="campus-muted" style={{ fontSize: '.85rem' }}>
                Support: {status.support}
              </p>
            )}
            <div style={{ marginTop: '1.25rem' }}>
              <button
                type="button"
                className="onboarding-btn-primary"
                onClick={() => window.location.reload()}
              >
                Check Status Again
              </button>
            </div>
            <p className="campus-muted" style={{ fontSize: '.78rem', marginTop: '1.25rem' }}>
              {brand.attribution}
            </p>
          </div>
        </main>
      </PlatformContext.Provider>
    )
  }

  return <PlatformContext.Provider value={status}>{children}</PlatformContext.Provider>
}
