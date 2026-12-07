import AdminShell from '../../components/AdminShell'
import HelpDesk from '../../components/HelpDesk'
export { adminPage as getServerSideProps } from '../../lib/campus-api'

export default function Help() {
  return (
    <AdminShell
      title="Help & Student Requests"
      subtitle="Review private anonymous student enquiries, attach course materials, manage staff notes, and track resolution times."
    >
      <HelpDesk admin />
    </AdminShell>
  )
}
