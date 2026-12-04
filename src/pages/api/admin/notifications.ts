import { campusRoute, database, expectValue, field } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { dateValue, groups } from '../../../lib/agenda-publication'
import {
  dispatchAfterSave,
  estimatePushAudience,
  localDestination,
  logAdminAudit,
  pushChannel,
  vapidDetails,
} from '../../../lib/push-notifications'
import { NOTICE_PRIORITIES, noticeTypes } from '../../../lib/notice-types'

const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])

function isMissingSchema(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code && MISSING_CODES.has(err.code)) return true
  const msg = (err.message || '').toLowerCase()
  return msg.includes('does not exist') || msg.includes('could not find')
}

export default campusRoute(
  ['GET', 'POST'],
  async (req, res) => {
    const sb = supabaseAdmin()
    const channel = pushChannel()

    if (req.method === 'GET') {
      const [noticesRes, statsRes, subsRes] = await Promise.all([
        sb
          .from('campus_notices')
          .select('id,kind,priority,title,publish_at,expanded_at,device_id,audiences')
          .eq('channel', channel)
          .order('publish_at', { ascending: false })
          .limit(100),
        sb.rpc('campus_delivery_stats', { p_channel: channel }),
        sb.from('campus_push_subscriptions').select('id, device_id').eq('channel', channel),
      ])

      if (isMissingSchema(noticesRes.error) || isMissingSchema(subsRes.error)) {
        return res.json({
          items: [],
          stats: [],
          subscriptions: 0,
          subscribedDevices: 0,
          overview: {
            totalNotices: 0,
            totalAttempts: 0,
            totalAccepted: 0,
            totalFailed: 0,
            totalExpired: 0,
            totalReads: 0,
          },
          configured: Boolean(vapidDetails()),
          migrationRequired: true,
        })
      }

      const items = database(noticesRes) || []
      const stats = (!statsRes.error && statsRes.data ? statsRes.data : []) as Array<{
        notice_id: string
        targeted?: number
        accepted: number
        failed: number
        expired?: number
        remaining: number
        attempts: number
        read_count: number
        last_failure: number | null
      }>
      const subs = database(subsRes) || []
      const distinctDevices = new Set(subs.map((s: { device_id: string }) => s.device_id)).size

      const overview = stats.reduce(
        (acc, row) => {
          acc.totalAttempts += Number(row.attempts || 0)
          acc.totalAccepted += Number(row.accepted || 0)
          acc.totalFailed += Number(row.failed || 0)
          acc.totalExpired += Number(row.expired || 0)
          acc.totalReads += Number(row.read_count || 0)
          return acc
        },
        {
          totalNotices: items.length,
          totalAttempts: 0,
          totalAccepted: 0,
          totalFailed: 0,
          totalExpired: 0,
          totalReads: 0,
        }
      )

      return res.json({
        items,
        stats,
        subscriptions: subs.length,
        subscribedDevices: distinctDevices,
        overview,
        configured: Boolean(vapidDetails()),
        migrationRequired: false,
      })
    }

    const b = req.body || {}

    // Preview / Estimate targeted subscription count without sending
    if (b.action === 'estimate') {
      const device = b.device_id ? field(b.device_id, 64, 'anonymous device reference') : null
      const audiences = groups(b.audiences || [])
      expectValue(
        !device || (/^[a-f0-9]{64}$/.test(device) && !audiences.length),
        'Choose either a device or academic groups.'
      )
      const estimatedSubscriptions = await estimatePushAudience(audiences, device)
      return res.json({ estimatedSubscriptions })
    }

    expectValue(noticeTypes.some(type => type === b.kind), 'Choose a notification type.')
    const priority = b.priority || 'normal'
    expectValue(
      (NOTICE_PRIORITIES as readonly string[]).includes(priority),
      'Choose a valid priority level.'
    )
    expectValue(
      typeof b.requestId === 'string' && /^[0-9a-f-]{36}$/i.test(b.requestId),
      'Invalid notification reference.'
    )
    const device = b.device_id ? field(b.device_id, 64, 'anonymous device reference') : null
    const audiences = groups(b.audiences || [])
    expectValue(
      !device || (/^[a-f0-9]{64}$/.test(device) && !audiences.length),
      'Choose either a device or academic groups.'
    )
    if (device) {
      const result = await sb.from('campus_profiles').select('id').eq('id', device).maybeSingle()
      expectValue(database(result), 'Unknown device profile.')
    }
    const icon = b.icon || null
    expectValue(
      !icon || ['/branding/campus/icon-192.png', '/branding/campus/icon-512.png'].includes(icon),
      'Choose a Campus icon.'
    )

    const row = {
      event_key: 'admin:' + b.requestId,
      channel,
      kind: b.kind,
      priority,
      title: field(b.title, 160, 'title'),
      body: field(b.body, 1000, 'message'),
      path: localDestination(b.path),
      icon,
      device_id: device,
      audiences,
      publish_at: dateValue(b.publish_at) || new Date().toISOString(),
    }

    database(
      await sb.from('campus_notices').upsert(row, { onConflict: 'event_key', ignoreDuplicates: true })
    )
    void logAdminAudit('notification.publish', row.event_key, {
      kind: row.kind,
      priority: row.priority,
      targetedDevice: Boolean(device),
      audienceCount: audiences.length,
      scheduled: Boolean(b.publish_at),
    })

    await dispatchAfterSave()
    return res.status(201).json({ ok: true })
  },
  true
)
