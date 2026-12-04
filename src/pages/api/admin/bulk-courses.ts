import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { logAdminAudit } from '../../../lib/push-notifications'

const UUID_RE = /^[0-9a-f-]{36}$/i

function csvCell(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`
}

export default campusRoute(
  ['GET', 'POST'],
  async (req, res) => {
    const sb = supabaseAdmin()

    if (req.method === 'GET' && req.query.export === 'csv') {
      const rows = (database(
        await sb.from('courses').select('*').order('created_at', { ascending: false }).limit(2000)
      ) || []) as Array<any>
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="melnest-course-materials.csv"')
      const lines = [
        'id,course_code,title,level,semester,size,downloads,protected,created_at',
        ...rows.map(r =>
          [
            csvCell(r.id),
            csvCell(r.course_code),
            csvCell(r.title),
            csvCell(r.level),
            csvCell(r.semester),
            csvCell(r.file_size_label || ''),
            csvCell(r.download_count || 0),
            csvCell(r.protected !== false ? 'yes' : 'no'),
            csvCell(r.created_at),
          ].join(',')
        ),
      ]
      return res.send(lines.join('\n'))
    }

    if (req.method !== 'POST') return res.status(400).json({ error: 'Use ?export=csv for GET.' })

    const { action, ids } = req.body || {}
    expectValue(Array.isArray(ids) && ids.length >= 1 && ids.length <= 100, 'Select between 1 and 100 materials.')
    expectValue(ids.every((x: unknown) => typeof x === 'string' && UUID_RE.test(x)), 'Invalid material IDs.')

    if (action === 'protect' || action === 'exempt') {
      const resUpd = await sb.from('courses').update({ protected: action === 'protect' }).in('id', ids)
      if (resUpd.error && (resUpd.error as { code?: string }).code === 'PGRST204') {
        return res.status(503).json({ error: 'Apply prisma/campus-platform.sql first to toggle per-file ad protection.' })
      }
      database(resUpd)
      void logAdminAudit(`courses.bulk_${action}`, `${ids.length} items`, { count: ids.length })
      return res.json({ ok: true, count: ids.length })
    }

    if (action === 'archive' || action === 'publish') {
      const patch = action === 'archive' ? { archived: true, visible: false } : { archived: false, visible: true }
      const resUpd = await sb.from('courses').update(patch).in('id', ids)
      if (resUpd.error && (resUpd.error as { code?: string }).code === 'PGRST204') {
        return res.status(503).json({ error: 'Apply prisma/campus-platform.sql first to archive/publish materials.' })
      }
      database(resUpd)
      void logAdminAudit(`courses.bulk_${action}`, `${ids.length} items`, { count: ids.length })
      return res.json({ ok: true, count: ids.length })
    }

    if (action === 'delete') {
      const existing = (database(await sb.from('courses').select('id,file_path').in('id', ids)) || []) as Array<{
        id: string
        file_path?: string
      }>
      database(await sb.from('courses').delete().in('id', ids))
      const paths = existing.map(r => r.file_path).filter((p): p is string => Boolean(p))
      if (paths.length) {
        await sb.storage.from('course-pdfs').remove(paths).catch(() => {})
      }
      void logAdminAudit('courses.bulk_delete', `${ids.length} items`, { count: ids.length })
      return res.json({ ok: true, count: ids.length })
    }

    expectValue(false, 'Unknown bulk action.')
  },
  true
)
