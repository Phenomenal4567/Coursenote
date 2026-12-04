import { campusRoute } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { agendaForDevice } from '../../../lib/agenda-publication'
import { enforceStudentFeature } from '../../../lib/platform-settings'

export default campusRoute(['GET'], async (req, res) => {
  if (!(await enforceStudentFeature(res, 'agenda'))) return
  const page = Math.max(1, Math.min(10000, parseInt(String(req.query.page), 10) || 1))
  const limit = Math.max(1, Math.min(50, parseInt(String(req.query.limit), 10) || 10))
  return res.json(
    await agendaForDevice(
      campusDevice(req, res),
      page,
      limit,
      String(req.query.q || ''),
      String(req.query.item || '')
    )
  )
})
