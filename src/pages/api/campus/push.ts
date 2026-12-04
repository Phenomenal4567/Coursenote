import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { pushChannel, pushEndpoint, vapidDetails } from '../../../lib/push-notifications'
import { supabaseAdmin } from '../../../lib/supabase'
import { rateLimit } from '../../../lib/rateLimit'
import { downloadIp } from '../../../lib/download-access'
import { enforceStudentFeature } from '../../../lib/platform-settings'

const MISSING_CODES = new Set(['PGRST205', '42P01'])

export default campusRoute(['GET', 'POST', 'PATCH', 'DELETE'], async (req, res) => {
  if (!(await enforceStudentFeature(res, 'notifications'))) return
  const device = campusDevice(req, res)
  const channel = pushChannel()
  const vapid = vapidDetails()
  const sb = supabaseAdmin()

  if (req.method === 'GET') {
    const query = await sb
      .from('campus_push_subscriptions')
      .select('id, preferences')
      .eq('device_id', device)
      .eq('channel', channel)
      .maybeSingle()

    if (query.error && MISSING_CODES.has((query.error as { code?: string }).code || '')) {
      return res.json({
        publicKey: vapid?.publicKey || null,
        subscribed: false,
        preferences: { urgentOnly: false },
        migrationPending: true,
      })
    }

    const current = database(query)
    return res.json({
      publicKey: vapid?.publicKey || null,
      subscribed: Boolean(current),
      preferences: current?.preferences || { urgentOnly: false },
    })
  }

  expectValue(rateLimit('push:' + downloadIp(req), 60, 3600000).allowed, 'Please try again later.', 429)

  if (req.method === 'DELETE') {
    const del = await sb.from('campus_push_subscriptions').delete().eq('device_id', device).eq('channel', channel)
    if (del.error && MISSING_CODES.has((del.error as { code?: string }).code || '')) {
      return res.json({ ok: true })
    }
    database(del)
    return res.json({ ok: true })
  }

  if (req.method === 'PATCH') {
    const urgentOnly = req.body?.urgentOnly === true
    const upd = await sb
      .from('campus_push_subscriptions')
      .update({ preferences: { urgentOnly }, updated_at: new Date().toISOString() })
      .eq('device_id', device)
      .eq('channel', channel)
    if (upd.error && MISSING_CODES.has((upd.error as { code?: string }).code || '')) {
      return res.json({ ok: true, preferences: { urgentOnly } })
    }
    database(upd)
    return res.json({ ok: true, preferences: { urgentOnly } })
  }

  expectValue(vapid, 'Push delivery is not configured.', 503)
  const sub = req.body || {}
  expectValue(
    pushEndpoint(sub.endpoint) &&
      typeof sub.keys?.auth === 'string' &&
      /^[\w-]{22}$/.test(sub.keys.auth) &&
      typeof sub.keys?.p256dh === 'string' &&
      /^[\w-]{87}$/.test(sub.keys.p256dh) &&
      Buffer.from(sub.keys.p256dh, 'base64url')[0] === 4,
    'Unsupported push subscription.'
  )

  const urgentOnly = sub.preferences?.urgentOnly === true

  database(
    await sb.from('campus_push_subscriptions').upsert(
      {
        device_id: device,
        channel,
        endpoint: sub.endpoint,
        keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh },
        preferences: { urgentOnly },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'device_id,channel' }
    )
  )
  return res.json({ ok: true, preferences: { urgentOnly } })
})
