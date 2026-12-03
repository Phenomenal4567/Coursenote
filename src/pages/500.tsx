import Head from 'next/head'
import Link from 'next/link'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import { brand } from '../lib/brand'

export default function ServerErrorPage() {
  return (
    <>
      <Head>
        <title>{`Something went wrong · ${brand.name}`}</title>
      </Head>
      <Navbar />
      <main className="campus-main" style={{ display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <section className="campus-panel" style={{ maxWidth: '30rem', width: '100%' }}>
          <p style={{ color: 'var(--danger)', fontWeight: 700, fontSize: '.85rem', letterSpacing: '.06em', textTransform: 'uppercase' }}>
            500 · {brand.name}
          </p>
          <h1 style={{ fontSize: '2rem', margin: '.4rem 0 .75rem' }}>Something went wrong</h1>
          <p style={{ color: 'var(--text2)', marginBottom: '1.25rem' }}>
            We hit an unexpected issue loading this page. Please refresh or return to the homepage.
          </p>
          <div className="campus-actions" style={{ justifyContent: 'center' }}>
            <Link href="/" className="btn-submit" style={{ textDecoration: 'none', width: 'auto', padding: '.6rem 1.25rem' }}>
              Back to home
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
