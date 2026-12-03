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
          <Link href="/">Course Materials</Link>
          <Link href="/agenda">Campus Agenda</Link>
          <Link href="/exam">Exam Practice</Link>
          <Link href="/preferences">Academic Preferences</Link>
        </div>
      </div>
    </footer>
  )
}
