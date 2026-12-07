import type { AppProps } from 'next/app'
import Head from 'next/head'
import { useRouter } from 'next/router'
import '../styles/globals.css'
import '../styles/campus.css'
import { useEffect, useState } from 'react'
import PwaManager from '../components/PwaManager'
import MaintenanceGate from '../components/MaintenanceGate'
import NotificationAlertSetup from '../components/NotificationAlertSetup'
import PageSkeleton from '../components/PageSkeleton'

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter()
  const [pendingPathname, setPendingPathname] = useState<string | null>(null)

  useEffect(() => {
    try {
      const saved = localStorage.getItem('__cn_theme__')
      const resolved =
        saved === 'dark' || saved === 'light'
          ? saved
          : window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
      document.documentElement.setAttribute('data-theme', resolved)
    } catch {
      document.documentElement.setAttribute('data-theme', 'light')
    }
  }, [])

  useEffect(() => {
    let watchdog: ReturnType<typeof setTimeout> | null = null

    const clearPending = () => {
      if (watchdog) {
        clearTimeout(watchdog)
        watchdog = null
      }
      setPendingPathname(null)
    }

    const onStart = (url: string, options?: { shallow?: boolean }) => {
      if (options?.shallow) return
      const nextPath = url.split('?')[0].split('#')[0] || '/'
      const currentPath =
        typeof window !== 'undefined' ? window.location.pathname : router.pathname
      // Only swap to full-page route skeleton when navigating to a different page
      if (nextPath === currentPath) return
      if (watchdog) clearTimeout(watchdog)
      setPendingPathname(nextPath)
      watchdog = setTimeout(clearPending, 12_000)
    }

    router.events.on('routeChangeStart', onStart)
    router.events.on('routeChangeComplete', clearPending)
    router.events.on('routeChangeError', clearPending)
    return () => {
      if (watchdog) clearTimeout(watchdog)
      router.events.off('routeChangeStart', onStart)
      router.events.off('routeChangeComplete', clearPending)
      router.events.off('routeChangeError', clearPending)
    }
  }, [router.events, router.pathname])

  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </Head>
      {pendingPathname && (
        <div
          className="route-progress-bar"
          role="progressbar"
          aria-label="Opening page"
          data-testid="route-progress-bar"
        />
      )}
      <PwaManager />
      <NotificationAlertSetup />
      <MaintenanceGate>
        {pendingPathname ? (
          <PageSkeleton pathname={pendingPathname} />
        ) : (
          <Component {...pageProps} />
        )}
      </MaintenanceGate>
    </>
  )
}
