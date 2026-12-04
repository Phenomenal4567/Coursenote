import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import { brand } from '../lib/brand'

export default function GuidelinesPage() {
  return (
    <CampusLayout title="Community Guidelines & Anonymous Discussion Rules">
      <div className="campus-panel" style={{ display: 'grid', gap: '1rem', lineHeight: 1.65 }}>
        <p className="campus-muted" style={{ margin: 0 }}>
          Applies to <strong>Student Voice</strong> (Anonymous Discussions &amp; Polls) and <strong>Help &amp; Requests</strong> on {brand.name}.
        </p>

        <section>
          <h2>1. Anonymity &amp; Moderation Transparency</h2>
          <p>
            Posts in Student Voice are <strong>anonymous to other students</strong> — no names, emails, or device identifiers are shown publicly. However, all submissions are subject to automated safety checks and campus administrator moderation (including optional pre-approval before going public).
          </p>
        </section>

        <section>
          <h2>2. Strictly Prohibited Conduct</h2>
          <ul>
            <li><strong>Personal Information (Doxxing):</strong> Never post phone numbers, email addresses, home addresses, matriculation numbers, or private details about yourself or others. Automated filters block contact details.</li>
            <li><strong>Harassment, Defamation &amp; Hate Speech:</strong> Targeted attacks, bullying, threats, or false accusations against students or lecturers will be removed and the session restricted.</li>
            <li><strong>Impersonation:</strong> Do not impersonate university officials, departmental executives, lecturers, or {brand.name} administrators.</li>
            <li><strong>Spam &amp; Malicious Links:</strong> Duplicate spam, phishing links, shortened URLs, or unsafe external links are blocked.</li>
          </ul>
        </section>

        <section>
          <h2>3. Reporting Content &amp; Enforcement</h2>
          <p>
            Every public discussion includes a <strong>Report</strong> button. Campus moderators review reports and may hide, reject, close, or delete content and restrict abusive anonymous browser sessions. For urgent issues, contact administrators privately via <Link href="/help">Help &amp; Requests</Link>.
          </p>
        </section>
      </div>
    </CampusLayout>
  )
}
