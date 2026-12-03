import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import AcademicPreferences from '../components/AcademicPreferences'

export default function PreferencesPage() {
  return (
    <CampusLayout title="Settings & Academic Preferences">
      <p className="campus-muted">
        Update your college, department, programme, or academic level anytime, or transfer your setup to another device.
        {' '}
        <Link href="/">← Return to home</Link>
      </p>
      <AcademicPreferences />
    </CampusLayout>
  )
}
