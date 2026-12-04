import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { pushChannel, logAdminAudit } from '../../../lib/push-notifications'
import { loadAcademicCatalogue } from '../../../lib/academics-server'

const MISSING_CODES = new Set(['PGRST205', '42P01'])

export default campusRoute(
  ['GET', 'POST'],
  async (req, res) => {
    const sb = supabaseAdmin()

    if (req.method === 'POST') {
      const { action, device } = req.body || {}
      expectValue(typeof device === 'string' && /^[a-f0-9]{64}$/.test(device), 'Invalid anonymous device ID.')
      if (action === 'restrict') {
        database(await sb.from('campus_blocks').upsert({ device }))
        void logAdminAudit('devices.restrict', device.slice(0, 12))
        return res.json({ ok: true })
      }
      if (action === 'unrestrict') {
        database(await sb.from('campus_blocks').delete().eq('device', device))
        void logAdminAudit('devices.unrestrict', device.slice(0, 12))
        return res.json({ ok: true })
      }
      expectValue(false, 'Unknown action.')
    }

    const page = Math.max(0, parseInt(String(req.query.page), 10) || 0)
    const college = typeof req.query.college === 'string' ? req.query.college : ''
    const level = typeof req.query.level === 'string' ? req.query.level : ''

    let q = sb
      .from('campus_profiles')
      .select('id,university_id,college_id,department_id,programme_id,level,created_at,updated_at,last_active_at,pwa_installed', { count: 'exact' })
      .order('updated_at', { ascending: false })

    if (college) q = q.eq('college_id', college)
    if (level) q = q.eq('level', level)

    const profRes = await q.range(page * 30, page * 30 + 29)
    if (profRes.error && MISSING_CODES.has((profRes.error as { code?: string }).code || '')) {
      return res.json({ items: [], total: 0, migrationPending: true })
    }
    const profiles = (database(profRes) || []) as Array<any>
    const ids = profiles.map(p => p.id)

    const [{ catalogue }, subsRes, blocksRes, grantsRes] = await Promise.all([
      loadAcademicCatalogue(),
      ids.length
        ? sb.from('campus_push_subscriptions').select('device_id').eq('channel', pushChannel()).in('device_id', ids)
        : Promise.resolve({ data: [], error: null }),
      ids.length
        ? sb.from('campus_blocks').select('device').in('device', ids)
        : Promise.resolve({ data: [], error: null }),
      ids.length
        ? sb.from('campus_ad_progress').select('device,expires_at').in('device', ids).gt('expires_at', new Date().toISOString())
        : Promise.resolve({ data: [], error: null }),
    ])

    const subSet = new Set((subsRes.data || []).map((r: any) => r.device_id))
    const blockSet = new Set((blocksRes.data || []).map((r: any) => r.device))
    const grantMap = new Map<string, string>()
    for (const g of (grantsRes.data || []) as Array<{ device: string; expires_at: string }>) {
      const prev = grantMap.get(g.device)
      if (!prev || g.expires_at > prev) grantMap.set(g.device, g.expires_at)
    }

    const collegeMap = new Map(catalogue.colleges.map(c => [c.id, c.code || c.name]))
    const deptMap = new Map(catalogue.departments.map(d => [d.id, d.name]))

    const items = profiles.map(p => ({
      device: p.id, // SHA-256 hash only; raw cookie token is never stored
      shortId: `dev_${p.id.slice(0, 10)}`,
      college: p.college_id ? collegeMap.get(p.college_id) || p.college_id : 'Unset',
      department: p.department_id ? deptMap.get(p.department_id) || p.department_id : 'Unset',
      level: p.level || 'Unset',
      createdAt: p.created_at,
      lastActiveAt: p.last_active_at || p.updated_at || p.created_at,
      pwaInstalled: Boolean(p.pwa_installed),
      pushSubscribed: subSet.has(p.id),
      adGrantExpiresAt: grantMap.get(p.id) || null,
      restricted: blockSet.has(p.id),
    }))

    return res.json({
      items,
      total: profRes.count || items.length,
      migrationPending: false,
    })
  },
  true
)
