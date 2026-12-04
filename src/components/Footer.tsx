import Link from 'next/link'
import { brand } from '../lib/brand'
import BrandMark from './BrandMark'

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="campus-footer-inner">
        <div className="campus-footer-brand">
          <BrandMark />
          <p className="campus-footer-tagline">{brand.tagline}</p>
          <p className="campus-footer-attribution">{brand.attribution}</p>
        </div>
        <div className="footer-links">
          <Link href="/">Home</Link>
          <Link href="/materials">Materials</Link>
          <Link href="/agenda">Agenda</Link>
          <Link href="/voice">Student Voice</Link>
          <Link href="/help">Help</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms &amp; Copyright</Link>
          <Link href="/guidelines">Guidelines</Link>
        </div>
      </div>
    </footer>
  )
}
