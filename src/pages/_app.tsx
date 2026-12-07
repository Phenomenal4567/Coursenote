import type { AppProps } from 'next/app'
import Head from 'next/head'
import '../styles/globals.css'
import '../styles/campus.css'
import { useEffect } from 'react'
import PwaManager from '../components/PwaManager'
import MaintenanceGate from '../components/MaintenanceGate'
import NotificationAlertSetup from '../components/NotificationAlertSetup'

export default function App({ Component, pageProps }: AppProps) {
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

  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      </Head>
      <PwaManager />
      <NotificationAlertSetup />
      <MaintenanceGate>
        <Component {...pageProps} />
      </MaintenanceGate>
    </>
  )
}
