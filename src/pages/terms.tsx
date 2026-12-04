import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import { brand } from '../lib/brand'

export default function TermsPage() {
  return (
    <CampusLayout title="Terms of Use, Ads & Copyright Policy">
      <div className="campus-panel" style={{ display: 'grid', gap: '1rem', lineHeight: 1.65 }}>
        <p className="campus-muted" style={{ margin: 0 }}>
          <strong>{brand.name}</strong> ({brand.attribution}) · Draft for Pilot &amp; Legal Review
        </p>

        <section>
          <h2>1. Institutional Independence</h2>
          <p>
            {brand.name} is an independent educational technology platform operated by MELNEST. References to LASUSTECH colleges, departments, programmes, timetables, or course codes are provided strictly for student academic organization and do <strong>not</strong> imply official university endorsement, partnership, or ownership. Always verify critical academic deadlines and examination timetables with official university notices.
          </p>
        </section>

        <section>
          <h2>2. Acceptable Use</h2>
          <p>
            You agree to use {brand.name} solely for legitimate academic study and campus communication. Automated scraping, bypassing server-side download restrictions, abusing rate limits, uploading malicious files, or harassing other students is prohibited and may result in session restriction.
          </p>
        </section>

        <section>
          <h2>3. Advertisement &amp; Material Access Policy</h2>
          <p>
            To keep hosting and storage sustainable for students at zero subscription fee, selected course materials may require completing short sponsor or promotional tasks before unlocking timed download access. Essential school announcements, emergency alerts, and agenda attachments are never obstructed by advertisement tasks. Where tasks involve external apps (such as sharing), {brand.name} records in-app interaction steps and does not claim independent third-party posting verification.
          </p>
        </section>

        <section>
          <h2>4. Copyright &amp; Content Reporting Policy</h2>
          <p>
            {brand.name} respects the intellectual property rights of lecturers, authors, publishers, and students. Administrators must upload only study materials permitted for student distribution. If you are a lecturer, rights holder, or student who believes a file or attachment on {brand.name} infringes copyright or was uploaded without authorization, please report it immediately for review and prompt takedown:
          </p>
          <p>
            <Link
              href="/help?subject=Copyright%20or%20Unauthorized%20Material%20Report"
              className="onboarding-btn-primary"
            >
              Report Unauthorized or Copyrighted Material →
            </Link>
          </p>
        </section>

        <section>
          <h2>5. Related Policies</h2>
          <p>
            Please also review our <Link href="/privacy">Privacy Policy</Link> and{' '}
            <Link href="/guidelines">Community Guidelines &amp; Anonymous Discussion Rules</Link>.
          </p>
        </section>
      </div>
    </CampusLayout>
  )
}
