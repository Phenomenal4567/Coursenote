import CampusLayout from '../../components/CampusLayout'
import HelpDesk from '../../components/HelpDesk'
export {adminPage as getServerSideProps} from '../../lib/campus-api'
export default function Help(){return <CampusLayout title="Student requests" admin><HelpDesk admin/></CampusLayout>}
