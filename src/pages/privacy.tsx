import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import { brand } from '../lib/brand'

export default function PrivacyPage() {
  return (
    <CampusLayout title="Privacy Policy">
      <div className="campus-panel" style={{ display: 'grid', gap: '1rem', lineHeight: 1.65 }}>
        <p className="campus-muted" style={{ margin: 0 }}>
          <strong>{brand.name}</strong> ({brand.attribution}) · Draft for Pilot &amp; Legal Review
        </p>

        <section>
          <h2>1. Independent Platform Disclaimer</h2>
          <p>
            {brand.name} is an independent student productivity and academic resource platform developed under the MELNEST ecosystem. It is <strong>not</strong> officially owned, operated, approved, or endorsed by Lagos State University of Science and Technology (LASUSTECH) or any other university unless explicitly announced in writing.
          </p>
        </section>

        <section>
          <h2>2. Account-Free Design &amp; Data We Collect</h2>
          <p>
            We do <strong>not</strong> require student accounts, names, email addresses, phone numbers, passwords, or matriculation numbers, and we do <strong>not</strong> use invasive browser fingerprinting.
          </p>
          <ul>
            <li><strong>Anonymous Device Identifier:</strong> A random UUID stored in an <code>httpOnly</code> browser cookie (<code>campus_device</code>) and hashed with SHA-256 on our server before database storage.</li>
            <li><strong>Academic Preferences:</strong> Your chosen university, college, department, programme, and academic level, stored to personalize materials, agenda updates, and notifications, and mirrored in browser <code>localStorage</code> for resilience.</li>
            <li><strong>Opt-In Push Subscriptions:</strong> Only if you explicitly tap <em>Enable Notifications</em>, we store your browser&apos;s Web Push endpoint and public encryption keys so push providers (FCM, APNs, Mozilla, WNS) can deliver alerts.</li>
            <li><strong>Advertisement Interactions:</strong> Server-recorded campaign impressions, task completion timestamps, and timed download access grants.</li>
            <li><strong>Help &amp; Requests &amp; Student Voice:</strong> Messages, attachments, reports, and poll votes you voluntarily submit.</li>
          </ul>
        </section>

        <section>
          <h2>3. How Data Is Protected &amp; Retained</h2>
          <ul>
            <li>Help &amp; Requests threads and attachments are private between your anonymous browser session and authorized campus administrators.</li>
            <li>Student Voice posts are anonymous to other students (displayed with non-identifying per-thread labels) but are subject to administrative moderation and abuse prevention.</li>
            <li>Expired push subscriptions (HTTP 404/410), temporary 15-minute pairing codes, and single-use 60-second download tokens are automatically invalidated or cleaned up.</li>
            <li>Clearing browser cookies/site data resets your anonymous session on that browser unless you previously exported or paired your preferences.</li>
          </ul>
        </section>

        <section>
          <h2>4. Nigerian Data Protection Context (NDPA 2023)</h2>
          <p>
            {brand.name} applies data minimization and privacy-by-design aligned with the principles of the Nigeria Data Protection Act (NDPA, 2023), collecting no direct student identity fields. Because students may voluntarily type personal information into Help &amp; Requests or attachments, this policy should be reviewed by qualified Nigerian legal counsel before scaling beyond the controlled pilot.
          </p>
        </section>

        <section>
          <h2>5. Contact &amp; Data Requests</h2>
          <p>
            To report a privacy concern or request removal of submitted content, please submit a private message through{' '}
            <Link href="/help?subject=Privacy%20Enquiry">Help &amp; Requests</Link>.
          </p>
        </section>
      </div>
    </CampusLayout>
  )
}
