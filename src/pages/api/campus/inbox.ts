import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { resolveStudentDevice } from '../../../lib/academics-server'
import { pushChannel } from '../../../lib/push-notifications'
import { supabaseAdmin } from '../../../lib/supabase'

const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])

export default campusRoute(['GET', 'POST'], async (req, res) => {
  const args = { p_device: await resolveStudentDevice(req, res), p_channel: pushChannel() }
  const sb = supabaseAdmin()

  if (req.method === 'POST') {
    const { id, all } = req.body || {}
    expectValue(all === true || (typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)), 'Choose a notification.')
    if (req.body.signal) {
      expectValue(id && (req.body.signal === 'shown' || req.body.signal === 'clicked'), 'Invalid device signal.')
      database(await sb.rpc('campus_push_signal', { ...args, p_notice: id, p_click: req.body.signal === 'clicked' }))
      if (req.body.signal === 'shown') return res.json({ ok: true })
    }
    const markRes = await sb.rpc('campus_mark_read', { ...args, p_id: all === true ? null : id })
    if (markRes.error && MISSING_CODES.has((markRes.error as { code?: string }).code || '')) {
      return res.json({ ok: true })
    }
    database(markRes)
    return res.json({ ok: true })
  }

  const summary = req.query.summary === '1'
  const page = Math.max(0, Math.min(10000, Number.parseInt(String(req.query.page || 0), 10) || 0))
  const [count, list] = await Promise.all([
    sb.rpc('campus_inbox', args, { count: 'exact', head: true }).eq('is_read', false),
    summary ? Promise.resolve({ data: [], error: null }) : sb.rpc('campus_inbox', args).range(page * 25, page * 25 + 25),
  ])

  if (
    (count.error && MISSING_CODES.has((count.error as { code?: string }).code || '')) ||
    (list.error && MISSING_CODES.has((list.error as { code?: string }).code || ''))
  ) {
    return res.json({ unread: 0, items: [], more: false, migrationPending: true })
  }

  database(count)
  const items = database(list) || []
  return res.json({ unread: count.count || 0, items: items.slice(0, 25), more: items.length > 25 })
})
