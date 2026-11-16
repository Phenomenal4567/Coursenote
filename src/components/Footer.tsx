import Link from 'next/link'

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-content">
        <div className="footer-brand">
          <div className="nav-logo-icon" style={{ width: 28, height: 28, fontSize: '.75rem' }}>
            📚
          </div>
          <span>
            Course<span>Notes</span>
          </span>
        </div>
        <p className="footer-tagline">
          Free engineering lecture notes, and real-time school agenda updates.
        </p>
        <div className="footer-links">
          <Link href="/">Course Notes</Link>
          <span className="footer-dot">•</span>
          <Link href="/agenda">School Agenda</Link>
          <span className="footer-dot">•</span>
          <Link href="/exam">Exam Practice</Link>
        </div>
        <div className="footer-credit">
          Powered by <span className="credit-author">Phenomenal</span>
        </div>
      </div>
    </footer>
  )
}
