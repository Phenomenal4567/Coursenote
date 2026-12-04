import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import BrandMark from '../components/BrandMark'
import { brand } from '../lib/brand'

export default function AboutPage() {
  return (
    <CampusLayout title={`About ${brand.name}`}>
      <section className="campus-panel">
        <div style={{ marginBottom: '.85rem' }}>
          <BrandMark />
        </div>
        <p style={{ fontSize: '1.08rem', fontWeight: 650, color: 'var(--accent2)' }}>{brand.tagline}</p>
        <p>{brand.description}</p>
        <p className="campus-muted">
          <strong>{brand.attribution}</strong> · Starting with Lagos State University of Science and Technology (LASUSTECH) and architected to support additional tertiary institutions.
        </p>
      </section>

      <div className="campus-grid">
        <section className="campus-panel">
          <h2>Account-free &amp; Privacy-First</h2>
          <p>
            {brand.name} never requires student names, email addresses, passwords, phone numbers, matriculation numbers, or social logins.
          </p>
          <p className="campus-muted">
            Your selected college, department, programme, academic level, bookmarks, and download history are saved using an anonymous browser cookie and local storage — with zero invasive device fingerprinting. Clearing browser site data or switching to private browsing resets local preferences unless you restore them using a Transfer Code or backup file in <Link href="/preferences">Academic Preferences</Link>.
          </p>
        </section>

        <section className="campus-panel">
          <h2>Offline &amp; Low-Data Design</h2>
          <p>
            {brand.name} is built as a lightweight Progressive Web Application designed for everyday smartphones and limited mobile data plans.
          </p>
          <p className="campus-muted">
            Core navigation icons, the offline screen, and eligible static study pages cache locally for faster loads. Protected course PDFs and private administration routes are never cached by the service worker; PDFs you download are saved directly to your device&apos;s Downloads folder for permanent offline reading.
          </p>
        </section>
      </div>

      <p className="campus-muted">
        <Link href="/more">← Back to More</Link>
      </p>
    </CampusLayout>
  )
}
