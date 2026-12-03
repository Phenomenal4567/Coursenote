import Head from 'next/head'
import Link from 'next/link'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import { brand } from '../lib/brand'

export default function NotFoundPage() {
  return (
    <>
      <Head>
        <title>{`Page not found · ${brand.name}`}</title>
      </Head>
      <Navbar />
      <main className="campus-main" style={{ display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <section className="campus-panel" style={{ maxWidth: '30rem', width: '100%' }}>
          <p style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '.85rem', letterSpacing: '.06em', textTransform: 'uppercase' }}>
            404 · {brand.name}
          </p>
          <h1 style={{ fontSize: '2rem', margin: '.4rem 0 .75rem' }}>Page not found</h1>
          <p style={{ color: 'var(--text2)', marginBottom: '1.25rem' }}>
            The campus page you&apos;re looking for doesn&apos;t exist or may have moved.
          </p>
          <div className="campus-actions" style={{ justifyContent: 'center' }}>
            <Link href="/" className="btn-submit" style={{ textDecoration: 'none', width: 'auto', padding: '.6rem 1.25rem' }}>
              Back to home
            </Link>
            <Link href="/agenda" className="btn-secondary" style={{ textDecoration: 'none', width: 'auto', padding: '.6rem 1.25rem' }}>
              Campus agenda
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
