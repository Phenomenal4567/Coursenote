import { campusRoute, database } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'

const MISSING_CODES = new Set(['PGRST205', '42P01'])

function csvCell(v: unknown): string {
  const s = String(v ?? '').replace(/"/g, '""')
  return `"${s}"`
}

export default campusRoute(
  ['GET'],
  async (req, res) => {
    const sb = supabaseAdmin()
    const entity = typeof req.query.entity === 'string' ? req.query.entity.trim() : ''
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const page = Math.max(0, parseInt(String(req.query.page), 10) || 0)
    const isCsv = req.query.export === 'csv'

    let query = sb
      .from('campus_audit')
      .select('*', { count: 'exact' })
      .order('id', { ascending: false })

    if (entity) query = query.eq('entity', entity)
    if (q) {
      const clean = q.replace(/[^\w.\- :]/g, '').slice(0, 80)
      if (clean) query = query.or(`entity.ilike.%${clean}%,operation.ilike.%${clean}%,record_id.ilike.%${clean}%`)
    }

    const limit = isCsv ? 500 : 40
    const result = await query.range(page * limit, page * limit + limit - 1)

    if (result.error && MISSING_CODES.has((result.error as { code?: string }).code || '')) {
      if (isCsv) {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', 'attachment; filename="melnest-audit-logs.csv"')
        return res.send('id,created_at,actor,entity,operation,record_id\n')
      }
      return res.json({ items: [], total: 0, migrationPending: true })
    }

    const items = (database(result) || []) as Array<any>

    if (isCsv) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="melnest-audit-logs.csv"')
      const lines = [
        'id,created_at,actor,entity,operation,record_id,detail',
        ...items.map(r =>
          [
            csvCell(r.id),
            csvCell(r.created_at),
            csvCell(r.actor || 'primary-admin'),
            csvCell(r.entity),
            csvCell(r.operation),
            csvCell(r.record_id || ''),
            csvCell(r.detail ? JSON.stringify(r.detail) : ''),
          ].join(',')
        ),
      ]
      return res.send(lines.join('\n'))
    }

    return res.json({ items, total: result.count || items.length, migrationPending: false })
  },
  true
)
