import { isMissingRelationError } from '../../../lib/academics-server'
import { campusRoute, expectValue } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { enforceStudentFeature } from '../../../lib/platform-settings'
import { supabaseAdmin } from '../../../lib/supabase'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default campusRoute(['GET', 'POST'], async (req, res) => {
  if (!(await enforceStudentFeature(res, 'bookmarks'))) return
  const device = campusDevice(req, res)
  const sb = supabaseAdmin()

  if (req.method === 'GET') {
    const result = await sb
      .from('campus_bookmarks')
      .select('course_id')
      .eq('device', device)
      .order('created_at', { ascending: false })
      .limit(500)

    if (result.error) {
      if (isMissingRelationError(result.error)) {
        return res.json({ saved: [], localOnly: true })
      }
      return res.status(503).json({ error: 'Could not load bookmarks.' })
    }
    return res.json({ saved: (result.data || []).map(row => row.course_id), localOnly: false })
  }

  const { id, saved } = req.body || {}
  expectValue(typeof id === 'string' && UUID_RE.test(id) && typeof saved === 'boolean', 'Invalid bookmark request.')

  const op = saved
    ? await sb.from('campus_bookmarks').upsert({ device, course_id: id })
    : await sb.from('campus_bookmarks').delete().eq('device', device).eq('course_id', id)

  if (op.error) {
    if (isMissingRelationError(op.error)) {
      return res.json({ ok: true, localOnly: true })
    }
    return res.status(503).json({ error: 'Could not save bookmark.' })
  }

  return res.json({ ok: true, localOnly: false })
})
