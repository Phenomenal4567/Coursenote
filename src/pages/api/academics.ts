import { readProfile } from '../../lib/academics'
import { loadAcademicCatalogue, loadStudentProfile, saveStudentProfile } from '../../lib/academics-server'
import { campusRoute, expectValue } from '../../lib/campus-api'
import { campusDevice } from '../../lib/campus-session'
import { downloadIp } from '../../lib/download-access'
import { rateLimit } from '../../lib/rateLimit'

export default campusRoute(['GET', 'PUT'], async (req, res) => {
  const { catalogue, source } = await loadAcademicCatalogue()

  if (req.method === 'PUT') {
    const device = campusDevice(req, res)
    expectValue(
      rateLimit(`academics-save:${device}:${downloadIp(req)}`, 40, 60 * 60 * 1000).allowed,
      'Too many preference updates. Please try again shortly.',
      429
    )
    const incoming = readProfile(req.body)
    expectValue(incoming, 'Choose a valid university, college, department, programme and academic level.')
    const saved = await saveStudentProfile(req, res, incoming, catalogue)
    return res.json({ profile: saved, source })
  }

  const { profile } = await loadStudentProfile(req, res, catalogue)
  return res.json({ ...catalogue, profile, source })
})
