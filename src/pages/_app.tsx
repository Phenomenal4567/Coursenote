import type { AppProps } from 'next/app'
import '../styles/globals.css'
import '../styles/campus.css'
import { useEffect } from 'react'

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

  return <Component {...pageProps} />
}
