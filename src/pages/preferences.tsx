import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import AcademicPreferences from '../components/AcademicPreferences'
import PushPreferences from '../components/PushPreferences'

export default function PreferencesPage() {
  return (
    <CampusLayout title="Settings & Academic Preferences">
      <p className="campus-muted">
        Update your college, department, programme, or academic level anytime, manage device push notifications, or transfer your setup to another device.
        {' '}
        <Link href="/">← Return to home</Link>
      </p>
      <div style={{ display: 'grid', gap: '1.25rem' }}>
        <AcademicPreferences />
        <PushPreferences />
      </div>
    </CampusLayout>
  )
}
