import { campusRoute, database, expectValue } from '../../../lib/campus-api'
import { campusDevice } from '../../../lib/campus-session'
import { queueDeviceTest, pushChannel, pushEndpoint, vapidDetails } from '../../../lib/push-notifications'
import { supabaseAdmin } from '../../../lib/supabase'
import { rateLimit } from '../../../lib/rateLimit'
import { downloadIp } from '../../../lib/download-access'
import { enforceStudentFeature } from '../../../lib/platform-settings'
import { describeProfile, readProfile, validSelection } from '../../../lib/academics'
import { loadAcademicCatalogue, loadStudentProfile, saveStudentProfile } from '../../../lib/academics-server'

const MISSING_CODES = new Set(['PGRST205', '42P01'])

export default campusRoute(['GET', 'POST', 'PATCH', 'DELETE'], async (req, res) => {
  const isAdminOrigin = typeof req.headers.referer === 'string' && /\/admin(\/|$)/.test(req.headers.referer)
  if (!isAdminOrigin && !(await enforceStudentFeature(res, 'notifications'))) return

  const device = campusDevice(req, res)
  const channel = pushChannel()
  const vapid = vapidDetails()
  const sb = supabaseAdmin()

  if (req.method === 'GET') {
    const [{ catalogue }, query] = await Promise.all([
      loadAcademicCatalogue(),
      sb
        .from('campus_push_subscriptions')
        .select('id, preferences')
        .eq('device_id', device)
        .eq('channel', channel)
        .maybeSingle(),
    ])

    if (query.error && MISSING_CODES.has((query.error as { code?: string }).code || '')) {
      return res.json({
        publicKey: null,
        subscribed: false,
        preferences: { urgentOnly: false },
        migrationPending: true,
      })
    }

    const { profile } = await loadStudentProfile(req, res, catalogue)
    const summary = describeProfile(catalogue, profile)
    const academicGroupLabel = profile
      ? [summary.collegeCode || summary.college, summary.department, summary.level ? `${summary.level} Level` : '']
          .filter(Boolean)
          .join(' · ')
      : null

    const current = database(query)
    return res.json({
      publicKey: vapid?.publicKey || null,
      subscribed: Boolean(current),
      academicGroup: profile,
      academicGroupLabel,
      preferences: current?.preferences || { urgentOnly: false },
    })
  }

  expectValue(rateLimit('push:' + device + ':' + downloadIp(req), 60, 3600000).allowed, 'Please try again later.', 429)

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
      .select('id')
      .maybeSingle()
    expectValue(database(upd), 'Repair your subscription before saving preferences.', 409)
    return res.json({ ok: true, preferences: { urgentOnly } })
  }

  expectValue(vapid, 'Push delivery is not configured.', 503)
  if (req.body?.action === 'test') {
    await queueDeviceTest(device)
    return res.status(202).json({ queued: true })
  }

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

  // Background pushsubscriptionchange rotation: match by channel + previousEndpoint so headless
  // service worker renewals succeed even when cookies are omitted by the browser push agent.
  if (sub.previousEndpoint) {
    expectValue(pushEndpoint(sub.previousEndpoint), 'Invalid previous subscription.')
    const updated = database(
      await sb
        .from('campus_push_subscriptions')
        .update({
          endpoint: sub.endpoint,
          keys: { auth: sub.keys.auth, p256dh: sub.keys.p256dh },
          updated_at: new Date().toISOString(),
        })
        .eq('channel', channel)
        .eq('endpoint', sub.previousEndpoint)
        .select('id')
        .maybeSingle()
    )
    expectValue(updated, 'Reopen notification settings to synchronize.', 409)
    return res.json({ ok: true })
  }

  // Ensure the device's academic preferences are synchronized in campus_profiles alongside the subscription
  try {
    const { catalogue } = await loadAcademicCatalogue()
    const clientProfile = readProfile(sub.academicProfile)
    const { profile: existingProfile } = await loadStudentProfile(req, res, catalogue)
    if (
      clientProfile &&
      validSelection(catalogue, clientProfile) &&
      (!existingProfile || JSON.stringify(existingProfile) !== JSON.stringify(clientProfile))
    ) {
      await saveStudentProfile(req, res, clientProfile, catalogue)
    }
  } catch {
    /* Non-blocking profile sync so subscription registration always succeeds. */
  }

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
