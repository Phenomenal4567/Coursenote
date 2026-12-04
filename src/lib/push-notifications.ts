import { sendNotification } from 'web-push'
import { supabaseAdmin } from './supabase'
import { database, expectValue } from './campus-api'

export function pushChannel() {
  return (
    process.env.CAMPUS_PUSH_CHANNEL ||
    (process.env.VERCEL_ENV === 'preview'
      ? 'preview-' + process.env.VERCEL_URL
      : process.env.NODE_ENV === 'production'
      ? 'production'
      : 'development')
  )
}

export function vapidDetails() {
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT
  return publicKey && privateKey && subject ? { publicKey, privateKey, subject } : null
}

export function pushEndpoint(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return false
  try {
    const u = new URL(value)
    // Only browser push services may receive outbound delivery requests.
    return (
      u.protocol === 'https:' &&
      !u.port &&
      !u.username &&
      !u.password &&
      !u.hash &&
      [
        'fcm.googleapis.com',
        'updates.push.services.mozilla.com',
        'push.apple.com',
        'notify.windows.com',
      ].some(host => u.hostname === host || u.hostname.endsWith('.' + host))
    )
  } catch {
    return false
  }
}

export function localDestination(value: unknown, fallback = '/notifications') {
  if (value === undefined || value === '' || value === null) return fallback
  expectValue(
    typeof value === 'string' &&
      /^\/(?!\/)/.test(value) &&
      !/[\\\x00-\x20]/.test(value) &&
      value.length <= 1024,
    'Choose an application path starting with /.'
  )
  const path = new URL(value, 'https://local.invalid')
  expectValue(
    path.origin === 'https://local.invalid' && !/^\/(admin|api)(\/|$)/.test(path.pathname),
    'Choose a student-facing destination.'
  )
  return path.pathname + path.search + path.hash
}

type Delivery = {
  notice_id: string
  subscription_id: string
  attempts: number
  endpoint: string
  keys: { auth: string; p256dh: string }
  title: string
  body: string
  path: string
  icon: string | null
  priority?: 'normal' | 'important' | 'urgent'
}

async function deliver(d: Delivery, vapid: NonNullable<ReturnType<typeof vapidDetails>>) {
  let code = 0
  let status = 'accepted'
  let delay = 60 * 2 ** Math.min(d.attempts, 6)
  try {
    if (!pushEndpoint(d.endpoint)) throw { statusCode: 400 }
    const result = await sendNotification(
      { endpoint: d.endpoint, keys: d.keys },
      JSON.stringify({
        id: d.notice_id,
        title: d.title.slice(0, 160),
        body: d.body.slice(0, 380),
        path: localDestination(d.path),
        icon: d.icon,
        priority: d.priority || 'normal',
      }),
      {
        vapidDetails: vapid,
        TTL: 86400,
        timeout: 3500,
        urgency: d.priority === 'urgent' ? 'high' : d.priority === 'important' ? 'normal' : 'normal',
      }
    )
    code = result.statusCode
  } catch (error) {
    const failure = error as { statusCode?: number; headers?: Record<string, string> }
    code = failure.statusCode || 0
    const retry = !code || code === 408 || code === 429 || code >= 500
    status = retry && d.attempts < 5 ? 'retry' : 'failed'
    const after = Number(failure.headers?.['retry-after'])
    if (Number.isFinite(after) && after > 0) delay = Math.max(delay, Math.min(after, 86400))
  }
  database(
    await supabaseAdmin().rpc('campus_finish_push', {
      p_notice: d.notice_id,
      p_sub: d.subscription_id,
      p_attempt: d.attempts,
      p_code: code,
      p_state: status,
      p_retry: new Date(Date.now() + delay * 1000).toISOString(),
    })
  )
  return status
}

export async function dispatchPush() {
  const vapid = vapidDetails()
  if (!vapid) return { configured: false, attempted: 0 }
  const rows = database(
    await supabaseAdmin().rpc('campus_claim_push', { p_channel: pushChannel(), p_limit: 16 })
  ) as Delivery[]
  // Bound simultaneous provider requests and work per serverless invocation.
  for (let i = 0; i < rows.length; i += 8) {
    await Promise.all(rows.slice(i, i + 8).map(d => deliver(d, vapid)))
  }
  return { configured: true, attempted: rows.length }
}

export async function dispatchAfterSave() {
  // The durable queue survives timeouts or temporary database/provider failures.
  try {
    return await dispatchPush()
  } catch {
    return { configured: Boolean(vapidDetails()), attempted: 0, queued: true }
  }
}

export async function estimatePushAudience(
  audiences: Record<string, string>[],
  deviceId: string | null = null
): Promise<number> {
  try {
    const res = await supabaseAdmin().rpc('campus_estimate_push_audience', {
      p_channel: pushChannel(),
      p_audiences: audiences,
      p_device: deviceId,
    })
    if (res.error) return 0
    return Number(res.data || 0)
  } catch {
    return 0
  }
}

export async function logAdminAudit(
  action: string,
  target: string | null,
  detail: Record<string, unknown> = {},
  actor = 'primary-admin'
) {
  try {
    const [entity, ...rest] = action.split('.')
    const operation = rest.join('.') || action
    await supabaseAdmin().from('campus_audit').insert({
      entity: entity || 'platform',
      operation,
      record_id: target,
      actor,
      detail,
    })
  } catch {
    /* Non-blocking audit write so pre-migration environments continue smoothly. */
  }
}

export async function notifyDevice(
  deviceId: string,
  title: string,
  body: string,
  path: string,
  eventKey: string
) {
  database(
    await supabaseAdmin().from('campus_notices').upsert(
      {
        event_key: eventKey,
        channel: pushChannel(),
        kind: 'Help & Requests',
        priority: 'normal',
        title,
        body,
        path: localDestination(path),
        device_id: deviceId,
      },
      { onConflict: 'event_key', ignoreDuplicates: true }
    )
  )
  await dispatchAfterSave()
}
