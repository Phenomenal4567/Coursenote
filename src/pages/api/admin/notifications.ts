import { campusRoute, database, expectValue, field } from '../../../lib/campus-api'
import { supabaseAdmin } from '../../../lib/supabase'
import { dateValue, groups } from '../../../lib/agenda-publication'
import {
  dispatchAfterSave,
  estimatePushAudience,
  localDestination,
  logAdminAudit,
  queueDeviceTest,
  pushChannel,
  vapidDetails,
} from '../../../lib/push-notifications'
import { NOTICE_PRIORITIES, noticeTypes } from '../../../lib/notice-types'
import { loadAcademicCatalogue } from '../../../lib/academics-server'
import { describeProfile, readProfile } from '../../../lib/academics'

const MISSING_CODES = new Set(['PGRST202', 'PGRST205', '42883', '42P01'])

function isMissingSchema(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false
  if (err.code && MISSING_CODES.has(err.code)) return true
  const msg = (err.message || '').toLowerCase()
  return msg.includes('does not exist') || msg.includes('could not find')
}

export function describePushFailureCode(code: number | null | undefined): string {
  if (code === null || code === undefined) return 'Unknown error'
  if (code === 0) return 'Network timeout or unreachable push service (0)'
  if (code === 400) return 'Malformed push endpoint or payload rejected (400)'
  if (code === 401 || code === 403) return `VAPID authentication mismatch (${code})`
  if (code === 404 || code === 410) return `Subscription expired or unsubscribed — auto-cleaned (${code})`
  if (code === 408) return 'Push provider request timeout (408)'
  if (code === 413) return 'Encrypted payload exceeded provider size limit (413)'
  if (code === 422) return 'Notification expired before delivery window (422)'
  if (code === 429) return 'Push provider rate-limited — queued for backoff retry (429)'
  if (code >= 500) return `Push provider temporary server error (${code})`
  return `HTTP ${code} error`
}

export default campusRoute(
  ['GET', 'POST'],
  async (req, res) => {
    const sb = supabaseAdmin()
    const channel = pushChannel()

    if (req.method === 'GET') {
      const [noticesRes, statsRes, subsRes, countsRes, deliveriesRes, { catalogue }] = await Promise.all([
        sb
          .from('campus_notices')
          .select('id,event_key,kind,priority,title,body,path,publish_at,expires_at,expanded_at,device_id,audiences')
          .eq('channel', channel)
          .order('publish_at', { ascending: false })
          .limit(100),
        sb.rpc('campus_delivery_stats', { p_channel: channel }),
        sb
          .from('campus_push_subscriptions')
          .select('id,device_id,preferences,created_at,updated_at', { count: 'exact' })
          .eq('channel', channel)
          .order('updated_at', { ascending: false })
          .limit(200),
        sb.rpc('campus_push_counts', { p_channel: channel }),
        sb
          .from('campus_push_deliveries')
          .select('notice_id,subscription_id,status,response_code')
          .in('status', ['failed', 'retry'])
          .limit(1000),
        loadAcademicCatalogue(),
      ])

      if (isMissingSchema(noticesRes.error) || isMissingSchema(subsRes.error)) {
        return res.json({
          items: [],
          stats: [],
          subscriptions: 0,
          subscribedDevices: 0,
          totalRegisteredSubscriptions: 0,
          urgentOnlySubscriptions: 0,
          expiredSubscriptions: 0,
          subscribedDeviceList: [],
          failureBreakdown: [],
          overview: {
            totalNotices: 0,
            totalTargeted: 0,
            totalAttempts: 0,
            totalAccepted: 0,
            totalFailed: 0,
            totalExpired: 0,
            totalReads: 0,
            totalDisplayed: 0,
            totalClicked: 0,
          },
          configured: Boolean(vapidDetails()),
          channel,
          migrationRequired: true,
        })
      }

      const items = database(noticesRes) || []
      const noticeIds = new Set(items.map(n => n.id))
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
      const subRows = (database(subsRes) || []) as Array<{
        id: string
        device_id: string
        preferences?: { urgentOnly?: boolean }
        created_at: string
        updated_at: string
      }>
      database(statsRes)
      const counts = (database(countsRes) || []) as Array<{
        notice_id: string
        temporary?: number
        shown?: number
        clicked?: number
      }>

      const activeSubIds = new Set(subRows.map(s => s.id))
      const urgentOnlySubscriptions = subRows.filter(s => Boolean(s.preferences?.urgentOnly)).length

      // Build failure breakdown & distinct retired subscription count across this channel's notices
      const retiredSubIds = new Set<string>()
      const failureByCode = new Map<number, number>()
      const noticeFailureReasons = new Map<string, string[]>()

      if (!deliveriesRes.error && deliveriesRes.data) {
        for (const d of deliveriesRes.data as Array<{
          notice_id: string
          subscription_id: string
          status: string
          response_code: number | null
        }>) {
          if (!noticeIds.has(d.notice_id)) continue
          const code = d.response_code ?? 0
          if ((code === 404 || code === 410) && !activeSubIds.has(d.subscription_id)) {
            retiredSubIds.add(d.subscription_id)
          }
          if (d.status === 'failed' || d.status === 'retry') {
            failureByCode.set(code, (failureByCode.get(code) || 0) + 1)
            const label = describePushFailureCode(code)
            const list = noticeFailureReasons.get(d.notice_id) || []
            if (!list.includes(label)) {
              list.push(label)
              noticeFailureReasons.set(d.notice_id, list)
            }
          }
        }
      }

      // Enrich up to 50 subscribed devices with their saved academic group labels for 1-click admin test selection
      const deviceIds = subRows.slice(0, 50).map(s => s.device_id)
      const profilesRes = deviceIds.length
        ? await sb
            .from('campus_profiles')
            .select('id,university_id,college_id,department_id,programme_id,level')
            .in('id', deviceIds)
        : { data: [], error: null }
      const profileMap = new Map<string, string>()
      for (const p of (profilesRes.data || []) as Array<Record<string, unknown>>) {
        const parsed = readProfile(p)
        if (parsed) {
          const desc = describeProfile(catalogue, parsed)
          profileMap.set(
            String(p.id),
            [desc.collegeCode || desc.college, desc.department, desc.level ? `${desc.level}L` : '']
              .filter(Boolean)
              .join(' · ')
          )
        }
      }

      const subscribedDeviceList = subRows.slice(0, 50).map(s => ({
        device: s.device_id,
        shortId: `dev_${s.device_id.slice(0, 10)}`,
        academicLabel: profileMap.get(s.device_id) || 'Academic profile not set',
        urgentOnly: Boolean(s.preferences?.urgentOnly),
        updatedAt: s.updated_at || s.created_at,
      }))

      const mergedStats = stats.map(s => {
        const c = counts.find(x => x.notice_id === s.notice_id)
        const reasons = noticeFailureReasons.get(s.notice_id) || (s.last_failure != null ? [describePushFailureCode(s.last_failure)] : [])
        return {
          ...s,
          ...c,
          failure_reasons: reasons,
        }
      })

      const overview = mergedStats.reduce(
        (acc, row) => {
          acc.totalTargeted += Number(row.targeted || 0)
          acc.totalAttempts += Number(row.attempts || 0)
          acc.totalAccepted += Number(row.accepted || 0)
          acc.totalFailed += Number(row.failed || 0)
          acc.totalExpired += Number(row.expired || 0)
          acc.totalReads += Number(row.read_count || 0)
          acc.totalDisplayed += Number(row.shown || 0)
          acc.totalClicked += Number(row.clicked || 0)
          return acc
        },
        {
          totalNotices: items.length,
          totalTargeted: 0,
          totalAttempts: 0,
          totalAccepted: 0,
          totalFailed: 0,
          totalExpired: 0,
          totalReads: 0,
          totalDisplayed: 0,
          totalClicked: 0,
        }
      )

      const activeCount = subsRes.count ?? subRows.length
      const expiredDistinctCount = Math.max(retiredSubIds.size, overview.totalExpired)

      const failureBreakdown = Array.from(failureByCode.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([code, count]) => ({
          code,
          reason: describePushFailureCode(code),
          count,
        }))

      return res.json({
        items,
        stats: mergedStats,
        subscriptions: activeCount,
        subscribedDevices: activeCount,
        totalRegisteredSubscriptions: activeCount + expiredDistinctCount,
        urgentOnlySubscriptions,
        expiredSubscriptions: expiredDistinctCount,
        subscribedDeviceList,
        failureBreakdown,
        overview,
        configured: Boolean(vapidDetails()),
        channel,
        migrationRequired: false,
      })
    }

    const b = req.body || {}

    if (b.action === 'cancel') {
      expectValue(typeof b.id === 'string' && /^[0-9a-f-]{36}$/i.test(b.id), 'Choose a notice.')
      const cancelled = database(
        await sb
          .from('campus_notices')
          .delete()
          .eq('id', b.id)
          .eq('channel', channel)
          .like('event_key', 'admin:%')
          .is('expanded_at', null)
          .gt('publish_at', new Date().toISOString())
          .select('id')
          .maybeSingle()
      )
      expectValue(cancelled, 'This scheduled notification has already started or cannot be cancelled.', 409)
      void logAdminAudit('notification.cancel', b.id)
      return res.json({ cancelled: true })
    }
    if (b.action === 'retry') {
      expectValue(typeof b.id === 'string' && /^[0-9a-f-]{36}$/i.test(b.id), 'Choose a notice.')
      const retried = database(await sb.rpc('campus_retry_push', { p_channel: channel, p_notice: b.id }))
      if (retried) await dispatchAfterSave()
      return res.json({ retried })
    }
    if (b.action === 'test') {
      expectValue(typeof b.device_id === 'string' && /^[a-f0-9]{64}$/.test(b.device_id), 'Choose a subscribed test device.')
      await queueDeviceTest(b.device_id)
      void logAdminAudit('notification.test', b.device_id.slice(0, 12))
      return res.status(202).json({ queued: true })
    }
    // Preview / Estimate targeted subscription count without sending
    if (b.action === 'estimate') {
      const device = b.device_id ? field(b.device_id, 64, 'anonymous device reference') : null
      const audiences = groups(b.audiences || [])
      expectValue(
        !device || (/^[a-f0-9]{64}$/.test(device) && !audiences.length),
        'Choose either a device or academic groups.'
      )
      const estimatedSubscriptions = await estimatePushAudience(audiences, device, b.priority)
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
      const [profRes, subRes] = await Promise.all([
        sb.from('campus_profiles').select('id').eq('id', device).maybeSingle(),
        sb.from('campus_push_subscriptions').select('id').eq('device_id', device).eq('channel', channel).maybeSingle(),
      ])
      expectValue(database(profRes) || database(subRes), 'Unknown device profile or push subscription.')
    }
    const icon = b.icon || null
    expectValue(
      !icon || ['/branding/campus/icon-192.png', '/branding/campus/icon-512.png'].includes(icon),
      'Choose a Campus icon.'
    )

    expectValue(!b.image || b.image === '/branding/campus/social.png', 'Choose a Campus image.')
    const scheduledPublishAt = dateValue(b.publish_at)
    const comparisonPublishAt = scheduledPublishAt || new Date().toISOString()
    const expiresAt = dateValue(b.expires_at)
    expectValue(b.kind !== 'Examination reminder' || expiresAt, 'Choose when this examination reminder expires.')
    expectValue(!expiresAt || expiresAt > comparisonPublishAt, 'Expiry must follow publication.')
    const row: Record<string, unknown> = {
      event_key: 'admin:' + b.requestId,
      channel,
      kind: b.kind,
      priority,
      title: field(b.title, 160, 'title'),
      body: field(b.body, 1000, 'message'),
      path: localDestination(b.path),
      icon,
      image: b.image || null,
      device_id: device,
      audiences,
      expires_at: expiresAt,
      ...(scheduledPublishAt ? { publish_at: scheduledPublishAt } : {}),
    }

    database(
      await sb.from('campus_notices').upsert(row, { onConflict: 'event_key', ignoreDuplicates: true })
    )
    void logAdminAudit('notification.publish', String(row.event_key), {
      kind: row.kind,
      priority: row.priority,
      targetedDevice: Boolean(device),
      audienceCount: audiences.length,
      scheduled: Boolean(scheduledPublishAt),
    })

    await dispatchAfterSave()
    return res.status(201).json({ ok: true })
  },
  true
)
